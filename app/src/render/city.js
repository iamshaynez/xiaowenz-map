// The city renderer: the style engine of the reference (style.js) driven by a movable camera over baked
// data. What it adds is the scene, in two tiers: the overview tier draws the land, the main roads and
// railways as strips and one box per built-over cell; the district tier draws every tile's terrain,
// ground, buildings and trees, with the shadows they cast. The per-pixel passes after the scene
// (occlusion, edges) are the reference's own code and its own shaders.
import { Program, depth24, framebuffer } from '../gl/context.js';
import { CITY_SHADERS } from '../gl/city-shaders.js';
import { TREE_SHADERS } from '../gl/shaders-trees.js';
import { BRAND_SHADERS } from '../gl/shaders-brands.js';
import { SHADOW_SHADERS } from '../gl/shaders-shadow.js';
import { LIFE_SHADERS } from '../gl/shaders-life.js';
import { DEBUG_SHADERS } from '../gl/shaders-debug.js';
import { brandTextures } from '../landmarks/brandmarks.js';
import { Traffic, TRAFFIC_COLOURS } from '../life/traffic.js';
import { Planes, PLANE_COLOURS } from '../life/planes.js';
import { buildFurniture } from '../life/furniture.js';
import { airportFields, buildFieldPaint, fieldOrigin } from '../landmarks/airports.js';
import { assemble, BOX_SCALE, DISTRICT_SCALE, LIFE_SCALE, ROOF_SCALE, SHADOW_SCALE, TALLEST, TREE_SCALE, UNIT_BOX } from '../world/store.js';
import { buildStripes } from '../world/streets.js';
import { CityCamera } from '../gl/city-camera.js';
import { StyleRenderer } from './style.js';

const WHITE = [1, 1, 1, 1], CLEAR = [0, 0, 0, 0], FAR = [1];
const EDGE_PX = 2.8;                     // shadeEdges() calls an edge where the depth jumps by 2.8 pixels' worth
const HASH_UNIT = 0, RAMP_UNIT = 1, FIRST_FREE_UNIT = 2, SHADOW_UNIT = 7;
const SHADOW_SIZE = 1024;                // the sun's picture, in texels
// Where the sun is, in the camera's frame: the foot of a shadow moves SHADOW[0] metres across the screen
// and SHADOW[1] metres towards the viewer for every metre of height. These are the reference's 1.3 and
// -0.12 seen through its camera, so a shadow points the same way as in the reference at every zoom.
export const SHADOW = [1.004, 0.834];
const SHADOW_SLACK_M = 0.05;             // how much nearer the sun something must stand than a point to shade it
const CAR_SCALE = 1.2, PERSON_SCALE = 3.5, LAKE_BOAT_SCALE = 0.8;   // from these zooms up: cars, people, the lake's own boats
const FACADE_SCALE = 1.5;              // from this zoom up what hangs on the walls is drawn (a balcony box is two pixels)
const STRIPE_SCALE = 0.55;             // from this zoom up the streets wear their markings (a pixel is under 2 m)
const FIELD_PAINT_SCALE = 0.22;        // from this zoom up the airfields wear theirs (a 12 m runway number is four pixels)
const QUAD = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);   // the corner of a unit quad
const PROPS_SCALE = 1.1;               // from this zoom up the street furniture stands up (a signal box is three pixels tall)
const BRAND_SCALE = 0.8;               // from this zoom up a brand's flag is drawn (a pixel is 1.25 m), logo and all
const BRAND_UNIT = 6;                  // the atlas texture's own unit (FIRST_FREE_UNIT and up are handed out per draw)
const RECORD = 12;                        // floats per moving box, as traffic.js writes them
const ISLAND_CORNER_M = 7000, ISLAND_BAND_M = 1500;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export class CityRenderer extends StyleRenderer {
  constructor(gl, width, height, ss = 2) {
    super(gl, width, height, ss);
    for (const [name, s] of Object.entries({ ...CITY_SHADERS, ...TREE_SHADERS, ...BRAND_SHADERS, ...SHADOW_SHADERS, ...LIFE_SHADERS, ...DEBUG_SHADERS })) {
      this.programs[name] = new Program(gl, s.vs, s.fs, name);
    }
    this.city = new CityCamera();
    this.city.width = width;
    this.city.height = height;
    this.city.ss = ss;
    this.time = 0;                       // seconds; the wind and the water move with it
    this.bare = 0;                       // winter: 1 once the deciduous trees have lost their leaves
    this.snow = 0;                       // 1 where snow lies
    this.snowColour = [1, 1, 1];
    this.detailScale = 2.5;              // from this zoom up a tree shows its trunk
    this.emptyMask = this.blackTexture();
    // what moves: two instance buffers (vehicles, people) filled afresh every frame
    this.traffic = new Traffic();
    this.lifeMesh = this.lifeMeshOf(this.traffic.boxes);
    this.folkMesh = this.lifeMeshOf(this.traffic.folks);
    // what flies: the airports' planes, one instance buffer of their own, filled afresh every frame
    this.planes = new Planes();
    this.planeMesh = this.lifeMeshOf(this.planes.boxes);
    this.airports = [];
    this.fieldPaint = [];
    this.shadowMap = depth24(gl, SHADOW_SIZE, SHADOW_SIZE);
    this.shadowFbo = framebuffer(gl, [], this.shadowMap);
    this.shadowOn = 0;
    this.shadowBias = 0;
    this.light = { dir: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], box: [0, 0, 1, 1], depth: [0, 1] };
    // the hour: the sun's own length of shadow, how much of the night has fallen, the paper the picture
    // dissolves into. The page sets all three together (setTimeOfDay); the defaults are midday.
    this.shadowLen = SHADOW;
    this.night = 0;
    this.paper = [1, 1, 1, 1];
    this.paperRgb = [1, 1, 1];
    this.shadeTint = [0.54, 0.52, 0.72];     // the shadow's tint: purple-grey by day, paler moonlight at night
    this.cloudLow = [0.905, 0.905, 0.895];   // the clouds' shaded belly and lit top, day and night
    this.cloudHigh = [0.985, 0.985, 0.965];
    this.lights = new Float32Array(72 * 4);  // what the water answers at night: lamps, then beacons
    this.lightCount = 0;
    this.cloud = 1;                      // the fair-weather scattering is always about; rain sets 2, a clear sky 0
    this.rain = 0;                       // 1 while it rains: no sun shadow, thicker haze, wet roads, dashes in the frame
    this.sky = 0;                        // 1 to draw the bands of sky behind the island (?sky=1)
    this.skyTop = [0.62, 0.79, 0.88];
    this.skyHorizon = [0.93, 0.90, 0.84];
    this.lampHeads = new Float32Array(64 * 3);
    this.lampCount = 0;
    this.drawn = { tiles: 0, triangles: 0, trees: 0 };
    this.landmarks = [];              // set by the page: the list from landmarks/index.js
  }

  lifeMeshOf(data) {
    const { gl } = this;
    return assemble(gl, [
      { data: UNIT_BOX, layout: [[0, 3], [1, 2]] },
      { data, stride: RECORD * 4, layout: [[2, 4, gl.FLOAT, 0], [3, 4, gl.FLOAT, 16], [4, 4, gl.FLOAT, 32]], divisor: 1 },
    ]);
  }

  // the airports the page flies: their paint (the field's own markings) and their planes. The rows came
  // with landmarks.json; the paint is worked out here the first time it is drawn, the ground under each
  // bar sampled from the tiles as they are
  setAirports(world, place) {
    this.airports = airportFields(this.landmarks);
    this.planes.setAirports(this.airports, world, PLANE_COLOURS.map(place));
    this.fieldPaint = this.airports.map(row => ({ row, origin: fieldOrigin(row.plan), mesh: null, count: 0 }));
  }

  // an empty shadow mask: a single black texel; it also stands in for textures a shader does not read
  blackTexture() {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }

  // What the baked data refers to by name or by number: the palette index behind every ground class,
  // tree species and tone of the overview. `place` is a colour name -> palette index.
  setLook(index, place) {
    this.groundPal = new Array(29).fill(0);
    for (const [id, info] of Object.entries(index.groundClasses)) this.groundPal[Number(id)] = place(info.colour);
    this.species = Object.keys(index.treeSpecies).sort((a, b) => a - b).map(id => place(index.treeSpecies[id].name));
    this.bark = place('bark');
    this.barkPale = place('bark_pale');
    this.snowIndex = place('snow');
    this.window = place('window_dark');
    this.wood = place('wood_dark');
    this.red = place('temple_red');
    this.beaconRed = place('brand_red');                 // the towers' aviation lights
    this.awning = place('awning_green');
    this.shutter = place('asphalt_light');
    this.mark = place('road_mark');
    this.markYellow = place('taxi_yellow');
    this.markTactile = place('tactile_yellow');
    this.markBike = place('road_bike');
    this.trafficColours = TRAFFIC_COLOURS.map(name => place(name));
    // 街具的色板（life/furniture.js）：路面上的铁灰、蓝板、石栏、三家共享单车与信号灯的灯色，
    // 以及店铺 POI 十类的招牌板色（osm_extract.py 的 POI_CATEGORIES 同序）
    this.propsColours = {
      dark: place('metal_dark'), metal: place('metal_dark'), cabinet: place('concrete_grey'),
      pale: place('concrete_pale'), silver: place('metal_pale'), wood: place('wood_dark'),
      navy: place('brand_navy'), blue: place('brand_blue'), green: place('brand_green'), gold: place('brand_gold'),
      red: place('brand_red'), yellow: place('taxi_yellow'), greenLight: place('signal_green'), lit: place('window_lit'),
      lantern: place('temple_red'), cloth: place('cloth_c'),
      white: place('panel_white'), teal: place('glass_teal'), awningGreen: place('awning_green'), awningRed: place('awning_red'),
    };
    this.propsColours.green = this.propsColours.greenLight;
    this.treeCell = index.treeCell;
    this.tones = [place('urban_ground'), place('roof_flat_grey'), place('glass_grey')];
    // the island is the region itself, turned as it stands on the ground; its edge wanders up to 600 m
    // out (the tiles reach almost a kilometre beyond the region) and bites up to two kilometres in
    const r = index.island;
    this.island = [r.cx, r.cy, r.halfWidth, r.halfHeight];
    this.island2 = [r.cos, r.sin, ISLAND_CORNER_M, ISLAND_BAND_M];
  }

  // Every uniform contract is filled: the one of the shared per-pixel passes, which project from the
  // world origin; the one of the city shaders, which work relative to the camera centre; and the sun's.
  // While the sun's picture is being drawn it must not be bound as a texture (see castShadows).
  applyCamera(prog, { shadowMap = true } = {}) {
    const { gl, W, H, SS } = this, c = this.city;
    const walking = this.walkActive();
    const [near, far] = walking ? [c.near, c.far] : c.depthRange(TALLEST);
    this.depthRange = [near, far];
    prog.set('uView', [W, H, SS, c.scale])
      .set('uAngles', [c.cos, c.sin, c.sinPitch, c.cosPitch])
      .set('uOrigin', c.origin())
      .set('uDepth', [near, far])
      .set('uCentre', [c.x, c.y, c.cos, c.sin])
      .set('uTilt', [c.sinPitch, c.cosPitch, walking ? c.textureScale : c.scale, SS])
      .set('uWalk', walking ? [1, c.fov, c.eyeZ, 0] : [0, 0, 0, 0])
      .set('uFrame', [W, H])
      .set('uIsland', this.island)
      .set('uIsland2', this.island2)
      .set('uLightDir', this.light.dir)
      .set('uLightRight', this.light.right)
      .set('uLightUp', this.light.up)
      .set('uShadowBox', this.light.box)
      .set('uShadowDepth', this.light.depth)
      .set('uShadowOn', this.shadowOn)
      .set('uShadowBias', this.shadowBias)
      .set('uShadeTint', this.shadeTint)
      .set('uBare', this.bare)
      .set('uSnow', this.snow)
      .set('uSnowColour', this.snowColour)
      .set('uSnowIndex', this.snowIndex)
      .set('uCloud', this.cloud);
    gl.activeTexture(gl.TEXTURE0 + HASH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.hashTexture);
    prog.set('uHash', HASH_UNIT);
    gl.activeTexture(gl.TEXTURE0 + RAMP_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.rampTexture);
    prog.set('uRamp', RAMP_UNIT);
    if (shadowMap) {
      gl.activeTexture(gl.TEXTURE0 + SHADOW_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
      prog.set('uShadowMap', SHADOW_UNIT);
    }
  }

  // The season: `colours` is the season's table (every colour the map uses, by name, in the palette's own
  // order); `winter` says whether the leaves are down and snow lies.
  setSeason(colours, winter = {}) {
    this.palette.seat(colours);
    this.updatePalette();
    this.bare = winter.bare ? 1 : 0;
    this.snow = winter.snow ? 1 : 0;
    const white = colours[this.snowIndex];
    this.snowColour = [white[0] / 255, white[1] / 255, white[2] / 255];
  }

  // The hour: the length of the sun's shadows, how much of the night has fallen, the colour of the paper
  // the picture dissolves into (and the page behind it). See main.js's TIMES for the definitions.
  // The weather: rain takes the sun's shadow map away (the overcast sky answers with cloud shade),
  // thickens the haze, pulls the walking fog close around the streets, and puts dashes in the frame.
  setWeather(def) {
    this.rain = def.rain;
    this.cloud = def.rain ? 2 : 1;
    this.walkFogStart = def.rain ? 380 : 700;
    this.walkFogEnd = def.rain ? 900 : 1400;
  }

  setTimeOfDay(def) {
    this.shadowLen = def.shadow;
    this.night = def.night;
    const hex = text => {
      const m = /^#([0-9a-f]{6})$/i.exec(text || '');
      return m ? [1, 3, 5].map(k => parseInt(text.slice(k, k + 2), 16) / 255) : [1, 1, 1];
    };
    const v = hex(def.paper);
    this.paper = [v[0], v[1], v[2], 1];
    this.paperRgb = [v[0], v[1], v[2]];
    // 夜里的影子是月光画的：淡一些，也不那么紫
    this.shadeTint = def.night > 0.75 ? [0.70, 0.71, 0.82] : [0.54, 0.52, 0.72];
    // 云的肚与顶随时刻：夜里是一层墨蓝上的一点灰
    const lerp = (a, b, t) => a + (b - a) * t;
    const dayLow = [0.905, 0.905, 0.895], dayHigh = [0.985, 0.985, 0.965];
    const nightLow = [0.13, 0.15, 0.21], nightHigh = [0.19, 0.21, 0.28];
    this.cloudLow = dayLow.map((c, k) => lerp(c, nightLow[k], def.night));
    this.cloudHigh = dayHigh.map((c, k) => lerp(c, nightHigh[k], def.night));
    if (def.sky) {
      this.skyTop = hex(def.sky.top);
      this.skyHorizon = hex(def.sky.horizon);
    }
  }

  bind(unit, texture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    return unit;
  }

  // -> the framebuffer holding the finished picture
  render(world, { edges = true, shadows = true } = {}) {
    const { gl, frame, city } = this;
    this.frames = (this.frames || 0) + 1;
    const walking = this.walkActive();
    const district = walking || city.scale >= DISTRICT_SCALE;
    const tiles = district && world.overview ? (walking
      ? world.visibleAround(city, 1500).map(d => world.tiles.get(`${d.tx}_${d.ty}`)).filter(Boolean)
      : this.visibleTiles(world)) : [];
    // shadows belong to the district tier: farther out they are smaller than a pixel. Night keeps them:
    // the moon draws them with its own paler tint (uShadeTint), and a lit city needs its shadows
    this.drawn = { tiles: tiles.length, triangles: 0, trees: 0, landmarks: 0 };
    this.shadowOn = district && shadows && world.overview && !this.rain && (walking || city.scale >= SHADOW_SCALE) ? 1 : 0;
    const life = district && world.overview && (walking || city.scale >= LIFE_SCALE);
    if (life) this.updateLife(tiles);
    if (this.shadowOn) this.castShadows(tiles, life && (walking || city.scale >= CAR_SCALE));   // changes the framebuffer and the colour masks; the scene sets its own
    frame.bindScene();
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearBufferfv(gl.COLOR, 0, this.paper);
    gl.clearBufferfv(gl.COLOR, 1, CLEAR);
    gl.clearBufferfv(gl.DEPTH, 0, FAR);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.colorMask(true, true, true, true, false, false, true, true);
    if (world.overview) {
      if (district) this.drawDistrict(tiles, world, walking || city.scale >= TREE_SCALE, life);
      else this.drawOverview(world);
    }
    this.resolve();
    // 天空画在 resolve 之后：resolve 把没画东西的像素填成纸色，天空就画在那些地方——
    // 岛的溶解边溶进天，而不是溶进纸。类别缓冲说哪里是空的。从这往后，画完的图在两块
    // 工作缓冲之间传递：同时记住它所在的纹理和持有它的 framebuffer，不然某个 pass
    // 就读写同一张图了。
    let picTex = frame.color, picFbo = frame.workAFbo;
    const flip = f => (f === frame.workAFbo ? frame.workBFbo : frame.workAFbo);
    const texOf = f => (f === frame.workAFbo ? frame.workA : frame.workB);
    if (this.sky > 0.5) {
      this.fullscreen('sky', picFbo, { uColor: frame.color, uClass: frame.class },
        { uSkyTop: this.skyTop, uSkyHorizon: this.skyHorizon, uNight: this.night });
      picTex = texOf(picFbo);
    }
    this.fullscreen('groundTint', flip(picFbo), { uColor: picTex, uClass: frame.class, uMask: this.emptyMask, uStaticClass: frame.class }, { uAO: 1 });
    picFbo = flip(picFbo); picTex = texOf(picFbo);
    // the ground's own seams: kerbs, banks, the edges of paths (city-side; the reference scene has none)
    this.fullscreen('seams', flip(picFbo), { uColor: picTex, uClass: frame.class }, { uSnow: this.snow });
    picFbo = flip(picFbo); picTex = texOf(picFbo);
    // the clouds' bodies, on the paper and the sky only — the city keeps the cloud off itself
    this.fullscreen('clouds', flip(picFbo), { uColor: picTex, uClass: frame.class },
      { uTime: this.time, uCloud: this.cloud, uLow: this.cloudLow, uHigh: this.cloudHigh });
    picFbo = flip(picFbo); picTex = texOf(picFbo);
    if (this.night > 0.2 && this.lampCount > 0) {
      // the pools the street lamps cast on the ground
      this.fullscreen('lampLight', flip(picFbo), { uColor: picTex, uClass: frame.class },
        { uLamps: this.lampHeads, uLampCount: this.lampCount, uNight: this.night });
      picFbo = flip(picFbo); picTex = texOf(picFbo);
    }
    if (this.night > 0.4 && this.lightCount > 0) {
      // the lights doubled in the water
      this.fullscreen('glints', flip(picFbo), { uColor: picTex, uClass: frame.class },
        { uLights: this.lights, uCount: this.lightCount, uNight: this.night });
      picFbo = flip(picFbo); picTex = texOf(picFbo);
    }
    if (!edges) return picFbo;
    this.fullscreen('edges', flip(picFbo), { uColor: picTex, uClass: frame.class, uDepthTex: frame.depth },
      walking ? { uGradientY: 0, uEdge: 0.35 } : { uGradientY: city.gradientY, uEdge: EDGE_PX / city.scale });
    picFbo = flip(picFbo); picTex = texOf(picFbo);
    if (walking) {
      // the haze: what stands beyond the loaded tiles melts into the sky before its edge could be seen
      // (走进来时后面是天；地图上后面还是纸)。目标色随时刻——夜里是墨蓝的
      const target = this.sky > 0.5 ? this.skyHorizon : this.paperRgb;
      this.fullscreen('walkFog', flip(picFbo), { uColor: picTex, uDepthTex: frame.depth },
        { uFog: [this.walkFogStart ?? 700, this.walkFogEnd ?? 1400], uPaper: target });
    } else {
      // 大气透视: the far end of the picture sinks into the paper, by how far it is; the rain thickens it
      this.fullscreen('airHaze', flip(picFbo), { uColor: picTex, uDepthTex: frame.depth },
        { uDepth: this.depthRange, uPaper: this.paperRgb, uHaze: 0.55 + this.rain * Math.min(0.3, city.scale * 0.08) });
    }
    picFbo = flip(picFbo); picTex = texOf(picFbo);
    if (this.rain > 0.5) {
      this.fullscreen('rain', flip(picFbo), { uColor: picTex, uClass: frame.class }, { uTime: this.time, uRain: this.rain });
      picFbo = flip(picFbo); picTex = texOf(picFbo);
    }
    return picFbo;
  }

  // whether the renderer is in the walking view (the page says so through `walk`)
  walkActive() {
    return !!(this.walk && this.walk.active);
  }

  // The engine depth of what the last frame shows at one of its pixels: the nearest thing drawn there,
  // or null where nothing is. A depth texture cannot be read back on its own, so the frame's depth is
  // packed into colours once per frame; a pixel of that is cheap to read, cheap enough for the zoom to ask
  // for the height under the cursor at every turn of the wheel.
  depthAt(sx, sy) {
    const { gl, frame, W, H } = this;
    if (!this.depthRange) return null;
    const x = Math.min(W - 1, Math.max(0, Math.floor(sx))), y = Math.min(H - 1, Math.max(0, Math.floor(sy)));
    if (this.packed !== this.frames) {
      this.fullscreen('packDepth', frame.packedDepthFbo, { uDepthTex: frame.depth });
      this.packed = this.frames;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.packedDepthFbo);
    const bytes = this.depthPixel || (this.depthPixel = new Uint8Array(4));
    gl.readPixels(x, H - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    const z = (bytes[0] + bytes[1] * 256 + bytes[2] * 65536) / 16777215;
    if (z >= 0.99999) return null;                 // nothing drawn there: the depth is still cleared
    const [near, far] = this.depthRange;
    return near - z * (near - far);
  }

  // copy a finished frame to the canvas
  present(fbo) {
    const { gl, W, H } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  // ---- the scene ------------------------------------------------------------------------------------------
  visibleTiles(world) {
    const tiles = [];
    for (const { tx, ty } of world.visible(this.city)) {
      const tile = world.tiles.get(`${tx}_${ty}`);
      if (tile) tiles.push(tile);
    }
    return tiles;
  }

  // cover and built: the overview's cell grids ({ x0, y0, cell, texture }), when far is set
  terrain(grid, heights, x0, y0, { base = this.emptyMask, far = 0, cover = null, built = null } = {}) {
    const { gl, city } = this;
    const prog = this.programs.terrain.use();
    this.applyCamera(prog);
    prog.set('uHeights', this.bind(FIRST_FREE_UNIT, heights))
      .set('uGridSize', [grid.nx, grid.ny])
      .set('uCell', grid.cell)
      .set('uOffset', [x0 - city.x, y0 - city.y])
      .set('uBase', this.bind(FIRST_FREE_UNIT + 1, base))
      .set('uCells', grid.nx - 1)
      .set('uFar', far)
      .set('uGroundPal', this.groundPal)
      .set('uCity', this.tones)
      .set('uTime', this.time);
    if (far) {
      prog.set('uCover', this.bind(FIRST_FREE_UNIT + 2, cover.texture))
        .set('uBuilt', this.bind(FIRST_FREE_UNIT + 3, built.texture))
        .set('uCoverGrid', [cover.x0, cover.y0, cover.cell, 0]);
    }
    return prog;
  }

  drawOverview(world) {
    const { gl, city } = this;
    const o = world.overview;
    this.terrain(o.grid, o.heights, o.grid.x0, o.grid.y0, { far: 1, cover: o.cover, built: o.built });
    gl.bindVertexArray(o.mesh.vao);
    gl.drawElements(gl.TRIANGLES, o.mesh.count, gl.UNSIGNED_INT, 0);
    this.drawn.triangles += o.mesh.count / 3;
    if (o.ribbons) {
      const ribbons = this.programs.ribbon.use();
      this.applyCamera(ribbons);
      ribbons.set('uOffset', [-city.x, -city.y]).set('uMinPx', 1).set('uGroundPal', this.groundPal);
      gl.bindVertexArray(o.ribbons.vao);
      gl.drawElements(gl.TRIANGLES, o.ribbons.count, gl.UNSIGNED_INT, 0);
      this.drawn.triangles += o.ribbons.count / 3;
    }
    if (city.scale >= BOX_SCALE) {
      const boxes = this.programs.boxes.use();
      this.applyCamera(boxes);
      boxes.set('uOffset', [-city.x, -city.y]).set('uHalf', o.cell * 0.5);
      gl.bindVertexArray(o.boxes.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, o.cells);
      this.drawn.triangles += o.cells * 10;
    }
    gl.bindVertexArray(null);
  }

  drawDistrict(tiles, world, withTrees, withLife) {
    const { gl, city } = this;
    for (const tile of tiles) {
      if (!tile.heights) continue;
      this.terrain(tile.grid, tile.heights, tile.x0, tile.y0, { base: tile.base });
      gl.bindVertexArray(world.tileMesh.vao);
      gl.drawElements(gl.TRIANGLES, world.tileMesh.count, gl.UNSIGNED_INT, 0);
      this.drawn.triangles += world.tileMesh.count / 3;
    }
    const ground = this.programs.ground.use();
    this.applyCamera(ground);
    ground.set('uGroundPal', this.groundPal).set('uTime', this.time).set('uRain', this.rain);
    for (const tile of tiles) {
      ground.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
      for (const mesh of Object.values(tile.ground)) {
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
        this.drawn.triangles += mesh.count / 3;
      }
    }
    if (this.walkActive() || city.scale >= STRIPE_SCALE) this.drawStripes(tiles);
    if (this.walkActive() || city.scale >= PROPS_SCALE) this.drawFurniture(tiles);
    const buildings = this.programs.buildings.use();
    this.applyCamera(buildings);
    // facades once a pixel is under about 0.8 m: the shader draws them from half of uDetail on
    buildings.set('uDetail', Math.min(1, Math.max(0, city.scale - 0.6)))
      .set('uMid', Math.min(1, Math.max(0, city.scale - 0.3)))
      .set('uWindow', this.window).set('uWood', this.wood).set('uRed', this.red).set('uAwning', this.awning).set('uLift', 0)
      .set('uShutter', this.shutter)
      .set('uTime', this.time);
    for (const tile of tiles) {
      if (!tile.buildings) continue;
      buildings.set('uProps', this.bind(FIRST_FREE_UNIT, tile.props)).set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
      gl.bindVertexArray(tile.buildings.vao);
      gl.drawElements(gl.TRIANGLES, tile.buildings.count, gl.UNSIGNED_INT, 0);
      this.drawn.triangles += tile.buildings.count / 3;
    }
    if (city.scale >= ROOF_SCALE) this.drawRoofs(tiles);
    // (the roofs were drawn with their own shader: this one has to be chosen again)
    this.eachLandmark(buildings, (program, part, z) => {
      program.use().set('uProps', this.bind(FIRST_FREE_UNIT, part.props)).set('uLift', z).set('uOffset', [part.x - city.x, part.y - city.y]);
      gl.bindVertexArray(part.mesh.vao);
      gl.drawElements(gl.TRIANGLES, part.mesh.count, gl.UNSIGNED_INT, 0);
      this.drawn.triangles += part.mesh.count / 3;
    });
    if (withTrees) this.drawTrees(tiles);
    if (city.scale >= BRAND_SCALE) this.drawBrands(tiles);
    if (withLife) this.drawLife();
    if (this.night > 0.4 && (this.walkActive() || city.scale >= 0.5)) this.drawBeacons();
    gl.bindVertexArray(null);
  }

  // the towers' aviation lights: a red glow at the top of every hand-built landmark tall enough to
  // want one, blinking a second on, a second and a half off. Built once; the towers do not move
  drawBeacons() {
    const { gl } = this;
    if (this.beacons === undefined) {
      const data = [];
      this.beaconList = [];
      for (const landmark of this.landmarks) {
        if (!landmark.clear) continue;                     // only the hand-built ones; groundAt may not know the rest
        for (const part of landmark.parts) {
          if (part.top < 40) continue;
          const ground = this.groundAt ? this.groundAt(part.x, part.y) : 0;
          const z = ground - part.bed + part.top;
          data.push(part.x, part.y, z, 1, 0, 0.24, 0.24, 0.9, this.beaconRed ?? 0, this.beaconRed ?? 0, 19, 0);
          this.beaconList.push([part.x, part.y, z + 0.9]);
        }
      }
      this.beaconCount = data.length / RECORD;
      this.beacons = data.length ? this.lifeMeshOf(new Float32Array(data)) : null;
    }
    if (!this.beacons) return;
    const boxes = this.programs.lifeBoxes.use();
    this.applyCamera(boxes);
    boxes.set('uWindow', this.window).set('uOffset', [0, 0]).set('uTime', this.time);
    gl.bindVertexArray(this.beacons.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, this.beaconCount);
    gl.bindVertexArray(null);
    this.drawn.beacons = this.beaconList.length;
  }

  // every part of a landmark (and of a facility — the stadiums, wheels and spires of
  // landmarks/facilities.js, drawn by the same passes) that can be in view, with the height of the
  // ground it stands on less what of it is bedded in (a tower two metres, a bridge nothing: its deck
  // meets the road). A part marked `roof` (a church's spire, a mosque's dome) stands on the mapped
  // building's roofline instead: it is a crown, not a building.
  eachLandmark(program, draw) {
    const { city, W, H, groundAt } = this;
    this.drawn.landmarks = 0;
    if (!groundAt) return;
    const walking = this.walkActive();
    for (const landmark of this.landmarks) {
      for (const part of landmark.parts) {
        if (walking) {
          if (Math.hypot(part.x - city.x, part.y - city.y) > 1500 + part.reach) continue;
        } else {
          const c = city.axes(part.x, part.y), scale = city.scale;
          if (Math.abs(c.u) * scale > W / 2 + (part.reach + 10) * scale) continue;
          if (Math.abs(c.v) * city.sinPitch * scale > H / 2 + (part.reach + 10) * scale + part.top * city.cosPitch * scale) continue;
        }
        draw(program, part, groundAt(part.x, part.y) - part.bed);
        this.drawn.landmarks++;
      }
    }
    for (const facility of this.facilities || []) {
      for (const part of facility.parts) {
        if (city.scale < 0.5) continue;                    // a spire is half a pixel from up here; the district tier draws it
        if (walking) {
          if (Math.hypot(part.x - city.x, part.y - city.y) > 1200 + part.reach) continue;
        } else {
          const c = city.axes(part.x, part.y), scale = city.scale;
          if (Math.abs(c.u) * scale > W / 2 + (part.reach + 10) * scale) continue;
          if (Math.abs(c.v) * city.sinPitch * scale > H / 2 + (part.reach + 10) * scale + part.top * city.cosPitch * scale) continue;
        }
        // a crown (roof: true) stands on the mapped building's roofline; while the tile's solid grid
        // is still unknown (roofAt answers 0) it waits a little above the ground rather than sinking
        const base = part.roof ? Math.max(this.roofAt ? this.roofAt(part.x, part.y) : 0, groundAt(part.x, part.y) + 6) : groundAt(part.x, part.y);
        draw(program, part, base - part.bed);
        this.drawn.landmarks++;
      }
    }
  }

  // For tests: how much of a landmark is in the frame just made, and how much of that can be seen. Its
  // parts are drawn again in one flat colour into the scene's own buffers: once against the depth the
  // scene left (what is not hidden behind something else), once over everything (what is in the frame at
  // all). The scene's colour is spoilt by this; the next frame is drawn afresh anyway.
  // -> { all, seen, box, lift, cover }: counts of the frame's pixels; box = [x0, y0, x1, y1] of what
  //    can be seen, from the top-left corner; lift = the height the landmark stands at; cover = per
  //    pixel, 2 seen, 1 hidden, 0 nothing there
  landmarkMask(id) {
    const { gl, frame, city, W, H, SS, groundAt } = this;
    const landmark = this.landmarks.find(item => item.id === id);
    if (!landmark || !landmark.parts.length || !groundAt) return { all: 0, seen: 0, box: null, lift: 0 };
    const prog = this.programs.mask.use();
    this.applyCamera(prog, { shadowMap: false });
    frame.bindScene();
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true, false, false, false, false);
    const bytes = new Uint8Array(W * SS * H * SS * 4);
    let lift = 0;
    const measure = against => {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(against ? gl.LEQUAL : gl.ALWAYS);
      gl.depthMask(false);
      gl.clearBufferfv(gl.COLOR, 0, CLEAR);
      for (const part of landmark.parts) {
        lift = groundAt(part.x, part.y) - part.bed;
        prog.set('uOffset', [part.x - city.x, part.y - city.y]).set('uLift', lift);
        gl.bindVertexArray(part.mesh.vao);
        gl.drawElements(gl.TRIANGLES, part.mesh.count, gl.UNSIGNED_INT, 0);
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, W * SS, H * SS, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      const hit = new Uint8Array(W * H);
      let count = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const row = (H - 1 - y) * SS, col = x * SS;
        let on = 0;
        for (let sy = 0; sy < SS && !on; sy++) {
          const at = ((row + sy) * W * SS + col) * 4;
          for (let sx = 0; sx < SS; sx++) if (bytes[at + sx * 4]) { on = 1; break; }
        }
        if (!on) continue;
        hit[y * W + x] = 1;
        count++;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      return { count, box: count ? [x0, y0, x1, y1] : null, hit };
    };
    const seen = measure(true), all = measure(false);
    // per pixel of the frame, in rows from the top: 2 what can be seen, 1 what is hidden, 0 nothing there
    const cover = new Uint8Array(W * H);
    for (let k = 0; k < cover.length; k++) cover[k] = all.hit[k] ? (seen.hit[k] ? 2 : 1) : 0;
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.colorMask(true, true, true, true, false, false, true, true);
    gl.bindVertexArray(null);
    return { all: all.count, seen: seen.count, box: seen.box, boxAll: all.box, lift, cover };
  }

  // what stands on flat roofs, drawn once it is more than a pixel
  drawRoofs(tiles) {
    const { gl, city } = this;
    const boxes = this.programs.roofBoxes.use();
    this.applyCamera(boxes);
    for (const tile of tiles) {
      if (!tile.roofs) continue;
      boxes.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
      gl.bindVertexArray(tile.roofs.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.roofs.count);
      this.drawn.triangles += tile.roofs.count * 10;
    }
  }

  // the streets' own markings: centre-line dashes and crossing zebras, worked out from the tile's PATH
  // lines and cached on the tile (world/streets.js). Around a hand-built landmark nothing is painted:
  // the same clearing that moved the real buildings aside keeps the paint off the model's ground.
  drawStripes(tiles) {
    const { gl, city } = this;
    const clearances = (this.clearances ??= (() => {
      const list = [];
      for (const landmark of this.landmarks) {
        const radius = landmark.clear || 0;
        if (!radius) continue;
        for (const part of landmark.parts) list.push([part.x, part.y, radius]);
      }
      return list;
    })());
    const stripes = this.programs.stripes.use();
    this.applyCamera(stripes);
    stripes.set('uTime', this.time);
    let drawn = 0;
    for (const tile of tiles) {
      if (!tile.paths) continue;
      if (!tile.stripes) tile.stripes = buildStripes(gl, tile, clearances, { white: this.mark, yellow: this.markYellow, tactile: this.markTactile, bike: this.markBike });
      if (!tile.stripes.count) continue;
      stripes.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
      gl.bindVertexArray(tile.stripes.mesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, tile.stripes.count);
      drawn += tile.stripes.count;
    }
    // the airfields' own paint: runway numbers, piano keys, centre dashes, the taxiways' yellow — from
    // the plan the bake measured, worked out once per field and kept (landmarks/airports.js)
    if (city.scale >= FIELD_PAINT_SCALE) for (const field of this.fieldPaint) {
      if (!field.mesh) {
        const data = buildFieldPaint(field.row.plan, this.groundAt ?? (() => 0), { white: this.mark, yellow: this.markYellow });
        field.count = data.length / 8;
        field.mesh = field.count ? assemble(gl, [
          { data: QUAD, layout: [[0, 2]] },
          { data, stride: 32, layout: [[1, 4, gl.FLOAT, 0], [2, 4, gl.FLOAT, 16]], divisor: 1 },
        ]) : null;
        if (!field.mesh) continue;
      }
      if (!field.count) continue;
      stripes.set('uOffset', [field.origin[0] - city.x, field.origin[1] - city.y]);
      gl.bindVertexArray(field.mesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, field.count);
      drawn += field.count;
    }
    gl.bindVertexArray(null);
    this.drawn.stripes = drawn;
  }

  // the street furniture (life/furniture.js): signals, boards, shelters, barriers, benches, bikes,
  // railings — static instance boxes derived from the tile's PATH lines and cached on the tile, drawn
  // with the moving things' own shader so they light, edge and shade alike. At night the second mesh
  // adds the signal cells' glow.
  drawFurniture(tiles) {
    const { gl, city } = this;
    const boxes = this.programs.lifeBoxes.use();
    this.applyCamera(boxes);
    boxes.set('uWindow', this.window).set('uTime', this.time);
    let drawn = 0, lit = 0;
    for (const tile of tiles) {
      if (!tile.paths) continue;
      if (!tile.furniture) tile.furniture = buildFurniture(gl, tile, (this.clearances ??= this.furnitureClearances()), this.propsColours);
      if (!tile.furniture.count) continue;
      boxes.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
      gl.bindVertexArray(tile.furniture.mesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.furniture.count);
      drawn += tile.furniture.count;
    }
    if (this.night > 0.4) {
      for (const tile of tiles) {
        if (!tile.furniture?.litCount) continue;
        boxes.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
        gl.bindVertexArray(tile.furniture.lit.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.furniture.litCount);
        lit += tile.furniture.litCount;
      }
    }
    // 立面件：阳台、外机、晾衣，挂墙上的盒子，与街具同一只着色器
    if (this.walkActive() || city.scale >= FACADE_SCALE) {
      for (const tile of tiles) {
        if (!tile.facade?.count) continue;
        boxes.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
        gl.bindVertexArray(tile.facade.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.facade.count);
        drawn += tile.facade.count;
      }
    }
    gl.bindVertexArray(null);
    this.drawn.furniture = drawn;
    this.drawn.furnitureLit = lit;
  }

  // what the sun's picture asks of the furniture: the same clearances that keep paint off the landmarks
  furnitureClearances() {
    const list = [];
    for (const landmark of this.landmarks) {
      const radius = landmark.clear || 0;
      if (!radius) continue;
      for (const part of landmark.parts) list.push([part.x, part.y, radius]);
    }
    return list;
  }

  // ---- shadows --------------------------------------------------------------------------------------------
  // The sun's picture: where the camera's light comes from, and the piece of the world the picture
  // must hold for that view (the ground the camera sees, and the height of what stands on it).
  aimLight(tiles) {
    const city = this.city;
    const [sx, sy] = this.shadowLen;                        // the hour's own foot of shadow, per metre of height
    const length = Math.hypot(sx, sy, 1);
    const u = -sx / length, v = -sy / length;               // towards the sun, in the screen's two ground axes, per unit of height
    const rx = (u + v) * Math.SQRT1_2, ry = (v - u) * Math.SQRT1_2;        // the same in the camera's frame
    const dir = [rx * city.cos + ry * city.sin, -rx * city.sin + ry * city.cos, 1 / length];
    const flat = Math.hypot(dir[0], dir[1]);
    const right = [-dir[1] / flat, dir[0] / flat, 0];                        // across the sun's picture, level with the ground
    const up = cross(dir, right);

    const halfU = this.walkActive() ? 200 : this.W / (2 * city.scale) + 64, halfV = this.walkActive() ? 200 : this.H / (2 * city.scale * city.sinPitch) + 64;
    let low = Infinity, high = -Infinity;
    for (const tile of tiles) {
      low = Math.min(low, tile.floor);
      high = Math.max(high, tile.top);
    }
    if (!Number.isFinite(low)) { low = 0; high = TALLEST; }
    const reach = Math.min(TALLEST, high - low + 20) * Math.hypot(sx, sy);   // how far the shade of the tallest thing reaches
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let near = -Infinity, far = Infinity;
    // a point of the screen's ground axes (metres from the camera centre) and a height -> world axes
    const add = (su, sv, z) => {
      const ax = (su + sv) * Math.SQRT1_2, ay = (sv - su) * Math.SQRT1_2;
      const q = [ax * city.cos + ay * city.sin, -ax * city.sin + ay * city.cos, z];
      const x = q[0] * right[0] + q[1] * right[1];
      const y = q[0] * up[0] + q[1] * up[1] + q[2] * up[2];
      const d = q[0] * dir[0] + q[1] * dir[1] + q[2] * dir[2];
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      near = Math.max(near, d); far = Math.min(far, d);
    };
    // whatever shades the visible ground stands towards the sun from it: up and to the left on the screen
    for (const su of [-halfU - reach, halfU]) for (const sv of [-halfV - reach, halfV]) for (const z of [low, high]) add(su, sv, z);
    this.light = { dir, right, up, box: [box[0], box[1], 1 / (box[2] - box[0]), 1 / (box[3] - box[1])], depth: [far, 1 / (near - far)] };
    this.shadowBias = SHADOW_SLACK_M / (near - far);
  }

  // draw the buildings and trees of the tiles as the sun sees them, depth only
  castShadows(tiles, withLife) {
    const { gl, city } = this;
    this.aimLight(tiles);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.colorMask(false, false, false, false);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.GREATER);                  // in the sun's picture the larger depth is the nearer to the sun, as in the scene
    gl.disable(gl.BLEND);
    // empty ground is the farthest thing the sun could see; nothing drawn there shades anything
    gl.clearDepth(0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.clearDepth(1);

    // a texture that is being drawn to must not be bound for reading: the casters do not read it
    gl.activeTexture(gl.TEXTURE0 + SHADOW_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const buildings = this.programs.shadowBuildings.use();
    this.applyCamera(buildings, { shadowMap: false });
    buildings.set('uLift', 0);
    for (const tile of tiles) {
      if (!tile.buildings) continue;
      buildings.set('uProps', this.bind(FIRST_FREE_UNIT, tile.props)).set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
      gl.bindVertexArray(tile.buildings.vao);
      gl.drawElements(gl.TRIANGLES, tile.buildings.count, gl.UNSIGNED_INT, 0);
    }
    this.eachLandmark(buildings, (program, part, z) => {
      program.set('uProps', this.bind(FIRST_FREE_UNIT, part.props)).set('uLift', z).set('uOffset', [part.x - city.x, part.y - city.y]);
      gl.bindVertexArray(part.mesh.vao);
      gl.drawElements(gl.TRIANGLES, part.mesh.count, gl.UNSIGNED_INT, 0);
    });
    if (city.scale >= ROOF_SCALE) {
      const boxes = this.programs.shadowBoxes.use();
      this.applyCamera(boxes, { shadowMap: false });
      for (const tile of tiles) {
        if (!tile.roofs) continue;
        boxes.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
        gl.bindVertexArray(tile.roofs.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.roofs.count);
      }
    }
    if (city.scale >= TREE_SCALE) {
      const runs = this.treeRuns(tiles);
      const trees = this.programs.shadowTrees.use();
      this.applyCamera(trees, { shadowMap: false });
      trees.set('uDetail', city.scale >= this.detailScale ? 1 : 0);
      for (const run of runs) {
        trees.set('uOffset', [run.tile.x0 - city.x, run.tile.y0 - city.y]);
        this.treeRecord(run);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, run.count);
      }
    }
    if (withLife && this.traffic.count) {
      const life = this.programs.shadowLife.use();
      this.applyCamera(life, { shadowMap: false });
      life.set('uOffset', [0, 0]);
      gl.bindVertexArray(this.lifeMesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, this.traffic.count);
    }
    if (withLife && this.planes.count) {                 // the airliners shade the aprons as anything else
      const life = this.programs.shadowLife.use();
      this.applyCamera(life, { shadowMap: false });
      life.set('uOffset', [0, 0]);
      gl.bindVertexArray(this.planeMesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, this.planes.count);
    }
    // 街具与立面件也接影：交通灯、候车亭、阳台和树一样，在太阳的画里占一个位置
    if (withLife && (this.walkActive() || city.scale >= PROPS_SCALE)) {
      const props = this.programs.shadowLife.use();
      this.applyCamera(props, { shadowMap: false });
      for (const tile of tiles) {
        if (!tile.furniture?.count) continue;
        props.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
        gl.bindVertexArray(tile.furniture.mesh.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.furniture.count);
      }
    }
    if (withLife && (this.walkActive() || city.scale >= FACADE_SCALE)) {
      const props = this.programs.shadowLife.use();
      this.applyCamera(props, { shadowMap: false });
      for (const tile of tiles) {
        if (!tile.facade?.count) continue;
        props.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
        gl.bindVertexArray(tile.facade.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, tile.facade.count);
      }
    }
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
    // the scene pass sets its own framebuffer, depth range and colour masks
  }

  // ---- what moves -------------------------------------------------------------------------------------------
  // where everything is at this moment, and its boxes uploaded
  updateLife(tiles) {
    const { gl, city, W, H } = this;
    const walking = this.walkActive();
    // heads: at night the lamps' glowing heads alone, from far enough out that a pole would be a mystery
    const which = walking ? { cars: true, boats: true, lake: true, people: true, lamps: true, heads: true, lit: this.night > 0.4, rain: this.rain > 0.5 }
      : { cars: city.scale >= CAR_SCALE, boats: true, lake: city.scale >= LAKE_BOAT_SCALE, people: city.scale >= PERSON_SCALE,
          lamps: city.scale >= 1.1, heads: this.night > 0.4 && city.scale >= 0.4, lit: this.night > 0.4, rain: this.rain > 0.5 };
    this.drawn.life = this.traffic.place(tiles, this.time, city, { W, H, scale: city.scale }, which, this.trafficColours);
    if (walking) this.walk.place(this.traffic, this.trafficColours);   // the player walks among them
    this.planes.place(city, this.time, { scale: city.scale });          // the airliners of the airports in view
    this.lampHeads = this.traffic.lampHeads;                           // for the pools of light the lamps cast
    this.lampCount = this.traffic.lampCount;
    // what the water answers at night: the lamps near the camera, then the beacons of the towers
    const blinkOn = (this.time * 0.5) % 1 <= 0.4;
    let lights = 0;
    for (let k = 0; k < this.lampCount && lights < 72; k++) {
      this.lights.set([this.lampHeads[k * 3], this.lampHeads[k * 3 + 1], this.lampHeads[k * 3 + 2], k * 0.618], lights * 4);
      lights++;
    }
    if (this.night > 0.4 && blinkOn) for (const b of this.beaconList ?? []) {
      if (lights >= 72) break;
      this.lights.set([b[0] - city.x, b[1] - city.y, b[2], 3.3], lights * 4);
      lights++;
    }
    if (this.night > 0.4) for (let k = 0; k + 2 < this.planes.nightLights.length && lights < 72; k += 3) {
      this.lights.set([this.planes.nightLights[k] - city.x, this.planes.nightLights[k + 1] - city.y, this.planes.nightLights[k + 2], 5.1], lights * 4);
      lights++;
    }
    this.lightCount = this.night > 0.4 ? lights : 0;
    const { count, people, boxes, folks } = this.traffic;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lifeMesh.buffers[1]);
    gl.bufferData(gl.ARRAY_BUFFER, count ? boxes.subarray(0, count * RECORD) : new Float32Array(0), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.folkMesh.buffers[1]);
    gl.bufferData(gl.ARRAY_BUFFER, people ? folks.subarray(0, people * RECORD) : new Float32Array(0), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.planeMesh.buffers[1]);
    gl.bufferData(gl.ARRAY_BUFFER, this.planes.count ? this.planes.boxes.subarray(0, this.planes.count * RECORD) : new Float32Array(0), gl.DYNAMIC_DRAW);
  }

  drawLife() {
    const { gl } = this;
    const boxes = this.programs.lifeBoxes.use();
    this.applyCamera(boxes);
    boxes.set('uWindow', this.window).set('uOffset', [0, 0]).set('uTime', this.time);   // 街具刚用过 uOffset：车和人带的是世界米
    for (const [mesh, count] of [[this.lifeMesh, this.traffic.count], [this.folkMesh, this.traffic.people], [this.planeMesh, this.planes.count]]) {
      if (!count) continue;
      gl.bindVertexArray(mesh.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, count);
    }
  }

  // ---- trees ----------------------------------------------------------------------------------------------
  // the trees of the tiles in view, one run per 250 m cell, leaving out the cells that cannot be seen
  treeRuns(tiles) {
    const { city, W, H } = this;
    const cellM = this.treeCell, half = cellM * Math.SQRT1_2;
    const walking = this.walkActive();
    const margin = 14 * city.scale + 2;
    const limitU = W / 2 + half * city.scale + margin;
    const limitV = H / 2 + half * city.scale + margin + 16 * city.scale * city.cosPitch;
    const runs = [];
    for (const tile of tiles) {
      if (!tile.trees) continue;
      const { cells, starts } = tile.trees;
      for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) {
        const a = starts[cy * cells + cx], b = starts[cy * cells + cx + 1];
        if (a === b) continue;
        const cxw = tile.x0 + (cx + 0.5) * cellM, cyw = tile.y0 + (cy + 0.5) * cellM;
        if (walking) {
          if (Math.hypot(cxw - city.x, cyw - city.y) > 620 + half) continue;
        } else {
          const c = city.axes(cxw, cyw);
          if (Math.abs(c.u) * city.scale > limitU || Math.abs(c.v) * city.sinPitch * city.scale > limitV) continue;
        }
        runs.push({ tile, a, count: b - a });
      }
    }
    return runs;
  }

  // point the tree attributes at one cell's run of 16-byte records
  treeRecord(run) {
    const { gl } = this;
    gl.bindVertexArray(run.tile.treeMesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, run.tile.treeMesh.buffers[1]);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 16, run.a * 16);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 16, run.a * 16 + 12);
  }

  drawTrees(tiles) {
    const { gl, city } = this;
    const runs = this.treeRuns(tiles);
    if (!runs.length) return;
    const walking = this.walkActive();
    const trees = this.programs.trees.use();
    this.applyCamera(trees);
    trees.set('uTime', this.time)
      .set('uSpecies', this.species)
      .set('uBark', this.bark)
      .set('uBarkPale', this.barkPale)
      .set('uDetail', city.scale >= this.detailScale ? 1 : 0);
    // 0 面向屏幕的冠，1 树干，2 冠的第二片（与第一片成十字）——近了才立，远看一片就够
    const parts = [0];
    if (walking || city.scale >= this.detailScale) parts.push(1);
    if (walking || city.scale >= 1.5) parts.push(2);
    for (const part of parts) {
      trees.set('uPart', part);
      for (const run of runs) {
        trees.set('uOffset', [run.tile.x0 - city.x, run.tile.y0 - city.y]);
        this.treeRecord(run);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, run.count);
      }
    }
    this.drawn.trees = runs.reduce((sum, run) => sum + run.count, 0);
  }

  // the chain brands' flags: each shop's board painted with its brand's own picture
  drawBrands(tiles, { throughWalls = false } = {}) {
    const { gl, city } = this;
    const shops = tiles.filter(tile => tile.brandDraws);
    if (!shops.length) return;
    if (!this.brandTextures) this.brandTextures = brandTextures(gl);
    const brands = this.programs.brands.use();
    this.applyCamera(brands);
    brands.set('uMark', BRAND_UNIT);
    let drawn = 0;
    for (const tile of shops) {
      for (const draw of tile.brandDraws) {
        gl.activeTexture(gl.TEXTURE0 + BRAND_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, this.brandTextures.textures[draw.brand]);
        brands.set('uOffset', [tile.x0 - city.x, tile.y0 - city.y]);
        gl.bindVertexArray(draw.mesh.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, draw.count);
        drawn += draw.count;
      }
    }
    if (throughWalls) gl.enable(gl.DEPTH_TEST);
    this.drawn.brands = drawn;
  }
}

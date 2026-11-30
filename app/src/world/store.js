// What the app draws: the overview package, plus the 1 km tiles that are in view.
// Tiles are fetched the first time they are needed and kept; when the cache is full the ones used
// longest ago are let go. Where a file is fetched from the city says (world/source.js): by the manifest
// of the city, which names every file of it.
import { PROP_COLS, TERRAIN_RINGS, innerGrid, loadContainer, readBase, readBoxes, readBrands, readBuildings, readCells, readFacades, readGrid, readMassing, readMesh, readNodes, readPaths, readPlaces, readRibbons, readSites, readTrees, surfaceOn } from './data.js';

export const DISTRICT_SCALE = 0.125;    // from this zoom up (1 pixel under 8 m) real outlines replace the overview
export const BOX_SCALE = 0.04;          // from this zoom up the overview draws its boxes (1 pixel under 25 m)
export const TREE_SCALE = 0.4;          // from this zoom up trees are drawn one by one (a crown is a pixel or more)
export const SHADOW_SCALE = 0.125;      // from this zoom up shadows are drawn; farther out they are under a pixel
export const LIFE_SCALE = 0.3;           // from this zoom up boats are drawn; cars from 1.2, the lake's own boats from 0.8, people from 5
export const ROOF_SCALE = 0.6;          // from this zoom up what stands on flat roofs is drawn; farther out it is under a pixel
export const TALLEST = 420;             // metres; anything higher would be a surprise
const CAPACITY = 300;                   // tiles kept on the GPU
const SOLID_CELL_M = 5;                 // the collision raster's square, in metres (the walking view)

// ---- meshes and textures ----------------------------------------------------------------------------------------
export function gridMesh(gl, nx, ny) {
  const points = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    points[(j * nx + i) * 2] = i;
    points[(j * nx + i) * 2 + 1] = j;
  }
  const index = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let o = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    index.set([a, c, b, b, c, d], o);
    o += 6;
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, buffers: [vbo, ibo], count: index.length };
}

export function floatTexture(gl, width, height, data) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, height, 0, gl.RED, gl.FLOAT, data);
  nearest(gl);
  return texture;
}

export function byteTexture(gl, width, height, data, channels = 1) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  const format = channels === 1 ? gl.RED : channels === 2 ? gl.RG : gl.RGBA;
  gl.texImage2D(gl.TEXTURE_2D, 0, channels === 1 ? gl.R8 : gl.RG8, width, height, 0, format, gl.UNSIGNED_BYTE, data);
  nearest(gl);
  return texture;
}

function nearest(gl) {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

// Assemble the buffers of a draw on a vertex array.
// A part is { data, layout, divisor }, with one interleaved record per vertex or per instance.
//   layout: [[location, floats], ...]                one record of floats; the attributes follow each other
//   layout: [[location, size, type, byteOffset], ...] with `stride` in bytes; for records that hold bytes too
export function assemble(gl, parts, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];
  for (const part of parts) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, part.data, gl.STATIC_DRAW);
    const stride = part.stride ?? part.layout.reduce((sum, entry) => sum + entry[1], 0) * 4;
    let floatAt = 0;
    for (const entry of part.layout) {
      const location = entry[0];
      let size, type, offset;
      if (part.stride) {
        [size, type, offset] = entry.slice(1);
      } else {
        size = entry[1];
        type = gl.FLOAT;
        offset = floatAt * 4;
        floatAt += size;
      }
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, type, false, stride, offset);
      gl.vertexAttribDivisor(location, part.divisor || 0);
    }
    buffers.push(buffer);
  }
  let count = 0;
  if (indices) {
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    buffers.push(ibo);
    count = indices.length;
  }
  gl.bindVertexArray(null);
  return { vao, buffers, count };
}

const release = (gl, object) => {
  if (!object) return;
  gl.deleteVertexArray(object.vao);
  object.buffers.forEach(buffer => gl.deleteBuffer(buffer));
};

// the unit box the overview's cells and the rooftop boxes are drawn with: a top and four walls, as a triangle list
function unitBox() {
  const out = [];
  const quad = (corners, normal) => {
    for (const k of [0, 1, 2, 0, 2, 3]) out.push(...corners[k], normal[0], normal[1]);
  };
  quad([[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [0, 0]);
  quad([[1, -1, 0], [1, 1, 0], [1, 1, 1], [1, -1, 1]], [1, 0]);
  quad([[-1, 1, 0], [-1, -1, 0], [-1, -1, 1], [-1, 1, 1]], [-1, 0]);
  quad([[1, 1, 0], [-1, 1, 0], [-1, 1, 1], [1, 1, 1]], [0, 1]);
  quad([[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1]], [0, -1]);
  return new Float32Array(out);
}

export const UNIT_BOX = unitBox();

// a square from -1 to 1, as a strip of four vertices
export const UNIT_SQUARE = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);

// The walking view's collision raster of one tile: a byte per SOLID_CELL_M square, 1 where a walker or a
// car cannot be — inside a building, or on open water. The buildings come as their district-tier mesh,
// whose roofs cover each building's own ground (a wall's normal is a full unit vector and casts no area);
// the water as its ground mesh, whose every triangle is water. Beside the bytes, `roof` holds for every
// square a building stands on how high that building reaches (decimetres, 0 where none): the walking
// camera reads it, to pass over a low wall and stop short of a tall one instead of pulling in on
// footprints alone.
function solidRaster(size, buildings, water) {
  const n = Math.ceil(size / SOLID_CELL_M);
  const bytes = new Uint8Array(n * n);
  const roof = new Uint16Array(n * n);
  const fill = (ax, ay, bx, by, cx, cy, h) => {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) return;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx) / SOLID_CELL_M)), maxX = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx) / SOLID_CELL_M));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy) / SOLID_CELL_M)), maxY = Math.min(n - 1, Math.floor(Math.max(ay, by, cy) / SOLID_CELL_M));
    for (let row = minY; row <= maxY; row++) {
      const py = (row + 0.5) * SOLID_CELL_M;
      for (let col = minX; col <= maxX; col++) {
        const px = (col + 0.5) * SOLID_CELL_M;
        const w0 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
        const w1 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
        const w2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
        if ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0)) {
          bytes[row * n + col] = 1;
          if (h > roof[row * n + col]) roof[row * n + col] = h;
        }
      }
    }
  };
  const mark = (vertices, indices, stride, wanted, height) => {
    for (let k = 0; k + 2 < indices.length; k += 3) {
      const a = indices[k] * stride, b = indices[k + 1] * stride, c = indices[k + 2] * stride;
      if (wanted && !wanted(a, b, c, vertices)) continue;
      fill(vertices[a], vertices[a + 1], vertices[b], vertices[b + 1], vertices[c], vertices[c + 1], height ? height(a, vertices) : 0);
    }
  };
  if (buildings && buildings.indices.length) {
    const v = buildings.vertices, props = buildings.props;
    mark(v, buildings.indices, 6, (a, b, c, verts) => {
      if (props && props[verts[a + 5] * PROP_COLS + 8] >= 32) return false;   // a landmark built by hand stands here instead
      const nx = verts[a + 3], ny = verts[a + 4];
      return nx * nx + ny * ny < 0.9;   // a roof, flat or pitched: a wall projects to a line, not an area
    }, (a, verts) => {
      const b = verts[a + 5] * PROP_COLS;   // this corner's building: base z plus its height, in decimetres
      return Math.min(6553, props[b] + props[b + 1]) * 10;
    });
  }
  if (water && water.indices.length) mark(water.vertices, water.indices, 5, null);
  return { n, cell: SOLID_CELL_M, bytes, roof };
}

export class World {
  constructor(gl, index, city) {
    this.gl = gl;
    this.index = index;
    // how far each class of ground lies above the terrain it is drawn on (the bake's LIFT)
    this.lifts = Object.fromEntries(Object.entries(index.groundClasses).map(([id, info]) => [Number(id), info.lift]));
    this.city = city;           // says whether a file is part of the city, and where it is fetched from
    this.overview = null;
    this.tiles = new Map();        // "x_y" -> tile
    this.pending = new Map();
    this.clock = 0;
  }

  get loaded() { return this.tiles.size; }

  // the height of the ground at a point of the world: read from the tile that holds it when that tile is
  // loaded, smoothly between its grid points; otherwise from the overview's coarse grid
  groundAt(x, y) {
    const { index } = this, size = index.tileSize;
    const tx = Math.floor(x / size) - index.ix0, ty = Math.floor(y / size) - index.iy0;
    const tile = this.tiles.get(`${tx}_${ty}`);
    if (tile && tile.grid) {
      const g = tile.grid, fx = (x - g.x0) / g.cell, fromSouth = (y - g.y0) / g.cell;
      const i = Math.min(g.nx - 2, Math.max(0, Math.floor(fx))), j = Math.min(g.ny - 2, Math.max(0, Math.floor(fromSouth)));
      const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fromSouth - j));
      const h = (a, b) => g.heights[(g.ny - 1 - b) * g.nx + a];        // row 0 of the grid is the northern edge
      // read the way the mesh is drawn (gridMesh): a cell is two triangles, a-c-b and b-c-d, with a
      // south-west, b south-east, c north-west and d north-east; the bake stands everything on this surface
      const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
      return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    }
    const o = this.overview;
    if (!o) return 0;
    const g = o.grid;
    const i = Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.x0) / g.cell)));
    const j = Math.min(g.ny - 1, Math.max(0, Math.floor((g.y0 + g.ny * g.cell - y) / g.cell)));
    return g.heights[j * g.nx + i];
  }

  async loadOverview() {
    const sections = await loadContainer(this.city.url('overview.bin'));
    const gl = this.gl;
    const grid = readGrid(sections.GRID);
    const cells = readMassing(sections.MASS);
    const cover = readCells(sections.LCV, 1);
    const built = readCells(sections.URB, 2);
    const ribbons = sections.RIBA ? readRibbons(sections.RIBA, (x, y) => surfaceOn(grid, x, y), this.lifts) : null;
    this.overview = {
      grid,
      mesh: gridMesh(gl, grid.nx, grid.ny),
      heights: floatTexture(gl, grid.nx, grid.ny, Float32Array.from(grid.heights)),
      boxes: assemble(gl, [
        { data: UNIT_BOX, layout: [[0, 3], [1, 2]] },
        { data: cells, layout: [[2, 4], [3, 4]], divisor: 1 },
      ]),
      cells: cells.length / 8,
      cover: { ...cover, texture: byteTexture(gl, cover.nx, cover.ny, cover.bytes) },
      built: { ...built, texture: byteTexture(gl, built.nx, built.ny, built.bytes, 2) },
      ribbons: ribbons && ribbons.indices.length ? assemble(gl, [
        { data: ribbons.vertices, layout: [[0, 4], [1, 4]] },
      ], ribbons.indices) : null,
    };
  }

  // the tiles a camera can see, nearest first
  visible(camera) {
    const { index } = this;
    const halfW = camera.width / (2 * camera.scale) + 720;
    const halfV = camera.height / (2 * camera.scale) + 720;
    const top = TALLEST * camera.cosPitch / camera.sinPitch;   // how far up the screen the top of a tall building reaches
    const size = index.tileSize;
    const out = [];
    for (let ty = 0; ty < index.ny; ty++) {
      for (let tx = 0; tx < index.nx; tx++) {
        const x0 = (index.ix0 + tx) * size, y0 = (index.iy0 + ty) * size;
        const corners = [[x0, y0], [x0 + size, y0], [x0, y0 + size], [x0 + size, y0 + size]].map(([x, y]) => camera.axes(x, y));
        const us = corners.map(c => c.u), vs = corners.map(c => c.v);
        if (Math.max(...us) < -halfW || Math.min(...us) > halfW || Math.max(...vs) < -halfV || Math.min(...vs) > halfV + top) continue;
        const mid = camera.axes(x0 + size / 2, y0 + size / 2);
        out.push({ tx, ty, x0, y0, distance: Math.hypot(mid.u, mid.v) });
      }
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  // the tiles within a radius of a point (the walking view's camera), nearest first
  visibleAround(camera, radius) {
    const { index } = this;
    const size = index.tileSize;
    const tx0 = Math.floor(camera.x / size) - index.ix0, ty0 = Math.floor(camera.y / size) - index.iy0;
    const span = Math.ceil(radius / size);
    const out = [];
    for (let ty = Math.max(0, ty0 - span); ty <= Math.min(index.ny - 1, ty0 + span); ty++) {
      for (let tx = Math.max(0, tx0 - span); tx <= Math.min(index.nx - 1, tx0 + span); tx++) {
        const x0 = (index.ix0 + tx) * size, y0 = (index.iy0 + ty) * size;
        const nearestX = Math.max(x0, Math.min(camera.x, x0 + size)), nearestY = Math.max(y0, Math.min(camera.y, y0 + size));
        const distance = Math.hypot(nearestX - camera.x, nearestY - camera.y);
        if (distance > radius) continue;
        out.push({ tx, ty, x0, y0, distance: Math.hypot(x0 + size / 2 - camera.x, y0 + size / 2 - camera.y) });
      }
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  // the tile that holds a point of the world, or null
  tileAt(x, y) {
    const { index } = this, size = index.tileSize;
    const tx = Math.floor(x / size) - index.ix0, ty = Math.floor(y / size) - index.iy0;
    return this.tiles.get(`${tx}_${ty}`) ?? null;
  }

  // 1 where a walker or a car cannot go: inside a building, or on open water. Read off the tile's
  // collision raster (SOLID_CELL_M squares), which buildTile fills from the buildings' roofs and the water.
  solidAt(x, y) {
    const tile = this.tileAt(x, y);
    const raster = tile?.solid;
    if (!raster) return 0;
    const col = Math.floor((x - tile.x0) / SOLID_CELL_M), row = Math.floor((y - tile.y0) / SOLID_CELL_M);
    if (col < 0 || row < 0 || col >= raster.n || row >= raster.n) return 0;
    return raster.bytes[row * raster.n + col];
  }

  // how high the building standing over a point reaches, 0 where nothing does (the walking camera probes
  // this along its boom: a low wall lets the eye pass over, a tall one pulls the boom in). Water has no
  // height, so the camera may hang over it even where a walker may not set foot.
  roofAt(x, y) {
    const tile = this.tileAt(x, y);
    const raster = tile?.solid;
    if (!raster || !raster.roof) return 0;
    const col = Math.floor((x - tile.x0) / SOLID_CELL_M), row = Math.floor((y - tile.y0) / SOLID_CELL_M);
    if (col < 0 || row < 0 || col >= raster.n || row >= raster.n) return 0;
    return raster.roof[row * raster.n + col] / 10;
  }

  // the nearest walkable line of the road network to a point (the walking view's roads to drive on):
  // -> { tile, line, s, x, y, z, tx, ty } at the nearest point of the nearest line, or null.
  // `exclude` leaves one line out; `nearZ` keeps only lines that pass near this height, so that a car
  // under a viaduct does not take the deck's height for its own.
  roadsNear(x, y, radius = 60, classes = [5, 6, 7, 8, 9, 10], exclude = null, nearZ = null) {
    const { index } = this, size = index.tileSize;
    const tx0 = Math.floor(x / size) - index.ix0, ty0 = Math.floor(y / size) - index.iy0;
    const span = Math.ceil(radius / size) + 1;
    let best = null;
    const test = (tile, line) => {
      if (line === exclude || !classes.includes(line.cls)) return;
      const pts = line.points, n = pts.length / 4;
      for (let i = 0; i < n - 1; i++) {
        const a = i * 4, b = a + 4;
        const ax = tile.x0 + pts[a], ay = tile.y0 + pts[a + 1], bx = tile.x0 + pts[b], by = tile.y0 + pts[b + 1];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (len2 || 1)));
        const px = ax + dx * t, py = ay + dy * t;
        const d = Math.hypot(px - x, py - y);
        if (d < radius && (!best || d < best.d)) {
          const z = pts[a + 2] + (pts[b + 2] - pts[a + 2]) * t;
          if (nearZ !== null && Math.abs(z - nearZ) > 4) continue;
          const tx = len2 > 1e-6 ? dx / Math.sqrt(len2) : 1, ty = len2 > 1e-6 ? dy / Math.sqrt(len2) : 0;
          const s = pts[a + 3] + (pts[b + 3] - pts[a + 3]) * t;
          best = { tile, line, s, x: px, y: py, z, tx, ty, d };
        }
      }
    };
    for (let ty = Math.max(0, ty0 - span); ty <= Math.min(index.ny - 1, ty0 + span); ty++) {
      for (let tx = Math.max(0, tx0 - span); tx <= Math.min(index.nx - 1, tx0 + span); tx++) {
        const tile = this.tiles.get(`${tx}_${ty}`);
        if (!tile?.paths) continue;
        for (const line of tile.paths) {
          const cx = tile.x0 + line.cx, cy = tile.y0 + line.cy;
          if (Math.hypot(cx - x, cy - y) > line.reach + radius) continue;
          test(tile, line);
        }
      }
    }
    return best;
  }

  // start fetching what is missing, a few at a time
  // the tiles a pose of the camera can see, nearest first: the destination of a flight, while it is on its way.
  // A pose is the camera's { x, y, scale, pitch, yaw }; the frame's size and the projecting come from the camera.
  viewOf(pose, camera) {
    return this.visible({ x: pose.x, y: pose.y, scale: pose.scale, width: camera.width, height: camera.height,
                          sinPitch: Math.sin(pose.pitch), cosPitch: Math.cos(pose.pitch), axes: (x, y) => camera.about(pose.x, pose.y, x, y) });
  }

  // While a flight is on, only what its destination needs is asked for (D071): what the flight passes over would
  // be out of date before it arrives, and the overview is drawn under it meanwhile. What was asked for before
  // and is of no use there is let go, so that it stops taking bandwidth.
  beginFlight(view) {
    this.flightTarget = new Set(view.map(tile => `${tile.tx}_${tile.ty}`));
    for (const [key, entry] of this.pending) {
      if (!this.flightTarget.has(key)) {
        entry.abort?.();
        this.pending.delete(key);
      }
    }
  }

  endFlight() {
    this.flightTarget = null;
  }

  request(visible, budget = 6) {
    let started = 0;
    for (const tile of visible) {
      const key = `${tile.tx}_${tile.ty}`;
      if (this.tiles.has(key) || this.pending.has(key)) continue;
      if (this.flightTarget && !this.flightTarget.has(key)) continue;
      const name = `tiles/b/${key}.bin`;
      if (!this.city.has(name)) continue;           // nothing was baked for this square (open water, beyond the region)
      if (started >= budget) break;
      const entry = { key, tx: tile.tx, ty: tile.ty };
      const controller = new AbortController();
      entry.abort = () => controller.abort();
      this.pending.set(key, entry);
      started++;
      loadContainer(this.city.url(name), controller.signal)
        .then(sections => { entry.sections = sections; })
        .catch(error => { if (!controller.signal.aborted) entry.error = error; });
    }
  }

  // move finished downloads onto the GPU
  upload(budget = 3) {
    const gl = this.gl;
    let done = 0;
    for (const [key, entry] of this.pending) {
      if (!entry.sections && !entry.error) continue;
      this.pending.delete(key);
      if (entry.error) continue;
      this.tiles.set(key, this.buildTile(key, entry.tx, entry.ty, entry.sections));
      done++;
      if (done >= budget) break;
    }
    while (this.tiles.size > CAPACITY) {
      const oldest = [...this.tiles.values()].sort((a, b) => a.used - b.used)[0];
      this.discard(oldest);
      this.tiles.delete(oldest.key);
    }
  }

  buildTile(key, tx, ty, sections) {
    const gl = this.gl;
    const size = this.index.tileSize;
    const tile = { key, x0: (this.index.ix0 + tx) * size, y0: (this.index.iy0 + ty) * size, used: ++this.clock };
    const buildings = sections.BLDB ? readBuildings(sections.BLDB) : null;
    if (sections.TERR) {
      // the tile's grid, and the wider lattice around it that the height of the ground beyond the tile is read from
      tile.lattice = readGrid(sections.TERR);
      tile.grid = innerGrid(tile.lattice, TERRAIN_RINGS);
      tile.heights = floatTexture(gl, tile.grid.nx, tile.grid.ny, Float32Array.from(tile.grid.heights));
      // the height of the ground at a point of the world, as the bake read it (the same lattice, read the same way)
      tile.surfaceAt = (x, y) => surfaceOn(tile.lattice, x, y);
      if (!this.tileMesh || this.tileMesh.nx !== tile.grid.nx || this.tileMesh.ny !== tile.grid.ny) {
        release(gl, this.tileMesh);
        this.tileMesh = { ...gridMesh(gl, tile.grid.nx, tile.grid.ny), nx: tile.grid.nx, ny: tile.grid.ny };
      }
    }
    if (sections.BASE) tile.base = byteTexture(gl, 32, 32, readBase(sections.BASE));
    if (buildings && buildings.indices.length) {
      tile.buildings = assemble(gl, [{ data: buildings.vertices, layout: [[0, 3], [1, 2], [2, 1]] }], buildings.indices);
      tile.props = floatTexture(gl, PROP_COLS, buildings.buildings, buildings.props);
      if (sections.FCLD) {
        const facades = readFacades(sections.FCLD);
        if (facades.byteLength) {
          tile.facade = assemble(gl, [
            { data: UNIT_BOX, layout: [[0, 3], [1, 2]] },
            { data: facades, stride: 48, layout: [[2, 4, gl.FLOAT, 0], [3, 4, gl.FLOAT, 16], [4, 4, gl.FLOAT, 32]], divisor: 1 },
          ]);
          tile.facade.count = facades.byteLength / 48;
        }
      }
    }
    if (sections.NODE) tile.nodes = readNodes(sections.NODE);
    if (sections.SITE) tile.sites = readSites(sections.SITE);
    if (sections.ROOF) {
      const boxes = readBoxes(sections.ROOF);
      if (boxes.length) {
        tile.roofs = assemble(gl, [{ data: UNIT_BOX, layout: [[0, 3], [1, 2]] }, { data: boxes, layout: [[2, 4], [3, 4]], divisor: 1 }]);
        tile.roofs.count = boxes.length / 8;
      }
    }
    tile.ground = {};
    let waterMesh = null;
    for (const [name, id] of [['water', 'WATR'], ['road', 'ROAD'], ['land', 'LAND'], ['deck', 'DECK']]) {
      if (!sections[id]) continue;
      // water, roads and land lie on the ground, a lift above it by their class; a deck keeps the height it was given
      const mesh = readMesh(sections[id], id === 'DECK' ? null : (x, y, cls) => Math.fround(tile.surfaceAt(tile.x0 + x, tile.y0 + y) + (this.lifts[cls] ?? 0.02)));
      if (id === 'WATR') waterMesh = mesh;
      if (mesh.indices.length) tile.ground[name] = assemble(gl, [{ data: mesh.vertices, layout: [[0, 3], [1, 1], [2, 1]] }], mesh.indices);
    }
    // where a walker cannot go: the buildings' roofs laid on a coarse grid, and the open water. The water's
    // own mesh carries heights the raster does not want, so it is read once more flat of them.
    tile.solid = solidRaster(size, buildings, waterMesh ?? (sections.WATR ? readMesh(sections.WATR, () => 0) : null));
    if (sections.TREE) {
      const trees = readTrees(sections.TREE, (x, y) => Math.fround(tile.surfaceAt(tile.x0 + x, tile.y0 + y)));
      if (trees.count) {
        tile.trees = trees;
        tile.treeMesh = assemble(gl, [
          { data: UNIT_SQUARE, layout: [[0, 2]] },
          { data: trees.records, stride: 16, layout: [[1, 4, gl.FLOAT, 0], [2, 4, gl.UNSIGNED_BYTE, 12]], divisor: 1 },
        ]);
      }
    }
    if (sections.PLCE) tile.places = readPlaces(sections.PLCE);
    if (sections.PATH) tile.paths = readPaths(sections.PATH);
    if (sections.BRND) {
      const shops = readBrands(sections.BRND);
      if (shops.count) {
        // 按品牌分组：每种品牌一次绘制、一张自己的招牌画
        const byBrand = new Map();
        for (let k = 0; k < shops.count; k++) {
          const brand = shops.records[k * 16 + 14];
          if (!byBrand.has(brand)) byBrand.set(brand, []);
          byBrand.get(brand).push(shops.records.slice(k * 16, k * 16 + 16));
        }
        tile.brandDraws = [...byBrand.entries()].map(([brand, records]) => {
          const flat = new Uint8Array(records.length * 16);
          records.forEach((rec, i) => flat.set(rec, i * 16));
          return {
            brand,
            mesh: assemble(gl, [
              { data: UNIT_SQUARE, layout: [[0, 2]] },
              { data: flat, stride: 16, layout: [[1, 3, gl.FLOAT, 0], [2, 4, gl.UNSIGNED_BYTE, 12]], divisor: 1 },
            ]),
            count: records.length,
          };
        });
      }
    }
    // how high and how low the tile reaches: what the sun's picture must hold
    tile.floor = tile.grid ? tile.grid.heights.reduce((min, h) => Math.min(min, h), Infinity) : 0;
    tile.top = tile.grid ? tile.grid.heights.reduce((max, h) => Math.max(max, h), -Infinity) : 0;
    if (tile.props) {
      for (let k = 0; k < tile.props.length; k += PROP_COLS) tile.top = Math.max(tile.top, tile.props[k] + tile.props[k + 1]);
      tile.top += 4;                     // room for what stands on the roofs
    }
    return tile;
  }

  discard(tile) {
    const gl = this.gl;
    release(gl, tile.buildings);
    release(gl, tile.roofs);
    (tile.brandDraws || []).forEach(draw => release(gl, draw.mesh));
    Object.values(tile.ground).forEach(mesh => release(gl, mesh));
    release(gl, tile.treeMesh);
    if (tile.stripes) release(gl, tile.stripes.mesh);   // the streets' own markings (world/streets.js)
    if (tile.furniture) { release(gl, tile.furniture.mesh); release(gl, tile.furniture.lit); }   // 街具（life/furniture.js）
    release(gl, tile.facade);             // 立面件（阳台、外机、晾衣）
    for (const name of ['heights', 'base', 'props']) if (tile[name]) gl.deleteTexture(tile[name]);
  }
}

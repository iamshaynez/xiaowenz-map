// The city's facilities (data/baked/<id>/facilities.json, written by pixelcity.facilities): the
// structures the map only names with a tag, that make one district look like itself — a stadium's
// bowl and its floodlights, a ferris wheel, a chimney, a cooling tower, a silo, and the spire of a
// church or the dome of a mosque over the building the map marked religious. Each is assembled from
// the same solids the hand-built landmarks use (kits.js), drawn by the same shader, standing where
// the map says, at the size the map says.
//
// The list this returns rides with the landmarks' own draw passes (render/city.js eachLandmark): the
// same light, the same shadows, the same air. A church or a mosque is a crown, not a building: its
// part carries `roof: true`, and the draw stands it on the mapped building's roofline rather than on
// the ground.
import { assemble, floatTexture } from '../world/store.js';
import { Kit } from './kits.js';

// what the models call their materials, as palette indices — the landmarks' own ROLES
const ROLES = { stone: 'stone_pale', tile: 'tile_dark', wall: 'whitewash_aged', wood: 'wood_dark', metal: 'metal_pale', red: 'temple_red',
  steel: 'metal_dark', deck: 'rail', concrete: 'concrete_grey', white: 'panel_white', grass: 'pitch', glass: 'glass_blue',
  brick: 'brick_red', cream: 'plaster_cream', gold: 'gild', grey: 'concrete_grey', silver: 'metal_pale', dark: 'window_dark', roof: 'roof_flat_grey' };

// ---- the models, each returning a Kit standing on the origin, foot at z = 0 ------------------------

// A stadium's bowl around the pitch the ground already draws: stands rising outward, and — for a real
// stadium, not a school's playground (the map often tags both leisure=stadium) — a thin roof ring over
// the long sides and a floodlight mast at each corner. rx, ry: the pitch's half axes.
function stadium(c, { rx = 45, ry = 70 }) {
  const k = new Kit();
  const tier = k.part(c.concrete, c.white), steel = k.part(c.steel, c.steel), roof = k.part(c.metal, c.silver);
  const major = ry >= 55;                                  // 黄龙 this size; a school field is not
  const steps = major ? 7 : 3, rise = major ? 3.4 : 1.6, run = 5;
  let rA = rx + 4, rB = ry + 4, z = 0;
  for (let i = 0; i < steps; i++) {
    z += rise;
    k.ring(tier, 0, 0, rA, z, rA + run, z, 40);            // the tread, a flat ring at this step's height
    k.ring(tier, 0, 0, rB, z, rB + run, z, 40);
    k.prism(tier, 0, 0, z - rise, z, rA + run, 40);        // the riser below it
    k.prism(tier, 0, 0, z - rise, z, rB + run, 40);
    rA += run; rB += run;
  }
  if (major) {
    // the roof: a thin ring over the stands on the two long sides, held off the seats; the pitch
    // itself stays open to the sky
    k.ring(roof, 0, 0, rB - 4, z + 11, rB + 6, z + 13, 40);
    // four floodlight masts at the corners of the bowl, each with a rack of lamps
    const mastZ = z + 16;
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = sx * (rA + 8), y = sy * (rB * 0.62);
      k.box(steel, x, y, 0, 0.7, 0.7, mastZ);
      k.box(steel, x, y, mastZ, 3.4, 0.9, 2.2);
    }
  }
  return k;
}

// A ferris wheel: four legs and a crossbeam carrying the axle, a rim of straight segments two faces
// wide, spokes every other segment, cabins hung between the faces. The wheel's own radius is what the
// map's outline said (rx); the frame stands a touch higher than the axle needs.
function ferrisWheel(c, { rx = 26 }) {
  const k = new Kit();
  const steel = k.part(c.steel, c.steel), cabin = k.part(c.red, c.dark);
  const radius = Math.max(12, Math.min(rx || 26, 60)), axle = radius + 8;
  for (const side of [-1.8, 1.8]) {                       // the four legs, in pairs
    for (const along of [-radius * 0.45, radius * 0.45]) {
      k.box(steel, along, side, 0, 0.9, 0.9, axle);
    }
    k.box(steel, 0, side, axle, radius * 0.9 + 1, 0.8, 1.1);   // the crossbeam the legs meet
  }
  k.box(steel, 0, 0, axle + 0.4, 1.1, 4.6, 1.1);          // the axle across the frames
  for (const face of [-2.1, 2.1]) {                       // the rim and its spokes, two faces
    const steps = 28;
    for (let i = 0; i < steps; i++) {                     // rim segments, straight pieces chord to chord
      const a0 = i / steps * Math.PI * 2, a1 = (i + 1) / steps * Math.PI * 2;
      const p0 = [radius * Math.cos(a0), face, axle + radius * Math.sin(a0)], p1 = [radius * Math.cos(a1), face, axle + radius * Math.sin(a1)];
      k.quad(steel, [p0, p1, [p1[0] * 0.995, face, p1[2] - 0.7], [p0[0] * 0.995, face, p0[2] - 0.7]], 0, Math.sign(face));
      if (i % 2 === 0) {                                  // a spoke every other segment, rim to axle
        const mid = [(p0[0] + p1[0]) / 2, face, (p0[2] + p1[2]) / 2 - 0.35];
        k.quad(steel, [[mid[0], face, mid[2]], [mid[0] * 0.12, face, axle + (mid[2] - axle) * 0.12], [mid[0] * 0.1, face, axle + (mid[2] - axle) * 0.12 - 0.3], [mid[0] * 0.02, face, axle - 0.3]], 0, Math.sign(face));
      }
    }
  }
  for (let i = 0; i < 14; i++) {                          // the cabins, hung between the two faces
    const a = i / 14 * Math.PI * 2 + Math.PI / 14;
    k.box(cabin, radius * Math.cos(a), 0, axle + radius * Math.sin(a) - 1.6, 0.9, 1.4, 1.2);
  }
  return k;
}

// A factory chimney: a concrete shaft tapering as it rises, banded red and white near the top.
function chimney(c, { height = 55, rx = 3 }) {
  rx = Math.max(1.5, Math.min(rx || 3, 6));
  const k = new Kit();
  const base = k.part(c.concrete, c.concrete), white = k.part(c.white, c.white), red = k.part(c.red, c.red);
  k.prism(base, 0, 0, 0, height * 0.55, rx, 12);
  k.cap(base, 0, 0, height * 0.55, rx, 12);
  const bands = [[0.55, 0.72, white], [0.72, 0.86, red], [0.86, 1.0, white]];
  const top = rx * 0.62;
  for (const [from, to, part] of bands) {
    const r0 = rx + (top - rx) * (from - 0.55) / 0.45, r1 = rx + (top - rx) * (to - 0.55) / 0.45;
    k.prism(part, 0, 0, height * from, height * to, (r0 + r1) / 2, 12);
    k.cap(part, 0, 0, height * to, r1, 12);
  }
  return k;
}

// A cooling tower: two frustums, wide feet narrowing to a waist and opening out again.
function coolingTower(c, { rx = 26, height = 60 }) {
  rx = Math.max(8, Math.min(rx || 26, 40));
  const k = new Kit();
  const shell = k.part(c.concrete, c.concrete);
  const waist = rx * 0.58;
  const legs = height * 0.42, top = height * 0.8;
  k.prism(shell, 0, 0, 0, legs, rx * 0.86, 20);
  k.prism(shell, 0, 0, legs, waist === rx ? top : (legs + top) / 2, (rx * 0.86 + waist) / 2, 20);
  k.prism(shell, 0, 0, (legs + top) / 2, top, (waist + rx * 0.8) / 2, 20);
  k.prism(shell, 0, 0, top, height, rx * 0.8, 20);
  k.ring(shell, 0, 0, rx * 0.8, height, rx * 0.8, height + 1.2, 20);
  return k;
}

// A silo or a tank: a cylinder with a cap, on a low plinth.
function tank(c, { rx = 6, height = 16 }) {
  rx = Math.max(3, Math.min(rx || 6, 20));
  const k = new Kit();
  const body = k.part(c.silver, c.silver), plinth = k.part(c.concrete, c.concrete);
  k.prism(plinth, 0, 0, 0, 1.2, rx + 0.8, 16);
  k.cap(plinth, 0, 0, 1.2, rx + 0.8, 16);
  k.prism(body, 0, 0, 1.2, height, rx, 16);
  k.cap(body, 0, 0, height, rx, 16);
  return k;
}

// A church's spire: a slender tower at the gable end of the mapped building, a pyramidal top and a
// cross over it. The draw stands it on the building's roofline (`roof: true`), so the tower's own
// height is only what rises above the roof.
function church(c, { rx = 4 }) {
  const k = new Kit();
  const tower = k.part(c.cream, c.grey), spire = k.part(c.grey, c.grey), cross = k.part(c.gold, c.gold);
  const height = 26, top = 13;
  rx = Math.max(2.5, Math.min(rx || 4, 5));                // a slender tower, whatever the church's own width
  k.box(tower, 0, 0, 0, rx * 1.6, rx * 1.6, height);
  for (let i = 0; i < 4; i++) {                            // the spire as four triangles meeting at a point
    const a0 = i * Math.PI / 2, a1 = a0 + Math.PI / 2;
    k.quad(spire, [[rx * 1.6 * Math.cos(a0) * 0.9, rx * 1.6 * Math.sin(a0) * 0.9, height], [rx * 1.6 * Math.cos(a1) * 0.9, rx * 1.6 * Math.sin(a1) * 0.9, height], [0, 0, height + top], [0, 0, height + top]], Math.cos(a0 + a1) / 2, Math.sin(a0 + a1) / 2);
  }
  k.box(cross, 0, 0, height + top, 0.22, 0.22, 2.2);       // the cross: an upright and a bar
  k.box(cross, 0, 0, height + top + 1.2, 1.3, 0.22, 0.22);
  return k;
}

// A mosque's dome on a low drum, with one minaret beside it.
function mosque(c, { rx = 8 }) {
  const k = new Kit();
  const drum = k.part(c.cream, c.cream), dome = k.part(c.glass, c.glass), gold = k.part(c.gold, c.gold), shaft = k.part(c.cream, c.white);
  const height = 12;
  rx = Math.max(4, Math.min(rx || 8, 12));                 // a drum in proportion, whatever the hall's own width
  k.prism(drum, 0, 0, 0, height, rx, 16);
  k.cap(drum, 0, 0, height, rx, 16);
  for (let i = 1; i <= 5; i++) {                           // the dome as shallow caps, each a touch narrower
    const r = rx * (1 - i / 6) * 0.92, z = height + i * rx * 0.28;
    k.cap(dome, 0, 0, z, r, 16);
  }
  k.prism(gold, 0, 0, height + 5 * rx * 0.28 + 0.3, height + 5 * rx * 0.28 + 1.5, 0.35, 8);   // the finial
  const mx = rx * 1.9;
  k.prism(shaft, mx, 0, 0, height + rx * 1.6, 0.9, 8);     // the minaret
  k.cap(shaft, mx, 0, height + rx * 1.6, 1.3, 8);
  k.prism(gold, mx, 0, height + rx * 1.6, height + rx * 1.6 + 1.4, 0.55, 8);
  return k;
}

const MODELS = { stadium, ferrisWheel, chimney, coolingTower, tank, church, mosque };

// ---- the list --------------------------------------------------------------------------------------

// -> [landmark]: one pseudo-landmark a facility, its single part built, turned and measured — the
// same shape the landmarks' own draw passes walk. A church or a mosque carries `roof: true` (the
// draw stands it on the mapped building's roofline) and the wheel's `bed` is 0 (its own legs reach
// the ground).
export function buildFacilities(gl, items, place) {
  const roles = {};
  for (const [role, name] of Object.entries(ROLES)) roles[role] = place(name);
  const out = [];
  for (const item of items) {
    const model = MODELS[item.kind];
    if (!model) continue;
    const kit = model(roles, { rx: item.rx, ry: item.ry });
    const { vertices, indices, props, count } = kit.finish();
    const angle = item.angle || 0, co = Math.cos(angle), si = Math.sin(angle);
    let reach = 0, top = 0;
    for (let k = 0; k < vertices.length; k += 6) {
      const x = vertices[k], y = vertices[k + 1], nx = vertices[k + 3], ny = vertices[k + 4];
      vertices[k] = x * co - y * si;
      vertices[k + 1] = x * si + y * co;
      vertices[k + 3] = nx * co - ny * si;
      vertices[k + 4] = nx * si + ny * co;
      reach = Math.max(reach, Math.hypot(vertices[k], vertices[k + 1]));
      top = Math.max(top, vertices[k + 2]);
    }
    const mesh = assemble(gl, [{ data: vertices, layout: [[0, 3], [1, 2], [2, 1]] }], indices);
    out.push({
      id: '', title: item.kind, group: '', note: '', clear: 0, view: { scale: 0 },
      x: item.x, y: item.y,
      parts: [{ title: item.kind, x: item.x, y: item.y, reach, top, bed: item.kind === 'ferrisWheel' ? 0 : 2,
        roof: item.kind === 'church' || item.kind === 'mosque', mesh, props: floatTexture(gl, 9, count, props), triangles: indices.length / 3 }],
    });
  }
  return out;
}

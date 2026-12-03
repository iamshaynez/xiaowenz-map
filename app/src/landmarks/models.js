// The landmarks themselves, each put together from the solids of Kit. Sizes are the real ones where they
// are known; where only the outline is mapped (a pagoda's footprint, a bridge's length) the rest follows
// the manner of the building. Every function takes `c`, the landmark's palette indices by role, and its
// own dimensions, and returns a Kit standing on the origin with its foot at z = 0.
import { Kit } from './kits.js';

const OCTAGON = Math.PI / 8;
const BODY = 0.62;          // a storey's walls as a share of its eave's radius: the eaves fly out well past them

// A pagoda: a stone platform, storeys that narrow as they rise, each with its walls, a balcony and a roof
// of dark tiles whose eaves fly out past them, and at the top a cone with a spire.
export function pagoda(c, { storeys, width, storeyHeight, taper = 0.08, eave = 0.6, spire = 8, sides = 8, platform = 2.5 }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone), wall = k.part(c.wall, c.tile, 8), tiles = k.part(c.tile, c.tile), wood = k.part(c.wood, c.tile, 8), metal = k.part(c.metal, c.metal);
  k.prism(stone, 0, 0, 0, platform, width * 0.66, sides, OCTAGON);
  k.cap(stone, 0, 0, platform, width * 0.66, sides, OCTAGON);
  let z = platform;
  const rise = storeyHeight * eave;
  for (let i = 0; i < storeys; i++) {
    const r = width / 2 * (1 - taper * i), next = width / 2 * (1 - taper * (i + 1));
    k.prism(wall, 0, 0, z, z + storeyHeight, r * BODY, sides, OCTAGON);
    k.ring(wood, 0, 0, r * BODY, z + storeyHeight, r * 0.86, z + storeyHeight - 0.1, sides, OCTAGON);       // the balcony
    k.ring(tiles, 0, 0, next * BODY, z + storeyHeight + rise, r, z + storeyHeight, sides, OCTAGON);         // the eave, lowest at its outer edge
    z += storeyHeight + rise;
  }
  const top = width / 2 * (1 - taper * (storeys - 1));
  k.ring(tiles, 0, 0, 0, z + top * 0.55, top, z, sides, OCTAGON);                                            // the crown
  z += top * 0.55;
  k.prism(metal, 0, 0, z - 0.5, z + spire, 0.7, 6);
  k.cap(metal, 0, 0, z + spire, 0.7, 6);
  return k;
}

// A tower of pavilions, as the pavilion on Wu Hill: broad storeys with heavy eaves, wider than a pagoda's
// and fewer of them, a balcony around each, and a small crown.
export function pavilionTower(c, { storeys, width, storeyHeight, taper = 0.14, eave = 0.55, sides = 8 }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone), wall = k.part(c.wall, c.tile, 8), tiles = k.part(c.tile, c.tile), red = k.part(c.red, c.tile, 8), wood = k.part(c.wood, c.tile, 8);
  k.prism(stone, 0, 0, 0, 3, width * 0.7, sides, OCTAGON);
  k.cap(stone, 0, 0, 3, width * 0.7, sides, OCTAGON);
  let z = 3;
  const rise = storeyHeight * eave;
  for (let i = 0; i < storeys; i++) {
    const r = width / 2 * (1 - taper * i), next = width / 2 * (1 - taper * (i + 1));
    k.prism(red, 0, 0, z, z + storeyHeight * 0.12, r * 0.9, sides, OCTAGON);                                // a colonnade under the floor
    k.ring(wood, 0, 0, r * 0.72, z + storeyHeight * 0.12, r * 0.98, z + storeyHeight * 0.12, sides, OCTAGON); // the gallery's floor
    k.prism(wall, 0, 0, z + storeyHeight * 0.12, z + storeyHeight, r * 0.72, sides, OCTAGON);
    k.prism(wood, 0, 0, z + storeyHeight * 0.12, z + storeyHeight * 0.12 + 1.1, r * 0.98, sides, OCTAGON);  // the gallery's railing
    k.ring(tiles, 0, 0, next * 0.72, z + storeyHeight + rise, r, z + storeyHeight, sides, OCTAGON);
    z += storeyHeight + rise;
  }
  const top = width / 2 * (1 - taper * (storeys - 1));
  k.ring(tiles, 0, 0, 0, z + top * 0.5, top * 0.9, z, sides, OCTAGON);
  return k;
}

// A stone arch bridge along the map's x axis: its deck rises in an arc from bank to bank, the walls under
// the deck follow the same arc above and the arch below, and a low parapet runs along each side.
// `arches` are the shares of the length that are open water under the bridge, innermost first.
export function archBridge(c, { length, width, rise, thickness = 1.0, parapet = 1.1, segments = 32, arches = [[0.3, 0.7]] }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone), top = k.part(c.path, c.stone);
  const deck = t => rise * (1 - (2 * t - 1) * (2 * t - 1));                   // 0 at the banks, `rise` in the middle
  const under = t => {                                                        // the underside of the bridge at t: the arch where there is one
    let lowest = 0;
    for (const [a, b] of arches) if (t > a && t < b) {
      const mid = (a + b) / 2, half = (b - a) / 2, q = (t - mid) / half;
      lowest = Math.max(lowest, deck(mid) * 0.9 * Math.sqrt(Math.max(0, 1 - q * q)));
    }
    return lowest;
  };
  const half = width / 2;
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments, t1 = (i + 1) / segments, x0 = (t0 - 0.5) * length, x1 = (t1 - 0.5) * length;
    const d0 = deck(t0), d1 = deck(t1), u0 = under(t0), u1 = under(t1);
    k.quad(top, [[x0, -half, d0], [x1, -half, d1], [x1, half, d1], [x0, half, d0]], 0, 0);                      // the way across
    for (const side of [-1, 1]) {                                                                                 // the two walls, deck to arch
      const y = side * half;
      k.quad(stone, side < 0 ? [[x0, y, u0], [x1, y, u1], [x1, y, d1], [x0, y, d0]] : [[x0, y, d0], [x1, y, d1], [x1, y, u1], [x0, y, u0]], 0, side);
      const py = side * (half - 0.25);
      k.quad(stone, [[x0, py - 0.25, d0], [x1, py - 0.25, d1], [x1, py - 0.25, d1 + parapet], [x0, py - 0.25, d0 + parapet]], 0, -1);
      k.quad(stone, [[x0, py + 0.25, d0], [x1, py + 0.25, d1], [x1, py + 0.25, d1 + parapet], [x0, py + 0.25, d0 + parapet]], 0, 1);
      k.quad(stone, [[x0, py - 0.25, d0 + parapet], [x1, py - 0.25, d1 + parapet], [x1, py + 0.25, d1 + parapet], [x0, py + 0.25, d0 + parapet]], 0, 0);
    }
  }
  return k;
}

// A steel truss bridge on the old pattern: a level deck on piers, and along each side a truss of posts,
// a top chord and diagonals crossing bay by bay.
export function trussBridge(c, { length, width, deckHeight, truss = 10, bay = 12, piers = 15 }) {
  const k = new Kit();
  const steel = k.part(c.steel, c.steel), deck = k.part(c.deck, c.steel), stone = k.part(c.stone, c.stone);
  k.box(deck, 0, 0, deckHeight, length, width, 1.4);
  const half = width / 2 - 0.5, bays = Math.round(length / bay), step = length / bays;
  for (const side of [-1, 1]) {
    const y = side * half;
    for (let i = 0; i <= bays; i++) k.box(steel, -length / 2 + i * step, y, deckHeight + 1.4, 0.7, 0.7, truss);
    k.box(steel, 0, y, deckHeight + 1.4 + truss, length, 0.8, 0.8);                     // the top chord
    for (let i = 0; i < bays; i++) {                                                    // diagonals, crossing
      const x0 = -length / 2 + i * step, x1 = x0 + step, low = deckHeight + 1.4, high = low + truss;
      const lean = i % 2 ? [[x0 - 0.35, y, high], [x0 + 0.35, y, high], [x1 + 0.35, y, low], [x1 - 0.35, y, low]] : [[x0 - 0.35, y, low], [x0 + 0.35, y, low], [x1 + 0.35, y, high], [x1 - 0.35, y, high]];
      k.quad(steel, lean, 0, side);
    }
  }
  const count = Math.max(1, Math.round(length / 160));
  for (let i = 0; i < count - 1; i++) {                                                 // piers standing in the water
    const x = -length / 2 + (i + 1) * length / count;
    k.box(stone, x, 0, -2, 6, width - 4, deckHeight + 2);
  }
  return k;
}

// A stadium like a lotus in flower: a bowl of stands under a ring of petals that lean out and up, with
// the middle open to the sky. a and b: the bowl's half axes.
export function lotus(c, { a, b, petals = 28, height = 40 }) {
  const k = new Kit();
  const bowl = k.part(c.concrete, c.white), petal = k.part(c.white, c.white), field = k.part(c.grass, c.grass);
  const on = (t, da, db) => [da * Math.cos(t), db * Math.sin(t)];
  for (let i = 0; i < petals; i++) {
    const t0 = 2 * Math.PI * i / petals, t1 = 2 * Math.PI * (i + 1) / petals, tm = (t0 + t1) / 2;
    // a slice of the bowl: its outer wall, leaning in towards the top
    const o0 = on(t0, a + 6, b + 6), o1 = on(t1, a + 6, b + 6), i0 = on(t0, a - 24, b - 24), i1 = on(t1, a - 24, b - 24), m = on(tm, 1, 1);
    const length = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]) || 1, nx = (o0[1] - o1[1]) / length, ny = (o1[0] - o0[0]) / length;
    const outward = (nx * m[0] + ny * m[1]) >= 0 ? 1 : -1;
    k.quad(bowl, [[o0[0], o0[1], 0], [o1[0], o1[1], 0], [o1[0], o1[1], height * 0.62], [o0[0], o0[1], height * 0.62]], nx * outward, ny * outward);
    k.quad(bowl, [[o0[0], o0[1], height * 0.62], [o1[0], o1[1], height * 0.62], [i1[0], i1[1], height * 0.5], [i0[0], i0[1], height * 0.5]], 0, 0);   // the roof
    k.quad(bowl, [[i0[0], i0[1], 1], [i1[0], i1[1], 1], [i1[0], i1[1], height * 0.5], [i0[0], i0[1], height * 0.5]], -nx * outward, -ny * outward);
    // the petal over it: a slab from the rim leaning out
    const p0 = on(t0, a + 4, b + 4), p1 = on(t1, a + 4, b + 4), q0 = on(t0 + 0.3 / petals * 6.28, a + 22, b + 22), q1 = on(t1 - 0.3 / petals * 6.28, a + 22, b + 22);
    k.quad(petal, [[p0[0], p0[1], height * 0.6], [p1[0], p1[1], height * 0.6], [q1[0], q1[1], height], [q0[0], q0[1], height]], nx * outward, ny * outward);
    k.tri(field, [0, 0, 0.2], [...on(t0, a - 26, b - 26), 0.2], [...on(t1, a - 26, b - 26), 0.2], 0, 0);     // the field inside
  }
  return k;
}

// A ball: latitude bands of facets, each face's normal the horizontal part of its outward direction (the
// shader builds the vertical part from it, as it does for a roof slope). Faceted on purpose: it is a
// pixel map, and a faceted ball shades like the originals' domes do.
function ball(k, part, cx, cy, cz, radius, bands = 6, sides = 12) {
  const ringAt = b => {
    const phi = Math.PI * (b / bands - 0.5), r = Math.max(radius * Math.cos(phi), radius * 0.015), z = cz + radius * Math.sin(phi);
    return { r, z, corners: Array.from({ length: sides }, (_, s) => Kit.corner(cx, cy, r, sides, s)) };
  };
  for (let b = 0; b < bands; b++) {
    const lo = ringAt(b), hi = ringAt(b + 1);
    const shade = Math.cos(Math.PI * ((b + 0.5) / bands - 0.5));       // the face normal's horizontal share
    for (let s = 0; s < sides; s++) {
      const lam = 2 * Math.PI * (s + 0.5) / sides;
      k.quad(part, [[lo.corners[s][0], lo.corners[s][1], lo.z], [lo.corners[(s + 1) % sides][0], lo.corners[(s + 1) % sides][1], lo.z],
                    [hi.corners[(s + 1) % sides][0], hi.corners[(s + 1) % sides][1], hi.z], [hi.corners[s][0], hi.corners[s][1], hi.z]],
             Math.cos(lam) * shade, Math.sin(lam) * shade);
    }
  }
}

// A square-section prism leaning from one point to another: three slanted legs hold the Oriental Pearl up.
function leaningPrism(k, part, from, to, half) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const ux = (to[0] - from[0]) / len, uy = (to[1] - from[1]) / len, uz = (to[2] - from[2]) / len;
  let s1x = -uy, s1y = ux;                                             // the horizontal side, across the lean
  const l1 = Math.hypot(s1x, s1y) || 1;
  s1x /= l1; s1y /= l1;
  const s2x = uy * 0 - uz * s1y, s2y = uz * s1x - ux * 0, s2z = ux * s1y - uy * s1x;   // the axis across s1
  const at = (p, a, b) => [p[0] + s1x * half * a + s2x * half * b, p[1] + s1y * half * a + s2y * half * b, p[2] + s2z * half * b];
  const ends = [from, to].map(p => [at(p, -1, -1), at(p, 1, -1), at(p, 1, 1), at(p, -1, 1)]);
  const [P, Q] = ends;
  for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
    const mx = (P[i][0] + P[j][0] + Q[i][0] + Q[j][0]) / 4 - (from[0] + to[0]) / 2;
    const my = (P[i][1] + P[j][1] + Q[i][1] + Q[j][1]) / 4 - (from[1] + to[1]) / 2;
    const ml = Math.hypot(mx, my) || 1;
    k.quad(part, [[P[i][0], P[i][1], P[i][2]], [P[j][0], P[j][1], P[j][2]], [Q[j][0], Q[j][1], Q[j][2]], [Q[i][0], Q[i][1], Q[i][2]]], mx / ml, my / ml);
  }
}

// The Oriental Pearl: three slanted legs holding a great lower sphere, three columns threading a string of
// small balls up to the great upper sphere, and a capsule with the antenna above. The public numbers are
// the tower's own: 468 m to the antenna's tip, the lower sphere 50 m across about 49 m up, the upper sphere
// 45 m across at 263–295 m, the capsule 16 m at 350 m, the mast 118 m. The small balls' diameters (12 m)
// and their 13 m spacing are by eye and by manner.
export function pearlTower(c, { height = 468, lower = 50, upper = 45, capsule = 16, smalls = 5 }) {
  const k = new Kit();
  const concrete = k.part(c.concrete, c.concrete), glass = k.part(c.white, c.white), rose = k.part(c.rose, c.rose), white = k.part(c.white, c.white), metal = k.part(c.metal, c.metal);
  for (let i = 0; i < 3; i++) {
    const a = 2 * Math.PI * i / 3, ux = Math.cos(a), uy = Math.sin(a);
    leaningPrism(k, concrete, [ux * 44, uy * 44, 0], [ux * 9, uy * 9, 62], 3.2);       // the slanted legs
  }
  ball(k, glass, 0, 0, 49, lower / 2, 8, 24);                                          // the lower sphere
  for (let i = 0; i < 3; i++) {
    const p = Kit.corner(0, 0, 11, 1, 0, 2 * Math.PI * i / 3 + Math.PI / 6);
    k.prism(concrete, p[0], p[1], 55, 263, 4, 8);                                      // the three columns
  }
  for (let i = 0; i < smalls; i++) ball(k, rose, 0, 0, 118 + i * 13, 6, 5, 12);        // the small balls
  ball(k, glass, 0, 0, 279, upper / 2, 8, 24);                                         // the upper sphere
  k.prism(concrete, 0, 0, 295, 342, 3.2, 8);                                           // the mast below the capsule
  ball(k, white, 0, 0, 350, capsule / 2, 6, 16);                                       // the capsule
  k.prism(metal, 0, 0, 358, height, 2.2, 6);                                           // the antenna
  k.cap(metal, 0, 0, height, 2.2, 6);
  return k;
}

// The Waibaidu Bridge: a steel deck on stone piers, and over each of its two spans a through truss whose
// top chord arcs like a bow. length runs along the map's x axis (the bake turns it the way the bridge is
// mapped); the spans, the deck's height and the arcs' rise are the bridge's own as far as the record
// gives, the posts' rhythm by manner.
export function waibaidu(c, { length = 104, width = 18.5, deck = 6, rise = 9.5, spans = [52.4, 49.6] }) {
  const k = new Kit();
  const steel = k.part(c.steel, c.steel), walk = k.part(c.deck, c.steel), stone = k.part(c.stone, c.stone);
  const half = width / 2 - 0.9;
  k.box(walk, 0, 0, deck - 0.5, length, width, 0.5);                                   // the way across
  for (const side of [-1, 1]) k.box(steel, 0, side * (half - 0.3), deck, length, 0.3, 1.1);   // the railings
  let x = -length / 2;
  const piers = [x];
  for (const span of spans) {
    const x0 = x, x1 = x + span; x = x1;
    piers.push(x1);
    const posts = Math.max(6, Math.round(span / 6.5));
    for (const side of [-1, 1]) {
      const y = side * half;
      let prev = null;
      for (let i = 0; i <= posts; i++) {
        const t = i / posts, px = x0 + span * t, top = deck + 1.1 + rise * Math.sin(Math.PI * t);
        if (i > 0) leaningPrism(k, steel, [prev.px, y, prev.top], [px, y, top], 0.45); // the arched top chord
        k.box(steel, px, y, deck + 0.4, 0.45, 0.45, top - deck - 0.4);                 // the post, deck to chord
        prev = { px, top };
      }
    }
    for (let i = 1; i < posts; i++) {                                                  // struts tying the two trusses
      const t = i / posts, px = x0 + span * t, top = deck + 1.1 + rise * Math.sin(Math.PI * t);
      k.box(steel, px, 0, top, 0.45, half * 2 - 0.6, 0.45);
    }
  }
  for (const px of piers) k.box(stone, px, 0, -2, 6.5, width + 1.5, deck + 2);         // the piers
  return k;
}

// A flatiron: a slab that tapers to a rounded prow where the streets meet at an angle — the Huaihai Road
// corner of the Normandie Apartments. A brick ground floor, cream galleries above, the prow round with a
// railed balcony all the way round. length and prow follow the block; height and floors are the
// building's own.
export function flatiron(c, { length = 83, width = 19, prow = 14, height = 30, ground = 6, floors = 8 }) {
  const k = new Kit();
  const brick = k.part(c.brick, c.brick, 2), cream = k.part(c.cream, c.cream, 2), rail = k.part(c.concrete, c.cream);
  const l = length / 2 - prow, hw = width / 2;
  const pts = [[-l + 2, -hw], [-l, -hw], [-l, hw], [-l + 2, hw]];
  for (let i = 1; i <= 8; i++) {                                                       // the rounded prow
    const a = Math.PI / 2 - Math.PI * i / 8;
    const w = hw * (0.62 + 0.38 * Math.sin(Math.abs(a)) / 1) * (0.72 + 0.28 * Math.sin(Math.abs(a)));
    pts.push([l - prow + prow * Math.cos(a), hw * (0.62 + 0.38 * Math.sin(a))]);
  }
  pts.push([l - prow, -hw * 0.62]);
  const floor = (z0, z1, part) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ml = Math.hypot(mx, my) || 1;
      k.quad(part, [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], mx / ml, my / ml);
    }
    k.tri(part, [0, 0, z1], ...pts.map(p => [p[0], p[1], z1]), 0, 0);
  };
  floor(0, ground, brick);                                                             // the brick ground floor
  floor(ground, height, cream);                                                        // the galleries above
  const mid = height * 0.62;
  for (let i = 0; i < pts.length; i++) {                                               // the prow's balcony rail
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ml = Math.hypot(mx, my) || 1;
    k.quad(rail, [[a[0], a[1], mid], [b[0], b[1], mid], [b[0], b[1], mid + 1.1], [a[0], a[1], mid + 1.1]], mx / ml, my / ml);
  }
  return k;
}

// A castle hall for the Yangshupu Waterworks: a long red-brick range with a jutting mid risalit and four
// round turret towers with conical caps, after the manner of the 1880s buildings there. The real range's
// measures are not published; these follow the photographs.
export function castleHall(c, { length = 88, depth = 15, height = 17, turret = 7, turretHeight = 26 }) {
  const k = new Kit();
  const brick = k.part(c.brick, c.brick, 2), tile = k.part(c.tile, c.tile), cream = k.part(c.cream, c.cream, 2), metal = k.part(c.metal, c.metal);
  k.box(brick, 0, 0, 0, length, depth, height);                                        // the main range
  k.box(brick, 0, depth * 0.35, 0, length * 0.32, depth * 0.62, height + 3.5);         // the mid risalit
  k.box(cream, 0, depth * 0.35, height + 3.5, length * 0.3, depth * 0.55, 2.2);        // its cornice
  const at = [[-length / 2 + turret * 0.8, -depth / 2 + turret * 0.8], [length / 2 - turret * 0.8, -depth / 2 + turret * 0.8],
              [-length / 2 + turret * 0.8, depth / 2 - turret * 0.8], [length / 2 - turret * 0.8, depth / 2 - turret * 0.8]];
  for (const [tx, ty] of at) {
    k.prism(brick, tx, ty, 0, turretHeight, turret / 2, 8);
    k.ring(tile, tx, ty, 0, turretHeight + 6, turret / 2 + 1, turretHeight, 8);        // the conical cap
    k.prism(metal, tx, ty, turretHeight + 6, turretHeight + 7.5, 0.35, 6);             // the flag mast
  }
  return k;
}

// The Crown of the China Art Museum: four great columns and a stack of red plates flaring out as they
// rise — the dougong crown of the 2010 China Pavilion — over a low platform. The 63 m height and the
// flaring are the building's own; the plates' count and their thin gaps are by manner.
export function pavilionCrown(c, { height = 63, podium = 14, base = 96, top = 150, plates = 8, column = 16 }) {
  const k = new Kit();
  const red = k.part(c.red, c.red), deep = k.part(c.brick, c.brick, 2), grey = k.part(c.concrete, c.concrete);
  k.box(deep, 0, 0, 0, top + 26, top - 10, podium);                                    // the platform (the data has it too; the crown clears it)
  const z1 = height - 2.4, step = (z1 - podium) / plates;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.box(grey, sx * base * 0.34, sy * base * 0.34, podium - 4, column, column, podium + 6);
  for (let i = 0; i < plates; i++) {
    const w = base + (top - base) * (i / (plates - 1));
    k.box(red, 0, 0, podium + i * step, w, w, step * 0.72);
  }
  k.box(red, 0, 0, z1, top, top, 2.4);                                                 // the cap
  return k;
}

// The Exhibition Centre's tower: a cream shaft in three tiers drawing in as it rises, a gilded cone and
// the star on top. The 110 m to the star's tip is the record's own; the tiers' heights follow the
// photographs.
export function spireHall(c, { height = 110, tiers = [[42, 30], [72, 24], [92, 18]] }) {
  const k = new Kit();
  const cream = k.part(c.cream, c.cream, 2), gold = k.part(c.gold, c.gold);
  let z = 0;
  for (const [w, h] of tiers) { k.prism(cream, 0, 0, z, z + h, w / 2, 4); z += h; }
  k.ring(gold, 0, 0, 0, height, tiers[tiers.length - 1][1] / 2 + 1.5, z, 4);           // the gilded cone
  k.box(gold, 0, 0, height + 1.5, 2.4, 0.35, 2.4);                                     // the star, two crossed fins
  k.box(gold, 0, 0, height + 1.5, 0.35, 2.4, 2.4);
  return k;
}

// The Shanghai World Financial Centre: a shaft of grey glass drawing in as it rises, and at its head the
// trapezoid aperture that earned it the name of a bottle opener — two horns with the sky between them,
// each horn's top rising towards its own shoulder. The 492 m to the tip, the 58 m face and the crown
// beginning about 417 m up are the tower's own; the aperture's width and the slope of the horns' tops
// follow the photographs. Along the map's x axis the aperture shows as the gap it is; across it the two
// horns pass for one.
export function openerTower(c, { height = 492, width = 58, shaft = 417, top = 474, aperture = 22 }) {
  const k = new Kit();
  const glass = k.part(c.silver, c.silver, 5), dark = k.part(c.dark, c.silver, 5), metal = k.part(c.metal, c.metal);
  const halfTop = width * 0.36, tiers = 6;
  let z = 0;
  for (let i = 0; i < tiers; i++) {
    const w = width / 2 + (halfTop - width / 2) * (i + 1) / tiers;
    k.prism(glass, 0, 0, z, z + shaft / tiers, w, 4);
    z += shaft / tiers;
  }
  const d = width * 0.15, inner = top - 9, outer = top + 1;       // the horn's half depth; its sloping top
  for (const side of [-1, 1]) {
    const xi = side * aperture / 2, xo = side * halfTop;
    for (const face of [-1, 1]) {                                                       // the two long walls
      const y = face * d;
      k.quad(glass, [[xi, y, shaft], [xo, y, shaft], [xo, y, outer], [xi, y, inner]], 0, face);
    }
    k.quad(glass, [[xo, -d, shaft], [xo, d, shaft], [xo, d, outer], [xo, -d, outer]], side, 0);       // the shoulder
    k.quad(dark, [[xi, -d, shaft], [xi, d, shaft], [xi, d, inner], [xi, -d, inner]], -side, 0);       // into the aperture
    k.quad(metal, [[xi, -d, inner], [xi, d, inner], [xo, d, outer], [xo, -d, outer]], 0, 0);          // the slope up to it
  }
  k.prism(metal, 0, 0, top + 1, height, 1.6, 6);
  k.cap(metal, 0, 0, height, 1.6, 6);
  return k;
}

// Jin Mao: a pale stone shaft that steps in tier by tier, pagoda-fashion, and ends in a spire. The 421 m
// to the spire's tip is the tower's own; the count of the tiers and their heights follow the photographs.
export function tierTower(c, { height = 421, width = 41, podium = 24, spire = 58, tiers = 9 }) {
  const k = new Kit();
  const stone = k.part(c.cream, c.cream, 4), glass = k.part(c.silver, c.silver, 5), metal = k.part(c.metal, c.metal);
  k.box(stone, 0, 0, 0, width * 1.2, width * 1.2, podium * 0.4);
  k.box(glass, 0, 0, podium * 0.4, width * 1.05, width * 1.05, podium * 0.6);
  let z = podium, w = width;
  const rise = (height - spire - podium) / tiers;
  for (let i = 0; i < tiers; i++) {
    k.prism(i % 2 ? glass : stone, 0, 0, z, z + rise, w / 2, 4);
    z += rise;
    w *= 0.87;
  }
  k.prism(metal, 0, 0, z, height, 1.4, 6);
  k.cap(metal, 0, 0, height, 1.4, 6);
  return k;
}

// The Grand Theatre: a glass hall under one white shell that sweeps up from its front edge to a crest
// over the back, like a wave about to break. The 40 m the crest reaches and the glass footing are the
// building's own; the shell's curve follows the photographs.
export function archTheatre(c, { width = 110, depth = 68, height = 40, sill = 12, slices = 14 }) {
  const k = new Kit();
  const glass = k.part(c.glass, c.glass, 5), shell = k.part(c.white, c.white);
  k.box(glass, 0, 0, 0, width, depth, sill + 1);
  // the shell: a band of quads across the hall, its height an arc that starts at the front edge and
  // crests two thirds of the way back; at the back a wall closes it down to the glass
  const crest = 0.62;
  const at = t => sill + (height - sill) * Math.pow(Math.sin(Math.PI * Math.min(t / crest, 1) / 2), 0.9);
  for (let i = 0; i < slices; i++) {
    const y0 = (i / slices - 0.5) * depth, y1 = ((i + 1) / slices - 0.5) * depth;
    const h0 = at((i + 0.5) / slices), h1 = at((i + 1.5) / slices);
    k.quad(shell, [[-width / 2, y0, h0], [width / 2, y0, h0], [width / 2, y1, h1], [-width / 2, y1, h1]], 0, 0);
  }
  k.quad(shell, [[-width / 2, depth / 2, sill], [width / 2, depth / 2, sill], [width / 2, depth / 2, at(1)], [-width / 2, depth / 2, at(1)]], 0, 1);
  return k;
}

// The General Post Office: a long grey-stone range with a jutting middle and two green-bronze domes on
// its face corners, after the manner of the 1924 building. The range's measures are not published; these
// follow the photographs.
export function domedHall(c, { length = 96, depth = 24, height = 26, dome = 10 }) {
  const k = new Kit();
  const stone = k.part(c.grey, c.grey, 4), cream = k.part(c.cream, c.cream, 4), verd = k.part(c.verdigris, c.verdigris), steel = k.part(c.steel, c.steel);
  k.box(stone, 0, 0, 0, length, depth, height);
  k.box(cream, 0, 0, height, length * 0.96, depth * 0.94, 2.0);                    // the cornice
  k.box(stone, 0, depth * 0.3, 0, length * 0.3, depth * 0.6, height + 4);          // the middle, jutting
  for (const side of [-1, 1]) {
    const x = side * (length / 2 - dome), y = depth / 2 - dome * 0.7;
    k.prism(stone, x, y, 0, height + 3, dome * 0.7, 8);                            // the corner drum
    ball(k, verd, x, y, height + 5, dome * 0.62, 4, 12);                            // the dome, half of it sunk in the drum
    k.prism(steel, x, y, height + 5 + dome * 0.62, height + 7 + dome * 0.62, 0.3, 6);
  }
  return k;
}

// The Basilica of St Ignatius: a grey-stone hall with a steep gable, a transept, and two square towers
// whose pinnacles carry the 59 m the church is known by. The towers' height is the record's own; the
// nave's measures follow the photographs.
export function gothicChurch(c, { length = 66, width = 26, nave = 18, tower = 38, spire = 21, towerWidth = 9 }) {
  const k = new Kit();
  const stone = k.part(c.grey, c.grey, 4), slate = k.part(c.slate, c.slate), cross = k.part(c.dark, c.dark);
  k.box(stone, -length * 0.1, 0, 0, length * 0.8, width, nave);
  k.hipRoof(slate, -length * 0.1, 0, nave, length * 0.8, width, width * 0.3, false);
  k.box(stone, 0, 0, 0, width * 0.8, width * 1.6, nave * 0.85);                    // the transept
  k.hipRoof(slate, 0, 0, nave * 0.85, width * 0.8, width * 1.6, width * 0.22, true);
  for (const side of [-1, 1]) {
    const x = length * 0.35, y = side * (width / 2 - towerWidth / 2 - 0.5);
    k.prism(stone, x, y, 0, tower, towerWidth / 2, 4);
    k.ring(slate, x, y, 0.4, tower + spire, towerWidth / 2 + 0.8, tower, 4);       // the pinnacle
    k.box(cross, x, y, tower + spire, 0.4, 0.4, 1.6);
    k.box(cross, x, y, tower + spire + 1.0, 1.6, 0.35, 0.4);
  }
  return k;
}

// Hangzhou's International Conference Centre: a great gilded ball seated in a round podium, the "golden
// ball" of the Qianjiang new town. The 90 m it stands and the ball's bulk follow the photographs; no
// measures of it are published.
export function globeHall(c, { height = 90, globe = 52, podium = 30 }) {
  const k = new Kit();
  const stone = k.part(c.grey, c.grey, 4), gold = k.part(c.gold, c.gold), glass = k.part(c.glass, c.glass, 5);
  k.prism(stone, 0, 0, 0, 8, podium, 16);
  k.prism(glass, 0, 0, 8, 15, podium * 0.8, 16);
  ball(k, gold, 0, 0, 15 + globe * 0.42, globe / 2, 8, 20);
  k.prism(gold, 0, 0, 15 + globe * 0.42 + globe / 2, height, 2.0, 6);
  return k;
}

// Chengdu's Anshun bridge: a stone arch bridge carrying a wooden gallery the length of its deck, with a
// two-storey pavilion standing at its middle and a small perch at each bank. The 70 m and two arches
// follow the bridge as mapped; the gallery's measures are by manner of the Sichuan covered bridges.
export function corridorBridge(c, { length = 70, width = 10, rise = 3.2, gallery = 3.2 }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone), deck = k.part(c.path, c.stone), wood = k.part(c.wood, c.wood), tiles = k.part(c.slate, c.slate),
        red = k.part(c.red, c.red), woodRoof = k.part(c.slate, c.slate), gold = k.part(c.gold, c.gold);
  const half = width / 2;
  const deckAt = t => rise * (1 - (2 * t - 1) * (2 * t - 1));
  const arch = (t, a, b) => { const mid = (a + b) / 2, halfW = (b - a) / 2, q = (t - mid) / halfW; return deckAt(mid) * 0.9 * Math.sqrt(Math.max(0, 1 - q * q)); };
  const under = t => Math.max(t > 0.18 && t < 0.46 ? arch(t, 0.18, 0.46) : 0, t > 0.54 && t < 0.82 ? arch(t, 0.54, 0.82) : 0);
  const segs = 32;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs, x0 = (t0 - 0.5) * length, x1 = (t1 - 0.5) * length;
    const d0 = deckAt(t0), d1 = deckAt(t1), u0 = under(t0), u1 = under(t1);
    k.quad(deck, [[x0, -half, d0], [x1, -half, d1], [x1, half, d1], [x0, half, d0]], 0, 0);
    for (const side of [-1, 1]) {
      const y = side * half;
      k.quad(stone, side < 0 ? [[x0, y, u0], [x1, y, u1], [x1, y, d1], [x0, y, d0]] : [[x0, y, d0], [x1, y, d1], [x1, y, u1], [x0, y, u0]], 0, side);
    }
  }
  // the gallery, from the first perch to the last: wooden walls and a slate gable roof following the arc
  const g0 = 0.05, g1 = 0.95, gSegs = 20;
  for (let i = 0; i < gSegs; i++) {
    const t0 = g0 + (g1 - g0) * i / gSegs, t1 = g0 + (g1 - g0) * (i + 1) / gSegs;
    const x0 = (t0 - 0.5) * length, x1 = (t1 - 0.5) * length;
    const b0 = deckAt(t0), b1 = deckAt(t1), r0 = b0 + gallery, r1 = b1 + gallery;
    const ridge0 = b0 + gallery + 1.6, ridge1 = b1 + gallery + 1.6;
    for (const side of [-1, 1]) {
      const y = side * (half - 0.6);
      k.quad(wood, [[x0, y, b0], [x1, y, b1], [x1, y, r1], [x0, y, r0]], 0, side);
      k.quad(woodRoof, [[x0, y, r0], [x1, y, r1], [x1, y - side * 1.2, ridge1], [x0, y - side * 1.2, ridge0]], side * 0.8, side * 0.4);
    }
    k.quad(woodRoof, [[x0, -half + 1.2, ridge0], [x1, -half + 1.2, ridge0], [x1, half - 1.2, ridge1], [x0, half - 1.2, ridge1]], 0, 0);
    for (const side of [-1, 1]) {                       // the gable at each segment's start: the triangle between eave and ridge
      const y = side * (half - 0.6), yi = side * (half - 1.2);
      k.tri(wood, [x0, y, r0], [x0, yi, ridge0], [x0, y, ridge0], side, 0);
    }
  }
  // the pavilion at the middle, two storeys of red columns under flying eaves, and a perch at each bank
  const mid = deckAt(0.5);
  k.prism(red, 0, 0, mid + gallery, mid + gallery + 3.6, 5.6, 4);
  k.ring(tiles, 0, 0, 4.4, mid + gallery + 3.6, 7.4, mid + gallery + 2.6, 4);
  k.prism(red, 0, 0, mid + gallery + 3.6 + 0.9, mid + gallery + 3.6 + 4.5, 4.4, 4);
  k.ring(tiles, 0, 0, 3.2, mid + gallery + 3.6 + 4.5 + 1.4, 6.6, mid + gallery + 3.6 + 4.5, 4);
  k.prism(gold, 0, 0, mid + gallery + 3.6 + 5.4, mid + gallery + 3.6 + 7.4, 0.5, 6);
  for (const t of [g0, g1]) {
    const x = (t - 0.5) * length, b = deckAt(t);
    k.prism(stone, x, 0, b + gallery, b + gallery + 2.2, half - 0.8, 4);
    k.ring(tiles, x, 0, half - 1.4, b + gallery + 2.2 + 1.2, half - 0.4, b + gallery + 2.2, 4);
  }
  return k;
}

// The New Century Global Centre: five hundred metres of hall under a roof that rolls like the sea it
// keeps indoors — six swells from a forty-metre eave to hundred-metre crests. The length, depth and the
// wave's reach are the building's own; the count of the swells follows the photographs.
export function waveHall(c, { length = 500, depth = 110, sill = 40, crest = 100, waves = 6, segments = 60 }) {
  const k = new Kit();
  const glass = k.part(c.glass, c.glass, 5), roof = k.part(c.silver, c.silver), metal = k.part(c.metal, c.metal);
  const amp = crest - sill;
  const at = t => sill + amp * 0.5 * (1 - Math.cos(2 * Math.PI * waves * t));
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments, t1 = (i + 1) / segments, x0 = (t0 - 0.5) * length, x1 = (t1 - 0.5) * length;
    const h0 = at(t0), h1 = at(t1);
    k.quad(roof, [[x0, -depth / 2, h0], [x1, -depth / 2, h1], [x1, depth / 2, h1], [x0, depth / 2, h0]], 0, 0);
    for (const side of [-1, 1]) {
      const y = side * depth / 2;
      k.quad(glass, [[x0, y, 0], [x1, y, 0], [x1, y, h1], [x0, y, h0]], 0, side);
    }
  }
  for (const end of [-1, 1]) {
    const x = end * length / 2, h = at(end < 0 ? 0 : 1);
    k.quad(glass, [[x, -depth / 2, 0], [x, depth / 2, 0], [x, depth / 2, h], [x, -depth / 2, h]], -end, 0);
    k.box(metal, x, 0, h - 4, 2, depth * 0.7, 2.5);
  }
  return k;
}

// The decorations of the palace and the gates, shared by the compound and the towers that flank the
// square: a beast, a vat, a bronze creature, the sundial and the grain measure, the Nine-Dragon Screen.
// Each is drawn a step taller than life, so that it reads at a flight's distance (the shop signs' rule).
// A beast of the courts: a pedestal, a crouching body, a maned head. `goldBody` is the bronze of the
// palace's own beasts; the gates' lions are of white marble
function lionAt(k, c, x, y, h = 4.5, goldBody = false) {
  const white = k.part(c.white, c.white), gold = k.part(c.gold, c.gold), dark = k.part(c.dark, c.dark),
        p = goldBody ? gold : white;
  k.box(white, x, y, 0.3, 2.4, 2.4, 1.1);                          // the pedestal of marble
  k.box(p, x, y, 1.4, 1.7, 1.3, h * 0.42);                         // the body, crouching
  k.box(p, x - 0.75, y, 1.4 + h * 0.30, 0.9, 0.9, h * 0.34);       // the maned head, raised and forward
  k.box(p, x - 1.05, y - 0.45, 1.4, 0.75, 0.35, h * 0.30);         // a foreleg
  k.box(p, x - 1.05, y + 0.45, 1.4, 0.75, 0.35, h * 0.30);
  k.box(goldBody ? gold : dark, x, y + 0.62, 1.4 + h * 0.14, 0.5, 0.3, 0.35);   // the ball under a paw
}

// a vat of bronze: a drum with a rim, standing in the courts against fire
function vatAt(k, c, x, y, h = 2.4) {
  const stone = k.part(c.stone, c.stone), gold = k.part(c.gold, c.gold), dark = k.part(c.dark, c.dark);
  k.box(stone, x, y, 0.3, 2.0, 2.0, 0.3);                          // its base of stone
  k.prism(gold, x, y, 0.6, h - 0.35, 1.1, 12);
  k.prism(dark, x, y, 0.75, h - 0.5, 0.95, 12);                    // the mouth, dark inside
  k.ring(gold, x, y, 0.9, h, 1.15, h - 0.35, 12);                  // the rim
}

// a bronze creature at the terrace front (the crane and the turtle of 太和殿), on its stand
function creatureAt(k, c, x, y, h = 2.8) {
  const stone = k.part(c.stone, c.stone), gold = k.part(c.gold, c.gold);
  k.box(stone, x, y, 0.3, 1.4, 1.4, 1.3);
  k.box(gold, x, y, 1.6, 0.9, 1.5, h * 0.36);
  k.box(gold, x + 0.15, y, 1.6 + h * 0.36, 0.6, 0.6, h * 0.3);     // the neck, rising
  k.prism(gold, x + 0.15, y, 1.6 + h * 0.66, 1.9 + h * 0.66, 0.4, 8);
}

// the sundial and the grain measure on the terrace corners
function dialAt(k, c, x, y, kind) {
  const stone = k.part(c.stone, c.stone), dark = k.part(c.dark, c.dark);
  k.box(stone, x, y, 0.3, 1.6, 1.6, 0.9);
  if (kind === 'sundial') {
    k.box(stone, x, y, 1.2, 0.5, 0.5, 1.0);
    k.cap(stone, x, y, 2.3, 0.9, 12);
    k.box(dark, x, y, 2.3, 1.5, 0.3, 0.25);                        // the dial's plate, tilted to the eye
  } else {
    k.box(stone, x, y, 1.2, 1.3, 1.3, 1.1);
    k.box(stone, x, y, 2.3, 0.9, 0.9, 0.6);
  }
}

// the Nine-Dragon Screen: a wall of glazed tile, its dragons a band of colour across the face — at this
// distance a band of tiles is what reads
function screenAt(k, c, s) {
  const stone = k.part(c.stone, c.stone), gold = k.part(c.gold, c.gold), dark = k.part(c.dark, c.dark),
        white = k.part(c.white, c.white);
  const x = s.u, y = s.v;
  k.box(stone, x, y, 0.3, 1.9, s.length + 2, 0.9);                 // the base of marble
  k.box(dark, x, y, 1.2, 1.3, s.length, s.height - 1.7);           // the wall, dark where the dragons play
  const n = Math.round(s.length / 1.8);
  const tiles = [gold, white, gold, stone, white, gold];
  for (let i = 0; i < n; i++)                                      // the band of glazed tiles, north face
    k.box(tiles[i % 6], x + 0.75, y - s.length / 2 + (i + 0.5) * s.length / n, 1.6, 0.25, s.length / n, s.height - 2.4);
  k.box(gold, x, y, s.height - 0.5, 1.9, s.length + 1, 0.5);       // the capped ridge
}

// 故宫, rebuilt from the map: the bake measures the walls' rectangle off the mapped compound (the Ming
// surveyors stood it a degree and a half off the map's north, and the plan carries that bearing), reads
// the footprint of every hall inside, and hands the model its plan — the walls with their four gates, the
// great halls on their real spots, the paved courts between them, and the hundreds of lesser halls exactly
// where the map has them. The great halls' heights are the record's own (太和殿 26.92 m on a three-tier
// terrace 8.13 m high, 午门 37.95 m in all, the corner towers 27.5 m); a lesser hall takes its height from
// the map where the map has one, and from its own size by the manner of the courts where it does not.
// The plan's local frame runs x northward along the walls and y across; the whole model is turned to the
// walls' own bearing at the end.
export function forbiddenCity(c, { plan = {} }) {
  const k = new Kit();
  const red = k.part(c.red, c.red, 8), gold = k.part(c.gold, c.gold), white = k.part(c.stone, c.stone, 4),
        paving = k.part(c.path, c.path), dark = k.part(c.dark, c.dark);
  const { walls = {}, gates = [], majors = {}, halls = [], courts = [], pavilions = [] } = plan;
  const N = walls.north ?? 480, S = walls.south ?? -480, W = walls.west ?? 370, E = walls.east ?? -370;
  const T = walls.thickness || 9, wallH = 9.6;

  // a gold hipped roof over a hall: the ridge runs across (along y), the eaves fly out past the walls and
  // their outer edge hangs a little below the wall top, the way an eave sweeps
  const roof = (x, y, z, uSpan, vSpan, rise) =>
    k.hipRoof(gold, x, y, z, vSpan, uSpan, rise, true, Math.PI / 2);
  // a hall of red walls under gold: `double` adds the lower, wider eave of the great halls
  const pavilion = (x, y, z, uSpan, vSpan, wallH2, double = false) => {
    k.box(red, x, y, z, uSpan, vSpan, wallH2);
    if (double) {
      const lower = wallH2 * 0.52;
      roof(x, y, z + wallH2 - 0.7, uSpan * 1.24, vSpan * 1.16, lower + 0.7);
      const upU = uSpan * 0.56, upV = vSpan * 0.6, upH = wallH2 * 0.44;
      k.box(red, x, y, z + wallH2 - 0.7 + lower * 0.72, upU, upV, upH);
      roof(x, y, z + wallH2 - 0.7 + lower * 0.72 + upH - 0.8, upU * 1.42, upV * 1.5, wallH2 * 1.02 + 0.8);
    } else {
      roof(x, y, z + wallH2 - 0.7, uSpan * 1.18, vSpan * 1.2, wallH2 * 0.78 + 0.7);
    }
  };
  // a run of wall along the side it is named by, on the line the walls stand on
  const wallRun = (from, to, line, along) => {
    const a = Math.min(from, to), b = Math.max(from, to);
    if (b - a < 2) return;
    if (along === 'v') k.box(red, line, (a + b) / 2, 0.3, T, b - a, wallH);            // a wall of the north or south
    else k.box(red, (a + b) / 2, line, 0.3, b - a, T, wallH);                          // one of the east or west
  };
  const capRun = (from, to, line, along) => {
    const a = Math.min(from, to), b = Math.max(from, to);
    if (b - a < 2) return;
    if (along === 'v') k.box(gold, line, (a + b) / 2, 0.3 + wallH, T + 1.0, b - a, 0.9);
    else k.box(gold, (a + b) / 2, line, 0.3 + wallH, b - a, T + 1.0, 0.9);
  };
  // the bounds of one of the great structures, as the plan measured it: -> [centre u, centre v, u span, v span]
  const at = name => {
    const b = majors[name];
    return b ? [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b[1] - b[0], b[3] - b[2]] : null;
  };
  // a corner tower: four tiers of walls under eaves that fly out, 27.5 m to the finial — the tower the
  // walls turn to
  const cornerTower = (x, y) => {
    k.box(white, x, y, 0.3, 16, 16, 3.3);
    k.box(red, x, y, 3.6, 14, 14, 6.4);
    roof(x, y, 9.2, 19.6, 19.6, 3.6);
    k.box(red, x, y, 11.4, 10, 10, 4.2);
    roof(x, y, 14.8, 14.4, 14.4, 3.0);
    k.box(red, x, y, 16.6, 7.4, 7.4, 3.2);
    roof(x, y, 19.0, 10.8, 10.8, 2.6);
    k.box(red, x, y, 20.4, 5, 5, 2.6);
    roof(x, y, 22.2, 7.8, 7.8, 2.4);
    k.prism(gold, x, y, 24.2, 25.8, 0.55, 6);
    k.cap(gold, x, y, 25.8, 0.55, 6);
  };
  // 午门, the south gate: a platform straddling the wall, two wings reaching in, five towers on top —
  // the platform 41.4 m deep and 128 m across, 37.95 m to the roof of the centre tower
  const wumen = g => {
    const x = g.u, y = g.v, across = g.across || 128;
    k.box(white, x, y, 0.3, 43, across + 2, 1.7);                                      // the marble footing
    k.box(red, x, y, 2.0, 40, across, 10.4);                                           // the platform
    for (const [w2, off] of [[12, 0], [9, -40], [9, 40], [9, -62], [9, 62]])            // the five arches, proud of the face
      k.box(dark, x - 20.4, y + off, 2.2, 0.6, w2, 7.4);
    for (const side of [-1, 1]) k.box(red, x + 20 + 44, y + side * (across / 2 + 12), 0.3, 88, 24, 8.2);   // the wings
    pavilion(x + 4, y, 12.4, 18, 46, 9, true);                                         // the centre tower, wide across
    for (const side of [-1, 1]) for (const wu of [x + 26, x + 96])                     // the four towers of the wings
      pavilion(wu, y + side * (across / 2 + 14), 8.5, 19, 15, 6.5);
  };
  // 神武门, 东华门, 西华门: a lower platform on the wall with a tower of its own
  const gate = g => {
    const across = g.across || 42, deep = 30;
    const ns = Math.abs(g.v - (W + E) / 2) < Math.abs(g.u - (N + S) / 2);              // on a north or south wall?
    const out = ns ? Math.sign(g.u || 1) : Math.sign(g.v || 1);                        // which way the face looks out
    const ux = ns ? [deep, across] : [across, deep];
    k.box(white, g.u, g.v, 0.3, ux[0] + 2, ux[1] + 2, 1.4);
    k.box(red, g.u, g.v, 1.7, ux[0], ux[1], 8.6);
    for (const off of [-10, 0, 10]) {                                                  // the three arches
      if (ns) k.box(dark, g.u + out * (ux[0] / 2 + 0.3), g.v + off, 2.0, 0.6, 9, 6.6);
      else k.box(dark, g.u + off, g.v + out * (ux[1] / 2 + 0.3), 2.0, 9, 0.6, 6.6);
    }
    const tu = ns ? [ux[0] * 0.62, ux[1] * 0.6] : [ux[1] * 0.6, ux[0] * 0.62];
    if (g.double) pavilion(g.u, g.v, 10.3, tu[0], tu[1], 8.5, true);
    else pavilion(g.u, g.v, 10.3, tu[0], tu[1], 8);
  };
  // a bridge of the 内金水桥: a cambered slab of marble over the water, a parapet each side following the
  // camber, and posts of marble standing along them
  const bridge = (x, y, uSpan, vSpan) => {
    const rise = 0.8, span = uSpan / 2;
    for (const sx of [-1, 1]) k.box(white, x + sx * span / 2, y, 0.8, span, vSpan - 0.4, 0.55);
    k.box(white, x, y, 0.8 + rise, uSpan * 0.6, vSpan - 0.4, 0.55);
    for (const sx of [-1, 0, 1]) for (const sy of [-1, 1])                       // the posts at the rail's ends and crown
      k.box(white, x + sx * span * 0.9, y + sy * (vSpan / 2 - 0.5), 1.35 + Math.max(sx, 0) * rise, 0.5, 0.5, 0.95);
    for (const sx of [-1, 1]) for (const sy of [-1, 1])                          // the parapets, following the camber
      k.box(white, x + sx * span / 2, y + sy * (vSpan / 2 - 0.5), 1.35 + (sx > 0 ? rise : 0), span, 0.5, 0.8);
  };
  // the courts' own beasts and vessels, drawn by the shared builders below
  const lion = (x, y, h, goldBody) => lionAt(k, c, x, y, h, goldBody);
  const vat = (x, y, h) => vatAt(k, c, x, y, h);
  const creature = (x, y, h) => creatureAt(k, c, x, y, h);
  const dial = (x, y, kind) => dialAt(k, c, x, y, kind);
  const screen = s => screenAt(k, c, s);

  // the paved courts between the buildings, the plan's own slabs
  for (const [u, v, w, d] of courts) k.box(paving, u, v, 0.3, w, d, 0.5);

  // the four walls, red with a strip of gold tiles on top, broken where the gates stand
  const gaps = {};                                              // gaps in each wall's run, sorted as they stand
  for (const g of gates) {
    const ns = Math.abs(g.v - (W + E) / 2) < Math.abs(g.u - (N + S) / 2);
    const line = ns ? g.u : g.v;
    const mid = ns ? g.v : g.u;
    const key = ns ? (line > 0 ? 'N' : 'S') : (line > 0 ? 'W' : 'E');
    (gaps[key] = gaps[key] || []).push([mid - g.across / 2, mid + g.across / 2]);
  }
  const runWall = (key, from, to, line, along) => {
    let a = from;
    for (const [g0, g1] of (gaps[key] || []).sort((p, q) => p[0] - q[0])) {
      wallRun(a, g0, line, along);
      a = Math.max(a, g1);
    }
    wallRun(a, to, line, along);
    capRun(from, to, line, along);                              // the cap runs over the gates' own heads too
  };
  runWall('S', E, W, S, 'v');                                   // y across, from the east end to the west
  runWall('N', E, W, N, 'v');
  runWall('E', S, N, E, 'u');                                   // x along, from the south end to the north
  runWall('W', S, N, W, 'u');
  for (const [x, y] of [[N, W], [N, E], [S, W], [S, E]]) cornerTower(x, y);

  // the gates
  for (const g of gates) (g.kind === 'wumen' ? wumen : gate)(g);

  // the axis of the outer court, from the map: 太和门, then the three great halls on their marble
  const tm = at('太和门');
  if (tm) {
    k.box(white, tm[0], tm[1], 0.3, tm[2] + 10, tm[3] + 12, 1.9);
    pavilion(tm[0], tm[1], 2.2, tm[2] * 0.86, tm[3] * 0.72, 9, true);
  }
  const tj = at('太和殿'), zh = at('中和殿'), bh = at('保和殿');
  if (tj && bh) {
    const u0 = Math.min(tj[0] - tj[2] / 2, bh[0] - bh[2] / 2, zh ? zh[0] - zh[2] / 2 : 1e9) - 4;
    const u1 = Math.max(tj[0] + tj[2] / 2 + 22, bh[0] + bh[2] / 2 + 4);              // the 月台 reaches south past the hall
    const vHalf = Math.max(Math.abs(tj[1]) + tj[3] / 2, Math.abs(bh[1]) + bh[3] / 2) + 14;
    const uc = (u0 + u1) / 2, du = u1 - u0;
    k.box(white, uc, 0, 0.3, du, vHalf * 2, 2.71);
    k.box(white, uc, 0, 3.01, du - 8, vHalf * 2 - 8, 2.71);
    k.box(white, uc, 0, 5.72, du - 16, vHalf * 2 - 16, 2.71);
    const zT = 8.43;
    if (tj) pavilion(tj[0], tj[1], zT, tj[2] * 0.92, tj[3] * 0.92, 9.5, true);        // 太和殿: 26.92 m of hall
    if (zh) {                                                                          // 中和殿: square, under a pyramid
      k.box(red, zh[0], zh[1], zT, zh[2] * 0.92, zh[3] * 0.92, 7.5);
      roof(zh[0], zh[1], zT + 6.8, zh[2] * 1.3, zh[3] * 1.3, 6.4);
      k.prism(gold, zh[0], zh[1], zT + 13.2, zT + 15.2, 0.45, 6);
    }
    if (bh) pavilion(bh[0], bh[1], zT, bh[2] * 0.92, bh[3] * 0.92, 8, true);           // 保和殿
  }
  const qq = at('乾清门');
  if (qq) {
    k.box(white, qq[0], qq[1], 0.3, qq[2] + 8, qq[3] + 8, 1.4);
    pavilion(qq[0], qq[1], 1.7, qq[2] * 0.8, qq[3] * 0.62, 8);
  }

  // the inner court: 乾清宫, 交泰殿 and 坤宁宫 in a row, each on its own marble
  const qqg = at('乾清宫');
  if (qqg) {
    k.box(white, qqg[0], qqg[1], 0.3, qqg[2] + 10, qqg[3] + 12, 2.6);
    pavilion(qqg[0], qqg[1], 2.9, qqg[2] * 0.88, qqg[3] * 0.8, 8.5, true);
  }
  const jt = at('交泰殿');
  if (jt) {
    k.box(white, jt[0], jt[1], 0.3, jt[2] + 8, jt[3] + 8, 2.2);
    k.box(red, jt[0], jt[1], 2.5, jt[2] * 0.9, jt[3] * 0.9, 7.5);
    roof(jt[0], jt[1], 10.0, jt[2] * 1.35, jt[3] * 1.35, 5.6);
    k.prism(gold, jt[0], jt[1], 15.6, 17.4, 0.4, 6);
  }
  const kn = at('坤宁宫');
  if (kn) {
    k.box(white, kn[0], kn[1], 0.3, kn[2] + 8, kn[3] + 10, 2.2);
    pavilion(kn[0], kn[1], 2.5, kn[2] * 0.9, kn[3] * 0.8, 7.5);
  }
  const qad = at('钦安殿');
  if (qad) {
    k.box(white, qad[0], qad[1], 0.3, qad[2] + 6, qad[3] + 6, 1.6);
    pavilion(qad[0], qad[1], 1.9, qad[2] * 0.86, qad[3] * 0.78, 7);
  }
  // the round pavilions of the 御花园
  for (const p of pavilions) {
    k.prism(red, p.u, p.v, 0.5, 3.4, p.r * 0.6, 12);
    k.ring(gold, p.u, p.v, 0.3, 3.4 + p.r * 0.55, p.r * 1.3, 2.4, 12);
    k.prism(gold, p.u, p.v, 3.4 + p.r * 0.55, 3.4 + p.r * 0.55 + 1.2, 0.35, 6);
  }
  // the 内金水桥, five bridges each at its own mapped crossing of the 金水河
  for (const [u0, u1, v0, v1] of plan.bridges || [])
    bridge((u0 + u1) / 2, (v0 + v1) / 2, u1 - u0, v1 - v0);

  // the decorations, where the plan says: the map's own beasts and vessels, and the rows and pairs the
  // courts' manner asks for (the plan's measure, never a hand-typed place)
  for (const [kind, u, v] of plan.decor || []) {
    if (kind === 'lion') lion(u, v, 4.5, true);                    // the bronze lions of the 太和门
    else if (kind === 'creature') creature(u, v);
    else if (kind === 'dial') dial(u, v, v > 0 ? 'sundial' : 'measure');   // west the sundial, east the measure
    else vat(u, v);
  }
  if (plan.screen) screen(plan.screen);

  // the lesser halls, every one where the map has it
  for (const [u, v, w, d, h, kind] of halls) {
    if (kind === 'gallery') {                                  // a court wall with its cap of tiles
      k.box(red, u, v, 0.3, w, d, 4.4);
      k.box(gold, u, v, 4.7, w * 1.2, d * 1.25, 0.7);
    } else {
      k.box(red, u, v, 0.5, w, d, h * 0.68);
      roof(u, v, 0.5 + h * 0.68 - 0.5, w * 1.14, d * 1.16, h * 0.36 + 0.5);
    }
  }

  // the whole compound stands by the Ming surveyors: turn it to the walls' own bearing
  const angle = plan.angle || 0;
  if (angle) {
    const cA = Math.cos(angle), sA = Math.sin(angle);
    for (let i = 0; i < k.vertices.length; i += 6) {
      const x = k.vertices[i], y = k.vertices[i + 1];
      k.vertices[i] = x * cA - y * sA;
      k.vertices[i + 1] = x * sA + y * cA;
    }
  }
  return k;
}

// 祈年殿, the Hall of Prayer for Good Harvests: three drums of red under three eaves of blue glazed
// tiles sweeping out and down, a round hall thirty metres across and thirty-eight metres tall on two
// tiers of white marble. The measures are the record's own; the roofs' blue is the nearest tile in the
// palette to the glazed 靛蓝.
export function qiNianDian(c, { height = 38, diameter = 30 }) {
  const k = new Kit();
  const white = k.part(c.stone, c.stone, 4), red = k.part(c.red, c.red, 8), blue = k.part(c.verdigris, c.verdigris), gold = k.part(c.gold, c.gold);
  k.prism(white, 0, 0, 0, 2.6, diameter * 0.75, 24);
  k.prism(white, 0, 0, 2.6, 5.2, diameter * 0.6, 24);
  const tiers = 3, each = (height - 5.2 - 5) / tiers;
  let r = diameter / 2, z = 5.2;
  for (let i = 0; i < tiers; i++) {
    k.prism(red, 0, 0, z, z + each * 0.68, r * 0.5, 24);
    k.ring(blue, 0, 0, r * 0.54, z + each * 0.68, r, z + each * 0.3, 24);
    z += each * 0.68;
    r *= 0.74;
  }
  k.ring(gold, 0, 0, 0, z + 4.5, r * 0.52, z, 24);
  k.prism(gold, 0, 0, z + 4.5, z + 7.5, 0.4, 6);
  return k;
}

// 天安门 (and 端门 beside it), the gates on the way to the palace: a marble footing, the deep red platform
// with its five (three at 端门) arches and a parapet of marble on top, and over it the nine-bay tower,
// two eaves of gold — 34.7 m to the ridge at 天安门. The width, depth and the two heights are the map's
// and the record's own, filled in by the bake; the 华表 stand where the map has them.
export function gateTower(c, { width = 121, depth = 41, wallH = 14.6, towerH = 34.7, huabiao = [], lions = [] }) {
  const k = new Kit();
  const white = k.part(c.stone, c.stone, 4), red = k.part(c.red, c.red, 8), gold = k.part(c.gold, c.gold),
        dark = k.part(c.dark, c.dark);
  // the platform, its footing, the arches in its south face and the parapet on its top
  // (`depth` runs along the axis, x; `width` across it, y)
  k.box(white, 0, 0, 0, depth + 3, width + 3, 1.7);
  k.box(red, 0, 0, 1.7, depth, width, wallH - 1.7);
  const arches = 5, gap = width / (arches + 1.2);
  for (let i = 0; i < arches; i++) {
    const y = (i - (arches - 1) / 2) * gap, w = i === (arches - 1) / 2 ? gap * 0.86 : gap * 0.62;
    k.box(dark, -depth / 2 - 0.3, y, 2.0, 0.6, w, wallH - 3.4);                       // proud of the face, reading as the opening
  }
  for (const [px, py, pw, pd] of [[0, width / 2 - 0.45, depth - 1, 0.9], [0, -width / 2 + 0.45, depth - 1, 0.9],
                                  [depth / 2 - 0.45, 0, 0.9, width - 1], [-depth / 2 + 0.45, 0, 0.9, width - 1]])
    k.box(white, px, py, wallH, pw, pd, 1.15);                                        // the parapet of marble
  // the tower: walls of red, the lower eave flying wide, the upper walls and the roof of gold over them;
  // stacked so the ridge lands at `towerH`
  const tw = width * 0.78, td = depth * 0.58, lowerWalls = towerH - wallH - 14.5;
  k.box(red, 0, 0, wallH, td, tw, lowerWalls);
  k.hipRoof(gold, 0, 0, wallH + lowerWalls - 0.7, tw * 1.3, td * 1.38, 5.6 + 0.7, true, Math.PI / 2);
  const upZ = wallH + lowerWalls + 3.6, upH = towerH - upZ - 7.2;
  k.box(red, 0, 0, upZ, td * 0.58, tw * 0.54, upH);
  k.hipRoof(gold, 0, 0, upZ + upH - 0.8, tw * 0.76, td * 0.84, 7.2 + 0.8, true, Math.PI / 2);
  // the 华表: a white column, its cloud plate and the beast's ball on top
  for (const [u, v] of huabiao) {
    k.prism(white, u, v, 0, 1.3, 1.1, 8);
    k.prism(white, u, v, 1.3, 8.6, 0.7, 8);
    k.box(white, u, v, 6.4, 2.6, 0.5, 0.8);                                           // the cloud plate, across
    k.prism(gold, u, v, 8.6, 9.8, 0.5, 6);
    k.cap(gold, u, v, 9.8, 0.5, 6);
  }
  // the stone lions, where the bake measured them: a pair each side of the way through
  for (const [x, y] of lions || []) lionAt(k, c, x, y, 4.5);
  return k;
}

// 国家大剧院, the National Centre for the Performing Arts: a titanium ellipsoid — a hundred and ten
// steps of it, each a little narrower than the last — sitting in its pool of water. The 212 m of
// length, 144 m of depth and 46 m of height are the record's own; the steps are the pixel map's way
// of a smooth shell.
export function eggHall(c, { width = 212, depth = 144, height = 46, steps = 14 }) {
  const k = new Kit();
  const glass = k.part(c.glass, c.glass, 5), metal = k.part(c.silver, c.silver);
  for (let i = 0; i < steps; i++) {
    const z = i * height / steps;
    const t = z / height;
    k.box(i % 2 ? glass : metal, 0, 0, z, width * Math.sqrt(1 - t * t), depth * Math.sqrt(1 - t * t), height / steps);
  }
  return k;
}

// 绿城·汀岸芷兰轩, a finished estate the height data set never saw: the map has its plot but not one house
// of it. Eighteen low-rise slabs of six to eleven storeys round a garden court — a pool, a kids' pool, a
// hard court, a round pavilion with a white sculpture by it. Everything is laid out in metres from where
// the landmark stands (the plot's middle), turned to the plot's own bearing (`angle`, from the satellite):
// each building [u along the long axis, v across, width, depth, storeys]. The measures come off the
// satellite, the storeys off the estate's own annotated 鸟瞰图 (18 幢 6–11 层). The courtyard's lawn is a
// slab of its own: the land cover there still reads as the bare ground the construction site was.
export function residentialCourt(c, { angle = 0, buildings = [], lawn = null, pool = null, kidsPool = null,
    court = null, plaza = null, pavilion = null, sculptures = [] }) {
  const k = new Kit();
  const wall = k.part(c.silver, c.roof, 4), white = k.part(c.white, c.white), ground = k.part(c.path, c.path),
        water = k.part(c.pond, c.pond), sport = k.part(c.court, c.court), lawnPart = k.part(c.grass, c.grass);
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const spot = (u, v) => [u * ca - v * sa, u * sa + v * ca];
  const slab = (part, where, h) => {
    const [x, y] = spot(where[0], where[1]);
    k.box(part, x, y, 0, where[2], where[3], h, angle);
  };
  if (lawn) slab(lawnPart, lawn, 1.5);
  for (const [u, v, w, d, storeys] of buildings) slab(wall, [u, v, w, d], storeys * 3 + 0.9);
  if (pool) slab(water, pool, 1.6);
  if (kidsPool) slab(water, kidsPool, 1.55);
  if (court) slab(sport, court, 1.62);
  if (plaza) {
    const [x, y] = spot(plaza[0], plaza[1]);
    k.cap(ground, x, y, 1.62, plaza[2], 24);
  }
  if (pavilion) {
    const [u, v, r, h] = pavilion, [x, y] = spot(u, v);
    k.prism(white, x, y, 0, h * 0.66, r * 0.8, 12);
    k.ring(white, x, y, r * 0.3, h, r, h * 0.6, 12);
    k.cap(white, x, y, h, r * 0.3, 12);
  }
  for (const s of sculptures) slab(white, s, 2.6);
  return k;
}

// 人民英雄纪念碑, the monument in the middle of the square: three steps of granite, the plinth the reliefs
// wrap, and the shaft drawing in as it rises to 37.94 m. The height is the map's own tag; the steps
// follow the footprint the map gives and the photographs.
export function heroMonument(c, { height = 37.94, width = 46, depth = 69 }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone, 10), grey = k.part(c.grey, c.grey, 10);   // plain stone, no windows
  k.box(grey, 0, 0, 0, depth, width, 1.5);                                     // the bottom step
  k.box(stone, 0, 0, 1.5, depth * 0.72, width * 0.72, 1.7);                    // the second step
  k.box(stone, 0, 0, 3.2, depth * 0.42, width * 0.42, 4.6);                    // the plinth with the reliefs
  let z = 7.8, d = depth * 0.2, w = width * 0.2;
  const steps = 4, shaftH = height - 7.8 - 2.4;
  for (let i = 0; i < steps; i++) {                                            // the shaft, tapering gently
    k.box(stone, 0, 0, z, d, w, shaftH / steps);
    z += shaftH / steps;
    d *= 0.88; w *= 0.88;
  }
  k.box(grey, 0, 0, z, d * 1.8, w * 1.8, 2.4);                                 // the cap
  return k;
}

// 毛主席纪念堂 and 中国国家博物馆: a plinth of steps, a hall of pale stone with a ring (or one face) of
// square pillars standing proud of the wall, a cornice and a flat roof with its band. The Memorial Hall
// is 105.5 m square and 33.6 m tall; the Museum keeps its own footprint, 42.5 m to the cornice, its
// pillars on the face towards the square. `width` runs across (east-west), `depth` along the axis.
export function colonnadeHall(c, { width = 105.5, depth = 105.5, height = 33.6, body = 0, porch = 'all', roofBand = 'gold', groups = [] }) {
  const k = new Kit();
  const cream = k.part(c.cream, c.cream, 10), white = k.part(c.white, c.white), gold = k.part(c.gold, c.gold);   // a plain pale-stone wall; the colonnade carries the detail
  const dv = body || width, du = body || depth, hallH = height - 7.2;   // plinth, cornice and roof band close on `height`
  k.box(white, 0, 0, 0, du + 6, dv + 6, 2.6);                                  // the plinth of steps
  k.box(cream, 0, 0, 2.6, du - 3, dv - 3, hallH);                              // the hall, the pillars proud of it
  const faces = porch === 'all' ? [[0, -1], [0, 1], [-1, 0], [1, 0]]
               : porch === 'west' ? [[0, 1]] : [[0, -1]];
  for (const [fx, fy] of faces) {
    const length = fx ? dv : du;                                               // the face runs this way
    const bays = Math.max(6, Math.round(length / 5.4));
    for (let i = 0; i <= bays; i++) {
      const off = (i / bays - 0.5) * (length - 3);
      const px = fx ? (du - 3) / 2 * fx : off, py = fx ? off : (dv - 3) / 2 * fy;
      k.box(cream, px, py, 2.6, 2.2, 2.2, hallH + 1.2);                        // a pillar
    }
    const lx = fx ? (du - 1) / 2 * fx : 0, ly = fx ? 0 : (dv - 1) / 2 * fy;
    k.box(cream, lx, ly, 2.6 + hallH + 1.2, fx ? 2.4 : length, fx ? length : 2.4, 0.9);  // the porch's beam
  }
  k.box(cream, 0, 0, 2.6 + hallH + 2.1, du, dv, 1.3);                          // the cornice, flush
  const zBand = 2.6 + hallH + 3.4, bw = roofBand === 'gold' ? gold : cream;
  for (const [px, py, pw, pd] of [[0, dv / 2 - 1.8, du, 3.6], [0, -dv / 2 + 1.8, du, 3.6],
                                  [du / 2 - 1.8, 0, 3.6, dv - 7.2], [-du / 2 + 1.8, 0, 3.6, dv - 7.2]])
    k.box(bw, px, py, zBand, pw, pd, 0.9);                                     // the roof's band, a rim of it
  // the sculpture groups at the fronts, where the bake measured them: each a base with three figures of
  // white stone standing together
  for (const [gx, gy] of groups || []) {
    k.box(white, gx, gy, 0, 9, 5, 1.2);
    for (const f of [-1, 0, 1]) {
      k.box(white, gx, gy + f * 1.7, 1.2, 2.2, 1.3, 2.2);                      // a figure, standing
      k.box(white, gx, gy + f * 1.7, 3.4, 1.2, 1.2, 1.3);
      k.box(white, gx, gy + f * 1.7, 4.7, 0.8, 0.8, 0.7);
    }
  }
  return k;
}

// 人民大会堂, the hall of the people on the square's west side: a podium of steps, the wings' slab under a
// flat cornice, the centre bay a step taller, and the colonnade of twelve down the front that faces the
// square — 46.5 m to the cornice, as the record gives it. The footprint is the map's own.
export function congressHall(c, { width = 336, depth = 216, height = 46.5 }) {
  const k = new Kit();
  const cream = k.part(c.cream, c.cream, 10), white = k.part(c.white, c.white), gold = k.part(c.gold, c.gold);   // a plain pale-stone wall; the colonnade carries the detail
  const wingH = height * 0.87 - 1.8;
  k.box(white, 0, 0, 0, depth, width, 1.8);                                    // the podium
  k.box(cream, 0, 0, 1.8, depth * 0.94, width * 0.97, wingH);                  // the wings' slab
  k.box(cream, 0, -width * 0.16, 1.8, depth * 0.6, width * 0.4, height - 1.8); // the centre bay, taller
  const cy = -width * 0.16;
  for (const [px, py, pw, pd] of [[0, cy + width * 0.21 - 2, depth * 0.62, 4], [0, cy - width * 0.21 + 2, depth * 0.62, 4],
                                  [depth * 0.31 - 2, cy, 4, width * 0.42 - 4], [-depth * 0.31 + 2, cy, 4, width * 0.42 - 4]])
    k.box(white, px, py, height - 1.8, pw, pd, 1.5);                           // its cornice, a rim
  const wz = 1.8 + wingH;
  for (const [px, py, pw, pd] of [[0, width * 0.485 - 2.2, depth * 0.96, 4.4], [0, -width * 0.485 + 2.2, depth * 0.96, 4.4],
                                  [depth * 0.48 - 2.2, 0, 4.4, width * 0.97 - 8.8], [-depth * 0.48 + 2.2, 0, 4.4, width * 0.97 - 8.8]])
    k.box(white, px, py, wz, pw, pd, 1.3);                                     // the wings' cornice, a rim of it
  const bays = 12;                                                             // the twelve of the colonnade
  const front = -width * 0.485 + 1.2;                                          // proud of the wings' east face
  for (let i = 0; i < bays; i++) {
    const u = (i / (bays - 1) - 0.5) * depth * 0.66;
    k.box(cream, u, front, 1.8, 3.0, 3.0, height * 0.55);
  }
  k.box(cream, 0, front, 1.8 + height * 0.55, depth * 0.7, 4.6, 1.7);          // the porch's beam
  k.box(gold, 0, front, 1.8 + height * 0.55 + 1.7, depth * 0.68, 4.0, 0.5);
  return k;
}

// 正阳门, the great front gate of the old city: a brick platform 13.2 m high with three arches, and over
// it the tower of two eaves under grey tiles — 42 m in all, the tallest of the gates. The platform's
// measures are the map's own (clamped to the record's 62 m across where the map drew the walls beside it).
export function cityGate(c, { width = 62, depth = 24, platformH = 13.2, height = 42, lions = [] }) {
  const k = new Kit();
  const brick = k.part(c.grey, c.grey, 4), red = k.part(c.red, c.red, 8), dark = k.part(c.dark, c.dark),
        tile = k.part(c.slate, c.slate);
  const across = Math.min(width, 62);
  k.box(brick, 0, 0, 0, depth, across, platformH);
  for (const [w, off] of [[12, 0], [8, -16], [8, 16]])
    k.box(dark, -depth / 2 - 0.3, off, 2.2, 0.6, w, platformH - 3.6);          // the arches, proud of the face
  const tw = across * 0.6, td = depth * 1.1, wallH2 = 11;
  k.box(red, 0, 0, platformH, td, tw, wallH2);
  k.hipRoof(tile, 0, 0, platformH + wallH2 - 0.6, tw * 1.4, td * 1.34, 3.4 + 0.6, true, Math.PI / 2);
  k.box(red, 0, 0, platformH + wallH2 + 2.2, td * 0.72, tw * 0.66, 4.6);
  const topZ = platformH + wallH2 + 2.2 + 4.6 - 0.7;
  k.hipRoof(tile, 0, 0, topZ, tw * 0.92, td * 1.0, height - topZ, true, Math.PI / 2);
  for (const [x, y] of lions || []) lionAt(k, c, x, y, 4.5);           // the stone pair at its front
  return k;
}

// 正阳门箭楼, the arrow tower at the barbican's south face: a raked platform of brick 12 m high, and the
// slat tower over it — four bands of walls with three tiers of grey eaves between, the rows of arrow
// slits dark in every face. 38 m in all, as the record gives it.
export function arrowTower(c, { width = 62, depth = 32, platformH = 12, height = 38 }) {
  const k = new Kit();
  const brick = k.part(c.grey, c.grey, 4), red = k.part(c.red, c.red, 8), dark = k.part(c.dark, c.dark),
        tile = k.part(c.slate, c.slate);
  k.box(brick, 0, 0, 0, depth, width, platformH);
  const tw = width * 0.68, td = depth * 0.78;
  const bands = [[7.0, 0], [3.2, 2.4], [2.8, 2.2], [2.2, 2.0]];               // walls, then the eave over them
  let z = platformH;
  for (let i = 0; i < bands.length; i++) {
    const [h, eave] = bands[i], shrink = 1 - i * 0.1;
    k.box(red, 0, 0, z, td * shrink, tw * shrink, h);
    for (const face of [-1, 1]) k.box(dark, face * (td * shrink / 2 + 0.25), 0, z + 1.6, 0.5, tw * shrink * 0.7, 2.2);  // the slits
    z += h;
    if (eave && z + eave < height - 4) {
      k.hipRoof(tile, 0, 0, z - 0.5, tw * shrink * 1.3, td * shrink * 1.35, eave + 0.5, true, Math.PI / 2);
      z += eave;
    }
  }
  k.hipRoof(tile, 0, 0, z - 0.5, tw * 0.6, td * 0.62, height - z + 0.5, true, Math.PI / 2);   // the roof
  return k;
}

// 国旗杆, the flagpole the square is known by: a granite base, a white pole 22.5 m, and the flag at its
// head. The height is the map's own tag.
export function flagpole(c, { height = 22.5 }) {
  const k = new Kit();
  const white = k.part(c.white, c.white), red = k.part(c.red, c.red), metal = k.part(c.metal, c.metal);
  k.box(white, 0, 0, 0, 4.5, 4.5, 1.3);                                        // the base
  k.prism(white, 0, 0, 1.3, height, 0.3, 8);                                   // the pole
  k.prism(metal, 0, 0, height, height + 0.7, 0.34, 6);                         // the ball on top
  k.quad(red, [[0.3, -0.15, height - 3.4], [5.1, -0.15, height - 3.4], [5.1, -0.15, height - 0.7], [0.3, -0.15, height - 0.7]], 0, -1);   // the flag
  return k;
}

// 孙中山像, the statue at the square's west edge: a pedestal of stone and the figure standing over it —
// where the map has it, as tall as the record gives.
export function statueFigure(c, { height = 6.5 }) {
  const k = new Kit();
  const white = k.part(c.white, c.white), stone = k.part(c.stone, c.stone), dark = k.part(c.dark, c.dark);
  k.box(stone, 0, 0, 0, 4.4, 4.4, 2.2);                                        // the pedestal
  const f = height - 2.2;
  k.box(white, 0, 0, 2.2, 1.5, 0.9, f * 0.42);                                 // the figure's legs and coat
  k.box(white, 0, 0, 2.2 + f * 0.42, 1.9, 1.1, f * 0.28);                      // the chest
  k.box(white, 0, 0.55, 2.2 + f * 0.45, 0.5, 1.1, f * 0.3);                    // an arm held across
  k.box(dark, 0, 0, 2.2 + f * 0.70, 1.6, 1.2, 0.35);                           // the shoulders
  k.box(white, 0, 0, 2.2 + f * 0.70 + 0.35, 0.75, 0.75, 0.4);                  // the head
  return k;
}

// ---- 东京与纽约（2026-12）-----------------------------------------------------------------------------------

// A tower of truss, after the manner of Tokyo Tower and the Skytree: four legs of orange-and-white
// (or all white) lattice that lean in as they rise, a cabin over each of the `decks`, and an antenna
// on top. The real heights are the towers' own; the lattice is by manner — posts that step in segment
// by segment, and braces across them.
export function latticeTower(c, { height = 333, base = 80, legs = 125, decks = [{ z: 150, w: 58, h: 10 }, { z: 250, w: 16, h: 5 }], antenna = 30, bands = true }) {
  const k = new Kit();
  const a = k.part(c.orange, c.orange), b = k.part(c.white, c.white), cabin = k.part(c.white, c.white, 5), dark = k.part(c.dark, c.dark, 5), metal = k.part(c.metal, c.metal);
  const band = i => (bands && i % 3 === 2) ? a : b;                   // the paint: white with bands of orange
  const foot = base / 2;
  const radius = z => foot * Math.max(0.16, 1 - Math.pow(z / legs, 1.35) * 0.9);   // the legs' square half width
  const segs = 13;
  for (let i = 0; i < segs; i++) {
    const z0 = legs * i / segs, z1 = legs * (i + 1) / segs, r0 = radius(z0), r1 = radius(z1);
    for (const sx of [-1, 1]) for (const sy of [-1, 1])                // the four posts, stepping inwards
      k.box(band(i), sx * (r0 + r1) / 2, sy * (r0 + r1) / 2, z0, 1.7, 1.7, z1 - z0);
    for (const side of [-1, 1]) {                                      // braces across, both ways
      const r = Math.max(r0, r1);
      k.box(band(i), 0, side * (r0 + r1) / 2, z1 - 0.5, r * 2, 0.9, 0.9);
      k.box(band(i), side * (r0 + r1) / 2, 0, z1 - 0.5, 0.9, r * 2, 0.9);
    }
  }
  for (const [n, { z, w, h }] of decks.entries()) {                    // the cabins: a dark band between two slabs
    k.box(cabin, 0, 0, z - 1.2, w, w, 1.2);
    k.box(dark, 0, 0, z, w * 0.92, w * 0.92, h);
    k.box(cabin, 0, 0, z + h, w * 0.98, w * 0.98, 1.4);
    k.box(dark, 0, 0, z + h + 1.4, w * 0.8, w * 0.8, 0.8);             // the viewing floor set back
  }
  const top = Math.max(decks[decks.length - 1].z + decks[decks.length - 1].h + 2.2, legs);
  k.prism(band(3), 0, 0, top, top + (height - antenna - top) * 0.9, 2.2, 4); // the upper shaft
  k.prism(metal, 0, 0, height - antenna, height, 0.8, 6);                    // the antenna
  k.cap(metal, 0, 0, height, 0.8, 6);
  return k;
}

// A suspension bridge along the map's x axis: a deck on two towers, the main cables sagging between the
// tower tops and anchoring at the banks, hangers every eight metres. The towers are stone with open
// doorways (the Brooklyn Bridge's gothic arches) or steel; the deck is the roadway's width.
export function suspensionBridge(c, { length = 1050, width = 24, towerH = 84, deckZ = 39, towerAt = 0.46, stone = true, cable = 'dark' }) {
  const k = new Kit();
  const masonry = k.part(c.stone, c.stone), wire = k.part(cable === 'dark' ? c.dark : c.white, c.dark), deckPart = k.part(c.deck, c.steel), rail = k.part(c.steel, c.steel);
  const half = width / 2, a = length * towerAt / 2;                    // the towers' half distance
  k.box(deckPart, 0, 0, deckZ, length, width, 1.6);                    // the roadway
  for (const side of [-1, 1]) {                                        // the stiffening truss below, and the handrails
    const y = side * (half - 0.4);
    k.box(rail, 0, side * half, deckZ + 1.6, length, 0.5, 1.2);
    for (let x = -length / 2 + 10; x < length / 2; x += 10) k.box(rail, x, y, deckZ - 1.3, 0.8, 0.8, 1.3);
  }
  const sag = at => {                                                  // the cable's height over the deck at x
    const t = Math.abs(at) / a;
    if (t <= 1) return towerH - (towerH - deckZ - 1.8) * (1 - t * t);  // a parabola between the tower tops
    const u = (t - 1) / (length / 2 / a - 1);
    return towerH - u * u * (towerH - deckZ + 2.2);                    // and the anchor's slope beyond
  };
  const steps = 44;
  for (const side of [-1, 1]) {
    const y = side * (half - 1.1);
    for (let i = 0; i < steps; i++) {                                  // the main cable, band by band
      const x0 = (i / steps - 0.5) * length, x1 = ((i + 1) / steps - 0.5) * length;
      const c0 = sag(x0), c1 = sag(x1);
      k.quad(wire, [[x0, y, c0], [x1, y, c1], [x1, y, c1 + 0.7], [x0, y, c0 + 0.7]], 0, side);
      const xm = (x0 + x1) / 2;                                        // a hanger every so often, cable to deck
      if (sag(xm) > deckZ + 2.4 && i % 4 === 1) k.quad(wire, [[xm - 0.25, y, deckZ + 1.8], [xm + 0.25, y, deckZ + 1.8], [xm + 0.25, y, sag(xm)], [xm - 0.25, y, sag(xm)]], 0, side);
    }
  }
  for (const side of [-1, 1]) {                                        // the towers
    const x = side * a, w = stone ? 20 : 16, d = stone ? 24 : 18;
    if (stone) {
      // two stone piers with an open doorway between them, a lintel over the pair, and a small cap
      const pier = (w - 5.4) / 2;
      for (const face of [-1, 1]) k.box(masonry, x, face * (d / 2 - pier / 2), -1, w, pier, towerH + 1);
      k.box(masonry, x, 0, -1, w, d, towerH * 0.22);                     // the sill below the doorways
      k.box(masonry, x, 0, towerH * 0.52, w, d, towerH * 0.48);          // the lintel band over them
      for (const face of [-1, 1]) k.box(masonry, x, face * (d / 2 - 1.5), towerH + 1, w + 2, 3, 1.6);   // the caps
    } else {
      k.box(cable === 'dark' ? rail : wire, x, 0, -1, w, d, towerH + 1.4);
      for (const face of [-1, 1]) k.box(masonry, x, face * (d / 2 - 1.4), towerH + 1.4, w + 1.6, 2.8, 1.2);
      for (const [zz, hh] of [[towerH * 0.3, 0.8], [towerH * 0.62, 0.8]]) k.box(masonry, x, 0, zz, w + 0.8, d + 0.8, hh);   // the steel towers' cross bracing
    }
  }
  return k;
}

// A torii: two round posts that lean a little towards each other, a top beam with its ends rising past
// them (the kasagi), a second beam under it (the shimaki), and a tie lower down (the nuki).
export function torii(c, { height = 12, span = 16.6, wood = 'dark' }) {
  const k = new Kit();
  const post = k.part(wood === 'red' ? c.red : c.wood, c.wood), tie = k.part(wood === 'red' ? c.red : c.wood, c.wood);
  const lean = 0.09;
  for (const side of [-1, 1]) {
    const x = side * span / 2, topX = x * (1 - lean * 2);
    for (let i = 0; i < 5; i++) {                                      // the post, leaning in step by step
      const z0 = height * i / 5, z1 = height * (i + 1) / 5;
      const x0 = x * (1 - lean * i / 2), x1 = x * (1 - lean * (i + 1) / 2);
      k.box(post, (x0 + x1) / 2, 0, z0, z1 === height ? 1.7 : Math.hypot(x1 - x0, z1 - z0) * 0.34, 1.7, z1 - z0 + (i === 4 ? 0.2 : 0));
    }
    k.prism(post, topX, 0, height, height + 0.7, 0.95, 6);             // the post's cap
  }
  const topX = span / 2 * (1 - lean * 2);
  k.box(tie, 0, 0, height + 0.7, span + 4.4, 2.4, 1.5);                // the kasagi, past the posts at both ends
  k.box(tie, 0, 0, height + 2.2, span + 1.6, 2.0, 1.1);                // the shimaki
  k.box(tie, 0, 0, height - 2.6, span - 1.4, 1.4, 1.4);                // the nuki, through the posts
  k.box(tie, 0, 0, height - 1.2, 1.0, 1.2, 1.2);                       // the little strut between beam and tie
  return k;
}

// A gate of a temple or a shrine: two columns under one great tiled roof whose eaves fly out past them,
// and — where `lantern` — a big red paper lantern hanging in the opening (the Thunder Gate of Asakusa).
export function templeGate(c, { width = 12, depth = 9, height = 6, roof = 4.4, lantern = 0, wood = 'red' }) {
  const k = new Kit();
  const wall = k.part(wood === 'red' ? c.red : c.wood, c.tile, 8), tiles = k.part(c.tile, c.tile), red = k.part(c.red, c.red), dark = k.part(c.dark, c.dark);
  const hw = width / 2;
  for (const side of [-1, 1]) k.prism(wall, side * hw * 0.78, 0, 0, height, 1.15, 4);     // the columns
  k.box(wall, 0, 0, 0, width, depth, height * 0.72);                                      // the low side walls
  k.ring(tiles, 0, 0, Math.max(width, depth) * 0.30, height + roof, Math.max(width, depth) * 0.92, height, 4, Math.PI / 4);   // the great roof
  k.ring(tiles, 0, 0, 0, height + roof + Math.max(width, depth) * 0.28, Math.max(width, depth) * 0.30, height + roof, 4, Math.PI / 4);
  if (lantern) {
    ball(k, red, 0, 0, height - lantern * 0.42, lantern * 0.5, 4, 12);                    // the big lantern
    k.box(dark, 0, 0, height + 0.2, 0.35, 0.35, lantern * 0.35);                          // hanging from the tie beam
    k.cap(red, 0, 0, height - lantern * 0.42 + lantern * 0.5, lantern * 0.3, 8);
    k.cap(dark, 0, 0, height - lantern * 0.42 - lantern * 0.5, lantern * 0.3, 8);         // the cap and its base
  }
  return k;
}

// The main hall of a temple: a wide hall whose great hipped roof sweeps out past the walls, with the
// red columns and lattice the buildings' shader draws for archetype 8. Asakusa's Hondo, Zojoji's Daiden.
export function templeHall(c, { length = 60, depth = 50, height = 14, rise = 12, eave = 0.36 }) {
  const k = new Kit();
  const wall = k.part(c.red, c.tile, 8), tiles = k.part(c.tile, c.tile), stone = k.part(c.stone, c.stone);
  k.box(stone, 0, 0, 0, length * 1.06, depth * 1.06, 1.4);                               // the podium
  k.box(wall, 0, 0, 1.4, length, depth, height);
  const out = Math.min(length, depth) * eave;                                            // the eave: the roof at two pitches
  k.hipRoof(tiles, 0, 0, height, length + out * 2, depth + out * 2, rise * 0.34, true);  // first out and shallow
  k.hipRoof(tiles, 0, 0, height + rise * 0.34, length * 0.78, depth * 0.72, rise * 0.66, true);
  return k;
}

// Tokyo Station's Marunouchi range: a long red-brick hall of two storeys with an attic, an octagonal
// dome over each end pavilion, and the big middle entrance with its gable. The 335 m and 20 m the
// building is; the domes are 11 m over the top.
export function marunouchiStation(c, { length = 335, depth = 20, height = 18.5, dome = 11 }) {
  const k = new Kit();
  const brick = k.part(c.brick, c.brick, 2), cream = k.part(c.cream, c.cream, 4), slate = k.part(c.slate, c.slate), white = k.part(c.white, c.white, 4), metal = k.part(c.metal, c.metal);
  k.box(brick, 0, 0, 0, length, depth, height);                                          // the brick range
  k.box(cream, 0, 0, height, length * 0.985, depth * 0.94, 2.2);                         // the attic band
  for (const side of [-1, 1]) {
    const x = side * (length / 2 - dome);
    k.prism(brick, x, 0, 0, height + 1.5, dome * 0.86, 8, Math.PI / 8);                  // the end pavilion, square to the range
    ball(k, slate, x, 0, height + 1.5 + dome * 0.30, dome * 0.62, 4, 12);                // the octagonal dome
    k.prism(metal, x, 0, height + 1.5 + dome * 0.92, height + 1.5 + dome * 0.92 + 4.5, 0.3, 6);
  }
  k.box(brick, 0, 0, 0, length * 0.12, depth * 1.22, height + 3.4);                      // the middle risalit
  k.hipRoof(slate, 0, 0, height + 3.4, length * 0.13, depth * 1.22, 3.2, false);         // its gable
  k.box(white, 0, 0, 0, length * 0.05, depth * 1.28, height + 1.2);                      // the entrance stone
  return k;
}

// The Chrysler Building: a dark-brick shaft set back tier by tier, and the crown — seven arcs of
// triangles rising inwards — under the needle. The 319 m and 62 m the crown is the building's own.
export function chrysler(c, { height = 319, width = 36, crown = 62, tiers = 4 }) {
  const k = new Kit();
  const brick = k.part(c.dark, c.dark, 2), white = k.part(c.cream, c.cream, 2), metal = k.part(c.metal, c.metal), silver = k.part(c.silver, c.silver);
  k.box(brick, 0, 0, 0, width * 2.1, width * 2.1, 4);                                    // the street block's podium
  const shaft = height - crown;
  let w = width, z = 4;
  for (let i = 0; i < tiers; i++) {                                                      // the setbacks
    const rise = shaft * 0.62 / tiers;
    k.prism(brick, 0, 0, z, z + rise, w / 2, 4);
    k.box(white, 0, 0, z + rise, w * 1.06, w * 1.06, 1.6);                               // each set back by a white band
    z += rise + 1.6;
    w *= 0.86;
  }
  const rise = shaft - z;
  k.prism(brick, 0, 0, z, z + rise, w / 2, 4);
  z += rise;
  const arcs = 6;                                                                        // the crown: arcs of triangles
  for (let i = 0; i < arcs; i++) {
    const r = w / 2 * (1 - i / arcs), next = w / 2 * (1 - (i + 1) / arcs);
    k.ring(silver, 0, 0, next * 0.9, z + crown * (i + 1) / arcs, r, z + crown * i / arcs, 4);
  }
  k.prism(metal, 0, 0, z + crown * 0.75, height, 0.6, 6);                                // the needle
  k.cap(metal, 0, 0, height, 0.6, 6);
  return k;
}

// One World Trade Center: a glass shaft whose square base climbs as a taper to a square top, the
// chamfered corners letting the walls twist a quarter turn on the way, and the 124 m antenna over it.
export function oneWtc(c, { height = 541, width = 64, roof = 417 }) {
  const k = new Kit();
  const glass = k.part(c.glass, c.glass, 5), dark = k.part(c.dark, c.glass, 5), metal = k.part(c.metal, c.metal), stone = k.part(c.concrete, c.concrete);
  k.box(stone, 0, 0, 0, width * 1.35, width * 1.35, 6);                                  // the low podium of the site
  const segs = 8, climb = roof - 6;
  for (let i = 0; i < segs; i++) {                                                       // the taper, in square steps
    const z0 = 6 + climb * i / segs, z1 = 6 + climb * (i + 1) / segs;
    const w = width * (1 - 0.36 * i / segs), next = width * (1 - 0.36 * (i + 1) / segs);
    k.prism(glass, 0, 0, z0, z1, (w + next) / 4, 4, Math.PI / 4);
  }
  const top = width * (1 - 0.36);
  k.box(dark, 0, 0, roof, top * 0.72, top * 0.72, 14);                                   // the parapet's ring and the spire's base
  k.prism(metal, 0, 0, roof + 14, height, 1.1, 6);
  k.cap(metal, 0, 0, height, 1.1, 6);
  return k;
}

// The Flatiron Building: a wedge of limestone over brick, the two long sides converging to the narrow
// north end, with the arched bands the big windows make. The 94 m, 30 m and 2 m the building is.
export function wedgeBuilding(c, { length = 94, width = 30, tip = 2.2, height = 80, ground = 6 }) {
  const k = new Kit();
  const brick = k.part(c.brick, c.brick, 2), cream = k.part(c.cream, c.cream, 4), dark = k.part(c.dark, c.cream, 5), roofP = k.part(c.roof, c.concrete);
  const pts = [[-length / 2, -width / 2], [length / 2, -tip / 2], [length / 2, tip / 2], [-length / 2, width / 2]];
  const face = (part, z0, z1) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ml = Math.hypot(mx, my) || 1;
      k.quad(part, [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], mx / ml, my / ml);
    }
    k.quad(part, pts.map((p, i) => { const a = p, b = pts[(i + 1) % pts.length]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z1]; }), 0, 0);   // a band line
    k.tri(part, [pts[1][0], 0, z1], [pts[1][0], pts[1][1], z1], [pts[2][0], pts[2][1], z1], 0, 0);
    k.quad(part, [[pts[0][0], pts[0][1], z1], [pts[3][0], pts[3][1], z1], [pts[2][0], pts[2][1], z1], [pts[1][0], pts[1][1], z1]], 0, 0);
  };
  face(brick, 0, ground);
  for (let z = ground; z < height; z += 8) face(z === ground ? brick : cream, z, Math.min(z + 8, height));   // the arched bands, floor by floor
  k.quad(roofP, [[pts[0][0], pts[0][1], height], [pts[1][0], pts[1][1], height], [pts[2][0], pts[2][1], height], [pts[3][0], pts[3][1], height]], 0, 0);
  return k;
}

// The Statue of Liberty: a star of eleven points for the fort under it, the stone pedestal, and the
// copper figure — the robe falling straight down, the right arm up with its torch, the crown's rays.
// The 93 m from the ground to the torch, the 46 m figure, are the statue's own.
export function liberty(c, { height = 93, statue = 44, stars = 11 }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone, 4), copper = k.part(c.copper, c.copper, 4), flame = k.part(c.gold, c.gold), dark = k.part(c.dark, c.dark);
  const starR = 40, inner = 22;
  for (let i = 0; i < stars; i++) {                                                      // Fort Wood: a star of stone
    const a0 = 2 * Math.PI * (i - 0.5) / stars, a1 = 2 * Math.PI * (i + 0.5) / stars, am = 2 * Math.PI * i / stars;
    const r0 = i % 2 ? inner : starR, r1 = i % 2 ? starR : inner;
    k.box(stone, Math.cos(am) * (r0 + r1) / 2, Math.sin(am) * (r0 + r1) / 2, 0, Math.hypot(Math.cos(a1) * r1 - Math.cos(a0) * r0, Math.sin(a1) * r1 - Math.sin(a0) * r0), 14, 4);
  }
  k.box(stone, 0, 0, 4, 30, 30, 20);                                                     // the pedestal
  k.box(stone, 0, 0, 24, 22, 22, 21);                                                    // the upper pedestal
  const foot = 45;
  k.prism(copper, 0, 0, foot, foot + statue * 0.42, 7.2, 6);                             // the robe, wide at the hem
  k.prism(copper, 0, 0, foot + statue * 0.42, foot + statue * 0.72, 5.4, 6);
  k.prism(copper, 0, 0, foot + statue * 0.72, foot + statue * 0.80, 3.2, 6);             // the shoulders
  k.prism(copper, 0, 0, foot + statue * 0.80, foot + statue * 0.88, 1.9, 6);             // the head
  for (let i = 0; i < 7; i++) {                                                          // the crown's seven rays
    const a = Math.PI * (i - 3) / 7;
    k.box(copper, Math.sin(a) * 2.6, 0, foot + statue * 0.88, 0.5, 0.5, 2.2);
    k.quad(dark, [[Math.sin(a) * 2.6, -0.25, foot + statue * 0.88 + 2.2], [Math.sin(a) * 2.6 + 0.5, -0.25, foot + statue * 0.88 + 2.2], [Math.sin(a) * 3.6, -0.25, foot + statue * 0.88 + 2.9], [Math.sin(a) * 3.6 - 0.5, -0.25, foot + statue * 0.88 + 2.9]], 0, -1);
  }
  for (let i = 0; i < 4; i++) {                                                          // the raised right arm, in steps
    const t0 = i / 4, t1 = (i + 1) / 4;
    const x0 = Math.sin(t0 * Math.PI / 4) * 7.5, z0 = foot + statue * (0.62 + 0.30 * t0);
    const x1 = Math.sin(t1 * Math.PI / 4) * 7.5, z1 = foot + statue * (0.62 + 0.30 * t1);
    k.box(copper, (x0 + x1) / 2 + 2.2, 0, z0, 1.7, Math.hypot(x1 - x0, z1 - z0) * 0.24 + 1.7, z1 - z0 + 0.4);
  }
  k.prism(copper, 9.4, 0, foot + statue * 0.955, foot + statue * 1.0, 1.6, 6);           // the hand and its handle
  ball(k, flame, 9.4, 0, foot + statue + 1.9, 2.1, 4, 10);                               // the flame, gilded
  k.box(copper, -4.6, 0, foot + statue * 0.44, 3.4, 2.2, 7.4);                           // the tablet in the left arm
  return k;
}

// ---- 东京的精细复刻（2026-12-02，你说"东京大幅度增加地标的精细度"）---------------------------------------

// 东京塔，按真塔的形制重画：四根曲线内收的格构柱脚（国际橙与白漆相间），柱脚之间每段的横撑与斜拉
// 交叉，150 米的主展望台是一座带白墙与玻璃带的建筑，250 米的特别展望台是一具六角小亭，顶上一根收分
// 的天线到 333 米。
export function tokyoTower(c, { height = 333, base = 80, waist = 125, cabin = 150, cabinW = 52, cabinH = 10, special = 250, antenna = 30 }) {
  const k = new Kit();
  const orange = k.part(c.orange, c.orange), white = k.part(c.white, c.white), dark = k.part(c.dark, c.dark, 5), metal = k.part(c.metal, c.metal);
  const paint = i => (i % 5 === 3 ? white : orange);                    // 白漆的节间：每五段一道
  const legR = z => {                                                   // 柱脚的包络：从 ±40 米收到主台下的 ±26
    const t = Math.min(z / waist, 1);
    return 26 + 14 * Math.pow(1 - t, 1.25);
  };
  const segs = 12, seg = waist / segs;
  for (let i = 0; i < segs; i++) {
    const z0 = i * seg, z1 = (i + 1) * seg, r0 = legR(z0), r1 = legR(z1);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {               // 四根格构柱，逐段内收
      const px = sx * (r0 + r1) / 2, py = sy * (r0 + r1) / 2;
      k.box(paint(i), px, py, z0, 2.4, 2.4, z1 - z0);
    }
    const r = Math.max(r0, r1);
    for (const side of [-1, 1]) {                                       // 横撑：每段两道，十字两个方向
      k.box(paint(i), 0, side * r, z1 - 1.1, r * 2, 1.2, 1.1);
      k.box(paint(i), side * r, 0, z1 - 1.1, 1.2, r * 2, 1.1);
      // 斜拉：这一段的两根对角横杆（X 的上半与下半，隔段换向）
      const dir = i % 2 ? 1 : -1;
      const a = [[-r * dir, side * r], [r * dir, side * r]];
      k.quad(paint(i), [[a[0][0], a[0][1], z0 + 1], [a[1][0], a[1][1], z1 - 1], [a[1][0], a[1][1], z1 - 2.4], [a[0][0], a[0][1], z0 + 2.4]], 0, side);
      const b = [[side * r, -r * dir], [side * r, r * dir]];
      k.quad(paint(i), [[b[0][0], b[0][1], z0 + 1], [b[1][0], b[1][1], z1 - 1], [b[1][0], b[1][1], z1 - 2.4], [b[0][0], b[0][1], z0 + 2.4]], side, 0);
    }
  }
  // 主展望台：145–155 米的一座建筑，白墙玻璃带，上下各一道橙箍
  k.box(dark, 0, 0, cabin - cabinH / 2 - 4, cabinW * 0.92, cabinW * 0.92, 4);            // 台下的机械层
  k.box(white, 0, 0, cabin - cabinH / 2, cabinW, cabinW, cabinH);                          // 展望台主体
  k.box(dark, 0, 0, cabin - cabinH / 2 + 2.5, cabinW * 1.02, cabinW * 1.02, 3.5);         // 玻璃带
  for (const side of [-1, 1]) {                                                            // 上下橙箍
    k.box(orange, 0, 0, cabin - cabinH / 2 - 1.2, cabinW * 1.06, cabinW * 1.06, 1.2);
    k.box(orange, 0, 0, cabin + cabinH / 2, cabinW * 1.06, cabinW * 1.06, 1.2);
  }
  // 主台到特别台的塔身：四根柱子收细
  const zTopCabin = cabin + cabinH / 2 + 1.2;
  const segs2 = 8, seg2 = (special - 6 - zTopCabin) / segs2;
  for (let i = 0; i < segs2; i++) {
    const z0 = zTopCabin + i * seg2, z1 = z0 + seg2;
    const r0 = 24 - (24 - 9) * (i + 1) / segs2, r1 = 24 - (24 - 9) * (i + 2) / segs2;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.box(orange, sx * (r0 + r1) / 2, sy * (r0 + r1) / 2, z0, 1.8, 1.8, z1 - z0);
    const r = Math.max(r0, r1);
    k.box(orange, 0, 0, z1 - 0.9, r * 2, r * 2, 0.9);
    k.box(orange, 0, 0, z1 - 0.9, 1.1, r * 2, 0.9);
    k.box(orange, 0, 0, z1 - 0.9, r * 2, 1.1, 0.9);
  }
  // 特别展望台：六角小亭
  k.prism(white, 0, 0, special - 6, special - 2, 8.5, 6, Math.PI / 6);
  k.box(dark, 0, 0, special - 4.6, 12, 12, 2.2);
  k.prism(metal, 0, 0, special - 2, special - 1, 8.8, 6, Math.PI / 6);
  // 天线：三节收分
  k.prism(orange, 0, 0, special - 1, special + 24, 2.4, 8);
  k.prism(white, 0, 0, special + 24, special + 52, 1.7, 8);
  k.prism(orange, 0, 0, special + 52, height, 1.1, 8);
  k.cap(metal, 0, 0, height, 1.1, 8);
  return k;
}

// 东京晴空塔：三根沿"蒼弦"内收的柱脚（三角形断面，越往上越圆），350 米的天望甲板、450 米的天望回
// 廊，顶上 134 米的广播天线。塔身是"Skytree White"的白，甲板的玻璃带夜里亮起来。
export function skytree(c, { height = 634, base = 68, legs = 320, deck = 350, deckW = 45, deckH = 16, gallery = 450, galleryW = 26, antenna = 134 }) {
  const k = new Kit();
  const white = k.part(c.white, c.white), dark = k.part(c.dark, c.dark, 5), metal = k.part(c.metal, c.metal), blue = k.part(c.glass, c.glass, 5);
  const legR = z => {                                                  // 三脚的包络：±34 收到 ±13，内收的弧
    const t = Math.min(z / legs, 1);
    return 13 + (base / 2 - 13) * Math.pow(1 - t, 1.35);
  };
  const segs = 14, seg = legs / segs;
  const PHASE = -Math.PI / 2;                                          // 一只脚朝南
  for (let i = 0; i < segs; i++) {
    const z0 = i * seg, z1 = (i + 1) * seg, r0 = legR(z0), r1 = legR(z1);
    for (let s = 0; s < 3; s++) {                                      // 三根柱脚，逐段内收
      const a0 = PHASE + 2 * Math.PI * s / 3, a1 = PHASE + 2 * Math.PI * s / 3;
      const px = Math.cos(a0) * (r0 + r1) / 2, py = Math.sin(a0) * (r0 + r1) / 2;
      k.box(white, px, py, z0, 3.2 - 1.8 * i / segs, 3.2 - 1.8 * i / segs, z1 - z0, a1);
    }
    const r = Math.max(r0, r1);
    k.ring(white, 0, 0, r - 2.2, z1 - 0.9, r, z1, 3, PHASE);           // 三角的横撑
    k.ring(white, 0, 0, 0, z1 - 1.8, r - 2.2, z1 - 0.9, 3, PHASE);     // 与向心的一片斜拉
  }
  // 天望甲板：350 米，圆的五层，玻璃带在中间
  k.prism(dark, 0, 0, deck - 1, deck, deckW / 2 + 1.5, 16);
  k.prism(white, 0, 0, deck, deck + deckH, deckW / 2, 16);
  k.prism(dark, 0, 0, deck + 5, deck + 8, deckW / 2 * 1.03, 16);       // 玻璃带
  k.prism(white, 0, 0, deck + deckH, deck + deckH + 2, deckW / 2 * 1.04, 16);
  // 甲板到回廊的塔身
  const mid = deck + deckH + 2, span = gallery - 3 - mid;
  k.prism(white, 0, 0, mid, mid + span, 12.5, 12, PHASE);
  // 天望回廊：450 米，斜坡玻璃的环
  k.prism(dark, 0, 0, gallery - 3, gallery + 12, galleryW / 2, 16);
  k.prism(blue, 0, 0, gallery + 1, gallery + 9, galleryW / 2 * 1.05, 16);
  k.prism(white, 0, 0, gallery + 12, gallery + 15, galleryW / 2 * 0.92, 16);
  // 回廊以上的细身与天线（三节收分的广播塔）
  k.prism(white, 0, 0, gallery + 15, height - antenna + 30, 9, 12, PHASE);
  k.prism(white, 0, 0, height - antenna + 30, height - antenna + 74, 6.5, 12, PHASE);
  k.prism(metal, 0, 0, height - antenna + 74, height - antenna + 96, 4.2, 8);
  k.prism(metal, 0, 0, height - antenna + 96, height - 20, 2.6, 8);
  k.prism(metal, 0, 0, height - 20, height, 1.4, 8);
  k.cap(metal, 0, 0, height, 1.4, 8);
  return k;
}

// ---- 涩谷十字路口（2026-12-02）-----------------------------------------------------------------------------

// SHIBUYA SCRAMBLE SQUARE：十字路口东侧的 229.7 米玻璃塔，塔身的玻璃分带越往上越素，朝十字路口的
// 西立面挂着 100 米高的整面大屏（夜里亮成一片），顶上是退去的冠与屋顶花园。轮廓按地图量出（69×60 米）。
export function scrambleSquare(c, { width = 69, depth = 60, height = 229.7, podium = 40 }) {
  const k = new Kit();
  const glass = k.part(c.glass, c.glass, 5), dark = k.part(c.dark, c.dark, 5), screen = k.part(c.dark, c.dark, 5), crown = k.part(c.cream, c.dark, 5), metal = k.part(c.metal, c.metal);
  const hw = width / 2, hd = depth / 2;
  k.box(glass, 0, 0, 0, width, depth, podium);                              // 裙楼的商业玻璃
  k.box(dark, 0, 0, podium, width * 0.96, depth * 0.94, 2);                 // 裙楼的檐
  const shaftW = width * 0.78, shaftD = depth * 0.78, shaft = height - podium - 26;
  k.box(glass, 0, 0, podium + 2, shaftW, shaftD, shaft);                    // 塔身
  k.box(crown, 0, 0, podium + 2 + shaft, shaftW * 0.8, shaftD * 0.8, 12);   // 退去的冠
  k.box(crown, 0, 0, podium + 2 + shaft + 12, shaftW * 0.6, shaftD * 0.6, 10);
  k.box(metal, 0, 0, height - 3, shaftW * 0.34, shaftD * 0.34, 3);          // 屋顶设备与花园的框
  // 朝十字路口的大屏：西立面（-x）上 100 米高的一面暗玻璃，夜里按玻璃带的格子亮起
  const x = -width / 2 - 0.6, sy = 26, sz0 = 20, sz1 = 120;
  k.quad(screen, [[x, -sy, sz0], [x, sy, sz0], [x, sy, sz1], [x, -sy, sz1]], -1, 0);
  k.quad(screen, [[x + 0.8, -sy, sz0], [x + 0.8, sy, sz0], [x + 0.8, sy, sz1], [x + 0.8, -sy, sz1]], -1, 0);
  return k;
}

// MAGNET by SHIBUYA109：十字路口西北角的倒圆锥——底座窄、越往上越宽，顶上一圈宽檐，面向路口的南
// 立面挂着一面宽屏。轮廓按地图量出（底 25 米、顶 48 米、34.2 米高）。
export function magnetCone(c, { height = 34.2, base = 24, top = 48 }) {
  const k = new Kit();
  const wall = k.part(c.silver, c.dark, 5), screen = k.part(c.dark, c.dark, 5), metal = k.part(c.metal, c.metal);
  const steps = 4, rb = base / 2, rt = top / 2;
  for (let i = 0; i < steps; i++) {                                          // 逐级外扩的倒锥
    const z0 = height * i / steps, z1 = height * (i + 1) / steps;
    const r0 = rb + (rt - rb) * i / steps, r1 = rb + (rt - rb) * (i + 1) / steps;
    k.prism(wall, 0, 0, z0, z1 - 0.4, (r0 + r1) / 2, 16);
    k.ring(wall, 0, 0, r1 - 0.5, z1, r1, z1 - 0.4, 16);
  }
  k.prism(metal, 0, 0, height, height + 1.2, rt, 16);                        // 顶檐
  k.prism(wall, 0, 0, height + 1.2, height + 3, rt * 0.55, 16);              // 顶上的设备层
  // 面向十字路口的宽屏：南立面（-y）上 22 米高的一面
  const y = -rt - 0.5, sx = 20, sz0 = 8, sz1 = 30;
  k.quad(screen, [[-sx, y, sz0], [sx, y, sz0], [sx, y, sz1], [-sx, y, sz1]], 0, -1);
  return k;
}

// Shibuya 109：十字路口西南的银色圆筒（半径 23.6 米），顶上一圈冠部与屋顶平台，朝着路口的立面一道
// 白色的竖向招牌带。轮廓按地图量出。
export function shibuya109(c, { height = 33.6, radius = 23.6 }) {
  const k = new Kit();
  const wall = k.part(c.silver, c.dark, 5), white = k.part(c.white, c.white), dark = k.part(c.dark, c.dark, 5), metal = k.part(c.metal, c.metal);
  k.prism(wall, 0, 0, 0, height - 3.4, radius, 20);
  k.ring(dark, 0, 0, radius - 2, height - 3.4, radius, height - 3.4, 20);    // 顶层的玻璃带
  k.prism(white, 0, 0, height - 3.4, height - 1.6, radius * 0.94, 20);       // 冠部的白圈
  k.prism(metal, 0, 0, height - 1.6, height, radius * 0.7, 20);              // 屋顶平台的栏杆
  k.box(dark, 0, 0, height, radius * 0.5, radius * 0.5, 2.4);                // 屋顶上的设备间
  // 朝着路口的招牌带：白底一道，从地面通到顶
  const y = -radius - 0.5;
  k.quad(white, [[-3.5, y, 2], [3.5, y, 2], [3.5, y, height - 2], [-3.5, y, height - 2]], 0, -1);
  k.quad(white, [[-3.5, y + 0.6, 2], [3.5, y + 0.6, 2], [3.5, y + 0.6, height - 2], [-3.5, y + 0.6, height - 2]], 0, -1);
  return k;
}

// 忠犬八公像：涩谷站口的一尊小狗铜像——石座上一只坐着的狗，朝着它等了一生的方向。
export function hachiko(c, { height = 1.7 }) {
  const k = new Kit();
  const stone = k.part(c.stone, c.stone), bronze = k.part(c.brown ? c.brown : c.dark, c.dark);
  k.box(stone, 0, 0, 0, 1.3, 1.3, 0.55);                                     // 石座
  k.box(bronze, 0, -0.05, 0.55, 0.75, 0.45, 0.62);                           // 坐着的身子
  k.box(bronze, 0, 0.14, 1.17, 0.42, 0.38, 0.42);                            // 昂起的头
  k.box(bronze, -0.16, 0.14, 1.5, 0.1, 0.12, 0.16);                          // 一只竖起的耳朵
  k.box(bronze, 0.16, 0.14, 1.5, 0.1, 0.12, 0.16);
  k.box(bronze, 0, -0.26, 0.55, 0.2, 0.3, 0.45);                             // 前腿
  return k;
}

// ---- 机场 ---------------------------------------------------------------------------------------------

// a polygon's roof as triangles: ears clipped off the ring one by one (a fan folds over a concave
// outline and covers half the county). -> triples of ring indices
function capTriangles(ring) {
  const cross = (A, B, C) => (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);   // of three points
  const inside = (P, A, B, C) => {
    const s1 = cross(A, B, P), s2 = cross(B, C, P), s3 = cross(C, A, P);
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  };
  let area = 0;                                                  // the ring's own winding decides which ears are convex
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    area += x0 * y1 - x1 * y0;
  }
  const convex = area < 0 ? s => s < 0 : s => s > 0;
  const idx = [...ring.keys()];
  const tris = [];
  for (let guard = 0; idx.length > 3 && guard < 4 * ring.length + 40; guard++) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const n = idx.length;
      const a = idx[(i + n - 1) % n], b = idx[i], c = idx[(i + 1) % n];
      if (!convex(cross(ring[a], ring[b], ring[c]))) continue;
      if (idx.some(p => p !== a && p !== b && p !== c && inside(ring[p], ring[a], ring[b], ring[c]))) continue;
      tris.push([a, b, c]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;                                        // degenerate: what is left goes as a fan
  }
  for (let i = 1; i + 1 < idx.length; i++) tris.push([idx[0], idx[i], idx[i + 1]]);
  return tris;
}

// A terminal, extruded from the outline the map gives it (the row's kit carries the local corners): its
// walls are a great glass hall's, its roof a flat cap with a fascia band — or, where the roof says
// "wave", slender transverse ribs that stand for the wave ridges — and, along its long sides, the
// fingers of the jetways reaching out to the aircraft stands.
export function airportTerminal(c, { height = 24, outline, roof = 'flat', width = 100, depth = 40, fingers = true }) {
  const k = new Kit();
  const wall = k.part(c.cream, c.roof, 5), glass = k.part(c.glass, c.glass, 5), roofPart = k.part(c.roof, c.roof), white = k.part(c.white, c.white), steel = k.part(c.silver, c.silver);
  const ring = outline && outline.length >= 3 ? outline : [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]];
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    area += x0 * y1 - x1 * y0;
  }
  const ccw = area > 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    const dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy) || 1;
    const nx = (ccw ? dy : -dy) / length, ny = (ccw ? -dx : dx) / length;   // outward for the ring's own winding
    k.quad(wall, [[x0, y0, 0], [x1, y1, 0], [x1, y1, height], [x0, y0, height]], nx, ny);
    k.quad(glass, [[x0, y0, height * 0.62], [x1, y1, height * 0.62], [x1, y1, height * 0.8], [x0, y0, height * 0.8]], nx, ny);   // the hall's glass band
  }
  for (const [a, b, d] of capTriangles(ring)) {                              // the roof, cut into ears
    const [ax, ay] = ring[a], [bx, by] = ring[b], [cx, cy] = ring[d];
    k.tri(roofPart, [ax, ay, height], [bx, by, height], [cx, cy, height], 0, 0);
  }
  const fascia = 1.4;
  for (let i = 0; i < ring.length; i++) {                                    // a band around the eave, a shade proud
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    const dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy) || 1;
    const nx = (ccw ? dy : -dy) / length, ny = (ccw ? -dx : dx) / length;
    const ox = nx * 0.7, oy = ny * 0.7;
    k.quad(white, [[x0 + ox, y0 + oy, height - fascia], [x1 + ox, y1 + oy, height - fascia], [x1 + ox, y1 + oy, height], [x0 + ox, y0 + oy, height]], nx, ny);
  }
  if (roof === 'wave') {                                                     // the wave roof: slender transverse ribs
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let x = x0 + 16; x < x1 - 10; x += 30) k.box(white, x, (y0 + y1) / 2, height + 0.4, 2.2, Math.min(y1 - y0, depth) * 0.92, 1.5);
  }
  if (fingers && width > 150) {                                              // the jetways, out to the stands
    const count = Math.min(24, Math.floor((width - 40) / 64));
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const x = -width / 2 + 34 + i * 64, y = side * (depth / 2 + 6);
        k.box(glass, x, y, 4.2, 12, 2.6, 3.0);                               // the finger's tube
        k.box(steel, x, y + side * 5, 0, 1.1, 1.1, 4.2);                     // its post
        k.box(steel, x, y, 0, 2.2, 2.2, 1.4);                                // the root on the wall
      }
    }
  }
  return k;
}

// A control tower, where the map points one out: a shaft in three tapering tiers, the glass cab at the
// top, a cap and a small mast over it.
export function airportTower(c, { height = 42, width = 12 }) {
  const k = new Kit();
  const shaft = k.part(c.cream, c.cream, 5), cab = k.part(c.glass, c.roof, 5), white = k.part(c.white, c.white), steel = k.part(c.silver, c.silver);
  const top = height;
  k.box(shaft, 0, 0, 0, width * 1.7, width * 1.7, 4);                        // the base block
  let z = 4, w = width;
  const tiers = 3, each = (top - 12 - 4) / tiers;
  for (let i = 0; i < tiers; i++) {
    const next = width * (1 - 0.18 * (i + 1));
    k.prism(shaft, 0, 0, z, z + each, w / Math.SQRT2, 4, Math.PI / 4);
    z += each;
    w = next;
  }
  k.prism(white, 0, 0, z, z + 1.2, w / Math.SQRT2 * 1.25, 4, Math.PI / 4);   // the machine band under the cab
  z += 1.2;
  k.prism(cab, 0, 0, z, z + 5.5, w / Math.SQRT2 * 1.6, 4, Math.PI / 4);      // the glass cab, wider than the shaft
  z += 5.5;
  k.prism(white, 0, 0, z, z + 1.0, w / Math.SQRT2 * 1.9, 4, Math.PI / 4);    // the cap, wider still
  z += 1.0;
  k.prism(steel, 0, 0, z, z + 3.5, 0.35, 6);                                 // the mast
  k.cap(steel, 0, 0, z + 3.5, 0.35, 6);
  return k;
}

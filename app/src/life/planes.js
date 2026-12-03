// What flies: airliners at the airports, parking at their stands, taxiing out by the routes the bake
// measured, taking off down the runway they lined up on, and landing back in from the approach — each
// a slot of a timetable that follows from the airport's id and the time alone, so nothing is remembered
// from one frame to the next, the traffic's own statelessness (app/src/life/traffic.js). Each plane is
// a handful of boxes (fuselage, wing, tail, engines) in the same instance form the vehicles use, the
// fuselage tipped by the pitch the instance format already carries for the laser.
//
// The sizes and the pace are invented; the ground they run on is the plan's own: runways, holds, taxi
// routes, stands, all as the map has them.

const RECORD = 12;                       // floats per box, the vehicles' own layout
const TAXI_SPEED = 8.5;                  // m/s on the taxiways
const ROLL_ACCEL = 2.8, ROTATE_AT = 68;  // the take-off roll: where the nose comes up
const CLIMB_SPEED = 88, CLIMB_PITCH = 0.14;   // radians, about eight degrees
const APPROACH_SPEED = 78, GLIDE = 0.052;     // tan 3°: the approach slope
const BRAKE = 1.7, TAXI_BRAKE_SPEED = 11;
const HOLD_TIME = 20, LINEUP_TIME = 8;
const LINEUP_ROLL_START = 30;            // how far onto the strip lining up carries the plane before the roll
const DEPART_RANGE = 4300;               // metres out, the flight is over and the plane is gone
const APPROACH_FROM = 3800;              // metres out, the approach begins

const fract = v => v - Math.floor(v);
const hash = (a, b) => fract(Math.sin(a * 127.1 + b * 311.7 + 53.7) * 43758.5453);

// a polyline as the routes bake them, with a length table: where a distance sits, and its heading
function trackOf(points) {
  const cum = [0];
  for (let k = 0; k + 1 < points.length; k++) {
    cum.push(cum[k] + Math.hypot(points[k + 1][0] - points[k][0], points[k + 1][1] - points[k][1]));
  }
  return { points, cum, length: cum[cum.length - 1] };
}
function onTrack(track, s, out) {
  const pts = track.points;
  let k = 1;
  while (k + 1 < pts.length && track.cum[k] < s) k++;
  const a = pts[k - 1], b = pts[k];
  const seg = track.cum[k] - track.cum[k - 1] || 1;
  const t = Math.min(1, Math.max(0, (s - track.cum[k - 1]) / seg));
  out.x = a[0] + (b[0] - a[0]) * t;
  out.y = a[1] + (b[1] - a[1]) * t;
  out.tx = (b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  out.ty = (b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  return t;
}

export class Planes {
  constructor() {
    this.airports = [];
    this.boxes = new Float32Array(RECORD * 1024);
    this.count = 0;
    this.nightLights = [];               // a few flying strobes, for the water to answer at night
  }

  // the airport rows (each with `plan`) and their ground, once: the tracks of every route are measured
  setAirports(fields, world, colours) {
    this.airports = fields.map(row => {
      const plan = row.plan;
      const ground = world.groundAt(plan.centre[0], plan.centre[1]);
      const runways = (plan.runways || []).map((r, k) => ({ ...r, k, ground: world.groundAt((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2) }));
      const routes = (plan.routes || []).map(route => ({ ...route, track: route.path ? trackOf(route.path) : null }));
      const arrivals = runways.map(runway => {
        const made = runway.arrival;
        if (!made?.path) return null;
        return { runway, touchdown: made.touchdown, exit: made.exit, ground: runway.ground,
                 track: trackOf([made.touchdown, made.exit, ...made.path]) };
      }).filter(Boolean);
      return { row, plan, ground, runways, routes, arrivals, colours,
               stands: plan.stands || [], seed: hash(row.x * 0.001, row.y * 0.001) * 97 };
    });
  }

  // where every plane of every airport in view is, at this moment
  place(city, time, view) {
    this.count = 0;
    this.nightLights.length = 0;
    const scale = view.scale, cx = city.x, cy = city.y;
    for (const field of this.airports) {
      const [fx, fy] = field.plan.centre;
      if (scale < 0.16 || Math.hypot(fx - cx, fy - cy) > 9000) continue;
      this.field(field, time, cx, cy, scale);
    }
    return this.count;
  }

  field(field, time, cx, cy, scale) {
    const { plan } = field;
    const stands = field.stands;
    const claims = new Set();            // the stands an active departure has taken this moment
    // departures: a slot per runway end, the plane from its stand by the route, then down the strip
    (plan.routes || []).forEach((route, k) => {
      const runway = field.runways.find(r => r.refA === route.runway || r.refB === route.runway);
      if (!runway) return;
      const period = 400 + hash(field.seed + k * 13, 7) * 160;
      const phase = hash(field.seed + k * 13, 3) * period;
      const n = Math.floor((time - phase) / period);
      if (n < 0) return;
      const t = (time - phase) - n * period;
      const stand = stands.length ? stands[Math.abs(n * 7 + Math.round(hash(field.seed + k, 11) * 997)) % stands.length] : null;
      const wide = hash(field.seed + n * 3.7 + k, 5) < 0.22;   // a wide-body now and then
      const path = route.track;
      const taxi = path ? path.length / TAXI_SPEED : 0;
      const hold = route.hold;
      const endA = route.end === 'a';
      const [ax, ay] = runway.a, [bx, by] = runway.b;
      const L = runway.length;
      const angle = endA ? runway.angle : runway.angle + Math.PI;
      const ux = Math.cos(angle), uy = Math.sin(angle);
      const track = { points: endA ? [runway.a, runway.b] : [runway.b, runway.a], cum: [0, L], length: L };
      if (t < taxi && path) {                                   // taxiing out, stand to hold
        if (stand) claims.add(stand.at.join());
        const { x, y, tx, ty } = onTrack(path, t * TAXI_SPEED, {});
        this.plane(x, y, field.ground, tx, ty, 0, wide, field, time);
      } else if (t < taxi + HOLD_TIME) {                        // holding: nose on the strip's axis
        if (stand) claims.add(stand.at.join());
        this.plane(hold[0], hold[1], field.ground, ux, uy, 0, wide, field, time);
      } else if (t < taxi + HOLD_TIME + LINEUP_TIME) {          // lining up: along the centreline at the threshold
        const s = (t - taxi - HOLD_TIME) / LINEUP_TIME * 30;
        const px = endA ? ax + ux * s : bx + ux * s, py = endA ? ay + uy * s : by + uy * s;
        this.plane(px, py, runway.ground, ux, uy, 0, wide, field, time);
      } else {                                                  // the roll, the rotation, the climb-out
        const rollT = t - taxi - HOLD_TIME - LINEUP_TIME;
        const rollS = 0.5 * ROLL_ACCEL * Math.min(rollT, ROTATE_AT / ROLL_ACCEL) ** 2
          + Math.max(0, rollT - ROTATE_AT / ROLL_ACCEL) * ROTATE_AT;
        if (rollS > L + DEPART_RANGE) return;
        const pitch = rollS < 800 ? 0 : Math.min(CLIMB_PITCH, (rollS - 800) / 600 * CLIMB_PITCH);
        const climb = Math.max(0, rollS - 800) * Math.tan(pitch);
        const s = Math.min(rollS + LINEUP_ROLL_START, L + DEPART_RANGE);   // where lining up left the plane
        const px = (endA ? ax : bx) + ux * s, py = (endA ? ay : by) + uy * s;
        if (Math.hypot(px - cx, py - cy) < 9000) this.plane(px, py, runway.ground + climb, ux, uy, pitch, wide, field, time);
      }
    });
    // arrivals: a slot per runway, in from the approach over the far end, out by the exit and home
    field.arrivals.forEach((made, k) => {
      const period = 460 + hash(field.seed + k * 17, 9) * 180;
      const phase = hash(field.seed + k * 17, 4) * period;
      const n = Math.floor((time - phase) / period);
      if (n < 0) return;
      const t = (time - phase) - n * period;
      const { runway, track, touchdown, ground } = made;
      const wide = hash(field.seed + n * 5.3 + k, 6) < 0.2;
      const glideT = APPROACH_FROM / APPROACH_SPEED;
      // the approach comes in over the far end (b), back out along the extended centreline
      const [bx, by] = runway.b;
      const dx = touchdown[0] - bx, dy = touchdown[1] - by;
      const d0 = Math.hypot(dx, dy) || 1;
      if (t < glideT) {                                         // on the slope, descending
        const out = APPROACH_FROM - t * APPROACH_SPEED;         // metres from the touchdown point still to fly
        const sx = bx + dx / d0 * (d0 + out), sy = by + dy / d0 * (d0 + out);
        this.plane(sx, sy, ground + out * GLIDE, dx / d0, dy / d0, Math.atan(GLIDE) * 0.6, wide, field, time);
      } else {                                                  // down, braking, off at the exit, home by the route
        const s0 = t - glideT;
        const vTouch = Math.max(TAXI_BRAKE_SPEED, APPROACH_SPEED - BRAKE * s0);
        const rollS = (APPROACH_SPEED + vTouch) / 2 * s0;
        const [tx2, ty2] = touchdown;
        const [ex, ey] = made.exit;
        const dExit = Math.hypot(ex - tx2, ey - ty2);
        if (rollS < dExit) {
          const f = rollS / dExit;
          this.plane(tx2 + (ex - tx2) * f, ty2 + (ey - ty2) * f, ground, (ex - tx2) / dExit, (ey - ty2) / dExit, 0, wide, field, time);
        } else if (track) {
          const s = (rollS - dExit) / Math.max(6, vTouch * 0.55);
          if (s >= track.length - dExit) return;
          const { x, y, tx, ty } = onTrack(track, dExit + s, {});
          this.plane(x, y, ground, tx, ty, 0, wide, field, time);
        }
      }
    });
    // parked at the stands, nose to the pier — except where an active departure took the stand
    if (stands.length && scale > 0.5) {
      for (let i = 0; i < stands.length; i++) {
        const stand = stands[i];
        if (claims.has(stand.at.join())) continue;
        if (hash(field.seed + i * 31, Math.floor(time / 600) + 1) < 0.55) continue;   // not every stand is taken
        const [sx, sy] = stand.at;
        if (Math.hypot(sx - cx, sy - cy) > 4500) continue;
        this.plane(sx, sy, field.ground, Math.cos(stand.angle), Math.sin(stand.angle), 0, hash(field.seed + i, 8) < 0.25, field, time, i);
      }
    }
  }

  // one airliner, as boxes: a fuselage that tips, a level wing, the tail's fin and plane, two engines,
  // and a white strobe at the tail that blinks like the beacons do
  plane(x, y, z, tx, ty, pitch, wide, field, time, standIndex = -1) {
    if (this.count * RECORD + 8 * RECORD > this.boxes.length) return;
    const { colours } = field;
    const body = colours[0], wing = colours[1], fin = colours[2 + (Math.abs(standIndex * 7 + x) % 3 | 0)], dark = colours[6];
    const lx = -ty, ly = tx;               // the plane's left
    const size = wide ? 1.42 : 1;
    const half = 19 * size, span = 16.5 * size, bodyH = 4.0 * size, bodyW = 2.0 * size;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const put = (px, py, pz, hx, hy, hl, hw, hh, wall, top, kind, spare) => {
      const at = this.count * RECORD, b = this.boxes;
      b[at] = px; b[at + 1] = py; b[at + 2] = pz; b[at + 3] = hx; b[at + 4] = hy;
      b[at + 5] = hl; b[at + 6] = hw; b[at + 7] = hh; b[at + 8] = wall; b[at + 9] = top;
      b[at + 10] = kind; b[at + 11] = spare;
      this.count++;
    };
    const level = 2.6 * size;              // the fuselage's own centre line above the ground
    put(x, y, z + level, tx, ty, half, bodyW, bodyH, body, body, 3, pitch);
    // the wing, level, its own axis across the plane
    put(x - tx * 1, y - ty * 1, z + level - 0.8, lx, ly, span, 3.2 * size, 1.5, wing, wing, 3, 0);
    // the horizontal stabiliser and the fin at the tail, carried up or down by the pitch
    const back = half * 0.86;
    put(x - tx * back * cp, y - ty * back * cp, z + level - back * sp + 0.4, lx, ly, 5.6 * size, 1.5, 0.4, wing, wing, 3, 0);
    put(x - tx * (back - 2) * cp, y - ty * (back - 2) * cp, z + level - (back - 2) * sp + bodyH * 0.5, tx, ty, 2.6 * size, 0.5, 5.4 * size, fin, fin, 3, pitch);
    for (const side of [-1, 1]) {          // the engines under the wing
      put(x + lx * 5.6 * size * side - tx * 1.5, y + ly * 5.6 * size * side - ty * 1.5, z + level - 1.6, lx, ly, 1.7, 1.15, 1.9, dark, dark, 3, 0);
    }
    if (fract(time * 0.5) < 0.4) {         // the strobe: lit less than half the second, like the beacons
      put(x - tx * back * cp, y - ty * back * cp, z + level - back * sp + bodyH * 0.5 + 5.6 * size, tx, ty, 0.35, 0.35, 0.5, colours[9], colours[9], 19, 0);
      if (this.nightLights.length < 24) this.nightLights.push(x, y, z + level + bodyH);
    }
  }
}

// the palette roles the planes want, by index in the colours array the renderer hands over
export const PLANE_COLOURS = ['panel_white', 'metal_pale', 'brand_red', 'brand_blue', 'brand_navy', 'glass_teal', 'metal_dark', 'window_lit', 'concrete_grey', 'panel_white'];

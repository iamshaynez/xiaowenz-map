// What an airfield paints on its own ground, worked out from the plan the bake measured (the landmark
// row's `plan`: runways with their designators, the taxi web, the stands): the white of the runways —
// edge lines, centre-line dashes, threshold piano keys, touchdown bars, aiming points and the runway
// numbers themselves as seven-segment strokes — and the yellow of the taxiways, the holding bars at
// each runway end, the lead-in lines of the stands, the circle and H of a helipad. No bake came in for
// this either: the paint follows from the plan alone, the way the streets' paint follows from their
// lines (world/streets.js), so an airport wears it the moment the page runs.
//
// A paint instance is the streets' own 8 floats: x, y (relative to the field's corner), z (the ground's
// own height, sampled once at build), heading x, heading y, half length, half width, colour.

const PAINT_LIFT = 0.055;              // above the ground sample: over the bake's own runway lift
const EDGE_IN = 0.8, EDGE_WIDTH = 0.45;
const CENTRE_DASH = { spacing: 50, length: 30, width: 0.9, from: 26 };
const KEY_WIDTH = 1.8, KEY_LENGTH = 30, KEY_START = 4, KEY_GAP = 3.2, KEY_IN = 5.5;
const NUMBER_SIZE = 9, NUMBER_WIDTH = 5.6, NUMBER_STROKE = 0.9, NUMBER_AT = 46, NUMBER_GAP = 0.8;
const TDZ_AT = [150, 450, 750], TDZ_LENGTH = 22, TDZ_WIDTH = 1.8, TDZ_LATERAL = 9;
const AIM_AT = 300, AIM_LENGTH = 45, AIM_WIDTH = 6, AIM_LATERAL = 9.5;
const HOLD_BAR = 22, HOLD_WIDTH = 0.5, HOLD_TWIN = 5.0;
const LEAD_LENGTH = 26, LEAD_WIDTH = 0.35, STOP_SQUARE = 2.2;
const TAXI_WIDTH = 0.3;

// seven-segment strokes, each a rectangle in the glyph's own box (x across, y up, 0..1), drawn with the
// segment's long axis horizontal or vertical. The digits a runway number wears, and the letters L, R, C.
const GLYPHS = {
  0: [[0.08, 0, 0.2, 1, 'v'], [0.8, 0, 0.92, 1, 'v'], [0.08, 0, 0.92, 0.16, 'h'], [0.08, 0.84, 0.92, 1, 'h']],
  1: [[0.32, 0, 0.44, 1, 'v'], [0.22, 0.88, 0.44, 1, 'h']],
  2: [[0.05, 0, 0.17, 0.55, 'v'], [0.83, 0.45, 0.95, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.05, 0, 0.95, 0.16, 'h']],
  3: [[0.78, 0, 0.95, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.05, 0, 0.95, 0.16, 'h']],
  4: [[0.05, 0.4, 0.17, 1, 'v'], [0.78, 0, 0.95, 1, 'v'], [0.05, 0.4, 0.95, 0.58, 'h']],
  5: [[0.83, 0, 0.95, 0.45, 'v'], [0.05, 0.45, 0.17, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.05, 0, 0.95, 0.16, 'h']],
  6: [[0.05, 0, 0.17, 1, 'v'], [0.83, 0, 0.95, 0.55, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.05, 0, 0.95, 0.16, 'h']],
  7: [[0.78, 0, 0.95, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.35, 0.42, 0.62, 0.58, 'h']],
  8: [[0.05, 0, 0.17, 1, 'v'], [0.83, 0, 0.95, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.05, 0, 0.95, 0.16, 'h']],
  9: [[0.05, 0.45, 0.17, 1, 'v'], [0.83, 0, 0.95, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.05, 0, 0.95, 0.16, 'h']],
  L: [[0.05, 0, 0.17, 1, 'v'], [0.17, 0, 0.6, 0.16, 'h']],
  R: [[0.05, 0, 0.17, 1, 'v'], [0.05, 0.84, 0.95, 1, 'h'], [0.05, 0.42, 0.95, 0.58, 'h'], [0.83, 0.45, 0.95, 1, 'v'], [0.45, 0.4, 0.6, 0.95, 'v']],
  C: [[0.05, 0, 0.17, 1, 'v'], [0.17, 0.84, 0.9, 1, 'h'], [0.17, 0, 0.9, 0.16, 'h']],
};

// the field's own corner: paint instances sit relative to it, and the draw adds it back
export const fieldOrigin = plan => [plan.bounds[0], plan.bounds[1]];

export function airportFields(landmarks) {
  return (landmarks || []).filter(landmark => landmark.plan && landmark.plan.runways?.length);
}

export function buildFieldPaint(plan, groundAt, marks) {
  const out = [];
  const ox = plan.bounds[0], oy = plan.bounds[1];
  // a rectangle of paint at a world point, turned to a heading: half length along it, half width across
  const bar = (x, y, tx, ty, half, wide, colour) =>
    out.push(x - ox, y - oy, groundAt(x, y) + PAINT_LIFT, tx, ty, half, wide, colour);

  for (const runway of plan.runways) {
    const [ax, ay] = runway.a, [bx, by] = runway.b;
    const angle = runway.angle, L = runway.length, width = runway.width;
    const ux = Math.cos(angle), uy = Math.sin(angle);      // from a towards b
    const at = (s, lateral) => [ax + ux * s - uy * lateral, ay + uy * s + ux * lateral];
    // edge lines, held in from the strip's own edges
    for (const side of [-1, 1]) {
      const [x0, y0] = at(6, side * (width / 2 - EDGE_IN)), [x1, y1] = at(L - 6, side * (width / 2 - EDGE_IN));
      bar((x0 + x1) / 2, (y0 + y1) / 2, ux, uy, (L - 12) / 2, EDGE_WIDTH / 2, marks.white);
    }
    // the centre line's dashes
    const dashes = Math.floor((L - 2 * CENTRE_DASH.from - 20) / CENTRE_DASH.spacing);
    for (let k = 0; k < dashes; k++) {
      const [x, y] = at(CENTRE_DASH.from + CENTRE_DASH.length / 2 + k * CENTRE_DASH.spacing, 0);
      bar(x, y, ux, uy, CENTRE_DASH.length / 2, CENTRE_DASH.width / 2, marks.white);
    }
    // each end: the number, the piano keys, the touchdown bars, the aiming point
    const keys = width >= 55 ? 6 : (width >= 40 ? 4 : 3);
    for (const [ref, mirror] of [[runway.refA, 1], [runway.refB, -1]]) {
      const inward = s => mirror > 0 ? s : L - s;          // metres in from the threshold
      const dirx = mirror * ux, diry = mirror * uy;        // into the runway: the glyph's up
      paintNumber(bar, at, inward, dirx, diry, ref, marks.white);
      for (const side of [-1, 1]) {
        for (let k = 0; k < keys; k++) {
          const [x, y] = at(inward(KEY_START + KEY_LENGTH / 2), side * (KEY_IN + KEY_WIDTH / 2 + k * KEY_GAP));
          bar(x, y, ux, uy, KEY_LENGTH / 2, KEY_WIDTH / 2, marks.white);
        }
        for (const station of TDZ_AT) {
          const [x, y] = at(inward(station + TDZ_LENGTH / 2), side * TDZ_LATERAL);
          bar(x, y, ux, uy, TDZ_LENGTH / 2, TDZ_WIDTH / 2, marks.white);
        }
        const [aimx, aimy] = at(inward(AIM_AT + AIM_LENGTH / 2), side * (AIM_LATERAL + AIM_WIDTH / 2));
        bar(aimx, aimy, ux, uy, AIM_LENGTH / 2, AIM_WIDTH / 2, marks.white);
      }
    }
  }
  // the taxiways' yellow centrelines, one bar per segment
  for (const line of plan.taxiways || []) {
    for (let k = 0; k + 1 < line.length; k++) {
      const [x0, y0] = line[k], [x1, y1] = line[k + 1];
      const dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy);
      if (length < 2 || length > 400) continue;
      bar((x0 + x1) / 2, (y0 + y1) / 2, dx / length, dy / length, length / 2, TAXI_WIDTH / 2, marks.yellow);
    }
  }
  // the holding bars of every runway end the plan routes to: twin yellow across the taxiway
  for (const route of plan.routes || []) {
    const [hx, hy] = route.hold;
    const runway = (plan.runways || []).find(r => r.refA === route.runway || r.refB === route.runway);
    const angle = runway ? runway.angle : 0;
    const px = -Math.sin(angle), py = Math.cos(angle);      // across the runway
    for (const twin of [-HOLD_TWIN / 2, HOLD_TWIN / 2]) {
      bar(hx + Math.cos(angle) * twin + px * 2, hy + Math.sin(angle) * twin + py * 2, px, py, HOLD_BAR / 2, HOLD_WIDTH / 2, marks.yellow);
    }
  }
  // the stands: a yellow lead-in towards the pier, a white stop bar where the nose halts
  for (const stand of plan.stands || []) {
    const [sx, sy] = stand.at, angle = stand.angle;
    const fx = Math.cos(angle), fy = Math.sin(angle);
    bar(sx + fx * (LEAD_LENGTH / 2 + STOP_SQUARE), sy + fy * (LEAD_LENGTH / 2 + STOP_SQUARE), fx, fy, LEAD_LENGTH / 2, LEAD_WIDTH / 2, marks.yellow);
    bar(sx, sy, fx, fy, STOP_SQUARE / 2, STOP_SQUARE / 2, marks.white);
  }
  // a helipad: a ring of twelve bars, and the H
  for (const pad of plan.helipads || []) {
    const [x, y] = pad.at, r = pad.r || 8;
    for (let k = 0; k < 12; k++) {
      const a = 2 * Math.PI * (k + 0.5) / 12;
      bar(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.cos(a + Math.PI / 2), Math.sin(a + Math.PI / 2), r * 0.28, 0.45, marks.white);
    }
    for (const [x0, y0, x1, y1] of [[-2.4, -3, -2.4, 3], [2.4, -3, 2.4, 3], [-2.4, 0, 2.4, 0]]) {
      const vertical = Math.abs(x1 - x0) < Math.abs(y1 - y0);
      bar(x + (x0 + x1) / 2, y + (y0 + y1) / 2, vertical ? 0 : 1, vertical ? 1 : 0,
        vertical ? Math.abs(y1 - y0) / 2 : Math.abs(x1 - x0) / 2, vertical ? Math.abs(x1 - x0) / 2 : Math.abs(y1 - y0) / 2, marks.white);
    }
  }
  return new Float32Array(out);
}

// a runway number, laid across the strip at its threshold: the characters read from an aircraft lined up
// on it, each glyph upright with its top towards that aircraft, the string centred on the centreline
function paintNumber(bar, at, inward, upx, upy, ref, mark) {
  const chars = String(ref ?? '').split('');
  const step = NUMBER_WIDTH + NUMBER_GAP;
  const rx = upy, ry = -upx;                               // the string's laying axis, across the strip
  chars.forEach((ch, k) => {
    const glyph = GLYPHS[ch];
    if (!glyph) return;
    const across = ((chars.length - 1) / 2 - k) * step;    // the first character where the reader's left is
    const [bx, by] = at(inward(NUMBER_AT), across);
    for (const [x0, y0, x1, y1, way] of glyph) {
      const cx = (x0 + x1) / 2 - 0.5, cy = (y0 + y1) / 2 - 0.5;
      const x = bx + rx * cx * NUMBER_WIDTH + upx * cy * NUMBER_SIZE;
      const y = by + ry * cx * NUMBER_WIDTH + upy * cy * NUMBER_SIZE;
      const hl = way === 'v' ? Math.abs(y1 - y0) * NUMBER_SIZE / 2 : Math.abs(x1 - x0) * NUMBER_WIDTH / 2;
      const tx = way === 'v' ? upx : rx, ty = way === 'v' ? upy : ry;
      bar(x, y, tx, ty, hl, NUMBER_STROKE / 2, mark);
    }
  });
}

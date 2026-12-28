// The garden spider: body, leg and hair meshes, and the pose that puts its feet on the web.
// Lengths in metres. In body space +y points forward to the head, +z up through the back, +x to the right.
import { COXA, LEGS, ROOTS, randomFrom, reachLeg } from './sim/orbweb.js';

export const SPIDER_FLOATS = 10, HAIR_FLOATS = 10;
export const PART = { carapace: 0, abdomen: 1, femur: 2, patella: 3, tibia: 4, metatarsus: 5, tarsus: 6, coxa: 7, eye: 8, jaw: 9, palp: 10, spinneret: 11, bark: 20, leaf: 21, stalk: 22 };
// Bones: 0 fixed to the world, 1 carapace, 2 abdomen, 3 to 8 the palps, then six for each leg.
export const BONES = 9 + 8 * 6;
const mm = 0.001, PALP = [1.5 * mm, 1.1 * mm, 1.3 * mm];

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Adds the surface p(u, v), u and v from 0 to 1, with normals taken from the surface itself. */
export function sheet(out, p, nu, nv, bone, part, flip = 1) {
  const e = 1e-3, at = (u, v) => {
    const a = p(u, v), du = p(Math.min(1, u + e), v).map((x, i) => x - p(Math.max(0, u - e), v)[i]), dv = p(u, Math.min(1, v + e)).map((x, i) => x - p(u, Math.max(0, v - e))[i]);
    let n = cross(du, dv);
    // At a pole the sheet closes to a point, so look just beside it.
    if (Math.hypot(...n) < 1e-14) { const w = v < 0.5 ? 0.004 : 0.996, q = (x, y) => p(x, y); n = cross(q(Math.min(1, u + e), w).map((x, i) => x - q(Math.max(0, u - e), w)[i]), q(u, w + 0.002).map((x, i) => x - q(u, w - 0.002)[i])); }
    return [...a, ...unit(n).map((x) => x * flip), bone, part, u, v];
  };
  const grid = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) grid.push(at(i / nu, j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; for (const k of [a, b, d, a, d, c]) out.push(...grid[k]); }
}
const ring = (u) => [Math.cos(u * 2 * Math.PI), Math.sin(u * 2 * Math.PI)];

const carapace = (u, v) => {
  const [c, s] = ring(u), a = Math.PI * v, y = -Math.cos(a), round = Math.sin(a);
  // Broad over the legs, then drawn in at the neck to a narrow, blunt head.
  const wide = 2.35 - 1.15 * smooth(0.05, 0.75, y), tall = s > 0 ? 1.45 + 0.25 * smooth(0.3, 0.7, y) : 0.75;
  const groove = s > 0 ? 0.22 * Math.exp(-((c / 0.16) ** 2) - ((y + 0.15) / 0.3) ** 2) + 0.12 * Math.exp(-(((Math.abs(c) - 0.55 - 0.2 * y) / 0.12) ** 2)) * smooth(-0.4, 0.2, y) * (1 - smooth(0.4, 0.7, y)) : 0;
  return [c * wide * round ** 0.8 * mm, y * 2.95 * mm, s * (tall - groove) * round ** 0.75 * mm];
};
const abdomen = (u, v) => {
  const [c, s] = ring(u), a = Math.PI * v, y = -Math.cos(a), round = Math.sin(a);
  // Widest at the shoulders, a third of the way back, then tapering to the spinnerets.
  const wide = 3.5 + 0.55 * Math.exp(-(((y - 0.3) / 0.33) ** 2)) - 0.9 * smooth(0, -1, y), tall = (s > 0 ? 3.3 : 2.7) + 0.25 * smooth(0.6, -0.2, y);
  const hump = s > 0 ? 0.42 * Math.exp(-(((Math.abs(c) - 0.62) / 0.2) ** 2) - ((y - 0.38) / 0.2) ** 2) : 0;
  const wrinkle = 0.02 * Math.sin(y * 34 + c * 3) * (1 - Math.max(0, s));
  return [c * (wide + hump) * round ** 0.86 * mm, y * 4.9 * mm, (s * (tall + hump + wrinkle)) * round ** 0.86 * mm];
};
// Girth of each leg segment along its length, in mm.
const GIRTH = {
  [PART.coxa]: (v) => 0.62 - 0.08 * v, [PART.femur]: (v) => 0.36 + 0.2 * Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.06)) - 0.07 * v,
  [PART.patella]: (v) => 0.36 + 0.05 * Math.sin(Math.PI * v), [PART.tibia]: (v) => 0.3 + 0.08 * Math.sin(Math.PI * v) - 0.05 * v,
  [PART.metatarsus]: (v) => 0.215 - 0.07 * v + 0.04 * smooth(0.9, 1, v), [PART.tarsus]: (v) => 0.14 - 0.07 * v * v, [PART.palp]: (v) => 0.27 - 0.05 * v,
};
const segment = (long, girth) => (u, v) => {
  const [c, s] = ring(u), cap = Math.min(1, Math.min(v, 1 - v) / 0.055), r = girth(v) * mm * Math.sqrt(1 - (1 - cap) ** 2 * 0.9999);
  return [c * r, long * v, s * r];
};

export function buildSpider(seed = 1) {
  const rnd = randomFrom(seed), body = [], hair = [];
  const near = () => (rnd() + rnd() + rnd()) / 1.5 - 1;
  /** Hairs rooted on a surface. They lean along `lie` and vary in length. */
  const fur = (p, count, bone, part, { long, thick, lie, tint = 0, keep = () => true, up = 0.5 }) => {
    for (let i = 0; i < count; i++) {
      const u = rnd(), v = 0.02 + 0.96 * rnd(); if (!keep(u, v)) continue;
      const e = 2e-3, a = p(u, v), n = unit(cross(p(u + e, v).map((x, k) => x - p(u - e, v)[k]), p(u, v + e).map((x, k) => x - p(u, v - e)[k])));
      const l = typeof lie === 'function' ? lie(u, v) : lie;
      const d = unit(n.map((x, k) => x * up + l[k] * (1 - up) + near() * 0.22));
      hair.push(...a, long * (0.55 + 0.75 * rnd()) * mm, ...d, thick * mm, bone, part + tint + 0.5 * rnd());
    }
  };
  sheet(body, carapace, 44, 34, 1, PART.carapace);
  sheet(body, abdomen, 72, 56, 2, PART.abdomen);
  fur(carapace, 2600, 1, PART.carapace, { long: 0.62, thick: 0.011, lie: [0, 1, 0.1], up: 0.42, keep: (u) => u < 0.56 });
  fur(abdomen, 9500, 2, PART.abdomen, { long: 0.5, thick: 0.01, lie: [0, -1, 0], up: 0.5 });
  fur(abdomen, 420, 2, PART.abdomen, { long: 1.15, thick: 0.017, lie: [0, -1, 0], up: 0.75 });
  // Eight eyes: four in a square in the middle, a pair close together on each side.
  for (const [x, y, z, r] of [[0.3, 2.86, 1.02, 0.2], [0.34, 2.72, 1.36, 0.19], [1.02, 2.5, 0.82, 0.13], [1.08, 2.36, 1.0, 0.13]]) for (const side of [-1, 1])
    sheet(body, (u, v) => { const [c, s] = ring(u), a = Math.PI * v; return [(side * x + c * Math.sin(a) * r) * mm, (y + s * Math.sin(a) * r) * mm, (z + Math.cos(a) * r) * mm]; }, 14, 10, 1, PART.eye, -1);
  // Jaws below the face, and the spinnerets at the tail.
  for (const side of [-1, 1]) {
    const jaw = (u, v) => { const [c, s] = ring(u), a = Math.PI * v, r = 0.62 * Math.sin(a) ** 0.7 * (1 - 0.25 * v); return [(side * 0.62 + c * r) * mm, (2.45 + s * r * 0.85 + 0.35 * v) * mm, (0.35 - 2.2 * v) * mm]; };
    sheet(body, jaw, 20, 16, 1, PART.jaw, -1);
    fur(jaw, 240, 1, PART.jaw, { long: 0.5, thick: 0.012, lie: [0, 0.4, -1], up: -0.5 });
    for (const back of [0, 1]) sheet(body, (u, v) => { const [c, s] = ring(u), r = 0.34 * Math.sqrt(Math.max(0, 1 - v ** 3)); return [(side * 0.34 + c * r) * mm, (-4.15 - back * 0.55 + s * r) * mm, (-1.4 - v * 1.15) * mm]; }, 12, 8, 2, PART.spinneret, -1);
  }
  const limb = (long, part, bone, density, bristles) => {
    const p = segment(long, GIRTH[part]);
    sheet(body, p, 16, 18, bone, part, -1);
    const out = (u) => { const [c, s] = ring(u); return [c, 0.4, s]; };
    fur((u, v) => { const [x, y, z] = p(u, v); return [x, y, z]; }, Math.round(density * (long / mm)), bone, part, { long: 0.5, thick: 0.0095, lie: (u) => { const o = out(u); return [o[0] * 0.8, 1, o[2] * 0.8]; }, up: -0.35 });
    // Stout dark bristles stand off the lower leg.
    if (bristles) fur(p, bristles, bone, part, { long: 1.25, thick: 0.03, lie: (u) => { const o = out(u); return [o[0] * 1.5, 1, o[2] * 1.5]; }, up: -0.2, tint: 0 });
  };
  for (let i = 0; i < 8; i++) {
    const long = LEGS[i % 4], b = 9 + i * 6;
    limb(COXA * 1.25, PART.coxa, b, 60, 0);
    [PART.femur, PART.patella, PART.tibia, PART.metatarsus, PART.tarsus].forEach((part, k) => limb(long[k], part, b + 1 + k, [95, 105, 120, 125, 150][k], [7, 4, 15, 13, 0][k]));
  }
  for (let side = 0; side < 2; side++) PALP.forEach((long, k) => limb(long, PART.palp, 3 + side * 3 + k, 130, k ? 5 : 0));
  // Shuffled, so that drawing only the first part still covers the whole body evenly.
  const n = hair.length / HAIR_FLOATS, order = Array.from({ length: n }, (_, i) => i), mixed = new Float32Array(hair.length);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  order.forEach((from, to) => { for (let k = 0; k < HAIR_FLOATS; k++) mixed[to * HAIR_FLOATS + k] = hair[from * HAIR_FLOATS + k]; });
  return { body: Float32Array.from(body), hair: mixed };
}

/** Rows of a bone's matrix: a frame whose +y runs from a to b, with +z turned toward `up`. */
function along(out, bone, a, b, up) {
  const y = unit(b.map((v, i) => v - a[i])), x = unit(cross(y, up)), z = cross(x, y);
  for (let r = 0; r < 3; r++) out.set([x[r], y[r], z[r], a[r]], bone * 12 + r * 4);
}

/** Writes every bone. `at` holds the body: centre, forward and up. `feet` are the eight foot points, right side first. */
export function poseSpider(out, at, feet, { breath = 0, tail = 0, palps = [0, 0] } = {}) {
  const { centre, forward } = at, right = unit(cross(forward, at.up)), up = cross(right, forward);
  const put = (p) => centre.map((c, i) => c + right[i] * p[0] + forward[i] * p[1] + up[i] * p[2]);
  const turn = (p) => right.map((_, i) => right[i] * p[0] + forward[i] * p[1] + up[i] * p[2]);
  const rows = (bone, x, y, z, o) => { for (let r = 0; r < 3; r++) out.set([x[r], y[r], z[r], o[r]], bone * 12 + r * 4); };
  rows(0, [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]);
  rows(1, right, forward, up, centre);
  // The abdomen hangs from the narrow waist and swings a little.
  const c = Math.cos(tail), s = Math.sin(tail), ay = turn([0, c, s]), az = turn([0, -s, c]), swell = 1 + breath;
  const waist = put([0, -2.55 * mm, 0.5 * mm]);
  rows(2, right.map((v) => v * swell), ay, az.map((v) => v * swell), waist.map((v, i) => v - ay[i] * 4.1 * mm + az[i] * 1.1 * mm));
  for (let i = 0; i < 8; i++) {
    const side = i < 4 ? 1 : -1, [x, y, way] = ROOTS[i % 4], b = 9 + i * 6;
    const inner = put([side * x, y, -0.25 * mm]), root = put([side * (x + Math.sin(way) * COXA), y + Math.cos(way) * COXA, 0]);
    along(out, b, inner, root, up);
    const joints = reachLeg(root, feet[i], LEGS[i % 4], up);
    for (let k = 0; k < 5; k++) along(out, b + 1 + k, joints[k], joints[k + 1], up);
  }
  for (let side = 0; side < 2; side++) {
    const k = side ? -1 : 1, lift = palps[side];
    const j = [[0.95, 2.2, 0.0], [1.35, 3.45, 0.75 + lift * 0.5], [1.15, 4.4, 0.55 + lift], [0.75, 5.35, -0.3 + lift * 1.6]].map(([x, y, z]) => put([k * x * mm, y * mm, z * mm]));
    for (let n = 0; n < 3; n++) along(out, 3 + side * 3 + n, j[n], j[n + 1], up);
  }
}

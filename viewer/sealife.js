// Larger and stranger animals of the sea. Bodies are smooth turned forms and lofted sheets. The
// shaders move them: tile -8 swims (sway: how far a wing or fin beats), and a sway of 2 or more
// follows the water. A body faces +x and is about one unit long.
import { add, ball, cross, dot, Mesh, mul, norm, rng, sub, turned } from './flora.js';

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), clamp = (v) => Math.max(0, Math.min(1, v));

/** A closed sheet: at(u, v, side) for the upper (1) and lower (-1) face, u and v from 0 to 1. */
function loft(m, nu, nv, at, col, tile, sway) {
  const put = (i, j, s) => {
    const u = i / nu, v = j / nv, e = 0.012, p = at(u, v, s), du = sub(at(Math.min(1, u + e), v, s), at(Math.max(0, u - e), v, s)), dv = sub(at(u, Math.min(1, v + e), s), at(u, Math.max(0, v - e), s));
    let n = cross(du, dv); n = dot(n, n) < 1e-16 ? [0, s, 0] : norm(n); if (n[1] * s < 0) n = mul(n, -1);
    m.push(p, n, p[0], p[2], col(p, u, v, s), tile, sway(p), 1);
  };
  for (const s of [1, -1]) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (const [a, b] of s > 0 ? [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) put(i + a, j + b, s);
}
/** A swept fin from root along out, chord long at the root. */
function fin(m, root, out, chord, sweep, thick, col, q, sway = () => 0) {
  const along = [1, 0, 0], face = norm(cross(out, along));
  loft(m, q === 0 ? 6 : 2, q === 0 ? 6 : 3, (u, v, s) => { const w = chord * (1 - u) ** 0.8 * (1 - 0.15 * u), x = -sweep * u ** 1.25 + (0.5 - v) * w; return add(add(add(root, mul(out, u)), mul(along, x)), mul(face, s * thick * Math.sin(Math.PI * v) * (1 - u))); }, () => col, -8, sway);
}

const RAYS = [
  { top: [0.035, 0.04, 0.05], belly: [0.72, 0.73, 0.72], wide: 1.05, tail: 0.75, horns: true }, // manta
  { top: [0.09, 0.085, 0.11], belly: [0.75, 0.74, 0.7], wide: 0.85, tail: 1.6, spots: true }, // spotted eagle ray
  { top: [0.36, 0.29, 0.18], belly: [0.7, 0.66, 0.58], wide: 0.55, tail: 1.1, round: true }, // stingray
];
export function ray(variant, q) {
  const o = RAYS[variant], m = new Mesh(), n = q === 0 ? 26 : q === 1 ? 14 : 8;
  // The wing runs from tip to tip; the body is where it is thick.
  const shape = (v) => { const z = (v - 0.5) * 2, a = Math.abs(z); return o.round ? { lead: 0.48 * Math.sqrt(Math.max(0, 1 - a ** 2.4)), trail: -0.5 * Math.sqrt(Math.max(0, 1 - a ** 2.2)), z } : { lead: 0.42 - 0.5 * a ** 1.5 + 0.02 * Math.cos(a * 9), trail: -0.4 + 0.33 * Math.sin(Math.min(1, a * 1.1) * 2.4) - 0.42 * a ** 2.2, z }; };
  const wing = (p) => 0.95 * clamp((Math.abs(p[2]) / o.wide - 0.12) / 0.88) ** 1.4 * (o.round ? 0.5 : 1);
  loft(m, q === 0 ? 12 : 5, n, (u, v, s) => {
    const { lead, trail, z } = shape(v), x = lead + (trail - lead) * u, thick = (0.13 * Math.exp(-((z * 3.4) ** 2)) + 0.022 * (1 - Math.abs(z))) * Math.sin(Math.PI * Math.min(1, u * 1.02) ** 0.7);
    return [x, s * thick * (s > 0 ? 1 : 0.6), z * o.wide];
  }, (p, u, v, s) => {
    if (s < 0) return mix(o.belly, o.top, 0.7 * clamp((Math.abs(v - 0.5) * 2 - 0.8) * 4));
    let c = mul(o.top, 0.9 + 0.25 * Math.sin(p[0] * 23 + p[2] * 9) * 0.5);
    if (o.spots) { const a = Math.sin(p[0] * 34 + 0.5 * Math.sin(p[2] * 21)) * Math.sin(p[2] * 34 + 0.6); if (a > 0.45) c = [0.62, 0.63, 0.62]; }
    if (o.horns) c = mix(c, [0.55, 0.56, 0.56], 0.85 * clamp(1 - Math.hypot(p[0] - 0.12, (Math.abs(p[2]) - 0.32) * 0.8) * 5.5));
    return c;
  }, -8, wing);
  m.tube([0, 0.3, 0.65, 1].map((t) => ({ p: [-0.36 - o.tail * t, 0.015 * Math.sin(t * 5), 0], r: 0.022 * (1 - 0.88 * t) })), q === 0 ? 6 : 3, mul(o.top, 0.8), -8, () => 0);
  for (const s of [-1, 1]) {
    if (o.horns) m.tube([{ p: [0.36, 0, s * 0.13], r: 0.045 }, { p: [0.48, -0.01, s * 0.15], r: 0.032 }, { p: [0.57, -0.05, s * 0.12], r: 0.01 }], q === 0 ? 8 : 4, o.top, -8, () => 0);
    if (q < 2) ball(m, [o.round ? 0.22 : 0.33, 0.07, s * (o.round ? 0.1 : 0.14)], [0.025, 0.022, 0.02], [0.02, 0.02, 0.02], -8, 0, 4, 6);
  }
  return m.done();
}

const SHARKS = [
  { back: [0.21, 0.22, 0.23], belly: [0.74, 0.74, 0.72], tip: [0.03, 0.03, 0.035], tall: 0.092, dorsal: 0.13, tail: 0.25 }, // blacktip reef shark
  { back: [0.28, 0.27, 0.24], belly: [0.76, 0.75, 0.7], tip: [0.24, 0.24, 0.22], tall: 0.085, dorsal: 0.19, tail: 0.29, hammer: true }, // hammerhead
  { back: [0.2, 0.25, 0.27], belly: [0.7, 0.74, 0.75], tip: [0.08, 0.09, 0.1], tall: 0.052, dorsal: 0.07, tail: 0.13, bars: true }, // barracuda
];
export function shark(variant, q) {
  const o = SHARKS[variant], m = new Mesh(), snout = o.bars ? 0.62 : 0.8;
  const girth = (t) => Math.max(0.004, Math.sin(Math.PI * Math.min(1, t ** snout)) ** 0.8 * (1 - 0.35 * t) + 0.09 * clamp(t * 6) * clamp((1.05 - t) * 8));
  turned(m, (t, a) => { const x = 0.5 - 0.86 * t, r = girth(t) * o.tall; return [x, Math.sin(a) * r * 1.02 - 0.012 * Math.sin(t * 3), -Math.cos(a) * r * 0.86]; }, q === 0 ? 26 : q === 1 ? 12 : 6, q === 0 ? 16 : 8, (t, a) => {
    let c = mix(o.belly, o.back, clamp(Math.sin(a) * 2.6 + 0.75)); if (o.bars && Math.sin(a) > 0 && Math.sin(t * 60) > 0.35) c = mul(c, 0.55);
    // Gill slits.
    if (!o.bars && t > 0.24 && t < 0.31 && Math.sin(a) > -0.45 && Math.sin(a) < 0.4 && (t * 90) % 1 < 0.3) c = mul(c, 0.3);
    return c;
  }, -8);
  const back = -0.36;
  fin(m, [0.06, o.tall * 0.8, 0], [0, o.dorsal, 0], o.dorsal * 1.15, o.dorsal * 0.75, 0.011, o.back, q); fin(m, [0.0, o.tall * 0.8 + o.dorsal * 0.82, 0], [0, o.dorsal * 0.2, 0], o.dorsal * 0.3, 0.02, 0.006, o.tip, q);
  for (const s of [-1, 1]) { fin(m, [0.17, -o.tall * 0.35, s * o.tall * 0.6], [0, -0.05, s * (o.bars ? 0.07 : 0.2)], o.bars ? 0.06 : 0.13, o.bars ? 0.05 : 0.14, 0.01, mix(o.back, o.tip, 0.25), q, (p) => 0.12 * Math.abs(p[2]) / 0.2); fin(m, [-0.17, -o.tall * 0.5, s * o.tall * 0.35], [0, -0.03, s * 0.06], 0.06, 0.05, 0.006, o.back, q); }
  fin(m, [back + 0.02, 0.01, 0], [0, o.tail, 0], 0.1, 0.21, 0.009, o.back, q); fin(m, [back + 0.02, 0.0, 0], [0, -o.tail * (o.bars ? 0.95 : 0.5), 0], 0.08, 0.1, 0.008, o.tip, q); fin(m, [-0.2, o.tall * 0.55, 0], [0, 0.045, 0], 0.05, 0.045, 0.006, o.back, q);
  if (o.hammer) loft(m, 6, q === 0 ? 14 : 6, (u, v, s) => { const z = (v - 0.5) * 2; return [0.5 - 0.09 * z * z + (0.5 - u) * 0.085, s * 0.022 * Math.sin(Math.PI * u) * (1 - 0.4 * z * z), z * 0.17]; }, (p, u, v, s) => (s > 0 ? o.back : o.belly), -8, () => 0);
  if (q < 2) for (const s of [-1, 1]) ball(m, o.hammer ? [0.42, 0, s * 0.172] : [0.395, 0.014, s * girth(0.122) * o.tall * 0.8], [0.012, 0.012, 0.007], [0.01, 0.01, 0.012], -8, 0, 4, 6);
  return m.done();
}

/** An octopus at rest on the reef: a soft mantle and eight arms that curl and stir in the water. */
export function octopus(variant, q) {
  const r = rng(12101 + variant * 17), m = new Mesh(), col = [[0.36, 0.15, 0.09], [0.34, 0.28, 0.19], [0.24, 0.12, 0.16]][variant], pale = mix(col, [0.7, 0.6, 0.5], 0.55);
  const mottle = (p) => mul(col, 0.7 + 0.6 * clamp(0.5 + 0.5 * Math.sin(p[0] * 71 + 2 * Math.sin(p[2] * 53)) * Math.sin(p[1] * 67 + p[2] * 31)));
  turned(m, (t, a) => { const w = Math.PI * t, R = 0.13 * Math.sin(w) ** 0.7 * (1 + 0.16 * Math.sin(t * 5)); return [-0.11 * t - 0.03 + Math.cos(a) * R, 0.07 + 0.26 * t, Math.sin(a) * R * 0.92]; }, q === 0 ? 14 : 6, q === 0 ? 14 : 7, (t, a) => mottle([Math.cos(a), t, Math.sin(a)]), -28, (p) => 2 + 0.12 * Math.max(0, p[1] - 0.05));
  for (const s of [-1, 1]) { ball(m, [0.075, 0.16, s * 0.062], [0.036, 0.034, 0.028], mottle, -28, 2, 5, 8); ball(m, [0.1, 0.168, s * 0.075], [0.014, 0.007, 0.014], [0.01, 0.01, 0.01], -3, 0, 3, 6); }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 6.283 + 0.2 * r(), long = 0.5 + 0.25 * r(), curl = (r() < 0.5 ? -1 : 1) * (1.4 + 2.4 * r()), steps = q === 0 ? 14 : 6, pts = []; let x = Math.cos(a) * 0.07, z = Math.sin(a) * 0.07, w = a;
    for (let i = 0; i <= steps; i++) { const t = i / steps; pts.push({ p: [x, 0.05 * (1 - t) + 0.018 + 0.03 * Math.sin(t * 7 + k) * t, z], r: 0.036 * (1 - 0.88 * t) }); w += (curl * t * 2) / steps; x += (Math.cos(w) * long) / steps; z += (Math.sin(w) * long) / steps; }
    m.tube(pts, q === 0 ? 8 : 4, col, -28, (p) => 2 + 0.1 * Math.max(0, Math.hypot(p[0], p[2]) - 0.15), 1, mottle);
    if (q === 0) for (let i = 1; i < steps; i++) for (const s of [-1, 1]) { const g = pts[i], d = norm(sub(pts[i + 1].p, g.p)), side = norm(cross(d, [0, 1, 0])); ball(m, add(g.p, add(mul(side, s * g.r * 0.7), [0, -g.r * 0.45, 0])), [g.r * 0.26, g.r * 0.26, g.r * 0.26], pale, -28, 2, 2, 5); }
  }
  return m.done();
}

/** Animals that hardly move: 0 giant clam, 1 sea cucumber, 2 long-spined urchins. */
export function floorDweller(variant, q) {
  const r = rng(12501 + variant * 19), m = new Mesh();
  if (variant === 0) {
    // Two fluted halves gape upward. The mantle between them is blue and green with the algae it farms.
    const lip = (z) => 0.05 * Math.cos(z * 15);
    for (const s of [-1, 1]) loft(m, q === 0 ? 10 : 4, q === 0 ? 40 : 14, (u, v, f) => { const z = (v - 0.5) * 2, h = Math.sqrt(Math.max(0, 1 - z * z)), y = u * (0.24 + 0.1 * h) * Math.min(1, h * 2), out = 0.2 * Math.sin(Math.min(1, u * 1.2) * 1.7) * h + lip(z) * u * h + (f > 0 ? 0.012 : -0.012) * h; return [s * out, y - 0.05, z * 0.4]; }, (p, u, v) => mul([0.55, 0.5, 0.42], 0.62 + 0.4 * u + 0.16 * Math.sin(v * 190) * u + 0.1 * Math.sin(u * 34)), -7, () => 0);
    loft(m, q === 0 ? 14 : 4, q === 0 ? 40 : 14, (u, v, f) => { const z = (v - 0.5) * 2, h = Math.sqrt(Math.max(0, 1 - z * z)), x = (u - 0.5) * 2; return [x * (0.19 * h + lip(z) * h * Math.sign(x)), (0.19 + 0.1 * h) * Math.min(1, h * 2) - 0.05 - 0.055 * (1 - x * x) * h + 0.018 * Math.cos(z * 15) * Math.abs(x) - (f < 0 ? 0.02 : 0), z * 0.38]; }, (p, u, v) => { const x = Math.abs(u - 0.5) * 2, spot = Math.sin(u * 60) * Math.sin(v * 130); return x < 0.12 ? [0.02, 0.03, 0.05] : spot > 0.4 ? [0.1, 0.75, 0.7] : mix([0.02, 0.12, 0.42], [0.05, 0.42, 0.42], clamp(Math.sin(v * 21) * 0.5 + 0.5)); }, -28, (p) => 2 + 0.06 * Math.max(0, p[1]));
  } else if (variant === 1) {
    const at = (t) => [0.32 - 0.64 * t, 0.045, 0.07 * Math.sin(t * 4)], R = (t) => 0.055 * Math.sin(Math.PI * clamp(0.06 + 0.88 * t)) ** 0.45;
    turned(m, (t, a) => { const c = at(t), k = R(t) * (1 + 0.07 * Math.sin(t * 60) * Math.sin(a * 6)); return [c[0], c[1] + Math.sin(a) * k * 0.85, c[2] - Math.cos(a) * k]; }, q === 0 ? 34 : 10, q === 0 ? 14 : 7, (t, a) => mix([0.3, 0.2, 0.12], [0.1, 0.065, 0.05], clamp(0.5 + Math.sin(a) + 0.4 * Math.sin(t * 25 + a * 3))), -28);
    if (q === 0) for (let k = 0; k < 90; k++) { const t = 0.06 + 0.88 * r(), a = r() * 3.4 - 0.13, c = at(t), n = [0, Math.sin(a), -Math.cos(a)], p = add(c, mul(n, R(t) * 0.95)); m.tube([{ p, r: 0.007 }, { p: add(p, mul(n, 0.02)), r: 0.002 }], 4, [0.42, 0.29, 0.16], -28, () => 2); }
  } else for (let u = 0; u < 3; u++) {
    const c = [[0, 0.06, 0], [0.24, 0.05, 0.1], [0.05, 0.045, -0.25]][u], R = [0.06, 0.05, 0.042][u];
    ball(m, c, [R, R * 0.8, R], [0.03, 0.022, 0.04], -28, 2, q === 0 ? 6 : 3, q === 0 ? 10 : 5);
    for (let k = 0; k < (q === 0 ? 110 : 34); k++) { const y = 1 - (1.35 * (k + 0.5)) / (q === 0 ? 110 : 34), a = k * 2.39996, w = Math.sqrt(Math.max(0, 1 - y * y)), d = norm([Math.cos(a) * w, y, Math.sin(a) * w]); m.tube([{ p: add(c, mul(d, R * 0.8)), r: 0.0032 }, { p: add(c, mul(d, R * (2.6 + 1.6 * r()))), r: 0.0007 }], 3, k % 9 ? [0.035, 0.025, 0.045] : [0.4, 0.36, 0.4], -28, (p) => 2 + 0.05 * Math.hypot(...sub(p, c))); }
  }
  return m.done();
}
/** A colony of garden eels standing in their burrows, all facing into the current. */
export function gardenEels(variant, q) {
  const r = rng(12901 + variant * 23), m = new Mesh(), n = q === 0 ? 15 : q === 1 ? 9 : 5;
  for (let k = 0; k < n; k++) {
    const a = k * 2.4, d = 0.24 * Math.sqrt(k + 0.4), h = 0.22 + 0.24 * r(), f = [Math.cos(a) * d, -0.02, Math.sin(a) * d], steps = q === 0 ? 9 : 4;
    const at = (t) => { const hook = clamp((t - 0.72) / 0.28); return add(f, [0.03 * Math.sin(t * 5 + k) * t + 0.055 * hook * hook, h * t - 0.035 * hook * hook, 0.02 * Math.sin(t * 4 + k * 2) * t]); };
    m.tube(Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps; return { p: at(t), r: 0.0095 * (t > 0.95 ? 0.5 : 1) }; }), q === 0 ? 7 : 4, [0.5, 0.47, 0.4], -28, (p) => 2 + 0.55 * Math.max(0, p[1]), 1, (p) => mul([0.55, 0.52, 0.42], Math.sin(p[1] * 260 + 40 * p[0]) > 0.25 ? 0.4 : 1));
    if (q === 0) for (const s of [-1, 1]) ball(m, add(at(0.93), [0.004, 0.004, s * 0.008]), [0.0035, 0.0035, 0.002], [0.01, 0.01, 0.01], -28, 2 + 0.55 * h, 3, 5);
  }
  return m.done();
}
/** A sea turtle: a scuted shell, scaly head, and long front flippers that row. */
export function turtle(variant, q) {
  const m = new Mesh(), shell = [[0.17, 0.15, 0.065], [0.27, 0.15, 0.065], [0.15, 0.16, 0.11]][variant], skin = [0.15, 0.16, 0.12], edge = [0.5, 0.46, 0.32];
  loft(m, q === 0 ? 18 : 7, q === 0 ? 22 : 9, (u, v, s) => {
    const x = 0.5 - u, half = 0.4 * Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.03)) ** 0.62 * (1 - 0.32 * u), z = (v - 0.5) * 2, dome = Math.sqrt(Math.max(0, 1 - z * z)) * Math.sin(Math.PI * u) ** 0.5;
    return [x, s > 0 ? 0.19 * dome + 0.012 * Math.abs(Math.sin(u * 15.7)) * dome : -0.07 * dome, z * half];
  }, (p, u, v, s) => {
    if (s < 0) return mul([0.62, 0.56, 0.36], 0.85 + 0.15 * Math.sin(u * 20));
    // Five plates down the middle, four each side, small ones round the rim, each rayed from its own centre.
    const z = Math.abs(v - 0.5) * 2, row = z < 0.3 ? 0 : z < 0.78 ? 1 : 2, long = row === 2 ? 11 : row ? 4 : 5, k = u * long + (row === 1 ? 0.5 : 0), at = k % 1, seam = Math.min(at, 1 - at) / long, across = row === 0 ? 0.3 - z : row === 1 ? Math.min(z - 0.3, 0.78 - z) : z - 0.78;
    if (seam < 0.01 || across < 0.03) return edge;
    return mul(mix(shell, [0.4, 0.25, 0.08], clamp(0.5 + 0.5 * Math.sin(Math.atan2(at - 0.5, z * 2) * 13 + Math.floor(k)) - 0.25)), 0.85 + 0.35 * Math.min(1, seam * 14));
  }, -8, () => 0);
  const scales = (p) => (Math.sin(p[0] * 95) * Math.sin(p[2] * 95 + p[1] * 40) > -0.72 ? skin : edge);
  m.tube([{ p: [0.42, 0.01, 0], r: 0.085 }, { p: [0.56, 0.035, 0], r: 0.08 }, { p: [0.66, 0.04, 0], r: 0.085 }, { p: [0.75, 0.02, 0], r: 0.05 }, { p: [0.785, 0.0, 0], r: 0.012 }], q === 0 ? 12 : 6, skin, -8, () => 0, 1, scales);
  for (const s of [-1, 1]) {
    if (q < 2) ball(m, [0.68, 0.06, s * 0.07], [0.017, 0.017, 0.012], [0.01, 0.01, 0.01], -8, 0, 4, 6);
    const flipper = (root, out, back, wide, beat) => loft(m, q === 0 ? 12 : 5, 6, (u, v, f) => { const w = wide * (0.55 + 0.6 * Math.sin(Math.min(1, u * 1.15) * 2.2)) * Math.sqrt(1.001 - u ** 3); return [root[0] + 0.1 * Math.sin(u * 3) - back * u * u + (0.5 - v) * w, root[1] - 0.03 * u + f * 0.02 * Math.sin(Math.PI * v) * (1 - 0.7 * u), root[2] + s * out * u]; }, (p) => scales(p), -8, (p) => beat * clamp((Math.abs(p[2]) - Math.abs(root[2])) / out));
    flipper([0.3, -0.02, s * 0.24], 0.62, 0.42, 0.2, 1.5); flipper([-0.36, -0.03, s * 0.13], 0.24, 0.24, 0.16, 0.5);
  }
  return m.done();
}

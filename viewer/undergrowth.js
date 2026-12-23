// What grows between the trees, close enough to touch: ferns, moss cushions and creeping ivy.
import { add, cross, leafBlade, Mesh, mul, norm, perp, rng, sub } from './flora.js';

const at3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** A stalk that starts out along dir and bends over toward the ground. Returns points and directions along it. */
function arch(foot, out, rise, long, droop, steps) {
  const line = [];
  let p = foot, d = norm(add(mul(out, 1 - rise), [0, rise, 0]));
  for (let i = 0; i <= steps; i++) {
    line.push({ p, d });
    p = add(p, mul(d, long / steps));
    d = norm(add(d, add(mul(out, (droop * 0.5) / steps), [0, (-droop * (0.4 + (1.2 * i) / steps)) / steps, 0])));
  }
  return line;
}
const along = (line, t) => { const x = Math.min(line.length - 1.001, t * (line.length - 1)), i = Math.floor(x); return { p: at3(line[i].p, line[i + 1].p, x - i), d: norm(at3(line[i].d, line[i + 1].d, x - i)) }; };

/** A shield fern: fronds in a shuttlecock, each cut twice, and new ones still rolled up in the middle. */
export function fern(seed, variant, q) {
  const r = rng(seed), m = new Mesh(), fronds = [11, 9, 7][q], green = [[0.07, 0.15, 0.035], [0.085, 0.165, 0.04], [0.06, 0.13, 0.04]][variant];
  for (let f = 0; f < fronds; f++) {
    const a = f * 2.4 + r() * 0.35, out = [Math.cos(a), 0, Math.sin(a)], long = 0.62 + 0.3 * r(), old = f < 2, line = arch(mul(out, 0.03), out, 0.5 + 0.3 * r() - (old ? 0.3 : 0), long, 1.5 + 0.7 * r(), q === 0 ? 9 : 5);
    const col = mul(old ? [0.13, 0.14, 0.04] : green, 0.8 + 0.4 * r()), sway = (t) => 0.34 * t * t + 0.03 * t;
    if (q === 2) { leafBlade(m, line[0].p, norm(sub(line[3].p, line[0].p)), [0, 1, 0], long, 0.34, -23, col, 0.2, 0.75, 2, 0.1, 0.5); continue; }
    // The stalk is brown and scaly at the foot, green above.
    m.tube(line.map(({ p }, i) => ({ p, r: 0.0036 * (1.05 - i / line.length) })), q === 0 ? 5 : 3, [0.16, 0.13, 0.05], -2, (p) => sway(Math.hypot(p[0], p[2]) / long), 0.8, (p, t) => at3([0.13, 0.075, 0.035], mul(green, 1.5), Math.min(1, t * 2.2)));
    const pairs = q === 0 ? 21 : 9;
    for (let k = 0; k < pairs; k++) for (const s of [-1, 1]) {
      const t = 0.2 + 0.78 * ((k + (s > 0 ? 0.35 : 0)) / pairs), o = along(line, t), side = norm(cross(o.d, [0, 1, 0])), up = cross(side, o.d);
      // Leaflets are longest a third of the way up and shorten to a point.
      const u = (t - 0.2) / 0.8, len = long * 0.3 * Math.min(1, 0.55 + u * 2.2) * Math.pow(1 - u, 0.75) + 0.008;
      const way = norm(add(add(mul(side, s), mul(o.d, 0.25 + 0.35 * u)), mul(up, -0.12 + 0.2 * r())));
      leafBlade(m, o.p, way, up, len, q === 0 ? 0.3 : 0.42, -23, mul(col, 0.88 + 0.24 * r()), sway(t), 0.45 + 0.55 * t, q === 0 ? 3 : 1, 0.16, 0.28);
    }
  }
  if (q === 0) for (let f = 0; f < 3; f++) {
    // A frond still rolled: a stalk that ends in a coil, furred with brown scales.
    const a = f * 2.1 + r(), h = 0.1 + 0.14 * r(), foot = [Math.cos(a) * 0.025, 0, Math.sin(a) * 0.025], path = [{ p: foot, r: 0.005 }, { p: add(foot, [0, h * 0.6, 0]), r: 0.0048 }], R = 0.02 + 0.012 * r();
    for (let k = 0; k <= 20; k++) { const w = k * 0.52, rad = R * (1 - k / 24); path.push({ p: add(foot, [Math.cos(a) * (R - Math.cos(w) * rad), h + Math.sin(w) * rad, Math.sin(a) * (R - Math.cos(w) * rad)]), r: 0.0048 * (1 - k / 30) }); }
    m.tube(path, 6, [0.12, 0.17, 0.05], -2, (p) => 0.2 * p[1], 0.85, (p, t) => at3([0.15, 0.09, 0.04], [0.13, 0.2, 0.06], t));
  }
  return m.done();
}

/** A cushion of moss: hundreds of leafy shoots packed in a dome, some with spore capsules on red stalks. */
export function moss(seed, variant, q) {
  const r = rng(seed), m = new Mesh(), R = 0.13, H = [0.055, 0.04, 0.07][variant], green = [[0.075, 0.13, 0.02], [0.05, 0.11, 0.025], [0.11, 0.15, 0.03]][variant];
  const lump = (a, u) => 1 + 0.16 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 7 + u * 5 + seed), dome = (a, u) => [Math.cos(a) * R * u * lump(a, u), H * (1 - u ** 2.4) * lump(a * 1.3 + 2, u) - 0.012, Math.sin(a) * R * u * lump(a, u)];
  const rows = [6, 3, 2][q], sides = [16, 9, 6][q];
  const point = (i, k) => { const a = (k / sides) * 6.2832, u = i / rows, e = 0.02, p = dome(a, u), s = sub(dome(a + e, Math.max(u, 0.05)), dome(a - e, Math.max(u, 0.05))), t = sub(dome(a, Math.min(1, u + e)), dome(a, Math.max(0, u - e))); return { p, n: i ? norm(cross(s, t)) : [0, 1, 0], u }; };
  for (let i = 0; i < rows; i++) for (let k = 0; k < sides; k++) {
    const c = [point(i, k), point(i, k + 1), point(i + 1, k), point(i + 1, k + 1)];
    for (const j of [0, 1, 2, 1, 3, 2]) m.push(c[j].p, c[j].n[1] < 0 ? mul(c[j].n, -1) : c[j].n, c[j].u, 0, green, -32, 0, 0.4 + 0.5 * (1 - c[j].u));
  }
  if (q > 0) return m.done();
  for (let k = 0; k < 230; k++) {
    // One shoot, seen from above as a star of pointed leaves.
    const u = Math.sqrt((k + 0.5) / 230), a = k * 2.39996, p = dome(a, u), up = norm([p[0] * 3, 0.16, p[2] * 3]), ax = perp(up), ay = cross(up, ax), tall = 0.007 + 0.009 * r(), top = add(p, mul(up, tall)), tone = 0.75 + 0.6 * r(), tip = mul([green[0] * 1.35, green[1] * 1.2, green[2]], tone);
    for (let l = 0; l < 5; l++) { const w = l * 1.2566 + k, d = norm(add(add(mul(ax, Math.cos(w)), mul(ay, Math.sin(w))), mul(up, 0.75))); leafBlade(m, top, d, up, 0.0085 + 0.005 * r(), 0.32, -22, tip, 0.02, 0.6 + 0.4 * (1 - u * 0.6), 1, 0.3, 0.35); }
    if (k % 13 === variant && u < 0.85) {
      const long = 0.022 + 0.018 * r(), end = add(top, add(mul(up, long), [0.006 * r(), 0, 0.006 * r()]));
      m.tube([{ p: top, r: 0.0005 }, { p: end, r: 0.0005 }], 3, [0.3, 0.09, 0.03], -2, () => 0.06, 1);
      m.tube([{ p: end, r: 0.0007 }, { p: add(end, [0.0016, 0.0022, 0]), r: 0.0017 }, { p: add(end, [0.0042, 0.0024, 0]), r: 0.0013 }, { p: add(end, [0.0062, 0.0014, 0]), r: 0.0002 }], 5, [0.32, 0.17, 0.05], -2, () => 0.06, 1);
    }
  }
  return m.done();
}

/** Ivy running over the ground: woody runners, and lobed leaves that all lift their faces to the light. */
export function ivy(seed, variant, q) {
  const r = rng(seed), m = new Mesh(), runners = [6, 5, 4][q];
  for (let f = 0; f < runners; f++) {
    let a = f * 1.05 + r() * 0.6, p = [0, 0.012, 0]; const path = [{ p, r: 0.0032 }], steps = 9;
    for (let k = 0; k < steps; k++) { a += (r() - 0.5) * 1.1; p = add(p, [Math.cos(a) * 0.075, (0.012 + 0.018 * r()) - p[1] * 0.8, Math.sin(a) * 0.075]); path.push({ p, r: 0.0032 * (1 - (0.8 * k) / steps) }); }
    if (q < 2) m.tube(path, q === 0 ? 5 : 3, [0.13, 0.09, 0.055], -2, () => 0.01, 0.6);
    const leaves = [19, 11, 6][q];
    for (let k = 0; k < leaves; k++) {
      const x = ((k + r()) / leaves) * (steps - 0.01), i = Math.floor(x), foot = at3(path[i].p, path[i + 1].p, x - i), w = a + k * 2.4, young = x / steps, h = 0.025 + 0.055 * r(), out = [Math.cos(w), 0, Math.sin(w)], stem = add(foot, add(mul(out, 0.02 + 0.03 * r()), [0, h, 0]));
      if (q === 0) m.tube([{ p: foot, r: 0.0011 }, { p: stem, r: 0.0009 }], 3, [0.16, 0.13, 0.05], -2, (v) => v[1], 0.8);
      leafBlade(m, stem, norm(add(out, [0, -0.12 - 0.25 * r(), 0])), norm([out[0] * 0.2, 1, out[2] * 0.2]), (0.05 + 0.03 * r()) * (1.1 - 0.5 * young) * [1, 1.35, 1.8][q], 1.02, -33, mul(at3([0.03, 0.075, 0.028], [0.085, 0.16, 0.04], young ** 2), 0.8 + 0.4 * r()), 0.1, 0.55 + 0.45 * (h / 0.08), q === 0 ? 4 : 1, 0.12, 0.18);
    }
  }
  return m.done();
}

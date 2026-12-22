// The two ends of a tree's life: saplings and seedlings, and what is left when it falls. Logs
// go through the decay classes foresters use (Maser and others 1979): sound with its bark on,
// then mossy and bracketed with fungus, then a soft red mound that new plants root in.
import { add, ball, cross, dot, leafBlade, Mesh, mul, norm, perp, rng, sub, turned } from './flora.js';

/** Metres along the log model at scale 1. */
export const LOG_M = 8;
const BARK = [0.2, 0.165, 0.13], WOOD = [0.42, 0.33, 0.22], RED = [0.3, 0.16, 0.085];
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** A shelf of bracket fungus growing out from p along way. */
function bracket(m, p, way, R, q, tone) {
  const side = norm(cross([0, 1, 0], way)), n = q === 0 ? 9 : 5;
  const at = (t, a, up) => { const w = Math.PI * (a - 0.5), r = R * t * (1 + 0.08 * Math.sin(a * 17)); return add(add(add(p, mul(way, Math.cos(w) * r)), mul(side, Math.sin(w) * r)), [0, (up ? 0.22 * (1 - t * t) + 0.05 : -0.05 * (1 - t)) * R, 0]); };
  const rings = q === 0 ? 4 : 2;
  for (const up of [1, 0]) for (let i = 0; i < rings; i++) for (let k = 0; k < n; k++) {
    const [t0, t1, a0, a1] = [i / rings, (i + 1) / rings, k / n, (k + 1) / n], quad = [at(t0, a0, up), at(t1, a0, up), at(t0, a1, up), at(t1, a1, up)];
    const col = up ? mul(lerp(tone, [0.62, 0.55, 0.42], t1 ** 4), 0.72 + 0.45 * ((i * 7) % 3) / 2) : [0.55, 0.5, 0.4];
    for (const j of up ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2]) m.push(quad[j], norm([way[0] * 0.3 * t1, up ? 1 : -1, way[2] * 0.3 * t1]), 0, 0, col, -3, 0, up ? 1 : 0.45);
  }
}
/** One mushroom: stem, gills and a cap that opens flat as it ages. open runs from 0 (button) to 1. */
export function mushroom(m, foot, h, cap, open, col, q, stem = [0.62, 0.57, 0.47], spots = false) {
  const lean = [(open - 0.5) * 0.12 * h, 0, 0.05 * h], top = add(foot, add([0, h, 0], lean)), sides = q === 0 ? 14 : 6, rows = q === 0 ? 7 : 3, tall = cap * (1.05 - 0.75 * open);
  m.tube([{ p: add(foot, [0, -0.01, 0]), r: cap * 0.24 }, { p: add(foot, add(mul([0, h, 0], 0.5), mul(lean, 0.3))), r: cap * 0.15 }, { p: top, r: cap * 0.17 }], q === 0 ? 8 : 4, stem, -31, () => 0, 0.75);
  const wavy = (a) => 1 + 0.05 * open * Math.sin(a * 5 + h * 90);
  turned(m, (t, a) => { const w = t * Math.PI * 0.5, r = cap * Math.cos(w) * wavy(a); return [top[0] + Math.cos(a) * r, top[1] + tall * Math.sin(w) - tall * 0.25, top[2] + Math.sin(a) * r]; }, rows, sides, (t) => mul(col, 0.75 + 0.4 * t), -31);
  // Gills, seen from below.
  for (let k = 0; k < sides; k++) { const p = (r, a, y) => [top[0] + Math.cos(a) * r, top[1] + y, top[2] + Math.sin(a) * r], a = (k / sides) * 6.2832, b = ((k + 1) / sides) * 6.2832; const c = mul(stem, k % 2 ? 0.55 : 0.85); for (const v of [p(cap * wavy(a), a, -tall * 0.25), p(cap * wavy(b), b, -tall * 0.25), p(cap * 0.1, a, 0)]) m.push(v, [0, -1, 0], 0, 0, c, -31, 0, 0.45); }
  if (spots && q === 0) for (let k = 0; k < 16; k++) { const a = k * 2.4, w = 0.25 + 1.2 * ((k * 0.618) % 1), r = cap * Math.cos(w); ball(m, [top[0] + Math.cos(a) * r, top[1] + tall * Math.sin(w) - tall * 0.24, top[2] + Math.sin(a) * r], [cap * 0.08, cap * 0.04, cap * 0.08], [0.8, 0.77, 0.68], -31, 0, 2, 5); }
}
/** Mushrooms on the ground: 0 brown ceps, 1 fly agaric, 2 a crowded tuft of small ones. */
export function mushrooms(variant, q) {
  const r = rng(8101 + variant * 37), m = new Mesh(), count = [3, 4, 13][variant];
  for (let k = 0; k < count; k++) {
    const a = k * 2.4 + r(), d = [0.13, 0.17, 0.055][variant] * Math.sqrt(k + r() * 0.6) * 0.75, young = r(), foot = [Math.cos(a) * d, 0, Math.sin(a) * d];
    if (variant === 0) mushroom(m, foot, 0.05 + 0.04 * r(), 0.032 + 0.028 * young, 0.25 + 0.35 * young, [0.27, 0.145, 0.065], q);
    else if (variant === 1) mushroom(m, foot, 0.06 + 0.07 * young, 0.028 + 0.035 * young, young, [0.55, 0.045, 0.02], q, [0.72, 0.69, 0.6], true);
    else mushroom(m, foot, 0.045 + 0.035 * r(), 0.011 + 0.011 * young, 0.3 + 0.7 * young, lerp([0.45, 0.27, 0.1], [0.62, 0.48, 0.27], r()), Math.max(q, 1), [0.45, 0.34, 0.2]);
  }
  return m.done();
}
/** A splintered end: the trunk's ring drawn out into uneven spikes. */
function broken(m, c, way, R, r, col, q) {
  const e1 = perp(way), e2 = cross(way, e1), n = q === 0 ? 18 : 7;
  const rim = (k) => { const a = ((k % n) / n) * 6.2832; return add(c, add(mul(e1, Math.cos(a) * R), mul(e2, Math.sin(a) * R))); };
  const spikes = Array.from({ length: n }, () => (r() < 0.3 ? 0.5 + 0.9 * r() : 0.12 + 0.3 * r()) * R);
  for (let k = 0; k < n; k++) {
    const a = rim(k), b = rim(k + 1), tip = add(add(mul(add(a, b), 0.5), mul(sub(c, a), 0.16)), mul(way, spikes[k])), heart = add(c, mul(way, -0.1 * R));
    for (const t of [[a, b, tip], [heart, tip, b], [heart, a, tip]]) { const f = norm(cross(sub(t[1], t[0]), sub(t[2], t[0]))); for (const p of t) m.push(p, dot(f, way) < -0.2 ? mul(f, -1) : f, dot(p, e1) * 2, dot(p, e2) * 2, mul(col, 0.7 + 0.5 * ((k * 0.618) % 1)), -30, 0, 0.8); }
  }
}
/** A fallen trunk along x. variant is how far it has rotted. */
export function fallenLog(variant, q) {
  const r = rng(9103 + variant * 41), m = new Mesh(), half = LOG_M / 2, segs = q === 0 ? 14 : q === 1 ? 7 : 3, sides = q === 0 ? 14 : q === 1 ? 8 : 5, R = 0.24;
  const sunk = [0.86, 0.55, 0.12][variant], tile = variant === 0 ? -29 : -30, col = [BARK, lerp(BARK, WOOD, 0.45), RED][variant];
  const path = Array.from({ length: segs + 1 }, (_, i) => { const t = i / segs, w = R * (1.12 - 0.5 * t) * (variant === 2 ? 0.8 + 0.35 * Math.sin(i * 1.9) : 1); return { p: [-half + LOG_M * t, w * sunk, 0.22 * Math.sin(t * 3.1 + variant) + 0.05 * Math.sin(t * 9)], r: w }; });
  if (variant < 2) {
    m.tube(path, sides, col, tile, () => 0);
    broken(m, path[0].p, [-1, 0, 0], path[0].r, r, WOOD, q); broken(m, path[segs].p, [1, 0, 0], path[segs].r, r, WOOD, q);
    if (q < 2) for (let k = 0; k < 7; k++) {
      const i = 2 + Math.floor(r() * (segs - 3)), from = path[Math.min(segs, i)], a = 0.4 + 2.3 * r(), way = norm([0.35, Math.sin(a), Math.cos(a)]), long = (variant ? 0.25 : 0.9) * (0.4 + r());
      m.tube([{ p: from.p, r: 0.05 }, { p: add(from.p, mul(way, from.r + long * 0.5)), r: 0.036 }, { p: add(add(from.p, mul(way, from.r + long)), [0.1 * long, 0, 0]), r: 0.012 }], q === 0 ? 6 : 3, col, tile, () => 0);
    }
  } else {
    // Nothing holds its shape any more: a low ridge of crumbling red wood, broken through in places.
    turned(m, (t, a) => { const x = -half + LOG_M * t, w = R * 1.35 * Math.min(1, 7 * t * (1 - t)) * (0.75 + 0.3 * Math.sin(t * 21) + 0.14 * Math.sin(t * 57 + a * 3)); return [x, Math.max(-0.05, Math.sin(a) * w * 0.62), Math.cos(a) * w + 0.2 * Math.sin(t * 3.1 + 2)]; }, segs * 3, sides, (t, a) => mul(col, 0.7 + 0.5 * Math.abs(Math.sin(t * 40 + a * 2))), tile);
    if (q === 0) for (let k = 0; k < 16; k++) { const a = r() * 6.28, d = 0.3 + 0.25 * r(); ball(m, [(r() - 0.5) * LOG_M * 0.9, 0.02, Math.sin(a) * d], [0.05 + 0.05 * r(), 0.03, 0.035 + 0.03 * r()], mul(RED, 0.7 + 0.6 * r()), -30, 0, 3, 5); }
  }
  if (q < 2 && variant === 1) {
    for (let k = 0; k < 15; k++) { const i = 1 + Math.floor(r() * (segs - 1)), s = r() < 0.7 ? 1 : -1, c = path[i], a = 0.1 + 0.75 * r(), way = [0, 0, s], x = (r() - 0.5) * 0.4; bracket(m, [c.p[0] + x, c.p[1] + Math.sin(a) * c.r, c.p[2] + s * Math.cos(a) * c.r * 0.93], way, 0.05 + 0.07 * r(), q, k % 3 ? [0.34, 0.2, 0.1] : [0.5, 0.31, 0.1]); }
    if (q === 0) for (let k = 0; k < 14; k++) { const i = 3 + Math.floor(k / 5) * 4, c = path[Math.min(segs, i)], x = (r() - 0.5) * 0.24, z = (r() - 0.5) * 0.12; mushroom(m, [c.p[0] + x, c.p[1] + c.r * 0.95, c.p[2] + z], 0.04 + 0.03 * r(), 0.012 + 0.01 * r(), r(), [0.5, 0.31, 0.12], 1); }
  }
  // Seedlings root in the rot.
  if (variant === 2 && q < 2) for (let k = 0; k < 9; k++) sprig(m, r, [(r() - 0.5) * LOG_M * 0.85, 0.15, 0.2 * (r() - 0.5)], 0.1 + 0.14 * r(), k % 3 === 0);
  return m.done();
}
/** What is left standing: a stump, broken or rotted, with roots running out. */
export function stump(variant, q) {
  const r = rng(9507 + variant * 29), m = new Mesh(), R = 0.3, h = [0.75, 0.45, 0.28][variant], col = [BARK, lerp(BARK, WOOD, 0.4), RED][variant], tile = variant ? -30 : -29;
  m.tube([{ p: [0, -0.15, 0], r: R * 1.6 }, { p: [0, 0.08, 0], r: R * 1.2 }, { p: [0, h, 0], r: R }], q === 0 ? 16 : 7, col, tile, () => 0);
  broken(m, [0, h, 0], [0, 1, 0], R, r, variant === 2 ? RED : WOOD, q);
  if (q < 2) for (let k = 0; k < 6; k++) { const a = k * 1.047 + r() * 0.5, way = [Math.cos(a), 0, Math.sin(a)], l = 0.7 + 0.6 * r(); m.tube([{ p: add(mul(way, R * 0.8), [0, 0.12, 0]), r: 0.11 }, { p: add(mul(way, R + l * 0.4), [0, 0.0, 0]), r: 0.07 }, { p: add(mul(way, R + l), [0, -0.1, 0]), r: 0.03 }], q === 0 ? 6 : 3, col, tile, () => 0); }
  if (variant && q < 2) for (let k = 0; k < 7; k++) { const a = r() * 6.28, way = [Math.cos(a), 0, Math.sin(a)]; bracket(m, add(mul(way, R * 1.02), [0, 0.1 + r() * (h - 0.12), 0]), way, 0.05 + 0.06 * r(), q, [0.36, 0.21, 0.1]); }
  return m.done();
}
/** A shoot a few weeks to a few years old, with its first pairs of leaves. */
function sprig(m, r, foot, h, needles) {
  const top = add(foot, [(r() - 0.5) * h * 0.25, h, (r() - 0.5) * h * 0.25]), sway = (p) => 0.25 * Math.max(0, p[1] - foot[1]);
  m.tube([{ p: foot, r: 0.004 }, { p: top, r: 0.0022 }], 3, needles ? [0.16, 0.1, 0.05] : [0.12, 0.15, 0.05], -2, sway, 0.85);
  const n = needles ? 7 : 4;
  for (let k = 0; k < n; k++) { const a = (needles ? (k / n) * 6.283 : k * 1.571 + (k >> 1) * 0.785), t = needles ? 1 : 0.65 + 0.35 * (k >> 1), w = [Math.cos(a), needles ? 0.35 : 0.3, Math.sin(a)]; leafBlade(m, add(mul(foot, 1 - t), mul(top, t)), norm(w), [0, 1, 0], h * (needles ? 0.5 : 0.55), needles ? 0.07 : 0.5, needles ? -22 : -20, needles ? [0.05, 0.13, 0.05] : [0.1, 0.22, 0.05], 0.2, 0.95, 2, 0.15, 0.35); }
}
/** A young tree one metre high: 0 broadleaved, 1 conifer, 2 tropical. Thin, open, and leafy to the ground. */
export function sapling(variant, q) {
  const r = rng(9901 + variant * 53), m = new Mesh(), sway = (p) => 0.32 * Math.max(0, p[1]) ** 2, bend = [(r() - 0.5) * 0.14, 1, (r() - 0.5) * 0.14];
  const trunk = (t) => [bend[0] * t * t, t, bend[2] * t * t], bark = [[0.17, 0.13, 0.09], [0.2, 0.13, 0.08], [0.15, 0.15, 0.09]][variant];
  m.tube([0, 0.35, 0.7, 1].map((t) => ({ p: trunk(t), r: 0.012 * (1.1 - 0.9 * t) })), q === 0 ? 6 : 3, bark, -1, sway);
  const tiers = variant === 1 ? 7 : 9, less = q === 0 ? 1 : 0.6;
  for (let k = 0; k < tiers; k++) {
    const t = 0.16 + (0.8 * k) / tiers, arms = variant === 1 ? 5 : variant === 2 ? 2 : 1 + (k % 2);
    for (let j = 0; j < arms; j++) {
      const a = k * 2.4 + (j / arms) * 6.283 + 0.3 * r(), rise = variant === 1 ? 0.12 + 0.5 * t : 0.55, way = norm([Math.cos(a), rise, Math.sin(a)]), long = (variant === 1 ? 0.34 * (1.08 - t) : 0.3 * (1.1 - 0.6 * t)) * (0.8 + 0.4 * r()), from = trunk(t), tone = 0.8 + 0.45 * r();
      m.tube([{ p: from, r: 0.0045 }, { p: add(from, mul(way, long)), r: 0.0015 }], 3, bark, -1, sway);
      const n = Math.round((variant === 1 ? 7 : 6) * less);
      for (let i = 0; i < n; i++) for (const s of variant === 1 ? [-1, 1] : [i % 2 ? 1 : -1]) {
        const u = (i + 0.7) / n, at = add(from, mul(way, long * u)), side = norm(cross(way, [0, 1, 0])), d = norm(add(add(mul(way, 0.6), mul(side, s * 0.9)), [0, 0.15, 0]));
        if (variant === 1) leafBlade(m, at, d, [0, 1, 0], 0.1 * (1.1 - 0.5 * u), 0.34, -21, mul([0.045, 0.115, 0.045], tone), 0.3, 0.6 + 0.4 * u, 1, 0.1, 0.1);
        else leafBlade(m, at, d, [0, 1, 0], variant === 2 ? 0.17 : 0.105, variant === 2 ? 0.36 : 0.55, variant === 2 ? -22 : -20, mul(variant === 2 ? [0.06, 0.17, 0.045] : [0.1, 0.2, 0.05], tone), 0.3, 0.65 + 0.35 * u, q === 0 ? 2 : 1, 0.22, 0.3);
      }
    }
  }
  return m.done();
}

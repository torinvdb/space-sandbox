// Birds and schooling fish: their bodies, how their wings and tails move, and where the flocks
// are. They are drawn like the beasts, as tile -26 with bones (see beasts.js).
import { ball, Mesh } from './flora.js';
import { uploadMesh } from './mesh.js';
import { createFlock } from './sim/flock.js';
import { CODE, SCALES } from './sim/gait.js';
import { skinCones, weigh } from './sim/surface.js';

export const BIRD_BONES = 7, FISH_BONES = 4;
const MOST_BIRDS = 420, MOST_FISH = 1100, MOST = MOST_BIRDS + MOST_FISH;
/** Bones and bytes the flocks need in the shaders' bone buffer. */
export const FLOCK_BYTES = (MOST_BIRDS * BIRD_BONES + MOST_FISH * FISH_BONES) * 48;
const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), clamp = (v) => Math.max(0, Math.min(1, v));
const code = (a, b = a, share = 0) => a + CODE * b + Math.min(0.5, share);

// Gulls, crows, a broad-winged hawk, starlings, geese. size: metres from bill to tail. span: half the wingspan in body lengths.
const BIRDS = [
  { size: 0.55, span: 1.15, chord: 0.2, back: [0.36, 0.38, 0.4], under: [0.74, 0.74, 0.72], wing: [0.42, 0.44, 0.47], tip: [0.04, 0.04, 0.045], bill: [0.75, 0.5, 0.08], speed: 11, room: 3.2, flap: 2.9 },
  { size: 0.46, span: 0.98, chord: 0.3, back: [0.025, 0.025, 0.03], under: [0.03, 0.03, 0.035], wing: [0.024, 0.024, 0.03], tip: [0.014, 0.014, 0.018], bill: [0.03, 0.03, 0.03], speed: 10, room: 2.6, flap: 3.6, fingers: 5 },
  { size: 0.62, span: 1.12, chord: 0.42, back: [0.16, 0.095, 0.05], under: [0.52, 0.42, 0.3], wing: [0.15, 0.09, 0.05], tip: [0.05, 0.035, 0.025], bill: [0.1, 0.09, 0.07], speed: 11, room: 9, flap: 2.4, fingers: 6 },
  { size: 0.21, span: 0.92, chord: 0.27, back: [0.035, 0.035, 0.045], under: [0.06, 0.055, 0.06], wing: [0.05, 0.042, 0.038], tip: [0.03, 0.026, 0.024], bill: [0.3, 0.24, 0.08], speed: 13, room: 1.1, flap: 8 },
  { size: 0.95, span: 0.84, chord: 0.21, back: [0.2, 0.15, 0.11], under: [0.5, 0.44, 0.37], wing: [0.17, 0.13, 0.1], tip: [0.05, 0.042, 0.036], bill: [0.02, 0.02, 0.022], speed: 16, room: 2, flap: 4.2, neck: [0.016, 0.015, 0.016] },
];
const GOOSE = 4;
// Silver bait fish, a blue fish with a yellow tail, a striped one, and two of the reef: small orange fish that hang over the coral
// in clouds, and tall yellow ones. deep: how tall the body is.
const FISH = [
  { deep: 0.13, back: [0.05, 0.12, 0.16], side: [0.6, 0.66, 0.68], fin: [0.3, 0.36, 0.36], size: 0.24, speed: 1.1 },
  { deep: 0.2, back: [0.02, 0.07, 0.4], side: [0.06, 0.2, 0.62], fin: [0.8, 0.6, 0.06], size: 0.24, speed: 0.9 },
  { deep: 0.26, back: [0.75, 0.6, 0.1], side: [0.8, 0.76, 0.5], fin: [0.7, 0.55, 0.1], bars: [0.03, 0.03, 0.04], size: 0.2, speed: 0.75 },
  { deep: 0.17, back: [0.85, 0.24, 0.1], side: [0.95, 0.42, 0.2], fin: [0.9, 0.3, 0.35], size: 0.14, speed: 0.6 },
  { deep: 0.31, back: [0.85, 0.66, 0.05], side: [0.95, 0.8, 0.12], fin: [0.9, 0.72, 0.08], size: 0.27, speed: 0.6 },
];

/** Lays a thin sheet with two faces. at(u, v) gives a point, col(u, v) its colour, bone(u, v) its bones. */
function sheet(m, nu, nv, at, col, bone, thick = 0.004) {
  const point = (i, j) => { const u = i / nu, v = j / nv, p = at(u, v), e = 0.01, a = at(Math.min(1, u + e), v), b = at(Math.max(0, u - e), v), c = at(u, Math.min(1, v + e)), d = at(u, Math.max(0, v - e)), s = [0, 1, 2].map((k) => a[k] - b[k]), t = [0, 1, 2].map((k) => c[k] - d[k]), n = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]], l = Math.hypot(...n) || 1; return { p, n: n.map((x) => x / l), u, v }; };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const q = [point(i, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1)];
    for (const side of [1, -1]) for (const k of side > 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]) {
      const { p, n, u, v } = q[k], rim = u * (1 - u) * v * (1 - v) > 0 ? thick : 0;
      m.push(p.map((x, a) => x + n[a] * side * rim * 0.5), n.map((x) => x * side), p[0] * 0.5, 0.2 + p[2] * 0.2, col(u, v, side), SCALES, bone(u, v), 1);
    }
  }
}

/**
 * One feather: a shaft from base along dir with a vane on each side of it. wide lies across the vane,
 * up is the way it bows. shaft: where the shaft runs across the width, since the leading vane is the narrow one.
 */
function feather(m, base, dir, wide, up, length, width, shaft, colour, bone, long = 5) {
  const across = [0, shaft - 0.05, shaft, shaft + 0.05, 1];
  const vane = (u) => (0.5 + 0.5 * Math.min(1, u * 3)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.72) / 0.28) ** 2.4)) + 0.02;
  const at = (u, v) => {
    const w = across[Math.min(4, Math.floor(v * 4 + 1e-6))], f = v * 4 - Math.floor(v * 4 + 1e-6), x = (f > 1e-5 ? w + (across[Math.min(4, Math.floor(v * 4) + 1)] - w) * f : w) - shaft;
    const bow = 0.035 * length * Math.sin(u * 2.4) - 1.6 * x * x * width;
    return base.map((b, k) => b + dir[k] * length * u + wide[k] * x * width * vane(u) + up[k] * bow);
  };
  sheet(m, long, 4, at, (u, v, side) => mix(mix(colour(u, side), [0, 0, 0], 0.25 * Math.abs(v - 0.5) * 2), [0.42, 0.38, 0.32], v === 0.5 ? 0.45 * (1 - u) : 0), () => bone, 0.003);
}

/** The flight feathers and coverts of one wing, for a bird close enough to count them. s: -1 left, 1 right. */
function plumage(m, b, s, inner, z, lead, wide, wrist) {
  const up = [0, 1, 0], turned = (a) => [-Math.cos(a), 0, s * Math.sin(a)], beside = (a) => [Math.sin(a), 0, s * Math.cos(a)];
  const shade = (dark, i) => (u, side) => mix(mix(side * s < 0 ? b.wing : mix(b.wing, b.under, 0.6), b.tip, clamp(dark + (u - 0.6) * 0.5)), [0, 0, 0], 0.12 * hash(i, inner));
  // Ten primaries on the hand, spread from straight back to nearly straight out. Twelve secondaries on the forearm.
  for (let i = 0; i < 10; i++) {
    const t = i / 9, u = wrist + 0.42 * t * (1 - wrist), a = 0.1 + 1.12 * t ** 1.15, room = b.span - Math.abs(z(u));
    const reach = b.chord * 0.92 * (1 - t) + (room / Math.max(0.5, Math.sin(a))) * (b.fingers ? 1.02 - 0.5 * (t - 0.72) ** 2 : 0.8 + 0.2 * t) * t;
    feather(m, [lead(u) - 0.16 * b.chord, 0.022 + 0.0016 * i, z(u)], turned(a), beside(a), up, reach, b.chord * (b.fingers ? 0.21 : 0.26 - 0.06 * t), 0.66, shade(0.25 + 0.6 * t, i), code(inner + 1), 7);
  }
  for (let i = 0; i < 12; i++) {
    const u = 0.03 + (wrist - 0.03) * (i / 11.5), a = 0.02 + 0.1 * (i / 11);
    feather(m, [lead(u) - 0.3 * b.chord, 0.02 + 0.001 * i, z(u)], turned(a), beside(a), up, Math.max(0.05, wide(u) * 0.72), b.chord * 0.27, 0.6, shade(0.12, i + 20), code(inner), 4);
  }
  // Three rows of coverts, each lapping the row behind it, above and below.
  for (const [row, from, long, count] of [[0, 0.24, 0.42, 17], [1, 0.1, 0.32, 19], [2, 0.02, 0.24, 21]]) for (let i = 0; i < count; i++) {
    const u = 0.03 + 0.66 * ((i + 0.5 * (row % 2)) / count), a = 0.05 + (u > wrist ? 1.1 * (u - wrist) : 0), bone = code(u < wrist ? inner : inner + 1);
    for (const y of [0.036 + 0.006 * row, 0.006 - 0.004 * row]) feather(m, [lead(u) - from * b.chord, y, z(u)], turned(a), beside(a), up, b.chord * long, b.chord * 0.24, 0.55, (v, side) => mix(mix(y > 0.02 ? b.wing : b.under, b.back, 0.4), y > 0.02 ? b.under : [0, 0, 0], 0.1 * clamp((v - 0.7) * 4) + 0.08 * hash(i, row)), bone, 3);
  }
}

/** A bird one unit long, bill along +x. q: 0 is the finest seen in a flock, and -1 has every feather, for one passing close by. Bones: body, inner and outer left wing, inner and outer right wing, head, tail. */
export function buildBird(kind, q) {
  const close = q < 0; q = Math.max(0, q);
  const b = BIRDS[kind], m = new Mesh(), cell = close ? 0.014 : [0.022, 0.045, 0.08][q], hawk = kind === 2, goose = kind === GOOSE, least = cell * 0.7;
  const cones = [
    { bone: 0, a: [-0.24, 0.0, 0], b: [-0.02, -0.015, 0], ra: Math.max(0.03, least), rb: 0.088, melt: 0.08 },
    { bone: 0, a: [-0.02, -0.015, 0], b: [0.16, 0.01, 0], ra: 0.09, rb: 0.075, melt: 0.08 },
    ...(goose ? [
      { bone: 5, a: [0.14, 0.015, 0], b: [0.33, 0.035, 0], ra: Math.max(0.058, least), rb: Math.max(0.03, least), melt: 0.06 },
      { bone: 5, a: [0.33, 0.035, 0], b: [0.41, 0.045, 0], ra: Math.max(0.03, least), rb: Math.max(0.034, least), melt: 0.03 },
    ] : [{ bone: 5, a: [0.16, 0.015, 0], b: [0.29, 0.045, 0], ra: Math.max(0.05, least), rb: Math.max(hawk ? 0.054 : 0.05, least), melt: 0.06 }]),
  ];
  // Body feathers lap like tiles, each with a pale edge.
  const tiled = (p) => { const row = Math.floor(p[0] * 34), x = p[0] * 34 - row, k = Math.atan2(p[2], p[1]) * 5 + 0.5 * (row % 2), w = k - Math.floor(k) - 0.5; return close ? 0.8 + 0.32 * clamp(1 - Math.abs(x - 1.6 * w * w * 1.4) * 4) + 0.1 * hash(row, Math.floor(k)) : 1; };
  const coat = (p) => {
    let c = mix(b.under, b.back, clamp((p[1] + 0.015) * 24));
    if (goose) { c = mix(c, [0.62, 0.6, 0.56], clamp((-0.19 - p[0]) * 30)); c = mix(c, b.neck, clamp((p[0] - 0.17) * 40)); if (p[0] > 0.3) c = mix(c, [0.72, 0.7, 0.66], clamp((0.028 - Math.hypot(p[0] - 0.375, p[1] - 0.025)) * 120)); }
    return c.map((v) => v * (goose && p[0] > 0.18 ? 1 : tiled(p)));
  };
  const skin = skinCones(cones, cell), limb = () => -1;
  const ready = skin.points.map((p, i) => { const [a, c, share] = weigh(cones, limb, p, 0.06); return [p, skin.normals[i], p[0] * 0.5, 0.2 + p[1], coat(p), SCALES, code(a, c, share), 0.85 + 0.15 * clamp(p[1] * 9 + 0.6)]; });
  for (const i of skin.triangles) m.push(...ready[i]);
  let first = m.v.length;
  if (goose) m.tube([{ p: [0.42, 0.045, 0], r: 0.022 }, { p: [0.47, 0.034, 0], r: 0.013 }, { p: [0.5, 0.028, 0], r: 0.006 }], q === 0 ? 8 : 3, b.bill, SCALES, () => code(5));
  else m.tube([{ p: [0.32, 0.045, 0], r: 0.02 }, { p: [0.4, 0.036, 0], r: hawk ? 0.014 : 0.01 }, { p: [hawk ? 0.42 : 0.47, hawk ? 0.01 : 0.03, 0], r: 0.002 }], q === 0 ? 6 : 3, b.bill, SCALES, () => code(5));
  if (q === 0) for (const s of [-1, 1]) ball(m, goose ? [0.405, 0.055, s * 0.029] : [0.315, 0.06, s * 0.04], [0.011, 0.011, 0.008], [0.01, 0.008, 0.006], SCALES, code(5), 4, 6, 2);
  // The tail, a fan of feathers.
  const fan = hawk ? 0.17 : kind === 0 ? 0.11 : 0.1, dark = b.tip;
  if (close) {
    for (let i = 0; i < 12; i++) { const t = (i - 5.5) / 5.5, a = t * Math.atan2(fan, 0.27); feather(m, [-0.17, 0.008 - 0.003 * Math.abs(i - 5.5), t * 0.03], [-Math.cos(a), 0, Math.sin(a)], [Math.sin(a), 0, Math.cos(a)], [0, 1, 0], 0.31 - 0.02 * t * t, 0.05, 0.5, (u, side) => mix(side < 0 ? b.back : b.under, dark, goose ? 0.85 : clamp((u - 0.6) * 3) * 0.8), code(6), 5); }
    // The feet are drawn up under the tail.
    for (const s of [-1, 1]) m.tube([{ p: [-0.1, -0.06, s * 0.035], r: 0.011 }, { p: [-0.2, -0.045, s * 0.03], r: 0.008 }, { p: [-0.29, -0.03, s * 0.026], r: 0.012 }, { p: [-0.33, -0.026, s * 0.024], r: 0.003 }], 6, b.bill, SCALES, () => code(0));
  } else sheet(m, q === 0 ? 8 : 4, 2, (u, v) => { const w = (u - 0.5) * 2, r = 0.29 + 0.012 * Math.cos(u * 8 * Math.PI) - 0.02 * w * w; return [-0.2 - r * v, 0.005 - 0.01 * Math.abs(w) * v, w * (0.035 + fan * v)]; }, (u, v, side) => mix(side < 0 ? b.back : b.under, dark, clamp((v - 0.7) * 3) * 0.7), () => code(6));
  for (const s of [-1, 1]) {
    const inner = s < 0 ? 1 : 3, wrist = 0.42, root = 0.05;
    // Leading and trailing edges, from the shoulder to the tip.
    const z = (u) => s * (root + (b.span - root) * u), lead = (u) => (u < wrist ? 0.13 + 0.07 * (u / wrist) : 0.2 - 0.24 * ((u - wrist) / (1 - wrist)) ** 1.6), wide = (u) => b.chord * (u < wrist ? 1 : 1 - (b.fingers ? 0.35 : 0.86) * ((u - wrist) / (1 - wrist)) ** (b.fingers ? 2 : 1.3));
    const hinge = (u) => { const t = (u - wrist) * 6; return t <= -0.5 ? (u < 0.08 ? code(inner, 0, 0.5 * (1 - u / 0.08)) : code(inner)) : t >= 0.5 ? code(inner + 1) : t < 0 ? code(inner, inner + 1, 0.5 + t) : code(inner + 1, inner, 0.5 - t); };
    const end = b.fingers && q < 2 ? 0.78 : 1, colour = (u, v, side) => mix(side * s < 0 ? b.wing : mix(b.wing, b.under, 0.75), dark, clamp((u * end - 0.72) * 5) * 0.9 + 0.35 * clamp((v - 0.6) * 4) * (1 - clamp((u - 0.7) * 5)));
    if (close) {
      // The arm itself, a thin blade under the coverts.
      sheet(m, 18, 3, (u, v) => { const e = u * (wrist + 0.45 * (1 - wrist)); return [lead(e) - 0.3 * b.chord * v * (1 - 0.6 * clamp(e - wrist)), 0.02 + 0.02 * Math.sin(Math.PI * v), z(e)]; }, (u, v, side) => mix(side * s < 0 ? b.wing : b.under, b.back, 0.3), (u) => hinge(u * (wrist + 0.45 * (1 - wrist))), 0.03);
      plumage(m, b, s, inner, z, lead, wide, wrist);
      continue;
    }
    sheet(m, [18, 8, 4][q], [5, 3, 1][q], (u, v) => { const e = u * end, notch = q === 0 ? 0.014 * Math.abs(Math.sin(e * 34)) * v * v : 0; return [lead(e) - (wide(e) - notch) * v, 0.02 + 0.035 * b.chord * 4 * v * (1 - v) * (1 - e * 0.5) + 0.01 * e, z(e)]; }, colour, (u) => hinge(u * end), 0.012);
    if (end < 1) for (let f = 0; f < b.fingers; f++) {
      const t = f / (b.fingers - 1), from = lead(end) - wide(end) * t * 0.92 - 0.012, splay = 0.12 - 0.42 * t, long = (b.span - Math.abs(z(end))) * (1.05 - 0.45 * (t - 0.25) ** 2), half = (wide(end) / b.fingers) * 0.62;
      sheet(m, q === 0 ? 3 : 1, 1, (u, v) => { const w = half * (1 - 0.45 * u * u), x = from + Math.sin(splay) * long * u; return [x + w * (0.5 - v) * 2, 0.03 + 0.05 * u * u, z(end) + s * (Math.cos(splay) * long * u - 0.02)]; }, () => dark, () => code(inner + 1), 0.004);
    }
  }
  return m.done();
}

/** A fish one unit long, nose along +x. Bones run from head to tail. */
export function buildFish(kind, q) {
  const f = FISH[kind], m = new Mesh(), d = f.deep, flat = 0.42, cell = [0.03, 0.06, 0.1][q];
  const cones = [
    { bone: 0, a: [0.4, -0.01, 0], b: [0.18, 0, 0], ra: d * 0.32, rb: d * 0.88, flat, melt: 0.1 },
    { bone: 1, a: [0.18, 0, 0], b: [-0.05, 0, 0], ra: d * 0.9, rb: d * 0.86, flat, melt: 0.1 },
    { bone: 2, a: [-0.05, 0, 0], b: [-0.3, 0.005, 0], ra: d * 0.8, rb: Math.max(d * 0.26, 0.03), flat, melt: 0.1 },
  ];
  const skin = skinCones(cones, cell);
  const colour = (p) => { let c = mix(f.side, f.back, clamp((p[1] / d + 0.1) * 1.8)); if (f.bars) c = mix(c, f.bars, clamp((Math.sin(p[0] * 21 + 1) - 0.35) * 4)); return c; };
  // Each point follows the two bones it lies between.
  const follow = (x) => { const t = Math.max(0, Math.min(2.999, (0.29 - x) / 0.2)), i = Math.floor(t), w = t - i; return w < 0.5 ? code(i, i + 1, w) : code(i + 1, i, 1 - w); };
  const ready = skin.points.map((p, i) => [p, skin.normals[i], p[0], p[1], colour(p), SCALES, follow(p[0]), 1]);
  for (const i of skin.triangles) m.push(...ready[i]);
  const fin = (nu, nv, at) => sheet(m, q === 0 ? nu : 1, q === 0 ? nv : 1, (u, v) => [...at(u, v), 0], (u, v) => mix(f.fin, f.back, 0.4 * (1 - v)), (u, v) => follow(at(u, v)[0]), 0.004);
  fin(4, 6, (u, v) => { const w = (v - 0.5) * 2; return [-0.28 - 0.24 * u * (0.45 + 0.55 * Math.abs(w)), w * (0.035 + (0.1 + d * 0.5) * u)]; });
  fin(5, 2, (u, v) => [0.16 - 0.38 * u - 0.06 * v, d * 0.8 * (1 - 0.35 * u) + 0.1 * v * (1 - 0.6 * u) - 0.03]);
  fin(3, 2, (u, v) => [-0.06 - 0.18 * u - 0.05 * v, -d * 0.76 * (1 - 0.4 * u) - 0.09 * v * (1 - 0.6 * u) + 0.03]);
  let eye = 0;
  while (eye < 0.1 && skin.distance(0.35, d * 0.16, eye) < -0.002) eye += 0.002;
  if (q === 0) for (const s of [-1, 1]) {
    ball(m, [0.35, d * 0.16, s * eye], [0.02, 0.02, 0.009], [0.01, 0.01, 0.012], SCALES, code(0), 4, 6, 2);
    sheet(m, 2, 2, (u, v) => [0.2 - 0.12 * u - 0.02 * v, -0.02 - 0.05 * v - 0.03 * u, s * (d * flat * 0.86 + 0.07 * u)], () => f.fin, () => code(0, 1, 0.4), 0.003);
  }
  return m.done();
}

/** Writes one bone: a turn m (9 numbers, by rows) about the rest point r, carried to p, scaled and set at the place at. long and wide shrink it along z and x. */
function lay(out, o, m, r, p, size, at, long = 1, wide = 1) {
  for (let i = 0; i < 3; i++) {
    const a = m[i * 3] * wide, b = m[i * 3 + 1], c = m[i * 3 + 2] * long;
    out[o + i * 4] = a * size; out[o + i * 4 + 1] = b * size; out[o + i * 4 + 2] = c * size;
    out[o + i * 4 + 3] = at[i] + size * (p[i] - (a * r[0] + b * r[1] + c * r[2]));
  }
}
const times = (m, n) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = m[r * 3] * n[c] + m[r * 3 + 1] * n[c + 3] + m[r * 3 + 2] * n[c + 6]; return o; };
const apply = (m, v) => [0, 1, 2].map((r) => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2]);
const aboutX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const aboutY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 1, 0, s, 0, c]; };
const aboutZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };

/** Poses a bird. m: a member of a flock (see sim/flock.js). */
export function poseBird(kind, m, time, out, o) {
  const b = BIRDS[kind], flat = Math.hypot(m.vx, m.vz), pitch = m.sit ? 0.32 - 1.1 * m.peck : Math.atan2(m.vy, flat || 1) * 0.7 + 0.06;
  const body = times(aboutY(m.turn), times(aboutZ(pitch), aboutX(m.bank))), size = b.size, at = [m.x, m.y + (m.sit ? 0.13 * size : 0), m.z], half = [0, 0, 0];
  lay(out, o, body, half, half, size, at);
  // The down stroke is the stronger and slower half. Going up, the wrist folds and the hand trails.
  const w = 2 * Math.PI * (time * b.flap * (0.94 + 0.12 * m.own) + m.beat), swing = (0.16 + 0.62 * m.power) * Math.min(1, m.power * 5) * (1 - m.fold);
  const lift = 0.12 * (1 - m.power) + swing * Math.sin(w + 0.35 * Math.sin(w)), hand = swing * 1.05 * Math.sin(w - 1.1) - 0.05 - swing * 0.25, sweep = 0.1 * (1 - m.power) + swing * 0.55 * Math.max(0, Math.cos(w));
  for (const s of [-1, 1]) {
    const k = o + (s < 0 ? 1 : 3) * 12, root = [0.1, 0.02, s * 0.05], wrist = [0.18, 0.03, s * (0.05 + (b.span - 0.05) * 0.42)], f = m.fold;
    const arm = times(body, times(aboutX(-s * (lift - f * 0.75)), aboutY(s * (sweep * 0.5 + f * 1.4)))), shut = 1 - 0.45 * f, from = apply(body, root);
    lay(out, k, arm, root, from, size, at, shut, 1 - 0.5 * f);
    const to = apply(arm, [(wrist[0] - root[0]) * (1 - 0.5 * f), wrist[1] - root[1], (wrist[2] - root[2]) * shut]).map((v, i) => v + from[i]);
    lay(out, k + 12, times(arm, times(aboutX(-s * hand), aboutY(s * (sweep + 0.12 * f)))), wrist, to, size, at, 1 - 0.55 * f, 1 - 0.6 * f);
  }
  // The head stays level and steady while the body rolls.
  const neck = [0.17, 0.02, 0], tail = [-0.2, 0, 0];
  lay(out, o + 60, times(aboutY(m.turn + (m.sit ? 0.5 * Math.sin(time * 0.9 + m.own * 30) * (1 - m.peck) : 0)), times(aboutZ(pitch * 0.35 - (m.sit ? 0.7 * m.peck : 0)), aboutX(m.bank * 0.25))), neck, apply(body, neck), size, at);
  lay(out, o + 72, times(body, times(aboutX(m.bank * -0.5), aboutZ(-0.08 - 0.12 * m.power * Math.sin(w - 0.6)))), tail, apply(body, tail), size, at, m.sit ? 0.45 : 1);
}

/** Poses a fish: a wave runs down the body, growing toward the tail. */
export function poseFish(kind, m, time, size, out, o) {
  const f = FISH[kind], v = Math.hypot(m.vx, m.vy, m.vz) || 0.01, pitch = Math.atan2(m.vy, Math.hypot(m.vx, m.vz) || 0.01) * 0.8;
  // The tail beats about once for every 0.7 of a body length travelled (Bainbridge 1958).
  const w = 2 * Math.PI * (m.beat + (time * f.speed * (0.9 + 0.2 * m.own)) / (0.7 * f.size)), push = Math.min(1.5, 0.5 + 0.5 * (v / f.speed));
  let turn = times(aboutY(m.turn + 0.06 * push * Math.sin(w + 0.4)), times(aboutZ(pitch), aboutX(m.bank * 0.4)));
  const at = [m.x, m.y, m.z], joints = [0.19, -0.01, -0.21], home = [0, 0, 0];
  let rest = home, place = home;
  lay(out, o, turn, rest, place, size, at);
  for (let i = 1; i < FISH_BONES; i++) {
    const joint = [joints[i - 1], 0, 0], p = apply(turn, joint.map((x, k) => x - rest[k])).map((x, k) => x + place[k]);
    turn = times(turn, aboutY([0.1, 0.2, 0.42][i - 1] * push * Math.sin(w - i * 0.95) - m.bank * 0.12)); rest = joint; place = p;
    lay(out, o + i * 12, turn, rest, place, size, at);
  }
}

/**
 * The flocks and schools round the eye. offset: bytes into the bone buffer that belong to them.
 * region: from loadRegion.
 */
export function createFlocks(device, region, boneBuffer, offset) {
  const upload = (data) => uploadMesh(device, data);
  const models = new Map(), model = (fish, kind, q) => { const key = (fish ? 100 : 0) + kind * 4 + q + 1; if (!models.has(key)) models.set(key, upload(fish ? buildFish(kind, q) : buildBird(kind, q))); return models.get(key); };
  const instances = device.createBuffer({ size: MOST * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }), bones = new Float32Array(FLOCK_BYTES / 4), flocks = new Map();
  const bed = region.heightAt, top = region.waterAt, inside = (x, z) => Math.abs(x) < region.size / 2 - 3 && Math.abs(z) < region.size / 2 - 3;
  const sea = region.info.setting?.seabed ?? 0;
  const all = { instances, drawn: 0, flocks };

  function birds(a, b, cell) {
    if (hash(a * 5 + 1, b * 3 + 77) > 0.55) return null;
    const x = (a + 0.2 + 0.6 * hash(a, b + 5)) * cell, z = (b + 0.2 + 0.6 * hash(a + 5, b)) * cell;
    if (!inside(x, z)) return null;
    const shore = top(x, z) > bed(x, z) || region.cover[region.cellAt(x, z)] === 1, r = hash(a + 9, b - 9), kind = shore ? 0 : r < 0.36 ? 1 : r < 0.6 ? 2 : 3, B = BIRDS[kind], seed = Math.floor(hash(a, b) * 1e6);
    const floor = (px, pz) => Math.max(bed(px, pz), top(px, pz)), count = [6 + 10 * hash(seed, 3), 5 + 9 * hash(seed, 3), 1 + 2 * hash(seed, 3), 40 + 70 * hash(seed, 3)][kind], y = floor(x, z) + [22, 20, 70, 24][kind] * (0.8 + 0.5 * hash(seed, 5));
    return Object.assign(createFlock({ seed, count: Math.floor(count), centre: [x, y, z], roam: [42, 40, 75, 48][kind], speed: B.speed, room: B.room, low: (px, pz) => floor(px, pz) + 9, high: () => y + 45, lands: kind !== 2 && !(top(x, z) > bed(x, z)), ground: (px, pz) => (inside(px, pz) && top(px, pz) < bed(px, pz) + 0.03 ? bed(px, pz) : null) }), { kind, fish: false });
  }
  function fish(a, b, cell) {
    const reef = sea === 3;
    if (hash(a * 31 + 7, b * 17 + 3) > (reef ? 0.95 : 0.7)) return null;
    const x = (a + 0.5) * cell, z = (b + 0.5) * cell, floor = bed(x, z), roof = top(x, z);
    if (!inside(x, z) || roof - floor < 2.5) return null;
    const kind = [0, 1, 2, 3, 4, 3, 3][Math.floor(hash(a - 11, b + 13) * (reef ? 7 : 3))], seed = Math.floor(hash(a, b) * 1e6), y = floor + (kind >= 3 ? Math.min(2.4, (roof - floor) * 0.5) : 1.2 + (roof - floor - 2.2) * hash(a + 3, b - 5) * 0.8);
    return Object.assign(createFlock({ seed, count: 18 + Math.floor(hash(a + 21, b) * [60, 24, 24, 110, 14][kind]), centre: [x, y, z], roam: 4 + 7 * hash(a, b + 41), speed: FISH[kind].speed, room: FISH[kind].size * 1.7, low: (px, pz) => bed(px, pz) + 0.7, high: (px, pz) => top(px, pz) - 0.7, climb: 0.5 }), { kind, fish: true });
  }

  /** Broad-winged birds that find a carcass, circle over it and come down once the hunters have left. */
  function scavengers(c) {
    const seed = Math.floor(hash(c.id, 7) * 1e6), y = bed(c.x, c.z), free = (px, pz) => inside(px, pz) && top(px, pz) < bed(px, pz) + 0.03;
    const f = createFlock({ seed, count: 5 + Math.floor(6 * hash(seed, 3)), centre: [c.x, y + 26, c.z], roam: 24, speed: BIRDS[2].speed, room: 1.7, low: (px, pz) => bed(px, pz) + 7, high: () => y + 60, lands: true, ground: (px, pz) => (free(px, pz) ? bed(px, pz) : null) });
    return Object.assign(f, { kind: 2, fish: false, feeders: () => (c.eaters ? [[c.x, c.y, c.z, 7]] : []) });
  }

  /**
   * A skein of geese in a V, or other birds flying straight through. at: where the leader is at the time start.
   * heading: radians, 0 is east and a quarter turn is south. All of it follows from the time, so a film can step to any frame.
   */
  function skein({ at, heading, start = 0, count = 11, kind = GOOSE, speed = BIRDS[kind].speed, climb = 0, seed = 1 }) {
    const cx = Math.cos(heading), cz = Math.sin(heading), B = BIRDS[kind], members = [];
    for (let i = 0; i < count; i++) members.push({ own: hash(seed + i, 5), beat: 0.13 * i + 0.1 * hash(seed, i), turn: heading, fold: 0, peck: 0, sit: false, power: 0.8, bank: 0, x: 0, y: 0, z: 0, vx: cx * speed, vy: climb, vz: cz * speed });
    const step = (dt, time) => members.forEach((m, i) => {
      const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1, w = time * 0.5 + m.own * 40, reach = B.span * B.size * 1.75;
      const along = speed * (time - start) - rank * B.size * 1.9 + 0.35 * Math.sin(w * 0.7), across = side * rank * reach + 0.25 * Math.sin(w + 2);
      m.x = at[0] + cx * along - cz * across; m.z = at[2] + cz * along + cx * across; m.y = at[1] + climb * (time - start) + 0.2 * Math.sin(w * 1.3 + 1) + 0.12 * rank;
      m.bank = 0.07 * Math.cos(w + 2); m.power = 0.72 + 0.18 * Math.sin(w * 0.4);
    });
    return { kind, fish: false, members, step, passing: true, over: (time) => Math.abs(time - start) * speed > 1100 };
  }
  /** Sends a skein through. See skein() for the options. */
  all.pass = (o) => { const key = `p${(passes += 1)}`; flocks.set(key, skein(o)); return key; };
  let passes = 0, slot = null;
  // Every few minutes geese cross overhead, higher than anything they could meet on the way.
  function crossing(eye, time) {
    const k = Math.floor(time / 170);
    if (k === slot || region.info.setting?.tempC < -12) return;
    slot = k;
    if (hash(k + 3, 91) > 0.6) return;
    const heading = hash(k, 17) * Math.PI * 2, x = eye[0] + (hash(k, 19) - 0.5) * 90, z = eye[2] + (hash(k, 23) - 0.5) * 90;
    let high = eye[1];
    for (let d = -900; d <= 900; d += 45) { const px = x + Math.cos(heading) * d, pz = z + Math.sin(heading) * d; if (inside(px, pz)) high = Math.max(high, bed(px, pz), top(px, pz)); }
    all.pass({ at: [x, high + 28 + 30 * hash(k, 29), z], heading, start: k * 170 + 60, count: 7 + Math.floor(12 * hash(k, 31)), seed: k });
  }

  /** Moves the flocks on and returns what to draw. day: whether birds are up. still: lay them out for a picture. */
  all.draw = (eye, dt, time, { day = true, air = true, still = false, carcasses = [], hunters = [] } = {}) => {
    const want = [];
    const survey = (cell, reach, make, tag) => { const gx = Math.floor(eye[0] / cell), gz = Math.floor(eye[2] / cell); for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) { const key = `${tag}${gx + i},${gz + j}`; want.push(key); if (!flocks.has(key)) { const f = make(gx + i, gz + j, cell); if (f) for (let k = 0; k < 40; k++) f.step(0.12, time - (40 - k) * 0.12); flocks.set(key, f); } } };
    if (air) survey(190, 2, birds, 'b');
    if (sea >= 2 && sea <= 5) survey(sea === 3 ? 22 : 40, 2, fish, 'f');
    if (air) for (const c of carcasses) if (c.age > 6) { const key = `c${c.id}`; want.push(key); if (!flocks.has(key)) flocks.set(key, scavengers(c)); }
    if (air && day) crossing(eye, time);
    const kept = new Set(want);
    for (const [key, f] of flocks) if (f?.passing ? f.over(time) : !kept.has(key)) flocks.delete(key);
    const under = eye[1] < top(eye[0], eye[2]), low = eye[1] - bed(eye[0], eye[2]) < 8, lists = new Map();
    let nb = 0, nf = 0;
    for (const f of flocks.values()) {
      if (!f || (!f.fish && !day)) continue;
      if (f.passing) f.step(dt, time);
      else if (dt > 0) f.step(Math.min(dt, 0.1), time, [...(still || !low || f.fish !== under ? [] : [[...eye, f.fish ? 2.2 : 15]]), ...(f.feeders?.() ?? []), ...(f.fish ? hunters : [])]);
      for (const m of f.members) {
        const d = Math.hypot(m.x - eye[0], m.y - eye[1], m.z - eye[2]);
        if (d > (f.fish ? 90 : f.kind === 3 ? 420 : 900) || (f.fish ? nf >= MOST_FISH : nb >= MOST_BIRDS)) continue;
        const first = f.fish ? MOST_BIRDS * BIRD_BONES + nf++ * FISH_BONES : nb++ * BIRD_BONES, size = f.fish ? FISH[f.kind].size * (0.8 + 0.4 * m.own) : BIRDS[f.kind].size;
        if (f.fish) poseFish(f.kind, m, time, size, bones, first * 12); else poseBird(f.kind, m, time, bones, first * 12);
        const near = d / size, item = model(f.fish, f.kind, !f.fish && near < 26 ? -1 : near < 22 ? 0 : near < 90 ? 1 : 2);
        let l = lists.get(item); if (!l) lists.set(item, l = []);
        l.push(m.x, m.y, m.z, size, m.turn, offset / 48 + first, m.own, 0);
      }
    }
    all.drawn = nb + nf;
    if (!all.drawn) return [];
    const data = new Float32Array(all.drawn * 8), draws = []; let at = 0;
    for (const [item, l] of lists) { data.set(l, at); draws.push({ model: item, first: at / 8, count: l.length / 8 }); at += l.length; }
    device.queue.writeBuffer(instances, 0, data);
    if (nb) device.queue.writeBuffer(boneBuffer, offset, bones, 0, nb * BIRD_BONES * 12);
    if (nf) device.queue.writeBuffer(boneBuffer, offset + MOST_BIRDS * BIRD_BONES * 48, bones, MOST_BIRDS * BIRD_BONES * 12, nf * FISH_BONES * 12);
    return draws;
  };
  return all;
}

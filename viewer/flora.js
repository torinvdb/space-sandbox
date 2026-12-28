import { fern, ivy, moss } from './undergrowth.js';
import { footRest } from './beetle.js';
import { fallenLog, mushrooms, sapling, stump } from './decay.js';
import { reefFish, floorDweller, gardenEels, octopus, ray, shark, turtle } from './sealife.js';

// Plant and rock models, grown by code.
//
// Every plant is a set of tapered tubes (trunk, branches, stems) and leaves.
// Close up, leaves are real blades: folded along the midrib, curling toward the
// tip, set in pairs or spirals along short shoots, each its own size, tilt and
// shade. Conifers carry flat sprays of needles; palms and ferns carry fronds.
// Further off, leaves become cards that show a tile of a drawn leaf sheet, and
// far away, solid leaf masses. Each kind has three levels of detail, and a few
// variants so no two neighbours match.
//
// Branching follows the usual rules of thumb for trees: children leave the
// parent at a fixed angle, turn about it by the golden angle, shorten by a
// ratio, and bend toward or away from the sky. See REFERENCES.md.
//
// A vertex is 14 numbers: position 3, normal 3, sheet coordinate 2, colour 3,
// then tile, sway, shade. A tile of 0 or more picks a leaf picture; below zero
// it names a surface or a way of moving, which the shaders read:
//   -1 bark, -2 thin blade lit from both sides, -3 rock, -4 birch, -5 palm
//   trunk, -6 cactus, -7 coral, -9 vent smoke, -10 glowing, -15 a solid mass of
//   leaves (the shader draws the single leaves on it), -20 to -23 leaves built as
//   geometry whose outline the shader cuts (broad, needle spray, narrow, frond),
//   -8 swims, -11 flies (birds), -12 walks, -13 drifts (jellyfish), -14 flutters
//   (insects); -16, -17 and -18 drift, swim and flutter while glowing.
//   -24 palm frond, -25 close beetle with planted feet, -26 the hide of an animal that
//   moves on bones, -27 brain coral, -28 sponge and soft skin, -29 a dead trunk with its
//   bark on, -30 rotting wood, -31 the flesh of a mushroom, -34 the top of a table coral.
// Sway is how far wind bends a vertex. Sea life moves with the swell instead:
// its sway is 2 plus the swell's reach. On animals sway marks the limbs
// (wings, legs, flippers, tentacles) that move.

export const VERTEX_FLOATS = 14;
export const KINDS = [
  'broadleaf tree', 'conifer', 'tropical tree', 'palm', 'flat-top tree', 'birch', 'dead tree',
  'shrub', 'dry shrub', 'cactus', 'fern', 'boulder', 'reeds', 'heath', 'tussock', 'grass', 'far grass', 'flowers',
  'kelp', 'coral', 'seagrass', 'sea fan', 'fish',
  // Not stored in a patch: the viewer places these around the eye.
  'table coral', 'plate coral', 'pillar coral', 'soft coral', 'sponge', 'anemone', 'tube worms', 'vent chimney', 'vent smoke',
  'jellyfish', 'crab', 'reef fish', 'turtle', 'bird', 'butterfly', 'dragonfly', 'beetle', 'deep fish', 'sea star', 'firefly',
  'pebble', 'twig', 'leaf litter', 'herb', 'seeding grass',
  'fallen log', 'stump', 'mushroom', 'sapling', 'ray', 'shark', 'octopus', 'floor dweller', 'garden eels',
  'moss', 'ivy',
];
export const VARIANTS = 3;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const perp = (d) => norm(Math.abs(d[1]) < 0.9 ? cross(d, [0, 1, 0]) : cross(d, [1, 0, 0]));
function turn(v, axis, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)));
}

// The viewer refreshes instance buckets only after a short walk. Keep both
// models available across that margin. The shader uses the current eye each frame.
export const TREE_FADE = [25, 32];
/** Where a tree goes from every leaf to half of them, each larger. */
export const LEAF_FADE = [14, 18];
export const PICK_STEP = 2.5;
const nearTree = [0], thinning = [0, 3], thinTree = [3], bothTrees = [3, 1], cardTree = [1], distantTree = [2];
export function treeLevels(distance, step = PICK_STEP) {
  if (distance >= 300) return distantTree;
  if (distance <= LEAF_FADE[0] - step) return nearTree;
  if (distance < LEAF_FADE[1] + step) return thinning;
  if (distance <= TREE_FADE[0] - step) return thinTree;
  if (distance >= TREE_FADE[1] + step) return cardTree;
  return bothTrees;
}

// A few metres off, corals, anemones and kelp keep every part where it is and give up half the points
// round and along it. The change is too small to see happen.
let sparing = 1;
const fewer = (count, least) => (sparing === 1 ? count : Math.min(count, Math.max(least, Math.round(count * sparing))));
/** Kinds with such a model, at level 3. */
export const SPARED = new Set([18, 19, 21, 23, 24, 26, 28]);

const TILE_COLS = 4, TILE_ROWS = 2;

export class Mesh {
  constructor() { this.v = []; }
  push(p, n, u, v, col, tile, sway, shade) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v, col[0], col[1], col[2], tile, sway, shade); }
  /** A tapered tube through a list of {p, r}. */
  tube(path, sides, col, tile, swayOf, shade = 1, colOf = null) {
    sides = fewer(sides, 3);
    const rings = [];
    let run = 0;
    let side = perp(norm(sub(path[1].p, path[0].p)));
    for (let i = 0; i < path.length; i++) {
      const d = norm(sub(path[Math.min(i + 1, path.length - 1)].p, path[Math.max(i - 1, 0)].p));
      side = norm(sub(side, mul(d, dot(side, d))));
      const other = cross(d, side);
      if (i) run += Math.hypot(...sub(path[i].p, path[i - 1].p));
      const ring = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const n = add(mul(side, Math.cos(a)), mul(other, Math.sin(a)));
        ring.push({ p: add(path[i].p, mul(n, path[i].r)), n, u: (k / sides) * 2, v: tile === -2 ? 1.5 : tile === -1 || tile <= -29 ? run : i * 0.7, t: i / (path.length - 1) });
      }
      rings.push(ring);
    }
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < sides; k++) {
      const a = rings[i][k], b = rings[i][k + 1], c = rings[i + 1][k], d = rings[i + 1][k + 1];
      for (const q of [a, b, c, b, d, c]) this.push(q.p, q.n, q.u, q.v, colOf ? colOf(q.p, q.t) : col, tile, swayOf(q.p), typeof shade === 'function' ? shade(q.p) : shade);
    }
  }
  /** A leaf card standing on its base point. across and along are half width and full length vectors. */
  card(base, across, along, tile, col, sway, shade, heart, puff = 0.75) {
    const flat = norm(cross(across, along));
    const u0 = (tile % TILE_COLS) / TILE_COLS, v0 = Math.floor(tile / TILE_COLS) / TILE_ROWS;
    const du = 1 / TILE_COLS, dv = 1 / TILE_ROWS, inset = 0.004;
    const corners = [
      [sub(base, across), u0 + inset, v0 + dv - inset, 0], [add(base, across), u0 + du - inset, v0 + dv - inset, 0],
      [add(sub(base, across), along), u0 + inset, v0 + inset, 1], [add(add(base, across), along), u0 + du - inset, v0 + inset, 1],
    ];
    for (const i of [0, 1, 2, 1, 3, 2]) {
      const [p, u, v, tip] = corners[i];
      // Normals lean away from the heart of the crown, so the whole crown shades like one soft body.
      const out = heart ? norm(sub(p, heart)) : [0, 1, 0];
      const n = norm(add(mul(flat, 1 - puff), mul(out, puff)));
      this.push(p, n, u, v, col, tile, sway * (0.6 + 0.4 * tip), shade);
    }
  }
  done() { return new Float32Array(this.v); }
}

/**
 * A cluster of leaves with a body: a lumpy closed shell about c, longest along
 * axis, with leaf cards set on its surface pointing outward. Shading darkens
 * toward the crown's heart and underneath, as light reaching a real crown does.
 */
function leafMass(m, r, c, axis, rad, cfg, heart, height, q, sway) {
  const along = norm(axis), side = perp(along), up = cross(along, side);
  const rings = q === 0 ? 4 : 3, sides = q === 0 ? 7 : q === 1 ? 5 : 4;
  const stretch = cfg.massStretch ?? 1;
  const phase = [r() * 6.28, r() * 6.28, r() * 6.28];
  const lump = (d) => 1 + 0.22 * Math.sin(d[0] * 3.1 + phase[0]) * Math.sin(d[1] * 2.7 + phase[1]) + 0.14 * Math.sin(d[2] * 4.3 + d[0] * 2.1 + phase[2]);
  const crown = height * cfg.crown;
  const tint = 0.85 + 0.3 * r();
  const at = (i, k) => {
    const th = (i / rings) * Math.PI, ph = (k / sides) * Math.PI * 2;
    const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    const f = lump(d);
    const core = rad * 0.62;
    const p = add(c, add(add(mul(along, d[1] * core * stretch * f), mul(side, d[0] * core * f)), mul(up, d[2] * core * f)));
    const out = norm(add(add(mul(along, d[1] / stretch), mul(side, d[0])), mul(up, d[2])));
    // Normals lean away from the heart of the whole crown too, so it shades as one body.
    const n = norm(add(mul(out, 0.6), mul(norm(sub(p, heart)), 0.4)));
    const depth = Math.min(1, Math.hypot(...sub(p, heart)) / crown);
    const below = Math.max(0, -out[1]);
    return { p, n, shade: (0.25 + 0.55 * depth) * (1 - 0.35 * below) };
  };
  // The core is the shaded inside of the cluster, seen through the gaps between leaves.
  const col = mul(cfg.leaf, tint);
  for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) {
    const a = at(i, k), b = at(i, k + 1), d = at(i + 1, k), e = at(i + 1, k + 1);
    for (const v of [a, d, b, b, d, e]) m.push(v.p, v.n, 0, 0, col, -15, sway, v.shade);
  }
  // Leaf cards round the shell.
  const cards = q === 0 ? (cfg.massCards ?? 8) : q === 1 ? 6 : 0;
  for (let j = 0; j < cards; j++) {
    const th = Math.acos(1 - 2 * r()), ph = r() * 6.28;
    const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    const dir = norm(add(add(mul(along, d[1]), mul(side, d[0])), mul(up, d[2])));
    const base = add(c, mul(dir, rad * 0.3));
    const out = norm(add(dir, [(r() - 0.5) * 0.6, cfg.leafLift * 0.5, (r() - 0.5) * 0.6]));
    const size = rad * (1.0 + 0.5 * r());
    const across = mul(turn(perp(out), out, r() * 6.28), size * 0.5 * (cfg.leafWide ?? 1));
    const depth = Math.min(1, Math.hypot(...sub(base, heart)) / crown);
    m.card(base, across, mul(out, size), cfg.leafTile, mul(cfg.leaf, tint * (0.85 + 0.3 * r())), sway, 0.45 + 0.55 * depth, c, 0.85);
  }
}

/**
 * One leaf blade from base along dir, upper side toward face. It is folded up
 * along the midrib and curls away from face toward the tip. The sheet
 * coordinates run -1 to 1 across and 0 to 1 along; the shader cuts the outline.
 */
export function leafBlade(m, base, dir, face, len, wide, tile, col, sway, shade, segs = 2, fold = 0.3, curl = 0.25) {
  face = norm(sub(face, mul(dir, dot(face, dir))));
  // The shader hinges each leaf at its stalk, so it needs the leaf's length: whole twos in the shade, 5 mm each.
  if ((tile <= -20 && tile >= -24) || tile === -33) shade = Math.min(1, shade) + 2 * Math.max(1, Math.round(len * 200));
  const side = cross(dir, face);
  const half = wide * len * 0.5;
  const rows = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const mid = add(base, add(mul(dir, len * t), mul(face, -curl * len * t * t)));
    // The surface tips forward as the blade curls, so its normal leans toward the tip.
    const up = norm(add(face, mul(dir, 2 * curl * t)));
    const lift = mul(up, fold * half);
    rows.push([
      { p: add(add(mid, mul(side, -half)), lift), n: norm(add(up, mul(side, fold))), u: -1 },
      { p: mid, n: up, u: 0 },
      { p: add(add(mid, mul(side, half)), lift), n: norm(sub(up, mul(side, fold))), u: 1 },
    ]);
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < 2; k++) {
    const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k], d = rows[i + 1][k + 1];
    const va = i / segs, vb = (i + 1) / segs;
    for (const [q, v] of [[a, va], [b, va], [c, vb], [b, va], [d, vb], [c, vb]]) m.push(q.p, q.n, q.u, v, col, tile, sway * (0.7 + 0.3 * v), shade);
  }
}

/**
 * Leaves set along a stem. at(t) gives the stem's point and direction at t in
 * 0..1. Leaves alternate sides (spin = PI) or spiral (spin = the golden angle),
 * lean out from the stem by cfg.leafAngle, and turn their upper side to the sky
 * and away from the heart of the plant, as leaves do to catch the light.
 */
function leafRow(m, r, cfg, at, count, from, heart, crown, sway) {
  const spin0 = r() * 6.28;
  const tile = cfg.blade ?? -20;
  for (let j = 0; j < count; j++) {
    const t = from + (1 - from) * ((j + 0.3 + 0.4 * r()) / count);
    const o = at(t);
    const a = spin0 + (cfg.spin ?? Math.PI) * j + (r() - 0.5) * 0.6;
    const side = turn(perp(o.d), o.d, a);
    const lean = (cfg.leafAngle ?? 0.9) * (0.8 + 0.4 * r());
    const d = norm(add(add(mul(o.d, Math.cos(lean)), mul(side, Math.sin(lean))), [(r() - 0.5) * 0.3, cfg.leafLift * 0.6 + (r() - 0.5) * 0.3, (r() - 0.5) * 0.3]));
    const out = norm(sub(o.p, heart));
    let face = norm(add(add([0, 1, 0], mul(out, cfg.faceOut ?? 0.6)), [(r() - 0.5) * 0.7, 0, (r() - 0.5) * 0.7]));
    if (Math.abs(dot(face, d)) > 0.97) face = perp(d);
    const len = cfg.leafLen * (0.7 + 0.6 * r()) * (1 - 0.3 * Math.max(0, t - 0.85) / 0.15);
    const depth = Math.min(1, Math.hypot(...sub(o.p, heart)) / crown);
    const tone = 0.78 + 0.44 * r();
    const young = t * t;
    const col = mul([cfg.leaf[0] * (0.8 + 0.55 * young), cfg.leaf[1] * (0.93 + 0.26 * young), cfg.leaf[2]], tone);
    // The thinned model keeps every other leaf where it was and makes it cover for the one beside it.
    if (cfg.part && (j + Math.floor(spin0 * 7)) % cfg.part) continue;
    leafBlade(m, o.p, d, face, len * (cfg.part ? 1.36 : 1), cfg.leafWidth ?? 0.5, tile, col, sway, 0.3 + 0.7 * depth, cfg.leafSegs ?? 2, cfg.fold ?? 0.3, cfg.curl ?? 0.25);
  }
}

/** A short leafy shoot: a thin twig with leaves along it and a pair at its tip. */
function leafShoot(m, r, cfg, start, dir, heart, height) {
  const len = cfg.shoot * (0.7 + 0.6 * r());
  const bend = [(r() - 0.5) * 0.4, cfg.leafLift * 0.3 - 0.1, (r() - 0.5) * 0.4];
  const end = add(start, add(mul(dir, len), mul(bend, len * 0.5)));
  const d = norm(sub(end, start));
  const h = Math.max(0, start[1] / height);
  const sway = cfg.sway * 1.6 * h * h + 0.25;
  m.tube([{ p: start, r: cfg.twig ?? 0.006 }, { p: end, r: 0.002 }], 3, cfg.bark, -1, () => sway * 0.8);
  const at = (t) => ({ p: add(mul(start, 1 - t), mul(end, t)), d });
  leafRow(m, r, cfg, at, cfg.perShoot, 0.15, heart, height * cfg.crown, sway);
}

/** Grows one branch and, through it, everything that hangs off it. */
function grow(m, r, cfg, start, dir, length, radius, level, q, heart, height) {
  const top = level >= cfg.levels - q;
  const woody = cfg.barkTile !== -7 && q < 2;
  const trunkSegments = [9, 5, 3];
  const segs = level === 0 ? (woody ? 10 : trunkSegments[q]) : (woody || q === 0 ? 5 : 3);
  const path = [{ p: start, r: radius }];
  let p = start, d = dir;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const wob = cfg.wobble * (level === 0 ? cfg.trunkWobble ?? 0.35 : 1);
    d = norm(add(d, [(r() - 0.5) * wob, (r() - 0.5) * wob * 0.6 + (cfg.lift[Math.min(level, cfg.lift.length - 1)]) / segs, (r() - 0.5) * wob]));
    p = add(p, mul(d, length / segs));
    path.push({ p, r: radius * (1 - (level === 0 ? cfg.taper ?? 0.8 : 0.85) * t) + 0.004, d });
  }
  // A coral finger ends in a blunt, rounded tip, where it grows.
  if (cfg.barkTile === -7 && q === 0) { const end = path[segs].r + radius * 0.12; path[segs].r = end; for (const [out, r1] of [[0.6, 0.8], [0.9, 0.45], [1, 0.06]]) path.push({ p: add(p, mul(d, end * out)), r: end * r1, d }); }
  // The trunk spreads where it meets the ground.
  if (level === 0 && q < 2) { path[0].r *= 1.5; path[1].r *= 1.06; }
  // Widen the collar inside the parent and carry the flare past the fork.
  if (woody && level === 1) {
    path[0].r *= 1.55;
    path[1].r *= 1.08;
  }
  const reef = cfg.barkTile === -7 && q === 0;
  const trunkSides = woody ? [30, 8] : [reef ? 14 : 10, 5, 3];
  const branchSides = reef ? 9 : level === 1 && q === 0 ? (woody ? 8 : 5) : 3;
  const sides = level === 0 ? trunkSides[q] : branchSides;
  // Far off, the first limbs are still drawn, in two pieces, so a crown never hangs in the air beside its trunk.
  const farLimb = q === 2 && level === 1 && cfg.shape !== 'cone';
  if (level === 0 || farLimb || (q < 2 && !(q === 1 && level > 1))) {
    // The first length of an old trunk holds the whole sweep of the roots, so it takes more rings than the rest.
    const foot = level === 0 && woody ? (q === 0 ? [0.05, 0.1, 0.16, 0.24, 0.36, 0.55] : [0.12, 0.35]) : [];
    const swept = foot.map((t) => ({ p: add(mul(path[0].p, 1 - t), mul(path[1].p, t)), r: path[1].r + (path[0].r - path[1].r) * (1 - t) ** 4 }));
    m.tube(farLimb ? [path[0], path[1], path[segs]].map(({ p, r }, i) => ({ p, r: i === 2 ? r * 2 : r })) : cfg.part && level > 1 ? [path[0], path[2], path[segs]] : [path[0], ...swept, ...path.slice(1)], sides, cfg.bark, cfg.barkTile ?? -1, (pt) => { const h = Math.max(0, pt[1] / height); return (cfg.marine ? 2 : 0) + h * h * cfg.sway; });
  }
  const at = (t) => {
    const f = Math.min(segs - 0.001, t * segs), i = Math.floor(f), u = f - i;
    return { p: add(mul(path[i].p, 1 - u), mul(path[i + 1].p, u)), r: path[i].r * (1 - u) + path[i + 1].r * u, d: path[i + 1].d };
  };
  if (!top) {
    const count = Math.max(1, Math.round(cfg.children[level] * (q === 2 && cfg.shape === 'cone' ? 0.5 : 1)));
    const from = cfg.start[level];
    let spin = r() * 6.28;
    for (let c = 0; c < count; c++) {
      const t = from + (1 - from) * ((c + 0.3 + 0.5 * r()) / count) * 0.97;
      const o = at(t);
      spin += 2.4 + (r() - 0.5) * 0.6;
      const lean = cfg.angle[level] * (0.8 + 0.4 * r());
      const side = turn(perp(o.d), o.d, spin);
      const cd = norm(add(mul(o.d, Math.cos(lean)), mul(side, Math.sin(lean))));
      const shrink = cfg.shape === 'cone' && level === 0 ? 1.15 - 0.95 * t : cfg.shape === 'round' && level === 0 ? 0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, (t - from) / (1 - from) * 0.9 + 0.1)) : 1;
      // Give each limb its own stream. Omitting a shoot at distance must not
      // change the next limb's position, angle or length.
      const limb = woody ? rng(Math.floor(r() * 4294967296)) : r;
      const reach = woody && level === 0 ? 0.68 + 0.64 * r() : 0.8 + 0.4 * r();
      grow(m, limb, cfg, o.p, cd, length * cfg.ratio[level] * shrink * reach, Math.max(0.006, o.r * 0.62), level + 1, q, heart, height);
    }
  }
  if (cfg.leaves && level >= cfg.leafLevel - (q > 0 ? 1 : 0)) {
    if (q === 0) {
      if (cfg.direct) {
        // Sprays straight off the branch, both sides, all along it.
        const count = Math.round(cfg.perShoot * (top ? 1 : 0.8) * Math.min(1.6, length / 2));
        leafRow(m, r, cfg, at, count, top ? 0.1 : 0.2, heart, height * cfg.crown, cfg.sway * 1.6 * (path[segs].p[1] / height) ** 2 + 0.25);
      } else {
        // Close up: real leaves on short shoots toward the twig's end, and one at its tip.
        const shoots = Math.max(1, Math.round(cfg.shoots * (top ? 1 : 0.5)));
        let spin = r() * 6.28;
        for (let i = 0; i < shoots; i++) {
          const t = 0.15 + 0.85 * ((i + 0.2 + 0.6 * r()) / shoots);
          const o = at(t);
          spin += 2.4;
          const side = turn(perp(o.d), o.d, spin);
          const sd = norm(add(add(mul(o.d, 0.6), mul(side, 0.8)), [0, cfg.leafLift * 0.5, 0]));
          leafShoot(m, r, cfg, o.p, sd, heart, height);
        }
        if (top) leafShoot(m, r, cfg, path[segs].p, path[segs].d, heart, height);
      }
    } else if (q === 1) {
      // Middle distance: leaf cards toward the ends of the twigs.
      const count = Math.max(1, Math.round((cfg.leaves * (top ? 1 : 0.4)) / 1.7));
      for (let i = 0; i < count; i++) {
        const t = 0.3 + 0.7 * ((i + r()) / count); const o = at(t);
        const out = norm(add(add(mul(o.d, 0.6), mul(norm(sub(o.p, heart)), 0.5)), [(r() - 0.5) * 1.3, (r() - 0.5) * 1.0 + cfg.leafLift, (r() - 0.5) * 1.3]));
        const size = cfg.leafSize * 1.55 * (0.75 + 0.5 * r());
        const across = mul(turn(perp(out), out, r() * 6.28), size * 0.5 * (cfg.leafWide ?? 1));
        const depth = Math.min(1, Math.hypot(...sub(o.p, heart)) / (height * cfg.crown));
        m.card(o.p, across, mul(out, size), cfg.leafTile, mul(cfg.leaf, 0.82 + 0.36 * r()), cfg.sway * 1.6 + 0.25, 0.42 + 0.58 * depth, heart, cfg.puff ?? 0.75);
      }
    } else {
      // Far away: a few solid leaf masses.
      const count = Math.max(1, Math.round((cfg.masses ?? 3) * (top ? 1 : 0.5) / 3));
      for (let i = 0; i < count; i++) {
        const t = 0.45 + 0.55 * ((i + 0.3 + 0.5 * r()) / count);
        const o = at(t);
        const rad = Math.max(cfg.leafSize * (cfg.massSize ?? 0.55) * 2.3, cfg.shape === 'cone' ? 0 : length * (cfg.shape === 'flat' ? 0.72 : 0.52)) * (0.8 + 0.4 * r());
        const axis = cfg.massAlong ? o.d : norm(add(o.d, [0, 1.5, 0]));
        const c = add(o.p, mul(norm(add(o.d, [(r() - 0.5) * 0.5, cfg.leafLift, (r() - 0.5) * 0.5])), rad * 0.35));
        const h = Math.max(0, c[1] / height);
        leafMass(m, r, c, axis, rad, cfg, heart, height, q, cfg.sway * 1.6 * h * h + 0.2);
      }
    }
  }
}

function tree(cfg, seed, q) {
  const r = rng(seed);
  const m = new Mesh();
  const height = cfg.height * (0.85 + 0.3 * r());
  const heart = [0, height * cfg.heart, 0];
  const lean = [(r() - 0.5) * cfg.lean, 1, (r() - 0.5) * cfg.lean];
  grow(m, r, cfg, [0, -0.15, 0], norm(lean), height * cfg.trunk, cfg.girth * height, 0, q, heart, height);
  const vertices = m.done();
  // Apply one continuous bend field to wood, shoots and leaves. Shared points
  // get the same flexibility even where a twig meets its parent.
  if (cfg.barkTile !== -7) {
    for (let i = 0; i < vertices.length; i += VERTEX_FLOATS) {
      const h = Math.max(0, vertices[i + 1] / height);
      const reach = Math.hypot(vertices[i], vertices[i + 2]) / height;
      vertices[i + 12] = Math.min(1.8, cfg.sway * (h * h + 3 * reach * h));
      // Roots swell out of the foot of an old trunk and run into the ground.
      const up = vertices[i + 1] / (height * 0.075), out = Math.hypot(vertices[i], vertices[i + 2]);
      if (q < 2 && up < 1 && out < height * 0.06) {
        const a = Math.atan2(vertices[i + 2], vertices[i]), root = Math.max(0, Math.cos(a * 5 + seed + 1.4 * Math.sin(a * 2 + seed))), swell = 1 + (1 - Math.max(0, up)) ** 2 * (0.08 + 0.75 * root * root);
        vertices[i] *= swell; vertices[i + 2] *= swell;
        const n = [vertices[i + 3], vertices[i + 4] + 0.7 * root * (1 - Math.max(0, up)), vertices[i + 5]], l = Math.hypot(...n); vertices[i + 3] = n[0] / l; vertices[i + 4] = n[1] / l; vertices[i + 5] = n[2] / l;
      }
    }
  }
  return vertices;
}

const TREES = {
  0: { // broadleaf: wide round crown
    height: 15, trunk: 0.72, girth: 0.02, levels: 3, children: [7, 4, 3], start: [0.32, 0.3, 0.3], angle: [1.05, 0.85, 0.8], ratio: [0.5, 0.55, 0.5],
    lift: [0.02, 0.14, 0.1, 0.05], wobble: 0.28, lean: 0.12, shape: 'round', heart: 0.66, crown: 0.42, sway: 0.16,
    leaves: 19, masses: 2, massSize: 0.75, shoots: 10, shoot: 0.6, perShoot: 11, leafLen: 0.3, leafWidth: 0.55, leafSegs: 1, leafAngle: 0.95, fold: 0.25, curl: 0.2, leafLevel: 2, leafSize: 1.5, leafLift: 0.25, leafTile: 0, leaf: [0.085, 0.165, 0.035], bark: [0.105, 0.085, 0.065],
  },
  1: { // conifer: straight trunk, drooping whorls
    height: 19, trunk: 1.0, girth: 0.014, levels: 2, children: [34, 4], start: [0.16, 0.25], angle: [1.65, 0.9], ratio: [0.26, 0.45],
    lift: [0, -0.12, -0.05], wobble: 0.1, trunkWobble: 0.12, lean: 0.03, shape: 'cone', heart: 0.5, crown: 0.3, sway: 0.1, taper: 0.93,
    leaves: 9, masses: 2, massSize: 0.48, massAlong: true, massStretch: 1.9, massCards: 4, direct: true, blade: -21, perShoot: 44, spin: 2.0, leafLen: 0.36, leafWidth: 0.27, leafAngle: 1.0, faceOut: 0.3, fold: 0.15, curl: 0.3, leafLevel: 1, leafSize: 1.35, leafWide: 0.8, leafLift: -0.25, leafTile: 1, leaf: [0.04, 0.095, 0.04], bark: [0.095, 0.065, 0.05], puff: 0.6,
  },
  2: { // tropical: tall bare bole, crown at the top
    height: 27, trunk: 0.78, girth: 0.017, levels: 3, children: [7, 4, 3], start: [0.66, 0.3, 0.3], angle: [1.0, 0.8, 0.8], ratio: [0.42, 0.55, 0.5],
    lift: [0, 0.12, 0.06, 0], wobble: 0.22, trunkWobble: 0.14, lean: 0.08, shape: 'flat', heart: 0.84, crown: 0.3, sway: 0.12, taper: 0.6,
    leaves: 12, masses: 2, massSize: 0.62, shoots: 6, shoot: 0.8, perShoot: 9, spin: 2.4, leafLen: 0.5, leafWidth: 0.42, fold: 0.2, curl: 0.3, leafLevel: 2, leafSize: 2.3, leafLift: 0.1, leafTile: 6, leaf: [0.055, 0.17, 0.04], bark: [0.15, 0.13, 0.1],
  },
  4: { // flat-top: forks low, spreads wide
    height: 8.5, trunk: 0.5, girth: 0.03, levels: 3, children: [5, 4, 4], start: [0.5, 0.35, 0.3], angle: [1.0, 0.75, 0.9], ratio: [0.85, 0.6, 0.5],
    lift: [0, 0.1, -0.02, -0.05], wobble: 0.35, lean: 0.3, shape: 'flat', heart: 0.9, crown: 0.75, sway: 0.1,
    leaves: 9, masses: 2, massSize: 0.55, massStretch: 0.55, blade: -23, shoots: 7, shoot: 0.45, perShoot: 10, spin: 2.4, leafLen: 0.26, leafSegs: 1, leafWidth: 0.5, faceOut: 0.1, fold: 0.05, curl: 0.1, leafLevel: 2, leafSize: 1.5, leafLift: 0.15, leafTile: 4, leaf: [0.115, 0.16, 0.05], bark: [0.125, 0.105, 0.085], puff: 0.5,
  },
  5: { // birch: slender, pale bark, hanging leaves
    height: 12, trunk: 0.92, girth: 0.011, levels: 3, children: [10, 3, 2], start: [0.35, 0.3, 0.3], angle: [0.75, 0.7, 0.8], ratio: [0.34, 0.6, 0.5],
    lift: [0, 0.1, -0.15, -0.2], wobble: 0.22, lean: 0.14, shape: 'round', heart: 0.68, crown: 0.34, sway: 0.24,
    leaves: 12, masses: 2, massSize: 0.85, massStretch: 1.3, shoots: 8, shoot: 0.5, perShoot: 11, leafLen: 0.16, leafWidth: 0.7, leafSegs: 1, leafAngle: 1.1, fold: 0.2, curl: 0.15, leafLevel: 2, leafSize: 0.9, leafLift: -0.35, leafTile: 0, leaf: [0.13, 0.21, 0.045], bark: [0.58, 0.57, 0.53], barkTile: -4,
  },
  6: { // dead tree
    height: 10, trunk: 0.8, girth: 0.02, levels: 2, children: [6, 3], start: [0.4, 0.3], angle: [1.0, 0.9], ratio: [0.36, 0.5],
    lift: [0, 0.05, 0], wobble: 0.4, lean: 0.25, shape: 'round', heart: 0.6, crown: 0.4, sway: 0.03,
    leaves: 0, leafLevel: 9, leafSize: 1, leafLift: 0, leafTile: 0, leaf: [0, 0, 0], bark: [0.2, 0.19, 0.18],
  },
};
/** Metres from the root to the top of a tree one unit in scale, by its place in PLANT_KINDS. */
export const TREE_TOPS = { ...Object.fromEntries(Object.entries(TREES).map(([kind, t]) => [kind, t.height])), 3: 11 };

function palm(seed, q) {
  const r = rng(seed), m = new Mesh();
  const height = 9 * (0.8 + 0.5 * r());
  const bark = [0.34, 0.3, 0.245], leaf = [0.09, 0.175, 0.045], dry = [0.34, 0.25, 0.12];
  const bend = [(r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5];
  const path = [];
  const segs = q === 0 ? 16 : q === 1 ? 7 : 4;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const scar = q === 0 ? 1 + 0.045 * Math.sin(t * 48) : 1;
    const crownSwell = t > 0.9 ? 1 + 0.22 * ((t - 0.9) / 0.1) : 1;
    path.push({ p: [bend[0] * t * t * height, t * height - (i === 0 ? 0.7 : 0.15), bend[2] * t * t * height], r: (0.17 * (1 - 0.35 * t) * scar * crownSwell) + (i === 0 ? 0.14 : 0) });
  }
  m.tube(path, q === 0 ? 11 : q === 1 ? 6 : 4, bark, -5, (pt) => { const h = Math.max(0, pt[1] / height); return h * h * 0.22; });
  const top = path[segs].p;
  // Cluster of coconuts and fibrous dead drooping lower skirt fronds tucked beneath the crown at close range.
  if (q === 0) {
    for (let c = 0; c < 5; c++) {
      const ca = (c / 5) * 6.283 + r() * 0.4;
      ball(m, [top[0] + Math.cos(ca) * 0.17, top[1] - 0.16 - 0.06 * (c % 2), top[2] + Math.sin(ca) * 0.17], [0.095, 0.115, 0.095], c % 2 ? [0.22, 0.15, 0.07] : [0.18, 0.22, 0.06], -1, 0.22, 4, 7);
    }
    for (let d0 = 0; d0 < 4; d0++) {
      const da = (d0 / 4) * 6.283 + r() * 0.8;
      leafBlade(m, [top[0], top[1] - 0.18, top[2]], norm([Math.cos(da) * 0.65, -0.75, Math.sin(da) * 0.65]), [0, 1, 0], 2.1 + 0.5 * r(), 0.28, -24, mul(dry, 0.85 + 0.3 * r()), 0.4, 0.62, 4, 0.4, 0.35);
    }
  }
  const fronds = q === 0 ? 20 : q === 1 ? 11 : 7;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * 6.283 + r() * 0.5;
    const rise = 0.95 - 1.55 * (f % 3) / 3 + (r() - 0.5) * 0.28;
    let d = norm([Math.cos(a), rise, Math.sin(a)]);
    const len = 3.7 * (0.8 + 0.4 * r());
    const pieces = q === 0 ? 4 : 2;
    if (q === 0) {
      // Close up: a frond of narrow leaflets, folded into a V along its stem and drooping at the tip.
      leafBlade(m, top, d, [0, 1, 0], len, 0.35, -24, mul(leaf, 0.85 + 0.3 * r()), 0.5, 0.75 + 0.25 * r(), 6, 0.45, 0.5);
      continue;
    }
    let p = top;
    for (let s = 0; s < pieces; s++) {
      const across = mul(norm(cross(d, [0, 1, 0])), 0.62);
      const along = mul(d, len / pieces);
      const u0 = 2 / TILE_COLS, v0 = 0, du = 1 / TILE_COLS, dv = 1 / TILE_ROWS;
      const va = v0 + dv * (1 - s / pieces), vb = v0 + dv * (1 - (s + 1) / pieces);
      const corners = [[sub(p, across), u0 + 0.004, va], [add(p, across), u0 + du - 0.004, va], [add(sub(p, across), along), u0 + 0.004, vb], [add(add(p, across), along), u0 + du - 0.004, vb]];
      const n = norm(add(cross(across, along), [0, 0.6, 0]));
      for (const i of [0, 1, 2, 1, 3, 2]) m.push(corners[i][0], n, corners[i][1], corners[i][2], mul(leaf, 0.85 + 0.3 * r()), 2, 0.5 + 0.4 * (s / pieces), 0.75 + 0.25 * (s / pieces));
      p = add(p, along);
      d = norm(add(d, [0, -0.42, 0]));
    }
  }
  return m.done();
}

/** Stems from one root, with leaf cards: shrubs, ferns, heath, tussocks, reeds, grass. */
function clump(cfg, seed, q) {
  const r = rng(seed), m = new Mesh();
  const stems = Math.max(2, Math.round(cfg.stems / (q === 0 ? 1 : q === 1 ? 1.8 : 3)));
  const grow2 = q === 0 ? 1 : q === 1 ? 1.25 : 1.5;
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * 6.283 + r() * 0.8;
    const lean = cfg.spread * (0.4 + 0.6 * r());
    const d = norm([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
    const len = cfg.height * (0.6 + 0.5 * r());
    const base = [Math.cos(a) * cfg.foot * r(), -0.03, Math.sin(a) * cfg.foot * r()];
    const col = mul(cfg.leaf, 0.8 + 0.4 * r());
    if (cfg.wood && q === 0) {
      m.tube([{ p: base, r: cfg.wood }, { p: add(base, mul(d, len * 0.6)), r: cfg.wood * 0.5 }], 3, cfg.bark, -1, () => 0.05);
    }
    const heart = [0, cfg.height * 0.3, 0];
    if (cfg.mass && q === 0) {
      // Close up, a woody shrub is stems with real leaves along them and on side shoots.
      const bend = [(r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3];
      const mid = add(base, mul(norm(add(d, bend)), len * 0.5));
      const end = add(mid, mul(norm(add(d, mul(bend, 2))), len * 0.5));
      m.tube([{ p: base, r: cfg.wood }, { p: mid, r: cfg.wood * 0.6 }, { p: end, r: cfg.wood * 0.25 }], 3, cfg.bark, -1, (pt) => cfg.sway * Math.max(0, pt[1] / cfg.height));
      const shape = { ...cfg.leaves, leaf: col, bark: cfg.bark, crown: 0.6, sway: cfg.sway, twig: cfg.wood * 0.3 };
      const at = (t) => t < 0.5 ? { p: add(mul(base, 1 - 2 * t), mul(mid, 2 * t)), d: norm(sub(mid, base)) } : { p: add(mul(mid, 2 - 2 * t), mul(end, 2 * t - 1)), d: norm(sub(end, mid)) };
      leafRow(m, r, shape, at, shape.perStem, 0.35, heart, cfg.height * 0.6, cfg.sway * 0.8);
      let spin = r() * 6.28;
      for (let k = 0; k < shape.shoots; k++) {
        const o = at(0.3 + 0.65 * ((k + r()) / shape.shoots));
        spin += 2.4;
        const sd = norm(add(add(mul(o.d, 0.5), mul(turn(perp(o.d), o.d, spin), 0.85)), [0, 0.2, 0]));
        leafShoot(m, r, shape, o.p, sd, heart, cfg.height);
      }
      continue;
    }
    if (cfg.mass && q === 2) {
      // Far away, a leaf mass at the end of each stem gives the bush its body.
      const shape = { leaf: col, leafTile: cfg.tile, leafLift: 0.3, crown: 0.9 };
      leafMass(m, r, add(base, mul(d, len * 0.62)), [0, 1, 0], cfg.mass * (0.75 + 0.5 * r()) * 1.25, shape, heart, cfg.height, q, cfg.sway * 0.8);
      continue;
    }
    const cards = cfg.mass && q === 1 ? cfg.cards * 2 : cfg.cards;
    for (let c = 0; c < cards; c++) {
      const t = cards === 1 ? 0 : (c / cards) * 0.75;
      const p = add(base, mul(d, len * t));
      const out = cfg.arch ? norm(add(d, [Math.cos(a) * cfg.arch, 0, Math.sin(a) * cfg.arch])) : norm(add(d, [(r() - 0.5) * 0.9, (r() - 0.3) * 0.5, (r() - 0.5) * 0.9]));
      const size = cfg.size * grow2 * (0.7 + 0.6 * r()) * (cards === 1 ? len / cfg.height : 1);
      const across = mul(turn(perp(out), out, cfg.arch ? Math.PI / 2 + (r() - 0.5) * 0.5 : r() * 6.28), size * 0.5 * cfg.wide);
      m.card(p, across, mul(out, size), cfg.tile, col, cfg.sway, 0.55 + 0.45 * (t + 0.3), [0, cfg.height * 0.3, 0], cfg.puff ?? 0.6);
    }
  }
  return m.done();
}

const CLUMPS = {
  7: { stems: 9, spread: 0.7, foot: 0.25, height: 1.5, cards: 4, size: 0.85, wide: 1, tile: 0, sway: 0.2, leaf: [0.085, 0.155, 0.045], wood: 0.012, bark: [0.11, 0.09, 0.07], mass: 0.38,
    leaves: { perStem: 16, shoots: 9, shoot: 0.32, perShoot: 10, leafLen: 0.11, leafSegs: 1, leafWidth: 0.55, leafLift: 0.3, leafAngle: 1.0, curl: 0.2 } },
  8: { stems: 8, spread: 0.9, foot: 0.2, height: 0.8, cards: 3, size: 0.6, wide: 1, tile: 7, sway: 0.12, leaf: [0.24, 0.24, 0.14], wood: 0.009, bark: [0.2, 0.17, 0.13], mass: 0.24,
    leaves: { blade: -22, perStem: 16, shoots: 9, shoot: 0.22, perShoot: 12, leafSegs: 1, spin: 2.4, leafLen: 0.055, leafWidth: 0.3, leafLift: 0.4, leafAngle: 0.7, fold: 0.15, curl: 0.1 } },
  12: { stems: 11, spread: 0.18, foot: 0.35, height: 1.9, cards: 1, size: 1.9, wide: 0.42, tile: 5, sway: 0.45, leaf: [0.2, 0.27, 0.09], puff: 0.3 },
  13: { stems: 10, spread: 1.3, foot: 0.3, height: 0.3, cards: 2, size: 0.42, wide: 1, tile: 7, sway: 0.06, leaf: [0.17, 0.12, 0.13] },
  14: { stems: 7, spread: 0.5, foot: 0.08, height: 0.6, cards: 1, size: 0.62, wide: 0.75, tile: 5, sway: 0.4, leaf: [0.31, 0.28, 0.13], puff: 0.3 },
};

function cactus(seed, q) {
  const r = rng(seed), m = new Mesh();
  const baseCol = [0.085, 0.175, 0.072], ridgeCol = [0.145, 0.23, 0.105];
  const ribs = q === 0 ? 14 : 9, sides = q === 0 ? ribs * 2 : q === 1 ? 14 : 6;
  // Fluted pleated saguaro column with rounded dome cap and curved sweeping arms.
  const fluted = (centerAt, radAt, rows, ribCount, isArm) => {
    const e = 0.025;
    turned(m, (t, a) => {
      const c = centerAt(t), next = centerAt(Math.min(1, t + e)), prev = centerAt(Math.max(0, t - e));
      const d = norm(sub(next, prev)), s1 = perp(d), s2 = cross(d, s1);
      const dome = t > 0.9 ? Math.sqrt(Math.max(0.01, 1 - ((t - 0.9) / 0.1) ** 2)) : 1;
      const pleat = q < 2 ? 1 + (isArm ? 0.11 : 0.13) * Math.cos(a * ribCount) * Math.min(1, (1 - t) * 7) : 1;
      const rad = radAt(t) * dome * pleat;
      return add(add(c, mul(s1, Math.cos(a) * rad)), mul(s2, Math.sin(a) * rad));
    }, rows, sides, (t, a) => {
      const crest = 0.5 + 0.5 * Math.cos(a * ribCount);
      const woody = t < 0.08 && !isArm ? 1 - t / 0.08 : 0;
      return mix3(mix3(baseCol, ridgeCol, crest * 0.85), [0.16, 0.13, 0.08], woody * 0.65);
    }, -6, () => 0, (t, a) => 0.72 + 0.28 * (0.5 + 0.5 * Math.cos(a * ribCount)));
  };
  const h = 3.2 * (0.7 + 0.6 * r());
  fluted((t) => [Math.sin(t * 2.1 + seed) * 0.04, -0.1 + (h + 0.1) * t, Math.cos(t * 1.9 + seed) * 0.04],
    (t) => 0.23 * (0.86 + 0.18 * Math.sin(t * Math.PI * 0.85)), q === 0 ? 12 : q === 1 ? 6 : 4, ribs, false);
  const arms = Math.floor(r() * 3.4);
  for (let a = 0; a < arms; a++) {
    const ang = a * 2.2 + r() * 1.4, y0 = h * (0.32 + 0.3 * r()), reach = 0.48 + 0.22 * r(), armH = h * (0.28 + 0.24 * r());
    const cx = Math.cos(ang), cz = Math.sin(ang);
    // Smoothly curved J-elbow transitioning from horizontal stem into vertical fluted arm.
    fluted((t) => {
      if (t < 0.35) {
        const u = t / 0.35, bend = (u * Math.PI) / 2;
        return [cx * (0.1 + reach * Math.sin(bend)), y0 + 0.22 * (1 - Math.cos(bend)), cz * (0.1 + reach * Math.sin(bend))];
      }
      const u = (t - 0.35) / 0.65;
      return [cx * (0.1 + reach), y0 + 0.22 + armH * u, cz * (0.1 + reach)];
    }, (t) => 0.155 * (t < 0.15 ? 0.62 + 0.38 * (t / 0.15) : 0.92 + 0.1 * Math.sin(t * 3.1)), q === 0 ? 10 : q === 1 ? 5 : 3, Math.max(8, ribs - 4), true);
  }
  return m.done();
}

function boulder(seed, q, colour = [0.27, 0.26, 0.245], tile = -3, size = [1, 1, 1]) {
  const r = rng(seed), m = new Mesh();
  // Pebbles stay coarse. Rocks big enough to stand beside get a finer skin with worn edges and dents.
  const big = size[0] === 1 && size[1] === 1, n = q === 0 ? (big ? 12 : 7) : q === 1 ? (big ? 6 : 4) : 2;
  const bumps = [];
  for (let i = 0; i < 9; i++) bumps.push({ d: norm([r() - 0.5, r() - 0.5, r() - 0.5]), a: 0.12 + 0.25 * r() });
  const squash = [(0.8 + 0.5 * r()) * size[0], (0.5 + 0.3 * r()) * size[1], (0.8 + 0.5 * r()) * size[2]];
  const shape = (d) => {
    let rad = 0.76;
    // Flat cleavage planes and stepped sedimentary bedding give natural fractured rock forms.
    for (const b of bumps) rad = Math.min(rad, (0.62 + b.a) / Math.max(0.2, dot(d, b.d) + 0.55));
    if (big) {
      const strata = 0.022 * Math.sin(d[1] * 14.0 + d[0] * 3.2 + seed) * (0.5 + 0.5 * Math.cos(d[2] * 5.7));
      const detail = 0.028 * Math.sin(d[0] * 7.3 + seed) * Math.sin(d[1] * 6.1 + d[2] * 3.7) + 0.017 * Math.sin(d[2] * 15.3 + d[0] * 5.7) * Math.sin(d[1] * 13.1 + seed);
      rad += strata + detail;
    }
    return [d[0] * rad * squash[0], d[1] * rad * squash[1] + 0.1, d[2] * rad * squash[2]];
  };
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  const col = colour;
  for (const [w, a, b] of faces) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const pt = (x, y) => shape(norm(add(add(w, mul(a, (x / n) * 2 - 1)), mul(b, (y / n) * 2 - 1))));
    const p00 = pt(i, j), p10 = pt(i + 1, j), p01 = pt(i, j + 1), p11 = pt(i + 1, j + 1);
    // The way the surface faces at a corner, taken across a little of it, so edges look worn and not folded.
    const facing = (x, y) => {
      const f = norm(cross(sub(pt(x + 0.4, y), pt(x - 0.4, y)), sub(pt(x, y + 0.4), pt(x, y - 0.4))));
      return dot(f, pt(x, y)) < 0 ? mul(f, -1) : f;
    };
    const worn = big && q < 2 ? [facing(i, j), facing(i + 1, j), facing(i, j + 1), facing(i + 1, j + 1)] : null;
    for (const [half, tri] of [[p00, p10, p01], [p10, p11, p01]].entries()) {
      const soft = worn && (half ? [worn[1], worn[3], worn[2]] : [worn[0], worn[1], worn[2]]);
      let nrm = norm(cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])));
      if (dot(nrm, tri[0]) < 0) nrm = mul(nrm, -1);
      for (const [i, p] of tri.entries()) m.push(p, soft ? soft[i] : norm(add(nrm, mul(norm(p), 0.35))), p[0], p[2], col, tile, 0, 0.6 + 0.4 * Math.min(1, Math.max(0, p[1] + 0.3)));
    }
  }
  return m.done();
}

// ---------------------------------------------------------------------------
// Small things lying on the ground near the eye: stones, fallen sticks, dead leaves.

const PEBBLE_COLOURS = [[0.33, 0.31, 0.29], [0.42, 0.38, 0.32], [0.24, 0.23, 0.22]];
/** A stone of unit size: round, flat or broken. Placed at a few centimetres to a few decimetres. */
function pebble(variant, q) {
  const size = [[1, 0.8, 1], [1.2, 0.45, 0.9], [0.9, 1, 0.8]][variant];
  return boulder(9001 + variant * 31, q, PEBBLE_COLOURS[variant], -3, size);
}
/** A fallen stick about a metre long, lying along x, with a side branch or two. */
function fallenStick(variant, q) {
  const r = rng(7001 + variant * 13), m = new Mesh();
  const sides = q === 0 ? 5 : 3;
  const bark = mul([0.16, 0.12, 0.08], 0.8 + 0.4 * r());
  const path = [];
  for (let i = 0; i <= 5; i++) path.push({ p: [-0.5 + i * 0.2, 0.018 + 0.01 * Math.sin(i * 1.7 + variant), (r() - 0.5) * 0.06], r: 0.02 * (1 - 0.5 * i / 5) });
  m.tube(path, sides, bark, -1, () => 0);
  if (q < 2) for (let b = 0; b < 1 + variant % 2; b++) {
    const from = path[1 + b * 2].p, a = (r() - 0.5) * 1.6;
    m.tube([{ p: from, r: 0.011 }, { p: add(from, [0.25 * Math.cos(a), 0.02, 0.25 * Math.sin(a) + 0.1]), r: 0.005 }], 3, bark, -1, () => 0);
  }
  return m.done();
}
/** A drift of dead leaves on the ground, each curled and veined, in browns, rust, russet and ochre. */
function leafLitter(variant, q) {
  const r = rng(6001 + variant * 17), m = new Mesh();
  const cols = [[0.42, 0.24, 0.095], [0.56, 0.36, 0.115], [0.36, 0.145, 0.068], [0.28, 0.21, 0.105], [0.62, 0.44, 0.16], [0.48, 0.18, 0.065]];
  const count = q === 0 ? 15 : q === 1 ? 7 : 3;
  for (let i = 0; i < count; i++) {
    const a = r() * 6.28, rad = 0.42 * Math.sqrt(r());
    const base = [Math.cos(a) * rad, 0.008 + 0.014 * r(), Math.sin(a) * rad];
    const turnA = r() * 6.28, size = 0.085 + 0.065 * r();
    if (q === 0) {
      const dir = norm([Math.cos(turnA), 0.18 * (r() - 0.35), Math.sin(turnA)]);
      const up = norm([(r() - 0.5) * 0.35, 1, (r() - 0.5) * 0.35]);
      leafBlade(m, base, dir, up, size, 0.58 + 0.2 * r(), -20, pick(r, cols), 0.04, 0.68 + 0.32 * r(), 2, 0.35, -0.35 + 0.7 * r());
      continue;
    }
    const along = [Math.cos(turnA) * size, 0.015 * (r() - 0.3), Math.sin(turnA) * size];
    const across = mul(norm([-Math.sin(turnA), 0, Math.cos(turnA)]), size * 0.45);
    m.card(sub(base, mul(along, 0.5)), across, along, 0, pick(r, cols), 0.05, 0.7 + 0.3 * r(), null, 0);
  }
  return m.done();
}

// Reef-building corals in the colours they show in clear, shallow water.
const CORAL_COLOURS = [[0.75, 0.32, 0.16], [0.62, 0.22, 0.5], [0.82, 0.66, 0.24], [0.3, 0.58, 0.44], [0.85, 0.42, 0.48], [0.58, 0.5, 0.3]];
const STAGHORN = {
  height: 1.3, trunk: 0.35, girth: 0.07, levels: 3, children: [5, 3, 2], start: [0.3, 0.35, 0.4], angle: [0.75, 0.6, 0.55], ratio: [0.85, 0.65, 0.6],
  lift: [0.1, 0.35, 0.3, 0.2], wobble: 0.35, lean: 0.3, shape: 'flat', heart: 0.6, crown: 0.6, sway: 0, taper: 0.5,
  leaves: 0, leafLevel: 9, leafSize: 1, leafLift: 0, leafTile: 0, leaf: [0, 0, 0], barkTile: -7,
};
/** Coral: branching staghorn on two variants, a rounded brain coral mound on the third. */
function coral(seed, variant, q) {
  const r = rng(seed);
  const col = CORAL_COLOURS[Math.floor(r() * CORAL_COLOURS.length)];
  if (variant === 2) {
    // A dome of brain coral with sculpted meandering 3D labyrinth ridges and recessed grooves.
    const m = new Mesh(), wide = 0.62 + 0.3 * r(), high = 0.5 + 0.25 * r(), turn = r() * 6.283, tint = mul(col, 0.78);
    const groove = (t, a) => {
      const warp = 1.4 * Math.sin(a * 4 + t * 7 + turn) + 0.8 * Math.cos(a * 7 - t * 9);
      return Math.sin(a * 11 + t * 18 + warp) * Math.sin(Math.PI * Math.min(1, t * 1.15));
    };
    const lump = (t, a) => 1 + 0.07 * Math.sin(3 * a + turn) * (1 - t) + 0.05 * Math.sin(5 * a - turn * 2 + 4 * t) + (q === 0 ? 0.036 * groove(t, a) : 0);
    turned(m, (t, a) => { const rise = -0.35 + 1.92 * t, rad = wide * Math.cos(rise) * lump(t, a); return [Math.cos(a) * rad, 0.18 + high * Math.sin(rise) + (q === 0 ? 0.016 * groove(t, a) : 0), Math.sin(a) * rad]; },
      q === 0 ? 18 : q === 1 ? 8 : 4, q === 0 ? 34 : q === 1 ? 14 : 8, (t, a) => mul(tint, 0.82 + 0.28 * (0.5 + 0.5 * groove(t, a))), -27, undefined, (t, a) => (0.45 + 0.55 * Math.min(1, t * 2.2)) * (0.85 + 0.15 * groove(t, a)));
    return m.done();
  }
  return tree({ ...STAGHORN, bark: col }, seed, q);
}
/** Sea fan: a flat lattice of thin branches in one plane, facing across the current. */
function seaFan(seed, q) {
  const r = rng(seed), m = new Mesh();
  const col = CORAL_COLOURS[1 + Math.floor(r() * 2) * 3];
  const plane = [Math.cos(r() * 6.28), 0, 0];
  plane[2] = Math.sqrt(1 - plane[0] * plane[0]);
  const branch = (start, dir, len, rad, level) => {
    const segs = q === 0 ? 4 : 2;
    const path = [{ p: start, r: rad }];
    let p = start, d = dir;
    for (let i = 1; i <= segs; i++) {
      const bend = (r() - 0.5) * 0.4;
      d = norm(add(mul(d, 1), mul(plane, bend)));
      p = add(p, mul(d, len / segs));
      path.push({ p, r: rad * (1 - 0.6 * (i / segs)) + 0.003 });
    }
    m.tube(path, q === 0 ? 5 : 3, col, -7, (pt) => 2 + pt[1] * 0.08);
    if (level >= (q === 0 ? 6 : 2)) return;
    for (let c = 0; c < 2; c++) {
      const side = c === 0 ? 1 : -1;
      const nd = norm(add(d, mul(plane, side * (0.5 + 0.3 * r()))));
      branch(path[segs - 1 - Math.floor(r() * 2)].p, nd, len * (q === 0 ? 0.66 : 0.7), Math.max(0.004, rad * 0.65), level + 1);
    }
  };
  branch([0, -0.05, 0], [0, 1, 0], 0.55, 0.03, 0);
  return m.done();
}

const FISH_COLOURS = [[[0.55, 0.6, 0.65], [0.85, 0.88, 0.9]], [[0.7, 0.55, 0.1], [0.9, 0.8, 0.3]], [[0.75, 0.3, 0.1], [0.9, 0.85, 0.8]]];
/** A small fish, nose along +x: a flattened body that narrows to a forked tail. The viewer swims it. */
function fish(variant, q) {
  const m = new Mesh();
  const [back, belly] = FISH_COLOURS[variant % FISH_COLOURS.length];
  const rings = q === 0 ? 8 : 4, sides = q === 0 ? 8 : 5;
  const radius = (t) => 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.01;
  const ring = (i) => {
    const t = i / rings, x = 0.5 - t;
    const out = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const y = Math.cos(a) * radius(t) * 1.25, z = Math.sin(a) * radius(t) * 0.45;
      out.push({ p: [x, y, z], n: norm([0, Math.cos(a), Math.sin(a) * 2.2]), col: Math.cos(a) > 0 ? back : belly });
    }
    return out;
  };
  for (let i = 0; i < rings; i++) {
    const a = ring(i), b = ring(i + 1);
    for (let k = 0; k < sides; k++) {
      for (const v of [a[k], b[k], a[k + 1], a[k + 1], b[k], b[k + 1]]) m.push(v.p, v.n, 0, 0, v.col, -8, 0, 1);
    }
  }
  const tail = [[-0.42, 0, 0], [-0.68, 0.17, 0], [-0.6, 0, 0], [-0.68, -0.17, 0]];
  for (const tri of [[tail[0], tail[1], tail[2]], [tail[0], tail[2], tail[3]]]) for (const p of tri) m.push(p, [0, 0, 1], 0, 0, back, -8, 0, 1);
  return m.done();
}

/** A tuft of single grass blades, each a narrow strip that tapers and bends. With sea set: seagrass, longer and laid by the current. */
/**
 * A tuft of blades. Each blade is folded along its midrib, so it has a ridge that
 * catches light on one side and shades on the other, and it curves over as it grows.
 */
/** Grass past the near blades: a few single triangles, wider with distance so that they stay a pixel across. */
function farTuft(seed, q) {
  const r = rng(seed), m = new Mesh(), count = [16, 14, 9][q], wide = [0.008, 0.011, 0.026][q];
  for (let b = 0; b < count; b++) {
    const a = r() * 6.283, rad = 0.42 * Math.sqrt(r()), h = 0.3 * (0.6 + 0.8 * r()), face = r() * 6.283, tone = 0.8 + 0.4 * r();
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad, dx = Math.cos(face) * wide, dz = Math.sin(face) * wide;
    const tip = [x + (r() - 0.5) * 0.3 * h, h, z + (r() - 0.5) * 0.3 * h], n = norm([-Math.sin(face) * 0.6, 0.8, Math.cos(face) * 0.6]);
    m.push([x - dx, -0.02, z - dz], n, 0, 0, mul([0.07, 0.115, 0.03], tone), -2, 0, 0.5);
    m.push([x + dx, -0.02, z + dz], n, 0, 0, mul([0.07, 0.115, 0.03], tone), -2, 0, 0.5);
    m.push(tip, n, 0, 1, mul([0.15, 0.24, 0.06], tone), -2, 0.5, 1);
  }
  return m.done();
}

function blades(seed, q, flowers, sea = false, o = {}) {
  const r = rng(seed), m = new Mesh();
  const count = Math.round((flowers ? 5 : o.count ?? 30) * (q === 0 ? 1 : q === 1 ? 0.55 : 0.3));
  const spread = o.spread ?? 0.2;
  for (let b = 0; b < count; b++) {
    const a = r() * 6.283, rad = spread * Math.sqrt(r());
    const base = [Math.cos(a) * rad, -0.02, Math.sin(a) * rad];
    const h = (flowers ? 0.42 : sea ? 0.55 : o.height ?? 0.3) * (0.55 + 0.75 * r());
    const arch = (o.arch ?? 0.28) * (0.4 + 0.6 * r());
    const lean = [Math.cos(a + r()) * arch, 1, Math.sin(a + r()) * arch];
    const width = (flowers ? 0.004 : o.width ?? 0.012) * (0.8 + 0.4 * r());
    const side = norm([Math.sin(a * 3.1 + b), 0, Math.cos(a * 3.1 + b)]);
    const tone = 0.8 + 0.4 * r();
    const dryTip = o.dryTip ?? 0;
    const low = mul(sea ? [0.04, 0.1, 0.05] : o.low ?? [0.07, 0.115, 0.03], tone), high = mul(sea ? [0.1, 0.22, 0.09] : o.high ?? [0.15, 0.24, 0.06], tone);
    const tip = [0.32, 0.28, 0.14];
    const segs = q === 0 ? 6 : 2;
    const fold = flowers ? 0 : 0.35;
    let p = base, d = norm(lean);
    for (let s2 = 0; s2 < segs; s2++) {
      const t0 = s2 / segs, t1 = (s2 + 1) / segs;
      const next = add(p, mul(d, h / segs));
      const w0 = width * (1 - 0.8 * t0), w1 = width * (1 - 0.8 * t1);
      const colAt = (t) => { const c = add(mul(low, 1 - t), mul(high, t)); return dryTip ? mix3(c, tip, Math.max(0, t - 0.6) * 2.5 * dryTip) : c; };
      const c0 = colAt(t0), c1 = colAt(t1);
      // The two halves of the blade, each tipped up from the midrib.
      const face = norm(cross(side, d));
      const ridge0 = add(p, mul(face, w0 * fold)), ridge1 = add(next, mul(face, w1 * fold));
      for (const sgn of [-1, 1]) {
        const e0 = add(p, mul(side, sgn * w0)), e1 = add(next, mul(side, sgn * w1));
        const nrm = norm(add(add(face, mul(side, -sgn * fold * 1.6)), [0, 0.5, 0]));
        const quad = [[e0, c0, t0, sgn], [ridge0, c0, t0, 0], [e1, c1, t1, sgn], [ridge1, c1, t1, 0]];
        for (const i of [0, 1, 2, 1, 3, 2]) m.push(quad[i][0], nrm, quad[i][3], quad[i][2], quad[i][1], -2, (sea ? 2 + 0.35 : 0) + (o.stiff ?? 0.5) * quad[i][2] * quad[i][2], 0.4 + 0.6 * quad[i][2]);
      }
      p = next;
      d = norm([d[0] + lean[0] * 0.35, d[1] - 0.14 * (o.droop ?? 1), d[2] + lean[2] * 0.35]);
    }
    if (o.heads && r() < o.heads && q < 2) {
      // A seed head: a brown cylinder near the top of the stem (bulrush).
      const top = p;
      m.tube([{ p: add(top, mul(d, -0.28)), r: 0.018 }, { p: add(top, mul(d, -0.06)), r: 0.02 }, { p: top, r: 0.004 }], 5, [0.2, 0.12, 0.06], -1, () => 0.5);
    }
    if (flowers) {
      const hue = r();
      const petal = hue < 0.4 ? [0.85, 0.8, 0.2] : hue < 0.7 ? [0.85, 0.85, 0.82] : hue < 0.88 ? [0.5, 0.25, 0.7] : [0.8, 0.2, 0.2];
      const s = 0.03 + 0.02 * r();
      const up = norm(add(d, [0, 1, 0]));
      const ax = perp(up), ay = cross(up, ax);
      // Daisies have many narrow rays round a yellow eye, the others five broad petals.
      const rays = hue >= 0.4 && hue < 0.7, ring = q === 0 ? (rays ? 13 : 5) : rays ? 7 : 5;
      for (let k = 0; k < ring; k++) {
        const a = ((k + 0.25 * r()) / ring) * 6.283, out = add(mul(ax, Math.cos(a)), mul(ay, Math.sin(a)));
        leafBlade(m, add(p, mul(out, s * 0.15)), norm(add(out, mul(up, rays ? 0.12 : 0.5))), up, s, rays ? 0.34 : 0.95, -22, mul(petal, 0.85 + 0.2 * r()), 0.5, 1, q === 0 ? 3 : 1, 0.2, rays ? 0.25 : -0.35);
      }
      const eye = rays ? [0.75, 0.5, 0.06] : [0.4, 0.33, 0.06];
      m.tube([{ p: add(p, mul(up, -0.1 * s)), r: s * 0.26 }, { p: add(p, mul(up, 0.12 * s)), r: s * 0.24 }, { p: add(p, mul(up, 0.22 * s)), r: s * 0.05 }], q === 0 ? 6 : 4, eye, -2, () => 0.5, 1);
    }
  }
  return m.done();
}

/** Low plants between the grasses: a rosette of broad leaves, a patch of three-leaved clover, an upright one in flower. */
function herb(seed, variant, q) {
  const r = rng(seed), m = new Mesh(), fewer = q === 0 ? 1 : 0.5;
  const stem = (from, to, thick, col) => m.tube([{ p: from, r: thick }, { p: to, r: thick * 0.6 }], 3, col, -2, (p) => 0.35 * Math.max(0, p[1]), 0.8);
  if (variant === 0) for (let k = 0; k < 11 * fewer; k++) {
    const a = k * 2.4 + r() * 0.3, rise = 0.35 + 0.5 * (k / 11) + 0.2 * r(), dir = norm([Math.cos(a), rise, Math.sin(a)]);
    leafBlade(m, [Math.cos(a) * 0.01, 0, Math.sin(a) * 0.01], dir, norm([-Math.cos(a) * rise, 1, -Math.sin(a) * rise]), 0.13 + 0.12 * r(), 0.42, -20, mul([0.075, 0.15, 0.04], 0.8 + 0.4 * r()), 0.15, 0.6 + 0.4 * r(), q === 0 ? 4 : 2, 0.35, 0.5);
  }
  if (variant === 1) for (let k = 0; k < 20 * fewer; k++) {
    const a = r() * 6.283, d = 0.17 * Math.sqrt(r()), h = 0.06 + 0.09 * r(), foot = [Math.cos(a) * d, -0.01, Math.sin(a) * d], top = [foot[0] * 1.25, h, foot[2] * 1.25], col = mul([0.095, 0.15, 0.04], 0.8 + 0.45 * r());
    if (q === 0) stem(foot, top, 0.0016, [0.1, 0.17, 0.06]);
    for (let l = 0; l < 3; l++) { const w = a + l * 2.094; leafBlade(m, top, norm([Math.cos(w), 0.22, Math.sin(w)]), [0, 1, 0], 0.028 + 0.012 * r(), 0.95, -20, col, 0.12, 0.7 + 0.3 * r(), 1, 0.2, 0.1); }
  }
  if (variant === 2) for (let k = 0; k < 4; k++) {
    const a = r() * 6.283, d = 0.07 * r(), h = 0.3 + 0.25 * r(), foot = [Math.cos(a) * d, -0.01, Math.sin(a) * d], top = [foot[0] * 2 + (r() - 0.5) * 0.08, h, foot[2] * 2 + (r() - 0.5) * 0.08], hue = r();
    stem(foot, top, 0.003, [0.1, 0.16, 0.06]);
    const pairs = q === 0 ? 6 : 3;
    for (let i = 0; i < pairs; i++) for (const s of [0, Math.PI]) {
      const t = 0.12 + (0.7 * i) / pairs, w = i * 1.57 + s, at = add(mul(foot, 1 - t), mul(top, t));
      leafBlade(m, at, norm([Math.cos(w), 0.55, Math.sin(w)]), [0, 1, 0], 0.085 * (1.15 - t * 0.7), 0.36, -22, mul([0.085, 0.165, 0.05], 0.8 + 0.4 * r()), 0.3 * t, 0.55 + 0.45 * t, 1, 0.25, 0.3);
    }
    const petal = hue < 0.35 ? [0.42, 0.2, 0.62] : hue < 0.65 ? [0.8, 0.66, 0.1] : [0.82, 0.8, 0.76];
    for (let f = 0; f < (q === 0 ? 14 : 6); f++) { const w = f * 2.4, t = f / 14, p = add(top, [Math.cos(w) * 0.018 * (1.1 - t), (t - 0.75) * 0.1, Math.sin(w) * 0.018 * (1.1 - t)]); leafBlade(m, p, norm([Math.cos(w), 0.5, Math.sin(w)]), [0, 1, 0], 0.022, 0.7, -22, petal, 0.3, 0.95, 1, 0.2, 0.2); }
  }
  return m.done();
}
/** Grass in seed: a tuft of blades with taller stalks over it, each ending in a loose head. */
function seedingGrass(seed, variant, q) {
  const tuft = blades(seed, q, false, false, { count: 22, spread: 0.13, height: 0.42, width: 0.006, arch: 0.45, droop: 1.3, low: [0.1, 0.13, 0.04], high: [0.27, 0.27, 0.11], dryTip: 0.5 }), r = rng(seed + 5), m = new Mesh();
  const stalks = q === 0 ? 9 : 4, straw = [[0.36, 0.3, 0.15], [0.33, 0.23, 0.17], [0.4, 0.36, 0.21]][variant];
  for (let k = 0; k < stalks; k++) {
    const a = r() * 6.283, lean = 0.12 + 0.22 * r(), h = 0.6 + 0.35 * r(), way = [Math.cos(a), 0, Math.sin(a)], at = (t) => [way[0] * (0.05 + lean * t * t * h), h * t, way[2] * (0.05 + lean * t * t * h)], sway = (p) => 0.75 * (p[1] / h) ** 2;
    m.tube([0, 0.4, 0.75, 1].map((t) => ({ p: at(t), r: 0.0022 * (1.1 - 0.6 * t) })), 3, mul(straw, 0.8), -2, sway, 0.85);
    // Spikelets, close to the stalk in one kind and in a loose spray in another.
    const grains = q === 0 ? 14 : 6, wide = [0.25, 0.7, 1.1][variant];
    for (let g = 0; g < grains; g++) { const t = 0.74 + (0.26 * g) / grains, w = g * 2.4, d = norm([Math.cos(w) * wide, 1, Math.sin(w) * wide]); leafBlade(m, at(t), d, norm([Math.cos(w), -0.2, Math.sin(w)]), (q === 0 ? 0.034 : 0.05) * (1.2 - 0.6 * (g / grains)), 0.2, -22, mul(straw, 0.85 + 0.4 * r()), 0.75 * t * t, 0.95, 1, 0.3, 0.2); }
  }
  const more = m.done(), all = new Float32Array(tuft.length + more.length);
  all.set(tuft); all.set(more, tuft.length);
  return all;
}

// ---------------------------------------------------------------------------
// Sea life and small animals. Shapes are built from a few primitives: tubes,
// ellipsoids, discs and flat strips.

const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const mix3 = (a, b, t) => add(mul(a, 1 - t), mul(b, t));

/** One flat triangle. Normals follow the winding; thin parts are lit from both sides. */
function tri(m, a, b, c, col, tile, sway, shade = 1) {
  const n = norm(cross(sub(b, a), sub(c, a)));
  for (const p of [a, b, c]) m.push(p, n, 0, 0, typeof col === 'function' ? col(p) : col, tile, typeof sway === 'function' ? sway(p) : sway, typeof shade === 'function' ? shade(p) : shade);
}
/** An ellipsoid about c. Pass a function as colour or sway to vary them over the surface. */
export function ball(m, c, rad, col, tile, sway, rings = 4, sides = 6, shade = 1) {
  rings = fewer(rings, 3); sides = fewer(sides, 4);
  const at = (i, k) => {
    const th = (i / rings) * Math.PI, ph = (k / sides) * Math.PI * 2;
    const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    return { p: [c[0] + d[0] * rad[0], c[1] + d[1] * rad[1], c[2] + d[2] * rad[2]], n: norm([d[0] / rad[0], d[1] / rad[1], d[2] / rad[2]]) };
  };
  for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) {
    const a = at(i, k), b = at(i, k + 1), d = at(i + 1, k), e = at(i + 1, k + 1);
    for (const v of [a, b, d, b, e, d]) {
      m.push(v.p, v.n, 0, 0, typeof col === 'function' ? col(v.p, v.n) : col, tile, typeof sway === 'function' ? sway(v.p) : sway, typeof shade === 'function' ? shade(v.p) : shade);
    }
  }
}
/** A smooth closed form: at(t, a) gives the point t of the way from foot to crown at angle a; colour(t, a) its colour. */
export function turned(m, at, rows, sides, colour, tile, sway = () => 0, shade = () => 1) {
  rows = fewer(rows, 4); sides = fewer(sides, 5);
  const grid = [];
  for (let i = 0; i <= rows; i++) for (let k = 0; k < sides; k++) {
    const t = i / rows, a = (k / sides) * Math.PI * 2, e = 0.02;
    const p = at(t, a), up = sub(at(Math.min(1, t + e), a), at(Math.max(0, t - e), a)), round = sub(at(t, a + e), at(t, a - e));
    let n = cross(up, round);
    n = dot(n, n) < 1e-14 ? [0, 1, 0] : norm(n);
    grid.push({ p, n, t, a });
  }
  const put = (g) => m.push(g.p, g.n, g.p[0], g.p[2], colour(g.t, g.a), tile, sway(g.p), shade(g.t, g.a));
  for (let i = 0; i < rows; i++) for (let k = 0; k < sides; k++) {
    const a = grid[i * sides + k], b = grid[i * sides + ((k + 1) % sides)], c = grid[(i + 1) * sides + k], d = grid[(i + 1) * sides + ((k + 1) % sides)];
    for (const g of [a, c, b, b, c, d]) put(g);
  }
}
/** A thick disc about c facing along axis, with a wavy rim. Coral tables and plates, leather coral. */
function disc(m, c, axis, R, thick, col, tile, q, wave, sway = 0) {
  const e1 = perp(axis), e2 = cross(axis, e1);
  // Near, there are enough sides to draw each ruffle as a curve and not as a fold.
  const sides = q === 0 ? Math.max(22, wave.ruffle ? wave.ruffles * 7 : 0) : q === 1 ? Math.max(18, wave.ruffle ? wave.ruffles * 3 : 0) : 9, rings = q === 0 ? 3 : q === 1 ? 2 : 1;
  const point = (i, k, side) => {
    const t = i / rings, a = (k / sides) * Math.PI * 2;
    const rad = R * t * (1 + wave.lobe * Math.sin(a * wave.lobes + wave.phase) + 0.5 * wave.lobe * Math.sin(a * (wave.lobes * 2 + 1)));
    const lift = wave.cup * t * t * R + wave.ruffle * t * t * Math.sin(a * wave.ruffles + wave.phase);
    return add(add(add(c, mul(e1, Math.cos(a) * rad)), mul(e2, Math.sin(a) * rad)), mul(axis, lift + side * thick * 0.5 * (1 - 0.6 * t)));
  };
  // Smooth on both faces, with ribs raying out underneath and a pale growing rim.
  const across = fewer(sides * (q === 0 && R > 0.7 && sides < 90 ? 2 : 1), 7), dense = fewer(q === 0 && R > 0.2 ? (R > 0.7 ? 9 : 7) : rings, 1);
  const at = (t, k, side) => point(t * rings, (k / across) * sides, side), swayOf = typeof sway === 'function' ? sway : () => sway;
  const put = (t, k, side) => {
    const e = 0.03, p = at(t, k, side), out = sub(at(Math.min(1, t + e), k, side), at(Math.max(0, t - e), k, side)), round = sub(at(Math.max(t, e), k + e, side), at(Math.max(t, e), k - e, side));
    let n = norm(cross(out, round));
    if (dot(n, axis) * side < 0) n = mul(n, -1);
    const rib = side < 0 ? 0.62 + 0.14 * (k % 2) : 1, lip = 1 + 0.55 * Math.max(0, t - 0.75) * 4 * 0.6;
    m.push(p, n, p[0], p[2], mul(col, rib * lip), side > 0 && wave.thicket ? -34 : tile, swayOf(p), side < 0 ? 0.55 + 0.25 * t : 0.75 + 0.25 * t);
  };
  for (const side of [1, -1]) for (let i = 0; i < dense; i++) for (let k = 0; k < across; k++) {
    const a = i / dense, b = (i + 1) / dense;
    put(a, k, side); put(b, k, side); put(b, k + 1, side);
    if (i > 0) { put(a, k, side); put(b, k + 1, side); put(a, k + 1, side); }
  }
  for (let k = 0; k < across; k++) {
    const a = at(1, k, 1), b = at(1, k + 1, 1), d = at(1, k, -1), e = at(1, k + 1, -1), pale = mul(col, 1.33);
    tri(m, a, d, b, pale, tile, swayOf(a)); tri(m, b, d, e, pale, tile, swayOf(b));
  }
}
/** A flat strip that tapers at both ends and droops, with rippled edges: a kelp blade. */
/** A long soft blade with frilled edges. Its uv.y starts at 2, which tells the shaders it is seaweed and not grass. */
function ribbon(m, base, along, across, len, wide, segs, colA, colB, swayAt, ruffle, phase, columns = 2) {
  segs = fewer(segs, 2); columns = fewer(columns, 2);
  const flat = norm(cross(along, across)), rows = [];
  let p = base, d = along;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = wide * Math.max(0.12, Math.sin(Math.PI * Math.min(0.96, 0.1 + t)) ** 0.8), row = [];
    for (let k = 0; k <= columns; k++) {
      // The frill grows toward the edges, and the two edges are out of step.
      const x = (k / columns) * 2 - 1, wave = ruffle * x * x * Math.sin(t * len * 19 + phase + x * 1.7) * Math.min(1, t * 3);
      row.push({ p: add(add(p, mul(across, w * x)), mul(flat, wave - 0.25 * w * (1 - x * x))), x, t, y: 2 + t * len });
    }
    rows.push(row);
    p = add(p, mul(d, len / segs));
    d = norm(add(d, [0, -0.1, 0]));
  }
  const normal = (i, k) => norm(cross(sub(rows[Math.min(segs, i + 1)][k].p, rows[Math.max(0, i - 1)][k].p), sub(rows[i][Math.min(columns, k + 1)].p, rows[i][Math.max(0, k - 1)].p)));
  const put = (i, k) => { const v = rows[i][k]; m.push(v.p, normal(i, k), v.x, v.y, mix3(colA, colB, v.t), -2, swayAt(v.p, v.t), 0.55 + 0.45 * v.t); };
  for (let i = 0; i < segs; i++) for (let k = 0; k < columns; k++) for (const [a, b] of [[0, 0], [0, 1], [1, 0], [0, 1], [1, 1], [1, 0]]) put(i + a, k + b);
}

// Giant kelp: a holdfast gripping the rock, stipes that rise in a loose S,
// a gas float at the base of every blade, and a canopy lying out at the top.
const KELP_STIPE = [0.2, 0.13, 0.03], KELP_BLADE = [0.38, 0.23, 0.04], KELP_TIP = [0.52, 0.36, 0.08];
const KELP_HEIGHT = 9;
function kelp(seed, q) {
  const r = rng(seed), m = new Mesh();
  const reach = (y) => 2 + 1.5 * Math.pow(Math.max(0, y) / KELP_HEIGHT, 1.2);
  if (q < 2) for (let k = 0; k < (q === 0 ? 9 : 5); k++) {
    const a = (k / 9) * 6.283 + r(), out = 0.22 + 0.2 * r();
    m.tube([{ p: [0, 0.14, 0], r: 0.035 }, { p: [Math.cos(a) * out * 0.5, 0.1, Math.sin(a) * out * 0.5], r: 0.022 }, { p: [Math.cos(a) * out, -0.04, Math.sin(a) * out], r: 0.01 }], 3, mul(KELP_STIPE, 0.8), -1, () => 2);
  }
  const stipes = q === 0 ? 6 : q === 1 ? 4 : 2;
  for (let s = 0; s < stipes; s++) {
    const a = r() * 6.283, len = KELP_HEIGHT * (s < 2 ? 0.97 + 0.1 * r() : 0.5 + 0.5 * r()), wide = 0.1 + 0.2 * r();
    const segs = q === 0 ? 14 : q === 1 ? 7 : 4;
    const path = [];
    // At the surface a stipe turns over and trails along it.
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, up = len * t, over = Math.max(0, up - KELP_HEIGHT * 0.86);
      const bend = Math.sin(t * Math.PI * 1.4 + a) * 0.55 * t + wide * Math.min(1, t * 3), trail = 1.4 * over;
      path.push({ p: [Math.cos(a) * bend + Math.cos(a + 0.8) * trail, up - over * 0.72, Math.sin(a) * bend + Math.sin(a + 0.8) * trail], r: 0.021 * (1 - 0.5 * t) + 0.005 });
    }
    m.tube(path, q === 0 ? 7 : 3, KELP_STIPE, -1, (pt) => reach(pt[1]));
    const blades = q === 0 ? 26 : q === 1 ? 12 : 5;
    const grow = q === 0 ? 1 : q === 1 ? 1.3 : 2;
    for (let b = 0; b < blades; b++) {
      const t = 0.1 + 0.9 * ((b + r() * 0.6) / blades);
      const f = t * segs, i0 = Math.min(segs - 1, Math.floor(f)), u = f - i0;
      const at = add(mul(path[i0].p, 1 - u), mul(path[i0 + 1].p, u));
      const up = norm(sub(path[i0 + 1].p, path[i0].p));
      const ang = b * 2.4 + r();
      const out = [Math.cos(ang), 0, Math.sin(ang)];
      const canopy = t > 0.86;
      const along = norm(add(mul(up, canopy ? 0.15 : 0.35 + 0.5 * r()), mul(out, canopy ? 1 : 0.75)));
      const across = norm(cross(along, cross(out, [0, 1, 0]).every((v) => v === 0) ? [1, 0, 0] : norm(cross(out, [0, 1, 0]))));
      if (q === 0) ball(m, at, [0.04, 0.06, 0.04], [0.3, 0.2, 0.05], -31, reach(at[1]), 4, 7);
      ribbon(m, at, along, across, (0.75 + 0.65 * r()) * (0.6 + 0.4 * Math.min(1, t * 3)) * grow, (0.034 + 0.022 * r()) * grow, q === 0 ? 14 : q === 1 ? 5 : 2,
        mul(KELP_BLADE, 0.85 + 0.3 * r()), KELP_TIP, (v, tt) => reach(v[1]) + 0.25 * tt, q === 2 ? 0 : 0.03, r() * 6.28, q === 0 ? 4 : 2);
    }
  }
  return m.done();
}

const TABLE_COLOURS = [[0.58, 0.44, 0.22], [0.42, 0.52, 0.3], [0.62, 0.46, 0.36], [0.55, 0.5, 0.3]];
const REEF_COLOURS = [[0.8, 0.36, 0.24], [0.68, 0.26, 0.5], [0.85, 0.66, 0.2], [0.36, 0.62, 0.38], [0.88, 0.5, 0.56], [0.62, 0.5, 0.3], [0.52, 0.36, 0.68]];
/** Table coral: a short trunk under one wide flat plate. */
function tableCoral(seed, q) {
  const r = rng(seed), m = new Mesh(), col = pick(r, TABLE_COLOURS);
  const R = 0.8 + 0.5 * r(), h = 0.4 + 0.3 * r();
  m.tube([{ p: [0, -0.05, 0], r: 0.13 }, { p: [0.04, h * 0.6, 0], r: 0.08 }, { p: [0, h, 0], r: 0.16 }], q === 0 ? 6 : 4, mul(col, 0.8), -7, () => 0);
  disc(m, [0, h, 0], norm([(r() - 0.5) * 0.15, 1, (r() - 0.5) * 0.15]), R, 0.06, col, -7, q, { lobe: 0.07, lobes: 5 + Math.floor(r() * 3), phase: r() * 6, cup: 0.12, ruffle: 0.02, ruffles: 9, thicket: true });
  // The top is a thicket of short upright fingers, longest and palest toward the rim.
  if (q < 2) for (let i = 0, count = q === 0 ? 620 : 150; i < count; i++) {
    const t = Math.sqrt((i + 0.5) / count) * 0.97, a = i * 2.39996 + 0.3 * r(), out = R * t, long = (0.045 + 0.05 * r()) * (0.6 + 0.7 * t) * (q === 0 ? 1 : 1.6), w = q === 0 ? 0.012 + 0.005 * r() : 0.022;
    const foot = [Math.cos(a) * out, h + 0.12 * t * t * R + 0.02, Math.sin(a) * out], lean = [Math.cos(a) * 0.5 * t + 0.3 * (r() - 0.5), 1, Math.sin(a) * 0.5 * t + 0.3 * (r() - 0.5)], tip = add(foot, mul(norm(lean), long));
    m.tube([{ p: foot, r: w }, { p: mix3(foot, tip, 0.75), r: w * 0.8 }, { p: tip, r: w * 0.25 }], q === 0 ? 5 : 3, col, -7, () => 0, 1, (p, k) => mul(col, 1 + 0.9 * k));
  }
  return m.done();
}
/** Plate coral: tilted plates stacked in a whorl, like lettuce. */
function plateCoral(seed, q) {
  const r = rng(seed), m = new Mesh(), col = pick(r, REEF_COLOURS);
  const plates = q === 0 ? 11 : q === 1 ? 5 : 3;
  for (let i = 0; i < plates; i++) {
    const a = i * 2.4 + r(), y = 0.12 + 0.55 * (i / plates), out = 0.12 + 0.18 * r();
    const c = [Math.cos(a) * out, y, Math.sin(a) * out];
    const axis = norm([Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7]);
    disc(m, c, axis, 0.3 + 0.25 * r(), 0.04, mul(col, 0.85 + 0.3 * r()), -7, q, { lobe: 0.12, lobes: 3, phase: r() * 6, cup: 0.25, ruffle: 0.05, ruffles: 7 });
  }
  return m.done();
}
/** Pillar coral: upright columns with rounded tops. */
function pillarCoral(seed, q) {
  const r = rng(seed), m = new Mesh(), col = pick(r, [[0.55, 0.47, 0.3], [0.5, 0.42, 0.24], [0.6, 0.5, 0.36]]);
  const count = q === 2 ? 3 : 5 + Math.floor(r() * 5);
  for (let i = 0; i < count; i++) {
    const a = r() * 6.28, d = 0.3 * Math.sqrt(r()), h = 0.5 + 1.3 * r(), rad = 0.07 + 0.06 * r();
    const base = [Math.cos(a) * d, -0.05, Math.sin(a) * d];
    const top = add(base, [(r() - 0.5) * 0.15, h, (r() - 0.5) * 0.15]);
    // A column with lumps and shallow waists, closed by a dome.
    const turn = r() * 6.283, dome = 1 - (rad * 0.9) / h, along = sub(top, base);
    turned(m, (t, b) => {
      const t1 = t * (h + rad * 0.9) / h, cap = Math.max(0, (t - dome) / (1 - dome)), lump = 1 + 0.13 * Math.sin(t * 9 + turn) + 0.08 * Math.sin(3 * b + t * 14 + turn) + 0.05 * Math.sin(5 * b - t * 23);
      const w = rad * lump * (1.25 - 0.3 * t) * Math.sqrt(Math.max(0, 1 - cap * cap)), at = add(base, mul(along, t1));
      return [at[0] + Math.cos(b) * w, at[1], at[2] + Math.sin(b) * w];
    }, [22, 8, 3][q], [18, 8, 4][q], (t) => mul(col, 0.75 + 0.4 * t * t), -7, undefined, (t) => 0.5 + 0.5 * Math.min(1, t * 2));
  }
  return m.done();
}
/** Soft coral: a branching tree that bends with the swell, a ruffled leather coral, or a stand of sea whips. */
function softCoral(seed, variant, q) {
  const r = rng(seed), m = new Mesh();
  if (variant === 0) {
    const col = pick(r, [[0.75, 0.45, 0.55], [0.8, 0.6, 0.35], [0.55, 0.6, 0.75]]);
    return tree({ ...STAGHORN, height: 0.9, girth: 0.09, children: [4, 3, 2], lift: [0.2, 0.4, 0.3, 0.2], marine: true, sway: 0.5, bark: col }, seed, q);
  }
  if (variant === 1) {
    const col = pick(r, [[0.6, 0.55, 0.38], [0.5, 0.52, 0.35]]);
    m.tube([{ p: [0, -0.05, 0], r: 0.14 }, { p: [0, 0.25, 0], r: 0.1 }], q === 0 ? 6 : 4, col, -7, () => 2);
    disc(m, [0, 0.27, 0], [0, 1, 0], 0.45, 0.05, col, -7, q, { lobe: 0.05, lobes: 4, phase: r() * 6, cup: 0.1, ruffle: 0.12, ruffles: 11 }, 2.15);
    return m.done();
  }
  const col = pick(r, [[0.7, 0.25, 0.12], [0.75, 0.65, 0.2], [0.55, 0.2, 0.45]]);
  const whips = q === 0 ? 9 : q === 1 ? 5 : 3;
  for (let i = 0; i < whips; i++) {
    const a = r() * 6.28, len = 0.8 + 1.0 * r(), lean = 0.25 * r();
    const path = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4; path.push({ p: [Math.cos(a) * (0.05 + lean * t * t), len * t, Math.sin(a) * (0.05 + lean * t * t)], r: 0.016 * (1 - 0.7 * t) + 0.003 }); }
    m.tube(path, q === 0 ? 7 : 3, col, -7, (pt) => 2 + 0.5 * pt[1]);
  }
  return m.done();
}
/** Sponges: an open barrel, a cluster of tubes, or a lumpy ball. */
function sponge(seed, variant, q) {
  const r = rng(seed), m = new Mesh();
  const sides = q === 0 ? 10 : q === 1 ? 6 : 4;
  if (variant === 0) {
    const col = pick(r, [[0.62, 0.33, 0.25], [0.6, 0.42, 0.3]]), h = 0.7 + 0.5 * r();
    // Ribs run up the barrel and wander; the wall turns over at the lip and goes down inside.
    const ribs = 11 + Math.floor(r() * 6), turn = r() * 6.283;
    const rib = (t, a) => Math.abs(Math.sin((a * ribs) / 2 + 0.7 * Math.sin(t * 5 + turn)));
    const at = (t, a) => {
      const out = t < 0.72, s = out ? t / 0.72 : (1 - t) / 0.28, belly = 0.22 + 0.2 * Math.sin(0.35 + 1.75 * s) + 0.015 * Math.sin(3 * a + turn);
      const rad = out ? belly * (0.9 + 0.17 * rib(t, a)) : belly * (0.52 + 0.4 * s);
      return [Math.cos(a) * rad, (out ? h * s : h * (0.25 + 0.75 * s)) - 0.05 + 0.03 * s * Math.sin(2 * a + turn), Math.sin(a) * rad];
    };
    turned(m, at, q === 0 ? 14 : q === 1 ? 7 : 4, q === 0 ? ribs * 4 : q === 1 ? 14 : 7, (t, a) => mul(col, t < 0.72 ? 0.7 + 0.5 * rib(t, a) : 0.45), -28, undefined, (t) => (t < 0.72 ? 0.5 + 0.5 * Math.min(1, t * 2.5) : 0.15 + 0.7 * Math.max(0, 1 - (t - 0.72) / 0.14)));
    return m.done();
  }
  if (variant === 1) {
    const col = pick(r, [[0.5, 0.25, 0.55], [0.75, 0.6, 0.15], [0.3, 0.45, 0.6]]);
    for (let i = 0; i < (q === 2 ? 3 : 6); i++) {
      const a = r() * 6.28, d = 0.15 * r(), h = 0.5 + 0.8 * r();
      const base = [Math.cos(a) * d, -0.05, Math.sin(a) * d], top = add(base, [Math.cos(a) * 0.15, h, Math.sin(a) * 0.15]);
      // A tube with a soft uneven wall that turns over at the rim and goes down inside.
      const turn = r() * 6.283, run = sub(top, base);
      turned(m, (t, b) => {
        const outside = t < 0.7, k = outside ? t / 0.7 : 1 - ((t - 0.7) / 0.3) * 0.6, w = (outside ? 1 : 0.7) * (0.055 + 0.022 * k) * (1 + 0.1 * Math.sin(k * 11 + turn) + 0.06 * Math.sin(3 * b + k * 7 + turn)), at = add(base, mul(run, k));
        return [at[0] + Math.cos(b) * w, at[1], at[2] + Math.sin(b) * w];
      }, [20, 8, 4][q], [18, 8, 4][q], (t) => mul(col, t < 0.7 ? 0.65 + 0.5 * t : 0.4), -28, undefined, (t) => (t < 0.7 ? 0.5 + 0.7 * t : 0.4 * Math.max(0, 1 - (t - 0.7) * 3)));
    }
    return m.done();
  }
  const col = pick(r, [[0.75, 0.5, 0.12], [0.7, 0.3, 0.1]]);
  const lumps = q === 0 ? 5 : 2;
  for (let i = 0; i < lumps; i++) ball(m, [(r() - 0.5) * 0.3, 0.12 + 0.1 * r(), (r() - 0.5) * 0.3], [0.18 + 0.1 * r(), 0.14 + 0.08 * r(), 0.18 + 0.1 * r()], col, -28, 0, q === 0 ? 7 : 4, q === 0 ? 14 : sides);
  return m.done();
}
/** Sea anemone: a short column, an oral disc, and a ring of swaying tentacles. */
function anemone(seed, q) {
  const r = rng(seed), m = new Mesh();
  const [base, tip] = pick(r, [[[0.45, 0.2, 0.35], [0.85, 0.65, 0.75]], [[0.25, 0.45, 0.25], [0.7, 0.85, 0.55]], [[0.55, 0.35, 0.15], [0.9, 0.75, 0.4]]]);
  // A short fleshy column that spreads where it grips the rock, hidden under the tentacles.
  turned(m, (t, a) => { const rad = 0.17 - 0.09 * Math.sin(t * 2.2) + 0.03 * t; return [Math.cos(a) * rad, -0.03 + 0.12 * t, Math.sin(a) * rad]; }, q === 0 ? 5 : 2, q === 0 ? 16 : 7, (t) => mul(base, 0.6 + 0.3 * t), -28, undefined, (t) => 0.4 + 0.3 * t);
  disc(m, [0, 0.09, 0], [0, 1, 0], 0.13, 0.01, base, -2, q, { lobe: 0, lobes: 1, phase: 0, cup: 0, ruffle: 0, ruffles: 1 });
  const count = q === 0 ? 110 : q === 1 ? 26 : 9;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4, ring = 0.03 + 0.1 * Math.sqrt((i + 0.5) / count), len = 0.1 + 0.07 * r() + 0.5 * ring;
    const s0 = [Math.cos(a) * ring, 0.09, Math.sin(a) * ring];
    const out = norm([Math.cos(a) * ring * 11, 1, Math.sin(a) * ring * 11]);
    // Each arm bends its own way and swells just below the tip.
    const side = norm(cross(out, [Math.cos(a * 3.1), 0.2, Math.sin(a * 3.1)])), bend = 0.35 * len * (r() - 0.3);
    const path = (q === 0 ? [[0, 0.0125], [0.3, 0.0105], [0.6, 0.0085], [0.8, 0.0095], [0.92, 0.0105], [1, 0.004]] : [[0, 0.012], [0.5, 0.01], [1, 0.0075]]).map(([t, rad]) => ({ p: add(add(s0, mul(out, len * t)), add(mul(side, bend * t * t), [0, 0.02 * t, 0])), r: rad }));
    m.tube(path, q === 0 ? 6 : 3, base, -2, (pt) => 2 + 0.7 * Math.max(0, pt[1] - 0.09), 1, (p, t) => (t > 0.88 ? mix3(tip, [0.62, 0.3, 0.6], 0.5) : mix3(mul(base, 0.8), tip, t * t)));
  }
  return m.done();
}
/** Giant tube worms at a vent: white tubes with red plumes. */
function tubeWorms(seed, q) {
  const r = rng(seed), m = new Mesh();
  const count = q === 0 ? 22 : q === 1 ? 10 : 5;
  for (let i = 0; i < count; i++) {
    const a = r() * 6.28, d = 0.35 * Math.sqrt(r()), h = 0.4 + 1.1 * r(), lean = 0.2 * r();
    const base = [Math.cos(a) * d, -0.05, Math.sin(a) * d];
    const mid = add(base, [Math.cos(a) * lean * 0.4, h * 0.5, Math.sin(a) * lean * 0.4]);
    const top = add(base, [Math.cos(a) * lean, h, Math.sin(a) * lean]);
    m.tube([{ p: base, r: 0.03 }, { p: mid, r: 0.028 }, { p: top, r: 0.026 }], q === 0 ? 5 : 3, [0.72, 0.7, 0.63], -1, (pt) => 2 + 0.1 * pt[1]);
    ball(m, add(top, [0, 0.05, 0]), [0.035, 0.08, 0.035], [0.72, 0.06, 0.05], -2, (pt) => 2 + 0.1 * pt[1] + 0.15, 3, q === 0 ? 5 : 3);
  }
  return m.done();
}
/** Height of each chimney's mouth, so the viewer can put smoke and light there. */
export const VENT_TOP = [7, 3.2, 5];
/** A hydrothermal vent chimney: a rough column of sulphide with rusty bands and a hot mouth. */
function ventChimney(seed, variant, q) {
  const r = rng(seed), m = new Mesh();
  const H = VENT_TOP[variant], sides = q === 0 ? 8 : q === 1 ? 5 : 4;
  const rust = (p) => {
    const band = 0.5 + 0.5 * Math.sin(p[1] * 3.1 + Math.sin(p[0] * 9) * 1.5);
    return mix3([0.06, 0.055, 0.05], [0.28, 0.14, 0.06], band * band * 0.8);
  };
  const column = (base, h, rad, segs) => {
    const path = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      path.push({ p: add(base, [Math.sin(t * 5 + seed) * 0.12 * t, h * t, Math.cos(t * 4 + seed) * 0.12 * t]), r: rad * (1 - 0.55 * t) * (0.85 + 0.3 * r()) });
    }
    m.tube(path, sides, [0.08, 0.07, 0.06], -3, () => 0, 1, rust);
    const top = path[segs].p;
    disc(m, add(top, [0, 0.02, 0]), [0, 1, 0], path[segs].r * 0.8, 0.02, [1.0, 0.42, 0.1], -10, 2, { lobe: 0, lobes: 1, phase: 0, cup: 0, ruffle: 0, ruffles: 1 }, 0);
    return top;
  };
  column([0, -0.3, 0], H + 0.3, variant === 1 ? 0.9 : 0.7, q === 0 ? 9 : 5);
  // Smaller spires around the main one.
  const spires = variant === 2 ? 5 : variant === 1 ? 3 : 2;
  for (let i = 0; i < (q === 2 ? 1 : spires); i++) {
    const a = r() * 6.28, d = 0.6 + 0.6 * r();
    column([Math.cos(a) * d, -0.2, Math.sin(a) * d], H * (0.3 + 0.4 * r()), 0.3 + 0.2 * r(), q === 0 ? 5 : 3);
  }
  // Glowing seams near the base, where hot fluid seeps through the crust.
  if (q === 0) for (let i = 0; i < 6; i++) {
    const a = r() * 6.28, y = 0.2 + H * 0.3 * r();
    ball(m, [Math.cos(a) * 0.62, y, Math.sin(a) * 0.62], [0.06, 0.1, 0.06], [1.0, 0.35, 0.08], -10, 0, 3, 4, 0.5);
  }
  return m.done();
}
/** One puff of vent smoke: a lumpy ball. The viewer sends a stream of them up from each mouth. */
function ventSmoke(variant, q) {
  const r = rng(variant * 7 + 3), m = new Mesh();
  const col = variant === 2 ? [0.45, 0.45, 0.42] : [0.03, 0.028, 0.03];
  const lumps = [];
  for (let i = 0; i < 7; i++) lumps.push({ d: norm([r() - 0.5, r() - 0.5, r() - 0.5]), a: 0.15 + 0.2 * r() });
  const rings = q === 0 ? 5 : 3, sides = q === 0 ? 8 : 5;
  const at = (i, k) => {
    const th = (i / rings) * Math.PI, ph = (k / sides) * Math.PI * 2;
    const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    let rad = 0.8;
    for (const l of lumps) rad += l.a * Math.max(0, dot(d, l.d));
    return { p: mul(d, rad), n: d };
  };
  for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) {
    const a = at(i, k), b = at(i, k + 1), c = at(i + 1, k), e = at(i + 1, k + 1);
    for (const v of [a, b, c, b, e, c]) m.push(v.p, v.n, 0, 0, col, -9, 0, 1);
  }
  return m.done();
}
/** Jellyfish: a ribbed translucent dome with scalloped lappets, frilled oral arms, and sinuous trailing tentacles. */
function jellyfish(variant, q) {
  const r = rng(variant * 31 + 5), m = new Mesh();
  const glow = variant === 2;
  const tile = glow ? -16 : -13;
  const col = [[0.66, 0.72, 0.86], [0.85, 0.42, 0.14], [0.22, 0.72, 1.0]][variant];
  const core = [[0.82, 0.56, 0.72], [0.92, 0.62, 0.28], [0.55, 0.9, 1.0]][variant];
  const rows = q === 0 ? 14 : q === 1 ? 8 : 5, sides = q === 0 ? 28 : q === 1 ? 14 : 8;
  // Sculpted umbrella bell with subtle radial lobes and inward-curled scalloped margin.
  turned(m, (t, a) => {
    const phi = t * Math.PI * 0.58, lobe = 1 + 0.045 * Math.cos(a * 8) * Math.sin(phi * 1.4);
    const rad = 0.33 * Math.sin(phi) * lobe + 0.003;
    const y = 0.27 * Math.cos(phi) - 0.03 * Math.sin(phi * 2) * (1 - 0.5 * Math.cos(a * 8));
    return [Math.cos(a) * rad, y, Math.sin(a) * rad];
  }, rows, sides, (t, a) => mix3(core, col, Math.min(1, t * 1.35 + 0.1 * Math.cos(a * 8))), tile, () => 1, (t) => (glow ? 0.65 + 0.35 * t : 0.7 + 0.3 * t));
  // Inner gonad / subumbrella dome for translucent layered depth.
  if (q < 2) turned(m, (t, a) => {
    const phi = t * Math.PI * 0.52, rad = 0.22 * Math.sin(phi) * (1 + 0.08 * Math.cos(a * 4)) + 0.002;
    return [Math.cos(a) * rad, 0.2 * Math.cos(phi) + 0.01, Math.sin(a) * rad];
  }, q === 0 ? 8 : 4, q === 0 ? 18 : 8, (t) => mul(core, 0.75 + 0.25 * (1 - t)), tile, () => 1, () => (glow ? 0.95 : 0.65));
  const tentacles = q === 0 ? 22 : q === 1 ? 10 : 5;
  for (let i = 0; i < tentacles; i++) {
    const a = (i / tentacles) * 6.283, len = (variant === 1 ? 1.9 : 1.05) * (0.7 + 0.5 * r());
    const s0 = [Math.cos(a) * 0.29, -0.02, Math.sin(a) * 0.29];
    const segs = q === 0 ? 9 : 4, path = [], phase = r() * 6.28;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, wave = 0.05 * Math.sin(t * 7 + phase) * t;
      path.push({ p: add(s0, [(-Math.cos(a) * 0.07 + Math.sin(a) * wave) * t, -len * t, (-Math.sin(a) * 0.07 - Math.cos(a) * wave) * t]), r: 0.0055 * (1 - 0.65 * t) + 0.001 });
    }
    m.tube(path, q === 0 ? 4 : 3, mul(col, 1.1), tile, (p) => 2 + Math.min(1, -p[1] / len), glow ? 0.85 : 1);
  }
  // Four ribbon-like frilled oral arms descending from the center.
  if (variant !== 2 && q < 2) for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + 0.4, armLen = variant === 1 ? 1.1 : 0.78;
    ribbon(m, [Math.cos(a) * 0.04, 0.03, Math.sin(a) * 0.04], [Math.cos(a) * 0.08, -1, Math.sin(a) * 0.08], [-Math.sin(a), 0, Math.cos(a)], armLen, 0.065, q === 0 ? 12 : 5, core, mul(col, 0.85), (_, t) => 2 + t * 0.85, 0.45, i * 1.7, 2);
  }
  return m.done();
}
/** A crab, facing +z so that it walks sideways along x. Sculpted carapace, articulated curved legs, and chelae pincers. */
function crab(variant, q) {
  const m = new Mesh();
  const col = [[0.64, 0.16, 0.07], [0.58, 0.46, 0.3], [0.84, 0.8, 0.72]][variant];
  const belly = mul(col, 0.72), dark = mul(col, 0.45);
  // Sculpted trapezoidal notched carapace (wider in front with subtle marginal serrations).
  turned(m, (t, a) => {
    const phi = t * Math.PI, ca = Math.cos(a), sa = Math.sin(a), s = Math.sin(phi), y0 = Math.cos(phi);
    const frontW = 1 + 0.16 * Math.max(0, sa), notch = 1 + 0.04 * Math.cos(a * 10) * Math.max(0, sa);
    const dome = y0 > 0 ? 0.052 * y0 : 0.032 * y0;
    return [ca * 0.13 * s * frontW * notch, 0.088 + dome + 0.008 * Math.cos(ca * 5) * Math.max(0, y0), sa * 0.095 * s * (sa < 0 ? 0.88 : 1)];
  }, q === 0 ? 10 : 5, q === 0 ? 22 : 10, (t, a) => (Math.cos(t * Math.PI) > 0 ? mul(col, 0.82 + 0.34 * Math.sin(t * Math.PI) + 0.1 * Math.cos(a * 6)) : belly), -12, () => 0);
  for (const side of [-1, 1]) {
    // Four articulated walking legs (coxa -> merus -> carpus -> propodus -> pointed dactyl tip).
    for (let i = 0; i < 4; i++) {
      const z = -0.062 + 0.038 * i, fan = (i - 1.5) * 0.035, reach = i === 3 ? 0.92 : 1;
      const pts = [
        { p: [side * 0.1, 0.078, z], r: 0.015 },
        { p: [side * 0.185 * reach, 0.132, z + fan * 0.7], r: 0.014 },
        { p: [side * 0.245 * reach, 0.115, z + fan * 1.1], r: 0.011 },
        { p: [side * 0.285 * reach, 0.055, z + fan * 1.4], r: 0.008 },
        { p: [side * 0.305 * reach, 0.0, z + fan * 1.6], r: 0.0025 },
      ];
      m.tube(pts, q === 0 ? 6 : 3, mul(col, 0.88), -12, (p) => (Math.abs(p[0]) > 0.115 ? 1 : 0), 1, (p, u) => mix3(col, dark, u * 0.45));
    }
    // Muscular cheliped arm and curved dual-finger pincer (propodus + movable dactyl).
    const shoulder = [side * 0.085, 0.082, 0.07], elbow = [side * 0.155, 0.105, 0.135], wrist = [side * 0.125, 0.105, 0.195];
    m.tube([{ p: shoulder, r: 0.017 }, { p: elbow, r: 0.02 }, { p: wrist, r: 0.024 }], q === 0 ? 7 : 4, col, -12, () => 0);
    // Fixed lower finger and curved upper pincer claw.
    m.tube([{ p: wrist, r: 0.026 }, { p: [side * 0.08, 0.095, 0.245], r: 0.022 }, { p: [side * 0.035, 0.085, 0.265], r: 0.005 }], q === 0 ? 7 : 4, mul(col, 1.08), -12, () => 0);
    m.tube([{ p: [side * 0.105, 0.115, 0.215], r: 0.014 }, { p: [side * 0.065, 0.122, 0.255], r: 0.011 }, { p: [side * 0.032, 0.104, 0.268], r: 0.003 }], q === 0 ? 6 : 3, dark, -12, () => 0);
    // Stalked compound eyes.
    if (q < 2) {
      m.tube([{ p: [side * 0.038, 0.115, 0.082], r: 0.0055 }, { p: [side * 0.044, 0.152, 0.096], r: 0.005 }], 5, col, -12, () => 0);
      ball(m, [side * 0.045, 0.158, 0.098], [0.0085, 0.009, 0.0085], [0.02, 0.02, 0.025], -12, 0, 4, 7);
    }
  }
  return m.done();
}
/** A fish body, nose along +x, with colour painted by position. Used for reef and deep fish. */
function fishBody(m, q, len, tall, thick, colOf, tile = -8) {
  const rings = q === 0 ? 9 : 5, sides = q === 0 ? 8 : 5;
  const radius = (t) => Math.sin(Math.PI * Math.min(1, t * 1.12)) + 0.03;
  const ring = (i) => {
    const t = i / rings, x = len * (0.5 - t), out = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const p = [x, Math.cos(a) * radius(t) * tall, Math.sin(a) * radius(t) * thick];
      out.push({ p, n: norm([0, Math.cos(a) / tall, Math.sin(a) / thick]) });
    }
    return out;
  };
  for (let i = 0; i < rings; i++) {
    const a = ring(i), b = ring(i + 1);
    for (let k = 0; k < sides; k++) for (const v of [a[k], b[k], a[k + 1], a[k + 1], b[k], b[k + 1]]) m.push(v.p, v.n, 0, 0, colOf(v.p), tile, 0, 1);
  }
}
const BIRDS = [
  { body: [0.92, 0.92, 0.9], wing: [0.6, 0.62, 0.66], tip: [0.05, 0.05, 0.05] },
  { body: [0.05, 0.05, 0.06], wing: [0.06, 0.06, 0.07], tip: [0.04, 0.04, 0.05] },
  { body: [0.4, 0.28, 0.16], wing: [0.34, 0.24, 0.14], tip: [0.15, 0.1, 0.06] },
];
/** A bird in flight, nose along +x. Sculpted aerodynamic fuselage, cambered multi-segment wings with primaries, and fanned tail. */
function bird(variant, q) {
  const m = new Mesh(), b = BIRDS[variant];
  const under = variant === 2 ? [0.74, 0.65, 0.52] : b.body;
  // Smooth aerodynamic torso -> neck -> head profile.
  turned(m, (t, a) => {
    const x = -0.24 + 0.56 * t, ca = Math.cos(a), sa = Math.sin(a);
    const body = Math.sin(Math.PI * Math.min(1, t * 1.12)) ** 0.72 * (t < 0.72 ? 0.072 : 0.052);
    const neck = t > 0.66 && t < 0.84 ? 0.72 : 1, head = t >= 0.84 ? 1.15 * Math.sin(Math.PI * Math.min(1, (t - 0.8) / 0.22)) ** 0.5 : 1;
    const r = Math.max(0.004, body * neck * head);
    const lift = t > 0.68 ? 0.032 * Math.sin(((t - 0.68) / 0.32) * Math.PI * 0.65) : 0;
    return [x, lift + sa * r * 0.92, ca * r];
  }, q === 0 ? 14 : 6, q === 0 ? 12 : 6, (t, a) => (Math.sin(a) < -0.15 ? under : b.body), -11, () => 0);
  // Sculpted beak (hooked on raptor variant 2) and dark eyes.
  m.tube([{ p: [0.31, 0.036, 0], r: 0.015 }, { p: [0.37, 0.03, 0], r: 0.008 }, { p: [0.41, variant === 2 ? 0.014 : 0.025, 0], r: 0.0015 }], q === 0 ? 6 : 3, variant === 1 ? [0.06, 0.06, 0.07] : [0.85, 0.64, 0.14], -11, () => 0);
  if (q === 0) for (const s of [-1, 1]) ball(m, [0.285, 0.046, s * 0.036], [0.009, 0.009, 0.006], [0.01, 0.01, 0.012], -11, 0, 3, 5);
  // Fanned tail feathers.
  const tSegs = q === 0 ? 6 : 3;
  for (let i = 0; i < tSegs; i++) {
    const u0 = (i / tSegs) * 2 - 1, u1 = ((i + 1) / tSegs) * 2 - 1;
    const r0 = 0.22 - 0.02 * u0 * u0, r1 = 0.22 - 0.02 * u1 * u1;
    tri(m, [-0.21, 0.005, u0 * 0.025], [-0.21 - r0, 0.008, u0 * 0.12], [-0.21 - r1, 0.008, u1 * 0.12], b.wing, -11, 0);
    tri(m, [-0.21, 0.005, u0 * 0.025], [-0.21 - r1, 0.008, u1 * 0.12], [-0.21, 0.005, u1 * 0.025], b.tip, -11, 0);
  }
  // Cambered swept airfoil wings with smooth spanwise taper & dihedral.
  const spanSegs = q === 0 ? 10 : 4, chordSegs = q === 0 ? 3 : 1;
  for (const s of [-1, 1]) {
    const reach = (p) => Math.min(1, Math.abs(p[2]) / 0.86) + 0.001;
    const pt = (u, v) => {
      const z = s * (0.045 + 0.82 * u);
      const lead = u < 0.45 ? 0.12 + 0.05 * (u / 0.45) : 0.17 - 0.22 * ((u - 0.45) / 0.55) ** 1.4;
      const chord = 0.2 * (u < 0.45 ? 1.0 - 0.08 * u : Math.max(0.14, 1 - 0.86 * ((u - 0.45) / 0.55) ** 1.35));
      const camber = 0.026 * Math.sin(Math.PI * v) * (1 - 0.65 * u) + 0.03 * Math.sin(Math.PI * u) * (1 - 0.3 * u);
      return [lead - chord * v, 0.015 + camber, z];
    };
    for (let i = 0; i < spanSegs; i++) for (let j = 0; j < chordSegs; j++) {
      const u0 = i / spanSegs, u1 = (i + 1) / spanSegs, v0 = j / chordSegs, v1 = (j + 1) / chordSegs;
      const col = u0 > 0.68 ? b.tip : b.wing;
      const a = pt(u0, v0), c = pt(u1, v0), d = pt(u0, v1), e = pt(u1, v1);
      tri(m, a, c, d, col, -11, reach); tri(m, d, c, e, col, -11, reach);
    }
  }
  return m.done();
}
/** A butterfly: scalloped curved forewings & hindwings with rich venation bands, segmented body, and clubbed antennae. */
function butterfly(variant, q) {
  const m = new Mesh();
  const [inner, mid, edge] = [
    [[0.96, 0.48, 0.04], [0.85, 0.32, 0.02], [0.04, 0.03, 0.025]],
    [[0.08, 0.48, 0.98], [0.04, 0.24, 0.72], [0.03, 0.05, 0.14]],
    [[0.96, 0.92, 0.54], [0.86, 0.76, 0.28], [0.35, 0.28, 0.12]],
  ][variant];
  m.tube([{ p: [0.024, 0.002, 0], r: 0.0045 }, { p: [0.008, 0.003, 0], r: 0.0055 }, { p: [-0.012, 0.001, 0], r: 0.0038 }, { p: [-0.03, -0.001, 0], r: 0.0018 }], q === 0 ? 6 : 3, [0.04, 0.035, 0.03], -14, () => 0);
  if (q === 0) for (const s of [-1, 1]) m.tube([{ p: [0.024, 0.003, s * 0.002], r: 0.0008 }, { p: [0.036, 0.011, s * 0.009], r: 0.0006 }, { p: [0.042, 0.015, s * 0.014], r: 0.0013 }], 4, [0.05, 0.04, 0.03], -14, () => 0);
  const segs = q === 0 ? 7 : 3;
  for (const s of [-1, 1]) {
    const reach = (p) => Math.min(1, Math.abs(p[2]) / 0.068);
    // Curved scalloped forewing fan + hindwing fan.
    const fan = (origin, a0, a1, radOf, colOf) => {
      for (let i = 0; i < segs; i++) {
        const u0 = i / segs, u1 = (i + 1) / segs, ang0 = a0 + (a1 - a0) * u0, ang1 = a0 + (a1 - a0) * u1;
        const r0 = radOf(u0), r1 = radOf(u1);
        const m0 = [origin[0] + Math.cos(ang0) * r0 * 0.55, 0.006, s * (0.003 + Math.sin(ang0) * r0 * 0.55)];
        const m1 = [origin[0] + Math.cos(ang1) * r1 * 0.55, 0.006, s * (0.003 + Math.sin(ang1) * r1 * 0.55)];
        const t0 = [origin[0] + Math.cos(ang0) * r0, 0.003, s * (0.003 + Math.sin(ang0) * r0)];
        const t1 = [origin[0] + Math.cos(ang1) * r1, 0.003, s * (0.003 + Math.sin(ang1) * r1)];
        tri(m, origin, m0, m1, inner, -14, reach);
        tri(m, m0, t0, t1, colOf(u0), -14, reach);
        tri(m, m0, t1, m1, colOf(u1), -14, reach);
      }
    };
    fan([0.012, 0.002, s * 0.003], 0.38, 1.92, (u) => (0.068 - 0.016 * u) * (0.94 + 0.06 * Math.sin(u * 18)), (u) => (u < 0.25 || u > 0.85 ? edge : mid));
    fan([-0.004, 0.001, s * 0.003], 1.55, 2.82, (u) => (0.048 - 0.01 * u) * (0.92 + 0.08 * Math.sin(u * 15)), (u) => (u > 0.72 ? edge : mid));
  }
  return m.done();
}
/** A dragonfly: compound-eye head, armored thorax, segmented iridescent abdomen, and four slender veined wings. */
function dragonfly(variant, q) {
  const m = new Mesh();
  const col = [[0.08, 0.48, 0.92], [0.12, 0.68, 0.24], [0.82, 0.14, 0.06]][variant];
  const dark = mul(col, 0.38);
  // Sculpted segmented abdomen & thorax.
  m.tube([
    { p: [0.028, 0.001, 0], r: 0.0075 }, { p: [0.012, 0.004, 0], r: 0.0095 }, { p: [-0.004, 0.001, 0], r: 0.0055 },
    { p: [-0.024, 0, 0], r: 0.0042 }, { p: [-0.048, -0.001, 0], r: 0.0036 }, { p: [-0.072, -0.002, 0], r: 0.003 }, { p: [-0.084, -0.002, 0], r: 0.0014 },
  ], q === 0 ? 8 : 4, col, -14, () => 0, 1, (p, u) => (Math.sin(u * 38) > 0.55 ? dark : col));
  // Large wraparound compound eyes.
  for (const s of [-1, 1]) ball(m, [0.036, 0.003, s * 0.005], [0.0085, 0.0085, 0.0075], [0.08, 0.22, 0.28], -14, 0, q === 0 ? 5 : 2, q === 0 ? 8 : 4);
  const wing = [0.76, 0.84, 0.92], vein = [0.32, 0.36, 0.4];
  const segs = q === 0 ? 5 : 2;
  for (const s of [-1, 1]) for (const [x0, len, sweep] of [[0.016, 0.074, 0.006], [0.002, 0.068, -0.008]]) {
    const reach = (p) => Math.min(1, Math.abs(p[2]) / len);
    for (let i = 0; i < segs; i++) {
      const u0 = i / segs, u1 = (i + 1) / segs;
      const w0 = 0.011 * Math.sin(Math.PI * Math.min(1, 0.14 + u0 * 0.84)), w1 = 0.011 * Math.sin(Math.PI * Math.min(1, 0.14 + u1 * 0.84));
      const z0 = s * (0.005 + len * u0), z1 = s * (0.005 + len * u1), c0 = x0 + sweep * u0, c1 = x0 + sweep * u1;
      const colW = i === segs - 1 ? vein : wing;
      tri(m, [c0 + w0 * 0.4, 0.005, z0], [c1 + w1 * 0.4, 0.005, z1], [c0 - w0, 0.004, z0], colW, -14, reach);
      tri(m, [c0 - w0, 0.004, z0], [c1 + w1 * 0.4, 0.005, z1], [c1 - w1, 0.004, z1], colW, -14, reach);
    }
  }
  return m.done();
}
/** Close beetles use tile -25. A positive sway value encodes a foot
 * number and the fraction of its displacement carried by this ring. */
function closeBeetle(variant) {
  const m = new Mesh();
  const dark = [0.021, 0.014, 0.012], leg = [0.065, 0.035, 0.019];
  const pigment = [[0.025, 0.032, 0.044], [0.035, 0.235, 0.097], [0.56, 0.055, 0.024]][variant];
  const shell = ([x, y, z]) => {
    const spot = variant === 2 && Math.sin(x * 300) * Math.sin(z * 300) > 0.5;
    return spot ? dark : mul(pigment, Math.min(1, y * 35));
  };
  ball(m, [-0.008, 0.019, 0], [0.033, 0.014, 0.024], dark, -25, 0, 6, 14);
  ball(m, [0.022, 0.022, 0], [0.015, 0.015, 0.021], mul(pigment, 0.47), -25, 0, 9, 18);
  ball(m, [0.039, 0.018, 0], [0.011, 0.01, 0.013], dark, -25, 0, 7, 14);
  // Cut a shallow groove along the centre of the two wing covers.
  const cover = m.v.length;
  ball(m, [-0.011, 0.023, 0], [0.032, 0.018, 0.026], shell, -25, 0, 18, 48);
  for (let j = cover; j < m.v.length; j += VERTEX_FLOATS) {
    const z = m.v[j + 2];
    m.v[j + 1] -= 0.002 * Math.exp(-((z / 0.0014) ** 2));
    m.v[j + 6] = m.v[j] + 0.011;
    m.v[j + 7] = z;
    m.v[j + 13] = 0.95;
  }
  for (const s of [-1, 1]) {
    ball(m, [0.041, 0.022, s * 0.0105], [0.004, 0.004, 0.003], [0.009, 0.007, 0.005], -25, 0, 5, 9);
    m.tube([{ p: [0.043, 0.02, s * 0.007], r: 0.0016 }, { p: [0.054, 0.027, s * 0.015], r: 0.001 },
      { p: [0.066, 0.024, s * 0.026], r: 0.0007 }, { p: [0.071, 0.021, s * 0.029], r: 0.0014 }], 5, leg, -25, () => 0);
    m.tube([{ p: [0.045, 0.015, s * 0.006], r: 0.003 }, { p: [0.054, 0.014, s * 0.004], r: 0.0006 }], 5, dark, -25, () => 0);
  }
  for (let i = 0; i < 6; i++) {
    const [x, z] = footRest(i);
    const joints = [
      { p: [x * 0.46 + 0.006, 0.016, z * 0.22], r: 0.0036 },
      { p: [x * 0.63, 0.014, z * 0.53], r: 0.003 },
      { p: [x * 0.89, 0.025, z * 0.78], r: 0.0026 },
      { p: [x, 0.003, z * 0.93], r: 0.0016 },
      { p: [x, 0.001, z], r: 0.0013 },
    ];
    const start = m.v.length;
    m.tube(joints, 6, leg, -25, () => 0);
    for (let j = start; j < m.v.length; j += VERTEX_FLOATS) {
      const weight = [0, 0.16, 0.47, 1, 1][Math.round(m.v[j + 7] / 0.7)];
      m.v[j + 12] = 2 * (i + 1) + weight;
      m.v[j + 6] = x;
      m.v[j + 7] = z;
    }
  }
  return m.done();
}

/** A beetle, nose along +x, with six legs marked to move. */
function beetle(variant, q) {
  if (q === 0) return closeBeetle(variant);
  const m = new Mesh();
  const shell = variant === 2 ? (p) => (Math.sin(p[0] * 300) * Math.sin(p[2] * 300) > 0.6 ? [0.02, 0.02, 0.02] : [0.75, 0.08, 0.04]) : [[0.03, 0.03, 0.035], [0.06, 0.3, 0.12]][variant];
  ball(m, [0, 0.022, 0], [0.035, 0.018, 0.025], shell, -12, 0, 3, 7);
  ball(m, [0.04, 0.018, 0], [0.012, 0.01, 0.012], [0.03, 0.03, 0.03], -12, 0, 2, 4);
  for (const s of [-1, 1]) for (const x of [0.02, 0.0, -0.02]) {
    m.tube([{ p: [x, 0.015, s * 0.02], r: 0.003 }, { p: [x + 0.004, 0.022, s * 0.038], r: 0.0025 }, { p: [x + 0.008, 0.0, s * 0.05], r: 0.002 }], 3, [0.03, 0.03, 0.03], -12, (p) => (Math.abs(p[2]) > 0.025 ? 1 : 0));
  }
  return m.done();
}
/** Deep sea fish with lights of their own: sculpted anglerfish with fang jaw, lanternfish, and dragonfish. */
function deepFish(variant, q) {
  const m = new Mesh();
  const lure = [0.35, 0.95, 1.0];
  if (variant === 0) {
    // Sculpted bulbous anglerfish body tapering cleanly to a rayed caudal tail.
    turned(m, (t, a) => {
      const x = 0.28 - 0.62 * t, r = (0.24 * Math.sin(Math.PI * Math.min(1, t ** 0.65)) + 0.025) * (1 - 0.35 * t);
      return [x, Math.sin(a) * r * 0.95, Math.cos(a) * r * 0.82];
    }, q === 0 ? 14 : 6, q === 0 ? 14 : 6, (t, a) => (Math.sin(a) < -0.2 ? [0.035, 0.03, 0.032] : [0.065, 0.05, 0.048]), -8, () => 0);
    // Underbite jaw arch with curved needle fangs.
    m.tube([{ p: [0.16, -0.06, -0.14], r: 0.024 }, { p: [0.35, -0.12, -0.08], r: 0.02 }, { p: [0.42, -0.13, 0], r: 0.022 }, { p: [0.35, -0.12, 0.08], r: 0.02 }, { p: [0.16, -0.06, 0.14], r: 0.024 }], q === 0 ? 7 : 4, [0.08, 0.04, 0.04], -8, () => 0);
    if (q === 0) for (let i = -3; i <= 3; i++) {
      const ang = i * 0.34, z = Math.sin(ang) * 0.11, x = 0.39 - Math.abs(i) * 0.028;
      m.tube([{ p: [x, -0.11, z], r: 0.008 }, { p: [x - 0.01, -0.015, z * 0.88], r: 0.0015 }], 4, [0.76, 0.72, 0.62], -8, () => 0);
    }
    // Rayed tail fin & pectoral fins.
    for (let i = -2; i <= 2; i++) tri(m, [-0.3, 0, 0], [-0.52, i * 0.075 + 0.03, 0.005 * i], [-0.52, i * 0.075 - 0.03, -0.005 * i], [0.045, 0.038, 0.04], -8, 0);
    for (const s of [-1, 1]) {
      tri(m, [0.02, -0.04, s * 0.16], [-0.08, 0.02, s * 0.28], [-0.1, -0.1, s * 0.25], [0.05, 0.04, 0.04], -8, 0);
      if (q === 0) ball(m, [0.22, 0.08, s * 0.125], [0.022, 0.022, 0.014], [0.22, 0.34, 0.36], -8, 0, 4, 6);
    }
    m.tube([{ p: [0.15, 0.21, 0], r: 0.009 }, { p: [0.33, 0.4, 0], r: 0.006 }, { p: [0.48, 0.33, 0], r: 0.004 }], q === 0 ? 6 : 3, [0.06, 0.05, 0.05], -8, () => 0);
    ball(m, [0.49, 0.31, 0], [0.038, 0.038, 0.038], lure, -17, 0, 5, 8, 2.6);
    return m.done();
  }
  if (variant === 1) {
    fishBody(m, q, 0.82, 0.135, 0.075, (p) => (p[1] > 0.04 ? [0.07, 0.09, 0.13] : [0.42, 0.46, 0.52]));
    tri(m, [-0.35, 0, 0], [-0.54, 0.15, 0], [-0.46, 0, 0], [0.1, 0.11, 0.14], -8, 0);
    tri(m, [-0.35, 0, 0], [-0.46, 0, 0], [-0.54, -0.15, 0], [0.1, 0.11, 0.14], -8, 0);
    tri(m, [0.04, 0.11, 0], [-0.12, 0.19, 0], [-0.16, 0.08, 0], [0.09, 0.1, 0.12], -8, 0);
    if (q === 0) for (const s of [-1, 1]) {
      ball(m, [0.3, 0.03, s * 0.052], [0.024, 0.024, 0.01], [0.15, 0.25, 0.32], -8, 0, 4, 6);
      for (let i = 0; i < 8; i++) ball(m, [0.28 - i * 0.08, -0.075, s * 0.045], [0.011, 0.011, 0.011], lure, -17, 0, 3, 5, 1.6);
    }
    return m.done();
  }
  fishBody(m, q, 1.65, 0.095, 0.062, () => [0.028, 0.03, 0.04]);
  tri(m, [-0.74, 0, 0], [-0.96, 0.13, 0], [-0.88, 0, 0], [0.04, 0.04, 0.05], -8, 0);
  tri(m, [-0.74, 0, 0], [-0.88, 0, 0], [-0.96, -0.13, 0], [0.04, 0.04, 0.05], -8, 0);
  m.tube([{ p: [0.72, -0.07, 0], r: 0.0055 }, { p: [0.76, -0.22, 0], r: 0.0045 }, { p: [0.72, -0.34, 0], r: 0.0035 }], 4, [0.05, 0.05, 0.05], -8, () => 0);
  ball(m, [0.72, -0.36, 0], [0.028, 0.028, 0.028], [1.0, 0.32, 0.25], -17, 0, 4, 6, 2.2);
  if (q === 0) for (const s of [-1, 1]) for (let i = 0; i < 9; i++) ball(m, [0.6 - i * 0.14, -0.055, s * 0.042], [0.01, 0.01, 0.01], lure, -17, 0, 3, 5, 1.3);
  return m.done();
}
/** On the sea floor: a sculpted five-armed sea star, a sinuous brittle star, or a spined sea urchin. */
function seaStar(variant, q) {
  const r = rng(variant * 13 + 1), m = new Mesh();
  if (variant === 2) {
    const col = [0.16, 0.045, 0.14];
    ball(m, [0, 0.05, 0], [0.072, 0.052, 0.072], col, -3, 0, q === 0 ? 6 : 3, q === 0 ? 12 : 6);
    for (let i = 0; i < (q === 0 ? 52 : 16); i++) {
      const y = 0.05 + 0.9 * (i / (q === 0 ? 52 : 16)), a = i * 2.39996, w = Math.sqrt(Math.max(0, 1 - y * y));
      const d = norm([Math.cos(a) * w, y, Math.sin(a) * w]);
      m.tube([{ p: add([0, 0.05, 0], mul(d, 0.06)), r: 0.0042 }, { p: add([0, 0.05, 0], mul(d, 0.18 + 0.04 * r())), r: 0.0009 }], 3, col, -1, () => 0);
    }
    return m.done();
  }
  const col = variant === 0 ? pick(r, [[0.88, 0.34, 0.08], [0.58, 0.14, 0.42], [0.18, 0.46, 0.82]]) : [0.46, 0.38, 0.32];
  const thin = variant === 1;
  ball(m, [0, 0.022, 0], thin ? [0.042, 0.016, 0.042] : [0.068, 0.036, 0.068], col, -3, 0, q === 0 ? 6 : 3, q === 0 ? 12 : 6);
  const segs = q === 0 ? 7 : 3;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + 0.12 * (r() - 0.5), len = thin ? 0.32 : 0.185, path = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, curl = thin ? Math.sin(t * 3.2 + i * 1.4) * 0.45 : Math.sin(t * 1.8 + i) * 0.12;
      const rad = (thin ? 0.0085 : 0.038 * (1 - 0.8 * t ** 0.85)) * (1 - 0.4 * (thin ? t : 0)) + 0.002;
      path.push({ p: [Math.cos(a + curl * t) * len * t, 0.024 - 0.014 * t + (thin ? 0 : 0.004 * Math.sin(t * 18)), Math.sin(a + curl * t) * len * t], r: rad });
    }
    m.tube(path, q === 0 ? 7 : 3, col, -3, () => 0, 1, (p, u) => mul(col, 0.78 + 0.34 * (1 - u)));
  }
  return m.done();
}
/** A firefly: a small beetle in flight with a lit tail. */
function firefly(q) {
  const m = new Mesh();
  m.tube([{ p: [0.008, 0, 0], r: 0.003 }, { p: [-0.004, 0, 0], r: 0.0035 }], 3, [0.06, 0.05, 0.04], -14, () => 0);
  ball(m, [-0.008, -0.001, 0], [0.006, 0.004, 0.004], [0.75, 1.0, 0.25], -18, 0, 2, 4, 3);
  for (const s of [-1, 1]) tri(m, [0.004, 0.002, s * 0.002], [0.0, 0.003, s * 0.014], [-0.006, 0.002, s * 0.003], [0.3, 0.28, 0.25], -14, (p) => (Math.abs(p[2]) > 0.003 ? 1 : 0));
  return m.done();
}

/** The model for one kind, variant and level of detail (0 near, 1 middle, 2 far). */
export function buildPlant(kind, variant, q) {
  const seed = kind * 7919 + variant * 104729 + 17;
  if (q === 3 && SPARED.has(kind)) {
    sparing = 0.5;
    try { return buildPlant(kind, variant, 0); } finally { sparing = 1; }
  }
  if (TREES[kind]) return q === 3 ? tree({ ...TREES[kind], part: 2 }, seed, 0) : tree(TREES[kind], seed, q);
  if (kind === 3) return palm(seed, q === 3 ? 0 : q);
  if (kind === 9) return cactus(seed, q);
  if (kind === 11) return boulder(seed, q);
  if (kind === 15) return blades(seed, q, false);
  if (kind === 16) return farTuft(seed, q);
  if (kind === 12) return blades(seed, q, false, false, { count: 26, spread: 0.35, height: 1.9, width: 0.011, arch: 0.08, stiff: 0.25, droop: 0.15, low: [0.1, 0.13, 0.05], high: [0.22, 0.27, 0.1], heads: 0.35 });
  if (kind === 14) return blades(seed, q, false, false, { count: 46, spread: 0.12, height: 0.62, width: 0.007, arch: 0.65, droop: 1.6, low: [0.18, 0.17, 0.07], high: [0.33, 0.3, 0.14], dryTip: 0.8 });
  if (kind === 17) return blades(seed, q, true);
  if (kind === 19) return coral(seed, variant, q);
  if (kind === 20) return blades(seed, q, false, true);
  if (kind === 21) return seaFan(seed, q);
  if (kind === 22) return fish(variant, q);
  if (kind === 18) return kelp(seed, q);
  const build = {
    23: () => tableCoral(seed, q), 24: () => plateCoral(seed, q), 25: () => pillarCoral(seed, q), 26: () => softCoral(seed, variant, q),
    27: () => sponge(seed, variant, q), 28: () => anemone(seed, q), 29: () => tubeWorms(seed, q), 30: () => ventChimney(seed, variant, q),
    31: () => ventSmoke(variant, q), 32: () => jellyfish(variant, q), 33: () => crab(variant, q), 34: () => reefFish(variant, q),
    35: () => turtle(variant, q), 36: () => bird(variant, q), 37: () => butterfly(variant, q), 38: () => dragonfly(variant, q),
    39: () => beetle(variant, q), 40: () => deepFish(variant, q), 41: () => seaStar(variant, q), 42: () => firefly(q),
    43: () => pebble(variant, q), 44: () => fallenStick(variant, q), 45: () => leafLitter(variant, q),
    46: () => herb(seed, variant, q), 47: () => seedingGrass(seed, variant, q), 48: () => fallenLog(variant, q), 49: () => stump(variant, q), 50: () => mushrooms(variant, q), 51: () => sapling(variant, q),
    52: () => ray(variant, q), 53: () => shark(variant, q), 54: () => octopus(variant, q), 55: () => floorDweller(variant, q), 56: () => gardenEels(variant, q),
    57: () => moss(seed, variant, q), 58: () => ivy(seed, variant, q), 10: () => fern(seed, variant, q),
  }[kind];
  return build ? build() : clump(CLUMPS[kind], seed, q);
}

// ---------------------------------------------------------------------------
// The leaf sheet: eight tiles drawn with the 2D canvas, then given mip levels
// by hand so thin leaves keep their cover and their colour far away.

const TILE = 512;
const DRAWN = 256; // tiles are laid out on a 256 grid and drawn at twice that

function drawLeaf(g, x, y, angle, len, wide, light, style = 'serrated') {
  g.save();
  g.translate(x, y); g.rotate(angle);
  const l = Math.round(92 + 154 * light);
  // Natural botanical chroma spread: sunlit warm yellow-greens to deep shaded blue-greens.
  const warm = Math.sin(x * 12.9898 + y * 78.233) * 0.5 + 0.5;
  const red = style === 'needle' ? 0.56 + 0.2 * warm : 0.72 + 0.25 * warm;
  const blue = style === 'needle' ? 0.66 + 0.24 * (1 - warm) : 0.58 + 0.22 * (1 - warm);
  const shape = () => {
    g.beginPath();
    if (style === 'lobed' && wide > 3) {
      // Sculpted oak-like lobed leaf silhouette.
      const lobes = 5;
      g.moveTo(0, 0);
      for (let i = 1; i <= lobes * 2; i++) {
        const t = i / (lobes * 2), env = Math.sin(Math.PI * Math.pow(t, 0.85));
        const rW = wide * env * (i % 2 ? 1.12 : 0.64);
        g.lineTo(rW, -len * t);
      }
      g.lineTo(0, -len);
      for (let i = lobes * 2 - 1; i >= 1; i--) {
        const t = i / (lobes * 2), env = Math.sin(Math.PI * Math.pow(t, 0.85));
        const rW = wide * env * (i % 2 ? 1.12 : 0.64);
        g.lineTo(-rW, -len * t);
      }
      g.closePath();
    } else if (style === 'serrated' && wide > 3.2) {
      // Finely serrated beech/birch/elm margin.
      const teeth = 7;
      g.moveTo(0, 0);
      for (let i = 1; i <= teeth * 2; i++) {
        const t = i / (teeth * 2), env = Math.sin(Math.PI * Math.pow(t, 0.78));
        const rW = wide * env * (i % 2 ? 1.05 : 0.88);
        g.lineTo(rW, -len * t);
      }
      g.lineTo(0, -len);
      for (let i = teeth * 2 - 1; i >= 1; i--) {
        const t = i / (teeth * 2), env = Math.sin(Math.PI * Math.pow(t, 0.78));
        const rW = wide * env * (i % 2 ? 1.05 : 0.88);
        g.lineTo(-rW, -len * t);
      }
      g.closePath();
    } else if (style === 'lance' || style === 'needle') {
      g.moveTo(0, 0);
      g.quadraticCurveTo(wide * 0.9, -len * 0.35, 0, -len);
      g.quadraticCurveTo(-wide * 0.9, -len * 0.35, 0, 0);
    } else {
      g.moveTo(0, 0);
      g.bezierCurveTo(wide * 1.06, -len * 0.28, wide * 0.84, -len * 0.78, 0, -len);
      g.bezierCurveTo(-wide * 0.84, -len * 0.78, -wide * 1.06, -len * 0.28, 0, 0);
    }
  };
  // Soft ambient occlusion cast onto lower leaves in the cluster.
  if (wide > 2) { g.save(); g.translate(0.9, 1.4); g.fillStyle = 'rgba(38,56,28,0.88)'; shape(); g.fill(); g.restore(); }
  // Multi-stop leaf lamina shading: deep petiole base, warm sunlit outer blade, slight fold contrast across midrib.
  const fill = g.createLinearGradient(-wide * 0.65, 0, wide * 0.55, -len);
  fill.addColorStop(0, `rgb(${Math.round(l * red * 0.66)},${Math.round(l * 0.74)},${Math.round(l * blue * 0.64)})`);
  fill.addColorStop(0.55, `rgb(${Math.round(l * red * 0.94)},${Math.round(l * 0.96)},${Math.round(l * blue * 0.88)})`);
  fill.addColorStop(1, `rgb(${Math.min(255, Math.round(l * red * 1.08))},${Math.min(255, Math.round(l * 1.05))},${Math.round(l * blue * 0.92)})`);
  g.fillStyle = fill;
  shape();
  g.fill();
  if (wide > 2.4) {
    g.save(); shape(); g.clip();
    // Fold shading across the midrib (one half catches slightly more skylight than the other).
    g.fillStyle = 'rgba(20,38,16,0.14)';
    g.fillRect(-wide * 1.2, -len, wide * 1.2, len);
    // Curved pinnate secondary veins arching gracefully toward the leaf margin.
    const veins = style === 'tropical' ? 8 : 6;
    g.strokeStyle = style === 'tropical' ? 'rgba(245,255,210,0.34)' : 'rgba(250,255,220,0.24)';
    g.lineWidth = Math.max(0.45, wide * (style === 'tropical' ? 0.055 : 0.042));
    for (let k = 1; k <= veins; k++) for (const side of [-1, 1]) {
      const at = -len * (0.08 + (0.82 * k) / (veins + 1));
      g.beginPath(); g.moveTo(0, at); g.quadraticCurveTo(side * wide * 0.55, at - len * 0.07, side * wide * 1.05, at - len * 0.19); g.stroke();
    }
    // Subtle translucent sunlit leaf rim.
    g.strokeStyle = 'rgba(235,255,180,0.16)'; g.lineWidth = 0.8; shape(); g.stroke();
    g.restore();
  }
  g.strokeStyle = 'rgba(245,252,215,0.44)'; g.lineWidth = Math.max(0.5, wide * 0.075);
  g.beginPath(); g.moveTo(0, 1.2); g.lineTo(0, -len * 0.94); g.stroke();
  g.restore();
}

/** Leaves stop at a ragged edge inside the tile, so a card shows neither its square nor a smooth round outline. */
function inCrown(x, y, r) {
  const dx = x / DRAWN - 0.5, dy = y / DRAWN - 0.55;
  const a = Math.atan2(dy, dx);
  return Math.hypot(dx, dy) < 0.36 + 0.05 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 7 + 2) + 0.05 * (r() - 0.5);
}

function twig(g, r, x, y, angle, len, depth, leaf) {
  // A twig that would leave the crown is cut back until its tip is inside.
  while (len > leaf.gap && !inCrown(x + Math.sin(angle) * len, y - Math.cos(angle) * len, r)) len *= 0.85;
  if (len <= leaf.gap) return;
  const ex = x + Math.sin(angle) * len, ey = y - Math.cos(angle) * len;
  g.strokeStyle = leaf.wood ?? 'rgb(138,114,86)'; g.lineWidth = 1 + depth * 1.25;
  g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
  const steps = Math.ceil(len / leaf.gap);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, px = x + (ex - x) * t, py = y + (ey - y) * t;
    if (!inCrown(px, py, r)) continue;
    for (const side of [-1, 1]) if (r() < leaf.chance) drawLeaf(g, px, py, angle + side * (leaf.angle + (r() - 0.5) * 0.5), leaf.len * (0.7 + 0.6 * r()), leaf.wide * (0.7 + 0.6 * r()), r(), leaf.style);
  }
  if (leaf.tip && inCrown(ex, ey, r)) drawLeaf(g, ex, ey, angle + (r() - 0.5) * 0.4, leaf.len, leaf.wide, r(), leaf.style);
  if (depth > 0) for (let k = 0; k < leaf.forks; k++) {
    const t = 0.3 + 0.7 * r();
    twig(g, r, x + (ex - x) * t, y + (ey - y) * t, angle + (r() < 0.5 ? -1 : 1) * (0.45 + 0.5 * r()), len * (0.5 + 0.25 * r()), depth - 1, leaf);
  }
}

function drawTile(g, tile) {
  const r = rng(1000 + tile * 37);
  const cx = DRAWN / 2, by = DRAWN - 6;
  if (tile === 0) for (let k = 0; k < 4; k++) twig(g, r, cx, by, (k - 1.5) * 0.62, 150 + 50 * r(), 2, { gap: 9.5, chance: 0.84, angle: 0.95, len: 22, wide: 8.0, tip: true, forks: 4, style: k % 2 ? 'lobed' : 'serrated' });
  if (tile === 1) for (let k = 0; k < 5; k++) twig(g, r, cx, by, (k - 2) * 0.36, 190 - 30 * Math.abs(k - 2), 1, { gap: 2.3, chance: 0.98, angle: 0.98, len: 16, wide: 1.55, tip: false, forks: 4, style: 'needle', wood: 'rgb(122,86,62)' });
  if (tile === 2) {
    g.strokeStyle = 'rgb(185,198,132)'; g.lineWidth = 4.6;
    g.beginPath(); g.moveTo(cx, DRAWN); g.lineTo(cx, 0); g.stroke();
    for (let y = DRAWN - 4; y > 4; y -= 6.0) for (const side of [-1, 1]) drawLeaf(g, cx, y, side * (1.15 + 0.1 * r()), (DRAWN / 2 - 7) * (0.75 + 0.25 * Math.sin((y / DRAWN) * 3.1)) * (0.9 + 0.2 * r()), 5.4, r(), 'lance');
  }
  if (tile === 3) {
    g.strokeStyle = 'rgb(165,188,122)'; g.lineWidth = 2.8;
    g.beginPath(); g.moveTo(cx, DRAWN); g.lineTo(cx, 6); g.stroke();
    for (let y = DRAWN - 14; y > 8; y -= 10.5) {
      const reach = (DRAWN / 2 - 10) * Math.min(1, (y / DRAWN) * 1.6 + 0.08) * Math.min(1, (DRAWN - y) / 40 + 0.25);
      for (const side of [-1, 1]) {
        for (let s = 6; s < reach; s += 6.0) drawLeaf(g, cx + side * s, y - s * 0.22, side * 0.25, 10.5 * (1 - (s / reach) * 0.6) + 3, 3.6, r(), 'serrated');
        g.beginPath(); g.lineWidth = 1.2; g.moveTo(cx, y); g.lineTo(cx + side * reach, y - reach * 0.22); g.stroke();
      }
    }
  }
  if (tile === 4) for (let k = 0; k < 4; k++) twig(g, r, cx, by, (k - 1.5) * 0.5, 150 + 50 * r(), 2, { gap: 4.8, chance: 0.95, angle: 1.2, len: 11.5, wide: 3.1, tip: false, forks: 3, style: 'lance' });
  if (tile === 5) for (let b = 0; b < 34; b++) {
    const lean = (r() - 0.5) * 1.35, h = DRAWN * (0.48 + 0.5 * r()), w = 2.6 + 3.6 * r();
    const x0 = cx + (r() - 0.5) * 66, tipx = x0 + lean * h * 0.72;
    const l = Math.round(145 + 105 * r()), straw = r() > 0.82;
    const grad = g.createLinearGradient(0, DRAWN, 0, DRAWN - h);
    grad.addColorStop(0, straw ? `rgb(${Math.round(l * 0.78)},${Math.round(l * 0.66)},${Math.round(l * 0.34)})` : `rgb(${Math.round(l * 0.56)},${Math.round(l * 0.68)},${Math.round(l * 0.4)})`);
    grad.addColorStop(1, straw ? `rgb(${Math.min(255, Math.round(l * 1.05))},${Math.round(l * 0.9)},${Math.round(l * 0.5)})` : `rgb(${Math.round(l * 0.94)},${l},${Math.round(l * 0.64)})`);
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(x0 - w, DRAWN); g.quadraticCurveTo(x0 - w * 0.4 + lean * h * 0.2, DRAWN - h * 0.6, tipx, DRAWN - h);
    g.quadraticCurveTo(x0 + w * 0.4 + lean * h * 0.2, DRAWN - h * 0.6, x0 + w, DRAWN); g.fill();
    g.strokeStyle = 'rgba(245,255,215,0.28)'; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(x0, DRAWN); g.quadraticCurveTo(x0 + lean * h * 0.2, DRAWN - h * 0.6, tipx, DRAWN - h); g.stroke();
  }
  if (tile === 6) for (let k = 0; k < 10; k++) {
    const a = (k - 4.5) * 0.34 + (r() - 0.5) * 0.18, stem = 48 + 60 * r();
    const x = cx + Math.sin(a) * stem, y = by - Math.cos(a) * stem;
    g.strokeStyle = 'rgb(138,142,98)'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(cx, by); g.lineTo(x, y); g.stroke();
    drawLeaf(g, x, y, a + (r() - 0.5) * 0.45, 96 + 32 * r(), 31 + 10 * r(), r(), 'tropical');
  }
  if (tile === 7) for (let k = 0; k < 4; k++) twig(g, r, cx, by, (k - 1.5) * 0.55, 140 + 60 * r(), 3, { gap: 13, chance: 0.46, angle: 0.8, len: 11.5, wide: 3.6, tip: true, forks: 3, style: 'serrated' });
}

/** The alpha below which the plant shader drops a pixel of a leaf card. */
const ALPHA_TEST = 0.42;

/** Returns mip levels of the leaf sheet as {width, height, data} with straight alpha. */
export function buildLeafSheet() {
  const W = TILE * TILE_COLS, H = TILE * TILE_ROWS;
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  for (let t = 0; t < TILE_COLS * TILE_ROWS; t++) {
    g.save();
    g.translate((t % TILE_COLS) * TILE, Math.floor(t / TILE_COLS) * TILE);
    g.beginPath(); g.rect(1, 1, TILE - 2, TILE - 2); g.clip();
    g.save(); g.scale(TILE / DRAWN, TILE / DRAWN);
    drawTile(g, t);
    g.restore();
    if (t === 6) {
      // Round off the cluster so a card never shows the square edge of its tile.
      const fade = g.createRadialGradient(TILE / 2, TILE * 0.52, TILE * 0.34, TILE / 2, TILE * 0.52, TILE * 0.5);
      fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = fade; g.fillRect(0, 0, TILE, TILE);
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
  }
  const first = g.getImageData(0, 0, W, H).data;
  // Clear pixels would be black. Give each the mean leaf colour of its tile, so
  // blending and smaller levels never pull leaf edges toward black.
  const base = new Uint8Array(first);
  for (let t = 0; t < TILE_COLS * TILE_ROWS; t++) {
    const x0 = (t % TILE_COLS) * TILE, y0 = Math.floor(t / TILE_COLS) * TILE;
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let y = y0; y < y0 + TILE; y++) for (let x = x0; x < x0 + TILE; x++) {
      const o = (y * W + x) * 4, a = base[o + 3];
      sr += base[o] * a; sg += base[o + 1] * a; sb += base[o + 2] * a; sa += a;
    }
    const mr = sa ? sr / sa : 128, mg = sa ? sg / sa : 128, mb = sa ? sb / sa : 128;
    for (let y = y0; y < y0 + TILE; y++) for (let x = x0; x < x0 + TILE; x++) {
      const o = (y * W + x) * 4, a = base[o + 3] / 255;
      base[o] = base[o] * a + mr * (1 - a); base[o + 1] = base[o + 1] * a + mg * (1 - a); base[o + 2] = base[o + 2] * a + mb * (1 - a);
    }
  }
  // The share of a tile that passes the alpha test must not change with distance:
  // averaging alone either thins a crown out or closes its gaps (Castano 2010).
  const share = (level, t, scale) => {
    const w = level.width / TILE_COLS, h = level.height / TILE_ROWS, x0 = (t % TILE_COLS) * w, y0 = Math.floor(t / TILE_COLS) * h;
    let kept = 0;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (level.data[(y * level.width + x) * 4 + 3] * scale >= ALPHA_TEST * 255) kept++;
    return kept / (w * h);
  };
  const levels = [{ width: W, height: H, data: base }];
  const wanted = Array.from({ length: TILE_COLS * TILE_ROWS }, (_, t) => share(levels[0], t, 1));
  let prev = levels[0];
  while (prev.width > 8) {
    const w = prev.width >> 1, h = prev.height >> 1, data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) {
        const s = ((y * 2) * prev.width + x * 2) * 4 + k;
        data[o + k] = (prev.data[s] + prev.data[s + 4] + prev.data[s + prev.width * 4] + prev.data[s + prev.width * 4 + 4]) >> 2;
      }
    }
    prev = { width: w, height: h, data };
    const kept = { ...prev, data: data.slice() };
    for (let t = 0; t < TILE_COLS * TILE_ROWS; t++) {
      let low = 0.25, high = 4;
      for (let i = 0; i < 9; i++) { const mid = (low + high) / 2; if (share(prev, t, mid) < wanted[t]) low = mid; else high = mid; }
      const tw = w / TILE_COLS, th = h / TILE_ROWS, x0 = (t % TILE_COLS) * tw, y0 = Math.floor(t / TILE_COLS) * th;
      for (let y = y0; y < y0 + th; y++) for (let x = x0; x < x0 + tw; x++) {
        const o = (y * w + x) * 4 + 3;
        kept.data[o] = Math.min(255, data[o] * high);
      }
    }
    levels.push(kept);
  }
  return levels;
}

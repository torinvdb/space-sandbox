// Bulk mass fractions drive an artistic tint, not a prediction of crust chemistry.
// Multipliers act on linear reflectance. Old and standalone bakes stay neutral.
export function mineralTints(elements = []) {
  const { Fe = 0, Mg = 0, Si = 0, S = 0, C = 0 } = Object.fromEntries(elements);
  const rock = Fe + Mg + Si;
  const iron = rock ? Fe / rock : 0;
  const basalt = rock ? Mg / rock : 0;
  const sulphur = Math.min(1, S * 6);
  const dark = 1 - 0.8 * Math.min(1, C * 10);
  const tint = (rust, grey, yellow) => [0, 1, 2].map((i) =>
    dark * (1 + rust[i] * iron + grey[i] * basalt + yellow[i] * sulphur));
  return {
    rock: tint([0.28, -0.41, -0.64], [-0.58, -0.5, -0.4], [0.32, 0.25, -0.18]),
    soil: tint([0.29, -0.52, -0.76], [-0.4, -0.34, -0.23], [0.3, 0.26, -0.15]),
    sand: tint([0.18, -0.48, -0.83], [-0.28, -0.22, -0.12], [0.26, 0.23, -0.12]),
  };
}

export async function surfaceInfo(id) {
  const [system, body] = id.split('/worlds/');
  if (!body) return {};
  const response = await fetch(`data/${system}/system.json`);
  if (!response.ok) return {};
  const info = await response.json();
  const world = info.bodies.find((b) => b.id === body);
  return { elements: world?.composition?.elements, kelvin: info.star.temperatureK, world, info };
}

/** The tiles, in the order the shaders count them. Each covers TILE_M metres. relief is how far its highest point stands above its lowest, in metres. */
export const SURFACES = [
  { name: 'turf', relief: 0.035 }, { name: 'leaf litter', relief: 0.03 }, { name: 'sand', relief: 0.008 }, { name: 'soil', relief: 0.03 },
  { name: 'rock', relief: 0.03 }, { name: 'gravel', relief: 0.06 }, { name: 'snow', relief: 0.012 }, { name: 'mud', relief: 0.014 },
  { name: 'moss', relief: 0.035 }, { name: 'sea floor', relief: 0.03 }, { name: 'bark', relief: 0.035 }, { name: 'rotten wood', relief: 0.02 },
];
export const TILE_M = 2;
/** The mean of the bark tiles, which tint the colour of the tree they are on. */
export const BARK_MEAN = 0.25;

// Every tile is built up the way the ground is: thing by thing, each with its own place, size,
// turn and colour, the later ones lying on the earlier. A first pass writes colour and height.
// A second reads the heights back for the slope of the surface and how shut in each point is.
// Layers 0 to N-1 hold the square root of the colour, and roughness. Layers N to 2N-1 hold the
// slope in red and green, openness in blue and height in alpha.
const COMMON = /* wgsl */ `
struct Job { layer: u32, size: u32, relief: f32, pad: f32, tint: vec4f };
@group(0) @binding(0) var<uniform> job: Job;
@group(0) @binding(1) var<storage, read_write> heights: array<f32>;
@group(0) @binding(2) var tiles: texture_storage_2d_array<rgba8unorm, write>;
const N = ${SURFACES.length}u;
const TILE = ${TILE_M}.0;
`;
const drawing = (body) => COMMON + /* wgsl */ `
struct Look { c: vec3f, rough: f32, h: f32 };

// Four random numbers for a square of the grid (Jarzynski and Olano 2020, pcg4d).
fn rand4(cell: vec2i, period: vec2i, seed: u32) -> vec4f {
  let q = vec2u(((cell % period) + period) % period);
  var v = vec4u(q.x, q.y, seed, q.x ^ (q.y << 8u)) * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v = v ^ (v >> vec4u(16u));
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return vec4f(v >> vec4u(8u)) / 16777216.0;
}
// Smooth noise that repeats after period squares. p runs from 0 to 1 over the tile.
fn wave(p: vec2f, period: vec2i, seed: u32) -> f32 {
  let q = p * vec2f(period); let i = vec2i(floor(q)); let f = fract(q); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand4(i, period, seed).x, rand4(i + vec2i(1, 0), period, seed).x, w.x), mix(rand4(i + vec2i(0, 1), period, seed).x, rand4(i + vec2i(1, 1), period, seed).x, w.x), w.y);
}
fn rough(p: vec2f, period: i32, octaves: i32, seed: u32) -> f32 {
  var s = 0.0; var a = 0.5; var n = 0.0; var k = period;
  for (var i = 0; i < octaves; i++) { s += a * wave(p, vec2i(k), seed + u32(i)); n += a; a *= 0.55; k *= 2; }
  return s / n;
}
struct Cell { d: f32, edge: f32, id: vec4f, off: vec2f };
fn cells(p: vec2f, period: vec2i, seed: u32) -> Cell {
  let q = p * vec2f(period); let i = vec2i(floor(q)); let f = fract(q);
  var o = Cell(9.0, 9.0, vec4f(0.0), vec2f(0.0)); var second = 9.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let r4 = rand4(i + vec2i(x, y), period, seed); let r = vec2f(f32(x), f32(y)) + r4.xy - f; let d = dot(r, r);
    if (d < o.d) { second = o.d; o.d = d; o.id = r4.zwxy; o.off = r; } else if (d < second) { second = d; }
  } }
  o.d = sqrt(o.d); o.edge = sqrt(second) - o.d;
  return o;
}
fn turned(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(v.x * c + v.y * s, v.y * c - v.x * s); }

// A layer of dead leaves, one to a square of the grid, each with its own outline, veins, curl and stage of decay.
fn leaves(l: ptr<function, Look>, p: vec2f, count: i32, seed: u32, size: f32, share: f32, base: f32, rise: f32) {
  let q = p * f32(count); let i = vec2i(floor(q)); var top = -1.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let cell = i + vec2i(x, y); let r = rand4(cell, vec2i(count), seed); let s = rand4(cell, vec2i(count), seed + 77u);
    if (s.x > share || s.y < top) { continue; }
    let at = turned((q - vec2f(cell) - r.xy) * TILE / f32(count), r.z * 6.2831853);
    let long = size * (0.55 + 0.75 * r.w); let t = at.x / long + 0.5; let bow = 0.12 * (s.z - 0.5) * long * sin(t * 3.14159);
    let v = (at.y - bow) / long;
    if (t < -0.22 || t > 1.0) { continue; }
    // Broad, lobed like oak, or narrow like willow.
    var wide = 0.31 * pow(max(sin(3.14159 * pow(clamp(t, 0.0, 1.0), 0.82)), 0.0), 0.72);
    if (s.w < 0.34) { wide *= 0.68 + 0.32 * cos(t * 27.0 + 0.6); } else if (s.w > 0.8) { wide *= 0.42; } else { wide *= 1.0 + 0.045 * cos(t * 88.0); }
    let stalk = abs(v) < 0.012 && t < 0.1;
    if (abs(v) > wide && !stalk) { continue; }
    let old = fract(r.w * 7.7);
    // Old leaves are eaten through between the veins.
    let side = abs(fract(t * 6.5 - abs(v) * 5.0) - 0.5);
    let vein = max(1.0 - smoothstep(0.006, 0.016, abs(v)), 0.55 * smoothstep(0.42, 0.48, side));
    if (old > 0.8 && !stalk && vein < 0.3 && wave(p, vec2i(150), seed + 5u) > 0.62) { continue; }
    top = s.y;
    let e = clamp(abs(v) / max(wide, 0.001), 0.0, 1.0);
    let hue = fract(s.z * 5.3);
    var c = mix(vec3f(0.115, 0.066, 0.034), vec3f(0.24, 0.145, 0.066), fract(s.w * 9.1));
    c = select(c, vec3f(0.36, 0.265, 0.135), hue > 0.8); c = select(c, vec3f(0.055, 0.041, 0.03), hue < 0.24); c = select(c, vec3f(0.26, 0.095, 0.036), hue > 0.52 && hue < 0.62);
    c *= 0.72 + 0.5 * wave(p, vec2i(64), seed + 9u);
    c *= mix(vec3f(1.0), vec3f(0.45, 0.42, 0.4), smoothstep(0.58, 0.75, wave(p, vec2i(110), seed + 13u)) * old);
    c = mix(c, c * 1.55 + 0.012, vein * 0.6);
    c *= 1.0 - 0.35 * smoothstep(0.86, 1.0, e);
    (*l).c = c; (*l).rough = 0.62 + 0.25 * old;
    // Edges curl up, or down where the leaf lies face down.
    (*l).h = base + rise * (0.45 + 0.5 * (s.z - 0.35) * e * e + 0.35 * (r.w - 0.5) * (t - 0.5) * 2.0 + 0.12 * vein + 0.25 * s.y);
  } }
}
// Thin things lying about: dead grass, needles, roots, twigs. width and size in metres.
fn strands(l: ptr<function, Look>, p: vec2f, count: i32, seed: u32, size: f32, width: f32, share: f32, base: f32, rise: f32, pale: vec3f, dark: vec3f) {
  let q = p * f32(count); let i = vec2i(floor(q)); var top = -1.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let cell = i + vec2i(x, y); let r = rand4(cell, vec2i(count), seed); let s = rand4(cell, vec2i(count), seed + 77u);
    if (s.x > share || s.y < top) { continue; }
    let at = turned((q - vec2f(cell) - r.xy) * TILE / f32(count), r.z * 6.2831853);
    let long = size * (0.5 + 0.7 * r.w); let t = at.x / long + 0.5;
    if (t < 0.0 || t > 1.0) { continue; }
    let bow = (s.z - 0.5) * long * 0.45 * (4.0 * t * (1.0 - t)) + (s.w - 0.5) * long * 0.1 * sin(t * 9.0);
    let half = width * (0.6 + 0.7 * s.w) * (0.35 + 0.65 * sin(3.14159 * min(1.0, t * 0.85 + 0.15))); let v = (at.y - bow) / half;
    if (abs(v) > 1.0) { continue; }
    top = s.y;
    (*l).c = mix(dark, pale, fract(s.w * 7.3)) * (0.75 + 0.35 * (1.0 - v * v)) * (0.85 + 0.3 * wave(p, vec2i(128), seed + 3u)); (*l).rough = 0.75;
    (*l).h = base + rise * (sqrt(1.0 - v * v) * 0.6 + 0.4 * s.y);
  } }
}
// A layer of stones, one to a square at most, worn round or left angular.
fn stones(l: ptr<function, Look>, p: vec2f, count: i32, seed: u32, share: f32, base: f32, rise: f32, worn: f32, tint: vec3f) {
  let q = p * f32(count); let i = vec2i(floor(q)); var top = -1.0; let was = (*l).h;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let cell = i + vec2i(x, y); let r = rand4(cell, vec2i(count), seed); let s = rand4(cell, vec2i(count), seed + 77u);
    if (s.x > share) { continue; }
    let at = turned(q - vec2f(cell) - 0.2 - 0.6 * r.xy, r.z * 6.2831853); let size = 0.3 + 0.32 * r.w * r.w;
    let v = at / (size * vec2f(1.0, 0.6 + 0.35 * s.y));
    // The outline: a circle cut flat by a few chords, more so the less the stone is worn.
    let a = atan2(v.y, v.x); let corner = fract(a / 6.2831853 * (5.0 + floor(s.z * 3.0)) + s.w) - 0.5;
    let d = length(v) * mix(1.0 / cos(corner * 1.15), 1.0, worn) / mix(1.16, 1.0, worn) + 0.09 * (wave(p, vec2i(count * 4), seed + 3u) - 0.5);
    if (d > 1.0) { continue; }
    let dome = mix(min(1.0, (1.0 - d) * 3.2) * (0.82 + 0.18 * dot(v, vec2f(s.z - 0.5, s.w - 0.5)) * 2.0), sqrt(1.0 - d * d), 0.35 + 0.65 * worn);
    let high = base + rise * size * 1.7 * dome;
    if (high < max(was, top)) { continue; }
    top = high;
    // Each stone has a rock of its own: grey, buff, rusty or dark, some banded, all speckled.
    var c = mix(vec3f(0.17, 0.165, 0.16), vec3f(0.42, 0.39, 0.34), s.z); c = mix(c, vec3f(0.33, 0.21, 0.14), step(0.83, s.w)); c = mix(c, vec3f(0.55, 0.53, 0.49), step(s.w, 0.07));
    let band = 0.5 + 0.5 * sin(dot(v, vec2f(3.0, 9.0)) * 1.4 + 5.0 * wave(p, vec2i(count * 2), seed + 4u));
    c *= mix(1.0, 0.78 + 0.4 * band, step(0.62, fract(s.z * 7.0)));
    c *= 0.78 + 0.44 * wave(p, vec2i(420), seed + 6u); c *= 0.72 + 0.28 * dome;
    (*l).c = c * tint; (*l).rough = mix(0.8, 0.55, worn); (*l).h = high;
  } }
}
// Crumbs of earth: a heap of small rounded clods.
fn crumbs(p: vec2f, count: i32, seed: u32) -> f32 {
  let c = cells(p + 0.004 * (vec2f(wave(p, vec2i(90), seed + 1u), wave(p, vec2i(90), seed + 2u)) - 0.5), vec2i(count), seed);
  return max(0.0, 1.0 - c.d * c.d * 2.2) * (0.4 + 0.6 * c.id.x);
}
fn shells(l: ptr<function, Look>, p: vec2f, count: i32, seed: u32, share: f32) {
  let q = p * f32(count); let i = vec2i(floor(q));
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let cell = i + vec2i(x, y); let r = rand4(cell, vec2i(count), seed); let s = rand4(cell, vec2i(count), seed + 77u);
    if (s.x > share) { continue; }
    let at = turned(q - vec2f(cell) - r.xy, r.z * 6.2831853) / (0.2 + 0.2 * r.w); let d = length(at * vec2f(1.0, 1.15)); let a = atan2(at.y, at.x + 0.9);
    if (d > 1.0 || (s.y > 0.55 && at.x > 0.5 * s.z)) { continue; }
    let rib = 0.5 + 0.5 * cos(a * 26.0);
    (*l).c = mix(mix(vec3f(0.7, 0.64, 0.55), vec3f(0.62, 0.42, 0.34), step(0.7, s.w)), vec3f(0.36, 0.33, 0.31), step(s.w, 0.2)) * (0.75 + 0.3 * rib) * (0.86 + 0.2 * sin(length(at + vec2f(0.9, 0.0)) * 16.0));
    (*l).rough = 0.35; (*l).h = max((*l).h, 0.45) + 0.28 * sqrt(1.0 - d * d) + 0.03 * rib;
  } }
}
// Lichen: flat ragged discs that spread from a point, paler toward the rim.
fn lichen(l: ptr<function, Look>, p: vec2f, count: i32, seed: u32, share: f32) {
  let ragged = 0.35 * (rough(p, 40, 3, seed + 3u) - 0.5);
  let c = cells(p, vec2i(count), seed); let d = c.d + ragged; let size = 0.12 + 0.34 * c.id.y;
  if (c.id.x > share || d > size) { return; }
  let kind = fract(c.id.x * 41.0);
  var tone = mix(vec3f(0.36, 0.38, 0.3), vec3f(0.44, 0.4, 0.17), step(0.62, kind)); tone = mix(tone, vec3f(0.48, 0.22, 0.055), step(0.88, kind)); tone = mix(tone, vec3f(0.09, 0.09, 0.08), step(kind, 0.2));
  let rim = smoothstep(size - 0.1, size - 0.015, d); let spot = wave(p, vec2i(260), seed + 8u);
  (*l).c = mix((*l).c, tone * (0.7 + 0.4 * rim + 0.4 * (spot - 0.5)), 0.85 * smoothstep(0.25, 0.42, spot + 0.4 * rim)); (*l).h += 0.03 * rim + 0.025 * spot; (*l).rough = 0.9;
}

fn look(p: vec2f) -> Look {
  var l = Look(vec3f(0.2), 0.8, 0.0); let t = job.tint.rgb;
  let fine = wave(p, vec2i(512), 900u); let grit = wave(p, vec2i(256), 901u);
  ${body}
  l.h = clamp(l.h, 0.0, 1.0);
  return l;
}
@compute @workgroup_size(8, 8) fn draw(@builtin(global_invocation_id) id: vec3u) {
  let l = look((vec2f(id.xy) + 0.5) / f32(job.size));
  heights[id.y * job.size + id.x] = l.h;
  textureStore(tiles, vec2i(id.xy), job.layer, vec4f(sqrt(clamp(l.c, vec3f(0.0), vec3f(1.0))), l.rough));
}
`;
// How each surface is made. l is the point being drawn, p its place on the tile, t the tint of the world's minerals.
const MAKE = {
  // Turf seen from above: crumbly humus earth, warm dry thatch, moss pockets, and dense multi-tone green shoots.
  turf: /* wgsl */ `
    let heap = rough(p, 6, 4, 10u); let damp = smoothstep(0.62, 0.28, heap);
    l.h = 0.16 * heap + 0.11 * crumbs(p, 72, 11u); l.c = vec3f(0.068, 0.048, 0.03) * (0.58 + 0.72 * grit) * (1.0 - 0.22 * damp); l.rough = mix(0.88, 0.68, damp);
    for (var k = 0u; k < 7u; k++) { strands(&l, p, 22 + i32(k) * 2, 20u + k, 0.13, 0.0024, 0.95, 0.12 + 0.09 * f32(k) + 0.14 * heap, 0.12, vec3f(0.38, 0.29, 0.14), vec3f(0.11, 0.082, 0.045)); }
    for (var k = 0u; k < 7u; k++) { strands(&l, p, 26 + i32(k) * 2, 40u + k, 0.09, 0.0027, 0.34 + 0.66 * smoothstep(0.32, 0.64, wave(p, vec2i(9), 50u)), 0.42 + 0.06 * f32(k) + 0.12 * heap, 0.16, vec3f(0.175, 0.235, 0.062), vec3f(0.045, 0.095, 0.02)); }
    l.rough = mix(l.rough, 0.58, smoothstep(0.55, 0.85, l.h));`,
  // The forest floor: rich damp leaf mould, decayed fragments, layered curled veined leaves, and fallen twigs.
  'leaf litter': /* wgsl */ `
    let heap = rough(p, 5, 3, 60u); l.h = 0.1 * heap + 0.07 * crumbs(p, 128, 61u); l.c = vec3f(0.036, 0.025, 0.017) * (0.58 + 0.82 * grit); l.rough = 0.72;
    leaves(&l, p, 62, 62u, 0.036, 0.92, 0.12, 0.08); leaves(&l, p, 28, 63u, 0.078, 0.95, 0.2 + 0.1 * heap, 0.15); leaves(&l, p, 24, 64u, 0.088, 0.95, 0.3 + 0.14 * heap, 0.18);
    leaves(&l, p, 20, 65u, 0.105, 0.88, 0.42 + 0.16 * heap, 0.21);
    strands(&l, p, 9, 66u, 0.25, 0.0044, 0.38, 0.62, 0.22, vec3f(0.18, 0.135, 0.095), vec3f(0.058, 0.042, 0.028));
    leaves(&l, p, 14, 67u, 0.115, 0.56, 0.6 + 0.14 * heap, 0.21); strands(&l, p, 24, 68u, 0.055, 0.0017, 0.34, 0.76, 0.1, vec3f(0.22, 0.16, 0.1), vec3f(0.068, 0.048, 0.032));`,
  // Sand: asymmetric wind-carved aeolian ripples, dark heavy-mineral troughs, and sparkling quartz grains.
  sand: /* wgsl */ `
    let bend = 1.45 * wave(p, vec2i(4), 100u) + 0.55 * wave(p, vec2i(12), 101u); let phase = fract(p.x * 14.0 + p.y * 3.0 + bend);
    let ripple = smoothstep(0.0, 0.68, phase) * (1.0 - smoothstep(0.68, 1.0, phase));
    l.h = 0.24 + 0.42 * pow(ripple, 0.85) + 0.16 * rough(p, 8, 3, 102u) + 0.09 * (fine - 0.5);
    l.c = vec3f(0.56, 0.47, 0.335) * (0.84 + 0.2 * l.h) * (0.9 + 0.2 * rough(p, 16, 3, 103u)); let mineral = rand4(vec2i(p * 1024.0), vec2i(1024), 104u);
    l.c *= 0.85 + 0.3 * mineral.x; l.c = mix(l.c, vec3f(0.12, 0.10, 0.09), 0.58 * step(0.92, mineral.y) * (1.15 - 0.5 * ripple)); l.c = mix(l.c, vec3f(0.86, 0.82, 0.75), 0.58 * step(0.935, mineral.z));
    l.rough = mix(0.74, 0.24, step(0.955, mineral.w));
    stones(&l, p, 34, 105u, 0.05, 0.3, 0.7, 0.9, vec3f(1.1, 1.0, 0.85)); l.c *= t;`,
  // Soil: multi-scale humus clods, damp hollows, half-buried pebbles, rootlets and straw bits.
  soil: /* wgsl */ `
    let heap = rough(p, 7, 4, 120u); l.h = 0.26 * heap + 0.32 * crumbs(p, 26, 121u) * smoothstep(0.38, 0.68, wave(p, vec2i(6), 122u)) + 0.22 * crumbs(p, 64, 123u) + 0.11 * crumbs(p, 160, 124u) + 0.05 * fine;
    let damp = smoothstep(0.42, 0.14, l.h);
    l.c = mix(vec3f(0.17, 0.115, 0.068), vec3f(0.36, 0.255, 0.16), clamp(l.h * 1.25, 0.0, 1.0)) * (0.82 + 0.36 * rough(p, 24, 3, 125u)) * (0.9 + 0.2 * fine) * (1.0 - 0.25 * damp);
    l.rough = mix(0.88, 0.42, damp);
    stones(&l, p, 48, 126u, 0.22, 0.16, 0.8, 0.55, vec3f(0.95, 0.86, 0.75)); stones(&l, p, 19, 127u, 0.12, 0.2, 0.9, 0.5, vec3f(0.95, 0.86, 0.75));
    strands(&l, p, 14, 128u, 0.12, 0.0013, 0.38, 0.5, 0.12, vec3f(0.42, 0.32, 0.18), vec3f(0.15, 0.1, 0.065)); l.c *= t;`,
  // Rock: fractured stone slabs, fine mineral crystal facets, pale quartz veins, weathered pits, and crustose lichen.
  rock: /* wgsl */ `
    let broad = rough(p, 4, 6, 140u); let warp = 0.055 * (vec2f(rough(p, 6, 3, 141u), rough(p, 6, 3, 142u)) - 0.5);
    let crystal = cells(p, vec2i(220), 143u); let c1 = cells(p + warp, vec2i(4), 144u); let c2 = cells(p + warp * 0.7, vec2i(11), 145u);
    let crack = max((1.0 - smoothstep(0.0, 0.034, c1.edge)) * smoothstep(0.4, 0.62, wave(p, vec2i(7), 151u)), 0.65 * (1.0 - smoothstep(0.0, 0.048, c2.edge)) * step(0.44, wave(p, vec2i(5), 146u)));
    let vein = (1.0 - smoothstep(0.0, 0.018, abs(rough(p + warp * 1.3, 3, 4, 152u) - 0.5))) * smoothstep(0.52, 0.74, wave(p, vec2i(6), 153u));
    let pit = smoothstep(0.65, 0.8, wave(p, vec2i(72), 147u)); l.h = 0.44 * broad + 0.23 * c1.id.x + 0.11 * c2.id.x + 0.1 * grit + 0.035 * crystal.id.x + 0.04 * vein - 0.25 * crack - 0.13 * pit;
    l.c = mix(vec3f(0.19, 0.182, 0.172), vec3f(0.35, 0.33, 0.3), rough(p, 7, 4, 148u)) * (0.7 + 0.58 * crystal.id.x);
    l.c = mix(l.c, vec3f(0.54, 0.51, 0.47), 0.62 * step(0.89, crystal.id.y)); l.c = mix(l.c, vec3f(0.045), 0.68 * step(crystal.id.y, 0.095));
    l.c = mix(l.c, vec3f(0.62, 0.59, 0.54), vein * 0.55);
    l.c *= (1.0 - 0.64 * crack) * (1.0 - 0.38 * pit);
    l.rough = clamp(0.66 - 0.2 * step(0.88, crystal.id.y) - 0.18 * vein + 0.2 * pit, 0.34, 0.92);
    l.c *= t; lichen(&l, p, 9, 149u, 0.32); lichen(&l, p, 21, 150u, 0.22);`,
  // Gravel: layered river and scree stones of varied mineral types over gritty sand.
  gravel: /* wgsl */ `
    l.h = 0.06 * rough(p, 8, 3, 160u) + 0.08 * crumbs(p, 160, 161u); l.c = vec3f(0.11, 0.095, 0.08) * (0.6 + 0.8 * grit);
    stones(&l, p, 90, 162u, 0.95, 0.06, 0.18, 0.52, vec3f(0.9)); stones(&l, p, 52, 163u, 0.92, 0.08, 0.34, 0.5, vec3f(0.95)); stones(&l, p, 27, 164u, 0.78, 0.1, 0.62, 0.45, vec3f(1.0)); stones(&l, p, 13, 165u, 0.52, 0.12, 0.95, 0.42, vec3f(1.0));
    l.c *= t; lichen(&l, p, 16, 166u, 0.14);`,
  // Snow: wind-sculpted sastrugi drifts, cool blue shadowed troughs, and sparkling ice crystal micro-facets.
  snow: /* wgsl */ `
    let crust = rough(p + vec2f(0.0, 0.07 * wave(p, vec2i(5), 180u)), 5, 4, 181u); let ridge = pow(wave(p + 0.035 * wave(p, vec2i(8), 182u), vec2i(5, 24), 183u), 0.78);
    let glint = rand4(vec2i(p * 1024.0), vec2i(1024), 184u);
    l.h = 0.44 * crust + 0.38 * ridge + 0.11 * grit + 0.07 * fine;
    l.c = mix(vec3f(0.76, 0.83, 0.94), vec3f(0.9, 0.92, 0.95), smoothstep(0.25, 0.78, l.h)) * (0.96 + 0.04 * (fine - 0.5));
    l.rough = mix(0.62, 0.14, step(0.92, glint.x));`,
  // Mud: glossy waterlogged puddle basins, lumpy clay mounds, half-sunk leaves and twigs.
  mud: /* wgsl */ `
    let heap = rough(p, 6, 5, 200u); let puddle = smoothstep(0.36, 0.24, heap);
    l.h = max(0.24, 0.52 * heap + 0.18 * crumbs(p, 44, 201u) * smoothstep(0.42, 0.65, heap) + 0.05 * fine);
    l.c = mix(vec3f(0.055, 0.042, 0.03), vec3f(0.165, 0.125, 0.085), clamp(l.h * 1.45, 0.0, 1.0)) * (0.85 + 0.3 * grit) * (1.0 - 0.28 * puddle);
    l.rough = mix(mix(0.22, 0.72, smoothstep(0.34, 0.68, heap)), 0.07, puddle);
    leaves(&l, p, 14, 202u, 0.08, 0.15, 0.4, 0.1); strands(&l, p, 12, 203u, 0.12, 0.0016, 0.22, 0.45, 0.1, vec3f(0.26, 0.2, 0.12), vec3f(0.09, 0.07, 0.045)); l.c *= mix(vec3f(1.0), t, 0.7);`,
  // Moss: lush velvety cushions of starry bryophyte shoots with deep peat crevices and golden sunlit tips.
  moss: /* wgsl */ `
    let cushion = cells(p + 0.03 * (vec2f(wave(p, vec2i(9), 220u), wave(p, vec2i(9), 221u)) - 0.5), vec2i(11), 222u); let hump = sqrt(max(0.0, 1.0 - cushion.d * cushion.d * 1.12));
    var star = 0.0; var tone = 0.0;
    for (var k = 0u; k < 2u; k++) {
      let s = cells(p, vec2i(104 + i32(k) * 36), 223u + k); let a = atan2(s.off.y, s.off.x); let ray = 0.5 + 0.5 * cos(a * 7.0 + s.id.x * 6.0);
      let high = max(0.0, 1.0 - s.d * (1.05 + 0.75 * (1.0 - ray))) * (0.55 + 0.45 * s.id.y); if (high > star) { star = high; tone = s.id.z; }
    }
    l.h = 0.52 * hump * (0.55 + 0.45 * cushion.id.x) + 0.42 * star; let warm = rough(p, 5, 3, 226u);
    l.c = mix(vec3f(0.024, 0.03, 0.01), mix(vec3f(0.065, 0.13, 0.02), vec3f(0.22, 0.26, 0.05), clamp(tone * 0.6 + warm * 0.62 - 0.08, 0.0, 1.0)), smoothstep(0.08, 0.6, star)) * (0.72 + 0.44 * hump); l.rough = 0.94;
    leaves(&l, p, 9, 227u, 0.08, 0.22, 0.72, 0.16);`,
  // The sea floor: bright wave-rippled carbonate reef sand, pink/cream coral rubble, shells, and subtle algae troughs.
  'sea floor': /* wgsl */ `
    let bend = 1.65 * wave(p, vec2i(4), 240u) + 0.65 * wave(p, vec2i(10), 241u); let r = 0.5 + 0.5 * sin(6.2831853 * (p.x * 3.0 + p.y * 10.0 + bend)); let crest = 1.0 - pow(1.0 - r, 1.9);
    l.h = 0.1 + 0.34 * crest + 0.12 * rough(p, 10, 3, 242u) + 0.03 * fine; let mineral = rand4(vec2i(p * 1024.0), vec2i(1024), 243u);
    l.c = vec3f(0.68, 0.635, 0.525) * (0.8 + 0.32 * crest) * (0.84 + 0.32 * mineral.x); l.c = mix(l.c, vec3f(0.62, 0.32, 0.34), 0.55 * step(0.94, mineral.y)); l.c = mix(l.c, vec3f(0.24, 0.26, 0.14), 0.42 * smoothstep(0.52, 0.76, wave(p, vec2i(7), 244u)) * (1.0 - crest)); l.rough = 0.76;
    let worm = cells(p, vec2i(12), 245u); if (worm.id.x < 0.16 && worm.d < 0.24) { l.h += 0.35 * (1.0 - worm.d / 0.24) * (0.7 + 0.3 * sin(worm.d * 160.0 + 3.0 * atan2(worm.off.y, worm.off.x))); }
    stones(&l, p, 38, 246u, 0.14, 0.2, 0.72, 0.62, vec3f(1.5, 1.4, 1.28)); shells(&l, p, 22, 247u, 0.18); shells(&l, p, 52, 248u, 0.22);
    strands(&l, p, 14, 249u, 0.07, 0.0055, 0.18, 0.4, 0.34, vec3f(0.68, 0.63, 0.56), vec3f(0.46, 0.4, 0.35)); l.c *= mix(vec3f(1.0), t, 0.45);`,
  // Bark: deeply furrowed vertical plates with cross-cracked scales, subtle moss-tinted crevices, and pale lichen.
  bark: /* wgsl */ `
    let warp = vec2f(0.055 * (rough(p, 5, 3, 260u) - 0.5), 0.0); let a = cells(p + warp, vec2i(16, 5), 261u); let b = cells(p + warp * 1.4, vec2i(36, 15), 262u);
    let furrow = smoothstep(0.025, 0.38, a.edge); let flake = smoothstep(0.0, 0.16, b.edge); let fibre = wave(p + warp, vec2i(240, 18), 263u);
    let crossCrack = smoothstep(0.02, 0.1, abs(fract(p.y * 19.0 + 0.35 * wave(p, vec2i(14), 265u)) - 0.5));
    l.h = 0.6 * furrow * (0.75 + 0.35 * a.id.x) + 0.22 * flake * b.id.x * furrow * (0.75 + 0.25 * crossCrack) + 0.08 * fibre + 0.05 * grit;
    l.c = vec3f(0.25) * mix(vec3f(0.28, 0.27, 0.22), vec3f(1.2, 1.15, 1.1), furrow) * (0.7 + 0.46 * fibre) * (0.76 + 0.44 * b.id.y) * (0.7 + 0.3 * flake) * (0.88 + 0.12 * crossCrack);
    l.rough = 0.92; let q = l; lichen(&l, p, 10, 264u, 0.26); l.c = mix(q.c, l.c, 0.62);`,
  // Rotten wood: splintered soft fibres, cubical brown-rot fissures, rich heartwood tones, and velvety damp green moss.
  'rotten wood': /* wgsl */ `
    let warp = vec2f(0.032 * (rough(p, 6, 3, 280u) - 0.5), 0.0); let fibre = wave(p + warp, vec2i(128, 6), 281u); let cube = cells(p + warp, vec2i(22, 13), 282u); let eaten = smoothstep(0.38, 0.62, rough(p, 4, 3, 283u));
    let gap = 1.0 - smoothstep(0.02, 0.15, cube.edge); l.h = 0.4 + 0.3 * (fibre - 0.5) + eaten * (0.26 * cube.id.x - 0.38 * gap) + 0.06 * grit;
    l.c = vec3f(0.25) * mix(vec3f(1.06, 0.95, 0.84), vec3f(0.96, 0.54, 0.33), eaten) * (0.6 + 0.72 * fibre) * (1.0 - 0.68 * gap * eaten); l.rough = 0.9;
    let green = smoothstep(0.5, 0.7, rough(p, 5, 4, 284u)); l.c = mix(l.c, vec3f(0.11, 0.19, 0.04) * (0.5 + 0.9 * grit), green * 0.78); l.h += 0.15 * green * grit;`,
};
const SHAPE = COMMON + /* wgsl */ `
fn at(x: i32, y: i32) -> f32 { let m = i32(job.size) - 1; return heights[u32((y & m) * i32(job.size) + (x & m))]; }
@compute @workgroup_size(8, 8) fn shape(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x); let y = i32(id.y); let h = at(x, y); let step = TILE / f32(job.size);
  let slope = vec2f(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1)) * job.relief / (2.0 * step);
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  // How much sky each point sees: look out eight ways at three distances for the steepest rise.
  var shut = 0.0;
  for (var k = 0; k < 8; k++) {
    let a = f32(k) * 0.7853982 + 0.3; var rise = 0.0;
    for (var j = 0; j < 4; j++) { let r = f32(job.size) / 1024.0 * array<f32, 4>(2.0, 5.0, 11.0, 22.0)[j]; rise = max(rise, (at(x + i32(round(cos(a) * r)), y + i32(round(sin(a) * r))) - h) * job.relief / (r * step)); }
    shut += rise / sqrt(1.0 + rise * rise);
  }
  textureStore(tiles, vec2i(id.xy), job.layer + N, vec4f(n.xz * 0.5 + 0.5, 1.0 - shut / 8.0, h));
}
`;
const SHRINK = /* wgsl */ `
@group(0) @binding(0) var big: texture_2d_array<f32>;
@group(0) @binding(1) var small: texture_storage_2d_array<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn shrink(@builtin(global_invocation_id) id: vec3u) {
  let p = vec2i(id.xy) * 2; let k = i32(id.z);
  textureStore(small, vec2i(id.xy), k, 0.25 * (textureLoad(big, p, k, 0) + textureLoad(big, p + vec2i(1, 0), k, 0) + textureLoad(big, p + vec2i(0, 1), k, 0) + textureLoad(big, p + vec2i(1, 1), k, 0)));
}
`;

/** Draws the ground and bark tiles on the GPU. size: pixels along an edge, a power of two. */
export async function buildMaterials(device, elements, size = 1024) {
  const { sand, soil, rock } = mineralTints(elements), plain = [1, 1, 1], count = SURFACES.length, levels = Math.log2(size) + 1;
  const tint = { sand, soil, rock, gravel: rock, mud: soil, 'sea floor': sand };
  const texture = device.createTexture({ size: [size, size, count * 2], format: 'rgba8unorm', mipLevelCount: levels, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING });
  const heights = device.createBuffer({ size: size * size * 4, usage: GPUBufferUsage.STORAGE });
  const pipe = (code, entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint } });
  const [shape, shrink, ...draws] = await Promise.all([pipe(SHAPE, 'shape'), pipe(SHRINK, 'shrink'), ...SURFACES.map((s) => pipe(drawing(MAKE[s.name]), 'draw'))]);
  const level = (k) => texture.createView({ dimension: '2d-array', baseMipLevel: k, mipLevelCount: 1 });
  const run = (encoder, pipeline, entries, ...groups) => {
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline); pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })); pass.dispatchWorkgroups(...groups); pass.end();
  };
  const jobs = [];
  for (let layer = 0; layer < count; layer++) {
    const data = new ArrayBuffer(32), job = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    new Uint32Array(data).set([layer, size]); new Float32Array(data).set([SURFACES[layer].relief, 0, ...(tint[SURFACES[layer].name] ?? plain), 1], 2);
    device.queue.writeBuffer(job, 0, data); jobs.push(job);
    const entries = [{ binding: 0, resource: { buffer: job } }, { binding: 1, resource: { buffer: heights } }, { binding: 2, resource: level(0) }], encoder = device.createCommandEncoder();
    run(encoder, draws[layer], entries, size / 8, size / 8); run(encoder, shape, entries, size / 8, size / 8);
    device.queue.submit([encoder.finish()]);
  }
  const encoder = device.createCommandEncoder();
  for (let k = 1; k < levels; k++) run(encoder, shrink, [{ binding: 0, resource: level(k - 1) }, { binding: 1, resource: level(k) }], Math.max(1, (size >> k) / 8), Math.max(1, (size >> k) / 8), count * 2);
  device.queue.submit([encoder.finish()]);
  device.queue.onSubmittedWorkDone().then(() => { heights.destroy(); for (const job of jobs) job.destroy(); });
  return { texture, tiles: texture.createView({ dimension: '2d-array' }) };
}

import { AIR_WGSL } from './air-gpu.js';
import { AURORA_WGSL } from './aurora-gpu.js';

// One full-screen shader draws the planet view: stars, the planet, the sea,
// clouds, aurora and the atmosphere. Distances are in planet radii.
//
// Atmosphere: single scattering marched along the ray, with sunlight and light
// scattered more than once read from the tables of sim/air.js (Hillaire 2020).
// The colours come from the gases of the world, not from a chosen tint.
//
// Clouds: the simulated weather of sim/globalweather.js gives the amount of low
// cloud, tall cloud and ice veil over each place. 3D noise carried by the same
// wind breaks them into shapes, so fronts and spirals are drawn out by the flow
// (advected textures after Neyret, "Advected Textures", 2003). The layer is
// marched as a volume with light that has scattered several times approximated
// after Wrenninge et al. (2013).
//
// Sea: sun glint from wind-roughened slopes (Cox and Munk 1954) and Schlick Fresnel for
// the sky reflection. Ice: GGX specular (Walter et al. 2007). Written from the papers; see REFERENCES.md.

export const MAX_STORMS = 6;
export const MAX_MOONS = 4;
export const UNIFORM_FLOATS = 112;

export const SHADER = /* wgsl */ `
struct Uniforms {
  eye: vec4f,        // position, cells along a face edge
  right: vec4f,      // w: season, -1 to 1
  up: vec4f,         // w: how far between the last two weather steps
  fwd: vec4f,        // w: weight of the first cloud texture copy
  sun: vec4f,        // w: how much taller than life the clouds are drawn
  view: vec4f,       // tan of half field of view, aspect, time, exposure
  look: vec4f,       // 1 with air, cloud amount, relief shading, size of a pixel at distance 1
  misc: vec4f,       // which weather layer is the newest, has sea, number of storms, snow falls here
  sunColour: vec4f,  // colour of the star, w: strength of the aurora
  aurora: vec4f,     // magnetic pole, latitude of the ring in radians
  glow: vec4f,       // colour of the aurora's lower edge, w: how far the sea stood below today's, in metres
  glowHigh: vec4f,   // colour higher up, w: how much colder the world was, in C
  storms: array<vec4f, 12>, // pairs: centre and radius; strength, turn, side, 0
  moons: array<vec4f, ${MAX_MOONS}>, // centre in planet radii and radius, 0 for none
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var colourMap: texture_cube<f32>;
@group(0) @binding(3) var shapeMap: texture_cube<f32>;
@group(0) @binding(4) var climateMap: texture_cube<f32>;
@group(0) @binding(12) var eraMap: texture_cube<f32>;
@group(0) @binding(13) var sheetMap: texture_cube<f32>;
@group(0) @binding(5) var weatherTex: texture_2d_array<f32>;
@group(0) @binding(6) var noiseTex: texture_3d<f32>;
@group(0) @binding(7) var tile: sampler;
@group(0) @binding(8) var<uniform> air: Air;
@group(0) @binding(9) var transmitTex: texture_2d<f32>;
@group(0) @binding(10) var multiTex: texture_2d<f32>;
@group(0) @binding(11) var skyLightTex: texture_2d<f32>;

const PI = 3.14159265;
const SUN = 20.0;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = p[i];
  return o;
}

` + AIR_WGSL + AURORA_WGSL + /* wgsl */ `
fn hitSphere(o: vec3f, d: vec3f, r: f32) -> vec2f {
  let b = dot(o, d);
  let c = dot(o, o) - r * r;
  let h = b * b - c;
  if (h < 0.0) { return vec2f(-1.0, -1.0); }
  let s = sqrt(h);
  return vec2f(-b - s, -b + s);
}

fn hash3(p: vec3f) -> f32 {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn vnoise(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), w.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), w.x), w.y),
             mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), w.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), w.x), w.y), w.z);
}

fn fbm(p0: vec3f) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0;
  for (var i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec3f(17.1, 3.7, 9.2); a *= 0.5; }
  return s;
}

fn rotateAbout(p: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle); let s = sin(angle);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}

// --------------------------------------------------------------------- clouds

// Heights in planet radii, for an Earth-sized world: base and top of the low
// sheets, the tall clouds and the ice veil. u.sun.w draws them taller than life.
const LOW_LO = 0.00012; const LOW_HI = 0.0004;
const TALL_HI = 0.0021;
const VEIL_LO = 0.0016; const VEIL_HI = 0.0019;

struct Sky { low: f32, tall: f32, veil: f32, rain: f32, pA: vec3f, pB: vec3f, eye: f32 };

// The simulated weather over a point of the unit sphere.
fn weatherAt(dir: vec3f) -> Sky {
  let uv = vec2f(atan2(dir.x, dir.z) / (2.0 * PI), acos(clamp(-dir.y, -1.0, 1.0)) / PI);
  let now = i32(u.misc.x); let old = 1 - now; let f = u.up.w;
  let w = mix(textureSampleLevel(weatherTex, tile, uv, old, 0.0), textureSampleLevel(weatherTex, tile, uv, now, 0.0), f);
  var o: Sky;
  o.low = w.x; o.tall = w.y; o.veil = w.z; o.rain = w.w; o.eye = 0.0;
  o.pA = mix(textureSampleLevel(weatherTex, tile, uv, 2 + old, 0.0), textureSampleLevel(weatherTex, tile, uv, 2 + now, 0.0), f).xyz;
  o.pB = mix(textureSampleLevel(weatherTex, tile, uv, 4 + old, 0.0), textureSampleLevel(weatherTex, tile, uv, 4 + now, 0.0), f).xyz;
  // Tropical cyclones are smaller than the grid, so their spirals are drawn here.
  for (var i = 0; i < i32(u.misc.z); i++) {
    let s = u.storms[i * 2]; let t = u.storms[i * 2 + 1];
    let c = dot(dir, s.xyz);
    if (c < 0.9) { continue; }
    let d = acos(min(c, 1.0)) / s.w;
    if (d > 4.0) { continue; }
    let near = exp(-d * d * 0.42);
    // Spiral bands: logarithmic arms that tighten toward the eye.
    let east = normalize(vec3f(s.z, 0.0, -s.x) + vec3f(1e-6, 0.0, 0.0)); let north = cross(s.xyz, east);
    let ang = atan2(dot(dir, north), dot(dir, east));
    let arms = 0.5 + 0.5 * cos(2.0 * (ang * t.z + 2.6 * log(d + 0.08)) - t.y);
    let core = exp(-d * d * 3.0);
    let eye = smoothstep(0.07, 0.13, d);
    let body = near * mix(0.25 + 0.75 * arms, 1.0, core) * t.x;
    o.tall = max(o.tall * (1.0 - near * 0.7), body) * eye;
    o.low = max(o.low * (1.0 - near * 0.7), body * 0.9) * mix(0.35, 1.0, eye);
    o.veil = max(o.veil, near * 0.75 * t.x) * eye;
    o.rain = max(o.rain, body * eye);
    o.eye = max(o.eye, near * (1.0 - eye));
    // Wind the texture round the centre.
    let wound = rotateAbout(dir, s.xyz, t.z * (2.4 * log(d + 0.12) - t.y * 0.5));
    let k = smoothstep(0.02, 0.35, near);
    o.pA = mix(o.pA, wound, k); o.pB = mix(o.pB, wound, k);
  }
  let amount = u.look.y * 2.0;
  o.low = clamp(o.low * amount, 0.0, 1.0); o.tall = clamp(o.tall * amount, 0.0, 1.0); o.veil = clamp(o.veil * amount, 0.0, 1.0);
  return o;
}

fn both(a: vec4f, b: vec4f) -> vec4f {
  // Two copies of the noise fade over each other. Averaging flattens them, so stretch the result back.
  let w = u.fwd.w;
  return (mix(b, a, w) - 0.5) / sqrt(w * w + (1.0 - w) * (1.0 - w)) + 0.5;
}
fn noiseAt(s: Sky, scale: f32, shift: vec3f) -> vec4f {
  return both(textureSampleLevel(noiseTex, tile, s.pA * scale + shift, 0.0), textureSampleLevel(noiseTex, tile, s.pB * scale + shift, 0.0));
}

struct Shapes { heap: f32, cells: f32, wisps: f32 };
// Noise for one place, with finer octaves only where a pixel can show them.
// Each result is spread around zero, from about -1 to 1.
fn shapesAt(s: Sky, pixel: f32) -> Shapes {
  let a = noiseAt(s, 1.3, vec3f(0.13, 0.71, 0.37)) - vec4f(0.68, 0.47, 0.47, 0.47);
  let b = noiseAt(s, 4.7, vec3f(0.53, 0.19, 0.83)) - vec4f(0.68, 0.47, 0.47, 0.47);
  var heap = a.r * 1.5 + b.r * 1.5 + b.b * 0.7;
  var cells = a.b * 0.7 + b.g * 1.1 + b.a * 0.9;
  var wisps = a.r * 1.6 + b.r * 1.7;
  let k3 = 1.0 - smoothstep(0.003, 0.009, pixel);
  if (k3 > 0.0) {
    let c = noiseAt(s, 17.0, vec3f(0.29, 0.61, 0.07)) - vec4f(0.68, 0.47, 0.47, 0.47);
    heap += (c.r * 0.9 + c.b * 0.55) * k3; cells += (c.g * 0.9 + c.a * 0.5) * k3; wisps += c.r * 1.2 * k3;
  }
  let k4 = 1.0 - smoothstep(0.0004, 0.002, pixel);
  if (k4 > 0.0) {
    let c = noiseAt(s, 71.0, vec3f(0.47, 0.23, 0.91)) - vec4f(0.68, 0.47, 0.47, 0.47);
    heap += (c.g * 0.5 + c.a * 0.3) * k4; cells += (c.g * 0.7 + c.a * 0.4) * k4; wisps += c.r * 0.6 * k4;
  }
  let k5 = 1.0 - smoothstep(0.00008, 0.0004, pixel);
  if (k5 > 0.0) {
    let c = noiseAt(s, 290.0, vec3f(0.77, 0.43, 0.11)) - vec4f(0.68, 0.47, 0.47, 0.47);
    heap += c.g * 0.4 * k5; cells += (c.g * 0.5 + c.a * 0.3) * k5;
  }
  return Shapes(heap, cells, wisps);
}

// Thickness of each kind of cloud over a place, 0 to 1: the simulated amount pushed up and down by noise.
fn amounts(s: Sky, n: Shapes) -> vec3f {
  let low = clamp((s.low * 1.9 - 0.62 + n.cells * 0.95) / 1.7, 0.0, 1.0) * smoothstep(0.02, 0.25, s.low);
  let tall = clamp((s.tall * 2.1 - 0.55 + n.heap * 0.95) / 1.8, 0.0, 1.0) * smoothstep(0.02, 0.2, s.tall);
  let veil = clamp((s.veil * 1.7 - 0.45 + n.wisps * 0.8) / 1.7, 0.0, 1.0) * smoothstep(0.02, 0.25, s.veil);
  return vec3f(low, tall, veil);
}

// Share of the heights from a to b that lie between lo and hi.
fn overlap(a: f32, b: f32, lo: f32, hi: f32) -> f32 {
  return clamp((min(b, hi) - max(a, lo)) / max(b - a, 1e-9), 0.0, 1.0);
}
// Mean optical depth per planet radius between two heights (in planet radii, before stretching).
fn thicknessOver(ha: f32, hb: f32, a: vec3f) -> f32 {
  let h0 = min(ha, hb); let h1 = max(ha, hb) + 1e-6;
  let low = a.x * a.x * overlap(h0, h1, LOW_LO, mix(LOW_LO, LOW_HI, 0.3 + 0.7 * a.x)) * 60000.0;
  // Heaped tops: a tall cloud is as high as it is thick. The top fades out over its upper third.
  let tallTop = mix(LOW_HI, TALL_HI, a.y);
  let tall = a.y * a.y * 1.25 * (0.7 * overlap(h0, h1, LOW_LO, mix(LOW_LO, tallTop, 0.7)) + 0.3 * overlap(h0, h1, LOW_LO, tallTop)) * 17000.0;
  let veil = a.z * a.z * overlap(h0, h1, VEIL_LO, VEIL_HI) * 5200.0;
  return low + tall + veil;
}

// Share of sunlight the clouds let through to the ground at p.
fn cloudShade(p: vec3f, sun: vec3f, pixel: f32) -> f32 {
  if (u.look.y <= 0.0) { return 1.0; }
  let up = normalize(p);
  let mu = max(dot(up, sun), 0.12);
  let q = normalize(p + sun * (0.0007 * u.sun.w / mu));
  let s = weatherAt(q);
  if (max(s.low, max(s.tall, s.veil)) < 0.02) { return 1.0; }
  let a = amounts(s, shapesAt(s, pixel));
  // Thick cloud still passes a fifth or so of the light, spread out.
  return 0.16 + 0.84 * exp(-(a.x * a.x * 6.0 + a.y * 9.0 + a.z * 0.5));
}

struct Cloud { lit: vec3f, keep: f32, t: f32 };
fn marchClouds(eye: vec3f, rd: vec3f, sun: vec3f, tGround: f32, jitter: f32) -> Cloud {
  var o: Cloud;
  o.lit = vec3f(0.0); o.keep = 1.0; o.t = 1e9;
  let k = u.sun.w;
  let top = 1.0 + TALL_HI * k; let base = 1.0 + LOW_LO * 0.6 * k;
  let outer = hitSphere(eye, rd, top);
  if (outer.y <= 0.0) { return o; }
  let inner = hitSphere(eye, rd, base);
  let r0 = length(eye);
  var t0 = max(outer.x, 0.0); var t1 = outer.y;
  if (r0 >= base) { if (inner.x > 0.0) { t1 = inner.x; } } else { t0 = inner.y; }
  if (tGround > 0.0) { t1 = min(t1, tGround); }
  if (t1 <= t0) { return o; }
  let far = smoothstep(0.05, 0.9, r0 - 1.0);
  t1 = min(t1, t0 + 0.6);
  // Rays that graze the limb cross far more cloud, so they get more steps.
  let slant = clamp((t1 - t0) / (TALL_HI * k) - 1.0, 0.0, 8.0) / 8.0;
  let steps = i32(mix(26.0, 10.0, far) + slant * 12.0);
  // Looking down from far off, the steps crowd toward the ground, where the thin sheets are.
  let down = tGround > 0.0 && r0 > top;
  let jit = mix(jitter, 0.5, far);
  let mu = dot(rd, sun);
  let ahead = 4.0 * PI * (0.75 * phaseHG(mu, 0.8) + 0.25 * phaseHG(mu, -0.25));
  var weight = 0.0; var reach = 0.0;
  for (var i = 0; i < steps; i++) {
    if (o.keep < 0.03) { break; }
    var a0 = f32(i) / f32(steps); var b0 = f32(i + 1) / f32(steps);
    if (down) { a0 = 1.0 - (1.0 - a0) * (1.0 - a0); b0 = 1.0 - (1.0 - b0) * (1.0 - b0); }
    let ta = mix(t0, t1, a0); let seg = mix(t0, t1, b0) - ta;
    let t = ta + jit * seg;
    let p = eye + rd * t;
    let r = length(p); let up = p / r;
    let h = (r - 1.0) / k;
    let s = weatherAt(up);
    if (max(s.low, max(s.tall, s.veil)) < 0.02) { continue; }
    let pixel = u.look.w * t;
    let n = shapesAt(s, pixel);
    let a = amounts(s, n);
    let sig = thicknessOver((length(eye + rd * ta) - 1.0) / k, (length(eye + rd * (ta + seg)) - 1.0) / k, a) / k;
    if (sig <= 0.0) { continue; }
    // Cloud between here and the sun: three samples, each further off.
    var tau = 0.0; var gone = 0.0; var len = 0.00045 * k;
    for (var j = 0; j < 3; j++) {
      let q = p + sun * (gone + len * 0.5);
      let qr = length(q); let rise = dot(q, sun) / qr * len * 0.5 / k; let qh = (qr - 1.0) / k;
      let sq = weatherAt(q / qr);
      let nq = shapesAt(sq, max(pixel, 0.0012));
      tau += thicknessOver(qh - rise, qh + rise, amounts(sq, nq)) / k * len;
      gone += len; len *= 2.4;
    }
    let muS = dot(up, sun);
    let lofty = min(h * airStretch(), air.top.x);
    let light = sunTransmit(lofty, muS);
    // Light that has bounced many times inside a cloud fades far more slowly than the direct beam.
    let direct = ahead * 0.2 * exp(-tau) + 0.34 * exp(-tau * 0.22) + 0.26 * exp(-tau * 0.04);
    let powder = mix(0.6, 1.0, 1.0 - exp(-sig * seg * 2.0));
    let around = skyGlow(lofty, muS) * (0.5 + 0.5 * clamp(h / LOW_HI, 0.0, 1.0));
    let a1 = 1.0 - exp(-sig * seg);
    o.lit += (light * direct * powder / PI * 0.9 + around * 0.9) * (o.keep * a1);
    reach += t * o.keep * a1; weight += o.keep * a1;
    o.keep *= 1.0 - a1;
  }
  o.lit *= u.sunColour.rgb * SUN;
  if (weight > 0.0) { o.t = reach / weight; }
  return o;
}

// ---------------------------------------------------------------------- tone

fn tonemap(c: vec3f) -> vec3f {
  let x = c * u.view.w * 0.19;
  let m = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  // From space the lit air veils everything, so pictures from orbit are printed with more contrast.
  let deep = mix(1.0, 1.62, smoothstep(0.02, 0.6, length(u.eye.xyz) - 1.0));
  return pow(clamp(m, vec3f(0.0), vec3f(1.0)), mix(vec3f(1.0), vec3f(0.93, 1.0, 1.14), (deep - 1.0) * 1.6) * deep / 2.2);
}

fn ggx(nh: f32, rough: f32) -> f32 {
  let a2 = rough * rough * rough * rough;
  let d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}

// ---- Moons ----
// Bare rock worn by impacts: bowls with raised rims at every size, small ones far more common than large
// (Neukum and others 2001), over darker plains where old lava filled the largest basins.
fn pits(p: vec3f, size: f32, seed: f32, share: f32) -> vec2f {
  let q = p * size; let base = floor(q); var h = 0.0; var ray = 0.0;
  for (var k = 0; k < 27; k++) {
    let c = base + vec3f(f32(k % 3) - 1.0, f32((k / 3) % 3) - 1.0, f32(k / 9) - 1.0);
    let r0 = hash3(c + seed); if (r0 > share) { continue; }
    let at = c + 0.25 + 0.5 * vec3f(hash3(c + seed + 5.1), hash3(c + seed + 9.7), hash3(c + seed + 13.3));
    // Only craters whose centre lies near the surface count, measured from the centre put onto it.
    let onto = normalize(at) * size; if (length(onto - at) > 0.6) { continue; }
    let r = 0.16 + 0.3 * hash3(c + seed + 21.0); let d = length(q - onto) / r; if (d > 3.0) { continue; }
    let bowl = select(0.0, (d * d - 1.0) * 0.55, d < 1.0); let rim = 0.28 * exp(-(d - 1.0) * (d - 1.0) * select(9.0, 26.0, d < 1.0));
    h += (bowl + rim) * r; ray += step(hash3(c + seed + 31.0), 0.14) * exp(-d * 1.1) * (0.6 + 0.8 * vnoise(normalize(q - onto) * 9.0));
  }
  return vec2f(h / size, ray);
}
fn moonHeight(p: vec3f, seed: f32, fine: f32) -> f32 {
  var h = pits(p, 2.6, seed, 0.55).x + pits(p, 6.0, seed + 40.0, 0.6).x + pits(p, 14.0, seed + 80.0, 0.6).x * (1.0 - smoothstep(0.012, 0.03, fine));
  // Craters smaller than a few pixels fade out instead of flickering.
  let mid = 1.0 - smoothstep(0.004, 0.012, fine); let small = 1.0 - smoothstep(0.0015, 0.005, fine);
  if (mid > 0.0) { h += mid * pits(p, 34.0, seed + 120.0, 0.6).x; }
  if (small > 0.0) { h += small * pits(p, 80.0, seed + 160.0, 0.6).x; }
  return h + 0.012 * fbm(p * 7.0 + seed);
}
struct Moon { t: f32, lit: vec3f };
fn moonsAlong(eye: vec3f, rd: vec3f, sun: vec3f, sunCol: vec3f) -> Moon {
  var o: Moon; o.t = -1.0;
  for (var i = 0; i < ${MAX_MOONS}; i++) {
    let m = u.moons[i]; if (m.w <= 0.0) { continue; }
    let hit = hitSphere(eye - m.xyz, rd, m.w).x;
    if (hit <= 0.0 || (o.t > 0.0 && hit > o.t)) { continue; }
    let p = (eye + rd * hit - m.xyz) / m.w; let seed = f32(i) * 17.0 + 3.0; let fine = u.look.w * hit / m.w; let e = max(fine * 1.5, 0.0015);
    let x = normalize(cross(vec3f(0.13, 1.0, 0.07), p)); let y = cross(p, x);
    let h0 = moonHeight(p, seed, fine); let slope = vec2f(moonHeight(normalize(p + x * e), seed, fine) - h0, moonHeight(normalize(p + y * e), seed, fine) - h0) / e;
    let n = normalize(p - (x * slope.x + y * slope.y) * 0.62);
    let plains = smoothstep(0.5, 0.64, fbm(p * 1.5 + seed * 3.0)); let grain = fbm(p * 26.0);
    var c = mix(vec3f(0.30, 0.285, 0.265), vec3f(0.115, 0.112, 0.115), plains * 0.85) * (0.78 + 0.44 * grain);
    c += vec3f(0.17) * min(1.0, pits(p, 2.6, seed, 0.55).y * 0.6 + pits(p, 6.0, seed + 40.0, 0.6).y * 0.35);
    // Dust sends light back the way it came, so a full moon looks flat (Lommel and Seeliger).
    let mu0 = max(dot(n, sun), 0.0); let mu = max(dot(n, -rd), 0.02);
    // The planet's shadow, and the light it throws on the moon's night side.
    let place = m.xyz + p * m.w; let along = dot(place, sun); let shade = select(1.0, smoothstep(0.97, 1.03, length(place - sun * along)), along < 0.0);
    let toPlanet = -normalize(m.xyz); let full = 0.5 + 0.5 * dot(normalize(m.xyz), sun);
    o.lit = c * (sunCol * 0.62 * mu0 / (mu0 + mu) * step(0.0, dot(p, sun) + 0.06) * shade + vec3f(0.25, 0.4, 0.7) * 0.5 * (1.0 - full) * max(dot(n, toPlanet), 0.0) / dot(m.xyz, m.xyz));
    o.t = hit;
  }
  return o;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let eye = u.eye.xyz;
  let rd = normalize(u.fwd.xyz + in.uv.x * u.view.y * u.view.x * u.right.xyz + in.uv.y * u.view.x * u.up.xyz);
  let sun = u.sun.xyz;
  let sunCol = u.sunColour.rgb * SUN;
  let hasAir = u.look.x > 0.0;
  let jitter = fract(52.9829189 * fract(dot(in.pos.xy, vec2f(0.06711056, 0.00583715))));

  // Stars, and the star's disc.
  var colour = vec3f(0.0);
  let cellp = floor(rd * 520.0);
  let star = hash3(cellp);
  if (star > 0.9985) { colour = vec3f(1.5 + 6.0 * hash3(cellp + 3.0)) * (0.3 + 0.7 * hash3(cellp + 9.0)) * 0.6; }
  let toSun = dot(rd, sun);
  colour += u.sunColour.rgb * (smoothstep(0.99996, 0.99999, toSun) * 400.0 + pow(max(toSun, 0.0), 900.0) * 8.0);

  let ground = hitSphere(eye, rd, 1.0);
  let hitGround = ground.x > 0.0;

  let moon = moonsAlong(eye, rd, sun, sunCol); let inFront = moon.t > 0.0 && (!hitGround || moon.t < ground.x);
  if (inFront) { colour = moon.lit; }
  // Nothing of the planet or its air lies before a moon on the near side.
  if (inFront && moon.t < length(eye)) { return vec4f(tonemap(colour), 1.0); }

  if (hitGround) {
    let p = eye + rd * ground.x;
    let pixel = u.look.w * ground.x;
    // Close up, one map cell covers many pixels. Bend the lookup with fine noise
    // so borders between cells read as natural edges, not squares.
    let cells = u.eye.w;
    let bend = vec3f(fbm(p * cells * 0.8), fbm(p * cells * 0.8 + 31.7), fbm(p * cells * 0.8 + 67.3)) - 0.47;
    let q = normalize(p + bend * (2.2 / cells));
    var base = textureSampleLevel(colourMap, smp, q, 0.0);
    let shp = textureSampleLevel(shapeMap, smp, q, 0.0);
    let up = normalize(p);
    var climate = textureSampleLevel(climateMap, smp, q, 0.0);
    // An earlier age: other biomes, shelves the sea had left or land it had taken, and ice sheets.
    let era = textureSampleLevel(eraMap, smp, q, 0.0);
    let e1 = fbm(p * cells * 0.45 + 3.0); let e2 = fbm(p * cells * 2.2 + 9.0);
    let sheet = textureSampleLevel(sheetMap, smp, q, 0.0).r;
    if (climate.w < 0.0 && base.a > 0.75 && u.glow.w > 1.0) {
      let bare = smoothstep(-u.glow.w - 12.0, -u.glow.w + 12.0, climate.w + (e2 - 0.5) * 30.0);
      if (bare > 0.5) { base = vec4f(mix(era.rgb, vec3f(0.42, 0.36, 0.24), 0.35), 0.0); }
    } else if (climate.w >= 0.0 && climate.w < -u.glow.w + (e2 - 0.5) * 20.0 && base.a < 0.4 && u.glow.w < -1.0) {
      base = vec4f(0.02, 0.12, 0.17, 1.0);
    } else if (base.a < 0.1) {
      let moved = smoothstep(0.25, 0.75, era.a + (e1 - 0.5) * 0.9 + (e2 - 0.5) * 0.35);
      base = vec4f(mix(base.rgb, era.rgb, moved * step(0.01, era.a)), base.a);
    }
    climate.x -= u.glowHigh.w * (0.4 + 1.8 * up.y * up.y);
    let iced = sheet > 0.01 && sheet + (e1 - 0.5) * 0.8 + (e2 - 0.5) * 0.3 > 0.5 && climate.w > -u.glow.w - 160.0;
    // Domes of ice: smooth and bright inland, blue and broken toward the edge.
    if (iced) { base = vec4f(mix(vec3f(0.55, 0.7, 0.8), vec3f(0.84, 0.88, 0.92), smoothstep(0.35, 1.0, sheet)) * (0.9 + 0.15 * e2), 0.5); }
    // Land detail finer than the map: patches of lighter and darker ground at
    // three sizes, a little hue drift, and bare rock showing on steep slopes.
    let k1 = fbm(p * cells * 1.7);
    let k2 = fbm(p * cells * 6.0 + 11.0);
    if (base.a < 0.75) {
      let k3 = vnoise(p * cells * 24.0);
      let shade = 0.8 + 0.3 * k1 + 0.16 * k2 + 0.03 * k3;
      let drift = vec3f(1.0 + 0.08 * (k2 - 0.5), 1.0, 1.0 - 0.1 * (k1 - 0.5));
      var land = base.rgb * shade * drift;
      let steep = smoothstep(0.03, 0.12, length(shp.xyz) + (k2 - 0.5) * 0.04);
      land = mix(land, vec3f(0.42, 0.39, 0.36) * (0.8 + 0.4 * k3), steep * 0.6 * (1.0 - step(0.4, base.a)));
      // Map colours are picked to read well on a flat sheet. Real land reflects
      // less light, which lets the blue of the air show over it as it does on Earth.
      // Forest from orbit is a dark olive, near 4 percent grey in blue; bare ground keeps its warmth.
      let grey = dot(land, vec3f(0.3, 0.55, 0.15)); let leafy = smoothstep(0.0, 0.12, land.g - land.r);
      land = max(mix(vec3f(grey), land, 0.95) * mix(vec3f(0.72, 0.72, 0.5), vec3f(1.5, 0.6, 0.12), leafy), vec3f(0.004));
      base = vec4f(mix(land, base.rgb * shade * drift * 0.9, step(0.4, base.a)), base.a);
    }
    // Shelf water is bright only where it is a few metres deep; the rest of the shelf goes dark with depth.
    if (base.a > 0.75) {
      let pale = smoothstep(0.06, 0.42, base.g) ; let reef = fbm(p * 34.0);
      base = vec4f(mix(vec3f(0.004, 0.018, 0.055), vec3f(0.02, 0.17, 0.22), pow(pale, 2.2) * (0.35 + 0.9 * reef)), base.a);
    }
    // Coasts blend the codes for land and water, so molten rock is checked against its own map.
    let molten = base.a > 0.15 && base.a < 0.35 && climate.z > 0.1;
    // Snow and sea ice come and go with the season.
    if (u.misc.w > 0.0 && !molten) {
      let warmth = climate.x + climate.y * u.right.w * sign(up.y) + (k1 - 0.5) * 9.0 + (k2 - 0.5) * 5.0;
      let wet = base.a > 0.75;
      let cover = select(smoothstep(0.5, -4.5, warmth) * smoothstep(0.02, 0.12, shp.w + 0.06), smoothstep(-5.0, -8.0, warmth), wet);
      // Floes and leads in the ice.
      let cracks = select(1.0, smoothstep(0.2, 0.4, k2 + cover * 0.45), wet);
      let snow = vec3f(0.8, 0.84, 0.89) * (0.86 + 0.2 * k1);
      base = vec4f(mix(base.rgb, snow, cover * cracks * 0.94), mix(base.a, 0.5, step(0.5, cover * cracks)));
    }
    let n = normalize(p - shp.xyz * u.look.z);
    let muS = dot(up, sun);
    var light = vec3f(1.0);
    if (hasAir) { light = sunTransmit(0.0, muS); }
    let facing = max(dot(n, sun), 0.0) * smoothstep(-0.02, 0.06, muS);
    var shade = 1.0;
    if (hasAir && muS > -0.05) { shade = cloudShade(p, sun, pixel); }
    var surface = base.rgb * (facing * light * shade * sunCol / PI);
    // Light from the sky keeps shadows from going black, and fades through twilight.
    var around = vec3f(0.0);
    if (hasAir) {
      around = skyGlow(0.0, muS) * sunCol;
      surface += base.rgb * around * (0.45 + 0.55 * shade);
    }
    // Sea: sun glitter from a rough surface, and the sky reflected toward the limb.
    let gloss = base.a;
    if (gloss > 0.35) {
      let water = step(0.75, gloss);
      let hv = normalize(sun - rd);
      let rough = 0.45;
      let nv = max(dot(up, -rd), 0.02);
      let fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
      // Ice shines from one roughness. Sea glitters from the slopes that wind gives its waves
      // (Cox and Munk 1954), so the glint spreads and breaks up where the wind drops and rises.
      let c = max(dot(up, hv), 0.05);
      let wind = 2.0 + 11.0 * fbm(p * 9.0 + vec3f(3.0));
      let mss = 0.003 + 0.00512 * wind;
      let waves = exp(-(1.0 - c * c) / (c * c * mss)) / (PI * mss * c * c * c * c);
      let bounce = 0.02 + 0.98 * pow(1.0 - max(dot(hv, -rd), 0.0), 5.0);
      let ice = min(ggx(c, rough) * mix(0.02, fres, 0.5) / (4.0 * nv) * facing, 0.5) * 0.15;
      let sea = bounce * waves / (4.0 * nv) * smoothstep(-0.02, 0.06, muS);
      surface += light * shade * sunCol * mix(ice, sea / (1.0 + 2.0 * sea), water);
      if (hasAir) { surface = mix(surface, around * 0.9, fres * water * 0.6); }
    }
    // Molten rock glows through a dark crust, brightest in the cracks.
    if (molten) {
      // Cracks where the crust parts, as ridges of noise at two sizes; lakes of open melt glow evenly.
      let crack = 1.0 - abs(fbm(p * 26.0) * 2.0 - 1.0);
      let fine = 1.0 - abs(fbm(p * 95.0 + vec3f(5.0)) * 2.0 - 1.0);
      let open = smoothstep(0.62, 0.72, fbm(p * 9.0 + vec3f(u.view.z * 0.01)));
      let heat = pow(crack, 10.0) * 0.8 + pow(fine, 14.0) * 0.35 + open * 0.5;
      surface += vec3f(3.0, 0.8, 0.12) * heat;
    }
    colour = surface;
  }

  if (!hasAir) { return vec4f(tonemap(colour), 1.0); }

  var cloud: Cloud;
  cloud.keep = 1.0; cloud.t = 1e9; cloud.lit = vec3f(0.0);
  if (u.look.y > 0.0) { cloud = marchClouds(eye, rd, sun, select(-1.0, ground.x, hitGround), jitter); }

  // Lightning: brief flashes inside deep storm cloud, seen best on the night side.
  if (cloud.keep < 0.7) {
    let pc = normalize(eye + rd * cloud.t);
    let cell = floor(pc * 40.0);
    let tick = floor(u.view.z * 5.0 + hash3(cell) * 50.0);
    if (hash3(cell + vec3f(tick)) > 0.985) {
      let s = weatherAt(pc);
      let dark = smoothstep(0.1, -0.15, dot(pc, sun));
      // A soft glow lighting the cloud from inside, not a point.
      let d = length(fract(pc * 40.0) - 0.5);
      cloud.lit += vec3f(0.7, 0.78, 1.0) * (smoothstep(0.45, 0.8, s.tall) * dark * exp(-d * d * 18.0) * 2.2 * (1.0 - cloud.keep));
    }
  }

  // The air between the eye and whatever the ray reached, with the cloud set into it.
  let shell = hitSphere(eye, rd, 1.0 + air.top.x);
  if (shell.y > 0.0) {
    let t0 = max(shell.x, 0.0);
    let t1 = select(shell.y, ground.x, hitGround);
    // Air is drawn taller than life, clouds less so. Put the cloud where the air
    // above it is what it would be at true scale.
    var tCloud = 1e9;
    if (cloud.keep < 0.999) {
      let h = (length(eye + rd * cloud.t) - 1.0) / u.sun.w * airStretch();
      let at = hitSphere(eye, rd, 1.0 + h);
      tCloud = select(cloud.t, at.x, at.x > 0.0);
      tCloud = clamp(tCloud, t0, t1);
    }
    // The air is densest where the ray passes closest to the planet. Split the
    // ray there and crowd the steps of both halves toward that point.
    let tc = clamp(-dot(eye, rd), t0, t1);
    const HALF = 16;
    let phaseR = 3.0 / (16.0 * PI) * (1.0 + toSun * toSun);
    let phaseM = miePhase(toSun);
    var through = vec3f(1.0); var glow = vec3f(0.0);
    var prev = t0; var placed = false;
    for (var i = 0; i < 2 * HALF; i++) {
      var tNext: f32;
      if (i < HALF) {
        let f = 1.0 - (f32(i) + 1.0) / f32(HALF);
        tNext = tc - (tc - t0) * f * f;
      } else {
        let f = (f32(i - HALF) + 1.0) / f32(HALF);
        tNext = tc + (t1 - tc) * f * f;
      }
      if (!placed && tNext >= tCloud) {
        glow += through * cloud.lit; through *= cloud.keep; placed = true;
      }
      let dt = tNext - prev;
      if (dt <= 0.0) { continue; }
      let p = eye + rd * (prev + dt * 0.5);
      prev = tNext;
      let r = length(p); let h = max(r - 1.0, 0.0); let mu = dot(p / r, sun);
      let q = airDensities(h);
      let sR = air.rayleigh.rgb * q.x; let sM = air.mieScatter.rgb * q.y;
      let ext = max(sR + air.mieExtinct.rgb * q.y + air.ozone.rgb * q.z, vec3f(1e-7));
      let step = exp(-ext * dt);
      let gain = through * (1.0 - step) / ext;
      glow += gain * (sunTransmit(h, mu) * (sR * phaseR + sM * phaseM) + multiScatter(h, mu) * (sR + sM)) * sunCol;
      through *= step;
    }
    colour = colour * through + glow;
  }
  let ring = Aurora(u.glow.rgb, u.glowHigh.rgb, u.aurora.xyz, u.aurora.w, u.sunColour.w, max(airStretch() * 0.6, 1.0), u.view.z);
  colour += auroraAlong(noiseTex, tile, ring, eye, rd, sun, select(-1.0, ground.x, hitGround), jitter, 0.0) * mix(0.4, 1.0, cloud.keep);
  return vec4f(tonemap(colour) + (jitter - 0.5) / 255.0, 1.0);
}
`;

import { MAX_BEETLES } from './beetle.js';
import { TREE_FADE } from './flora.js';
import { STARS } from './system-shaders.js';
import { AIR_WGSL } from './air-gpu.js';
import { AURORA_WGSL } from './aurora-gpu.js';

// Shaders for the ground-level view: sky, terrain, water, plants and rain.
//
// Sky: the gases and dust of the world, with light that scatters many times, from
// the tables of sim/air.js (Hillaire 2020). It is drawn once into a small sky
// picture whenever the sun or the haze changes. Everything else reads
// that picture for the sky behind it, for haze, for light from the sky and for
// reflections, so all of them agree.
// Water: Fresnel reflection after Schlick (1994), colour lost with depth after
// the Beer-Lambert law. Written from the papers; see REFERENCES.md.

export const UNIFORM_FLOATS = 288;
export const MAX_METEORS = 7;
export const MAX_LIGHTS = 8;
export const SHADOW_EXTENT = 24000;

const COMMON = /* wgsl */ `
struct G {
  viewProj: mat4x4f,
  shadowVP: mat4x4f,
  eye: vec4f,      // position, time
  sun: vec4f,      // direction to the sun
  sunCol: vec4f,   // sunlight reaching the ground
  right: vec4f,    // camera right, tan of half the field of view
  up: vec4f,       // camera up, aspect
  fwd: vec4f,      // camera forward, exposure
  weather: vec4f,  // cloud cover, rain, wind, lightning flash
  air: vec4f,      // density, haze, planet radius in metres, ground wetness
  tint: vec4f,     // air colour, ground mist
  region: vec4f,   // patch size in metres, cells per edge, shadow range, mesh step
  windDir: vec4f,  // wind direction x and z, vertices per mesh edge, how overcast it is overhead
  cloud: vec4f,    // cloud base height, layer thickness, storm strength, height of the ground here
  bolt: vec4f,     // where lightning is striking, and how bright
  post: vec4f,     // cloud steps, air steps, near and far planes
  land: vec4f,     // colour of the country beyond the patch, and its height
  sea: vec4f,      // water surface over the eye (below -900 for none), 1 when the eye is under it, seabed kind
  lamp: vec4f,     // strength of the lamp the eye carries, number of lights below
  moon: vec4f,     // direction to the moon, how much it lights the night
  lights: array<vec4f, 16>, // pairs: position and reach in metres, colour times strength
  airflow: vec4f,  // how far the air has moved (x, z) in metres, wind speed in m/s, gustiness 0 to 1
  swell: vec4f,    // sea wave height (significant, m), length of the longest waves (m), their phase, 0
  current: vec4f,  // tidal stream (x, z) and wind drift at the surface (x, z), m/s
  travel: vec4f,   // how far the surface water has moved (x, z), the way the waves run (x, z)
  aloft: vec4f,    // how far the clouds have moved (x, z), lake wave height and length
  detail: vec4f,   // the fine ground mesh round the eye: centre x and z, half its width (0 when off), vertex spacing
  meteors: array<vec4f, 15>, // number of meteors; then pairs: tail direction and brightness, head direction and greenness
  airR: vec4f,     // gas: scattering at the ground per metre, scale height in metres
  airM: vec4f,     // dust and haze: scattering, scale height
  airX: vec4f,     // dust and haze: scattering and absorption, snow lying on the ground 0 to 1
  airG: vec4f,     // how strongly dust scatters forward, by colour; share of the rain that falls as snow
  ring: vec4f,     // magnetic pole as seen from here, latitude of the aurora ring
  glow: vec4f,     // aurora colour low down, strength
  glowHigh: vec4f, // aurora colour high up, 0
  eyes: vec4f,     // how far the eye has opened in twilight, 1 in canyon country, 1 while the living world runs, autumn: 0 green, 1 turned, 2 bare
  lava: vec4f,     // lava lake: centre x and z, radius (0 for none), level
};
@group(0) @binding(0) var<uniform> u: G;
@group(0) @binding(1) var smp: sampler;

const PI = 3.14159265;
const SUN = 20.0;

fn hash2(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1, 0)), w.x), mix(hash2(i + vec2f(0, 1)), hash2(i + vec2f(1, 1)), w.x), w.y);
}
fn fbm(p0: vec2f, octaves: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0; var n = 0.0;
  for (var i = 0; i < octaves; i++) { s += a * vnoise(p); n += a; p = p * 2.03 + vec2f(17.1, 9.2); a *= 0.5; }
  return s / n;
}
// Light focused by the moving water surface onto whatever lies below it: bright
// ridges where two drifting noise fields cross.
fn caustic(p: vec2f, t: f32) -> f32 {
  let a = vnoise(p * 0.85 + vec2f(t * 0.32, t * 0.21));
  let b = vnoise(p * 1.25 - vec2f(t * 0.24, -t * 0.29) + 7.0);
  let c = vnoise(p * 2.3 + vec2f(-t * 0.4, t * 0.33) + 13.0);
  let ridge = 1.0 - abs(a - b) * 2.2 - abs(b - c) * 0.6;
  return pow(clamp(ridge, 0.0, 1.0), 5.0);
}

// ---- Wind ----
// Gusts are patches of faster air, 20 to 80 m across, carried downwind with the air,
// so a gust is seen rolling across grass, trees and water. Returns a factor about 1.
fn gust(xz: vec2f) -> f32 {
  let q = xz - u.airflow.xy;
  let big = vnoise(q * 0.018) * 0.65 + vnoise(q * 0.047 + 3.1) * 0.35;
  let small = vnoise(q * 0.13 + vec2f(u.eye.w * 0.7, 0.0));
  return max(0.0, 1.0 + u.airflow.w * ((big - 0.5) * 3.0 + (small - 0.5) * 0.8));
}

// ---- Waves ----
// Six trains of waves run roughly downwind, from the longest down to short chop. Each
// is a Gerstner wave: water moves in circles, so crests sharpen and troughs flatten.
// Shorter trains run slower: a wave of length L moves at sqrt(g L / 2 pi).
const WAVES = 6;
const WAVE_TURN = array<f32, 6>(0.0, 0.42, -0.5, 0.8, -0.24, 1.05);
const WAVE_LEN = array<f32, 6>(1.0, 0.61, 0.4, 0.26, 0.16, 0.1);
const WAVE_AMP = array<f32, 6>(0.5, 0.33, 0.24, 0.16, 0.11, 0.08);
struct Wave { dir: vec2f, k: f32, a: f32, phase: f32 };
// Wave train i on water of the given depth. Sea water is at level 0; anything else is a lake or river.
fn waveTrain(i: i32, level: f32, depth: f32) -> Wave {
  var w: Wave;
  let lake = abs(level) > 0.05;
  let hs = select(u.swell.x, u.aloft.z, lake);
  let len = select(u.swell.y, u.aloft.w, lake) * WAVE_LEN[i];
  let base = select(u.travel.zw, u.windDir.xy, lake);
  let c = cos(WAVE_TURN[i]); let s = sin(WAVE_TURN[i]);
  w.dir = vec2f(base.x * c - base.y * s, base.x * s + base.y * c);
  w.k = 6.2831853 / max(len, 0.2);
  // Waves no taller than a seventh of their length, and they break where the water
  // is shallower than about 1.3 times their height.
  w.a = min(min(hs * WAVE_AMP[i], 0.09 / w.k), depth * 0.35);
  // The longest train's phase; a train of relative length r runs at 1 / sqrt(r) of its rate.
  w.phase = select(u.swell.z, u.eye.w * sqrt(9.81 * 6.2831853 / max(u.aloft.w, 0.2)), lake) / sqrt(WAVE_LEN[i]);
  return w;
}
// Sideways and upward movement of the surface at xz.
fn waveShift(xz: vec2f, level: f32, depth: f32, smallest: f32) -> vec3f {
  var o = vec3f(0.0);
  for (var i = 0; i < WAVES; i++) {
    let w = waveTrain(i, level, depth);
    let len = 6.2831853 / w.k;
    let keep = smoothstep(smallest, smallest * 2.0, len);
    if (keep <= 0.0) { break; }
    let th = w.k * dot(w.dir, xz) - w.phase;
    let q = 0.75 / (w.k * max(w.a, 1e-4) * f32(WAVES));
    let steep = min(q, 1.0) * w.a;
    o += vec3f(w.dir.x * steep * cos(th), w.a * sin(th), w.dir.y * steep * cos(th)) * keep;
  }
  return o;
}
// Surface normal at xz, and how bunched the surface is (below about 0.4 a crest is about to break).
fn waveNormal(xz: vec2f, level: f32, depth: f32, smallest: f32) -> vec4f {
  var n = vec3f(0.0, 1.0, 0.0);
  var bunch = 1.0;
  for (var i = 0; i < WAVES; i++) {
    let w = waveTrain(i, level, depth);
    let len = 6.2831853 / w.k;
    let keep = smoothstep(smallest, smallest * 2.0, len);
    if (keep <= 0.0) { break; }
    let th = w.k * dot(w.dir, xz) - w.phase;
    let q = min(0.75 / (w.k * max(w.a, 1e-4) * f32(WAVES)), 1.0);
    let ka = w.k * w.a * keep;
    n.x -= w.dir.x * ka * cos(th);
    n.z -= w.dir.y * ka * cos(th);
    n.y -= q * ka * sin(th);
    bunch -= q * ka * sin(th);
  }
  return vec4f(normalize(n), bunch);
}
// How far the water at depth d moves with the passing waves. The circles the water
// moves in shrink as e^(-kd), so a swell is felt only down to about half its length.
fn swellAt(xz: vec2f, level: f32, d: f32) -> vec3f {
  var o = vec3f(0.0);
  for (var i = 0; i < 3; i++) {
    let w = waveTrain(i, level, 1e4);
    let th = w.k * dot(w.dir, xz) - w.phase;
    let f = w.a * exp(-w.k * max(d, 0.0));
    o += vec3f(w.dir.x * cos(th), sin(th) * 0.5, w.dir.y * cos(th)) * f;
  }
  return o;
}
// The water current d metres down: the tide runs at every depth, slowed near the bed;
// the wind's drift fades out over the top 15 m.
fn currentAt(d: f32, aboveBed: f32) -> vec2f {
  return u.current.xy * (0.4 + 0.6 * min(1.0, aboveBed / 6.0)) + u.current.zw * exp(-max(d, 0.0) / 15.0);
}
// The direction toward the sun from under the water: bent toward straight up.
fn sunUnder() -> vec3f {
  let s = u.sun.xyz;
  let h = length(s.xz);
  let sw = h / 1.333;
  let flat = select(vec2f(0.0), s.xz / h, h > 1e-4);
  return vec3f(flat.x * sw, sqrt(1.0 - sw * sw), flat.y * sw);
}
// Sunlight focused by the waves onto something depth metres down. The pattern is the
// one on the surface where that light came in, so it slides with the waves. It is
// sharpest a few metres down and blurs out below about 20 m.
fn causticAt(world: vec3f, depth: f32) -> f32 {
  let r = sunUnder();
  let at = world.xz + r.xz / max(r.y, 0.3) * depth - u.travel.xy;
  let rough = clamp(u.swell.x * 0.6 + u.weather.z * 0.5, 0.3, 1.5);
  let c = caustic(at * (0.7 + 0.25 * rough), u.eye.w * (0.9 + 0.5 * rough));
  let blur = smoothstep(3.0, 22.0, depth);
  return mix(c * 2.2, 0.25, blur) * smoothstep(0.05, 0.6, depth) * exp(-depth * 0.04);
}
// Light lost per metre of clear sea water: red goes first, blue last.
const SEA_K = vec3f(0.14, 0.045, 0.03);
// Light from glowing things nearby (vent mouths, living lights, a lightning
// stroke) and from the lamp the eye carries, falling on a surface at p facing n.
// Under water every path loses light to the sea on the way.
fn localLight(p: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  let wet = u.sea.y > 0.5;
  for (var i = 0; i < i32(u.lamp.y); i++) {
    let a = u.lights[i * 2]; let c = u.lights[i * 2 + 1];
    let d = a.xyz - p; let dist = length(d); let l = d / max(dist, 1e-3);
    let fall = 1.0 / (1.0 + (dist * dist) / (a.w * a.w)) * (1.0 - smoothstep(a.w * 6.0, a.w * 8.0, dist));
    let sea = select(vec3f(1.0), exp(-SEA_K * dist), wet);
    sum += c.rgb * (max(dot(n, l), 0.0) * 0.8 + 0.2) * fall * sea;
  }
  if (u.lamp.x > 0.0) {
    let d = u.eye.xyz - p; let dist = length(d); let l = d / max(dist, 1e-3);
    let cone = 0.12 + smoothstep(0.8, 0.95, dot(-l, u.fwd.xyz));
    let sea = select(vec3f(1.0), exp(-SEA_K * dist), wet);
    sum += vec3f(1.0, 0.94, 0.82) * (u.lamp.x * cone * max(dot(n, l), 0.0) / (1.0 + dist * dist * 0.02)) * sea;
  }
  return sum;
}
// Moonlight: cool, weak, and only once the sun is down.
fn moonLight(n: vec3f) -> vec3f {
  return vec3f(0.55, 0.66, 1.0) * u.moon.w * (max(dot(n, u.moon.xyz), 0.0) * 0.8 + 0.2 * (0.5 + 0.5 * n.y));
}
fn hash22(p: vec2f) -> vec2f {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
// Cell noise after Worley (1996): distance to the nearest point, how far from a cell wall,
// a number for the cell, and the way to its point.
struct Cell { d: f32, edge: f32, id: f32, off: vec2f };
fn cellAt(p: vec2f) -> Cell {
  let i = floor(p); let f = fract(p);
  var best = 9.0; var second = 9.0; var off = vec2f(0.0); var id = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let g = vec2f(f32(x), f32(y));
    let o = hash22(i + g);
    let r = g + o - f;
    let d = dot(r, r);
    if (d < best) { second = best; best = d; off = r; id = o.x * 0.61 + o.y * 0.39; }
    else if (d < second) { second = d; }
  } }
  var c: Cell;
  c.d = sqrt(best); c.edge = sqrt(second) - sqrt(best); c.id = id; c.off = off;
  return c;
}
fn tonemap(c: vec3f) -> vec3f {
  let x = c * u.fwd.w * 0.2;
  let m = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return pow(clamp(m, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

`;

// Volumetric clouds: a layer of air between two heights, filled from 3D noise.
// After Schneider and Vos (2015) for the shapes and Hillaire, "Physically Based
// Sky, Atmosphere and Cloud Rendering in Frostbite" (2016) for the lighting.
const CLOUDS = /* wgsl */ `
@group(0) @binding(16) var shapeTex: texture_3d<f32>;
@group(0) @binding(17) var detailTex: texture_3d<f32>;

// Height above the curved ground of a point at distance t along a ray.
fn rayHeight(ro: vec3f, rd: vec3f, t: f32) -> f32 {
  return ro.y + rd.y * t + (1.0 - rd.y * rd.y) * t * t / (2.0 * u.air.z);
}
// Distance at which a ray reaches a given height: smaller and larger answer, or -1.
fn reachHeight(ro: vec3f, rd: vec3f, h: f32) -> vec2f {
  let k = (1.0 - rd.y * rd.y) / u.air.z;
  let c = ro.y - h;
  if (k < 1e-9) {
    if (abs(rd.y) < 1e-6) { return vec2f(-1.0); }
    let t = -c / rd.y;
    return vec2f(t, t);
  }
  let disc = rd.y * rd.y - 2.0 * k * c;
  if (disc < 0.0) { return vec2f(-1.0); }
  let q = sqrt(disc);
  return vec2f((-rd.y - q) / k, (-rd.y + q) / k);
}
// The stretch of a ray that lies inside the cloud layer.
fn cloudSpan(ro: vec3f, rd: vec3f) -> vec2f {
  let base = u.cloud.x; let top = u.cloud.x + u.cloud.y;
  let b = reachHeight(ro, rd, base); let t = reachHeight(ro, rd, top);
  if (ro.y < base) {
    if (b.y <= 0.0) { return vec2f(-1.0); }
    return vec2f(b.y, max(t.y, b.y));
  }
  if (ro.y <= top) {
    var out = t.y;
    if (b.x > 0.0) { out = b.x; }
    return vec2f(0.0, out);
  }
  if (t.x <= 0.0) { return vec2f(-1.0); }
  var out = t.y;
  if (b.x > t.x) { out = b.x; }
  return vec2f(t.x, out);
}
fn cloudField(p: vec3f, h: f32, fine: bool) -> f32 {
  let hf = (h - u.cloud.x) / u.cloud.y;
  if (hf <= 0.0 || hf >= 1.0) { return 0.0; }
  let storm = u.cloud.z;
  let q = p - vec3f(u.aloft.x, 0.0, u.aloft.y);
  // Weather: cover and cloud height change over tens of kilometres.
  let wide = textureSampleLevel(shapeTex, smp, vec3f(q.x / 61000.0, 0.31, q.z / 61000.0), 0.0);
  let cover = clamp(u.weather.x * 1.15 + (wide.r - 0.68) * 1.3 * (1.0 - 0.6 * storm), 0.0, 1.0);
  if (cover <= 0.01) { return 0.0; }
  let tall = clamp(mix(0.5, 1.0, storm) * (0.6 + 0.9 * wide.b), 0.2, 1.0);
  // Flat bottoms, rounded tops, and an anvil on the tallest storm clouds.
  // Each cloud grows to its own height, so the tops are heaped and not level.
  let col = textureSampleLevel(shapeTex, smp, vec3f(q.x / 3900.0, 0.63, q.z / 3900.0), 0.0);
  let reachUp = tall * (0.3 + 0.7 * smoothstep(0.35, 0.8, col.r) * (0.6 + 0.4 * col.b));
  let foot = smoothstep(0.0, 0.05 + 0.04 * tall, hf);
  let crown = 1.0 - smoothstep(reachUp * 0.35, reachUp, hf);
  let anvil = storm * smoothstep(0.62, 0.8, hf) * (1.0 - smoothstep(0.9, 1.0, hf)) * 0.5;
  let profile = foot * max(crown, anvil);
  let lean = vec3f(u.windDir.x, 0.0, u.windDir.y) * (hf * 900.0);
  let sh = textureSampleLevel(shapeTex, smp, (q + lean) / vec3f(6400.0, 4300.0, 6400.0), 0.0);
  // A second, smaller helping of the same noise gives the lumps on the lumps.
  let sh2 = textureSampleLevel(shapeTex, smp, (q + lean) / vec3f(2300.0, 1900.0, 2300.0) + vec3f(0.37, 0.11, 0.73), 0.0);
  let billow = sh.g * 0.5 + sh.b * 0.2 + sh.a * 0.1 + sh2.g * 0.2;
  let cut = (1.0 - billow) * (0.5 + 0.3 * clamp(hf / max(reachUp, 0.05), 0.0, 1.0));
  let body = clamp((sh.r - cut) / (1.0 - cut), 0.0, 1.0);
  var d = (body * profile - (1.0 - cover)) / max(cover, 0.01);
  if (d <= 0.0) { return 0.0; }
  if (fine) {
    let det = textureSampleLevel(detailTex, smp, (q + lean * 1.4) / 640.0 + vec3f(0.0, u.eye.w * 0.004, 0.0), 0.0).r;
    // Wispy at the foot, cauliflower above. The edges wear away first.
    let det2 = textureSampleLevel(detailTex, smp, (q + lean * 1.4) / 230.0 + vec3f(0.31, 0.0, 0.77), 0.0).r;
    let wear = mix(det, 1.0 - det, clamp(hf * 4.0, 0.0, 1.0)) * 0.5 + (1.0 - sh2.a) * 0.3 + (1.0 - det2) * 0.16;
    d -= wear * (1.0 - 0.45 * clamp(d * 1.2, 0.0, 1.0)) - 0.12;
  } else { d -= 0.1; }
  d = clamp(d * 2.6, 0.0, 1.0) * mix(0.6, 1.0, cover);
  return d;
}
fn cloudThickness() -> f32 { return 0.028 * (1.0 + 1.6 * u.cloud.z); }
fn phaseHG(mu: f32, g: f32) -> f32 {
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
}
`;

const FULLSCREEN = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vsFull(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 1.0, 1.0);
  o.uv = p[i];
  return o;
}
`;

// The sky picture: longitude across, height above the horizon up the picture.
export const SKY_BAKE = COMMON + /* wgsl */ `
@group(0) @binding(2) var<uniform> air: Air;
@group(0) @binding(3) var transmitTex: texture_2d<f32>;
@group(0) @binding(4) var multiTex: texture_2d<f32>;
@group(0) @binding(5) var skyLightTex: texture_2d<f32>;
` + AIR_WGSL + FULLSCREEN + /* wgsl */ `
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  if (u.air.x <= 0.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let az = (in.uv.x * 0.5 + 0.5) * 2.0 * PI;
  let el = (0.5 + in.uv.y * 0.5) * (PI * 0.5 + 0.3) - 0.3;
  let rd = vec3f(cos(el) * sin(az), sin(el), cos(el) * cos(az));
  // Lengths are planet radii. Heights are worked out directly, because a few metres
  // are lost in rounding when taken as the difference of two radii.
  let h0 = max(u.eye.y, 2.0) / u.air.z; let r0 = 1.0 + h0; let mu = rd.y;
  let top = air.top.x;
  var end = -r0 * mu + sqrt(max((top - h0) * (2.0 + top + h0) + r0 * r0 * mu * mu, 0.0));
  let disc = r0 * r0 * mu * mu - h0 * (2.0 + h0);
  if (mu < 0.0 && disc > 0.0) { end = -r0 * mu - sqrt(disc); }
  let sun = u.sun.xyz; let cosA = dot(rd, sun);
  let phaseR = 3.0 / (16.0 * PI) * (1.0 + cosA * cosA); let phaseM = miePhase(cosA);
  var keep = vec3f(1.0); var sum = vec3f(0.0); var prev = 0.0;
  const STEPS = 32;
  for (var i = 0; i < STEPS; i++) {
    let f = f32(i + 1) / f32(STEPS);
    let next = end * f * f; let seg = next - prev; let t = prev + seg * 0.5;
    prev = next;
    let rise = h0 * (2.0 + h0) + t * t + 2.0 * r0 * mu * t; // r^2 - 1
    let r = sqrt(1.0 + rise); let h = max(rise / (1.0 + r), 0.0);
    let muS = (r0 * sun.y + t * cosA) / r;
    let q = airDensities(h);
    let sR = air.rayleigh.rgb * q.x; let sM = air.mieScatter.rgb * q.y;
    let ext = max(sR + air.mieExtinct.rgb * q.y + air.ozone.rgb * q.z, vec3f(1e-7));
    let step = exp(-ext * seg);
    sum += keep * (1.0 - step) / ext * (sunTransmit(h, muS) * (sR * phaseR + sM * phaseM) + multiScatter(h, muS) * (sR + sM));
    keep *= step;
  }
  return vec4f(sum * SUN, 1.0);
}
`;

// How much sunlight gets through the clouds to each point on the ground near the eye.
export const CLOUD_SHADOW = COMMON + CLOUDS + FULLSCREEN + /* wgsl */ `
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  if (u.weather.x <= 0.001 || u.sun.y < 0.02) { return vec4f(1.0); }
  let ground = vec3f(u.eye.x + in.uv.x * ${SHADOW_EXTENT / 2}.0, u.cloud.w, u.eye.z - in.uv.y * ${SHADOW_EXTENT / 2}.0);
  let span = cloudSpan(ground, u.sun.xyz);
  if (span.x < 0.0) { return vec4f(1.0); }
  let far = min(span.y, span.x + 30000.0);
  const STEPS = 20;
  let seg = (far - span.x) / f32(STEPS);
  var depth = 0.0;
  for (var i = 0; i < STEPS; i++) {
    let t = span.x + (f32(i) + 0.5) * seg;
    depth += cloudField(ground + u.sun.xyz * t, rayHeight(ground, u.sun.xyz, t), false) * seg;
  }
  return vec4f(vec3f(exp(-depth * cloudThickness() * 0.6)), 1.0);
}
`;

const SKY_READ = /* wgsl */ `
@group(0) @binding(9) var skyTex: texture_2d<f32>;
fn skyLookup(dir: vec3f) -> vec3f {
  let el = asin(clamp(dir.y, -1.0, 1.0));
  let v = clamp(1.0 - (el + 0.3) / (PI * 0.5 + 0.3), 0.01, 0.99);
  let uu = atan2(dir.x, dir.z) / (2.0 * PI);
  return textureSampleLevel(skyTex, smp, vec2f(uu, v), 0.0).rgb;
}
// Light that reaches the ground through a full cloud deck: even, grey, weaker under a storm.
fn underCloud() -> vec3f {
  let sunLum = dot(u.sunCol.rgb, vec3f(0.3, 0.5, 0.2));
  return vec3f(0.92, 0.96, 1.0) * sunLum * max(u.sun.y, 0.05) * mix(0.3, 0.1, u.cloud.z) + skyLookup(vec3f(0.0, 1.0, 0.0)) * 0.17
    + vec3f(0.7, 0.8, 1.0) * u.bolt.w * 0.22;
}
fn skyLight(n: vec3f) -> vec3f {
  // Light from the whole sky, leaning toward the side the surface faces.
  let top = skyLookup(vec3f(0.0, 1.0, 0.0));
  let side = skyLookup(normalize(vec3f(n.x, 0.25, n.z) + vec3f(0.0001, 0.0, 0.0)));
  // The last term is sunlight bounced off the ground and leaves nearby.
  let clear = (top * (0.55 + 0.45 * n.y) + side * 0.45) * 0.95 + u.sunCol.rgb * vec3f(0.045, 0.05, 0.03) * (1.0 - 0.4 * n.y) * (1.0 - u.windDir.w);
  return mix(clear, underCloud() * (0.7 + 0.3 * n.y), u.windDir.w) + moonLight(n);
}
`;

const MAPS = /* wgsl */ `
@group(0) @binding(2) var shadowSmp: sampler_comparison;
@group(0) @binding(3) var heightTex: texture_2d<f32>;
@group(0) @binding(4) var waterTex: texture_2d<f32>;
@group(0) @binding(5) var normalTex: texture_2d<f32>;
@group(0) @binding(6) var splatA: texture_2d<f32>;
@group(0) @binding(7) var splatB: texture_2d<f32>;
@group(0) @binding(8) var miscTex: texture_2d<f32>;
@group(0) @binding(10) var shadowTex: texture_depth_2d;
@group(0) @binding(11) var leafTex: texture_2d<f32>;
@group(0) @binding(12) var flowTex: texture_2d<f32>;
@group(0) @binding(13) var cloudShadowTex: texture_2d<f32>;

fn cloudShadow(world: vec3f) -> f32 {
  if (u.sun.y < 0.02) { return 1.0; }
  let g = world.xz - u.sun.xz * ((world.y - u.cloud.w) / u.sun.y);
  let uv = vec2f((g.x - u.eye.x) / ${SHADOW_EXTENT}.0 + 0.5, (g.y - u.eye.z) / ${SHADOW_EXTENT}.0 + 0.5);
  let edge = smoothstep(0.42, 0.5, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  return mix(textureSampleLevel(cloudShadowTex, smp, clamp(uv, vec2f(0.002), vec2f(0.998)), 0.0).r, 1.0 - 0.6 * u.weather.x, edge);
}

fn mapUv(world: vec3f) -> vec2f { return vec2f(world.x / u.region.x + 0.5, 0.5 - world.z / u.region.x); }
fn loadBilinear(t: texture_2d<f32>, uv: vec2f) -> f32 {
  let n = u.region.y;
  let f = clamp(uv * n - 0.5, vec2f(0.0), vec2f(n - 1.001));
  let i = vec2i(floor(f)); let w = fract(f);
  let a = textureLoad(t, i, 0).r; let b = textureLoad(t, i + vec2i(1, 0), 0).r;
  let c = textureLoad(t, i + vec2i(0, 1), 0).r; let d = textureLoad(t, i + vec2i(1, 1), 0).r;
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
// Ground height as the ground mesh draws it: two flat triangles per square of cells,
// split along the same diagonal as the mesh, so anything matched to it meets it exactly.
fn meshHeight(xz: vec2f) -> f32 {
  let n = i32(u.region.y);
  let s = max(i32(u.region.w), 1);
  let f = vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * f32(n) - 0.5;
  let last = (n - 1) / s * s;
  let c = clamp(vec2i(floor(f / f32(s))) * s, vec2i(0), vec2i(max(last - s, 0)));
  let w = clamp((f - vec2f(c)) / f32(s), vec2f(0.0), vec2f(1.0));
  let h00 = textureLoad(heightTex, c, 0).r;
  let h10 = textureLoad(heightTex, min(c + vec2i(s, 0), vec2i(n - 1)), 0).r;
  let h01 = textureLoad(heightTex, min(c + vec2i(0, s), vec2i(n - 1)), 0).r;
  let h11 = textureLoad(heightTex, min(c + vec2i(s, s), vec2i(n - 1)), 0).r;
  if (w.x + w.y <= 1.0) { return h00 + w.x * (h10 - h00) + w.y * (h01 - h00); }
  return h11 + (1.0 - w.x) * (h01 - h11) + (1.0 - w.y) * (h10 - h11);
}
// The water level nearest a point: the highest wet cell among the nine around it, or
// a large negative value where there is no water near.
fn waterNear(xz: vec2f) -> f32 {
  let n = i32(u.region.y);
  let c = vec2i(floor(vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * f32(n)));
  var best = -10000.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    best = max(best, textureLoad(waterTex, clamp(c + vec2i(i, j), vec2i(0), vec2i(n - 1)), 0).r);
  } }
  return best;
}
// The water level at a vertex of the water mesh: its own, or for a dry corner next to
// water, the highest of its neighbours (see vsWater).
fn waterCorner(c: vec2i) -> f32 {
  let n = i32(u.region.y);
  let own = textureLoad(waterTex, clamp(c, vec2i(0), vec2i(n - 1)), 0).r;
  if (own > -900.0) { return own; }
  let s = max(i32(u.region.w), 1);
  var wet = -10000.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    wet = max(wet, textureLoad(waterTex, clamp(c + vec2i(i, j) * s, vec2i(0), vec2i(n - 1)), 0).r);
  } }
  return wet;
}
// The still water level at a point as the water mesh draws it (the same triangles as
// meshHeight), or a large negative value where the mesh draws no water.
fn waterSurface(xz: vec2f) -> f32 {
  if (waterNear(xz) <= -900.0) { return -10000.0; }
  let n = i32(u.region.y);
  let s = max(i32(u.region.w), 1);
  let f = vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * f32(n) - 0.5;
  let last = (n - 1) / s * s;
  let c = clamp(vec2i(floor(f / f32(s))) * s, vec2i(0), vec2i(max(last - s, 0)));
  let w = clamp((f - vec2f(c)) / f32(s), vec2f(0.0), vec2f(1.0));
  let h00 = waterCorner(c);
  let h10 = waterCorner(c + vec2i(s, 0));
  let h01 = waterCorner(c + vec2i(0, s));
  let h11 = waterCorner(c + vec2i(s, s));
  var h = 0.0;
  if (w.x + w.y <= 1.0) { h = h00 + w.x * (h10 - h00) + w.y * (h01 - h00); }
  else { h = h11 + (1.0 - w.x) * (h01 - h11) + (1.0 - w.y) * (h10 - h11); }
  return select(h, -10000.0, h < -900.0);
}
// How far the sea runs up the shore and back with each wave, in metres above its level.
fn runUp(xz: vec2f) -> f32 {
  let w = waveTrain(0, 0.0, 1e4);
  let th = w.k * dot(w.dir, xz) - w.phase;
  return u.swell.x * 0.35 * (0.5 + 0.5 * sin(th));
}
fn shadowAt(world: vec3f, bias: f32) -> f32 {
  let sp = u.shadowVP * vec4f(world, 1.0);
  let uv = sp.xy * vec2f(0.5, -0.5) + 0.5;
  var s = 0.0;
  let px = 1.0 / 2048.0;
  s += textureSampleCompareLevel(shadowTex, shadowSmp, uv + vec2f(-px, -px) * 0.7, sp.z - bias);
  s += textureSampleCompareLevel(shadowTex, shadowSmp, uv + vec2f(px, -px) * 0.7, sp.z - bias);
  s += textureSampleCompareLevel(shadowTex, shadowSmp, uv + vec2f(-px, px) * 0.7, sp.z - bias);
  s += textureSampleCompareLevel(shadowTex, shadowSmp, uv + vec2f(px, px) * 0.7, sp.z - bias);
  let inside = uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 && sp.z < 1.0;
  let edge = smoothstep(0.42, 0.5, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  return select(1.0, mix(s * 0.25, 1.0, edge), inside);
}
`;

const TERRAIN_VERTEX = /* wgsl */ `
// dn is the slope of the fine relief (xyz) and its height (w); w is -1 on the coarse mesh.
struct TOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) dn: vec4f };
fn terrainPoint(index: u32) -> vec3f {
  let g = u32(u.windDir.z);
  let stride = i32(u.region.w);
  let n = i32(u.region.y);
  let cell = min(vec2i(i32(index % g), i32(index / g)) * stride, vec2i(n - 1));
  let h = textureLoad(heightTex, cell, 0).r;
  let size = u.region.x;
  return vec3f(((f32(cell.x) + 0.5) / f32(n) - 0.5) * size, h, -((f32(cell.y) + 0.5) / f32(n) - 0.5) * size);
}
`;

const LIGHT_MAPS = /* wgsl */ `
@group(0) @binding(3) var heightTex: texture_2d<f32>;
@group(0) @binding(4) var waterTex: texture_2d<f32>;
@group(0) @binding(11) var leafTex: texture_2d<f32>;
`;

const PLANT_VERTEX = /* wgsl */ `
struct PIn {
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @location(4) misc: vec3f,
  @location(5) place: vec4f, @location(6) turn: vec4f,
};
struct POut {
  @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f,
  @location(3) col: vec3f, @location(4) misc: vec3f, @location(5) sky: vec3f, @location(6) @interpolate(flat) fade: vec2f,
  @location(7) @interpolate(flat) down: f32, @location(8) own: vec2f,
};
// A map value under a point (ground height or water level), read straight from the texture.
fn mapUnder(tex: texture_2d<f32>, xz: vec2f) -> f32 {
  let n = i32(u.region.y);
  let f = vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * f32(n) - 0.5;
  let i = vec2i(floor(f)); let w = f - floor(f);
  let a = textureLoad(tex, clamp(i, vec2i(0), vec2i(n - 1)), 0).r;
  let b = textureLoad(tex, clamp(i + vec2i(1, 0), vec2i(0), vec2i(n - 1)), 0).r;
  let c = textureLoad(tex, clamp(i + vec2i(0, 1), vec2i(0), vec2i(n - 1)), 0).r;
  let d = textureLoad(tex, clamp(i + vec2i(1, 1), vec2i(0), vec2i(n - 1)), 0).r;
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
fn groundUnder(xz: vec2f) -> f32 { return mapUnder(heightTex, xz); }
// Water level over a point: the nearest cell, since dry cells hold a large negative value.
fn waterOver(xz: vec2f) -> f32 {
  let n = i32(u.region.y);
  let f = vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * f32(n);
  return textureLoad(waterTex, clamp(vec2i(floor(f)), vec2i(0), vec2i(n - 1)), 0).r;
}
// Animals. The tile code says how one moves:
//   -8 and -17 swim, -11 flies, -14 and -18 flutter: round a circle about place.xyz.
//      turn.x is the starting angle, turn.y the speed in metres a second (negative
//      turns the other way), turn.w the radius. Fish bend as they swim; wings beat.
//   -12 walks on the ground: round its circle, or back and forth along it when turn.w is negative.
//   -13 and -16 drift: a slow wander about place.xyz while the bell pulses.
fn swims(m: f32) -> bool { return m == -8.0 || m == -17.0; }
fn flies(m: f32) -> bool { return m == -11.0 || m == -14.0 || m == -18.0; }
fn walks(m: f32) -> bool { return m == -12.0; }
fn drifts(m: f32) -> bool { return m == -13.0 || m == -16.0; }
fn animal(m: f32) -> bool { return swims(m) || flies(m) || walks(m) || drifts(m); }
fn beastly(m: f32) -> bool { return m < -25.5 && m > -26.5; }
// Leaves built as geometry carry their own outline in the sheet coordinates:
// u runs -1 to 1 across the blade, v 0 to 1 from stalk to tip.
//   -20 a broad leaf with a toothed edge, -22 a narrow one,
//   -21 a spray of needles on a stem, -23 a frond of leaflets on a stem,
//   -24 a palm frond: many long narrow leaflets.
// fw is fwidth(uv): far away, needles and leaflets widen to at least a pixel,
// so a spray fills in instead of shimmering.
struct Cut { keep: bool, vein: f32, rim: f32 };
fn bladeTile(t: f32) -> bool { return t <= -19.5 && t >= -24.5; }
fn leafCut(tile: f32, uv: vec2f, fw: vec2f) -> Cut {
  var o: Cut;
  let a = abs(uv.x);
  let v = clamp(uv.y, 0.0, 1.0);
  if (tile == -20.0 || tile == -22.0) {
    let narrow = tile == -22.0;
    var w = pow(sin(PI * pow(v, select(0.62, 0.8, narrow))), select(0.8, 0.55, narrow));
    // The petiole widens into the blade. Resolve serrations only up close.
    let detail = 1.0 - smoothstep(0.015, 0.09, fw.y);
    let teeth = fract((v + 0.015 * uv.x) * 17.0);
    if (!narrow) { w *= 0.96 + detail * (0.04 - 0.09 * teeth + 0.035 * sin(25.0 * v)); }
    w = mix(0.045, w, smoothstep(0.055, 0.18, v));
    let d = w - a;
    o.keep = d >= 0.0;
    o.rim = 1.0 - smoothstep(0.0, 0.14, d);
    let mid = 1.0 - smoothstep(0.03, 0.06 + fw.x * 1.5, a);
    // Side veins leave the midrib slanting toward the tip.
    let lat = (v - a * (0.25 + 0.12 * a) + uv.x * 0.035) * select(8.0, 11.0, narrow);
    let dl = abs(fract(lat + 0.5) - 0.5);
    let side = (1.0 - smoothstep(0.035, 0.07 + fw.y * 10.0, dl)) * smoothstep(0.04, 0.12, a) * (1.0 - smoothstep(0.75, 0.95, a / max(w, 0.01)));
    o.vein = max(mid, side * 0.66) * (1.0 - smoothstep(0.05, 0.22, fw.y));
    return o;
  }
  let needles = tile == -21.0;
  let palm = tile == -24.0;
  // The outline of the whole spray: needle sprays taper to the tip, fronds swell and taper.
  let g = select(pow(sin(PI * pow(v, 0.75)), select(0.7, 0.5, palm)), (1.0 - 0.6 * v) * smoothstep(0.0, 0.06, v), needles);
  let rel = a / max(g, 0.001);
  let n = select(select(15.0, 42.0, palm), 38.0, needles);
  let slant = select(select(0.3, 0.8, palm), 0.55, needles);
  // Each needle or leaflet gets its own slant and length, so the rows do not read as hatching.
  let id = hash2(vec2f(floor((v - a * slant * 0.35) * n), sign(uv.x)));
  let tilt = slant * (0.8 + 0.4 * id);
  let line = (v - a * tilt * 0.35) * n;
  let cell = abs(fract(line) - 0.5);
  let reach = select(0.85 + 0.15 * id, 0.6 + 0.4 * id, needles);
  let px = n * (fw.y + fw.x * slant * 0.35);
  // Needles taper to a point; leaflets are lens shaped, narrow where they join the stem.
  let lens = sqrt(max(1.0 - rel * rel / (reach * reach), 0.0)) * (0.35 + 0.65 * smoothstep(0.0, 0.25, rel));
  var th = select(lens * select(0.42, 0.24, palm), 0.13 * (1.0 - 0.7 * rel / reach), needles);
  // Capped, so a spray seen edge on stays needles and never becomes a solid band.
  th = max(th, min(px * 0.6, 0.3));
  let stem = a < 0.035 + fw.x;
  o.keep = stem || (cell < th && rel <= reach);
  o.vein = select(select(1.0 - smoothstep(0.0, th * 0.25 + px * 0.2, cell), 0.0, needles), 1.0, stem);
  o.rim = select(smoothstep(th * 0.5, th, cell), 0.0, needles);
  return o;
}
fn pathAngle(in: PIn) -> f32 {
  let r = max(abs(in.turn.w), 0.3);
  if (walks(in.misc.x) && in.turn.w < 0.0) { return in.turn.x + sin(u.eye.w * in.turn.y / r) * 1.2; }
  return in.turn.x + u.eye.w * in.turn.y / r;
}
fn animalFrame(in: PIn) -> mat3x3f {
  let a = pathAngle(in);
  var dir = sign(in.turn.y);
  if (walks(in.misc.x) && in.turn.w < 0.0) { dir = 1.0; return mat3x3f(vec3f(-sin(in.turn.x), 0.0, cos(in.turn.x)), vec3f(0.0, 1.0, 0.0), vec3f(-cos(in.turn.x), 0.0, -sin(in.turn.x))); }
  if (drifts(in.misc.x)) { return mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0)); }
  let h = vec3f(-sin(a), 0.0, cos(a)) * dir;
  let side = vec3f(-h.z, 0.0, h.x);
  return mat3x3f(h, vec3f(0.0, 1.0, 0.0), side);
}
fn animalPoint(in: PIn) -> vec3f {
  let m = in.misc.x;
  let t = u.eye.w;
  let ph = in.turn.x * 9.0;
  var p = in.pos;
  if (drifts(m)) {
    let pulse = sin(t * 2.1 + ph);
    var c = in.place.xyz + vec3f(sin(t * 0.07 + ph) * in.turn.w, 0.5 * sin(t * 0.21 + ph * 1.3) + 0.08 * pulse, cos(t * 0.05 + ph * 0.7) * in.turn.w);
    // Drifters go where the water takes them.
    let level = waterOver(c.xz);
    c += swellAt(c.xz, level, level - c.y);
    if (in.misc.y < 1.5) { p = vec3f(p.x * (1.0 + 0.13 * pulse), p.y * (1.0 - 0.08 * pulse), p.z * (1.0 + 0.13 * pulse)); }
    else {
      let k = in.misc.y - 2.0;
      p += vec3f(sin(t * 1.3 + p.y * 3.0 + ph), 0.0, cos(t * 1.1 + p.y * 2.7 + ph)) * (0.12 * k);
    }
    return c + p * in.place.w;
  }
  let a = pathAngle(in);
  let r = abs(in.turn.w);
  var c = in.place.xyz + vec3f(cos(a) * r, 0.0, sin(a) * r);
  if (swims(m)) {
    c.y += 0.4 * sin(a * 1.7 + in.turn.x * 3.0);
    // Fish hold their place against the current but are rocked by the swell.
    let level = waterOver(c.xz);
    c += swellAt(c.xz, level, level - c.y) * 0.7;
    p.z += sin(t * 14.0 + p.x * 7.0 + ph) * 0.06 * clamp(0.3 - p.x, 0.0, 1.0);
    p.y += sin(t * 2.6 + ph) * in.misc.y * 0.22;
  }
  if (flies(m)) {
    // Wings turn about the body's long axis. Birds glide between bursts of beats.
    let bird = m == -11.0;
    let beat = select(sin(t * 42.0 + ph) * 1.0, sin(t * 11.0 + ph) * 0.65 * smoothstep(-0.3, 0.2, sin(t * 0.45 + ph)), bird);
    if (in.misc.y > 0.0) {
      let ang = beat * min(in.misc.y * 1.6, 1.0) + select(0.0, 0.08, bird);
      let z = p.z;
      p = vec3f(p.x, p.y + abs(z) * sin(ang), z * cos(ang));
    }
    c.y += select(0.25 * sin(t * 3.1 + ph) + 0.12 * sin(t * 7.7 + ph), 2.5 * sin(a * 0.9 + ph), bird);
  }
  if (walks(m)) {
    c.y = groundUnder(c.xz);
    p.y += max(sin(t * 24.0 + (p.x + p.z) * 40.0 + ph), 0.0) * 0.025 * in.misc.y / max(in.place.w, 0.3);
  }
  return c + animalFrame(in) * (p * in.place.w);
}
// Vent smoke is a stream of puffs: each rises from the mouth (place.xyz), grows and
// thins out, then starts again. turn.x is where in that cycle it begins, turn.y the
// rise speed in metres a second, turn.w the height at which it is gone.
fn puffLife(in: PIn) -> f32 { return fract(u.eye.w * in.turn.y / max(in.turn.w, 1.0) + in.turn.x); }
fn puffPoint(in: PIn) -> vec3f {
  let life = puffLife(in);
  let ph = in.turn.x * 40.0;
  let size = in.place.w * (0.35 + 2.4 * pow(life, 0.8));
  let drift = vec3f(sin(ph + life * 3.0), 0.0, cos(ph * 1.3 + life * 2.5)) * (life * life * in.turn.w * 0.12);
  return in.place.xyz + vec3f(0.0, life * in.turn.w, 0.0) + drift + in.pos * size;
}
// Bend a point of a plant sideways by off (metres, at the point's own height h above
// the base), keeping its distance from the base roughly the same, so a stem leans
// over instead of stretching.
fn lean(p: vec3f, off0: vec3f, h: f32) -> vec3f {
  let r0 = length(off0.xz);
  let off = off0 * min(1.0, h * 1.1 / max(r0, 1e-4));
  let reach = length(off.xz);
  let drop = min(reach * reach / max(2.0 * h, 0.05), h * 0.8);
  return p + vec3f(off.x, -drop, off.z);
}
@group(0) @binding(21) var<storage, read> poses: array<vec4f>;

fn beetleFrame(base: u32) -> mat3x3f {
  let heading = poses[base + 1u];
  let f = heading.xyz;
  let side = vec3f(-f.z, 0, f.x);
  // Average the front and rear pairs, removing each foot's swing height.
  var h: array<f32, 6>;
  for (var i = 0u; i < 6u; i++) {
    let foot = poses[base + i + 2u];
    h[i] = foot.y - foot.w;
  }
  let pitch = (h[0] + h[3] - h[2] - h[5]) / 0.237;
  let roll = (h[3] + h[4] + h[5] - h[0] - h[1] - h[2]) / 0.474 + heading.w;
  let up = normalize(vec3f(0, 1, 0) - f * pitch - side * roll);
  let right = normalize(cross(f, up));
  return mat3x3f(cross(up, right), up, right);
}

fn beetlePoint(in: PIn) -> vec3f {
  let base = u32(in.place.y) * 8u;
  let frame = beetleFrame(base);
  let centre = poses[base].xyz;
  let p = centre + frame * (in.pos * in.place.w);
  if (in.misc.y == 0.0) { return p; }
  let joint = u32(in.misc.y * 0.5);
  let weight = in.misc.y - f32(joint * 2u);
  let rest = centre + frame * (vec3f(in.uv.x, 0, in.uv.y) * in.place.w);
  return p + weight * (poses[base + 1u + joint].xyz - rest);
}

// Grazers and predators (see beasts.js). turn.x is the heading, turn.y where they are in a
// stride, and turn.w holds how far the head is down (whole part, of 16) and the speed (fraction).
fn spin(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(v.x * c - v.y * s, v.x * s + v.y * c); }
struct Beast { p: vec3f, n: vec3f };
fn beastAt(in: PIn) -> Beast {
  var p = in.pos; var n = in.nrm;
  let part = i32(round(in.misc.y));
  let quick = fract(in.turn.w); let feeding = floor(in.turn.w) / 16.0;
  let going = smoothstep(0.004, 0.05, quick);
  let t = u.eye.w; let own = in.place.w * 91.0;
  if (part >= 1 && part <= 8) {
    // A walk moves one leg at a time, hind before fore on each side. Faster, diagonal pairs move together.
    let leg = (part - 1) % 4;
    var walk = array<f32, 4>(0.25, 0.75, 0.0, 0.5);
    var trot = array<f32, 4>(0.0, 0.5, 0.5, 0.0);
    let ph = 6.2832 * (in.turn.y + mix(walk[leg], trot[leg], smoothstep(0.12, 0.3, quick)));
    let swing = (0.26 + 0.42 * quick) * going;
    if (part > 4) {
      // The lower leg folds back while the foot is in the air and coming forward.
      let fold = (0.5 + 0.9 * quick) * going * max(cos(ph), 0.0);
      let knee = vec2f(in.uv.x, 0.33);
      let q = spin(p.xy - knee, -fold); p = vec3f(q + knee, p.z);
      n = vec3f(spin(n.xy, -fold), n.z);
    }
    let a = swing * sin(ph);
    let q = spin(p.xy - in.uv, a); p = vec3f(q + in.uv, p.z);
    n = vec3f(spin(n.xy, a), n.z);
  } else if (part == 9) {
    let nibble = 0.06 * sin(t * 3.1 + own) * feeding;
    let a = -1.85 * feeding + nibble + (1.0 - feeding) * (0.05 * sin(t * 0.7 + own) - 0.25 * quick) + 0.05 * going * sin(12.566 * in.turn.y);
    let look = 0.35 * (1.0 - feeding) * (1.0 - going) * sin(t * 0.33 + own * 1.7);
    var v = vec3f(spin(p.xy - in.uv, a), p.z);
    n = vec3f(spin(n.xy, a), n.z);
    let turned = spin(v.xz, look); v = vec3f(turned.x, v.y, turned.y);
    let nt = spin(n.xz, look); n = vec3f(nt.x, n.y, nt.y);
    p = vec3f(in.uv, 0.0) + v;
  } else if (part == 10) {
    let a = 0.35 * sin(t * 1.9 + own) * step(0.2, sin(t * 0.31 + own));
    let v = spin(vec2f(p.y - in.uv.y, p.z), a); p = vec3f(p.x, in.uv.y + v.x, v.y);
  }
  if (part == 0 || part > 8) { p.y += 0.018 * going * sin(12.566 * in.turn.y) - 0.05 * feeding * smoothstep(-0.2, 0.5, p.x); }
  let f = vec3f(cos(in.turn.x), 0.0, sin(in.turn.x)); let side = vec3f(-f.z, 0.0, f.x);
  let s = in.place.w;
  // The body follows the slope under its fore and hind feet.
  let fore = groundUnder(in.place.xz + f.xz * 0.4 * s); let hind = groundUnder(in.place.xz - f.xz * 0.4 * s);
  let lift = mix(hind, fore, clamp(p.x + 0.5, -0.4, 1.4));
  var o: Beast;
  o.p = vec3f(in.place.x, lift, in.place.z) + (f * p.x + side * p.z) * s + vec3f(0.0, p.y * s, 0.0);
  o.n = normalize(f * n.x + vec3f(0.0, n.y, 0.0) + side * n.z);
  return o;
}

fn plantPoint(in: PIn) -> vec3f {
  if (in.misc.x == -25.0) { return beetlePoint(in); }
  if (beastly(in.misc.x)) { return beastAt(in).p; }
  if (animal(in.misc.x)) { return animalPoint(in); }
  if (in.misc.x == -9.0) { return puffPoint(in); }
  let s = in.turn.x; let c = in.turn.y;
  var p = in.pos;
  let t = u.eye.w;
  let phase = in.place.x * 0.13 + in.place.z * 0.17;
  if (in.misc.y >= 2.0) {
    // Sea life moves with the water: it leans downstream in the current and goes to
    // and fro with the swell, which is strongest near the surface. Blades flutter.
    let k = in.misc.y - 2.0;
    p *= in.place.w;
    p = vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
    let level = waterOver(in.place.xz);
    let d = max(level - (in.place.y + p.y), 0.0);
    let flow = currentAt(d, p.y + 0.5);
    let speed = length(flow);
    let pull = flow / max(speed, 1e-4) * (speed / (speed + 0.25)) * 1.4;
    let surge = swellAt(in.place.xz, level, d);
    let off = vec3f(pull.x, 0.0, pull.y) * (k * 0.9) + surge * (k * 0.55);
    let flutter = vec3f(sin(t * 2.1 + p.y * 1.3 + phase * 3.0), 0.0, cos(t * 1.7 + p.y * 1.1 + phase)) * (0.04 + 0.12 * min(speed, 1.0)) * k;
    return lean(p, off + flutter, max(p.y, 0.05)) + in.place.xyz;
  }
  p *= in.place.w;
  p = vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  // Wind: the push grows with the square of its speed; gusts roll through downwind,
  // and each plant rocks back at its own pace, tall ones slowly, grass quickly.
  let w = u.weather.z;
  let g = gust(in.place.xz);
  let tall = max(in.place.w, 0.2);
  let rate = 2.6 / sqrt(tall);
  let rock = sin(t * rate + phase) * 0.6 + sin(t * rate * 1.7 + phase * 2.3) * 0.25;
  let side = sin(t * rate * 0.8 + phase * 1.9);
  let push = (w * w * 0.6 + w * 0.15) * g + w * (0.12 + 0.3 * u.airflow.w) * rock;
  let along = vec3f(u.windDir.x, 0.0, u.windDir.y);
  let across = vec3f(-u.windDir.y, 0.0, u.windDir.x);
  // Delay the outer branches relative to the trunk. The field varies smoothly
  // along a limb, including the junction with its parent.
  var bend = push;
  if (in.turn.w != 0.0) {
    let reach = length(in.pos.xz);
    let lag = dot(in.pos.xz, vec2f(0.61, -0.42)) - 0.38 * in.pos.y;
    let branch = sin(t * rate * 1.45 + phase + lag) + 0.32 * sin(t * rate * 2.42 + lag * 1.7);
    bend += w * g * 0.54 * smoothstep(0.2, 2.8, reach) * branch;
  }
  let off = (along * bend + across * (w * 0.12 * side * g)) * in.misc.y * sqrt(tall);
  p = lean(p, off, max(p.y, 0.05));
  if (in.misc.x >= -0.5 || in.misc.x == -2.0 || bladeTile(in.misc.x)) {
    // Leaves and blades flutter, faster and harder in a gust.
    if (bladeTile(in.misc.x)) {
      // The leaf base rides the twig. Flex the free end and twist the edges.
      let tip = in.uv.y;
      let wave = t * (8.0 + 2.0 * sin(phase)) + dot(in.pos, vec3f(3.1, 1.7, -2.4)) + phase;
      let flap = sin(wave) + 0.38 * sin(wave * 1.73) * in.uv.x;
      let lengthScale = select(0.045, 0.15, in.misc.x == -24.0);
      let lift = vec3f(-across.x * 0.42, 1.0, -across.z * 0.42);
      return p + in.place.xyz + lift * (flap * tip * tip * lengthScale * min(w*g, 1.4) * tall);
    }
    let f = 5.5 + 5.0 * w * g;
    p += vec3f(sin(t * f + p.x * 5.0 + phase), 0.35 * cos(t * f * 0.83 + p.z * 4.0), cos(t * f * 0.91 + p.y * 6.0 + phase)) * (0.03 * w * g * in.misc.y);
  }
  return p + in.place.xyz;
}
// turn.w is +1 on near trees and -1 on their cards. Animal paths and
// vent smoke use this component for other purposes.
fn treeFade(in: PIn) -> vec2f {
  if (in.turn.w == 0.0 || animal(in.misc.x) || in.misc.x == -9.0 || in.misc.x < -25.5) { return vec2f(0); }
  let d = distance(u.eye.xyz, in.place.xyz);
  return vec2f(in.turn.w, smoothstep(${TREE_FADE[0]}.0, ${TREE_FADE[1]}.0, d));
}

// The two models occupy complementary pixels. Keep the pattern fixed in
// screen space, including in the shadow pass, so a still view never flickers.
fn hiddenTree(fade: vec2f, pixel: vec2f) -> bool {
  if (fade.x == 0.0) { return false; }
  let threshold = fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
  return (threshold < fade.y) == (fade.x > 0.0);
}
// Broadleaved trees carry a tint above 2. How far each has turned, and what share of its leaves is down.
fn autumnOf(in: PIn) -> vec2f {
  if (in.turn.z < 1.5 || in.misc.x < -25.5 || !(in.misc.x >= -0.5 || in.misc.x == -15.0 || bladeTile(in.misc.x))) { return vec2f(0.0); }
  let early = (in.turn.z - 2.0) * 0.45;
  return clamp(vec2f(u.eyes.w * 1.45 - early, (u.eyes.w - 1.0) * 1.45 - early), vec2f(0.0), vec2f(1.0));
}
// Leaves fall one by one: each has a number of its own, from its colour or its place in the picture.
fn fallen(tile: f32, uv: vec2f, own: vec2f, world: vec3f, share: f32) -> bool {
  if (share <= 0.0) { return false; }
  var id = 0.0;
  if (bladeTile(tile)) { id = fract(dot(own, vec2f(917.3, 1361.7))); }
  else if (tile >= -0.5) { id = hash2(floor(uv * vec2f(230.0, 230.0))); }
  else { id = 0.75 * vnoise(world.xz * 7.0 + world.y * 5.3) + 0.25 * hash2(floor(world.xz * 23.0 + world.y * 17.0)); }
  return id < share * 1.02;
}
fn plantNormal(in: PIn) -> vec3f {
  if (beastly(in.misc.x)) { return beastAt(in).n; }
  if (in.misc.x == -25.0) { return beetleFrame(u32(in.place.y) * 8u) * in.nrm; }
  if (animal(in.misc.x)) { return normalize(animalFrame(in) * in.nrm); }
  if (in.misc.x == -9.0) { return in.nrm; }
  let s = in.turn.x; let c = in.turn.y;
  return vec3f(in.nrm.x * c + in.nrm.z * s, in.nrm.y, -in.nrm.x * s + in.nrm.z * c);
}
`;

// Depth-only passes for the sun's shadow map.
export const SHADOW = COMMON + LIGHT_MAPS + TERRAIN_VERTEX + PLANT_VERTEX + /* wgsl */ `
@vertex fn vsTerrain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return u.shadowVP * vec4f(terrainPoint(i), 1.0);
}
struct SOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) tile: f32, @location(2) @interpolate(flat) fade: vec2f, @location(3) @interpolate(flat) down: f32, @location(4) own: vec2f, @location(5) world: vec3f };
@vertex fn vsPlant(in: PIn) -> SOut {
  var o: SOut;
  o.world = plantPoint(in);
  o.pos = u.shadowVP * vec4f(o.world, 1.0);
  o.uv = in.uv; o.tile = in.misc.x; o.fade = treeFade(in); o.down = autumnOf(in).y; o.own = in.col.rg;
  return o;
}
@fragment fn fsPlant(in: SOut) {
  let a = textureSampleLevel(leafTex, smp, in.uv, 0.0).a;
  let fw = fwidth(in.uv);
  let tile = round(in.tile);
  if (hiddenTree(in.fade, in.pos.xy)) { discard; }
  if (tile >= -0.5 && a < 0.4) { discard; }
  if (bladeTile(tile) && !leafCut(tile, in.uv, fw).keep) { discard; }
  if (tile == -9.0) { discard; }
  if (fallen(tile, in.uv, in.own, in.world, in.down)) { discard; }
}
`;

// The scene is drawn in linear light with no haze. The last pass adds air, clouds and the tone curve.
export const SCENE = COMMON + SKY_READ + MAPS + CLOUDS + TERRAIN_VERTEX + PLANT_VERTEX + /* wgsl */ `
// A short walk through the cloud layer, for reflections: how much is in the way, and how bright.
fn cloudGlimpse(ro: vec3f, rd: vec3f) -> vec4f {
  if (u.weather.x <= 0.001) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let span = cloudSpan(ro, rd);
  if (span.x < 0.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let far = min(span.y, span.x + 9000.0);
  let seg = (far - span.x) / 8.0;
  var keep = 1.0; var lit = 0.0;
  for (var i = 0; i < 8; i++) {
    let t = span.x + (f32(i) + 0.5) * seg;
    let h = rayHeight(ro, rd, t);
    let d = cloudField(ro + rd * t, h, false) * cloudThickness();
    let a = 1.0 - exp(-d * seg);
    lit += keep * a * (0.35 + 0.65 * clamp((h - u.cloud.x) / u.cloud.y, 0.0, 1.0));
    keep *= 1.0 - a;
  }
  let fade = exp(-span.x / 60000.0);
  let colour = (u.sunCol.rgb * 0.75 + skyLookup(vec3f(0.0, 1.0, 0.0)) * 0.9) * lit * mix(1.0, 0.45, u.cloud.z);
  return vec4f(colour * fade, mix(1.0, keep, fade));
}

// ---- Terrain ----------------------------------------------------------------
@vertex fn vsTerrain(@builtin(vertex_index) i: u32) -> TOut {
  var o: TOut;
  o.world = terrainPoint(i);
  o.pos = u.viewProj * vec4f(o.world, 1.0);
  o.dn = vec4f(0.0, 1.0, 0.0, -1.0);
  return o;
}

// ---- Ground relief near the eye ----
// Close to the eye the ground is a fine mesh of its own (a vertex every 25 cm) raised
// into real relief by what it is made of: tufts and hummocks under grass, a drift of
// leaves and roots on the forest floor, ripples in sand, clods and pebbles in bare
// earth, blocks along the joints of rock, separate stones in scree. The patterns are
// the ones the colours are drawn from, so each stone stands where it is painted.
fn groundRelief(xz: vec2f) -> f32 {
  let uv = mapUv(vec3f(xz.x, 0.0, xz.y));
  var a = textureSampleLevel(splatA, smp, uv, 0.0);
  var b = textureSampleLevel(splatB, smp, uv, 0.0);
  let up = textureSampleLevel(normalTex, smp, uv, 0.0).y * 2.0 - 1.0;
  b.x += smoothstep(0.8, 0.62, up) * 3.0;
  let total = a.x + a.y + a.z + a.w + b.x + b.y + b.z + b.w + 0.0001;
  a /= total; b /= total;
  let p = xz;
  var h = 0.0;
  if (a.x > 0.03) { h += a.x * (0.05 * vnoise(p * 2.3) + 0.035 * vnoise(p * 7.0 + 3.0)); }
  if (a.y > 0.03) {
    let roots = smoothstep(0.86, 0.97, 1.0 - abs(vnoise(p * 0.9 + 5.0) * 2.0 - 1.0));
    h += a.y * (0.06 * fbm(p * 1.4, 2) + 0.07 * roots + 0.02 * vnoise(p * 9.0));
  }
  if (a.z > 0.03) {
    let wave = dot(p, vec2f(5.2, 2.6)) + fbm(p * 0.4, 3) * 7.0;
    h += a.z * (0.022 * (0.5 + 0.5 * sin(wave)) + 0.05 * fbm(p * 0.35, 2));
  }
  if (a.w > 0.03) {
    let peb = cellAt(p * 10.0);
    let stone = step(0.86, peb.id) * smoothstep(0.36, 0.1, peb.d);
    h += a.w * (0.035 * vnoise(p * 4.0) + 0.03 * stone);
  }
  if (b.x > 0.03) {
    let n1 = fbm(p * 0.09, 3); let n2 = fbm(p * 0.9 + 40.0, 3);
    let joint = cellAt(p * 0.85 + vec2f(n1, n2) * 1.2);
    h += b.x * (0.22 * smoothstep(0.0, 0.3, joint.edge) * (0.6 + 0.6 * fract(joint.id * 5.3)) + 0.06 * fbm(p * 3.0, 2));
  }
  if (b.y > 0.03) {
    let c = cellAt(p * 4.6);
    h += b.y * 0.09 * smoothstep(0.0, 0.14, c.edge) * (1.0 - smoothstep(0.1, 0.42, c.d)) * (0.6 + 0.6 * fract(c.id * 3.7));
  }
  if (b.z > 0.03) { h += b.z * 0.1 * fbm(p * 0.5, 2); }
  if (b.w > 0.03) { h += b.w * 0.025 * vnoise(p * 2.0); }
  return h;
}
// The compute pass solves one point per lane. Read the same triangle as
// vsDetail, including the diagonal through the second and third corners.
@group(0) @binding(22) var<storage, read_write> solved: array<vec4f>;
@group(0) @binding(23) var<uniform> targets: array<vec4f, ${MAX_BEETLES * 8}>;

fn beetleGround(p: vec2f) -> f32 {
  if (u.detail.z <= 0.0) { return meshHeight(p); }
  let grid = p / u.detail.w;
  let f = fract(grid);
  let upper = f.x + f.y > 1.0;
  let d = select(u.detail.w, -u.detail.w, upper);
  let a = (floor(grid) + select(0.0, 1.0, upper)) * u.detail.w;
  let b = a + vec2f(d, 0);
  let c = a + vec2f(0, d);
  let w = select(f, 1.0 - f, upper);
  let h = meshHeight(a) + groundRelief(a);
  return h + w.x * (meshHeight(b) + groundRelief(b) - h) + w.y * (meshHeight(c) + groundRelief(c) - h);
}

@compute @workgroup_size(8)
fn placeFeet(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  var p = targets[i];
  if (i % 8u != 1u) { p.y += beetleGround(p.xz); }
  solved[i] = p;
}

fn beetleContact(p: vec2f) -> f32 {
  var shade = 1.0;
  for (var i = 0u; i < u32(poses[0].w) * 8u; i += 8u) {
    let v = p - poses[i].xz;
    if (dot(v, v) > 0.016) { continue; }
    let f = poses[i + 1u].xz;
    let q = vec2f(dot(v, f) * 11.0, dot(v, vec2f(-f.y, f.x)) * 18.0);
    shade *= 0.32 + 0.68 * smoothstep(0.0, 1.35, dot(q, q));
    for (var j = 2u; j < 8u; j++) {
      let foot = poses[i + j];
      let delta = p - foot.xz;
      shade *= 1.0 - 0.78 * (1.0 - smoothstep(0.0, 0.00013, dot(delta, delta))) * (1.0 - foot.w / 0.012);
    }
  }
  return shade;
}

@vertex fn vsDetail(@builtin(vertex_index) i: u32) -> TOut {
  let side = u32(round(u.detail.z * 2.0 / u.detail.w)) + 1u;
  let half = f32(side - 1u) * 0.5;
  let xz = u.detail.xy + (vec2f(f32(i % side), f32(i / side)) - half) * u.detail.w;
  // Full relief inside, none at the edge, where it meets the coarse mesh exactly.
  let ring = max(abs(xz.x - u.detail.x), abs(xz.y - u.detail.y));
  let fade = 1.0 - smoothstep(u.detail.z - 5.0, u.detail.z - 0.3, ring);
  let e = u.detail.w * 0.5;
  let h = groundRelief(xz) * fade;
  let hx = (groundRelief(xz + vec2f(e, 0.0)) - groundRelief(xz - vec2f(e, 0.0))) * fade;
  let hz = (groundRelief(xz + vec2f(0.0, e)) - groundRelief(xz - vec2f(0.0, e))) * fade;
  var o: TOut;
  o.world = vec3f(xz.x, meshHeight(xz) + h, xz.y);
  o.pos = u.viewProj * vec4f(o.world, 1.0);
  o.dn = vec4f(normalize(vec3f(-hx / (2.0 * e), 1.0, -hz / (2.0 * e))), h);
  return o;
}

@group(0) @binding(19) var materials: texture_2d_array<f32>;
@group(0) @binding(20) var<uniform> palette: array<vec4f, 8>;

struct Finish { colour: vec4f, relief: vec4f }

// Share the random translation at each vertex with its neighbouring triangles.
// Both maps use the same offsets so a grain's colour and slope stay together.
fn finishAt(p: vec2f, a: vec4f, b: vec4f, fade: f32) -> Finish {
  let uv = p * 0.5;
  let grid = uv * 1.3;
  let f = fract(grid);
  let corner = floor(grid);
  let side = select(vec2f(0, 1), vec2f(1, 0), f.x > f.y);
  let coords = array(uv + hash22(corner), uv + hash22(corner + side), uv + hash22(corner + 1.0));
  let blend = vec3f(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y));
  let weights = array(a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w);
  var result: Finish;
  for (var k = 0; k < 8; k++) {
    let weight = weights[k];
    if (weight <= 0.0) { continue; }
    var colour = palette[k];
    if (fade > 0.0 && weight > 0.015) {
      var tile = vec4f(0);
      var slope = vec4f(0);
      for (var i = 0; i < 3; i++) {
        tile += textureSampleLevel(materials, smp, coords[i], k, 0.0) * blend[i];
        slope += textureSampleLevel(materials, smp, coords[i], k+8, 0.0) * blend[i];
      }
      colour = mix(colour, vec4f(tile.rgb * 2.0, tile.a), fade);
      result.relief += (slope * 2.0 - 1.0) * (fade * weight);
    }
    result.colour += colour * weight;
  }
  return result;
}

@group(0) @binding(24) var landformTex: texture_2d<f32>;
// The living world: grass standing, soot, leaf area overhead (of about 6).
@group(0) @binding(25) var lifeTex: texture_2d<f32>;

// Project fractures onto both vertical planes. Blend their values rather
// than interpolating coordinates, which stretches the stone around bends.
fn wallGrain(world: vec3f, normal: vec3f, dist: f32) -> vec3f {
  let w = normal.xz * normal.xz;
  let side = w.x / max(0.001, w.x + w.y);
  let fold = fbm(world.xz * 0.017, 2);
  let warp = vnoise(world.xz * 0.19 + world.y * 0.08);
  let h = world.y + 6.0 * fold + 0.026 * world.x + 0.52 * warp;
  let strata = vnoise(vec2f(h * 0.23, fold * 1.8));
  let seam = 1.0 - smoothstep(0.018, 0.118, abs(strata - 0.43));
  let cut = vec2f(world.x, h) * vec2f(0.24, 0.065) + strata * 0.14;
  let crossCut = vec2f(world.z, h) * vec2f(0.24, 0.065) + strata * 0.14;
  let fissure = mix(fbm(cut, 2), fbm(crossCut, 2), side);
  let joint = smoothstep(0.50, 0.85, fissure);
  let grain = mix(vnoise(cut * 6.0), vnoise(crossCut * 6.0), side);
  let close = 1.0 - smoothstep(55.0, 340.0, dist);
  let bed = mix(vec3f(0.56, 0.46, 0.39), vec3f(1.38, 1.22, 1.04), strata);
  return bed * (1.0 - 0.32 * seam - 0.48 * joint + (grain - 0.5) * close * 0.56);
}

@fragment fn fsTerrain(in: TOut) -> @location(0) vec4f {
  // A vertical triangle can have a nearly horizontal vertex normal at
  // the lip. Measure its actual inclination before any lanes discard.
  let plane = cross(dpdx(in.world), dpdy(in.world));
  let up = abs(plane.y) / max(length(plane), 1e-10);
  // The coarse mesh steps aside where the fine one lies.
  let coarse = in.dn.w < -0.5;
  if (coarse && u.detail.z > 0.0 && max(abs(in.world.x - u.detail.x), abs(in.world.z - u.detail.y)) < u.detail.z - 0.4) { discard; }
  let uv = mapUv(in.world);
  let p = in.world.xz;
  let dist = length(in.world - u.eye.xyz);
  let near = 1.0 - smoothstep(20.0, 140.0, dist);
  let nm = textureSampleLevel(normalTex, smp, uv, 0.0);
  var n = normalize(nm.xyz * 2.0 - 1.0);
  // Reconstruct the broad slope from the filtered height field. Preserve
  // the short-range normal on level ground and around the eye.
  let form = textureSampleLevel(landformTex, smp, uv, 0.0);
  let g = (form.rg * 255.0 - 128.0) / 127.0;
  let slope = normalize(vec3f(2.0 * g.x, 1.0 - dot(g, g), 2.0 * g.y));
  let cliff = 1.0 - smoothstep(0.20, 0.55, up);
  let wall = max(cliff, 1.0 - smoothstep(0.38, 0.76, n.y)) * (1.0 - smoothstep(0.66, 0.93, slope.y));
  let bend = (form.b * 255.0 - 128.0) / 127.0;
  n = normalize(mix(n, slope, wall));
  // Tilt by the slope of the fine relief, and darken its hollows a little.
  var hollow = 1.0;
  if (!coarse) {
    n = normalize(n + vec3f(in.dn.x, 0.0, in.dn.z) * (1.0 - wall) / max(in.dn.y, 0.2));
    hollow = 0.78 + 0.22 * smoothstep(0.0, 0.06, in.dn.w);
  }
  var a = textureSampleLevel(splatA, smp, uv, 0.0);
  var b = textureSampleLevel(splatB, smp, uv, 0.0);
  let misc = textureSampleLevel(miscTex, smp, uv, 0.0);
  let moist = misc.r;

  // Break up the straight edges between cells with noise at two sizes.
  let n1 = fbm(p * 0.09, 3); let n2 = fbm(p * 0.9 + 40.0, 3); let n3 = vnoise(p * 7.0);
  let rough = n1 * 0.6 + n2 * 0.4;
  a = a * vec4f(0.6 + 0.9 * rough, 0.7 + 0.7 * (1.0 - rough), 0.7 + 0.6 * n2, 0.7 + 0.6 * (1.0 - n1));
  b = b * vec4f(0.7 + 0.7 * n2, 0.8 + 0.5 * n1, 0.8 + 0.5 * rough, 0.8 + 0.5 * n2);
  // Steep ground shows rock whatever grows nearby.
  let steep = smoothstep(0.80, 0.62, n.y + (rough - 0.5) * 0.12);
  // Catchment is stored as the square root of area. Measure in cells
  // so one isolated cell never paints a channel on a low resolution map.
  let cell = u.region.x / u.region.y;
  let drain = smoothstep(2.5, 15.0, misc.b * 2040.0 / cell) * smoothstep(0.0, 0.35, -bend);
  let toe = form.a * smoothstep(0.28, 0.88, n.y) * (0.4 + 0.9 * n1);
  b.y += toe * 2.0;
  b.x += steep * 3.0;
  // Keep the neighbouring sand and soil on the lip, off the exposed cut.
  a *= 1.0 - cliff;
  b = mix(b, vec4f(1, 0, 0, 0), cliff);
  let total = a.x + a.y + a.z + a.w + b.x + b.y + b.z + b.w + 0.0001;
  a /= total; b /= total;

  let broad = 0.82 + 0.36 * fbm(p * 0.012, 3);
  let grassDry = vec3f(0.23, 0.2, 0.075); let grassWet = vec3f(0.075, 0.15, 0.035);
  var grass = mix(grassDry, grassWet, smoothstep(0.2, 0.62, moist + (n1 - 0.5) * 0.25)) * (0.85 + 0.3 * n2);
  let life = textureSampleLevel(lifeTex, smp, uv, 0.0);
  // Grazed or burnt ground shows the soil and dead stalks between the tufts.
  grass = mix(grass, vec3f(0.24, 0.19, 0.11) * (0.8 + 0.4 * n2), (1.0 - life.r) * 0.6);
  var litter = mix(vec3f(0.085, 0.062, 0.036), vec3f(0.13, 0.095, 0.05), n2) * (0.8 + 0.4 * n3);
  var sand = vec3f(0.56, 0.48, 0.34) * (0.9 + 0.2 * n2);
  var earth = mix(vec3f(0.3, 0.22, 0.14), vec3f(0.4, 0.31, 0.2), n2);
  let strata = 0.8 + 0.4 * vnoise(vec2f(in.world.y * 0.35 + n1 * 3.0, n1 * 2.0));
  var rock = vec3f(0.27, 0.26, 0.25) * strata * (0.8 + 0.4 * n3);
  var scree = vec3f(0.33, 0.31, 0.29) * (0.75 + 0.5 * n3);
  var snow = vec3f(0.86, 0.88, 0.92);
  var mud = vec3f(0.115, 0.088, 0.06);
  var gloss = b.w * 0.5;

  // Close to the eye each kind of ground shows what it is made of: fallen leaves, stones,
  // cracks, ripples. These fade out with distance, where they would only shimmer.
  var lump = vec2f(0.0);
  let fine = 1.0 - smoothstep(12.0, 70.0, dist);
  if (fine > 0.01) {
    if (a.x > 0.04) {
      // Grass: thatch between the blades, with streaks along the lie of the grass.
      let lie = vnoise(vec2f(p.x * 31.0 + p.y * 9.0, p.y * 27.0 - p.x * 7.0));
      let patchy = vnoise(p * 5.0 + 13.0);
      let thatch = mix(vec3f(0.2, 0.17, 0.08), grass, 0.45 + 0.55 * lie) * (0.6 + 0.7 * lie * (0.5 + patchy));
      grass = mix(grass, thatch, fine);
      lump += vec2f(lie - 0.5, patchy - 0.5) * (a.x * fine * 0.5);
    }
    if (a.y > 0.04) {
      // Forest floor: a litter of dead leaves, each its own brown, with moss where it stays damp.
      // Two layers: the upper leaves hide most of the lower ones, as in a real drift.
      let warp = vec2f(vnoise(p * 3.1), vnoise(p * 3.1 + 17.0)) * 2.2;
      let under = cellAt(p * 13.0 + warp);
      let over = cellAt(vec2f(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6) * 17.0 + warp * 1.7 + 31.0);
      let top = step(0.38, over.id) * smoothstep(0.0, 0.06, over.edge);
      let id = mix(under.id, fract(over.id * 3.3), top);
      let rim = mix(under.edge, over.edge, top);
      var leaf = mix(vec3f(0.13, 0.08, 0.04), vec3f(0.25, 0.165, 0.075), id);
      leaf = mix(leaf, vec3f(0.065, 0.047, 0.032), step(0.66, fract(id * 7.3)));
      leaf = mix(leaf, vec3f(0.3, 0.23, 0.1), step(0.93, fract(id * 13.7)));
      // A paler midrib, and a shadow where one leaf lies on another.
      leaf *= (0.6 + 0.4 * smoothstep(0.0, 0.3, rim)) * mix(0.7, 1.0, top) * (0.85 + 0.3 * n3);
      let c = under;
      let moss = smoothstep(0.52, 0.72, fbm(p * 0.7 + 5.0, 3) + (moist - 0.6) * 0.5);
      leaf = mix(leaf, vec3f(0.06, 0.12, 0.03) * (0.6 + 0.8 * n3), moss * 0.85);
      litter = mix(litter, leaf, fine);
      lump += -mix(under.off, over.off, top) * (a.y * fine * 0.55 * (1.0 - moss));
    }
    if (a.w > 0.04) {
      // Bare earth: clods, pebbles, and cracks where it has dried.
      let crack = cellAt(p * 1.1 + vec2f(n2, n1) * 0.5);
      let line = (1.0 - smoothstep(0.0, 0.022, crack.edge)) * smoothstep(0.35, 0.6, n1) * (1.0 - moist) * (1.0 - u.air.w);
      let peb = cellAt(p * 10.0);
      let stone = step(0.86, peb.id) * smoothstep(0.36, 0.24, peb.d);
      var soil = earth * (0.8 + 0.4 * vnoise(p * 23.0)) * (1.0 - 0.6 * line);
      soil = mix(soil, mix(earth * 0.7, vec3f(0.3, 0.28, 0.26), 0.6) * (0.6 + 0.7 * fract(peb.id * 9.1)), stone);
      earth = mix(earth, soil, fine);
      lump += (-peb.off * stone * 1.1 + crack.off * line * 0.6) * (a.w * fine);
    }
    if (b.x > 0.04) {
      // Rock: joints, and lichen on the faces that catch rain.
      let joint = cellAt(p * 0.85 + vec2f(n1, n2) * 1.2);
      let line = 1.0 - smoothstep(0.0, 0.03, joint.edge);
      let lichen = smoothstep(0.6, 0.68, fbm(p * 3.1 + 7.0, 3)) * smoothstep(0.5, 0.9, n.y) * 0.45;
      var face = rock * (0.85 + 0.3 * fract(joint.id * 5.3)) * (1.0 - 0.6 * line);
      face = mix(face, vec3f(0.36, 0.38, 0.26), lichen);
      rock = mix(rock, face, fine);
      lump += joint.off * (line * 1.2 * b.x * fine);
    }
    if (b.y > 0.04) {
      // Scree and gravel: separate stones with dark gaps between them.
      let c = cellAt(p * 4.6);
      let gap = smoothstep(0.0, 0.14, c.edge);
      let stone = mix(vec3f(0.2, 0.19, 0.185), vec3f(0.46, 0.44, 0.4), fract(c.id * 3.7)) * (0.85 + 0.3 * n3);
      scree = mix(scree, mix(vec3f(0.07, 0.065, 0.06), stone, gap), fine);
      lump += -c.off * (gap * 2.0 * b.y * fine);
    }
    if (b.z > 0.04) { lump += (vec2f(vnoise(p * 3.0), vnoise(p * 3.0 + 9.0)) - 0.5) * (0.25 * b.z * fine); }
  }
  // Volcanic ground: grey-black ash, and basalt that weathers brown and rusty.
  let fiery = 1.0 - textureSampleLevel(miscTex, smp, uv, 0.0).a;
  if (fiery > 0.01) {
    let rust = smoothstep(0.5, 0.75, fbm(p * 0.02 + 3.0, 4));
    earth = mix(earth, dot(earth, vec3f(0.33)) * mix(vec3f(0.42, 0.4, 0.39), vec3f(0.62, 0.36, 0.26), rust), fiery);
    rock = mix(rock, rock * mix(vec3f(0.27, 0.26, 0.265), vec3f(0.5, 0.3, 0.22), rust * 0.7), fiery);
    scree = mix(scree, scree * vec3f(0.38, 0.34, 0.33), fiery);
  }
  if (wall > 0.001) {
    // Canyon country shows its beds: rust, buff and cream sandstone in turn.
    let bedY = in.world.y / 24.0 + 0.5 * vnoise(p * 0.004);
    let bands = mix(mix(vec3f(1.3, 0.72, 0.46), vec3f(1.5, 1.12, 0.78), vnoise(vec2f(bedY * 1.3, 2.0))), vec3f(1.12, 0.5, 0.33), smoothstep(0.5, 0.7, vnoise(vec2f(bedY * 0.6, 7.0))));
    let tone = mix(vec3f(1.0), bands, u.eyes.y) * mix(1.0, 0.36, fiery);
    rock = mix(rock, vec3f(0.34, 0.295, 0.265) * tone * wallGrain(in.world, slope, dist), wall);
    lump *= 1.0 - wall;
  }
  // Far away the forest floor is hidden by crowns, so it takes their colour.
  let canopy = vec3f(0.055, 0.105, 0.03) * (0.8 + 0.4 * n1);
  let forest = mix(litter, canopy, smoothstep(150.0, 700.0, dist) * 0.9 * smoothstep(0.0, 0.25, life.b));
  var albedo = (grass * a.x + forest * a.y + sand * a.z + earth * a.w + rock * b.x + scree * b.y + snow * b.z + mud * b.w) * broad;

  // Burnt ground is black with ash in pale flecks, and greens over within a couple of years.
  let sooty = clamp(life.g * 1.5 - 0.5 * n2, 0.0, 1.0) * clamp(a.x + a.y + a.w * 0.6 + b.w * 0.4, 0.0, 1.0);
  albedo = mix(albedo, mix(vec3f(0.018, 0.016, 0.015), vec3f(0.2, 0.19, 0.18), smoothstep(0.6, 0.9, vnoise(p * 19.0) * 0.6 + n2 * 0.4) * 0.45), sooty * 0.93);

  // Broader crest and hollow contrast remains visible beyond the fine mesh.
  // Snow lies on whatever faces up, thinner on slopes and where the wind scours it, and in the hollows first.
  let lying = u.airX.w * smoothstep(0.62, 0.86, n.y);
  let snowed = clamp(lying * 1.6 - 0.6 * (1.0 - smoothstep(0.25, 0.7, u.airX.w + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.35 - bend * 0.3)), 0.0, 1.0);
  let drifted = snowed * step(waterSurface(p), in.world.y);
  albedo = mix(albedo, snow * (0.93 + 0.1 * n2), drifted);
  lump *= 1.0 - 0.85 * drifted; b.z = max(b.z, drifted);
  let country = (1.0 - wall) * (1.0 - b.z) * smoothstep(0.008, 0.065, length(g)) * smoothstep(0.35, 0.91, slope.y);
  albedo *= 1.0 + country * (0.32 * bend - 0.11 * drain);
  albedo *= mix(vec3f(1), vec3f(0.87, 0.93, 0.95), drain * country);
  // Fade out centimetre detail before it shimmers. Keep the mineral hue at range.
  let finish = finishAt(p, a, b, 1.0 - smoothstep(6.0, 26.0, dist));
  albedo *= mix(finish.colour.rgb, vec3f(1.0), drifted);
  lump += finish.relief.xz * 0.55;
  hollow *= 1.0 + 0.12 * min(0.0, finish.relief.w);

  // Small bumps close to the eye: pebbles, tufts, ripples in sand.
  let e = 0.12;
  let bump = vec2f(fbm(p * 2.2 + vec2f(e, 0.0), 3) - fbm(p * 2.2 - vec2f(e, 0.0), 3), fbm(p * 2.2 + vec2f(0.0, e), 3) - fbm(p * 2.2 - vec2f(0.0, e), 3));
  n = normalize(n + vec3f(bump.x, 0.0, bump.y) * (1.6 * near * (1.0 - wall) * (1.0 - b.z) * (1.0 - 0.75 * a.z)) + vec3f(lump.x, 0.0, lump.y));
  // Hollows between stones and leaves get less light from the sky.
  let nook = (1.0 - clamp(length(lump) * 0.9, 0.0, 0.45)) * hollow;

  // Water over the ground: wet banks, and a bed that fades with depth.
  let level = waterSurface(p);
  let under = level - in.world.y;
  // Sand and soil stay dark and wet a little way above the water, and on the sea
  // shore as far as the waves run up.
  let swash = select(0.0, u.swell.x * 0.35, abs(level) < 0.05);
  let wetBank = smoothstep(0.5 + swash, swash * 0.6, -under) * step(-900.0, level);
  let rainWet = u.air.w * (1.0 - b.z);
  let wet = max(max(wetBank, rainWet), gloss);
  albedo *= mix(1.0, 0.55, wet);
  if (level > -900.0 && under > 120.0) {
    // The deep floor: pale ooze on the plains, black basalt on trench walls and at
    // vents, where mats of bacteria spread white and rust-orange over the rock.
    let ooze = vec3f(0.34, 0.31, 0.27) * (0.8 + 0.4 * fbm(p * 0.3, 3));
    let basalt = vec3f(0.06, 0.055, 0.05) * (0.8 + 0.5 * fbm(p * 0.9, 3));
    var bed = select(ooze, basalt, u.sea.z == 8.0 || (u.sea.z == 7.0 && n.y < 0.75));
    if (u.sea.z == 8.0) {
      let mat = smoothstep(0.6, 0.68, fbm(p * 0.22 + 5.0, 4));
      bed = mix(bed, mix(vec3f(0.75, 0.72, 0.65), vec3f(0.55, 0.3, 0.1), fbm(p * 1.7, 2)), mat * 0.85);
    }
    albedo = mix(albedo, bed, smoothstep(120.0, 300.0, under));
  }
  if (dist < 8.0) { albedo *= beetleContact(p); }
  let bare = albedo;
  // Under water, sunlight comes down along the bent ray and loses red first; light
  // from the rest of the sky comes from all round and goes a little further.
  var sunKeep = vec3f(1.0); var skyKeep = vec3f(1.0);
  var sunDir = u.sun.xyz;
  var causticGain = 0.0;
  if (under > 0.0 && level > -900.0) {
    // Seen from above, the colour lost on the way back up to the eye is folded in here too.
    let k = select(vec3f(0.9, 0.3, 0.22), SEA_K, u.sea.y > 0.5);
    let down = sunUnder();
    sunDir = down;
    sunKeep = exp(-k * under / max(down.y, 0.3));
    skyKeep = exp(-k * under * 1.2);
    causticGain = causticAt(in.world, under) * 1.6;
  }

  let ndl = max(dot(n, sunDir), 0.0);
  // Sample outside the individual grid steps of a near-vertical face.
  // Limit the offset to avoid reaching across a narrow ravine.
  let receiver = in.world + n * (0.15 + wall * min(6.0, 1.1 * cell));
  let vis = shadowAt(receiver, 0.0012) * cloudShadow(in.world);
  // Diffuse bounce from the opposite bank softens deep wall shadows.
  let sky = skyLight(n) * nook * (1.0 + 0.42 * wall);
  var col = albedo * (u.sunCol.rgb * ndl * vis * sunKeep * (1.0 + causticGain) + sky * skyKeep);
  col += bare * localLight(in.world, n);
  if (u.lava.z > 0.0 && in.world.y < u.lava.w + 30.0) {
    // A lava lake: plates of cooling crust drift apart, and the melt shows orange between them.
    let off = p - u.lava.xy; let edge = length(off) / u.lava.z + 0.12 * (fbm(p * 0.03, 3) - 0.5);
    if (edge < 1.2) {
      let drift = vec2f(sin(u.eye.w * 0.021), cos(u.eye.w * 0.017)) * 9.0 + off * 0.02 * sin(u.eye.w * 0.03);
      let warp = vec2f(fbm(p * 0.05 + 3.0, 3), fbm(p * 0.05 + 19.0, 3)) * 14.0;
      let plates = cellAt((p + drift + warp) * 0.055); let small = cellAt((p + drift * 1.4 + warp * 0.6) * 0.21);
      let crack = max(1.0 - smoothstep(0.0, 0.05, plates.edge), 0.55 * (1.0 - smoothstep(0.0, 0.06, small.edge)));
      let open = smoothstep(0.86, 0.95, fract(plates.id * 7.1 + u.eye.w * 0.004));
      let heat = clamp(max(crack, open) + 0.12 * fbm(p * 0.4, 3), 0.0, 1.0) * smoothstep(1.2, 0.95, edge);
      let skin = vec3f(0.018, 0.016, 0.016) * (u.sunCol.rgb * ndl * vis + sky) + vec3f(0.10, 0.012, 0.002);
      let melt = mix(vec3f(1.6, 0.18, 0.015), vec3f(9.0, 2.6, 0.35), heat * heat);
      // It is far brighter than twilight, so the opened eye does not brighten it as much.
      col = mix(col, mix(skin, melt, smoothstep(0.08, 0.6, heat)) / mix(1.0, u.eyes.x, 0.75), smoothstep(1.12, 1.0, edge));
    }
  }

  // Rain leaves a sheen and puddles on flat ground.
  let v = normalize(u.eye.xyz - in.world);
  let puddle = rainWet * smoothstep(0.52, 0.38, fbm(p * 0.35, 3)) * smoothstep(0.985, 0.998, nm.y * 2.0 - 1.0) * (1.0 - b.x);
  let shine = wet * (0.65 - 0.4 * finish.colour.a) + puddle;
  if (shine > 0.01) {
    let nn = normalize(mix(n, vec3f(0.0, 1.0, 0.0), puddle));
    let fres = 0.03 + 0.97 * pow(1.0 - max(dot(nn, v), 0.0), 5.0);
    let h = normalize(v + u.sun.xyz);
    let spec = pow(max(dot(nn, h), 0.0), mix(40.0, 600.0, puddle)) * mix(0.4, 6.0, puddle);
    col = mix(col, mix(skyLookup(reflect(-v, nn) + vec3f(0.0, 0.02, 0.0)), underCloud() * 1.6, u.windDir.w), fres * shine * mix(0.5, 1.0, puddle));
    col += u.sunCol.rgb * spec * vis * shine;
  }
  return vec4f(col, 1.0);
}

// ---- Water ------------------------------------------------------------------
struct WOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) base: vec3f };
// How much a river's own flow flattens wind waves on it: fast water carries only ripples.
fn riverCalm(speed: f32) -> f32 { return 1.0 - smoothstep(0.05, 0.4, speed); }
@vertex fn vsWater(@builtin(vertex_index) i: u32) -> WOut {
  let g = u32(u.windDir.z);
  let stride = i32(u.region.w);
  let n = i32(u.region.y);
  let cell = min(vec2i(i32(i % g), i32(i / g)) * stride, vec2i(n - 1));
  let size = u.region.x;
  var level = textureLoad(waterTex, cell, 0).r;
  let ground = textureLoad(heightTex, cell, 0).r;
  let dry = level <= -900.0;
  if (dry) {
    // A dry corner next to water takes the water's level, so the surface runs on under
    // the bank and the shore is where the two meet. Ground lower than that level floods.
    var wet = -10000.0;
    for (var j = -1; j <= 1; j++) { for (var k = -1; k <= 1; k++) {
      wet = max(wet, textureLoad(waterTex, clamp(cell + vec2i(k, j) * stride, vec2i(0), vec2i(n - 1)), 0).r);
    } }
    level = wet;
  }
  var o: WOut;
  o.base = vec3f(((f32(cell.x) + 0.5) / f32(n) - 0.5) * size, level, -((f32(cell.y) + 0.5) / f32(n) - 0.5) * size);
  o.world = o.base;
  if (level > -900.0) {
    // The surface rises and falls with the waves the mesh is fine enough to show.
    let depth = (level - ground) * riverCalm(textureLoad(flowTex, cell, 0).z);
    let spacing = size / f32(n) * f32(stride);
    if (depth > 0.0) { o.world += waveShift(o.base.xz, level, depth, spacing * 3.0) * smoothstep(0.0, 1.5, depth); }
    // On the sea shore each wave runs up the beach and drains back.
    if (abs(level) < 0.05) {
      o.world.y += runUp(o.base.xz) * (1.0 - smoothstep(0.0, 2.5, level - ground));
    }
    // The waves' run-up never lifts a dry corner above its ground, so the surface dips
    // under the land before the mesh runs out of water.
    if (dry) { o.world.y = min(o.world.y, max(level, ground - 0.02)); }
  }
  o.pos = u.viewProj * vec4f(o.world, 1.0);
  return o;
}
// Fine ripples raised by the wind and by rain, on top of the waves.
fn waveHeight(p: vec2f, flow: vec2f, speed: f32) -> f32 {
  let t = u.eye.w;
  let drift = u.airflow.xy * 0.03;
  let calm = (0.2 + 0.8 * clamp(u.weather.z * gust(p) + speed, 0.0, 1.5));
  var h = fbm(p * 0.55 - flow * t * (0.6 + 1.6 * speed) - drift, 3) * 0.6 * calm;
  h += fbm(p * 2.6 - flow * t * (1.2 + 2.4 * speed) - drift * 1.6 + 5.0, 3) * 0.16 * calm;
  // Rings from raindrops.
  let rain = u.weather.y;
  if (rain > 0.01) {
    let cellp = floor(p * 2.5); let f = fract(p * 2.5) - 0.5;
    let seed = hash2(cellp);
    let age = fract(t * (0.9 + seed) + seed * 7.0);
    let ring = sin(clamp((length(f) - age * 0.5) * 40.0, -3.14159, 3.14159)) * (1.0 - age) * step(seed, rain);
    h += ring * 0.05;
  }
  return h;
}
@fragment fn fsWater(in: WOut) -> @location(0) vec4f {
  let uv = mapUv(in.base);
  if (in.base.y < -900.0) { discard; }
  // Depth over the ground as the ground mesh draws it, so the shore fades out exactly
  // where the surface meets the land; under the land the depth test hides it.
  let ground = meshHeight(in.world.xz);
  let depth = in.world.y - ground;
  if (depth <= 0.0) { discard; }
  let fl = textureSampleLevel(flowTex, smp, uv, 0.0);
  let flow = fl.xy * 2.0 - 1.0; let speed = fl.z;
  let p = in.base.xz;
  let e = 0.18;
  let hx = waveHeight(p + vec2f(e, 0.0), flow, speed) - waveHeight(p - vec2f(e, 0.0), flow, speed);
  let hz = waveHeight(p + vec2f(0.0, e), flow, speed) - waveHeight(p - vec2f(0.0, e), flow, speed);
  let dist = length(in.world - u.eye.xyz);
  let fade = 1.0 / (1.0 + dist * 0.012);
  // The waves' own slope, down to chop a few pixels across, then the ripples on it.
  let waveD = depth * riverCalm(speed);
  let wn = waveNormal(p, in.base.y, waveD, max(0.25, dist * 0.004));
  let n = normalize(wn.xyz + vec3f(-hx * 2.2 * fade, 0.0, -hz * 2.2 * fade));
  let v = normalize(u.eye.xyz - in.world);
  let fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  var r = reflect(-v, n);
  r.y = max(r.y, 0.02);
  var refl = skyLookup(normalize(r));
  // Clouds show in the water too.
  let seen = cloudGlimpse(in.world, normalize(r));
  refl = refl * seen.a + seen.rgb;
  let vis = shadowAt(in.world, 0.002) * cloudShadow(in.world);
  let h = normalize(v + u.sun.xyz);
  let glint = min(pow(max(dot(n, h), 0.0), 700.0) * 90.0, 6.0) * vis * fade * 3.0;
  // What the water itself sends back, and how much of the bed still shows.
  let keep = exp(-depth * vec3f(0.9, 0.3, 0.22) * 1.4);
  let body = vec3f(0.012, 0.05, 0.045) * (u.sunCol.rgb * max(u.sun.y, 0.0) * vis + skyLight(vec3f(0.0, 1.0, 0.0)));
  let clear = (keep.r + keep.g + keep.b) / 3.0;
  // Foam where the water is a hand deep, and on fast shallow reaches.
  let lace = fbm(p * 1.7 - flow * u.eye.w * (0.5 + speed), 3);
  var foam = smoothstep(0.22, 0.0, depth) * smoothstep(0.42, 0.6, lace) * 0.8 * smoothstep(0.08, 0.45, speed) + speed * smoothstep(1.2, 0.2, depth) * smoothstep(0.55, 0.75, lace) * 0.6;
  // Whitecaps: crests start to break once the wind passes about 5 m/s, more in gusts.
  // In a gale, foam lies in streaks along the wind.
  let windHere = u.airflow.z * gust(p);
  let caps = smoothstep(0.62, 0.2, wn.w) * smoothstep(4.5, 11.0, windHere) * smoothstep(0.35, 0.6, lace);
  let alongW = vec2f(dot(p, u.windDir.xy), dot(p, vec2f(-u.windDir.y, u.windDir.x)));
  let bend = fbm(p * 0.02 + 9.0, 2) * 14.0;
  let streaks = smoothstep(0.6, 0.74, fbm(vec2f(alongW.x * 0.04, (alongW.y + bend) * 0.5) + 3.0, 3)) * smoothstep(12.0, 20.0, windHere) * 0.5;
  // Surf: waves break where the water is shallower than about their own height.
  let waveH = select(u.swell.x, u.aloft.z, abs(in.base.y) > 0.05) * riverCalm(speed);
  let surf = smoothstep(0.5, 1.3, waveH / max(depth, 0.05)) * smoothstep(0.7, 0.3, wn.w) * smoothstep(0.3, 0.55, lace);
  foam += (caps * 0.9 + streaks * 0.6 + surf) * smoothstep(0.0, 0.3, depth);
  // Far off, flecks of foam are smaller than a pixel and only sparkle, so they fade out.
  let foamSeen = foam / (1.0 + dist * 0.02);
  let white = vec3f(0.85) * (u.sunCol.rgb * max(u.sun.y, 0.0) * vis + skyLight(vec3f(0.0, 1.0, 0.0)));
  let alpha = clamp(fres + (1.0 - fres) * (1.0 - clear) + foamSeen, 0.0, 1.0);
  var col = refl * fres + u.sunCol.rgb * glint + body * (1.0 - fres) * (1.0 - clear);
  col = mix(col / max(alpha, 0.02), white, clamp(foamSeen, 0.0, 1.0));
  let edge = smoothstep(0.0, 0.12, depth);
  return vec4f(col * alpha * edge, alpha * edge);
}

// ---- Plants and rocks -------------------------------------------------------
@vertex fn vsPlant(in: PIn) -> POut {
  var o: POut;
  o.world = plantPoint(in);
  o.fade = treeFade(in);
  o.pos = u.viewProj * vec4f(o.world, 1.0);
  o.nrm = plantNormal(in);
  o.uv = in.uv;
  let tint = select(in.turn.z, in.turn.z - 2.0, in.turn.z > 1.5);
  o.col = in.col * (0.78 + 0.44 * tint) * mix(vec3f(1.0), vec3f(1.12, 1.02, 0.7), smoothstep(0.8, 1.0, tint) * step(-2.5, in.misc.x));
  // A coat from dark to pale, by the animal's own inheritance.
  if (beastly(in.misc.x)) { o.col = mix(in.col * (0.35 + 1.3 * in.turn.z), vec3f(0.72, 0.7, 0.66), smoothstep(0.62, 1.0, in.turn.z) * step(0.03, in.col.g)); }
  if (in.misc.x == -2.0 && in.misc.y < 2.0) {
    // Blades take the colour of the ground they grow on: straw where it is dry.
    let straw = 1.0 - smoothstep(0.2, 0.62, textureSampleLevel(miscTex, smp, mapUv(in.place.xyz), 0.0).r + (tint - 0.5) * 0.3);
    o.col = mix(o.col, vec3f(0.36, 0.3, 0.13) * (0.35 + 3.2 * dot(in.col, vec3f(0.3, 0.5, 0.2))), straw * 0.8);
  }
  let turned = autumnOf(in);
  o.down = turned.y; o.own = in.col.rg;
  if (turned.x > 0.0) {
    let hue = fract(tint * 7.31);
    let gold = mix(mix(vec3f(0.42, 0.27, 0.035), vec3f(0.42, 0.14, 0.03), smoothstep(0.35, 0.6, hue)), vec3f(0.3, 0.045, 0.025), smoothstep(0.75, 0.9, hue));
    let bright = dot(in.col, vec3f(0.3, 0.5, 0.2)) / 0.11;
    o.col = mix(o.col, gold * clamp(bright, 0.4, 1.7), turned.x * 0.92);
  }
  // Haze, sky light and cloud shadow change slowly, so they are worked out per corner, not per pixel.
  o.sky = skyLight(o.nrm);
  o.misc = vec3f(in.misc.x, cloudShadow(in.place.xyz), select(in.misc.z, puffLife(in), in.misc.x == -9.0));
  return o;
}
@fragment fn fsPlant(in: POut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let tex = textureSample(leafTex, smp, in.uv);
  let fw = fwidth(in.uv);
  // The tile code is the same at every corner, but interpolation can leave it a hair off.
  let tile = round(in.misc.x);
  if (hiddenTree(in.fade, in.pos.xy)) { discard; }
  let leaf = tile >= -0.5;
  if (leaf && tex.a < 0.42) { discard; }
  if (fallen(tile, in.uv, in.own, in.world, in.down)) { discard; }
  let blade = bladeTile(tile);
  var cut: Cut;
  if (blade) {
    cut = leafCut(tile, in.uv, fw);
    if (!cut.keep) { discard; }
  }
  // Things that make their own light: vent mouths, glowing animals. Living lights pulse slowly.
  if (tile == -10.0 || (tile <= -16.0 && tile >= -18.0)) {
    let pulse = select(1.0, 0.65 + 0.35 * sin(u.eye.w * 1.7 + in.world.x * 0.9 + in.world.z * 1.3), tile != -10.0);
    return vec4f(in.col * in.misc.z * select(4.0, 12.0, tile == -10.0) * pulse, 1.0);
  }
  if (tile == -9.0) {
    // Vent smoke: holes rise through it, more of them as it spreads.
    // Soft edges come from dithering: each pixel keeps the smoke with the chance its density gives.
    let swirl = fbm(vec2f(in.world.x * 1.3 + in.world.z * 0.9, in.world.y * 1.1 - u.eye.w * 0.5), 3);
    let life = in.misc.z;
    let density = smoothstep(0.3, 0.75, swirl + 0.28 - life * 0.4) * (1.0 - pow(life, 1.5)) * min(1.0, life * 12.0);
    let dither = fract(52.9829189 * fract(dot(in.pos.xy, vec2f(0.06711056, 0.00583715))));
    if (density < dither) { discard; }
  }
  var n = normalize(in.nrm);
  var albedo = in.col;
  if (leaf) { albedo *= tex.rgb * 1.35; }
  else if (blade) {
    // Pale veins, a darker rim, blotches that differ leaf to leaf, and a paler,
    // greyer underside.
    // Keep pigment anchored to the blade as it moves.
    let pigment = in.uv * vec2f(4.0, 8.0) + in.col.rg * 97.0;
    let blot = vnoise(pigment) + (vnoise(pigment * 4.7) - 0.5) * 0.45 * (1.0 - smoothstep(0.01, 0.06, fw.y));
    albedo *= (0.82 + 0.36 * blot) * (1.0 - 0.28 * cut.rim);
    albedo = mix(albedo, albedo * vec3f(1.5, 1.55, 1.05) + vec3f(0.01, 0.012, 0.0), cut.vein * 0.55);
    if (!front) { albedo = mix(albedo, vec3f(dot(albedo, vec3f(0.3, 0.5, 0.2))), 0.3) * 1.35; }
  }
  else if (tile == -15.0) {
    // A mass of leaves. Single leaves are cells of a pattern laid on from three sides
    // (whichever faces the surface most), each leaf tilted its own way and shaded its
    // own green, with dark gaps between them where the light does not reach.
    let q = in.world * 15.0 + vec3f(vnoise(in.world.xz * 4.0), vnoise(in.world.zy * 4.0), vnoise(in.world.xy * 4.0)) * 1.5;
    var w = pow(abs(n), vec3f(4.0));
    w /= (w.x + w.y + w.z);
    // Cells stretched one way read as leaves rather than tiles.
    let cx = cellAt(q.zy * vec2f(1.0, 0.6) + 3.0); let cy = cellAt(q.xz * vec2f(0.6, 1.0)); let cz = cellAt(q.xy * vec2f(1.0, 0.6) + 7.0);
    let edge = cx.edge * w.x + cy.edge * w.y + cz.edge * w.z;
    let id = cx.id * w.x + cy.id * w.y + cz.id * w.z;
    let off = vec3f(0.0, cx.off.y, cx.off.x) * w.x + vec3f(cy.off.x, 0.0, cy.off.y) * w.y + vec3f(cz.off.x, cz.off.y, 0.0) * w.z;
    // The outline of a real crown is leaves with sky between them. Toward the edge of
    // the mass, and in patches over it, whole leaves are left out, so no smooth
    // outline shows.
    let rim = 1.0 - abs(dot(n, normalize(u.eye.xyz - in.world)));
    let sprig = vnoise(in.world.xz * 2.6 + in.world.y * 1.9) * 0.6 + vnoise(in.world.zy * 6.1 + in.world.x * 2.3) * 0.4;
    if (0.45 * id + 0.55 * sprig < 0.12 + 0.62 * smoothstep(0.3, 0.95, rim)) { discard; }
    // Twigs carry their leaves in tufts: each tuft leans its own way and shades the ones below.
    let tuft = vec3f(vnoise(in.world.yz * 3.4), vnoise(in.world.xz * 3.4 + 5.0), vnoise(in.world.xy * 3.4 + 9.0)) - 0.5;
    n = normalize(n + off * 1.1 + tuft * 1.5);
    albedo *= (0.55 + 0.8 * id) * mix(0.25, 1.0, smoothstep(0.02, 0.2, edge)) * (0.45 + 1.0 * sprig);
    albedo = mix(albedo, albedo * vec3f(1.25, 1.15, 0.6), step(0.85, fract(id * 7.7)) * 0.5);
  }
  else if (tile == -1.0) {
    // Bark: furrows that run up the trunk, plates between them, and the light catching their edges.
    let bu = in.uv * vec2f(11.0, 1.3);
    let wander = fbm(in.uv * vec2f(3.0, 0.9), 3) * 2.4;
    let ridge = abs(vnoise(bu + vec2f(wander, 0.0)) * 2.0 - 1.0);
    let ridgeNext = abs(vnoise(bu + vec2f(wander + 0.35, 0.0)) * 2.0 - 1.0);
    let plate = vnoise(in.uv * vec2f(5.0, 7.0) + 3.0);
    let fine = 1.0 - smoothstep(0.003, 0.03, max(fw.x, fw.y));
    let grain = vec2f(bu.x + wander, bu.y) * vec2f(5.5, 6.0);
    let cracks = abs(vnoise(grain) * 2.0 - 1.0);
    let fibre = vnoise(grain * vec2f(2.7, 2.0));
    albedo *= 1.0 + fine * (0.12 + 0.4 * (fibre - 0.5) - 0.46 * (1.0 - smoothstep(0.02, 0.24, cracks)));
    albedo *= (0.38 + 0.85 * smoothstep(0.05, 0.6, ridge)) * (0.8 + 0.4 * plate);
    let side = normalize(cross(n, vec3f(0.0, 1.0, 0.0)) + vec3f(0.0001, 0.0, 0.0));
    n = normalize(n + side * (ridgeNext - ridge) * 1.6);
    // Moss and lichen on the weather side.
    let green = smoothstep(0.55, 0.8, fbm(in.uv * vec2f(2.2, 1.1) + 11.0, 3)) * smoothstep(-0.2, 0.6, n.x * 0.6 + n.z * 0.8);
    albedo = mix(albedo, vec3f(0.07, 0.11, 0.035), green * 0.6);
  }
  else if (tile == -4.0) { albedo = mix(albedo, vec3f(0.05, 0.045, 0.04), smoothstep(0.62, 0.7, fbm(in.uv * vec2f(2.5, 26.0), 2))); }
  else if (tile == -5.0) { albedo *= 0.75 + 0.25 * sin(in.uv.y * 34.0) + 0.2 * (vnoise(in.uv * 30.0) - 0.5); }
  else if (tile == -6.0) { albedo *= 0.62 + 0.45 * abs(sin(in.uv.x * PI * 5.0)); }
  else if (tile == -7.0) {
    // Coral: polyps as fine pale dots, and grooves winding over brain coral.
    let dots = smoothstep(0.62, 0.8, vnoise(in.world.xz * 38.0 + in.world.y * 31.0));
    let grooves = abs(sin(fbm(in.world.xz * 5.0 + in.world.y * 4.0, 3) * 28.0));
    albedo *= (0.75 + 0.3 * grooves) * (1.0 + 0.5 * dots);
  }
  else if (tile == -3.0) {
    let grain = fbm(in.world.xz * 1.3 + in.world.y, 4);
    albedo *= 0.7 + 0.6 * grain;
    albedo = mix(albedo, vec3f(0.2, 0.24, 0.1), smoothstep(0.55, 0.7, fbm(in.world.xz * 0.6 + 9.0, 3)) * smoothstep(0.3, 0.9, n.y) * 0.6);
  }
  if (tile == -26.0) { albedo *= 0.82 + 0.36 * vnoise(vec2f(in.world.y * 90.0, (in.world.x + in.world.z) * 60.0)); }
  if (u.airX.w > 0.0 && !animal(in.misc.x) && tile != -26.0 && in.world.y > loadBilinear(waterTex, mapUv(in.world))) {
    // Snow settles on branches, stones and whatever leaves face up.
    let clump = vnoise(in.world.xz * 2.3 + in.world.y) * 0.5 + vnoise(in.world.xz * 11.0 + in.world.y * 7.0) * 0.5;
    let caught = select(smoothstep(0.25, 0.75, n.y), 0.35 + 0.65 * abs(n.y), leaf || blade);
    albedo = mix(albedo, vec3f(0.84, 0.87, 0.92), clamp(u.airX.w * 1.5 * caught - clump * 0.55, 0.0, 0.96));
  }
  let thin = tile == -2.0 || tile == -13.0 || tile == -14.0 || tile == -15.0 || blade;
  if (thin && !front) { n = -n; }
  let shade = select(in.misc.z, 1.0, tile == -9.0);
  let v = normalize(u.eye.xyz - in.world);
  let soft = leaf || thin;
  let facing = dot(n, u.sun.xyz);
  let ndl = select(max(facing, 0.0), clamp((facing + 0.45) / 1.45, 0.0, 1.0), soft);
  // Under water, plants skip the sun's shadow map: fine coral and waving blades only
  // speckle it, and light scattered in the water softens real shadows there anyway.
  let wet = loadBilinear(waterTex, mapUv(in.world)) - in.world.y > 0.3;
  // A bias of 0.004 spans nearly 12 metres in the sun's depth range.
  let foliage = blade || leaf || tile == -1.0 || tile == -4.0;
  let bias = select(select(0.0015, 0.004, soft), 0.00012, foliage);
  let vis = select(shadowAt(in.world + n * select(0.1, 0.35, soft), bias), 1.0, wet) * in.misc.y;
  var col = albedo * (u.sunCol.rgb * ndl * vis * mix(0.5, 1.0, shade) + in.sky * (0.35 + 0.65 * shade));
  if (tile == -25.0) {
    if (shade < 0.98) {
      let z = abs(in.uv.y);
      let band = z / sqrt(max(0.18, 1.0 - pow(abs(in.uv.x) / 0.033, 2.0)));
      let grain = vnoise(in.uv * 1700.0);
      let fine = 1.0 - smoothstep(0.00025, 0.0014, fw.y);
      let ribs = pow(abs(cos(830.0 * band)), 8.0);
      col *= (0.14 + 0.86 * smoothstep(0.0002, 0.0011, z)) * (1.0 + fine * (0.22 * (grain - 0.5) - 0.28 * ribs));
    }
    let halfDir = normalize(v + u.sun.xyz);
    col += 0.12 * u.sunCol.rgb * vis * ndl * pow(max(0.0, dot(n, halfDir)), 36.0);
    col += in.sky * 0.065 * pow(1.0 - max(0.0, dot(n, v)), 3.0);
  }
  // Sunlight coming through thin leaves from behind.
  if (leaf || blade) {
    // Diffuse light scattered within the crown, strongest in open foliage.
    let openness = 0.18 + 0.32 * shade;
    col += albedo * (in.sky + u.sunCol.rgb * 0.055) * openness * (1.0 - 0.45 * cut.vein);
  }
  if (soft) {
    // Light through a leaf from behind: the veins hold it back and show dark.
    let through = (pow(max(dot(-v, u.sun.xyz), 0.0), 3.0) * 0.6 + max(-facing, 0.0) * 0.25) * select(1.0, (1.0 - 0.55 * cut.vein) * select(1.0, 0.4, tile == -21.0), blade);
    col += albedo * vec3f(1.25, 1.3, 0.55) * u.sunCol.rgb * through * vis * shade;
  }
  col *= mix(1.0, 0.75, u.air.w);
  // Under water: the light reaching a plant has come down through the sea.
  let surface = loadBilinear(waterTex, mapUv(in.world));
  let deep = surface - in.world.y;
  if (surface > -900.0 && deep > 0.0) {
    let k = select(vec3f(0.9, 0.3, 0.22), SEA_K, u.sea.y > 0.5);
    col *= exp(-k * deep * mix(1.2, 1.0 / max(sunUnder().y, 0.3), 0.6)) * (1.0 + causticAt(in.world, deep) * 1.2);
  }
  col += albedo * localLight(in.world, n);
  if (tile == -9.0) { col += vec3f(1.0, 0.4, 0.1) * 0.8 * pow(max(1.0 - in.misc.z * 8.0, 0.0), 2.0); }
  return vec4f(col, 1.0);
}

// ---- Smoke and flames of a wildfire -----------------------------------------
// Soft squares that face the eye, laid over the scene from far to near. what.x is the age
// from 0 to 1, what.y a number of its own, what.z 0 for smoke and 1 for flame, what.w its strength.
struct FOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) what: vec4f, @location(2) lit: vec3f, @location(3) world: vec3f };
@vertex fn vsFire(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) what: vec4f) -> FOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let c = corners[i];
  var o: FOut;
  var world = at.xyz;
  if (what.z > 0.5) {
    // Flames stand up and lean with the wind.
    let up = c.y * 0.5 + 0.5;
    world += normalize(vec3f(u.right.x, 0.0, u.right.z)) * (c.x * 0.42 * at.w) + vec3f(0.0, (up * 1.15 - 0.15) * at.w, 0.0);
    world += vec3f(u.windDir.x, 0.0, u.windDir.y) * (up * up * at.w * (0.2 + 0.9 * u.weather.z));
  } else {
    let a = what.y * 6.28 + what.x * 0.8; let s = sin(a); let k = cos(a);
    let q = vec2f(c.x * k - c.y * s, c.x * s + c.y * k) * at.w;
    world += u.right.xyz * q.x + u.up.xyz * q.y;
  }
  o.world = world; o.pos = u.viewProj * vec4f(world, 1.0); o.uv = c; o.what = what;
  // Sunlight scatters forward through smoke, so it glows when the sun is behind it.
  let toSun = max(dot(normalize(at.xyz - u.eye.xyz), u.sun.xyz), 0.0);
  o.lit = u.sunCol.rgb * (0.12 + 0.35 * pow(toSun, 6.0)) * cloudShadow(at.xyz) * max(u.sun.y + 0.1, 0.0) * 1.4 + skyLight(vec3f(0.0, 1.0, 0.0)) * 0.55;
  return o;
}
@fragment fn fsFire(in: FOut) -> @location(0) vec4f {
  let t = u.eye.w; let own = in.what.y * 61.0; let near = smoothstep(0.6, 3.0, distance(in.world, u.eye.xyz));
  if (in.what.z > 0.5) {
    let v = in.uv.y * 0.5 + 0.5;
    // Heat pulls the noise upward; the edges tear and the tip breaks off.
    let rise = vec2f(in.uv.x * 1.5 + own, v * 1.9 - t * 1.9 - own);
    let warp = fbm(rise + vec2f(0.0, 7.0), 2) - 0.5;
    let n = fbm(rise * vec2f(1.6, 1.1) + warp, 4);
    let x = in.uv.x + warp * 1.3 * v;
    let body = 1.0 - abs(x) / max(0.75 * (1.0 - v * 0.75), 0.05);
    let f = clamp((body + (n - 0.62) * 2.1 * (0.35 + v)) * 1.3, 0.0, 1.0) * smoothstep(0.0, 0.2, v - 0.16 * in.uv.x * in.uv.x) * smoothstep(1.0, 0.75, v);
    let heat = f * (1.0 - 0.45 * v);
    let col = vec3f(1.0, 0.24, 0.03) * f * 1.5 + vec3f(1.0, 0.5, 0.12) * pow(heat, 2.5) * 3.2;
    return vec4f(col * in.what.w * near / pow(u.eyes.x, 0.6), f * 0.25 * near);
  }
  let r = length(in.uv);
  let swirl = fbm(in.uv * 1.6 + vec2f(own, own * 1.7) + vec2f(0.0, -t * 0.05), 4);
  let a = clamp((1.0 - r) * 1.7 + (swirl - 0.5) * 2.2 - 0.25, 0.0, 1.0) * smoothstep(1.0, 0.7, r) * in.what.w * near;
  // Fresh smoke is brown and lit from below; it greys and pales as it thins.
  let tone = mix(vec3f(0.2, 0.165, 0.14), vec3f(0.42, 0.41, 0.41), smoothstep(0.0, 0.5, in.what.x)) * (0.65 + 0.7 * swirl);
  let glow = vec3f(1.0, 0.27, 0.05) * 0.55 * pow(1.0 - in.what.x, 14.0) / pow(u.eyes.x, 0.6);
  return vec4f((tone * in.lit * 1.5 + glow) * a, a);
}
`;

// The last pass: air, clouds, lightning and rain over the finished scene, then the tone curve.
// Air in front of things: single scattering marched from the eye, shaded by the cloud
// shadow map and the sun's shadow map, which is what makes sun shafts.
export const POST = COMMON + STARS + SKY_READ + MAPS + CLOUDS + AURORA_WGSL + FULLSCREEN + /* wgsl */ `
@group(0) @binding(14) var hdrTex: texture_2d<f32>;
@group(0) @binding(15) var depthTex: texture_depth_2d;
@group(0) @binding(19) var veilTex: texture_2d<f32>;
struct Bolts { head: vec4f, pts: array<vec4f, 64> };
@group(0) @binding(18) var<uniform> bolts: Bolts;

fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn slab(h0: f32, h1: f32, scale: f32) -> f32 {
  let a = h0 / scale; let b = h1 / scale; let d = b - a;
  if (abs(d) < 0.001) { return exp(-a); }
  return (exp(-a) - exp(-b)) / d;
}
// Air between the eye and a point along the ray, for the two kinds of scattering.
const MIST = 3.2e-3;
const MIST_DEEP = 45.0;
fn airDepth(ro: vec3f, rd: vec3f, t: f32) -> vec3f {
  let h0 = max(ro.y, 0.0); let h1 = max(rayHeight(ro, rd, t), 0.0);
  let floor0 = u.cloud.w;
  return vec3f(slab(h0, h1, u.airR.w), slab(h0, h1, u.airM.w), slab(max(h0 - floor0, 0.0), max(h1 - floor0, 0.0), MIST_DEEP) * u.tint.w) * t;
}
fn airKeep(depth: vec3f) -> vec3f {
  return exp(-(u.airR.rgb * depth.x + u.airX.rgb * depth.y + vec3f(MIST * depth.z)));
}
fn shadowOne(world: vec3f) -> f32 {
  let sp = u.shadowVP * vec4f(world, 1.0);
  let uv = sp.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x <= 0.01 || uv.x >= 0.99 || uv.y <= 0.01 || uv.y >= 0.99 || sp.z >= 1.0) { return 1.0; }
  return textureSampleCompareLevel(shadowTex, shadowSmp, uv, sp.z - 0.002);
}
struct Air { lit: vec3f, full: vec3f, amb: vec3f };
fn marchAir(ro: vec3f, rd: vec3f, tEnd: f32, jitter: f32) -> Air {
  var o: Air;
  o.lit = vec3f(0.0); o.full = vec3f(0.0); o.amb = vec3f(0.0);
  if (u.air.x <= 0.0 || tEnd <= 0.0) { return o; }
  let n = i32(u.post.y);
  let mu = dot(rd, u.sun.xyz);
  let phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  let g = u.airG.rgb;
  let phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, vec3f(1.5)));
  for (var i = 0; i < n; i++) {
    let a = f32(i) / f32(n); let b = f32(i + 1) / f32(n);
    let ta = tEnd * a * a; let seg = tEnd * b * b - ta;
    let t = ta + seg * jitter;
    let p = ro + rd * t;
    let h = max(rayHeight(ro, rd, t), 0.0);
    let keep = airKeep(airDepth(ro, rd, t));
    let sR = u.airR.rgb * exp(-h / u.airR.w);
    let sM = u.airM.rgb * exp(-h / u.airM.w) + vec3f(1.0) * MIST * u.tint.w * exp(-max(h - u.cloud.w, 0.0) / MIST_DEEP);
    var vis = mix(cloudShadow(vec3f(p.x, h, p.z)), 1.0, smoothstep(u.cloud.x, u.cloud.x + u.cloud.y * 0.6, h));
    if (t < 700.0) { vis *= shadowOne(p); }
    let s = keep * (sR * phaseR + sM * phaseM) * seg;
    o.full += s; o.lit += s * vis;
    o.amb += keep * (sR + sM) * seg;
  }
  let sunE = u.sunCol.rgb * PI;
  o.lit *= sunE; o.full *= sunE;
  return o;
}
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.3, 0.5, 0.2)); }

// Distance from a point to a stretch of line, on the screen.
fn nearLine(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a; let k = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
  return length(p - a - ab * k);
}
fn rainStreaks(uv: vec2f) -> f32 {
  var sum = 0.0;
  let rain = u.weather.y;
  let side = dot(u.right.xyz, vec3f(u.windDir.x, 0.0, u.windDir.y)) * u.weather.z * 0.5;
  for (var k = 0; k < 3; k++) {
    let scale = 26.0 * f32(k + 1);
    let x = (uv.x * u.up.w + uv.y * side) * scale;
    let r = hash2(vec2f(floor(x), f32(k) * 7.0));
    let y = fract(uv.y * (0.55 + 0.3 * r) * (1.0 + 0.5 * f32(k)) + u.eye.w * (2.2 + r * 1.6) * (1.0 - 0.2 * f32(k)) + r * 13.0);
    let line = smoothstep(0.16, 0.0, abs(fract(x) - 0.5)) * smoothstep(0.0, 0.03, y) * smoothstep(0.2, 0.05, y);
    sum += line * step(r, rain * 0.9) / f32(k + 1);
  }
  return sum;
}

// Falling snow: soft flakes in shells round the eye, drifting with the wind.
fn snowFlakes(ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  var s = 0.0;
  let much = u.weather.y * u.airG.w;
  let drift = vec3f(-u.airflow.x * 0.35, u.eye.w * 1.1, -u.airflow.y * 0.35);
  for (var i = 0; i < 14; i++) {
    let t = 0.9 * pow(1.32, f32(i));
    if (t > tMax) { break; }
    let cell = 0.32 + t * 0.09;
    let q = ro + rd * t + drift + vec3f(sin(u.eye.w * 0.7 + f32(i)), 0.0, cos(u.eye.w * 0.6 + f32(i) * 2.0)) * 0.12;
    let c = floor(q / cell);
    let h = hash3v(c + f32(i) * 17.0);
    if (h.y > 0.25 + 0.7 * much) { continue; }
    let to = (c + 0.2 + 0.6 * h) * cell - q;
    let off = length(to - rd * dot(to, rd));
    let size = 0.004 + 0.004 * h.x + t * 0.0009;
    s += smoothstep(size, size * 0.2, off) * exp(-t * 0.05);
  }
  return s;
}
fn hash3v(c: vec3f) -> vec3f {
  let q = vec3f(dot(c, vec3f(127.1, 311.7, 74.7)), dot(c, vec3f(269.5, 183.3, 246.1)), dot(c, vec3f(113.5, 271.9, 124.6)));
  return fract(sin(q) * 43758.5453);
}
fn marineSnow(ro: vec3f, rd: vec3f, tMax: f32) -> f32 {
  var s = 0.0;
  let cell = 0.8;
  // Flakes ride the current and the swell, and sink slowly.
  let drift = vec3f(-u.travel.x, u.eye.w * 0.04, -u.travel.y) - swellAt(ro.xz, u.sea.x, max(u.sea.x - ro.y, 0.0));
  for (var i = 0; i < 16; i++) {
    let t = 0.5 + f32(i) * 0.55;
    if (t > tMax) { break; }
    let q = ro + rd * t + drift;
    let c = floor(q / cell);
    let h = hash3v(c);
    let flake = (c + 0.15 + 0.7 * h) * cell;
    let to = flake - q;
    let off = length(to - rd * dot(to, rd));
    let size = 0.006 + 0.004 * h.x;
    s += smoothstep(size, size * 0.3, off) * step(0.35, h.y) * exp(-t * 0.12);
  }
  return s;
}
// Meteors: thin streaks along great circles, brightest at the head.
fn meteors(rd: vec3f) -> vec3f {
  var c = vec3f(0.0);
  for (var i = 0; i < i32(u.meteors[0].x); i++) {
    let a = u.meteors[1 + i * 2]; let b = u.meteors[2 + i * 2];
    let along = b.xyz - a.xyz;
    let s = clamp(dot(rd - a.xyz, along) / max(dot(along, along), 1e-8), 0.0, 1.0);
    let off = length(rd - normalize(a.xyz + along * s));
    let pixel = u.meteors[0].y;
    let width = max(0.0007 * (0.25 + 0.75 * s), pixel * 0.8);
    let line = exp(-off * off / (width * width)) * s * s;
    let head = exp(-dot(rd - b.xyz, rd - b.xyz) / (width * width * 5.0)) * 1.5 + 0.0000012 / (dot(rd - b.xyz, rd - b.xyz) + 0.00001);
    c += mix(vec3f(1.0, 0.86, 0.68), vec3f(0.62, 1.0, 0.86), b.w * (0.35 + 0.65 * (1.0 - s))) * (line + head) * a.w * (0.0007 / width);
  }
  return c * 3.0;
}
// The night sky: the same stars the system view shows, meteors, and the moon.
fn nightSky(rd: vec3f) -> vec3f {
  let dark = smoothstep(0.02, -0.16, u.sun.y);
  if (dark <= 0.0 || rd.y < -0.02) { return vec3f(0.0); }
  // The stars turn about the pole once a day.
  let lat = u.meteors[0].w; let turn = u.meteors[0].z;
  let pole = vec3f(0.0, sin(lat), -cos(lat));
  let sd = rd * cos(turn) + cross(pole, rd) * sin(turn) + pole * dot(pole, rd) * (1.0 - cos(turn));
  // Air dims stars toward the horizon, and the low ones redden.
  var col = skyColour(sd) * 1.6 * exp(-(u.airR.rgb * u.airR.w + u.airX.rgb * u.airM.w) / max(rd.y + 0.03, 0.03));
  let horizon = smoothstep(-0.02, 0.15, rd.y);
  // Sky lit by the moon: a faint blue that brightens toward the horizon.
  col += vec3f(0.035, 0.05, 0.1) * u.moon.w * (1.3 - 0.8 * max(rd.y, 0.0)) / max(horizon, 0.3);
  let moon = smoothstep(0.99985, 0.9999, dot(rd, u.moon.xyz)) * 40.0 + pow(max(dot(rd, u.moon.xyz), 0.0), 600.0) * 0.6;
  col += meteors(rd);
  if (u.glow.w > 0.0) {
    let ring = Aurora(u.glow.rgb, u.glowHigh.rgb, u.ring.xyz, u.ring.w, u.glow.w, 1.0, u.eye.w * 6.0);
    col += auroraAlong(shapeTex, smp, ring, vec3f(0.0, 1.0 + u.eye.y / u.air.z, 0.0), rd, u.sun.xyz, -1.0, 0.5, 1.0) * 0.55;
  }
  return (col * horizon * (0.25 + 0.75 * (1.0 - u.windDir.w)) * dark) + vec3f(0.75, 0.8, 0.9) * moon * min(u.moon.w * 8.0, 1.0) * (1.0 - u.windDir.w);
}
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let px = vec2i(in.pos.xy);
  let d = textureLoad(depthTex, px, 0);
  let ro = u.eye.xyz;
  let rd = normalize(u.fwd.xyz + u.right.xyz * (in.uv.x * u.right.w * u.up.w) + u.up.xyz * (in.uv.y * u.right.w));
  var isSky = d >= 1.0;
  let near = u.post.z; let far = u.post.w;
  var tScene = 1e9;
  var hdr = textureLoad(hdrTex, px, 0).rgb;
  if (!isSky) { tScene = (near * far / (near - far)) / (d + far / (near - far)) / max(dot(rd, u.fwd.xyz), 0.05); }
  else if (ro.y > u.land.w) {
    // Beyond the patch the country carries on as plain ground, out to the horizon.
    let tg = reachHeight(ro, rd, u.land.w).x;
    if (tg > 0.0) {
      let p = ro + rd * tg;
      let tone = 0.75 + 0.5 * fbm(p.xz * 0.0011, 4) * (0.6 + 0.8 * fbm(p.xz * 0.00017 + 31.0, 3));
      let up = vec3f(0.0, 1.0, 0.0);
      hdr = u.land.rgb * tone * (u.sunCol.rgb * max(u.sun.y, 0.0) * cloudShadow(vec3f(p.x, u.cloud.w, p.z)) + skyLight(up));
      tScene = tg; isSky = false;
    }
  }
  let jit = ign(in.pos.xy);
  let mu = dot(rd, u.sun.xyz);
  let sky = skyLookup(rd);
  let skyTop = skyLookup(vec3f(0.0, 1.0, 0.0));

  // ---- Under water ----
  // The sea takes the place of the air: light fades with distance, red first, and
  // the water itself glows with sunlight scattered from above. Looking up, the sky
  // shows only through a bright circle overhead (Snell's window, 48.6 degrees from
  // straight up); outside it the surface mirrors the dim water below.
  if (u.sea.y > 0.5) {
    let depthEye = max(u.sea.x - ro.y, 0.0);
    var t = tScene;
    var back = hdr;
    // The deepest a trough can reach: half the sum of the trains' heights.
    let wavesDown = u.swell.x * 0.8 + 0.1;
    if (isSky || (rd.y > 0.0 && ro.y + rd.y * tScene >= u.sea.x - wavesDown)) {
      // The surface from below, waves and all. Light from the sky gets through only
      // where the ray meets it less than 48.6 degrees off its normal (Snell's window);
      // elsewhere the surface mirrors the dark water underneath.
      t = select(min(tScene, (u.sea.x - ro.y) / max(rd.y, 0.02)), (u.sea.x - ro.y) / max(rd.y, 0.02), isSky);
      t = select(t, 400.0, rd.y <= 0.0);
      let sp = ro + rd * t;
      let wn = waveNormal(sp.xz, u.sea.x, 1e4, max(0.25, t * 0.004)).xyz;
      let ripple = caustic(sp.xz - u.travel.xy, u.eye.w * 1.5);
      let nn = normalize(wn + vec3f(ripple - 0.3, 0.0, ripple - 0.3) * 0.05);
      let cosI = dot(rd, nn);
      let inWindow = smoothstep(0.64, 0.68, cosI);
      var bent = refract(rd, -nn, 1.333);
      if (dot(bent, bent) < 0.01) { bent = vec3f(rd.x, 0.05, rd.z); }
      bent = normalize(vec3f(bent.x, max(bent.y, 0.02), bent.z));
      // Outside the window the surface mirrors the water below it: the glow of the
      // sea looking down, dimmer than looking across.
      let lightHere = u.sunCol.rgb * max(u.sun.y, 0.0) * exp(-SEA_K * depthEye / max(sunUnder().y, 0.3)) + skyTop * 0.4;
      let mirror = vec3f(0.05, 0.3, 0.38) * lightHere * 0.35;
      back = mix(mirror, skyLookup(bent) * (0.85 + 0.5 * ripple), inWindow);
      back += u.sunCol.rgb * smoothstep(0.985, 0.998, dot(bent, u.sun.xyz)) * 30.0 * inWindow;
    }
    let keep = exp(-SEA_K * t);
    let sunW = sunUnder();
    let sunTop = u.sunCol.rgb * max(u.sun.y, 0.0);
    let skyTopLight = skyTop * 0.4 + moonLight(vec3f(0.0, 1.0, 0.0)) * 3.0;
    let down = sunTop * exp(-SEA_K * depthEye / max(sunW.y, 0.3)) + skyTopLight * exp(-SEA_K * depthEye * 1.2);
    // Light scattered toward the eye by the water itself. Light from the sky as a
    // whole is summed in closed form along the ray: it is brighter looking up, where
    // the water is nearer the surface, and fades to black looking down into the deep.
    let SCATTER = SEA_K * vec3f(0.05, 0.3, 0.38);
    let farReach = min(t, 400.0);
    let cslope = SEA_K * (1.0 - 1.2 * rd.y);
    var ambSum = vec3f(0.0);
    for (var c = 0; c < 3; c++) {
      let kc = cslope[c];
      ambSum[c] = select((1.0 - exp(-kc * farReach)) / kc, farReach, abs(kc) < 1e-4);
    }
    var glow = SCATTER * skyTopLight * exp(-SEA_K * depthEye * 1.2) * ambSum * 0.9;
    // Sunlight scattered along the ray, marched so that it can be shadowed by kelp,
    // reef and rock and broken into shafts where the waves focus it. Water scatters
    // mostly forward, so shafts are brightest looking toward the sun.
    let mus = dot(rd, sunW);
    let phase = 0.6 + 2.6 * pow(max(mus, 0.0), 6.0) + 0.3 * mus * mus;
    let steps = 32;
    let span = min(farReach, 90.0);
    var sunSum = vec3f(0.0);
    for (var i = 0; i < steps; i++) {
      // Steps closer together near the eye, where shadows and shafts are sharpest.
      let a = f32(i) / f32(steps); let b = f32(i + 1) / f32(steps);
      let ds = span * (b * b - a * a);
      let s = span * a * a + ds * jit;
      let p = ro + rd * s;
      let d = max(u.sea.x - p.y, 0.0);
      // Shafts: broad bands of light where the waves overhead focus it, fading with depth.
      let at = p.xz + sunW.xz / max(sunW.y, 0.3) * d - u.travel.xy;
      let f = vnoise(at * 0.16 + vec2f(u.eye.w * 0.05, 0.0)) * 0.6 + vnoise(at * 0.37 - vec2f(0.0, u.eye.w * 0.08) + 4.0) * 0.4;
      let shaft = mix(1.0, 0.25 + 2.2 * f * f, exp(-d / 30.0) * 0.9);
      let vis = shadowAt(p, 0.003);
      sunSum += exp(-SEA_K * (s + d / max(sunW.y, 0.3))) * (vis * shaft * ds);
    }
    // Beyond the marched stretch, the rest of the ray in closed form, unshadowed.
    let restK = SEA_K * (1.0 - rd.y / max(sunW.y, 0.3));
    for (var c = 0; c < 3; c++) {
      let kc = restK[c];
      let atEye = exp(-SEA_K[c] * depthEye / max(sunW.y, 0.3));
      let tail = select((exp(-kc * span) - exp(-kc * farReach)) / kc, farReach - span, abs(kc) < 1e-4);
      sunSum[c] += atEye * max(tail, 0.0);
    }
    glow += SCATTER * sunTop * phase * sunSum;
    var col = back * keep + glow;
    // Water lit by the lamp and by glowing things: a beam ahead, and halos round each light.
    let reach = min(t, 60.0);
    if (u.lamp.x > 0.0) {
      let beam = smoothstep(0.8, 0.97, dot(rd, u.fwd.xyz));
      col += vec3f(0.5, 0.75, 0.8) * u.lamp.x * (0.0008 + 0.004 * beam) * (1.0 - exp(-reach * 0.08));
    }
    for (var i = 0; i < i32(u.lamp.y); i++) {
      let a = u.lights[i * 2]; let c = u.lights[i * 2 + 1];
      let along = clamp(dot(a.xyz - ro, rd), 0.0, t);
      let miss = length(ro + rd * along - a.xyz);
      let far = length(a.xyz - ro);
      col += c.rgb * (0.06 * a.w / (miss * miss + a.w * 0.5)) * exp(-SEA_K * far) * select(1.0, 0.0, along <= 0.0 && dot(a.xyz - ro, rd) < 0.0);
    }
    // Marine snow: flakes of drifting matter, seen where light falls on them.
    let lightHere = u.lamp.x * 0.08 + lum(down) * 0.1 + u.lamp.y * 0.03;
    col += vec3f(0.8, 0.85, 0.8) * marineSnow(ro, rd, t) * lightHere;
    // White balance, as a diver's camera sets it: undo the colour lost over a few metres
    // of water, so reds and yellows close by read as they would in air.
    let wb = exp(SEA_K * clamp(depthEye * 0.4 + 4.0, 4.0, 8.0));
    col *= wb * (lum(vec3f(1.0)) / lum(wb));
    return vec4f(tonemap(col) + vec3f((jit - 0.5) / 255.0), 1.0);
  }
  let ambient = mix(skyTop, underCloud(), u.windDir.w);

  // ---- Air ----
  let air = marchAir(ro, rd, select(tScene, 30000.0, isSky), jit);
  let shade = (lum(air.lit) + 1e-5) / (lum(air.full) + 1e-5);
  var col: vec3f;
  if (isSky) {
    col = max(sky - (air.full - air.lit), sky * 0.22);
    col += nightSky(rd) / u.eyes.x * (1.0 - u.weather.x * 0.9);
    // The sun's disc.
    if (u.air.x > 0.0) { col += u.sunCol.rgb * smoothstep(0.99996, 0.99999, mu) * 900.0; }
    else { col += vec3f(6.4) * smoothstep(0.99996, 0.99999, mu) * 900.0; }
  } else {
    col = hdr * airKeep(airDepth(ro, rd, tScene)) + air.lit + air.amb * ambient * 0.5;
  }
  // Rain between here and there greys things out.
  let rainK = u.weather.y * mix(2.2e-4, 1.1e-3, u.airG.w);
  if (rainK > 0.0 && !isSky) {
    let k = exp(-rainK * tScene);
    col = col * k + ambient * (1.0 - k);
  }

  // ---- Clouds ----
  if (u.weather.x > 0.001) {
    let span = cloudSpan(ro, rd);
    if (span.x >= 0.0 && span.x < min(tScene, 260000.0)) {
      let end = min(min(span.y, tScene), span.x + 60000.0);
      let steps = i32(u.post.x);
      let sig = cloudThickness();
      let sunE = u.sunCol.rgb;
      let ahead = min(4.0 * PI * phaseHG(mu, 0.82), 14.0) * 0.22 + 4.0 * PI * phaseHG(mu, -0.2) * 0.1;
      var keep = 1.0; var lit = vec3f(0.0); var reach = 0.0; var weight = 0.0;
      var t = span.x;
      t += max(u.cloud.y / 48.0, t * 0.009) * jit;
      for (var i = 0; i < steps; i++) {
        if (t >= end || keep < 0.02) { break; }
        let seg = max(u.cloud.y / 48.0, t * 0.009);
        let p = ro + rd * t;
        let h = rayHeight(ro, rd, t);
        let dn = cloudField(p, h, t < 45000.0);
        if (dn > 0.002) {
          let hf = clamp((h - u.cloud.x) / u.cloud.y, 0.0, 1.0);
          // How much cloud lies between this spot and the sun.
          var tau = 0.0; var gone = 0.0; var len = 70.0;
          for (var j = 0; j < 5; j++) {
            let at = gone + len * 0.5;
            tau += cloudField(p + u.sun.xyz * at, h + u.sun.y * at, j < 2) * len;
            gone += len; len *= 1.9;
          }
          tau *= sig;
          // Light that has bounced many times inside the cloud dies off far more slowly than direct light.
          let sun = sunE * (ahead * exp(-tau) + 0.44 * exp(-tau * 0.35) + 0.13 * exp(-tau * 0.08)) * mix(0.5, 1.0, 1.0 - exp(-dn * 5.0));
          let fromSky = skyTop * mix(0.2, 0.8, hf) * (1.0 - 0.5 * dn) * mix(1.0, 0.45, u.cloud.z);
          let fromGround = sunE * 0.05 * (1.0 - hf) * (1.0 - u.windDir.w);
          var glow = vec3f(0.0);
          if (u.bolt.w > 0.001) {
            let away = p - u.bolt.xyz;
            glow = vec3f(0.72, 0.8, 1.0) * (u.bolt.w * 1.6e7 / (dot(away, away) + 1.2e6));
          }
          let a = 1.0 - exp(-dn * sig * seg);
          lit += (sun + fromSky + fromGround + glow) * (keep * a);
          reach += t * keep * a; weight += keep * a;
          keep *= 1.0 - a;
          t += seg;
        } else {
          t += seg * 1.6;
        }
      }
      if (weight > 0.0005) {
        let tc = reach / weight;
        let through = airKeep(airDepth(ro, rd, min(tc, 400000.0)));
        let wetAir = exp(-rainK * min(tc, 30000.0));
        let front = sky * mix(0.3, 1.0, clamp(shade, 0.0, 1.0));
        col = col * keep + lit * through * wetAir + (front * (1.0 - through) * wetAir + ambient * (1.0 - wetAir)) * (1.0 - keep);
      }
    }
  }

  // ---- Smoke and flames ----
  let veil = textureLoad(veilTex, px, 0);
  col = col * (1.0 - veil.a) + veil.rgb;

  // ---- Lightning ----
  let count = i32(bolts.head.x);
  if (count > 0 && bolts.head.y > 0.001) {
    let here = vec2f(in.uv.x * u.up.w, in.uv.y);
    var glow = 0.0;
    for (var i = 0; i < count; i++) {
      let a = u.viewProj * vec4f(bolts.pts[i * 2].xyz, 1.0);
      let b = u.viewProj * vec4f(bolts.pts[i * 2 + 1].xyz, 1.0);
      if (a.w < 0.5 || b.w < 0.5) { continue; }
      if (min(a.w, b.w) > tScene) { continue; }
      let dist = nearLine(here, a.xy / a.w * vec2f(u.up.w, 1.0), b.xy / b.w * vec2f(u.up.w, 1.0));
      let wide = max(0.0011, 0.7 / (u.right.w * (a.w + b.w) * 0.5)) * bolts.pts[i * 2].w;
      glow = max(glow, wide * wide / (dist * dist + wide * wide) * 40.0 + 0.5 * wide / (dist + wide * 3.0));
    }
    col += vec3f(0.75, 0.83, 1.0) * glow * bolts.head.y * 6.0;
  }

  // ---- Glow round small lights in the air: fireflies and the like ----
  for (var i = 0; i < i32(u.lamp.y); i++) {
    let a = u.lights[i * 2]; let c = u.lights[i * 2 + 1];
    if (a.w > 50.0) { continue; }
    let to = a.xyz - ro;
    let along = dot(to, rd);
    if (along <= 0.0 || along > tScene + 0.5) { continue; }
    let miss = length(to - rd * along) / max(along, 0.5);
    col += c.rgb * 0.00002 / (miss * miss + 0.00001);
  }

  // ---- Rain ----
  if (u.weather.y > 0.01) { col += (ambient * 0.35 + vec3f(0.02)) * rainStreaks(in.uv) * 0.5 * (1.0 - u.airG.w); }
  if (u.weather.y * u.airG.w > 0.01) { col = mix(col, (ambient * 0.9 + u.sunCol.rgb * 0.1) * 1.15, min(snowFlakes(ro, rd, tScene), 1.0) * 0.85); }

  let out = tonemap(col) + vec3f((jit - 0.5) / 255.0);
  return vec4f(out, 1.0);
}
`;

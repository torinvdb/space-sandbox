import { BARK_MEAN, SURFACES, TILE_M } from './materials.js';
import { CRAG_WGSL } from './crag.js';
import { CELL, SIDE } from './sim/bend.js';
import { LIP } from './sim/shore.js';
import { MAX_BEETLES } from './beetle.js';
import { HIDE_WGSL } from './hide-shaders.js';
import { LEAF_FADE, TREE_FADE } from './flora.js';
import { STARS } from './system-shaders.js';
import { AIR_WGSL } from './air-gpu.js';
import { AURORA_WGSL } from './aurora-gpu.js';
import { FIRE_READ, SMOKE_READ } from './wildfire.js';

// Shaders for the ground-level view: sky, terrain, water, plants and rain.
//
// Sky: the gases and dust of the world, with light that scatters many times, from
// the tables of sim/air.js (Hillaire 2020). It is drawn once into a small sky
// picture whenever the sun or the haze changes. Everything else reads
// that picture for the sky behind it, for haze, for light from the sky and for
// reflections, so all of them agree.
// Water: Fresnel reflection after Schlick (1994), colour lost with depth after
// the Beer-Lambert law. Written from the papers; see REFERENCES.md.

export const UNIFORM_FLOATS = 328;
export const MAX_METEORS = 7;
export const MAX_LIGHTS = 8;
export const SHADOW_EXTENT = 24000;

export const COMMON = /* wgsl */ `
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
  land: vec4f,     // colour of plain ground past the end of the land that is drawn, and its height
  sea: vec4f,      // water surface over the eye (below -900 for none), 1 when the eye is under it, seabed kind, near plane of the far country (0 when there is none)
  lamp: vec4f,     // strength of the lamp the eye carries, number of lights below
  moon: vec4f,     // direction to the moon, how much it lights the night
  lights: array<vec4f, 16>, // pairs: position and reach in metres, colour times strength
  airflow: vec4f,  // how far the air has moved (x, z) in metres, wind speed in m/s, gustiness 0 to 1
  swell: vec4f,    // sea wave height (significant, m), length of the longest waves (m), their phase, how far out the finer models are used (1 is normal)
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
  fire: vec4f,     // wildfire: hours since it began, 1 when there is one, seconds a spot flames, nodes along an edge
  front: vec4f,    // squares along an edge, how flames lean (x, z), 1 while anything flames
  smoke: vec4f,    // smoke volume: centre x and z, width, height
  smokeY: vec4f,   // lowest and highest ground under it, 1 while there is smoke, 0
  sun2: vec4f,     // direction to a second sun, its angular radius (0 for none)
  sun2Col: vec4f,  // colour and brightness of its disc
  bank: vec4f,     // low cloud in the valleys: its foot, its depth in metres, how much of it, 0
  high: vec4f,     // ice cloud far up: height in metres, how much of it; level the haze lies on, 0
  shore: vec4f,    // the swell as sim/shore.js maps it: phase of both trains, height offshore, length in deep water (0 without a map)
  sheet: vec4f,    // the sea mesh in front of the eye: middle and half its spread in radians, nearest and farthest ring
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
fn waveShift(xz: vec2f, level: f32, depth: f32, smallest: f32, first: i32) -> vec3f {
  var o = vec3f(0.0);
  for (var i = first; i < WAVES; i++) {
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
fn waveNormal(xz: vec2f, level: f32, depth: f32, smallest: f32, first: i32) -> vec4f {
  var n = vec3f(0.0, 1.0, 0.0);
  var bunch = 1.0;
  for (var i = first; i < WAVES; i++) {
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
// Chromatic-dispersed sunlight caustics under shallow water: subtle prism dispersion across RGB channels.
fn causticRGB(world: vec3f, depth: f32) -> vec3f {
  let r = sunUnder();
  let at = world.xz + r.xz / max(r.y, 0.3) * depth - u.travel.xy;
  let rough = clamp(u.swell.x * 0.6 + u.weather.z * 0.5, 0.3, 1.5);
  let scale = 0.72 + 0.24 * rough;
  let t = u.eye.w * (0.9 + 0.48 * rough);
  let disp = 0.045 * clamp(depth / 4.0, 0.15, 1.0);
  let cr = caustic((at + vec2f(disp, -disp * 0.6)) * scale, t);
  let cg = caustic(at * scale, t);
  let cb = caustic((at - vec2f(disp, -disp * 0.6)) * scale, t);
  let blur = smoothstep(3.5, 22.0, depth);
  let raw = mix(vec3f(cr, cg, cb) * 2.4, vec3f(0.25), blur);
  return raw * smoothstep(0.05, 0.55, depth) * exp(-depth * 0.038);
}
fn causticAt(world: vec3f, depth: f32) -> f32 {
  let c = causticRGB(world, depth);
  return (c.r + c.g + c.b) / 3.0;
}
// Light lost per metre of clear sea water: red goes first, blue last.
const SEA_K = vec3f(0.14, 0.045, 0.03);
// Clear water over a sandy shore, seen from the air.
// The colour light takes on as the water scatters it: clear blue over a reef, green with plankton where kelp grows.
fn seaTint() -> vec3f { return select(select(vec3f(0.03, 0.21, 0.35), vec3f(0.05, 0.29, 0.25), u.sea.z == 4.0), vec3f(0.018, 0.155, 0.33), u.sea.z == 3.0); }
const COAST_K = vec3f(0.24, 0.07, 0.052);
// Light lost on the way from a point under the sea up to an eye in the air. The surface bends the ray, so it is never longer than 1.5 times the depth.
fn wayUp(world: vec3f, deep: f32, k: vec3f) -> vec3f {
  if (u.sea.y > 0.5) { return vec3f(1.0); }
  let v = normalize(u.eye.xyz - world);
  return exp(-k * deep / sqrt(1.0 - (1.0 - v.y * v.y) / 1.777));
}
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
fn cloudSpan(ro: vec3f, rd: vec3f) -> vec2f { return layerSpan(ro, rd, u.cloud.x, u.cloud.x + u.cloud.y); }
fn layerSpan(ro: vec3f, rd: vec3f, base: f32, top: f32) -> vec2f {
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
// Low cloud that fills valleys and leaves the peaks standing out of it. Its top is heaped by the
// same noise as the clouds above, and it drifts with a quarter of their speed.
fn bankField(p: vec3f, h: f32, fine: bool) -> f32 {
  let hf = (h - u.bank.x) / u.bank.y;
  if (hf <= 0.0 || hf >= 1.0) { return 0.0; }
  let q = p - vec3f(u.aloft.x, 0.0, u.aloft.y) * 0.25;
  let wide = textureSampleLevel(shapeTex, smp, vec3f(q.x / 7400.0, 0.21, q.z / 7400.0), 0.0);
  let lump = textureSampleLevel(shapeTex, smp, q / vec3f(2600.0, 1500.0, 2600.0) + vec3f(0.13, 0.4, 0.29), 0.0);
  let top = clamp(0.35 + 0.9 * (wide.r - 0.45) + 0.45 * (lump.g - 0.5), 0.12, 0.98);
  let profile = 1.0 - smoothstep(top * 0.55, top, hf);
  var d = profile * (0.75 + 0.6 * lump.r) - (1.0 - u.bank.z) * 1.15;
  if (d <= 0.0) { return 0.0; }
  if (fine) {
    let a = textureSampleLevel(detailTex, smp, q / 520.0 + vec3f(0.0, u.eye.w * 0.003, 0.0), 0.0).r;
    let b = textureSampleLevel(detailTex, smp, q / 170.0 + vec3f(0.31, 0.0, 0.77), 0.0).r;
    d -= ((1.0 - a) * 0.42 + (1.0 - b) * 0.2) * (1.0 - 0.6 * clamp(d, 0.0, 1.0));
  } else { d -= 0.18; }
  return clamp(d * 2.2, 0.0, 1.0);
}
const BANK_THICK = 0.016;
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

export const SKY_READ = /* wgsl */ `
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

export const MAPS = /* wgsl */ `
// Rills: small channels that run straight down a slope, wider than a cell can hold. Each square of
// a grid carries stripes along the fall of the land, and neighbours are blended by phase, so channels
// join, split and end (in the manner of phasor noise, Tricard and others 2019).
// Returns the height from 0 to 1 and how it changes across the slope, for channels size metres apart.
fn rillAt(p: vec2f, fall: vec2f, size: f32) -> vec2f {
  let across = vec2f(-fall.y, fall.x); let q = p / (size * 1.6); let i = floor(q); let f = fract(q); var wave = vec2f(0.0); var sum = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let g = vec2f(f32(x), f32(y)); let o = hash22(i + g + size * 13.0); let d = f - g - o; let w = exp(-dot(d, d) * 2.6);
    let a = 6.2831853 * (dot(d, across) * 1.6 + o.x); wave += vec2f(cos(a), sin(a)) * w; sum += w;
  } }
  // Sharp channels between round ribs.
  let c = wave.x / max(length(wave), 1e-4); let deep = clamp(length(wave) / sum * 2.2, 0.0, 1.0); let up = 0.5 + 0.5 * c; let h = sqrt(up);
  return vec2f(mix(0.7, h, deep), -deep * wave.y / max(length(wave), 1e-4) * 0.25 / max(h, 0.18));
}
@group(0) @binding(2) var shadowSmp: sampler_comparison;
@group(0) @binding(3) var heightTex: texture_2d<f32>;
@group(0) @binding(4) var waterTex: texture_2d<f32>;
@group(0) @binding(5) var normalTex: texture_2d<f32>;
@group(0) @binding(6) var splats: texture_2d_array<f32>;
// How far above the ground the shadow of the hills reaches (country.js).
@group(0) @binding(7) var hillTex: texture_2d<f32>;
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
  // Low cloud dims what lies under it, more the deeper it is.
  let under = max(u.bank.x + u.bank.y * 0.5 - world.y, 0.0);
  let bank = mix(1.0, max(exp(-under * 0.004 / max(u.sun.y, 0.2)), 0.12), smoothstep(0.2, 0.8, u.bank.z));
  return bank * mix(textureSampleLevel(cloudShadowTex, smp, clamp(uv, vec2f(0.002), vec2f(0.998)), 0.0).r, 1.0 - 0.6 * u.weather.x, edge);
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
// Light from the sky once the crowns overhead have had their share: warm dappled green foliage bounce prevents muddy shadows under closed canopies.
// climb: how far above the ground.
fn underCrowns(sky: vec3f, xz: vec2f, climb: f32) -> vec3f {
  let closed = clamp((1.0 - textureSampleLevel(miscTex, smp, mapUv(vec3f(xz.x, 0.0, xz.y)), 0.0).a) * 1.6, 0.0, 1.0) * (1.0 - smoothstep(3.0, 12.0, climb)) * (1.0 - 0.35 * u.eyes.w);
  let green = mix(vec3f(0.74, 0.88, 0.48), vec3f(0.92, 0.72, 0.42), clamp(u.eyes.w, 0.0, 1.0));
  let dapple = 0.88 + 0.24 * vnoise(xz * 0.45);
  return mix(sky, (dot(sky, vec3f(0.3, 0.45, 0.25)) * green * 1.32 + u.sunCol.rgb * max(u.sun.y, 0.0) * green * 0.065) * dapple, closed * 0.8);
}
// Standing grass seen from afar.
fn sward(moist: f32, clumps: f32) -> vec3f {
  return mix(vec3f(0.33, 0.265, 0.105), vec3f(0.10, 0.165, 0.045), smoothstep(0.2, 0.62, moist)) * (0.55 + 0.9 * clumps);
}
// How high the ground, or the shadow lying over it, reaches at a place on the map. Only points that are in
// the shade know how high it goes, so only they are asked.
fn darkTo(uv: vec2f) -> f32 {
  let f = clamp(uv * u.region.y - 0.5, vec2f(0.0), vec2f(u.region.y - 1.001)); let i = vec2i(floor(f)); let w = fract(f);
  var ground = 0.0; var top = 0.0; var parts = 0.0;
  for (var k = 0; k < 4; k++) {
    let c = vec2i(k & 1, k >> 1u); let part = mix(1.0 - w.x, w.x, f32(c.x)) * mix(1.0 - w.y, w.y, f32(c.y));
    let h = textureLoad(heightTex, i + c, 0).r; let m = textureLoad(hillTex, i + c, 0).r;
    ground += h * part;
    if (m > 0.0) { top += (h + m) * part; parts += part; }
  }
  return max(ground, select(ground, top / max(parts, 1e-3), parts > 0.02));
}
// Whether the hills let the sun through to a point some way above the ground. 1 outside the patch.
fn hillShade(xz: vec2f, above: f32) -> f32 {
  let uv = mapUv(vec3f(xz.x, 0.0, xz.y));
  let edge = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
  if (edge > 0.5) { return 1.0; }
  let half1 = 0.5 / u.region.y; let cell = u.region.x / u.region.y;
  let soft = 0.8 + 0.3 * cell; let at = clamp(uv, vec2f(half1), vec2f(1.0 - half1));
  let near = textureGather(0, hillTex, smp, at);
  let least = min(min(near.x, near.y), min(near.z, near.w)); let most = max(max(near.x, near.y), max(near.z, near.w));
  // Up a cliff the shadow line falls between two points of the map that say nothing about it, so there
  // the light is followed over the ground itself.
  if (most - least > 2.0 * cell && most > above - 12.0 * cell && least < above + soft + 12.0 * cell) {
    let level = length(u.sun.xz); let way = u.sun.xz / max(level, 1e-4); let climb = max(u.sun.y, 0.01) / max(level, 1e-4);
    let y = loadBilinear(heightTex, uv) + above; var over = -1e5; var t = cell * 1.5;
    for (var i = 0; i < 48; i++) {
      let p = xz + way * t; let q = mapUv(vec3f(p.x, 0.0, p.y));
      if (max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.5 - half1) { break; }
      over = max(over, darkTo(q) - y - climb * t);
      if (over > soft) { break; }
      t += cell * 0.6 + t * 0.05;
    }
    return 1.0 - smoothstep(0.0, soft, over);
  }
  return 1.0 - smoothstep(0.0, soft, textureSampleLevel(hillTex, smp, at, 0.0).r - above);
}
// How far the sea runs up the shore and back with each wave, in metres above its level.
fn runUp(xz: vec2f) -> f32 {
  let w = waveTrain(0, 0.0, 1e4);
  let th = w.k * dot(w.dir, xz) - w.phase;
  return u.swell.x * 0.35 * (0.5 + 0.5 * sin(th));
}
// The water's surface seen from below, where the ray rd meets it at sp and the surface faces wn. Light from the sky gets through only
// where the ray meets it less than 48.6 degrees off its normal (Snell's window); elsewhere it mirrors the dark water underneath.
fn surfaceFromBelow(rd: vec3f, sp: vec3f, wn: vec3f, depthEye: f32) -> vec3f {
  let skyTop = skyLookup(vec3f(0.0, 1.0, 0.0));
  let ripple = caustic(sp.xz - u.travel.xy, u.eye.w * 1.5);
  let nn = normalize(wn + vec3f(ripple - 0.3, 0.0, ripple - 0.3) * 0.05);
  let cosI = dot(rd, nn);
  let inWindow = smoothstep(0.64, 0.68, cosI);
  var bent = refract(rd, -nn, 1.333);
  if (dot(bent, bent) < 0.01) { bent = vec3f(rd.x, 0.05, rd.z); }
  bent = normalize(vec3f(bent.x, max(bent.y, 0.02), bent.z));
  // Outside the window the surface mirrors what is below it: the sunlit bed where the
  // reflected ray meets it soon, and the glow of the water where it does not. The glow is
  // brightest looking across, so the surface joins the water at the horizon without a line.
  let sunY = max(sunUnder().y, 0.3);
  let sunHere = u.sunCol.rgb * max(u.sun.y, 0.0);
  let lightHere = sunHere * exp(-SEA_K * depthEye / sunY) + skyTop * 0.4;
  let down2 = reflect(rd, nn);
  let fall = max(-down2.y, 0.02);
  let deep = clamp(u.sea.x - loadBilinear(heightTex, clamp(mapUv(sp), vec2f(0.0), vec2f(1.0))), 0.3, 80.0);
  let toBed = deep / fall;
  let bedAt = sp.xz + down2.xz * toBed;
  let bed = mix(vec3f(0.42, 0.38, 0.28), vec3f(0.1, 0.12, 0.09), smoothstep(0.35, 0.7, vnoise(bedAt * 0.45) * 0.65 + vnoise(bedAt * 1.7) * 0.35));
  let bedLight = sunHere * exp(-SEA_K * deep / sunY) * (0.5 + caustic(bedAt - u.travel.xy, u.eye.w)) + skyTop * 0.4;
  let through = exp(-SEA_K * min(toBed, 400.0));
  let mirror = seaTint() * lightHere * mix(0.56, 0.35, smoothstep(0.0, 0.8, fall)) * (1.0 - through) + bed * bedLight * through * 0.32;
  // Ripples too small to draw tilt far enough here and there to let the sky through, as a bright net round the window's edge.
  let net = pow(clamp(ripple, 0.0, 1.5), 3.0) * smoothstep(0.25, 0.62, cosI) * (1.0 - inWindow);
  var back = mix(mirror + (skyTop * 0.5 + sunHere * 0.05) * net, skyLookup(bent) * (0.85 + 0.5 * ripple), inWindow);
  back += u.sunCol.rgb * smoothstep(0.985, 0.998, dot(bent, u.sun.xyz)) * 30.0 * inWindow;
  return back;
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
// dn is the slope of the fine relief (xyz) and its height (w); w is -1 on the coarse mesh and -10 on
// broken rock, where xyz is the way out of the hill. base is the plain ground under the rock, and how deep the rock is broken.
struct TOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) dn: vec4f, @location(2) base: vec4f };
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
//   -24 a palm frond: many long narrow leaflets, -33 a leaf with five lobes.
// fw is fwidth(uv): far away, needles and leaflets widen to at least a pixel,
// so a spray fills in instead of shimmering.
// tilt is how the surface swells between its side veins, along the blade.
struct Cut { keep: bool, vein: f32, rim: f32, tilt: f32 };
fn bladeTile(t: f32) -> bool { return (t <= -19.5 && t >= -24.5) || (t <= -32.5 && t >= -33.5); }
// The shade of a leaf's corners also carries the leaf's length: whole twos, 5 mm each (flora.js, leafBlade).
fn leafShade(z: f32) -> f32 { return z - 2.0 * floor(z * 0.5); }
fn leafLength(z: f32) -> f32 { return floor(z * 0.5) * 0.005; }
fn leafCut(tile: f32, uv: vec2f, fw: vec2f) -> Cut {
  var o: Cut;
  let a = abs(uv.x);
  let v = clamp(uv.y, 0.0, 1.0);
  if (tile == -33.0) {
    // Lobes and their veins fan out from where the stalk joins.
    let q = vec2f(uv.x * 0.5, v - 0.2); let far = length(q); let way = atan2(a * 0.5, q.y);
    let lobes = array<vec2f, 3>(vec2f(0.0, 0.8), vec2f(1.02, 0.56), vec2f(2.1, 0.32));
    var edge = 0.2; var line = 1.0;
    for (var i = 0; i < 3; i++) {
      let off = way - lobes[i].x;
      edge = max(edge, lobes[i].y * pow(max(cos(min(abs(off) * 1.75, 1.57)), 0.0), 0.75));
      if (far < lobes[i].y * 0.92) { line = min(line, far * abs(sin(off)) + select(0.0, 1.0, abs(off) > 1.5)); }
    }
    o.keep = far < edge;
    o.rim = smoothstep(edge * 0.8, edge, far);
    let twig = abs(fract(far * 11.0 - line * 9.0) - 0.5);
    o.vein = max(1.0 - smoothstep(0.004, 0.012 + fw.y, line), 0.5 * (1.0 - smoothstep(0.04, 0.09 + fw.y * 12.0, 0.5 - twig))) * (1.0 - smoothstep(0.05, 0.22, fw.y));
    return o;
  }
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
    o.tilt = sin(6.2832 * lat) * smoothstep(0.03, 0.12, a) * (1.0 - smoothstep(0.02, 0.07, fw.y));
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
    // Big animals beat slowly. The wave runs back along the body, and from root to tip along a wing.
    let slow = 1.0 / max(1.0, sqrt(in.place.w * 3.0));
    if (in.misc.y > 0.0) { p.y += sin(t * 2.6 * max(slow, 0.55) + ph - in.misc.y * 0.6 + p.x * 1.2) * in.misc.y * 0.2; }
    else { p.z += sin(t * 14.0 * slow * slow + p.x * 7.0 + ph) * 0.06 * clamp(0.3 - p.x, 0.0, 1.0); }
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

// Grazers, predators, birds and fish (see beasts.js, flocks.js and sim/gait.js). turn.y is its first bone. Sway
// names the two bones a point follows and the share of the second.
@group(0) @binding(27) var<storage, read> bones: array<vec4f>;
${HIDE_WGSL}
struct Beast { p: vec3f, n: vec3f };
fn beastAt(in: PIn) -> Beast {
  let code = floor(in.misc.y); let share = in.misc.y - code;
  let second = floor(code / 64.0); let first = code - second * 64.0;
  let base = u32(in.turn.y);
  let a = (base + u32(first)) * 3u; let b = (base + u32(second)) * 3u;
  // A third bone and its share are packed with the shade (packShade in sim/gait.js).
  let packed = thirdOf(in.misc.z); let c = (base + u32(packed.x)) * 3u; let w = packed.y;
  // Fur is drawn as soft alpha-blended layers along the coat lie (Lengyel and others 2001),
  // deformed by Dual-Quaternion Skinning (Kavan and others 2008) to prevent joint pinching.
  let k = shellOf(in.turn.w); let long = furLength(in.misc.x);
  let offset = (in.nrm * k + furLie(in.uv.y) * k * k * 0.85) * long;
  let sk = dqSkin(in.pos + offset, in.nrm, bones[a], bones[a + 1u], bones[a + 2u], bones[b], bones[b + 1u], bones[b + 2u], bones[c], bones[c + 1u], bones[c + 2u], share, w);
  return Beast(sk.p, sk.n);
}

// Where plants are pushed aside (sim/bend.js): the window's centre square, then a shift for each square.
@group(0) @binding(28) var<storage, read> bent: array<vec2f>;
fn bentAt(xz: vec2f) -> vec2f {
  if (bent[1].x < 0.5) { return vec2f(0.0); }
  let q = xz / ${CELL} - 0.5; let i = vec2i(floor(q)); let f = fract(q); let off = abs(vec2f(i) - bent[0]);
  if (max(off.x, off.y) > ${SIDE / 2 - 2}.0) { return vec2f(0.0); }
  let m = vec2i(${SIDE - 1}); let a = i & m; let b = (i + 1) & m;
  return mix(mix(bent[2 + a.y * ${SIDE} + a.x], bent[2 + a.y * ${SIDE} + b.x], f.x), mix(bent[2 + b.y * ${SIDE} + a.x], bent[2 + b.y * ${SIDE} + b.x], f.x), f.y);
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
    let aside = bentAt(in.place.xz) * (min(p.y, 1.2) * min(1.0, k * 2.5));
    return lean(p, off + flutter + vec3f(aside.x, 0.0, aside.y), max(p.y, 0.05)) + in.place.xyz;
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
  var off = (along * bend + across * (w * 0.12 * side * g)) * in.misc.y * sqrt(tall);
  // Feet and flanks push low plants aside. Trees hold still.
  if (in.turn.w == 0.0 && in.misc.y > 0.0) { let aside = bentAt(in.place.xz + p.xz * 0.5) * 1.5 * min(p.y, 1.0); off += vec3f(aside.x, 0.0, aside.y); }
  p = lean(p, off, max(p.y, 0.05));
  if (in.misc.x >= -0.5 || in.misc.x == -2.0 || bladeTile(in.misc.x)) {
    // Leaves and blades flutter, faster and harder in a gust.
    if (bladeTile(in.misc.x)) {
      // Each leaf is hinged where its stalk meets the twig and moves on its own: it swings up and down,
      // rolls about its midrib as its edges shed the air in turn, and trails downwind. Long stalks and
      // thin blades answer the lightest air, and a gust sets off the leaves it reaches one after another.
      let long = leafLength(in.misc.z) * in.place.w; let own = fract(dot(in.col.rg, vec2f(917.3, 1361.7))) * 6.2832;
      let tip = in.uv.y * min(1.0, 0.35 + in.uv.y); let blow = min(w * g, 1.5);
      let n = vec3f(in.nrm.x * c + in.nrm.z * s, in.nrm.y, -in.nrm.x * s + in.nrm.z * c);
      // Small leaves beat fast. A frond nods.
      let beat = 2.4 + 7.0 * exp(-long * 9.0) * (0.35 + 0.65 * min(blow, 1.0));
      let wake = 0.35 + 0.65 * smoothstep(-0.3, 0.8, sin(t * (0.7 + 0.1 * own) + own * 5.0 + dot(p, vec3f(0.9, 0.4, 0.7))));
      let swing = sin(t * beat + own * 7.0) + 0.45 * sin(t * beat * 1.83 + own * 3.0);
      let roll = sin(t * beat * 1.31 + own * 4.0) + 0.3 * sin(t * beat * 2.7 + own);
      let much = (0.03 + 0.42 * blow) * wake * select(1.0, 0.45, in.misc.x == -21.0);
      let drop = select(0.0, 0.5 * u.air.w * exp(-fract(t * (0.4 + 0.3 * fract(own)) + own) * 12.0), u.air.w > 0.05);
      return p + in.place.xyz + n * (long * (tip * (swing * much * 0.5 - drop) + in.uv.x * 0.24 * roll * much * smoothstep(0.0, 0.3, in.uv.y)))
        + along * (long * tip * 0.35 * blow * (0.7 + 0.3 * swing) * wake);
    }
    // Raindrops knock single leaves down, and they spring back.
    if (u.air.w > 0.05) { let drop = fract(t * (0.5 + 0.4 * hash2(in.col.rg * 91.0)) + hash2(in.pos.xz * 17.0 + in.place.xz)); p.y -= 0.05 * u.air.w * exp(-drop * 14.0) * abs(cos(drop * 40.0)) * min(tall, 1.0) * step(-2.5, in.misc.x) * min(1.0, in.misc.y * 6.0); }
    let f = 5.5 + 5.0 * w * g;
    p += vec3f(sin(t * f + p.x * 5.0 + phase), 0.35 * cos(t * f * 0.83 + p.z * 4.0), cos(t * f * 0.91 + p.y * 6.0 + phase)) * (0.03 * w * g * in.misc.y);
  }
  return p + in.place.xyz;
}
// turn.w is +1 on near trees and -1 on their cards. Animal paths and
// vent smoke use this component for other purposes.
fn treeFade(in: PIn) -> vec2f {
  if (in.turn.w == 0.0 || animal(in.misc.x) || in.misc.x == -9.0 || in.misc.x < -25.5) { return vec2f(0); }
  let d = distance(u.eye.xyz, in.place.xyz) / max(u.swell.w, 0.05);
  let thin = smoothstep(${LEAF_FADE[0]}.0, ${LEAF_FADE[1]}.0, d); let card = smoothstep(${TREE_FADE[0]}.0, ${TREE_FADE[1]}.0, d);
  // 1 has every leaf, 2 is thinned and takes over from it, -1 is made of cards and takes over from that.
  if (in.turn.w == 1.0) { return vec2f(1.0, thin); }
  if (in.turn.w > 1.5) { return select(vec2f(1.0, card), vec2f(-1.0, thin), d < ${LEAF_FADE[1] + 1}.0); }
  return vec2f(-1.0, card);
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
export const SHADOW = COMMON + LIGHT_MAPS + TERRAIN_VERTEX + CRAG_WGSL + PLANT_VERTEX + /* wgsl */ `
@vertex fn vsTerrain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return u.shadowVP * vec4f(terrainPoint(i), 1.0);
}
override cragSide: u32 = 9;
@vertex fn vsCrag(@builtin(vertex_index) i: u32, @location(0) cell: vec2f) -> @builtin(position) vec4f {
  let row = cragSide + 1u; let fine = u.region.x / u.region.y * u.region.w / f32(cragSide);
  return u.shadowVP * vec4f(cragPoint(vec2i(cell), vec2f(f32(i % row), f32(i / row)) / f32(cragSide), fine).world, 1.0);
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
export const SCENE = COMMON + SKY_READ + MAPS + CLOUDS + TERRAIN_VERTEX + CRAG_WGSL + PLANT_VERTEX + FIRE_READ + /* wgsl */ `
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
    // Rippled water spreads what it mirrors, so a cloud's edge comes in with its density and never as a hard line.
    let field = cloudField(ro + rd * t, h, false);
    let a = min(1.0 - exp(-field * cloudThickness() * seg), 0.6 * smoothstep(0.0, 0.7, field));
    lit += keep * a * (0.5 + 0.5 * clamp((h - u.cloud.x) / u.cloud.y, 0.0, 1.0));
    keep *= 1.0 - a;
  }
  let fade = exp(-span.x / 60000.0);
  let colour = (u.sunCol.rgb * 0.75 + skyLookup(vec3f(0.0, 1.0, 0.0)) * 1.6) * lit * mix(1.0, 0.45, u.cloud.z);
  return vec4f(colour * fade, mix(1.0, keep, fade));
}

// ---- Terrain ----------------------------------------------------------------
@vertex fn vsTerrain(@builtin(vertex_index) i: u32) -> TOut {
  var o: TOut;
  o.world = terrainPoint(i);
  o.pos = u.viewProj * vec4f(o.world, 1.0);
  o.dn = vec4f(0.0, 1.0, 0.0, -1.0);
  o.base = vec4f(o.world, cragCorner(vec2i(vec2u(i % u32(u.windDir.z), i / u32(u.windDir.z))) * i32(u.region.w)).w);
  return o;
}
override cragSide: u32 = 9;
@vertex fn vsCrag(@builtin(vertex_index) i: u32, @location(0) cell: vec2f) -> TOut {
  let row = cragSide + 1u; let fine = u.region.x / u.region.y * u.region.w / f32(cragSide);
  let c = cragPoint(vec2i(cell), vec2f(f32(i % row), f32(i / row)) / f32(cragSide), fine);
  var o: TOut;
  o.world = c.world; o.pos = u.viewProj * vec4f(o.world, 1.0);
  o.dn = vec4f(c.out.xyz, -10.0); o.base = vec4f(c.base, c.out.w);
  return o;
}

// ---- Ground relief near the eye ----
// Close to the eye the ground is a fine mesh of its own (a vertex every 25 cm) raised
// into real relief by what it is made of: tufts and hummocks under grass, a drift of
// leaves and roots on the forest floor, ripples in sand, clods in bare
// earth, blocks along the joints of rock, and rills where water has run. Anything smaller
// than its mesh is in the drawn surfaces (materials.js).
// How strongly rills mark a spot: bare or thinly covered ground, steep enough for water to run and not so steep that it is rock.
fn rilled(up: f32, bare: f32, grassy: f32, moist: f32) -> f32 {
  let tilt = sqrt(max(0.0, 1.0 - up * up)) / max(up, 0.1);
  return smoothstep(0.1, 0.32, tilt) * (1.0 - smoothstep(0.75, 1.15, tilt)) * clamp(bare + 0.35 * grassy * (1.0 - moist), 0.0, 1.0) * step(u.sea.y, 0.5) * step(0.0001, u.air.x);
}
fn groundRelief(xz: vec2f) -> f32 {
  let uv = mapUv(vec3f(xz.x, 0.0, xz.y));
  var a = textureSampleLevel(splats, smp, uv, 0, 0.0);
  var b = textureSampleLevel(splats, smp, uv, 1, 0.0);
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
    h += a.w * (0.035 * vnoise(p * 4.0) + 0.03 * fbm(p * 1.1, 2));
  }
  if (b.x > 0.03) {
    let n1 = fbm(p * 0.09, 3); let n2 = fbm(p * 0.9 + 40.0, 3);
    let joint = cellAt(p * 0.85 + vec2f(n1, n2) * 1.2);
    h += b.x * (0.22 * smoothstep(0.0, 0.3, joint.edge) * (0.6 + 0.6 * fract(joint.id * 5.3)) + 0.06 * fbm(p * 3.0, 2));
  }
  if (b.y > 0.03) {
    h += b.y * 0.11 * vnoise(p * 2.6);
  }
  if (b.z > 0.03) { h += b.z * 0.1 * fbm(p * 0.5, 2); }
  if (b.w > 0.03) { h += b.w * 0.025 * vnoise(p * 2.0); }
  let cut = rilled(up, a.w + b.w + 0.6 * a.z + 0.4 * b.y, a.x, textureSampleLevel(miscTex, smp, uv, 0.0).r);
  if (cut > 0.02) { let fall = normalize(textureSampleLevel(normalTex, smp, uv, 0.0).xz * 2.0 - 1.0 + 1e-5); h -= cut * (0.3 * (1.0 - rillAt(p, fall, 2.7).x) + 0.05 * (1.0 - rillAt(p, fall, 0.9).x)); }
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
  o.base = vec4f(o.world, 0.0);
  return o;
}

// The drawn surfaces (materials.js): colour and roughness first, then slope, openness and height.
@group(0) @binding(19) var materials: texture_2d_array<f32>;
const SKINS = ${SURFACES.length};
const RELIEF = array<f32, ${SURFACES.length}>(${SURFACES.map((s) => s.relief.toFixed(3)).join(', ')});
struct Skin { c: vec3f, rough: f32, tilt: vec2f, open: f32, h: f32 };

// Three copies of a tile, each slid by its own amount, meet at the corners of a triangle grid, so no
// repeat shows. The taller copy wins where two meet, which keeps edges sharp (after Heitz and Neyret 2018, Mikkelsen 2022).
struct Trio { at: array<vec2f, 3>, w: vec3f };
fn trio(uv: vec2f) -> Trio {
  let grid = uv * 1.4; let f = fract(grid); let corner = floor(grid);
  let side = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), f.x > f.y);
  var o: Trio;
  o.at = array(uv + hash22(corner), uv + hash22(corner + side), uv + hash22(corner + 1.0));
  let w = pow(vec3f(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y)), vec3f(5.0));
  o.w = w / (w.x + w.y + w.z);
  return o;
}
fn skinAt(p: vec2f, layer: i32, gx: vec2f, gy: vec2f) -> Skin {
  let t = trio(p / ${TILE_M}.0); var one = vec4f(0.0); var two = vec4f(0.0); var sum = 0.0;
  for (var i = 0; i < 3; i++) {
    if (t.w[i] < 0.02) { continue; }
    one += textureSampleGrad(materials, smp, t.at[i], layer, gx, gy) * t.w[i]; two += textureSampleGrad(materials, smp, t.at[i], layer + SKINS, gx, gy) * t.w[i]; sum += t.w[i];
  }
  one /= sum; two /= sum;
  return Skin(one.rgb * one.rgb, one.a, two.xy * 2.0 - 1.0, two.z, two.w);
}
fn skinHeight(p: vec2f, layer: i32, gx: vec2f, gy: vec2f) -> f32 {
  let t = trio(p / ${TILE_M}.0); var h = 0.0; var sum = 0.0;
  for (var i = 0; i < 3; i++) { if (t.w[i] >= 0.12) { h += textureSampleGrad(materials, smp, t.at[i], layer + SKINS, gx, gy).a * t.w[i]; sum += t.w[i]; } }
  return h / sum;
}
// Near the eye the drawn height hides what lies behind it and throws shade, as real leaves and
// stones do (relief mapping, Policarpo, Oliveira and Comba 2005). Returns the point seen and the sun reaching it.
fn seenThrough(p: vec2f, view: vec3f, sun: vec3f, layer: i32, gx: vec2f, gy: vec2f, fade: f32) -> vec3f {
  let deep = RELIEF[layer] * fade;
  let run = -view.xz / max(view.y, 0.22) * deep;
  var t = 0.0; var last = 0.0; var gap = 1.0 - skinHeight(p, layer, gx, gy);
  for (var i = 1; i <= 9; i++) {
    let next = f32(i) / 9.0; let g = 1.0 - skinHeight(p + run * next, layer, gx, gy) - next;
    if (g <= 0.0) { t = mix(last, next, gap / max(gap - g, 1e-4)); break; }
    last = next; gap = g; t = next;
  }
  let at = p + run * t; var lit = 1.0;
  if (sun.y > 0.02) {
    let climb = sun.xz / max(sun.y, 0.16) * deep;
    for (var i = 1; i <= 4; i++) { let k = f32(i) * 0.16; lit = min(lit, 1.0 - clamp((skinHeight(at + climb * k, layer, gx, gy) - (1.0 - t + k)) * 5.0, 0.0, 1.0)); }
  }
  return vec3f(at, mix(1.0, lit, fade));
}

@group(0) @binding(24) var landformTex: texture_2d<f32>;
// The living world: grass standing, soot, leaf area overhead (of about 6).
@group(0) @binding(25) var lifeTex: texture_2d<f32>;

@fragment fn fsTerrain(in: TOut) -> @location(0) vec4f {
  // A vertical triangle can have a nearly horizontal vertex normal at
  // the lip. Measure its actual inclination before any lanes discard.
  let plane = cross(dpdx(in.world), dpdy(in.world));
  let up = abs(plane.y) / max(length(plane), 1e-10);
  let gx = dpdx(in.world.xz) / ${TILE_M}.0; let gy = dpdy(in.world.xz) / ${TILE_M}.0;
  // The coarse mesh steps aside where the fine one lies.
  let crag = in.dn.w < -5.0; let coarse = in.dn.w < -0.5;
  if (coarse && !crag && u.detail.z > 0.0 && max(abs(in.world.x - u.detail.x), abs(in.world.z - u.detail.y)) < u.detail.z - 0.4) { discard; }
  let uv = mapUv(in.base.xyz);
  let p = in.base.xz;
  let dist = length(in.world - u.eye.xyz);
  let near = 1.0 - smoothstep(20.0, 140.0, dist);
  let nm = textureSampleLevel(normalTex, smp, uv, 0.0);
  var n = normalize(nm.xyz * 2.0 - 1.0);
  // Reconstruct the broad slope from the filtered height field. Preserve
  // the short-range normal on level ground and around the eye.
  let form = textureSampleLevel(landformTex, smp, uv, 0.0);
  let g = (form.rg * 255.0 - 128.0) / 127.0;
  let slope = normalize(vec3f(2.0 * g.x, 1.0 - dot(g, g), 2.0 * g.y));
  let cliff = select(1.0 - smoothstep(0.20, 0.55, up), smoothstep(0.2, 1.7, in.base.w + 1.6 * (vnoise(p * 0.45) - 0.5)), crag);
  // Glacier ice takes no rock face, however steep its front.
  let icy = smoothstep(0.35, 0.65, nm.a + (vnoise(p * 0.13) - 0.5) * 0.5) * smoothstep(0.2, 0.5, nm.a);
  let wall = (1.0 - icy) * select(max(cliff, 1.0 - smoothstep(0.38, 0.76, n.y)) * (1.0 - smoothstep(0.66, 0.93, slope.y)), cliff, crag);
  let bend = (form.b * 255.0 - 128.0) / 127.0;
  n = normalize(mix(n, slope, wall));
  // Tilt by the slope of the fine relief, and darken its hollows a little.
  var hollow = 1.0;
  if (!coarse) {
    n = normalize(n + vec3f(in.dn.x, 0.0, in.dn.z) * (1.0 - wall) / max(in.dn.y, 0.2));
    hollow = 0.78 + 0.22 * smoothstep(0.0, 0.06, in.dn.w);
  }
  var a = textureSampleLevel(splats, smp, uv, 0, 0.0);
  var b = textureSampleLevel(splats, smp, uv, 1, 0.0);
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
  let life = textureSampleLevel(lifeTex, smp, uv, 0.0);
  // Snow lies on whatever faces up, thinner on slopes and where the wind scours it, and in the hollows first.
  let lying = u.airX.w * smoothstep(0.62, 0.86, n.y);
  let snowed = clamp(lying * 1.6 - 0.6 * (1.0 - smoothstep(0.25, 0.7, u.airX.w + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.35 - bend * 0.3)), 0.0, 1.0);
  // On a beach the waves run up past the last wet cell.
  let mapped = waterSurface(p); let sea = select(mapped, 0.0, mapped < -900.0 && u.shore.w > 0.0 && in.world.y > 0.0 && in.world.y < 1.8);
  let drifted = snowed * step(sea, in.world.y);
  a *= 1.0 - drifted; b = mix(b, vec4f(0.0, 0.0, 1.0, 0.0), drifted);

  // Which drawn surface covers this spot. Moss takes the damp shade of the forest floor, shell sand the sea bed.
  let damp = smoothstep(0.6, 0.72, fbm(p * 0.7 + 5.0, 3) + (moist - 0.6) * 0.5 + 0.1 * (n3 - 0.5));
  let drowned = smoothstep(0.1, 0.5, sea - in.world.y) * step(-900.0, sea);
  var cover = array<f32, 10>(a.x, a.y * (1.0 - damp), a.z, a.w, b.x, b.y, b.z, b.w, a.y * damp + b.x * damp * smoothstep(0.86, 0.96, n.y) * smoothstep(0.45, 0.8, moist), 0.0);
  cover[4] -= b.x * damp * smoothstep(0.86, 0.96, n.y) * smoothstep(0.45, 0.8, moist);
  // Grazed or burnt ground shows the soil between the tufts.
  let worn = (1.0 - life.r) * 0.45; cover[3] += cover[0] * worn; cover[0] *= 1.0 - worn;
  if (u.sea.y > 0.5 || drowned > 0.0) {
    let marine = drowned * step(abs(sea), 0.6); cover[9] = (cover[2] + 0.7 * (cover[3] + cover[7] + cover[0])) * marine;
    cover[2] *= 1.0 - marine; cover[3] *= 1.0 - 0.7 * marine; cover[7] *= 1.0 - 0.7 * marine; cover[0] *= 1.0 - 0.7 * marine;
  }
  var main = 0; for (var k = 1; k < 10; k++) { if (cover[k] > cover[main]) { main = k; } }
  let toEye = (u.eye.xyz - in.world) / max(dist, 1e-3);
  var q = vec3f(p, 1.0);
  let close = (1.0 - smoothstep(5.0, 11.0, dist)) * (1.0 - wall) * smoothstep(0.78, 0.94, n.y);
  if (close > 0.01) { q = seenThrough(p, toEye, u.sun.xyz, main, gx, gy, close); }
  var skins: array<Skin, 10>; var tallest = 0.0;
  for (var k = 0; k < 10; k++) {
    if (cover[k] < 0.02) { cover[k] = 0.0; continue; }
    skins[k] = skinAt(q.xy, k, gx, gy); cover[k] = cover[k] + 0.55 * skins[k].h * min(1.0, cover[k] * 6.0); tallest = max(tallest, cover[k]);
  }
  // What stands higher shows: stones through snow, leaves over soil. Blended this way edges follow the things themselves.
  var parts = 0.0; for (var k = 0; k < 10; k++) { cover[k] = max(0.0, cover[k] - max(0.0, tallest - 0.22)); parts += cover[k]; }
  var finish = Skin(vec3f(0.0), 0.0, vec2f(0.0), 0.0, 0.0);
  for (var k = 0; k < 10; k++) { cover[k] /= parts; if (cover[k] > 0.0) { let s = skins[k]; finish.rough += s.rough * cover[k]; finish.tilt += s.tilt * cover[k]; finish.open += s.open * cover[k]; finish.h += s.h * cover[k]; } }
  a = vec4f(cover[0], cover[1] + cover[8], cover[2] + cover[9], cover[3]); b = vec4f(cover[4], cover[5], cover[6], cover[7]);

  // Each surface takes the lie of the land it is on: straw where it is dry, richer where wet.
  let blown = 1.0 + 0.45 * clamp(u.weather.z * 1.6, 0.0, 1.0) * clamp(gust(p) - 0.9, -0.35, 0.9) * smoothstep(15.0, 60.0, dist);
  var grass = blown * skins[0].c * mix(vec3f(2.35, 2.15, 1.5), vec3f(1.0, 1.7, 0.85), smoothstep(0.2, 0.62, moist + (n1 - 0.5) * 0.25)) * (0.8 + 0.4 * n2);
  // From a distance the blades hide the soil: the sward shows its own colour, straw where it is dry, in clumps.
  let clumps = mix(0.5, fbm(p * 0.14 + 17.0, 3), 1.0 - smoothstep(250.0, 700.0, dist));
  grass = mix(grass, sward(moist + (n1 - 0.5) * 0.25, clumps), 0.6 * smoothstep(18.0, 80.0, dist));
  let forestFloor = skins[1].c * (0.72 + 0.6 * n2) * (1.12 - 0.3 * moist); let moss = skins[8].c * (0.5 + 0.55 * n1);
  let litter = mix(forestFloor, moss, cover[8] / max(cover[1] + cover[8], 1e-4));
  let sand = mix(skins[2].c * (0.9 + 0.2 * n2) * mix(vec3f(1.0), mix(vec3f(1.02, 0.74, 0.52), vec3f(1.05, 0.9, 0.74), smoothstep(0.35, 0.65, n1)), u.eyes.y), skins[9].c * (0.8 + 0.4 * n2), cover[9] / max(cover[2] + cover[9], 1e-4));
  var earth = skins[3].c * mix(vec3f(0.86, 0.84, 0.82), vec3f(1.14), n2) * mix(1.15, 0.72, moist);
  let strata = 0.8 + 0.4 * vnoise(vec2f(in.world.y * 0.35 + n1 * 3.0, n1 * 2.0));
  var rock = skins[4].c * strata; var scree = skins[5].c * (0.85 + 0.3 * n2) * mix(vec3f(1.0), vec3f(1.38, 0.96, 0.72), u.eyes.y);
  let snow = skins[6].c; let mud = skins[7].c;
  let gloss = b.w * 0.5;
  // Clay shrinks as it dries and splits into plates.
  if (a.w > 0.04 && dist < 60.0) {
    let crack = cellAt(p * 2.6 + vec2f(n2, n1) * 0.7 + 0.12 * n3);
    let line = (1.0 - smoothstep(0.0, 0.03, crack.edge)) * smoothstep(0.52, 0.66, n1) * (1.0 - smoothstep(0.25, 0.5, moist)) * (1.0 - u.air.w) * (1.0 - smoothstep(25.0, 60.0, dist));
    earth *= 1.0 - 0.72 * line; finish.open *= 1.0 - 0.6 * line * a.w;
  }
  var lump = finish.tilt * (1.0 - wall);
  // Rills down the slope: soil gone from the channels, and paler washed grains left on their floors.
  let cut = rilled(n.y, a.w + b.w + 0.6 * a.z + 0.4 * b.y, a.x, moist) * (1.0 - wall) * (1.0 - smoothstep(180.0, 420.0, dist));
  if (cut > 0.02) {
    let fall = normalize(slope.xz + 1e-5); let across = vec2f(-fall.y, fall.x);
    let big = rillAt(p, fall, 2.7); let small = rillAt(p, fall, 0.9); let nearby = 1.0 - smoothstep(20.0, 70.0, dist);
    lump -= across * cut * (big.y * select(0.0, 0.75, coarse) + small.y * 0.4 * nearby);
    let floor1 = smoothstep(0.42, 0.12, big.x); let tone = 1.0 - cut * (0.34 * smoothstep(0.75, 0.3, big.x) + 0.14 * (1.0 - small.x) * nearby);
    earth = mix(earth * tone, skins[3].c * vec3f(1.35, 1.28, 1.15) + 0.03, floor1 * cut * 0.45);
  }
  // Bare slopes too steep for soil are scored by wide gullies, and the rock comes through between them.
  let raw = clamp(b.y + a.w + 0.5 * b.x, 0.0, 1.0) * (1.0 - wall) * smoothstep(0.35, 0.65, length(slope.xz) / max(slope.y, 0.1)) * (1.0 - smoothstep(0.0, 0.2, nm.a));
  if (raw > 0.02) {
    let fall = normalize(slope.xz + 1e-5); let across = vec2f(-fall.y, fall.x); let seen = 1.0 - smoothstep(1500.0, 5000.0, dist);
    let g1 = rillAt(p + 5.0, fall, 34.0); let g2 = rillAt(p + 17.0, normalize(fall + across * g1.y), 11.0); let mid = 1.0 - smoothstep(500.0, 1500.0, dist);
    let along = vec2f(dot(p, across), dot(p, fall));
    let rib = smoothstep(0.5, 0.62, fbm(vec2f(along.x * 0.05, along.y * 0.017) + 3.0, 4) + 0.18 * (g1.x - 0.6) + 0.1 * (g2.x - 0.6));
    let chip = vec2f(vnoise(p * 0.9 + 1.0) - vnoise(p * 0.9 + vec2f(1.5, 1.0)), vnoise(p * 0.9 + 1.0) - vnoise(p * 0.9 + vec2f(1.0, 1.5)));
    lump -= across * raw * seen * (g1.y * 0.9 + g2.y * 0.7 * mid) + chip * raw * rib * 1.3 * mid;
    scree *= mix(vec3f(1.0), vec3f(0.86, 0.9, 0.96), 0.7) * (0.75 + 0.45 * g1.x);
    let stone = vec3f(0.30, 0.285, 0.275) * strata * (0.6 + 0.8 * vnoise(p * 0.33)) * (0.7 + 0.5 * g2.x);
    scree = mix(scree, stone, rib * raw); earth = mix(earth, stone, rib * raw);
  }
  // Volcanic ground: grey-black ash, and basalt that weathers brown and rusty.
  let fiery = 1.0 - smoothstep(0.0, 0.4, textureSampleLevel(miscTex, smp, uv, 0.0).a);
  if (fiery > 0.01) {
    let rust = smoothstep(0.5, 0.75, fbm(p * 0.02 + 3.0, 4));
    earth = mix(earth, dot(earth, vec3f(0.33)) * mix(vec3f(0.42, 0.4, 0.39), vec3f(0.62, 0.36, 0.26), rust), fiery);
    rock = mix(rock, rock * mix(vec3f(0.27, 0.26, 0.265), vec3f(0.5, 0.3, 0.22), rust * 0.7), fiery);
    scree = mix(scree, scree * vec3f(0.38, 0.34, 0.33), fiery);
  }
  var cut3 = 1.0; var nook3 = 1.0; var shelf = 0.0;
  if (wall > 0.001) {
    // Broken rock: the shape the mesh was pushed out to, read again by the pixel for its slope and shade.
    let face = select(normalize(vec3f(slope.x, min(slope.y, 0.3), slope.z)), normalize(in.dn.xyz), crag);
    let toward = normalize(u.eye.xyz - in.world); let pixel = dist * u.right.w * 0.0022 / max(0.3, abs(dot(face, toward)));
    let deep = max(in.base.w, 1.6 * wall * select(1.0, 0.0, crag)); let e1 = normalize(vec3f(face.z, 0.0, -face.x) + vec3f(1e-5, 0.0, 0.0)); let e2 = cross(e1, face) * select(-1.0, 1.0, cross(e1, face).y > 0.0);
    let step1 = max(pixel, 0.025);
    let here = cragOut(in.base.xyz, deep, pixel);
    let gone = vec2f(cragOut(in.base.xyz + e1 * step1, deep, pixel).out, cragOut(in.base.xyz + e2 * step1, deep, pixel).out) - here.out;
    let lean = clamp(gone / step1, vec2f(-2.2), vec2f(2.2));
    // Rock that stands between here and the sun keeps the light off, finer than the shadow map can show.
    let sunUp = vec2f(dot(u.sun.xyz, e1), dot(u.sun.xyz, e2)); let run = max(length(sunUp), 1e-3); let rate = dot(u.sun.xyz, face) / run;
    if (rate > -0.2 && rate < 4.0 && dist < 900.0) {
      for (var k = 0; k < 3; k++) {
        let far = array<f32, 3>(0.25, 0.9, 2.6)[k];
        if (far < pixel) { continue; }
        let way = (e1 * sunUp.x + e2 * sunUp.y) / run * far;
        cut3 *= 1.0 - smoothstep(0.0, 0.12 + far * 0.12, cragOut(in.base.xyz + way, deep, max(pixel, far * 0.12)).out - here.out - rate * far);
      }
    }
    // Canyon country shows its beds: rust, buff and cream sandstone in turn.
    let bedY = in.world.y / 24.0 + 0.5 * vnoise(p * 0.004);
    let bands = mix(mix(vec3f(1.3, 0.72, 0.46), vec3f(1.5, 1.12, 0.78), vnoise(vec2f(bedY * 1.3, 2.0))), vec3f(1.12, 0.5, 0.33), smoothstep(0.5, 0.7, vnoise(vec2f(bedY * 0.6, 7.0))));
    let tone = mix(vec3f(1.0), bands, u.eyes.y) * mix(1.0, 0.36, fiery);
    // Close up, the grain, pits and lichen of the rock itself, laid on along the face.
    let along = select(in.world.xy, in.world.zy, abs(slope.x) > abs(slope.z));
    var grain = vec3f(1.0);
    // Dark stains where water runs down from the ledges.
    let s0 = dot(in.base.xz, e1.xz) + 1.6 * vnoise(vec2f(in.base.y * 0.21, 3.0)); let damp3 = mix(vec3f(1.0), vec3f(0.6, 0.55, 0.53), smoothstep(0.56, 0.8, vnoise(vec2f(s0 * 0.33, in.base.y * 0.018 + 5.0)) * 0.65 + vnoise(vec2f(s0 * 1.25, in.base.y * 0.09)) * 0.35) * 0.45);
    if (dist < 90.0) { let foot = vec2f(dist * u.right.w * 0.0011, 0.0); let g = skinAt(along, 4, foot, foot.yx); grain = mix(vec3f(1.0), g.c / 0.26 * (0.45 + 0.55 * g.open), 1.0 - smoothstep(30.0, 90.0, dist)); n = normalize(n + select(vec3f(g.tilt, 0.0), vec3f(0.0, g.tilt.yx), abs(slope.x) > abs(slope.z)) * 0.8 * wall); }
    rock = mix(rock, vec3f(0.34, 0.295, 0.265) * tone * here.tone * mix(0.62, 1.0, here.shade) * damp3 * grain * 1.45, wall);
    n = normalize(mix(n, normalize(face - e1 * lean.x - e2 * lean.y + (n - slope) * 0.6), wall));
    nook3 = mix(1.0, here.shade, wall);
    // Ledges hold grit and thin soil, and snow when it lies.
    shelf = smoothstep(0.62, 0.88, n.y) * wall;
    rock = mix(rock, mix(scree, earth, n1) * mix(vec3f(1.0), tone, 0.6), shelf * 0.75);
    rock = mix(rock, snow, shelf * smoothstep(0.15, 0.5, u.airX.w));
    lump *= 1.0 - wall;
  }
  // Far away the forest floor is hidden by crowns, so it takes their colour.
  let canopy = vec3f(0.055, 0.105, 0.03) * (0.8 + 0.4 * n1);
  let forest = mix(litter, canopy, smoothstep(150.0, 700.0, dist) * 0.9 * smoothstep(0.0, 0.25, life.b));
  var albedo = (grass * a.x + forest * a.y + sand * a.z + earth * a.w + rock * b.x + scree * b.y + snow * b.z + mud * b.w) * broad;
  // Far trees are drawn fewer than they stand, so the floor between them takes the shade of a closed wood.
  albedo = mix(albedo, vec3f(0.042, 0.075, 0.022) * mix(vec3f(1.0), vec3f(2.4, 1.0, 0.8), clamp(u.eyes.w, 0.0, 1.0)), a.y * 0.8 * smoothstep(220.0, 620.0, dist));

  // Burnt ground is black with ash in pale flecks, and greens over within a couple of years.
  let sooty = clamp(life.g * 1.5 - 0.5 * n2, 0.0, 1.0) * clamp(a.x + a.y + a.w * 0.6 + b.w * 0.4, 0.0, 1.0);
  albedo = mix(albedo, mix(vec3f(0.018, 0.016, 0.015), vec3f(0.2, 0.19, 0.18), smoothstep(0.6, 0.9, vnoise(p * 19.0) * 0.6 + n2 * 0.4) * 0.45), sooty * 0.93);

  // The fire burning now, by the metre: a ragged black edge, a rim of embers behind the flames, then ash.
  var ember = vec3f(0.0);
  if (u.fire.y > 0.5) {
    let f = fireField(p);
    let fuel = clamp(a.x + a.y + a.w * 0.6 + b.w * 0.4, 0.0, 1.0);
    if (f.y > 0.05 && f.x < 1e5) {
      let age = fireAge(f, p); let lasts = u.fire.z;
      let gone = smoothstep(0.0, lasts * 0.4, age) * select(0.0, 1.0, burns(f, p));
      let char = mix(vec3f(0.016, 0.014, 0.013), vec3f(0.27, 0.26, 0.25), smoothstep(0.55, 0.85, vnoise(p * 2.3) * 0.5 + vnoise(p * 17.0) * 0.5) * smoothstep(lasts * 2.0, lasts * 14.0, age) * 0.6);
      albedo = mix(albedo, char, gone * fuel * 0.96);
      let bed = vnoise(p * 9.0 + 3.0) * 0.6 + vnoise(p * 41.0) * 0.4;
      let breath = 0.6 + 0.4 * vnoise(p * 1.3 + vec2f(u.eye.w * 0.9, u.eye.w * 0.6));
      ember = vec3f(1.0, 0.2, 0.025) * smoothstep(0.6 + 0.2 * smoothstep(0.0, lasts * 5.0, age), 0.95, bed) * breath * gone * exp(-max(age, 0.0) / (lasts * 2.2)) * fuel * 3.0 / pow(u.eyes.x, 0.6);
    }
  }

  // Glacier: cracks across the flow that show blue inside, rubble and dust carried in long streaks, and old snow lying higher up.
  if (icy > 0.01) {
    let fall = normalize(slope.xz + vec2f(1e-4, 0.0)); let across = vec2f(-fall.y, fall.x); let tilt = length(slope.xz);
    let strain = clamp(smoothstep(0.42, 0.62, fbm(p * 0.0045 + 11.0, 3)) * smoothstep(0.0, 0.03, tilt) + smoothstep(0.08, 0.3, tilt), 0.0, 1.0);
    let far = 1.0 - smoothstep(900.0, 3200.0, dist);
    let big = rillAt(p, across, 26.0); let small = rillAt(p + 31.0, across, 7.0); let streak = rillAt(p, fall, 150.0); let swell = rillAt(p + 90.0, across, 75.0);
    let crack = max(smoothstep(0.42, 0.16, big.x) * smoothstep(0.1, 0.45, strain), 0.7 * smoothstep(0.36, 0.14, small.x) * smoothstep(0.35, 0.8, strain) * (1.0 - smoothstep(250.0, 900.0, dist))) * far;
    let dirt = 0.55 * smoothstep(0.6, 0.1, streak.x) * smoothstep(0.35, 0.7, fbm(p * 0.02 + 40.0, 4)) + 0.7 * (1.0 - smoothstep(0.5, 0.95, nm.a));
    let old = mix(vec3f(0.27, 0.47, 0.6), vec3f(0.55, 0.69, 0.77), n1 * 0.6 + n2 * 0.4);
    var ice = mix(old, vec3f(0.86, 0.89, 0.92), smoothstep(0.42, 0.68, fbm(p * 0.009 + 7.0, 4)) * (1.0 - strain * 0.75) * smoothstep(0.2, 0.7, swell.x));
    ice = mix(ice, vec3f(0.24, 0.225, 0.21) * (0.7 + 0.6 * n2), clamp(dirt, 0.0, 1.0) * (0.45 + 0.4 * n3));
    ice = mix(ice, mix(vec3f(0.16, 0.45, 0.62), vec3f(0.02, 0.10, 0.18), smoothstep(0.55, 1.0, crack)), crack * 0.92);
    albedo = mix(albedo, ice, icy);
    lump = lump * (1.0 - icy) - fall * (big.y * 1.1 * strain + small.y * 0.45 * strain + swell.y * 0.35) * icy * far;
  }

  // Broader crest and hollow contrast remains visible beyond the fine mesh.
  let country = (1.0 - wall) * (1.0 - b.z) * smoothstep(0.008, 0.065, length(g)) * smoothstep(0.35, 0.91, slope.y);
  albedo *= 1.0 + country * (0.32 * bend - 0.11 * drain);
  albedo *= mix(vec3f(1), vec3f(0.87, 0.93, 0.95), drain * country);
  // Small bumps close to the eye: pebbles, tufts, ripples in sand.
  let e = 0.12;
  let bump = vec2f(fbm(p * 2.2 + vec2f(e, 0.0), 3) - fbm(p * 2.2 - vec2f(e, 0.0), 3), fbm(p * 2.2 + vec2f(0.0, e), 3) - fbm(p * 2.2 - vec2f(0.0, e), 3));
  // Waves press beach sand smooth and firm; the wind draws ripples only in the dry sand above their reach.
  let pressed = select(0.0, a.z * (1.0 - smoothstep(1.2, 3.2, in.world.y)), u.shore.w > 0.0 && u.sea.y < 0.5);
  lump *= 1.0 - 0.85 * pressed;
  n = normalize(n + vec3f(bump.x, 0.0, bump.y) * ((1.0 - 0.8 * pressed) * 0.8 * near * (1.0 - wall) * (1.0 - b.z) * (1.0 - 0.75 * a.z)) + vec3f(lump.x, 0.0, lump.y));
  // Hollows between stones and leaves get less light from the sky.
  let nook = mix(0.15 + 0.85 * finish.open, 1.0, wall) * hollow;

  // Water over the ground: wet banks, and a bed that fades with depth.
  let level = sea;
  let under = level - in.world.y;
  // Sand and soil stay dark and wet a little way above the water, and on the sea
  // shore as far as the waves run up.
  // The map of water ends a cell from the shore, so the reach of the waves goes by height alone.
  let onShore = u.shore.w > 0.0 && level < -900.0; let reachUp = select(0.0, max(u.swell.x * 0.35, u.shore.z * 0.42), abs(level) < 0.05 || onShore);
  let wetBank = smoothstep(0.5 + reachUp, reachUp * 0.6, select(-under, in.world.y, onShore)) * select(step(-900.0, level), 1.0, onShore);
  let rainWet = u.air.w * (1.0 - b.z);
  let wet = max(max(wetBank, rainWet), gloss);
  // Subtle sedimentary geological strata bands & fracture depth on exposed cliff walls.
  if (wall > 0.12) {
    let strataY = in.world.y * 0.42 + 1.4 * fbm(p * 0.035, 3) + 0.35 * sin(p.x * 0.04 - p.y * 0.03);
    let band = 0.5 + 0.5 * sin(strataY * 3.8 + 1.5 * sin(strataY * 1.3));
    let ledge = smoothstep(0.08, 0.22, abs(fract(strataY * 0.65) - 0.5));
    albedo *= mix(1.0, (0.78 + 0.36 * band) * (0.86 + 0.14 * ledge), wall * 0.72);
  }
  albedo *= mix(1.0, 0.55, wet);
  if ((u.sea.z == 3.0 || u.sea.z == 4.0) && level > -900.0 && under > 0.8) {
    let kelp = u.sea.z == 4.0;
    // Reef rock: old coral under a skin of coralline pink crust and turf, with bright white carbonate coral sand in the channels.
    let live = smoothstep(0.1, 0.8, reefProud(p) + select(0.0, 3.4 * (fbm(p * 0.09, 4) - 0.42) + 0.3, kelp) + 1.4 * smoothstep(0.86, 0.72, slope.y) + 0.5 * (vnoise(p * 0.17) - 0.5) + 0.5 * (n2 - 0.5)) * smoothstep(0.8, 1.6, under);
    let q3 = select(p, select(in.world.xy, in.world.zy, abs(slope.x) > abs(slope.z)), slope.y < 0.72);
    let white = select(vec3f(0.76, 0.72, 0.60), vec3f(0.36, 0.33, 0.27), kelp) * (0.88 + 0.2 * fbm(p * 1.9, 3)) * mix(1.0, 0.84, smoothstep(0.55, 0.75, fbm(p * 0.3 + 3.0, 3)));
    let lumps = cellAt(q3 * 2.3 + 2.4 * vec2f(fbm(q3 * 1.4, 2), fbm(q3 * 1.4 + 9.0, 2))); let bits = cellAt(q3 * 6.3);
    let turf = mix(vec3f(0.16, 0.14, 0.09), vec3f(0.28, 0.22, 0.14), fbm(q3 * 2.7, 3)); let crust = vec3f(0.48, 0.21, 0.28);
    var skin = mix(turf, crust, smoothstep(0.46, 0.64, fbm(q3 * 1.3 + 21.0, 3))); skin = mix(skin, coralHue(lumps.id) * 0.82, select(1.0, 0.0, kelp) * smoothstep(0.66, 0.78, fract(lumps.id * 5.7)) * smoothstep(0.5, 0.24, lumps.d + 0.3 * (n2 - 0.5)) * 0.85);
    skin *= mix(0.5, 1.0, smoothstep(0.0, 0.3, lumps.edge + 0.25 * vnoise(q3 * 5.0))) * (0.72 + 0.4 * smoothstep(0.0, 0.25, bits.edge)) * (0.7 + 0.6 * fbm(q3 * 9.0, 3));
    let rubble = smoothstep(0.02, 0.3, live) * (1.0 - smoothstep(0.35, 0.8, live)) * smoothstep(0.1, 0.25, bits.edge) * step(0.45, fract(bits.id * 3.3));
    albedo = mix(mix(white, vec3f(0.4, 0.35, 0.27) * (0.7 + 0.5 * bits.id), rubble * 0.8), skin, smoothstep(0.3, 0.7, live));
    let close = 1.0 - smoothstep(20.0, 60.0, dist);
    n = normalize(n + vec3f(lumps.off.x, 0.0, lumps.off.y) * smoothstep(0.3, 0.7, live) * close * 1.1 + vec3f(bits.off.x, 0.0, bits.off.y) * max(rubble, live * 0.5) * close * 0.7);
  }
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
  var causticGain = vec3f(0.0);
  if (under > 0.0 && level > -900.0) {
    // Seen from above, the colour lost on the way back up to the eye is folded in here too.
    let k = select(select(vec3f(0.9, 0.3, 0.22), COAST_K, u.shore.w > 0.0 && abs(level) < 0.05), SEA_K, u.sea.y > 0.5);
    let down = sunUnder();
    sunDir = down;
    sunKeep = exp(-k * under / max(down.y, 0.3));
    skyKeep = exp(-k * under * 1.2);
    causticGain = causticRGB(in.world, under) * 1.75;
    albedo *= wayUp(in.world, under, k);
  }

  let ndl = max(dot(n, sunDir), 0.0);
  // Sample outside the individual grid steps of a near-vertical face.
  // Limit the offset to avoid reaching across a narrow ravine.
  let receiver = in.world + select(n * (0.15 + wall * min(6.0, 1.1 * cell)), in.dn.xyz * min(3.0, 0.6 * cell), crag);
  let vis = shadowAt(receiver, 0.0012) * hillShade(p, in.world.y - loadBilinear(heightTex, mapUv(in.world)) + 0.5) * cloudShadow(in.world) * q.z * mix(1.0, cut3, wall);
  // Diffuse bounce from the opposite bank softens deep wall shadows.
  let sky = underCrowns(skyLight(n), p, 0.0) * nook * mix(0.35, 1.0, nook3) * (1.0 + 0.42 * wall);
  var col = albedo * (u.sunCol.rgb * ndl * vis * sunKeep * (vec3f(1.0) + causticGain) + sky * skyKeep);
  col += bare * (localLight(in.world, n) + fireLight(in.world, n)) + ember;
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
  let shine = wet * (0.65 - 0.4 * finish.rough) + puddle;
  if (shine > 0.01) {
    let nn = normalize(mix(n, vec3f(0.0, 1.0, 0.0), puddle));
    let fres = 0.03 + 0.97 * pow(1.0 - max(dot(nn, v), 0.0), 5.0);
    let h = normalize(v + u.sun.xyz);
    let spec = pow(max(dot(nn, h), 0.0), mix(40.0, 600.0, puddle)) * mix(0.4, 6.0, puddle);
    let reflSky = underCrowns(mix(skyLookup(reflect(-v, nn) + vec3f(0.0, 0.02, 0.0)), underCloud() * 1.6, u.windDir.w), p, 0.0);
    col = mix(col, reflSky, fres * shine * mix(0.45, 0.95, puddle));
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
    if (depth > 0.0) { o.world += waveShift(o.base.xz, level, depth, spacing * 3.0, 0) * smoothstep(0.0, 1.5, depth); }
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
// ---- The sea ----
// A swell that comes ashore: it bends round the coast, stands up over shallow ground, breaks and runs in as a bore.
// sim/shore.js works out where its crests are and explains the rules; waveShape there is the same as here.
@group(0) @binding(30) var swellTex: texture_2d<f32>;
@group(0) @binding(31) var swellSlope: texture_2d<f32>;
const SECOND_LENGTH = 0.58; const SECOND_HEIGHT = 0.5;
struct Breaker { lift: f32, rate: f32, thrown: f32, thrownRate: f32, broken: f32, height: f32, at: f32, front: f32, back: f32, curl: f32, over: f32 };
fn waveShape(turn: f32, offshore: f32, depth: f32, length1: f32) -> Breaker {
  let d = max(depth, 0.05);
  let grown = offshore * max(0.92, sqrt(sqrt(length1 * 0.055 / d))); let limit = 0.78 * d; let over = grown / limit;
  var o: Breaker; o.over = over;
  o.broken = smoothstep(0.85, 1.25, over);
  o.height = min(grown, limit * (1.0 - 0.35 * smoothstep(1.0, 2.4, over)));
  let shallow = 1.0 - smoothstep(0.03, 0.3, d / length1); let sharp = 1.0 + 4.5 * shallow; let lean = 0.62 * smoothstep(0.45, 1.05, over);
  o.front = PI * (1.0 - lean); o.back = 2.0 * PI - o.front;
  o.at = turn - 2.0 * PI * floor((turn + o.back) / (2.0 * PI));
  let rate = PI / select(o.back, o.front, o.at > 0.0); let w = o.at * rate;
  let half1 = max(0.5 + 0.5 * cos(w), 1e-5); let crest = pow(half1, sharp); let fall = -0.5 * sin(w) * sharp * pow(half1, sharp - 1.0) * rate;
  o.lift = o.height * (crest - 1.0 / sqrt(PI * sharp + 0.86)); o.rate = o.height * fall;
  o.curl = smoothstep(0.72, 1.0, over) * (1.0 - smoothstep(1.2, 1.7, over));
  o.thrown = o.height * o.curl * 0.8 * crest * crest * crest; o.thrownRate = o.height * o.curl * 2.4 * crest * crest * fall;
  return o;
}
struct Swell { phase: vec2f, reach: f32, shore: f32, slope: vec4f };
fn swellMap(xz: vec2f) -> Swell {
  let n = i32(u.region.y); let uv = clamp(mapUv(vec3f(xz.x, 0.0, xz.y)), vec2f(0.0), vec2f(1.0));
  let f = clamp(uv * f32(n) - 0.5, vec2f(0.0), vec2f(f32(n) - 1.001)); let i = vec2i(floor(f)); let w = f - floor(f);
  let m = mix(mix(textureLoad(swellTex, i, 0), textureLoad(swellTex, i + vec2i(1, 0), 0), w.x), mix(textureLoad(swellTex, i + vec2i(0, 1), 0), textureLoad(swellTex, i + vec2i(1, 1), 0), w.x), w.y);
  return Swell(m.xy, m.z, m.w, textureSampleLevel(swellSlope, smp, clamp(uv, vec2f(0.5 / f32(n)), vec2f(1.0 - 0.5 / f32(n))), 0.0));
}
// The lip thrown ahead of a steep crest: lipShape in sim/shore.js.
struct Lip { reach: f32, lift: f32, reachRate: f32, liftRate: f32, part: f32, out: f32 };
fn lipShape(ahead: f32, over: f32, height: f32) -> Lip {
  var o: Lip; o.out = clamp((over - ${LIP.from.toFixed(3)}) / ${LIP.fall.toFixed(3)}, 0.0, 1.0); let life = 1.0 - smoothstep(${LIP.done.toFixed(3)}, ${LIP.gone.toFixed(3)}, over);
  if (o.out <= 0.0 || life <= 0.0) { return o; }
  let wide = ${LIP.wide.toFixed(3)} * height; let m = (ahead - ${LIP.root.toFixed(3)} * height) / wide; o.part = exp(-m * m) * life; let rate = -2.0 * m / wide * o.part;
  let far = ${LIP.far.toFixed(3)} * height * o.out; let up = 0.25 * far; let down = ${LIP.down.toFixed(3)} * height * o.out * o.out;
  o.reach = far * o.part; o.lift = up * o.part - down * o.part * o.part; o.reachRate = far * rate; o.liftRate = (up - 2.0 * down * o.part) * rate;
  return o;
}
// One train of the swell at a point: which way it goes, radians to the metre, and the shape of its wave there.
struct Train { way: vec2f, k: f32, b: Breaker };
fn trainAt(xz: vec2f, m: Swell, depth: f32, j: i32) -> Train {
  let slope = select(m.slope.xy, m.slope.zw, j == 1); let k = max(length(slope), 1e-4); let long = u.shore.w * select(1.0, SECOND_LENGTH, j == 1);
  let turn = m.phase[j] - u.shore[j];
  // Waves come in sets, and no crest is the same height all along, so it breaks in one place first and peels away to the sides.
  let along = dot(xz, vec2f(-u.travel.w, u.travel.z)) / long;
  let swells = 0.5 + 0.95 * vnoise(vec2f(turn / (2.0 * PI) * 0.8 + f32(j) * 31.0, along * 0.7));
  let wobble = (vnoise(vec2f(along * 2.6, turn * 0.16 + f32(j) * 9.0)) - 0.5) * 0.9;
  return Train(slope / k, k, waveShape(turn + wobble, u.shore.z * m.reach * swells * select(1.0, SECOND_HEIGHT, j == 1), depth, long));
}
// Metres between the rings of the sea mesh at a point, and how well it can carry a lip of a wave this high.
fn seaGap(xz: vec2f) -> f32 { return length(xz - u.eye.xz) * max(log(u.sheet.w / u.sheet.z) / f32(seaRings - 1u), 2.0 * u.sheet.y / f32(seaSpokes - 1u)); }
fn lipKeep(gap: f32, height: f32) -> f32 { return 1.0 - smoothstep(0.3, 0.6, gap / max(height, 0.05)); }
struct Surf { shift: vec3f, slope: vec2f, fold: f32, lip: f32, out: f32, foam: f32, crest: f32, height: f32 };
fn surfAt(xz: vec2f, m: Swell, depth: f32, smallest: f32, gap: f32) -> Surf {
  var o: Surf;
  for (var j = 0; j < 2; j++) {
    let train = trainAt(xz, m, depth, j); let b = train.b; let way = train.way; let k = train.k;
    let keep = smoothstep(smallest, smallest * 2.0, 2.0 * PI / k);
    if (keep <= 0.0) { continue; }
    o.shift += vec3f(way.x * b.thrown, b.lift, way.y * b.thrown) * keep;
    o.slope += way * k * b.rate * keep; o.fold += k * b.thrownRate * keep;
    var whole = b.broken; var early = 1.0;
    if (j == 0) {
      let hold = lipKeep(gap, b.height) * keep; let l = lipShape(b.at / k, b.over, b.height);
      o.shift += vec3f(way.x * l.reach, l.lift, way.y * l.reach) * hold; o.slope += way * l.liftRate * hold; o.fold += l.reachRate * hold; o.lip = l.part * hold; o.out = l.out;
      // The wave stays clear until its lip lands. Until then only the torn edge of the lip is white.
      whole = mix(whole, smoothstep(1.17, 1.42, b.over), hold); early = 1.0 - hold;
      let streak = vnoise(vec2f(dot(xz, vec2f(-way.y, way.x)) * 5.0, l.part * 1.5));
      o.foam = max(o.foam, hold * smoothstep(0.5, 1.0, l.part + 0.35 * (streak - 0.5)) * smoothstep(0.15, 0.8, l.out));
      // Broken water is rough and tumbles along with the front.
      let rough = whole * hold * smoothstep(-0.9, 0.05, b.at) * (1.0 - smoothstep(0.7, 1.05, b.at / b.front));
      if (rough > 0.01) { let q = xz * 0.9 - way * u.shore.x * 0.5; o.shift.y += rough * b.height * 0.34 * (vnoise(q) + 0.55 * vnoise(q * 2.7 + 3.0) + 0.3 * vnoise(q * 6.1 + 8.0) - 0.75); }
    }
    let behind = max(-b.at, 0.0) / b.back;
    let roller = smoothstep(-0.5, 0.05, b.at) * (1.0 - smoothstep(0.55, 0.98, b.at / b.front));
    o.foam = max(o.foam, max(whole * max(roller, select(0.0, 0.9 * exp(-3.4 * behind), b.at < 0.0)), 0.8 * early * b.curl * smoothstep(-0.35, 0.1, b.at) * (1.0 - smoothstep(0.1, 0.5, b.at / b.front))) * keep);
    o.crest = max(o.crest, smoothstep(0.0, 0.7, b.lift / max(b.height, 0.05)) * keep * select(1.0, 0.5, j == 1));
    o.height = max(o.height, b.height);
  }
  return o;
}
// How high the last wave has run up the beach at this moment, in metres. x: height, y: 0 as it arrives, 1 when the next one does.
fn swashAt(xz: vec2f, m: Swell) -> vec2f {
  let turns = (u.shore.x - m.phase.x) / (2.0 * PI); let part = fract(turns);
  let along = dot(xz, vec2f(-u.travel.w, u.travel.z));
  let most = 0.42 * u.shore.z * m.reach * (0.45 + 1.0 * vnoise(vec2f(along / 19.0 + xz.x / 60.0, floor(turns) * 3.7)));
  return vec2f(most * sin(PI * pow(part, 0.62)), part);
}
override seaRings: u32 = 2; override seaSpokes: u32 = 2;
struct SOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) base: vec3f };
@vertex fn vsSea(@builtin(vertex_index) i: u32) -> SOut {
  let ring = f32(i / seaSpokes) / f32(seaRings - 1u); let spoke = f32(i % seaSpokes) / f32(seaSpokes - 1u) * 2.0 - 1.0;
  let turn = u.sheet.x + u.sheet.y * spoke; let r = u.sheet.z * pow(u.sheet.w / u.sheet.z, ring);
  let half1 = u.region.x * 0.5; let far = u.eye.xz + vec2f(sin(turn), -cos(turn)) * r; var xz = clamp(far, vec2f(-half1), vec2f(half1)); let gap = seaGap(xz);
  // A curling lip is thin. The mesh gathers toward the crest that throws it: eight times closer there, a little wider elsewhere.
  let start = -loadBilinear(heightTex, mapUv(vec3f(xz.x, 0.0, xz.y)));
  if (start > 0.05) {
    let train = trainAt(xz, swellMap(xz), start, 0); let b = train.b;
    let there = smoothstep(${(LIP.from - 0.14).toFixed(3)}, ${LIP.from.toFixed(3)}, b.over) * (1.0 - smoothstep(${LIP.gone.toFixed(3)}, ${(LIP.gone + 0.2).toFixed(3)}, b.over)) * lipKeep(gap, b.height);
    let off = b.at - ${LIP.root.toFixed(3)} * b.height * train.k; xz -= train.way * 0.88 * there * off * exp(-off * off / 1.44) / train.k;
  }
  var o: SOut;
  o.base = vec3f(xz.x, 0.0, xz.y); o.world = o.base;
  let m = swellMap(xz); let depth = -loadBilinear(heightTex, mapUv(o.base));
  if (depth > 0.0) {
    let s = surfAt(xz, m, depth, gap * 3.0, gap);
    o.world += s.shift + waveShift(xz, 0.0, depth, gap * 3.0, 2) * smoothstep(0.0, 1.5, depth);
  }
  o.world.y += swashAt(xz, m).x * (1.0 - smoothstep(0.15, 1.5, depth));
  // Beyond the beach the sheet dives under the land.
  o.world.y = mix(o.world.y, -3.0, smoothstep(60.0, 90.0, -m.shore));
  o.pos = u.viewProj * vec4f(o.world, 1.0);
  return o;
}
// Foam as a net that opens into holes as it ages. cover is the share of the water it hides, pixel the size of one there.
fn foamAt(p: vec2f, cover: f32, pixel: f32) -> f32 {
  if (cover <= 0.004) { return 0.0; }
  let bend = vec2f(vnoise(p * 0.7), vnoise(p * 0.7 + 17.0)) * 1.3;
  let big = cellAt(p * 0.62 + bend); let small = cellAt(p * 2.3 + bend * 2.0);
  // Bubbles gather along the edges of ever smaller cells. Thick foam closes over them, thin foam is a veil with holes.
  let fine = cellAt(p * 7.5 + bend * 5.0);
  let net = 0.36 * (1.0 - smoothstep(0.0, 0.5, big.edge)) + 0.3 * (1.0 - smoothstep(0.0, 0.5, small.edge)) + 0.2 * (1.0 - smoothstep(0.0, 0.5, fine.edge)) + 0.22 * vnoise(p * 1.4 + 9.0) + 0.12 * vnoise(p * 19.0);
  let near = 1.0 - smoothstep(0.1, 0.7, pixel);
  return mix(cover, smoothstep(0.95 - cover, 1.5 - cover * 0.9, net + 0.2) * 0.85 + 0.15 * cover, near) * smoothstep(0.0, 0.1, cover);
}
// Sea water takes the red out of light within a few metres; near a coast a little silt adds green.
@fragment fn fsSea(in: SOut) -> @location(0) vec4f {
  let edge0 = u.region.x * 0.5 - 0.01;
  if (max(abs(in.base.x), abs(in.base.z)) > edge0) { discard; }
  let ground = meshHeight(in.world.xz); let deep = in.world.y - ground;
  if (deep <= 0.0) { discard; }
  let m = swellMap(in.base.xz);
  if (m.shore < -80.0) { discard; }
  let p = in.base.xz; let toEye = u.eye.xyz - in.world; let dist = length(toEye); let v = toEye / dist;
  let still = -loadBilinear(heightTex, mapUv(in.base));
  // Waves shorter than a few pixels cannot be drawn one by one. Their slopes spread the sun's reflection instead.
  let pixel = dist * u.meteors[0].y / max(abs(v.y), 0.06); let smallest = max(0.25, pixel * 2.5);
  let s = surfAt(p, m, max(still, 0.05), smallest, seaGap(p));
  let chop = waveNormal(p, 0.0, max(still, 0.0), smallest, 2);
  let e = max(0.12, pixel * 0.7); let fade = 1.0 - smoothstep(0.15, 1.2, pixel);
  var fine = vec2f(0.0);
  if (fade > 0.0) { fine = vec2f(waveHeight(p + vec2f(e, 0.0), vec2f(0.0), 0.0) - waveHeight(p - vec2f(e, 0.0), vec2f(0.0), 0.0), waveHeight(p + vec2f(0.0, e), vec2f(0.0), 0.0) - waveHeight(p - vec2f(0.0, e), vec2f(0.0), 0.0)) * (0.2 / e) * fade * smoothstep(0.0, 0.4, deep); }
  let level = 1.0 + s.fold; var n = normalize(vec3f(chop.x / chop.y - s.slope.x - fine.x * 1.7, select(max(level, 0.15), level, s.lip > 0.02), chop.z / chop.y - s.slope.y - fine.y * 1.7));
  // Under the lip the sheet is seen from its other side.
  if (s.lip > 0.02 && dot(n, v) < 0.0) { n = -n; }
  if (u.sea.y > 0.5) {
    // From below, foam is a grey ceiling that lets some light through.
    let roof = foamAt(p - u.travel.xy * 0.5, clamp(s.foam, 0.0, 1.0), pixel);
    let light = u.sunCol.rgb * max(u.sun.y, 0.0) + skyLight(vec3f(0.0, 1.0, 0.0));
    return vec4f(mix(surfaceFromBelow(-v, in.world, n, max(u.sea.x - u.eye.y, 0.0)), light * vec3f(0.3, 0.42, 0.42), roof), 1.0);
  }
  // Slopes left out of the picture, after Cox and Munk (1954).
  let whole = 0.003 + 0.0051 * u.airflow.z; let spread = max(0.0025, whole * mix(0.16, 1.0, smoothstep(0.1, 12.0, pixel)));
  let facing = dot(n, v); let turned = sqrt(facing * facing + 0.4 * (1.0 - n.y * n.y) + spread * 1.5);
  let fres = 0.02 + 0.98 * pow(1.0 - min(turned, 1.0), 5.0);
  var r = reflect(-v, normalize(n + v * (turned - facing))); r.y = max(r.y, 0.02); r = normalize(r);
  let seen = cloudGlimpse(in.world, r); let refl = skyLookup(r) * seen.a + seen.rgb;
  let vis = shadowAt(in.world, 0.002) * hillShade(p, in.world.y - ground) * cloudShadow(in.world);
  let sunIn = u.sunCol.rgb * vis; let skyIn = skyLight(vec3f(0.0, 1.0, 0.0));
  let half2 = normalize(v + u.sun.xyz); let c = max(dot(n, half2), 1e-3); let tan2 = (1.0 - c * c) / (c * c);
  let glitter = min(exp(-tan2 / spread) / (PI * spread * c * c * c * c) * (0.02 + 0.98 * pow(1.0 - max(dot(v, half2), 0.0), 5.0)) / (4.0 * max(turned, 0.12)), 14.0) * step(0.0, u.sun.y);
  // Light scattered back by the water itself, and light that comes through a crest from behind.
  let lost = 1.0 - exp(-deep * COAST_K * 2.4);
  var body = vec3f(0.007, 0.056, 0.066) * lost * (sunIn * max(u.sun.y, 0.0) * 0.9 + skyIn);
  let through = pow(max(dot(-v, normalize(vec3f(u.sun.x, 0.12, u.sun.z))), 0.0), 3.0);
  body += vec3f(0.012, 0.16, 0.135) * s.crest * clamp(s.height * 0.8, 0.0, 1.0) * (sunIn * (0.03 + 0.3 * through) + skyIn * 0.14) * smoothstep(0.25, 1.0, length(s.slope) * 2.2 + through * 0.4);
  // A wave that stands over the level of the sea is a body of water seen edge on, clear but not empty.
  let steep = max(length(s.slope), s.lip); let stand = max(in.world.y + 0.3 * s.height, 0.0) * smoothstep(0.06, 0.4, steep) * smoothstep(0.25, 0.8, s.height); let solid = 1.0 - exp(-stand * mix(1.6, 4.2, smoothstep(0.15, 0.8, steep)));
  let glass = mix(vec3f(0.008, 0.085, 0.082), vec3f(0.03, 0.27, 0.215), clamp(s.crest * 0.75 + s.lip * 0.6, 0.0, 1.0)) * (sunIn * (0.16 + 0.5 * through + 0.22 * max(u.sun.y, 0.0)) + skyIn * 0.75);
  // Foam: from the breakers, the edge of the run-up, and whitecaps in a wind.
  let swash = swashAt(p, m); let shallows = 1.0 - smoothstep(0.1, 0.9, still);
  let rim = shallows * (smoothstep(0.075, 0.0, deep) * (1.0 - smoothstep(0.45, 0.8, swash.y)) + 0.42 * (1.0 - swash.y) * smoothstep(0.35, 0.05, deep));
  let gusty = u.airflow.z * gust(p); let caps = smoothstep(0.62, 0.2, chop.w - 0.25 * s.crest) * smoothstep(5.0, 13.0, gusty) * 0.8;
  let foam = foamAt(p - u.travel.xy * 0.5, clamp(max(max(s.foam, rim), caps), 0.0, 1.0), pixel) * smoothstep(0.0, 0.02, deep);
  // Heaps of bubbles catch the light on one side.
  var heap = vec2f(0.0); let hp = p - u.travel.xy * 0.5 - vec2f(u.shore.x * 0.3, 0.0); let hn = 1.0 - smoothstep(0.05, 0.6, pixel);
  if (foam > 0.03 && hn > 0.0) { for (var o = 0; o < 3; o++) { let f = 1.7 * pow(2.6, f32(o)); let q = hp * f; let h0 = vnoise(q); heap += vec2f(vnoise(q + vec2f(0.25, 0.0)) - h0, vnoise(q + vec2f(0.0, 0.25)) - h0) * vec2f(2.6, 2.6); } }
  let hills = normalize(n + vec3f(-heap.x, 0.5, -heap.y) * hn);
  let bubbles = 0.72 + 0.28 * vnoise(p * 5.0) + 0.2 * (vnoise(p * 13.0) - 0.5) * (1.0 - smoothstep(0.02, 0.1, pixel));
  let white = 0.82 * bubbles * (sunIn * (0.16 + 0.95 * max(dot(hills, u.sun.xyz), 0.0)) + skyIn * (0.72 + 0.28 * hills.y));
  let hold1 = solid * (1.0 - fres); let cover = clamp(fres + hold1 + foam * (1.0 - fres - hold1), 0.0, 1.0); let thin = smoothstep(0.0, 0.05, deep);
  let col = (refl * fres + mix(body, glass, solid) * (1.0 - fres) + u.sunCol.rgb * vis * glitter) * (1.0 - foam) * thin + white * foam;
  return vec4f(col, mix(foam, cover, thin));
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
  // With a map of the swell the sea has a mesh of its own (vsSea).
  if (in.base.y < -900.0 || (u.shore.w > 0.0 && abs(in.base.y) < 0.03)) { discard; }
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
  // Seen along the surface a pixel covers more of it, and waves shorter than that would only flicker.
  let v = normalize(u.eye.xyz - in.world);
  let wn = waveNormal(p, in.base.y, waveD, max(0.25, dist * max(0.004, 0.0022 / max(abs(v.y), 0.03))), 0);
  let n = normalize(wn.xyz + vec3f(-hx * 2.2 * fade, 0.0, -hz * 2.2 * fade));
  // The far side of a ripple is hidden by its near side. A slope that turns away is bent back toward the eye by as
  // much as the water tilts there, so it does not mirror the horizon in full. Flat water is left alone.
  let facing = dot(n, v); let turned = sqrt(facing * facing + 0.64 * (1.0 - n.y * n.y));
  let fres = 0.02 + 0.98 * pow(1.0 - min(turned, 1.0), 5.0);
  var r = reflect(-v, normalize(n + v * (turned - facing)));
  r.y = max(r.y, 0.02);
  var refl = skyLookup(normalize(r));
  // Clouds show in the water too.
  let seen = cloudGlimpse(in.world, normalize(r));
  refl = refl * seen.a + seen.rgb;
  let vis = shadowAt(in.world, 0.002) * hillShade(p, in.world.y - ground) * cloudShadow(in.world);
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

// How far the sea floor stands above the floor round it, 17 m away. Coral grows on what stands clear of the sand (reefLife in ground.js).
fn reefProud(xz: vec2f) -> f32 {
  let r = 17.0; let d = 12.0;
  return mapUnder(heightTex, xz) - 0.125 * (mapUnder(heightTex, xz + vec2f(r, 0.0)) + mapUnder(heightTex, xz - vec2f(r, 0.0)) + mapUnder(heightTex, xz + vec2f(0.0, r)) + mapUnder(heightTex, xz - vec2f(0.0, r))
    + mapUnder(heightTex, xz + vec2f(d, d)) + mapUnder(heightTex, xz - vec2f(d, d)) + mapUnder(heightTex, xz + vec2f(d, -d)) + mapUnder(heightTex, xz + vec2f(-d, d)));
}
// Rich natural Indo-Pacific coral reef diversity: warm ochres, rose/pink acropora, violet staghorn, amber brain coral, turquoise tips.
fn coralHue(own: f32) -> vec3f {
  var hues = array<vec3f, 10>(
    vec3f(0.68, 0.42, 0.20), vec3f(0.76, 0.34, 0.32), vec3f(0.78, 0.58, 0.20), vec3f(0.48, 0.32, 0.62), vec3f(0.72, 0.42, 0.50),
    vec3f(0.24, 0.52, 0.48), vec3f(0.62, 0.34, 0.22), vec3f(0.28, 0.44, 0.68), vec3f(0.78, 0.46, 0.36), vec3f(0.56, 0.52, 0.28)
  );
  return hues[min(u32(own * 10.0), 9u)];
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
  if (beastly(in.misc.x)) { o.col = in.col * mix(0.55, 1.35, in.turn.z) * mix(vec3f(1.08, 1.0, 0.88), vec3f(1.0), in.turn.z); }
  if (in.misc.x == -2.0 && in.misc.y < 2.0) {
    // Blades take the colour of the ground they grow on: straw where it is dry.
    let straw = 1.0 - smoothstep(0.2, 0.62, textureSampleLevel(miscTex, smp, mapUv(in.place.xyz), 0.0).r + (tint - 0.5) * 0.3);
    o.col = mix(o.col, vec3f(0.35, 0.305, 0.175) * (0.5 + 3.4 * dot(in.col, vec3f(0.3, 0.5, 0.2))), straw * 0.8);
  }
  // Stony corals: each thicket has its hue, and each colony its shade of it.
  if ((in.misc.x == -7.0 || in.misc.x == -27.0 || in.misc.x == -34.0) && in.misc.y < 0.01) {
    let bed = floor((in.place.xz + 3.0 * vnoise(in.place.xz * 0.2)) / 6.0); let own = hash2(in.place.xz * 7.3);
    let hue = coralHue(mix(hash2(bed + 31.0), own, step(0.7, fract(own * 7.0)))); let light = clamp(dot(in.col, vec3f(0.3, 0.55, 0.15)) / 0.42, 0.5, 1.9);
    o.col = mix(in.col, hue * light, 0.86) * (0.75 + 0.5 * fract(own * 13.0));
  }
  // Bent blades turn their pale undersides to the sky, so gusts show as light running over a meadow.
  if (in.misc.x == -2.0 && in.misc.y < 2.0) { o.col *= 1.0 + 0.6 * clamp(u.weather.z * 1.6, 0.0, 1.0) * clamp(gust(in.place.xz) - 0.9, -0.35, 0.9) * smoothstep(0.02, 0.3, in.pos.y); let winter = clamp(u.eyes.w * 0.5, 0.0, 1.0); o.col = mix(o.col, vec3f(0.33, 0.265, 0.14) * (0.4 + 2.6 * dot(in.col, vec3f(0.3, 0.5, 0.2))), winter * 0.75); }
  let turned = autumnOf(in);
  o.down = turned.y; o.own = in.col.rg;
  if (beastly(in.misc.x)) { o.down = in.turn.w; o.own = vec2f(select(in.pos.z, in.nrm.y, in.misc.z > 1.5 && in.misc.z < 4096.0), 0.0); }
  if (turned.x > 0.0) {
    let hue = fract(tint * 7.31);
    let gold = mix(mix(vec3f(0.42, 0.27, 0.035), vec3f(0.42, 0.14, 0.03), smoothstep(0.35, 0.6, hue)), vec3f(0.3, 0.045, 0.025), smoothstep(0.75, 0.9, hue));
    let bright = dot(in.col, vec3f(0.3, 0.5, 0.2)) / 0.11;
    o.col = mix(o.col, gold * clamp(bright, 0.4, 1.7), turned.x * 0.92);
  }
  // Haze, sky light and cloud shadow change slowly, so they are worked out per corner, not per pixel.
  o.sky = underCrowns(skyLight(o.nrm), o.world.xz, o.world.y - loadBilinear(heightTex, mapUv(o.world)));
  o.misc = vec3f(in.misc.x, cloudShadow(in.place.xyz) * hillShade(in.place.xz, 4.0), select(select(shadeOf(in.misc.z), leafShade(in.misc.z), bladeTile(in.misc.x)), puffLife(in), in.misc.x == -9.0));
  return o;
}
@fragment fn fsPlant(in: POut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let tex = textureSample(leafTex, smp, in.uv);
  let fw = fwidth(in.uv);
  let ux = dpdx(in.uv); let uy = dpdy(in.uv); let dpx = dpdx(in.world); let dpy = dpdy(in.world);
  // The tile code is the same at every corner, but interpolation can leave it a hair off.
  let tile = round(in.misc.x); let hide = tile == -26.0;
  // Leaves smaller than a pixel are drawn as clumps a few pixels wide. The size goes in steps of
  // two and the pattern is fixed to the plant, so it holds still as the eye moves (after Wyman and McGuire 2017).
  let foot = fwidth(in.world); let pixel = max(max(foot.x, foot.y), max(foot.z, 1e-4));
  let coarse = exp2(floor(log2(0.42 / pixel)));
  let speck = hash2(floor(in.world.xz * coarse) + floor(in.world.y * coarse) * vec2f(7.0, 13.0));
  if (hiddenTree(in.fade, in.pos.xy)) { discard; }
  let leaf = tile >= -0.5;
  let ragged = smoothstep(2.0, 4.5, log2(max(fw.x * 2048.0, fw.y * 1024.0)));
  if (leaf && tex.a < mix(0.42, 0.12 + 0.72 * speck, ragged)) { discard; }
  if (!hide && fallen(tile, in.uv, in.own, in.world, in.down)) { discard; }
  var fur = Fur(1.0, 0.5, 0.5, 0.0);
  if (hide && in.misc.z > 1.5 && in.down >= 1.0) { discard; }
  if (hide && in.misc.z < 1.5) {
    let sh = select(0.0, shellOf(in.down), in.down >= 1.0);
    if (isHairCard(in.misc.x)) {
      if (sh > 0.0 || cardMask(in.uv, in.own.x * 19.0 + in.world.y * 7.0) < 0.42) { discard; }
    } else {
      fur = furAt(vec3f(in.uv, in.own.x), normalize(in.nrm + vec3f(0.0, 1e-5, 0.0)), hairOf(in.misc.x), sh, max(fw.x, fw.y));
      if (sh > 0.0 && fur.cover < 0.02) { discard; }
    }
  }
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
  var n = normalize(in.nrm + vec3f(0.0, 1e-5, 0.0));
  var albedo = in.col;
  // Fallen blocks are of the same sandstone as the canyon they came from.
  if (round(in.misc.x) == -3.0) { albedo *= mix(vec3f(1.0), vec3f(1.55, 0.95, 0.66), u.eyes.y); }
  if (leaf) { albedo *= tex.rgb * 2.5 * mix(1.0, 0.68 + 0.64 * fract(speck * 7.3), ragged * 0.8); albedo = mix(albedo, vec3f(dot(albedo, vec3f(0.3, 0.55, 0.15))) * vec3f(1.05, 1.0, 0.7), 0.28); }
  else if (blade) {
    // Pale veins, a darker rim, blotches that differ leaf to leaf, and a paler,
    // greyer underside.
    // Keep pigment anchored to the blade as it moves.
    let pigment = in.uv * vec2f(4.0, 8.0) + in.col.rg * 97.0;
    let blot = vnoise(pigment) + (vnoise(pigment * 4.7) - 0.5) * 0.45 * (1.0 - smoothstep(0.01, 0.06, fw.y));
    albedo *= (0.82 + 0.36 * blot) * (1.0 - 0.28 * cut.rim);
    albedo = mix(albedo, albedo * vec3f(1.5, 1.55, 1.05) + vec3f(0.01, 0.012, 0.0), cut.vein * 0.55);
    // The smallest veins make a net, and the skin swells between them. Old leaves are nibbled and spotted.
    let close = 1.0 - smoothstep(0.004, 0.022, fw.y);
    if (close > 0.0 && tile != -21.0 && tile != -23.0 && tile != -24.0) {
      let net = cellAt(in.uv * vec2f(9.0, 21.0) + in.col.rg * 53.0);
      albedo *= 1.0 + close * (0.20 * (1.0 - smoothstep(0.02, 0.10, net.edge)) - 0.10 * net.d);
      let spot = cellAt(in.uv * vec2f(2.3, 4.1) + in.col.rg * 171.0);
      albedo = mix(albedo, vec3f(0.12, 0.075, 0.03), 0.8 * close * smoothstep(0.16 * fract(spot.id * 7.0), 0.0, spot.d) * step(0.72, spot.id));
    }
    // The blade as it is bent now, not as it grew, so light plays over it as it moves.
    let bent1 = normalize(cross(dpx, dpy)); n = normalize(mix(n, bent1 * sign(dot(bent1, n) + 1e-5), 0.55));
    let det = ux.x * uy.y - ux.y * uy.x; let up1 = (dpy * ux.x - dpx * uy.x) * sign(det); let across1 = (dpx * uy.y - dpy * ux.y) * sign(det);
    let alongLeaf = up1 / max(length(up1), 1e-9); let sideLeaf = across1 / max(length(across1), 1e-9);
    n = normalize(n + alongLeaf * cut.tilt * 0.32 - sideLeaf * sign(in.uv.x) * cut.vein * 0.25 * close);
    // Pale with hairs and air spaces while green. A turned leaf is nearly the same colour on both sides.
    if (!front) { let turned = clamp(u.eyes.w, 0.0, 1.0); albedo = mix(albedo, vec3f(dot(albedo, vec3f(0.3, 0.5, 0.2))), 0.3 - 0.2 * turned) * mix(1.35, 1.0, turned); }
  }
  else if (tile == -2.0 && in.uv.y >= 2.0) {
    // Seaweed: a wrinkled, leathery blade, thin enough to glow, with pale crusts of small animals on the old parts.
    let near = 1.0 - smoothstep(0.004, 0.02, pixel); let q1 = vec2f(in.uv.x, in.uv.y * 14.0);
    let fold = vnoise(q1 * vec2f(5.0, 0.8)) + 0.5 * vnoise(q1 * vec2f(13.0, 2.0)); let lace = cellAt(q1 * vec2f(16.0, 11.0));
    albedo *= 0.62 + 0.5 * fold; n = normalize(n + normalize(cross(n, vec3f(0.0, 1.0, 0.01))) * (vnoise(q1 * vec2f(5.0, 0.8) + vec2f(0.4, 0.0)) - vnoise(q1 * vec2f(5.0, 0.8))) * 2.2);
    let crust = smoothstep(0.7, 0.78, fbm(q1 * vec2f(0.9, 0.35) + in.col.rg * 57.0, 3)); albedo = mix(albedo, vec3f(0.42, 0.4, 0.33) * mix(1.0, 0.55 + 0.7 * smoothstep(0.05, 0.25, lace.edge), near), crust * 0.7);
  }
  else if (tile == -2.0 && in.uv.y <= 1.01) {
    // Grass has straight veins side by side, a pale midrib, and tips that dry first.
    let near = 1.0 - smoothstep(0.03, 0.14, fw.x);
    albedo *= 1.0 + near * (0.16 * cos(in.uv.x * 34.0) + 0.35 * (1.0 - smoothstep(0.02, 0.1, abs(in.uv.x))) - 0.12);
    let id = hash2(in.col.rg * 91.0 + floor(in.world.xz * 3.0));
    albedo = mix(albedo, vec3f(0.3, 0.235, 0.11) * (0.6 + 0.6 * id), 0.75 * smoothstep(0.72 + 0.3 * id, 1.05, in.uv.y));
    n = normalize(n + normalize(cross(n, vec3f(0.0, 1.0, 0.01))) * in.uv.x * 0.35 * near);
  }
  else if (tile == -32.0) {
    // Moss between its shoots: a deep pile of fine points, darker toward the ground.
    let tuft = cellAt(in.world.xz * 230.0 + in.world.y * 90.0); let near = 1.0 - smoothstep(0.0012, 0.005, pixel);
    albedo *= mix(1.0, 0.35 + 1.1 * smoothstep(0.75, 0.05, tuft.d) * (0.7 + 0.6 * tuft.id), near) * (0.75 + 0.5 * vnoise(in.world.xz * 23.0));
    n = normalize(n + vec3f(tuft.off.x, 0.0, tuft.off.y) * near * 0.9);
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
    // Far off the pattern is finer than a pixel, so clumps as wide as a few pixels take over.
    let beyond = smoothstep(0.03, 0.14, pixel);
    let cover = mix(0.45 * id + 0.55 * sprig, 0.35 * sprig + 0.65 * speck, beyond);
    if (cover < 0.12 + 0.62 * smoothstep(0.3, 0.95, rim)) { discard; }
    // Twigs carry their leaves in tufts: each tuft leans its own way and shades the ones below.
    let tuft = vec3f(vnoise(in.world.yz * 3.4), vnoise(in.world.xz * 3.4 + 5.0), vnoise(in.world.xy * 3.4 + 9.0)) - 0.5;
    n = normalize(n + off * 1.1 + tuft * 1.5);
    albedo *= (0.62 + 0.8 * id) * mix(0.35, 1.0, smoothstep(0.02, 0.2, edge)) * (0.6 + 1.0 * sprig);
    albedo = mix(albedo, in.col * (0.55 + 0.9 * fract(speck * 5.1)) * (0.65 + 0.7 * sprig), beyond * 0.7);
    albedo = mix(albedo, vec3f(dot(albedo, vec3f(0.3, 0.55, 0.15))) * vec3f(1.05, 1.0, 0.7), 0.28);
    n = normalize(n + (vec3f(speck, fract(speck * 3.7), fract(speck * 9.1)) - 0.5) * beyond * 1.1);
    albedo = mix(albedo, albedo * vec3f(1.25, 1.15, 0.6), step(0.85, fract(id * 7.7)) * 0.5);
  }
  else if (tile == -1.0) {
    // Bark, drawn once round the trunk (materials.js), with moss climbing from the foot on the shaded side.
    var at = vec2f(in.uv.x * 0.5, in.uv.y / ${TILE_M}.0); let gx = ux * vec2f(0.5, 1.0 / ${TILE_M}.0); let gy = uy * vec2f(0.5, 1.0 / ${TILE_M}.0);
    // Near the eye the ridges stand out from the furrows: walk the line of sight down through the bark
    // to where it meets the height drawn on it, then look toward the sun from there.
    let near = 1.0 - smoothstep(0.004, 0.014, pixel); var sunny = 1.0;
    if (near > 0.0) {
      let det = gx.x * gy.y - gx.y * gy.x; let T = (dpx * gy.y - dpy * gx.y) / det; let B = (dpy * gx.x - dpx * gy.x) / det;
      let per = vec2f(1.0 / max(dot(T, T), 1e-6), 1.0 / max(dot(B, B), 1e-6)); let deepest = min(0.045, length(T) * 0.035) * near;
      let look = normalize(u.eye.xyz - in.world); let slide = vec2f(dot(look, T), dot(look, B)) * per * deepest / max(dot(look, n), 0.25);
      var depth = 0.0; var last = 0.0; var under = 0.0; var before = 0.0;
      for (var i = 0; i < 12; i++) {
        under = 1.0 - textureSampleGrad(materials, smp, at - slide * depth, 10 + SKINS, gx, gy).a;
        if (depth >= under) { break; }
        last = depth; before = under - depth; depth += 1.0 / 12.0;
      }
      depth = mix(last, depth, clamp(before / max(before + depth - under, 1e-4), 0.0, 1.0)); at -= slide * depth;
      let beam = vec2f(dot(u.sun.xyz, T), dot(u.sun.xyz, B)) * per * deepest / max(dot(u.sun.xyz, n), 0.2);
      for (var i = 1; i < 6; i++) { let k = f32(i) / 6.0 * depth; sunny = min(sunny, 1.0 - 4.0 * ((depth - k) - (1.0 - textureSampleGrad(materials, smp, at + beam * k, 10 + SKINS, gx, gy).a)) ); }
      sunny = clamp(sunny, 0.0, 1.0);
    }
    let s = vec4f(textureSampleGrad(materials, smp, at, 10, gx, gy)); let t = textureSampleGrad(materials, smp, at, 10 + SKINS, gx, gy);
    let round = normalize(cross(vec3f(0.0, 1.0, 0.001), n)); let axis = cross(n, round); let tilt = t.xy * 2.0 - 1.0;
    let smoothN = n; albedo *= s.rgb * s.rgb / ${BARK_MEAN} * (0.35 + 0.65 * t.z) * mix(0.45, 1.0, sunny); n = normalize(n + (round * tilt.x + axis * tilt.y) * 1.1);
    // Lichen: pale crusts that grow outward in rounds, on the side the rain comes from and where light gets in.
    let grain = vnoise(at * vec2f(420.0, 700.0)); let rim1 = 0.5 * vnoise(at * vec2f(70.0, 120.0)) + 0.25 * grain;
    let crust = cellAt(at * vec2f(7.0, 12.0)); let spread1 = 0.1 + 0.3 * fract(crust.id * 9.1);
    let lichen = step(0.66, crust.id) * smoothstep(spread1 + 0.05, spread1 - 0.05, length(crust.off) + 0.35 * (rim1 - 0.37)) * (0.45 + 0.55 * smoothstep(0.2, 0.5, t.a)) * step(u.sea.y, 0.5);
    albedo = mix(albedo, mix(vec3f(0.22, 0.25, 0.19), vec3f(0.29, 0.26, 0.08), step(0.93, crust.id)) * (0.55 + 0.7 * grain), lichen * 0.7);
    n = normalize(mix(n, smoothN + (grain - 0.5) * 0.7 * round, lichen * 0.35));
    let climb = in.world.y - loadBilinear(heightTex, mapUv(in.world)); let wetland = textureSampleLevel(miscTex, smp, mapUv(in.world), 0.0).r;
    let green = smoothstep(0.42, 0.72, fbm(vec2f(in.world.x + in.world.z, in.world.y) * 2.1, 3) + 0.35 * exp(-climb * 1.3) + 0.25 * (n.z * 0.7 - n.x * 0.5) - 0.12) * smoothstep(0.4, 0.75, wetland) * exp(-climb * 0.16) * step(u.sea.y, 0.5);
    if (green > 0.01) { let m = skinAt(select(in.world.xy, in.world.zy, abs(n.x) > abs(n.z)), 8, ux, uy); albedo = mix(albedo, m.c * 0.9, green * smoothstep(0.2, 0.6, m.h + green * 0.6)); }
  }
  else if (tile == -29.0 || tile == -30.0) {
    // A dead trunk. Bark drops off in sheets and shows the wood, which softens and breaks into cubes. Moss covers what faces up.
    let at = vec2f(in.uv.x * 0.5, in.uv.y / ${TILE_M}.0); let rot = tile == -30.0;
    let peel = select(smoothstep(0.52, 0.6, fbm(vec2f(in.uv.x * 2.0, in.uv.y * 0.9) + in.own * 9.0, 3)), 1.0, rot);
    let s1 = textureSampleGrad(materials, smp, at, 10, ux * 0.5, uy * 0.5); let t1 = textureSampleGrad(materials, smp, at, 10 + SKINS, ux * 0.5, uy * 0.5);
    let s2 = textureSampleGrad(materials, smp, at, 11, ux * 0.5, uy * 0.5); let t2 = textureSampleGrad(materials, smp, at, 11 + SKINS, ux * 0.5, uy * 0.5);
    let s = mix(s1.rgb * s1.rgb, s2.rgb * s2.rgb * select(1.7, 1.15, rot), peel); let t = mix(t1, t2, peel); let tilt = t.xy * 2.0 - 1.0; let up = n.y;
    let round = normalize(cross(vec3f(0.31, 0.2, 0.93), n)); albedo *= s / ${BARK_MEAN} * (0.35 + 0.65 * t.z); n = normalize(n + (round * tilt.x + cross(n, round) * tilt.y) * 0.9);
    let wetland = textureSampleLevel(miscTex, smp, mapUv(in.world), 0.0).r;
    let green = smoothstep(0.35, 0.8, up * 0.75 + 0.7 * (fbm(in.world.xz * 2.3 + in.world.y, 3) - 0.5) + select(-0.45, -0.04, rot)) * smoothstep(0.35, 0.65, wetland);
    if (green > 0.01) { let gx = dpx.xz / ${TILE_M}.0; let gy = dpy.xz / ${TILE_M}.0; let m = skinAt(in.world.xz + vec2f(in.world.y * 0.6, 0.0), 8, gx, gy); let k = smoothstep(0.15, 0.5, green * 1.2 + 0.4 * (m.h - 0.5)); albedo = mix(albedo, m.c, k); n = normalize(mix(n, normalize(vec3f(m.tilt.x, 1.0, m.tilt.y) + in.nrm), k * 0.6)); }
  }
  else if (tile == -31.0) { albedo *= 0.86 + 0.28 * vnoise(in.world.xz * 260.0 + in.world.y * 310.0); }
  else if (tile == -4.0) {
    // Birch: papery white rolls with dark breathing pores across them, peeling to pink, and black and cracked at the foot.
    let climb = in.world.y - loadBilinear(heightTex, mapUv(in.world)); let q = vec2f(in.uv.x * 2.0, in.world.y * 1.4);
    let pores = smoothstep(0.7, 0.76, fbm(q * vec2f(1.6, 16.0), 2)); let sheet = fbm(q * vec2f(1.1, 3.7) + 7.0, 4); let peel = smoothstep(0.56, 0.6, sheet); let lines = vnoise(q * vec2f(3.0, 70.0));
    // Rows of breathing pores: thin dark dashes across the bark, some short, some a hand wide. Rolls of loose paper cast a line of shade.
    let near = 1.0 - smoothstep(0.002, 0.01, pixel); let row = q.y * 46.0; let lane = floor(row); let own = hash2(vec2f(lane, 3.0)); let dash = cellAt(vec2f(q.x * mix(3.0, 8.0, own) + own * 17.0, lane + 0.5)); 
    let wide1 = 0.12 + 0.34 * fract(dash.id * 13.1); let lens = 1.0 - (dash.off.x * dash.off.x) / (wide1 * wide1);
    let breath = smoothstep(0.0, 0.5, lens - pow(abs(fract(row) - 0.5) * (4.2 + 3.0 * vnoise(q * vec2f(50.0, 9.0))), 2.0)) * step(0.66, fract(dash.id * 7.3)) * near;
    let curl = smoothstep(0.535, 0.558, sheet) * (1.0 - peel); albedo *= 1.0 - 0.55 * curl; albedo = mix(albedo, vec3f(0.12, 0.085, 0.06), breath * 0.75);
    albedo *= 1.0 + near * 0.16 * (vnoise(q * vec2f(9.0, 420.0)) - 0.5); n = normalize(n + vec3f(0.0, 0.8 * curl - 0.5 * breath * (fract(row) - 0.5), 0.0));
    albedo *= mix(vec3f(1.0), vec3f(1.0, 0.76, 0.6), peel * 0.7) * (0.84 + 0.2 * lines) * (0.9 + 0.2 * fbm(q * 5.0, 3)); albedo = mix(albedo, vec3f(0.05, 0.043, 0.038), pores * 0.92);
    let foot = smoothstep(0.9, 0.1, climb + 0.8 * (vnoise(q * 3.0) - 0.5)); let at = vec2f(in.uv.x * 0.5, in.world.y / ${TILE_M}.0); let s = textureSampleGrad(materials, smp, at, 10, dpx.xy * 0.5, dpy.xy * 0.5);
    albedo = mix(albedo, s.rgb * s.rgb * 0.45, foot); n = normalize(n + vec3f(0.0, (lines - 0.5) * 0.35, 0.0));
  }
  else if (tile == -5.0) { // Rings of old leaf scars, uneven and cracked down their length.
    let ring = fract(in.uv.y * 5.4 + 0.25 * vnoise(vec2f(in.uv.x * 9.0, in.uv.y * 3.0))); albedo *= (0.84 + 0.2 * smoothstep(0.0, 0.16, ring) * smoothstep(1.0, 0.5, ring)) * (0.82 + 0.36 * vnoise(vec2f(in.uv.x * 60.0, in.uv.y * 5.0))) * (0.9 + 0.2 * vnoise(in.uv * vec2f(3.0, 1.1))); }
  else if (tile == -6.0) { albedo *= 0.62 + 0.45 * abs(sin(in.uv.x * PI * 5.0)); }
  else if (tile == -7.0 || tile == -27.0 || tile == -28.0 || tile == -34.0) {
    // Living skin of the reef, laid on from three sides so it runs unbroken round every form.
    var w = pow(abs(n), vec3f(4.0)); w /= (w.x + w.y + w.z);
    let brain = tile == -27.0; let porous = tile == -28.0;
    // Coral cups are a centimetre or so across; the pores of a sponge are finer and uneven.
    let scale = select(select(75.0, 60.0, porous), 32.0, brain);
    let near = 1.0 - smoothstep(0.25, 0.9, pixel * scale);
    let q = in.world * scale;
    if (brain) {
      // Valleys wind between ridges at one spacing, the way brain coral grows.
      let p = in.world * 26.0;
      let bend = vec3f(vnoise(p.yz + 3.0), vnoise(p.zx + 7.0), vnoise(p.xy + 11.0)) * 5.0;
      let a = p.x * 5.1 + p.z * 2.3 + bend.x * 2.2 + bend.y; let b = p.y * 5.3 - p.x * 1.9 + p.z * 3.7 + bend.z * 2.2;
      let ridge = sin(a + 1.6 * sin(b * 0.7)) * mix(0.35, 1.0, near);
      let slope = cos(a + 1.6 * sin(b * 0.7)) * near;
      let septa = 0.5 + 0.5 * sin(b * 9.5 + a * 3.2);
      albedo *= mix(vec3f(0.36, 0.56, 0.34), vec3f(1.42, 1.24, 1.02) * (0.9 + 0.2 * septa * near), smoothstep(-0.68, 0.58, ridge));
      n = normalize(n - slope * 0.62 * normalize(vec3f(5.1, 1.0, 2.3)));
    } else if (tile == -34.0) {
      // A thicket of short upright branches seen from above: pale tips, and dark gaps between them.
      let seen = 1.0 - smoothstep(0.012, 0.05, pixel); let b1 = cellAt(in.uv * 21.0); let b2 = cellAt(in.uv * 47.0 + 5.0);
      let tip = smoothstep(0.5, 0.12, b1.d); let gap = smoothstep(0.02, 0.24, b1.edge) * (0.7 + 0.3 * smoothstep(0.0, 0.25, b2.edge));
      albedo *= mix(0.82, (0.22 + 0.78 * gap) * (0.8 + 0.75 * tip * tip), seen);
      n = normalize(n - vec3f(b1.off.x, 0.0, b1.off.y) * seen * 1.5 - vec3f(b2.off.x, 0.0, b2.off.y) * seen * 0.4);
    } else {
      let cx = cellAt(q.zy); let cy = cellAt(q.xz); let cz = cellAt(q.xy);
      let d = cx.d * w.x + cy.d * w.y + cz.d * w.z;
      let off = vec3f(0.0, cx.off.y, cx.off.x) * w.x + vec3f(cy.off.x, 0.0, cy.off.y) * w.y + vec3f(cz.off.x, cz.off.y, 0.0) * w.z;
      let rim = smoothstep(0.16, 0.34, d) * (1.0 - smoothstep(0.42, 0.7, d));
      let cup = 1.0 - smoothstep(0.1, 0.26, d);
      albedo *= 1.0 + near * (select(0.55, 0.15, porous) * rim - select(0.35, 0.7, porous) * cup - 0.1);
      n = normalize(n + off * near * select(0.9, 0.6, porous) * (cup + 0.6 * rim));
      // By a coral cup's rim the polyp holds out a ring of clear arms with pale tips, some spread and some drawn in.
      let close = (1.0 - smoothstep(0.02, 0.09, pixel * scale)) * select(1.0, 0.0, porous);
      if (close > 0.01) {
        var c1 = cy; if (w.x > w.y && w.x > w.z) { c1 = cx; } else if (w.z > w.y) { c1 = cz; }
        let turn1 = atan2(c1.off.y, c1.off.x) + c1.id * 6.0 + 0.25 * sin(u.eye.w * 0.9 + c1.id * 40.0); let out1 = 0.2 + 0.34 * smoothstep(0.1, 0.7, fract(c1.id * 7.7 + 0.03 * sin(u.eye.w * 0.3 + c1.id * 60.0)));
        let arm = smoothstep(0.55, 0.85, cos(turn1 * 12.0) * 0.5 + 0.5) * smoothstep(0.1, 0.16, c1.d) * smoothstep(out1, out1 - 0.05, c1.d); let bead1 = arm * smoothstep(out1 - 0.12, out1 - 0.05, c1.d); let mouth = smoothstep(0.1, 0.05, c1.d);
        albedo = mix(albedo, in.col * 0.7 + vec3f(0.16, 0.15, 0.1), arm * close * 0.8); albedo = mix(albedo, vec3f(0.6, 0.62, 0.5), bead1 * close * 0.7); albedo *= 1.0 - 0.6 * mouth * close;
      }
    }
    // Growing tips and rims are pale. Older faces carry algae, and pink crust where they have died back.
    let patchA = fbm(in.world.xz * 3.1 + in.world.y * 2.3, 3); let patchB = fbm(in.world.zy * 2.7 + in.world.x * 1.9 + 5.0, 3);
    albedo *= 0.72 + 0.56 * patchA;
    let old = smoothstep(0.55, 0.72, patchB) * (1.0 - smoothstep(-0.2, 0.8, n.y) * 0.6);
    albedo = mix(albedo, mix(vec3f(0.13, 0.13, 0.06), vec3f(0.36, 0.17, 0.2), step(0.5, patchA)) * (0.7 + 0.6 * patchA), old * 0.65);
    albedo += in.col * 0.22 * pow(1.0 - abs(dot(n, normalize(u.eye.xyz - in.world))), 2.5);
  }
  else if (tile == -3.0) {
    let grain = fbm(in.world.xz * 1.3 + in.world.y, 4);
    albedo *= 0.7 + 0.6 * grain;
    // The rock texture of the ground, laid on from three sides (materials.js).
    let gx = dpx / ${TILE_M}.0; let gy = dpy / ${TILE_M}.0; var w = pow(abs(n), vec3f(5.0)); w /= (w.x + w.y + w.z); let q = in.world;
    var stone = vec3f(0.0); var tilt = vec3f(0.0);
    if (w.x > 0.03) { let m = skinAt(q.zy, 4, gx.zy, gy.zy); stone += m.c * (0.45 + 0.55 * m.open) * w.x; tilt += vec3f(0.0, m.tilt.y, m.tilt.x) * w.x; }
    if (w.y > 0.03) { let m = skinAt(q.xz, 4, gx.xz, gy.xz); stone += m.c * (0.45 + 0.55 * m.open) * w.y; tilt += vec3f(m.tilt.x, 0.0, m.tilt.y) * w.y; }
    if (w.z > 0.03) { let m = skinAt(q.xy, 4, gx.xy, gy.xy); stone += m.c * (0.45 + 0.55 * m.open) * w.z; tilt += vec3f(m.tilt.x, m.tilt.y, 0.0) * w.z; }
    albedo *= stone / 0.2; n = normalize(n + tilt * 1.1);
    albedo = mix(albedo, vec3f(0.2, 0.24, 0.1), smoothstep(0.55, 0.7, fbm(in.world.xz * 0.6 + 9.0, 3)) * smoothstep(0.3, 0.9, n.y) * 0.6);
  }
  if (tile == -8.0 && in.uv.x > 25.0) {
    // A fin: clear skin stretched between bony rays that fork toward the edge.
    let ray = abs(fract(in.uv.x) - 0.5) * 2.0; let forked = mix(ray, abs(fract(in.uv.x * 2.0) - 0.5) * 2.0, smoothstep(30.45, 30.6, in.uv.y));
    let near = 1.0 - smoothstep(0.15, 0.6, fw.x); albedo *= 1.0 + near * (0.6 * smoothstep(0.7, 0.95, forked) - 0.28);
  } else if (tile == -8.0 && in.uv.x > 5.0) {
    // Scales in lapped rows, each with a pale rim and its own tilt, so the flank glitters as it turns.
    let s = in.uv * vec2f(17.0, 15.0); let lane = floor(s.x); let q1 = vec2f(fract(s.x), fract(s.y + 0.5 * (lane % 2.0)) - 0.5); let bow = q1.x + 1.5 * q1.y * q1.y;
    let id = hash2(vec2f(lane - step(1.0, bow) * -1.0, floor(s.y + 0.5 * (lane % 2.0)))); let near = 1.0 - smoothstep(0.2, 0.7, max(fw.x * 17.0, fw.y * 15.0));
    albedo *= 1.0 + near * (0.3 * (id - 0.5) + 0.35 * smoothstep(0.75, 0.97, fract(bow)) - 0.35 * smoothstep(0.16, 0.0, fract(bow)));
    n = normalize(n + near * (vec3f(fract(bow) - 0.5, (id - 0.5) * 0.5, 0.0) * 0.5)); let sheen = pow(max(dot(n, normalize(normalize(u.eye.xyz - in.world) + vec3f(0.0, 1.0, 0.0))), 0.0), 24.0);
    albedo += sheen * (0.35 + 0.65 * id) * mix(vec3f(0.3, 0.42, 0.5), in.col, 0.4) * 0.8;
  } else if (tile == -8.0) { albedo *= 0.84 + 0.2 * vnoise(in.uv * 60.0) + 0.14 * vnoise(in.uv * 17.0 + 5.0); }
  if (hide && in.misc.z < 1.5) {
    // A wing's skin or a feather is thinner than the depth test can tell its two faces apart, so whichever is drawn is lit as the face toward the eye.
    if (dot(n, u.eye.xyz - in.world) < -0.1 * distance(u.eye.xyz, in.world)) { n = -n; }
    let own = hideAt(skinOf(albedo), n, vec3f(in.uv, in.own.x), in.uv, in.misc.x, fur, select(0.0, shellOf(in.down), in.down >= 1.0), max(fw.x, fw.y), 1.0 - u.air.w); albedo = own.albedo; n = own.n;
  }
  if (u.airX.w > 0.0 && !animal(in.misc.x) && tile != -26.0 && in.world.y > loadBilinear(waterTex, mapUv(in.world))) {
    // Snow settles on branches, stones and whatever leaves face up.
    let clump = vnoise(in.world.xz * 2.3 + in.world.y) * 0.5 + vnoise(in.world.xz * 11.0 + in.world.y * 7.0) * 0.5;
    let caught = select(smoothstep(0.25, 0.75, n.y), 0.35 + 0.65 * abs(n.y), leaf || blade);
    albedo = mix(albedo, vec3f(0.84, 0.87, 0.92), clamp(u.airX.w * 1.5 * caught - clump * 0.55, 0.0, 0.96));
  }
  // Fire: grass and litter burn away from the tips down, leaves within reach of the flames char,
  // and crowns above them turn brown in the heat.
  var ember = vec3f(0.0);
  if (u.fire.y > 0.5 && (tile > -25.0 || tile < -28.5) && !animal(tile) && tile != -9.0) {
    let f = fireField(in.world.xz);
    if (f.y > 0.05 && f.x < 1e5 && burns(f, in.world.xz)) {
      let age = fireAge(f, in.world.xz); let lasts = u.fire.z;
      if (age > 0.0) {
        let h = in.world.y - loadBilinear(heightTex, mapUv(in.world));
        let green = leaf || blade || tile == -2.0 || tile == -15.0;
        let own = vnoise(in.world.xz * 7.0 + in.world.y * 9.0) * 0.6 + hash2(floor(in.world.xz * 26.0) + floor(in.world.y * 26.0) * 7.0) * 0.4;
        let reach = f.w * 1.25;
        let burnt = smoothstep(0.0, lasts * 0.7, age) * smoothstep(reach * 1.25, reach * 0.8, h);
        // Grass goes whole. Bark only blackens.
        if (green && own < burnt * select(0.82, 1.1, tile == -2.0 && h > 0.05)) { discard; }
        albedo = mix(albedo, vec3f(0.018, 0.016, 0.015), burnt * select(0.8, 0.97, green));
        // Scorch climbs to several times the flame length (Van Wagner 1973).
        let scorch = smoothstep(lasts, lasts * 6.0, age) * smoothstep(reach * 5.0, reach * 2.5, h) * (1.0 - burnt);
        if (green) { albedo = mix(albedo, vec3f(0.105, 0.062, 0.032) * (0.5 + 0.9 * own), scorch * 0.92); }
        ember = vec3f(1.0, 0.22, 0.03) * smoothstep(0.12, 0.0, abs(own - burnt * 0.9)) * smoothstep(reach * 1.2, reach * 0.6, h) * exp(-age / (lasts * 1.6)) * smoothstep(0.0, 2.0, age) * 3.0 / pow(u.eyes.x, 0.6);
      }
    }
  }
  // Dew and rain stand on leaves in round drops: each a small lens that lights its far side and carries a point of sun.
  var bead = 0.0;
  let wetLeaf = blade || tile == -2.0;
  if (wetLeaf && pixel < 0.0022 && u.sea.y < 0.5) {
    let clock = u.meteors[0].z * 3.8197; // hours from noon
    let dawn = smoothstep(-8.0, -6.8, clock) * (1.0 - smoothstep(-3.6, -2.0, clock)) * smoothstep(0.35, 0.6, textureSampleLevel(miscTex, smp, mapUv(in.world), 0.0).r) * (1.0 - smoothstep(0.35, 0.7, u.weather.z));
    let much = max(dawn, u.air.w);
    if (much > 0.02) {
      let q = in.uv * select(vec2f(4.5, 11.0), vec2f(1.6, 26.0), tile == -2.0) + in.col.rg * 311.0; let c = cellAt(q); let size = (0.10 + 0.24 * fract(c.id * 13.7)) * step(fract(c.id * 5.3), 0.75 * much);
      let inside = 1.0 - smoothstep(size * 0.86, size, c.d);
      if (size > 0.0 && inside > 0.0) {
        let det = ux.x * uy.y - ux.y * uy.x; let up1 = normalize((dpy * ux.x - dpx * uy.x) * sign(det) + 1e-9); let side1 = normalize((dpx * uy.y - dpy * ux.y) * sign(det) + 1e-9);
        let off = c.off / size; n = normalize(n - (side1 * off.x + up1 * off.y) * 1.5 * inside);
        // Light gathers opposite to where it comes in.
        let lit = clamp(0.5 + 0.9 * dot(normalize(side1 * off.x + up1 * off.y + n * 0.2), u.sun.xyz), 0.0, 1.5);
        albedo *= mix(1.0, 0.55 + 1.1 * lit, inside); bead = inside * (1.0 - smoothstep(0.001, 0.0022, pixel));
      }
    }
  }
  let thin = tile == -2.0 || tile == -13.0 || tile == -14.0 || tile == -15.0 || blade;
  if (thin && !front) { n = -n; }
  let shade = select(min(in.misc.z, 1.0), 1.0, tile == -9.0);
  let v = normalize(u.eye.xyz - in.world);
  let soft = leaf || thin;
  let facing = dot(n, u.sun.xyz);
  let ndl = select(max(facing, 0.0), clamp((facing + 0.45) / 1.45, 0.0, 1.0), soft || tile == -31.0);
  // Under water, plants skip the sun's shadow map: fine coral and waving blades only
  // speckle it, and light scattered in the water softens real shadows there anyway.
  let wet = loadBilinear(waterTex, mapUv(in.world)) - in.world.y > 0.3;
  // A bias of 0.004 spans nearly 12 metres in the sun's depth range.
  let foliage = blade || leaf || tile == -1.0 || tile == -4.0 || (tile < -28.5 && tile != -34.0);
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
  if ((leaf || blade || tile == -2.0 || tile == -15.0) ) {
    // Sunlight passed from leaf to leaf reaches into the shade of a crown, yellower at each step.
    col += albedo * vec3f(1.3, 1.25, 0.5) * u.sunCol.rgb * in.misc.y * max(u.sun.y, 0.0) * (0.05 + 0.13 * shade * shade);
    // The waxy skin of a leaf mirrors the sky at a low angle, and the sun as a soft streak.
    let mirror = 0.035 + 0.5 * pow(1.0 - abs(dot(n, v)), 5.0);
    let wax = select(0.45, 1.0, blade) * (0.55 + 0.6 * u.air.w);
    let bright = pow(max(dot(n, normalize(v + u.sun.xyz)), 0.0), mix(26.0, 90.0, u.air.w));
    col += (in.sky * mirror * 0.55 + u.sunCol.rgb * vis * bright * 0.075 * (1.0 + 2.0 * u.air.w)) * wax * shade;
    if (bead > 0.0) { col += bead * (u.sunCol.rgb * vis * 2.2 * pow(max(dot(n, normalize(v + u.sun.xyz)), 0.0), 700.0) + in.sky * (0.05 + 0.6 * pow(1.0 - abs(dot(n, v)), 4.0))); }
  }
  if (soft) {
    // Light through a leaf from behind: the veins hold it back and show dark, glowing warm emerald-gold in sunlight.
    let through = (pow(max(dot(-v, u.sun.xyz), 0.0), 2.8) * 0.72 + max(-facing, 0.0) * 0.3) * select(1.0, (1.0 - 0.55 * cut.vein) * select(1.0, 0.4, tile == -21.0), blade);
    col += albedo * vec3f(1.28, 1.36, 0.52) * u.sunCol.rgb * through * vis * shade;
  }
  if (hide) {
    let light = u.sunCol.rgb * vis;
    if (in.misc.z > 1.5) {
      if (in.own.x > 1.0 - 2.05 * fract(in.down)) { col = vec3f(0.05, 0.04, 0.034) * (in.sky + light * ndl); } else { col = eyeAt(albedo, n, v, in.uv, in.misc.z, u.sun.xyz, light, in.sky); }
    } else {
      // The way the hair lies, carried from the body at rest to the picture.
      let lie = furLie(in.uv.y).xy; let det = ux.x * uy.y - ux.y * uy.x; let way = (dpx * (lie.x * uy.y - lie.y * uy.x) + dpy * (lie.y * ux.x - lie.x * ux.y)) * sign(det);
      col += hideShine(albedo, n, v, u.sun.xyz, light, in.sky, in.misc.x, way / max(length(way), 1e-9), shade, u.air.w) + max(in.col - 1.4, vec3f(0.0)) * 0.6;
    }
  }
  col *= mix(1.0, 0.75, u.air.w);
  // Under water: the light reaching a plant has come down through the sea.
  let surface = loadBilinear(waterTex, mapUv(in.world));
  let deep = surface - in.world.y;
  if (surface > -900.0 && deep > 0.0) {
    let k = select(select(vec3f(0.9, 0.3, 0.22), COAST_K, u.shore.w > 0.0), SEA_K, u.sea.y > 0.5);
    col *= exp(-k * deep * mix(1.2, 1.0 / max(sunUnder().y, 0.3), 0.6)) * (vec3f(1.0) + causticRGB(in.world, deep) * 1.3) * wayUp(in.world, deep, k);
  }
  col += albedo * (localLight(in.world, n) + fireLight(in.world, n)) + ember;
  if (tile == -9.0) { col += vec3f(1.0, 0.4, 0.1) * 0.8 * pow(max(1.0 - in.misc.z * 8.0, 0.0), 2.0); }
  if (hide && in.down >= 1.0 && in.misc.z < 1.5) { return vec4f(col * fur.cover, fur.cover); }
  return vec4f(col, 1.0);
}

// ---- Spray -------------------------------------------------------------------
// Drops and mist thrown up where a lip lands. Each cell of the surf zone (see surf.js) throws its own
// share, and where a drop is follows from how long ago the crest passed, so nothing has to be kept.
const SPRAY_MIST = 5;
struct YOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) thick: vec2f, @location(2) @interpolate(flat) at: vec3f };
@vertex fn vsSpray(@builtin(vertex_index) i: u32, @location(0) site: vec4f) -> YOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let c = corners[i % 6u]; let j = i32(i / 6u); let own = vec2f(site.z, f32(j) * 1.7);
  let h1 = hash2(own); let h2 = hash2(own + 31.0); let h3 = hash2(own + 67.0); let h4 = hash2(own + 103.0);
  var o: YOut; o.uv = c; o.pos = vec4f(0.0, 0.0, -2.0, 1.0);
  if (site.w < 0.0) { return splashAt(site, c, j, vec4f(h1, h2, h3, h4)); }
  let xz = site.xy + (vec2f(h1, h2) - 0.5) * site.w; let m = swellMap(xz); let depth = -loadBilinear(heightTex, mapUv(vec3f(xz.x, 0.0, xz.y)));
  if (depth < 0.2) { return o; }
  let train = trainAt(xz, m, depth, 0); let b = train.b; let turning = sqrt(2.0 * PI * 9.81 / u.shore.w); let since = -b.at / turning;
  let live = smoothstep(1.0, 1.12, b.over) * (1.0 - smoothstep(1.3, 1.6, b.over)) * smoothstep(0.25, 0.7, b.height);
  let mist = j < SPRAY_MIST; let start = h3 * select(0.35, 0.6, mist) - 0.12; let age = since - start; let last = select(0.55 + 0.5 * h4, 1.6 + 1.4 * h4, mist);
  if (live < 0.02 || h4 > live || age < 0.0 || age > last) { return o; }
  let tall = sqrt(b.height); let speed = turning / train.k; let aside = vec3f(-train.way.y, 0.0, train.way.x) * (h2 - 0.5);
  var at = vec3f(xz.x, b.height * 0.25, xz.y); var wide = 0.0; var thick = 0.0;
  if (mist) {
    at += (vec3f(train.way.x, 0.0, train.way.y) * speed * 0.7 + aside * 1.6 + vec3f(u.windDir.x, 0.0, u.windDir.y) * u.airflow.z * 0.12) * age * exp(-age * 0.35); at.y += tall * (1.3 * h1 + 0.3) * (1.0 - exp(-age * 2.6)) - 0.25 * age;
    wide = b.height * (0.22 + 0.5 * age / last) * (0.7 + 0.6 * h2); thick = 0.2 * (1.0 - age / last) * smoothstep(0.0, 0.12, age);
  } else {
    // Thrown up and on, held back a little by the air, and down again.
    let up = tall * (1.6 + 3.6 * h1 * h1); let on = speed * (0.75 + 0.7 * h2);
    at += (vec3f(train.way.x, 0.0, train.way.y) * on + aside * 3.0) * age * (1.0 - 0.2 * age) + vec3f(0.0, up * age - 4.9 * age * age, 0.0); wide = 0.008 + 0.022 * h3 * h3; thick = 0.9 * (1.0 - smoothstep(0.7, 1.0, age / last));
  }
  let far = distance(at, u.eye.xyz); let shown = max(wide, far * u.right.w * 0.0012);
  o.thick = vec2f(thick * pow(wide / shown, 1.5) * smoothstep(0.3, 1.5, far) * (1.0 - smoothstep(140.0, 200.0, far)), select(0.0, 1.0, mist)); o.at = at;
  o.pos = u.viewProj * vec4f(at + (u.right.xyz * c.x + u.up.xyz * c.y) * shown, 1.0);
  return o;
}
// An animal breaks the surface: a crown of drops thrown out and up round the spot, and a puff of mist. site: x, z, seconds ago, and how hard it hit, negative.
fn splashAt(site: vec4f, c: vec2f, j: i32, h: vec4f) -> YOut {
  var o: YOut; o.uv = c; o.pos = vec4f(0.0, 0.0, -2.0, 1.0);
  let hard = -1.8 * site.w; let mist = j < SPRAY_MIST; let age = site.z - 0.12 * h.w; let last = select(0.7 + 0.6 * h.w, 0.9 + 0.7 * h.w, mist) * sqrt(max(hard, 0.4)) * 1.2;
  if (age < 0.0 || age > last) { return o; }
  let turn = 6.2832 * h.x; let out = vec2f(cos(turn), sin(turn)) * (0.35 + h.y) * hard; var at = vec3f(site.x + out.x * 0.35, 0.2, site.y + out.y * 0.35); var wide = 0.0; var thick = 0.0;
  if (mist) { at += vec3f(out.x, 0.7 * hard * (0.4 + h.z), out.y) * (1.0 - exp(-age * 3.0)); wide = hard * (0.25 + 0.5 * age / last); thick = 0.5 * (1.0 - age / last); }
  else { at += vec3f(out.x * 1.6 * age, (2.2 + 3.6 * h.z * h.z) * sqrt(hard) * age - 4.9 * age * age, out.y * 1.6 * age); wide = 0.012 + 0.034 * h.w * h.w; thick = 0.95 * (1.0 - smoothstep(0.7, 1.0, age / last)); }
  let far = distance(at, u.eye.xyz); let shown = max(wide, far * u.right.w * 0.0012);
  o.thick = vec2f(thick * pow(wide / shown, 1.5) * smoothstep(0.3, 1.5, far), select(0.0, 1.0, mist)); o.at = at;
  o.pos = u.viewProj * vec4f(at + (u.right.xyz * c.x + u.up.xyz * c.y) * shown, 1.0);
  return o;
}
@fragment fn fsSpray(in: YOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv); if (r2 > 1.0) { discard; }
  var a = 1.0 - r2;
  if (in.thick.y > 0.5) { let p = in.uv * 2.2 + in.at.xz; a = a * smoothstep(0.25, 0.85, 0.6 * vnoise(p * 1.3 + 7.0) + 0.4 * vnoise(p * 4.1) + 0.35 * a); }
  a *= in.thick.x;
  // Droplets send light on mostly forward, so spray is brightest with the sun behind it.
  let v = normalize(in.at - u.eye.xyz); let on = pow(max(dot(v, u.sun.xyz), 0.0), 6.0);
  let light = u.sunCol.rgb * max(u.sun.y * 0.6 + 0.35, 0.0) * step(0.0, u.sun.y) * hillShade(in.at.xz, 1.0) * (0.55 + 1.6 * on) + skyLight(vec3f(0.0, 1.0, 0.0));
  return vec4f(light * 0.8 * a, a);
}

// ---- Embers ------------------------------------------------------------------
// Sparks carried up from the front (see wildfire.js), drawn as short streaks along their way.
struct EOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) glow: f32 };
@vertex fn vsEmber(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) way: vec4f) -> EOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let c = corners[i];
  let far = distance(at.xyz, u.eye.xyz);
  // Never thinner than about a pixel, and fainter instead.
  let wide = max(at.w, far * u.right.w * 0.0014);
  let along = way.xyz * 0.012;
  let side = normalize(cross(along + vec3f(0.0, 1e-4, 0.0), at.xyz - u.eye.xyz)) * wide;
  var o: EOut;
  o.pos = u.viewProj * vec4f(at.xyz + side * c.x + (along + normalize(along + vec3f(0.0, 1e-5, 0.0)) * wide) * c.y, 1.0);
  o.uv = c; o.glow = way.w * pow(at.w / wide, 1.4) * smoothstep(0.4, 1.5, far);
  return o;
}
@fragment fn fsEmber(in: EOut) -> @location(0) vec4f {
  let a = clamp(1.0 - dot(in.uv, in.uv), 0.0, 1.0);
  return vec4f(vec3f(1.0, 0.34, 0.06) * (a * a * in.glow * 26.0 / pow(u.eyes.x, 0.5)), 0.0);
}
`;

// ---- Flames and smoke of a wildfire -------------------------------------------
// Both are volumes, marched from the eye. Flames fill a layer over the ground where the front
// is now; noise that climbs through the layer tears it into tongues. The result is laid over
// the scene in the last pass.
export const VEIL = COMMON + SKY_READ + MAPS + FIRE_READ + SMOKE_READ + FULLSCREEN + /* wgsl */ `
@group(0) @binding(15) var depthTex: texture_depth_2d;
@group(0) @binding(16) var shapeTex: texture_3d<f32>;
@group(0) @binding(17) var fineTex: texture_3d<f32>;
fn dither(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
// Light a flame gives off for how hot it is there, 0 to 1: deep red, orange, then yellow.
fn flameColour(h: f32) -> vec3f { return vec3f(1.0, 0.16, 0.012) * smoothstep(0.0, 0.3, h) * 1.3 + vec3f(1.0, 0.38, 0.04) * h * h * 2.0 + vec3f(1.0, 0.7, 0.2) * pow(h, 6.0) * 1.4; }
// away is how far in metres the nearest flaming ground may be, so the march can stride over the rest.
struct Flame { dense: f32, heat: f32, tall: f32, away: f32 };
fn flameAt(p: vec3f, ground: f32) -> Flame {
  var o: Flame;
  let h = p.y - ground;
  // Flames lean with the wind: look up what burns at the foot of this one.
  let t = u.eye.w;
  // Air drawn in from the sides folds them over as they rise.
  let fold = textureSampleLevel(shapeTex, smp, vec3f(p.x, h * 0.55 - t * 1.9, p.z) / 7.0, 0.0).gba - 0.45;
  let root = p.xz - u.front.yz * h * 0.7 + fold.xz * min(h, 3.0) * 0.75;
  let f = fireField(root);
  if (f.y < 0.18 || f.x > 1e5) { o.away = 1.0; return o; }
  let age = fireAge(f, root);
  let lasts = u.fire.z;
  o.away = max(-0.5 - age, age - lasts * 2.2) * f.z * 0.5;
  if (age < -0.5 || age > lasts * 2.2 || !burns(f, root)) { return o; }
  // How strongly each spot burns: quickly up, slowly out, with bright and weak stretches along the front.
  let along = vnoise(root * 0.16 + vec2f(t * 0.05, 0.0)) * 0.7 + vnoise(root * 0.7 + vec2f(0.0, t * 0.6)) * 0.5;
  let power = smoothstep(-0.5, 1.5, age) * exp(-max(age - 1.0, 0.0) / (lasts * 0.42)) * (0.12 + 1.5 * along * along);
  // Every metre or so of the front flares and sinks on its own.
  let flare = vnoise(root * 1.15 + vec2f(t * 0.35, -t * 0.8)) * 0.65 + vnoise(root * 2.9 + vec2f(-t * 1.6, t * 0.9)) * 0.35;
  let tall = f.w * power * (0.3 + 2.5 * flare * flare) + 0.1;
  o.tall = tall; o.away = 0.0;
  if (h > tall * 1.7) { return o; }
  // Tongues: noise stretched upward, rising faster than a run and folding over itself.
  let rise = 2.4 + 1.1 * sqrt(tall);
  let q = vec3f(p.x - u.front.y * h * 0.4, h, p.z - u.front.z * h * 0.4);
  let w = q + fold * (0.6 + 0.8 * min(h, 3.0));
  let scale = 0.62 / (0.7 + 0.18 * tall);
  let n1 = textureSampleLevel(shapeTex, smp, vec3f(w.x, w.y * 0.46 - t * rise * 0.46, w.z) * scale * 0.3, 0.0).r;
  let n2 = textureSampleLevel(fineTex, smp, vec3f(w.x, w.y * 0.6 - t * rise * 0.6, w.z) * scale * 0.62 + 0.3, 0.0).r;
  let up = h / tall;
  let body = 0.9 - up * 0.85 + (n1 - 0.58) * (2.4 + 1.6 * up) + (n2 - 0.42) * (1.1 + 1.1 * up);
  o.heat = clamp(0.72 - 0.42 * up + (n1 - 0.55) * 1.7 + (n2 - 0.4) * 1.9 - 0.16, 0.1, 1.0);
  o.dense = smoothstep(0.42, 0.95, body) * smoothstep(-0.05, 0.1, h) * (1.0 - 0.6 * smoothstep(0.3, 1.4, up)) * smoothstep(0.08, 0.6, tall);
  return o;
}
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(depthTex));
  let px = vec2i(clamp(vec2f(in.uv.x * 0.5 + 0.5, 0.5 - in.uv.y * 0.5) * size, vec2f(0.0), size - 1.0));
  let d = textureLoad(depthTex, px, 0);
  let ro = u.eye.xyz;
  let ray = u.fwd.xyz + u.right.xyz * (in.uv.x * u.right.w * u.up.w) + u.up.xyz * (in.uv.y * u.right.w);
  let stretch = length(ray); let rd = ray / stretch;
  var tScene = 1e6;
  if (d < 1.0) { tScene = u.post.z * u.post.w / (u.post.w - d * (u.post.w - u.post.z)) * stretch; }
  let jit = fract(dither(in.pos.xy) + fract(u.eye.w * 7.13));
  let shy = pow(u.eyes.x, 0.6);

  // Flames.
  var glow = vec3f(0.0); var see = 1.0; var tFlame = 1e6;
  if (u.front.w > 0.5) {
    let end = min(tScene, 700.0);
    var t = 0.25 + 0.15 * jit;
    for (var i = 0; i < 160; i++) {
      if (t >= end || see < 0.03) { break; }
      let p = ro + rd * t;
      let least = 0.045 + t * 0.0055;
      let far = fireFar(p.xz) - 26.0;
      if (far > least) { t += far; continue; }
      let ground = loadBilinear(heightTex, mapUv(p));
      let h = p.y - ground;
      if (h > 16.0) { if (rd.y > 0.35) { break; } t += max(least, (h - 16.0) * 0.8); continue; }
      let f = flameAt(p, ground);
      // Bigger steps through the empty air above short flames.
      var seg = least * (0.85 + 0.3 * jit);
      if (f.dense <= 0.0) { seg = max(seg, max(min((h - max(f.tall, 0.5) * 1.7) * 0.6, 2.0), min(f.away, 6.0))); }
      if (f.dense > 0.01) {
        let thick = 1.0 - exp(-f.dense * seg * 3.2);
        glow += see * flameColour(f.heat) * thick * 1.25;
        see *= 1.0 - thick * 0.85;
        tFlame = min(tFlame, t);
      }
      t += seg;
    }
    glow /= shy;
  }

  // Smoke, with the flames showing through it where they stand.
  var col = vec3f(0.0); var keep = 1.0;
  if (u.smokeY.z > 0.5) {
    let lo = vec3f(u.smoke.x - u.smoke.z * 0.5, u.smokeY.x - 5.0, u.smoke.y - u.smoke.z * 0.5);
    let hi = vec3f(u.smoke.x + u.smoke.z * 0.5, u.smokeY.y + u.smoke.w, u.smoke.y + u.smoke.z * 0.5);
    let inv = 1.0 / (rd + vec3f(1e-5));
    let a = (lo - ro) * inv; let b = (hi - ro) * inv;
    let t0 = max(max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z)), 0.0);
    let t1 = min(min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z)), tScene);
    if (t1 > t0) {
      const STEPS = 44;
      let sky = skyLight(vec3f(0.0, 1.0, 0.0)) * 0.85;
      let mu = dot(rd, u.sun.xyz);
      let g = 0.55;
      let lobe = 0.55 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) + 0.55;
      let sun = u.sunCol.rgb * lobe * 0.42 * smoothstep(-0.02, 0.06, u.sun.y);
      let drift = vec3f(u.airflow.x, 0.0, u.airflow.y);
      var flamed = tFlame >= 1e6;
      for (var i = 0; i < STEPS; i++) {
        let x = (f32(i) + jit) / f32(STEPS);
        // Steps shorter near the eye.
        let t = t0 + (t1 - t0) * x * (0.4 + 0.6 * x);
        let seg = (t1 - t0) * (0.4 + 1.2 * x) / f32(STEPS);
        if (!flamed && t > tFlame) { col += keep * glow; keep *= see; flamed = true; }
        let p = ro + rd * t;
        let ground = loadBilinear(heightTex, mapUv(p));
        let raw = smokeAt(p, ground);
        if (raw.x < 0.004) { continue; }
        // Billows: rounded cells wear the edges away, finer ones where it is close and thin.
        let q = p - drift * 0.9 - vec3f(0.0, u.eye.w * 2.6, 0.0);
        let big = textureSampleLevel(shapeTex, smp, q / 130.0, 0.0);
        let small = textureSampleLevel(fineTex, smp, (q + (big.gba - 0.5) * 9.0) / 21.0, 0.0);
        let body = big.g * 0.7 + big.b * 0.32 + small.r * 0.18 + small.g * 0.06;
        let dense = raw.x * 1.9 * smoothstep(0.66 - 0.4 * min(raw.x, 1.0), 0.86 - 0.36 * min(raw.x, 1.0), body) * smoothstep(0.0, 9.0, t);
        if (dense <= 0.0) { continue; }
        // How much smoke stands between here and the sun.
        var shade = 0.0;
        for (var k = 1; k <= 4; k++) { let r = f32(k * k) * 9.0; let at = p + u.sun.xyz * r; shade += smokeAt(at, ground).x * f32(2 * k - 1) * 9.0; }
        // Each billow has a lit side and a dark one: is the smoke thicker a little way toward the sun?
        let ahead = textureSampleLevel(shapeTex, smp, (q + u.sun.xyz * 16.0) / 130.0, 0.0);
        let lit = clamp(0.5 + 2.6 * (big.g * 0.7 + big.b * 0.32 - ahead.g * 0.7 - ahead.b * 0.32), 0.12, 1.0);
        let light = sun * (exp(-shade * 0.011) * 0.72 + exp(-shade * 0.002) * 0.2) * (0.35 + 1.25 * lit) + sky * (0.3 + 0.35 * lit + 0.45 * exp(-raw.x * 1.4));
        // Fresh smoke is brown, old smoke grey. Low down the fire lights it from beneath.
        let tone = mix(vec3f(0.66, 0.65, 0.66), vec3f(0.36, 0.29, 0.24), clamp(raw.y * 0.5, 0.0, 0.8));
        let under = vec3f(1.0, 0.3, 0.05) * min(raw.y, 1.2) * exp(-max(p.y - ground, 0.0) / 10.0 - fireFar(p.xz) / 14.0) * mix(0.3, 0.16, smoothstep(-0.05, 0.25, u.sun.y)) / u.eyes.x;
        let hide = 1.0 - exp(-dense * seg * 0.045);
        col += keep * hide * (tone * light + under * u.front.w);
        keep *= 1.0 - hide;
        if (keep < 0.015) { break; }
      }
      if (!flamed) { col += keep * glow; keep *= see; }
    } else { col = glow; keep = see; }
  } else { col = glow; keep = see; }
  return vec4f(col, 1.0 - keep);
}
`;

// The last pass: air, clouds, lightning and rain over the finished scene, then the tone curve.
// Air in front of things: single scattering marched from the eye, shaded by the cloud
// shadow map and the sun's shadow map, which is what makes sun shafts.
export const POST = COMMON + STARS + SKY_READ + MAPS + CLOUDS + AURORA_WGSL + FULLSCREEN + /* wgsl */ `
@group(0) @binding(14) var hdrTex: texture_2d<f32>;
@group(0) @binding(15) var depthTex: texture_depth_2d;
@group(0) @binding(19) var veilTex: texture_2d<f32>;
const COUNTRY_FAR = 2.0e6;
@group(0) @binding(20) var countryDepth: texture_depth_2d;
@group(0) @binding(21) var farTex: texture_2d<f32>;
@group(0) @binding(22) var beamTex: texture_2d<f32>;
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
  return vec3f(slab(h0, h1, u.airR.w), slab(max(h0 - u.high.z, 0.0), max(h1 - u.high.z, 0.0), u.airM.w), slab(max(h0 - floor0, 0.0), max(h1 - floor0, 0.0), MIST_DEEP) * u.tint.w) * t;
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
struct Air { full: vec3f, amb: vec3f };
struct Scatter { sun: vec3f, sky: vec3f };
// How strongly a spot of air sends sunlight along a ray, and light from the whole sky.
fn scatterAt(h: f32, mu: f32) -> Scatter {
  let g = u.airG.rgb;
  let phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  let phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, vec3f(1.5)));
  let sR = u.airR.rgb * exp(-h / u.airR.w);
  let sM = u.airM.rgb * exp(-max(h - u.high.z, 0.0) / u.airM.w) + vec3f(1.0) * MIST * u.tint.w * exp(-max(h - u.cloud.w, 0.0) / MIST_DEEP);
  return Scatter(sR * phaseR + sM * phaseM, sR + sM);
}
// Light that the air between the eye and a point adds, as if nothing shaded it.
fn openAir(ro: vec3f, rd: vec3f, tEnd: f32) -> Air {
  var o: Air;
  o.full = vec3f(0.0); o.amb = vec3f(0.0);
  if (u.air.x <= 0.0 || tEnd <= 0.0) { return o; }
  let mu = dot(rd, u.sun.xyz);
  for (var i = 0; i < 12; i++) {
    let a = f32(i) / 12.0; let b = f32(i + 1) / 12.0;
    let ta = tEnd * a * a; let seg = tEnd * b * b - ta; let t = ta + seg * 0.5;
    let s = scatterAt(max(rayHeight(ro, rd, t), 0.0), mu); let keep = airKeep(airDepth(ro, rd, t)) * seg;
    o.full += keep * s.sun; o.amb += keep * s.sky;
  }
  o.full *= u.sunCol.rgb * PI;
  return o;
}
// The share of that light which the shadows of hills, trees and clouds leave.
fn beamShare(ro: vec3f, rd: vec3f, tEnd: f32, jitter: f32) -> f32 {
  if (u.air.x <= 0.0 || tEnd <= 0.0) { return 1.0; }
  let n = i32(u.post.y); let mu = dot(rd, u.sun.xyz);
  var lit = 1e-7; var full = 1e-7;
  for (var i = 0; i < n; i++) {
    let a = f32(i) / f32(n); let b = f32(i + 1) / f32(n);
    let ta = tEnd * a * a; let seg = tEnd * b * b - ta; let t = ta + seg * jitter;
    let p = ro + rd * t; let h = max(rayHeight(ro, rd, t), 0.0);
    var vis = mix(cloudShadow(vec3f(p.x, h, p.z)), 1.0, smoothstep(u.cloud.x, u.cloud.x + u.cloud.y * 0.6, h));
    if (t < 700.0) { vis *= shadowOne(p); }
    // Beams show between the hills as well as between the trees.
    vis *= hillShade(p.xz, p.y - loadBilinear(heightTex, clamp(mapUv(p), vec2f(0.0), vec2f(1.0))));
    let w = lum(airKeep(airDepth(ro, rd, t)) * scatterAt(h, mu).sun) * seg;
    full += w; lit += w * vis;
  }
  return lit / full;
}
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.3, 0.5, 0.2)); }

struct Puff { lit: vec3f, keep: f32, dist: f32 };
fn fieldOf(p: vec3f, h: f32, low: bool, fine: bool) -> f32 {
  if (low) { return bankField(p, h, fine); }
  return cloudField(p, h, fine);
}
// Light that one layer of cloud sends toward the eye, what it lets through, and how far off it is.
fn marchCloud(ro: vec3f, rd: vec3f, low: bool, tScene: f32, jit: f32, mu: f32, skyTop: vec3f, front: vec3f) -> Puff {
  var o = Puff(vec3f(0.0), 1.0, 0.0);
  let base = select(u.cloud.x, u.bank.x, low); let deep = select(u.cloud.y, u.bank.y, low);
  let span = layerSpan(ro, rd, base, base + deep);
  if (span.x < 0.0 || span.x >= min(tScene, 260000.0)) { return o; }
  let end = min(min(span.y, tScene), span.x + 60000.0);
  let sig = select(cloudThickness(), BANK_THICK, low);
  let least = select(u.cloud.y / 48.0, u.bank.y / 22.0, low);
  let sunE = u.sunCol.rgb;
  let ahead = min(4.0 * PI * phaseHG(mu, 0.82), 16.0) * 0.3 + 4.0 * PI * phaseHG(mu, -0.2) * 0.1;
  var weight = 0.0; var reach = 0.0;
  var t = span.x + max(least, span.x * 0.009) * jit;
  for (var i = 0; i < i32(u.post.x); i++) {
    if (t >= end || o.keep < 0.02) { break; }
    let seg = max(least, t * 0.009);
    let p = ro + rd * t;
    let h = rayHeight(ro, rd, t);
    // Far off, single clouds are smaller than a pixel. There the layer runs together into an even band.
    let even = smoothstep(30000.0, 90000.0, t); let hf = clamp((h - base) / deep, 0.0, 1.0);
    var dn = 0.0;
    if (even < 1.0) { dn = fieldOf(p, h, low, t < 30000.0); }
    let much = select(u.weather.x, u.bank.z, low);
    dn = mix(dn, much * much * 0.3 * smoothstep(0.0, 0.1, hf) * smoothstep(0.7, 0.25, hf), even);
    if (dn <= 0.002) { t += seg * 1.6; continue; }
    // How much cloud lies between this spot and the sun.
    var tau = 0.0; var gone = 0.0; var len = select(70.0, 45.0, low);
    for (var j = 0; j < 5; j++) {
      let at = gone + len * 0.5;
      tau += fieldOf(p + u.sun.xyz * at, h + u.sun.y * at, low, j < 2) * len;
      gone += len; len *= 1.9;
    }
    tau *= sig;
    // Light that has bounced many times inside the cloud dies off far more slowly than direct light.
    let sun = sunE * (ahead * exp(-tau) + 0.92 * exp(-tau * 0.35) + 0.28 * exp(-tau * 0.08)) * mix(0.5, 1.0, 1.0 - exp(-dn * 5.0));
    let fromSky = (skyTop * 1.7 + front * 0.4) * mix(0.25, 0.75, hf) * (1.0 - 0.4 * dn) * mix(1.0, 0.45, u.cloud.z);
    let fromGround = sunE * 0.05 * (1.0 - hf) * (1.0 - u.windDir.w);
    var glow = vec3f(0.0);
    if (u.bolt.w > 0.001) {
      let away = p - u.bolt.xyz;
      glow = vec3f(0.72, 0.8, 1.0) * (u.bolt.w * 1.6e7 / (dot(away, away) + 1.2e6));
    }
    // The ground swallows what runs into it softly.
    let a = 1.0 - exp(-dn * sig * seg * smoothstep(0.0, 60.0, tScene - t));
    o.lit += (sun + fromSky + fromGround + glow) * (o.keep * a);
    reach += t * o.keep * a; weight += o.keep * a;
    o.keep *= 1.0 - a;
    t += seg;
  }
  o.dist = reach / max(weight, 1e-5);
  return o;
}
// Ice cloud nine kilometres up is combed into long hooked streaks by the wind there. It is thin enough for one sheet.
fn iceCloud(p: vec3f) -> f32 {
  let way = u.windDir.xy; let q0 = p.xz - u.aloft.xy * 1.6;
  let q = vec2f(dot(q0, way), dot(q0, vec2f(-way.y, way.x)));
  // The wind there turns slowly from place to place, so the streaks do too.
  let bend = fbm(q * 0.00003 + 7.0, 3) - 0.5; let c = cos(bend * 1.6); let n = sin(bend * 1.6);
  let w = vec2f(q.x * c - q.y * n, q.x * n + q.y * c);
  let cloud = fbm(vec2f(w.x * 0.00005, w.y * 0.00016) + 3.0, 5);
  let comb = fbm(vec2f(w.x * 0.00011, w.y * 0.0009) + bend * 2.0, 5);
  let patches = smoothstep(0.32, 0.72, fbm(q * 0.000018 + 19.0, 3) + (u.high.y - 0.5) * 0.7);
  return clamp(smoothstep(0.4, 0.95, cloud * 0.75 + comb * 0.4) * patches * (0.3 + 0.6 * u.high.y), 0.0, 0.7);
}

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
  // Belt of Venus antitwilight rose band opposite the setting/rising sun, just above Earth's shadow.
  let twilight = smoothstep(-0.14, -0.02, u.sun.y) * (1.0 - smoothstep(0.01, 0.1, u.sun.y));
  if (twilight > 0.01) {
    let anti = smoothstep(-0.2, 0.75, -dot(rd, u.sun.xyz));
    let band = smoothstep(0.01, 0.09, rd.y) * (1.0 - smoothstep(0.09, 0.28, rd.y));
    col += vec3f(0.14, 0.075, 0.115) * twilight * anti * band * (1.0 - u.windDir.w);
  }
  // 3D phase-lit lunar disc with subtle lunar maria albedo and soft atmospheric halo.
  let mDot = dot(rd, u.moon.xyz);
  var moonLight = vec3f(0.75, 0.8, 0.9) * pow(max(mDot, 0.0), 600.0) * 0.55;
  let moonRad = 0.0145;
  if (mDot > 0.9996) {
    let mUp = normalize(select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(u.moon.y) > 0.9));
    let mX = normalize(cross(mUp, u.moon.xyz)); let mY = cross(u.moon.xyz, mX);
    let local = vec2f(dot(rd, mX), dot(rd, mY)) / moonRad;
    let r2 = dot(local, local);
    if (r2 < 1.0) {
      let z = sqrt(1.0 - r2);
      let sN = normalize(mX * local.x + mY * local.y - u.moon.xyz * z);
      let phase = smoothstep(-0.04, 0.16, dot(sN, u.sun.xyz));
      let maria = 0.74 + 0.26 * vnoise(local * 3.8 + vec2f(2.1, 4.7)) * (0.75 + 0.25 * vnoise(local * 9.5));
      let limb = smoothstep(1.0, 0.84, r2);
      moonLight += vec3f(0.86, 0.85, 0.8) * maria * (0.04 + 0.96 * phase) * 38.0 * limb;
    }
  }
  col += meteors(rd);
  if (u.glow.w > 0.0) {
    let ring = Aurora(u.glow.rgb, u.glowHigh.rgb, u.ring.xyz, u.ring.w, u.glow.w, 1.0, u.eye.w * 6.0);
    col += auroraAlong(shapeTex, smp, ring, vec3f(0.0, 1.0 + u.eye.y / u.air.z, 0.0), rd, u.sun.xyz, -1.0, 0.5, 1.0) * 0.55;
  }
  return (col * horizon * (0.25 + 0.75 * (1.0 - u.windDir.w)) * dark) + moonLight * min(u.moon.w * 8.0, 1.0) * (1.0 - u.windDir.w);
}
// How far the scene is at a pixel, 1e9 for open sky.
fn sceneAt(px: vec2i, ro: vec3f, rd: vec3f) -> f32 {
  let d = textureLoad(depthTex, px, 0); let ahead = max(dot(rd, u.fwd.xyz), 0.05); let near = u.post.z; let far = u.post.w;
  if (d < 1.0) { return (near * far / (near - far)) / (d + far / (near - far)) / ahead; }
  if (u.sea.w > 0.0) {
    let dc = textureLoad(countryDepth, px, 0);
    if (dc < 1.0) { return (COUNTRY_FAR * u.sea.w / (COUNTRY_FAR - dc * (COUNTRY_FAR - u.sea.w))) / ahead; }
  }
  if (ro.y > u.land.w) { let tg = reachHeight(ro, rd, u.land.w).x; if (tg > 0.0) { return tg; } }
  return 1e9;
}
fn rayAt(uv: vec2f) -> vec3f { return normalize(u.fwd.xyz + u.right.xyz * (uv.x * u.right.w * u.up.w) + u.up.xyz * (uv.y * u.right.w)); }
fn rainThick() -> f32 { return u.weather.y * mix(2.2e-4, 1.1e-3, u.airG.w); }

// Beams and clouds are soft and dear, so they are worked out for every fourth pixel and spread over the rest.
struct Far { @location(0) cloud: vec4f, @location(1) beam: vec4f };
@fragment fn fsFar(in: VOut) -> Far {
  let px = vec2i((in.uv * vec2f(0.5, -0.5) + 0.5) * vec2f(textureDimensions(depthTex)));
  let ro = u.eye.xyz; let rd = rayAt(in.uv); let tScene = sceneAt(px, ro, rd); let isSky = tScene > 9e8;
  var o: Far;
  o.cloud = vec4f(0.0, 0.0, 0.0, 1.0); o.beam = vec4f(1.0, min(tScene, 6e4), 0.0, 1.0);
  if (u.sea.y > 0.5) { return o; }
  let jit = ign(in.pos.xy); let mu = dot(rd, u.sun.xyz); let sky = skyLookup(rd); let skyTop = skyLookup(vec3f(0.0, 1.0, 0.0));
  let shade = beamShare(ro, rd, select(tScene, 30000.0, isSky), jit);
  o.beam.x = shade;
  let ambient = mix(skyTop, underCloud(), u.windDir.w); let rainK = rainThick();
  var add = vec3f(0.0); var keep = 1.0;
  let front = sky * mix(0.3, 1.0, clamp(shade, 0.0, 1.0));
  // ---- Clouds, the far ones first ----
  if (u.high.y > 0.001) {
    let tc = reachHeight(ro, rd, u.high.x).y;
    if (tc > 0.0 && tc < min(tScene, 400000.0)) {
      let ice = iceCloud(ro + rd * tc) * smoothstep(400000.0, 90000.0, tc);
      let through = airKeep(airDepth(ro, rd, tc));
      let lit = u.sunCol.rgb * (0.16 + 0.16 * 4.0 * PI * min(phaseHG(mu, 0.75), 1.2)) + skyTop * 0.35;
      add = (lit * through + front * (1.0 - through)) * ice; keep = 1.0 - ice;
    }
  }
  let bankFirst = ro.y > u.bank.x + u.bank.y;
  for (var k = 0; k < 2; k++) {
    let low = (k == 0) == bankFirst;
    if (select(u.weather.x, u.bank.z, low) <= 0.001) { continue; }
    let c = marchCloud(ro, rd, low, tScene, jit, mu, skyTop, front);
    if (c.keep > 0.9995) { continue; }
    let through = airKeep(airDepth(ro, rd, min(c.dist, 400000.0)));
    let wetAir = exp(-rainK * min(c.dist, 30000.0));
    keep *= c.keep;
    add = add * c.keep + c.lit * through * wetAir + (front * (1.0 - through) * wetAir + ambient * (1.0 - wetAir)) * (1.0 - c.keep);
  }
  o.cloud = vec4f(min(add, vec3f(2e4)), keep);
  return o;
}
// Reads the soft layers for a full pixel: the sixteen small ones round it, those at its own distance first.
fn farAt(in_uv: vec2f, dist: f32) -> Far {
  let n = vec2f(textureDimensions(farTex)); let at = (in_uv * vec2f(0.5, -0.5) + 0.5) * n - 0.5;
  let c = vec2i(floor(at)); let f = fract(at); let t = min(dist, 6e4);
  var cloud = vec4f(0.0); var beam = 0.0; var sum = 0.0;
  for (var j = -1; j <= 2; j++) { for (var i = -1; i <= 2; i++) {
    let q = clamp(c + vec2i(i, j), vec2i(0), vec2i(n) - 1); let b = textureLoad(beamTex, q, 0);
    let away = abs(vec2f(f32(i), f32(j)) - f); let tent = max(2.0 - away.x, 0.0) * max(2.0 - away.y, 0.0);
    let w = tent / (1.0 + 60.0 * abs(b.y - t) / (min(b.y, t) + 1.0)) + 1e-5;
    cloud += textureLoad(farTex, q, 0) * w; beam += b.x * w; sum += w;
  } }
  return Far(cloud / sum, vec4f(beam / sum));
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
  if (isSky && u.sea.w > 0.0) {
    // The far country has depths of its own.
    let dc = textureLoad(countryDepth, px, 0);
    if (dc < 1.0) { tScene = (COUNTRY_FAR * u.sea.w / (COUNTRY_FAR - dc * (COUNTRY_FAR - u.sea.w))) / max(dot(rd, u.fwd.xyz), 0.05); isSky = false; }
  } else if (!isSky) { tScene = (near * far / (near - far)) / (d + far / (near - far)) / max(dot(rd, u.fwd.xyz), 0.05); }
  if (isSky && ro.y > u.land.w) {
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
    // Over a patch with a mapped swell the surface has been drawn already (fsSea).
    if (isSky || (u.shore.w <= 0.0 && rd.y > 0.0 && ro.y + rd.y * tScene >= u.sea.x - wavesDown)) {
      // The surface from below, waves and all. Light from the sky gets through only
      // where the ray meets it less than 48.6 degrees off its normal (Snell's window);
      // elsewhere the surface mirrors the dark water underneath.
      t = select(min(tScene, (u.sea.x - ro.y) / max(rd.y, 0.02)), (u.sea.x - ro.y) / max(rd.y, 0.02), isSky);
      t = select(t, 400.0, rd.y <= 0.0);
      let sp = ro + rd * t;
      let wn = waveNormal(sp.xz, u.sea.x, 1e4, max(0.06, t * 0.006), 0).xyz;
      back = surfaceFromBelow(rd, sp, wn, depthEye);
    }
    let keep = exp(-SEA_K * t);
    let sunW = sunUnder();
    let sunTop = u.sunCol.rgb * max(u.sun.y, 0.0);
    let skyTopLight = skyTop * 0.4 + moonLight(vec3f(0.0, 1.0, 0.0)) * 3.0;
    let down = sunTop * exp(-SEA_K * depthEye / max(sunW.y, 0.3)) + skyTopLight * exp(-SEA_K * depthEye * 1.2);
    // Light scattered toward the eye by the water itself. Light from the sky as a
    // whole is summed in closed form along the ray: it is brighter looking up, where
    // the water is nearer the surface, and fades to black looking down into the deep.
    let SCATTER = SEA_K * seaTint();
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
      let fine = vnoise(at * 1.1 + vec2f(u.eye.w * 0.11, 3.0)) * 0.35 + 0.83; let ff = f * f * fine;
      let shaft = mix(1.0, 0.12 + 7.5 * ff * ff, exp(-d / 30.0) * 0.95);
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
    col += vec3f(0.34, 0.75, 0.85) * marineSnow(ro, rd, t) * lightHere;
    // White balance, as a diver's camera sets it: undo the colour lost over a few metres
    // of water, so reds and yellows close by read as they would in air.
    let wb = exp(SEA_K * clamp(depthEye * 0.6 + select(9.0, 6.0, u.sea.z == 4.0) * mix(0.35, 1.0, smoothstep(1.0, 6.0, depthEye)), 2.0, 14.0));
    col *= wb * (lum(vec3f(1.0)) / lum(wb));
    return vec4f(min(col, vec3f(2e4)), 1.0);
  }
  let ambient = mix(skyTop, underCloud(), u.windDir.w);

  // ---- Air ----
  let soft = farAt(in.uv, select(tScene, 1e9, isSky));
  let air = openAir(ro, rd, select(tScene, 30000.0, isSky)); let shade = soft.beam.x;
  var col: vec3f;
  if (isSky) {
    col = max(sky - air.full * (1.0 - shade), sky * 0.22);
    col += nightSky(rd) / u.eyes.x * (1.0 - u.weather.x * 0.9);
    // The sun's disc.
    if (u.air.x > 0.0) { col += u.sunCol.rgb * smoothstep(0.99996, 0.99999, mu) * 900.0; }
    else { col += vec3f(6.4) * smoothstep(0.99996, 0.99999, mu) * 900.0; }
    if (u.sun2.w > 0.0) {
      let off = length(rd - u.sun2.xyz); let r = u.sun2.w;
      col += u.sun2Col.rgb * (smoothstep(r * 1.15, r * 0.85, off) + 0.0016 * r / (off + r) * exp(-off * 9.0));
    }
  } else {
    col = hdr * airKeep(airDepth(ro, rd, tScene)) + air.full * shade + air.amb * ambient * 0.5;
  }
  // Rain between here and there greys things out.
  let rainK = rainThick();
  if (rainK > 0.0 && !isSky) {
    let k = exp(-rainK * tScene);
    col = col * k + ambient * (1.0 - k);
  }

  // ---- Clouds ----
  col = col * soft.cloud.a + soft.cloud.rgb;

  // ---- Smoke and flames ----
  let veil = textureSampleLevel(veilTex, smp, vec2f(in.uv.x * 0.5 + 0.5, 0.5 - in.uv.y * 0.5), 0.0);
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

  // Linear light: the eye (eye.js) and the web's lens (web.js) make the picture from it.
  return vec4f(min(col, vec3f(2e4)), 1.0);
}
`;

import { PITCH, SUN_RADIUS } from './sim/universe.js';

// The galaxy as a volume of light and dust, and the stars and galaxies drawn as points and small discs.
//
// The arms are logarithmic spirals. Young blue stars and pink hydrogen clouds gather on the arms and dust lines
// their inner edges, where gas piles up as it enters the wave (Roberts 1969). Light and dust fall off outward and
// away from the middle plane exponentially (van der Kruit and Searle 1981).

const COMMON = /* wgsl */ `
const PI = 3.14159265; const MAP = 70.0; // the galaxy map reaches this far from the middle, in thousands of light years
struct View { eye: vec4f, right: vec4f, up: vec4f, fwd: vec4f, a: vec4f, b: vec4f };
// eye.w: distance from the sun; right.w: tan of half the field of view; up.w: aspect; fwd.w: time
// a: size in pixels, strength of the galaxy, strength of the stars; b: strength of the far galaxies, exposure, 0, 0
fn hash2(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn noise2(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1, 0)), w.x), mix(hash2(i + vec2f(0, 1)), hash2(i + vec2f(1, 1)), w.x), w.y); }
fn fbm2(p0: vec2f, n: i32) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < n; i++) { s += a * noise2(p); p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.52; } return s; }
struct Quad { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vsFull(@builtin(vertex_index) i: u32) -> Quad { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return Quad(vec4f(p * 2.0 - 1.0, 0, 1), p * 2.0 - 1.0); }
`;

/** Paints the face-on map once: r old stars on the arms, g young stars, b dust, a hydrogen clouds. */
export const MAP_WGSL = COMMON + /* wgsl */ `
@fragment fn fs(in: Quad) -> @location(0) vec4f {
  let p = in.uv * MAP; let r = length(p) + 1e-3; let ang = atan2(p.y, p.x);
  // Feathers: noise stretched along the arms, because the disc turns faster inside than outside.
  let l = log(r); let along = vec2f(cos(ang), sin(ang)) * 3.0;
  let bend = (fbm2(p * 0.12 + 3.0, 5) - 0.5) * 3.4 + (fbm2(p * 0.5 + 9.0, 5) - 0.5) * 1.8;
  let turn = ang + l / ${PITCH.toFixed(6)};
  let wave = 2.0 * turn + bend; let half = turn * 4.0 + bend * 1.6 + 0.9;
  let shear = vec2f(l * 9.0 + ang * 2.0, ang * 1.2 - l * 5.4); let sheared = fbm2(p * 0.5 + vec2f(cos(turn), sin(turn)) * 2.2, 7);
  let major = pow(0.5 + 0.5 * cos(wave), 2.6); let minor = pow(0.5 + 0.5 * cos(half), 4.0) * smoothstep(9.0, 18.0, r);
  let fine = fbm2(p * 1.1 + 21.0, 8); let tiny = fbm2(p * 9.0, 5);
  let edge = smoothstep(62.0, 34.0, r); let inside = smoothstep(7.0, 13.0, r);
  let arm = (major + 0.5 * minor) * (0.35 + 1.3 * sheared);
  let young = arm * pow(fine * 1.75, 2.4) * (0.55 + 1.1 * tiny) * inside * edge;
  let knots = pow(max(fbm2(p * 2.6 + 70.0, 6) * tiny * 4.0 - 1.18, 0.0), 1.3) * (major + 0.6 * minor) * inside * edge * 5.0;
  // Dust runs ahead of the bright ridge, on the side the gas comes in from, with spurs reaching across the gaps.
  let lane = pow(0.5 + 0.5 * cos(wave + 0.85), 5.0) + 0.55 * pow(0.5 + 0.5 * cos(half + 0.8), 7.0);
  let web = pow(1.0 - abs(2.0 * fbm2(p * 0.7 + 40.0, 8) - 1.0), 6.0);
  let dust = (lane * (0.2 + 1.9 * fine) * 1.7 + web * (0.5 + 1.6 * arm) + 0.06) * (0.3 + 1.4 * tiny) * smoothstep(2.5, 8.0, r) * smoothstep(58.0, 26.0, r);
  return vec4f(0.45 + 0.9 * arm, young, dust, knots);
}`;

/** The galaxy volume, marched at half size. */
export const DISC_WGSL = COMMON + /* wgsl */ `
@group(0) @binding(0) var<uniform> v: View; @group(0) @binding(1) var map: texture_2d<f32>; @group(0) @binding(2) var smp: sampler;
@fragment fn fs(in: Quad) -> @location(0) vec4f {
  let rd = normalize(v.fwd.xyz + in.uv.x * v.up.w * v.right.w * v.right.xyz + in.uv.y * v.right.w * v.up.xyz);
  let eye = v.eye.xyz - vec3f(${SUN_RADIUS.toFixed(1)}, 0.0, 0.0);
  // The part of the ray inside a flat cylinder round the disc.
  const H = 9.0; const R = 66.0;
  let inv = 1.0 / select(rd.y, 1e-5, abs(rd.y) < 1e-5); let ya = (-H - eye.y) * inv; let yb = (H - eye.y) * inv;
  let aa = dot(rd.xz, rd.xz); let bb = dot(eye.xz, rd.xz); let cc = dot(eye.xz, eye.xz) - R * R; let disc = bb * bb - aa * cc;
  if (disc <= 0.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let q = sqrt(disc); let t0 = max(max(min(ya, yb), (-bb - q) / aa), 0.0); let t1 = min(max(ya, yb), (-bb + q) / aa);
  if (t1 <= t0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  // Steps crowd toward the middle plane, where the dust and the young stars are.
  let tm = clamp(-eye.y * inv, t0, t1); const N = 26;
  let jit = hash2(in.pos.xy + 0.5); var glow = vec3f(0.0); var keep = vec3f(1.0); var prev = t0;
  for (var i = 0; i < 2 * N; i++) {
    var t: f32;
    if (i < N) { let f = 1.0 - f32(i + 1) / f32(N); t = tm - (tm - t0) * f * f * f; } else { let f = f32(i - N + 1) / f32(N); t = tm + (t1 - tm) * f * f * f; }
    let dt = t - prev; if (dt <= 0.0) { continue; }
    let p = eye + rd * (prev + dt * jit); prev = t;
    let r = length(p.xz); let y = abs(p.y);
    let m = textureSampleLevel(map, smp, p.xz / MAP * vec2f(0.5, -0.5) + 0.5, 0.0);
    let fade = smoothstep(64.0, 48.0, r);
    let old = 0.085 * exp(-r / 9.0) * exp(-y / 1.0) * m.r * fade * 3.0;
    // A bar and a round bulge of old yellow stars.
    let c = 0.89; let s = 0.45; let bar = vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c) / vec3f(7.2, 2.3, 2.9);
    let core = 0.85 * exp(-length(bar) * 2.6) + 2.4 * exp(-length(p * vec3f(1.0, 1.4, 1.0)) * 1.5);
    let young = 0.8 * m.g * exp(-r / 17.0) * exp(-y / 0.28); let pink = 0.3 * m.a * exp(-r / 20.0) * exp(-y / 0.2);
    let dust = m.b * 6.5 * exp(-r / 19.0) * exp(-y / 0.3);
    let light = old * vec3f(1.0, 0.76, 0.5) + core * vec3f(1.0, 0.7, 0.4) + young * vec3f(0.42, 0.66, 1.25) + pink * vec3f(1.3, 0.28, 0.5);
    // Dust takes more blue than red light (Cardelli, Clayton and Mathis 1989).
    let cut = exp(-dust * dt * vec3f(0.75, 1.0, 1.32)); glow += keep * light * dt * (0.5 + 0.5 * cut); keep *= cut;
  }
  return vec4f(glow * v.a.z, dot(keep, vec3f(0.333)));
}`;

/** Stars and far galaxies as sprites that never get smaller than a pixel: they lose light instead. */
export const SPRITE_WGSL = COMMON + /* wgsl */ `
@group(0) @binding(0) var<uniform> v: View;
struct Out { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) light: vec3f, @location(2) @interpolate(flat) n: vec3f, @location(3) @interpolate(flat) k: vec4f };
fn corner(i: u32) -> vec2f { return vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0; }
fn place(rel: vec3f) -> vec3f { return vec3f(dot(rel, v.right.xyz), dot(rel, v.up.xyz), dot(rel, v.fwd.xyz)); }
@vertex fn vsStar(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) c: vec4f) -> Out {
  var o: Out; let rel = at.xyz - v.eye.xyz; let p = place(rel); let d = length(rel); let reach = c.w; let D = v.eye.w;
  // A shell shows while the view is about its own size.
  var show = smoothstep(0.12, 0.5, reach / D) * (1.0 - smoothstep(20.0, 60.0, reach / D)) * smoothstep(70.0, 20.0, D);
  var flux = at.w / max(d * d, 1e-9) * show * 0.055;
  if (reach <= 0.0) { flux = at.w * smoothstep(6.0, 40.0, D) * 0.045 * min(1.0, pow(90.0 / d, 2.0)); }
  let size = 1.05 + min(2.6, pow(flux, 0.33)); // pixels
  o.uv = corner(i) * 2.2; o.light = c.rgb * min(flux * 1.5, 7.0) * v.a.w; o.n = vec3f(0.0); o.k = vec4f(-1.0, 0.0, 0.0, 0.0);
  if (p.z <= 0.0 || flux < 0.002) { o.pos = vec4f(0, 0, 2, 1); return o; }
  o.pos = vec4f(p.xy / vec2f(v.right.w * v.up.w, v.right.w) / p.z + o.uv * size / v.a.xy * 2.0 * 0.5, 0.5, 1.0); return o;
}
@vertex fn vsGalaxy(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32, @location(0) at: vec4f, @location(1) n: vec4f, @location(2) c: vec4f) -> Out {
  var o: Out; let rel = at.xyz - v.eye.xyz * 0.001; let p = place(rel); let d = length(rel);
  o.pos = vec4f(0, 0, 2, 1); if (p.z <= 0.001) { return o; }
  let grow = v.b.w; let px = at.w * grow / p.z / v.right.w * v.a.y * 0.5; let size = max(px, 0.95);
  // Light from far galaxies is reddened by the stretching of space and fades with distance.
  let far = d / 1500.0; let shown = pow(px / size, 1.25);
  o.light = mix(c.rgb, vec3f(1.0, 0.62, 0.42), clamp(far * 0.75, 0.0, 0.75)) * c.w * shown * exp(-far * 0.7) * v.b.x * smoothstep(0.02, 0.25, p.z);
  o.uv = corner(i) * select(1.0, 2.2, size < 1.6); o.n = place(n.xyz); o.k = vec4f(n.w, size, f32(id % 977u), atan2(p.y, p.x));
  o.pos = vec4f(p.xy / vec2f(v.right.w * v.up.w, v.right.w) / p.z + o.uv * size / v.a.xy * 2.0, 0.5, 1.0); return o;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
  let g = exp(-dot(in.uv, in.uv) * 2.2);
  if (in.k.x < 0.0 || in.k.y < 1.6) { return vec4f(in.light * g, 0.0); }
  let e = length(in.uv); if (e > 1.0) { discard; }
  let edge = smoothstep(1.0, 0.72, e);
  if (in.k.x > 0.7) { // smooth oval of old stars
    let q = length(vec2f(in.uv.x * cos(in.k.z) + in.uv.y * sin(in.k.z), (in.uv.y * cos(in.k.z) - in.uv.x * sin(in.k.z)) * (1.0 + 0.9 * in.k.x - 0.6)));
    return vec4f(in.light * (exp(-q * 5.0) * 0.9 + exp(-q * 24.0) * 2.6) * edge, 0.0);
  }
  // The point of the tilted disc behind this pixel.
  let nz = select(-1.0, 1.0, in.n.z >= 0.0) * max(abs(in.n.z), 0.16); let h = -dot(in.uv, in.n.xy) / nz; let q = vec3f(in.uv, h);
  let r = length(q); let a = normalize(cross(in.n, vec3f(0.31, 0.77, 0.55))); let b = cross(in.n, a); let ang = atan2(dot(q, b), dot(q, a));
  let detail = smoothstep(3.0, 9.0, in.k.y); let wave = 2.0 * ang + (4.0 + 6.0 * in.k.x) * log(r + 0.03) + in.k.z;
  let rough = fbm2(q.xy * 5.0 + in.k.z, 4);
  let arm = mix(0.5, pow(0.5 + 0.5 * cos(wave + rough * 2.4), 2.0) * (0.4 + 1.5 * rough), detail); let lane = 1.0 - detail * 0.55 * pow(0.5 + 0.5 * cos(wave + rough * 2.4 + 1.0), 5.0);
  let body = exp(-r * 3.4) * (0.35 + 1.7 * arm) * lane * smoothstep(1.05, 0.7, r);
  let bulge = exp(-length(vec2f(e, h * 0.4)) * 17.0);
  return vec4f((in.light * body * 1.5 + vec3f(1.0, 0.72, 0.45) * bulge * 2.2 * max(in.light.r, in.light.b)) * edge, 0.0);
}`;

/** Bright parts at quarter size, blurred each way, then laid over the picture with a filmic curve. */
export const POST_WGSL = COMMON + /* wgsl */ `
@group(0) @binding(0) var<uniform> v: View; @group(0) @binding(1) var a: texture_2d<f32>; @group(0) @binding(2) var smp: sampler; @group(0) @binding(3) var b: texture_2d<f32>;
fn at(in: Quad) -> vec2f { return in.uv * vec2f(0.5, -0.5) + 0.5; }
@fragment fn copy(in: Quad) -> @location(0) vec4f { return textureSampleLevel(a, smp, at(in), 0.0); }
@fragment fn bright(in: Quad) -> @location(0) vec4f {
  let s = 1.0 / vec2f(textureDimensions(a)); var c = vec3f(0.0);
  for (var i = 0; i < 4; i++) { let o = vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0; c += min(textureSampleLevel(a, smp, at(in) + o * s, 0.0).rgb, vec3f(6.0)); }
  return vec4f(c * 0.25, 1.0);
}
fn blur(uv: vec2f, d: vec2f) -> vec4f {
  let s = d / vec2f(textureDimensions(a)); var c = vec3f(0.0); var w = 0.0;
  for (var i = -12; i <= 12; i++) { let x = f32(i); let k = exp(-x * x / 9.0) + 0.16 * exp(-x * x / 70.0); c += textureSampleLevel(a, smp, uv + s * x, 0.0).rgb * k; w += k; }
  return vec4f(c / w, 1.0);
}
@fragment fn across(in: Quad) -> @location(0) vec4f { return blur(at(in), vec2f(1.0, 0.0)); }
@fragment fn down(in: Quad) -> @location(0) vec4f { return blur(at(in), vec2f(0.0, 1.0)); }
@fragment fn show(in: Quad) -> @location(0) vec4f {
  let c = (textureSampleLevel(a, smp, at(in), 0.0).rgb + textureSampleLevel(b, smp, at(in), 0.0).rgb * 0.42) * v.b.y;
  let m = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return vec4f(pow(clamp(m, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.0)) + (hash2(in.pos.xy + v.fwd.w) - 0.5) / 255.0, 1.0);
}`;

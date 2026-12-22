// A spider's web with dew, drawn over a patch of ground, and the lens that focuses on it.
// The web is small and the ground is large, so it has its own space: metres from the hub, z out of the web.
// Every picture is the average of many, each from another point of the lens and part of a pixel (Cook, Porter and
// Carpenter 1984), which gives soft focus and smooth threads together.
import { BONES, HAIR_FLOATS, PART, SPIDER_FLOATS, buildSpider, poseSpider, sheet } from './spider.js';
import { dropAt, fallSpeed, layOrbWeb, letGo, randomFrom, stepWeb } from './sim/orbweb.js';

const HDR = 'rgba16float', MAX_SAMPLES = 64, UNIFORMS = 64, FACE = 512;
const THREAD_FLOATS = 8, DROP_FLOATS = 8;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const COMMON = /* wgsl */ `
struct U {
  eye: vec4f, right: vec4f, up: vec4f, fwd: vec4f, // w: tan of half the view, aspect, near, far
  sun: vec4f, sunCol: vec4f,
  lens: vec4f,    // focus distance, lens radius, samples, height in pixels
  basis: vec4f,   // cos and sin of the web's turn, live background share, exposure
  a0: vec4f, a1: vec4f, a2: vec4f, a3: vec4f, // the abdomen's centre and axes over their half lengths
  c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f, // the same for the carapace
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var env: texture_cube<f32>;
const PI = 3.14159265;
fn toWorld(d: vec3f) -> vec3f { return vec3f(d.x * u.basis.x + d.z * u.basis.y, d.y, -d.x * u.basis.y + d.z * u.basis.x); }
fn around(d: vec3f, lod: f32) -> vec3f { return textureSampleLevel(env, smp, toWorld(d), lod).rgb; }
fn hash1(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }
fn hash3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn noise3(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3f(1.0, 0.0, 0.0)), w.x), mix(hash3(i + vec3f(0.0, 1.0, 0.0)), hash3(i + vec3f(1.0, 1.0, 0.0)), w.x), w.y),
    mix(mix(hash3(i + vec3f(0.0, 0.0, 1.0)), hash3(i + vec3f(1.0, 0.0, 1.0)), w.x), mix(hash3(i + vec3f(0.0, 1.0, 1.0)), hash3(i + vec3f(1.0, 1.0, 1.0)), w.x), w.y), w.z);
}
fn fbm3(p: vec3f) -> f32 { return noise3(p) * 0.5 + noise3(p * 2.03 + 7.1) * 0.25 + noise3(p * 4.1 + 3.7) * 0.15 + noise3(p * 8.3) * 0.1; }
`;

const SCENE = COMMON + /* wgsl */ `
@group(0) @binding(3) var<storage, read> bones: array<vec4f>;
@group(0) @binding(4) var sceneDepth: texture_depth_2d;
struct S { at: vec4f }; // lens offset, pixel offset
@group(1) @binding(0) var<uniform> s: S;

fn project(p: vec3f) -> vec4f {
  let d = p - u.eye.xyz;
  let c = vec3f(dot(u.right.xyz, d), dot(u.up.xyz, d), dot(u.fwd.xyz, d));
  // The picture slides against the lens so that whatever is in focus stays put.
  let xy = c.xy + s.at.xy * u.lens.y * (c.z / u.lens.x - 1.0);
  let near = u.fwd.w * 0.01; let far = 80.0;
  let zoom = 1.0 / u.right.w;
  return vec4f(xy.x * zoom / u.up.w + s.at.z * c.z, xy.y * zoom + s.at.w * c.z, (c.z * far - near * far) / (far - near), c.z);
}
fn lensEye() -> vec3f { return u.eye.xyz + (u.right.xyz * s.at.x + u.up.xyz * s.at.y) * u.lens.y; }
fn pixelAt(p: vec3f) -> f32 { return dot(u.fwd.xyz, p - u.eye.xyz) * 2.0 * u.right.w / u.lens.w; }
// Whatever stands between the eye and the web in the world hides it.
fn hidden(pos: vec4f) -> bool {
  if (u.basis.z < 0.001) { return false; }
  let d = textureLoad(sceneDepth, clamp(vec2i(pos.xy), vec2i(0), vec2i(textureDimensions(sceneDepth)) - 1), 0);
  if (d >= 1.0) { return false; }
  let near = u.fwd.w; let far = u.eye.w;
  return (near * far / (near - far)) / (d + far / (near - far)) < pos.w - 0.12;
}

// Shade from the spider's own body: how much of the sun an ellipsoid hides, soft at the edge.
fn behind(p: vec3f, c: vec4f, x: vec4f, y: vec4f, z: vec4f) -> f32 {
  let d = p - c.xyz; let q = vec3f(dot(x.xyz, d), dot(y.xyz, d), dot(z.xyz, d));
  let l = vec3f(dot(x.xyz, u.sun.xyz), dot(y.xyz, u.sun.xyz), dot(z.xyz, u.sun.xyz));
  let t = -dot(q, l) / dot(l, l);
  let near = length(q + l * max(t, 0.0));
  return select(1.0, smoothstep(0.82, 1.12, near), t > 0.0);
}
fn sunSeen(p: vec3f, part: f32) -> f32 {
  var k = 1.0;
  if (part != ${PART.abdomen}.0) { k *= behind(p, u.a0, u.a1, u.a2, u.a3); }
  if (part != ${PART.carapace}.0 && part != ${PART.eye}.0) { k *= behind(p, u.c0, u.c1, u.c2, u.c3); }
  return k;
}
fn bodyShade(p: vec3f, n: vec3f, part: f32) -> f32 {
  // Sky light that the abdomen and carapace keep off the legs.
  var k = 1.0;
  if (part != ${PART.abdomen}.0) { let d = u.a0.xyz - p; let r = 0.0036; k *= 1.0 - 0.75 * max(dot(n, normalize(d)), 0.0) * min(1.0, r * r / dot(d, d)); }
  if (part != ${PART.carapace}.0) { let d = u.c0.xyz - p; let r = 0.0024; k *= 1.0 - 0.75 * max(dot(n, normalize(d)), 0.0) * min(1.0, r * r / dot(d, d)); }
  return k;
}

// ---- Skin ----
struct VOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) own: vec3f, @location(3) uv: vec2f, @location(4) @interpolate(flat) part: f32 };
@vertex fn vsBody(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) tag: vec4f) -> VOut {
  let b = u32(tag.x) * 3u; let q = vec4f(p, 1.0);
  var o: VOut;
  o.p = vec3f(dot(bones[b], q), dot(bones[b + 1u], q), dot(bones[b + 2u], q));
  o.n = vec3f(dot(bones[b].xyz, n), dot(bones[b + 1u].xyz, n), dot(bones[b + 2u].xyz, n));
  o.own = p * 1000.0; o.uv = tag.zw; o.part = tag.y;
  o.pos = project(o.p);
  return o;
}
fn drop2(p: vec2f, c: vec2f, r: vec2f) -> f32 { let q = (p - c) / r; return 1.0 - smoothstep(0.72, 1.06, length(q)); }
struct Skin { c: vec3f, rough: f32, through: f32, bump: vec3f };
fn abdomenSkin(q: vec3f) -> Skin {
  var o: Skin;
  let grain = fbm3(q * 5.0); let blotch = fbm3(q * 1.3 + 9.0);
  var c = mix(vec3f(0.30, 0.125, 0.042), vec3f(0.5, 0.27, 0.11), smoothstep(0.3, 0.75, blotch));
  c = mix(c, vec3f(0.12, 0.05, 0.02), smoothstep(0.52, 0.75, grain) * 0.7);
  let top = smoothstep(0.1, 1.2, q.z);
  // The folium: a leaf-shaped field with scalloped dark edges and a pale line outside them.
  let edge = 2.35 * smoothstep(-4.9, 0.6, q.y) * (1.0 - 0.5 * smoothstep(1.2, 4.2, q.y)) + 0.27 * sin(q.y * 4.1 + 0.6) + 0.12 * (fbm3(q * 2.7) - 0.5);
  let off = abs(q.x) - edge;
  c = mix(c, mix(vec3f(0.17, 0.066, 0.022), vec3f(0.33, 0.15, 0.052), blotch), smoothstep(0.1, -0.1, off) * top * 0.85);
  c = mix(c, vec3f(0.045, 0.017, 0.008), smoothstep(0.24, 0.02, abs(off + 0.1)) * top * 0.9);
  c = mix(c, vec3f(0.72, 0.53, 0.3), smoothstep(0.17, 0.02, abs(off - 0.2)) * top * 0.75);
  // The cross: white cells of guanine showing through the skin.
  let p = vec2f(abs(q.x), q.y); var white = 0.0;
  white = max(white, drop2(q.xy, vec2f(0.0, 3.05), vec2f(0.25, 0.62)));
  white = max(white, drop2(q.xy, vec2f(0.0, 1.85), vec2f(0.3, 0.42)));
  white = max(white, drop2(q.xy, vec2f(0.02, 0.98), vec2f(0.24, 0.34)));
  white = max(white, drop2(q.xy, vec2f(-0.02, 0.2), vec2f(0.2, 0.3)));
  white = max(white, drop2(p, vec2f(0.78, 1.98), vec2f(0.4, 0.24)));
  white = max(white, drop2(p, vec2f(1.5, 2.12), vec2f(0.24, 0.17)));
  white = max(white, drop2(p, vec2f(0.72, -0.75), vec2f(0.17, 0.21)));
  white = max(white, drop2(p, vec2f(0.6, -1.6), vec2f(0.14, 0.18)));
  white = max(white, drop2(p, vec2f(0.46, -2.4), vec2f(0.11, 0.14)));
  white *= top * (0.75 + 0.5 * noise3(q * 9.0));
  c = mix(c, vec3f(0.93, 0.87, 0.72), clamp(white, 0.0, 1.0));
  // Pits where muscles fasten inside.
  let pits = max(drop2(p, vec2f(1.15, 0.55), vec2f(0.17)), drop2(p, vec2f(1.2, -0.5), vec2f(0.14)));
  c *= 1.0 - 0.72 * pits * top;
  c = mix(c, vec3f(0.1, 0.055, 0.03), smoothstep(-0.6, -2.0, q.z) * 0.75);
  o.c = c; o.rough = 0.46; o.through = 0.12;
  o.bump = vec3f(noise3(q * 11.0) - 0.5, noise3(q * 11.0 + 20.0) - 0.5, noise3(q * 11.0 + 40.0) - 0.5) * 0.42 - vec3f(sign(q.x), 0.0, 0.0) * 0.0;
  return o;
}
fn skinOf(part: f32, q: vec3f, uv: vec2f) -> Skin {
  if (part == ${PART.abdomen}.0) { return abdomenSkin(q); }
  var o: Skin; o.rough = 0.36; o.through = 0.1; o.bump = vec3f(0.0);
  let grain = fbm3(q * 6.0);
  if (part == ${PART.eye}.0) { o.c = vec3f(0.006, 0.005, 0.005); o.rough = 0.04; o.through = 0.0; return o; }
  if (part == ${PART.carapace}.0) {
    var c = mix(vec3f(0.36, 0.19, 0.08), vec3f(0.2, 0.09, 0.034), smoothstep(0.35, 0.7, grain));
    c = mix(c, vec3f(0.075, 0.032, 0.014), smoothstep(0.55, 0.1, abs(q.x) - 0.12 * q.y) * smoothstep(-2.4, 0.4, q.y) * 0.8);
    c = mix(c, vec3f(0.07, 0.03, 0.015), smoothstep(1.55, 2.1, abs(q.x)) * 0.7);
    o.c = c; o.bump = (vec3f(noise3(q * 14.0), noise3(q * 14.0 + 9.0), noise3(q * 14.0 + 5.0)) - 0.5) * 0.25; return o;
  }
  if (part == ${PART.jaw}.0) { o.c = mix(vec3f(0.17, 0.07, 0.028), vec3f(0.05, 0.018, 0.01), smoothstep(0.2, 0.9, uv.y)); o.rough = 0.2; return o; }
  if (part == ${PART.spinneret}.0) { o.c = vec3f(0.12, 0.06, 0.03) * (0.7 + 0.6 * grain); return o; }
  // Legs: straw, ringed with dark brown at each joint and half way, speckled where hairs are rooted.
  var ringed = smoothstep(0.7, 0.86, uv.y) + 0.8 * smoothstep(0.13, 0.04, abs(uv.y - 0.38 - 0.03 * sin(uv.x * 12.6)));
  if (part == ${PART.femur}.0) { ringed = smoothstep(0.6, 0.85, uv.y) + 0.3 * smoothstep(0.2, 0.05, abs(uv.y - 0.4)); }
  if (part == ${PART.patella}.0) { ringed = 0.45 + 0.4 * smoothstep(0.6, 0.9, uv.y); }
  if (part == ${PART.tarsus}.0) { ringed = smoothstep(0.35, 0.75, uv.y); }
  if (part == ${PART.coxa}.0) { ringed = 0.2; }
  let straw = mix(vec3f(0.64, 0.41, 0.19), vec3f(0.47, 0.24, 0.085), grain);
  var c = mix(straw, vec3f(0.115, 0.043, 0.016), clamp(ringed * (0.8 + 0.5 * grain), 0.0, 0.95));
  c *= 1.0 - 0.45 * smoothstep(0.62, 0.8, noise3(q * vec3f(13.0, 9.0, 13.0)));
  o.c = c; o.rough = 0.3; o.through = 0.55 * (1.0 - 0.7 * clamp(ringed, 0.0, 1.0));
  o.bump = (vec3f(noise3(q * 16.0), noise3(q * 16.0 + 9.0), noise3(q * 16.0 + 5.0)) - 0.5) * 0.3;
  return o;
}
fn barkSkin(p: vec3f, uv: vec2f, n: vec3f) -> Skin {
  var o: Skin; let q = vec3f(uv.x * 9.0, uv.y * 60.0, 0.0);
  let long = fbm3(vec3f(q.x * 2.2, q.y * 0.45, 1.0)); let fine = fbm3(p * 900.0); let cracks = smoothstep(0.42, 0.56, long);
  var c = mix(vec3f(0.045, 0.03, 0.021), vec3f(0.2, 0.15, 0.105), cracks) * (0.6 + 0.8 * fine);
  let lichen = smoothstep(0.56, 0.64, fbm3(p * 60.0 + 4.0)) * smoothstep(0.35, 0.6, fine);
  c = mix(c, vec3f(0.36, 0.42, 0.3), lichen * 0.7);
  let moss = smoothstep(0.05, 0.75, n.y * 0.8 + fbm3(p * 45.0) - 0.42);
  c = mix(c, mix(vec3f(0.04, 0.085, 0.012), vec3f(0.17, 0.26, 0.035), fbm3(p * 1500.0)), moss);
  o.c = c; o.rough = 0.72; o.through = moss * 0.25;
  let e = vec3f(fbm3(p * 800.0) - 0.5, fbm3(p * 800.0 + 9.0) - 0.5, fbm3(p * 800.0 + 21.0) - 0.5);
  o.bump = e * (1.1 + moss * 1.2); return o;
}
fn leafSkin(uv: vec2f) -> Skin {
  var o: Skin; let x = abs(uv.x - 0.5) * 2.0; let v = uv.y;
  let side = abs(fract(v * 8.0 - x * 1.6) - 0.5) * 2.0; let vein = max(smoothstep(0.07, 0.0, x), smoothstep(0.13, 0.02, side) * 0.75);
  let net = smoothstep(0.35, 0.6, noise3(vec3f(uv * vec2f(38.0, 60.0), 2.0)));
  o.c = mix(vec3f(0.035, 0.105, 0.015), vec3f(0.09, 0.2, 0.03), net * 0.6 + 0.3 * noise3(vec3f(uv * 5.0, 8.0)));
  o.c = mix(o.c, vec3f(0.22, 0.32, 0.09), vein * 0.7); o.rough = 0.3; o.through = 0.75 * (1.0 - vein * 0.4);
  o.bump = vec3f((side - 0.5) * 0.35, 0.0, (net - 0.5) * 0.2); return o;
}
fn specular(n: vec3f, v: vec3f, l: vec3f, rough: f32) -> f32 {
  let h = normalize(v + l); let a = rough * rough; let nh = max(dot(n, h), 0.0); let d = nh * nh * (a * a - 1.0) + 1.0;
  let nl = max(dot(n, l), 0.0); let nv = max(dot(n, v), 0.02); let k = a * 0.5;
  let f = 0.04 + 0.96 * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  return a * a / (PI * d * d) * f * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
}
@fragment fn fsBody(in: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  if (hidden(in.pos)) { discard; }
  let v = normalize(lensEye() - in.p); var n = normalize(in.n);
  if (in.part >= ${PART.leaf}.0 && dot(n, v) < 0.0) { n = -n; }
  var k: Skin;
  if (in.part == ${PART.bark}.0) { k = barkSkin(in.p, in.uv, n); }
  else if (in.part >= ${PART.leaf}.0) { k = leafSkin(in.uv); }
  else { k = skinOf(in.part, in.own, in.uv); }
  n = normalize(n + k.bump);
  let l = u.sun.xyz; let plantish = in.part >= ${PART.bark}.0;
  var seen = 1.0; var open = 1.0;
  if (!plantish) { seen = sunSeen(in.p, in.part); open = bodyShade(in.p, n, in.part); }
  let r = reflect(-v, n); let fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0) * (1.0 - k.rough);
  let nl = max(dot(n, l), 0.0);
  var c = k.c * (u.sunCol.rgb * nl * seen / PI * 2.2 + around(n, 6.0) * open);
  // Thin parts glow with light from behind.
  c += k.c * sqrt(k.c) * u.sunCol.rgb * k.through * pow(max(dot(-n, l) * 0.5 + 0.5, 0.0), 2.0) * mix(seen, 1.0, 0.25) * 0.9;
  c += u.sunCol.rgb * specular(n, v, l, k.rough) * seen + around(r, 1.0 + k.rough * 7.0) * fres * open;
  return vec4f(c, 1.0);
}

// ---- Hairs: ribbons no wider than they should be, or fainter where a pixel is wider than they are ----
struct HOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) t: vec3f, @location(2) look: vec4f, @location(3) @interpolate(flat) part: f32 };
@vertex fn vsHair(@builtin(vertex_index) vi: u32, @location(0) root: vec4f, @location(1) way: vec4f, @location(2) tag: vec2f) -> HOut {
  let b = u32(tag.x) * 3u; let q = vec4f(root.xyz, 1.0);
  let base = vec3f(dot(bones[b], q), dot(bones[b + 1u], q), dot(bones[b + 2u], q));
  let d = vec3f(dot(bones[b].xyz, way.xyz), dot(bones[b + 1u].xyz, way.xyz), dot(bones[b + 2u].xyz, way.xyz));
  var steps = array<vec2f, 9>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(-1.0, 0.5), vec2f(1.0, 0.0), vec2f(1.0, 0.5), vec2f(-1.0, 0.5), vec2f(-1.0, 0.5), vec2f(1.0, 0.5), vec2f(0.0, 1.0));
  let c = steps[vi]; let along = c.y;
  let droop = vec3f(0.0, -1.0, 0.0) * along * along * root.w * 0.16;
  let p = base + d * root.w * along + droop;
  let v = normalize(lensEye() - p); let side = normalize(cross(d, v));
  let own = way.w * (1.0 - along * 0.75); let px = pixelAt(p) * 0.62; let half = max(own, px);
  var o: HOut; o.p = p + side * half * c.x; o.pos = project(o.p); o.t = d;
  o.look = vec4f(min(1.0, own / px), along, hash1(root.x * 9e3 + root.y * 7e3 + root.z * 5e3), way.w * 1e5); o.part = tag.y; return o;
}
fn threadLight(t: vec3f, v: vec3f, wide: f32) -> f32 { // bright where the thread lies square to the half vector (Marschner and others 2003)
  let h = normalize(v + u.sun.xyz); let k = dot(t, h) / wide; return exp(-k * k);
}
@fragment fn fsHair(in: HOut) -> @location(0) vec4f {
  if (hidden(in.pos)) { discard; }
  let part = floor(in.part); let v = normalize(lensEye() - in.p); let t = normalize(in.t);
  let stout = smoothstep(2.0, 2.8, in.look.w);
  var c = mix(vec3f(0.36, 0.2, 0.09), vec3f(0.72, 0.56, 0.38), in.look.z);
  if (part == ${PART.abdomen}.0) { c = mix(vec3f(0.3, 0.14, 0.05), vec3f(0.66, 0.46, 0.27), in.look.z); }
  if (part == ${PART.carapace}.0) { c = mix(vec3f(0.6, 0.48, 0.34), vec3f(0.82, 0.74, 0.62), in.look.z); }
  c = mix(c, vec3f(0.07, 0.032, 0.016), stout);
  let seen = sunSeen(in.p, part); let l = u.sun.xyz;
  let across = sqrt(max(1.0 - pow(dot(t, l), 2.0), 0.0)); let through = pow(max(dot(-v, l), 0.0), 5.0);
  var o = c * (u.sunCol.rgb * across * 0.3 * seen + around(-v, 6.0) * 0.45 + around(normalize(cross(t, cross(v, t))), 6.0) * 0.5);
  o += u.sunCol.rgb * seen * (threadLight(t, v, 0.16) * 0.16 + through * across * 1.1) * mix(c, vec3f(1.0), 0.25);
  let a = in.look.x; return vec4f(o * a, a);
}

// ---- Threads ----
struct TOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) t: vec3f, @location(2) look: vec2f };
@vertex fn vsThread(@builtin(vertex_index) vi: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> TOut {
  var steps = array<vec2f, 6>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let c = steps[vi]; let p = mix(a.xyz, b.xyz, c.y); let t = normalize(b.xyz - a.xyz);
  let v = normalize(lensEye() - p); let side = normalize(cross(t, v));
  let px = pixelAt(p) * 0.6; let half = max(a.w, px);
  var o: TOut; o.p = p + side * half * c.x; o.pos = project(o.p); o.t = t; o.look = vec2f(min(1.0, a.w / px), b.w); return o;
}
@fragment fn fsThread(in: TOut) -> @location(0) vec4f {
  if (hidden(in.pos)) { discard; }
  let v = normalize(lensEye() - in.p); let t = normalize(in.t); let l = u.sun.xyz;
  let shine = threadLight(t, v, 0.09); let through = pow(max(dot(-v, l), 0.0), 3.0);
  // Threads a few thousandths of a millimetre across split light into colours.
  let hue = 0.5 + 0.5 * cos(6.28318 * (dot(t, l) * 2.3 + dot(v, l) * 1.7 + in.look.y + vec3f(0.0, 0.33, 0.67)));
  let c = u.sunCol.rgb * (0.1 + shine * (0.9 + 5.0 * through) + 0.25 * through) * mix(vec3f(1.0), hue * 1.5, 0.35) + around(-v, 5.0) * 0.45 + around(reflect(-v, normalize(cross(t, cross(v, t)))), 4.0) * 0.35;
  let a = in.look.x; return vec4f(c * a, a * 0.85);
}

// ---- Drops: true spheres of water, light bent in at the front and out at the back ----
struct DOut { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) c: vec3f, @location(2) x: vec3f, @location(3) y: vec3f, @location(4) @interpolate(flat) form: vec4f };
@vertex fn vsDrop(@builtin(vertex_index) vi: u32, @location(0) c: vec4f, @location(1) form: vec4f) -> DOut {
  var steps = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let e = lensEye(); let v = normalize(e - c.xyz); let x = normalize(cross(vec3f(0.0, 1.0, 0.0), v)); let y = cross(v, x);
  let q = steps[vi] * 1.02; var o: DOut;
  let r = max(c.w, pixelAt(c.xyz) * 0.6);
  o.q = q; o.c = c.xyz; o.x = x; o.y = y; o.form = vec4f(form.x, form.y, c.w, min(1.0, c.w * c.w / (r * r)));
  o.pos = project(c.xyz + (x * q.x + y * q.y * form.x) * r + v * c.w * 0.4); return o;
}
@fragment fn fsDrop(in: DOut) -> @location(0) vec4f {
  // form: height over width, and how far the top is drawn out where it hangs.
  let neck = in.form.y; let w = 1.0 - neck * smoothstep(-0.25, 1.0, in.q.y);
  let rr = (in.q.x * in.q.x) / (w * w) + in.q.y * in.q.y;
  if (rr > 1.0 || hidden(in.pos)) { discard; }
  let v = normalize(lensEye() - in.c); let z = sqrt(1.0 - rr) * w;
  let n = normalize(in.x * (in.q.x / (w * w)) + in.y * (in.q.y / in.form.x + neck * 0.5 * smoothstep(-0.25, 1.0, in.q.y)) + v * (z / (w * w)));
  let into = refract(-v, n, 1.0 / 1.333); let far = n - into * (2.0 * dot(into, n)); let back = normalize(far * vec3f(1.0));
  let m = -back; var out = refract(into, m, 1.333); if (dot(out, out) < 0.01) { out = reflect(into, m); }
  let cosi = max(dot(n, v), 0.0); let f = 0.02 + 0.98 * pow(1.0 - cosi, 5.0); let r = reflect(-v, n); let l = u.sun.xyz;
  var c = around(out, 0.6) * (1.0 - f) * 0.96 + around(r, 0.6) * f;
  // The sun itself, once in the skin of the drop and once gathered through it.
  c += u.sunCol.rgb * (smoothstep(0.9993, 0.99985, dot(r, l)) * f * 700.0 + smoothstep(0.985, 0.9996, dot(out, l)) * 26.0);
  // Colours part near the edge, as in a rainbow.
  let bow = (acos(clamp(dot(out, l), -1.0, 1.0)) - 0.16) * 9.0; c += u.sunCol.rgb * max(vec3f(0.0), vec3f(1.0) - abs(vec3f(bow - 0.9, bow - 0.55, bow - 0.2)) * 3.2) * 0.5;
  let a = in.form.w; return vec4f(c * a, a);
}
`;

const FULL = /* wgsl */ `
struct FOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vsFull(@builtin(vertex_index) i: u32) -> FOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FOut; o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0); o.uv = vec2f(p.x, 1.0 - p.y); return o; }
`;
const COPY = FULL + /* wgsl */ `
@group(0) @binding(0) var smp: sampler; @group(0) @binding(1) var from_: texture_2d<f32>;
override most: f32 = 1e9; override turned: bool = false;
// A cube's faces are seen from inside, so a picture taken by the eye is stored left to right.
@fragment fn fs(in: FOut) -> @location(0) vec4f { return min(textureSampleLevel(from_, smp, select(in.uv, vec2f(1.0 - in.uv.x, in.uv.y), turned), 0.0), vec4f(most)); }
@fragment fn fsAdd(in: FOut) -> @location(0) vec4f { return textureLoad(from_, vec2i(in.pos.xy), 0); }
`;
const LENS = COMMON + FULL + /* wgsl */ `
@group(0) @binding(4) var sceneDepth: texture_depth_2d;
@group(0) @binding(5) var scene: texture_2d<f32>;
@group(0) @binding(6) var layer: texture_2d<f32>;
fn dither(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn depthOf(px: vec2f) -> f32 {
  let d = textureLoad(sceneDepth, clamp(vec2i(px), vec2i(0), vec2i(textureDimensions(sceneDepth)) - 1), 0);
  let near = u.fwd.w; let far = u.eye.w; return select((near * far / (near - far)) / (d + far / (near - far)), far, d >= 1.0);
}
// Radius of the soft disc a point at this depth spreads to, as a share of the picture's height.
fn spread(z: f32) -> f32 { return u.lens.y * abs(1.0 / u.lens.x - 1.0 / z) / (2.0 * u.right.w); }
fn tonemap(c: vec3f) -> vec3f { let x = c * u.basis.w * 0.2; let m = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); return pow(clamp(m, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)); }
@fragment fn fs(in: FOut) -> @location(0) vec4f {
  let jit = dither(in.pos.xy); let q = in.uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); let live = u.basis.z;
  var back = vec3f(0.0); let taps = 72;
  if (live < 0.999) {
    let r = spread(1e5) * 2.0 * u.right.w; let lod = max(0.0, log2(max(r, 1e-5) * 0.34 * ${(FACE / 2).toFixed(1)})); var sum = vec3f(0.0);
    for (var i = 0; i < taps; i++) {
      let a = f32(i) * 2.399963 + jit * 6.28; let k = sqrt((f32(i) + 0.5) / f32(taps)) * r;
      sum += around(normalize(u.fwd.xyz + u.right.xyz * (q.x * u.right.w * u.up.w + cos(a) * k) + u.up.xyz * (q.y * u.right.w + sin(a) * k)), lod);
    }
    back = sum / f32(taps);
  }
  if (live > 0.001) {
    let size = vec2f(textureDimensions(scene)); let own = spread(depthOf(in.pos.xy)); let widest = max(own, spread(1e5) * 0.6);
    var sum = textureSampleLevel(scene, smp, in.uv, 0.0).rgb; var total = 1.0;
    if (widest * size.y > 0.6) {
      let lod = max(0.0, log2(widest * size.y * 0.2));
      for (var i = 0; i < taps; i++) {
        let a = f32(i) * 2.399963 + jit * 6.28; let k = sqrt((f32(i) + 0.5) / f32(taps)) * widest;
        let at = in.uv + vec2f(cos(a) / u.up.w, sin(a)) * k; let z = depthOf(at * size); let theirs = spread(z);
        // A tap counts if its own disc reaches this far; sharp things in front do not smear over what is behind.
        let w = smoothstep(k * 0.8 - 1e-4, k + 1e-4, min(theirs, max(own, theirs * step(z, depthOf(in.pos.xy)))));
        sum += textureSampleLevel(scene, smp, at, lod).rgb * w; total += w;
      }
    }
    back = mix(back, sum / total, live);
  }
  let front = textureLoad(layer, vec2i(in.pos.xy), 0);
  return vec4f(tonemap(back * (1.0 - clamp(front.a, 0.0, 1.0)) + front.rgb) + (jit - 0.5) / 255.0, 1.0);
}
`;

// ---- Twigs the web hangs between ------------------------------------------------
const spline = (pts) => (t) => {
  const n = pts.length - 1, x = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(x), f = x - i, g = (k) => pts[Math.max(0, Math.min(n, k))];
  return g(i).map((_, k) => 0.5 * (2 * g(i)[k] + (g(i + 1)[k] - g(i - 1)[k]) * f + (2 * g(i - 1)[k] - 5 * g(i)[k] + 4 * g(i + 1)[k] - g(i + 2)[k]) * f * f + (3 * g(i)[k] - 3 * g(i + 1)[k] + g(i + 2)[k] - g(i - 1)[k]) * f ** 3));
};
function buildTwigs(seed, drop) {
  const rnd = randomFrom(seed + 77), out = [];
  const tube = (path, r0, r1, nv) => {
    const at = spline(path);
    sheet(out, (a, t) => {
      const p = at(t), q = at(Math.min(1, t + 0.004)), o = at(Math.max(0, t - 0.004)), y = unit(q.map((v, i) => v - o[i])), x = unit(cross(y, [0.13, 0.05, 1])), z = cross(x, y), g = a * 2 * Math.PI;
      const knots = 1 + 0.13 * Math.sin(t * 47 + 1.3) ** 8 + 0.05 * Math.sin(g * 3 + t * 60), r = (r0 + (r1 - r0) * t) * knots * (t > 0.995 ? 0.05 : 1);
      return p.map((v, i) => v + (x[i] * Math.cos(g) + z[i] * Math.sin(g)) * r);
    }, 14, nv, 0, PART.bark, -1);
    return at;
  };
  const left = tube([[-0.42, -drop - 0.1, -0.16], [-0.36, -drop * 0.55, -0.07], [-0.285, -0.3, 0], [-0.262, 0.0, 0.004], [-0.235, 0.24, 0], [-0.13, 0.42, -0.02], [0.05, 0.52, -0.06]], 0.011, 0.0025, 200);
  const right = tube([[0.4, -drop - 0.1, 0.12], [0.33, -drop * 0.5, 0.05], [0.285, -0.27, 0], [0.278, -0.02, 0], [0.255, 0.22, 0], [0.19, 0.42, 0.02], [0.02, 0.6, 0.05], [-0.1, 0.66, 0.1]], 0.009, 0.002, 200);
  const low = tube([[-0.31, -0.42, -0.02], [-0.18, -0.345, 0], [0.02, -0.315, 0], [0.2, -0.36, 0.01], [0.31, -0.42, 0.02]], 0.004, 0.0022, 90);
  const leaf = (base, way, long) => {
    const y = unit(way), x = unit(cross(y, [0.2, 0.3, 1])), z = cross(x, y), curl = 0.2 + 0.35 * rnd();
    sheet(out, (a, t) => {
      const side = (a - 0.5) * 2, saw = 1 + 0.07 * (1 - Math.abs(((t * 22) % 1) - 0.5) * 2) * Math.abs(side) ** 8, w = 0.34 * Math.sin(Math.PI * Math.min(1, t ** 0.8)) ** 0.85 * saw + 0.002;
      const p = [side * w * long, t * long, (Math.abs(side) * w * 0.35 - curl * t * t + 0.02 * Math.sin(t * 25 + side * 2)) * long];
      return base.map((v, i) => v + x[i] * p[0] + y[i] * p[1] + z[i] * p[2]);
    }, 18, 44, 0, PART.leaf);
  };
  for (const [path, from, to, n] of [[left, 0.52, 0.99, 7], [right, 0.5, 0.99, 8], [low, 0.02, 0.1, 1]]) for (let i = 0; i < n; i++) {
    const t = from + (to - from) * ((i + 0.3 + 0.5 * rnd()) / n), base = path(t), side = Math.sign(base[0]) || 1, turn = rnd() - 0.5;
    leaf(base, [side * (0.7 + 0.5 * rnd()), 0.45 - 0.9 * rnd(), turn * 1.4], 0.035 + 0.035 * rnd());
  }
  // Runs of triangles with a ball round each, so that what is out of view can be left out.
  const run = 1200, parts = [], total = out.length / SPIDER_FLOATS;
  for (let first = 0; first < total; first += run) {
    const count = Math.min(run, total - first), lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let i = first; i < first + count; i++) for (let k = 0; k < 3; k++) { const v = out[i * SPIDER_FLOATS + k]; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }
    parts.push({ first, count, at: lo.map((v, k) => (v + hi[k]) / 2), r: Math.hypot(...lo.map((v, k) => hi[k] - v)) / 2 });
  }
  return { mesh: Float32Array.from(out), parts, left, right, low };
}

/** Builds the web at `hub` (world metres), turned by `yaw`, `drop` metres above the ground. */
export async function createWebScene(device, { seed = 1, hub, yaw = 0, drop = 1.35, format, drips = null }) {
  const compile = async (code, label) => {
    const module = device.createShaderModule({ code, label });
    const bad = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (bad.length) throw new Error(`${label}: ${bad.map((m) => `${m.lineNum}: ${m.message}`).join('\n')}`);
    return module;
  };
  const [scene, copy, lens] = await Promise.all([compile(SCENE, 'web'), compile(COPY, 'web copy'), compile(LENS, 'lens')]);
  const twigs = buildTwigs(seed, drop), rnd = randomFrom(seed + 5);
  const inner = (p, r) => { const l = Math.hypot(p[0], p[1]); return [p[0] * (1 - r / l), p[1] * (1 - r / l), p[2]]; };
  const anchors = [inner(twigs.right(0.62), 0.004), inner(twigs.right(0.73), 0.003), inner(twigs.left(0.8), 0.003), inner(twigs.left(0.62), 0.005), inner(twigs.left(0.42), 0.006), inner(twigs.low(0.3), 0.002), inner(twigs.low(0.66), 0.002), inner(twigs.right(0.37), 0.006)]
    .sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
  const web = layOrbWeb({ seed, anchors, radius: 0.155 });
  // One heavy drop hangs from the lowest sticky turn, right below the hub.
  const lowest = web.links.map((l, i) => [l, i]).filter(([l]) => l.kind === 'spiral').map(([l, i]) => [i, web.pos[l.a * 3], web.pos[l.a * 3 + 1]]);
  const heavyAt = (x, y, r) => {
    const [i] = lowest.reduce((a, b) => (Math.hypot(b[1] - x, b[2] - y) < Math.hypot(a[1] - x, a[2] - y) ? b : a)), l = web.links[i], m = (4 / 3) * Math.PI * r ** 3 * 1000;
    web.mass[l.a] += m / 2; web.mass[l.b] += m / 2; web.drops.push({ link: i, share: 0.5, r, hangs: true }); return web.drops.length - 1;
  };
  const heavy = [heavyAt(0.012, -0.034, 0.0016), heavyAt(-0.05, -0.06, 0.0011), heavyAt(0.06, -0.075, 0.0012), heavyAt(-0.02, -0.1, 0.0013), heavyAt(0.085, 0.03, 0.001)];
  // Beads on the threads next to a heavy drop have run into it.
  for (const h of heavy) for (const d of web.drops) if (!d.hangs && d.link === web.drops[h].link && Math.abs(d.share - 0.5) < 0.32) d.gone = true;
  for (let i = 0; i < 90; i++) stepWeb(web, 1 / 30, null, 14);

  const buffer = (data, usage) => { const b = device.createBuffer({ size: Math.max(16, data.byteLength), usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const spider = buildSpider(seed), V = GPUBufferUsage.VERTEX;
  const bodyBuffer = buffer(spider.body, V), hairBuffer = buffer(spider.hair, V), twigBuffer = buffer(twigs.mesh, V);
  const threadData = new Float32Array(web.links.length * THREAD_FLOATS), dropData = new Float32Array((web.drops.length + 64) * DROP_FLOATS), boneData = new Float32Array(BONES * 12);
  const threadBuffer = buffer(threadData, V), dropBuffer = buffer(dropData, V), boneBuffer = buffer(boneData, GPUBufferUsage.STORAGE);
  const uniforms = new Float32Array(UNIFORMS), uniformBuffer = buffer(uniforms, GPUBufferUsage.UNIFORM);
  const lensData = new Float32Array(64 * MAX_SAMPLES), lensBuffer = buffer(lensData, GPUBufferUsage.UNIFORM);
  const F = GPUShaderStage.FRAGMENT, B = F | GPUShaderStage.VERTEX;
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const env = device.createTexture({ size: [FACE, FACE, 6], format: HDR, mipLevelCount: 10, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
  const group0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: B, buffer: {} }, { binding: 1, visibility: F, sampler: {} }, { binding: 2, visibility: F, texture: { viewDimension: 'cube' } }, { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }, { binding: 4, visibility: F, texture: { sampleType: 'depth' } }] });
  const group1 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: B, buffer: { hasDynamicOffset: true, minBindingSize: 16 } }] });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [group0, group1] });
  const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }, add = { color: { srcFactor: 'constant', dstFactor: 'one' }, alpha: { srcFactor: 'constant', dstFactor: 'one' } };
  const attr = (...list) => { let offset = 0; return list.map((n, i) => { const a = { shaderLocation: i, offset, format: n > 1 ? `float32x${n}` : 'float32' }; offset += n * 4; return a; }); };
  const pipe = (vs, fs, buffers, write, blend) => device.createRenderPipeline({ layout, vertex: { module: scene, entryPoint: vs, buffers }, fragment: { module: scene, entryPoint: fs, targets: [{ format: HDR, ...(blend ? { blend } : {}) }] }, primitive: { topology: 'triangle-list' }, depthStencil: { format: 'depth32float', depthWriteEnabled: write, depthCompare: 'less' } });
  const pipes = {
    body: pipe('vsBody', 'fsBody', [{ arrayStride: SPIDER_FLOATS * 4, attributes: attr(3, 3, 4) }], true),
    hair: pipe('vsHair', 'fsHair', [{ arrayStride: HAIR_FLOATS * 4, stepMode: 'instance', attributes: attr(4, 4, 2) }], false, over),
    thread: pipe('vsThread', 'fsThread', [{ arrayStride: THREAD_FLOATS * 4, stepMode: 'instance', attributes: attr(4, 4) }], false, over),
    drop: pipe('vsDrop', 'fsDrop', [{ arrayStride: DROP_FLOATS * 4, stepMode: 'instance', attributes: attr(4, 4) }], true, over),
  };
  const flat = (entryPoint, target, blend, constants) => device.createRenderPipeline({ layout: 'auto', vertex: { module: copy, entryPoint: 'vsFull' }, fragment: { module: copy, entryPoint, constants, targets: [{ format: target, ...(blend ? { blend } : {}) }] } });
  const halve = flat('fs', HDR), take = flat('fs', HDR, null, { most: 60, turned: 1 }), gather = flat('fsAdd', HDR, add);
  const lensPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: lens, entryPoint: 'vsFull' }, fragment: { module: lens, entryPoint: 'fs', targets: [{ format }] } });
  const blank = device.createTexture({ size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
  { const e = device.createCommandEncoder(); e.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: blank.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } }).end(); device.queue.submit([e.finish()]); }

  const pass = (encoder, view, pipeline, bind, clear = true) => {
    const p = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: clear ? 'clear' : 'load', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    p.setPipeline(pipeline); p.setBindGroup(0, bind); return p;
  };
  const shrink = (encoder, texture, layer, from = 1) => {
    for (let m = from; m < texture.mipLevelCount; m++) {
      const view = (level) => texture.createView({ dimension: '2d', baseMipLevel: level, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 });
      const p = pass(encoder, view(m), halve, device.createBindGroup({ layout: halve.getBindGroupLayout(0), entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: view(m - 1) }] })); p.draw(3); p.end();
    }
  };

  // ---- Motion ----
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const turnIn = (d) => [d[0] * cos - d[2] * sin, d[1], d[0] * sin + d[2] * cos];
  const toLocal = (p) => turnIn(p.map((v, i) => v - hub[i]));
  const nodeAt = (i) => [web.pos[i * 3], web.pos[i * 3 + 1], web.pos[i * 3 + 2]];
  // The spider rests head down at the hub, each foot on the thread nearest to where it wants to stand.
  const wants = [[8.0, -18.2], [15.0, -9.5], [10.2, 1.0], [10.5, 16.0]].flatMap(([x, y], i) => [[i, -x, y], [i + 4, x, y]]);
  const holds = []; for (const [i, x, y] of wants) {
    let best = 0, near = Infinity;
    for (let n = 0; n < web.mass.length; n++) { const d = Math.hypot(web.pos[n * 3] - x / 1000, web.pos[n * 3 + 1] - (y - 1.5) / 1000); if (d < near && web.mass[n] < 1e-3 && !holds.includes(n)) { near = d; best = n; } }
    holds[i] = best;
  }
  // Its weight, 0.6 g, hangs on those threads... shared by eight feet.
  for (const n of holds) web.mass[n] += 0.0006 / 8 * 0.12;
  for (let i = 0; i < 90; i++) stepWeb(web, 1 / 30, null, 14);
  const rest = nodeAt(web.hub), body = { p: [rest[0], rest[1], 0.0052], v: [0, 0, 0], turn: 0.06, turnTo: 0.06 }, falling = [];
  const scene_ = { env, shrink, web, heavy, hub, time: 0, events: [], falling, body };
  let nextDrip = 4 + rnd() * 5;
  const drip = (index) => { const d = letGo(web, index); if (d) { falling.push({ ...d, top: fallSpeed(d.r), born: scene_.time }); scene_.events.push(scene_.time); } };
  scene_.drip = drip;

  /** Moves everything on by dt seconds. `wind` is the air's speed at the web, in the web's own axes. */
  scene_.step = (dt, wind = [0, 0, 0]) => {
    if (!(dt > 0)) return;
    const t = (scene_.time += dt);
    if (drips) { while (drips.length && t >= drips[0]) { drips.shift(); drip(heavy[scene_.events.length % heavy.length]); } }
    else if (t > nextDrip) { nextDrip = t + 4 + rnd() * 8; drip(rnd() < 0.5 && heavy.some((h) => !web.drops[h].gone) ? heavy.find((h) => !web.drops[h].gone) : Math.floor(rnd() * web.drops.length)); }
    // Air pushes the threads out of their plane in slow, wide waves.
    stepWeb(web, dt, (i, x, y) => {
      const gust = Math.sin(t * 1.3 + x * 9 + y * 5) + 0.5 * Math.sin(t * 2.9 - x * 14 + 1.7);
      let z = wind[2] * 1.6 * gust + Math.sin(t * 0.7) * wind[2], up = 0;
      for (const at of scene_.events) {
        // The spider plucks the threads to feel what moved, shortly after a tremor reaches it.
        const s = t - at - 0.42; if (s > 0 && s < 0.5 && (i === holds[0] || i === holds[4])) up += 26 * Math.sin(s * 2 * Math.PI * 8) * Math.exp(-s * 5);
      }
      return [wind[0] * 0.5 * gust, up, z + up * 1.5];
    });
    const last = scene_.events.at(-1) ?? -99, since = t - last;
    // It crouches toward the web when the threads shake, then eases back up.
    const tense = since > 0.12 ? Math.exp(-(since - 0.12) * 0.9) * Math.min(1, (since - 0.12) * 9) : 0, mean = [0, 0, 0];
    holds.forEach((n) => nodeAt(n).forEach((v, i) => { mean[i] += v / 8; }));
    const still = scene_.still ??= mean.slice(), goal = [rest[0] + mean[0] - still[0], rest[1] + mean[1] - still[1] + 0.00025 * Math.sin(t * 1.1), 0.0052 + mean[2] - still[2] - 0.0014 * tense];
    if (since > 0.9 && since < 1) body.turnTo = -0.1; if (since > 6) body.turnTo = 0.06;
    for (let n = 0; n < 8; n++) for (let i = 0; i < 3; i++) { body.v[i] += ((goal[i] - body.p[i]) * 900 - body.v[i] * 26) * (dt / 8); body.p[i] += body.v[i] * (dt / 8); }
    body.turn += (body.turnTo - body.turn) * (1 - Math.exp(-dt * 7));
    for (const d of falling) {
      const drag = Math.hypot(...d.v) / d.top;
      d.v[1] -= 9.81 * (1 - drag * drag) * dt; d.v[0] += (wind[0] - d.v[0]) * dt * 0.8; d.v[2] += (wind[2] - d.v[2]) * dt * 0.8;
      for (let i = 0; i < 3; i++) d.p[i] += d.v[i] * dt;
    }
    while (falling.length && falling[0].p[1] < -drop) falling.shift();

    const tw = body.turn, forward = unit([Math.sin(tw), -Math.cos(tw), -0.05]), up = unit([0.02 * Math.sin(t * 0.5), -0.05, 1]);
    const feet = holds.map((n, i) => {
      const p = nodeAt(n), s = since - 0.42; p[2] += 0.0002;
      // The front feet tap; now and then a leg shifts its grip.
      const tap = i % 4 === 0 && s > 0 && s < 0.7 ? 0.0011 * Math.max(0, Math.sin(s * 2 * Math.PI * 5 + (i ? 1.3 : 0))) * Math.exp(-s * 2.5) : 0;
      const shift = Math.max(0, Math.sin(t * 0.61 + i * 2.4)) ** 40; p[2] += tap + shift * 0.0016; p[0] += Math.sign(p[0]) * shift * 0.0006; return p;
    });
    poseSpider(boneData, { centre: body.p, forward, up }, feet, { breath: 0.008 * Math.sin(t * 2.1), tail: 0.1 + 0.02 * Math.sin(t * 0.9) - 0.05 * tense, palps: [0.12 * Math.sin(t * 2.3), 0.12 * Math.sin(t * 2.3 + 2)] });
    web.links.forEach((l, i) => {
      const a = l.a * 3, b = l.b * 3, p = web.pos; threadData.set([p[a], p[a + 1], p[a + 2], { frame: 3e-5, radius: 1.5e-5, hub: 1.3e-5, spiral: 1.7e-5 }[l.kind], p[b], p[b + 1], p[b + 2], (i * 0.618) % 1], i * THREAD_FLOATS);
    });
    let n = 0;
    for (const d of web.drops) if (!d.gone) {
      const p = dropAt(web, d);
      // A heavy drop hangs below its thread; just before it falls its neck draws out.
      const soon = d.hangs && drips?.length && d === web.drops[heavy[scene_.events.length % heavy.length]] ? Math.max(0, 1 - (drips[0] - t) / 1.6) ** 2 : 0;
      if (d.hangs) p[1] -= d.r * (0.82 + 0.5 * soon);
      dropData.set([...p, d.r, d.hangs ? 1.12 + 0.3 * soon : 1.03, d.hangs ? 0.22 + 0.42 * soon : 0, 0, 0], n++ * DROP_FLOATS);
    }
    for (const d of falling) {
      // Let go, a drop shivers between long and flat (Rayleigh 1879): for 1.2 mm of radius about 60 times a second.
      const age = t - d.born, wave = 0.24 * Math.exp(-age * 5) * Math.cos(2 * Math.PI * age * Math.sqrt((8 * 0.0728) / (998 * d.r ** 3)) / (2 * Math.PI));
      dropData.set([...d.p, d.r, 1.0 + wave, 0.12 * Math.exp(-age * 14), 0, 0], n++ * DROP_FLOATS);
    }
    scene_.dropCount = n;
  };
  scene_.step(1e-4);

  // ---- Drawing ----
  let made = null;
  const targets = (w, h) => {
    if (made?.w === w && made?.h === h) return made;
    for (const t of made?.all ?? []) t.destroy();
    const tex = (f, mips = 1) => device.createTexture({ size: [w, h], format: f, mipLevelCount: mips, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    const layer = tex(HDR), sum = tex(HDR), depth = tex('depth32float'), back = tex(HDR, 7);
    return (made = { w, h, layer, sum, depth, back, all: [layer, sum, depth, back] });
  };
  /** Where the ground view should put its finished picture, before the eye's response, when the lens takes over. */
  scene_.sceneTarget = (w, h) => targets(w, h).back.createView({ mipLevelCount: 1 });
  /** One face of the surroundings, seen from the hub. */
  scene_.faces = [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, -1]], [[0, -1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]]];
  scene_.faceSize = FACE;
  scene_.keepFace = (encoder, view, face) => {
    const p = pass(encoder, env.createView({ dimension: '2d', baseMipLevel: 0, mipLevelCount: 1, baseArrayLayer: face, arrayLayerCount: 1 }), take, device.createBindGroup({ layout: take.getBindGroupLayout(0), entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: view }] }));
    p.draw(3); p.end(); shrink(encoder, env, face);
  };
  /** Draws the web over the ground view. All directions and places are in the world's axes. */
  scene_.draw = (encoder, out, { w, h, eye, right, up, fwd, tanHalf, near, far, sun, sunCol, exposure, live = 1, focus, aperture, samples = 24, depth = null }) => {
    const t = targets(w, h), n = Math.min(MAX_SAMPLES, samples), e = toLocal(eye);
    const axis = (bone, half, off) => { // the ellipsoid of a body part: its centre, then each axis over its half length
      const b = bone * 12, col = (c) => [boneData[b + c], boneData[b + 4 + c], boneData[b + 8 + c]], x = col(0), y = col(1), z = col(2), o = col(3);
      return [...o.map((v, i) => v + z[i] * off), 0, ...x.map((v) => v / half[0]), 0, ...y.map((v) => v / half[1]), 0, ...z.map((v) => v / half[2]), 0];
    };
    uniforms.set([...e, far, ...turnIn(right), tanHalf, ...turnIn(up), w / h, ...turnIn(fwd), near, ...turnIn(sun), 0, ...sunCol, 0, focus, aperture, n, h, cos, sin, depth ? live : 0, exposure,
      ...axis(2, [0.0038, 0.0049, 0.003], 0.0002), ...axis(1, [0.0021, 0.0029, 0.0011], 0.0003)], 0);
    device.queue.writeBuffer(uniformBuffer, 0, uniforms);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399963, r = Math.sqrt((i + 0.5) / n);
      lensData.set([Math.cos(a) * r, Math.sin(a) * r, ((((i * 0.7548776662) % 1) - 0.5) * 2) / w * 1.2, ((((i * 0.5698402909) % 1) - 0.5) * 2) / h * 1.2], i * 64);
    }
    device.queue.writeBuffer(lensBuffer, 0, lensData);
    device.queue.writeBuffer(boneBuffer, 0, boneData); device.queue.writeBuffer(threadBuffer, 0, threadData); device.queue.writeBuffer(dropBuffer, 0, dropData, 0, scene_.dropCount * DROP_FLOATS);
    // Leave out what the lens cannot see, and most of the hairs once they are finer than a pixel.
    const view = turnIn(fwd), cone = Math.atan(tanHalf * Math.hypot(1, w / h)), seen = (p, r) => {
      const d = p.map((v, i) => v - e[i]), l = Math.hypot(...d) || 1e-6; return l < r * 1.5 || Math.acos(Math.max(-1, Math.min(1, (d[0] * view[0] + d[1] * view[1] + d[2] * view[2]) / l))) < cone + Math.asin(Math.min(1, r / l)) + 0.03;
    };
    const spiderSeen = seen(body.p, 0.024), hairs = spiderSeen ? Math.round((spider.hair.length / HAIR_FLOATS) * Math.min(1, (0.09 * h) / 1080 / tanHalf / Math.max(0.02, Math.hypot(...e.map((v, i) => v - body.p[i]))) * 1.4)) : 0;
    const depthView = (depth ?? blank).createView(), cube = env.createView({ dimension: 'cube' });
    const bind = device.createBindGroup({ layout: group0, entries: [{ binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 2, resource: cube }, { binding: 3, resource: { buffer: boneBuffer } }, { binding: 4, resource: depthView }] });
    const lensBind = device.createBindGroup({ layout: group1, entries: [{ binding: 0, resource: { buffer: lensBuffer, size: 16 } }] });
    const sumBind = device.createBindGroup({ layout: gather.getBindGroupLayout(0), entries: [{ binding: 1, resource: t.layer.createView() }] });
    for (let i = 0; i < n; i++) {
      const p = encoder.beginRenderPass({ colorAttachments: [{ view: t.layer.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }], depthStencilAttachment: { view: t.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
      p.setBindGroup(0, bind); p.setBindGroup(1, lensBind, [i * 256]);
      p.setPipeline(pipes.body); p.setVertexBuffer(0, bodyBuffer); if (spiderSeen) p.draw(spider.body.length / SPIDER_FLOATS);
      p.setVertexBuffer(0, twigBuffer); for (const t of twigs.parts) if (seen(t.at, t.r)) p.draw(t.count, 1, t.first);
      p.setPipeline(pipes.drop); p.setVertexBuffer(0, dropBuffer); p.draw(6, scene_.dropCount);
      p.setPipeline(pipes.thread); p.setVertexBuffer(0, threadBuffer); p.draw(6, web.links.length);
      if (hairs) { p.setPipeline(pipes.hair); p.setVertexBuffer(0, hairBuffer); p.draw(9, hairs); }
      p.end();
      const q = pass(encoder, t.sum.createView(), gather, sumBind, i === 0); q.setBlendConstant({ r: 1 / n, g: 1 / n, b: 1 / n, a: 1 / n }); q.draw(3); q.end();
    }
    if (depth) shrink(encoder, t.back, 0);
    const q = pass(encoder, out, lensPipe, device.createBindGroup({ layout: lensPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 2, resource: cube }, { binding: 4, resource: depthView }, { binding: 5, resource: t.back.createView() }, { binding: 6, resource: t.sum.createView() }] }));
    q.draw(3); q.end();
  };
  return scene_;
}

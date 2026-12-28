// Shaders of the creature lab: cinematic 3-point studio lighting, Dual-Quaternion Skinning,
// soft alpha-blended multi-layer fur, photorealistic eyes, and soft rotated Vogel-disk shadows.
import { TONE } from './eye.js';
import { HIDE_WGSL } from './hide-shaders.js';

export const CREATURE_WGSL = /* wgsl */ `
struct Uniforms { viewProj: mat4x4f, sunProj: mat4x4f, eye: vec4f, sun: vec4f, sunCol: vec4f, sky: vec4f, low: vec4f, haze: vec4f, own: vec4f };
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> bones: array<vec4f>;
@group(1) @binding(0) var shadowTex: texture_depth_2d;
@group(1) @binding(1) var shadowSmp: sampler_comparison;

fn hash2(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn vnoise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2f(1, 0)), w.x), mix(hash2(i + vec2f(0, 1)), hash2(i + vec2f(1, 1)), w.x), w.y); }
${HIDE_WGSL}

struct VIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @location(4) misc: vec3f };
struct VOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) nrm: vec3f, @location(2) rest: vec3f, @location(3) col: vec3f, @location(4) misc: vec2f, @location(5) uv: vec2f, @location(6) @interpolate(flat) layer: f32 };
fn placed(in: VIn, layer: f32) -> Skinned {
  let code = floor(in.misc.y); let share = in.misc.y - code; let second = floor(code / 64.0); let a = u32(code - second * 64.0) * 3u; let b = u32(second) * 3u; let packed = thirdOf(in.misc.z); let c = u32(packed.x) * 3u; let w = packed.y;
  let offset = (in.nrm * layer + furLie(in.uv.y) * layer * layer * 0.85) * furLength(in.misc.x);
  return dqSkin(in.pos + offset, in.nrm, bones[a], bones[a + 1u], bones[a + 2u], bones[b], bones[b + 1u], bones[b + 2u], bones[c], bones[c + 1u], bones[c + 2u], share, w);
}
@vertex fn vsBody(in: VIn, @builtin(instance_index) i: u32) -> VOut {
  let layer = f32(i) / max(u.own.x, 1.0); let q = placed(in, layer); var o: VOut;
  o.world = q.p; o.nrm = q.n; o.pos = u.viewProj * vec4f(q.p, 1.0); o.rest = in.pos; o.col = in.col; o.misc = vec2f(in.misc.x, shadeOf(in.misc.z)); o.uv = in.uv; o.layer = layer;
  return o;
}
@vertex fn vsShadow(in: VIn) -> @builtin(position) vec4f { return u.sunProj * vec4f(placed(in, 0.35).p, 1.0); }

fn sunlit(p: vec3f, n: vec3f) -> f32 {
  let s = u.sunProj * vec4f(p + n * 0.011 * u.own.w, 1.0); let uv = s.xy * vec2f(0.5, -0.5) + 0.5; var sum = 0.0;
  let rot = 6.2832 * fract(52.9829189 * fract(dot(p.xz * 71.0 + p.y * 37.0, vec2f(0.06711056, 0.00583715))));
  for (var i = 0; i < 16; i++) { let a = 2.399963 * f32(i) + rot; let r = sqrt((f32(i) + 0.5) / 16.0) * 0.0036; sum += textureSampleCompareLevel(shadowTex, shadowSmp, uv + r * vec2f(cos(a), sin(a)), s.z - 0.0012); }
  return sum / 16.0;
}
fn skyAt(d: vec3f) -> vec3f { let up = smoothstep(-0.25, 0.85, d.y); return mix(u.low.rgb, u.sky.rgb, up); }
${TONE}
fn shown(c: vec3f) -> vec4f { return vec4f(agx(c), 1.0); }
@fragment fn fsBody(in: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let fw = max(fwidth(in.rest.x), max(fwidth(in.rest.y), fwidth(in.rest.z))); let dx = dpdx(in.world); let dy = dpdy(in.world); let ux = dpdx(in.rest); let uy = dpdy(in.rest);
  let v = normalize(u.eye.xyz - in.world); var n = normalize(in.nrm + vec3f(0.0, 1e-5, 0.0));
  // With the skeleton showing, the skin is a faint shell that is clearest at its outline.
  if (u.own.y > 0.5) { let rim = pow(1.0 - abs(dot(n, v)), 2.2); return vec4f(vec3f(0.18, 0.62, 0.78) * rim, 0.55 * rim); }
  if (dot(n, v) < -0.1) { n = -n; }
  let eye = in.misc.y > 1.5; var fur = Fur(1.0, 0.5, 0.5, 0.0);
  if (eye && in.layer > 0.0) { discard; }
  if (!eye) {
    if (isHairCard(in.misc.x)) {
      if (in.layer > 0.0 || cardMask(in.uv, in.rest.x * 13.0 + in.rest.z * 19.0) < 0.42) { discard; }
    } else {
      fur = furAt(in.rest, n, hairOf(in.misc.x), in.layer, fw);
      if (in.layer > 0.0 && fur.cover < 0.02) { discard; }
    }
  }
  let lit = sunlit(in.world, n); let light = u.sunCol.rgb * lit; let around = skyAt(n);
  // 3-point cinematic studio fill: soft key bounce from the floor + subtle cool-warm rim backlight separating silhouette.
  let rimDir = normalize(vec3f(-u.sun.x * 0.9 - 0.25, 0.42, -u.sun.z * 0.95));
  let rimCol = vec3f(0.85, 1.05, 1.35) * 1.15;
  let ground = 0.24 * u.sunCol.rgb * max(-n.y, 0.0) * 0.55 + around;
  if (eye) { return shown(eyeAt(in.col, n, v, in.uv, in.misc.y, u.sun.xyz, light, around + rimCol * 0.12)); }
  let h = hideAt(skinOf(in.col), n, in.rest, in.uv, in.misc.x, fur, in.layer, fw, 0.35); n = h.n; let shade = in.misc.y;
  let lie = furLie(in.rest.y).xy; let det = ux.x * uy.y - ux.y * uy.x; let way = (dx * (lie.x * uy.y - lie.y * uy.x) + dy * (lie.y * ux.x - lie.x * ux.y)) * sign(det);
  let hairDir = way / max(length(way), 1e-9);
  var col = h.albedo * (light * max(dot(n, u.sun.xyz), 0.0) * mix(0.45, 1.0, shade) + ground * (0.28 + 0.72 * shade));
  col += hideShine(h.albedo, n, v, u.sun.xyz, light, around, in.misc.x, hairDir, shade, 0.0);
  col += hideShine(h.albedo, n, v, rimDir, rimCol * (0.45 + 0.55 * shade), vec3f(0.0), in.misc.x, hairDir, shade, 0.0) * 0.55;
  col += max(in.col - 1.4, vec3f(0.0)) * 0.9;
  let outCol = agx(col);
  if (in.layer > 0.0) { return vec4f(outCol * fur.cover, fur.cover); }
  return vec4f(outCol, 1.0);
}

struct FOut { @builtin(position) pos: vec4f, @location(0) world: vec3f };
@vertex fn vsFloor(@builtin(vertex_index) i: u32) -> FOut {
  let p = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[i] * 60.0 * u.own.w; var o: FOut;
  o.world = vec3f(p.x + u.own.z, 0.0, p.y); o.pos = u.viewProj * vec4f(o.world, 1.0); return o;
}
// Studio cyclorama floor with subtle metre grid, contact darkening under the animal, and smooth horizon falloff.
@fragment fn fsFloor(in: FOut) -> @location(0) vec4f {
  let p = in.world.xz; let step = u.haze.w; let g = abs(fract(p / step - 0.5) - 0.5) * step / max(fwidth(p), vec2f(1e-5)); let line = 1.0 - min(min(g.x, g.y), 1.0);
  let far = length(in.world - vec3f(u.own.z, 0.0, 0.0)) / u.own.w; let fade = exp(-far * far * 0.045); let grain = 0.92 + 0.16 * vnoise(p * 36.0 / u.own.w) * vnoise(p * 8.0 / u.own.w);
  let base = vec3f(0.048, 0.054, 0.062) * grain; let lit = sunlit(in.world, vec3f(0.0, 1.0, 0.0));
  let ao = 0.72 + 0.28 * smoothstep(0.18, 1.35, far);
  let col = base * ao * (u.sunCol.rgb * lit * u.sun.y + u.sky.rgb * 0.85) + line * vec3f(0.018, 0.078, 0.095) * fade;
  let v = normalize(in.world - u.eye.xyz); return shown(mix(back(v), col, fade));
}
fn back(d: vec3f) -> vec3f { return mix(u.haze.rgb, u.haze.rgb * 0.26, smoothstep(-0.06, 0.62, abs(d.y + 0.02))); }
struct BOut { @builtin(position) pos: vec4f, @location(0) at: vec2f };
@vertex fn vsBack(@builtin(vertex_index) i: u32) -> BOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0; var o: BOut; o.pos = vec4f(p, 1.0, 1.0); o.at = p; return o; }
@fragment fn fsBack(in: BOut) -> @location(0) vec4f { return shown(back(normalize(vec3f(in.at.x, u.eye.w + in.at.y * 0.36, 1.0)))); }
`;

// How the outside of an animal looks and bends: Dual-Quaternion Skinning (Kavan and others 2008),
// soft anti-aliased multi-layer fur with dual-lobe Marschner hair sheen, combed hair-card locks,
// photorealistic eyes with iris fibers/limbal ring/corneal reflection, triplanar scales, feathers,
// creased thick hide, and wet nose/horn micro-bump. Shared by the ground view and the creature lab.
// Needs hash2 and vnoise from the shader it is put in.
import { BARE, FEATHERED, FURRED, HAIR_CARD, HIDE, SCALED, SHELLS } from './sim/gait.js';

export const HIDE_WGSL = /* wgsl */ `
// Tile encoding:
//   -26.48  small feathers / fish scales
//   -26.465 large body feathers
//   -26.45  reptile scales
//   -26.43  thick hide
//   -26.415 hair cards (mane locks / tail tufts - combed silky strands, no shell extrusion)
//   -26.40  bare skin, wet nose, horn, hoof
//   -26.40 .. -26.00 furred skin (length 0 .. 1)
fn hairOf(tile: f32) -> f32 { return clamp((tile - (${BARE})) / ${(FURRED - BARE).toFixed(2)}, 0.0, 1.0); }
fn furLength(tile: f32) -> f32 { return 0.022 * hairOf(tile); }
// Which way hair lies on a body one unit high at the shoulder: back along the trunk, down the legs.
fn furLie(y: f32) -> vec3f { return mix(vec3f(-0.14, -1.0, 0.0), vec3f(-1.0, -0.32, 0.0), smoothstep(0.42, 0.62, y)); }
// The layer of fur, 0 for the skin itself. The fraction left over is how far the eye is shut.
fn shellOf(w: f32) -> f32 { return floor(w) / ${SHELLS}.0; }
// Below 4096 the number is the shade itself. Above, it holds the third bone, its share in 63rds and the shade in 255ths.
fn thirdOf(v: f32) -> vec2f { if (v < 4096.0) { return vec2f(0.0); } let low = v - floor(v / 4096.0) * 4096.0; let part = floor(low / 64.0); return vec2f(low - part * 64.0, part / 63.0); }
fn shadeOf(v: f32) -> f32 { return select(v, floor(v / 4096.0) / 255.0, v >= 4096.0); }

// ---- Dual-Quaternion Skinning (Kavan et al. 2008) ---------------------------
// Converts orthonormal 3x3 rotation columns (c0, c1, c2) to a unit quaternion (x, y, z, w).
fn matToQuat(c0: vec3f, c1: vec3f, c2: vec3f) -> vec4f {
  let tr = c0.x + c1.y + c2.z;
  var q: vec4f;
  if (tr > 0.0) {
    let s = sqrt(max(tr + 1.0, 1e-6)) * 2.0;
    q = vec4f((c1.z - c2.y) / s, (c2.x - c0.z) / s, (c0.y - c1.x) / s, 0.25 * s);
  } else if (c0.x > c1.y && c0.x > c2.z) {
    let s = sqrt(max(1.0 + c0.x - c1.y - c2.z, 1e-6)) * 2.0;
    q = vec4f(0.25 * s, (c0.y + c1.x) / s, (c2.x + c0.z) / s, (c1.z - c2.y) / s);
  } else if (c1.y > c2.z) {
    let s = sqrt(max(1.0 + c1.y - c0.x - c2.z, 1e-6)) * 2.0;
    q = vec4f((c0.y + c1.x) / s, 0.25 * s, (c1.z + c2.y) / s, (c2.x - c0.z) / s);
  } else {
    let s = sqrt(max(1.0 + c2.z - c0.x - c1.y, 1e-6)) * 2.0;
    q = vec4f((c2.x + c0.z) / s, (c1.z + c2.y) / s, 0.25 * s, (c0.y - c1.x) / s);
  }
  return normalize(q);
}
fn qDual(t: vec3f, qr: vec4f) -> vec4f {
  return 0.5 * vec4f(
     t.x * qr.w + t.y * qr.z - t.z * qr.y,
    -t.x * qr.z + t.y * qr.w + t.z * qr.x,
     t.x * qr.y - t.y * qr.x + t.z * qr.w,
    -t.x * qr.x - t.y * qr.y - t.z * qr.z
  );
}
struct DQ { r: vec4f, d: vec4f, s: vec3f, skew: f32 };
fn boneDQ(r0: vec4f, r1: vec4f, r2: vec4f) -> DQ {
  let c0 = vec3f(r0.x, r1.x, r2.x); let c1 = vec3f(r0.y, r1.y, r2.y); let c2 = vec3f(r0.z, r1.z, r2.z);
  let s = vec3f(max(length(c0), 1e-5), max(length(c1), 1e-5), max(length(c2), 1e-5));
  let qr = matToQuat(c0 / s.x, c1 / s.y, c2 / s.z);
  let avg = (s.x + s.y + s.z) / 3.0;
  let skew = max(abs(s.x - avg), max(abs(s.y - avg), abs(s.z - avg))) / max(avg, 1e-5);
  return DQ(qr, qDual(vec3f(r0.w, r1.w, r2.w), qr), s, skew);
}
struct Skinned { p: vec3f, n: vec3f };
fn dqSkin(p: vec3f, n: vec3f, a0: vec4f, a1: vec4f, a2: vec4f, b0: vec4f, b1: vec4f, b2: vec4f, c0: vec4f, c1: vec4f, c2: vec4f, share: f32, w3: f32) -> Skinned {
  let wa = (1.0 - share) * (1.0 - w3); let wb = share * (1.0 - w3); let wc = w3;
  // Single-bone fast path (exact for rigid attachments like eyes, horns, ears).
  if (wb < 1e-4 && wc < 1e-4) {
    let p4 = vec4f(p, 1.0);
    return Skinned(vec3f(dot(a0, p4), dot(a1, p4), dot(a2, p4)), normalize(vec3f(dot(a0.xyz, n), dot(a1.xyz, n), dot(a2.xyz, n)) + vec3f(0.0, 1e-6, 0.0)));
  }
  let da = boneDQ(a0, a1, a2); let db = boneDQ(b0, b1, b2); let dc = boneDQ(c0, c1, c2);
  // Fall back to matrix blend only on heavily non-uniformly scaled folded wings.
  if (max(da.skew, max(db.skew, dc.skew)) > 0.12) {
    let r0 = a0 * wa + b0 * wb + c0 * wc; let r1 = a1 * wa + b1 * wb + c1 * wc; let r2 = a2 * wa + b2 * wb + c2 * wc;
    let p4 = vec4f(p, 1.0);
    return Skinned(vec3f(dot(r0, p4), dot(r1, p4), dot(r2, p4)), normalize(vec3f(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)) + vec3f(0.0, 1e-6, 0.0)));
  }
  let sb = select(1.0, -1.0, dot(da.r, db.r) < 0.0);
  let sc = select(1.0, -1.0, dot(da.r, dc.r) < 0.0);
  var qr = da.r * wa + db.r * (wb * sb) + dc.r * (wc * sc);
  var qd = da.d * wa + db.d * (wb * sb) + dc.d * (wc * sc);
  let inv = 1.0 / max(length(qr), 1e-6);
  qr *= inv; qd *= inv;
  let scale = da.s * wa + db.s * wb + dc.s * wc;
  let ps = p * scale;
  let pos = ps + 2.0 * cross(qr.xyz, cross(qr.xyz, ps) + qr.w * ps) + 2.0 * (qr.w * qd.xyz - qd.w * qr.xyz + cross(qr.xyz, qd.xyz));
  let nrm = normalize(n + 2.0 * cross(qr.xyz, cross(qr.xyz, n) + qr.w * n) + vec3f(0.0, 1e-6, 0.0));
  return Skinned(pos, nrm);
}

// ---- Triplanar & Flow-Aligned Anti-Aliased Fur ------------------------------
fn triFur(q: vec3f, n: vec3f, freq: vec2f, shift: f32) -> f32 {
  var w = pow(abs(n) + vec3f(0.05), vec3f(3.0));
  w /= (w.x + w.y + w.z);
  // Each projection aligns the long axis along the body (-x) or down the leg (-y), eliminating bullseye contour rings.
  let leg = smoothstep(0.42, 0.62, q.y);
  let px = vec2f(q.z, q.y) * mix(freq.xy, freq.yx, leg) + shift;
  let py = vec2f(q.z, q.x) * freq.xy + shift + 13.7;
  let pz = mix(vec2f(q.x, q.y), vec2f(q.y, q.x), leg) * freq.xy + shift + 29.3;
  return vnoise(px) * w.x + vnoise(py) * w.y + vnoise(pz) * w.z;
}

struct Fur { cover: f32, strand: f32, lock: f32, tip: f32 };
// Soft anti-aliased hair coverage at rest point q with normal n.
// Returns continuous cover in [0, 1] so outer shells blend softly without binary confetti noise.
fn furAt(q: vec3f, n: vec3f, hair: f32, layer: f32, foot: f32) -> Fur {
  let warp = 0.012 * (vnoise(q.xy * 18.0 + q.z * 11.0) - 0.5);
  let qw = q + vec3f(warp, warp * 0.7, -warp);
  var strand = 0.62 * triFur(qw, n, vec2f(240.0, 32.0), 0.0) + 0.38 * triFur(qw, n, vec2f(480.0, 64.0), 7.1);
  var lock = triFur(qw, n, vec2f(58.0, 14.0), 19.3);
  let nap = 1.0 - smoothstep(0.12, 0.28, hair);
  if (nap > 0.0) {
    let fine = 0.6 * triFur(qw, n, vec2f(320.0, 140.0), 3.3) + 0.4 * triFur(qw, n, vec2f(620.0, 260.0), 11.5);
    strand = mix(strand, fine, nap);
    lock = mix(lock, 0.42 + 0.24 * triFur(qw, n, vec2f(84.0, 42.0), 5.1), nap);
  }
  var o = Fur(1.0, strand, lock, 0.0);
  if (layer > 0.0) {
    if (hair <= 0.04) { o.cover = 0.0; return o; }
    // Smooth tapered density falloff: plush near the skin, wispy and soft toward tips, distance-faded to prevent shimmer.
    let reach = 0.58 + 0.52 * lock;
    let thresh = 0.18 + 0.62 * pow(layer / reach, 1.15);
    let soft = clamp(0.14 + 16.0 * foot, 0.14, 0.32);
    let tipFade = 1.0 - smoothstep(0.75, 1.0, layer);
    let distFade = 1.0 - smoothstep(0.005, 0.022, foot);
    o.cover = smoothstep(thresh - soft, thresh + soft, strand) * (0.28 + 0.72 * tipFade) * distFade * smoothstep(0.04, 0.16, hair);
    o.tip = clamp(layer / reach, 0.0, 1.0);
  }
  return o;
}

// A colour above 1.4 is light the skin gives off. By day such a skin is only a pale tint of it.
fn skinOf(col: vec3f) -> vec3f { let most = max(col.r, max(col.g, col.b)); return select(col, clamp(col - 1.4, vec3f(0.0), vec3f(1.0)) * 0.35 + 0.06, most > 1.0); }

struct Scute { near: f32, next: f32, to: vec2f, own: f32 };
fn scuteAt(p: vec2f) -> Scute {
  let i = floor(p); var o = Scute(9.0, 9.0, vec2f(0.0), 0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let c = i + vec2f(f32(x), f32(y)); let to = c + 0.2 + 0.6 * vec2f(hash2(c), hash2(c + 57.0)) - p; let d = length(to);
    if (d < o.near) { o.next = o.near; o.near = d; o.to = to; o.own = hash2(c + 91.0); } else if (d < o.next) { o.next = d; }
  } }
  return o;
}

fn isHairCard(tile: f32) -> bool { return tile >= ${((HIDE + HAIR_CARD) / 2).toFixed(4)} && tile < ${((HAIR_CARD + BARE) / 2).toFixed(4)}; }
// Feathered multi-strand alpha cutout for hair cards (uv.x in [-1, 1] across width, uv.y in [0, 1] root to tip).
fn cardMask(uv: vec2f, seed: f32) -> f32 {
  let u = abs(uv.x); let v = clamp(uv.y, 0.0, 1.0);
  // Staggered strand lengths fray each lock tip and edge into fine tapered hair wisps.
  let strandA = vnoise(vec2f(uv.x * 11.5 + seed, v * 1.6));
  let strandB = vnoise(vec2f(uv.x * 23.0 - seed * 1.7, v * 2.8 + 5.1));
  let strands = 0.62 * strandA + 0.38 * strandB;
  let reach = 0.58 + 0.42 * strands;
  let tipCut = 1.0 - smoothstep(reach - 0.18, reach, v);
  let widthProfile = mix(0.96, 0.42, v * v) * (0.72 + 0.36 * strandA);
  let edgeCut = 1.0 - smoothstep(widthProfile - 0.22, widthProfile, u);
  let rootSolid = 1.0 - smoothstep(0.08, 0.24, v);
  return max(rootSolid * (1.0 - smoothstep(0.82, 1.0, u)), tipCut * edgeCut * (0.45 + 0.85 * strands));
}

struct Hide { albedo: vec3f, n: vec3f };
// Colour and slope of the outside at rest point q.
fn hideAt(albedo0: vec3f, n0: vec3f, q: vec3f, uv: vec2f, tile: f32, fur: Fur, layer: f32, foot: f32, dusty: f32) -> Hide {
  var albedo = min(albedo0, vec3f(0.95)); var n = n0; let hair = hairOf(tile); let near = 1.0 - smoothstep(0.004, 0.024, foot);
  let upHint = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.92);
  let across = normalize(cross(n, upHint)); let over = cross(n, across);
  // Triplanar-safe coordinate selection avoids stretching on dragon necks, flanks, and round limbs.
  var tw = abs(n);
  let lay = select(select(vec2f(q.x, q.y), vec2f(q.z, q.y), tw.x > tw.z), vec2f(q.x, q.z), tw.y > max(tw.x, tw.z));
  if (tile < ${((-26.48 + FEATHERED) / 2).toFixed(4)}) {
    // Small feathers and fish scales overlap in sleek rows.
    let row = lay * vec2f(44.0, 56.0); let cell = fract(row + vec2f(0.0, 0.5 * floor(row.x))) - 0.5;
    let rim = smoothstep(0.24, 0.5, length(cell * vec2f(1.0, 0.82)));
    albedo *= 1.0 - near * 0.32 * rim;
    n = normalize(n + near * (across * cell.x + over * cell.y) * 0.35);
  } else if (tile < ${((FEATHERED + SCALED) / 2).toFixed(4)}) {
    // Body feathers: rounded tips lapped over each other toward the tail, with rachis shaft and fine barbs.
    let p = vec2f(-lay.x, lay.y) * vec2f(26.0, 30.0); let lane = floor(p.y); let r = vec2f(fract(p.x + 0.5 * (lane % 2.0)), fract(p.y) - 0.5); let along = fract(r.x - 1.3 * r.y * r.y + 0.3); let own = hash2(vec2f(floor(p.x + 0.5 * (lane % 2.0) - 1.3 * r.y * r.y + 0.3), lane));
    let shaft = smoothstep(0.055, 0.0, abs(r.y)); let barb = vnoise(vec2f((r.x + abs(r.y) * 1.4) * 38.0, abs(r.y) * 6.0 + own * 40.0));
    albedo *= 1.0 + near * (0.28 * (own - 0.5) + 0.32 * smoothstep(0.55, 0.95, along) - 0.42 * smoothstep(0.14, 0.0, along) + 0.16 * shaft + 0.22 * (barb - 0.5));
    n = normalize(n + near * (over * r.y * 0.45 + across * (along - 0.5) * 0.25 + across * (barb - 0.5) * 0.14));
  } else if (tile < ${((SCALED + HIDE) / 2).toFixed(4)}) {
    // Reptile scales: triplanar imbricated beveled scales with dark interstitial skin and subtle dorsal cresting.
    let c = scuteAt(lay * vec2f(42.0, 50.0)); let edge = c.next - c.near; let crack = 1.0 - smoothstep(0.03, 0.18, edge);
    let dome = smoothstep(0.45, 0.0, c.near);
    albedo *= 1.0 + near * (0.34 * (c.own - 0.5) - 0.34 * crack + 0.18 * dome);
    n = normalize(n - near * (across * c.to.x + over * c.to.y) * (0.65 - 0.22 * crack));
  } else if (tile < ${((HIDE + HAIR_CARD) / 2).toFixed(4)}) {
    // Thick hide: anatomical crease folds, fine polygonal crack network, and pores.
    let c = scuteAt(lay * vec2f(104.0, 126.0) + 1.5 * vnoise(lay * 13.0)); let crack = 1.0 - smoothstep(0.02, 0.13, c.next - c.near);
    let fold = vnoise(vec2f(lay.x * 19.0 + 2.6 * vnoise(lay * 7.0), lay.y * 5.0)); let line = smoothstep(0.34, 0.18, fold);
    albedo *= (0.9 + 0.2 * vnoise(lay * 6.0)) * (1.0 + near * (0.18 * (c.own - 0.5) - 0.2 * crack - 0.12 * line));
    n = normalize(n - near * ((across * c.to.x + over * c.to.y) * 0.22 + across * (fold - 0.5) * 0.36));
  } else if (tile < ${((HAIR_CARD + BARE) / 2).toFixed(4)}) {
    // Combed flowing hair-card locks (mane / tail brush): longitudinal strands aligned strictly to local card UV.
    let s1 = vnoise(vec2f(uv.x * 16.0 + q.z * 29.0, uv.y * 2.6 + q.x * 9.0));
    let s2 = vnoise(vec2f(uv.x * 36.0 - q.z * 17.0, uv.y * 5.2 + 11.3));
    let comb = 0.58 * s1 + 0.42 * s2;
    let tipLight = mix(0.76, 1.18, pow(clamp(uv.y, 0.0, 1.0), 0.75));
    albedo *= tipLight * (0.76 + 0.48 * comb);
    n = normalize(n + across * near * (comb - 0.5) * 0.45 + over * near * (s2 - 0.5) * 0.22);
  } else if (hair < 0.02) {
    // Wet nose rhinarium is finely pebbled; hoof and horn carry fine longitudinal keratin ridges.
    let pebble = vnoise(lay * 240.0 + q.z * 120.0);
    let grain = vnoise(vec2f(lay.x * 38.0, lay.y * 220.0));
    let pat = mix(pebble, grain, 0.45);
    albedo *= 0.84 + 0.32 * pat;
    n = normalize(n + across * near * (pat - 0.5) * 0.5);
  } else {
    // Plush layered fur: rich root occlusion rising to sunlit tips, soft guard-hair clumping, zero noisy stipple.
    let rooted = select(0.92, mix(0.62, 1.14, pow(layer, 0.72)), layer > 0.0);
    albedo *= rooted * (1.0 + near * (0.32 * (fur.lock - 0.5) + 0.22 * (fur.strand - 0.5)));
    albedo *= 0.9 + 0.2 * vnoise(q.xy * 8.0 + q.z * 5.0);
    n = normalize(n + across * near * ((fur.lock - 0.5) * 0.34 + (fur.strand - 0.5) * 0.22));
  }
  let dust = select(1.0, 0.0, hair < 0.02 && tile > ${((HAIR_CARD + BARE) / 2).toFixed(4)}) * smoothstep(0.38, 0.02, q.y) * vnoise(q.xy * 29.0 + q.z * 37.0) * dusty;
  return Hide(mix(albedo, vec3f(0.24, 0.19, 0.13), dust * 0.38), n);
}

// Physically inspired sheen: dual-lobe Marschner hair highlight + backlit subsurface scattering + clearcoat for wet nose/scales.
fn hideShine(albedo: vec3f, n: vec3f, v: vec3f, sun: vec3f, light: vec3f, sky: vec3f, tile: f32, along: vec3f, shade: f32, wet: f32) -> vec3f {
  let ndv = max(dot(n, v), 0.0);
  let edge = pow(1.0 - ndv, 3.0);
  let half = normalize(v + sun);
  let ndl = max(dot(n, sun), 0.0);
  let hair = hairOf(tile);
  let facing = max(dot(n, half), 0.0);
  let isCard = tile >= ${((HIDE + HAIR_CARD) / 2).toFixed(4)} && tile < ${((HAIR_CARD + BARE) / 2).toFixed(4)};
  let wrap = max((dot(n, sun) + 0.32) / 1.32, 0.0) - ndl;
  if (tile < ${((HIDE + HAIR_CARD) / 2).toFixed(4)}) {
    let isScale = tile >= ${((FEATHERED + SCALED) / 2).toFixed(4)} && tile < ${((SCALED + HIDE) / 2).toFixed(4)};
    let slick = select(0.06, 0.18, isScale) + 0.32 * wet;
    let expP = select(28.0, 52.0, isScale) + 90.0 * wet;
    return (albedo * 0.45 + 0.02) * edge * shade * sky + light * ndl * slick * pow(facing, expP) + sky * wet * (0.02 + 0.3 * edge) * shade + albedo * wrap * light * 0.12;
  }
  // Wet rhinarium nose, polished horn and hooves: crisp Fresnel clearcoat.
  if (!isCard && hair < 0.02) {
    return sky * (0.04 + 0.34 * edge) * shade + light * ndl * 0.28 * pow(facing, 64.0) + albedo * wrap * light * 0.14;
  }
  // Dual-lobe Marschner / Kajiya-Kay hair sheen: crisp primary white tip highlight + warm secondary colored lobe + velvet backlit rim.
  let t1 = normalize(along + n * 0.08);
  let t2 = normalize(along - n * 0.14);
  let th1 = dot(t1, half);
  let th2 = dot(t2, half);
  let primary = pow(sqrt(max(1.0 - th1 * th1, 0.0)), 85.0);
  let secondary = pow(sqrt(max(1.0 - th2 * th2, 0.0)), 24.0);
  let sheenAmt = select(0.24 * (1.0 - 0.35 * hair), 0.2, isCard) * (1.0 + 1.8 * wet);
  let spec = ((vec3f(0.03) + albedo * 0.3) * primary + (albedo * 0.85 + 0.02) * secondary * 0.55) * ndl * light * sheenAmt;
  // Soft velvet rim & warm subsurface backscatter through ear margins, mane locks, and fur outline.
  let back = pow(max(dot(-v, sun), 0.0), 3.5);
  let sss = albedo * wrap * light * 0.22 * (0.4 + 0.6 * shade);
  let rim = (albedo * 0.62 + 0.006) * edge * shade * (sky * 0.75 + light * (0.22 + 1.15 * back));
  return spec + sss + rim;
}

// Photorealistic multi-layer eye: radial iris stroma fibers, dark limbal ring, crisp species-specific pupil,
// corneal refraction caustic, upper-lid shadow, warm sclera, and razor-sharp dual-layer specular catchlight.
fn eyeAt(irisCol: vec3f, n: vec3f, v: vec3f, uv: vec2f, pupilKind: f32, sun: vec3f, light: vec3f, sky: vec3f) -> vec3f {
  let r = length(uv);
  let ang = atan2(uv.y, uv.x);
  let ndl = max(dot(n, sun), 0.0);
  let ndv = max(dot(n, v), 0.0);
  let fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 4.5);

  // Pupil shape from pupilKind: ~2.0 round, ~2.25 feline/reptile vertical slit, ~2.5 grazer horizontal slot.
  var pDist = r / 0.31;
  if (pupilKind > 2.38) {
    // Horizontal ungulate slot (deer, goat, ox).
    pDist = length(vec2f(uv.x / 0.42, uv.y / 0.18));
  } else if (pupilKind > 2.12) {
    // Focused vertical elliptical slit (feline/reptile).
    pDist = length(vec2f(uv.x / 0.2, uv.y / 0.38));
  }
  let inPupil = 1.0 - smoothstep(0.92, 1.06, pDist);

  // Radial iris stroma fibers, collarette ring, and dark outer limbal ring.
  // Real wildlife irises fill almost the entire visible aperture (minimal visible white sclera).
  let fibers = 0.5 + 0.5 * vnoise(vec2f(ang * 14.0, r * 18.0)) * 0.65 + 0.35 * vnoise(vec2f(ang * 34.0 + 3.0, r * 30.0));
  let collarette = smoothstep(0.32, 0.46, r) * (1.0 - smoothstep(0.46, 0.64, r));
  let limbal = smoothstep(0.66, 0.8, r);
  var iris = irisCol * (0.62 + 0.74 * fibers) * (1.0 + 0.3 * collarette) * (1.0 - 0.78 * limbal);
  // Subtle corneal caustic brightens the iris opposite the light source (as light refracts through the dome).
  let caust = clamp(0.45 - dot(uv, sun.xy) * 1.1, 0.0, 1.0);
  iris *= 0.8 + 0.52 * caust;

  // Dark pigmented conjunctiva outside the limbus (wild animals do not show bright white cartoon sclera).
  let sclera = mix(vec3f(0.11, 0.085, 0.07), vec3f(0.03, 0.022, 0.018), smoothstep(0.76, 0.96, r));
  let isIris = 1.0 - smoothstep(0.74, 0.82, r);
  var base = mix(sclera, mix(iris, vec3f(0.004, 0.004, 0.005), inPupil), isIris);

  // Upper eyelid & brow overhang casts a natural soft shadow across the top of the eyeball.
  let lidShadow = mix(1.0, 0.32, smoothstep(0.08, 0.52, uv.y));
  let litIris = base * (sky * 0.85 + light * (0.25 + 0.75 * ndl)) * lidShadow;

  // Wet corneal specular catchlight + crisp sky dome reflection.
  let hSun = normalize(v + sun);
  let glint = light * (3.8 * pow(max(dot(n, hSun), 0.0), 420.0) + 0.45 * pow(max(dot(n, hSun), 0.0), 64.0));
  let envRefl = sky * (0.06 + 0.62 * fresnel) * (0.55 + 0.45 * lidShadow);
  return litIris + glint + envRefl;
}
`;

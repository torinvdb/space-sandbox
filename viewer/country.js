import { COMMON, MAPS, SKY_READ } from './ground-shaders.js';
import { drawMesh } from './mesh.js';

// The land around the patch, out to the horizon, and the shade that hills throw.
//
// `space-sandbox region` bakes three square maps round every patch, each wider and coarser
// than the last (src/core/country.ts). They are drawn as one ground: the two far maps first,
// with depths of their own, then the near one together with the patch. Everything past the
// patch's edge sinks with the curve of the planet.
//
// Woods carry on past the patch as single trees, of the same kinds and as far apart as at its
// edge, until they are too far off to tell apart from the crowns painted on the ground.
//
// Hill shade: for every point of a map, how high above the ground the shadow of the land
// toward the sun reaches. Anything lower stands in shade. It is worked out again only when
// the sun has moved. The plain shadow map covers only the ground near the eye.

const TILE = 32, FAR = 2e6, TREE_REACH = 2200, GROVE = 160, TREE_KINDS = 7, DEAD = 6;
/** Pixels of a shade map along an edge are those of the map it belongs to. */
const SHADE_FORMAT = 'r16float';

const SHADER = COMMON + SKY_READ + MAPS + /* wgsl */ `
struct Map { size: f32, cells: f32, hole: f32, far: f32 };
@group(1) @binding(0) var<uniform> m: Map;
@group(1) @binding(1) var mapHeight: texture_2d<f32>;
@group(1) @binding(2) var mapNormal: texture_2d<f32>;
@group(1) @binding(3) var mapA: texture_2d<f32>;
@group(1) @binding(4) var mapB: texture_2d<f32>;
@group(1) @binding(5) var mapShade: texture_2d<f32>;
@group(1) @binding(6) var skins: texture_2d_array<f32>;

struct COut { @builtin(position) pos: vec4f, @location(0) world: vec3f };
fn sink(xz: vec2f) -> f32 { let d = xz - u.eye.xz; return dot(d, d) / (2.0 * u.air.z); }
@vertex fn vs(@builtin(vertex_index) i: u32) -> COut {
  let side = u32(m.cells) + 1u; let at = vec2u(i % side, i / side); let step1 = m.size / m.cells;
  let xz = vec2f(f32(at.x) * step1 - m.size * 0.5, m.size * 0.5 - f32(at.y) * step1);
  var y = textureLoad(mapHeight, at, 0).r;
  // One row carries on under the finer map, a little lower, so no gap shows between them.
  let inside = m.hole - max(abs(xz.x), abs(xz.y));
  if (inside > step1 * 0.5) { y -= 1.0 + step1 * 0.06; }
  let edge = u.region.x * 0.5;
  var o: COut;
  // Shading reads the ground where it was baked. Only the drawn point sinks.
  o.world = vec3f(xz.x, y, xz.y);
  o.pos = u.viewProj * vec4f(xz.x, y - (sink(xz) - sink(clamp(xz, vec2f(-edge), vec2f(edge)))), xz.y, 1.0);
  if (m.far > 0.0) { o.pos.z = m.far * (o.pos.w - u.sea.w) / (m.far - u.sea.w); }
  return o;
}
struct TIn {
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @location(4) misc: vec3f,
  @location(5) place: vec4f, @location(6) turn: vec4f,
};
struct TOut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) nrm: vec3f, @location(2) col: vec3f, @location(3) misc: vec3f, @location(4) light: vec4f };
@vertex fn vsTree(in: TIn) -> TOut {
  var o: TOut; let away = distance(in.place.xyz, u.eye.xyz);
  let s = in.turn.x; let c = in.turn.y;
  // Trees sink into the ground before the last of them is left out, so none is seen to vanish.
  var p = in.pos * in.place.w; p.y -= 30.0 * smoothstep(${TREE_REACH - 400}.0, ${TREE_REACH}.0, away);
  p = vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  p += vec3f(u.windDir.x, 0.0, u.windDir.y) * (in.misc.y * p.y * 0.02 * u.weather.z * (gust(in.place.xz) + 0.4 * sin(u.eye.w * 0.9 + in.place.x)));
  o.world = in.place.xyz + p;
  let edge = u.region.x * 0.5;
  o.pos = u.viewProj * vec4f(o.world.x, o.world.y - (sink(in.place.xz) - sink(clamp(in.place.xz, vec2f(-edge), vec2f(edge)))), o.world.z, 1.0);
  o.nrm = vec3f(in.nrm.x * c + in.nrm.z * s, in.nrm.y, -in.nrm.x * s + in.nrm.z * c);
  let tint = select(in.turn.z, in.turn.z - 2.0, in.turn.z > 1.5);
  o.col = in.col * (0.78 + 0.44 * tint); o.misc = vec3f(in.misc.x, tint, in.misc.z);
  if (in.turn.z > 1.5 && in.misc.x == -15.0) {
    let turned = clamp(u.eyes.w * 1.45 - tint * 0.45, 0.0, 1.0);
    o.col = mix(o.col, mix(vec3f(0.42, 0.25, 0.035), vec3f(0.36, 0.08, 0.028), fract(tint * 7.31)) * clamp(dot(in.col, vec3f(0.3, 0.5, 0.2)) / 0.11, 0.4, 1.7), turned * 0.92);
  }
  let uv = (vec2f(in.place.x, -in.place.z) / m.size + 0.5) * (m.cells / (m.cells + 1.0)) + 0.5 / (m.cells + 1.0);
  let shade = textureSampleLevel(mapShade, smp, uv, 0.0).r;
  o.light = vec4f(skyLight(normalize(o.nrm)), (1.0 - smoothstep(0.0, 14.0, shade - p.y)) * cloudShadow(in.place.xyz));
  return o;
}
@fragment fn fsTree(in: TOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  var n = normalize(in.nrm + vec3f(0.0, 1e-5, 0.0)); let v = normalize(u.eye.xyz - in.world); var albedo = in.col;
  let foot = fwidth(in.world); let pixel = max(max(foot.x, foot.y), max(foot.z, 1e-4)); let coarse = exp2(floor(log2(0.42 / pixel)));
  let speck = hash2(floor(in.world.xz * coarse) + floor(in.world.y * coarse) * vec2f(7.0, 13.0));
  let crown = in.misc.x < -14.5 || in.misc.x > -0.5;
  if (crown) {
    let sprig = vnoise(in.world.xz * 2.6 + in.world.y * 1.9) * 0.6 + vnoise(in.world.zy * 6.1 + in.world.x * 2.3) * 0.4;
    if (0.35 * sprig + 0.65 * speck < 0.12 + 0.62 * smoothstep(0.3, 0.95, 1.0 - abs(dot(n, v)))) { discard; }
    albedo *= (0.55 + 0.9 * fract(speck * 5.1)) * (0.6 + 0.8 * sprig);
    albedo = mix(albedo, vec3f(dot(albedo, vec3f(0.3, 0.55, 0.15))) * vec3f(1.05, 1.0, 0.7), 0.28);
    n = normalize(n + (vec3f(speck, fract(speck * 3.7), fract(speck * 9.1)) - 0.5) * 1.3);
    albedo = mix(albedo, vec3f(0.84, 0.87, 0.92), clamp(u.airX.w * 1.5 * (0.35 + 0.65 * abs(n.y)) - speck * 0.5, 0.0, 0.96));
  }
  if (!front) { n = -n; }
  let facing = dot(n, u.sun.xyz); let lit = select(max(facing, 0.0), clamp((facing + 0.45) / 1.45, 0.0, 1.0), crown);
  let shade = min(in.misc.z, 1.0);
  var col = albedo * (u.sunCol.rgb * lit * in.light.w * mix(0.5, 1.0, shade) + in.light.rgb * (0.35 + 0.65 * shade));
  if (crown) { col += albedo * vec3f(1.25, 1.3, 0.55) * u.sunCol.rgb * (pow(max(dot(-v, u.sun.xyz), 0.0), 3.0) * 0.6 + max(-facing, 0.0) * 0.25) * in.light.w * shade; }
  return vec4f(col, 1.0);
}
fn mean(k: i32) -> vec3f { let c = textureSampleLevel(skins, smp, vec2f(0.5), k, 12.0).rgb; return c * c; }
// Ground finer than the map's own squares: gullies that run down the slope and join, each size cut into the
// flanks of the one before, down to the size of a pixel. Height 0 to 1 in x, slope along x and z in yz.
fn finer(p: vec2f, fall: vec2f, top: f32, foot: f32) -> vec3f {
  var h = 0.0; var tilt = vec2f(0.0); var wave = top; var way = fall; var part = 0.5; var sum = 0.0;
  for (var i = 0; i < 5; i++) {
    let seen = smoothstep(foot * 1.2, foot * 3.5, wave);
    if (seen <= 0.0) { break; }
    let r = rillAt(p + f32(i) * 71.0, way, wave); let across = vec2f(-way.y, way.x);
    h += (r.x - 0.6) * part * seen; tilt += across * r.y * seen; sum += part;
    // Side gullies leave the main one at an angle.
    way = normalize(way + across * r.y * 1.6); wave *= 0.42; part *= 0.6;
  }
  return vec3f(clamp(0.6 + h / max(sum, 0.01) * 1.6, 0.0, 1.0), tilt);
}
@fragment fn fs(in: COut) -> @location(0) vec4f {
  let p = in.world.xz; let step1 = m.size / m.cells;
  if (max(abs(p.x), abs(p.y)) < m.hole - step1 * 1.2) { discard; }
  // The patch draws its own sea, and that sea is clear, so nothing may lie under it. The two overlap by a few metres,
  // because waves pull the edge of the patch's sea back and forth and would open gaps.
  if (u.shore.w > 0.0 && in.world.y < 0.05 && max(abs(p.x), abs(p.y)) < u.region.x * 0.5 - 6.0) { discard; }
  let uv = (vec2f(p.x, -p.y) / m.size + 0.5) * (m.cells / (m.cells + 1.0)) + 0.5 / (m.cells + 1.0);
  let toEye = u.eye.xyz - in.world; let dist = length(toEye); let v = toEye / dist;
  let nm = textureSampleLevel(mapNormal, smp, uv, 0.0);
  let flat2 = nm.xy * 2.0 - 1.0;
  let base = normalize(vec3f(flat2.x, sqrt(max(1e-3, 1.0 - dot(flat2, flat2))), flat2.y));
  // How much ground one pixel covers, across and along the line of sight.
  let foot = dist * u.right.w * 0.0018 / clamp(abs(dot(base, v)), 0.12, 1.0);
  let deep = nm.w * 255.0 / 4.0;
  let wetness = nm.z;
  let sunlit = u.sunCol.rgb;
  let rel = textureSampleLevel(mapShade, smp, uv, 0.0).r;
  let open = 1.0 - smoothstep(0.0, step1 * 0.3 + 0.5, rel);
  let vis = open * cloudShadow(in.world);

  // ---- Land ----
  let bare = clamp((0.93 - base.y) * 6.0, 0.0, 1.0);
  let rough = mix(0.10, 0.5, bare);
  let tiltAll = length(flat2); let cutUp = finer(p, flat2 / max(tiltAll, 1e-3), step1 * 1.5, foot);
  let h0 = cutUp.x; let slope = cutUp.yz * rough * 1.7 * smoothstep(0.04, 0.35, tiltAll);
  let n1 = fbm(p * 0.0021, 4); let n2 = fbm(p * 0.013 + 9.0, 3);
  var a = textureSampleLevel(mapA, smp, uv + (vec2f(n2, n1) - 0.5) * 1.4 / m.cells, 0.0);
  var b = textureSampleLevel(mapB, smp, uv + (vec2f(n1, n2) - 0.5) * 1.4 / m.cells, 0.0);
  a *= vec4f(0.6 + 0.9 * n2, 0.7 + 0.7 * n1, 0.7 + 0.6 * n2, 0.7 + 0.6 * (1.0 - n1));
  // Woods end in a ragged line of trees, not a blur.
  a.y *= smoothstep(0.25, 0.55, a.y / max(a.x + a.y + a.z + a.w + b.x + b.y, 1e-3) + (n2 - 0.5) * 0.7);
  let woods = a.y;
  var n = normalize(base + vec3f(-slope.x, 0.0, -slope.y) * (1.0 - 0.6 * min(1.0, woods)));
  let steep = smoothstep(0.80, 0.62, n.y + (n2 - 0.5) * 0.12);
  b.x += steep * 3.0; a.y *= 1.0 - steep * 0.7;
  let lying = u.airX.w * smoothstep(0.62, 0.86, n.y);
  a *= 1.0 - lying * 0.95; b = mix(b, vec4f(0.0, 0.0, 1.0, 0.0), lying * 0.95);
  let total = a.x + a.y + a.z + a.w + b.x + b.y + b.z + b.w + 1e-4;
  a /= total; b /= total;
  var grass = mean(0) * mix(vec3f(2.35, 2.15, 1.5), vec3f(1.0, 1.7, 0.85), smoothstep(0.2, 0.62, wetness + (n1 - 0.5) * 0.25)) * (0.8 + 0.4 * n2);
  grass = mix(grass, sward(wetness + (n1 - 0.5) * 0.25, 0.5 + (n2 - 0.5) * 0.6), 0.6);
  var canopy = vec3f(0.055, 0.105, 0.03) * (0.75 + 0.5 * n1) * mix(vec3f(1.35, 1.1, 0.8), vec3f(1.0), wetness);
  canopy = mix(canopy, vec3f(0.30, 0.13, 0.03) * (0.6 + 0.8 * n2), 0.7 * clamp(u.eyes.w * (1.0 - 0.5 * max(0.0, u.eyes.w - 1.0)), 0.0, 1.0));
  // Crowns while they can still be told apart: each a dome with dark gaps round it.
  // Too far off for that, the shade between them still darkens the whole wood, and taller stands
  // still show as clumps.
  let stand = fbm(p * 0.021 + 31.0, 3);
  canopy *= mix(1.0, 0.5 + stand, 1.0 - smoothstep(20.0, 70.0, foot));
  var gaps = mix(1.0, 0.7, a.y);
  let crowns = a.y * (1.0 - smoothstep(1.6, 5.0, foot));
  if (crowns > 0.02) {
    let c = cellAt(p / 7.5); let c2 = cellAt(p / 3.1 + 4.0);
    canopy *= 0.65 + 0.7 * c.id;
    gaps = mix(gaps, 0.35 + 0.65 * smoothstep(0.0, 0.42, c.edge) * (0.7 + 0.3 * smoothstep(0.0, 0.4, c2.edge)), crowns);
    n = normalize(n + vec3f(-c.off.x, 0.0, -c.off.y) * 1.1 * crowns + vec3f(-c2.off.x, 0.0, -c2.off.y) * 0.4 * crowns);
  }
  let sand = mean(2) * (0.9 + 0.2 * n2) * mix(vec3f(1.0), mix(vec3f(1.02, 0.74, 0.52), vec3f(1.05, 0.9, 0.74), smoothstep(0.35, 0.65, fbm(p * 0.09, 3))), u.eyes.y);
  let earth = mean(3) * mix(vec3f(0.86, 0.84, 0.82), vec3f(1.14), n2) * mix(1.15, 0.72, wetness);
  let bedY = in.world.y / 24.0 + 0.5 * vnoise(p * 0.004);
  let bands = mix(mix(vec3f(1.3, 0.72, 0.46), vec3f(1.5, 1.12, 0.78), vnoise(vec2f(bedY * 1.3, 2.0))), vec3f(1.12, 0.5, 0.33), smoothstep(0.5, 0.7, vnoise(vec2f(bedY * 0.6, 7.0))));
  let streak = 0.72 + 0.5 * vnoise(vec2f(in.world.y * 0.05 + n1 * 5.0, dot(p, vec2f(0.011, 0.007)))) ;
  let rock = vec3f(0.34, 0.295, 0.265) * mix(vec3f(1.0), bands, u.eyes.y) * streak * (0.75 + 0.5 * n2);
  let scree = mean(5) * (0.85 + 0.3 * n2) * mix(vec3f(1.0), vec3f(1.38, 0.96, 0.72), u.eyes.y);
  var albedo = grass * a.x + canopy * a.y + sand * a.z + earth * a.w + rock * b.x + scree * b.y + mean(6) * b.z + mean(7) * b.w;
  albedo *= 0.82 + 0.36 * fbm(p * 0.012, 3);
  // Hollows see less sky.
  let nook = mix(1.0, 0.62 + 0.5 * h0, bare * 0.8) * gaps;
  let sky = skyLight(n) * nook * (1.0 + 0.3 * bare);
  let wall = max(0.0, 0.5 - 0.5 * n.y) * max(u.sun.y, 0.0) * 0.12;
  var col = albedo * (sunlit * (max(dot(n, u.sun.xyz), 0.0) * vis * mix(1.0, gaps, 0.6) + wall * open) + sky);

  // ---- Water ----
  let shore = smoothstep(0.12, 0.6, deep + (n2 - 0.5) * 0.25);
  if (shore > 0.0) {
    let t = u.eye.w; let ripple = 1.0 / (1.0 + dist * 0.0012);
    let w1 = fbm(p * 0.045 - u.travel.xy * 0.02 + vec2f(t * 0.05, 0.0), 3) - 0.5; let w2 = fbm(p * 0.045 + 17.0 - u.travel.xy * 0.02, 3) - 0.5;
    let wn = normalize(vec3f(w1 * 0.16 * (0.4 + ripple), 1.0, w2 * 0.16 * (0.4 + ripple)));
    // Waves too small to see still tip the surface, which spreads the glint and dulls the mirror at a low angle (Cox and Munk 1954).
    let spread = 0.003 + 0.0051 * u.airflow.z; let facing0 = dot(wn, v);
    let facing = min(sqrt(facing0 * facing0 + 0.4 * (1.0 - wn.y * wn.y) + spread * 1.5), 1.0);
    let fres = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    var r = reflect(-v, normalize(wn + v * (facing - facing0))); r.y = max(r.y, 0.03);
    let hv = normalize(v + u.sun.xyz);
    let c = max(dot(wn, hv), 1e-3); let tan2 = (1.0 - c * c) / (c * c);
    let glint = min(exp(-tan2 / spread) / (PI * spread * c * c * c * c) * (0.02 + 0.98 * pow(1.0 - max(dot(v, hv), 0.0), 5.0)) / (4.0 * max(facing, 0.12)), 14.0) * step(0.0, u.sun.y);
    let keep = exp(-deep * select(vec3f(0.9, 0.3, 0.22), COAST_K, u.shore.w > 0.0) * 1.6);
    let body = vec3f(0.006, 0.044, 0.052) * (sunlit * max(u.sun.y, 0.0) * 0.9 * vis + skyLight(vec3f(0.0, 1.0, 0.0)));
    let gust1 = 0.85 + 0.3 * fbm(p * 0.0007 - u.airflow.xy * 0.0003, 3);
    let wet = mix(body, col * 0.6, keep) * (1.0 - fres) + mix(skyLookup(normalize(r)), underCloud(), u.windDir.w) * fres * gust1 + sunlit * glint * vis;
    col = mix(col, wet, shore);
  }
  return vec4f(col, 1.0);
}
`;

const SHADE = /* wgsl */ `
struct S { sun: vec4f, size: vec4f }; // size: this map in metres, points along its edge, the next map in metres, its points
@group(0) @binding(0) var<uniform> s: S;
@group(0) @binding(1) var near: texture_2d<f32>;
@group(0) @binding(2) var wide: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1), 0.0, 1.0); }
fn read(t: texture_2d<f32>, f: vec2f, n: f32) -> f32 {
  let g = clamp(f, vec2f(0.0), vec2f(n - 1.001)); let i = vec2i(floor(g)); let w = fract(g);
  return mix(mix(textureLoad(t, i, 0).r, textureLoad(t, i + vec2i(1, 0), 0).r, w.x), mix(textureLoad(t, i + vec2i(0, 1), 0).r, textureLoad(t, i + vec2i(1, 1), 0).r, w.x), w.y);
}
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let n = s.size.y; let cell = s.size.x / s.sun.w; let here = at.xy - 0.5;
  let h0 = textureLoad(near, vec2i(here), 0).r;
  let flat1 = max(length(s.sun.xz), 1e-4); let way = vec2f(s.sun.x, -s.sun.z) / flat1; let climb = max(s.sun.y, 0.01) / flat1;
  // From this map's points to the next map's. The next map holds a value at each corner.
  let wideCell = s.size.z / max(s.size.w - 1.0, 1.0);
  let place = (here - (n - 1.0) * 0.5) * cell;
  // How far the shadow stands above the ground. Where the sun reaches, how far it falls short, so the edge of a shadow on a wall runs straight between points.
  var most = -150.0; var t = cell * 0.8; let jag = fract(52.98 * fract(dot(at.xy, vec2f(0.0671, 0.00584)))) * 0.12;
  for (var i = 0; i < 64; i++) {
    let gone = here + way * t / cell;
    var h = -1e5;
    if (all(gone >= vec2f(0.0)) && all(gone <= vec2f(n - 1.0))) { h = read(near, gone, n); }
    else if (s.size.w > 1.0) {
      let far = (place + way * t) / wideCell + (s.size.w - 1.0) * 0.5;
      if (any(far < vec2f(0.0)) || any(far > vec2f(s.size.w - 1.0))) { break; }
      h = read(wide, far, s.size.w);
    } else { break; }
    most = max(most, h - h0 - climb * t);
    if (climb * t > 7000.0) { break; }
    t *= 1.1 + jag * 0.2; t += cell * 0.5;
  }
  return vec4f(most, 0.0, 0.0, 1.0);
}
`;

/** Reads the maps round a patch, or an empty list if it was baked without them. */
export async function loadCountry(base, info) {
  const get = async (file, Type) => new Type(await (await fetch(`${base}/${file}`)).arrayBuffer());
  return Promise.all((info.country ?? []).map(async (l) => {
    const [cm, cover, moist, deep] = await Promise.all([get(l.files.height, Int32Array), get(l.files.cover, Uint8Array), get(l.files.moist, Uint8Array), get(l.files.deep, Uint8Array)]);
    const side = l.cells + 1, cellM = l.sizeM / l.cells, height = new Float32Array(cm.length);
    for (let c = 0; c < cm.length; c++) height[c] = cm[c] / 100;
    return { ...l, side, cellM, height, cover, moist, deep };
  }));
}

/** Which of the drawn surfaces stands for each kind of cover: two sets of four, as on the patch. */
export function splatOf(cover, sea, a, b, o) {
  const kind = cover === 0 ? (sea ? 1 : 8) : cover;
  if (kind === 2) a[o] = 255; else if (kind === 3) a[o + 1] = 255; else if (kind === 1) a[o + 2] = 255; else if (kind === 4 || kind === 11) a[o + 3] = 255;
  else if (kind === 5 || kind === 12) b[o] = 255; else if (kind === 6 || kind === 9) b[o + 1] = 255; else if (kind === 7 || kind === 13) b[o + 2] = 255;
  else if (kind === 10) { b[o + 2] = 190; a[o + 2] = 65; } else b[o + 3] = 255;
}

/** Height of the country at a place outside the patch, or null past its end. */
export function countryHeight(levels, x, z) {
  for (const l of levels) {
    if (Math.max(Math.abs(x), Math.abs(z)) > l.sizeM / 2) continue;
    const fx = Math.min(l.side - 1.001, (x + l.sizeM / 2) / l.cellM), fy = Math.min(l.side - 1.001, (l.sizeM / 2 - z) / l.cellM), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, c = j * l.side + i, h = l.height;
    return (h[c] * (1 - u) + h[c + 1] * u) * (1 - v) + (h[c + l.side] * (1 - u) + h[c + l.side + 1] * u) * v;
  }
  return null;
}

const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };

/** How thickly each kind of tree stands on each ground cover of the patch: trees a square metre, and the mean and spread of their size. */
export function woodsOf(region) {
  const { place, look, count } = region.plants, area = new Float64Array(16), woods = new Map(), cell = (region.size / region.n) ** 2;
  for (const k of region.cover) area[k] += cell;
  for (let p = 0; p < count; p++) {
    const kind = look[p * 4];
    if (kind >= TREE_KINDS || kind === DEAD) continue;
    const cover = region.cover[region.cellAt(place[p * 4], place[p * 4 + 2])];
    if (cover === 0) continue;
    if (!woods.has(cover)) woods.set(cover, { total: 0, kinds: new Map() });
    const w = woods.get(cover), k = w.kinds.get(kind) ?? { n: 0, sum: 0 };
    k.n++; k.sum += place[p * 4 + 3]; w.kinds.set(kind, k); w.total++;
  }
  return new Map([...woods].map(([cover, w]) => [cover, { density: w.total / area[cover], kinds: [...w.kinds].map(([kind, k]) => ({ kind, share: k.n / w.total, size: k.sum / k.n })) }]));
}

/** The trees of one square of country, as [kind, variant, x, y, z, size, turn, tint]. thin: one tree drawn for this many. */
export function groveOf(level, woods, half, gx, gz, thin = 3) {
  const trees = [], { side, cellM, sizeM, cover, deep, height } = level, most = Math.max(0, ...[...woods.values()].map((w) => w.density));
  if (!most) return trees;
  const n = Math.min(26, Math.ceil(GROVE * Math.sqrt(most / thin))), step = GROVE / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = gx * 31 + i, b = gz * 31 + j, x = (gx + (i + hash(a, b)) / n) * GROVE, z = (gz + (j + hash(b + 91, a)) / n) * GROVE;
    if (Math.max(Math.abs(x), Math.abs(z)) < half || Math.max(Math.abs(x), Math.abs(z)) > sizeM / 2 - cellM) continue;
    const c = Math.round((sizeM / 2 - z) / cellM) * side + Math.round((x + sizeM / 2) / cellM), w = woods.get(cover[c]);
    if (!w || deep[c] || height[c] === 0 || hash(a + 7, b - 3) > (w.density / thin) * step * step) continue;
    let roll = hash(a - 5, b + 11), k = w.kinds[0];
    for (const o of w.kinds) { k = o; if ((roll -= o.share) < 0) break; }
    trees.push([k.kind, Math.floor(hash(a + 3, b) * 3), x, countryHeight([level], x, z), z, k.size * (0.75 + 0.5 * hash(a, b + 5)) * 1.3, hash(b, a) * 6.283, hash(a + 13, b + 13) + (k.kind === 0 || k.kind === 5 ? 2 : 0)]);
  }
  return trees;
}

/** Triangles sorted into square tiles, leaving out what the finer map inside covers. */
export function tilesOf(l) {
  const { cells, side, cellM, sizeM, height } = l, hole0 = (cells - l.inner) / 2 + 1, hole1 = (cells + l.inner) / 2 - 1;
  const index = [], tiles = [];
  for (let tj = 0; tj < cells; tj += TILE) for (let ti = 0; ti < cells; ti += TILE) {
    const first = index.length;
    let lo = Infinity, hi = -Infinity;
    const i1 = Math.min(cells, ti + TILE), j1 = Math.min(cells, tj + TILE);
    for (let j = tj; j < j1; j++) for (let i = ti; i < i1; i++) {
      if (i >= hole0 && i < hole1 && j >= hole0 && j < hole1) continue;
      const a = j * side + i, h = height[a];
      if (h < lo) lo = h; if (h > hi) hi = h;
      index.push(a, a + 1, a + side, a + 1, a + side + 1, a + side);
    }
    if (index.length === first) continue;
    const half = ((Math.max(i1 - ti, j1 - tj) + 1) * cellM) / 2;
    tiles.push({ first, count: index.length - first, x: ((ti + i1) / 2) * cellM - sizeM / 2, z: sizeM / 2 - ((tj + j1) / 2) * cellM, y: (lo + hi) / 2, r: Math.hypot(half, half, (hi - lo) / 2 + cellM) });
  }
  return { index: new Uint32Array(index), tiles };
}

/** The runs of triangles that may be in view. */
export function runsInView(tiles, { eye, fwd, right, up, tanHalf, aspect, planetR }) {
  const runs = [], wide = tanHalf * aspect, sw = Math.hypot(1, wide), sh = Math.hypot(1, tanHalf);
  for (const t of tiles) {
    const dx = t.x - eye[0], dz = t.z - eye[2], dy = t.y - (dx * dx + dz * dz) / (2 * planetR) - eye[1];
    const f = dx * fwd[0] + dy * fwd[1] + dz * fwd[2], r = dx * right[0] + dz * right[2] + dy * right[1], v = dx * up[0] + dy * up[1] + dz * up[2];
    if (f < -t.r || Math.abs(r) - f * wide > t.r * sw || Math.abs(v) - f * tanHalf > t.r * sh) continue;
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1] === t.first) last[1] += t.count; else runs.push([t.first, t.count]);
  }
  return runs;
}

export function createCountry(device, { module, shadeModule, uniformBuffer, sampler, skyTex, cloudShadowTex, tiles, format, depthFormat, plantBuffers, treeModel }) {
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, tex = (binding, sampleType = 'float') => ({ binding, visibility: both, texture: { sampleType } });
  const shared = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: both, buffer: {} }, { binding: 1, visibility: both, sampler: {} }, tex(9), tex(13)] });
  const own = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: both, buffer: {} }, tex(1, 'unfilterable-float'), tex(2), tex(3), tex(4), tex(5), { binding: 6, visibility: both, texture: { viewDimension: '2d-array' } }] });
  const sharedBind = device.createBindGroup({ layout: shared, entries: [{ binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 9, resource: skyTex.createView() }, { binding: 13, resource: cloudShadowTex.createView() }] });
  const pipeline = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [shared, own] }), vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format }] }, depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' } });
  const treePipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [shared, own] }), vertex: { module, entryPoint: 'vsTree', buffers: plantBuffers }, fragment: { module, entryPoint: 'fsTree', targets: [{ format }] }, depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' } });
  const shadeLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {} }, tex(1, 'unfilterable-float'), tex(2, 'unfilterable-float')] });
  const shadePipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [shadeLayout] }), vertex: { module: shadeModule, entryPoint: 'vs' }, fragment: { module: shadeModule, entryPoint: 'fs', targets: [{ format: SHADE_FORMAT }] } });
  const none = device.createTexture({ size: [1, 1], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING });
  const texture = (side, form, data, bytes) => {
    const t = device.createTexture({ size: [side, side], format: form, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: t }, data, { bytesPerRow: side * bytes }, [side, side]);
    return t;
  };
  const shadeTexture = (side) => device.createTexture({ size: [side, side], format: SHADE_FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
  let maps = [], shades = [], turn = 0, woods = new Map(), half = 0, groves = new Map(), treeBuffer = null, treeDraws = [];

  /** Takes on a patch and the maps round it. Returns the patch's own shade map. */
  function attach(region) {
    for (const m of maps) { for (const t of m.textures) t.destroy(); m.indexBuffer.destroy(); m.buffer.destroy(); }
    for (const s of shades) { s.target.destroy(); s.buffer.destroy(); }
    maps = region.country.map((l, k) => {
      const { side, cellM, height } = l, cells = side * side, normal = new Uint8Array(cells * 4), a = new Uint8Array(cells * 4), b = new Uint8Array(cells * 4);
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
        const c = j * side + i, o = c * 4, il = Math.max(0, i - 1), ir = Math.min(side - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(side - 1, j + 1);
        const gx = (height[j * side + ir] - height[j * side + il]) / ((ir - il) * cellM), gy = (height[jr * side + i] - height[jl * side + i]) / ((jr - jl) * cellM), inv = 1 / Math.hypot(gx, gy, 1);
        normal[o] = Math.round((-gx * inv * 0.5 + 0.5) * 255); normal[o + 1] = Math.round((gy * inv * 0.5 + 0.5) * 255); normal[o + 2] = l.moist[c]; normal[o + 3] = l.deep[c];
        splatOf(l.cover[c], height[c] === 0, a, b, o);
      }
      const shade = shadeTexture(side), textures = [texture(side, 'r32float', height, 4), texture(side, 'rgba8unorm', normal, 4), texture(side, 'rgba8unorm', a, 4), texture(side, 'rgba8unorm', b, 4)];
      const buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(buffer, 0, new Float32Array([l.sizeM, l.cells, (l.inner * cellM) / 2, k ? FAR : 0]));
      const { index, tiles: squares } = tilesOf(l), indexBuffer = device.createBuffer({ size: index.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(indexBuffer, 0, index);
      const bind = device.createBindGroup({ layout: own, entries: [{ binding: 0, resource: { buffer } }, ...textures.map((t, q) => ({ binding: q + 1, resource: t.createView() })), { binding: 5, resource: shade.createView() }, { binding: 6, resource: tiles }] });
      return { l, textures, shade, buffer, indexBuffer, squares, bind };
    });
    const all = [{ height: region.textures.height, target: shadeTexture(region.n), size: region.size, side: region.n, cells: region.n }, ...maps.map((m) => ({ height: m.textures[0], target: m.shade, size: m.l.sizeM, side: m.l.side, cells: m.l.cells }))];
    shades = all.map((s, k) => {
      const next = all[k + 1], buffer = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      return { ...s, next, buffer, sun: null, bind: device.createBindGroup({ layout: shadeLayout, entries: [{ binding: 0, resource: { buffer } }, { binding: 1, resource: s.height.createView() }, { binding: 2, resource: (next?.height ?? none).createView() }] }) };
    });
    woods = region.country.length ? woodsOf(region) : new Map(); half = region.size / 2; groves = new Map(); treeDraws = [];
    turn = 0;
    return shades[0].target;
  }

  /** Works the shade out again where the sun has moved since. At most one map a frame unless `all`. */
  function shade(encoder, sun, all) {
    for (let k = 0; k < shades.length; k++) {
      const s = shades[(turn + k) % shades.length], fresh = s.sun === null;
      if (!fresh && Math.hypot(sun[0] - s.sun[0], sun[1] - s.sun[1], sun[2] - s.sun[2]) < 0.004) continue;
      s.sun = [...sun];
      device.queue.writeBuffer(s.buffer, 0, new Float32Array([...sun, s.cells, s.size, s.side, s.next?.size ?? 0, s.next?.side ?? 0]));
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: s.target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      pass.setPipeline(shadePipe); pass.setBindGroup(0, s.bind); pass.draw(3); pass.end();
      if (!all && !fresh) { turn = (turn + k + 1) % shades.length; break; }
    }
  }

  /** Chooses the trees to draw round the eye. */
  function plant({ eye, fwd, tanHalf, aspect }) {
    treeDraws = [];
    if (!maps.length || !woods.size) return;
    const lists = new Map(), wide = Math.min(0.5, 1 / Math.hypot(1, tanHalf * Math.hypot(1, aspect))) - 0.12, gx = Math.floor(eye[0] / GROVE), gz = Math.floor(eye[2] / GROVE), span = Math.ceil(TREE_REACH / GROVE), l = maps[0].l, flat = Math.hypot(fwd[0], fwd[2]);
    const squares = [];
    for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) {
      const x = (gx + i + 0.5) * GROVE, z = (gz + j + 0.5) * GROVE, d = Math.hypot(x - eye[0], z - eye[2]);
      if (d > TREE_REACH || Math.max(Math.abs(x), Math.abs(z)) + GROVE / 2 < half) continue;
      if (d > GROVE * 1.5 && flat > 0.3 && ((x - eye[0]) * fwd[0] + (z - eye[2]) * fwd[2]) / (d * flat) < wide) continue;
      squares.push([d, gx + i, gz + j]);
    }
    let total = 0;
    for (const [, a, b] of squares.sort((p, q) => p[0] - q[0])) {
      const key = `${a},${b}`;
      if (!groves.has(key)) groves.set(key, groveOf(l, woods, half, a, b));
      for (const [kind, variant, x, y, z, size, turned, tint] of groves.get(key)) {
        const id = kind * 3 + variant; let list = lists.get(id); if (!list) lists.set(id, list = []);
        list.push(x, y, z, size, Math.sin(turned), Math.cos(turned), tint, 0); total++;
      }
    }
    if (!total) return;
    if (!treeBuffer || treeBuffer.size < total * 32) { treeBuffer?.destroy(); treeBuffer = device.createBuffer({ size: Math.ceil(total * 1.4) * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); }
    const data = new Float32Array(total * 8); let at = 0;
    for (const [id, list] of lists) { data.set(list, at); treeDraws.push({ model: treeModel(Math.floor(id / 3), id % 3), first: at / 8, count: list.length / 8 }); at += list.length; }
    device.queue.writeBuffer(treeBuffer, 0, data);
  }

  /** Draws the far maps, or the near one. */
  function draw(pass, far, view) {
    let triangles = 0;
    maps.forEach((m, k) => {
      if ((k > 0) !== far) return;
      const runs = runsInView(m.squares, view);
      if (!runs.length) return;
      pass.setPipeline(pipeline); pass.setBindGroup(0, sharedBind); pass.setBindGroup(1, m.bind); pass.setIndexBuffer(m.indexBuffer, 'uint32');
      for (const [first, count] of runs) { pass.drawIndexed(count, 1, first); triangles += count / 3; }
    });
    if (!far && treeDraws.length) {
      pass.setPipeline(treePipe); pass.setBindGroup(0, sharedBind); pass.setBindGroup(1, maps[0].bind); pass.setVertexBuffer(1, treeBuffer);
      for (const d of treeDraws) { drawMesh(pass, d.model, d.count, d.first); triangles += d.model.triangles * d.count; }
    }
    return triangles;
  }
  return { attach, shade, plant, draw, get maps() { return maps.length; }, FAR };
}
export { SHADER as COUNTRY_SHADER, SHADE as SHADE_SHADER, FAR as COUNTRY_FAR };

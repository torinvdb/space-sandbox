// Shaders for the star system view. Everything is drawn into a float colour
// target, then one pass applies exposure and the tone curve.
//
//   SKY      stars, a faint band of distant stars, and glare around the star
//   LINES    orbits and gravity trails
//   BODY     one camera-facing quad per body, ray traced: rocky worlds from
//            their baked colour maps, banded giants, rings, the star itself
//   TONE     exposure and the filmic curve
//
// Distances are camera-relative and in AU.

export const COMMON = /* wgsl */ `
struct Camera {
  right: vec4f, up: vec4f, fwd: vec4f,
  view: vec4f,      // tan of half the vertical field of view, aspect, time, exposure
  star: vec4f,      // star position relative to the camera, star radius
  starColour: vec4f,
  centre: vec4f,    // what the planets go round, relative to the camera
  second: vec4f,    // the second star relative to the camera, its radius, 0 when there is none
  secondColour: vec4f, // w: its brightness against the first
};
@group(0) @binding(0) var<uniform> cam: Camera;

const PI = 3.14159265;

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

fn rayDir(ndc: vec2f) -> vec3f {
  return normalize(cam.fwd.xyz + ndc.x * cam.view.x * cam.view.y * cam.right.xyz + ndc.y * cam.view.x * cam.up.xyz);
}

fn project(p: vec3f) -> vec4f {
  let z = dot(p, cam.fwd.xyz);
  let x = dot(p, cam.right.xyz) / (cam.view.x * cam.view.y);
  let y = dot(p, cam.up.xyz) / cam.view.x;
  // No depth buffer: bodies are drawn far to near. z stays inside the clip range.
  return vec4f(x, y, z * 0.5, z);
}
`;

// The background sky along one direction, so the black hole can look it up
// along bent rays and the ground view can show the same stars. Its helpers have their
// own names, as each viewer's shaders already have a hash and a noise.
export const STARS = /* wgsl */ `
fn starHash(p: vec3f) -> f32 {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn starNoise(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(starHash(i), starHash(i + vec3f(1, 0, 0)), w.x), mix(starHash(i + vec3f(0, 1, 0)), starHash(i + vec3f(1, 1, 0)), w.x), w.y),
             mix(mix(starHash(i + vec3f(0, 0, 1)), starHash(i + vec3f(1, 0, 1)), w.x), mix(starHash(i + vec3f(0, 1, 1)), starHash(i + vec3f(1, 1, 1)), w.x), w.y), w.z);
}
fn starFbm(p0: vec3f) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0;
  for (var i = 0; i < 5; i++) { s += a * starNoise(p); p = p * 2.03 + vec3f(17.1, 3.7, 9.2); a *= 0.5; }
  return s;
}

fn skyColour(rd: vec3f) -> vec3f {
  var c = vec3f(0.0);
  // Stars in three sizes of cell, so bright stars are rare and faint ones common.
  // The band of the galaxy holds more of them.
  let north = normalize(vec3f(0.3, 0.9, -0.2));
  let core = normalize(cross(north, vec3f(0.1, 0.2, 1.0)));
  let height = dot(rd, north);
  let bulge = max(dot(rd, core), 0.0);
  let band = exp(-pow(height * (6.5 - 3.0 * pow(bulge, 6.0)), 2.0)) * (0.35 + 0.65 * smoothstep(-0.6, 1.0, dot(rd, core)));
  var scales = array<f32, 3>(120.0, 320.0, 760.0);
  var chances = array<f32, 3>(0.9988, 0.9968, 0.9925);
  var powers = array<f32, 3>(5.0, 0.7, 0.1);
  for (var k = 0; k < 3; k++) {
    let scale = scales[k];
    let cell = floor(rd * scale);
    let h = starHash(cell + f32(k) * 41.0);
    if (h > chances[k] - band * (1.0 - chances[k]) * 2.0) {
      let centre = (cell + 0.2 + 0.6 * vec3f(starHash(cell + 1.0), starHash(cell + 2.0), starHash(cell + 3.0))) / scale;
      let d = length(rd - normalize(centre)) * scale * 760.0 / scale;
      let t = starHash(cell + 7.0);
      // Few blue stars, many yellow and red ones.
      let tint = mix(mix(vec3f(1.0, 0.62, 0.38), vec3f(1.0, 0.93, 0.82), smoothstep(0.0, 0.6, t)), vec3f(0.62, 0.76, 1.0), smoothstep(0.7, 1.0, t));
      let bright = pow(starHash(cell + 9.0), 3.0);
      c += tint * exp(-d * d * select(5.0, 1.6, k == 0)) * powers[k] * (0.25 + 2.0 * bright);
    }
  }
  // Light of the stars too faint to see singly, cut by dust lanes near the middle of the band.
  if (band > 0.01) {
    let cloud = starFbm(rd * 5.0 + 3.0) * 0.6 + starFbm(rd * 17.0) * 0.4;
    let lane = smoothstep(0.42, 0.62, starFbm(rd * 8.0 + vec3f(9.0, 2.0, 5.0)) + 0.12 * exp(-pow(height * 22.0, 2.0)));
    let glow = band * smoothstep(0.25, 0.75, cloud) * (1.0 - 0.85 * lane);
    c += mix(vec3f(0.55, 0.66, 0.95), vec3f(1.0, 0.82, 0.6), pow(bulge, 3.0)) * glow * (0.06 + 0.09 * pow(bulge, 8.0));
    // Pink patches where young stars light up hydrogen.
    let knots = smoothstep(0.72, 0.85, starFbm(rd * 21.0 + 40.0)) * band;
    c += vec3f(1.0, 0.3, 0.4) * knots * 0.05;
  }
  return c;
}
`;

export const SKY = COMMON + STARS + /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.ndc = p[i];
  return o;
}

fn glare(rd: vec3f, star: vec4f, colour: vec3f) -> vec3f {
  let dist = length(star.xyz);
  let front = dot(rd, star.xyz / dist);
  let angle = acos(clamp(front, -1.0, 1.0));
  let size = max(star.w / dist, 0.0004);
  return colour * (0.9 * size * size / (angle * angle + size * size * 0.25) + 0.05 * size / (angle + size) * max(front, 0.0) * max(front, 0.0));
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let rd = rayDir(in.ndc);
  var c = skyColour(rd);
  // Glare around each star.
  c += glare(rd, cam.star, cam.starColour.rgb);
  if (cam.second.w > 0.0) { c += glare(rd, cam.second, cam.secondColour.rgb * cam.secondColour.w); }
  return vec4f(c, 1.0);
}
`;

export const LINES = COMMON + /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) colour: vec4f };

@vertex fn vs(@location(0) p: vec3f, @location(1) a: f32, @location(2) tint: f32) -> VOut {
  var o: VOut;
  o.pos = project(p);
  o.colour = vec4f(mix(vec3f(0.35, 0.55, 0.9), vec3f(1.0, 0.8, 0.35), tint), a);
  return o;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  return vec4f(in.colour.rgb * in.colour.a * 0.6, in.colour.a);
}
`;

export const BODY = COMMON + /* wgsl */ `
struct Body {
  centre: vec4f,      // xyz relative to the camera, radius
  shape: vec4f,       // quad half size, kind (0 rocky, 1 giant, 2 star), ring inner, ring outer
  m0: vec4f,          // world to body rows, w: air density
  m1: vec4f,          // w: has a sea
  m2: vec4f,          // w: has a colour map
  sun: vec4f,         // direction to the star, w: light strength
  sunColour: vec4f,   // w: selected
  look: vec4f,        // giants: hue in degrees, contrast, bands, storms
  base: vec4f,        // mean colour, w: spin angle
  ringNormal: vec4f,  // ring plane normal, w: seed
  casters: array<vec4f, 4>, // bodies that can shadow this one: centre relative to the camera, radius
  shine: vec4f,       // direction to the parent planet, w: light it reflects onto this moon
  sun2: vec4f,        // direction to the second star, w: light strength, 0 when there is none
};
@group(1) @binding(0) var<uniform> b: Body;
@group(1) @binding(1) var smp: sampler;
@group(1) @binding(2) var colourMap: texture_cube<f32>;

struct VOut { @builtin(position) pos: vec4f, @location(0) world: vec3f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[i];
  var o: VOut;
  let centre = b.centre.xyz;
  let dist = length(centre);
  let half = b.shape.x;
  if (dist < half * 1.6) {
    // Close up the quad would cross the camera, so cover the screen instead.
    var full = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
    let f = full[i];
    o.pos = vec4f(f, 0.5, 1.0);
    o.world = rayDir(f);
    return o;
  }
  // A quad facing the camera, pushed toward it so it covers the whole silhouette.
  let toCam = -centre / dist;
  var side = normalize(cross(toCam, cam.up.xyz));
  if (abs(dot(toCam, cam.up.xyz)) > 0.99) { side = normalize(cross(toCam, cam.right.xyz)); }
  let upv = cross(side, toCam);
  let grow = dist / sqrt(max(dist * dist - half * half, 1e-30));
  let p = centre + toCam * half + (side * c.x + upv * c.y) * half * grow;
  o.pos = project(p);
  o.world = p;
  return o;
}

// Eclipses: how much starlight reaches p past the nearby bodies. The star is a disc,
// not a point, so each shadow has a soft edge (the penumbra) that widens with distance.
fn eclipse(p: vec3f, sun: vec3f) -> f32 {
  var keep = 1.0;
  for (var i = 0; i < 4; i++) {
    let c = b.casters[i];
    if (c.w <= 0.0) { continue; }
    let to = c.xyz - p;
    let t = dot(to, sun);
    if (t <= 0.0) { continue; }
    let miss = length(to - sun * t);
    let pen = c.w * 0.06 + t * 0.006;
    keep *= smoothstep(c.w - pen, c.w + pen, miss);
  }
  return keep;
}
fn hitSphere(d: vec3f, centre: vec3f, r: f32) -> vec2f {
  let bq = dot(centre, d);
  let h = bq * bq - (dot(centre, centre) - r * r);
  if (h < 0.0) { return vec2f(-1.0); }
  let s = sqrt(h);
  return vec2f(bq - s, bq + s);
}

fn hsv(h: f32, s: f32, v: f32) -> vec3f {
  let k = vec3f(5.0, 3.0, 1.0);
  let p = abs(fract(vec3f(h / 360.0) + k / 6.0) * 6.0 - 3.0);
  return v * mix(vec3f(1.0), clamp(p - 1.0, vec3f(0.0), vec3f(1.0)), s);
}

// Banded clouds of a giant planet at a point on its unit sphere, body frame.
fn giantColour(n: vec3f) -> vec3f {
  let t = cam.view.z;
  let lat = n.y;
  let bands = b.look.z;
  // Turbulence bends the bands, more at their edges.
  let warp = fbm(n * 6.0 + vec3f(b.ringNormal.w)) - 0.5;
  let swirl = fbm(vec3f(n.x * 3.0 + t * 0.02, n.y * 18.0, n.z * 3.0) + warp * 2.0);
  let z = lat * bands + warp * 0.9 + swirl * 0.5;
  // Each band gets its own shade and hue, blended softly into the next.
  let k = floor(z);
  let f = smoothstep(0.15, 0.85, fract(z));
  let s0 = hash3(vec3f(k, b.ringNormal.w, 1.0));
  let s1 = hash3(vec3f(k + 1.0, b.ringNormal.w, 1.0));
  let shade = mix(s0, s1, f);
  let hueShift = (mix(hash3(vec3f(k, 3.0, b.ringNormal.w)), hash3(vec3f(k + 1.0, 3.0, b.ringNormal.w)), f) - 0.5) * 18.0;
  let light = hsv(b.look.x + hueShift, 0.22, 0.88);
  let dark = hsv(b.look.x + hueShift + 8.0, 0.6, 0.5);
  var c = mix(light, dark, mix(0.4, shade, b.look.y));
  // Fine streaks along the bands.
  c *= 0.9 + 0.2 * fbm(vec3f(n.x * 30.0, n.y * 120.0, n.z * 30.0));
  // A few oval storms.
  for (var k = 0; k < 4; k++) {
    if (f32(k) >= b.look.w) { break; }
    let fk = f32(k) + b.ringNormal.w;
    let slat = (hash3(vec3f(fk, 2.0, 3.0)) - 0.5) * 1.2;
    let slon = hash3(vec3f(fk, 5.0, 1.0)) * 6.283 + t * 0.01;
    let cl = sqrt(1.0 - slat * slat);
    let centre = vec3f(cl * sin(slon), slat, cl * cos(slon));
    let d = n - centre;
    let e = (d.x * d.x + d.z * d.z) * 30.0 + d.y * d.y * 140.0;
    let size = 0.4 + 0.8 * hash3(vec3f(fk, 8.0, 8.0));
    c = mix(c, hsv(b.look.x - 12.0, 0.65, 0.8), exp(-e / size) * 0.85);
  }
  // Polar haze.
  c = mix(c, hsv(b.look.x + 20.0, 0.3, 0.55), smoothstep(0.7, 0.98, abs(lat)) * 0.6);
  return c;
}

fn toBody(v: vec3f) -> vec3f {
  return vec3f(dot(b.m0.xyz, v), dot(b.m1.xyz, v), dot(b.m2.xyz, v));
}

// Colour of a ring at a radius in planet radii, with gaps and ringlets.
fn ringColour(r: f32) -> vec4f {
  let inner = b.shape.z; let outer = b.shape.w;
  let x = (r - inner) / (outer - inner);
  if (x < 0.0 || x > 1.0) { return vec4f(0.0); }
  let s = b.ringNormal.w;
  let fine = vnoise(vec3f(r * 180.0, s, 0.0)) * 0.6 + vnoise(vec3f(r * 40.0, s, 3.0)) * 0.4;
  let gap = smoothstep(0.02, 0.0, abs(x - 0.62 - 0.1 * hash3(vec3f(s)))) ;
  let alpha = clamp((0.25 + 0.75 * fine) * smoothstep(0.0, 0.08, x) * smoothstep(1.0, 0.9, x) * (1.0 - gap * 0.95), 0.0, 1.0);
  let tint = mix(vec3f(0.78, 0.72, 0.62), vec3f(0.92, 0.88, 0.8), fine);
  return vec4f(tint, alpha * 0.85);
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let d = normalize(in.world);
  let centre = b.centre.xyz;
  let r = b.centre.w;
  let kind = b.shape.y;
  let sun = b.sun.xyz;
  let lightCol = b.sunColour.rgb * b.sun.w;
  let sun2 = b.sun2.xyz;
  let light2 = cam.secondColour.rgb * b.sun2.w;
  var colour = vec3f(0.0);
  var alpha = 0.0;

  if (kind > 1.5) {
    // The star: limb darkened disc with granulation.
    let h = hitSphere(d, centre, r);
    if (h.x <= 0.0) { discard; }
    let n = normalize(d * h.x - centre);
    let mu = max(dot(n, -d), 0.0);
    let limb = 1.0 - 0.6 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
    let gran = 0.85 + 0.3 * fbm(toBody(n) * 40.0 + vec3f(cam.view.z * 0.05));
    return vec4f(b.base.rgb * 40.0 * limb * gran, 1.0);
  }

  let air = b.m0.w;
  let shell = r * (1.0 + 0.06 * min(air, 2.0));
  let h = hitSphere(d, centre, r);
  let ringN = b.ringNormal.xyz;
  var ringT = -1.0;
  if (b.shape.w > 0.0) {
    let den = dot(d, ringN);
    if (abs(den) > 1e-6) { ringT = dot(centre, ringN) / den; }
  }

  if (h.x > 0.0) {
    let p = d * h.x;
    let n = normalize(p - centre);
    let local = toBody(n);
    var albedo: vec3f;
    if (kind > 0.5) { albedo = giantColour(local); }
    else if (b.m2.w > 0.5) { albedo = textureSampleLevel(colourMap, smp, local, 0.0).rgb; }
    else { albedo = b.base.rgb; }
    let facing = dot(n, sun);
    var lit = max(facing, 0.0) * eclipse(p, sun);
    // The ring's shadow on the planet.
    if (b.shape.w > 0.0) {
      let den = dot(sun, ringN);
      if (abs(den) > 1e-4) {
        let t = dot(centre - p, ringN) / den;
        if (t > 0.0) { lit *= 1.0 - ringColour(length(p + sun * t - centre) / r).a * 0.8; }
      }
    }
    // Giants have no surface: deep cloud darkens toward the limb.
    let mu = max(dot(n, -d), 0.0);
    if (kind > 0.5) { albedo *= 0.55 + 0.45 * sqrt(mu); }
    colour = albedo * lightCol * lit;
    if (b.sun2.w > 0.0) { colour += albedo * light2 * max(dot(n, sun2), 0.0) * eclipse(p, sun2); }
    // A moon's night side is lit faintly by the planet it circles.
    colour += albedo * lightCol * vec3f(0.75, 0.82, 0.95) * b.shine.w * max(dot(n, b.shine.xyz), 0.0);
    // Air: a bluish haze toward the limb on the day side, and a faint night side.
    if (air > 0.0) {
      // Haze grows toward the limb as the line of sight runs through more air.
      // Near the terminator the light reaching the air has lost its blue.
      let rim = pow(1.0 - max(dot(n, -d), 0.0), 2.0);
      let dusk = smoothstep(0.35, -0.05, facing);
      let hazeCol = mix(vec3f(0.42, 0.62, 1.0), vec3f(1.0, 0.55, 0.3), dusk * 0.7);
      colour = mix(colour, hazeCol * lightCol * 0.55 * smoothstep(-0.2, 0.3, facing) + vec3f(0.42, 0.62, 1.0) * light2 * 0.55 * smoothstep(-0.2, 0.3, dot(n, sun2)), clamp((0.12 + rim * 0.7) * min(air, 2.0) * 0.6, 0.0, 0.85));
    }
    // Sun glint on a sea.
    if (b.m1.w > 0.5) {
      let hv = normalize(sun - d);
      colour += lightCol * pow(max(dot(n, hv), 0.0), 900.0) * 0.35 * smoothstep(0.0, 0.1, facing) * step(0.75, textureSampleLevel(colourMap, smp, local, 0.0).a);
    }
    alpha = 1.0;
  } else if (air > 0.0) {
    // A thin glowing rim where the ray passes through the air above the limb.
    let hs = hitSphere(d, centre, shell);
    if (hs.x > 0.0) {
      let mid = d * (hs.x + hs.y) * 0.5;
      let height = (length(mid - centre) - r) / (shell - r);
      let n = normalize(mid - centre);
      // Denser air low down; brighter still with the star behind, as forward scattering is strong.
      let lightSide = dot(n, sun);
      let behind = 1.0 + 3.0 * pow(max(dot(d, sun), 0.0), 6.0);
      let glow = exp(-height * 4.0) * smoothstep(-0.3, 0.25, lightSide) * behind;
      let dusk = smoothstep(0.3, -0.1, lightSide);
      let rimCol = mix(vec3f(0.35, 0.58, 1.0), vec3f(1.0, 0.5, 0.25), dusk * 0.8);
      colour = rimCol * lightCol * glow * min(air, 2.0) * 1.1;
      let glow2 = exp(-height * 4.0) * smoothstep(-0.3, 0.25, dot(n, sun2)) * (1.0 + 3.0 * pow(max(dot(d, sun2), 0.0), 6.0));
      colour += vec3f(0.35, 0.58, 1.0) * light2 * glow2 * min(air, 2.0) * 1.1;
      alpha = clamp(glow, 0.0, 1.0);
    }
  }

  // Rings, in front of the planet or where the planet is missed.
  if (ringT > 0.0 && (h.x <= 0.0 || ringT < h.x)) {
    let q = d * ringT;
    let rc = ringColour(length(q - centre) / r);
    if (rc.a > 0.0) {
      // The planet's shadow across the rings.
      let sh = hitSphere(sun, centre - q, r);
      let shade = select(1.0, 0.08, sh.x > 0.0) * eclipse(q, sun);
      let ringLit = rc.rgb * lightCol * (0.25 + 0.75 * abs(dot(ringN, sun))) * shade;
      colour = mix(colour, ringLit, rc.a);
      alpha = max(alpha, rc.a);
    }
  } else if (ringT > 0.0 && h.x > 0.0) {
    // Ring behind the planet is hidden.
  }

  if (alpha <= 0.0) { discard; }
  // Selection outline.
  if (b.sunColour.w > 0.5 && h.x > 0.0) {
    let edge = 1.0 - max(dot(normalize(d * h.x - centre), -d), 0.0);
    colour += vec3f(1.0, 0.8, 0.3) * smoothstep(0.85, 1.0, edge) * 0.25;
  }
  return vec4f(colour * alpha, alpha);
}
`;

export const TONE = /* wgsl */ `
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var<uniform> exposure: vec4f;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let c = textureLoad(hdr, vec2i(pos.xy), 0).rgb * exposure.x;
  // Filmic curve after Narkowicz (2016).
  let m = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return vec4f(pow(clamp(m, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}
`;

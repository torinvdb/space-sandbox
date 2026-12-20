// One full-screen shader draws the planet view: stars, the planet, the sea,
// clouds and the atmosphere. Distances are in planet radii.
//
// Atmosphere: Rayleigh and Mie scattering after Nishita et al. (1993), with an
// ozone layer that absorbs in the orange and red, as in Hillaire, "A Scalable and
// Production Ready Sky and Atmosphere Rendering Technique" (2020). Optical depth
// toward the sun uses the Chapman function approximation of Schuler, "An
// Approximation to the Chapman Grazing-Incidence Function for Atmospheric
// Scattering" (GPU Pro 3, 2012), so each view sample costs no inner loop.
// Light scattered more than once is approximated by an isotropic term that also
// reaches past the terminator, which gives the twilight wedge.
//
// Clouds: a layer with thickness. Cover comes from the baked rainfall and the
// planet's circulation belts: a wet band at the equator, clear subtropics, storm
// tracks in the middle latitudes. Cyclones spin up over warm sea.
//
// Sea: GGX specular for sun glitter (Walter et al. 2007) and Schlick Fresnel for
// the sky reflection. Written from the papers; see REFERENCES.md.

export const SHADER = /* wgsl */ `
struct Uniforms {
  eye: vec4f, right: vec4f, up: vec4f, fwd: vec4f, sun: vec4f,
  view: vec4f,       // tan of half field of view, aspect, time, exposure
  air: vec4f,        // density, cloud amount, relief shading, haze
  tint: vec4f,       // Rayleigh colour scale, has sea
  sunColour: vec4f,  // colour of the star, w: season from -1 to 1
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var colourMap: texture_cube<f32>;
@group(0) @binding(3) var shapeMap: texture_cube<f32>;

const PI = 3.14159265;
// Heights are for an Earth-sized world at true scale. The viewer can stretch the
// air upward (u.sun.w, 1 is true scale): seen from space the true layer is a
// hairline, so the default draws it several times taller and thins it so the
// haze over the disc stays within about 1.4 times Earth's optical depth.
const AIR_TOP0 = 0.0157;         // 100 km
const H_R0 = 0.001256;           // Rayleigh scale height, 8 km
const H_M0 = 0.000188;           // Mie scale height, 1.2 km
const BETA_R0 = vec3f(36.95, 86.0, 210.9);
const BETA_M0 = 25.5;            // Mie scattering; extinction is 1.11 times this
const BETA_O0 = vec3f(2.07, 5.99, 0.27);   // half the ozone of Hillaire (2020): the full amount turns the limb violet in this simpler model
const OZONE_C0 = 0.003924;       // ozone layer centre, 25 km
const OZONE_W0 = 0.002354;       // half width, 15 km
var<private> AIR_TOP: f32;
var<private> H_R: f32;
var<private> H_M: f32;
var<private> X_R: f32;
var<private> X_M: f32;
var<private> BETA_R: vec3f;
var<private> BETA_M: f32;
var<private> BETA_O: vec3f;
var<private> OZONE_C: f32;
var<private> OZONE_W: f32;

fn setAirScale(k: f32) {
  let thin = pow(k, -0.85);
  AIR_TOP = 1.0 + AIR_TOP0 * k;
  H_R = H_R0 * k; H_M = H_M0 * k;
  X_R = 1.0 / H_R; X_M = 1.0 / H_M;
  BETA_R = BETA_R0 * thin; BETA_M = BETA_M0 * thin; BETA_O = BETA_O0 * thin;
  OZONE_C = OZONE_C0 * k; OZONE_W = OZONE_W0 * k;
}
const CLOUD_LO = 1.0003;         // cloud base, 2 km
const CLOUD_HI = 1.0016;         // cloud tops, 10 km
const SUN = 20.0;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = p[i];
  return o;
}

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

// ---------------------------------------------------------------- atmosphere

// Column density along a ray, relative to a vertical column from the same
// height. X: planet radius over scale height, h: height over scale height.
fn chapman(X: f32, h: f32, cosZ: f32) -> f32 {
  let c = sqrt(X + h);
  if (cosZ >= 0.0) { return c / (c * cosZ + 1.0) * exp(-h); }
  let x0 = sqrt(1.0 - cosZ * cosZ) * (X + h);
  let c0 = sqrt(x0);
  return 2.0 * c0 * exp(X - x0) - c / (1.0 - c * cosZ) * exp(-h);
}

fn ozone(height: f32) -> f32 {
  return max(0.0, 1.0 - abs(height - OZONE_C) / OZONE_W);
}

fn extinction(depthR: f32, depthM: f32, depthO: f32) -> vec3f {
  return BETA_R * u.tint.rgb * depthR + vec3f(BETA_M * 1.11 * u.air.w * depthM) + BETA_O * depthO;
}

// Sunlight reaching a point in the air, before it scatters there.
fn sunTransmit(p: vec3f, sun: vec3f) -> vec3f {
  let r = length(p);
  let cosZ = dot(p / r, sun);
  // Below the horizon the ground blocks the sun.
  let ground = hitSphere(p, sun, 0.9995);
  if (ground.x > 0.0) { return vec3f(0.0); }
  let h = max(r - 1.0, 0.0);
  let dR = H_R * chapman(X_R, h / H_R, cosZ) * u.air.x;
  let dM = H_M * chapman(X_M, h / H_M, cosZ) * u.air.x;
  // The ozone layer is thin; its path length is about its thickness over the slant.
  let dO = OZONE_W * 1.6 / max(cosZ + 0.15, 0.05) * u.air.x;
  return exp(-extinction(dR, dM, dO));
}

// Light that has scattered more than once arrives from all around and also
// leaks a little way past the terminator.
fn multiScatter(p: vec3f, sun: vec3f) -> vec3f {
  let up = normalize(p);
  let lift = smoothstep(-0.25, 0.3, dot(up, sun));
  return vec3f(0.22, 0.36, 0.62) * u.tint.rgb * lift * 0.5;
}

// --------------------------------------------------------------------- clouds

// Cloud cover at a point on the unit sphere, 0 to 1.
fn cloudCover(dirIn: vec3f) -> f32 {
  let amount = u.air.y;
  if (amount <= 0.0) { return 0.0; }
  let t = u.view.z;
  let lat = dirIn.y;
  var p = dirIn;
  // Cyclones: tropical ones over warm sea, wider lows in the storm tracks.
  var storm = 0.0;
  for (var i = 0; i < 9; i++) {
    let fi = f32(i);
    let tropical = i < 4;
    let side = select(-1.0, 1.0, i % 2 == 0);
    let slat = side * select(0.55 + 0.25 * hash3(vec3f(fi, 1.0, 7.0)), 0.2 + 0.15 * hash3(vec3f(fi, 1.0, 7.0)), tropical);
    let drift = select(0.012, -0.008, tropical);
    let lon = hash3(vec3f(fi, 5.0, 2.0)) * 6.283 + t * drift;
    let cl = sqrt(1.0 - slat * slat);
    let centre = vec3f(cl * sin(lon), slat, cl * cos(lon));
    var alive = 1.0;
    if (tropical) {
      // Only over sea.
      alive = step(0.75, textureSampleLevel(colourMap, smp, centre, 0.0).a);
    }
    let d = acos(clamp(dot(p, centre), -1.0, 1.0));
    let size = select(0.16 + 0.1 * hash3(vec3f(fi, 9.0, 4.0)), 0.06 + 0.04 * hash3(vec3f(fi, 9.0, 4.0)), tropical) * alive;
    let pull = exp(-(d * d) / max(size * size, 1e-6));
    let turns = select(2.4, 4.5, tropical);
    p = rotateAbout(p, centre, side * turns * pull);
    // Tropical cyclones have a clear eye and a dense ring.
    let ring = select(pull * 0.5, pull * smoothstep(0.006, 0.02, d), tropical);
    storm = max(storm, ring * alive);
  }
  // Circulation belts. The wet band follows the season.
  let itcz = exp(-pow((lat - 0.08 * u.sunColour.w) / 0.09, 2.0));
  let subtropic = exp(-pow((abs(lat) - 0.42) / 0.1, 2.0));
  let stormTrack = exp(-pow((abs(lat) - 0.78) / 0.12, 2.0));
  // Convection along the wet band comes in clusters, not as one sheet.
  let clusters = smoothstep(0.45, 0.7, fbm(p * 7.0 + vec3f(t * 0.01)));
  let belts = itcz * 0.22 * clusters - subtropic * 0.2 + stormTrack * 0.12;
  let rain = textureSampleLevel(shapeMap, smp, dirIn, 0.0).w;
  // Long streets of cloud stretched by the wind along lines of latitude.
  let drift = vec3f(t * 0.004, 0.0, t * 0.003);
  let stretched = vec3f(p.x * 3.0, p.y * 9.0, p.z * 3.0);
  let base = fbm(p * 4.0 + drift);
  let streets = fbm(stretched * 2.0 + drift * 1.5);
  let fine = fbm(p * 16.0 - drift * 2.0);
  let field = base * 0.5 + streets * 0.22 + fine * 0.28 + storm * 0.35 + belts + (rain - 0.3) * 0.2;
  let edge = 0.68 - 0.24 * amount;
  return smoothstep(edge, edge + 0.12, field);
}

// ---------------------------------------------------------------------- tone

fn tonemap(c: vec3f) -> vec3f {
  let x = c * u.view.w * 0.26;
  let m = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return pow(clamp(m, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
}

fn ggx(nh: f32, rough: f32) -> f32 {
  let a2 = rough * rough * rough * rough;
  let d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  setAirScale(max(u.sun.w, 1.0));
  let eye = u.eye.xyz;
  let rd = normalize(u.fwd.xyz + in.uv.x * u.view.y * u.view.x * u.right.xyz + in.uv.y * u.view.x * u.up.xyz);
  let sun = u.sun.xyz;
  let sunCol = u.sunColour.rgb * SUN;
  let hasAir = u.air.x > 0.0;
  let skyTint = vec3f(0.30, 0.45, 0.85) * u.tint.rgb;

  // Stars, and the star's disc.
  var colour = vec3f(0.0);
  let cellp = floor(rd * 520.0);
  let star = hash3(cellp);
  if (star > 0.9985) { colour = vec3f(1.5 + 6.0 * hash3(cellp + 3.0)) * (0.3 + 0.7 * hash3(cellp + 9.0)) * 0.6; }
  let toSun = dot(rd, sun);
  colour += u.sunColour.rgb * (smoothstep(0.99996, 0.99999, toSun) * 400.0 + pow(max(toSun, 0.0), 900.0) * 8.0);

  let ground = hitSphere(eye, rd, 1.0);
  let hitGround = ground.x > 0.0;
  var pathEnd = 1e9;

  if (hitGround) {
    pathEnd = ground.x;
    let p = eye + rd * ground.x;
    // Close up, one map cell covers many pixels. Bend the lookup with fine noise
    // so borders between cells read as natural edges, not squares.
    let cells = u.eye.w;
    let bend = vec3f(fbm(p * cells * 0.8), fbm(p * cells * 0.8 + 31.7), fbm(p * cells * 0.8 + 67.3)) - 0.47;
    let q = normalize(p + bend * (2.2 / cells));
    var base = textureSampleLevel(colourMap, smp, q, 0.0);
    let shp = textureSampleLevel(shapeMap, smp, q, 0.0);
    // Land detail finer than the map: patches of lighter and darker ground at
    // three sizes, a little hue drift, and bare rock showing on steep slopes.
    if (base.a < 0.75) {
      let k1 = fbm(p * cells * 1.7);
      let k2 = fbm(p * cells * 6.0 + 11.0);
      let k3 = vnoise(p * cells * 24.0);
      let shade = 0.8 + 0.3 * k1 + 0.16 * k2 + 0.03 * k3;
      let drift = vec3f(1.0 + 0.08 * (k2 - 0.5), 1.0, 1.0 - 0.1 * (k1 - 0.5));
      var land = base.rgb * shade * drift;
      let steep = smoothstep(0.03, 0.12, length(shp.xyz) + (k2 - 0.5) * 0.04);
      land = mix(land, vec3f(0.42, 0.39, 0.36) * (0.8 + 0.4 * k3), steep * 0.6 * (1.0 - step(0.4, base.a)));
      // Map colours are picked to read well on a flat sheet. Real land reflects
      // less light, which lets the blue of the air show over it as it does on Earth.
      base = vec4f(land * mix(0.6, 0.9, step(0.4, base.a)), base.a);
    }
    let n = normalize(p - shp.xyz * u.air.z);
    let up = normalize(p);
    let light = select(vec3f(1.0), sunTransmit(p * 1.0002, sun), hasAir);
    let facing = max(dot(n, sun), 0.0);
    // Shadow of the clouds above, found where the ray to the sun crosses the layer.
    let shade = 1.0 - 0.75 * cloudCover(normalize(p + sun * 0.0012 / max(dot(up, sun), 0.15)));
    var surface = base.rgb * (facing * light * shade * sunCol / PI);
    // Light from the sky keeps shadows from going black, and fades through twilight.
    if (hasAir) {
      surface += base.rgb * skyTint * sunCol / PI * 0.18 * smoothstep(-0.2, 0.35, dot(up, sun)) * min(u.air.x, 1.5);
    }
    // Sea: sun glitter from a rough surface, and the sky reflected toward the limb.
    let gloss = base.a;
    if (gloss > 0.35) {
      let water = step(0.75, gloss);
      let hv = normalize(sun - rd);
      let rough = mix(0.4, 0.22, water);
      let nv = max(dot(up, -rd), 0.02);
      let fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
      let spec = ggx(max(dot(up, hv), 0.0), rough) * mix(0.02, fres, 0.6) / (4.0 * nv) * facing;
      surface += light * shade * sunCol * spec * mix(0.3, 1.0, water);
      if (hasAir) { surface = mix(surface, skyTint * sunCol / PI * 0.25 * smoothstep(-0.1, 0.3, dot(up, sun)), fres * water * 0.5); }
    }
    // Molten rock glows through a dark crust, brightest in the cracks.
    if (gloss > 0.15 && gloss < 0.35) {
      // Cracks where the crust parts, as ridges of noise at two sizes; lakes of open melt glow evenly.
      let crack = 1.0 - abs(fbm(p * 26.0) * 2.0 - 1.0);
      let fine = 1.0 - abs(fbm(p * 95.0 + vec3f(5.0)) * 2.0 - 1.0);
      let open = smoothstep(0.62, 0.72, fbm(p * 9.0 + vec3f(u.view.z * 0.01)));
      let heat = pow(crack, 10.0) * 0.8 + pow(fine, 14.0) * 0.35 + open * 0.5;
      surface += vec3f(3.0, 0.8, 0.12) * heat;
    }
    colour = surface;
  }

  // Clouds: a layer between base and top, shaded as a thick slab.
  if (hasAir && u.air.y > 0.0) {
    let top = hitSphere(eye, rd, CLOUD_HI);
    let r = length(eye);
    var tc = top.x;
    if (r < CLOUD_HI) { tc = select(top.y, 0.0, r > CLOUD_LO); }
    if (tc >= 0.0 && top.y > 0.0 && (!hitGround || tc < ground.x)) {
      let pc = eye + rd * max(tc, 0.0);
      let up = normalize(pc);
      // Sample the layer a little deeper along the ray, so tall clouds show parallax at the limb.
      let deep = normalize(pc + rd * (CLOUD_HI - CLOUD_LO) * 0.6);
      let cover = max(cloudCover(up), cloudCover(deep) * 0.85);
      if (cover > 0.001) {
        let thickness = cover * cover;
        // Bumps: the gradient of cover tilts the cloud top toward or away from the sun.
        let e = 0.004;
        let east = normalize(cross(vec3f(0.0, 1.0, 0.0), up) + vec3f(1e-5));
        let north = cross(up, east);
        let gx = cloudCover(normalize(up + east * e)) - cover;
        let gy = cloudCover(normalize(up + north * e)) - cover;
        let nrm = normalize(up - (east * gx + north * gy) * 3.0);
        let lit = sunTransmit(up * CLOUD_HI, sun);
        let mu = dot(nrm, sun);
        // Diffuse with a soft wrap, deep cloud darker where the sun grazes it,
        // and a bright edge when the sun is behind (forward scattering).
        let diffuse = clamp(mu * 0.75 + 0.25, 0.0, 1.0) * (1.0 - 0.35 * thickness * (1.0 - clamp(dot(up, sun) * 2.0, 0.0, 1.0)));
        let forward = pow(max(dot(rd, sun), 0.0), 8.0) * (1.0 - thickness) * 0.8;
        let ambient = skyTint * 0.35 * smoothstep(-0.2, 0.3, dot(up, sun));
        let cloud = vec3f(0.96, 0.97, 1.0) * (lit * (diffuse + forward) + ambient) * sunCol / PI * 1.15;
        colour = mix(colour, cloud, clamp(cover * 1.1, 0.0, 0.97));
        if (!hitGround) { pathEnd = min(pathEnd, tc + 0.0005); }
      }
    }
  }

  // Lightning: brief flashes inside deep storm cloud, seen best on the night side.
  if (hasAir && u.air.y > 0.0 && (hitGround || length(eye) < CLOUD_HI)) {
    let pc = normalize(select(eye, eye + rd * ground.x, hitGround));
    let cell = floor(pc * 40.0);
    let tick = floor(u.view.z * 5.0 + hash3(cell) * 50.0);
    let strike = step(0.994, hash3(cell + vec3f(tick)));
    if (strike > 0.0) {
      let stormy = smoothstep(0.8, 0.95, cloudCover(pc));
      let dark = smoothstep(0.1, -0.15, dot(pc, sun));
      // A soft glow lighting the cloud from inside, not a point.
      let d = length(fract(pc * 40.0) - 0.5);
      let local = exp(-d * d * 18.0);
      colour += vec3f(0.7, 0.78, 1.0) * stormy * dark * local * 1.6;
    }
  }

  // The air between the eye and whatever the ray reached.
  if (hasAir) {
    let shell = hitSphere(eye, rd, AIR_TOP);
    if (shell.y > 0.0) {
      let t0 = max(shell.x, 0.0);
      let t1 = min(shell.y, pathEnd);
      if (t1 > t0) {
        // The air is densest where the ray passes closest to the planet. Split the
        // ray there and crowd the steps of both halves toward that point.
        let tc = clamp(-dot(eye, rd), t0, t1);
        const HALF = 16;
        var depthR = 0.0; var depthM = 0.0; var depthO = 0.0;
        var sumR = vec3f(0.0); var sumM = vec3f(0.0); var sumMS = vec3f(0.0);
        var prev = t0;
        for (var i = 0; i < 2 * HALF; i++) {
          var tNext: f32;
          if (i < HALF) {
            let f = 1.0 - (f32(i) + 1.0) / f32(HALF);
            tNext = tc - (tc - t0) * f * f;
          } else {
            let f = (f32(i - HALF) + 1.0) / f32(HALF);
            tNext = tc + (t1 - tc) * f * f;
          }
          let dt = tNext - prev;
          if (dt <= 0.0) { continue; }
          let p = eye + rd * (prev + dt * 0.5);
          prev = tNext;
          let h = max(length(p) - 1.0, 0.0);
          let dR = exp(-h / H_R) * u.air.x * dt;
          let dM = exp(-h / H_M) * u.air.x * dt;
          let dO = ozone(h) * u.air.x * dt;
          depthR += dR; depthM += dM; depthO += dO;
          let through = exp(-extinction(depthR, depthM, depthO));
          let lit = sunTransmit(p, sun) * through;
          sumR += lit * dR; sumM += lit * dM;
          sumMS += multiScatter(p, sun) * through * (BETA_R * u.tint.rgb * dR + vec3f(BETA_M * u.air.w * dM));
        }
        let mu = toSun;
        let phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
        let g = 0.8;
        let phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
        let through = exp(-extinction(depthR, depthM, depthO));
        let glow = (sumR * BETA_R * u.tint.rgb * phaseR + sumM * BETA_M * u.air.w * phaseM + sumMS / (4.0 * PI)) * sunCol;
        colour = colour * through + glow;
      }
    }
  }
  return vec4f(tonemap(colour), 1.0);
}
`;

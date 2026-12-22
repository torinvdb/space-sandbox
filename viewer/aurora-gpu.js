// Aurora for the planet view and the ground view: curtains of light on a ring
// round each magnetic pole, brightest on the night side. Positions are in planet
// radii from the centre. Ring latitude and strength come from sim/magnetic.js.
export const AURORA_WGSL = /* wgsl */ `
struct Aurora {
  low: vec3f, high: vec3f,  // colours near the bottom and higher up
  pole: vec3f, ring: f32,   // magnetic pole, latitude of the ring in radians
  power: f32, stretch: f32, time: f32,
};
fn auroraAlong(noise: texture_3d<f32>, tile3: sampler, a: Aurora, eye: vec3f, rd: vec3f, sun: vec3f, tEnd: f32, jitter: f32, fine: f32) -> vec3f {
  if (a.power <= 0.0) { return vec3f(0.0); }
  // 100 to 290 km up on Earth.
  let lo = 0.0157 * a.stretch; let hi = 0.045 * a.stretch;
  let b = dot(eye, rd); let r0 = length(eye); let up0 = r0 - 1.0;
  // Written so that it stays exact for an eye a few metres above the ground.
  let c = (up0 - hi) * (2.0 + up0 + hi);
  let disc = b * b - c;
  if (disc < 0.0) { return vec3f(0.0); }
  let out = -b + sqrt(disc);
  if (out <= 0.0) { return vec3f(0.0); }
  var t0 = max(-b - sqrt(disc), 0.0);
  // From below, start where the ray reaches the bottom edge.
  if (up0 < lo) { t0 = -b + sqrt(b * b - (up0 - lo) * (2.0 + up0 + lo)); }
  let t1 = min(select(out, tEnd, tEnd > 0.0), t0 + 1.2);
  if (t1 <= t0) { return vec3f(0.0); }
  const N = 40;
  let seg = (t1 - t0) / f32(N);
  var sum = vec3f(0.0);
  for (var i = 0; i < N; i++) {
    let t = t0 + (f32(i) + jitter) * seg;
    let p = eye + rd * t;
    let r = length(p); let up = p / r;
    let h = (r - 1.0 - lo) / (hi - lo);
    if (h < 0.0 || h > 1.0) { continue; }
    let m = dot(up, a.pole);
    // The ring sags toward the equator at midnight.
    let night = -dot(normalize(up - a.pole * m), sun);
    let off = asin(clamp(abs(m), 0.0, 1.0)) - (a.ring - 0.045 * night);
    if (abs(off) > 0.16) { continue; }
    let fold = textureSampleLevel(noise, tile3, up * 2.1 + vec3f(a.time * 0.001, 0.0, a.time * 0.0006), 0.0);
    let curl = textureSampleLevel(noise, tile3, up * 9.0 + vec3f(0.0, a.time * 0.0025, a.time * 0.0011), 0.0);
    let ray = textureSampleLevel(noise, tile3, up * mix(11.0, 61.0, fine) + vec3f(0.0, a.time * 0.0022, 0.0), 0.0);
    // Thin sheets that follow the ring and wander across it.
    var sheets = 0.0;
    for (var q = 0; q < 3; q++) {
      let at = (fold[q] - 0.5) * 0.14 + (curl[q] - 0.5) * 0.02 + (f32(q) - 1.0) * 0.028;
      let wide = mix(0.0065, 0.0026, fine) + 0.005 * fold.a * (1.0 - 0.6 * fine);
      sheets += exp(-pow((off - at) / wide, 2.0));
    }
    let rays = 0.35 + 1.3 * smoothstep(0.35, 0.8, ray.g);
    let dark = smoothstep(0.12, -0.1, dot(up, sun)) * (0.35 + 0.65 * smoothstep(-0.6, 0.7, night));
    let low = exp(-h * 5.0) * smoothstep(0.0, 0.05, h);
    let high = 0.4 * smoothstep(0.15, 0.5, h) * exp(-h * 2.2);
    sum += (a.low * low + a.high * high) * (sheets * rays * dark * seg);
  }
  return sum * a.power * 60.0 / a.stretch;
}
`;

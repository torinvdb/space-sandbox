// Shaders for comets, belts and black holes in the star system view.
// Sources for the techniques are in REFERENCES.md.
import { COMMON, STARS } from './system-shaders.js';

// Colour of a black body with its brightest channel at 1. Same fit as starColour in system.js.
const BLACKBODY = /* wgsl */ `
fn blackbody(kelvin: f32) -> vec3f {
  let t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
  var c: vec3f;
  if (t <= 66.0) {
    c = vec3f(255.0, 99.47 * log(t) - 161.12, select(138.52 * log(max(t - 10.0, 1.0)) - 305.04, 0.0, t <= 19.0));
  } else {
    c = vec3f(329.7 * pow(t - 60.0, -0.1332), 288.12 * pow(t - 60.0, -0.0755), 255.0);
  }
  c = clamp(c, vec3f(0.0), vec3f(255.0)) / 255.0;
  c = c * c; // to linear light, near enough
  return c / max(max(c.r, c.g), c.b);
}
`;

/** Dust grains as soft sprites. Eight floats each: position, radius, colour, strength. */
export const DUST = COMMON + /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) colour: vec3f };

@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) at: vec4f, @location(1) colour: vec4f) -> VOut {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[i];
  var o: VOut;
  o.uv = c;
  o.colour = colour.rgb * colour.a;
  // A grain cloud the camera is inside of would fill the screen, so it fades out.
  o.colour *= smoothstep(0.6, 2.5, length(at.xyz) / at.w);
  o.pos = project(at.xyz + (cam.right.xyz * c.x + cam.up.xyz * c.y) * at.w);
  return o;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  let soft = (1.0 - r2) * (1.0 - r2);
  return vec4f(in.colour * soft, 0.0);
}
`;

/** The gas tail and the round coma. */
export const GAS = COMMON + /* wgsl */ `
struct Comet {
  head: vec4f,   // nucleus relative to the camera, radius of the coma
  tail: vec4f,   // tail direction, length
  light: vec4f,  // gas brightness, coma brightness, dust share, seed
};
@group(1) @binding(0) var<uniform> comet: Comet;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) kind: f32, @location(2) world: vec3f };

fn tailWidth(along: f32) -> f32 { return comet.head.w * 0.7 + comet.tail.w * 0.11 * along; }

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[i % 6u];
  var o: VOut;
  let head = comet.head.xyz;
  if (i < 6u) {
    // The whole screen: the pixel shader finds the tail, which may start behind the camera.
    o.pos = vec4f(c, 0.5, 1.0);
    o.world = rayDir(c);
    o.kind = 0.0;
  } else {
    o.pos = project(head + (cam.right.xyz * c.x + cam.up.xyz * c.y) * comet.head.w * 4.0);
    o.uv = c * 4.0;
    o.kind = 1.0;
  }
  return o;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let seed = comet.light.w;
  if (in.kind < 0.5) {
    // Where the line of sight passes closest to the tail's axis: how far along, and how far to the side.
    let d = normalize(in.world); let axis = comet.tail.xyz; let head = comet.head.xyz;
    let lean = dot(d, axis);
    let square = max(1.0 - lean * lean, 1e-4);
    let along = (dot(head, d) * lean - dot(head, axis)) / square;
    let s = along / comet.tail.w;
    if (s <= 0.0 || s >= 1.0) { discard; }
    if (dot(head + axis * along, d) <= 0.0) { discard; }
    let across3 = normalize(cross(axis, d));
    let x = dot(head, across3) / tailWidth(s);
    if (abs(x) >= 1.0) { discard; }
    // Rays of ionised gas fan out from the head and stream away with the stellar wind.
    let fan = x * 5.0;
    let flow = cam.view.z * 0.05;
    let rays = 0.35 + 0.9 * smoothstep(0.3, 0.8, vnoise(vec3f(fan * 2.6 + seed, s * 1.2 - flow, seed)))
             + 0.7 * smoothstep(0.45, 0.85, vnoise(vec3f(fan * 7.0 + 0.6 * vnoise(vec3f(s * 6.0 - flow * 4.0, seed, 1.0)), s * 3.0 - flow * 2.0, seed + 5.0)));
    let kinks = 0.75 + 0.5 * vnoise(vec3f(s * 9.0 - flow * 5.0, x * 1.5, seed + 9.0));
    let across = exp(-x * x * 5.0) * (1.0 - x * x);
    // Seen end on, the line of sight runs through more gas.
    let fade = pow(1.0 - s, 1.7) * (0.35 + 0.65 * exp(-s * 6.0)) * min(1.0 / sqrt(square), 4.0);
    // Carbon monoxide ions glow blue, near 420 nm.
    return vec4f(vec3f(0.22, 0.45, 1.0) * rays * kinks * across * fade * comet.light.x, 0.0);
  }
  // Gas leaving at a steady speed thins with distance squared, so the column seen
  // through it falls off as one over the distance from the nucleus (Haser 1957).
  let r = length(in.uv);
  let column = (1.0 / (r + 0.035) - 0.24) * pow(smoothstep(4.0, 0.2, r), 1.5);
  // Diatomic carbon glows green. Close in, the light is sunlight off dust.
  let green = mix(vec3f(0.42, 1.0, 0.62), vec3f(1.0, 0.94, 0.82), clamp(comet.light.z * exp(-r * 2.2) * 1.3, 0.0, 0.95));
  return vec4f(green * max(column, 0.0) * comet.light.y, 0.0);
}
`;

/** Belt bodies. Each vertex shader run solves that body's orbit (as keplerState does), so nothing is uploaded per frame. */
export const BELT = COMMON + /* wgsl */ `
struct Belt { mu: f32, time: f32, pixel: f32, strength: f32 };
@group(1) @binding(0) var<uniform> belt: Belt;
@group(1) @binding(1) var<storage, read> rocks: array<vec4f>;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) colour: vec3f, @location(2) @interpolate(flat) sun: vec3f, @location(3) @interpolate(flat) size: f32 };

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> VOut {
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[i];
  let e0 = rocks[k * 2u]; let e1 = rocks[k * 2u + 1u];
  let a = e0.x; let e = e0.y; let inc = e0.z; let node = e0.w; let peri = e1.x;
  let turn = 6.2831853;
  let M = fract((e1.y + sqrt(belt.mu / (a * a * a)) * belt.time) / turn) * turn;
  var E = M + e * sin(M);
  for (var n = 0; n < 3; n++) { E -= (E - e * sin(E) - M) / (1.0 - e * cos(E)); }
  let px = a * (cos(E) - e); let py = a * sqrt(1.0 - e * e) * sin(E);
  let cw = cos(peri); let sw = sin(peri); let cn = cos(node); let sn = sin(node); let ci = cos(inc); let si = sin(inc);
  let u = px * cw - py * sw; let v = px * sw + py * cw;
  let at = vec3f(u * cn - v * sn * ci, v * si, -(u * sn + v * cn * ci));
  let p = cam.centre.xyz + at;
  let dist = length(p);
  let real = e1.z / 149597871.0;
  let r = max(real, belt.pixel * dist);
  var o: VOut;
  o.uv = c;
  o.pos = project(p + (cam.right.xyz * c.x + cam.up.xyz * c.y) * r);
  let sun = -normalize(at);
  // Seen with the star behind you a rock is fully lit; against the star only its edge is.
  let phase = pow(0.5 - 0.5 * dot(normalize(p), -sun), 1.5);
  // Stony bodies are brown-grey, carbon-rich ones dark and slightly blue.
  let tint = mix(vec3f(0.85, 0.72, 0.58), vec3f(0.5, 0.55, 0.62), e1.w);
  let bigger = clamp(sqrt(e1.z) * 0.22, 0.35, 2.2);
  o.size = select(0.0, 1.0, real > belt.pixel * dist * 1.5);
  o.colour = tint * cam.starColour.rgb * belt.strength * mix(phase * bigger, 1.0, o.size);
  o.sun = vec3f(dot(sun, cam.right.xyz), dot(sun, cam.up.xyz), -dot(sun, cam.fwd.xyz));
  return o;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let r2 = dot(in.uv, in.uv);
  if (r2 > 1.0) { discard; }
  if (in.size > 0.5) {
    let n = vec3f(in.uv, sqrt(1.0 - r2));
    let bump = 0.6 + 0.8 * fbm(n * 5.0 + in.colour * 90.0);
    return vec4f(in.colour * bump * max(dot(n, in.sun), 0.0) * 2.0, 1.0);
  }
  return vec4f(in.colour * (1.0 - r2), 0.0);
}
`;

/**
 * A black hole that does not spin. Every pixel's ray is followed through curved
 * space with u'' + u = 3/2 u^2 (see sim/blackhole.js), in units of the horizon
 * radius, and picks up the gas disc wherever it crosses the disc's plane.
 */
export const HOLE = COMMON + STARS + BLACKBODY + /* wgsl */ `
struct Hole {
  centre: vec4f, // relative to the camera in horizon radii, w: 1 when it has a disc
  axis: vec4f,   // disc axis, w: outer edge in horizon radii
  look: vec4f,   // peak temperature shown, disc brightness, time, 0
};
@group(1) @binding(0) var<uniform> hole: Hole;

struct VOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.ndc = p[i];
  return o;
}

// How far a nearly straight ray turns between two points along it, x measured from
// the closest point: the integral of 3/2 b^3 / r^5. From end to end it is 2/b.
fn turnTo(b: f32, x: f32) -> f32 {
  let r = sqrt(b * b + x * x);
  return x * b / (2.0 * r * r * r) + x / (b * r);
}

fn bend(d: vec3f, toward: vec3f, angle: f32) -> vec3f { return normalize(d * cos(angle) + toward * sin(angle)); }

// Streaks in the gas, wound up by the disc turning faster near the middle. Two copies
// half a cycle apart fade in and out, so the winding never grows without limit.
fn gas(p: vec3f, r: f32) -> f32 {
  let n = hole.axis.xyz;
  let e1 = normalize(cross(n, vec3f(0.31, 0.2, 0.93)));
  let e2 = cross(n, e1);
  let speed = 7.0 * pow(r / 3.0, -1.5);
  var sum = 0.0;
  for (var k = 0; k < 2; k++) {
    let phase = fract(hole.look.z * 0.06 + f32(k) * 0.5);
    let turn = -speed * (phase - 0.5) * 2.2;
    let q = p * cos(turn) + cross(n, p) * sin(turn);
    let ang = vec2f(dot(q, e1), dot(q, e2)) / r;
    let w = 1.0 - abs(phase * 2.0 - 1.0);
    let s = vec3f(ang * 1.6, r * 1.9 + f32(k) * 31.0);
    sum += w * (0.62 * fbm(vec3f(ang * 2.4, r * 2.6) + f32(k) * 17.0) + 0.38 * fbm(s * vec3f(2.0, 2.0, 4.5)));
  }
  return sum;
}

// Light from the disc where a ray crosses it at p. hz is the light's angular momentum about the disc axis.
fn disc(p: vec3f, hz: f32) -> vec4f {
  let r = length(p);
  if (r <= 3.0 || r >= hole.axis.w) { return vec4f(0.0); }
  let shift = sqrt(1.0 - 1.5 / r) / (1.0 - sqrt(0.5 / (r * r * r)) * hz);
  let heat = pow(3.0 / r, 0.75) * pow(1.0 - sqrt(3.0 / r), 0.25) / 0.488;
  let t = heat * shift;
  let streaks = smoothstep(0.22, 0.75, gas(p, r));
  let edge = smoothstep(hole.axis.w, hole.axis.w * 0.55, r) * smoothstep(3.0, 3.25, r);
  // The shift raises or lowers the temperature seen, and brightness goes as its fourth power.
  let glow = blackbody(hole.look.x * t) * pow(t, 4.0) * hole.look.y;
  return vec4f(glow * (0.25 + 1.5 * streaks) * edge, edge * (0.35 + 0.6 * streaks));
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let rd = rayDir(in.ndc);
  let start = -hole.centre.xyz;
  let along = dot(start, rd);
  let foot = start - rd * along;
  let b = max(length(foot), 1e-4);
  let toward = -foot / b;
  if (b > 30.0) {
    // Far out the turn is small and has a closed form.
    return vec4f(skyColour(bend(rd, toward, 1.0 / b - turnTo(b, along))), 1.0);
  }
  var p = start;
  var v = rd;
  let ball = 40.0;
  if (length(start) > ball) {
    if (along > 0.0) { return vec4f(skyColour(bend(rd, toward, 1.0 / b - turnTo(b, along))), 1.0); }
    // Jump to a sphere around the hole, turning the ray by what it met on the way.
    let x = -sqrt(ball * ball - b * b);
    p = foot + rd * x;
    v = bend(rd, toward, turnTo(b, x) - turnTo(b, along));
  }
  let h = cross(p, v);
  let h2 = dot(h, h);
  let n = hole.axis.xyz;
  var light = vec3f(0.0);
  var clear = 1.0;
  var r = length(p);
  var fell = false;
  for (var i = 0; i < 420; i++) {
    // Short steps near the hole and near the disc plane.
    let dt = clamp(0.055 * r, 0.02, 2.0);
    let r2 = r * r;
    v += p * (-0.75 * h2 / (r2 * r2 * r)) * dt;
    let next = p + v * dt;
    let rn = length(next);
    if (hole.centre.w > 0.5) {
      let s0 = dot(p, n); let s1 = dot(next, n);
      if (s0 * s1 < 0.0) {
        let at = mix(p, next, s0 / (s0 - s1));
        let c = disc(at, -dot(h, n));
        light += clear * c.rgb;
        clear *= 1.0 - c.a;
      }
    }
    let rn2 = rn * rn;
    v += next * (-0.75 * h2 / (rn2 * rn2 * rn)) * dt;
    p = next; r = rn;
    if (r < 1.0) { fell = true; break; }
    if (r > ball && dot(p, v) > 0.0) { break; }
    if (clear < 0.01) { break; }
  }
  if (!fell && clear > 0.01) {
    // The rest of the turn, from here to far away.
    let out = normalize(v); let x = dot(p, out); let low = p - out * x; let miss = max(length(low), 1e-3);
    light += clear * skyColour(bend(out, -low / miss, max(1.0 / miss - turnTo(miss, x), 0.0)));
  }
  return vec4f(light, 1.0);
}
`;

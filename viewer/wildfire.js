// A wildfire on the ground view: flames, embers and smoke.
//
// The simulation (sim/forest.js) says when the front reaches each square. sim/fire.js turns
// that into a smooth field, which the shaders read to burn grass and leaves, to light the
// ground, and to fill a volume of flame along the front. Smoke is a small fluid: a compute
// shader carries it with the wind and lifts it by its own heat (after Stam, "Stable fluids",
// 1999, and Fedkiw, Stam and Jensen, "Visual simulation of smoke", 2001), without the
// pressure step. See docs/roadmap.md.
import { frontField, nearFront } from './sim/fire.js';

const GRID = [96, 40, 96], MOST_NODES = 512, EMBERS = 1400;
/** How long grass and litter flame at one spot, and how long the picture shows it at high speeds of time, in seconds. */
const FLAMES_FOR = 16, SHOWN_FOR = 1.6;
const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };

/** Reads the fire field. Goes after the shared header of the ground shaders. */
export const FIRE_READ = /* wgsl */ `
// First a point for every node: hour of arrival, share that burns, speed, flame length.
// Then, four to an entry, the distance of each square from the flames.
@group(0) @binding(26) var<storage, read> fire: array<vec4f>;
fn fireNode(i: vec2i) -> vec4f { let n = i32(u.fire.w); let c = clamp(i, vec2i(0), vec2i(n - 1)); return fire[c.y * n + c.x]; }
fn fireField(xz: vec2f) -> vec4f {
  let f = vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * u.fire.w - 0.5;
  let i = vec2i(floor(f)); let w = fract(f);
  let a = fireNode(i); let b = fireNode(i + vec2i(1, 0)); let c = fireNode(i + vec2i(0, 1)); let d = fireNode(i + vec2i(1, 1));
  // Points nothing burns at have no hour of their own, so they take no part in the mean.
  let k = vec4f((1.0 - w.x) * (1.0 - w.y), w.x * (1.0 - w.y), (1.0 - w.x) * w.y, w.x * w.y);
  let h = k * step(vec4f(0.001), vec4f(a.y, b.y, c.y, d.y));
  let sum = max(h.x + h.y + h.z + h.w, 1e-5);
  let m = (a * h.x + b * h.y + c * h.z + d * h.w) / sum;
  return vec4f(m.x, a.y * k.x + b.y * k.y + c.y * k.z + d.y * k.w, max(m.z, 0.03), m.w);
}
fn fireSquare(i: vec2i) -> f32 { let n = i32(u.front.x); let c = clamp(i, vec2i(0), vec2i(n - 1)); let k = c.y * n + c.x; return fire[i32(u.fire.w * u.fire.w) + k / 4][k % 4]; }
fn fireFar(xz: vec2f) -> f32 {
  let f = vec2f(xz.x / u.region.x + 0.5, 0.5 - xz.y / u.region.x) * u.front.x - 0.5;
  let i = vec2i(floor(f)); let w = fract(f);
  return mix(mix(fireSquare(i), fireSquare(i + vec2i(1, 0)), w.x), mix(fireSquare(i + vec2i(0, 1)), fireSquare(i + vec2i(1, 1)), w.x), w.y);
}
// Seconds since the front passed, below zero before it. The edge wanders a few metres.
fn fireAge(f: vec4f, xz: vec2f) -> f32 { return (u.fire.x - f.x) * 3600.0 + ((fbm(xz * 0.21, 3) - 0.5) * 12.0 + (vnoise(xz * 0.055 + 9.0) - 0.5) * 14.0 + (vnoise(xz * 1.7) - 0.5) * 1.6) / f.z; }
fn burns(f: vec4f, xz: vec2f) -> bool { return f.y > 0.34 + 0.3 * (vnoise(xz * 0.13 + 40.0) - 0.5); }
// Light from the flames on something near them. A front is a line, so its light falls off with
// distance and not with its square.
fn fireLight(p: vec3f, n: vec3f) -> vec3f {
  if (u.fire.y < 0.5) { return vec3f(0.0); }
  let far = fireFar(p.xz);
  if (far > 220.0) { return vec3f(0.0); }
  let f = fireField(p.xz);
  var d = far + 1.0; var long = 2.0;
  if (f.y > 0.2) {
    let s = (u.fire.x - f.x) * 3600.0;
    d = max(far, max(-s, s - u.fire.z) * f.z); long = max(f.w, 0.6);
  }
  let t = u.eye.w;
  let flick = 0.75 + 0.5 * vnoise(vec2f(t * 5.0 + p.x * 0.05, p.z * 0.05)) * (0.6 + 0.4 * sin(t * 11.0 + p.x * 0.2));
  return vec3f(1.0, 0.4, 0.1) * (1.5 * long / (d + 1.5 * long + 0.5)) * (1.0 - smoothstep(90.0, 220.0, d)) * flick * (0.55 + 0.45 * n.y) * u.front.w * 1.6;
}
`;

/** Reads the smoke. Needs FIRE_READ's header, the noise volumes and the height map. */
export const SMOKE_READ = /* wgsl */ `
@group(0) @binding(28) var smokeTex: texture_3d<f32>;
@group(0) @binding(29) var clampSmp: sampler;
fn smokeAt(p: vec3f, ground: f32) -> vec2f {
  let q = vec3f((p.x - u.smoke.x) / u.smoke.z + 0.5, (p.y - ground) / u.smoke.w, (p.z - u.smoke.y) / u.smoke.z + 0.5);
  if (any(q < vec3f(0.0)) || any(q > vec3f(1.0))) { return vec2f(0.0); }
  let side = smoothstep(0.5, 0.42, max(abs(q.x - 0.5), abs(q.z - 0.5))) * smoothstep(1.0, 0.8, q.y);
  return textureSampleLevel(smokeTex, clampSmp, q, 0.0).rg * side;
}
`;

const HEAD = /* wgsl */ `
struct Step { box: vec4f, wind: vec4f, now: vec4f };
@group(0) @binding(0) var<uniform> s: Step;
@group(0) @binding(1) var clampSmp: sampler;
@group(0) @binding(2) var<storage, read> heat: array<f32>;
@group(0) @binding(3) var before: texture_3d<f32>;
@group(0) @binding(4) var after: texture_storage_3d<rgba16float, write>;
@group(0) @binding(5) var noise: texture_3d<f32>;
@group(0) @binding(6) var wrap: sampler;
const N = vec3f(${GRID.map((v) => v.toFixed(1)).join(', ')});
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(vec3f(id) >= N)) { return; }
  let q = (vec3f(id) + 0.5) / N;
  let size = vec3f(s.box.x, s.box.y, s.box.x);
  let p = q * size;
  let here = textureSampleLevel(before, clampSmp, q, 0.0).rg;
  // Wind grows with height as the seventh root, the usual rule over open ground.
  let blow = s.wind.xy * pow(max(p.y, 4.0) / 10.0, 0.143);
  let drift = vec3f(s.wind.x, 0.0, s.wind.y) * s.now.y * 0.8;
  let a = textureSampleLevel(noise, wrap, (p - drift) / 420.0, 0.0).gba - 0.45;
  let b = textureSampleLevel(noise, wrap, (p - drift * 1.2) / 150.0 + 0.37, 0.0).gba - 0.45;
  let stir = (a * 1.4 + b) * (1.2 + 0.35 * length(s.wind.xy) + 5.0 * sqrt(here.g));
  let v = vec3f(blow.x, 0.0, blow.y) + vec3f(stir.x, stir.y * 0.7, stir.z) + vec3f(0.0, 15.0 * sqrt(here.g), 0.0);
  let back = q - v * s.now.x / size;
  var c = vec2f(0.0);
  if (all(back.xz > vec2f(0.0)) && all(back.xz < vec2f(1.0)) && back.y < 1.0) { c = textureSampleLevel(before, clampSmp, back, 0.0).rg; }
  // Clean air mixes in: hot smoke cools within a minute, and thins far more slowly.
  c *= exp(-s.now.x * vec2f(0.006, 0.03));
  if (id.y < 2u) {
    let h = heat[id.z * u32(N.x) + id.x] * s.now.x * select(1.0, 0.45, id.y == 1u);
    c = min(c + vec2f(h * 0.05, h * 0.2), vec2f(4.0, 3.0));
  }
  textureStore(after, id, vec4f(c, 0.0, 0.0));
}
`;

/** Everything the ground view needs to draw fires on one patch. */
export async function createWildfire(device, { sampler, noise }) {
  const module = device.createShaderModule({ code: HEAD, label: 'smoke' });
  const layout = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: {} }, { binding: 1, visibility: GPUShaderStage.COMPUTE, sampler: {} }, { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    { binding: 3, visibility: GPUShaderStage.COMPUTE, texture: { viewDimension: '3d' } }, { binding: 4, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '3d' } },
    { binding: 5, visibility: GPUShaderStage.COMPUTE, texture: { viewDimension: '3d' } }, { binding: 6, visibility: GPUShaderStage.COMPUTE, sampler: {} },
  ] });
  const pipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: 'main' } });
  const clamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const grids = [0, 1].map(() => device.createTexture({ size: GRID, dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_DST }));
  // The picture reads one grid. The newest smoke is copied there by ending every update on it.
  const heat = new Float32Array(GRID[0] * GRID[2]);
  const heatBuffer = device.createBuffer({ size: heat.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const stepBuffer = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const binds = [0, 1].map((k) => device.createBindGroup({ layout, entries: [
    { binding: 0, resource: { buffer: stepBuffer } }, { binding: 1, resource: clamp }, { binding: 2, resource: { buffer: heatBuffer } },
    { binding: 3, resource: grids[k].createView({ dimension: '3d' }) }, { binding: 4, resource: grids[1 - k].createView({ dimension: '3d' }) }, { binding: 5, resource: noise }, { binding: 6, resource: sampler },
  ] }));
  const emberBuffer = device.createBuffer({ size: EMBERS * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const none = device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE });

  const fire = { buffer: none, view: grids[0].createView({ dimension: '3d' }), clamp, embers: 0, emberBuffer, active: false, smoky: false, uniforms: new Float32Array(16), fronts: [] };
  let region = null, now = null, distance = null, nodes = 0, side = 0, box = null, burning = [], clearFor = 0, owed = 0, warmed = false, onBuffer = null;

  /** Points the fire at a patch. changed is called when the buffer the shaders read is replaced. */
  fire.attach = (patch, changed) => { region = patch; onBuffer = changed; now = null; fire.active = fire.smoky = false; fire.fronts = []; warmed = false; fire.uniforms.fill(0); };

  function begin(f) {
    side = Math.floor(region.size / 16); nodes = Math.min(MOST_NODES, side * 4);
    const at = (c) => [(((c % side) + 0.5) / side - 0.5) * region.size, (0.5 - (Math.floor(c / side) + 0.5) / side) * region.size];
    const field = frontField({ when: f.when, side, sizeM: region.size, nodes, fuel: (c) => { const [x, z] = at(c), wood = f.open ? 1 - f.open(x, z) : 0; return 0.35 + 0.75 * wood; } });
    distance = new Float32Array(Math.ceil((side * side) / 4) * 4);
    if (fire.buffer !== none) fire.buffer.destroy();
    fire.buffer = device.createBuffer({ size: field.byteLength + distance.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(fire.buffer, 0, field);
    fire.fieldBytes = field.byteLength; fire.field = field;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, low = 1e9, high = -1e9;
    f.when.forEach((t, c) => { if (!Number.isFinite(t)) return; const [x, z] = at(c), y = region.heightAt(x, z); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); low = Math.min(low, y); high = Math.max(high, y); });
    const wide = Math.max(900, Math.min(2600, Math.max(maxX - minX, maxZ - minZ) + 700));
    box = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, wide, tall: (wide * GRID[1]) / GRID[0], low, high };
    now = { key: f.began, when: f.when }; clearFor = 0; warmed = false; owed = 0;
    onBuffer();
  }

  /**
   * Brings the fire up to the clock. f: what the simulation reports, or null when nothing burns.
   * hours: since it began. pace: days a second. wind: { dir, speed }. wait: real seconds since the last call.
   */
  fire.update = (encoder, { f, hours, pace, wind, wait, time, eye, still }) => {
    if (f && now?.key !== f.began) begin(f);
    if (!now) return;
    const lasts = Math.max(FLAMES_FOR, SHOWN_FOR * pace * 86400) / 3600;
    ({ burning } = nearFront({ when: now.when, side, sizeM: region.size, hours, lasts, out: distance.subarray(0, side * side) }));
    device.queue.writeBuffer(fire.buffer, fire.fieldBytes, distance);
    fire.active = true; fire.burning = burning.length;
    fire.fronts = burning.map((c) => [(((c % side) + 0.5) / side - 0.5) * region.size, (0.5 - (Math.floor(c / side) + 0.5) / side) * region.size]);
    clearFor = burning.length ? 0 : clearFor + wait;
    fire.smoky = clearFor < 240;
    const lean = Math.min(1.6, wind.speed * 0.13);
    fire.uniforms.set([hours, 1, lasts * 3600, nodes, side, wind.dir[0] * lean, wind.dir[1] * lean, burning.length ? 1 : 0, box.x, box.z, box.wide, box.tall, box.low, box.high, fire.smoky ? 1 : 0, 0]);
    if (fire.smoky) blow(encoder, wind, wait, time, still);
    spread(eye, wind, time, hours, lasts);
  };

  function blow(encoder, wind, wait, time, still) {
    const cell = box.wide / GRID[0];
    heat.fill(0);
    for (const [x, z] of fire.fronts) {
      const i = Math.floor((x - box.x) / cell + GRID[0] / 2), j = Math.floor((z - box.z) / cell + GRID[2] / 2);
      if (i >= 0 && j >= 0 && i < GRID[0] && j < GRID[2]) heat[j * GRID[0] + i] += (16 / cell) ** 2;
    }
    device.queue.writeBuffer(heatBuffer, 0, heat);
    owed += wait;
    // A picture of a fire already burning needs the smoke it has given off so far.
    const first = still && !warmed; warmed = true;
    const dt = first ? 1.6 : Math.min(0.5, owed), steps = first ? 90 : owed >= 0.08 ? 2 : 0;
    if (!steps) return;
    owed = 0;
    device.queue.writeBuffer(stepBuffer, 0, new Float32Array([box.wide, box.tall, 0, 0, wind.dir[0] * wind.speed, wind.dir[1] * wind.speed, 0, 0, dt / (first ? 1 : 2), time, 0, 0]));
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    for (let k = 0; k < steps; k++) { pass.setBindGroup(0, binds[k % 2]); pass.dispatchWorkgroups(GRID[0] / 4, GRID[1] / 4, GRID[2] / 4); }
    pass.end();
  }

  /** Embers near the eye. */
  function spread(eye, wind, time, hours, lasts) {
    const cell = region.size / side, near = fire.fronts.map(([x, z]) => ({ x, z, d: Math.hypot(x - eye[0], z - eye[2]) })).filter((s) => s.d < 260).sort((a, b) => a.d - b.d).slice(0, 90);
    const data = new Float32Array(EMBERS * 8);
    let k = 0;
    if (near.length) for (let e = 0; e < EMBERS; e++) {
      const life = 1.6 + 3.4 * hash(e, 1), turn = time / life + hash(e, 2), born = Math.floor(turn), a = turn - born, spot = near[Math.floor(hash(e, born) ** 1.6 * near.length)];
      const x0 = spot.x + (hash(e + 9, born) - 0.5) * cell, z0 = spot.z + (hash(e + 17, born) - 0.5) * cell;
      // Only where the front is now.
      const n = (Math.min(nodes - 1, Math.max(0, Math.floor((0.5 - z0 / region.size) * nodes))) * nodes + Math.min(nodes - 1, Math.max(0, Math.floor((x0 / region.size + 0.5) * nodes)))) * 4, gone = hours - fire.field[n];
      if (gone < -0.004 || gone > lasts * 3 || fire.field[n + 1] < 0.3) continue;
      const s = a * life, rise = 2.2 + 3.6 * hash(e, 5), curl = 0.25 + 0.9 * hash(e, 6), turnBy = hash(e, 7) * 6.28 + s * (2 + 3 * hash(e, 8));
      const up = rise * s * (1 - 0.32 * a), vx = wind.dir[0] * wind.speed * 0.65, vz = wind.dir[1] * wind.speed * 0.65;
      data.set([x0 + vx * s + Math.sin(turnBy) * curl * s * 0.5, region.heightAt(x0, z0) + 0.3 + up, z0 + vz * s + Math.cos(turnBy * 1.1) * curl * s * 0.5, 0.008 + 0.016 * hash(e, 10) ** 2, vx + Math.cos(turnBy) * curl * 1.4, rise * (1 - 0.64 * a), vz - Math.sin(turnBy) * curl * 1.4, (1 - a) ** 1.5 * (0.6 + 0.4 * Math.sin(time * 23 + e))], k * 8);
      k++;
    }
    fire.embers = k;
    if (k) device.queue.writeBuffer(emberBuffer, 0, data, 0, k * 8);
  }
  return fire;
}

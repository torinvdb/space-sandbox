// Draws comets, belts and black holes in the star system view.
import { BELT, DUST, GAS, HOLE } from './deepspace-shaders.js';
import { AU_KM, G, centreLight } from './sim/orbit.js';
import { DAYS, KM_S, beltBodies, dustTail, iceActivity, starMu } from './sim/smallbodies.js';

const GRAINS = 4500, MAX_COMETS = 8;
// Light push against pull for the grains drawn, from sand (0.01) to smoke (0.9).
const BETAS = [0.01, 0.03, 0.07, 0.14, 0.24, 0.36, 0.5, 0.64, 0.78, 0.9];
const AGES = 26;
const WIND_KM_S = 400;
/** Coma radius at full activity: about 100,000 km. */
const COMA_AU = 100000 / AU_KM;

const len = (v) => Math.hypot(v[0], v[1], v[2]);
const unit = (v) => { const l = len(v) || 1; return v.map((x) => x / l); };

export async function createDeepSpace(device, { compile, cameraLayout, cameraBind, format, blend }) {
  const [dustModule, gasModule, beltModule, holeModule] = await Promise.all([DUST, GAS, BELT, HOLE].map(compile));
  const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
  const uniformLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | F, buffer: { hasDynamicOffset: true } }] });
  const beltLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | F, buffer: {} }, { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } }] });
  const pipeline = (module, second, buffers = [], blended = true) => device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [cameraLayout, ...(second ? [second] : [])] }),
    vertex: { module, entryPoint: 'vs', buffers },
    fragment: { module, entryPoint: 'fs', targets: [blended ? { format, blend } : { format }] },
  });
  const dustPipeline = pipeline(dustModule, null, [{ arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }]);
  const gasPipeline = pipeline(gasModule, uniformLayout);
  const beltPipeline = pipeline(beltModule, beltLayout);
  const holePipeline = pipeline(holeModule, uniformLayout, [], false);

  const grainData = new Float32Array(GRAINS * MAX_COMETS * 8);
  const grainBuffer = device.createBuffer({ size: grainData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const SLOT = 256;
  const slotData = new Float32Array(((MAX_COMETS + 1) * SLOT) / 4);
  const slotBuffer = device.createBuffer({ size: slotData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const slotBind = device.createBindGroup({ layout: uniformLayout, entries: [{ binding: 0, resource: { buffer: slotBuffer, size: 48 } }] });

  // Fixed draws for each grain: size class, age, and a push in a random direction.
  let h = 0x5eed;
  const rand = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const grains = Array.from({ length: GRAINS }, (_, i) => ({
    // Evenly spread pairs (Roberts 2018), so the tail has no clumps of its own.
    beta: ((i * 0.7548776662) % 1) ** 1.2 * (BETAS.length - 1.001), age: ((i * 0.5698402910) % 1) ** 1.5 * (AGES - 1.001), push: [gauss(), gauss(), gauss()] }));

  let system = null, belts = [], frame = { comets: 0, grains: 0, hole: false, belts: [] };

  function load(next) {
    system = next;
    for (const b of belts) { b.rocks.destroy(); b.uniform.destroy(); }
    belts = (system.belts ?? []).map((belt, i) => {
      const count = belt.kind === 'ice belt' ? 9000 : 14000;
      const list = beltBodies(belt, count, 0xbe17 + i);
      const rocks = device.createBuffer({ size: list.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(rocks, 0, list);
      const uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      return { belt, count, rocks, uniform, bind: device.createBindGroup({ layout: beltLayout, entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: rocks } }] }) };
    });
  }

  /** One comet's tails at its state. Returns how many grains were written. */
  function layComet(slot, at, vel, rel, seed, dustToGas, nucleusKm, pixelAngle, first) {
    const r = len(at), L = centreLight(system), mu = starMu(system);
    const activity = iceActivity(r, L);
    const size = Math.sqrt(nucleusKm / 5);
    // Sunlight at the comet, softened as for the planets so far comets still show.
    const light = Math.min(4, (1.4 * Math.sqrt(L)) / r);
    const away = unit(at), out = vel.reduce((s, v, k) => s + v * away[k], 0);
    // The wind blows outward; the comet's own sideways motion makes the tail lag a few degrees.
    const tail = unit(away.map((a, k) => a * WIND_KM_S - (vel[k] - a * out) * KM_S));
    const strength = Math.min(1.6, activity ** 0.45) * size ** 0.5;
    const coma = Math.max(COMA_AU * 1.6 * Math.min(3, activity ** 0.3) * size, 1.6 * pixelAngle * len(rel) * Math.min(1, activity * 40));
    const length = Math.min(0.75 * r, 0.4 * Math.sqrt(L) ** 0.5 * strength);
    slotData.set([...rel, coma, ...tail, length, 0.55 * strength * light ** 0.5, 0.16 * strength * Math.min(light, 1.8), Math.min(1, dustToGas * 0.6), seed], (slot * SLOT) / 4);

    if (activity < 0.002) return 0;
    // Close to a bright head an eye or a camera stops down.
    const adapt = Math.min(1, Math.sqrt(len(rel) / 0.25));
    slotData[(slot * SLOT) / 4 + 8] *= adapt;
    // Look back over a good part of the time an orbit takes at this distance.
    const maxAge = 0.3 * 2 * Math.PI * Math.sqrt((r * r * r) / mu);
    const ages = Array.from({ length: AGES }, (_, j) => maxAge * (0.002 + (j / (AGES - 1)) ** 2));
    const { points, release } = dustTail(at, vel, mu, L, BETAS, ages);
    // Gas throws the grains off at a few hundred metres a second, faster for the small ones.
    const throwAu = 0.35 / KM_S;
    let n = 0;
    const get = (i, j, k) => points[(i * AGES + j) * 3 + k];
    for (const g of grains) {
      const i = Math.floor(g.beta), j = Math.floor(g.age), u = g.beta - i, v = g.age - j;
      const age = ages[j] * (1 - v) + ages[j + 1] * v, beta = BETAS[i] * (1 - u) + BETAS[i + 1] * u;
      const p = [0, 0, 0];
      const spread = throwAu * Math.sqrt(beta) * age * 0.6;
      for (let k = 0; k < 3; k++) {
        p[k] = (get(i, j, k) * (1 - u) + get(i + 1, j, k) * u) * (1 - v) + (get(i, j + 1, k) * (1 - u) + get(i + 1, j + 1, k) * u) * v + g.push[k] * spread;
      }
      const from = len(p);
      const radius = coma * 0.35 + from * 0.13 + spread * 0.9;
      const born = release[j] * (1 - v) + release[j + 1] * v;
      // The same dust spread over a wider sprite is fainter.
      const power = 0.03 * adapt * dustToGas * size * Math.min(3, born) ** 0.6 * light * ((COMA_AU * 2) / (radius + COMA_AU)) ** 1.9;
      const o = (first + n) * 8;
      grainData[o] = rel[0] + p[0]; grainData[o + 1] = rel[1] + p[1]; grainData[o + 2] = rel[2] + p[2]; grainData[o + 3] = radius;
      grainData[o + 4] = 1; grainData[o + 5] = 0.86; grainData[o + 6] = 0.66; grainData[o + 7] = power;
      n++;
    }
    return n;
  }

  /**
   * Works out one frame. rel turns a place into one relative to the camera.
   * hole, when given, is { pos, horizonKm, disc: { axis, outer } | null, peakK }.
   */
  function update({ sim, rel, pixelAngle, time, hole }) {
    frame = { comets: 0, grains: 0, hole: false, belts: [] };
    const star = sim.anchor('star');
    for (const c of (system.comets ?? []).slice(0, MAX_COMETS)) {
      const b = sim.bodies[sim.index.get(c.id)];
      const at = b.pos.map((v, k) => v - star.pos[k]), vel = b.vel.map((v, k) => v - star.vel[k]);
      frame.grains += layComet(frame.comets, at, vel, rel(b.pos), frame.comets * 7.3 + 1.1, c.dustToGas, c.nucleusKm, pixelAngle, frame.grains);
      frame.comets++;
    }
    if (hole) {
      const km = hole.horizonKm / AU_KM, p = rel(hole.pos).map((v) => v / km);
      const axis = hole.disc?.axis ?? [0, 1, 0];
      slotData.set([...p, hole.disc ? 1 : 0, ...axis, hole.disc?.outer ?? 0, hole.peakK, 1.5, time, 0], (MAX_COMETS * SLOT) / 4);
      frame.hole = true;
    }
    if (frame.comets || frame.hole) device.queue.writeBuffer(slotBuffer, 0, slotData);
    if (frame.grains) device.queue.writeBuffer(grainBuffer, 0, grainData, 0, frame.grains * 8);
    for (const b of belts) {
      // From far away the dots sit closer together, so each is drawn fainter.
      const away = len(rel(star.pos)), reach = b.belt.outerAu;
      const strength = 0.5 * Math.min(1, Math.max(0.25, (reach * 1.6) / Math.max(away, 1e-6))) * (system.recipe.belts ?? 1) ** 0.5;
      device.queue.writeBuffer(b.uniform, 0, new Float32Array([starMu(system), sim.time, pixelAngle * 0.8, strength]));
      frame.belts.push(b);
    }
  }

  /** Fills the background: the sky as the hole bends it. Only when frame.hole. */
  function drawHole(pass) {
    pass.setPipeline(holePipeline); pass.setBindGroup(0, cameraBind); pass.setBindGroup(1, slotBind, [MAX_COMETS * SLOT]); pass.draw(3);
  }
  function draw(pass, show) {
    pass.setBindGroup(0, cameraBind);
    if (show.belts) for (const b of frame.belts) { pass.setPipeline(beltPipeline); pass.setBindGroup(1, b.bind); pass.draw(6, b.count); }
    if (!show.comets) return;
    if (frame.grains) { pass.setPipeline(dustPipeline); pass.setVertexBuffer(0, grainBuffer); pass.draw(6, frame.grains); }
    if (frame.comets) { pass.setPipeline(gasPipeline); for (let i = 0; i < frame.comets; i++) { pass.setBindGroup(1, slotBind, [i * SLOT]); pass.draw(12); } }
  }
  return { load, update, drawHole, draw, get hole() { return frame.hole; } };
}

/** The numbers shown for a comet: distance, speed, activity and tail. */
export function cometFacts(comet, system, sim) {
  const b = sim.bodies[sim.index.get(comet.id)], star = sim.anchor('star');
  const r = len(b.pos.map((v, k) => v - star.pos[k]));
  return { r, speed: len(b.vel.map((v, k) => v - star.vel[k])) * KM_S, activity: iceActivity(r, centreLight(system)), periodDays: 2 * Math.PI * Math.sqrt(comet.orbit.a ** 3 / (G * star.mass)) * DAYS };
}

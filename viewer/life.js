// The living side of the ground view: talks to the simulation thread, walks the animals
// about between its reports, and turns fires into flames.
import { bodyPlans, buildBeast } from './beasts.js';
import { VERTEX_FLOATS } from './flora.js';
import { SPECIES } from './sim/wildlife.js';

const SHOULDER = [0.85, 1.42, 0.72], FAR = 900, MOST = 700, FLAME_HOURS = 0.09;
const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const turnBy = (from, to, most) => { let d = ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return from + Math.max(-most, Math.min(most, d)); };

/** region: from loadRegion. onPlants: called when the trees have changed. */
export function startLife(device, region, planetId, { planetSeed, seed, phase, pace, years = 0, warming = 0, still = false, fireHours = null, eye, onPlants, onState }) {
  const base = new URL(`data/${planetId}/regions/${region.info.name}`, location.href).href;
  const worker = new Worker(new URL('life-worker.js', import.meta.url), { type: 'module' });
  const life = { ready: false, state: null, day: 0, pace, clip: 0, stand: () => 1, open: () => 0, lights: [], error: null };
  const upload = (data) => { const buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(buffer, 0, data); return { buffer, vertices: data.length / VERTEX_FLOATS }; };
  const beasts = bodyPlans(planetSeed).map((plan) => [0, 1, 2].map((q) => upload(buildBeast(plan, q))));
  life.texture = device.createTexture({ size: [Math.max(1, Math.floor(region.size / 16)), Math.max(1, Math.floor(region.size / 16))], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const seen = new Map();
  let instances = null, at = 0, clockAt = 0;

  worker.onmessage = ({ data }) => {
    if (data.type === 'error') { life.error = data.message; return; }
    if (data.type === 'lit') { life.lit = data.lit; return; }
    life.state = data; life.ready = true; life.day = data.day; clockAt = performance.now();
    const { side, data: map } = data.map;
    device.queue.writeTexture({ texture: life.texture }, map, { bytesPerRow: side * 4 }, [side, side]);
    const texel = (x, z) => (Math.min(side - 1, Math.max(0, Math.floor((0.5 - z / region.size) * side))) * side + Math.min(side - 1, Math.max(0, Math.floor((x / region.size + 0.5) * side)))) * 4;
    life.stand = (x, z) => map[texel(x, z)] / 255; life.open = (x, z) => Math.max(0, 1 - map[texel(x, z) + 2] / 40);
    if (data.plants) { region.plants = data.plants; onPlants(); }
    const alive = new Set();
    for (let i = 0; i < (data.herd?.length ?? 0); i += 7) {
      const [id, kind, x, z, age, coat, bulk] = data.herd.subarray(i, i + 7);
      alive.add(id);
      let a = seen.get(id);
      if (!a) { a = { x, z, turn: hash(id, 3) * 6.283, walk: hash(id, 5), speed: 0, graze: hash(id, 7) < 0.7 ? 1 : 0, id }; seen.set(id, a); }
      const mass = SPECIES[kind].mass * Math.exp(bulk), grown = Math.min(1, 0.42 + 0.58 * Math.sqrt(age / (0.55 * mass ** 0.25)));
      Object.assign(a, { kind, toX: x, toZ: z, coat, size: SHOULDER[kind] * Math.exp(bulk / 3) * grown });
    }
    for (const id of seen.keys()) if (!alive.has(id)) seen.delete(id);
    onState(data);
  };
  worker.onerror = (e) => { life.error = e.message || 'The simulation thread stopped.'; };
  worker.postMessage({ type: 'start', base, seed, warming, phase, years, fireHours, eye, pace: still ? 0 : pace });

  life.setPace = (p) => { life.pace = p; worker.postMessage({ type: 'pace', pace: p }); };
  life.setWarming = (value) => worker.postMessage({ type: 'warming', value });
  life.fire = (x, z) => worker.postMessage({ type: 'fire', x, z });
  life.setPhase = (value) => worker.postMessage({ type: 'phase', value });
  life.stop = () => worker.terminate();
  /** The day now, carried on smoothly between reports. */
  life.today = () => life.day + (still ? life.clip : !life.ready ? 0 : Math.min(0.6, (performance.now() - clockAt) / 1000) * life.pace);

  const dry = (x, z) => region.waterAt(x, z) < region.heightAt(x, z) + 0.05;
  /** Walks the animals on by dt seconds and gathers what to draw near the eye. Returns lists of draws. */
  life.draw = (eye, dt, time, wind) => {
    life.fireCount = 0;
    if (!life.ready) return [];
    const fire = [];
    const lists = new Map(), limit = region.size / 2 - 4;
    const put = (model, ...v) => { let l = lists.get(model); if (!l) lists.set(model, l = []); l.push(...v); };
    let drawn = 0;
    for (const a of seen.values()) {
      // Head for where the simulation has it, with small strolls of its own.
      const beat = Math.floor(time / 23 + hash(a.id, 1) * 9), roam = 5 + 14 * hash(a.id, 9);
      let tx = a.toX + (hash(a.id, beat) - 0.5) * roam, tz = a.toZ + (hash(a.id + 7, beat) - 0.5) * roam;
      const ex = a.x - eye[0], ez = a.z - eye[2], near = Math.hypot(ex, ez);
      // They keep their distance from whoever walks up to them.
      const shy = near < (a.kind === 2 ? 26 : 18) && eye[1] - region.heightAt(eye[0], eye[2]) < 6 && !still;
      if (shy) { tx = a.x + (ex / (near + 0.01)) * 30; tz = a.z + (ez / (near + 0.01)) * 30; }
      tx = Math.max(-limit, Math.min(limit, tx)); tz = Math.max(-limit, Math.min(limit, tz));
      let dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
      if (d > 320 || (still && dt === 0)) { a.x = tx; a.z = tz; d = 0; }
      const top = a.kind === 1 ? 9 : 13, want = shy ? top : d < 0.8 ? 0 : d < 12 ? 0.9 : Math.min(top, d * 0.12);
      a.speed += (want - a.speed) * Math.min(1, dt * 2.2);
      if (d > 0.5) a.turn = turnBy(a.turn, Math.atan2(dz, dx), dt * (1.2 + a.speed * 0.4));
      if (a.speed > 0.05) {
        const nx = a.x + Math.cos(a.turn) * a.speed * dt, nz = a.z + Math.sin(a.turn) * a.speed * dt;
        if (dry(nx, nz) || !dry(a.x, a.z)) { a.x = nx; a.z = nz; } else { a.turn += dt * 2; a.speed *= 0.5; }
      }
      const stride = a.size * (0.75 + 0.16 * a.speed);
      a.walk = (a.walk + (a.speed * dt) / stride) % 1;
      const feeding = a.speed < 0.35 && a.kind !== 2 && hash(a.id + 31, Math.floor(time / 7 + hash(a.id, 2) * 5)) < 0.72 ? 1 : 0;
      a.graze += (feeding - a.graze) * (still && dt === 0 ? 1 : Math.min(1, dt * 1.6));
      if (near > FAR || drawn >= MOST) continue;
      drawn++;
      const strideShare = Math.min(0.99, a.speed / top), pose = Math.floor(a.graze * 16) + Math.max(0.001, strideShare);
      const tall = Math.hypot(near, eye[1] - region.heightAt(a.x, a.z));
      put(beasts[a.kind][tall < 45 ? 0 : tall < 160 ? 1 : 2], a.x, region.heightAt(a.x, a.z), a.z, a.size, a.turn, a.walk, a.coat, pose);
    }
    // Flames where the front is now, and smoke behind it.
    life.lights = []; life.burning = 0;
    const f = life.state.fire;
    if (f) {
      const side = Math.floor(region.size / 16), hours = (life.today() - f.began) * 24, spots = [];
      for (let c = 0; c < f.when.length; c++) {
        const age = hours - f.when[c];
        if (!(age >= 0 && age < FLAME_HOURS * 3)) continue;
        const x = (((c % side) + 0.5) / side - 0.5) * region.size, z = (0.5 - (Math.floor(c / side) + 0.5) / side) * region.size;
        spots.push({ x, z, age, c, d: Math.hypot(x - eye[0], z - eye[2]) });
      }
      spots.sort((a, b) => a.d - b.d);
      life.burning = spots.length;
      const blow = [wind.dir[0] * (1 + wind.speed), wind.dir[1] * (1 + wind.speed)];
      spots.slice(0, 420).forEach((s, i) => {
        const gone = s.age / FLAME_HOURS, count = s.d < 60 ? 46 : s.d < 160 ? 16 : 4;
        // Each flame catches in its own time as the front crosses the square.
        for (let k = 0; k < count; k++) {
          const own = (gone - 0.6 * hash(s.c, k + 80)) / 0.4;
          if (own < 0 || own > 1) continue;
          const x = s.x + (hash(s.c, k) - 0.5) * 17, z = s.z + (hash(s.c + 1, k) - 0.5) * 17, strong = Math.sin(Math.PI * Math.sqrt(own));
          fire.push([x, region.heightAt(x, z) - 0.1, z, (0.9 + 2.6 * hash(s.c, k + 40) ** 2) * (0.4 + 0.6 * strong) * (count === 4 ? 2.2 : 1), own, hash(k, s.c), 1, 0.35 + 0.65 * strong]);
        }
        const puffs = s.d < 160 ? 5 : 2;
        if (i < 220) for (let k = 0; k < puffs; k++) {
          const l = (time / 16 + k / puffs + hash(s.c, 5)) % 1, thick = Math.min(1, l * 5) * (1 - l) ** 1.3 * (gone < 1 ? 1 : 0.45);
          const x = s.x + (hash(s.c, k + 9) - 0.5) * 14 + blow[0] * l * 14, z = s.z + (hash(s.c + 3, k) - 0.5) * 14 + blow[1] * l * 14;
          fire.push([x, region.heightAt(s.x, s.z) + 1.5 + 34 * l ** 0.8, z, 2.2 + 12 * l, l, hash(k + 3, s.c), 0, 0.95 * thick]);
        }
        if (i < 6 && gone < 1) life.lights.push({ x: s.x, y: region.heightAt(s.x, s.z) + 2, z: s.z, r: 52, col: [1, 0.4, 0.1], power: 0.4 * (1 - gone) * (0.85 + 0.15 * Math.sin(time * 9 + s.c)) });
      });
    }
    life.fireCount = fire.length;
    if (fire.length) {
      const away = (p) => (p[0] - eye[0]) ** 2 + (p[2] - eye[2]) ** 2;
      fire.sort((a, b) => away(b) - away(a));
      const data = new Float32Array(fire.length * 8);
      fire.forEach((p, i) => data.set(p, i * 8));
      if (!life.fireBuffer || life.fireBuffer.size < data.byteLength) { life.fireBuffer?.destroy(); life.fireBuffer = device.createBuffer({ size: data.byteLength * 2, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); }
      device.queue.writeBuffer(life.fireBuffer, 0, data);
    }
    let total = 0;
    for (const l of lists.values()) total += l.length;
    if (!total) return [];
    const data = new Float32Array(total), draws = [];
    at = 0;
    for (const [model, l] of lists) { data.set(l, at); draws.push({ model, first: at / 8, count: l.length / 8 }); at += l.length; }
    if (!instances || instances.size < data.byteLength) { instances?.destroy(); instances = device.createBuffer({ size: Math.max(65536, Math.ceil(data.byteLength * 1.5 / 4) * 4), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); }
    device.queue.writeBuffer(instances, 0, data);
    life.instances = instances; life.drawn = drawn;
    return draws;
  };
  return life;
}

// The living side of the ground view: talks to the simulation thread, walks the animals
// about between its reports, and hands fires on to wildfire.js.
import { bodyPlans, buildBeast } from './beasts.js';
import { uploadMesh } from './mesh.js';
import { BONE_COUNT, pose, SHELLS } from './sim/gait.js';
import { createHerd } from './sim/herd.js';
import { LOG, STUMP } from './sim/forest.js';
import { express, massOf } from './sim/genome.js';
import { SPECIES } from './sim/wildlife.js';

const SHOULDER = [0.85, 1.42, 0.72], FAR = 900, MOST = 700, FURRY = 6, FUR_REACH = 11;
/** Bytes the shaders need for the bones of every animal drawn. */
export const BONE_BYTES = MOST * BONE_COUNT * 48;

/** Radius in metres of what stands in the way of an animal, for a plant one unit in scale, by its place in PLANT_KINDS. */
const STANDS = { 0: 0.42, 1: 0.32, 2: 0.45, 3: 0.24, 4: 0.36, 5: 0.24, 6: 0.3, 7: 0.45, 8: 0.4, 9: 0.3, 11: 0.85, [LOG]: 0.4, [STUMP]: 0.38 };
/** Sorts trunks and rocks into squares and returns a function that lists those near a place as [x, z, radius]. */
export function obstacleGrid(plants) {
  const cell = 9, squares = new Map(), key = (i, j) => i * 65536 + j, none = [];
  for (let p = 0; p < (plants?.count ?? 0); p++) {
    const r = (STANDS[plants.look[p * 4]] ?? 0) * plants.place[p * 4 + 3];
    if (r < 0.06) continue;
    const x = plants.place[p * 4], z = plants.place[p * 4 + 2], a = Math.floor(x / cell), b = Math.floor(z / cell);
    // Each one is listed in every square next to its own, so a look-up reads a single list.
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = key(a + i, b + j); let l = squares.get(k); if (!l) squares.set(k, l = []); l.push([x, z, r]); }
  }
  return (x, z) => squares.get(key(Math.floor(x / cell), Math.floor(z / cell))) ?? none;
}

/** region: from loadRegion. boneBuffer: BONE_BYTES of storage, filled with the pose of each animal drawn. onPlants: called when the trees have changed. */
export function startLife(device, region, planetId, boneBuffer, { placed = {}, planetSeed, seed, phase, pace, years = 0, warming = 0, still = false, fireHours = null, eye, onPlants, onState }) {
  const base = new URL(`data/${planetId}/regions/${region.info.name}`, location.href).href;
  const worker = new Worker(new URL('life-worker.js', import.meta.url), { type: 'module' });
  const life = { ready: false, grows: !region.info.setting?.seabed, state: null, day: 0, pace, clip: 0, stand: () => 1, open: () => 0, error: null };
  const upload = (data) => uploadMesh(device, data);
  // Creatures placed on the planet take the parts of its own animals.
  const own = ['grazer', 'heavy', 'hunter'].map((role) => placed[role]), plans = bodyPlans(planetSeed, region.info.setting?.tempC ?? null).map((plan, k) => (own[k] ? express(own[k]) : plan)), tall = SHOULDER.map((h, k) => own[k]?.size ?? h);
  const species = SPECIES.map((s, k) => (own[k] ? { ...s, name: own[k].name, mass: massOf(own[k]) } : s));
  life.species = species;
  const beasts = plans.map((plan) => [0, 1, 2].map((q) => upload(buildBeast(plan, q))));
  life.texture = device.createTexture({ size: [Math.max(1, Math.floor(region.size / 16)), Math.max(1, Math.floor(region.size / 16))], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  let inTheWay = obstacleGrid(region.plants);
  const dry = (x, z) => region.waterAt(x, z) < region.heightAt(x, z) + 0.05;
  const herd = createHerd({ ground: region.heightAt, dry, limit: region.size / 2 - 4, plans, obstacles: (x, z) => inTheWay(x, z), onKill: (id, pack) => worker.postMessage({ type: 'kill', id, pack }) }), bones = new Float32Array(BONE_BYTES / 4);
  life.herd = herd;
  let instances = null, clockAt = 0;

  worker.onmessage = ({ data }) => {
    if (data.type === 'error') { life.error = data.message; return; }
    if (data.type === 'lit') { life.lit = data.lit; return; }
    life.state = data; life.ready = true; life.day = data.day; clockAt = performance.now();
    // A sea bed has no grass, soot or trees to keep track of.
    if (data.map) showGround(data.map);
    if (data.plants) { region.plants = data.plants; inTheWay = obstacleGrid(region.plants); onPlants(); }
    walk(data.herd ?? []);
    onState(data);
  };
  function showGround({ side, data: map }) {
    device.queue.writeTexture({ texture: life.texture }, map, { bytesPerRow: side * 4 }, [side, side]);
    const texel = (x, z) => (Math.min(side - 1, Math.max(0, Math.floor((0.5 - z / region.size) * side))) * side + Math.min(side - 1, Math.max(0, Math.floor((x / region.size + 0.5) * side)))) * 4;
    life.stand = (x, z) => map[texel(x, z)] / 255; life.open = (x, z) => Math.max(0, 1 - map[texel(x, z) + 2] / 40);
  }
  function walk(rows) {
    const list = [];
    for (let i = 0; i < rows.length; i += 9) {
      const [id, kind, x, z, age, coat, bulk, pack, store] = rows.subarray(i, i + 9);
      const mass = species[kind].mass * Math.exp(bulk), age1 = Math.min(1, age / (0.55 * mass ** 0.25)), grown = 0.42 + 0.58 * Math.sqrt(age1);
      list.push({ id, kind, x, z, coat, size: tall[kind] * Math.exp(bulk / 3) * grown, pack, store, grown: age1 });
    }
    herd.sync(list);
  }
  worker.onerror = (e) => { life.error = e.message || 'The simulation thread stopped.'; };
  worker.postMessage({ type: 'start', species, placed: { flyer: placed.flyer, swimmer: placed.swimmer }, base, seed, warming, phase, years, fireHours, eye, pace: still ? 0 : pace });

  life.setPace = (p) => { life.pace = p; worker.postMessage({ type: 'pace', pace: p }); };
  life.setWarming = (value) => worker.postMessage({ type: 'warming', value });
  life.fire = (x, z) => worker.postMessage({ type: 'fire', x, z });
  life.setPhase = (value) => worker.postMessage({ type: 'phase', value });
  life.stop = () => worker.terminate();
  /** The day now, carried on smoothly between reports. */
  life.today = () => life.day + (still ? life.clip : !life.ready ? 0 : Math.min(0.6, (performance.now() - clockAt) / 1000) * life.pace);

  /** The fire burning now, with the shade of the woods it runs through, or null. */
  life.fireNow = () => (life.state?.fire ? { ...life.state.fire, open: life.open } : null);

  // The nearest flaming ground, looked up at most a few times a second for each part of the land.
  let flames = null, flamesAt = -1;
  const danger = (x, z) => {
    let best = Infinity, hit = null;
    for (const f of flames) { const d = (f[0] - x) ** 2 + (f[1] - z) ** 2; if (d < best) { best = d; hit = f; } }
    return hit && [hit[0], hit[1], Math.sqrt(best)];
  };

  /**
   * Walks the animals on by dt seconds and gathers what to draw near the eye. fronts lists points
   * on flaming ground, high is the sun's height as a sine. Returns lists of draws.
   */
  life.draw = (eye, dt, time, { fronts = [], high = 0.5 } = {}) => {
    if (!life.ready) return [];
    if (Math.abs(time - flamesAt) > 0.25) { flames = fronts; flamesAt = time; }
    const walking = !still && eye[1] - region.heightAt(eye[0], eye[2]) < 6;
    herd.step(still ? 0 : Math.min(dt, 0.1), time, { visitor: walking ? { x: eye[0], z: eye[2] } : null, danger: flames.length ? danger : null, hot: high < 0 ? 0.8 : Math.max(0, high - 0.75) * 2, frozen: still && dt === 0 });
    const lists = new Map(), close = [];
    let drawn = 0;
    for (const a of [...herd.animals.values(), ...herd.carcasses]) {
      const near = Math.hypot(a.x - eye[0], a.y - eye[1], a.z - eye[2]);
      if (near > FAR || drawn >= MOST) continue;
      pose(herd.bodies[a.kind], a, a.gait, bones, drawn * BONE_COUNT * 12);
      const model = beasts[a.kind][near < 38 ? 0 : near < 150 ? 1 : 2];
      let l = lists.get(model); if (!l) lists.set(model, l = []);
      const blink = 0.95 * a.blink, own = [a.x, a.y, a.z, a.size, a.turn, drawn++ * BONE_COUNT, a.coat];
      l.push(...own, blink);
      if (near < FUR_REACH) close.push({ near, model, own, blink });
    }
    if (!drawn) return [];
    // The nearest few get layers of fur over the skin.
    close.sort((a, b) => a.near - b.near); close.length = Math.min(close.length, FURRY);
    const data = new Float32Array((drawn + close.length * SHELLS) * 8), draws = [];
    let at = 0;
    for (const [model, l] of lists) { data.set(l, at); draws.push({ model, first: at / 8, count: l.length / 8 }); at += l.length; }
    for (const { model, own, blink } of close) {
      draws.push({ model, first: at / 8, count: SHELLS, fur: true });
      for (let k = 1; k <= SHELLS; k++) { data.set([...own, k + blink], at); at += 8; }
    }
    if (!instances) instances = device.createBuffer({ size: (MOST + FURRY * SHELLS) * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(instances, 0, data);
    device.queue.writeBuffer(boneBuffer, 0, bones, 0, drawn * BONE_COUNT * 12);
    life.instances = instances; life.drawn = drawn;
    return draws;
  };
  return life;
}

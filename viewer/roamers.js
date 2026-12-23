// Creatures of your own making in the air and in the sea. The party nearest the eye is drawn, with its
// members as the simulation has them: their ages, their hunger, who is whose mother and who is in the nest.
import { buildBeast } from './beasts.js';
import { TREE_TOPS } from './flora.js';
import { uploadMesh } from './mesh.js';
import { BONE_COUNT, gaitAt, plantAll, pose, SHELLS, skeleton } from './sim/gait.js';
import { express, fitness, speedOf } from './sim/genome.js';
import { createRoam, invent } from './sim/roam.js';

const MOST = 14, FAR = 700;
export const ROAM_BYTES = MOST * 2 * BONE_COUNT * 48;

/** How high the trees reach above the ground at (x, z), from the baked plants, in squares of 12 m. */
export function canopyOf(plants, size) {
  const cell = 12, side = Math.ceil(size / cell), high = new Float32Array(side * side), at = (v) => Math.max(0, Math.min(side - 1, Math.floor((v + size / 2) / cell)));
  for (let p = 0; p < (plants?.count ?? 0); p++) {
    const tall = (TREE_TOPS[plants.look[p * 4]] ?? 0) * plants.place[p * 4 + 3]; if (!tall) continue;
    // A crown reaches into the squares next to its own.
    const i = at(plants.place[p * 4]), j = at(plants.place[p * 4 + 2]), wide = plants.look[p * 4] === 3 ? 0 : 1;
    for (let b = Math.max(0, j - wide); b <= Math.min(side - 1, j + wide); b++) for (let a = Math.max(0, i - wide); a <= Math.min(side - 1, i + wide); a++) high[b * side + a] = Math.max(high[b * side + a], tall);
  }
  return (x, z) => high[at(z) * side + at(x)];
}

/** placed: the planet's creatures by role. world: ground(x, z) and top(x, z), the sea bed or land and the surface of the water, canopy(x, z), the height of the trees there, and span, the width of the land in metres. */
export function createRoamers(device, placed, { ground, top, canopy = () => 0, span, seed }, boneBuffer, boneOffset) {
  const bones = new Float32Array(ROAM_BYTES / 4), parties = [], instances = device.createBuffer({ size: (MOST * 2 + 2 * SHELLS) * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  for (const role of ['flyer', 'swimmer']) {
    const genome = placed[role]; if (!genome) continue;
    const plan = express(genome), body = skeleton(plan), swims = role === 'swimmer', own = fitness(genome);
    parties.push({
      role, genome, plan, body, swims, whale: genome.life === 'whale', gait: gaitAt(0, genome.size, { pairs: Math.max(1, body.pairs) }), models: [0, 1, 2].map((q) => uploadMesh(device, buildBeast(plan, q))),
      // Heavier ones keep smaller parties (Damuth 1981 finds the same of whole populations).
      count: Math.max(2, Math.min(10, Math.round(9 - 1.6 * Math.log10(Math.max(1, own.massKg))))),
      speed: swims ? Math.max(0.8, speedOf(genome) * 0.22) : Math.max(7, 9.5 * Math.min(1.6, genome.size ** 0.35)), roam: null, state: new Map(), seen: null,
    });
  }

  /** A place near the eye where a party can live: deep enough water, or any air. */
  function home(p, eye) {
    if (!p.swims) return [eye[0], Math.max(ground(eye[0], eye[2]), top(eye[0], eye[2])) + canopy(eye[0], eye[2]) + 24 + 6 * p.genome.size, eye[2]];
    let best = null, most = 0;
    for (let i = 0; i < 90; i++) {
      const r = 6 + i * 2.4, a = i * 2.4 + seed, x = eye[0] + Math.cos(a) * r, z = eye[2] + Math.sin(a) * r;
      if (Math.abs(x) > span / 2 || Math.abs(z) > span / 2) continue;
      const deep = top(x, z) - ground(x, z), good = Math.min(deep, 9 * p.genome.size) - r * 0.05;
      if (deep > p.genome.size * 1.6 && good > most) { most = good; best = [x, (top(x, z) + ground(x, z)) / 2, z]; }
    }
    return best;
  }

  /** Level, dry ground near a place, for a nest, or null. */
  function nestSpot(p, at) {
    let best = null, least = 0.5;
    for (let i = 0; i < 70; i++) {
      const r = 14 + i * 2.6, a = i * 2.4 + seed * 2, x = at[0] + Math.cos(a) * r, z = at[2] + Math.sin(a) * r, y = ground(x, z), e = 1.5 * p.genome.size;
      if (Math.abs(x) > span / 2 - 5 || Math.abs(z) > span / 2 - 5 || top(x, z) > y - 0.4 || canopy(x, z) > 2) continue;
      const steep = (Math.abs(ground(x + e, z) - ground(x - e, z)) + Math.abs(ground(x, z + e) - ground(x, z - e))) / (2 * e) + r * 0.001;
      if (steep < least) { least = steep; best = [x, y, z]; }
    }
    return best;
  }
  /** Those to draw: the ones in the nest and their mothers first, then the rest of the young with theirs. */
  function choose(party) {
    const first = (m) => (m.nest ? 0 : party.members.some((o) => o.mother === m.id) ? 1 : m.mother && m.grown < 1 ? 2 : 3);
    return { ...party, members: [...party.members].sort((a, b) => first(a) - first(b)).slice(0, MOST) };
  }

  const roamers = { instances, parties, any: parties.length > 0, hunters: [], splashes: [] };
  /** life: the last report of the simulation, or null when it is not running. schools: the fish round the eye, as flocks. */
  roamers.draw = (eye, dt, time, { still = false, life = null, schools = null } = {}) => {
    const lists = [], close = [], fish = []; let drawn = 0; roamers.hunters = []; roamers.splashes = [];
    if (schools) for (const f of schools.values()) if (f?.fish) { f.full ??= f.members.length; if (f.members.length > 0.6 * f.full) fish.push(...f.members); }
    for (const p of parties) {
      const size = p.genome.size, long = p.plan.length * size, range = p.swims ? 7 + 4 * long : 50 + 14 * size;
      const near = life?.parties.find((l) => l.role === p.role)?.near ?? null, moved = !p.roam || Math.hypot(p.roam.home[0] - eye[0], p.roam.home[2] - eye[2]) > range + 220;
      if (near && !near.length) { p.roam = null; continue; }
      if (moved) {
        const at = home(p, eye); if (!at) { p.roam = null; continue; }
        p.roam = createRoam({ role: p.role, size, length: long, span: p.genome.span * size, whale: p.whale, meat: p.genome.diet === 'meat', speed: p.speed, seed: seed + (p.swims ? 7 : 3), home: at, nestAt: p.swims ? null : nestSpot(p, eye), ground, top, canopy });
        p.state.clear(); p.seen = null;
      }
      const roam = p.roam;
      if (moved || (near && p.seen !== life)) {
        // Stay with the party being watched for as long as it lasts, else take the nearest.
        const to = near ? near.find((q) => q.id === roam.party) ?? near.reduce((a, b) => (Math.hypot(b.x - eye[0], b.z - eye[2]) < Math.hypot(a.x - eye[0], a.z - eye[2]) ? b : a)) : invent(p.count, seed, { whale: p.whale, flyer: !p.swims });
        const days = p.seen ? life.day - p.seen.day : 0, ahead = near ? (life.climate.birthDay - life.climate.yearDay + 365) % 365 : 200;
        roam.sync(choose(to), { court: ahead < 45, sudden: days > 1 }); p.seen = life;
      }
      // A still picture shows them after they have settled into their way of going.
      if (moved && still) for (let i = 0; i < 240; i++) roam.step(1 / 20, time - 12 + i / 20);
      if (dt > 0) roam.step(Math.min(dt, 0.1), time, { fish });
      roamers.splashes.push(...roam.splashes);
      for (const m of roam.members) {
        let a = p.state.get(m.id); if (!a) p.state.set(m.id, a = { flap: m.own * 7, walk: 0, breath: m.own * 6, feet: [], blink: 0, nose: 0 });
        a.size = size * m.scale; a.young = 1 - m.grown;
        const far = Math.hypot(m.x - eye[0], m.y - eye[1], m.z - eye[2]), speed = m.sit ? 0 : Math.hypot(m.vx, m.vy, m.vz) || 1e-6, landed = p.swims ? 0 : m.fold;
        if (p.swims && p.genome.diet === 'meat' && far < 60) roamers.hunters.push([m.x, m.y, m.z, 1.2 + 0.6 * long]);
        a.speed = speed; a.turn = m.turn; a.fly = p.swims ? 0 : 1 - landed; a.spread = a.fly; a.bank = (m.bank ?? 0) * 0.8 * (1 - landed); a.gape = m.gape; a.dead = m.dead; a.down = landed * m.peck; a.lie = m.nest ? 0.7 : 0;
        const steep = m.leap ? 1.2 : 0.7, nose = m.sit ? 0 : Math.asin(Math.max(-steep, Math.min(steep, m.vy / Math.max(speed, 0.5)))) * (m.leap ? 1 : 0.8); a.nose += (nose - a.nose) * Math.min(1, dt > 0 ? dt * 6 : 1);
        // Wings beat to climb and rest on the way down. Beats slow with size (Pennycuick 1996), tails with length (Bainbridge 1958).
        const work = p.swims ? (m.leap || m.dead ? 0.2 : 0.35 + speed / (1.4 * a.size * p.plan.length)) : m.sit ? 0 : (m.act === 'swoop' && m.vy < -1 ? 0.05 : m.vy > -0.4 || Math.sin(time * 0.35 + m.own * 19) > 0.5 ? 1 : 0.12) * 2.4 / Math.sqrt(a.size * p.plan.wings.span); a.flap = (a.flap + dt * work) % 1000; a.breath += dt * 0.5;
        if (far > FAR || drawn >= MOST * 2) continue;
        // pose() stands an animal on its feet, so what flies or swims hangs from its middle.
        a.x = m.x; a.z = m.z; a.y = m.y - (p.plan.back - p.plan.girth) * a.size * (1 - landed);
        if (!p.swims) plantAll(p.body, a, p.gait, m.sit ? ground : () => a.y);
        pose(p.body, a, p.gait, bones, drawn * BONE_COUNT * 12);
        const base = boneOffset / 48 + drawn++ * BONE_COUNT, inst = [a.x, a.y, a.z, a.size, a.turn, base, 0.5]; lists.push({ model: p.models[far < 16 * a.size ? 0 : far < 60 * a.size ? 1 : 2], inst });
        if (p.plan.skin === 'fur' && far < 9 * a.size && close.length < 2) close.push({ model: p.models[0], inst });
      }
      if (p.state.size > 60) for (const id of p.state.keys()) if (!roam.members.some((m) => m.id === id)) p.state.delete(id);
    }
    // What was caught is gone from its school.
    if (schools) for (const f of schools.values()) if (f?.fish && f.members.some((m) => m.eaten)) f.members.splice(0, f.members.length, ...f.members.filter((m) => !m.eaten));
    if (!drawn) return [];
    const data = new Float32Array((drawn + close.length * SHELLS) * 8), draws = lists.map(({ model, inst }, i) => { data.set([...inst, 0], i * 8); return { model, first: i, count: 1 }; }); let at = drawn;
    for (const { model, inst } of close) { draws.push({ model, first: at, count: SHELLS, fur: true }); for (let k = 1; k <= SHELLS; k++) data.set([...inst, k], at++ * 8); }
    device.queue.writeBuffer(instances, 0, data); device.queue.writeBuffer(boneBuffer, boneOffset, bones, 0, drawn * BONE_COUNT * 12);
    return draws;
  };
  return roamers;
}

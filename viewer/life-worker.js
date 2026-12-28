// Runs the living world of a patch on its own thread, so the picture stays smooth while centuries pass.
import { landOf, makeEcosystem, YEAR } from './sim/ecosystem.js';

const CHUNK = 80;
let world = null, info = null, pace = 0, owed = 0, last = 0, busy = false, sent = 0, plantsSent = 0, force = true;

async function load({ base, seed, warming, species, placed }) {
  info = await fetch(`${base}/region.json`).then((r) => r.json());
  const get = async (file, Type) => new Type(await (await fetch(`${base}/${info.files[file]}`)).arrayBuffer());
  const [heightCm, waterCm, moist, cover, temp, place, look] = await Promise.all([
    get('height', Int32Array), get('water', Int32Array), get('moist', Uint8Array), get('cover', Uint8Array), get('temp', Int16Array), get('plantsPlace', Float32Array), get('plantsLook', Uint8Array),
  ]);
  world = makeEcosystem({ land: landOf(info, { heightCm, waterCm, moist, cover, temp }), setting: info.setting, plants: { place, look, count: look.length / 4 }, latDeg: info.centre.latDeg, seed, warming, species, placed });
}

/** Plants sorted into the squares the view draws by. */
function sortedPlants() {
  const p = world.forest.plants(), size = info.sizeM, side = Math.ceil(size / CHUNK), starts = new Uint32Array(side * side + 1);
  const chunk = (i) => Math.min(side - 1, Math.max(0, Math.floor((p.place[i * 4 + 2] + size / 2) / CHUNK))) * side + Math.min(side - 1, Math.max(0, Math.floor((p.place[i * 4] + size / 2) / CHUNK)));
  for (let i = 0; i < p.count; i++) starts[chunk(i) + 1]++;
  for (let c = 0; c < side * side; c++) starts[c + 1] += starts[c];
  const fill = starts.slice(0, side * side), order = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) order[fill[chunk(i)]++] = i;
  return { place: p.place, look: p.look, count: p.count, order, starts, side };
}

/** Grass standing, soot and shade over the patch, one texel to 16 m. */
function groundMap() {
  const f = world.forest, side = f.fside, data = new Uint8Array(side * side * 4), w = world.wildlife;
  for (let c = 0; c < side * side; c++) {
    const x = (((c % side) + 0.5) / side - 0.5) * info.sizeM, z = (0.5 - (Math.floor(c / side) + 0.5) / side) * info.sizeM;
    const stand = (1 - Math.exp(-f.since[c] / 0.6)) * (w ? 0.3 + 0.7 * Math.min(1, w.grazed(x, z) * 1.25) : 1);
    data[c * 4] = 255 * stand; data[c * 4 + 1] = 255 * Math.exp(-f.since[c] / 0.9); data[c * 4 + 2] = Math.min(255, f.shade[c] * 40); data[c * 4 + 3] = 255;
  }
  return { side, data };
}

function publish(plants) {
  const message = { type: 'state', day: world.day, map: world.forest && groundMap(), parties: world.parties.map((p) => ({ role: p.role, near: p.list().slice(0, 12) })), climate: world.climate(), years: world.years.slice(-240), log: world.log.slice(-6), now: world.measure(), dry: world.dryness() };
  const give = message.map ? [message.map.data.buffer] : [];
  const A = world.wildlife?.A, n = world.wildlife?.count ?? 0;
  if (A) {
    const half = info.sizeM / 2, inside = [];
    for (let p = 0; p < n; p++) if (Math.abs(A.x[p]) < half && Math.abs(A.z[p]) < half) inside.push(p);
    const herd = new Float32Array(inside.length * 9);
    inside.forEach((p, i) => herd.set([A.id[p], A.kind[p], A.x[p], A.z[p], A.age[p], A.coat[p], A.bulk[p], A.pack[p], A.store[p]], i * 9));
    message.herd = herd; give.push(herd.buffer);
  }
  if (world.fire) message.fire = { began: world.fire.began, when: world.fire.when.slice() };
  if (plants && world.forest) { message.plants = sortedPlants(); give.push(message.plants.place.buffer, message.plants.look.buffer, message.plants.order.buffer, message.plants.starts.buffer); }
  postMessage(message, give);
  sent = performance.now();
  if (plants) { plantsSent = sent; world.changed = false; }
}

/** The longest step that still looks smooth at this pace, in days. */
const stepFor = (p) => Math.max(1 / 2880, Math.min(5, p * 0.12));
function tick() {
  const now = performance.now(), dt = Math.min(0.5, (now - last) / 1000);
  last = now;
  if (world && pace > 0 && !busy) {
    owed = Math.min(owed + dt * pace, pace);
    const step = stepFor(pace), until = now + 45;
    world.forestStep = pace > YEAR * 20 ? 4 : pace > YEAR * 4 ? 1 : 0.5;
    while (owed >= step && performance.now() < until) { world.advance(step, step); owed -= step; }
  }
  if (world && (force || (pace > 0 && now - sent > (pace > 1 ? 200 : 350)))) {
    publish(force || (world.changed && now - plantsSent > 700));
    force = false;
  }
  setTimeout(tick, 40);
}

const daysTo = (phase) => (phase * YEAR - world.climate().yearDay + YEAR) % YEAR;
/** Lights a fire in front of the eye and lets it burn for some hours, for a picture of it. */
function startFire([x, z, yaw], hours) {
  for (let far = 60; far < 400; far += 20) for (const turn of [0, 0.3, -0.3, 0.6, -0.6]) {
    if (!world.ignite(x + Math.sin(yaw + turn) * far, z - Math.cos(yaw + turn) * far, 0.95, [1.5 * Math.sin(yaw), -1.5 * Math.cos(yaw)])) continue;
    world.advance(hours / 24, 1 / 1440);
    return;
  }
}

onmessage = async ({ data }) => {
  if (data.type === 'start') {
    busy = true;
    try { await load(data); } catch (e) { postMessage({ type: 'error', message: String(e.message ?? e) }); return; }
    if (data.years) { world.forestStep = 0.5; world.advance(data.years * YEAR, 5); }
    // Start at the time of year the view shows.
    const to = daysTo(data.phase);
    if (data.years) world.advance(to, 1); else world.day += to;
    if (data.fireHours !== null) startFire(data.eye, data.fireHours);
    pace = data.pace; busy = false; last = performance.now();
    publish(true);
    tick();
  } else if (data.type === 'pace') { pace = data.pace; owed = 0; force = force || !pace; }
  else if (data.type === 'warming') { world.warming = data.value; world.wildlife?.survey(false); }
  else if (data.type === 'fire') { const lit = world.ignite(data.x, data.z, Math.max(world.dryness(), 0.75)); postMessage({ type: 'lit', lit }); force = true; }
  else if (data.type === 'kill') world?.wildlife?.take(data.id, data.pack);
  else if (data.type === 'phase' && world) { world.day += daysTo(data.value); force = true; }
};

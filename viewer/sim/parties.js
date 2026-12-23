// Flyers and swimmers, one animal at a time. They live in parties that range over the country round
// a patch, feed where there is most to eat, raise young once a year, age and die. What there is to
// eat grows back from what is left, so their number follows the food.
//
// Needs in the air follow Nagy and others (1999), in the water Kleiber (1947); life spans follow
// Lindstedt and Calder (1981), and the time an animal lasts without food grows with its mass as in
// Millar and Hickling (1990).
//
// No drawing here: tests and the command line run it too.
import { massOf } from './genome.js';
import { stream } from './forest.js';

const CELL = 256, YEAR = 365, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** What is true of the whole kind: food in kg a day, days it lasts without any, days to grow up, years it lives, and its young. */
export function waysOf(role, genome) {
  const mass = massOf(genome), swims = role === 'swimmer', whale = genome.life === 'whale', meat = genome.diet === 'meat', small = mass < 5;
  // Kilojoules a day out in the wild, and in a kilogram of food after what is lost in digesting it.
  const spends = swims ? 293 * mass ** 0.75 * (whale ? 2.5 : 0.5) : 10.5 * (mass * 1000) ** 0.681, holds = meat ? 4200 : 2600;
  return {
    mass, need: spends / holds, lasts: (swims ? (whale ? 12 : 30) : 8) * mass ** 0.25,
    grown: YEAR * clamp((swims ? 1.6 : 0.8) * mass ** 0.25, 0.8, 14), life: YEAR * (swims ? 11 : 17.6) * mass ** 0.2,
    young: swims ? (whale ? 1 : small ? 8 : 4) : small ? 3 : 2, every: swims && !small ? 2 : 1, fledge: swims ? 0 : clamp(32 * mass ** 0.25, 20, 150), // Share that accidents and other animals take in a year: in the first, before they are grown, and after.
    risks: whale ? [0.16, 0.05, 0.035] : swims ? [0.5, 0.14, 0.05] : [0.6, 0.2, 0.07], // Big hunting fish keep mostly to themselves.
    most: swims && !whale && meat && mass > 20 ? 4 : Math.round(clamp(16 - 2.6 * Math.log10(Math.max(1, mass)), 6, 16)),
  };
}
/** Kilograms of food standing on a square metre, how fast it grows back in a year, and the part of it left over by all the other animals that eat it. */
export function larder(role, genome, { sea = false, seabed = null, cover = 0, green = 0 } = {}) {
  const meat = genome.diet === 'meat', wet = sea || seabed !== null;
  if (role === 'swimmer') return !wet ? { kg: 0, grows: 0 } : meat ? { kg: 0.03 * ({ 'coral reef': 0.1, 'kelp forest': 0.06, 'seagrass meadow': 0.03 }[seabed] ?? 0.02), grows: 4 } : { kg: 0.04 * ({ 'coral reef': 0.25, 'kelp forest': 0.8, 'seagrass meadow': 0.5 }[seabed] ?? 0.05), grows: 9 };
  // From the air only the fish near the surface can be reached. On land it is insects and small animals, or fruit and seeds.
  if (wet) return meat ? { kg: 0.0006, grows: 4 } : { kg: 0, grows: 0 };
  return meat ? { kg: 0.00025 * (0.2 + 0.8 * green), grows: 10 } : { kg: 0.0012 * green * (cover === 3 ? 1.6 : 1), grows: 5 };
}

/**
 * role: 'flyer' or 'swimmer'. place(u, v), from -0.5 to 0.5 east and north across the patch, tells the food there (see larder),
 * whether they can be there (open) and whether they can nest there (dry). The country round the patch mirrors it.
 */
export function makeParties({ role, genome, sizeM, place, seed, reachM = 9000, most = 360 }) {
  const rnd = stream(seed ^ (role === 'flyer' ? 0xf17e : 0x5a11)), ways = waysOf(role, genome), swims = role === 'swimmer', whale = genome.life === 'whale';
  const fold = (x) => { const u = Math.abs((x / sizeM + 0.5) % 2); return (u > 1 ? 2 - u : u) - 0.5; };
  // No more country than it takes to feed a fair number of them.
  let rich = 0; for (let k = 0; k < 300; k++) { const p = place(rnd() - 0.5, rnd() - 0.5); rich += (p.open ? (p.kg * p.grows) / 4 : 0) / 300; }
  const feeds = (rich * 0.75) / (ways.need * YEAR), side = Math.max(2, Math.ceil(clamp(Math.sqrt(most / 1.5 / Math.max(feeds, 1e-12)), Math.min(sizeM, reachM), reachM) / CELL)), span = side * CELL;
  const cap = new Float32Array(side * side), food = new Float32Array(side * side), grows = new Float32Array(side * side), open = new Uint8Array(side * side), dry = new Uint8Array(side * side); let total = 0, spots = 0;
  for (let c = 0; c < cap.length; c++) {
    const x = ((c % side) + 0.5) * CELL - span / 2, z = (Math.floor(c / side) + 0.5) * CELL - span / 2;
    for (let k = 0; k < 6; k++) { const p = place(fold(x + (rnd() - 0.5) * CELL), fold(z + (rnd() - 0.5) * CELL)); if (p.open) { cap[c] += (p.kg * CELL * CELL) / 6; grows[c] = Math.max(grows[c], p.grows); open[c]++; } if (p.dry) dry[c] = 1; }
    food[c] = cap[c] * 0.8; total += (cap[c] * grows[c]) / 4; if (cap[c] > 0) spots++;
  }
  const at = (x) => clamp(Math.floor((x + span / 2) / CELL), 0, side - 1), cellOf = (x, z) => at(z) * side + at(x), middle = (c) => [((c % side) + 0.2 + 0.6 * rnd()) * CELL - span / 2, (Math.floor(c / side) + 0.2 + 0.6 * rnd()) * CELL - span / 2];
  const tally = { born: 0, starved: 0, aged: 0, lost: 0 }, sim = { role, ways, span, tally, parties: [], day: 0 };
  let nextId = 1, nextParty = 1, away = 0, bred = -1;
  const one = (age, bulk, party) => ({ id: nextId++, party, age, bulk, store: 0.8, female: rnd() < 0.5, last: -9 * YEAR, nest: false, mother: 0 });
  /** The best of a few places within reach, by the food there less the way to it. */
  function seek(x, z, far, tries = 9) {
    let best = -1, to = null;
    for (let k = 0; k < tries; k++) {
      const a = rnd() * 2 * Math.PI, d = k ? far * Math.sqrt(rnd()) : 0, gx = clamp(x + Math.cos(a) * d, -span / 2 + 1, span / 2 - 1), gz = clamp(z + Math.sin(a) * d, -span / 2 + 1, span / 2 - 1), c = cellOf(gx, gz), score = food[c] * (1 - (0.35 * d) / far);
      if (open[c] && score > best) { best = score; to = [gx, gz, c]; }
    }
    return to;
  }
  function arrive(size) {
    const to = seek(0, 0, span * 0.7, 40); if (!to) return;
    const party = { id: nextParty++, x: to[0], z: to[1], nest: null, members: [] };
    for (let i = 0; i < size; i++) party.members.push(one(ways.grown * (1 + rnd() * 2), (rnd() - 0.5) * 0.16, party.id));
    party.members[0].female = true; if (size > 1) party.members[1].female = false; sim.parties.push(party);
  }
  if (spots) for (let left = Math.min(most, Math.round((total * 0.55) / (ways.need * YEAR))); left >= 2 || !sim.parties.length; left -= Math.ceil(ways.most * 0.6)) arrive(Math.max(3, Math.min(Math.ceil(ways.most * 0.6), left)));
  const adult = (m) => m.age >= ways.grown, share = (m) => Math.exp(0.75 * m.bulk) * (0.35 + 0.65 * Math.min(1, m.age / ways.grown) ** 0.6);

  /** A place to nest near the food, or null. */
  function nestFor(p) { for (let k = 0; k < 30; k++) { const a = rnd() * 2 * Math.PI, d = 3500 * Math.sqrt(rnd()), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (Math.abs(x) < span / 2 && Math.abs(z) < span / 2 && dry[cellOf(x, z)]) return middle(cellOf(x, z)); } return null; }
  function breed(year) {
    const males = sim.parties.filter((p) => p.members.some((m) => !m.female && adult(m)));
    for (const p of sim.parties) {
      // Mates come from the same party, or from the nearest one that has any.
      const from = males.includes(p) ? p : males.reduce((a, b) => (!a || Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a), null); if (!from) return;
      const c = cellOf(p.x, p.z), plenty = clamp((food[c] / Math.max(cap[c], 1e-9) - (swims && !whale ? 0.5 : 0.2)) * 2.2), sires = from.members.filter((m) => !m.female && adult(m)); p.nest = null;
      for (const m of [...p.members]) {
        if (!m.female || !adult(m) || m.store < 0.5 || sim.day - m.last < (ways.every - 0.2) * YEAR || m.age > ways.life * 1.1) continue;
        if (!swims && !p.nest) { p.nest = nestFor(p); if (!p.nest) break; }
        const sire = sires[Math.floor(rnd() * sires.length)], litter = Math.max(0, Math.round(ways.young * (0.6 + 0.8 * rnd()) * clamp(m.store * 1.3) * plenty + rnd() - 0.5)); if (!litter) continue;
        for (let i = 0; i < litter; i++) { const y = one(0, (m.bulk + sire.bulk) / 2 + (rnd() - 0.5) * 0.09, p.id); y.nest = !swims; y.mother = m.id; p.members.push(y); tally.born++; }
        m.last = sim.day; m.store -= 0.2;
      }
    }
    bred = year;
  }

  /** Passes dt days. now: { yearDay, birthDay } from the calendar. */
  sim.step = (dt, now) => {
    sim.day += dt;
    for (let c = 0; c < cap.length; c++) if (cap[c] > 0) food[c] = Math.min(cap[c], food[c] + ((grows[c] * food[c] * (1 - food[c] / cap[c]) + 0.02 * cap[c]) * dt) / YEAR);
    const year = Math.floor((sim.day + now.yearDay - now.birthDay) / YEAR), since = (now.yearDay - now.birthDay + YEAR) % YEAR;
    if (since < 30 && sim.day - bred > YEAR * 0.7) { breed(year); bred = sim.day; }
    for (const p of sim.parties) {
      // They work round the nest while there are young in it, and wander on when a place is eaten out.
      const tied = p.nest && p.members.some((m) => m.nest); if (!tied) p.nest = null;
      const to = seek(tied ? p.nest[0] : p.x, tied ? p.nest[1] : p.z, tied ? 4000 : Math.min(span * 0.5, (swims ? 2200 : 6000) * Math.sqrt(dt)));
      if (to) { p.x = to[0]; p.z = to[1]; }
      // They feed in several places a day. The less there is in one, the longer it takes to find (Holling 1959). A hungry party eats up to twice what it needs.
      const hungry = p.members.reduce((s, m) => s + share(m) * Math.min(1.9, 1 + ((1 - m.store) * ways.lasts) / dt), 0) * ways.need * dt, stops = Math.ceil(dt * (swims ? 3 : 5)), range = swims ? 1500 : 4000;
      let got = 0;
      for (let k = 0; k < stops && got < hungry; k++) {
        const there = seek(p.x, p.z, range, 5); if (!there) break;
        const c = there[2], bite = Math.min(Math.max(0, food[c] - 0.12 * cap[c]) * 0.4, hungry - got, ((hungry * 1.5) / stops) * (food[c] / (food[c] + (swims ? 0.45 : 0.15) * cap[c] + 1e-9))); food[c] -= bite; got += bite;
      }
      const meals = hungry ? got / hungry : 0;
      for (let i = p.members.length - 1; i >= 0; i--) {
        const m = p.members[i], eats = meals * Math.min(1.9, 1 + ((1 - m.store) * ways.lasts) / dt) * (adult(m) ? 1 : 0.97), old = m.age / ways.life;
        m.store = Math.min(1, m.store + ((eats - 1) * dt) / (ways.lasts * (adult(m) ? 1 : 0.5))); m.age += dt;
        if (m.nest && m.age > ways.fledge) m.nest = false;
        // Accidents and other animals take some every year, most of all the young. The old wear out.
        const risk = ways.risks[adult(m) ? 2 : m.age < YEAR ? 0 : 1] + 0.5 * Math.exp((old - 1) * 7), why = m.store <= 0 ? 'starved' : rnd() < 1 - Math.exp((-risk * dt) / YEAR) ? (old > 0.75 ? 'aged' : 'lost') : m.nest && m.age > 1 && !p.members.some((o) => o.id === m.mother) && rnd() < 0.1 * dt ? 'lost' : null;
        if (why) { tally[why]++; p.members.splice(i, 1); }
      }
    }
    // Parties that grow too large split, and the last of one joins another.
    for (const p of [...sim.parties]) if (p.members.length > ways.most * 1.5 && !p.members.some((m) => m.nest)) { const id = nextParty++; const gone = p.members.splice(0, Math.floor(p.members.length / 2)); for (const m of gone) m.party = id; sim.parties.push({ id, x: p.x, z: p.z, nest: null, members: gone }); }
    sim.parties = sim.parties.filter((p) => p.members.length);
    if (sim.parties.length > 1) for (const p of [...sim.parties]) if (p.members.length === 1 && sim.parties.length > 1) { const to = sim.parties.filter((o) => o !== p).reduce((a, b) => (!a || Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a), null); p.members[0].party = to.id; to.members.push(p.members[0]); sim.parties = sim.parties.filter((o) => o !== p); }
    // Now and then a few come in from beyond, sooner where there are hardly any left.
    if (spots && total > 0) { const few = sim.parties.reduce((s, p) => s + p.members.length, 0) < 5; away += dt; if (away > YEAR && rnd() < dt / ((few ? 3 : 15) * YEAR)) { arrive(3); away = 0; } }
  };
  sim.measure = () => {
    const all = sim.parties.flatMap((p) => p.members), mean = (f) => (all.length ? all.reduce((s, m) => s + f(m), 0) / all.length : 0);
    let left = 0, full = 0; for (let c = 0; c < cap.length; c++) { left += food[c]; full += cap[c]; }
    return { name: genome.name, role, count: all.length, young: all.filter((m) => !adult(m)).length, parties: sim.parties.length, massKg: ways.mass * Math.exp(mean((m) => m.bulk)), store: mean((m) => m.store), food: full ? left / full : 0, km2: (span / 1000) ** 2, ...tally };
  };
  /** Every party as the view needs it, nearest the middle of the patch first. grown runs from 0 at birth to 1. */
  sim.list = () => sim.parties.map((p) => ({ id: p.id, x: p.x, z: p.z, nest: !!p.nest, members: p.members.map((m) => ({ id: m.id, grown: Math.min(1, m.age / ways.grown), store: m.store, bulk: m.bulk, female: m.female, nest: m.nest, mother: m.mother })) })).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  return sim;
}

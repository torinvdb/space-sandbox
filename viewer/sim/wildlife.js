// Grazers and the predators that live on them, one animal at a time, over the country
// round a patch of ground. Needs, reserves and life spans follow body mass (Kleiber
// 1947; Peters 1983), plant growth follows heat and rain (the Miami model, Lieth 1975),
// and hunting follows Holling's disc equation (1959).
//
// Young take after both parents with a little change, so what helps an animal live long
// enough to breed spreads: coats drift toward the colour of the ground, legs lengthen
// where predators are many, and bodies grow heavier in the cold.
//
// New grass comes in a wave that crosses the country through the year, as the rains or the
// spring do. Herds that travel follow it (Fryxell and Sinclair 1988; Merkle and others 2016),
// and their hunters follow them.
//
// No drawing here: tests and the command line run it too.

import { stream } from './forest.js';

const CELL = 64, BIN = 512;
const ramp = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Yearly plant growth in g of dry matter per m2 (Miami model, Lieth 1975). */
export const miami = (celsius, rainMm) => Math.max(0, Math.min(3000 / (1 + Math.exp(1.315 - 0.119 * celsius)), 3000 * (1 - Math.exp(-0.000664 * rainMm))));

/** Food a grazer needs, kg of dry matter a day. */
export const forageNeed = (mass) => 0.068 * mass ** 0.75;
/** Meat a predator needs, kg a day. */
export const meatNeed = (mass) => 0.17 * mass ** 0.75;

export const SPECIES = [
  { name: 'light grazer', mass: 55, predator: false, young: 1.7, herd: 1 },
  { name: 'heavy grazer', mass: 420, predator: false, young: 1, herd: 0.8 },
  { name: 'predator', mass: 42, predator: true, young: 3.2, herd: 0.4 },
];
/** Kilometres a day a herd on the move covers, and the share of herds that move. */
export const TREK = [{ kmDay: 9, share: 0.75 }, { kmDay: 5, share: 0.4 }];
/** A herd larger than this splits. */
const MOST_HERD = [60, 40];
/** Traits an animal inherits: coat 0 dark to 1 pale, bulk as a power of e on body mass, legs 0 short to 1 long. */
export const TRAITS = ['coat', 'bulk', 'legs'];

/**
 * pasture(u, v) gives the grass capacity in kg per m2 and colour of the ground (0 dark to 1 pale) at a
 * place in the patch, u east and v south from -0.5 to 0.5. The country round the patch mirrors it.
 * species: the light grazer, the heavy grazer and the predator.
 */
export function makeWildlife({ sizeM, pasture, seed, reachM = 9000, most = 2600, species: kinds = SPECIES }) {
  const rnd = stream(seed ^ 0xa11ce);
  const normal = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return (s - 3) * 1.414; };
  // Rich country feeds more animals, so less of it is needed for a fair number of them.
  let rich = 0;
  for (let k = 0; k < 400; k++) rich += pasture(rnd() - 0.5, rnd() - 0.5).kg / 400;
  const each = (rich * 0.9) / (forageNeed(kinds[0].mass) * 365), reach = Math.min(reachM, Math.sqrt(most / Math.max(each, 1e-9)));
  const side = Math.ceil(Math.max(reach, sizeM, 3000) / CELL), span = side * CELL, bins = Math.max(1, Math.round(span / BIN));
  // Short sweet grass for the light grazers, and coarse stems and twigs only the heavy ones can live on.
  const cap = new Float32Array(side * side), grass = new Float32Array(side * side), stems = new Float32Array(side * side), pale = new Float32Array(side * side);
  const fold = (x) => { let u = x / sizeM + 0.5; u = Math.abs(u % 2); return (u > 1 ? 2 - u : u) - 0.5; };
  let total = 0;
  function survey(first) {
    total = 0;
    for (let c = 0; c < cap.length; c++) {
      const x = ((c % side) + 0.5) * CELL - span / 2, z = (Math.floor(c / side) + 0.5) * CELL - span / 2, p = pasture(fold(x), fold(z));
      cap[c] = p.kg * CELL * CELL; pale[c] = p.pale; total += cap[c];
      if (first) grass[c] = stems[c] = cap[c] * 0.6;
    }
  }
  survey(true);

  let room = 1024, count = 0, nextId = 1;
  const A = { id: new Uint32Array(room), kind: new Uint8Array(room), x: new Float32Array(room), z: new Float32Array(room), age: new Float32Array(room), store: new Float32Array(room), coat: new Float32Array(room), bulk: new Float32Array(room), legs: new Float32Array(room), female: new Uint8Array(room), pack: new Uint32Array(room) };
  const add = (kind, x, z, age, traits, pack = 0) => {
    if (count === room) { room *= 2; for (const k of Object.keys(A)) { const b = new A[k].constructor(room); b.set(A[k]); A[k] = b; } }
    A.id[count] = nextId++; A.kind[count] = kind; A.x[count] = x; A.z[count] = z; A.age[count] = age; A.store[count] = 0.8; A.female[count] = rnd() < 0.5 ? 1 : 0;
    A.coat[count] = traits[0]; A.bulk[count] = traits[1]; A.legs[count] = traits[2]; A.pack[count] = pack;
    count++;
  };
  const wrap = (v) => { const h = span / 2; return v < -h ? v + span : v >= h ? v - span : v; };
  const cellOf = (x, z) => Math.min(side - 1, Math.floor((z + span / 2) / CELL)) * side + Math.min(side - 1, Math.floor((x + span / 2) / CELL));
  const binOf = (x, z) => Math.min(bins - 1, Math.floor(((z + span / 2) / span) * bins)) * bins + Math.min(bins - 1, Math.floor(((x + span / 2) / span) * bins));
  const km2 = (span / 1000) ** 2;

  /** How far on the new growth is at a place, 0 to 1, as the wave of green passes from south to north. */
  const wave = (z, yearDay) => 0.5 + 0.5 * Math.cos(2 * Math.PI * (yearDay / 365 + z / span));
  // Where each herd that travels is bound for: [x, z, day it looks again].
  const goals = new Map(), roams = (kind, pack) => ((Math.imul(pack, 0x9e3779b1) >>> 0) / 4294967296) < TREK[kind].share;
  let clock = 0;
  function lead(kind, pack, x, z, yearDay) {
    const known = goals.get(pack);
    if (known && known[2] > clock) return known;
    // Look about within a few days' walk, and pick young grass over old: it is the easier to digest.
    let best = -Infinity, to = [x, z];
    for (let k = 0; k < 9; k++) {
      const far = k ? 3500 * Math.sqrt(rnd()) : 0, a = rnd() * 2 * Math.PI, gx = wrap(x + Math.cos(a) * far), gz = wrap(z + Math.sin(a) * far), c = cellOf(gx, gz);
      const score = cap[c] ? (0.6 * grass[c]) / cap[c] + 1.1 * wave(gz, yearDay + 12) - far * 0.00003 : -3;
      if (score > best) { best = score; to = [gx, gz]; }
    }
    const goal = [to[0], to[1], clock + 7 + rnd() * 5];
    if (goals.size > 3000) goals.clear();
    goals.set(pack, goal);
    return goal;
  }

  let nextPack = 1;
  /** A herd or a pack walks in from beyond. */
  function arrive(kind, size, traits = [0.45, 0, 0.4]) {
    const pack = nextPack++;
    // They come to where there is grass.
    let x = 0, z = 0, best = -1;
    for (let k = 0; k < 12; k++) { const a = (rnd() - 0.5) * span, b = (rnd() - 0.5) * span, g = grass[cellOf(a, b)]; if (g > best) { best = g; x = a; z = b; } }
    for (let i = 0; i < size; i++) add(kind, wrap(x + normal() * 60), wrap(z + normal() * 60), 1 + rnd() * 5, traits.map((t, k) => t + normal() * [0.1, 0.05, 0.1][k]), pack);
  }
  // Start near what the grass can feed, a third of it as large grazers.
  const feeds = (kind) => (total * 1.1) / (forageNeed(kinds[kind].mass) * 365);
  if (total > 0) {
    const herds = (kind, share) => { for (let left = Math.min(2600, feeds(kind) * share); left >= 1; left -= 14) arrive(kind, Math.min(14, Math.ceil(left))); };
    herds(0, 0.4); herds(1, 0.4);
    const prey = weigh();
    for (let left = Math.round((prey * 0.004) / kinds[2].mass); left > 0; left -= 5) arrive(2, Math.min(5, left));
  }
  function weigh() { let m = 0; for (let p = 0; p < count; p++) if (!kinds[A.kind[p]].predator) m += kinds[A.kind[p]].mass * Math.exp(A.bulk[p]); return m; }

  const lists = Array.from({ length: bins * bins }, () => []);
  const by = [0, 0, 0];
  for (let p = 0; p < count; p++) by[A.kind[p]]++;
  const packs = new Uint16Array(bins * bins), tally = { born: 0, starved: 0, killed: 0, aged: 0 };
  let yearDay = 0;

  /** Passes dt days. now: { celsius, growing 0 to 1, snow 0 to 1 } . */
  function step(dt, now) {
    // Grass grows back from what is left, fastest when half eaten. Cold kills the tops.
    clock += dt;
    const fade = 0.001 * (1 - now.growing) * dt; let r = 0;
    for (let c = 0; c < cap.length; c++) {
      if (c % side === 0) r = 0.016 * now.growing * dt * (0.55 + 0.9 * wave((c / side + 0.5) * CELL - span / 2, now.yearDay));
      const k = cap[c];
      if (!k) { grass[c] = stems[c] = 0; continue; }
      const g = grass[c], s = stems[c];
      grass[c] = Math.min(k, Math.max(0.015 * k, g + r * (g + 0.02 * k) * (1 - g / k) - fade * g));
      stems[c] = Math.min(k, Math.max(0.015 * k, s + r * 0.8 * (s + 0.02 * k) * (1 - s / k) - fade * s));
    }
    for (const l of lists) l.length = 0;
    const hunters = [], camps = new Map(), hunger = new Map();
    packs.fill(0);
    for (let p = 0; p < count; p++) { const b = binOf(A.x[p], A.z[p]); if (kinds[A.kind[p]].predator) { packs[b]++; hunters.push(p); hunger.set(A.pack[p], Math.min(hunger.get(A.pack[p]) ?? 1, A.store[p])); } else lists[b].push(p); }

    // The middle of each herd, reckoned round the edge of the country from its first member.
    const herds = new Map();
    for (let p = 0; p < count; p++) if (!kinds[A.kind[p]].predator) {
      let h = herds.get(A.pack[p]); if (!h) herds.set(A.pack[p], h = { x: A.x[p], z: A.z[p], dx: 0, dz: 0, n: 0 });
      h.dx += wrap(A.x[p] - h.x); h.dz += wrap(A.z[p] - h.z); h.n++;
    }
    let small = null;
    for (const [pack, h] of herds) { h.x = wrap(h.x + h.dx / h.n); h.z = wrap(h.z + h.dz / h.n); h.pack = pack; }
    const before = yearDay;
    yearDay = now.yearDay;
    const spring = before < now.birthDay && yearDay >= now.birthDay;
    const dead = [];
    const young = [];
    for (let p = 0; p < count; p++) {
      const s = kinds[A.kind[p]], mass = s.mass * Math.exp(A.bulk[p]);
      A.age[p] += dt / 365;
      const grown = Math.min(1, 0.25 + 0.75 * (A.age[p] / (0.55 * mass ** 0.25)));
      // A winter coat and a slower pace save food when nothing grows.
      // Below its comfort a body burns more to keep warm, and a small body feels it sooner (Scholander 1950).
      const chill = 1 + Math.max(0, 10 - 12 * mass ** 0.16 - now.celsius) * 0.018;
      const reserve = 14 * mass ** 0.25;
      if (!s.predator) {
        // Look about and go where there is more to eat, near others, away from packs.
        // It takes longer to fill up where the food has been cropped short, and a quarter of it is out of reach.
        if (A.pack[p] && roams(A.kind[p], A.pack[p])) {
          const [gx, gz] = lead(A.kind[p], A.pack[p], A.x[p], A.z[p], now.yearDay), dx = wrap(gx - A.x[p]), dz = wrap(gz - A.z[p]), d = Math.hypot(dx, dz);
          if (d > 150) { const go = Math.min(d - 100, TREK[A.kind[p]].kmDay * 1000 * dt) * (0.85 + 0.3 * rnd()) / d; A.x[p] = wrap(A.x[p] + dx * go); A.z[p] = wrap(A.z[p] + dz * go); }
        }
        // They keep together. A herd that has grown large splits in two, and the last few of one join another.
        const h = herds.get(A.pack[p]), hx = wrap(h.x - A.x[p]), hz = wrap(h.z - A.z[p]), off = Math.hypot(hx, hz), wide = 14 * Math.sqrt(h.n) + 12;
        if (off > wide) { const go = Math.min(1, dt * 24) * (1 - (wide * (0.4 + 0.5 * rnd())) / off); A.x[p] = wrap(A.x[p] + hx * go); A.z[p] = wrap(A.z[p] + hz * go); }
        if (h.n > MOST_HERD[A.kind[p]] && spring) { h.half ??= nextPack++; if (rnd() < 0.5) A.pack[p] = h.half; }
        else if (h.n < 4 && spring) { if (small?.kind === A.kind[p] && small.pack !== A.pack[p]) A.pack[p] = small.pack; else small = { kind: A.kind[p], pack: A.pack[p] }; }
        const food = A.kind[p] === 1 ? stems : grass, worth = (c) => { const left = Math.max(0, food[c] - 0.25 * cap[c]); return left / (left + 0.12 * cap[c] + 1); };
        const far = 60 * mass ** 0.2 * Math.sqrt(dt);
        let bx = A.x[p], bz = A.z[p], best = -Infinity;
        for (let k = 0; k < 4; k++) {
          const x = k ? wrap(A.x[p] + (rnd() - 0.5) * 3 * far) : A.x[p], z = k ? wrap(A.z[p] + (rnd() - 0.5) * 3 * far) : A.z[p], c = cellOf(x, z), b = binOf(x, z);
          const score = 1.5 * worth(c) + 0.2 * s.herd * Math.min(1, lists[b].length / 25) - 0.3 * Math.min(1, packs[b] / 4) + (cap[c] ? 0 : -2);
          if (score > best) { best = score; bx = x; bz = z; }
        }
        A.x[p] = bx; A.z[p] = bz;
        const need = forageNeed(mass) * grown * chill * (1 + 0.12 * (A.legs[p] - 0.4)) * (0.72 + 0.28 * now.growing) * dt, c = cellOf(bx, bz);
        const left = Math.max(0, food[c] - 0.25 * cap[c]), found = worth(c);
        const ate = Math.min(left * 0.6, need * 1.7 * found * (1 - 0.22 * now.snow) * (0.88 + 0.12 * now.growing));
        food[c] -= ate;
        A.store[p] = Math.min(1, A.store[p] + ((ate / need - 1) * dt) / reserve);
      } else {
        const need = meatNeed(mass) * grown * chill;
        A.store[p] -= dt / (reserve * 1.6);
        const far = 420 * Math.sqrt(dt);
        // Young adults leave to start a pack of their own.
        if (spring && A.age[p] > 1.6 && A.age[p] < 3 && rnd() < 0.4) A.pack[p] = nextPack++;
        // A pack ranges together until it finds game.
        const camp = camps.get(A.pack[p]);
        if (camp) { A.x[p] = wrap(camp[0] + (rnd() - 0.5) * 80); A.z[p] = wrap(camp[1] + (rnd() - 0.5) * 80); }
        let bx = A.x[p], bz = A.z[p], best = -Infinity;
        for (let k = 0; k < (camp ? 1 : 5); k++) {
          const x = k ? wrap(A.x[p] + (rnd() - 0.5) * 3 * far) : A.x[p], z = k ? wrap(A.z[p] + (rnd() - 0.5) * 3 * far) : A.z[p], b = binOf(x, z);
          const score = Math.min(40, lists[b].length) - 2.2 * Math.max(0, packs[b] - 4);
          if (score > best) { best = score; bx = x; bz = z; }
        }
        A.x[p] = bx; A.z[p] = bz;
        if (!camp) camps.set(A.pack[p], [bx, bz]);
        const near = lists[binOf(bx, bz)];
        // Adults hunt for the hungriest of the pack.
        if ((hunger.get(A.pack[p]) ?? A.store[p]) < 0.85 && near.length && A.age[p] > 0.6) {
          // Holling's disc: finding game takes less time where there is more of it, eating it does not.
          // Hunters pass over a kind that has grown scarce, which is his third kind of response.
          const density = near.length / (span / bins / 1000) ** 2, search = 0.07, handle = 2;
          for (let tries = (dt * search * density) / (1 + search * handle * density); tries > 0 && (hunger.get(A.pack[p]) ?? 0) < 0.85; tries--) {
            if (rnd() >= tries) break;
            // Of a few it tries, it gets the one that is easiest: young, old, weak, slow or easy to see.
            let prey = -1, ease = 0;
            for (let k = 0; k < 4; k++) {
              const q = near[Math.floor(rnd() * near.length)];
              if (q === undefined || A.store[q] < -5) continue;
              const m = kinds[A.kind[q]].mass * Math.exp(A.bulk[q]), old = A.age[q] / (6.5 * m ** 0.2);
              const see = Math.abs(A.coat[q] - pale[cellOf(A.x[q], A.z[q])]);
              const e = (A.age[q] < 1 ? 1.8 : old > 0.75 ? 1.6 : 1) * (1 + 1.2 * (1 - Math.max(0, A.store[q]))) * (0.55 + 1.9 * see) * Math.exp(-1.1 * (A.legs[q] - 0.4)) * (by[A.kind[q]] / (by[A.kind[q]] + 5 * km2)) * (m * Math.min(1, 0.3 + A.age[q] / 2) > 6 * mass ? 0.45 : 1);
              if (e > ease) { ease = e; prey = q; }
            }
            if (prey >= 0 && rnd() < ease) {
              const q = prey, m = kinds[A.kind[q]].mass * Math.exp(A.bulk[q]) * Math.min(1, 0.25 + A.age[q] / 2);
              let meat = m * 0.6, least = 1;
              A.store[q] = -9; dead.push(q); tally.killed++;
              // The pack shares it.
              for (const k of hunters) if (meat > 0 && A.pack[k] === A.pack[p]) { const take = Math.min(meat, need * reserve * 1.6 * Math.max(0, 1 - A.store[k])); meat -= take; A.store[k] = Math.min(1, A.store[k] + take / (need * reserve * 1.6)); least = Math.min(least, A.store[k]); }
              hunger.set(A.pack[p], least);
            }
          }
        }
      }
      if (A.store[p] > -5) {
        const span1 = 6.5 * mass ** 0.2, old = A.age[p] / span1;
        if (A.store[p] < 0) { dead.push(p); tally.starved++; A.store[p] = -9; } else if (rnd() < 1 - Math.exp(-(dt / 365) * (0.03 + 1.2 * ramp(0.8, 1.15, old)))) { dead.push(p); tally.aged++; A.store[p] = -9; }
      }
      if (spring && A.female[p] && A.store[p] > 0.35 && A.age[p] > 0.5 * mass ** 0.22) {
        // Packs hold ground of their own, which caps them at about one animal to a km2.
        const crowd = s.predator ? Math.max(0, 1 - hunters.length / Math.max(14, km2)) : 1;
        let n = s.young * crowd * Math.min(1, (A.store[p] - 0.35) * 2.2) * (s.predator ? 0.75 : 0.88);
        // The sire is one of the same kind near by.
        for (n = Math.floor(n) + (rnd() < n % 1 ? 1 : 0); n > 0; n--) {
          let q = p;
          for (let k = 0; k < 8; k++) { const t = Math.floor(rnd() * count); if (A.kind[t] === A.kind[p] && !A.female[t] && A.store[t] > 0) { q = t; break; } }
          young.push([A.kind[p], A.x[p], A.z[p], A.pack[p], [0, 1, 2].map((k) => { const key = TRAITS[k]; return (A[key][p] + A[key][q]) / 2 + normal() * [0.035, 0.02, 0.035][k]; })]);
        }
        A.store[p] -= s.predator ? 0.12 : 0.18;
      }
    }
    if (dead.length) { for (let p = count - 1; p >= 0; p--) if (A.store[p] < -5) { count--; if (p !== count) for (const k of Object.keys(A)) A[k][p] = A[k][count]; } }
    for (const [kind, x, z, pack, t] of young) if (count < 9000) { add(kind, x, z, 0, [Math.max(0, Math.min(1, t[0])), Math.max(-0.9, Math.min(0.9, t[1])), Math.max(0, Math.min(1, t[2]))], pack); tally.born++; }
    // The patch is part of a wider country, so a kind that dies out here can walk back in.
    const years = dt / 365;
    by.fill(0);
    for (let p = 0; p < count; p++) by[A.kind[p]]++;
    for (let k = 0; k < 3; k++) if (by[k] < (k === 2 ? 4 : 8) && rnd() < years * 0.5 && (k === 2 ? weigh() > 6000 : total > 40 * forageNeed(kinds[k].mass) * 365)) arrive(k, k === 2 ? 5 : 10);
  }

  return {
    A, get count() { return count; }, wave,
    /** An animal killed in the view. Its hunters eat what they can hold. */
    take(id, pack) {
      for (let p = 0; p < count; p++) if (A.id[p] === id) {
        const mass = kinds[A.kind[p]].mass * Math.exp(A.bulk[p]) * Math.min(1, 0.25 + A.age[p] / 2); let meat = mass * 0.6;
        for (let k = 0; k < count; k++) if (meat > 0 && kinds[A.kind[k]].predator && A.pack[k] === pack) { const own = kinds[2].mass * Math.exp(A.bulk[k]), full = meatNeed(own) * 14 * own ** 0.25 * 1.6, bite = Math.min(meat, full * Math.max(0, 1 - A.store[k])); meat -= bite; A.store[k] = Math.min(1, A.store[k] + bite / full); }
        count--; tally.killed++;
        if (p !== count) for (const k of Object.keys(A)) A[k][p] = A[k][count];
        return true;
      }
      return false;
    },
    step, survey, arrive, km2, span, grass, stems, cap, side, tally,
    /** Share of the grass standing at a place in the patch. */
    grazed(x, z) { const c = cellOf(x, z); return cap[c] ? (grass[c] + stems[c]) / (2 * cap[c]) : 1; },
    measure() {
      const by = kinds.map(() => ({ count: 0, coat: 0, bulk: 0, legs: 0 }));
      for (let p = 0; p < count; p++) { const b = by[A.kind[p]]; b.count++; b.coat += A.coat[p]; b.bulk += A.bulk[p]; b.legs += A.legs[p]; }
      let g = 0; for (let c = 0; c < grass.length; c++) g += (grass[c] + stems[c]) / 2;
      return { species: by.map((b, k) => ({ name: kinds[k].name, count: b.count, perKm2: b.count / km2, massKg: b.count ? kinds[k].mass * Math.exp(b.bulk / b.count) : 0, coat: b.count ? b.coat / b.count : 0, legs: b.count ? b.legs / b.count : 0 })), grass: total ? g / total : 0 };
    },
  };
}

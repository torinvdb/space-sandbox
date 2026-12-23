// Ties the forest, the grass, fire and the animals of a patch of ground to one calendar.
// The same patch and seed always live through the same years.

import { makeForest, stream, wetness } from './forest.js';
import { larder, makeParties } from './parties.js';
import { makeWildlife, miami, SPECIES } from './wildlife.js';

export { SPECIES };
export const YEAR = 365;
const ramp = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How pale each ground cover looks, 0 to 1, by its index in COVERS. */
const PALE = [0.3, 0.85, 0.42, 0.2, 0.55, 0.45, 0.5, 1, 0.25, 0.5, 0.95, 0.12, 0.12];
/** Share of each cover's growth that is grass and herbs an animal can reach. */
const FODDER = [0, 0.03, 1, 0.35, 0.4, 0.05, 0.03, 0, 0.6, 0.1, 0, 0.05, 0.02];

/**
 * land: see makeForest. setting: the patch's setting from region.json. latDeg decides which half of the
 * year is warm. placed: creatures by role; a flyer or a swimmer among them lives here in parties. On a stretch of
 * sea bed those are all that is simulated. Returns a world that passes time with advance(days).
 */
export function makeEcosystem({ land, setting, plants, latDeg = 45, seed = 1, warming = 0, species: kinds = SPECIES, placed = {} }) {
  const rnd = stream(seed ^ 0xec0);
  const climate = { rainMm: setting.rainMm, swingC: setting.swingC };
  const forest = setting.seabed ? null : makeForest(land, climate, plants, seed);
  const living = !setting.seabed && setting.tempC > -30 && setting.tempC < 60;
  const world = { day: 0, warming, forest, fire: null, log: [], years: [], burntHa: 0, fires: 0, get year() { return world.day / YEAR; } };
  const { n, sizeM } = land;

  // Grass by place: what heat and rain grow, less what the trees shade out.
  const pasture = (u, v) => {
    const i = Math.min(n - 1, Math.max(0, Math.floor((u + 0.5) * n))), j = Math.min(n - 1, Math.max(0, Math.floor((0.5 - v) * n))), c = j * n + i;
    if (land.wet[c]) return { kg: 0, pale: 0.4 };
    const f = forest.fside, s = forest.shade[Math.min(f - 1, Math.floor((0.5 - v) * f)) * f + Math.min(f - 1, Math.floor((u + 0.5) * f))];
    const t = land.temp[c] + world.warming, snowy = ramp(2, -12, t);
    // 45 percent of growth is above ground, and about a seventh of that stands at once as food worth
    // eating, half of it short grass and half coarse. It grows back so that wildlife can take a tenth to a fifth of the year's growth (McNaughton 1989).
    const grown = miami(t, climate.rainMm * (0.7 + 0.6 * (land.moist[c] / 255))) / 1000;
    return { kg: grown * 0.45 * 0.07 * FODDER[land.cover[c]] * (0.12 + 0.88 * Math.exp(-0.5 * s)), pale: PALE[land.cover[c]] * (1 - snowy) + snowy };
  };
  const wildlife = living ? makeWildlife({ sizeM, pasture, seed, species: kinds }) : null;
  world.wildlife = wildlife;

  // What flyers and swimmers find to eat, and where they can be. A swimmer needs water deep enough to turn in.
  const at = (u, v) => Math.min(n - 1, Math.max(0, Math.floor((0.5 - v) * n))) * n + Math.min(n - 1, Math.max(0, Math.floor((u + 0.5) * n)));
  const parties = ['flyer', 'swimmer'].filter((role) => placed[role]).map((role) => {
    const genome = placed[role], swims = role === 'swimmer';
    return makeParties({ role, genome, sizeM, seed, place: (u, v) => {
      const c = at(u, v), wet = land.wet[c] === 1, open = swims ? wet && land.deep[c] > 1.6 * genome.size : true;
      return { ...larder(role, genome, { sea: wet, seabed: wet && setting.seabed ? setting.seabedName : null, cover: land.cover[c], green: FODDER[land.cover[c]] * (0.4 + 0.6 * (land.moist[c] / 255)) }), open, dry: !wet };
    } });
  });
  world.parties = parties;

  const peak = latDeg >= 0 ? 0.54 : 0.04;
  /** Air temperature through the year, and how well grass grows in it. */
  world.climate = (day = world.day) => {
    const phase = (((day / YEAR) % 1) + 1) % 1, warm = Math.cos((phase - peak) * 2 * Math.PI);
    const celsius = setting.tempC + world.warming + setting.swingC * warm;
    const dry = ramp(0.35, 1.1, wetness(climate.rainMm, setting.tempC + world.warming));
    return { phase, warm, celsius, growing: ramp(3, 14, celsius) * (0.25 + 0.75 * dry), snow: ramp(0, -8, celsius) * ramp(80, 250, climate.rainMm), yearDay: phase * YEAR, birthDay: ((peak + 0.78) % 1) * YEAR };
  };
  const note = (text) => { world.log.push({ year: world.year, text }); if (world.log.length > 200) world.log.shift(); };
  world.note = note;

  let rainOfYear = 1, strikeDay = -1, strikesLeft = 0, forestDue = 0;
  function newYear() {
    // Rain varies from year to year, more so in dry country.
    const normal = rnd() + rnd() + rnd() + rnd() - 2, spread = 0.2 + 0.22 * ramp(1.6, 0.5, wetness(climate.rainMm, setting.tempC));
    rainOfYear = Math.exp(normal * 1.7 * spread);
    world.rainOfYear = rainOfYear;
    const km2 = (sizeM / 1000) ** 2;
    // Dry lightning strikes, for each km2 and year. The fire that matters often starts outside and walks in.
    const mean = 0.05 * (km2 + 8);
    strikesLeft = 0;
    for (let p = Math.exp(-mean), s = p, u = rnd(), k = 0; u > s && k < 12; k++) { p *= mean / (k + 1); s += p; strikesLeft = k + 1; }
    strikeDay = world.day + (0.1 + 0.8 * rnd()) * YEAR;
  }
  newYear();
  /** How dry the fuel is, 0 to 1, for this year's rain and the season. */
  world.dryness = (day = world.day) => {
    const now = world.climate(day), hot = setting.tempC + world.warming + 0.75 * setting.swingC;
    const w = wetness(climate.rainMm * rainOfYear, hot);
    return now.celsius < 3 ? 0 : ramp(2.1, 0.55, w);
  };
  world.ignite = (x, z, dry = world.dryness(), wind = [3 * (rnd() - 0.3), 3 * (rnd() - 0.5)]) => {
    if (world.fire || !forest) return false;
    const f = forest.ignite(x, z, dry, wind);
    if (!f || f.burnt.length < 2) return false;
    world.fire = { ...f, began: world.day, next: 0, x, z };
    world.fires++; world.burntHa += f.hectares;
    return true;
  };
  function burnUpTo(hours) {
    const f = world.fire, list = [];
    while (f.next < f.burnt.length && f.when[f.burnt[f.next]] <= hours) list.push(f.burnt[f.next++]);
    if (list.length) {
      f.lost = (f.lost ?? 0) + forest.burn(list);
      if (wildlife) for (const c of list) {
        const x = (((c % forest.fside) + 0.5) / forest.fside - 0.5) * sizeM, z = (0.5 - (Math.floor(c / forest.fside) + 0.5) / forest.fside) * sizeM;
        const k = Math.floor((z + wildlife.span / 2) / 64) * wildlife.side + Math.floor((x + wildlife.span / 2) / 64);
        // A 16 m square is a sixteenth of a 64 m one.
        if (k >= 0 && k < wildlife.grass.length) { wildlife.grass[k] *= 0.94; wildlife.stems[k] *= 0.94; }
      }
    }
    if (f.next >= f.burnt.length) {
      if (f.hectares >= 5) note(`Fire burned ${Math.round(f.hectares)} ha and ${f.lost ?? 0} trees`);
      world.fire = null; world.changed = true;
    }
  }

  let was = [1, 1, 1], had = parties.map(() => 1), looked = 0, here = [0, 0], told = -1;
  /** Notes when a herd on the move comes through the patch. */
  function watchHerds() {
    const now = [0, 0], A = wildlife.A;
    for (let p = 0; p < wildlife.count; p++) if (A.kind[p] < 2 && Math.abs(A.x[p]) < sizeM / 2 && Math.abs(A.z[p]) < sizeM / 2) now[A.kind[p]]++;
    now.forEach((n, k) => { if (n >= 20 && n > 3 * here[k] && world.day - told > 200) { note(`${n} ${kinds[k].name}s came through after the new grass`); told = world.day; } });
    here = now; looked = world.day;
  }
  /** Passes this many days. Long stretches go in steps of at most five days, and forests grow twice a year or less often. */
  world.advance = (days, stepDays = 1) => {
    let left = days;
    while (left > 1e-9) {
      const dt = Math.min(left, stepDays), yearBefore = Math.floor(world.year);
      world.day += dt; left -= dt;
      const now = world.climate();
      if (wildlife) { wildlife.step(dt, now); if (world.day - looked > 25) watchHerds(); }
      for (const p of parties) p.step(dt, now);
      if (world.fire) burnUpTo((world.day - world.fire.began) * 24);
      if (strikesLeft > 0 && world.day >= strikeDay && !world.fire) {
        strikesLeft--; strikeDay = world.day + rnd() * 20;
        world.ignite((rnd() - 0.5) * sizeM * 0.96, (rnd() - 0.5) * sizeM * 0.96);
      }
      forestDue += dt / YEAR;
      if (forest && forestDue >= world.forestStep) { forest.step(forestDue, world.warming, rainOfYear); forestDue = 0; world.changed = true; }
      if (Math.floor(world.year) !== yearBefore) {
        const y = Math.floor(world.year);
        if (wildlife && y % 5 === 0) wildlife.survey(false);
        record();
        newYear();
      }
    }
    return world;
  };
  world.forestStep = 0.5;
  function record() {
    const f = forest?.measure() ?? { trees: 0, leafArea: 0 }, w = wildlife?.measure(), roaming = parties.map((p) => p.measure());
    world.years.push({ year: Math.round(world.year), trees: f.trees, leafArea: f.leafArea, burntHa: world.burntHa, rain: rainOfYear, grass: w?.grass ?? 0, animals: w ? w.species.map((s) => s.count) : [], coat: w ? w.species.map((s) => s.coat) : [], legs: w ? w.species.map((s) => s.legs) : [], massKg: w ? w.species.map((s) => s.massKg) : [], parties: roaming.map((r) => r.count) });
    roaming.forEach((r, i) => { if (!r.count && had[i]) note(`The last ${r.name} died`); if (r.count && !had[i]) note(`${r.count} of the ${r.name} kind moved in`); had[i] = r.count; });
    if (w) {
      const by = w.species.map((s) => s.count);
      by.forEach((c, k) => { if (!c && was[k]) note(`The last ${kinds[k].name} died`); if (c && !was[k]) note(`${k === 2 ? 'Predators' : kinds[k].name[0].toUpperCase() + kinds[k].name.slice(1) + 's'} moved in`); });
      was = by;
    }
  }
  world.measure = () => ({ year: world.year, fires: world.fires, burntHa: world.burntHa, forest: forest?.measure() ?? null, wildlife: wildlife?.measure() ?? null, parties: parties.map((p) => p.measure()) });
  return world;
}

/** Reads a baked patch into the arrays the simulation wants. */
export function landOf(info, maps) {
  const { heightCm, waterCm, moist, cover, temp } = maps, cells = info.cells * info.cells;
  const height = new Float32Array(cells), celsius = new Float32Array(cells), deep = new Float32Array(cells), wet = new Uint8Array(cells);
  for (let c = 0; c < cells; c++) { height[c] = heightCm[c] / 100; celsius[c] = temp[c] / 100; wet[c] = waterCm[c] === info.dryValue ? 0 : 1; deep[c] = wet[c] ? (waterCm[c] - heightCm[c]) / 100 : 0; }
  return { n: info.cells, cellM: info.cellM, sizeM: info.sizeM, height, cover, moist, temp: celsius, wet, deep };
}

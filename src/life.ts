// Runs the living world of a baked patch without a window: the same simulation the ground view shows.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deepHistory } from '../viewer/sim/deeptime.js';
import { landOf, makeEcosystem, YEAR, type Year } from '../viewer/sim/ecosystem.js';
import { seedOf } from '../viewer/sim/forest.js';
import type { Genome } from '../viewer/sim/genome.js';
import { BIOMES, type Globe } from './core/globe.ts';
import type { RegionInfo } from './regionstore.ts';

export function regionHistory(dir: string, info: RegionInfo, seed: string, years: number, warming: number, placed: Record<string, Genome | undefined> = {}) {
  const bytes = (key: keyof RegionInfo['files']) => { const b = readFileSync(join(dir, info.files[key])); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
  const land = landOf(info, {
    heightCm: new Int32Array(bytes('height')), waterCm: new Int32Array(bytes('water')), moist: new Uint8Array(bytes('moist')), cover: new Uint8Array(bytes('cover')), temp: new Int16Array(bytes('temp')),
  });
  const look = new Uint8Array(bytes('plantsLook'));
  const world = makeEcosystem({ land, setting: info.setting!, plants: { place: new Float32Array(bytes('plantsPlace')), look, count: look.length / 4 }, latDeg: info.centre.latDeg, seed: seedOf(seed), warming, placed });
  const start = world.measure(), rows: Year[] = [];
  world.advance(years * YEAR, 5);
  rows.push(...world.years);
  const km2 = (info.sizeM / 1000) ** 2, burntShare = world.burntHa / 100 / km2;
  return {
    passed: years, warming, start, end: world.measure(),
    fireReturnYears: burntShare > 0 ? Math.round(years / burntShare) : null,
    events: world.log, years: rows,
  };
}

/** The planet's ice ages: one row for each step, and how much land each biome held at the coldest and warmest times. */
export function planetHistory(globe: Globe, radiusKm: number, years: number) {
  const h = deepHistory(globe, globe.n, { radiusKm, years }), cells = h.today.length;
  const round = (v: number, d = 2) => Number(v.toFixed(d));
  const land = (f: number) => {
    const share = new Array<number>(BIOMES.length).fill(0);
    let all = 0;
    for (let c = 0; c < cells; c++) if (!h.sea[c]) { all += h.area[c]; share[h.biome[f * cells + c]] += h.area[c]; }
    return Object.fromEntries(BIOMES.map((name, k) => [name, round(share[k] / Math.max(1, all), 3)] as const).filter(([, v]) => v > 0));
  };
  const coldest = h.frames.reduce((a, b, i) => (b.cooling > h.frames[a].cooling ? i : a), 0);
  const age = (f: number) => ({ yearsAgo: -h.frames[f].year, coolingC: round(h.frames[f].cooling), seaDropM: round(h.frames[f].seaDrop, 1), iceShareOfLand: round(h.frames[f].iceShare, 3), land: land(f) });
  return {
    coldest: age(coldest), today: age(h.frames.length - 1),
    frames: h.frames.map((f) => ({ yearsAgo: -f.year || 0, coolingC: round(f.cooling), seaDropM: round(f.seaDrop, 1), iceShareOfLand: round(f.iceShare, 3) })),
  };
}

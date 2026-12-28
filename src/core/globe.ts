// Stage 1: bake a whole globe from a recipe.
//
//   tectonics  continents, plate collisions, uplift          tectonics.ts
//   craters    impacts, on worlds that ask for them          craters.ts
//   erosion    rivers carve the rising land                  erosion.ts
//   climate    heat, seasons, wind, rain and rain shadows    climate.ts
//   deltas     big rivers build land where they meet the sea
//   biomes     what grows where
//   landforms  what shaped each place: ice, rivers, wind, fire landforms.ts
//   regions    each land mass gets a number                  regions.ts
//
// Determinism rule for src/core: only + - * / sqrt floor abs min max round and
// integer maths decide the stored maps. No sin, cos, pow, exp or log, because
// those may differ in the last bit between machines. Maps are stored as integers.

import type { Recipe } from '../recipe.ts';
import { buildClimate } from './climate.ts';
import { addCraters } from './craters.ts';
import { drainageArea, erode, flood } from './erosion.ts';
import { makeGrid } from './grid.ts';
import { hash3, seedFromString } from './hash.ts';
import { fbm, smoothstep } from './noise.ts';
import { classifyLandforms, volcanoOf } from './landforms.ts';
import { labelLand } from './regions.ts';
import { buildTectonics } from './tectonics.ts';

export const BIOMES = [
  'ocean', 'ice', 'tundra', 'taiga', 'temperate forest', 'grassland',
  'desert', 'savanna', 'tropical forest', 'bare rock', 'steppe', 'lake',
  'wetland', 'mangrove', 'salt flat', 'sand sea', 'alpine', 'shrubland',
  'scorched', 'molten',
] as const;

/** Life and ground on the sea floor, one entry per cell. Land cells are 0. */
export const SEABEDS = [
  'land', 'open ocean', 'continental shelf', 'coral reef', 'kelp forest', 'seagrass meadow',
  'abyssal plain', 'trench', 'vent field', 'under ice',
] as const;

export interface Globe {
  /** Cells along one edge of a cube face. */
  n: number;
  /** Metres above sea level. On a dry world, metres above the median surface. */
  height: Int16Array;
  /** Yearly mean temperature, hundredths of a degree Celsius. */
  temp: Int16Array;
  /** Half the summer to winter gap, hundredths of a degree Celsius. */
  swing: Int16Array;
  /** Millimetres of rain or snow a year. */
  rain: Uint16Array;
  /** Index into BIOMES. */
  biome: Uint8Array;
  /** Plate number of each cell. */
  plate: Uint8Array;
  /** Square root of the area drained through the cell, in km. Rivers are the large values. */
  flow: Uint16Array;
  /** Land mass number, largest first from 1. 0 is sea. */
  region: Uint16Array;
  /** Index into SEABEDS. */
  seabed: Uint8Array;
  /** Index into LANDFORMS. */
  landform: Uint8Array;
}

/** Value below which the given share of samples fall. A fixed histogram keeps it exact. */
function quantile(values: Float64Array, share: number): number {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < values.length; i++) { const v = values[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi <= lo) return lo;
  const bins = 65536;
  const hist = new Uint32Array(bins);
  const scale = (bins - 1) / (hi - lo);
  for (let i = 0; i < values.length; i++) hist[Math.floor((values[i] - lo) * scale)]++;
  const target = share * values.length;
  let seen = 0;
  for (let b = 0; b < bins; b++) { seen += hist[b]; if (seen >= target) return lo + b / scale; }
  return hi;
}

function clampInt(v: number, lo: number, hi: number): number {
  const r = Math.round(v);
  return r < lo ? lo : r > hi ? hi : r;
}

export function bakeGlobe(recipe: Recipe, n: number): Globe {
  const seed = seedFromString(recipe.seed);
  const grid = makeGrid(n);
  const { cells, dir } = grid;
  const radiusM = recipe.radiusKm * 1000;
  const hasSea = recipe.oceanFraction > 0;
  const hasAir = recipe.atmosphere !== 'none';

  const tect = buildTectonics(recipe, grid, seed);
  const h = tect.base;
  addCraters(grid, h, seed ^ 0x2002, recipe.craters, recipe.radiusKm);

  const datum = quantile(h, hasSea ? recipe.oceanFraction : 0.5);
  for (let c = 0; c < cells; c++) h[c] -= datum;

  // Water runs to the sea. On a dry world it runs to the deepest basins.
  const sink = new Uint8Array(cells);
  const basin = hasSea ? 0 : quantile(h, 0.04);
  for (let c = 0; c < cells; c++) sink[c] = h[c] <= basin ? 1 : 0;
  if (hasSea) {
    // Only real seas count. A crater floor or small hollow below sea level is dry land.
    const body = labelLand(grid, sink);
    const sizes = new Float64Array(65536);
    for (let c = 0; c < cells; c++) if (body[c]) sizes[body[c]] += grid.area[c];
    const smallest = 4 * Math.PI * 0.0004;
    for (let c = 0; c < cells; c++) if (body[c] && sizes[body[c]] < smallest) sink[c] = 0;
  }
  const sinkLevel = hasSea ? 0 : null;

  let silt: Float64Array = new Float64Array(cells);
  if (hasAir) {
    const thin = recipe.atmosphere === 'thin' ? 0.35 : 1;
    silt = erode(grid, h, tect.uplift, sink, {
      radiusM, k: 2.5e-7 * (0.25 + 1.5 * recipe.wetness) * thin, dt: 200e3,
      steps: 24, restSteps: Math.round(recipe.age * 24), sinkLevel, settle: 0.8,
      // Rock under its own weight flows, so mountains stop near 10 km on Earth and higher where gravity is weaker (Weisskopf 1975).
      ceiling: 11000 * Math.min(3, 6371 / recipe.radiusKm) * Math.sqrt(recipe.reliefKm / 6),
    });
    // Shallow hollows left by ice and by slow sagging of the crust. These hold lakes.
    for (let c = 0; c < cells; c++) {
      if (sink[c]) continue;
      const px = dir[c * 3], py = dir[c * 3 + 1], pz = dir[c * 3 + 2];
      const cold = 0.35 + 0.65 * smoothstep(0.6, 0.85, Math.abs(py));
      const dip = 110 * cold * fbm(seed + 51, px * 24, py * 24, pz * 24, 3);
      h[c] = h[c] + dip;
    }
  }

  // Volcanoes are younger than the valleys. One is far narrower than a cell, so it lifts the cell's mean by its share.
  for (let c = 0; c < cells; c++) {
    if (tect.volcano[c] !== 1 || sink[c]) continue;
    const v = volcanoOf(seed, c, false), cellM2 = grid.area[c] * radiusM * radiusM;
    h[c] += Math.min(v.height * 0.4, (v.height * v.reach * v.reach * 0.55) / cellM2);
  }

  const drain = flood(grid, h, sink, sinkLevel);
  const area = drainageArea(grid, drain, sink, radiusM);

  // Deltas: silt has piled up at river mouths since the seas stopped rising, about 7,000
  // years ago (Stanley and Warne 1994). A share of it stays by the mouth, and fills the
  // shallow water there from the shore outward until it is used up.
  const delta = new Uint8Array(cells);
  if (hasSea && hasAir) {
    const cellM2 = (4 * Math.PI * radiusM * radiusM) / cells;
    for (let i = drain.orderLength - 1; i >= 0; i--) {
      const c = drain.order[i];
      if (sink[c]) continue;
      const sizeKm = Math.sqrt(area[c] / 1e6);
      if (sizeKm < 260 || !sink[drain.recv[c]]) continue;
      delta[c] = 1;
      let left = silt[drain.recv[c]] * 7000 * 0.6;
      // On a coarse grid one cell is already wider than any real delta.
      let front = [c];
      for (let ring = 0; ring < 6 && left > cellM2 * 4 && front.length; ring++) {
        const next: number[] = [];
        for (const f of front) for (let k = 0; k < 8; k++) {
          const t = grid.nb[f * 8 + k];
          if (!sink[t] || delta[t] || h[t] < -260) continue;
          // Not every bay fills, so the fan has lobes.
          if (hash3(seed ^ 0xde17a, t, ring, 0) % 100 > 72) continue;
          const need = (Math.max(6, -h[t]) + 3) * grid.area[t] * radiusM * radiusM;
          if (need > left * 1.5) { h[t] += (left / need) * -h[t] * 0.5; continue; }
          left -= need;
          delta[t] = 1;
          sink[t] = 0;
          h[t] = 2 + (hash3(seed ^ 0xde17a, t, 7, 1) % 4);
          next.push(t);
        }
        front = next;
      }
    }
  }
  const water = new Uint8Array(cells);
  const pond = new Uint8Array(cells);
  for (let c = 0; c < cells; c++) {
    if (hasSea && sink[c]) water[c] = 1;
    else if (hasAir && !sink[c] && drain.filled[c] - h[c] > 14) { pond[c] = 1; water[c] = 1; }
  }

  const climate = buildClimate(recipe, grid, h, water, seed);

  const lowGround = quantile(h, 0.35);
  const height = new Int16Array(cells), temp = new Int16Array(cells), swing = new Int16Array(cells);
  const rain = new Uint16Array(cells), biome = new Uint8Array(cells), flow = new Uint16Array(cells);
  const landMask = new Uint8Array(cells);
  for (let c = 0; c < cells; c++) {
    const t = climate.temp[c], sw = climate.swing[c], mm = climate.rain[c];
    const warmest = t + sw, coldest = t - sw;
    let top = h[c];
    let kind: number;
    // Coast, local relief and river size, for the biomes that depend on them.
    let coast = false, relief = 0;
    for (let k = 0; k < 8; k++) {
      const nb = grid.nb[c * 8 + k];
      if (hasSea && sink[nb]) coast = true;
      relief = Math.max(relief, Math.abs(h[nb] - h[c]));
    }
    const riverKm = Math.sqrt(area[c] / 1e6);
    const dry = 20 * Math.max(0, t) + 140;
    // The sea ice edge wanders with the currents instead of following a line of latitude.
    const d0 = grid.dir[c * 3], d1 = grid.dir[c * 3 + 1], d2 = grid.dir[c * 3 + 2];
    const wander = 7 * fbm(seed + 77, d0 * 5, d1 * 5, d2 * 5, 4);
    if (hasSea && sink[c]) kind = t + wander < -8 ? 1 : 0;
    // Too hot for any water: rock baked under thick air, or melted outright.
    else if (t >= 600) kind = h[c] < lowGround || drain.filled[c] - h[c] > 1 ? 19 : 18;
    else if (!hasAir) kind = 9;
    else if (t >= 100) kind = 18;
    else if (pond[c] && mm >= 300 && t > -12) { kind = 11; top = drain.filled[c]; }
    // A closed basin in a dry land: the water evaporates and leaves salt.
    else if (pond[c] && t > -12) kind = 14;
    else if (warmest >= 10 && (delta[c] || (coast && h[c] < 25 && coldest >= 18 && mm > 1000))) kind = coldest >= 18 ? 13 : 12;
    else if (warmest >= 10 && riverKm > 150 && h[c] < 120 && mm > dry * 1.2) kind = 12;
    else if (warmest < 0) kind = hasSea || recipe.wetness > 0.15 ? 1 : 9;
    else if (warmest < 10) kind = 2;
    else {
      // Dry limit after Koppen: hot places need more rain to stay green.
      if (mm < dry * 0.5) kind = mm < dry * 0.2 && relief < 150 ? 15 : 6;
      else if (mm < dry) kind = 10;
      else if (coldest >= 18) kind = mm > 1500 ? 8 : 7;
      else if (coldest < -3 && t < 5) kind = 3;
      else kind = mm < dry * 1.6 ? (t >= 12 && mm < dry * 1.3 ? 17 : 5) : 4;
    }
    // High ground above the trees, away from the poles.
    if ((kind === 2 || kind === 3 || kind === 4 || kind === 5 || kind === 10) && h[c] > 1800 && warmest < 18) kind = 16;
    biome[c] = kind;
    landMask[c] = hasSea && sink[c] ? 0 : 1;
    height[c] = clampInt(top, -32000, 32000);
    temp[c] = clampInt(t * 100, -32000, 32000);
    swing[c] = clampInt(sw * 100, 0, 32000);
    rain[c] = clampInt(mm, 0, 65535);
    flow[c] = hasAir && landMask[c] ? clampInt(Math.sqrt(area[c] / 1e6), 0, 65535) : 0;
  }
  const region = labelLand(grid, landMask);
  const seabed = buildSeabed(grid, height, temp, biome, flow, tect.plate, landMask, seed);
  const landform = classifyLandforms({ grid, radiusKm: recipe.radiusKm, h, sink, hasSea, hasAir, temp: climate.temp, swing: climate.swing, rain: climate.rain, biome, flow, delta, volcano: tect.volcano, opening: tect.opening });
  return { n, height, temp, swing, rain, biome, plate: tect.plate, flow, region, seabed, landform };
}

/**
 * What lives on the sea floor, from depth, sea temperature, river silt and plate edges.
 * Coral needs warm, clear, shallow water; kelp needs cool, shallow water over rock;
 * seagrass takes sheltered warm shallows. Vents sit on plate edges in deep water.
 */
function buildSeabed(grid: ReturnType<typeof makeGrid>, height: Int16Array, temp: Int16Array, biome: Uint8Array, flow: Uint16Array,
  plate: Uint8Array, landMask: Uint8Array, seed: number): Uint8Array {
  const cells = height.length;
  const seabed = new Uint8Array(cells);
  for (let c = 0; c < cells; c++) {
    if (landMask[c]) continue;
    if (biome[c] === 1) { seabed[c] = 9; continue; }
    const depth = -height[c], t = temp[c] / 100;
    let silt = 0, edge = false, nearLand = false;
    for (let k = 0; k < 8; k++) {
      const nb = grid.nb[c * 8 + k];
      if (landMask[nb]) { nearLand = true; if (flow[nb] > silt) silt = flow[nb]; }
      if (plate[nb] !== plate[c]) edge = true;
    }
    const r = hash3(seed + 91, c, 0, 0) / 4294967296;
    let kind = 1;
    if (depth < 220) {
      kind = 2;
      if (t >= 21 && depth < 120 && silt < 250) kind = 3;
      else if (t >= 4 && t < 19 && depth < 160 && nearLand) kind = 4;
      else if (t >= 12 && depth < 80 && nearLand) kind = 5;
    } else if (edge && depth > 1800 && r < 0.3) kind = 8;
    // Trenches lie where one plate dives under another, and in the deepest water.
    else if (depth > 5600 || (edge && depth > 3200)) kind = 7;
    else if (depth > 4000) kind = 6;
    seabed[c] = kind;
  }
  return seabed;
}

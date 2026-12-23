import { describe, expect, it } from 'vitest';
import { bakeCountry, LEVELS } from '../src/core/country.ts';
import { faceDirection } from '../src/core/cubesphere.ts';
import { bakeGlobe } from '../src/core/globe.ts';
import { bakeRegion, DRY } from '../src/core/region.ts';
import { DEFAULTS } from '../src/recipe.ts';
import { countryHeight, groveOf, type Level, type Wood } from '../viewer/country.js';

const N = 128, globe = bakeGlobe(DEFAULTS, N);
// The green plain or hill country with the largest river.
let at = -1;
for (let c = 0; c < globe.height.length; c++) if ((globe.landform[c] === 1 || globe.landform[c] === 2) && globe.biome[c] === 4 && (at < 0 || globe.flow[c] > globe.flow[at])) at = c;
const centreOf = (cell: number): [number, number, number] => {
  const dir = new Float64Array(3), across = cell % (N * N);
  faceDirection(Math.floor(cell / (N * N)), (((across % N) + 0.5) / N) * 2 - 1, ((Math.floor(across / N) + 0.5) / N) * 2 - 1, dir);
  const long = Math.hypot(...dir);
  return [dir[0] / long, dir[1] / long, dir[2] / long];
};
const centre = centreOf(at);
const options = { centre, sizeM: 2000, n: 192, radiusKm: DEFAULTS.radiusKm, hasSea: true, hasAir: true, wetness: DEFAULTS.wetness, seed: 11 };
const patch = bakeRegion(globe, options), levels = bakeCountry(globe, options, patch);

describe('the land around a patch', () => {
  it('starts at the height the patch ends at', () => {
    const near = levels[0], side = near.cells + 1, from = (near.cells - near.inner) / 2, gaps: number[] = [];
    for (let k = 4; k < near.inner - 4; k++) for (const [i, j, x, y] of [[from + k, from, k / near.inner, 0], [from, from + k, 0, k / near.inner], [from + k, from + near.inner, k / near.inner, 1], [from + near.inner, from + k, 1, k / near.inner]]) {
      const c = Math.min(191, Math.floor(y * 192)) * 192 + Math.min(191, Math.floor(x * 192));
      gaps.push(Math.abs(near.height[j * side + i] - (patch.water[c] !== DRY ? patch.water[c] : patch.height[c])) / 100);
    }
    gaps.sort((a, b) => a - b);
    expect(gaps[gaps.length >> 1]).toBeLessThan(1);
    expect(gaps[Math.floor(gaps.length * 0.95)]).toBeLessThan(6);
  });
  it('reaches past the horizon seen from a hill 300 m high', () => {
    expect(levels[levels.length - 1].sizeM / 2).toBeGreaterThan(Math.sqrt(2 * DEFAULTS.radiusKm * 1000 * 300));
  });
  it('is not bare: it rises, falls and carries more than one kind of ground', () => {
    for (const l of levels) {
      let low = Infinity, high = -Infinity; for (const h of l.height) { low = Math.min(low, h); high = Math.max(high, h); }
      expect(high - low).toBeGreaterThan(2000);
      expect(new Set(l.cover).size).toBeGreaterThan(1);
    }
  });
});

describe('land round a mountain valley', () => {
  it('neither dams the valley at the edge of the patch nor buries the country in ice', () => {
    // The highest glacial valley near freezing: deep, steep and iced over.
    let cell = -1;
    for (let c = 0; c < globe.height.length; c++) if (globe.landform[c] === 9 && Math.abs(globe.temp[c]) < 300 && (cell < 0 || globe.height[c] > globe.height[cell])) cell = c;
    expect(cell).toBeGreaterThan(-1);
    const o = { ...options, centre: centreOf(cell), sizeM: 6000, n: 128 }, valley = bakeRegion(globe, o), [near] = bakeCountry(globe, o, valley, LEVELS.map((l) => ({ times: l.times, cells: l.cells / 2 })));
    const side = near.cells + 1, from = (near.cells - near.inner) / 2, to = from + near.inner, cellM = near.sizeM / near.cells;
    let steep = 0, all = 0;
    for (let k = from; k <= to; k++) for (const [a, b] of [[from * side + k, (from - 1) * side + k], [to * side + k, (to + 1) * side + k], [k * side + from, k * side + from - 1], [k * side + to, k * side + to + 1]]) {
      all++;
      if (Math.abs(near.height[a] - near.height[b]) / 100 > cellM * 3) steep++;
    }
    expect(steep / all).toBeLessThan(0.02);
    // Ice that fills everything leaves one flat plateau. Peaks still have to stand over the valleys.
    const out = [...near.height].filter((_, c) => { const i = c % side, j = Math.floor(c / side); return i < from || i > to || j < from || j > to; }).sort((p, q) => p - q);
    expect((out[Math.floor(out.length * 0.95)] - out[Math.floor(out.length * 0.05)]) / 100).toBeGreaterThan(600);
  }, 120000);
});

describe('a river across a plain', () => {
  it('lies in its banks, not in a trench', () => {
    let low = Infinity, high = -Infinity, wet = 0;
    for (let c = 0; c < patch.water.length; c++) if (patch.water[c] !== DRY) { wet++; low = Math.min(low, patch.water[c]); high = Math.max(high, patch.water[c]); }
    expect(wet).toBeGreaterThan(100);
    // Reading the bed while cutting it once let the water fall hundreds of metres across a level patch.
    const ground = [...patch.height].sort((a, b) => a - b);
    expect(low).toBeGreaterThan(ground[Math.floor(ground.length * 0.1)] - 4000);
    expect(high - low).toBeLessThan(12000);
  });
});

describe('woods past the edge', () => {
  it('stand on dry wooded ground outside the patch, in the same places every time', () => {
    const side = 65, cellM = 125, level: Level = { cells: 64, side, cellM, sizeM: 8000, cover: new Uint8Array(side * side).fill(3), deep: new Uint8Array(side * side), height: new Float32Array(side * side).fill(50) };
    for (let j = 0; j < side; j++) for (let i = 0; i < 20; i++) level.deep[j * side + i] = 9;
    const woods = new Map<number, Wood>([[3, { density: 0.02, kinds: [{ kind: 0, share: 0.7, size: 1 }, { kind: 1, share: 0.3, size: 0.8 }] }]]);
    const trees: number[][] = []; for (let gz = -25; gz < 25; gz++) for (let gx = -25; gx < 25; gx++) trees.push(...groveOf(level, woods, 1000, gx, gz));
    expect(trees.length).toBeGreaterThan(1000);
    for (const [kind, , x, y, z] of trees) {
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThanOrEqual(1000);
      expect(x).toBeGreaterThan(-4000 + 19 * cellM);
      expect(y).toBeCloseTo(countryHeight([level], x, z)!, 3);
      expect([0, 1]).toContain(kind);
    }
    expect(groveOf(level, woods, 1000, 12, 3)).toEqual(groveOf(level, woods, 1000, 12, 3));
  });
});

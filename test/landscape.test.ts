import { describe, expect, it } from 'vitest';
import { DUNE_CELL_M, DUNE_SIDE, duneField } from '../src/core/dunes.ts';
import { drainageArea, flood } from '../src/core/erosion.ts';
import { bakeGlobe } from '../src/core/globe.ts';
import { makeGrid } from '../src/core/grid.ts';
import { LANDFORMS, volcanoOf, volcanoSlope } from '../src/core/landforms.ts';
import { meander } from '../src/core/meander.ts';
import { DEFAULTS } from '../src/recipe.ts';
import { measureGlobe } from '../src/report/metrics.ts';

const N = 128;
const globe = bakeGlobe(DEFAULTS, N), numbers = measureGlobe(globe, true);

describe('an Earth-like globe', () => {
  it('stands as high as Earth: mean land near 840 m, no peak past 10 km', () => {
    expect(numbers.heightM.landMean).toBeGreaterThan(600);
    expect(numbers.heightM.landMean).toBeLessThan(1000);
    expect(numbers.landHeightPercentilesM.p50).toBeLessThan(numbers.heightM.landMean);
    expect(numbers.heightM.max).toBeGreaterThan(5000);
    expect(numbers.heightM.max).toBeLessThan(10000);
  });
  it('has a spread of landforms', () => {
    const s = numbers.landformShare;
    for (const name of ['plain', 'hills', 'mountains', 'volcano', 'canyon', 'glacial valley', 'delta', 'river plain']) expect(s[name], name).toBeGreaterThan(0);
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
    expect(LANDFORMS[globe.landform[0]]).toBeDefined();
  });
  it('has rivers as long for their basins as real ones: L = 1.78 A^0.49', () => {
    // Montgomery and Dietrich, "Channel Initiation and the Problem of Landscape Scale" (1992), over basins of every size.
    // Basins under about 40 cells are left out: their streams run side by side down single slopes, as wide as the grid.
    const grid = makeGrid(N), h = Float64Array.from(globe.height), sink = Uint8Array.from(globe.region, (v) => (v ? 0 : 1));
    const d = flood(grid, h, sink, 0), area = drainageArea(grid, d, sink, 6371e3), length = new Float64Array(grid.cells);
    const smallest = (40 * 5.1e14) / grid.cells, ratios: number[] = [];
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = d.orderLength - 1; i >= 0; i--) {
      const c = d.order[i];
      if (sink[c]) continue;
      length[d.recv[c]] = Math.max(length[d.recv[c]], length[c] + grid.nbDist[c * 8 + d.recvSlot[c]] * 6371);
      if (area[c] < smallest) continue;
      const km2 = area[c] / 1e6, x = Math.log(km2), y = Math.log(length[c]);
      sx += x; sy += y; sxx += x * x; sxy += x * y;
      ratios.push(length[c] / (1.78 * km2 ** 0.49));
    }
    const count = ratios.length;
    const exponent = (count * sxy - sx * sy) / (count * sxx - sx * sx);
    expect(count).toBeGreaterThan(300);
    expect(exponent).toBeGreaterThan(0.45);
    expect(exponent).toBeLessThan(0.6);
    expect(ratios.sort((a, b) => a - b)[count >> 1]).toBeGreaterThan(0.8);
    expect(ratios[count >> 1]).toBeLessThan(1.3);
  });
});

describe('landforms on the ground', () => {
  it('piles dunes no steeper than loose sand can stand, and high enough to be dunes', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = duneField(seed, [0.9, 0.3]);
      let steep = 0, top = 0;
      for (let j = 0; j < DUNE_SIDE; j++) for (let i = 0; i < DUNE_SIDE; i++) {
        const c = j * DUNE_SIDE + i;
        top = Math.max(top, f[c]);
        steep = Math.max(steep, Math.abs(f[c] - f[j * DUNE_SIDE + ((i + 1) & (DUNE_SIDE - 1))]) / DUNE_CELL_M);
      }
      expect(Math.atan(steep) * 57.3).toBeLessThan(36);
      expect(top).toBeGreaterThan(20);
      expect(top).toBeLessThan(320);
    }
  });
  it('winds a lowland river by 1.3 to 3 times its straight length', () => {
    const x: number[] = [], y: number[] = [];
    for (let i = 0; i <= 200; i++) { x.push(i * 8); y.push(256 + 6 * Math.sin(i * 0.3)); }
    const river = meander(x, y, 12, 1400, (_x, at) => at > 20 && at < 492, 7);
    let run = 0;
    for (let i = 1; i < river.x.length; i++) run += Math.hypot(river.x[i] - river.x[i - 1], river.y[i] - river.y[i - 1]);
    expect(run / 1600).toBeGreaterThan(1.3);
    expect(run / 1600).toBeLessThan(3.2);
  });
  it('builds cones at the angle loose ash holds and shields far flatter', () => {
    const steepest = (shield: boolean) => {
      const v = volcanoOf(5, 9, shield);
      let s = 0;
      for (let d = v.rim; d < v.reach; d += 50) s = Math.max(s, (volcanoSlope(v, d) - volcanoSlope(v, d + 50)) / 50);
      return Math.atan(s) * 57.3;
    };
    expect(steepest(false)).toBeGreaterThan(22);
    expect(steepest(false)).toBeLessThan(36);
    expect(steepest(true)).toBeLessThan(12);
  });
});

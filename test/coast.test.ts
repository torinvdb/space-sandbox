import { describe, expect, it } from 'vitest';
import { shapeCoast, spread } from '../src/core/coast.ts';
import { coastBase, coastLean } from '../src/core/region.ts';

const n = 200, cellM = 5;
function coast(bold: number, seed = 5) {
  const h = new Float64Array(n * n), coastal = new Uint8Array(n * n).fill(1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = (i - 100 + 12 * ((j % 50) / 50)) * 0.12;
  const far = shapeCoast(h, { n, cellM, seed, coastal, keepFloor: false, bold })!;
  return { h, far };
}

describe('the shape of a coast', () => {
  it('finds the distance to the nearest wanted cell', () => {
    const d = spread(20, 2, (c) => c === 45);
    expect(d[45]).toBe(0);
    expect(d[45 + 3 * 20 + 4]).toBeCloseTo(10, 9);
  });

  it('keeps land above the sea and the sea below it, and falls away from the shore', () => {
    const { h, far } = coast(0);
    let near = 0, out = 0, a = 0, b = 0;
    for (let c = 0; c < n * n; c++) {
      if (far[c] > 0) expect(h[c]).toBeGreaterThan(0); else expect(h[c]).toBeLessThan(0);
      if (far[c] < -5 && far[c] > -25) { near += h[c]; a++; }
      if (far[c] < -200 && far[c] > -260) { out += h[c]; b++; }
    }
    expect(near / a).toBeGreaterThan(-2);
    expect(near / a).toBeLessThan(-0.4);
    expect(out / b).toBeLessThan(-4);
  });

  it('has a gentle beach in the bays and cliffs on bold headlands', () => {
    const rise = (bold: number) => { let most = 0; for (const seed of [5, 6, 7]) { const { h, far } = coast(bold, seed); for (let c = 0; c < n * n; c++) if (far[c] > 10 && far[c] < 30) most = Math.max(most, h[c]); } return most; };
    expect(rise(0)).toBeLessThan(6);
    expect(rise(1)).toBeGreaterThan(rise(0) + 4);
  });

  it('ends a reef in a slope cut into ridges and sand channels, square to the shore', () => {
    const h = new Float64Array(n * n), coastal = new Uint8Array(n * n).fill(1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = i > 180 ? 5 : -4;
    const far = shapeCoast(h, { n, cellM, seed: 5, coastal, keepFloor: true, wallTo: new Float64Array(n * n).fill(-20), bold: 0 })!;
    let shallow = 0, deep = 0, a = 0, b = 0, along = 0, across = 0;
    for (let j = 0; j < n; j++) for (let i = 1; i < n - 1; i++) {
      const c = j * n + i;
      if (far[c] < -60 && far[c] > -120) { shallow += h[c]; a++; }
      if (i < 20) { deep += h[c]; b++; }
      if (far[c] <= -60) expect(h[c]).toBeLessThanOrEqual(-1.1);
    }
    expect(shallow / a).toBeGreaterThan(-6);
    expect(deep / b).toBeLessThan(-25);
    // Over the upper slope the floor goes up and down by metres from one ridge to the next, 34 m apart. In the lagoon it does not.
    const rough = (from: number, to: number) => { let most = 0; for (let j = 4; j < n - 4; j++) for (let i = 1; i < n - 1; i++) { const c = j * n + i; if (far[c] < -from && far[c] > -to) most = Math.max(most, Math.abs(h[c] - (h[c + 4 * n] + h[c - 4 * n]) / 2)); } return most; };
    along = rough(280, 420); across = rough(70, 200);
    expect(along).toBeGreaterThan(2);
    expect(across).toBeLessThan(1);
  });

  it('leaves a patch without sea alone', () => {
    const h = new Float64Array(n * n).fill(10);
    expect(shapeCoast(h, { n, cellM, seed: 5, coastal: new Uint8Array(n * n), keepFloor: false, bold: 1 })).toBeNull();
    expect(h[0]).toBe(10);
  });

  it('leans up toward the land and hands over to the globe farther out', () => {
    const inland = { cell: 0, inland: [1, 0] as [number, number] };
    expect(coastLean(0)).toBeCloseTo(0, 12);
    expect(coastBase(500, inland, 1000, 0)).toBeGreaterThan(20);
    expect(coastBase(500, inland, -1000, 0)).toBeLessThan(-10);
    expect(coastBase(500, inland, 60000, 0)).toBe(500);
    expect(coastBase(500, undefined, 0, 0)).toBe(500);
  });
});

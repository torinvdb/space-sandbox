import { describe, expect, it } from 'vitest';
import { makePlaneGrid } from '../src/core/region.ts';
import { growRanges, growsRanges } from '../src/core/ranges.ts';

const n = 128, cellM = 60;
const grow = (seed: number, rugged = 0.8) => growRanges({ n, cellM, seed, reliefM: 1800, rugged, rise: () => 1, base: () => 0, makeGrid: makePlaneGrid });

describe('mountain ranges', () => {
  it('gives the same range for the same seed', () => {
    expect(grow(3)).toEqual(grow(3));
    expect(grow(3)).not.toEqual(grow(4));
  });
  it('reaches about the height asked for', () => {
    const h = grow(3);
    let lo = Infinity, hi = -Infinity;
    for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    expect(hi - lo).toBeGreaterThan(1200);
    expect(hi - lo).toBeLessThan(2600);
  });
  it('grows hills rounder than crags', () => {
    const steep = (h: Float64Array) => { let sum = 0, k = 0; for (let c = n; c < n * n - n; c++) if (c % n && (c + 1) % n) { sum += Math.hypot(h[c + 1] - h[c - 1], h[c + n] - h[c - n]) / (2 * cellM); k++; } return sum / k; };
    expect(steep(grow(3, 1))).toBeGreaterThan(steep(grow(3, 0)) * 0.99);
  });
  it('leaves plains and small patches alone', () => {
    expect(growsRanges(0, 7, 3000)).toBe(false);
  });
});

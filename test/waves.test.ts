import { describe, expect, it } from 'vitest';
import { waveLift } from '../viewer/sim/waves.js';

const sea = { hs: 1.2, length: 40, phase: 0, dir: [1, 0] };

describe('the height of the waves at a point', () => {
  it('averages out near still water and stays within the height of the waves', () => {
    let sum = 0, high = 0;
    for (let i = 0; i < 4000; i++) { const h = waveLift(i * 0.731, i * 0.377, sea, 50); sum += h; high = Math.max(high, Math.abs(h)); }
    expect(Math.abs(sum / 4000)).toBeLessThan(0.1);
    expect(high).toBeGreaterThan(0.3);
    expect(high).toBeLessThan(1.42 * sea.hs);
  });
  it('dies away where the water is shallow, and is nothing on dry ground', () => {
    let deep = 0, shallow = 0;
    for (let i = 0; i < 500; i++) { deep = Math.max(deep, Math.abs(waveLift(i, 0, sea, 50))); shallow = Math.max(shallow, Math.abs(waveLift(i, 0, sea, 0.3))); }
    expect(shallow).toBeLessThan(deep / 3);
    expect(waveLift(3, 4, sea, 0)).toBeCloseTo(0, 12);
  });
  it('moves on without jumping', () => {
    for (let t = 0; t < 200; t++) expect(Math.abs(waveLift(5, 5, { ...sea, phase: t * 0.02 }, 50) - waveLift(5, 5, { ...sea, phase: (t + 1) * 0.02 }, 50))).toBeLessThan(0.1);
  });
});

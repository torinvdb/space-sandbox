import { describe, expect, it } from 'vitest';
import { landformMap } from '../viewer/landform.js';

const n = 41;
const field = (f: (x: number, row: number) => number) =>
  Float32Array.from({ length: n * n }, (_, i) => f(i % n - 20, Math.floor(i / n) - 20));
const centre = (data: Uint8Array, x = 0, row = 0) => {
  const i = 4 * ((20 + row) * n + 20 + x);
  return Array.from(data.slice(i, i + 4));
};

describe('ground lighting map', () => {
  it('preserves flat ground, including the four borders, and leaves heights alone', () => {
    const h = field(() => 247.5), original = h.slice();
    const map = landformMap(h, n, 5);
    expect(map.every((v, i) => v === (i % 4 === 3 ? 0 : 128))).toBe(true);
    expect(h).toEqual(original);
    expect(landformMap(h, n, 5)).toEqual(map);
  });

  it('keeps slope signs, physical scale and neutral curvature on a plane', () => {
    const ramp = (cell: number) => landformMap(field((x, row) => cell * (x + row * 0.5)), n, cell);
    const [red, green, bend, toe] = centre(ramp(5));
    expect(red).toBeLessThan(128);
    expect(green).toBeGreaterThan(128);
    expect([bend, toe]).toEqual([128, 0]);
    expect(centre(ramp(10))).toEqual(centre(ramp(5)));
  });

  it('separates crests and hollows and only marks the lower side for talus', () => {
    const valley = landformMap(field(x => 10 * Math.abs(x)), n, 5);
    const ridge = landformMap(field(x => -10 * Math.abs(x)), n, 5);
    expect(centre(valley)[2]).toBeLessThan(128);
    expect(centre(ridge)[2]).toBeGreaterThan(128);
    expect(centre(valley)[3]).toBeGreaterThan(0);
    expect(centre(ridge)[3]).toBe(0);
  });

  it('reduces normal flips on a stair-stepped river cut', () => {
    const step = (x: number, row: number) => x < Math.floor(row / 2) ? 0 : 85;
    const map = landformMap(field(step), n, 5);
    const angles = [], raw = [];
    for (let row = -12; row <= 12; row++) {
      const x = Math.floor(row / 2);
      const [r, g] = centre(map, x, row);
      angles.push(Math.atan2(g - 128, 128 - r));
      raw.push(Math.atan2(step(x, row + 1) - step(x, row - 1), step(x + 1, row) - step(x - 1, row)));
    }
    const spread = (a: number[]) => Math.max(...a) - Math.min(...a);
    expect(spread(raw)).toBeGreaterThan(0.7);
    expect(spread(angles)).toBeLessThan(0.08);
  });
});

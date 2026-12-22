import { describe, expect, it } from 'vitest';
import { CRAG_LODS, cragCells, gridIndex, pickCrags } from '../viewer/crag.js';

describe('cliffs', () => {
  // Level ground with a wall 40 m high along the middle.
  const n = 32, size = 320, height = Float32Array.from({ length: n * n }, (_, c) => (c % n < n / 2 ? 0 : 40));
  const cells = cragCells(height, n, size);
  it('are cut from every steep cell and no level one', () => {
    const columns = new Set<number>(); for (let k = 0; k < cells.length; k += 6) columns.add(cells[k]);
    expect([...columns].sort((a, b) => a - b)).toEqual([14, 15, 16]);
    expect(cells.length / 6).toBe(3 * (n - 1));
    expect(cragCells(new Float32Array(n * n), n, size).length).toBe(0);
  });
  it('are finer near the eye, and left out behind it and far away', () => {
    const at = (eye: number[], fwd: number[]) => pickCrags(cells, eye, fwd);
    const near = at([-30, 2, 0], [1, 0, 0]), drawn = near.ranges.reduce((sum, [, count]) => sum + count, 0);
    expect(near.ranges.length).toBe(CRAG_LODS.length); expect(near.data.length).toBe(drawn * 2);
    expect(near.ranges[0][1]).toBeGreaterThan(0); expect(drawn).toBeGreaterThan(50);
    expect(at([-150, 2, 0], [-1, 0, 0]).data.length).toBe(0);
    expect(at([-9000, 2, 0], [1, 0, 0]).data.length).toBe(0);
  });
  it('use every corner of their squares', () => {
    const index = gridIndex(8); expect(index.length).toBe(8 * 8 * 6); expect(new Set(index).size).toBe(81);
  });
});

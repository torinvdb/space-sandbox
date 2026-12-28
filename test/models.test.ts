import { describe, expect, it } from 'vitest';
import { buildPlant, SPARED, VERTEX_FLOATS } from '../viewer/flora.js';
import { buildBird } from '../viewer/flocks.js';
import { weld } from '../viewer/mesh.js';

const corners = (v: Float32Array) => v.length / VERTEX_FLOATS;

describe('models', () => {
  it('share corners without changing a single triangle', () => {
    for (const kind of [0, 1, 10, 19, 34]) {
      const data = buildPlant(kind, 0, 0), { vertices, index } = weld(data);
      expect(index.length).toBe(corners(data));
      expect(corners(vertices)).toBeLessThan(corners(data) / 1.3);
      let wrong = 0;
      for (let i = 0; i < index.length; i++) for (let k = 0; k < VERTEX_FLOATS; k++) if (!Object.is(vertices[index[i] * VERTEX_FLOATS + k], data[i * VERTEX_FLOATS + k])) wrong++;
      expect(wrong).toBe(0);
    }
  });
  it('take less to draw at every step away from the eye', () => {
    for (const kind of [0, 1, 10, 18, 28, 34, 57, 58]) {
      const size = [0, 1, 2].map((q) => corners(buildPlant(kind, 0, q)));
      expect(size[0]).toBeGreaterThan(size[1]);
      expect(size[1]).toBeGreaterThan(size[2]);
    }
  });
  it('halve the work of the heavy reef models without moving any part', () => {
    const box = (mesh: Float32Array) => {
      const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
      for (let i = 0; i < mesh.length; i += VERTEX_FLOATS) for (let a = 0; a < 3; a++) {
        low[a] = Math.min(low[a], mesh[i + a]);
        high[a] = Math.max(high[a], mesh[i + a]);
      }
      return [...low, ...high];
    };
    for (const kind of SPARED) {
      const full = buildPlant(kind, 0, 0), light = buildPlant(kind, 0, 3);
      expect(corners(light)).toBeLessThan(corners(full) * 0.65);
      const a = box(full), b = box(light), size = Math.max(a[3] - a[0], a[4] - a[1], a[5] - a[2]);
      a.forEach((v, k) => expect(Math.abs(v - b[k])).toBeLessThan(size * 0.05));
    }
  });
  it('give a bird seen close the wings it has at a distance', () => {
    for (const kind of [0, 1, 2, 3, 4]) {
      const [close, flock] = [-1, 0].map((q) => { const v = buildBird(kind, q); let left = 0, right = 0; for (let i = 2; i < v.length; i += VERTEX_FLOATS) { left = Math.min(left, v[i]); right = Math.max(right, v[i]); } return { v, left, right }; });
      expect(close.v.every(Number.isFinite)).toBe(true);
      expect(close.right).toBeCloseTo(-close.left, 2);
      expect(Math.abs(close.right / flock.right - 1)).toBeLessThan(0.15);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { buildPlant, LEAF_FADE, PICK_STEP, TREE_FADE, treeLevels, VERTEX_FLOATS } from '../viewer/flora.js';

const stride = VERTEX_FLOATS;

// A tube emits six vertices per side per segment. Its ring centre is
// independent of how many sides are used to draw the wood.
function ringCentre(mesh: Float32Array, sides: number, segment: number) {
  const start = segment * sides * 6 * stride;
  return [0, 1, 2].map((axis) => {
    let sum = 0;
    for (let i = 0; i < sides; i++) sum += mesh[start + i * 6 * stride + axis];
    return sum / sides;
  });
}

describe('tree geometry', () => {
  it('keeps the same trunk and first fork when the crown becomes cards', () => {
    for (const kind of [0, 1, 2, 4, 5]) {
      const near = buildPlant(kind, 0, 0), cards = buildPlant(kind, 0, 1);
      // The foot of the trunk takes 6 extra rings close up and 2 as cards.
      for (let segment = 2; segment < 10; segment++) {
        const a = ringCentre(near, 30, segment + 6), b = ringCentre(cards, 8, segment + 2);
        a.forEach((v, axis) => expect(v).toBeCloseTo(b[axis], 5));
      }
      const branch = ringCentre(near.subarray(30 * 96 * stride), 8, 2);
      const other = ringCentre(cards.subarray(8 * 72 * stride), 3, 2);
      branch.forEach((v, axis) => expect(v).toBeCloseTo(other[axis], 5));
    }
  });

  it('leaves the roots fixed and gives the outer crown more travel', () => {
    const mesh = buildPlant(0, 1, 0);
    let roots = 0, maxBend = 0, leaves = 0;
    for (let i = 0; i < mesh.length; i += stride) {
      const bend = mesh[i + 12];
      if (mesh[i + 1] <= 0) {
        expect(bend).toBe(0);
        roots++;
      }
      if (mesh[i + 11] === -20) leaves++;
      maxBend = Math.max(maxBend, bend);
    }
    expect(roots).toBeGreaterThan(0);
    expect(leaves).toBeGreaterThan(0);
    expect(maxBend).toBeGreaterThan(0.12);
    expect(maxBend).toBeLessThan(2);
  });

  it('bounds the overlap and retains both meshes through the full camera step', () => {
    expect(treeLevels(0)).toEqual([0]);
    expect(treeLevels(35)).toEqual([1]);
    expect(treeLevels(300)).toEqual([2]);
    for (let d = TREE_FADE[0] + 0.1; d < TREE_FADE[1]; d += 0.2) {
      for (const offset of [-PICK_STEP, 0, PICK_STEP]) expect(treeLevels(d + offset)).toEqual([3, 1]);
    }
    for (let d = LEAF_FADE[0] + 0.1; d < LEAF_FADE[1]; d += 0.2) {
      for (const offset of [-PICK_STEP, 0, PICK_STEP]) expect(treeLevels(d + offset)).toEqual([0, 3]);
    }
    // Past the first few metres a tree is drawn with far fewer triangles.
    for (const kind of [0, 1, 2, 4, 5]) expect(buildPlant(kind, 0, 3).length).toBeLessThan(0.62 * buildPlant(kind, 0, 0).length);
    const vertices = buildPlant(0, 0, 0).length + buildPlant(0, 0, 1).length;
    expect(vertices / (3 * stride)).toBeLessThan(67394);
  });

  it('repeats a variant exactly and gives neighbours distinct crowns', () => {
    const a = buildPlant(4, 1, 1);
    expect(a.every(Number.isFinite)).toBe(true);
    expect(Buffer.from(a.buffer).equals(Buffer.from(buildPlant(4, 1, 1).buffer))).toBe(true);
    expect(ringCentre(a, 8, 9)).not.toEqual(ringCentre(buildPlant(4, 2, 1), 8, 9));
  });

  it('keeps every far crown on a limb', () => {
    for (const kind of [0, 2, 4, 5]) for (let variant = 0; variant < 3; variant++) {
      const v = buildPlant(kind, variant, 2), wood: number[][] = [], leaves: number[][] = [];
      for (let i = 0; i < v.length; i += VERTEX_FLOATS) (v[i + 11] === -15 ? leaves : wood).push([v[i], v[i + 1], v[i + 2]]);
      // A far leaf mass is 24 triangles in a row. Its middle must sit near the end of a limb, not in open air.
      for (let i = 0; i < leaves.length; i += 72) {
        const mass = leaves.slice(i, i + 72), middle = [0, 1, 2].map((k) => mass.reduce((sum, p) => sum + p[k], 0) / mass.length);
        const size = Math.max(...mass.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2])));
        const gap = Math.min(...wood.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2])));
        expect(gap).toBeLessThan(size);
      }
    }
  });
});

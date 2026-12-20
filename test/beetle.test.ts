import { describe, expect, it } from 'vitest';
import { beetlePose, footRest, MAX_BEETLES, POSE_FLOATS } from '../viewer/beetle.js';
import { buildPlant, VERTEX_FLOATS } from '../viewer/flora.js';

function pose(t: number, speed = 0.09, radius = 0.38) {
  const p = new Float32Array(POSE_FLOATS);
  beetlePose({ x: -100, z: 55, angle: 2.4, speed, radius }, t, p);
  return p;
}

describe('beetle pose', () => {
  it('pins at least one tripod during a turn, in either direction', () => {
    for (const speed of [-0.1, 0.05]) for (const radius of [0.25, 0.65]) {
      let prev = pose(0, speed, radius);
      const swings = new Set<number>();
      for (let i = 1; i <= 240; i++) {
        const p = pose(i / 60, speed, radius);
        const moving = new Set<number>();
        for (let k = 0; k < 6; k++) {
          const j = 8 + 4 * k;
          if (p[j + 1] > 0) {
            moving.add(k % 2);
            swings.add(k);
          } else if (prev[j + 1] === 0) {
            expect(p[j]).toBe(prev[j]);
            expect(p[j + 2]).toBe(prev[j + 2]);
          }
        }
        expect(moving.size).toBeLessThanOrEqual(1);
        prev = p;
      }
      expect(swings.size).toBe(6);
    }
  });

  it('replays a seek and preserves the other pose slots', () => {
    const out = new Float32Array(MAX_BEETLES * POSE_FLOATS);
    const first = pose(12);
    out.set(first);
    beetlePose({ x: -100, z: 55, angle: 2.4, speed: 0.09, radius: 0.38 }, 13, out, POSE_FLOATS);
    expect(out.slice(0, POSE_FLOATS)).toEqual(first);
    expect(out.slice(POSE_FLOATS, 2 * POSE_FLOATS)).toEqual(pose(13));
    expect(pose(12)).toEqual(first);
  });

  it('retains the original path and leads the tangent briefly', () => {
    let max = 0, min = Infinity;
    for (let i = 0; i < 180; i++) {
      const p = pose(i / 60);
      const a = 2.4 + i / 60 * 0.09 / 0.38;
      expect(Math.hypot(p[0] + 100, p[2] - 55)).toBeCloseTo(0.38, 2);
      const lead = -Math.cos(a) * p[4] - Math.sin(a) * p[6];
      min = Math.min(min, lead);
      max = Math.max(max, lead);
    }
    expect(min).toBeCloseTo(0);
    expect(max).toBeCloseTo(Math.sin(0.19));
  });

  it('binds six legs outside the leaf tile range and caps the two mesh sizes', () => {
    for (let v = 0; v < 3; v++) {
      const mesh = buildPlant(39, v, 0);
      const feet = new Set<number>();
      expect(mesh.length / (3 * VERTEX_FLOATS)).toBeLessThan(3000);
      expect(buildPlant(39, v, 1).length / (3 * VERTEX_FLOATS)).toBe(130);
      for (let j = 0; j < mesh.length; j += VERTEX_FLOATS) {
        if (mesh[j + 11] !== -25) throw Error('Unexpected beetle tile');
        const code = mesh[j + 12];
        if (code % 2 !== 1) continue;
        const leg = Math.floor(code / 2) - 1;
        const [x, z] = footRest(leg);
        expect(mesh[j + 6]).toBeCloseTo(x);
        expect(mesh[j + 7]).toBeCloseTo(z);
        feet.add(leg);
      }
      expect(feet.size).toBe(6);
    }
  });
});

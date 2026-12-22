import { describe, expect, it } from 'vitest';
import { LEGS, dropAt, fallSpeed, layOrbWeb, letGo, reachLeg, stepWeb } from '../viewer/sim/orbweb.js';

const anchors = [[0.21, 0.19, 0], [-0.2, 0.2, 0.01], [-0.23, -0.02, 0], [-0.17, -0.24, -0.01], [0.16, -0.25, 0], [0.24, -0.03, 0.01]];
const span = (p: number[], q: number[]) => Math.hypot(...p.map((v, i) => v - q[i]));

describe('orb web', () => {
  it('hangs still under its dew and keeps its shape', () => {
    const web = layOrbWeb({ seed: 4, anchors }), start = web.pos.slice();
    for (let i = 0; i < 150; i++) stepWeb(web, 1 / 30, null, 14);
    let moved = 0, speed = 0;
    for (let i = 0; i < web.pos.length; i++) { moved = Math.max(moved, Math.abs(web.pos[i] - start[i])); speed = Math.max(speed, Math.abs(web.vel[i])); }
    expect(moved).toBeLessThan(0.02);
    expect(speed).toBeLessThan(0.01);
  });

  it('hangs the same however slowly the pictures come', () => {
    const fast = layOrbWeb({ seed: 4, anchors }), slow = layOrbWeb({ seed: 4, anchors });
    for (let i = 0; i < 90; i++) stepWeb(fast, 1 / 30, null, 14);
    for (let i = 0; i < 27; i++) stepWeb(slow, 1 / 9, null, 14);
    expect(Math.abs(fast.pos[fast.hub * 3 + 1] - slow.pos[slow.hub * 3 + 1])).toBeLessThan(5e-4);
  });

  it('sends a tremor to the hub when a drop falls, which then dies away', () => {
    const web = layOrbWeb({ seed: 4, anchors });
    web.drops.push({ link: web.links.findIndex((l) => l.kind === 'spiral' && web.pos[l.a * 3 + 1] < -0.1), share: 0.5, r: 0.0014 });
    const big = web.drops.length - 1, l = web.links[web.drops[big].link], m = (4 / 3) * Math.PI * 0.0014 ** 3 * 1000;
    web.mass[l.a] += m / 2; web.mass[l.b] += m / 2;
    for (let i = 0; i < 200; i++) stepWeb(web, 1 / 30, null, 14);
    const still = web.pos[web.hub * 3 + 1], drop = letGo(web, big)!;
    expect(drop.p[1]).toBeLessThan(-0.05);
    let most = 0; const at: number[] = [];
    for (let i = 0; i < 90; i++) { stepWeb(web, 1 / 60); at.push(web.pos[web.hub * 3 + 1] - still); most = Math.max(most, Math.abs(at[i])); }
    expect(most).toBeGreaterThan(1e-5);
    expect(letGo(web, big)).toBeNull();
    expect(dropAt(web, web.drops[0])).toHaveLength(3);
  });
});

describe('falling drops', () => {
  // Gunn and Kinzer (1949): a drop 1 mm across falls at 4.03 m/s, 2 mm at 6.49 m/s.
  it('falls as fast as measured drops', () => {
    expect(fallSpeed(0.0005)).toBeGreaterThan(4.03 * 0.93); expect(fallSpeed(0.0005)).toBeLessThan(4.03 * 1.07);
    expect(fallSpeed(0.001)).toBeGreaterThan(6.49 * 0.93); expect(fallSpeed(0.001)).toBeLessThan(6.49 * 1.07);
  });
});

describe('spider legs', () => {
  it('reach the foot with every segment at its own length and the knee raised', () => {
    for (const lengths of LEGS) for (const far of [0.4, 0.6, 0.8]) {
      const reach = lengths.reduce((a, b) => a + b, 0) * far, joints = reachLeg([0, 0, 0], [reach, 0, 0], lengths, [0, 0, 1]);
      expect(span(joints[5], [reach, 0, 0])).toBeLessThan(1e-6);
      lengths.forEach((l, i) => expect(span(joints[i], joints[i + 1])).toBeCloseTo(l, 9));
      expect(joints[1][2]).toBeGreaterThan(0);
    }
  });
});

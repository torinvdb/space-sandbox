import { describe, expect, it } from 'vitest';
import { createFlock } from '../viewer/sim/flock.js';
import type { Flock } from '../viewer/sim/flock.js';

const birds = (o = {}) => createFlock({ seed: 5, count: 40, centre: [0, 30, 0], roam: 45, speed: 12, room: 1.5, low: () => 9, high: () => 75, lands: true, ground: () => 0, ...o });
const run = (f: Flock, from: number, to: number, threats: number[][] = []) => { for (let t = from; t < to; t += 1 / 30) f.step(1 / 30, t, threats); };
const apart = (f: Flock) => f.members.map((m) => Math.min(...f.members.filter((o) => o !== m).map((o) => Math.hypot(o.x - m.x, o.y - m.y, o.z - m.z))));

describe('flocks', () => {
  it('keep together, keep apart and head the same way', () => {
    const f = birds({ lands: false }); run(f, 0, 30);
    const flying = f.members, n = flying.length, mean = [0, 0, 0];
    for (const m of flying) { const v = Math.hypot(m.vx, m.vy, m.vz); mean[0] += m.vx / v / n; mean[1] += m.vy / v / n; mean[2] += m.vz / v / n; }
    expect(Math.hypot(...mean)).toBeGreaterThan(0.75);
    const gaps = apart(f).sort((a, b) => a - b);
    expect(gaps[Math.floor(n / 2)]).toBeGreaterThan(0.6); expect(gaps[Math.floor(n / 2)]).toBeLessThan(6);
    for (const m of flying) { expect(m.y).toBeGreaterThan(5); expect(Math.hypot(m.x, m.z)).toBeLessThan(140); }
  });
  it('land to feed and take off together when someone comes near', () => {
    const f = birds(); let t = 0;
    while (t < 200 && f.members.filter((m) => m.sit).length < 36) { run(f, t, t + 1); t += 1; }
    expect(f.members.filter((m) => m.sit).length).toBeGreaterThanOrEqual(36);
    const m = f.members.find((b) => b.sit)!;
    run(f, t, t + 3, [[m.x + 4, 1.7, m.z, 15]]);
    expect(f.members.filter((b) => b.sit).length).toBe(0);
  });
  it('of fish stay between the bed and the surface', () => {
    const f = createFlock({ seed: 9, count: 50, centre: [0, -6, 0], roam: 6, speed: 1, room: 0.35, low: () => -10, high: () => -0.7, climb: 0.5 });
    run(f, 0, 40);
    for (const m of f.members) { expect(m.y).toBeGreaterThan(-11); expect(m.y).toBeLessThan(0); }
  });
});

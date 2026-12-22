import { describe, expect, it } from 'vitest';
import { CELL, createBend, SIDE } from '../viewer/sim/bend.js';

const size = (v: [number, number]) => Math.hypot(v[0], v[1]);
describe('bending plants', () => {
  it('pushes plants away from whoever stands among them, and no further than their reach', () => {
    const b = createBend();
    b.step(0.016, 0, 0, [{ x: 0, z: 0, r: 1.2, weight: 0 }]);
    const [x, z] = b.shift(0.75, 0.25);
    expect(x).toBeGreaterThan(0.1);
    expect(z).toBeGreaterThan(0);
    expect(b.shift(-0.75, 0.25)[0]).toBeLessThan(-0.1);
    expect(size(b.shift(3, 0))).toBe(0);
  });
  it('swings back past upright, then comes to rest', () => {
    const b = createBend();
    b.step(0.016, 0, 0, [{ x: 0, z: 0, r: 1.2, weight: 0 }]);
    let least = 1;
    for (let k = 0; k < 240; k++) { b.step(1 / 60, 0, 0, []); least = Math.min(least, b.shift(0.75, 0.25)[0]); }
    expect(least).toBeLessThan(-0.02);
    expect(b.awake).toBe(false);
  });
  it('leaves trodden grass flat for a while', () => {
    const b = createBend();
    b.step(0.016, 0, 0, [{ x: 0, z: 0, r: 1.2, weight: 1 }]);
    for (let k = 0; k < 300; k++) b.step(1 / 60, 0, 0, []);
    const soon = size(b.shift(0.25, 0.25));
    expect(soon).toBeGreaterThan(0.1);
    for (let k = 0; k < 300; k++) b.step(1, 0, 0, []);
    expect(size(b.shift(0.25, 0.25))).toBeLessThan(0.02);
  });
  it('stays steady through a slow frame and forgets land it has left', () => {
    const b = createBend();
    b.step(0.016, 0, 0, [{ x: 0, z: 0, r: 1.2, weight: 1 }]);
    b.step(2, 0, 0, []);
    expect(size(b.shift(0.75, 0.25))).toBeLessThan(1);
    b.step(0.016, SIDE * CELL, 0, []);
    expect(size(b.shift(0.25, 0.25))).toBe(0);
    expect(size(b.shift(SIDE * CELL + 0.25, 0.25))).toBe(0);
  });
});

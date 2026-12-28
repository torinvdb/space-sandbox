import { describe, expect, it } from 'vitest';
import { cutRills, washiness } from '../src/core/rills.ts';

const n = 160, cellM = 4;
/** A hillside that falls 0.4 m a metre, then a flat, with a little roughness to start the water off. */
function hill(steep = 0.4) {
  const h = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = Math.max(0, (j - 60) * cellM * steep) + 0.35 * Math.abs(((i * 7919 + j * 104729) % 101) / 101 - 0.5) + j * 0.04;
  return h;
}
const none = () => new Uint8Array(n * n);
const roughness = (h: Float64Array, from: number, to: number) => { let s = 0, c = 0; for (let j = from; j < to; j++) for (let i = 2; i < n - 2; i++) { s += Math.abs(h[j * n + i + 1] - 2 * h[j * n + i] + h[j * n + i - 1]); c++; } return s / c; };

describe('rills', () => {
  it('washes soil away fastest near 300 mm of rain a year, as Langbein and Schumm found', () => {
    let best = 0, most = 0;
    for (let mm = 20; mm < 2500; mm += 10) if (washiness(mm) > most) { most = washiness(mm); best = mm; }
    expect(best).toBeGreaterThan(220);
    expect(best).toBeLessThan(420);
    expect(washiness(1500)).toBeLessThan(most * 0.6);
  });
  it('cuts gullies into the slope and lays the soil down on the flat below', () => {
    const before = hill(), h = before.slice();
    const { cut, settled } = cutRills(h, n, { cellM, strength: 1, seed: 5, fixed: none() });
    expect(cut).toBeGreaterThan(0);
    expect(settled).toBeLessThanOrEqual(cut + 1e-6);
    const change = (from: number, to: number) => { let s = 0; for (let c = from * n; c < to * n; c++) s += h[c] - before[c]; return s; };
    expect(change(80, 150)).toBeLessThan(0);
    expect(change(48, 62)).toBeGreaterThan(0);
    expect(roughness(h, 80, 140)).toBeGreaterThan(roughness(before, 80, 140) * 1.2);
  });
  it('leaves level ground alone and never touches fixed cells', () => {
    const flat = new Float64Array(n * n).fill(3), was = flat.slice();
    cutRills(flat, n, { cellM, strength: 1, seed: 5, fixed: none() });
    expect(flat).toEqual(was);
    const h = hill(), before = h.slice(), fixed = none();
    for (let c = 90 * n; c < 100 * n; c++) fixed[c] = 1;
    cutRills(h, n, { cellM, strength: 1, seed: 5, fixed });
    for (let c = 90 * n; c < 100 * n; c++) expect(h[c]).toBe(before[c]);
  });
  it('gives the same gullies from the same seed', () => {
    const a = hill(), b = hill();
    cutRills(a, n, { cellM, strength: 0.7, seed: 9, fixed: none() });
    cutRills(b, n, { cellM, strength: 0.7, seed: 9, fixed: none() });
    expect(a).toEqual(b);
  });
});

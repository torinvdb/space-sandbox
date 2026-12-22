import { describe, expect, it } from 'vitest';
import { NX, NY, createGlobalWeather, holds, solveStream, windBelts } from '../viewer/sim/globalweather.js';

/** An all-sea world, warm at the equator and cold at the poles. */
function maps() {
  const make = (f: (lat: number) => number) => Float32Array.from({ length: NX * NY }, (_, c) => f(-Math.PI / 2 + ((Math.floor(c / NX) + 0.5) * Math.PI) / NY));
  return { temp: make((lat) => 28 - 50 * Math.sin(lat) ** 2), swing: make((lat) => 8 * Math.sin(lat) ** 2), water: make(() => 1), height: make(() => 0), rain: make(() => 1000) };
}
const world = (seed: string, dayHours = 24) => createGlobalWeather({ radiusKm: 6371, dayHours, seed, hasSea: true, wetness: 1, maps: maps() });
const rms = (a: ArrayLike<number>) => Math.sqrt(Array.from(a).reduce((s, x) => s + x * x, 0) / a.length);

describe('global weather', () => {
  it('puts the edge of the trade winds at 30 degrees on Earth and nearer the pole on slow worlds', () => {
    const e = windBelts(6371, 24);
    expect(e.hadleyDeg).toBeCloseTo(30, 0);
    expect(e.cells).toBe(3);
    expect(windBelts(6371, 240).cells).toBe(1);
    expect(windBelts(6371, 9).cells).toBeGreaterThan(3);
  });
  it('holds about 7% more vapour for each degree of warming', () => {
    expect(holds(16) / holds(15)).toBeGreaterThan(1.06);
    expect(holds(16) / holds(15)).toBeLessThan(1.075);
  });
  it('inverts vorticity: a spherical harmonic comes back over -l(l+1)', () => {
    const vort = new Float64Array(NX * NY), psi = new Float64Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const lat = -Math.PI / 2 + ((j + 0.5) * Math.PI) / NY;
      vort[j * NX + i] = Math.cos(lat) ** 3 * Math.cos((3 * 2 * Math.PI * i) / NX);
    }
    solveStream(vort, psi);
    for (const j of [20, 32, 45]) expect(psi[j * NX] / vort[j * NX]).toBeCloseTo(-1 / 12, 2);
  });
  it('replays the same weather from the same seed, and other weather from another', () => {
    const run = (seed: string) => { const w = world(seed); w.reset(0, 2); return Array.from(w.fields.low); };
    const a = run('one');
    expect(run('one')).toEqual(a);
    expect(run('two')).not.toEqual(a);
  });
  it('blows at believable speeds and stays finite', () => {
    for (const day of [9, 24]) {
      const w = world('steady', day);
      w.reset(0, 12);
      expect(rms(w.fields.u)).toBeGreaterThan(3);
      expect(rms(w.fields.u)).toBeLessThan(25);
      expect(Math.max(...Array.from(w.fields.v).map(Math.abs))).toBeLessThan(70);
    }
  });
  it('turns lows anticlockwise in the north and clockwise in the south', () => {
    const w = world('spin');
    w.reset(0, 6);
    // Rising, raining air sits in lows: vorticity there has the sign of the hemisphere.
    let north = 0, south = 0;
    for (let c = 0; c < NX * NY; c++) {
      const j = Math.floor(c / NX);
      if (j > 40 && j < 58) north += w.fields.zeta[c] * w.fields.rain[c]; else if (j > 5 && j < 23) south += w.fields.zeta[c] * w.fields.rain[c];
    }
    expect(north).toBeGreaterThan(0);
    expect(south).toBeLessThan(0);
  });
  it('keeps tropical cyclones over warm sea and off the equator', () => {
    const w = world('storms');
    w.reset(0.6, 2);
    let seen = 0;
    for (let k = 0; k < 400; k++) { w.step(); for (const c of w.cyclones) { seen++; expect(Math.abs(c.lat)).toBeGreaterThan(0.05); expect(c.wind).toBeLessThan(95); } }
    expect(seen).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import { airOf, airTables, scaleAir, skyColour, transmittance } from '../viewer/sim/air.js';
import { magneticField } from '../viewer/sim/magnetic.js';
import { soundSpeed } from '../viewer/sound.js';

const deg = Math.PI / 180;
const prepare = (o: Parameters<typeof airOf>[0]) => { const air = airOf(o), a = scaleAir(air); return { air, a, t: airTables(a) }; };
const earth = prepare({}), mars = prepare({ kind: 'thin', gravity: 3.72, kelvin: 210, radiusKm: 3390 });

describe('air', () => {
  it('matches the measured height and optical depth of Earth air', () => {
    // Scale height 8.4 km at 288 K. Rayleigh depth 0.0973 at 550 nm (Bodhaine et al. 1999).
    expect(earth.air.height).toBeGreaterThan(8300);
    expect(earth.air.height).toBeLessThan(8600);
    expect(earth.air.rayleigh[1] * earth.air.height).toBeCloseTo(0.0973, 2);
  });
  it('scatters blue light about (680/440)^4 times as much as red', () => {
    expect(earth.air.rayleigh[2] / earth.air.rayleigh[0]).toBeGreaterThan(5.6);
    expect(earth.air.rayleigh[2] / earth.air.rayleigh[0]).toBeLessThan(6.2);
  });
  it('gives Mars its 11 km scale height', () => {
    expect(mars.air.height / 1000).toBeGreaterThan(10);
    expect(mars.air.height / 1000).toBeLessThan(11.5);
  });
  it('has a blue noon sky and a red sunset on Earth', () => {
    const noon = skyColour(earth.a, earth.t, { elevation: 90 * deg, sunElevation: 60 * deg });
    const dusk = skyColour(earth.a, earth.t, { elevation: 4 * deg, azimuth: 3 * deg, sunElevation: 1 * deg });
    expect(noon[2]).toBeGreaterThan(noon[0] * 3);
    expect(dusk[0]).toBeGreaterThan(dusk[2] * 3);
  });
  it('has a tan noon sky and a blue glow round the setting sun on Mars', () => {
    const noon = skyColour(mars.a, mars.t, { elevation: 45 * deg, azimuth: Math.PI, sunElevation: 60 * deg });
    const dusk = skyColour(mars.a, mars.t, { elevation: 4 * deg, azimuth: 3 * deg, sunElevation: 1 * deg });
    expect(noon[0]).toBeGreaterThan(noon[2]);
    expect(dusk[2]).toBeGreaterThan(dusk[0]);
  });
  it('lets most sunlight through at noon and reddens it at the horizon', () => {
    const high = transmittance(earth.a, earth.t.transmit, 0, 1), low = transmittance(earth.a, earth.t.transmit, 0, Math.sin(1 * deg));
    expect(high[1]).toBeGreaterThan(0.8);
    expect(low[0] / low[2]).toBeGreaterThan(10);
  });
  it('carries sound at 340 m/s on Earth and about 240 m/s on Mars', () => {
    expect(soundSpeed(earth.air.mass, 288)).toBeCloseTo(340, -1);
    // Perseverance measured about 240 m/s for low notes (Maurice et al. 2022).
    expect(Math.abs(soundSpeed(mars.air.mass, 240, 1.3) - 240)).toBeLessThan(12);
  });
});

describe('magnetic field', () => {
  it('gives Earth its field and an aurora ring near 67 degrees', () => {
    const m = magneticField({ coreKm: 3480, coreDensity: 10900, radiusKm: 6371, dayHours: 24 });
    expect(m.moment).toBeCloseTo(1, 2);
    expect(m.equatorMicrotesla).toBeCloseTo(31, 0);
    expect(m.ovalLat / deg).toBeGreaterThan(64);
    expect(m.ovalLat / deg).toBeLessThan(69);
  });
  it('fades on a world that hardly turns', () => {
    const venus = magneticField({ coreKm: 3200, coreDensity: 10700, radiusKm: 6052, dayHours: 5832 });
    expect(venus.moment).toBeLessThan(0.001);
  });
});

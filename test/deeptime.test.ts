import { describe, expect, it } from 'vitest';
import { bakeGlobe } from '../src/core/globe.ts';
import { DEFAULTS, validateRecipe } from '../src/recipe.ts';
import { climateBiome, deepHistory, iceVolume, orbitAt, summerSun, warmDays } from '../viewer/sim/deeptime.js';

describe('ice ages', () => {
  it("matches Earth's orbit today", () => {
    const now = orbitAt(0);
    // 1950: eccentricity 0.01672, tilt 23.45 degrees, perihelion 102 degrees from the March equinox (Berger 1978).
    expect(now.eccentricity).toBeCloseTo(0.0167, 2);
    expect(now.tiltDeg).toBeGreaterThan(23.4); expect(now.tiltDeg).toBeLessThan(23.5);
    expect((((now.perihelion * 180) / Math.PI - 180) % 360 + 360) % 360).toBeCloseTo(102, -1);
    // Midsummer sunlight at 65 N is about 480 W/m2 today, and was about 45 W/m2 stronger 11,000 years ago.
    expect(summerSun(now)).toBeGreaterThan(470); expect(summerSun(now)).toBeLessThan(490);
    expect(summerSun(orbitAt(-11000)) - summerSun(now)).toBeGreaterThan(35);
  });
  it('keeps the tilt within its real range over 400,000 years', () => {
    let low = 90, high = 0;
    for (let y = 0; y <= 400000; y += 1000) { const t = orbitAt(-y).tiltDeg; low = Math.min(low, t); high = Math.max(high, t); }
    expect(low).toBeGreaterThan(21.8); expect(high).toBeLessThan(24.8);
    expect(high - low).toBeGreaterThan(1.8);
  });
  it('puts the last glacial maximum near 21,000 years ago and a warm spell now', () => {
    const v = iceVolume(60000), top = v.reduce((a, b) => (b.ice > a.ice ? b : a));
    expect(top.year).toBeGreaterThan(-26000); expect(top.year).toBeLessThan(-15000);
    expect(v[v.length - 1].ice).toBe(0);
  });
  it('counts degree days', () => {
    expect(warmDays(10, 5)).toBeCloseTo(3650, 5);
    expect(warmDays(-10, 5)).toBe(0);
    expect(warmDays(0, 10)).toBeCloseTo((365 * 10) / Math.PI, 5);
  });
  it('ends at the baked planet, with more ice and a lower sea in the cold', () => {
    const recipe = validateRecipe({ ...DEFAULTS, id: 'past', seed: 'first-light' }).recipe!, globe = bakeGlobe(recipe, 64);
    const h = deepHistory(globe, 64, { radiusKm: recipe.radiusKm, years: 60000, side: 32 }), cells = 6 * 32 * 32, last = h.frames.length - 1;
    expect(h.biome.slice(last * cells)).toEqual(h.today);
    expect(h.frames[last].seaDrop).toBe(0);
    const cold = h.frames.reduce((a, b) => (b.seaDrop > a.seaDrop ? b : a));
    // Earth's sea stood 120 to 134 m lower (Lambeck and others 2014). Worlds with less polar land hold less ice.
    expect(cold.seaDrop).toBeGreaterThan(20); expect(cold.seaDrop).toBeLessThan(200);
    // Ice covered 25% of Earth's land then and covers 10% now. The melt lags the warming by thousands of years.
    expect(cold.iceShare).toBeGreaterThan(h.frames[last].iceShare * 1.2);
    expect(cold.year).toBeGreaterThan(-22000);
  }, 60000);
  it('names biomes as the generator does', () => {
    expect(climateBiome(27, 1, 2500, 100)).toBe(8); expect(climateBiome(27, 5, 60, 100)).toBe(6); expect(climateBiome(-20, 10, 300, 100)).toBe(1); expect(climateBiome(10, 9, 900, 100)).toBe(4);
  });
});

import { describe, expect, it } from 'vitest';
import { bakeGlobe } from '../src/core/globe.ts';
import { measureGlobe } from '../src/report/metrics.ts';
import { DEFAULTS, validateRecipe } from '../src/recipe.ts';
import { hashGlobe } from '../src/store.ts';

const N = 64;

describe('recipe', () => {
  it('fills defaults and reports them', () => {
    const r = validateRecipe({ id: 'a', seed: 'x' });
    expect(r.errors).toEqual([]);
    expect(r.recipe?.radiusKm).toBe(DEFAULTS.radiusKm);
    expect(r.defaulted).toContain('oceanFraction');
  });
  it('rejects unknown fields, bad ranges and a sea without air', () => {
    expect(validateRecipe({ oceans: 1 }).errors[0]).toMatch(/Unknown field/);
    expect(validateRecipe({ oceanFraction: 2 }).errors[0]).toMatch(/allowed range/);
    expect(validateRecipe({ atmosphere: 'none' }).errors[0]).toMatch(/no atmosphere/);
  });
});

describe('globe', () => {
  it('bakes the same world twice', () => {
    expect(hashGlobe(bakeGlobe(DEFAULTS, N))).toEqual(hashGlobe(bakeGlobe(DEFAULTS, N)));
  });
  it('matches the recorded hash, so a change in output is never silent', () => {
    // If this fails after an intended change to the generator, update the hash
    // and say so in the change description. If it fails on a new machine with
    // no code change, that is a determinism bug.
    expect(hashGlobe(bakeGlobe(DEFAULTS, N)).height).toBe('9c7ec90ec672ef5318a7fad2b8233ef465ba25328dc64e4e32f2c3b14567e9ae');
  });
  it('gives a different world for a different seed', () => {
    const other = { ...DEFAULTS, seed: 'another' };
    expect(hashGlobe(bakeGlobe(other, N)).height).not.toBe(hashGlobe(bakeGlobe(DEFAULTS, N)).height);
  });
  it('puts the asked share of the surface under sea', () => {
    for (const oceanFraction of [0.2, 0.68, 0.9]) {
      const m = measureGlobe(bakeGlobe({ ...DEFAULTS, oceanFraction }, N), true);
      expect(Math.abs(1 - m.landFraction - oceanFraction)).toBeLessThan(0.02);
    }
  });
  it('makes a dry airless world bare rock with no rain', () => {
    const recipe = { ...DEFAULTS, oceanFraction: 0, atmosphere: 'none' as const, wetness: 0 };
    const m = measureGlobe(bakeGlobe(recipe, N), false);
    expect(m.biomeShare).toEqual({ 'bare rock': 1 });
    expect(m.rainMm.max).toBe(0);
  });
  it('carves rivers, so some cells drain a large area', () => {
    const m = measureGlobe(bakeGlobe(DEFAULTS, N), true);
    expect(m.water.largestBasinKm2).toBeGreaterThan(500000);
  });
  it('has no step at cube face edges', () => {
    // The mean height step across face edges must be close to the step inside faces.
    const g = bakeGlobe({ ...DEFAULTS, oceanFraction: 0, atmosphere: 'none' as const, wetness: 0 }, N);
    let inside = 0, insideCount = 0, across = 0, acrossCount = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N - 1; i++) { inside += Math.abs(g.height[4 * N * N + j * N + i + 1] - g.height[4 * N * N + j * N + i]); insideCount++; }
      // +Z face, last column, meets +X face, first column.
      across += Math.abs(g.height[4 * N * N + j * N + N - 1] - g.height[0 * N * N + j * N + 0]); acrossCount++;
    }
    expect(across / acrossCount).toBeLessThan(2.5 * (inside / insideCount));
  });
  it('maps the sea floor: shelves, deep plains and coral in warm shallows', () => {
    const m = measureGlobe(bakeGlobe(DEFAULTS, N), true);
    expect(m.seabedShare['abyssal plain']).toBeGreaterThan(0.1);
    expect(m.seabedShare['continental shelf'] ?? 0).toBeGreaterThan(0);
    expect(m.seabedShare['coral reef'] ?? 0).toBeGreaterThan(0);
  });
  it('bakes a very hot world to scorched rock and molten lowlands', () => {
    const recipe = { ...DEFAULTS, oceanFraction: 0, wetness: 0, equatorTempC: 700, poleTempC: 640, atmosphere: 'thick' as const };
    const m = measureGlobe(bakeGlobe(recipe, N), false);
    expect(Object.keys(m.biomeShare).sort()).toEqual(['molten', 'scorched']);
  });
  it('numbers land masses from the largest down', () => {
    const m = measureGlobe(bakeGlobe(DEFAULTS, N), true);
    expect(m.regions[0].id).toBe(1);
    expect(m.regions[0].areaKm2).toBeGreaterThanOrEqual(m.regions[1].areaKm2);
  });
});

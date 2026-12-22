import { describe, expect, it } from 'vitest';
import { buildSystem, makeStar, SYSTEM_DEFAULTS, validateSystemRecipe } from '../src/core/system.ts';
import { validateRecipe } from '../src/recipe.ts';
import { G, Sim, SUN_EARTH_MASSES, period } from '../viewer/sim/orbit.js';

const recipe = { ...SYSTEM_DEFAULTS, id: 'test', seed: 'willow-2', starMass: 1 };

describe('system', () => {
  it('builds the same system twice', () => {
    expect(JSON.stringify(buildSystem(recipe))).toBe(JSON.stringify(buildSystem(recipe)));
  });
  it('gives a Sun-like star the Sun\'s numbers', () => {
    const star = makeStar(1);
    expect(star.luminosity).toBeCloseTo(1, 5);
    expect(star.temperatureK).toBe(5772);
    expect(star.spectralClass).toBe('G');
  });
  it('puts a temperate world with a sea in the habitable zone', () => {
    const s = buildSystem(recipe);
    const mild = s.bodies.filter((b) => b.parent === 'star' && b.world && b.world.oceanFraction > 0 && b.surfaceK > 278 && b.surfaceK < 300);
    expect(mild.length).toBeGreaterThan(0);
  });
  it('makes a valid planet recipe for every rocky body', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      for (const b of buildSystem({ ...recipe, seed, starMass: 0 }).bodies) {
        if (b.world) expect(validateRecipe(b.world).errors).toEqual([]);
      }
    }
    // Five systems solve every interior: a few seconds on a slow machine.
  }, 30000);
  it('keeps planets at least 9 mutual Hill radii apart', () => {
    const s = buildSystem(recipe);
    const planets = s.bodies.filter((b) => b.parent === 'star');
    const star = s.star.massSun * SUN_EARTH_MASSES;
    for (let i = 1; i < planets.length; i++) {
      const [p, q] = [planets[i - 1], planets[i]];
      const hill = ((p.orbit.a + q.orbit.a) / 2) * Math.cbrt((p.massEarth + q.massEarth) / (3 * star));
      expect(q.orbit.a - p.orbit.a).toBeGreaterThan(8.9 * hill);
    }
  });
  it('rejects unknown fields and brown dwarfs', () => {
    expect(validateSystemRecipe({ kind: 'system', suns: 2 }).errors[0]).toMatch(/Unknown field/);
    expect(validateSystemRecipe({ kind: 'system', starMass: 0.05 }).errors[0]).toMatch(/brown dwarf/);
  });
});

describe('orbits', () => {
  it('brings a planet back to its start after one period on rails', () => {
    const s = buildSystem(recipe);
    const sim = new Sim(s);
    const b = s.bodies[0];
    const start = [...sim.bodies[1].pos];
    sim.advance(period(b.orbit, G * (s.star.massSun * SUN_EARTH_MASSES + b.massEarth)));
    expect(Math.hypot(...sim.bodies[1].pos.map((v, k) => v - start[k]))).toBeLessThan(1e-9);
  });
  it('runs orbits the way worlds spin, eastward about the up axis', () => {
    const sim = new Sim(buildSystem(recipe));
    for (const b of sim.bodies.filter((x) => x.parent === 'star' && !x.id.startsWith('comet'))) {
      expect(b.pos[2] * b.vel[0] - b.pos[0] * b.vel[2]).toBeGreaterThan(0);
    }
  });
  it('conserves energy under gravity to one part in ten thousand over a year', () => {
    const sim = new Sim(buildSystem(recipe));
    sim.setMode('gravity');
    const e0 = sim.energy();
    sim.advance(1);
    expect(Math.abs((sim.energy() - e0) / e0)).toBeLessThan(1e-4);
  });
});

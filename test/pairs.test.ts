import { describe, expect, it } from 'vitest';
import { closestRoundBoth, warmingLight, widestRoundOne } from '../src/core/companion.ts';
import { SYSTEM_DEFAULTS, buildSystem, validateSystemRecipe, type SystemRecipe } from '../src/core/system.ts';
import { G, SUN_EARTH_MASSES, Sim, centreMass, period } from '../viewer/sim/orbit.js';
import { secondSun } from '../viewer/sim/starlight.js';

const make = (over: Partial<SystemRecipe>) => buildSystem({ ...SYSTEM_DEFAULTS, id: 'pair', starMass: 1, comets: 4, ...over });
const planets = (s: ReturnType<typeof make>) => s.bodies.filter((b) => b.parent === 'star');

describe('stable orbits by two stars', () => {
  it('matches Kepler-16, whose planet circles just outside the limit', () => {
    // Doyle et al. (2011): 0.6897 and 0.2026 Suns, 0.2243 AU apart, e 0.159, planet at 0.7048 AU.
    const limit = 0.2243 * closestRoundBoth(0.2026 / 0.8923, 0.159);
    expect(limit).toBeGreaterThan(0.62);
    expect(limit).toBeLessThan(0.7048);
  });
  it('matches Alpha Centauri A, where planets last to about 2.8 AU', () => {
    expect(23.4 * widestRoundOne(0.907 / (1.1 + 0.907), 0.52)).toBeCloseTo(2.8, 0);
  });
  it('gives the 41 day period of Kepler-16 A and B', () => {
    const orbit = { a: 0.22431, e: 0.15944, inclinationDeg: 0, nodeDeg: 0, periapsisDeg: 0, meanAnomalyDeg: 0 };
    expect(period(orbit, G * 0.89225 * SUN_EARTH_MASSES) * 365.25).toBeCloseTo(41.08, 1);
  });
});

describe('systems with two stars', () => {
  const seeds = ['a', 'b', 'c'];
  it('changes nothing for a single star', () => {
    const one = make({});
    expect(one.companion).toBeNull();
    expect(make({ companionMass: 0.5, companionAu: 3 }).bodies).toEqual(one.bodies);
  });
  it('keeps every planet of a close pair outside the limit, with a temperate one', () => {
    for (const seed of seeds) {
      const s = make({ seed, companion: 'close', planets: 7 }), list = planets(s);
      expect(list.length).toBe(7);
      for (const p of list) expect(p.orbit.a).toBeGreaterThan(s.companion!.stableAu);
      expect(list.some((p) => p.surfaceK > 278 && p.surfaceK < 300 && p.orbit.a > s.zones.habitableInner * 0.9 && p.orbit.a < s.zones.habitableOuter * 1.1)).toBe(true);
    }
  });
  it('keeps every planet of a wide pair inside the limit', () => {
    for (const seed of seeds) {
      const s = make({ seed, companion: 'wide', planets: 7 }), list = planets(s);
      expect(list.length).toBe(7);
      for (const p of list) expect(p.orbit.a).toBeLessThan(s.companion!.stableAu);
      for (const c of s.comets) expect(c.orbit.a * (1 + c.orbit.e)).toBeLessThan(s.companion!.stableAu);
    }
  });
  it('strips outer planets when the recipe puts the second star near', () => {
    const s = make({ companion: 'wide', companionAu: 20, planets: 9 });
    expect(planets(s).length).toBeLessThan(9);
    expect(planets(s).length).toBeGreaterThan(0);
    for (const p of planets(s)) expect(p.orbit.a).toBeLessThanOrEqual(s.companion!.stableAu);
  });
  it('adds the light of both stars', () => {
    const s = make({ companion: 'close', companionMass: 1 });
    expect(warmingLight(s.star, s.companion, 1)).toBeCloseTo(2, 5);
    const far = make({ companion: 'wide', companionMass: 1, companionAu: 100 });
    expect(warmingLight(far.star, far.companion, 1)).toBeGreaterThan(1.0001);
    expect(warmingLight(far.star, far.companion, 1)).toBeLessThan(1.0002);
  });
  it('explains recipes that cannot work', () => {
    const errors = (r: object) => validateSystemRecipe({ kind: 'system', ...r }).errors.join(' ');
    expect(errors({ companion: 'both' })).toContain('none, close, wide');
    expect(errors({ companion: 'close', centre: 'black hole' })).toContain('needs a star');
    expect(errors({ companion: 'wide', starMass: 1, companionMass: 2 })).toContain('heavier star');
    expect(errors({ companion: 'wide', companionMass: 0.02 })).toContain('brown dwarf');
  });
});

describe('two stars in motion', () => {
  it('balances a close pair about a fixed point', () => {
    const s = make({ companion: 'close' }), sim = new Sim(s), [a, b] = [sim.bodies[0], sim.bodies[sim.index.get('star2')!]];
    sim.advance(0.37);
    for (let k = 0; k < 3; k++) expect(Math.abs(a.pos[k] * a.mass + b.pos[k] * b.mass)).toBeLessThan(1e-9 * a.mass);
    expect(centreMass(s)).toBeCloseTo(a.mass + b.mass, 6);
  });
  it('holds the planets of a close and a wide pair under full gravity', () => {
    for (const companion of ['close', 'wide'] as const) {
      const s = make({ companion, planets: 3, moons: 0, comets: 0, seed: 'steady' }), sim = new Sim(s);
      sim.setMode('gravity');
      const before = sim.energy(), first = planets(s)[0];
      let lo = Infinity, hi = 0;
      for (let i = 0; i < 200; i++) {
        sim.advance(0.05);
        const p = sim.bodies[sim.index.get(first.id)!].pos, c = sim.anchor('star').pos, r = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
        lo = Math.min(lo, r); hi = Math.max(hi, r);
      }
      expect(lo).toBeGreaterThan(first.orbit.a * 0.75);
      expect(hi).toBeLessThan(first.orbit.a * 1.3);
      expect(Math.abs(sim.energy() / before - 1)).toBeLessThan(1e-3);
    }
  });
});

describe('the second sun in the sky', () => {
  it('swings no further from the first than the pair allows, and adds its share of light', () => {
    const s = make({ companion: 'close', companionMass: 0.7 }), c = planets(s)[2], most = (s.companion!.orbit.a * 1.3) / (c.orbit.a * 0.9);
    let widest = 0;
    for (let t = 0; t < 1; t += 0.01) {
      const two = secondSun(s, c, t)!;
      widest = Math.max(widest, Math.abs(two.east));
      expect(two.light / (s.companion!.luminosity / s.star.luminosity)).toBeGreaterThan(0.4);
    }
    expect(widest).toBeLessThan(Math.asin(Math.min(1, most)));
    expect(widest).toBeGreaterThan(most * 0.3);
    expect(secondSun(make({}), c, 0)).toBeNull();
  });
});

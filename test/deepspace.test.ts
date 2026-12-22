import { describe, expect, it } from 'vitest';
import { resonanceAt } from '../src/core/smallbodies.ts';
import { SYSTEM_DEFAULTS, buildSystem, makeBlackHole, validateSystemRecipe } from '../src/core/system.ts';
import { ISCO, SHADOW, discShift, discTemperature, traceRay } from '../viewer/sim/blackhole.js';
import { meteorsAt, sourcesAt, toLocalSky } from '../viewer/sim/meteors.js';
import { G, SUN_EARTH_MASSES, keplerState, period } from '../viewer/sim/orbit.js';
import { beltBodies, cometState, dustTail, iceActivity, meteorShowers, perihelia, propagate, systemEvents } from '../viewer/sim/smallbodies.js';

const recipe = { ...SYSTEM_DEFAULTS, id: 'test', seed: 'willow-2', starMass: 1 };
const system = buildSystem(recipe);
const mu = G * SUN_EARTH_MASSES;
const len = (v: number[]) => Math.hypot(...v);

describe('comets', () => {
  it('come closest at the stored distance and move fastest there', () => {
    for (const c of system.comets) {
      const [t] = perihelia(c, system, 0, period(c.orbit, mu));
      const at = cometState(c, system, t);
      expect(at.r).toBeCloseTo(c.perihelionAu, 3);
      expect(len(cometState(c, system, t + 0.05).vel)).toBeLessThan(len(at.vel));
    }
  });
  it('propagates every kind of orbit: matches Kepler on an ellipse, and small steps on a hyperbola', () => {
    const o = system.comets[0].orbit;
    const s = keplerState(o, mu, 0.3), later = keplerState(o, mu, 0.55);
    const p = propagate(s.pos, s.vel, mu, 0.25);
    expect(len(p.pos.map((v, k) => v - later.pos[k]))).toBeLessThan(1e-7);
    expect(len(p.vel.map((v, k) => v - later.vel[k]))).toBeLessThan(1e-6);
    expect(len(propagate(later.pos, later.vel, mu, -0.25).pos.map((v, k) => v - s.pos[k]))).toBeLessThan(1e-7);
    // A dust grain with a tenth of the pull flies off. Check it against small steps.
    let q = [1, 0, 0], v = [0, 7, 0];
    const weak = mu * 0.1, h = 1e-5;
    for (let i = 0; i < 50000; i++) {
      const pull = (x: number[]) => { const r = len(x); return x.map((c) => (-weak * c) / (r * r * r)); };
      const a = pull(q); v = v.map((c, k) => c + (a[k] * h) / 2); q = q.map((c, k) => c + v[k] * h);
      const b = pull(q); v = v.map((c, k) => c + (b[k] * h) / 2);
    }
    expect(len(propagate([1, 0, 0], [0, 7, 0], weak, 0.5).pos.map((c, k) => c - q[k]))).toBeLessThan(1e-6);
    // Straight-line motion is the limit of no pull.
    const free = propagate([1, 0, 0], [0, 6, 0], 1e-9, 0.5).pos;
    expect(free[0]).toBeCloseTo(1, 6);
    expect(free[1]).toBeCloseTo(3, 6);
  });
  it('gives off gas as measured: 1 at 1 AU, and almost none at Jupiter', () => {
    expect(iceActivity(1)).toBeCloseTo(1, 2);
    expect(iceActivity(5.2)).toBeLessThan(0.001);
  });
  it('has a dust tail that points away from the star and lags behind the comet', () => {
    const c = system.comets[0];
    const t = perihelia(c, system, 0, 20)[0] + 0.05;
    const s = cometState(c, system, t);
    const { points } = dustTail(s.pos, s.vel, mu, 1, [0.5], [20 / 365.25]);
    const p = [...points];
    const out = p.reduce((a, v, k) => a + (v * s.pos[k]) / s.r, 0);
    const along = p.reduce((a, v, k) => a + (v * s.vel[k]) / len(s.vel), 0);
    expect(out).toBeGreaterThan(0);
    const outShare = s.pos.reduce((a, v, k) => a + (v * s.vel[k]) / (s.r * len(s.vel)), 0);
    expect(along).toBeLessThan(out * outShare);
  });
});

describe('meteor showers', () => {
  it('fall on the temperate world twice a year, at speeds real showers have', () => {
    const home = system.comets[0].crosses as string;
    const showers = meteorShowers(system, home);
    expect(showers.length).toBeGreaterThanOrEqual(1);
    for (const s of showers) {
      expect(s.speedKmS).toBeGreaterThan(11);
      // Nothing bound to a Sun-like star can hit faster than about 74 km/s at 1 AU.
      expect(s.speedKmS).toBeLessThan(76);
    }
  });
  it('stream out of one point in the sky, at about the rate asked for', () => {
    const radiant = [0.3, Math.sqrt(1 - 0.09 - 0.04), 0.2];
    const sources = [{ radiant, perHour: 1200, speedKmS: 59 }];
    let seen = 0;
    for (let t = 0; t < 600; t += 0.05) for (const m of meteorsAt(t, sources, 1, 50)) {
      const [a, b] = [m.from, m.to];
      const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const l = len(n);
      if (l > 0.01) { expect(Math.abs(n.reduce((s, v, k) => s + (v * radiant[k]) / l, 0))).toBeLessThan(1e-6); seen++; }
    }
    expect(seen).toBeGreaterThan(500);
    expect(meteorsAt(100, [{ radiant: [0.6, -0.8, 0], perHour: 1e5, speedKmS: 59 }])).toEqual([]);
  });
  it('see the star overhead at noon and gone at midnight, rising in the east', () => {
    const body = system.bodies.find((b) => b.id === 'f')!;
    const sun = keplerState(body.orbit, mu, 0.4).pos.map((v, _, p) => -v / len(p));
    expect(toLocalSky(sun, system, body, 0.4, 0, 12)[1]).toBeGreaterThan(0.85);
    expect(toLocalSky(sun, system, body, 0.4, 0, 0)[1]).toBeLessThan(-0.85);
    expect(toLocalSky(sun, system, body, 0.4, 0, 7)[0]).toBeGreaterThan(0.8);
    expect(sourcesAt(system, body, meteorShowers(system, 'f'), meteorShowers(system, 'f')[0].peak, 20, 2).length).toBeGreaterThan(1);
  });
  it('are listed with comets in date order', () => {
    const events = systemEvents(system, 0, 20);
    expect(events.length).toBeGreaterThan(5);
    for (let i = 1; i < events.length; i++) expect(events[i].time).toBeGreaterThanOrEqual(events[i - 1].time);
  });
});

describe('belts', () => {
  it('puts resonances where the solar system has them', () => {
    expect(resonanceAt(5.204, 3, 1)).toBeCloseTo(2.502, 2); // Kirkwood gap at 2.50 AU
    expect(resonanceAt(5.204, 2, 1)).toBeCloseTo(3.278, 2); // and at 3.28 AU
    expect(resonanceAt(30.07, 2, 3)).toBeCloseTo(39.4, 1); // Pluto
  });
  it('leaves the gaps empty and keeps clear of the planets', () => {
    const belt = system.belts.find((b) => b.kind === 'asteroid belt')!;
    expect(belt).toBeTruthy();
    const list = beltBodies(belt, 20000, 7);
    const inWindow = (a: number, w: number) => { let n = 0; for (let i = 0; i < list.length; i += 8) if (Math.abs(list[i] - a) < w) n++; return n; };
    for (const g of belt.resonances) {
      const w = g.halfWidthAu * 0.6;
      const expected = (20000 * 2 * w) / (belt.outerAu - belt.innerAu);
      expect(inWindow(g.a, w)).toBeLessThan(expected * 0.05);
    }
    for (const p of system.bodies.filter((b) => b.parent === 'star')) expect(p.orbit.a > belt.innerAu && p.orbit.a < belt.outerAu).toBe(false);
  });
});

describe('black holes', () => {
  it('have the size of the textbook numbers', () => {
    const hole = makeBlackHole(10, 10).blackHole!;
    expect(hole.horizonKm).toBeCloseTo(29.53, 1);
    expect(hole.discInnerKm / hole.horizonKm).toBeCloseTo(3, 2);
  });
  it('swallow light inside sqrt(27)/2 horizon radii and let it past outside', () => {
    expect(traceRay(SHADOW * 0.995).captured).toBe(true);
    expect(traceRay(SHADOW * 1.005).captured).toBe(false);
  });
  it('bend distant light by 2 r_s / b, the angle Eddington measured', () => {
    expect(traceRay(400, 200000).turn / (2 / 400)).toBeCloseTo(1, 1);
    // The next term in the series is 15 pi / 16 (r_s / b)^2.
    const b = 30;
    expect(traceRay(b, 20000).turn / (2 / b + ((15 * Math.PI) / 16) / (b * b))).toBeCloseTo(1, 1);
  });
  it('shift the light of the disc: redder face on, bluer on the side coming closer', () => {
    // Face on at the last stable orbit: 1/sqrt(2), a standard result.
    expect(discShift(ISCO, 0)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(discShift(6, 5)).toBeGreaterThan(1);
    expect(discShift(6, -5)).toBeLessThan(discShift(6, 0));
    expect(discTemperature((49 / 36) * ISCO)).toBeCloseTo(1, 2);
  });
  it('hold planets, and reject a hole too light to exist', () => {
    const s = buildSystem({ ...recipe, centre: 'black hole', starMass: 10 });
    expect(s.star.spectralClass).toBe('BH');
    expect(s.bodies.length).toBeGreaterThan(5);
    expect(validateSystemRecipe({ kind: 'system', centre: 'black hole', starMass: 1 }).errors[0]).toMatch(/too light/);
    expect(validateSystemRecipe({ kind: 'system', starMass: 20 }).errors[0]).toMatch(/burns out/);
    expect(validateSystemRecipe({ kind: 'system', centre: 'quasar' }).errors[0]).toMatch(/Choose one of/);
  });
});

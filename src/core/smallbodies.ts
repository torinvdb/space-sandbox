// The small bodies of a star system: comets and debris belts.
//
// Same determinism rule as the rest of src/core: only + - * / sqrt and integer
// maths. Sources are listed in REFERENCES.md.

import { rand01 } from './hash.ts';
import type { Body, Orbit } from './system.ts';

export interface Comet {
  /** comet-1, comet-2 and so on. */
  id: string;
  name: string;
  /** Short: under 200 years, near the plane of the planets. Long: from any direction. */
  family: 'short period' | 'long period';
  orbit: Orbit;
  /** Closest distance to the star, in AU. */
  perihelionAu: number;
  nucleusKm: number;
  /** Mass of dust released for each mass of gas. */
  dustToGas: number;
  /** Planet whose orbit this comet's path crosses, or null. That planet gets its meteor showers. */
  crosses: string | null;
}

export interface Belt {
  id: string;
  name: string;
  /** Rock inside the innermost giant, ice beyond the outermost planet. */
  kind: 'asteroid belt' | 'ice belt';
  innerAu: number;
  outerAu: number;
  massEarth: number;
  /** The planet whose resonances shape the belt. */
  shapedBy: string;
  /** Mean motion resonances inside the belt: places that are emptied or filled. */
  resonances: { ratio: string; a: number; halfWidthAu: number; effect: 'gap' | 'crowd' }[];
}

const round = (x: number, unit: number) => Math.round(x * unit) / unit;

/** Real cube root by Newton steps. */
function cubeRoot(x: number): number {
  let y = x > 1 ? x / 3 + 0.5 : x + 0.25;
  for (let i = 0; i < 40; i++) y = (2 * y + x / (y * y)) / 3;
  return y;
}

/** Where a body makes `turns` orbits while one at `a` makes `planetTurns`. Kepler's third law. */
export function resonanceAt(a: number, turns: number, planetTurns: number): number {
  const ratio = planetTurns / turns;
  return a * cubeRoot(ratio * ratio);
}

/**
 * Comets. The first crosses the orbit of the most Earth-like planet, so that
 * world has meteor showers. The rest alternate between the two families.
 */
export function makeComets(count: number, seed: number, planets: Body[], sqrtL: number, home: Body | undefined): Comet[] {
  const r = (i: number, ch: number) => rand01(seed, i, 400 + ch);
  const comets: Comet[] = [];
  const outer = planets.length ? planets[planets.length - 1].orbit.a : 10 * sqrtL;
  for (let i = 0; i < count; i++) {
    const long = i % 2 === 1;
    let q = (0.3 + 1.1 * r(i, 1) * r(i, 2)) * sqrtL;
    let e = long ? 0.975 + 0.02 * r(i, 3) : 0.6 + 0.25 * r(i, 3);
    let periapsisDeg = 360 * r(i, 4);
    // The sum of two draws is thick near 90 degrees and thin at the poles, close to
    // the sin(i) spread of orbits that come from every direction.
    let inclinationDeg = long ? 90 * (r(i, 5) + r(i, 6)) : 25 * r(i, 5);
    const crosses = i === 0 && home ? home : null;
    if (crosses) {
      // With the closest point a quarter turn from the node, the comet passes through
      // the plane at a(1 - e^2) both ways. Set that to the planet's distance.
      e = 0.82 + 0.1 * r(i, 3);
      q = crosses.orbit.a / (1 + e);
      periapsisDeg = 90;
      inclinationDeg = 20 + 120 * r(i, 5);
    }
    // Long period comets reach far past the planets, short period ones stay among them.
    let a = q / (1 - e);
    if (!long && !crosses && a > outer) { a = outer; e = 1 - q / a; }
    const size = r(i, 7);
    comets.push({
      id: `comet-${i + 1}`, name: `Comet ${i + 1}`, family: long ? 'long period' : 'short period',
      orbit: {
        a: round(a, 1e5), e: round(e, 1e5), inclinationDeg: round(inclinationDeg, 100),
        nodeDeg: Math.round(360 * r(i, 8)), periapsisDeg: Math.round(periapsisDeg),
        // Long orbits start near the star, or years would pass before the first one came in.
        meanAnomalyDeg: round(long ? 360 - 8 * r(i, 9) * r(i, 9) : 360 * r(i, 9), 1000),
      },
      perihelionAu: round(q, 1e4), nucleusKm: round(1 + 20 * size * size * size, 10), dustToGas: round(0.3 + 1.7 * r(i, 10), 100),
      crosses: crosses ? crosses.id : null,
    });
  }
  return comets;
}

/**
 * Belts. A giant planet stirs the ground inside its orbit so that no world can
 * form there: the asteroid belt runs from about 0.4 to 0.7 of Jupiter's distance.
 * Beyond the last planet, ice is left between its 3:2 and 2:1 resonances, as in
 * the Kuiper belt outside Neptune.
 */
export function makeBelts(abundance: number, seed: number, planets: Body[]): Belt[] {
  const r = (ch: number) => rand01(seed, 0, 440 + ch);
  const belts: Belt[] = [];
  if (abundance <= 0 || !planets.length) return belts;
  const giantAt = planets.findIndex((p) => p.kind !== 'rocky');
  if (giantAt > 0) {
    const giant = planets[giantAt], before = planets[giantAt - 1];
    const inner = Math.max(0.4 * giant.orbit.a, before.orbit.a * (1 + before.orbit.e) * 1.1);
    const outer = 0.7 * giant.orbit.a;
    if (outer - inner > 0.05 * giant.orbit.a) {
      // Gap width grows with the square root of the giant's mass (Murray and Dermott 1999, ch. 8).
      const width = Math.sqrt(giant.massEarth / 317.8) * giant.orbit.a;
      const gap = (ratio: string, turns: number, planetTurns: number, w: number) => ({ ratio, a: round(resonanceAt(giant.orbit.a, turns, planetTurns), 1e4), halfWidthAu: round(w * width, 1e4), effect: 'gap' as const });
      belts.push({
        id: 'belt-1', name: 'Asteroid belt', kind: 'asteroid belt', innerAu: round(inner, 1e4), outerAu: round(outer, 1e4),
        massEarth: round(0.0004 * abundance * (0.5 + r(1)), 1e6), shapedBy: giant.id,
        resonances: [gap('3:1', 3, 1, 0.006), gap('5:2', 5, 2, 0.004), gap('7:3', 7, 3, 0.002), gap('2:1', 2, 1, 0.008)].filter((g) => g.a > inner && g.a < outer),
      });
    }
  }
  const last = planets[planets.length - 1];
  if (last.kind !== 'rocky') {
    belts.push({
      id: 'belt-2', name: 'Ice belt', kind: 'ice belt', innerAu: round(resonanceAt(last.orbit.a, 2, 3), 1e4), outerAu: round(resonanceAt(last.orbit.a, 1, 2), 1e4),
      massEarth: round(0.02 * abundance * (0.5 + r(2)), 1e6), shapedBy: last.id,
      resonances: [{ ratio: '2:3', a: round(resonanceAt(last.orbit.a, 2, 3), 1e4), halfWidthAu: round(0.006 * last.orbit.a, 1e4), effect: 'crowd' }],
    });
  }
  return belts;
}

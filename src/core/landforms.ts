// What kind of country each globe cell is, and the shapes that go with it.
//
// Classes follow height and local relief, after Meybeck, Green and Vorosmarty,
// "A New Typology for Mountains and Other Relief Classes" (2001), with the
// process that shaped the land added where the globe knows it: ice, rivers,
// wind, volcanoes and rifts. region.ts reads the class to shape a patch.

import type { Grid } from './grid.ts';
import { hash3 } from './hash.ts';
import { fbm, smoothstep } from './noise.ts';

export const LANDFORMS = [
  'sea', 'plain', 'hills', 'mountains', 'plateau', 'volcano', 'shield volcano', 'rift valley',
  'canyon', 'glacial valley', 'fjord', 'ice sheet', 'dune field', 'river plain', 'delta',
] as const;

/** The world was about this much colder at the height of its last ice age (Tierney et al. 2020). */
const ICE_AGE_COOLING = 6;

export interface LandformInput {
  grid: Grid;
  radiusKm: number;
  h: Float64Array;
  /** 1 where a cell is sea. */
  sink: Uint8Array;
  hasSea: boolean;
  hasAir: boolean;
  /** Mean temperature and rain. */
  temp: Float64Array;
  swing: Float64Array;
  rain: Float64Array;
  biome: Uint8Array;
  /** Square root of drained area, km. */
  flow: Uint16Array;
  delta: Uint8Array;
  /** 0 none, 1 steep cone, 2 shield. */
  volcano: Uint8Array;
  /** How fast the crust is pulling apart, 0 to 1. */
  opening: Float64Array;
}

export function classifyLandforms(s: LandformInput): Uint8Array {
  const { grid, h } = s;
  const out = new Uint8Array(grid.cells);
  for (let c = 0; c < grid.cells; c++) {
    if (s.hasSea && s.sink[c]) continue;
    let lo = h[c], hi = h[c], coast = false, far = 0;
    for (let k = 0; k < 8; k++) {
      const t = grid.nb[c * 8 + k];
      const v = s.hasSea && s.sink[t] ? 0 : h[t];
      if (s.hasSea && s.sink[t]) coast = true;
      if (v < lo) lo = v; if (v > hi) hi = v;
      far += grid.nbDist[c * 8 + k] * s.radiusKm;
    }
    // Rise over run across the neighbours, in metres per kilometre. Coarse cells hide relief,
    // so wide neighbourhoods are read more generously.
    const span = far / 8, rough = ((hi - lo) / span) * Math.min(2.5, Math.sqrt(span / 25));
    const t = s.temp[c], mm = s.rain[c], dry = 20 * Math.max(0, t) + 140;
    const mountain = (rough > 9 && h[c] > 500) || (rough > 6 && h[c] > 1500);
    const iced = s.hasAir && mm > 150 && t - ICE_AGE_COOLING < 0;
    const river = s.flow[c] > 150;
    let kind = mountain ? 3 : h[c] > 900 ? 4 : rough > 4 ? 2 : 1;
    if (s.volcano[c]) kind = s.volcano[c] === 2 ? 6 : 5;
    else if (s.hasAir && s.biome[c] === 1) kind = mountain ? 9 : 11;
    else if (mountain && iced) kind = coast ? 10 : 9;
    else if (s.delta[c]) kind = 14;
    else if (s.biome[c] === 15) kind = 12;
    else if (s.opening[c] > 0.3 && !mountain) kind = 7;
    else if (s.hasAir && s.flow[c] > 60 && mm < dry * 1.15 && t > 4 && h[c] > 350 && (hi - lo) > 150) kind = 8;
    else if (river && rough < 6 && s.hasAir) kind = 13;
    out[c] = kind;
  }
  return out;
}

export interface Volcano {
  /** Height of the summit over the country round it, and reach of the foot, in metres. */
  height: number; reach: number;
  /** Rim radius and depth of the crater, in metres. */
  rim: number; depth: number;
  shield: boolean;
  /** Erupting now, with a lava lake on the crater floor. */
  active: boolean;
}

/** The volcano in a globe cell. Sizes run over what is common on Earth: cones of 1 to 3 km, broad shields. */
export function volcanoOf(seed: number, cell: number, shield: boolean): Volcano {
  const a = hash3(seed ^ 0x70c4, cell, 1, 0) / 4294967296, b = hash3(seed ^ 0x70c4, cell, 2, 0) / 4294967296;
  if (shield) {
    const height = 1500 + 2500 * a;
    return { height, reach: height * 14, rim: 900 + 1600 * b, depth: 90 + 160 * b, shield, active: b < 0.45 };
  }
  const height = 1100 + 1900 * a;
  // One in five has blown its top and left a wide caldera.
  const blown = b > 0.8;
  return { height, reach: height * 5.5, rim: blown ? 900 + 5000 * (b - 0.8) : 160 + 260 * b, depth: blown ? height * 0.22 : 60 + 170 * b, shield, active: b < 0.35 };
}

/** Height of the slope at a distance from the middle, before the crater is cut. */
export function volcanoSlope(v: Volcano, dist: number): number {
  const s = dist / v.reach;
  if (s >= 1) return 0;
  // A cone steepens toward the top, as ash and lava pile near the vent. A shield is one long low dome.
  return v.shield ? v.height * (1 - s) * (1 - s) * (1 + 0.6 * s) : (v.height * (1 - s) * (1 - s)) / (1 + 1.6 * s);
}

/** Ground level inside the crater given the level the slope would have, or the slope where outside it. */
export function volcanoCrater(v: Volcano, dist: number, slopeAt: number): number {
  if (dist >= v.rim * 1.25) return slopeAt;
  const rimLevel = volcanoSlope(v, v.rim), u = dist / v.rim;
  if (u >= 1) { const f = (1.25 - u) / 0.25; return Math.min(slopeAt, slopeAt + (rimLevel - slopeAt) * f * f); }
  // Steep inner walls down to a flat floor.
  const wall = Math.min(1, Math.max(0, (1 - u) / 0.38));
  return rimLevel - v.depth * wall * (2 - wall);
}

/** Height of the mesas and buttes left standing on canyon country, in metres. X, Y and Z are planet space, one unit to 2600 m. */
export function mesaHeight(seed: number, X: number, Y: number, Z: number): number {
  // Each hard bed ends in a cliff, so what is left of it stands in steps above the plain worn out below.
  const n = fbm(seed + 17, X * 0.9, Y * 0.9, Z * 0.9, 5);
  return 65 * smoothstep(0.13, 0.155, n) + 95 * smoothstep(0.23, 0.25, n) + 70 * smoothstep(0.33, 0.35, n) + 28 * n;
}

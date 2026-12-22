// A second star. Close pairs share the middle of the system and the planets go
// round both. In wide pairs the planets keep to the first star and the second
// circles far outside them.
//
// Same determinism rule as the rest of src/core: only + - * / sqrt and integer
// maths. The limits of stable orbits are the fits of Holman and Wiegert (1999).

import type { Orbit, Star } from './system.ts';

export const COMPANIONS = ['none', 'close', 'wide'] as const;
export type CompanionKind = (typeof COMPANIONS)[number];

export interface Companion extends Star {
  mode: 'close' | 'wide';
  /** The path of the second star as seen from the first. */
  orbit: Orbit;
  /** Edge of the stable region in AU: planets keep outside it in a close pair, inside it in a wide one. */
  stableAu: number;
}

/**
 * Smallest safe orbit round both stars, as a multiple of the distance between
 * them. mu is the second star's share of the mass. Good for e up to 0.7 and mu
 * from 0.1 to 0.5.
 */
export function closestRoundBoth(mu: number, e: number): number {
  return 1.6 + 5.1 * e - 2.22 * e * e + 4.12 * mu - 4.27 * e * mu - 5.09 * mu * mu + 4.61 * e * e * mu * mu;
}

/** Largest safe orbit round the first star alone, as a multiple of the distance between them. Good for e up to 0.8 and mu from 0.1 to 0.9. */
export function widestRoundOne(mu: number, e: number): number {
  return 0.464 - 0.38 * mu - 0.631 * e + 0.586 * mu * e + 0.15 * e * e - 0.198 * mu * e * e;
}

/** Light of the companion averaged over its orbit, at a planet close to the first star, as a multiple of L / d^2. */
export function meanLight(orbit: Orbit): number {
  return 1 / (orbit.a * orbit.a * Math.sqrt(1 - orbit.e * orbit.e));
}

/** Light that warms a planet at a AU, as the luminosity of one star in the middle that would do the same. */
export function warmingLight(star: Star, companion: Companion | null, a: number): number {
  if (!companion) return star.luminosity;
  return star.luminosity + companion.luminosity * (companion.mode === 'close' ? 1 : a * a * meanLight(companion.orbit));
}

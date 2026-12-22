// What a star looks like from its planets: its colour, and where a second star
// stands in the sky against the first.
import { AU_KM, G, SUN_EARTH_MASSES, centreMass, keplerState } from './orbit.js';

/**
 * Colour of a black body, fitted to the CIE colour matching functions, with the
 * brightest channel at 1. Good from 1000 K to 40000 K. After Tanner Helland's fit.
 */
export function starColour(kelvin) {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = [r, g, b].map((v) => Math.max(0, Math.min(255, v)) / 255);
  const m = Math.max(...c);
  return c.map((v) => v / m);
}

/**
 * The second star as seen from a planet at time t (years), or null for a single
 * star. east and up are the angles from the first star in radians, light is how
 * much of its light arrives against the first, radius its angular radius.
 */
export function secondSun(system, planet, t) {
  const second = system.companion;
  if (!second) return null;
  const central = centreMass(system), both = (system.star.massSun + second.massSun) * SUN_EARTH_MASSES;
  const from = keplerState(planet.orbit, G * (central + planet.massEarth), t).pos, apart = keplerState(second.orbit, G * both, t).pos;
  const share = second.mode === 'close' ? second.massSun / (system.star.massSun + second.massSun) : 0;
  const a = apart.map((v, k) => -v * share - from[k]), b = apart.map((v, k) => v * (1 - share) - from[k]);
  const la = Math.hypot(...a), lb = Math.hypot(...b);
  // Worlds turn from z toward x, so that way is east.
  const turn = Math.atan2(b[0], b[2]) - Math.atan2(a[0], a[2]);
  return {
    east: Math.atan2(Math.sin(turn), Math.cos(turn)), up: Math.asin(b[1] / lb) - Math.asin(a[1] / la),
    light: (second.luminosity * la * la) / (system.star.luminosity * lb * lb), radius: second.radiusKm / AU_KM / lb,
  };
}

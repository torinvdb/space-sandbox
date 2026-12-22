// What the viewers need to know about a world's air, spin and magnetic field.
// Worlds in a star system have all of it in system.json; a planet baked on its
// own gets an Earth-like day and the usual gases for its kind of atmosphere.
import { airOf } from './sim/air.js';
import { magneticField } from './sim/magnetic.js';

export function worldFacts(recipe, world, info) {
  const interior = world?.composition?.interior;
  const gravity = interior?.gravity ?? 9.81 * (recipe.radiusKm / 6371);
  const kelvin = world?.surfaceK ?? 273 + recipe.equatorTempC * 0.7 + recipe.poleTempC * 0.3;
  const gases = world?.composition?.air;
  const parent = info?.bodies.find((b) => b.id === world?.parent);
  // A moon turns once an orbit; system.json gives it no day of its own.
  const dayHours = world?.dayHours > 0 ? world.dayHours : parent ? 8766 * Math.sqrt(world.orbit.a ** 3 / (parent.massEarth * 3.003e-6)) : 24;
  // Seas on a temperate world stand for life, and life for oxygen and an ozone layer.
  const oxygen = recipe.atmosphere === 'standard' && recipe.oceanFraction > 0;
  const air = airOf({ kind: recipe.atmosphere, gases, gravity, kelvin, radiusKm: recipe.radiusKm, oxygen });
  const iron = interior ? interior.layers.find((l) => l.material === 'iron') : { outerKm: recipe.radiusKm * 0.546, meanDensity: 10900 };
  const orbit = parent ? parent.orbit : world?.orbit;
  const magnetic = magneticField({ coreKm: iron?.outerKm ?? 0, coreDensity: iron?.meanDensity ?? 0, radiusKm: recipe.radiusKm, dayHours, aAu: orbit?.a ?? 1 });
  return { gravity, kelvin, dayHours, air, magnetic, gases: gases?.length ? gases : null, oxygen };
}

/** Aurora colours, lower edge then higher up. Oxygen glows green and red; nitrogen violet; carbon dioxide blue; hydrogen pink. */
export function auroraColours(facts) {
  if (facts.oxygen) return [[0.16, 1, 0.42], [0.9, 0.12, 0.2]];
  const top = facts.gases?.slice().sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'CO2';
  if (top === 'N2') return [[0.5, 0.32, 1], [0.3, 0.25, 1]];
  if (top === 'H2') return [[1, 0.28, 0.45], [0.75, 0.25, 0.9]];
  return [[0.3, 0.55, 1], [0.25, 0.3, 1]];
}

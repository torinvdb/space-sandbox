// The planet recipe: one plain JSON file that fully describes a world.
// Same recipe, same world. Every field has a default, so a recipe can be tiny.

export type Atmosphere = 'none' | 'thin' | 'standard' | 'thick';

export interface Recipe {
  /** File-safe id, used for output folders. */
  id: string;
  /** Free text. The brief this planet was made from. Not used by the generator. */
  description: string;
  /** Any text. Changing it gives a different world with the same character. */
  seed: string;
  radiusKm: number;
  /** Share of the surface under sea, 0 to 0.95. 0 means a dry world with no sea. */
  oceanFraction: number;
  /** Height in km that one unit of raw relief maps to. Earth-like is about 6. */
  reliefKm: number;
  /** Number of tectonic plates, 2 to 40. */
  plates: number;
  /** Share of plates that carry continents, 0 to 1. */
  continentalShare: number;
  /** 0 is young and jagged, 1 is old and worn down. */
  age: number;
  atmosphere: Atmosphere;
  /** Mean sea-level temperature at the equator and at the poles, in Celsius. */
  equatorTempC: number;
  poleTempC: number;
  /** 0 is bone dry, 1 is drenched. 0.5 is Earth-like. */
  wetness: number;
  /** Tilt of the spin axis in degrees. More tilt means stronger seasons. */
  axialTiltDeg: number;
  /** Impact craters, from 0 (none) to 1 (saturated). Rain and rivers wear them away. */
  craters: number;
}

export const DEFAULTS: Recipe = {
  id: 'planet',
  description: '',
  seed: 'first-light',
  radiusKm: 6371,
  oceanFraction: 0.68,
  reliefKm: 6,
  plates: 14,
  continentalShare: 0.4,
  age: 0.4,
  atmosphere: 'standard',
  equatorTempC: 28,
  poleTempC: -30,
  wetness: 0.5,
  axialTiltDeg: 23.5,
  craters: 0,
};

export const RANGES: Record<string, [number, number]> = {
  radiusKm: [200, 100000],
  oceanFraction: [0, 0.95],
  reliefKm: [0.5, 30],
  plates: [2, 40],
  continentalShare: [0, 1],
  age: [0, 1],
  equatorTempC: [-250, 1500],
  poleTempC: [-270, 1500],
  wetness: [0, 1],
  axialTiltDeg: [0, 90],
  craters: [0, 1],
};

export const ATMOSPHERES = ['none', 'thin', 'standard', 'thick'];

export interface Validation {
  recipe: Recipe | null;
  errors: string[];
  /** Fields the recipe left out, filled from defaults. */
  defaulted: string[];
}

/** Checks a parsed JSON value and fills defaults. Never throws. */
export function validateRecipe(input: unknown): Validation {
  const errors: string[] = [];
  const defaulted: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { recipe: null, errors: ['The recipe must be a JSON object.'], defaulted };
  }
  const src = input as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const key of Object.keys(src)) {
    if (key === '$schema') continue;
    if (!(key in DEFAULTS)) errors.push(`Unknown field "${key}". Known fields: ${Object.keys(DEFAULTS).join(', ')}.`);
  }
  for (const key of Object.keys(DEFAULTS)) {
    const value = src[key];
    if (value === undefined) { defaulted.push(key); continue; }
    const want = typeof (DEFAULTS as unknown as Record<string, unknown>)[key];
    if (typeof value !== want) { errors.push(`"${key}" must be a ${want}, got ${JSON.stringify(value)}.`); continue; }
    if (want === 'number') {
      const range = RANGES[key];
      const num = value as number;
      if (!Number.isFinite(num)) { errors.push(`"${key}" must be a finite number.`); continue; }
      if (range && (num < range[0] || num > range[1])) {
        errors.push(`"${key}" is ${num}, allowed range is ${range[0]} to ${range[1]}.`);
        continue;
      }
    }
    out[key] = value;
  }
  if (typeof out.id === 'string' && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(out.id)) {
    errors.push('"id" must be lowercase letters, digits and hyphens, at most 64 characters.');
  }
  if (typeof out.atmosphere === 'string' && !ATMOSPHERES.includes(out.atmosphere)) {
    errors.push(`"atmosphere" must be one of ${ATMOSPHERES.join(', ')}.`);
  }
  if (typeof out.plates === 'number' && !Number.isInteger(out.plates)) errors.push('"plates" must be a whole number.');
  if (out.atmosphere === 'none' && typeof out.oceanFraction === 'number' && out.oceanFraction > 0) {
    errors.push('A world with no atmosphere cannot hold a sea. Set "oceanFraction" to 0 or give it air.');
  }
  return { recipe: errors.length ? null : (out as unknown as Recipe), errors, defaulted };
}

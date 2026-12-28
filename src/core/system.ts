// A star system from a recipe: one star or a pair, the planets, their moons and rings.
//
// Units: masses in Earth masses (the star in Sun masses), distances in AU for
// orbits and km for radii, angles in degrees, temperatures in kelvin.
//
// Same determinism rule as the rest of src/core: only + - * / sqrt and integer
// maths. Powers are built from products and square roots, cube roots by Newton
// steps. Scaling laws and their sources are listed in REFERENCES.md.

import { DEFAULTS as PLANET_DEFAULTS, type Atmosphere, type Recipe } from '../recipe.ts';
import { rand01, seedFromString } from './hash.ts';
import { estimateAir, giantComposition, rockyBulk, rockyComposition, rocheLimit, type Bulk, type Composition } from './composition.ts';
import { detExp } from './interior.ts';
import { COMPANIONS, closestRoundBoth, warmingLight, widestRoundOne, type Companion, type CompanionKind } from './companion.ts';
import { makeBelts, makeComets, type Belt, type Comet } from './smallbodies.ts';

export const CENTRES = ['star', 'black hole'] as const;
export type Centre = (typeof CENTRES)[number];

export interface SystemRecipe {
  kind: 'system';
  id: string;
  description: string;
  seed: string;
  /** What the planets go round. */
  centre: Centre;
  /** Mass of the centre in Sun masses: 0.08 to 8 for a star, 3 to 40 for a black hole. 0 picks one from the seed. */
  starMass: number;
  /** A second star: none, close (the planets go round both) or wide (it circles outside the planets). */
  companion: CompanionKind;
  /** Mass of the second star in Sun masses, at most the first star's. 0 picks one from the seed. */
  companionMass: number;
  /** Mean distance between the two stars in AU. 0 picks one that leaves room for the planets. */
  companionAu: number;
  /** Number of planets, 1 to 12. 0 picks a number from the seed. */
  planets: number;
  /** Moon abundance, 0 (none) to 2 (twice the usual). */
  moons: number;
  /** Place one rocky planet in the middle of the habitable zone. */
  habitable: boolean;
  /** Star metallicity [Fe/H] in dex, -1 to 0.5. Metal-rich stars form more giant planets. */
  metallicity: number;
  /** Number of bright comets, 0 to 8. */
  comets: number;
  /** Debris in the belts, 0 (none) to 2 (twice the solar system's). */
  belts: number;
  /** Changes to single bodies, by id: mass, layer shares, orbit. Everything else follows from the physics. */
  edits: Record<string, BodyEdit>;
}

/** Hand changes to one body. Layer shares are mass fractions of the whole body. */
export interface BodyEdit {
  massEarth?: number;
  /** Share of the body in the iron core, 0.01 to 0.9. */
  iron?: number;
  /** Share in water and ice, 0 to 0.8. */
  water?: number;
  /** Semi-major axis in AU (for a moon, around its planet). */
  a?: number;
  e?: number;
  axialTiltDeg?: number;
}

export const EDIT_RANGES: Record<keyof BodyEdit, [number, number]> = {
  massEarth: [0.001, 5000], iron: [0.01, 0.9], water: [0, 0.8], a: [1e-6, 1000], e: [0, 0.9], axialTiltDeg: [0, 180],
};

export const SYSTEM_DEFAULTS: SystemRecipe = {
  kind: 'system', id: 'system', description: '', seed: 'first-light',
  centre: 'star', starMass: 0, companion: 'none', companionMass: 0, companionAu: 0, planets: 0, moons: 1, habitable: true, metallicity: 0, comets: 3, belts: 1, edits: {},
};

export const SYSTEM_RANGES: Record<string, [number, number]> = {
  starMass: [0, 40], companionMass: [0, 8], companionAu: [0, 10000], planets: [0, 12], moons: [0, 2], metallicity: [-1, 0.5], comets: [0, 8], belts: [0, 2],
};

export type BodyKind = 'rocky' | 'gas giant' | 'ice giant';

export interface Star {
  massSun: number;
  /** Luminosity in Sun luminosities. */
  luminosity: number;
  radiusKm: number;
  temperatureK: number;
  /** Harvard class letter, O to M, or BH for a black hole. */
  spectralClass: string;
  /** [Fe/H] in dex. */
  metallicity?: number;
  /** Set for a black hole. The radius is then that of the event horizon. */
  blackHole?: BlackHole;
}

export interface BlackHole {
  /** Radius of the event horizon, 2GM/c^2, in km. */
  horizonKm: number;
  /** Radius of the dark disc a distant viewer sees, sqrt(27)/2 horizon radii. */
  shadowKm: number;
  /** The last stable circular orbit, 3 horizon radii: the inner edge of the gas disc. */
  discInnerKm: number;
  discOuterKm: number;
  /** Hottest part of the disc. */
  discPeakK: number;
  /** Gas falling in, in Earth masses a year. */
  feedEarthPerYear: number;
  /** Tilt of the disc from the plane of the planets. */
  discTiltDeg: number;
}

export interface Orbit {
  /** Semi-major axis in AU, around the parent. */
  a: number;
  e: number;
  inclinationDeg: number;
  /** Longitude of the ascending node. */
  nodeDeg: number;
  /** Argument of periapsis. */
  periapsisDeg: number;
  /** Mean anomaly at time zero. */
  meanAnomalyDeg: number;
}

export interface Body {
  /** Unique in the system, file-safe: b, c, d for planets, b1, b2 for moons of b. */
  id: string;
  name: string;
  parent: string;
  kind: BodyKind;
  massEarth: number;
  radiusKm: number;
  orbit: Orbit;
  /** Spin axis tilt and day length. */
  axialTiltDeg: number;
  dayHours: number;
  /** Equilibrium temperature with no greenhouse effect. */
  equilibriumK: number;
  /** Mean surface temperature including the atmosphere. */
  surfaceK: number;
  atmosphere: Atmosphere;
  /** Inner and outer ring radii in planet radii, or null. */
  rings: [number, number] | null;
  /** For rocky bodies: the planet recipe the globe is baked from. */
  world: Recipe | null;
  /** For giants: what the banded clouds look like, read by the viewer. */
  look: { hue: number; contrast: number; bands: number; storms: number } | null;
  /** What the body is made of, its interior, and which gases it keeps. */
  composition: Composition;
}

export interface StarSystem {
  formatVersion: 1;
  recipe: SystemRecipe;
  star: Star;
  /** The second star, or null. Files baked before pairs existed have no such field. */
  companion: Companion | null;
  /** Habitable zone and frost line in AU. */
  zones: { habitableInner: number; habitableOuter: number; frostLine: number };
  bodies: Body[];
  comets: Comet[];
  belts: Belt[];
}

const EARTH_RADIUS_KM = 6371;
const EARTH_RADIUS_M = 6.371e6;
const SUN_RADIUS_KM = 695700;
const EARTH_PER_SUN_MASS = 332946;
const AU_KM = 149597871;

export function cbrt(x: number): number {
  if (x <= 0) return 0;
  let y = x > 1 ? x / 3 + 0.5 : x + 0.25;
  for (let i = 0; i < 40; i++) y = (2 * y + x / (y * y)) / 3;
  return y;
}

/** x to the power 1/4. */
const quarter = (x: number) => Math.sqrt(Math.sqrt(x));

/** Main sequence relations: L about M^3.5, R about M^0.75. */
export function makeStar(massSun: number): Star {
  const m = massSun;
  const luminosity = m < 0.43 ? 0.23 * m * m * Math.sqrt(m) : m * m * m * Math.sqrt(m);
  const radius = Math.sqrt(m) * quarter(m);
  const temperatureK = 5772 * quarter(luminosity / (radius * radius));
  const spectralClass = temperatureK >= 30000 ? 'O' : temperatureK >= 10000 ? 'B' : temperatureK >= 7500 ? 'A'
    : temperatureK >= 6000 ? 'F' : temperatureK >= 5200 ? 'G' : temperatureK >= 3700 ? 'K' : 'M';
  return { massSun: m, luminosity, radiusKm: Math.round(radius * SUN_RADIUS_KM), temperatureK: Math.round(temperatureK), spectralClass };
}

/**
 * A quiet black hole with a thin gas disc, as in an old X-ray binary. The disc
 * is the only light, so its feeding rate is set by the light wanted: half a Sun
 * for each Sun mass, about 1/60,000 of the most the hole could give off.
 */
export function makeBlackHole(massSun: number, tilt: number): Star {
  const luminosity = 0.5 * massSun;
  const horizonKm = 2.95325 * massSun;
  // A thin disc around a hole that does not spin turns 5.72 percent of the falling mass to light.
  const watts = luminosity * 3.828e26;
  const feedKgPerS = watts / (0.0572 * 8.98755e16);
  // Shakura and Sunyaev (1973): T^4 = 3GM m' / (8 pi sigma r^3) (1 - sqrt(r_in / r)), hottest at 49/36 r_in, where T is 0.488 T*.
  const inner = 3 * horizonKm * 1000;
  const star4 = (3 * 1.32712e20 * massSun * feedKgPerS) / (8 * 3.14159265 * 5.670374e-8 * inner * inner * inner);
  const discPeakK = 0.488 * quarter(star4);
  return {
    massSun, luminosity, radiusKm: Math.round(horizonKm * 100) / 100,
    // Past about 40,000 K a body's visible colour no longer changes.
    temperatureK: Math.round(Math.min(discPeakK, 40000)), spectralClass: 'BH',
    blackHole: {
      horizonKm: Math.round(horizonKm * 100) / 100, shadowKm: Math.round(horizonKm * 2.598076 * 100) / 100,
      discInnerKm: Math.round(horizonKm * 300) / 100, discOuterKm: Math.round(horizonKm * 1400) / 100,
      discPeakK: Math.round(discPeakK), feedEarthPerYear: Math.round((feedKgPerS * 3.15576e7 / 5.9722e24) * 1e9) / 1e9,
      discTiltDeg: Math.round(tilt * 10) / 10,
    },
  };
}

/** Giant radii flatten out near Jupiter's size whatever the mass. */
function giantRadiusKm(massEarth: number): number {
  const jupiters = massEarth / 317.8;
  if (jupiters < 0.1) return EARTH_RADIUS_KM * 3.9 * quarter(massEarth / 15);
  return 69911 * (jupiters < 1 ? 0.85 + 0.15 * jupiters : 1 + 0.02 * (jupiters - 1));
}

function equilibriumK(luminosity: number, aAu: number, albedo: number): number {
  return 278.6 * quarter(luminosity) / Math.sqrt(aAu) * quarter(1 - albedo);
}

const GREENHOUSE_K: Record<Atmosphere, number> = { none: 0, thin: 8, standard: 33, thick: 90 };

/**
 * The kind of air a rocky body ends up with, from the gases it can keep
 * (composition.ts) and how warm it is. Without carbon dioxide nothing heavy
 * stays. Warm worlds past the runaway greenhouse limit (about 1.1 times
 * Earth's sunlight, Kasting et al. 1993) bake out a thick carbon dioxide air.
 */
function airFrom(kept: string[], eqK: number, massEarth: number): Atmosphere {
  if (!kept.includes('CO2')) return 'none';
  if (kept.includes('H2')) return 'thick';
  if (eqK > 265 && massEarth > 0.3) return 'thick';
  if (!kept.includes('N2') || massEarth < 0.2) return 'thin';
  return 'standard';
}

/** The planet recipe for a rocky body, from its physics. */
function worldRecipe(system: SystemRecipe, body: Body, seed: number, index: number): Recipe {
  const r = (ch: number) => rand01(seed, index, 100 + ch);
  const t = body.surfaceK - 273.15;
  const air = body.atmosphere;
  const comp = body.composition;
  // Equator to pole gap: thick air carries heat poleward, no air carries none.
  const spread = air === 'thick' ? 24 : air === 'standard' ? 58 : air === 'thin' ? 80 : 100;
  const equator = t + spread * 0.25;
  const pole = t - spread * 0.75;
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  const reliefKm = Math.round(clamp(6 / Math.sqrt(Math.max(body.massEarth, 0.01)) * (0.7 + 0.6 * r(3)), 0.5, 30) * 10) / 10;
  // The sea is the surface water spread over the ground: with Earth's relief, a
  // layer 2.7 km deep covers 71 percent. Too hot and it boils away into the air.
  let ocean = 0, wetness = 0;
  const gel = comp.waterLayerKm;
  if (air !== 'none' && gel > 0) {
    // Past the runaway greenhouse limit the sea boils off and its hydrogen escapes, as on Venus.
    const runaway = body.equilibriumK > 265 && body.composition.atmosphere.lost.includes('H2');
    const boils = air === 'thick' ? 300 : air === 'standard' ? 100 : 60;
    if (t < boils && !runaway) {
      ocean = gel / (gel + 0.19 * reliefKm);
      if (air === 'thin') ocean *= 0.5;
      wetness = t > -40 ? 0.2 + 0.6 * clamp(ocean / 0.7, 0, 1) * (0.8 + 0.4 * r(2)) : 0.08 + 0.15 * r(2);
    } else wetness = t < 150 ? 0.05 * r(2) : 0;
  }
  const small = body.massEarth < 0.2;
  return {
    ...PLANET_DEFAULTS,
    id: `${system.id}-${body.id}`,
    description: `${body.name}: ${body.kind}, ${body.massEarth.toFixed(2)} Earth masses, ${Math.round(t)} C mean.`,
    seed: `${system.seed}/${body.id}`,
    radiusKm: clamp(Math.round(body.radiusKm), 200, 100000),
    oceanFraction: Math.round(clamp(ocean, 0, 0.95) * 100) / 100,
    reliefKm,
    plates: small ? 4 + Math.floor(r(4) * 4) : 8 + Math.floor(r(4) * 14),
    continentalShare: Math.round((0.25 + 0.35 * r(5)) * 100) / 100,
    age: Math.round((small ? 0.6 + 0.4 * r(6) : 0.2 + 0.6 * r(6)) * 100) / 100,
    atmosphere: air,
    equatorTempC: Math.round(clamp(equator, -250, 1500)),
    poleTempC: Math.round(clamp(Math.min(pole, equator - 1), -270, 1500)),
    wetness: Math.round(clamp(wetness, 0, 1) * 100) / 100,
    axialTiltDeg: Math.round(clamp(body.axialTiltDeg, 0, 90) * 10) / 10,
    craters: air === 'none' ? Math.round((0.5 + 0.5 * r(7)) * 100) / 100 : air === 'thin' ? Math.round(0.15 * r(7) * 100) / 100 : 0,
  };
}

/** Layers for a rocky body, with any hand edits applied on top. */
function editedBulk(bulk: Bulk, edit: BodyEdit | undefined): Bulk {
  if (!edit || (edit.iron === undefined && edit.water === undefined)) return bulk;
  const water = edit.water ?? bulk.water;
  const iron = Math.min(edit.iron ?? (bulk.iron / Math.max(bulk.iron + bulk.rock, 1e-9)) * (1 - water), 1 - water);
  return { iron, rock: Math.max(0, 1 - water - iron), water, gas: 0 };
}

/** Fills in a rocky body's composition, radius, air and temperature. */
function finishRocky(body: Body, bulk: Bulk, formed: string, notes: string[], eqK: number) {
  const comp = rockyComposition(body.massEarth, bulk, formed, eqK, notes);
  body.radiusKm = Math.round(comp.interior.radiusKm);
  body.atmosphere = airFrom(comp.atmosphere.kept, eqK, body.massEarth);
  body.surfaceK = Math.round(eqK + GREENHOUSE_K[body.atmosphere]);
  comp.air = estimateAir(body.atmosphere === 'none' ? [] : comp.atmosphere.kept, body.surfaceK, comp.waterLayerKm > 0.05, false);
  body.composition = comp;
}

function giantLook(eqK: number, seed: number, index: number) {
  const r = (ch: number) => rand01(seed, index, 200 + ch);
  // Hue in degrees: hot giants run brown and orange, cold ones teal and blue.
  const hue = eqK > 300 ? 18 + 14 * r(1) : eqK > 120 ? 32 + 16 * r(1) : 175 + 45 * r(1);
  return { hue: Math.round(hue), contrast: Math.round((0.3 + 0.6 * r(2)) * 100) / 100, bands: 6 + Math.floor(r(3) * 12), storms: Math.floor(r(4) * 4) };
}

const LETTERS = 'bcdefghijklm';
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

/** Mutual Hill radius of two neighbouring orbits, in AU. */
function mutualHill(a1: number, m1: number, a2: number, m2: number, starEarth: number): number {
  return ((a1 + a2) / 2) * cbrt((m1 + m2) / (3 * starEarth));
}

/** Mass of the second star: from the recipe, or 0.3 to 0.95 of the first. */
function pairMass(asked: number, first: number, draw: number): number {
  return Math.min(first, Math.max(0.08, asked > 0 ? asked : Math.round(first * (0.3 + 0.65 * draw) * 100) / 100));
}

const pairOrbit = (a: number, e: number, tilt: number, draws: number[]): Orbit => ({
  a: Math.round(a * 1e5) / 1e5, e: Math.round(e * 1000) / 1000, inclinationDeg: Math.round(tilt * 100) / 100,
  nodeDeg: Math.round(360 * draws[1]), periapsisDeg: Math.round(360 * draws[2]), meanAnomalyDeg: Math.round(360 * draws[3]),
});

/** Two stars in the middle, close enough to leave the habitable zone stable unless the recipe says otherwise. */
function placeClose(askedAu: number, star: Star, partner: Star, sqrtL: number, draws: number[]): Companion {
  const e = 0.3 * draws[0] * draws[1], mu = partner.massSun / (star.massSun + partner.massSun);
  // Closer than about three times their radii the two would trade gas.
  const touching = (3 * (star.radiusKm + partner.radiusKm)) / AU_KM / (1 - e);
  const orbit = pairOrbit(Math.max(askedAu > 0 ? askedAu : (0.1 + 0.12 * draws[3]) * sqrtL, touching), e, 0.6 * draws[2], draws);
  return { ...partner, mode: 'close', orbit, stableAu: Math.round(orbit.a * closestRoundBoth(mu, orbit.e) * 1e4) / 1e4 };
}

/** The second star far out, where the outermost planet still has a stable orbit unless the recipe says otherwise. */
function placeWide(askedAu: number, star: Star, partner: Star, outermostAu: number, draws: number[]): Companion {
  const e = 0.15 + 0.4 * draws[0], mu = partner.massSun / (star.massSun + partner.massSun), reach = widestRoundOne(mu, e);
  const orbit = pairOrbit(askedAu > 0 ? askedAu : (outermostAu / reach) * (1.3 + 1.2 * draws[1]), e, 25 * draws[2], draws);
  return { ...partner, mode: 'wide', orbit, stableAu: Math.round(orbit.a * widestRoundOne(mu, orbit.e) * 1e4) / 1e4 };
}

/** Comets that dive between a close pair, or swing out past the reach of a wide one, are soon thrown out. */
function cometLasts(comet: Comet, companion: Companion | null): boolean {
  if (!companion) return true;
  return companion.mode === 'close' ? comet.perihelionAu > companion.stableAu * 0.5 : comet.orbit.a * (1 + comet.orbit.e) < companion.stableAu;
}

export function buildSystem(recipe: SystemRecipe): StarSystem {
  const seed = seedFromString(recipe.seed) ^ 0x5157;
  const r = (index: number, ch: number) => rand01(seed, index, ch);
  // Most stars are small. Draw the mass so dwarfs come up more than bright stars.
  const hole = recipe.centre === 'black hole';
  const massSun = recipe.starMass > 0 ? recipe.starMass : hole ? Math.round((5 + 10 * r(0, 1)) * 10) / 10
    : Math.round((0.35 + 1.1 * r(0, 1) * r(0, 2) + 0.25 * r(0, 3)) * 100) / 100;
  const star: Star = { ...(hole ? makeBlackHole(massSun, 4 + 14 * r(0, 2)) : makeStar(massSun)), metallicity: recipe.metallicity };
  const second = recipe.companion !== 'none' && !hole;
  const close = second && recipe.companion === 'close';
  const partner = second ? { ...makeStar(pairMass(recipe.companionMass, massSun, r(0, 70))), metallicity: recipe.metallicity } : null;
  /** Mass and light the planets go round. */
  const centralSun = massSun + (close ? partner!.massSun : 0);
  const centralLight = star.luminosity + (close ? partner!.luminosity : 0);
  const sqrtL = Math.sqrt(centralLight);
  const zones = {
    habitableInner: Math.round(0.95 * sqrtL * 1000) / 1000,
    habitableOuter: Math.round(1.37 * sqrtL * 1000) / 1000,
    frostLine: Math.round(2.7 * sqrtL * 1000) / 1000,
  };
  const count = recipe.planets > 0 ? recipe.planets : 5 + Math.floor(r(0, 4) * 5);

  // Spacing: each orbit a jittered 1.5 to 2.3 times the last, as in compact
  // multi-planet systems.
  const a: number[] = [];
  let companion: Companion | null = close ? placeClose(recipe.companionAu, star, partner!, sqrtL, [r(0, 71), r(0, 72), r(0, 73), r(0, 74)]) : null;
  // Nothing lasts closer to a pair than the stable limit, so the first orbit starts outside it.
  const nearest = companion ? companion.stableAu * 1.15 : 0;
  let at = Math.max((0.06 + 0.12 * r(0, 5)) * sqrtL, nearest);
  for (let i = 0; i < count; i++) { a.push(at); at *= 1.5 + 0.8 * r(i, 6); }
  let habitableIndex = -1, habitableAt = 0;
  const zoneCentre = (zones.habitableInner + zones.habitableOuter) / 2;
  if (recipe.habitable && zoneCentre > nearest) {
    const centre = zoneCentre;
    // The planet nearest the zone centre, by ratio, is moved to it.
    let best = 0, bestGap = Infinity;
    for (let i = 0; i < count; i++) {
      const gap = a[i] > centre ? a[i] / centre : centre / a[i];
      if (gap < bestGap) { bestGap = gap; best = i; }
    }
    // Put it where a standard atmosphere gives a mean of 10 to 22 C.
    const wantK = 283 + 12 * r(0, 7) - GREENHOUSE_K.standard;
    const k = (278.6 * quarter(centralLight) * quarter(0.7)) / wantK;
    const scale = (k * k) / a[best];
    for (let i = 0; i < count; i++) a[i] *= scale;
    habitableIndex = best;
    habitableAt = a[best];
    // Orbits that this moved inside the limit of a pair go to the outer edge instead.
    while (a[0] < nearest && habitableIndex > 0) { a.shift(); a.push(a[a.length - 1] * (1.5 + 0.8 * r(habitableIndex, 6))); habitableIndex--; }
  }

  // Giant planets form more often around metal-rich stars: P ~ 10^(2 [Fe/H]) (Fischer & Valenti 2005).
  const metalBoost = detExp(2 * recipe.metallicity * 2.302585092994046);
  // The star's iron to magnesium ratio scatters about the Sun's by about 0.1 dex (Hinkel et al. 2014).
  const feMgDex = Math.round((r(0, 60) - 0.5) * 0.24 * 1000) / 1000;
  const edits = recipe.edits ?? {};
  const masses: number[] = [];
  const kinds: BodyKind[] = [];
  let giants = 0;
  for (let i = 0; i < count; i++) {
    const x = r(i, 8);
    let kind: BodyKind = 'rocky', m: number;
    if (i === habitableIndex) m = 0.5 + 1.5 * x;
    else if (a[i] > zones.frostLine && x < Math.min(0.97, (giants === 0 ? 0.85 : 0.55) * metalBoost)) {
      const y = r(i, 9);
      if (giants < 2 && y < 0.6) { kind = 'gas giant'; m = 30 + 1000 * y * y; } else { kind = 'ice giant'; m = 9 + 14 * y; }
      giants++;
    } else m = 0.03 + 4 * x * x * x;
    const edit = edits[LETTERS[i]];
    if (edit?.massEarth !== undefined) {
      m = edit.massEarth;
      // A hand-set mass decides the kind: past about 10 Earth masses a core pulls in gas.
      kind = m < 10 ? 'rocky' : a[i] > zones.frostLine && m < 40 ? 'ice giant' : 'gas giant';
    }
    masses.push(Math.round(m * 1000) / 1000);
    kinds.push(kind);
  }

  // Push orbits apart until each pair is at least 9 mutual Hill radii apart.
  const starEarth = centralSun * EARTH_PER_SUN_MASS;
  for (let i = 1; i < count; i++) {
    const need = a[i - 1] + 9 * mutualHill(a[i - 1], masses[i - 1], a[i], masses[i], starEarth);
    if (a[i] < need) { const push = need / a[i]; for (let k = i; k < count; k++) a[k] *= push; }
  }
  // Pushing may have moved the habitable planet. Scaling every orbit by the same
  // factor puts it back and keeps the Hill spacing, which grows with distance.
  if (habitableIndex >= 0) { const back = habitableAt / a[habitableIndex]; for (let i = 0; i < count; i++) a[i] *= back; }
  for (let i = 0; i < count; i++) { const set = edits[LETTERS[i]]?.a; if (set !== undefined) a[i] = set; }
  if (second && !close) {
    companion = placeWide(recipe.companionAu, star, partner!, a[count - 1], [r(0, 71), r(0, 72), r(0, 73), r(0, 74)]);
    // A second star nearer than the planets need strips the outer ones away. The first always finds room.
    a[0] = Math.min(a[0], companion.stableAu * 0.8);
  }
  const lasting = companion?.mode === 'wide' ? Math.max(1, a.filter((x) => x <= companion!.stableAu).length) : count;

  const bodies: Body[] = [];
  const moonScale = recipe.moons;
  for (let i = 0; i < lasting; i++) {
    const id = LETTERS[i];
    const kind = kinds[i];
    const m = masses[i];
    const rocky = kind === 'rocky';
    const albedo = rocky ? 0.3 : 0.4;
    const light = warmingLight(star, companion, a[i]);
    const eqK = equilibriumK(light, a[i], albedo);
    const edit = edits[id];
    const tilt = edit?.axialTiltDeg ?? (r(i, 11) < 0.15 ? 40 + 50 * r(i, 12) : 30 * r(i, 12));
    const planet: Body = {
      id, name: `${recipe.id} ${id}`, parent: 'star', kind, massEarth: m,
      radiusKm: rocky ? 0 : Math.round(giantRadiusKm(m)),
      orbit: {
        a: Math.round(a[i] * 100000) / 100000,
        e: edit?.e ?? Math.round(0.08 * r(i, 13) * r(i, 13) * 1000) / 1000,
        inclinationDeg: Math.round(3 * r(i, 14) * 100) / 100,
        nodeDeg: Math.round(360 * r(i, 15)), periapsisDeg: Math.round(360 * r(i, 16)), meanAnomalyDeg: Math.round(360 * r(i, 17)),
      },
      axialTiltDeg: Math.round(tilt * 10) / 10,
      dayHours: Math.round((rocky ? 10 + 40 * r(i, 18) : 9 + 8 * r(i, 18)) * 10) / 10,
      equilibriumK: Math.round(eqK), surfaceK: Math.round(eqK), atmosphere: rocky ? 'none' : 'thick', rings: null, world: null, look: null,
      composition: null as unknown as Composition,
    };
    if (rocky) {
      // Close-in small planets may have lost much of their mantle to a giant impact, like Mercury.
      const stripped = a[i] < 0.4 * sqrtL && m < 0.5 && r(i, 62) < 0.35 ? Math.round((0.3 + 0.5 * r(i, 63)) * 100) / 100 : 0;
      const made = rockyBulk({ massEarth: m, aAu: a[i], frostLineAu: zones.frostLine, feMgDex, waterDraw: r(i, 61), stripped });
      finishRocky(planet, editedBulk(made.bulk, edit), made.formed, made.notes, eqK);
    } else {
      planet.composition = giantComposition(m, planet.radiusKm, eqK, kind === 'ice giant');
    }
    // Rings are ice inside the Roche limit, where tides stop it gathering into a moon.
    const roche = rocheLimit(planet.composition.interior.density, 920);
    if (!rocky && r(i, 19) < (kind === 'gas giant' ? 0.55 : 0.35)) {
      const outer = Math.min(2.0 + 0.6 * r(i, 21), roche);
      const inner = Math.min(1.2 + 0.3 * r(i, 20), outer - 0.2);
      if (inner > 1.05) planet.rings = [Math.round(inner * 100) / 100, Math.floor(outer * 100) / 100];
    }
    if (rocky) planet.world = worldRecipe(recipe, planet, seed, i);
    else planet.look = giantLook(eqK, seed, i);
    bodies.push(planet);

    // Moons: giants gather several, large rocky planets one or two.
    const want = kind === 'gas giant' ? 2 + Math.floor(r(i, 30) * 4) : kind === 'ice giant' ? 1 + Math.floor(r(i, 30) * 3)
      : m > 0.3 ? Math.floor(r(i, 30) * 2.6) : 0;
    const moons = Math.min(ROMAN.length, Math.round(want * moonScale));
    // Moons must stay well inside the Hill sphere to keep stable orbits, and outside the Roche limit.
    const hillAu = a[i] * cbrt(m / (3 * starEarth));
    const ringOuter = planet.rings ? planet.rings[1] : 1;
    let ma = (planet.radiusKm / AU_KM) * Math.max(Math.max(ringOuter, rocky ? 1 : 2) * (3 + 6 * r(i, 31)), roche * 1.5);
    for (let k = 0; k < moons; k++) {
      const mi = i * 16 + k + 1;
      const moonId = `${id}${k + 1}`;
      const moonEdit = edits[moonId];
      if (moonEdit?.a !== undefined) ma = moonEdit.a;
      if (ma > hillAu * 0.4) break;
      // Moons beyond the frost line are half ice, like Ganymede and Titan.
      const icy = a[i] > zones.frostLine;
      const targetKm = rocky ? 400 + 1500 * r(mi, 40) : 250 + 2400 * r(mi, 40) * r(mi, 41);
      const rr = (targetKm * 1000) / EARTH_RADIUS_M;
      const moonMass = moonEdit?.massEarth ?? Math.round(rr * rr * rr * ((icy ? 1900 : 3300) / 5514) * 100000) / 100000;
      const moonEq = equilibriumK(light, a[i], 0.3);
      const moon: Body = {
        id: moonId, name: `${recipe.id} ${id} ${ROMAN[k]}`, parent: id, kind: 'rocky',
        massEarth: moonMass, radiusKm: 0,
        orbit: {
          a: Math.round(ma * 1e9) / 1e9, e: moonEdit?.e ?? Math.round(0.03 * r(mi, 43) * 1000) / 1000,
          inclinationDeg: Math.round((r(mi, 44) < 0.85 ? 2 : 30) * r(mi, 45) * 100) / 100,
          nodeDeg: Math.round(360 * r(mi, 46)), periapsisDeg: Math.round(360 * r(mi, 47)), meanAnomalyDeg: Math.round(360 * r(mi, 48)),
        },
        // Moons close to their planet are tidally locked: one day is one orbit.
        axialTiltDeg: moonEdit?.axialTiltDeg ?? Math.round(3 * r(mi, 49) * 10) / 10, dayHours: 0,
        equilibriumK: Math.round(moonEq), surfaceK: Math.round(moonEq), atmosphere: 'none', rings: null, world: null, look: null,
        composition: null as unknown as Composition,
      };
      const made = rockyBulk({ massEarth: moonMass, aAu: a[i], frostLineAu: zones.frostLine, feMgDex, waterDraw: r(mi, 61), stripped: 0 });
      finishRocky(moon, editedBulk(made.bulk, moonEdit), made.formed, made.notes, moonEq);
      moon.world = worldRecipe(recipe, moon, seed, mi);
      bodies.push(moon);
      ma *= 1.5 + 0.9 * r(mi, 50);
    }
  }
  const planets = bodies.filter((b) => b.parent === 'star').sort((p, q) => p.orbit.a - q.orbit.a);
  // Showers go to the first world with a sea, or failing that to the first with air to burn meteors in.
  const home = planets.find((p) => p.world && p.world.oceanFraction > 0 && p.surfaceK > 263 && p.surfaceK < 310) ?? planets.find((p) => p.world && p.atmosphere !== 'none');
  return {
    formatVersion: 1, recipe, star, companion, zones, bodies,
    comets: makeComets(recipe.comets, seed, planets, sqrtL, home).filter((c) => cometLasts(c, companion)), belts: makeBelts(recipe.belts, seed, planets),
  };
}

/** Checks a parsed system recipe and fills defaults. Never throws. */
export function validateSystemRecipe(input: unknown): { recipe: SystemRecipe | null; errors: string[]; defaulted: string[] } {
  const errors: string[] = [];
  const defaulted: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { recipe: null, errors: ['The recipe must be a JSON object.'], defaulted };
  const src = input as Record<string, unknown>;
  const out: Record<string, unknown> = { ...SYSTEM_DEFAULTS };
  for (const key of Object.keys(src)) {
    if (key === '$schema') continue;
    if (!(key in SYSTEM_DEFAULTS)) errors.push(`Unknown field "${key}". Known fields: ${Object.keys(SYSTEM_DEFAULTS).join(', ')}.`);
  }
  for (const key of Object.keys(SYSTEM_DEFAULTS)) {
    const value = src[key];
    if (value === undefined) { defaulted.push(key); continue; }
    const want = typeof (SYSTEM_DEFAULTS as unknown as Record<string, unknown>)[key];
    if (typeof value !== want) { errors.push(`"${key}" must be a ${want}, got ${JSON.stringify(value)}.`); continue; }
    const range = SYSTEM_RANGES[key];
    if (range && ((value as number) < range[0] || (value as number) > range[1] || !Number.isFinite(value as number))) {
      errors.push(`"${key}" is ${value}, allowed range is ${range[0]} to ${range[1]}.`);
      continue;
    }
    out[key] = value;
  }
  if (out.kind !== 'system') errors.push('"kind" must be "system".');
  const edits = out.edits;
  if (typeof edits !== 'object' || edits === null || Array.isArray(edits)) errors.push('"edits" must be an object of body ids.');
  else for (const [id, edit] of Object.entries(edits as Record<string, unknown>)) {
    if (!/^[b-m][1-8]?$/.test(id)) { errors.push(`"edits" has "${id}", which is not a body id (b to m, or a moon such as c1).`); continue; }
    if (typeof edit !== 'object' || edit === null || Array.isArray(edit)) { errors.push(`"edits.${id}" must be an object.`); continue; }
    for (const [key, value] of Object.entries(edit as Record<string, unknown>)) {
      const range = EDIT_RANGES[key as keyof BodyEdit];
      if (!range) { errors.push(`"edits.${id}.${key}" is not a field. Fields: ${Object.keys(EDIT_RANGES).join(', ')}.`); continue; }
      if (typeof value !== 'number' || !Number.isFinite(value) || value < range[0] || value > range[1]) errors.push(`"edits.${id}.${key}" must be a number from ${range[0]} to ${range[1]}.`);
    }
    const e = edit as BodyEdit;
    if ((e.iron ?? 0) + (e.water ?? 0) > 0.98) errors.push(`"edits.${id}": iron and water together leave no room for rock.`);
  }
  if (typeof out.id === 'string' && !/^[a-z0-9][a-z0-9-]{0,47}$/.test(out.id)) errors.push('"id" must be lowercase letters, digits and hyphens, at most 48 characters.');
  for (const key of ['planets', 'comets']) if (typeof out[key] === 'number' && !Number.isInteger(out[key])) errors.push(`"${key}" must be a whole number.`);
  if (typeof out.centre === 'string' && !(CENTRES as readonly string[]).includes(out.centre)) errors.push(`"centre" is "${out.centre}". Choose one of: ${CENTRES.join(', ')}.`);
  const mass = typeof out.starMass === 'number' ? out.starMass : 0;
  if (out.centre === 'black hole' && mass > 0 && mass < 3) errors.push('"starMass" below 3 is too light for a black hole. Use 3 to 40, or 0 to pick one.');
  if (out.centre === 'star' && mass > 8) errors.push('"starMass" above 8 burns out before planets settle. Use 0.08 to 8, 0 to pick one, or set "centre" to "black hole".');
  if (out.centre === 'star' && mass > 0 && mass < 0.08) errors.push('"starMass" below 0.08 is a brown dwarf, not a star. Use 0.08 to 8, or 0 to pick one.');
  if (typeof out.companion === 'string') {
    if (!(COMPANIONS as readonly string[]).includes(out.companion)) errors.push(`"companion" is "${out.companion}". Choose one of: ${COMPANIONS.join(', ')}.`);
    else if (out.companion !== 'none' && out.centre === 'black hole') errors.push('"companion" needs a star at the centre. Set "centre" to "star" or "companion" to "none".');
  }
  const second = typeof out.companionMass === 'number' ? out.companionMass : 0;
  if (second > 0 && second < 0.08) errors.push('"companionMass" below 0.08 is a brown dwarf, not a star. Use 0.08 or more, or 0 to pick one.');
  if (second > 0 && mass > 0 && second > mass) errors.push('"companionMass" is more than "starMass". Give the heavier star as "starMass".');
  return { recipe: errors.length ? null : (out as unknown as SystemRecipe), errors, defaulted };
}

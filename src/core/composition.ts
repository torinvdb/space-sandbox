// What a world is made of, and what follows from it.
//
// Rocky bodies are built from the star's own refractory elements: iron, nickel,
// magnesium, silicon, calcium, aluminium. Iron that stays metal sinks to the
// core; the rest of the rock is an oxide mantle. How much water a body holds
// depends on where it formed: past the frost line, water ice condenses and makes
// up a large share of the solids. The interior solver then gives radius, density
// and gravity, and the escape speed decides which gases the body can keep.
// Sources for every number are in REFERENCES.md.

import { BY_SYMBOL, formulaMass } from './elements.ts';
import { EARTH_MASS_KG, EARTH_RADIUS_M, G, cbrt, detExp, detLog, detPow, solveInterior, type Interior } from './interior.ts';

const PI = 3.141592653589793;
const BOLTZMANN = 1.380649e-23;
const AMU = 1.66053906660e-27;

/** Mass fractions of the main layers. gas is a hydrogen and helium envelope. */
export interface Bulk { iron: number; rock: number; water: number; gas: number }

export interface Gas { formula: string; name: string; molarMass: number }

/** Gases that can make up an atmosphere, lightest first. */
export const GASES: Gas[] = [
  { formula: 'H2', name: 'hydrogen', molarMass: 2.016 },
  { formula: 'He', name: 'helium', molarMass: 4.0026 },
  { formula: 'CH4', name: 'methane', molarMass: 16.043 },
  { formula: 'NH3', name: 'ammonia', molarMass: 17.031 },
  { formula: 'H2O', name: 'water vapour', molarMass: 18.015 },
  { formula: 'N2', name: 'nitrogen', molarMass: 28.014 },
  { formula: 'Ar', name: 'argon', molarMass: 39.948 },
  { formula: 'CO2', name: 'carbon dioxide', molarMass: 44.009 },
  { formula: 'SO2', name: 'sulphur dioxide', molarMass: 64.064 },
];

export interface AtmosphereCheck {
  /** Temperature of the top of the atmosphere, where molecules escape. */
  exobaseK: number;
  escapeKms: number;
  /** Gases held for billions of years: escape speed at least six times their rms thermal speed. */
  kept: string[];
  lost: string[];
}

export interface Composition {
  bulk: Bulk;
  /** Element mass fractions, largest first, down to 0.01 percent. */
  elements: [string, number][];
  interior: Interior;
  atmosphere: AtmosphereCheck;
  /** Main gases and their share by volume, estimated from what is kept and the temperature. */
  air: [string, number][];
  /** Depth of all surface water if spread evenly over the globe, km. */
  waterLayerKm: number;
  /** Where the body formed: 'inside the frost line' or 'beyond the frost line'. */
  formed: string;
  notes: string[];
}

// ---- Rock -----------------------------------------------------------------------

/** Primitive mantle oxides, weight percent (McDonough & Sun 1995). */
const MANTLE_OXIDES: [Record<string, number>, number][] = [
  [{ Si: 1, O: 2 }, 45.0], [{ Mg: 1, O: 1 }, 37.8], [{ Fe: 1, O: 1 }, 8.05], [{ Al: 2, O: 3 }, 4.45],
  [{ Ca: 1, O: 1 }, 3.55], [{ Na: 2, O: 1 }, 0.36], [{ Cr: 2, O: 3 }, 0.384], [{ Mn: 1, O: 1 }, 0.135],
  [{ Ti: 1, O: 2 }, 0.201], [{ Ni: 1, O: 1 }, 0.25], [{ K: 2, O: 1 }, 0.029], [{ P: 2, O: 5 }, 0.021],
];

/** Core alloy, weight percent: iron and nickel with a light element share (McDonough 2003). */
const CORE_ALLOY: Record<string, number> = { Fe: 85.5, Ni: 5.2, Si: 6.0, S: 1.9, Co: 0.25, Cr: 0.9, P: 0.2, C: 0.2 };

function addFormula(into: Record<string, number>, formula: Record<string, number>, mass: number) {
  const total = formulaMass(formula);
  for (const [s, n] of Object.entries(formula)) into[s] = (into[s] ?? 0) + (mass * BY_SYMBOL[s].mass * n) / total;
}

const eps = (s: string) => detExp((BY_SYMBOL[s].solarLogEps ?? 0) * 2.302585092994046);

/**
 * Core mass fraction of rock made from a star's refractory elements. Iron in
 * metal goes to the core with nickel; magnesium, silicon, calcium and aluminium
 * oxides and the oxidised iron make the mantle. feMgDex shifts the star's
 * iron to magnesium ratio from the Sun's, in dex.
 */
export function coreFraction(feMgDex: number, metalIron = 0.86): number {
  const scale = detExp(feMgDex * 2.302585092994046);
  const fe = eps('Fe') * scale * BY_SYMBOL.Fe.mass, ni = eps('Ni') * scale * BY_SYMBOL.Ni.mass;
  const core = fe * metalIron + ni;
  const mantle: Record<string, number> = {};
  addFormula(mantle, { Mg: 1, O: 1 }, eps('Mg') * formulaMass({ Mg: 1, O: 1 }));
  addFormula(mantle, { Si: 1, O: 2 }, eps('Si') * formulaMass({ Si: 1, O: 2 }));
  addFormula(mantle, { Ca: 1, O: 1 }, eps('Ca') * formulaMass({ Ca: 1, O: 1 }));
  addFormula(mantle, { Al: 2, O: 3 }, (eps('Al') / 2) * formulaMass({ Al: 2, O: 3 }));
  addFormula(mantle, { Fe: 1, O: 1 }, ((fe * (1 - metalIron)) / BY_SYMBOL.Fe.mass) * formulaMass({ Fe: 1, O: 1 }));
  let m = 0;
  for (const v of Object.values(mantle)) m += v;
  // The core also takes light elements (silicon, sulphur, oxygen) from the rock:
  // iron and nickel are 90.7 percent of the alloy by mass.
  const alloy = core / 0.907;
  return alloy / (core + m);
}

// ---- Gas giants ---------------------------------------------------------------

const JUPITER_EARTHS = 317.83;
/** Present-day solar mass fractions of hydrogen, helium and heavier elements (Asplund et al. 2009). */
const SOLAR_X = 0.7381, SOLAR_Y = 0.2485;

/** Heavy element mass of a giant planet in Earth masses: 57.9 (M / M_Jupiter)^0.61 (Thorngren et al. 2016). */
export function giantHeavyMass(massEarth: number): number {
  return 57.9 * detPow(massEarth / JUPITER_EARTHS, 0.61);
}

// ---- Atmospheres --------------------------------------------------------------

/**
 * Thermal escape. A gas stays for billions of years if the escape speed is at
 * least six times its rms speed at the exobase (the usual rule of thumb; see
 * Catling & Kasting 2017). The exobase is heated above the equilibrium
 * temperature by the star's extreme ultraviolet light, which scales with the
 * light the body gets, (T_eq / 255 K)^4 of Earth's. The 750 K at Earth's light
 * puts Earth's exobase near its measured 1000 K, and leaves Titan's near 90 K.
 * Cooling by carbon dioxide (which keeps Venus's upper air cold) and non-thermal
 * escape are left out: this is the largest simplification here.
 */
export function checkAtmosphere(escapeKms: number, equilibriumK: number): AtmosphereCheck {
  const light = (equilibriumK / 255) * (equilibriumK / 255) * (equilibriumK / 255) * (equilibriumK / 255);
  const exobaseK = equilibriumK + 750 * light;
  const kept: string[] = [], lost: string[] = [];
  for (const g of GASES) {
    const rms = Math.sqrt((3 * BOLTZMANN * exobaseK) / (g.molarMass * AMU)) / 1000;
    (escapeKms >= 6 * rms ? kept : lost).push(g.formula);
  }
  return { exobaseK: Math.round(exobaseK), escapeKms, kept, lost };
}

// ---- Putting it together -----------------------------------------------------

/** Element mass fractions of a body from its layer shares. */
export function elementsOf(bulk: Bulk): [string, number][] {
  const out: Record<string, number> = {};
  if (bulk.iron > 0) { let t = 0; for (const v of Object.values(CORE_ALLOY)) t += v; for (const [s, v] of Object.entries(CORE_ALLOY)) out[s] = (out[s] ?? 0) + (bulk.iron * v) / t; }
  if (bulk.rock > 0) { let t = 0; for (const [, w] of MANTLE_OXIDES) t += w; for (const [f, w] of MANTLE_OXIDES) addFormula(out, f, (bulk.rock * w) / t); }
  if (bulk.water > 0) addFormula(out, { H: 2, O: 1 }, bulk.water);
  if (bulk.gas > 0) { out.H = (out.H ?? 0) + bulk.gas * SOLAR_X / (SOLAR_X + SOLAR_Y); out.He = (out.He ?? 0) + bulk.gas * SOLAR_Y / (SOLAR_X + SOLAR_Y); }
  return Object.entries(out).filter(([, v]) => v >= 1e-4).sort((a, b) => b[1] - a[1]).map(([s, v]) => [s, Math.round(v * 1e6) / 1e6]);
}

/** Main gases by volume, an estimate from what the body keeps and how warm it is. */
export function estimateAir(kept: string[], surfaceK: number, hasWater: boolean, giant: boolean): [string, number][] {
  const has = (f: string) => kept.includes(f);
  if (giant || has('H2')) return [['H2', 0.86], ['He', 0.136], ['CH4', 0.003]].filter(([f]) => has(f as string) || giant) as [string, number][];
  if (!has('CO2')) return [];
  // Hot worlds bake carbon dioxide out of their rocks, as on Venus.
  if (surfaceK > 400) return has('N2') ? [['CO2', 0.965], ['N2', 0.035]] : [['CO2', 0.98], ['SO2', 0.02]];
  // Cold, small worlds keep only the heavy gases, as on Mars.
  if (!has('N2')) return [['CO2', 0.95], ['Ar', 0.03], ['N2', 0.02]];
  // Temperate worlds with water: rain draws carbon dioxide down into rock, nitrogen is left.
  if (hasWater && surfaceK > 250 && surfaceK < 330) return [['N2', 0.9], ['Ar', 0.01], ['CO2', 0.04], ['H2O', 0.05]];
  // Cold worlds that keep nitrogen, as on Titan.
  if (surfaceK < 150 && has('CH4')) return [['N2', 0.95], ['CH4', 0.05]];
  return [['N2', 0.75], ['CO2', 0.24], ['Ar', 0.01]];
}

export interface Formation {
  massEarth: number;
  /** Orbit around the star in AU (for a moon, its planet's orbit). */
  aAu: number;
  frostLineAu: number;
  /** Iron to magnesium of the star relative to the Sun, dex. */
  feMgDex: number;
  /** 0 to 1: random draw that sets how much water a body inside the frost line got delivered. */
  waterDraw: number;
  /** A giant impact stripped part of the mantle, as Mercury's may have been. */
  stripped: number;
}

/** Bulk layers of a rocky body from where and how it formed. */
export function rockyBulk(f: Formation): { bulk: Bulk; formed: string; notes: string[] } {
  const notes: string[] = [];
  let core = coreFraction(f.feMgDex);
  if (f.stripped > 0) {
    // Removing part of the mantle raises the core's share.
    const mantleLeft = (1 - core) * (1 - f.stripped);
    core = core / (core + mantleLeft);
    notes.push(`A giant impact stripped ${Math.round(f.stripped * 100)} percent of the mantle.`);
  }
  // Water: delivered in small amounts inside the frost line, condensed as ice beyond it.
  const x = f.aAu / f.frostLineAu;
  const inner = detExp(detLog(1e-4) + f.waterDraw * (detLog(1.5e-3) - detLog(1e-4)));
  const outer = 0.3 + 0.2 * f.waterDraw;
  const s = x <= 0.8 ? 0 : x >= 1.2 ? 1 : ((x - 0.8) / 0.4) * ((x - 0.8) / 0.4) * (3 - 2 * ((x - 0.8) / 0.4));
  const water = inner + (outer - inner) * s;
  const rock = 1 - water;
  return {
    bulk: { iron: Math.round(core * rock * 1e5) / 1e5, rock: Math.round((1 - core) * rock * 1e5) / 1e5, water: Math.round(water * 1e6) / 1e6, gas: 0 },
    formed: x < 1 ? 'inside the frost line' : 'beyond the frost line',
    notes,
  };
}

/** Everything that follows from a rocky body's bulk layers. */
export function rockyComposition(massEarth: number, bulk: Bulk, formed: string, equilibriumK: number, notes: string[] = []): Composition {
  const interior = solveInterior(massEarth, bulk);
  const atmosphere = checkAtmosphere(interior.escapeKms, equilibriumK);
  // A third of the water sits at the surface; the rest is bound in the mantle (Earth holds one to two oceans' worth there).
  const surfaceWater = bulk.water * massEarth * EARTH_MASS_KG / 3;
  const R = interior.radiusKm * 1000;
  const waterLayerKm = surfaceWater / 1000 / (4 * PI * R * R) / 1000;
  return { bulk, elements: elementsOf(bulk), interior, atmosphere, air: [], waterLayerKm: Math.round(waterLayerKm * 1000) / 1000, formed, notes };
}

/** A giant: hydrogen and helium around a heavy element core. Its radius comes from the giant relation in system.ts. */
export function giantComposition(massEarth: number, radiusKm: number, equilibriumK: number, iceGiant: boolean): Composition {
  // Ice giants are mostly water, ammonia and methane ices with a thin envelope (Uranus and Neptune: 10 to 20 percent gas).
  const z = iceGiant ? 0.85 : Math.min(0.9, giantHeavyMass(massEarth) / massEarth);
  const heavy = z;
  const bulk: Bulk = { iron: Math.round(heavy * 0.2 * 1e5) / 1e5, rock: Math.round(heavy * 0.3 * 1e5) / 1e5, water: Math.round(heavy * 0.5 * 1e5) / 1e5, gas: Math.round((1 - heavy) * 1e5) / 1e5 };
  const M = massEarth * EARTH_MASS_KG, R = radiusKm * 1000;
  const escapeKms = Math.sqrt((2 * G * M) / R) / 1000;
  const interior: Interior = {
    radiusKm, density: M / ((4 / 3) * PI * R * R * R), centralPressureGPa: 0, centralDensity: 0,
    gravity: (G * M) / (R * R), escapeKms, inertiaFactor: iceGiant ? 0.23 : 0.26, layers: [],
  };
  const atmosphere = checkAtmosphere(escapeKms, equilibriumK);
  return {
    bulk, elements: elementsOf(bulk), interior, atmosphere, air: estimateAir(atmosphere.kept, equilibriumK, false, true),
    waterLayerKm: 0, formed: 'beyond the frost line',
    notes: [iceGiant ? 'Ice giant: mostly water, ammonia and methane ices under a hydrogen and helium envelope.' : `Heavy elements: ${Math.round(giantHeavyMass(massEarth) * 10) / 10} Earth masses (Thorngren et al. 2016). The interior is not solved; the radius follows the giant mass-radius relation.`],
  };
}

/** Fluid Roche limit in planet radii for a satellite of the given density, kg/m^3 (2.44 (rho_planet / rho_satellite)^(1/3)). */
export function rocheLimit(planetDensity: number, satelliteDensity: number): number {
  return 2.44 * cbrt(planetDensity / satelliteDensity);
}

export { EARTH_RADIUS_M };

/**
 * The mass a rocky body of the given radius and layers must have, by bisection
 * on the interior solver. Used for standalone planet recipes, which set a
 * radius rather than a mass.
 */
export function massForRadius(radiusKm: number, bulk: Bulk): number {
  let lo = 1e-5, hi = 40;
  for (let i = 0; i < 26 && hi > lo * 1.002; i++) {
    const mid = Math.sqrt(lo * hi);
    if (solveInterior(mid, bulk).radiusKm < radiusKm) lo = mid; else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

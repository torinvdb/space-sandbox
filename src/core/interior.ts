// The inside of a solid planet: layers of iron, rock and water, each squeezed by
// the weight of everything above it.
//
// Hydrostatic equilibrium is integrated from the centre outward in the mass
// coordinate m:
//   dr/dm = 1 / (4 pi r^2 rho)        dP/dm = -G m / (4 pi r^4)
// with density from a laboratory equation of state for each material. The
// central pressure is found by bisection so that the pressure reaches zero at
// the surface. This is the method of Seager et al. (2007) and Zeng & Sasselov
// (2013); see REFERENCES.md for the equations of state and their sources.
//
// Temperature is left out (cold equations of state). For rocky planets this
// shifts radii by a few percent; the solar system checks in test/interior.test.ts
// show how far.
//
// Determinism: only + - * / sqrt and the exp and log below, which are built from
// the same operations, so every machine gets the same radius to the last bit.

export const G = 6.6743e-11;
export const EARTH_MASS_KG = 5.9722e24;
export const EARTH_RADIUS_M = 6.371e6;
const PI = 3.141592653589793;
const LN2 = 0.6931471805599453;

/** e^x from arithmetic alone: x = k ln 2 + r, then a Taylor series in r. */
export function detExp(x: number): number {
  if (x > 700) return Infinity;
  if (x < -700) return 0;
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  let term = 1, sum = 1;
  for (let i = 1; i < 20; i++) { term = (term * r) / i; sum += term; }
  let scale = 1;
  const two = k > 0 ? 2 : 0.5;
  for (let i = 0; i < Math.abs(k); i++) scale *= two;
  return sum * scale;
}

/** Natural log from arithmetic alone: halve or double into [0.75, 1.5], then 2 atanh((m-1)/(m+1)). */
export function detLog(x: number): number {
  if (!(x > 0)) return -Infinity;
  let m = x, k = 0;
  while (m > 1.5) { m /= 2; k++; }
  while (m < 0.75) { m *= 2; k--; }
  const y = (m - 1) / (m + 1), y2 = y * y;
  let term = y, sum = 0;
  for (let i = 1; i < 60; i += 2) { sum += term / i; term *= y2; }
  return 2 * sum + k * LN2;
}

export const detPow = (x: number, p: number) => (x <= 0 ? 0 : detExp(p * detLog(x)));

/** Cube root by Newton steps. */
export function cbrt(x: number): number {
  if (x <= 0) return 0;
  let y = x > 1 ? x / 3 + 0.5 : x + 0.25;
  for (let i = 0; i < 80; i++) {
    const next = (2 * y + x / (y * y)) / 3;
    if (next === y) break;
    y = next;
  }
  return y;
}

/** One phase of a material: reference density (kg/m^3), bulk modulus K0 (Pa) and its pressure derivative. */
export interface Phase {
  name: string;
  eos: 'vinet' | 'bme3';
  rho0: number;
  K0: number;
  K0p: number;
}

/** A layer material: its phases from low pressure up, with the pressure (Pa) where each one gives way to the next. */
export interface Material {
  id: 'iron' | 'rock' | 'water';
  name: string;
  phases: Phase[];
  above: number[];
}

export const MATERIALS: Record<'iron' | 'rock' | 'water', Material> = {
  iron: {
    id: 'iron', name: 'Iron-nickel core',
    // Hexagonal close-packed iron, Vinet fit (Anderson et al. 2001, as used by Seager et al. 2007).
    phases: [{ name: 'epsilon iron', eos: 'vinet', rho0: 8300, K0: 156.2e9, K0p: 6.08 }],
    above: [],
  },
  rock: {
    id: 'rock', name: 'Silicate mantle',
    phases: [
      // Olivine, the upper mantle (forsterite; Downs et al. 1996).
      { name: 'olivine', eos: 'bme3', rho0: 3220, K0: 128e9, K0p: 4.3 },
      // Bridgmanite (MgSiO3 perovskite), the lower mantle (Karki et al. 2000, as used by Seager et al. 2007).
      { name: 'bridgmanite', eos: 'bme3', rho0: 4100, K0: 247e9, K0p: 3.97 },
    ],
    above: [23e9],
  },
  water: {
    id: 'water', name: 'Water and ice',
    phases: [
      { name: 'liquid water', eos: 'bme3', rho0: 998, K0: 2.2e9, K0p: 5.0 },
      // Ice VII (Frank et al. 2004, as used by Seager et al. 2007).
      { name: 'ice VII', eos: 'bme3', rho0: 1460, K0: 23.7e9, K0p: 4.15 },
    ],
    above: [2.2e9],
  },
};

/** Pressure at a density, for one phase. */
export function pressureOf(p: Phase, rho: number): number {
  if (p.eos === 'vinet') {
    const x = cbrt(p.rho0 / rho);
    return 3 * p.K0 * (1 - x) / (x * x) * detExp(1.5 * (p.K0p - 1) * (1 - x));
  }
  // Third order Birch-Murnaghan.
  const c = cbrt(rho / p.rho0), c2 = c * c;
  const e7 = c2 * c2 * c2 * c, e5 = c2 * c2 * c;
  return 1.5 * p.K0 * (e7 - e5) * (1 + 0.75 * (p.K0p - 4) * (c2 - 1));
}

export function phaseAt(m: Material, P: number): Phase {
  let i = 0;
  while (i < m.above.length && P >= m.above[i]) i++;
  return m.phases[i];
}

/** Density at a pressure, by bisection on the equation of state. */
export function densityAt(m: Material, P: number): number {
  const p = phaseAt(m, P);
  if (P <= 0) return p.rho0;
  // Newton steps on the compression, falling back to bisection if a step leaves the bracket.
  let lo = p.rho0, hi = p.rho0 * 2;
  while (pressureOf(p, hi) < P && hi < p.rho0 * 1e4) { lo = hi; hi *= 2; }
  let rho = (lo + hi) / 2;
  for (let i = 0; i < 40; i++) {
    const f = pressureOf(p, rho) - P;
    if (f < 0) lo = rho; else hi = rho;
    const d = (pressureOf(p, rho * 1.000001) - pressureOf(p, rho)) / (rho * 0.000001);
    let next = d > 0 ? rho - f / d : (lo + hi) / 2;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - rho) <= rho * 1e-12) return next;
    rho = next;
  }
  return rho;
}

export interface Layers { iron: number; rock: number; water: number }

export interface LayerInfo {
  material: 'iron' | 'rock' | 'water';
  /** Outer radius of the layer in km. */
  outerKm: number;
  /** Pressure at the bottom and top of the layer in GPa. */
  bottomGPa: number;
  topGPa: number;
  /** Mean density in kg/m^3. */
  meanDensity: number;
  /** Phases found in the layer, from the bottom up. */
  phases: string[];
}

export interface Interior {
  radiusKm: number;
  /** Mean density, kg/m^3. */
  density: number;
  centralPressureGPa: number;
  centralDensity: number;
  /** Surface gravity, m/s^2. */
  gravity: number;
  /** Escape speed, km/s. */
  escapeKms: number;
  /** Moment of inertia factor I / (M R^2): 0.4 for a uniform ball, less when mass sits at the centre. */
  inertiaFactor: number;
  layers: LayerInfo[];
}

const ORDER: ('iron' | 'rock' | 'water')[] = ['iron', 'rock', 'water'];
const STEPS = 160;

interface Run { ok: boolean; r: number; P: number; inertia: number; layers: LayerInfo[] }

/** Integrates outward from a central pressure. ok is false if the pressure ran out before the mass did. */
function integrate(M: number, layers: Layers, Pc: number, keep: boolean): Run {
  const first = ORDER.find((k) => layers[k] > 0) ?? 'rock';
  const rhoC = densityAt(MATERIALS[first], Pc);
  // Mass grid m = M t^3, so steps are fine near the centre where r grows as m^(1/3).
  let t = 1e-4;
  let m = M * t * t * t;
  let r = cbrt((3 * m) / (4 * PI * rhoC));
  let P = Pc;
  let inertia = (2 / 5) * m * r * r;
  let done = 0;
  const out: LayerInfo[] = [];
  for (const key of ORDER) {
    const share = layers[key];
    if (share <= 0) continue;
    done += share;
    const tEnd = cbrt(done > 0.999999 ? 1 : done);
    const steps = Math.max(8, Math.round(STEPS * (tEnd - t)));
    const dt = (tEnd - t) / steps;
    const mat = MATERIALS[key];
    const bottom = P;
    const phases: string[] = [];
    const m0 = m, r0 = r;
    const f = (tt: number, rr: number, PP: number): [number, number] => {
      const mm = M * tt * tt * tt, dm = 3 * M * tt * tt;
      const rho = densityAt(mat, PP > 0 ? PP : 0);
      return [dm / (4 * PI * rr * rr * rho), (-G * mm * dm) / (4 * PI * rr * rr * rr * rr)];
    };
    for (let i = 0; i < steps; i++) {
      if (keep) { const ph = phaseAt(mat, P).name; if (phases[phases.length - 1] !== ph) phases.push(ph); }
      const [a1, b1] = f(t, r, P);
      const [a2, b2] = f(t + dt / 2, r + (a1 * dt) / 2, P + (b1 * dt) / 2);
      const [a3, b3] = f(t + dt / 2, r + (a2 * dt) / 2, P + (b2 * dt) / 2);
      const [a4, b4] = f(t + dt, r + a3 * dt, P + b3 * dt);
      const rNext = r + (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
      P += (dt / 6) * (b1 + 2 * b2 + 2 * b3 + b4);
      const mNext = M * (t + dt) * (t + dt) * (t + dt);
      // A thin shell holds its mass at its mean radius squared, times 2/3.
      inertia += (2 / 3) * (mNext - m) * ((r * r + rNext * rNext) / 2);
      r = rNext; m = mNext; t += dt;
      if (P < 0 && (done < 0.999999 || i < steps - 1)) return { ok: false, r, P, inertia, layers: out };
    }
    if (keep) {
      const vol = (4 / 3) * PI * (r * r * r - r0 * r0 * r0);
      out.push({ material: key, outerKm: r / 1000, bottomGPa: bottom / 1e9, topGPa: Math.max(P, 0) / 1e9, meanDensity: (m - m0) / vol, phases });
    }
  }
  return { ok: true, r, P, inertia, layers: out };
}

/**
 * Solves a planet's structure. massEarth in Earth masses; layer shares are mass
 * fractions and are normalised. Valid for solid and water worlds up to about
 * 20 Earth masses, where the cold equations of state still hold.
 */
export function solveInterior(massEarth: number, layers: Layers): Interior {
  const sum = layers.iron + layers.rock + layers.water;
  const L: Layers = sum > 0 ? { iron: layers.iron / sum, rock: layers.rock / sum, water: layers.water / sum } : { iron: 0, rock: 1, water: 0 };
  const M = massEarth * EARTH_MASS_KG;
  // Bisection on the central pressure, geometric because it spans decades.
  let lo = 1e7, hi = 1e14;
  for (let i = 0; i < 64 && hi > lo * 1.0000001; i++) {
    const mid = Math.sqrt(lo * hi);
    if (integrate(M, L, mid, false).ok) hi = mid; else lo = mid;
  }
  const run = integrate(M, L, hi, true);
  const R = run.r;
  const rhoC = densityAt(MATERIALS[ORDER.find((k) => L[k] > 0) ?? 'rock'], hi);
  return {
    radiusKm: R / 1000,
    density: M / ((4 / 3) * PI * R * R * R),
    centralPressureGPa: hi / 1e9,
    centralDensity: rhoC,
    gravity: (G * M) / (R * R),
    escapeKms: Math.sqrt((2 * G * M) / R) / 1000,
    inertiaFactor: run.inertia / (M * R * R),
    layers: run.layers,
  };
}

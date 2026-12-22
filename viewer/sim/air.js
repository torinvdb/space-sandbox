// What the air of a world looks like, worked out from the gases in it.
//
// Each gas scatters light by its refractive index (Rayleigh), so the colour and
// depth of the sky follow from the gas mix, the surface pressure, gravity and
// temperature. Dust and haze (Mie) are added by kind of atmosphere. Light that
// scatters more than once uses the lookup tables of Hillaire, "A Scalable and
// Production Ready Sky and Atmosphere Rendering Technique" (2020), and the
// transmittance table uses the mapping of Bruneton and Neyret, "Precomputed
// Atmospheric Scattering" (2008). Written from the papers; see REFERENCES.md.
//
// The tables are built here on the processor, so the tests can check them and
// every viewer reads the same ones. Lengths in the tables are planet radii.

const BOLTZMANN = 1.380649e-23;
const AMU = 1.66053906660e-27;
/** Molecules per cubic metre at 0 C and one atmosphere (Loschmidt). */
const LOSCHMIDT = 2.6867811e25;

/** Wavelengths that stand for red, green and blue, in metres. */
export const WAVELENGTHS = [680e-9, 550e-9, 440e-9];

// Refractive index minus one at 0 C and one atmosphere near 550 nm, a dispersion
// term B in (n-1) = A (1 + B / wavelength^2, micrometres), the King factor for
// molecules that are not round, and the mass in atomic units.
const GASES = {
  H2: { a: 1.36e-4, b: 7.7e-3, king: 1.02, mass: 2.016 },
  He: { a: 3.48e-5, b: 2.3e-3, king: 1, mass: 4.0026 },
  CH4: { a: 4.26e-4, b: 1.45e-2, king: 1, mass: 16.043 },
  NH3: { a: 3.7e-4, b: 1.2e-2, king: 1.01, mass: 17.031 },
  H2O: { a: 2.5e-4, b: 1e-2, king: 1, mass: 18.015 },
  N2: { a: 2.92e-4, b: 7.5e-3, king: 1.034, mass: 28.014 },
  O2: { a: 2.66e-4, b: 7.5e-3, king: 1.096, mass: 31.998 },
  Ar: { a: 2.79e-4, b: 5.6e-3, king: 1, mass: 39.948 },
  CO2: { a: 4.39e-4, b: 6.4e-3, king: 1.15, mass: 44.009 },
  SO2: { a: 6.6e-4, b: 1.2e-2, king: 1.05, mass: 64.064 },
};

/** Rayleigh cross section of one molecule in square metres. */
export function rayleighCrossSection(gas, wavelength) {
  const g = GASES[gas];
  const n = 1 + g.a * (1 + g.b / (wavelength * 1e6) ** 2);
  const k = (n * n - 1) / (n * n + 2);
  return ((24 * Math.PI ** 3 * k * k) / (wavelength ** 4 * LOSCHMIDT ** 2)) * g.king;
}

/** Used when a world has no gas list of its own. */
const USUAL = {
  thin: [['CO2', 0.95], ['Ar', 0.03], ['N2', 0.02]],
  standard: [['N2', 0.78], ['O2', 0.21], ['Ar', 0.01]],
  thick: [['CO2', 0.965], ['N2', 0.035]],
};
/** Surface pressure in bar for each kind of atmosphere: Mars, Earth, and enough CO2 for the greenhouse the model gives. */
const BAR = { none: 0, thin: 0.0064, standard: 1.013, thick: 2 };

// Dust and haze. depth: optical depth straight up in green light, height: scale
// height in metres (0: the same as the gas), white: share of light scattered and
// not absorbed, g: how strongly it scatters forward. The dust absorbs blue as
// iron oxide does, after the Mars Pathfinder sky (Tomasko et al. 1999); blue
// light is thrown more tightly forward, which makes the glow round a low sun blue.
const HAZE = {
  thin: { depth: 0.45, height: 0, white: [0.95, 0.87, 0.76], g: [0.6, 0.68, 0.82], tilt: [1, 1, 1] },
  standard: { depth: 0.0053, height: 1200, white: [0.9, 0.9, 0.9], g: [0.8, 0.8, 0.8], tilt: [1, 1, 1] },
  thick: { depth: 0.3, height: 5000, white: [0.995, 0.98, 0.92], g: [0.74, 0.75, 0.76], tilt: [0.9, 1, 1.1] },
};

/**
 * The air over a world, in metres.
 * kind: none, thin, standard or thick. gases: [formula, share by volume] pairs.
 * oxygen: true adds the ozone layer that oxygen makes.
 */
export function airOf({ kind = 'standard', gases, gravity = 9.81, kelvin = 288, radiusKm = 6371, oxygen = kind === 'standard', bar = BAR[kind], haze = 1 }) {
  const mix = gases?.length ? gases : USUAL[kind];
  if (kind === 'none' || !mix || bar <= 0) return null;
  let share = 0, mass = 0;
  for (const [f, x] of mix) if (GASES[f]) { share += x; mass += x * GASES[f].mass; }
  mass /= share;
  const height = (BOLTZMANN * kelvin) / (mass * AMU * gravity);
  const molecules = (bar * 1e5) / (BOLTZMANN * kelvin);
  const rayleigh = WAVELENGTHS.map((w) => {
    let s = 0;
    for (const [f, x] of mix) if (GASES[f]) s += (x / share) * rayleighCrossSection(f, w);
    return s * molecules;
  });
  const dust = HAZE[kind];
  const mieHeight = dust.height || height;
  const mieExt = dust.tilt.map((t) => (haze * dust.depth * t) / mieHeight);
  return {
    radius: radiusKm * 1000, bar, mass, height, rayleigh, mieHeight,
    mieScatter: mieExt.map((e, i) => e * dust.white[i]), mieExtinct: mieExt, g: dust.g,
    // Ozone after Hillaire (2020), in a layer 15 to 40 km up on Earth.
    ozone: oxygen ? [0.65e-6, 1.881e-6, 0.085e-6] : [0, 0, 0],
    ozoneCentre: height * 2.96, ozoneWidth: height * 1.77,
    top: Math.max(height * 9, mieHeight * 7, 20000),
  };
}

/**
 * The same air drawn taller by the factor k, and thinner so that it is as
 * opaque face on as before. Seen from far off a true atmosphere is a hairline.
 * Lengths in the result are planet radii.
 */
export function scaleAir(air, k = 1, density = 1) {
  const R = air.radius, thin = density / k;
  const beta = (v) => v.map((x) => x * R * thin);
  return {
    height: (air.height * k) / R, mieHeight: (air.mieHeight * k) / R, top: (air.top * k) / R,
    rayleigh: beta(air.rayleigh), mieScatter: beta(air.mieScatter), mieExtinct: beta(air.mieExtinct), g: air.g,
    ozone: beta(air.ozone), ozoneCentre: (air.ozoneCentre * k) / R, ozoneWidth: (air.ozoneWidth * k) / R,
  };
}

/** Gas, haze and ozone at height h, relative to the ground (ozone: to its peak). */
function densities(a, h) {
  return [Math.exp(-h / a.height), Math.exp(-h / a.mieHeight), Math.max(0, 1 - Math.abs(h - a.ozoneCentre) / a.ozoneWidth)];
}

/** Distance from height h to the top of the air along a ray whose cosine to straight up is mu. */
function toTop(a, h, mu) {
  const r = 1 + h;
  return -r * mu + Math.sqrt(Math.max(0, (a.top - h) * (2 + a.top + h) + r * r * mu * mu));
}
/** Distance to the ground, or -1 if the ray misses it. */
function toGround(h, mu) {
  const r = 1 + h, disc = r * r * mu * mu - h * (2 + h);
  if (mu >= 0 || disc < 0) return -1;
  return -r * mu - Math.sqrt(disc);
}

export const TRANSMIT_W = 256, TRANSMIT_H = 64, MULTI = 32;

/** Share of light that survives from each height and direction to the top of the air: RGBA floats, TRANSMIT_W by TRANSMIT_H. */
export function transmittanceTable(a) {
  const out = new Float32Array(TRANSMIT_W * TRANSMIT_H * 4);
  const H = Math.sqrt(a.top * (2 + a.top));
  for (let y = 0; y < TRANSMIT_H; y++) {
    const rho = (y / (TRANSMIT_H - 1)) * H;
    const h = Math.min(a.top, Math.sqrt(1 + rho * rho) - 1), r = 1 + h;
    const dMin = a.top - h, dMax = rho + H;
    for (let x = 0; x < TRANSMIT_W; x++) {
      const d = dMin + (x / (TRANSMIT_W - 1)) * (dMax - dMin);
      const mu = d <= 1e-12 ? 1 : Math.max(-1, Math.min(1, (H * H - rho * rho - d * d) / (2 * r * d)));
      const STEPS = 48;
      let dR = 0, dM = 0, dO = 0, prev = 0;
      for (let i = 0; i < STEPS; i++) {
        // Steps crowd toward the start of the ray, where the air is usually densest.
        const next = d * ((i + 1) / STEPS) ** 1.6, seg = next - prev, t = prev + seg / 2;
        prev = next;
        const at = Math.sqrt(Math.max(0, r * r + t * t + 2 * r * mu * t)) - 1;
        const q = densities(a, Math.max(0, at));
        dR += q[0] * seg; dM += q[1] * seg; dO += q[2] * seg;
      }
      const o = (y * TRANSMIT_W + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = Math.exp(-(a.rayleigh[c] * dR + a.mieExtinct[c] * dM + a.ozone[c] * dO));
      out[o + 3] = 1;
    }
  }
  return out;
}

/** Bilinear read of the transmittance table into out. Zero when the ground is in the way. */
export function transmittance(a, table, h, mu, out = [0, 0, 0]) {
  const r = 1 + h, H = Math.sqrt(a.top * (2 + a.top)), rho = Math.sqrt(h * (2 + h));
  const horizon = mu + rho / r;
  if (horizon < 0) { out[0] = out[1] = out[2] = 0; return out; }
  const dMin = a.top - h, dMax = rho + H;
  const u = Math.min(1, Math.max(0, (toTop(a, h, mu) - dMin) / Math.max(dMax - dMin, 1e-9))) * (TRANSMIT_W - 1);
  const v = Math.min(1, rho / H) * (TRANSMIT_H - 1);
  const x = Math.min(TRANSMIT_W - 2, Math.floor(u)), y = Math.min(TRANSMIT_H - 2, Math.floor(v)), fx = u - x, fy = v - y;
  const o = (y * TRANSMIT_W + x) * 4, p = o + TRANSMIT_W * 4;
  for (let c = 0; c < 3; c++) {
    out[c] = (table[o + c] * (1 - fx) + table[o + 4 + c] * fx) * (1 - fy) + (table[p + c] * (1 - fx) + table[p + 4 + c] * fx) * fy;
  }
  return out;
}

/** Light arriving after two or more bounces, for a sun of strength 1: MULTI by MULTI, sun height across, height up. */
export function multiScatterTable(a, table, groundAlbedo = 0.2) {
  const out = new Float32Array(MULTI * MULTI * 4);
  const DIRS = 8, STEPS = 20, iso = 1 / (4 * Math.PI);
  const lit = [0, 0, 0];
  for (let y = 0; y < MULTI; y++) {
    const h = a.top * Math.max(1e-4, ((y + 0.5) / MULTI) ** 2);
    const r = 1 + h;
    for (let x = 0; x < MULTI; x++) {
      const muS = (x / (MULTI - 1)) * 2 - 1, sinS = Math.sqrt(1 - muS * muS);
      const sum = [0, 0, 0], back = [0, 0, 0];
      for (let i = 0; i < DIRS; i++) for (let j = 0; j < DIRS / 2; j++) {
        const mu = 1 - (2 * (i + 0.5)) / DIRS, sin = Math.sqrt(1 - mu * mu), phi = (Math.PI * (j + 0.5)) / (DIRS / 2);
        const cosA = sin * sinS * Math.cos(phi) + mu * muS;
        const ground = toGround(h, mu), end = ground > 0 ? ground : toTop(a, h, mu);
        const keep = [1, 1, 1];
        let prev = 0;
        for (let s = 0; s < STEPS; s++) {
          const next = end * ((s + 1) / STEPS) ** 2, seg = next - prev, t = prev + seg * 0.5;
          prev = next;
          const rt = Math.sqrt(r * r + t * t + 2 * r * mu * t), ht = Math.max(0, rt - 1);
          const q = densities(a, ht);
          transmittance(a, table, ht, (r * muS + t * cosA) / rt, lit);
          for (let c = 0; c < 3; c++) {
            const scat = a.rayleigh[c] * q[0] + a.mieScatter[c] * q[1];
            const ext = a.rayleigh[c] * q[0] + a.mieExtinct[c] * q[1] + a.ozone[c] * q[2];
            const through = Math.exp(-ext * seg), gain = ext > 1e-9 ? (keep[c] * (1 - through)) / ext : keep[c] * seg;
            sum[c] += gain * scat * lit[c] * iso;
            back[c] += gain * scat;
            keep[c] *= through;
          }
        }
        if (ground > 0) {
          const rt = 1, muG = (r * muS + end * cosA) / rt;
          transmittance(a, table, 0, muG, lit);
          for (let c = 0; c < 3; c++) sum[c] += (keep[c] * lit[c] * Math.max(0, muG) * groundAlbedo) / Math.PI;
        }
      }
      const n = DIRS * (DIRS / 2), o = (y * MULTI + x) * 4;
      for (let c = 0; c < 3; c++) {
        const f = Math.min(0.97, back[c] / n);
        out[o + c] = sum[c] / n / (1 - f);
      }
      out[o + 3] = 1;
    }
  }
  return out;
}

export function multiScatter(a, table, h, muS, out = [0, 0, 0]) {
  const u = Math.min(1, Math.max(0, muS * 0.5 + 0.5)) * (MULTI - 1);
  const v = Math.min(MULTI - 1, Math.max(0, Math.sqrt(Math.min(1, h / a.top)) * MULTI - 0.5));
  const x = Math.min(MULTI - 2, Math.floor(u)), y = Math.min(MULTI - 2, Math.floor(v)), fx = u - x, fy = v - y;
  const o = (y * MULTI + x) * 4, p = o + MULTI * 4;
  for (let c = 0; c < 3; c++) out[c] = (table[o + c] * (1 - fx) + table[o + 4 + c] * fx) * (1 - fy) + (table[p + c] * (1 - fx) + table[p + 4 + c] * fx) * fy;
  return out;
}

export function phaseRayleigh(mu) { return (3 / (16 * Math.PI)) * (1 + mu * mu); }
export function phaseMie(mu, g) {
  return ((3 / (8 * Math.PI)) * (1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5);
}

/** Colour of the sky along one ray, for tests and small previews. Angles in radians; the sun has strength 1. */
export function skyColour(a, tables, { height = 0, elevation, azimuth = 0, sunElevation }, STEPS = 64) {
  const h = height, r = 1 + h, mu = Math.sin(elevation), muS = Math.sin(sunElevation);
  const cosA = mu * muS + Math.cos(elevation) * Math.cos(sunElevation) * Math.cos(azimuth);
  const ground = toGround(h, mu), end = ground > 0 ? ground : toTop(a, h, mu);
  const out = [0, 0, 0], keep = [1, 1, 1], lit = [0, 0, 0], more = [0, 0, 0];
  let prev = 0;
  for (let s = 0; s < STEPS; s++) {
    const next = end * ((s + 1) / STEPS) ** 2, seg = next - prev, t = prev + seg * 0.5;
    prev = next;
    const rt = Math.sqrt(r * r + t * t + 2 * r * mu * t), ht = Math.max(0, rt - 1), muT = (r * muS + t * cosA) / rt;
    const q = densities(a, ht);
    transmittance(a, tables.transmit, ht, muT, lit);
    multiScatter(a, tables.multi, ht, muT, more);
    for (let c = 0; c < 3; c++) {
      const sR = a.rayleigh[c] * q[0], sM = a.mieScatter[c] * q[1];
      const ext = sR + a.mieExtinct[c] * q[1] + a.ozone[c] * q[2];
      const through = Math.exp(-ext * seg), gain = ext > 1e-9 ? (keep[c] * (1 - through)) / ext : keep[c] * seg;
      out[c] += gain * (lit[c] * (sR * phaseRayleigh(cosA) + sM * phaseMie(cosA, a.g[c])) + more[c] * (sR + sM));
      keep[c] *= through;
    }
  }
  return out;
}

/** Brightness of a level white surface lit by the whole sky, sun height across, for a sun of strength 1. */
export function skyTable(a, tables) {
  const out = new Float32Array(MULTI * 4), RINGS = 8, ROUND = 10;
  for (let x = 0; x < MULTI; x++) {
    const sunElevation = Math.asin((x / (MULTI - 1)) * 2 - 1);
    if (sunElevation < -0.35) continue;
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < ROUND; j++) {
      const m = (i + 0.5) / RINGS;
      const c = skyColour(a, tables, { elevation: Math.asin(m), azimuth: (Math.PI * (j + 0.5)) / ROUND, sunElevation }, 24);
      for (let k = 0; k < 3; k++) out[x * 4 + k] += (c[k] * m * 2) / (RINGS * ROUND);
    }
  }
  return out;
}

/** All the tables for an air made with scaleAir. */
export function airTables(a) {
  const transmit = transmittanceTable(a), multi = multiScatterTable(a, transmit);
  return { transmit, multi, sky: skyTable(a, { transmit, multi }) };
}

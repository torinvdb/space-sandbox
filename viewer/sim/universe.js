// Where the stars round a sun, the galaxy it sits in, and the galaxies beyond are placed.
// Lengths are thousands of light years for the galaxy and millions of light years beyond it. The sun is the origin.
//
// The large scale pattern of sheets, threads and empty voids follows Zel'dovich (1970): start from an even
// grid and carry every galaxy along the slope of a random potential until the streams begin to cross.

import { randomFrom } from './orbweb.js';

/** Distance of the sun from the middle of its galaxy, in thousands of light years (GRAVITY Collaboration 2019: 26.7). */
export const SUN_RADIUS = 26.7;
/** Tangent of the winding angle of the arms, 12.5 degrees. */
export const PITCH = Math.tan((12.5 * Math.PI) / 180);

const gauss = (rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const ball = (rand) => { let v; do v = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1]; while (Math.hypot(...v) > 1); return v; };

/** Colour of a star by its warmth from 0 (red) to 1 (blue white). */
function tint(w) {
  return w < 0.5 ? [1, 0.55 + 0.7 * w, 0.28 + 1.2 * w] : [1 - 0.7 * (w - 0.5), 0.9 - 0.2 * (w - 0.5), 0.88 + 0.24 * (w - 0.5)];
}

/**
 * Stars as [x, y, z, light, r, g, b, reach]. Shells of doubling size hold the same number of stars each, and the
 * larger the shell the brighter its stars, because only bright ones show from further off. `reach` is the shell's size.
 */
export function layStars({ seed = 1, perShell = 1800, shells = 15 } = {}) {
  const rand = randomFrom(seed), out = [];
  for (let k = 0; k < shells; k++) {
    const reach = 0.012 * 2 ** k;
    for (let i = 0; i < perShell; i++) {
      const [x, y, z] = ball(rand), thick = Math.min(reach, 0.5);
      const at = [x * reach, y * thick, z * reach], r = Math.hypot(at[0] - SUN_RADIUS, at[2]);
      if (rand() > Math.exp((SUN_RADIUS - Math.max(r, 6)) / 9) * 0.5 || Math.hypot(...at) < 0.004) continue;
      out.push(...at, reach * reach * Math.exp(gauss(rand) * 0.9), ...tint(Math.min(1, Math.max(0, 0.55 + gauss(rand) * 0.3))), reach);
    }
  }
  return new Float32Array(out);
}

/** Bright young stars and clusters of the whole galaxy, in the layout of layStars, thickest on the arms. */
export function layClusters({ seed = 1, count = 90000 } = {}) {
  const rand = randomFrom(seed ^ 0x5bd1), out = [];
  while (out.length < count * 8) {
    const r = -14 * Math.log(1 - rand() * 0.985), ang = rand() * 2 * Math.PI, wave = 2 * (ang + Math.log(r + 1e-3) / PITCH);
    if (r < 3 || rand() > (0.5 + 0.5 * Math.cos(wave)) ** 3 + 0.05) continue;
    const j = r * 0.03, x = r * Math.cos(ang) + gauss(rand) * j + SUN_RADIUS, z = r * Math.sin(ang) + gauss(rand) * j;
    out.push(x, gauss(rand) * 0.12, z, Math.exp(gauss(rand) * 1.0), ...tint(rand() < 0.12 ? 0.1 : 0.75 + 0.25 * rand()), 0);
  }
  return new Float32Array(out);
}

/** Galaxies as [x, y, z, radius, nx, ny, nz, kind, r, g, b, light]. Kind: 0 to 0.7 a spiral, above that a smooth oval. */
export function layGalaxies({ seed = 1, side = 72, box = 1500, stream = 1.7 } = {}) {
  const rand = randomFrom(seed), waves = [];
  // Long waves carry the most power, as in the spectrum of the early universe near its peak.
  for (let i = 0; i < 160; i++) {
    const [x, y, z] = ball(rand), l = Math.hypot(x, y, z) || 1, n = 3 + 11 * rand();
    const d = [x / l, y / l, z / l].map((v) => (v * n * 2 * Math.PI) / box), k = Math.hypot(...d);
    waves.push([...d, rand() * 2 * Math.PI, Math.exp(-(((n - 7) / 5) ** 2)) / k, k]);
  }
  // `stream` of 1 is when a typical region has just fallen onto its sheet.
  const spread = Math.sqrt(waves.reduce((s, w) => s + (w[4] * w[5]) ** 2, 0) / 2);
  for (const w of waves) w[4] *= stream / spread;
  const out = [], step = box / side;
  const push = (at, radius, kind, light, warm) => { const n = ball(rand), l = Math.hypot(...n) || 1; out.push(...at, radius, n[0] / l, n[1] / l, n[2] / l, kind, ...(warm ? [1, 0.78, 0.55] : [0.72 + 0.2 * rand(), 0.82, 1]), light); };
  // Neighbours: one large spiral like Andromeda, one smaller, and a dozen dwarfs.
  push([1.55, 1.0, -1.7], 0.11, 0.2, 1.4, false); push([-1.4, -0.9, -2.2], 0.03, 0.4, 0.25, false);
  for (let i = 0; i < 14; i++) push(ball(rand).map((v) => v * 3.2), 0.004 + 0.006 * rand(), 0.9, 0.02, true);
  // The groups nearest to ours lie in a flat sheet some 35 million light years across (McCall 2014).
  for (let i = 0; i < 70; i++) {
    const [x, y, z] = ball(rand), at = [x * 24, y * 7, z * 24], bright = 0.4 + rand() * 1.2;
    if (Math.hypot(...at) > 4) push(at, 0.035 + 0.055 * rand(), rand() < 0.75 ? 0.7 * rand() : 0.75 + 0.25 * rand(), bright, rand() < 0.3);
  }
  for (let a = 0; a < side; a++) for (let b = 0; b < side; b++) for (let c = 0; c < side; c++) {
    const q = [a, b, c].map((v) => (v + rand() - side / 2) * step), p = [...q];
    for (const [kx, ky, kz, phase, amp, k] of waves) { const s = (amp * Math.sin(kx * q[0] + ky * q[1] + kz * q[2] + phase)) / k; p[0] += kx * s; p[1] += ky * s; p[2] += kz * s; }
    if (Math.hypot(...p) < 6) continue;
    const bright = Math.exp(gauss(rand) * 0.8), warm = rand() < 0.38;
    push(p, 0.05 * bright ** 0.4 * (0.7 + 0.6 * rand()), warm ? 0.75 + 0.25 * rand() : 0.7 * rand(), bright, warm);
  }
  return new Float32Array(out);
}

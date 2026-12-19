// Impact craters. Small craters are bowls, large ones have flat floors and a
// central peak, and every crater has a raised rim with a blanket of ejecta.
// Shapes follow the standard depth and rim relations summarised in Melosh,
// "Impact Cratering: A Geologic Process" (1989), simplified.

import { faceCoords } from './cubesphere.ts';
import type { Grid } from './grid.ts';
import { rand01 } from './hash.ts';

const FACE_NORMAL = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];

/** density runs from 0 (none) to 1 (saturated, like the lunar highlands). */
export function addCraters(grid: Grid, h: Float64Array, seed: number, density: number, radiusKm: number): void {
  if (density <= 0) return;
  const { n, dir } = grid;
  const cellKm = (radiusKm * Math.PI) / 2 / n;
  const minKm = cellKm * 1.3, maxKm = Math.max(minKm * 2, radiusKm * 0.1);
  const count = Math.round(density * 2600 * (n / 256) * (n / 256));
  const ratio = (minKm / maxKm) * (minKm / maxKm);
  const d = new Float64Array(2);
  for (let i = 0, t = 0; i < count; t++) {
    const x = rand01(seed, t, 1) * 2 - 1, y = rand01(seed, t, 2) * 2 - 1, z = rand01(seed, t, 3) * 2 - 1;
    const len2 = x * x + y * y + z * z;
    if (len2 > 1 || len2 < 0.01) continue;
    i++;
    const inv = 1 / Math.sqrt(len2);
    const cx = x * inv, cy = y * inv, cz = z * inv;
    // Many small craters, few large ones: the count above a size falls with its square.
    const rKm = minKm / Math.sqrt(1 - rand01(seed, t, 4) * (1 - ratio));
    const diamKm = rKm * 2;
    const simple = diamKm < 15;
    const depth = simple ? 200 * diamKm : 750 * Math.sqrt(Math.sqrt(diamKm));
    const rim = simple ? 36 * diamKm : 150 * Math.sqrt(Math.sqrt(diamKm));
    const peak = diamKm > 30 ? depth * 0.3 : 0;
    const rAngle = rKm / radiusKm;
    const reach = rAngle * 2.6;
    for (let face = 0; face < 6; face++) {
      const along = cx * FACE_NORMAL[face * 3] + cy * FACE_NORMAL[face * 3 + 1] + cz * FACE_NORMAL[face * 3 + 2];
      if (along < 0.25) continue;
      faceCoords(face, cx, cy, cz, d);
      const u0 = d[0], v0 = d[1];
      const stretch = (1 + u0 * u0 + v0 * v0) * 1.3;
      const span = reach * stretch + 2 / n;
      const i0 = Math.max(0, Math.floor(((u0 - span) + 1) * 0.5 * n)), i1 = Math.min(n - 1, Math.ceil(((u0 + span) + 1) * 0.5 * n));
      const j0 = Math.max(0, Math.floor(((v0 - span) + 1) * 0.5 * n)), j1 = Math.min(n - 1, Math.ceil(((v0 + span) + 1) * 0.5 * n));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const c = face * n * n + j * n + ii;
        const dd = 1 - (dir[c * 3] * cx + dir[c * 3 + 1] * cy + dir[c * 3 + 2] * cz);
        const xr = Math.sqrt(2 * Math.max(0, dd)) / rAngle;
        if (xr >= 2.6) continue;
        let dh: number;
        if (xr <= 1) {
          const x2 = xr * xr;
          const wall = simple ? x2 : x2 * x2 * x2;
          dh = -depth + (depth + rim) * wall;
          if (peak > 0 && xr < 0.22) { const p = 1 - (xr / 0.22) * (xr / 0.22); dh += peak * p * p; }
        } else {
          const fade = 1 - (xr - 1) / 1.6;
          dh = (rim / (xr * xr * xr)) * fade;
        }
        h[c] += dh;
      }
    }
  }
}

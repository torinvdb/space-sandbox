// Climate from first principles, kept simple.
//
// Temperature follows latitude and altitude, with seasons that swing wider far
// from the sea. Wind blows in the three belts a spinning planet has: trade
// winds, westerlies and polar easterlies. Air picks up moisture over warm sea
// and drops it as it travels, most of all where it is forced uphill, so
// mountains get wet windward sides and dry lee sides.

import type { Recipe } from '../recipe.ts';
import { cellOfDirection } from './cubesphere.ts';
import type { Grid } from './grid.ts';
import { fbm, smoothstep } from './noise.ts';

export interface Climate {
  /** Yearly mean temperature in Celsius. */
  temp: Float64Array;
  /** Half the gap between the warmest and coldest month, in Celsius. */
  swing: Float64Array;
  /** Rain and snow in millimetres a year. */
  rain: Float64Array;
}

/** Distance from each land cell to the nearest water cell, in cells, capped. */
function distanceToWater(grid: Grid, water: Uint8Array, cap: number): Uint16Array {
  const dist = new Uint16Array(grid.cells).fill(cap);
  let frontier: number[] = [];
  for (let c = 0; c < grid.cells; c++) if (water[c]) { dist[c] = 0; frontier.push(c); }
  for (let step = 1; step < cap && frontier.length; step++) {
    const next: number[] = [];
    for (const c of frontier) for (let k = 0; k < 4; k++) {
      const t = grid.nb[c * 8 + k];
      if (dist[t] > step) { dist[t] = step; next.push(t); }
    }
    frontier = next;
  }
  return dist;
}

export function buildClimate(recipe: Recipe, grid: Grid, h: Float64Array, water: Uint8Array, seed: number): Climate {
  const { cells, dir, n } = grid;
  const temp = new Float64Array(cells), swing = new Float64Array(cells), rain = new Float64Array(cells);
  const hasAir = recipe.atmosphere !== 'none';
  const lapse = recipe.atmosphere === 'thin' ? 3 : recipe.atmosphere === 'thick' ? 8 : 6.5;
  const cellKm = (recipe.radiusKm * Math.PI) / 2 / n;
  const capCells = Math.max(2, Math.min(60000, Math.round(2000 / cellKm)));
  const inland = distanceToWater(grid, water, capCells);
  const hasSea = recipe.oceanFraction > 0;

  for (let c = 0; c < cells; c++) {
    const px = dir[c * 3], py = dir[c * 3 + 1], pz = dir[c * 3 + 2];
    const lat = Math.abs(py), lat2 = lat * lat;
    const km = h[c] > 0 ? h[c] / 1000 : 0;
    temp[c] = recipe.equatorTempC - (recipe.equatorTempC - recipe.poleTempC) * (0.2 * lat2 + 0.8 * lat2 * lat2)
      - (hasAir ? lapse * km : 0) + 4 * fbm(seed + 41, px * 1.6, py * 1.6, pz * 1.6, 5);
    const far = hasSea ? inland[c] / capCells : 1;
    const air = recipe.atmosphere === 'none' ? 4 : recipe.atmosphere === 'thin' ? 2 : recipe.atmosphere === 'thick' ? 0.5 : 1;
    swing[c] = (recipe.axialTiltDeg / 23.5) * (2 + 20 * lat) * (0.3 + 0.7 * far) * air;
  }
  if (!hasAir || recipe.wetness <= 0) return { temp, swing, rain };

  // Where each cell's air comes from, and how far uphill it climbed to get here.
  const upwind = new Int32Array(cells);
  const climb = new Float64Array(cells);
  const step = (1.2 * Math.PI) / 2 / n;
  for (let c = 0; c < cells; c++) {
    const px = dir[c * 3], py = dir[c * 3 + 1], pz = dir[c * 3 + 2];
    const s = Math.abs(py);
    let ex = pz, ez = -px;
    const el = Math.sqrt(ex * ex + ez * ez);
    if (el < 1e-9) { upwind[c] = c; continue; }
    ex /= el; ez /= el;
    const nx = py * ez, ny = pz * ex - px * ez, nz = -py * ex; // north
    const east = -1 + 2 * smoothstep(0.42, 0.6, s) - 1.6 * smoothstep(0.82, 0.92, s);
    const polar = -0.45 * (1 - smoothstep(0.3, 0.5, s)) + 0.4 * smoothstep(0.5, 0.6, s) * (1 - smoothstep(0.78, 0.88, s)) - 0.3 * smoothstep(0.86, 0.95, s);
    const north = polar * (py >= 0 ? 1 : -1) * smoothstep(0, 0.12, s); // calm where the two trade winds meet
    // A little swirl so belts are not ruler-straight.
    const swirl = 0.35 * fbm(seed + 43, px * 3, py * 3, pz * 3, 3);
    let wx = east * ex + (north + swirl) * nx, wy = (north + swirl) * ny, wz = east * ez + (north + swirl) * nz;
    const wl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
    wx /= wl; wy /= wl; wz /= wl;
    const from = cellOfDirection(n, px - wx * step, py - wy * step, pz - wz * step);
    upwind[c] = from;
    const a = h[c] > 0 ? h[c] : 0, b = h[from] > 0 ? h[from] : 0;
    climb[c] = a > b ? a - b : 0;
  }

  const wet = recipe.wetness * 2 * (recipe.atmosphere === 'thin' ? 0.3 : recipe.atmosphere === 'thick' ? 1.3 : 1);
  const perStep = 256 / n; // keeps results alike at any resolution
  const m = new Float64Array(cells), next = new Float64Array(cells);
  const fall = new Float64Array(cells);
  const rounds = Math.round(n * 0.75);
  for (let it = 0; it < rounds; it++) {
    const last = it >= rounds - 8;
    for (let c = 0; c < cells; c++) {
      const s = Math.abs(dir[c * 3 + 1]);
      const warm = Math.min(1, Math.max(0, (temp[c] + 12) / 42));
      const holds = warm * warm; // warm air carries far more water
      const incoming = m[upwind[c]];
      if (water[c]) {
        const evap = holds * wet * (temp[c] < -8 ? 0.15 : 1);
        next[c] = incoming + (evap - incoming) * Math.min(1, 0.2 * perStep);
        // Rising air at the equator, sinking air in the dry belts.
        const lift = 1 + 1.6 * (1 - smoothstep(0, 0.22, s));
        if (last) fall[c] += incoming * 0.03 * lift;
        continue;
      }
      const lift = 1 + 1.8 * (1 - smoothstep(0, 0.22, s));
      const sink = 1 - 0.72 * smoothstep(0.26, 0.42, s) * (1 - smoothstep(0.5, 0.62, s));
      let drop = (0.016 * lift * sink + 0.00012 * climb[c]) * perStep;
      if (drop > 0.2) drop = 0.2;
      let rainNow = incoming * drop;
      let left = incoming - rainNow;
      if (left > holds * wet) { rainNow += (left - holds * wet) * 0.5; left = incoming - rainNow; }
      next[c] = left + (0.2 + 0.5 * holds) * rainNow; // warm forests breathe most of their rain back out
      if (last) fall[c] += rainNow / perStep;
    }
    // Weather stirs the air sideways, which softens hard edges between wet and dry.
    for (let c = 0; c < cells; c++) {
      const b = c * 8;
      m[c] = 0.5 * next[c] + 0.125 * (next[grid.nb[b]] + next[grid.nb[b + 1]] + next[grid.nb[b + 2]] + next[grid.nb[b + 3]]);
    }
  }
  for (let c = 0; c < cells; c++) rain[c] = Math.min(9000, (fall[c] / 8) * 85000);
  return { temp, swing, rain };
}

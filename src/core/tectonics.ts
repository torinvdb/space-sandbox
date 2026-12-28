// Tectonics: where the crust is thick, where plates collide, and how fast the
// land rises. Every field here is continuous across the globe. Plate influence
// is blended with smooth weights, so there are no steps where plates meet.
//
// After Cordonnier et al., "Large Scale Terrain Generation from Tectonic Uplift
// and Fluvial Erosion" (2016): tectonics supplies an uplift map, and rivers
// carve the mountains from it in erosion.ts.

import type { Recipe } from '../recipe.ts';
import { cellOfDirection } from './cubesphere.ts';
import type { Grid } from './grid.ts';
import { rand01 } from './hash.ts';
import { fbm, ridged, smoothstep } from './noise.ts';

export interface Plate {
  cx: number; cy: number; cz: number;
  wx: number; wy: number; wz: number;
  continental: boolean;
}

export interface Tectonics {
  /** Starting surface in metres, before sea level is chosen. */
  base: Float64Array;
  /** Rock uplift in metres per year. */
  uplift: Float64Array;
  /** 0 is ocean crust, 1 is continental crust. */
  land: Float64Array;
  plate: Uint8Array;
  /** How fast the crust pulls apart, 0 to 1. */
  opening: Float64Array;
  /** 0 none, 1 steep cone, 2 shield. */
  volcano: Uint8Array;
}

export function makePlates(recipe: Recipe, seed: number): Plate[] {
  const plates: Plate[] = [];
  let tries = 0;
  while (plates.length < recipe.plates) {
    const x = rand01(seed, tries, 1) * 2 - 1, y = rand01(seed, tries, 2) * 2 - 1, z = rand01(seed, tries, 3) * 2 - 1;
    const wx = rand01(seed, tries, 4) * 2 - 1, wy = rand01(seed, tries, 5) * 2 - 1, wz = rand01(seed, tries, 6) * 2 - 1;
    const kind = rand01(seed, tries, 7);
    tries++;
    const len2 = x * x + y * y + z * z;
    if (len2 > 1 || len2 < 0.01) continue;
    const inv = 1 / Math.sqrt(len2);
    plates.push({ cx: x * inv, cy: y * inv, cz: z * inv, wx, wy, wz, continental: kind < recipe.continentalShare });
  }
  return plates;
}

function shareBelow(values: Float64Array, share: number): number {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < values.length; i++) { if (values[i] < lo) lo = values[i]; if (values[i] > hi) hi = values[i]; }
  const bins = 4096, hist = new Uint32Array(bins), scale = (bins - 1) / (hi - lo || 1);
  for (let i = 0; i < values.length; i++) hist[Math.floor((values[i] - lo) * scale)]++;
  let seen = 0;
  for (let b = 0; b < bins; b++) { seen += hist[b]; if (seen >= share * values.length) return lo + b / scale; }
  return hi;
}

export function buildTectonics(recipe: Recipe, grid: Grid, seed: number): Tectonics {
  const plates = makePlates(recipe, seed ^ 0x1001);
  const count = plates.length;
  const { cells, dir } = grid;
  const base = new Float64Array(cells), uplift = new Float64Array(cells), land = new Float64Array(cells);
  const plate = new Uint8Array(cells);
  const dots = new Float64Array(count), weight = new Float64Array(count);
  const shapeOf = new Float64Array(cells), closeOf = new Float64Array(cells), openOf = new Float64Array(cells);
  const near: number[] = [];
  const active = 1 - 0.55 * recipe.age; // old worlds have quieter plates
  const relief = Math.sqrt(recipe.reliefKm / 6);
  const soft = 0.07;

  // A few hot spots: lone volcanoes that make island chains at sea.
  const spots: number[] = [];
  const spotCount = 3 + Math.floor(rand01(seed, 900, 9) * 5 * active + 0.5);
  for (let s = 0, t = 0; s < spotCount; t++) {
    const x = rand01(seed, t, 21) * 2 - 1, y = rand01(seed, t, 22) * 2 - 1, z = rand01(seed, t, 23) * 2 - 1;
    const len2 = x * x + y * y + z * z;
    if (len2 > 1 || len2 < 0.01) continue;
    const inv = 1 / Math.sqrt(len2);
    spots.push(x * inv, y * inv, z * inv, 0.025 + 0.04 * rand01(seed, t, 24), 3800 + 2600 * rand01(seed, t, 25));
    s++;
  }

  for (let c = 0; c < cells; c++) {
    const px = dir[c * 3], py = dir[c * 3 + 1], pz = dir[c * 3 + 2];
    // Bend plate edges so they are not straight arcs.
    let qx = px + 0.2 * fbm(seed + 11, px * 2.1, py * 2.1, pz * 2.1, 4) + 0.07 * fbm(seed + 14, px * 6.3, py * 6.3, pz * 6.3, 3);
    let qy = py + 0.2 * fbm(seed + 12, px * 2.1, py * 2.1, pz * 2.1, 4) + 0.07 * fbm(seed + 15, px * 6.3, py * 6.3, pz * 6.3, 3);
    let qz = pz + 0.2 * fbm(seed + 13, px * 2.1, py * 2.1, pz * 2.1, 4) + 0.07 * fbm(seed + 16, px * 6.3, py * 6.3, pz * 6.3, 3);
    const qInv = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz);
    qx *= qInv; qy *= qInv; qz *= qInv;

    let best = 0, d1 = -2;
    for (let k = 0; k < count; k++) {
      const p = plates[k];
      const d = qx * p.cx + qy * p.cy + qz * p.cz;
      dots[k] = d;
      if (d > d1) { d1 = d; best = k; }
    }
    plate[c] = best;
    let sum = 0;
    for (let k = 0; k < count; k++) { const g = d1 - dots[k] + soft; const w = 1 / (g * g * g); weight[k] = w; sum += w; }
    near.length = 0;
    let crust = 0;
    for (let k = 0; k < count; k++) {
      weight[k] /= sum;
      if (plates[k].continental) crust += weight[k];
      if (weight[k] > 0.015) near.push(k);
    }

    // Continents do not fill their plates. Low-frequency noise shapes the coasts.
    shapeOf[c] = crust * 0.8 + 0.1 + 0.55 * fbm(seed + 31, px * 1.3, py * 1.3, pz * 1.3, 6);

    // Closing and opening speed, summed over every nearby pair of plates.
    let closing = 0, opening = 0;
    for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) {
      const A = plates[near[a]], B = plates[near[b]];
      const pair = 4 * weight[near[a]] * weight[near[b]];
      const vx = (A.wy * pz - A.wz * py) - (B.wy * pz - B.wz * py);
      const vy = (A.wz * px - A.wx * pz) - (B.wz * px - B.wx * pz);
      const vz = (A.wx * py - A.wy * px) - (B.wx * py - B.wy * px);
      let tx = B.cx - A.cx, ty = B.cy - A.cy, tz = B.cz - A.cz;
      const tInv = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz + 1e-12);
      tx *= tInv; ty *= tInv; tz *= tInv;
      const speed = vx * tx + vy * ty + vz * tz;
      if (speed > 0) closing += pair * speed; else opening -= pair * speed;
    }
    closing = Math.min(1, closing * 0.8) * active;
    opening = Math.min(1, opening * 0.8) * active;

    closeOf[c] = closing;
    openOf[c] = opening;
  }

  // The coast sits where the asked share of the surface is ocean crust. A dry
  // world still has lowlands, but they are shallow.
  const hasSea = recipe.oceanFraction > 0;
  const coast = shareBelow(shapeOf, hasSea ? recipe.oceanFraction : 0.3);
  const deep = hasSea ? 4300 * Math.min(1, 0.35 + recipe.oceanFraction) : 1400;

  for (let c = 0; c < cells; c++) {
    const px = dir[c * 3], py = dir[c * 3 + 1], pz = dir[c * 3 + 2];
    const shape = shapeOf[c] - coast, closing = closeOf[c], opening = openOf[c];
    const isLand = smoothstep(-0.03, 0.08, shape);
    land[c] = isLand;

    // Crust floats: thick continents ride high, thin ocean floor lies deep.
    const shelf = smoothstep(-0.2, -0.02, shape);
    const inland = smoothstep(0, 0.45, shape);
    let h = -deep + (deep - 150) * shelf + 150 * smoothstep(-0.03, 0.04, shape) + 700 * inland;
    h += (1 - isLand) * 500 * fbm(seed + 32, px * 4, py * 4, pz * 4, 5);
    h += isLand * 260 * fbm(seed + 33, px * 3, py * 3, pz * 3, 5);
    const crest = ridged(seed + 21, px * 8, py * 8, pz * 8, 5);
    h += (1 - isLand) * opening * 1900; // mid-ocean ridge
    h -= isLand * opening * 700; // rift valley
    // Crust thickened by collision stands high over a wide belt: Tibet, the Altiplano.
    h += isLand * relief * 2300 * smoothstep(0.06, 0.5, closing) * smoothstep(0.02, 0.2, shape);
    h += (1 - isLand) * closing * (4300 * crest * crest * relief - 1500); // island arcs beside trenches
    for (let s = 0; s < spots.length; s += 5) {
      const dd = 1 - (px * spots[s] + py * spots[s + 1] + pz * spots[s + 2]);
      const x = Math.sqrt(2 * Math.max(0, dd)) / spots[s + 3];
      if (x < 1) { const b = (1 - x * x); h += spots[s + 4] * b * b * relief; }
    }
    base[c] = h;

    // Mountains rise where plates close on land, plus a slow swell everywhere on land.
    // Belts break into separate ranges with lower passes between them.
    const range = 0.35 + 1.1 * smoothstep(-0.25, 0.35, fbm(seed + 35, px * 5, py * 5, pz * 5, 3));
    const rise = closing * range * (0.5 + 0.5 * crest) * 2.4e-3 + 0.32e-3 * (0.6 + fbm(seed + 34, px * 2, py * 2, pz * 2, 3));
    uplift[c] = isLand * rise * relief;
  }

  // Cones stand in a line behind each trench, about 80 km apart as in the Cascades and Japan.
  // A shield sits on each hot spot.
  const volcano = new Uint8Array(cells);
  if (active > 0) {
    for (let c = 0; c < cells; c++) {
      const shape = shapeOf[c] - coast, sizeKm2 = grid.area[c] * recipe.radiusKm * recipe.radiusKm;
      const arc = smoothstep(0.12, 0.35, closeOf[c]) * smoothstep(-0.12, -0.02, shape) * (1 - smoothstep(0.08, 0.2, shape));
      const rift = 0.4 * smoothstep(0.3, 0.6, openOf[c]) * land[c];
      if (rand01(seed, c, 41) < ((arc + rift) * active * sizeKm2) / 9000) volcano[c] = 1;
    }
    for (let s = 0; s < spots.length; s += 5) volcano[cellOfDirection(grid.n, spots[s], spots[s + 1], spots[s + 2])] = 2;
  }
  return { base, uplift, land, plate, opening: openOf, volcano };
}

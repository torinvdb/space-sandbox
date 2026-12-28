// Numbers that describe a baked globe. This is a report, so it may use any maths.
// Agents that cannot see pictures review a
// planet with these. Each value is exact for a given recipe and resolution.

import { makeGrid } from '../core/grid.ts';
import { BIOMES, SEABEDS, type Globe } from '../core/globe.ts';
import { LANDFORMS } from '../core/landforms.ts';

export interface Metrics {
  cells: number;
  /** Share of the surface above sea level. 1 on a dry world. */
  landFraction: number;
  heightM: { min: number; max: number; mean: number; landMean: number; seaMean: number };
  /** Land height below which 10, 50, 90 and 99 percent of land lies, in metres. */
  landHeightPercentilesM: { p10: number; p50: number; p90: number; p99: number };
  /** Mean height step between neighbouring cells, in metres. A measure of roughness. */
  meanNeighbourStepM: number;
  tempC: { min: number; max: number; mean: number };
  rainMm: { min: number; max: number; landMean: number };
  /** Share of the whole surface in each biome. */
  biomeShare: Record<string, number>;
  /** Share of the sea floor in each seabed kind. */
  seabedShare: Record<string, number>;
  /** Share of the land in each landform class. */
  landformShare: Record<string, number>;
  /** Number of plates that own at least one cell, and the share held by the largest. */
  plates: { count: number; largestShare: number };
  /** Share of the surface that is lake, and the largest river basin in square km. */
  water: { lakeShare: number; largestBasinKm2: number };
  /** The largest land masses, biggest first. */
  regions: Region[];
}

export interface Region {
  id: number;
  kind: 'continent' | 'island';
  areaKm2: number;
  shareOfSurface: number;
  centre: { latDeg: number; lonDeg: number };
  highestM: number;
  meanTempC: number;
  meanRainMm: number;
  /** The three most common biomes, with their share of this land mass. */
  biomes: Record<string, number>;
}

const round = (v: number, places = 4) => { const m = 10 ** places; return Math.round(v * m) / m; };

export function measureGlobe(globe: Globe, hasSea: boolean, radiusKm = 6371): Metrics {
  const { n, height, temp, rain, biome, plate, region } = globe;
  const cells = height.length;
  let land = 0, hMin = Infinity, hMax = -Infinity, hSum = 0, landSum = 0, seaSum = 0;
  let tMin = Infinity, tMax = -Infinity, tSum = 0, rMin = Infinity, rMax = -Infinity, rLand = 0;
  const biomeCount = new Array<number>(BIOMES.length).fill(0);
  const seabedCount = new Array<number>(SEABEDS.length).fill(0);
  const plateCount = new Array<number>(256).fill(0);
  const landformArea = new Array<number>(LANDFORMS.length).fill(0);
  let landArea = 0;
  const landHeights: number[] = [];
  const grid = makeGrid(n);
  for (let i = 0; i < cells; i++) {
    const h = height[i];
    if (globe.landform[i]) { landformArea[globe.landform[i]] += grid.area[i]; landArea += grid.area[i]; }
    const isLand = !hasSea || region[i] > 0;
    if (isLand) { land++; landSum += h; rLand += rain[i]; landHeights.push(h); } else seaSum += h;
    if (h < hMin) hMin = h; if (h > hMax) hMax = h; hSum += h;
    const t = temp[i] / 100;
    if (t < tMin) tMin = t; if (t > tMax) tMax = t; tSum += t;
    if (rain[i] < rMin) rMin = rain[i]; if (rain[i] > rMax) rMax = rain[i];
    biomeCount[biome[i]]++;
    seabedCount[globe.seabed[i]]++;
    plateCount[plate[i]]++;
  }
  landHeights.sort((a, b) => a - b);
  const pick = (share: number) => landHeights.length ? landHeights[Math.min(landHeights.length - 1, Math.floor(share * landHeights.length))] : 0;
  let stepSum = 0, steps = 0;
  for (let f = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n - 1; i++) {
    const a = f * n * n + j * n + i;
    stepSum += Math.abs(height[a + 1] - height[a]); steps++;
  }
  const biomeShare: Record<string, number> = {};
  BIOMES.forEach((name, k) => { if (biomeCount[k]) biomeShare[name] = round(biomeCount[k] / cells); });
  const seabedShare: Record<string, number> = {};
  const seaCells = cells - seabedCount[0];
  SEABEDS.forEach((name, k) => { if (k > 0 && seabedCount[k]) seabedShare[name] = round(seabedCount[k] / seaCells); });
  const landformShare: Record<string, number> = {};
  LANDFORMS.forEach((name, k) => { if (k > 0 && landformArea[k]) landformShare[name] = round(landformArea[k] / landArea); });
  const used = plateCount.filter((c) => c > 0);
  const sea = cells - land;
  // Land masses.
  const surfaceKm2 = 4 * Math.PI * radiusKm * radiusKm;
  const acc = new Map<number, { a: number; x: number; y: number; z: number; top: number; t: number; r: number; b: number[] }>();
  let lakeArea = 0, maxFlow = 0;
  for (let i = 0; i < cells; i++) {
    const a = grid.area[i];
    if (biome[i] === 11) lakeArea += a;
    if (globe.flow[i] > maxFlow) maxFlow = globe.flow[i];
    const id = region[i];
    if (!id) continue;
    let e = acc.get(id);
    if (!e) { e = { a: 0, x: 0, y: 0, z: 0, top: -Infinity, t: 0, r: 0, b: new Array<number>(BIOMES.length).fill(0) }; acc.set(id, e); }
    e.a += a; e.x += grid.dir[i * 3] * a; e.y += grid.dir[i * 3 + 1] * a; e.z += grid.dir[i * 3 + 2] * a;
    if (height[i] > e.top) e.top = height[i];
    e.t += (temp[i] / 100) * a; e.r += rain[i] * a; e.b[biome[i]] += a;
  }
  const regions: Region[] = [...acc.entries()].sort((p, q) => p[0] - q[0]).slice(0, 12).map(([id, e]) => {
    const len = Math.hypot(e.x, e.y, e.z) || 1;
    const top3 = e.b.map((v, k) => [k, v] as [number, number]).filter((p) => p[1] > 0).sort((p, q) => q[1] - p[1]).slice(0, 3);
    const share = e.a / (4 * Math.PI);
    return {
      id, kind: share > 0.01 ? 'continent' as const : 'island' as const,
      areaKm2: Math.round(share * surfaceKm2), shareOfSurface: round(share),
      centre: { latDeg: round((Math.asin(e.y / len) * 180) / Math.PI, 1), lonDeg: round((Math.atan2(e.x, e.z) * 180) / Math.PI, 1) },
      highestM: e.top, meanTempC: round(e.t / e.a, 1), meanRainMm: Math.round(e.r / e.a),
      biomes: Object.fromEntries(top3.map(([k, v]) => [BIOMES[k], round(v / e.a, 2)])),
    };
  });
  return {
    water: { lakeShare: round(lakeArea / (4 * Math.PI)), largestBasinKm2: maxFlow * maxFlow },
    regions,
    cells,
    landFraction: round(land / cells),
    heightM: { min: hMin, max: hMax, mean: round(hSum / cells, 1), landMean: round(land ? landSum / land : 0, 1), seaMean: round(sea ? seaSum / sea : 0, 1) },
    landHeightPercentilesM: { p10: pick(0.1), p50: pick(0.5), p90: pick(0.9), p99: pick(0.99) },
    meanNeighbourStepM: round(stepSum / steps, 1),
    tempC: { min: round(tMin, 2), max: round(tMax, 2), mean: round(tSum / cells, 2) },
    rainMm: { min: rMin, max: rMax, landMean: round(land ? rLand / land : 0, 1) },
    biomeShare,
    seabedShare,
    landformShare,
    plates: { count: used.length, largestShare: round(Math.max(...used) / cells) },
  };
}

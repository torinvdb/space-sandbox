// Stage 2: bake one explorable patch of ground from a baked globe.
//
// A globe cell is tens of kilometres wide. A patch is a few kilometres wide
// with cells a few metres wide, so most of what you see on the ground is made
// here. The globe decides the setting: how high the land sits, which way it
// tilts, how rugged the country is, how warm and wet it is, and whether a big
// river passes through. This stage then:
//
//   1. lays fractal relief over the globe's own slope, and any volcano
//   2. lets rain carve valleys (the same river erosion as the globe), through
//      hard and soft beds of rock in canyon country, and storms cut
//      gullies into the slopes between them                      rills.ts
//   3. grinds valleys into troughs where ice has flowed          glacier.ts
//   4. grows dunes from loose sand                               dunes.ts
//   5. cuts river beds that meander on flat ground, fills lakes
//      and finds the sea                                         meander.ts
//   6. works out soil moisture and ground cover cell by cell
//   7. plants the patch by ecological rules                      plants.ts
//
// The determinism rule of src/core applies here too.

import { cellOfDirection } from './cubesphere.ts';
import { DUNE_CELL_M, DUNE_SIDE, duneField } from './dunes.ts';
import { shapeCoast } from './coast.ts';
import { flood } from './erosion.ts';
import { grindTroughs } from './glacier.ts';
import { growIce } from './ice.ts';
import type { Globe } from './globe.ts';
import { makeGrid, type Grid } from './grid.ts';
import { hash3 } from './hash.ts';
import { mesaHeight, volcanoCrater, volcanoOf, volcanoSlope, type Volcano } from './landforms.ts';
import { meander, type Course } from './meander.ts';
import { growRanges, growsRanges, upland } from './ranges.ts';
import { fbm, ridged, smoothstep } from './noise.ts';
import { scatterPlants, type Plants } from './plants.ts';
import { cutRills, washiness } from './rills.ts';

export const COVERS = ['water', 'sand', 'grass', 'forest floor', 'dry earth', 'rock', 'scree', 'snow', 'mud', 'gravel', 'salt', 'ash', 'lava rock', 'ice'] as const;

export interface RegionOptions {
  /** Unit direction of the patch centre on the globe. */
  centre: [number, number, number];
  /** Edge length of the square patch in metres. */
  sizeM: number;
  /** Cells along one edge. */
  n: number;
  radiusKm: number;
  hasSea: boolean;
  hasAir: boolean;
  wetness: number;
  seed: number;
  /** Set to lay the patch across a shoreline: the globe cell on the land side, which gives it its country and climate. */
  coast?: Coast;
}

/** inland: unit vector from the sea to the land, metres east and north. */
export interface Coast { cell: number; inland: [number, number] }

/** Height of the land and the sea floor across a coast, along metres inland of the shoreline. */
export function coastLean(along: number): number {
  return along > 0 ? 130 * (along / (along + 2400)) : -60 * (along / (along - 2600));
}

/** What the globe says about height here, turned into a shoreline near the patch where one was asked for. */
export function coastBase(base: number, coast: Coast | undefined, px: number, py: number): number {
  if (!coast) return base;
  const near = 1 - smoothstep(8000, 40000, Math.sqrt(px * px + py * py));
  return near <= 0 ? base : base + (coastLean(px * coast.inland[0] + py * coast.inland[1]) - base) * near;
}

/** Share of the relief that is left near the sea, where the land flattens into a coastal plain. Off a coast patch the sea floor is smooth. */
export function coastalRelief(base: number, coast: Coast | undefined): number {
  return coast ? 0.06 + 0.94 * smoothstep(-4, 80, base) : 0.25 + 0.75 * smoothstep(-40, 90, base);
}

export interface Region {
  n: number;
  sizeM: number;
  cellM: number;
  /** Ground height in centimetres above sea level. Under water this is the bed. */
  height: Int32Array;
  /** Water surface in centimetres, or DRY where there is no standing or running water. */
  water: Int32Array;
  /** Soil moisture, 0 to 255. */
  moist: Uint8Array;
  /** Index into COVERS. */
  cover: Uint8Array;
  /** Square root of the area drained through the cell, in metres. Streams are the large values. */
  flow: Uint16Array;
  /** Yearly mean temperature in hundredths of a degree Celsius. */
  temp: Int16Array;
  plants: Plants;
  /** Facts the globe handed down. */
  setting: { baseHeightM: number; reliefM: number; rainMm: number; tempC: number; swingC: number; biome: number; riverKm2: number; seabed: number; landform: number; coast?: Coast; lava?: { x: number; z: number; radiusM: number; levelM: number } };
}

export const DRY = -2147483648;

/** A flat square grid with the same shape of lookups as the globe grid, so flood() works on it. */
export function makePlaneGrid(n: number, cellM: number): Grid {
  const cells = n * n;
  const nb = new Int32Array(cells * 8), nbDist = new Float64Array(cells * 8);
  const area = new Float64Array(cells).fill(cellM * cellM);
  const off = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1];
  const diag = cellM * Math.sqrt(2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i;
    for (let k = 0; k < 8; k++) {
      const ni = i + off[k * 2], nj = j + off[k * 2 + 1];
      nb[c * 8 + k] = ni >= 0 && ni < n && nj >= 0 && nj < n ? nj * n + ni : c;
      nbDist[c * 8 + k] = k < 4 ? cellM : diag;
    }
  }
  return { n, cells, dir: new Float64Array(0), nb, nbDist, area };
}

/** Smooth, seam-free reading of a globe map at any direction. */
export function makeSampler(globe: Globe) {
  const grid = makeGrid(globe.n);
  const reach = (2 / globe.n) * 1.6;
  const r2 = reach * reach;
  // Every cell that can lie within reach, two steps out. With fewer the reading would jump where the nearest cell changes.
  const kept = new Map<number, number[]>();
  const around = (c0: number): number[] => {
    let list = kept.get(c0);
    if (!list) {
      const set = new Set([c0]);
      for (let k = 0; k < 8; k++) set.add(grid.nb[c0 * 8 + k]);
      for (const c of [...set]) for (let k = 0; k < 8; k++) set.add(grid.nb[c * 8 + k]);
      kept.set(c0, (list = [...set]));
    }
    return list;
  };
  return (map: ArrayLike<number>, x: number, y: number, z: number, fix?: (v: number, cell: number) => number): number => {
    const c0 = cellOfDirection(globe.n, x, y, z), near = around(c0);
    let sum = 0, wsum = 0;
    for (const c of near) {
      const dx = grid.dir[c * 3] - x, dy = grid.dir[c * 3 + 1] - y, dz = grid.dir[c * 3 + 2] - z;
      const q = 1 - (dx * dx + dy * dy + dz * dz) / r2;
      if (q <= 0) continue;
      const w = q * q;
      sum += w * (fix ? fix(map[c], c) : map[c]);
      wsum += w;
    }
    return wsum > 0 ? sum / wsum : map[c0];
  };
}

/** Same rule as the globe, applied to one cell's own warmth and rain. Returns a biome index. */
export function classify(t: number, sw: number, mm: number, hasAir: boolean): number {
  if (!hasAir) return 9;
  const warmest = t + sw, coldest = t - sw;
  if (warmest < 0) return 1;
  if (warmest < 10) return 2;
  const dry = 20 * Math.max(0, t) + 140;
  if (mm < dry * 0.5) return 6;
  if (mm < dry) return 10;
  if (coldest >= 18) return mm > 1500 ? 8 : 7;
  if (coldest < -3 && t < 5) return 3;
  return mm < dry * 1.6 ? 5 : 4;
}

/** Distance from point q of a line to the next. */
function gapOf(line: { x: number[]; y: number[] }, q: number): number {
  const dx = line.x[q + 1] - line.x[q], dy = line.y[q + 1] - line.y[q];
  return Math.sqrt(dx * dx + dy * dy);
}

export function bakeRegion(globe: Globe, o: RegionOptions): Region {
  const { n, sizeM, seed } = o;
  const cells = n * n;
  const cellM = sizeM / n;
  const R = o.radiusKm * 1000;
  const grid = makePlaneGrid(n, cellM);
  const sample = makeSampler(globe);
  const [cx, cy, cz] = o.centre;

  // East and north on the ground at the centre.
  let ex = cz, ez = -cx;
  const el = Math.sqrt(ex * ex + ez * ez) || 1;
  ex /= el; ez /= el;
  const nx = cy * ez, ny = cz * ex - cx * ez, nz = -cy * ex;

  // What the globe says about this spot.
  const gc = o.coast?.cell ?? cellOfDirection(globe.n, cx, cy, cz);
  const ggrid = makeGrid(globe.n);
  let lo = Infinity, hi = -Infinity;
  for (let k = -1; k < 8; k++) {
    const c = k < 0 ? gc : ggrid.nb[gc * 8 + k];
    const v = Math.max(-60, globe.height[c]);
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  const range = hi - lo;
  const rugged = smoothstep(250, 1400, range);
  const amp = Math.min(1300, 90 + 0.55 * range);
  // A shoreline patch has no big river. Its bed would run on under the sea.
  const riverKm2 = o.coast ? 0 : globe.flow[gc] * globe.flow[gc];
  const seaFloor = (v: number, c: number) => (globe.biome[c] === 0 || globe.biome[c] === 1 && v <= 0 ? Math.min(v, -30) : Math.max(v, 3));

  const landform = globe.landform[gc];
  // Volcanoes near enough to reach the patch, with their place in metres east and north of its centre.
  const cones: { v: Volcano; x: number; y: number }[] = [];
  const ggrid2 = [gc, ...Array.from(ggrid.nb.subarray(gc * 8, gc * 8 + 8))];
  for (const c of ggrid2) {
    if (globe.landform[c] !== 5 && globe.landform[c] !== 6) continue;
    const v = volcanoOf(seed ^ 0x3003, c, globe.landform[c] === 6);
    const dx = ggrid.dir[c * 3], dy = ggrid.dir[c * 3 + 1], dz = ggrid.dir[c * 3 + 2];
    const x = (dx * ex + dz * ez) * R, y = (dx * nx + dy * ny + dz * nz) * R;
    if (Math.sqrt(x * x + y * y) < v.reach + sizeM) cones.push({ v, x, y });
  }
  const coneAt = new Float64Array(cones.length ? cells : 0);

  // Hills and mountains are grown by rising and cutting. The rest starts from noise.
  const grown = o.hasAir && !cones.length && growsRanges(landform, globe.biome[gc], sizeM);
  const rise = new Float64Array(grown ? cells : 0);

  // 1. Relief: the globe's slope plus fractal country.
  const h = new Float64Array(cells);
  const baseAt = new Float64Array(cells);
  const L = 1 / 2600;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i;
    const px = ((i + 0.5) / n - 0.5) * sizeM, py = ((j + 0.5) / n - 0.5) * sizeM;
    let dx = cx + (px * ex + py * nx) / R, dy = cy + (py * ny) / R, dz = cz + (px * ez + py * nz) / R;
    const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
    dx *= inv; dy *= inv; dz *= inv;
    const base = coastBase(o.hasSea ? sample(globe.height, dx, dy, dz, seaFloor) : sample(globe.height, dx, dy, dz), o.coast, px, py);
    baseAt[c] = base;
    // Noise is read in planet space, so neighbouring patches would line up.
    const X = dx * R * L, Y = dy * R * L, Z = dz * R * L;
    const wx = 0.35 * fbm(seed + 11, X * 0.7, Y * 0.7, Z * 0.7, 3), wz = 0.35 * fbm(seed + 12, X * 0.7, Y * 0.7, Z * 0.7, 3);
    const hills = fbm(seed + 13, X + wx, Y, Z + wz, 9);
    const crest = ridged(seed + 14, X * 0.8 + wx, Y * 0.8, Z * 0.8 + wz, 9) - 0.45;
    const broad = fbm(seed + 15, X * 0.22, Y * 0.22, Z * 0.22, 2);
    let shape = hills * (1 - rugged) * 1.5 + crest * rugged * 2.2 + broad * 0.4;
    const shore = o.hasSea ? smoothstep(-40, 90, base) : 1;
    if (o.hasSea) shape *= coastalRelief(base, o.coast);
    h[c] = base + amp * shape;
    if (grown) rise[c] = upland(seed, X, Y, Z) * (0.2 + 0.8 * shore);
    if (cones.length) {
      // A young cone is smoother than the old country it stands on. It is not quite round, and its flanks are lumpy.
      let rise = 0, calmed = 1;
      for (const k of cones) {
        const ox = px - k.x, oy = py - k.y, out = Math.sqrt(ox * ox + oy * oy);
        const lift = volcanoSlope(k.v, out * (1 + 0.16 * fbm(seed + 61, ox / (k.v.reach * 0.3), oy / (k.v.reach * 0.3), 0, 4)));
        rise = Math.max(rise, lift);
        calmed = Math.min(calmed, 1 - 0.85 * Math.min(1, lift / 500));
      }
      coneAt[c] = rise;
      h[c] = base + amp * shape * calmed + rise + 0.05 * rise * fbm(seed + 62, px / 420, py / 420, 0, 5);
    }
  }

  // Some country is flat by nature: marsh and mangrove lowland, dry lake beds, and
  // the broad floor of a sand sea. Keep the globe's slope but calm the local relief.
  const globeKind = globe.biome[gc];
  const marsh = globeKind === 12 || globeKind === 13, saltPan = globeKind === 14, erg = globeKind === 15;
  // Canyon country was planed nearly flat before the rivers cut down.
  const canyon = landform === 8;
  const calm = marsh ? 0.3 : saltPan ? 0.06 : erg ? 0.12 : canyon ? 0.13 : 1;
  if (calm < 1) for (let c = 0; c < cells; c++) h[c] = baseAt[c] + (h[c] - baseAt[c]) * calm;
  if (canyon) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const px = ((i + 0.5) / n - 0.5) * sizeM, py = ((j + 0.5) / n - 0.5) * sizeM;
    h[j * n + i] += mesaHeight(seed, (cx * R + px * ex + py * nx) * L, (cy * R + py * ny) * L, (cz * R + px * ez + py * nz) * L);
  }
  // What lives on the sea floor here: the centre cell's, or its nearest sea neighbour's.
  let bedKind = globe.seabed[gc];
  for (let k = 0; k < 8 && !bedKind; k++) bedKind = globe.seabed[ggrid.nb[gc * 8 + k]];
  // Reefs and seagrass build up the floor toward the light: the water over them stays shallow.
  // Keep a little of the local relief so the floor still rolls.
  if (o.hasSea && bedKind === 5) for (let c = 0; c < cells; c++) if (h[c] < 0) h[c] = Math.min(-0.5, -2.5 + 0.05 * (h[c] - baseAt[c]));
  if (o.hasSea && bedKind === 3) for (let c = 0; c < cells; c++) if (h[c] < 0) h[c] = Math.min(-1, -4 + 0.06 * (h[c] - baseAt[c]));
  // Kelp holds on to rock between about 3 and 25 m down.
  if (o.hasSea && bedKind === 4) for (let c = 0; c < cells; c++) if (h[c] < 0) h[c] = -2 + h[c] * 0.5;
  // A reef is knobbly: coral heads (bommies) stand up from the sand between them.
  if (o.hasSea && bedKind === 3) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i;
    if (h[c] >= 0) continue;
    const px = ((i + 0.5) / n - 0.5) * sizeM, py = ((j + 0.5) / n - 0.5) * sizeM;
    // Heads gather in patches, with bare sand of the same size between the patches.
    const patch = smoothstep(-0.12, 0.22, fbm(seed + 34, px / 95, py / 95, 0, 3)), knob = smoothstep(0.02, 0.3, fbm(seed + 31, px / 24, py / 24, 0, 3)) * 2.6 * patch + 0.25 * fbm(seed + 32, px / 9, py / 9, 0, 2);
    h[c] = Math.min(-0.6, h[c] + knob - 0.3);
  }
  // A trench: a deep cleft across the patch with steep, stepped walls and a narrow floor.
  if (o.hasSea && bedKind === 7) {
    const a = (hash3(seed, 7, 7, 7) / 4294967296) * Math.PI;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      const px = ((i + 0.5) / n - 0.5) * sizeM, py = ((j + 0.5) / n - 0.5) * sizeM;
      const along = px * ca + py * sa;
      const off = Math.abs(-px * sa + py * ca + 120 * fbm(seed + 33, along / 700, 0, 0, 3));
      const wide = sizeM * 0.09;
      const t = Math.max(0, 1 - off / wide);
      const steps = Math.floor(t * 9) / 9;
      const wall = Math.pow(t, 0.5) * 0.6 + steps * 0.4;
      h[c] -= 1400 * Math.min(1, wall * 1.25);
    }
  }

  // 2. Rain carves valleys. Water leaves at the patch edge or the sea.
  // The sea reaches only where the globe has sea nearby. Inland dips below zero are just low ground.
  const coastal = new Uint8Array(cells);
  if (o.hasSea) for (let c = 0; c < cells; c++) if (baseAt[c] < 30) coastal[c] = 1;

  // A river that the globe routes through this cell gets a planned course: in on
  // the uphill side, out on the downhill side, wandering in between. Its valley
  // is cut before erosion so side streams grow toward it.
  const level = new Float64Array(cells).fill(NaN);
  // Levels that the river, its flood plain and the sea hold while the land around them grows.
  const held = new Float64Array(grown ? cells : 0).fill(NaN);
  if (grown) for (let c = 0; c < cells; c++) { if (coastal[c] && h[c] < 0) held[c] = h[c]; else h[c] = baseAt[c]; }
  const before0 = h.slice();
  let inflow = -1, inflowM2 = 0, outlet = -1;
  // Water runs off a volcano on all sides and sinks into a sand sea, so neither has a river across it.
  const river = o.hasAir && o.wetness > 0.05 && riverKm2 >= 150 && landform !== 5 && landform !== 6 && !erg;
  const lowland = landform === 13 || landform === 14;
  const riverWidth = Math.min(lowland ? 85 : 220, 1.6 * Math.sqrt(Math.min(riverKm2, 60000)) * (0.5 + o.wetness));
  let course: Course | null = null;
  const arms: { path: { x: number[]; y: number[] }; from: number }[] = [];
  const canyonDepth = canyon ? Math.min(700, 260 + 0.35 * range) : 0;
  const cellOf = (x: number, y: number) => Math.min(n - 1, Math.max(0, Math.floor(y))) * n + Math.min(n - 1, Math.max(0, Math.floor(x)));
  /** Cuts a channel and its flood plain along a line whose water falls from l0 to l1. */
  const stamp = (path: { x: number[]; y: number[] }, l0: number, l1: number, width: number, final: boolean, main: boolean) => {
    const half = width * 0.5, depth = 0.4 + width * 0.035;
    const plain = width * (canyon ? 1.1 : 1.2 + 2.2 * (1 - rugged));
    const reachM = plain + 260;
    const reach = Math.ceil(reachM / cellM);
    const legs = path.x.length - 1;
    let total = 0;
    for (let q = 0; q < legs; q++) total += gapOf(path, q);
    const points = Math.ceil(total * 2);
    // The bed is read as it was before this cut. Reading it while cutting would wear the river down a little at every point.
    const bed = final ? h.slice() : h;
    let run = Infinity, leg = 0, legStart = 0, legLen = gapOf(path, 0);
    for (let p = 0; p <= points; p++) {
      const s = p / points, along = s * total;
      while (leg < legs - 1 && along > legStart + legLen) { legStart += legLen; leg++; legLen = gapOf(path, leg); }
      const f = legLen > 0 ? Math.min(1, (along - legStart) / legLen) : 0;
      const x = path.x[leg] + (path.x[leg + 1] - path.x[leg]) * f, y = path.y[leg] + (path.y[leg + 1] - path.y[leg]) * f;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      // Erosion may have cut the valley below the planned course since it was laid out.
      // The finished river follows the ground as it now is, and never runs uphill.
      let lv = l0 + (l1 - l0) * s;
      if (final) { lv = Math.min(lv, bed[cellOf(x, y)] + depth, run); run = lv; }
      if (main && p === 0) inflow = cellOf(x, y);
      if (main && p === points) outlet = cellOf(x, y);
      // Stamp only every few points away from the channel itself, to save time.
      const wide = p % 6 === 0;
      const r = wide && !final ? reach : Math.ceil((half + 2 * cellM) / cellM);
      const ci = Math.floor(x), cj = Math.floor(y);
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const dist = Math.sqrt((i + 0.5 - x) * (i + 0.5 - x) + (j + 0.5 - y) * (j + 0.5 - y)) * cellM;
        if (dist > reachM || (final && dist > half + 3 * cellM)) continue;
        const t = j * n + i;
        // The flood plain is wider in some reaches than others, and its edge is not a ruled line.
        const wob = 0.65 + 0.9 * (0.5 + fbm(seed + 93, i * cellM * 0.004, j * cellM * 0.004, 0, 3));
        const flat = plain * wob;
        let ground: number;
        if (dist <= half) { const u = dist / half; ground = lv - depth * (1 - u * u); }
        // Old banks and bars leave the plain slightly uneven, so rain does not run off it in ruled lines.
        else if (dist <= flat) ground = lv + 0.5 + (dist - half) * 0.006 + (final ? 0 : 1.1 * (0.5 + fbm(seed + 94, i * cellM * 0.011, j * cellM * 0.011, 0, 4)));
        else ground = lv + 0.5 + (flat - half) * 0.006 + (dist - flat) * (canyon ? 2.4 : 0.1 + 0.3 * rugged) * wob;
        if (grown && !final && dist <= half + (flat - half) * 0.3) { const v = Math.max(ground, lv); if (!(held[t] <= v)) held[t] = v; }
        // Smooth minimum, so the valley side meets the hills without a crease.
        const soft = final ? 0.6 : 14;
        const gap = Math.max(0, soft - Math.abs(h[t] - ground)) / soft;
        // The rounding fades out toward the end of the cut's reach, or it would stop there in a step.
        const joined = Math.min(h[t], ground) - gap * gap * soft * 0.25 * (final ? 1 : 1 - smoothstep(reachM - 140, reachM, dist));
        if (joined < h[t]) h[t] = dist <= half ? Math.min(joined, ground) : joined;
        if (final && dist <= half && !(level[t] <= lv - 0.25)) level[t] = lv - 0.25;
      }
    }
  };
  const cutValley = (final: boolean) => {
    const q = n >> 2, mid = n >> 1;
    const gxSlope = baseAt[mid * n + n - 1 - q] - baseAt[mid * n + q];
    const gySlope = baseAt[(n - 1 - q) * n + mid] - baseAt[q * n + mid];
    const alongX = Math.abs(gxSlope) >= Math.abs(gySlope);
    const highSide = alongX ? gxSlope > 0 : gySlope > 0;
    const r1 = 0.3 + 0.4 * (hash3(seed, 1, 2, 3) / 4294967296), r2 = 0.25 + 0.5 * (hash3(seed, 4, 5, 6) / 4294967296);
    // Start and end in cell units.
    const a0 = highSide ? n - 1.5 : 0.5, a1 = highSide ? 0.5 : n - 1.5;
    const sx = alongX ? a0 : r1 * n, sy = alongX ? r1 * n : a0, tx = alongX ? a1 : r2 * n, ty = alongX ? r2 * n : a1;
    const len = Math.sqrt((tx - sx) * (tx - sx) + (ty - sy) * (ty - sy));
    const ux = (tx - sx) / len, uy = (ty - sy) / len;
    const top = baseAt[cellOf(sx, sy)], end = baseAt[cellOf(tx, ty)];
    const l0 = Math.max(top, end + 1.5) - 0.12 * amp - canyonDepth, l1 = Math.min(end, top - 1.5) - 0.16 * amp - canyonDepth;
    const half = riverWidth * 0.5, depth = 0.4 + riverWidth * 0.035;
    if (!course) {
      const xs: number[] = [], ys: number[] = [];
      for (let p = 0; p <= 200; p++) {
        const s = p / 200, env = 4 * s * (1 - s);
        const bend = env * (0.5 * n * fbm(seed + 91, s * 2.2, 0.5, 0.5, 2) + 0.1 * n * fbm(seed + 92, s * 7, 0.5, 0.5, 2));
        xs.push(sx + (tx - sx) * s - uy * bend); ys.push(sy + (ty - sy) * s + ux * bend);
      }
      // On flat ground the river wanders over its plain. Between steep walls it keeps its course.
      const free = canyon ? 0 : Math.round(1400 * (1 - rugged) * (1 - rugged)), w = Math.max(riverWidth / cellM, 3), margin = w * 1.5;
      course = { x: xs, y: ys, oxbows: [] };
      if (free > 20) {
        // Bends drift downstream, so let the river run in from well above the patch and out below it, then keep the part inside.
        const lx: number[] = [], ly: number[] = [];
        for (let q = -40; q < 0; q++) { lx.push(sx + ux * n * q * 0.05); ly.push(sy + uy * n * q * 0.05); }
        lx.push(...xs); ly.push(...ys);
        for (let q = 1; q <= 16; q++) { lx.push(tx + ux * n * q * 0.05); ly.push(ty + uy * n * q * 0.05); }
        // Its limits wander too, so a bend that reaches them does not run along a ruled line.
        const room = (along: number, side: number) => margin * (1.6 + 2.4 * fbm(seed + 97, along / (w * 5), side, 0.5, 2));
        const inside = (along: number, across: number) => across > room(along, 0.5) && across < n - room(along, 9.5);
        const wide = meander(lx, ly, w, free, (x, y) => (alongX ? inside(x, y) : inside(y, x)), seed + 96);
        const went = (q: number) => { const a = alongX ? wide.x[q] : wide.y[q]; return highSide ? n - 1 - a : a; };
        let out = 0;
        while (out < wide.x.length - 1 && went(out) < n - 1) out++;
        let into = out;
        while (into > 0 && went(into) > 0.5) into--;
        const hold = (v: number) => Math.min(n - 0.5, Math.max(0.5, v));
        course = { x: wide.x.slice(into, out + 1).map(hold), y: wide.y.slice(into, out + 1).map(hold), oxbows: wide.oxbows };
      }
      // On a delta the river splits into arms that fan out toward the sea.
      if (landform === 14) for (let a = 0; a < 5; a++) {
        const from = 0.12 + 0.13 * a, at = Math.floor(course.x.length * from), side = a % 2 ? 1 : -1, reach = (0.22 + 0.16 * a) * n * side;
        const x0 = course.x[at], y0 = course.y[at], ex2 = tx - uy * reach, ey2 = ty + ux * reach, ax: number[] = [], ay: number[] = [];
        for (let p = 0; p <= 60; p++) {
          const t = p / 60, wave = t * (1 - t) * 0.5 * n * fbm(seed + 95 + a, t * 3, 0.5, 0.5, 3), out = t * (2 - t);
          ax.push(x0 + (ex2 - x0) * (ux * ux * t + uy * uy * out) - uy * wave); ay.push(y0 + (ey2 - y0) * (uy * uy * t + ux * ux * out) + ux * wave);
        }
        arms.push({ path: { x: ax, y: ay }, from });
      }
    }
    const path = course;
    stamp(path, l0, l1, riverWidth, final, true);
    for (const arm of arms) stamp(arm.path, l0 + (l1 - l0) * arm.from, l1, riverWidth * 0.45, final, false);
    inflowM2 = Math.min(riverKm2, 60000) * 1e6;
    // Oxbow lakes: loops the river has left, half filled with silt.
    if (final) for (const bow of path.oxbows) for (let q = 0; q < bow.x.length; q++) {
      const r = Math.ceil(half / cellM), ci = Math.floor(bow.x[q]), cj = Math.floor(bow.y[q]);
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1) continue;
        const u = (Math.sqrt(di * di + dj * dj) * cellM) / (half * 0.85), t = j * n + i;
        if (u < 1 && level[t] !== level[t]) h[t] = Math.min(h[t], h[ci + cj * n] + 0.2) - depth * 0.12 * (1 - u * u);
      }
    }
  };
  if (river) cutValley(false);
  if (grown) {
    const at = (map: Float64Array) => (x: number, y: number) => {
      const i = Math.min(n - 1, Math.max(0, Math.floor(x / cellM + n / 2))), j = Math.min(n - 1, Math.max(0, Math.floor(y / cellM + n / 2)));
      return map[j * n + i];
    };
    h.set(growRanges({ n, cellM, seed, reliefM: amp * 1.25 * Math.min(1.4, Math.sqrt(sizeM / 5000)), rugged, rise: at(rise), base: at(baseAt), held, makeGrid: makePlaneGrid }));
  }
  if (river && !canyon && !grown) {
    // The country around a river drains toward it: raise the land gently with distance from the valley.
    const steps = new Uint16Array(cells).fill(65535);
    const ceiling = new Float64Array(cells);
    let front: number[] = [];
    for (let c = 0; c < cells; c++) if (h[c] < before0[c] - 0.5) { steps[c] = 0; ceiling[c] = h[c]; front.push(c); }
    const wall = cellM * (0.22 + 0.3 * rugged);
    for (let step = 1; front.length; step++) {
      const next: number[] = [];
      for (const c of front) for (let k = 0; k < 4; k++) {
        const t = grid.nb[c * 8 + k];
        if (steps[t] > step) { steps[t] = step; ceiling[t] = ceiling[c] + wall; next.push(t); }
        else if (steps[t] === step && ceiling[c] + wall < ceiling[t]) ceiling[t] = ceiling[c] + wall;
      }
      front = next;
    }
    // The spreading leaves streaks between columns. Blur them out.
    const blur = new Float64Array(cells);
    const passes = Math.round(24 * Math.min(4, Math.max(1, 5 / cellM)));
    for (let pass = 0; pass < passes; pass++) {
      for (let c = 0; c < cells; c++) {
        if (steps[c] === 0 || steps[c] === 65535) { blur[c] = ceiling[c]; continue; }
        blur[c] = (ceiling[grid.nb[c * 8]] + ceiling[grid.nb[c * 8 + 1]] + ceiling[grid.nb[c * 8 + 2]] + ceiling[grid.nb[c * 8 + 3]]) * 0.25;
      }
      ceiling.set(blur);
    }
    for (let c = 0; c < cells; c++) {
      if (steps[c] === 0 || steps[c] === 65535) continue;
      const tilted = h[c] + Math.min(1800, steps[c] * cellM * 0.7) * 0.035 * (1 - 0.5 * rugged);
      // Where the valley was cut through a hill, the side keeps climbing at a slope the ground can hold.
      const soft = 18;
      // The old hills come back over a few hundred metres, so the valley's edge is a slope and not a step.
      const back = smoothstep(0, 320, steps[c] * cellM);
      const side = ceiling[c] + 0.35 * back * (before0[c] - baseAt[c]);
      const gap = Math.max(0, soft - Math.abs(tilted - side)) / soft;
      h[c] = Math.min(tilted, side) - gap * gap * soft * 0.25 * smoothstep(0, 140, steps[c] * cellM);
    }
  }

  const sink = new Uint8Array(cells);
  const markSinks = () => {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      const edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
      sink[c] = edge || (coastal[c] && h[c] <= 0) ? 1 : 0;
    }
    // The river's own way in is not a way out.
    if (inflow >= 0) {
      const ii = inflow % n, ij = (inflow - ii) / n, w = n >> 3;
      for (let dj = -w; dj <= w; dj++) for (let di = -w; di <= w; di++) {
        const i = ii + di, j = ij + dj;
        if (i >= 0 && j >= 0 && i < n && j < n) { const c = j * n + i; if (!(coastal[c] && h[c] <= 0)) sink[c] = 0; }
      }
      sink[outlet] = 1;
    }
  };
  markSinks();

  const accumulate = (order: Int32Array, count: number, recv: Int32Array): Float64Array => {
    const area = new Float64Array(cells).fill(cellM * cellM);
    if (inflow >= 0) area[inflow] += inflowM2;
    for (let s = count - 1; s >= 0; s--) { const c = order[s]; if (!sink[c] && recv[c] !== c) area[recv[c]] += area[c]; }
    return area;
  };

  const scratch = new Float64Array(cells);
  const plainRock = canyon ? 0 : 1;
  const tiltAt = new Float64Array(canyon ? cells : 0);
  if (canyon) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) tiltAt[j * n + i] = 14 * fbm(seed + 72, (i * cellM) / 3000, (j * cellM) / 3000, 0, 2);
  if (o.hasAir && !grown) {
    const kdt = 0.0016 * (0.3 + 1.4 * o.wetness) * (canyon ? 3.2 : 1);
    const steps = canyon ? 44 : 26;
    // Canyon country is a stack of level beds. Hard ones stand as cliffs, soft ones wear back to
    // slopes, so valley sides climb in steps (Forte, Yanites and Whipple 2016).
    const bedM = 24;
    const beds = Uint8Array.from({ length: 1536 }, (_, b) => (hash3(seed + 71, b, 0, 0) % 100 < 45 ? 1 : 0));
    const hard = (v: number, c: number): number => {
      if (!canyon) return 0;
      const z = (v + tiltAt[c]) / bedM, b = Math.floor(z);
      return beds[Math.min(beds.length - 1, Math.max(0, b + 512))];
    };
    for (let step = 0; step < steps; step++) {
      const d = flood(grid, h, sink, null, cellM * 0.004);
      const area = accumulate(d.order, d.orderLength, d.recv);
      for (let s = 0; s < d.orderLength; s++) {
        const c = d.order[s];
        if (sink[c]) continue;
        const r = d.recv[c];
        const below = coastal[r] && h[r] <= 0 ? 0 : h[r];
        const dist = grid.nbDist[c * 8 + d.recvSlot[c]];
        const f = (kdt * (hard(h[c], c) ? 0.35 : 1.5 - 0.5 * plainRock) * Math.sqrt(area[c])) / dist;
        let next = (h[c] + f * below) / (1 + f);
        if (next < below + 0.02) next = Math.min(below + 0.02, h[c] + (below + 0.02 - h[c]) * 0.5);
        h[c] = next;
      }
      // Soil creeps downhill, and slopes steeper than loose rock can hold slump.
      for (let c = 0; c < cells; c++) {
        if (sink[c]) { scratch[c] = h[c]; continue; }
        const talus = cellM * (canyon ? (hard(h[c], c) ? 5 : 0.6) : 0.95);
        let sum = 0, drop = 0;
        for (let k = 0; k < 4; k++) {
          const t = grid.nb[c * 8 + k];
          sum += h[t];
          const over = h[c] - h[t] - talus;
          if (over > 0) drop += over * 0.12;
          const under = h[t] - h[c] - talus;
          if (under > 0) drop -= under * 0.12;
        }
        scratch[c] = h[c] + 0.06 * (sum * 0.25 - h[c]) - drop;
      }
      for (let c = 0; c < cells; c++) if (!sink[c]) h[c] = scratch[c];
      // Hollows silt up. The uneven fill makes streams wander across the new flats.
      for (let c = 0; c < cells; c++) {
        const gap = d.filled[c] - h[c];
        if (!sink[c] && gap > 0) {
          const ci = c % n, cj = (c - ci) / n;
          h[c] += gap * 0.9 + Math.min(1, gap) * 1.6 * fbm(seed + 41, ci * cellM * 0.009, cj * cellM * 0.009, 0, 4);
        }
      }
      markSinks();
    }
  }
  // Storms cut gullies into the slopes between the streams, and spread the soil below them.
  if (o.hasAir && o.wetness > 0.05 && !erg && !saltPan) {
    markSinks();
    cutRills(h, n, { cellM, strength: washiness(sample(globe.rain, cx, cy, cz)) * (canyon ? 0.6 : 1), seed: seed ^ 0x4111, fixed: sink });
  }
  // Edge cells never erode, so drop each to its inner neighbour to avoid a rim.
  for (let s = 0; s < n; s++) {
    const pairs = [[s, s + n], [(n - 1) * n + s, (n - 2) * n + s], [s * n, s * n + 1], [s * n + n - 1, s * n + n - 2]];
    for (const [edge, inner] of pairs) if (h[inner] < h[edge]) h[edge] = h[inner];
  }

  if (o.hasSea && landform !== 10 && bedKind !== 7) shapeCoast(h, { n, cellM, seed, coastal, keepFloor: bedKind === 3 || bedKind === 4 || bedKind === 5, ...(bedKind === 3 && o.coast ? { wallTo: baseAt } : {}), bold: marsh || landform === 14 ? 0 : 0.35 + 0.65 * Math.min(1, range / 300) });

  // Craters are cut last: rain has had no time to fill them.
  for (const k of cones) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i;
    const px = ((i + 0.5) / n - 0.5) * sizeM - k.x, py = ((j + 0.5) / n - 0.5) * sizeM - k.y;
    const out = Math.sqrt(px * px + py * py) * (1 + 0.1 * fbm(seed + 63, px / (k.v.rim * 0.8), py / (k.v.rim * 0.8), 0, 3));
    if (out >= k.v.rim * 1.25) continue;
    const under = baseAt[c] - volcanoSlope(k.v, out) + coneAt[c];
    h[c] = under + volcanoCrater(k.v, out, h[c] - under) + (out < k.v.rim * 0.6 ? 1.5 * fbm(seed + 64, px / 60, py / 60, 0, 3) : 0);
  }

  // A lava lake lies level on the floor of an erupting crater.
  let lava: Region['setting']['lava'];
  for (const k of cones) {
    if (!k.v.active || Math.abs(k.x) > sizeM / 2 || Math.abs(k.y) > sizeM / 2) continue;
    const mid = Math.min(n - 1, Math.floor((k.y / sizeM + 0.5) * n)) * n + Math.min(n - 1, Math.floor((k.x / sizeM + 0.5) * n));
    lava = { x: Math.round(k.x), z: Math.round(-k.y), radiusM: Math.round(k.v.rim * 0.62), levelM: Math.round(h[mid] + 6) };
  }

  // Ice: valleys that held glaciers are ground from a V into a U, deepest under the most ice.
  const frozen = landform === 9 || landform === 10;
  if (o.hasAir && frozen && !erg) {
    const d = flood(grid, h, sink, null);
    const area = accumulate(d.order, d.orderLength, d.recv);
    grindTroughs({ n, cellM, h, order: d.order, count: d.orderLength, recv: d.recv, area, seed, floor: landform === 10 ? -160 : -Infinity });
    if (landform === 10) for (let c = 0; c < cells; c++) if (h[c] < 0) coastal[c] = 1;
  }

  // Dunes: loose sand piled by the wind the climate gives this latitude.
  if (erg && cellM <= 120) {
    const s = Math.abs(cy), north = cy >= 0 ? 1 : -1;
    // Trade winds blow toward the west and the equator, westerlies toward the east and the pole.
    const wind: [number, number] = s < 0.5 ? [-0.9, -0.42 * north] : [0.9, 0.42 * north];
    const field = duneField(seed ^ 0xd00e, wind);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * cellM) / DUNE_CELL_M, y = ((j + 0.5) * cellM) / DUNE_CELL_M;
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, m = DUNE_SIDE - 1;
      const at = (a: number, b: number) => field[((b & m) * DUNE_SIDE) + (a & m)];
      h[j * n + i] += (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy;
    }
  }

  // Marsh: shallow pits and channels that hold standing water between the reeds.
  if (marsh) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      const px = (i + 0.5) * cellM, py = (j + 0.5) * cellM;
      const w = fbm(seed + 43, px / 260, py / 260, 0, 4);
      // Pools follow the gentle tilt of the land, so each holds a thin sheet of water.
      if (w > 0.12 && i > 0 && j > 0 && i < n - 1 && j < n - 1) {
        const top = h[c];
        h[c] -= Math.min(1.2, 0.25 + (w - 0.12) * 5);
        if (top > 0.5) level[c] = top - 0.12;
      }
    }
  }

  // 3. Water. Sea is level 0. Lakes fill hollows. Rivers get a bed and a surface.
  if (river) cutValley(true);
  markSinks();
  const d = flood(grid, h, sink, null);
  const area = accumulate(d.order, d.orderLength, d.recv);
  for (let c = 0; c < cells; c++) if (coastal[c] && h[c] <= 0) level[c] = 0;
  const lakeOk = o.hasAir && o.wetness > 0.12 && !erg;
  if (lakeOk) for (let c = 0; c < cells; c++) if (level[c] !== level[c] && d.filled[c] - h[c] > (marsh ? 0.08 : 0.35)) level[c] = d.filled[c];
  // Rain boils off a lava lake.
  if (lava) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = ((i + 0.5) / n - 0.5) * sizeM - lava.x, dy = ((j + 0.5) / n - 0.5) * sizeM + lava.z, c = j * n + i;
    if (dx * dx + dy * dy < lava.radiusM * lava.radiusM * 2.6) { level[c] = NaN; if (h[c] < lava.levelM) h[c] = lava.levelM; }
  }

  if (o.hasAir && o.wetness > 0.05 && !erg) {
    // Side streams wide enough to see get a bed and a surface of their own.
    const before = h.slice();
    for (let s = 0; s < d.orderLength; s++) {
      const c = d.order[s];
      if (sink[c] || level[c] === level[c]) continue;
      if (area[c] >= inflowM2 && inflowM2 > 0) continue;
      const widthM = Math.min(40, 1.6 * Math.sqrt(area[c] / 1e6) * (0.5 + o.wetness));
      if (widthM < cellM * 0.9) continue;
      const half = widthM * 0.5, depthM = 0.3 + widthM * 0.035, surface = before[c] - 0.15;
      const ci = c % n, cj = (c - ci) / n;
      const reachCells = Math.ceil((half + cellM) / cellM);
      for (let dj = -reachCells; dj <= reachCells; dj++) for (let di = -reachCells; di <= reachCells; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const t = j * n + i;
        const dist = Math.sqrt(di * di + dj * dj) * cellM;
        if (dist > half + cellM) continue;
        const u = Math.min(1, dist / half);
        const bed = dist <= half ? surface - depthM * (1 - u * u) : surface + (dist - half) * 0.35;
        if (bed < h[t]) h[t] = bed;
        if (dist <= half && level[t] !== level[t]) level[t] = surface;
      }
    }
  }

  // A valley cold and snowy enough still holds its glacier, over the river and the lakes.
  let ice: Float64Array | null = null;
  if (o.hasAir && landform === 9 && !erg) {
    const mm = sample(globe.rain, cx, cy, cz), at0 = sample(globe.temp, cx, cy, cz) / 100 + 0.0065 * Math.max(0, sample(globe.height, cx, cy, cz));
    ice = growIce({ n, cellM, h, order: d.order, count: d.orderLength, recv: d.recv, area, summerC: at0 + 0.9 * (sample(globe.swing, cx, cy, cz) / 100), snowMm: mm });
    for (let c = 0; c < cells; c++) if (ice[c] > 0) { h[c] += ice[c]; if (level[c] === level[c] && level[c] < h[c]) level[c] = NaN; }
  }

  // Distance to water, for moisture and for reeds.
  const far = 60;
  const wdist = new Uint8Array(cells).fill(far);
  let frontier: number[] = [];
  for (let c = 0; c < cells; c++) if (level[c] === level[c]) { wdist[c] = 0; frontier.push(c); }
  for (let step = 1; step < far && frontier.length; step++) {
    const next: number[] = [];
    for (const c of frontier) for (let k = 0; k < 4; k++) {
      const t = grid.nb[c * 8 + k];
      if (wdist[t] > step) { wdist[t] = step; next.push(t); }
    }
    frontier = next;
  }

  // 4. Local climate, moisture and ground cover.
  const tHere = sample(globe.temp, cx, cy, cz) / 100;
  const swHere = sample(globe.swing, cx, cy, cz) / 100;
  const mmHere = sample(globe.rain, cx, cy, cz);
  const hGlobe = Math.max(0, sample(globe.height, cx, cy, cz));
  const north = cy >= 0 ? 1 : -1;
  const height = new Int32Array(cells), water = new Int32Array(cells).fill(DRY);
  const moist = new Uint8Array(cells), cover = new Uint8Array(cells), flow = new Uint16Array(cells), temp = new Int16Array(cells);
  const slope = new Float32Array(cells);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i;
    const il = i > 0 ? i - 1 : i, ir = i < n - 1 ? i + 1 : i, jl = j > 0 ? j - 1 : j, jr = j < n - 1 ? j + 1 : j;
    const sx = (h[j * n + ir] - h[j * n + il]) / ((ir - il) * cellM), sy = (h[jr * n + i] - h[jl * n + i]) / ((jr - jl) * cellM);
    const sl = Math.sqrt(sx * sx + sy * sy);
    slope[c] = sl;
    // Slopes that face the equator are warmer and drier.
    const sunny = Math.max(-1, Math.min(1, sy * north * 1.5));
    const t = tHere - 0.0065 * (h[c] - hGlobe) + 1.2 * sunny;
    const wet = level[c] === level[c];
    const near = 1 - wdist[c] / far;
    const gather = smoothstep(4, 60, Math.sqrt(area[c]) / (1 + sl * 14));
    const rainN = Math.min(1, mmHere / 1800);
    let m = rainN * 0.62 + 0.3 * gather + 0.34 * near * near * near - 0.22 * Math.min(1, sl) - 0.05 * sunny;
    m += 0.08 * fbm(seed + 31, i * cellM * 0.004, j * cellM * 0.004, 0, 3);
    if (marsh) m += 0.25;
    m = wet ? 1 : Math.min(1, Math.max(0, m));
    const mmLocal = mmHere * (0.85 + 0.5 * m);
    const kind = classify(t, swHere, mmLocal, o.hasAir);
    let cv: number;
    const beach = o.hasSea && h[c] < 2.2 && sl < 0.25;
    if (wet) cv = 0;
    else if (ice && ice[c] > 0) cv = 13;
    else if (coneAt.length && coneAt[c] > 60 && t + swHere * 0.4 > -1.5 && coneAt[c] / 3000 + 0.5 * fbm(seed + 65, i * cellM * 0.0016, j * cellM * 0.0016, 0, 4) > 0.16 + 0.5 * rainN) cv = sl > 0.8 || fbm(seed + 66, i * cellM * 0.005, j * cellM * 0.005, 0, 4) > 0.05 ? 12 : 11;
    else if (sl > (canyon ? 0.85 : grown ? 0.92 + 0.35 * fbm(seed + 67, i * cellM * 0.013, j * cellM * 0.013, 0, 4) : 1.05)) cv = 5;
    else if (sl > (canyon ? 0.55 : 0.72)) cv = 6;
    else if (kind === 1 || t + swHere * 0.4 < -1.5 && o.hasAir && o.wetness > 0.1) cv = 7;
    else if (!o.hasAir || kind === 9) cv = sl > 0.3 ? 6 : 9;
    else if (beach) cv = 1;
    else if (wdist[c] <= 1 && level[c] !== 0) cv = 8;
    else if (saltPan && sl < 0.08) cv = 10;
    else if (erg && sl < 0.6) cv = 1;
    else if (marsh && m > 0.7 && sl < 0.12) cv = 8;
    else if (kind === 6) cv = sl > 0.3 ? 9 : 1;
    else if (kind === 10 || kind === 2) cv = m > (kind === 2 ? 0.2 : 0.45) ? 2 : 4;
    else if (kind === 3 || kind === 4 || kind === 8) cv = 3;
    else cv = 2;
    cover[c] = cv;
    height[c] = Math.round(h[c] * 100);
    if (wet) water[c] = Math.round(level[c] * 100);
    moist[c] = Math.round(m * 255);
    flow[c] = Math.min(65535, Math.round(Math.sqrt(area[c])));
    temp[c] = Math.max(-32000, Math.min(32000, Math.round(t * 100)));
  }

  const waterDepth = new Float32Array(cells);
  for (let c = 0; c < cells; c++) if (level[c] === level[c]) waterDepth[c] = Math.max(0, level[c] - h[c]);
  // Report the globe's own biome where it names flat country the local rule cannot.
  const biome = marsh || saltPan || erg ? globeKind : classify(tHere, swHere, mmHere, o.hasAir);
  const plants = scatterPlants({ n, cellM, sizeM, seed: seed ^ 0x7007, h, slope, moist, cover, temp, wdist, swingC: swHere, rainMm: mmHere, hasAir: o.hasAir, bareSand: erg, depth: waterDepth, seabed: bedKind, surf: o.coast !== undefined, classify });
  return {
    n, sizeM, cellM, height, water, moist, cover, flow, temp, plants,
    setting: { ...(o.coast ? { coast: o.coast } : {}), baseHeightM: Math.round(hGlobe), reliefM: Math.round(range), rainMm: Math.round(mmHere), tempC: Math.round(tHere * 10) / 10, swingC: Math.round(swHere * 10) / 10, biome, riverKm2, seabed: bedKind, landform, ...(lava ? { lava } : {}) },
  };
}

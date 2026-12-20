// Stage 2: bake one explorable patch of ground from a baked globe.
//
// A globe cell is tens of kilometres wide. A patch is a few kilometres wide
// with cells a few metres wide, so most of what you see on the ground is made
// here. The globe decides the setting: how high the land sits, which way it
// tilts, how rugged the country is, how warm and wet it is, and whether a big
// river passes through. This stage then:
//
//   1. lays fractal relief over the globe's own slope
//   2. lets rain carve valleys (the same river erosion as the globe)
//   3. cuts river beds, fills lakes and finds the sea
//   4. works out soil moisture and ground cover cell by cell
//   5. plants the patch by ecological rules                      plants.ts
//
// The determinism rule of src/core applies here too.

import { cellOfDirection } from './cubesphere.ts';
import { flood } from './erosion.ts';
import type { Globe } from './globe.ts';
import { makeGrid, type Grid } from './grid.ts';
import { hash3 } from './hash.ts';
import { fbm, ridged, smoothstep } from './noise.ts';
import { scatterPlants, type Plants } from './plants.ts';

export const COVERS = ['water', 'sand', 'grass', 'forest floor', 'dry earth', 'rock', 'scree', 'snow', 'mud', 'gravel', 'salt'] as const;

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
  setting: { baseHeightM: number; reliefM: number; rainMm: number; tempC: number; swingC: number; biome: number; riverKm2: number; seabed: number };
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
function makeSampler(globe: Globe) {
  const grid = makeGrid(globe.n);
  const reach = (2 / globe.n) * 1.6;
  const r2 = reach * reach;
  return (map: ArrayLike<number>, x: number, y: number, z: number, fix?: (v: number, cell: number) => number): number => {
    const c0 = cellOfDirection(globe.n, x, y, z);
    let sum = 0, wsum = 0;
    for (let k = -1; k < 8; k++) {
      const c = k < 0 ? c0 : grid.nb[c0 * 8 + k];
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
  const gc = cellOfDirection(globe.n, cx, cy, cz);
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
  const riverKm2 = globe.flow[gc] * globe.flow[gc];
  const seaFloor = (v: number, c: number) => (globe.biome[c] === 0 || globe.biome[c] === 1 && v <= 0 ? Math.min(v, -30) : Math.max(v, 3));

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
    const base = o.hasSea ? sample(globe.height, dx, dy, dz, seaFloor) : sample(globe.height, dx, dy, dz);
    baseAt[c] = base;
    // Noise is read in planet space, so neighbouring patches would line up.
    const X = dx * R * L, Y = dy * R * L, Z = dz * R * L;
    const wx = 0.35 * fbm(seed + 11, X * 0.7, Y * 0.7, Z * 0.7, 3), wz = 0.35 * fbm(seed + 12, X * 0.7, Y * 0.7, Z * 0.7, 3);
    const hills = fbm(seed + 13, X + wx, Y, Z + wz, 9);
    const crest = ridged(seed + 14, X * 0.8 + wx, Y * 0.8, Z * 0.8 + wz, 9) - 0.45;
    const broad = fbm(seed + 15, X * 0.22, Y * 0.22, Z * 0.22, 2);
    let shape = hills * (1 - rugged) * 1.5 + crest * rugged * 2.2 + broad * 0.4;
    // Near the sea the land flattens into a coastal plain.
    const shore = o.hasSea ? smoothstep(-40, 90, base) : 1;
    shape *= 0.25 + 0.75 * shore;
    h[c] = base + amp * shape;
  }

  // Some country is flat by nature: marsh and mangrove lowland, dry lake beds, and
  // the broad floor of a sand sea. Keep the globe's slope but calm the local relief.
  const globeKind = globe.biome[gc];
  const marsh = globeKind === 12 || globeKind === 13, saltPan = globeKind === 14, erg = globeKind === 15;
  const calm = marsh ? 0.3 : saltPan ? 0.06 : erg ? 0.35 : 1;
  if (calm < 1) for (let c = 0; c < cells; c++) h[c] = baseAt[c] + (h[c] - baseAt[c]) * calm;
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
    const knob = smoothstep(0.08, 0.45, fbm(seed + 31, px / 22, py / 22, 0, 3)) * 2.2 + 0.3 * fbm(seed + 32, px / 5, py / 5, 0, 2);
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
  const before0 = h.slice();
  let inflow = -1, inflowM2 = 0, outlet = -1;
  const river = o.hasAir && o.wetness > 0.05 && riverKm2 >= 150;
  const riverWidth = Math.min(220, 1.6 * Math.sqrt(Math.min(riverKm2, 60000)) * (0.5 + o.wetness));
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
    const cellOf = (x: number, y: number) => Math.min(n - 1, Math.max(0, Math.floor(y))) * n + Math.min(n - 1, Math.max(0, Math.floor(x)));
    const top = baseAt[cellOf(sx, sy)], end = baseAt[cellOf(tx, ty)];
    const l0 = Math.max(top, end + 1.5) - 0.12 * amp, l1 = Math.min(end, top - 1.5) - 0.16 * amp;
    const half = riverWidth * 0.5, depth = 0.4 + riverWidth * 0.035;
    const plain = riverWidth * (1.2 + 2.2 * (1 - rugged));
    const reachM = plain + 260;
    const reach = Math.ceil(reachM / cellM);
    const points = Math.ceil(len * 2);
    let run = Infinity;
    for (let p = 0; p <= points; p++) {
      const s = p / points;
      const env = 4 * s * (1 - s);
      const bend = env * (0.5 * n * fbm(seed + 91, s * 2.2, 0.5, 0.5, 2) + 0.1 * n * fbm(seed + 92, s * 7, 0.5, 0.5, 2));
      const x = sx + (tx - sx) * s - uy * bend, y = sy + (ty - sy) * s + ux * bend;
      // Erosion may have cut the valley below the planned course since it was laid out.
      // The finished river follows the ground as it now is, and never runs uphill.
      let lv = l0 + (l1 - l0) * s;
      if (final) { lv = Math.min(lv, h[cellOf(x, y)] + depth, run); run = lv; }
      if (p === 0) inflow = cellOf(x, y);
      if (p === points) outlet = cellOf(x, y);
      // Stamp only every few points away from the channel itself, to save time.
      const wide = p % 6 === 0;
      const r = wide ? reach : Math.ceil((half + 2 * cellM) / cellM);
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
        else if (dist <= flat) ground = lv + 0.5 + (dist - half) * 0.012;
        else ground = lv + 0.5 + (flat - half) * 0.012 + (dist - flat) * (0.1 + 0.3 * rugged) * wob;
        // Smooth minimum, so the valley side meets the hills without a crease.
        const soft = final ? 0.6 : 14;
        const gap = Math.max(0, soft - Math.abs(h[t] - ground)) / soft;
        const joined = Math.min(h[t], ground) - gap * gap * soft * 0.25;
        if (joined < h[t]) h[t] = dist <= half ? Math.min(joined, ground) : joined;
        if (final && dist <= half && !(level[t] <= lv - 0.25)) level[t] = lv - 0.25;
      }
    }
    inflowM2 = Math.min(riverKm2, 60000) * 1e6;
  };
  if (river) {
    cutValley(false);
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
    for (let pass = 0; pass < 24; pass++) {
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
      const side0 = ceiling[c] + 0.35 * (before0[c] - baseAt[c]);
      const gap = Math.max(0, soft - Math.abs(tilted - side0)) / soft;
      const side = ceiling[c] + 0.35 * (before0[c] - baseAt[c]);
      h[c] = Math.min(tilted, side) - gap * gap * soft * 0.25;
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
  if (o.hasAir) {
    const kdt = 0.0016 * (0.3 + 1.4 * o.wetness);
    const steps = 26;
    for (let step = 0; step < steps; step++) {
      const d = flood(grid, h, sink, null, cellM * 0.004);
      const area = accumulate(d.order, d.orderLength, d.recv);
      for (let s = 0; s < d.orderLength; s++) {
        const c = d.order[s];
        if (sink[c]) continue;
        const r = d.recv[c];
        const below = coastal[r] && h[r] <= 0 ? 0 : h[r];
        const dist = grid.nbDist[c * 8 + d.recvSlot[c]];
        const f = (kdt * Math.sqrt(area[c])) / dist;
        let next = (h[c] + f * below) / (1 + f);
        if (next < below + 0.02) next = Math.min(below + 0.02, h[c] + (below + 0.02 - h[c]) * 0.5);
        h[c] = next;
      }
      // Soil creeps downhill, and slopes steeper than loose rock can hold slump.
      const talus = cellM * 0.95;
      for (let c = 0; c < cells; c++) {
        if (sink[c]) { scratch[c] = h[c]; continue; }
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
  // Edge cells never erode, so drop each to its inner neighbour to avoid a rim.
  for (let s = 0; s < n; s++) {
    const pairs = [[s, s + n], [(n - 1) * n + s, (n - 2) * n + s], [s * n, s * n + 1], [s * n + n - 1, s * n + n - 2]];
    for (const [edge, inner] of pairs) if (h[inner] < h[edge]) h[edge] = h[inner];
  }

  // Dunes in a sand sea: ridges across the wind, a long gentle slope up the
  // windward side and a short steep slip face down the lee.
  if (erg && cellM <= 120) {
    const wl = 900, wx = 0.92, wy = 0.39;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      const px = (i + 0.5) * cellM, py = (j + 0.5) * cellM;
      const bend = 0.9 * fbm(seed + 41, px / 2400, py / 2400, 0, 3);
      const u = (px * wx + py * wy) / wl + bend;
      const f = u - Math.floor(u);
      const prof = f < 0.78 ? f / 0.78 : (1 - f) / 0.22;
      const tall = 22 + 26 * (0.5 + 0.5 * fbm(seed + 42, px / 3000, py / 3000, 0, 2));
      h[c] += tall * prof * prof;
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
  const lakeOk = o.hasAir && o.wetness > 0.12;
  if (lakeOk) for (let c = 0; c < cells; c++) if (level[c] !== level[c] && d.filled[c] - h[c] > (marsh ? 0.08 : 0.35)) level[c] = d.filled[c];

  if (o.hasAir && o.wetness > 0.05) {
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
    else if (sl > 1.05) cv = 5;
    else if (sl > 0.72) cv = 6;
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
  const plants = scatterPlants({ n, cellM, sizeM, seed: seed ^ 0x7007, h, slope, moist, cover, temp, wdist, swingC: swHere, rainMm: mmHere, hasAir: o.hasAir, bareSand: erg, depth: waterDepth, seabed: bedKind, classify });
  return {
    n, sizeM, cellM, height, water, moist, cover, flow, temp, plants,
    setting: { baseHeightM: Math.round(hGlobe), reliefM: Math.round(range), rainMm: Math.round(mmHere), tempC: Math.round(tHere * 10) / 10, swingC: Math.round(swHere * 10) / 10, biome, riverKm2, seabed: bedKind },
  };
}

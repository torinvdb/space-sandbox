// The land around a patch, out to the horizon.
//
// A patch is a few kilometres wide, but from a hilltop you see a hundred. This makes
// that country from the same globe and the same relief as the patch, on three square
// maps that share its centre, each wider and coarser than the last. All three are worn
// by rain the way the patch is, and each is eased into the finer one inside it, so
// ridges, valleys and the big river carry on across the patch's edge.
//
// The maps hold one value per corner of their squares, not per square. The patch's edge
// falls exactly on corners of the first map, and so on outward.
//
// The determinism rule of src/core applies here too.

import { cellOfDirection } from './cubesphere.ts';
import { DUNE_CELL_M, DUNE_SIDE, duneField } from './dunes.ts';
import { flood } from './erosion.ts';
import { grindTroughs } from './glacier.ts';
import type { Globe } from './globe.ts';
import { makeGrid, type Grid } from './grid.ts';
import { growIce } from './ice.ts';
import { mesaHeight, volcanoCrater, volcanoOf, volcanoSlope } from './landforms.ts';
import { fbm, ridged, smoothstep } from './noise.ts';
import { growRanges, growsRanges, upland } from './ranges.ts';
import { classify, coastalRelief, coastBase, DRY, makePlaneGrid, makeSampler, type Region, type RegionOptions } from './region.ts';

export interface CountryLevel {
  /** Squares along one edge. There are cells + 1 values along each edge of a map. */
  cells: number;
  sizeM: number;
  /** Squares along one edge covered by the finer map in the middle. */
  inner: number;
  /** Surface height in centimetres: the ground, or the water where there is any. */
  height: Int32Array;
  /** Index into COVERS. 0 is water. */
  cover: Uint8Array;
  moist: Uint8Array;
  /** Depth of water, 4 steps to the metre. */
  deep: Uint8Array;
}

/** Size as a multiple of the patch, and squares along one edge. */
export const LEVELS = [{ times: 4, cells: 768 }, { times: 24, cells: 576 }, { times: 120, cells: 400 }] as const;

/** What of the patch the country round it is fitted to. */
export type Fit = Pick<Region, 'n' | 'sizeM' | 'height' | 'water' | 'flow' | 'setting'>;

interface Work { side: number; cellM: number; sizeM: number; inner: number; h: Float64Array; bare: Float64Array; wet: Float64Array; low: number }
interface Path { x: number[]; y: number[]; level: number[] }

/** Pass fewer cells in maps for a quicker, coarser country. */
export function bakeCountry(globe: Globe, o: RegionOptions, patch: Fit, maps: readonly { times: number; cells: number }[] = LEVELS): CountryLevel[] {
  const { seed } = o, R = o.radiusKm * 1000, [cx, cy, cz] = o.centre;
  const grid = makeGrid(globe.n), sample = makeSampler(globe);
  let ex = cz, ez = -cx;
  const el = Math.sqrt(ex * ex + ez * ez) || 1;
  ex /= el; ez /= el;
  const nx = cy * ez, ny = cz * ex - cx * ez, nz = -cy * ex;
  const toSphere = (px: number, py: number): [number, number, number] => {
    const dx = cx + (px * ex + py * nx) / R, dy = cy + (py * ny) / R, dz = cz + (px * ez + py * nz) / R;
    const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
    return [dx * inv, dy * inv, dz * inv];
  };

  // How much the ground rises and falls around each cell of the globe, and how far it was planed flat.
  const range = new Float32Array(grid.cells), calm = new Float32Array(grid.cells), mesas = new Float32Array(grid.cells);
  for (let c = 0; c < grid.cells; c++) {
    let lo = Infinity, hi = -Infinity;
    for (let k = -1; k < 8; k++) { const v = Math.max(-60, globe.height[k < 0 ? c : grid.nb[c * 8 + k]]); if (v < lo) lo = v; if (v > hi) hi = v; }
    range[c] = hi - lo;
    const b = globe.biome[c];
    mesas[c] = globe.landform[c] === 8 ? 1 : 0;
    calm[c] = b === 12 || b === 13 ? 0.3 : b === 14 ? 0.06 : b === 15 ? 0.12 : globe.landform[c] === 8 ? 0.13 : 1;
  }
  const here = o.coast?.cell ?? cellOfDirection(globe.n, cx, cy, cz);
  const landform = globe.landform[here], canyon = landform === 8, erg = globe.biome[here] === 15;
  const grown = o.hasAir && growsRanges(landform, globe.biome[here], o.sizeM);
  const seaFloor = (v: number, c: number) => (globe.biome[c] === 0 || globe.biome[c] === 1 && v <= 0 ? Math.min(v, -30) : Math.max(v, 3));

  // A small world has no room for the widest map.
  const wanted = maps.filter((l) => l.times * o.sizeM < R);
  const works: Work[] = [], climates: ReturnType<typeof climateOf>[] = [];

  /** What the globe says, read on a coarse grid and carried between its points. The globe's own cells are far wider. */
  function climateOf(side: number, cellM: number, sizeM: number) {
    const step = Math.max(1, Math.min(8, Math.floor(3000 / cellM))), m = Math.ceil((side - 1) / step) + 1;
    const fields = Array.from({ length: 7 }, () => new Float64Array(m * m));
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const px = i * step * cellM - sizeM / 2, py = j * step * cellM - sizeM / 2, [dx, dy, dz] = toSphere(px, py), c = j * m + i;
      fields[0][c] = coastBase(o.hasSea ? sample(globe.height, dx, dy, dz, seaFloor) : sample(globe.height, dx, dy, dz), o.coast, px, py);
      // The patch takes its ruggedness from the cell it stands in, so the land near it does too.
      const away = smoothstep(0.6, 7, Math.sqrt(px * px + py * py) / o.sizeM);
      fields[1][c] = range[here] + (sample(range, dx, dy, dz) - range[here]) * away;
      fields[2][c] = calm[here] + (sample(calm, dx, dy, dz) - calm[here]) * away;
      fields[3][c] = sample(globe.temp, dx, dy, dz) / 100;
      fields[4][c] = sample(globe.swing, dx, dy, dz) / 100;
      fields[5][c] = sample(globe.rain, dx, dy, dz);
      fields[6][c] = mesas[here] + (sample(mesas, dx, dy, dz) - mesas[here]) * away;
    }
    return (field: number, i: number, j: number): number => {
      const x = i / step, y = j / step, a = Math.min(m - 2, Math.floor(x)), b = Math.min(m - 2, Math.floor(y)), u = x - a, v = y - b, f = fields[field], q = b * m + a;
      return (f[q] * (1 - u) + f[q + 1] * u) * (1 - v) + (f[q + m] * (1 - u) + f[q + m + 1] * u) * v;
    };
  }

  // Volcanoes near enough to stand in view.
  const widest = wanted.length ? wanted[wanted.length - 1].times * o.sizeM : 0;
  const cones: { v: ReturnType<typeof volcanoOf>; x: number; y: number }[] = [];
  for (let c = 0; c < grid.cells; c++) {
    if (globe.landform[c] !== 5 && globe.landform[c] !== 6) continue;
    const dx = grid.dir[c * 3], dy = grid.dir[c * 3 + 1], dz = grid.dir[c * 3 + 2], up = dx * cx + dy * cy + dz * cz;
    if (up < 0.5) continue;
    const v = volcanoOf(seed ^ 0x3003, c, globe.landform[c] === 6), x = ((dx * ex + dz * ez) / up) * R, y = ((dx * nx + dy * ny + dz * nz) / up) * R;
    if (Math.max(Math.abs(x), Math.abs(y)) < widest / 2 + v.reach) cones.push({ v, x, y });
  }

  // ---- The patch's own ground, read at a corner ----
  const pn = patch.n, half = patch.sizeM / 2;
  const patchAt = (x: number, y: number): number => {
    const fx = Math.min(pn - 1.001, Math.max(0, (x / patch.sizeM + 0.5) * pn - 0.5)), fy = Math.min(pn - 1.001, Math.max(0, (y / patch.sizeM + 0.5) * pn - 0.5));
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, q = j * pn + i, h = patch.height;
    return ((h[q] * (1 - u) + h[q + 1] * u) * (1 - v) + (h[q + pn] * (1 - u) + h[q + pn + 1] * u) * v) / 100;
  };
  /** Where the big river comes into the patch and where it leaves, if one does. */
  const gates = riverGates(patch);
  const riverM = gates ? Math.min(220, 1.6 * Math.sqrt(Math.min(patch.setting.riverKm2, 60000)) * (0.5 + o.wetness)) : 0;
  let river: Path[] = [];

  for (let l = wanted.length - 1; l >= 0; l--) {
    const spec = wanted[l], sizeM = spec.times * o.sizeM, cellM = sizeM / spec.cells, side = spec.cells + 1, cells = side * side;
    const inner = l === 0 ? spec.cells / spec.times : (spec.cells * wanted[l - 1].times) / spec.times;
    const at = climateOf(side, cellM, sizeM), outer = works[0];
    climates.unshift(at);
    const h = new Float64Array(cells), base = new Float64Array(cells), cone = new Float64Array(cones.length ? cells : 0);
    // Only as many octaves as the squares can hold.
    let octaves = 2;
    for (let wave = 2600 / 4; wave > cellM * 2 && octaves < 9; wave /= 2) octaves++;
    const L = 1 / 2600;
    const up = new Float64Array(grown ? cells : 0), held = new Float64Array(grown ? cells : 0), extra = new Float64Array(grown ? cells : 0), most = Math.min(1300, 90 + 0.55 * range[here]);
    const near = (x: number, y: number) => Math.min(side - 1, Math.max(0, Math.floor(y / cellM + side / 2))) * side + Math.min(side - 1, Math.max(0, Math.floor(x / cellM + side / 2)));
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const c = j * side + i, px = i * cellM - sizeM / 2, py = j * cellM - sizeM / 2;
      const [dx, dy, dz] = toSphere(px, py), X = dx * R * L, Y = dy * R * L, Z = dz * R * L;
      const b = base[c] = at(0, i, j), spread = at(1, i, j), rugged = smoothstep(250, 1400, spread), amp = Math.min(1300, 90 + 0.55 * spread);
      const wx = 0.35 * fbm(seed + 11, X * 0.7, Y * 0.7, Z * 0.7, 3), wz = 0.35 * fbm(seed + 12, X * 0.7, Y * 0.7, Z * 0.7, 3);
      const hills = rugged < 1 ? fbm(seed + 13, X + wx, Y, Z + wz, octaves) : 0;
      const crest = rugged > 0 ? ridged(seed + 14, X * 0.8 + wx, Y * 0.8, Z * 0.8 + wz, octaves) - 0.45 : 0;
      let shape = hills * (1 - rugged) * 1.5 + crest * rugged * 2.2 + fbm(seed + 15, X * 0.22, Y * 0.22, Z * 0.22, 2) * 0.4;
      shape *= (o.hasSea ? coastalRelief(b, o.coast) : 1) * at(2, i, j);
      let calmed = 1, rise = 0;
      for (const k of cones) {
        const ox = px - k.x, oy = py - k.y, out = Math.sqrt(ox * ox + oy * oy);
        if (out > k.v.reach * 1.2) continue;
        const lift = volcanoSlope(k.v, out * (1 + 0.16 * fbm(seed + 61, ox / (k.v.reach * 0.3), oy / (k.v.reach * 0.3), 0, 4)));
        rise = Math.max(rise, lift);
        calmed = Math.min(calmed, 1 - 0.85 * Math.min(1, lift / 500));
      }
      if (cones.length) cone[c] = rise;
      const bench = at(6, i, j);
      if (grown) { up[c] = upland(seed, X, Y, Z) * (0.2 + 0.8 * (o.hasSea ? smoothstep(-40, 90, b) : 1)) * at(2, i, j) * (amp / most); held[c] = o.hasSea && b + amp * shape < 0 && b < 30 ? b + amp * shape : NaN; }
      const mesa = bench > 0.02 ? bench * mesaHeight(seed, X, Y, Z) : 0;
      if (grown) extra[c] = mesa;
      h[c] = b + amp * shape * calmed + rise + mesa;
    }

    // The big river is laid on the wider map first, so here the slopes grow up from its banks.
    if (grown && l === 0) for (const path of river) for (const [c, [d, level]] of alongRiver(path, side, cellM, sizeM, riverM * 1.4)) held[c] = level + (d <= riverM * 0.5 ? 0 : 0.5 + (d - riverM * 0.5) * 0.006);
    if (grown) h.set(growRanges({
      n: side, cellM, seed, reliefM: most * 1.25 * Math.min(1.4, Math.sqrt(patch.sizeM / 5000)), rugged: smoothstep(250, 1400, range[here]), held, makeGrid: makePlaneGrid,
      rise: (x, y) => up[near(x, y)], base: (x, y) => base[near(x, y)],
    }).map((v, c) => v + (cones.length ? cone[c] : 0) + extra[c]));

    // Toward its edge a map takes on the shape of the wider one it lies in.
    if (outer) for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const edge = Math.min(i, j, side - 1 - i, side - 1 - j) / (side - 1);
      if (edge < 0.13) { const c = j * side + i, t = smoothstep(0, 0.13, edge); h[c] = readAt(outer, outer.bare, i * cellM - sizeM / 2, j * cellM - sizeM / 2) * (1 - t) + h[c] * t; }
    }

    // Fit to the patch: its own ground inside, and round it a shift that dies away with distance.
    const from = (side - 1) / 2 - (half / cellM), to = (side - 1) / 2 + half / cellM;
    const fixed = new Uint8Array(cells), lo0 = Math.ceil(from - 1e-6), hi0 = Math.floor(to + 1e-6);
    for (let j = lo0; j <= hi0; j++) for (let i = lo0; i <= hi0; i++) { const c = j * side + i; fixed[c] = 1; }
    const meet = (fade: number) => {
      // How far the patch stands above the map just outside its edge, at a point (x, y) of that edge.
      const step = (x: number, y: number): number => {
        const off = cellM * 1.01, fi = (x + (x >= half ? off : x <= -half ? -off : 0)) / cellM + (side - 1) / 2, fj = (y + (y >= half ? off : y <= -half ? -off : 0)) / cellM + (side - 1) / 2;
        const i = Math.min(side - 2, Math.floor(fi)), j = Math.min(side - 2, Math.floor(fj)), u = fi - i, v = fj - j, c = j * side + i;
        return patchAt(x, y) - ((h[c] * (1 - u) + h[c + 1] * u) * (1 - v) + (h[c + side] * (1 - u) + h[c + side + 1] * u) * v);
      };
      const rim: { x: number; y: number; d: number }[] = [];
      for (let k = 0; k < 384; k++) {
        const s = (k + 0.5) / 384 * 4, q = Math.floor(s), t = (s - q - 0.5) * patch.sizeM;
        const x = q === 0 ? t : q === 1 ? half : q === 2 ? -t : -half, y = q === 0 ? -half : q === 1 ? t : q === 2 ? half : -t;
        rim.push({ x, y, d: step(x, y) });
      }
      const reach = Math.ceil(fade / cellM), shift: [number, number][] = [];
      for (let j = Math.max(0, lo0 - reach); j <= Math.min(side - 1, hi0 + reach); j++) for (let i = Math.max(0, lo0 - reach); i <= Math.min(side - 1, hi0 + reach); i++) {
        const c = j * side + i, x = i * cellM - sizeM / 2, y = j * cellM - sizeM / 2;
        if (fixed[c]) { shift.push([c, patchAt(x, y) - h[c]]); continue; }
        const ox = Math.max(0, Math.abs(x) - half), oy = Math.max(0, Math.abs(y) - half), out = Math.sqrt(ox * ox + oy * oy);
        if (out >= fade) continue;
        let sum = 0, weight = 0;
        for (const r of rim) { const q = (r.x - x) * (r.x - x) + (r.y - y) * (r.y - y) + 1, w = 1 / (q * Math.sqrt(q)); sum += w * r.d; weight += w; }
        // The first squares follow the nearest point of the edge, so that no ridge or gully stops there.
        const close = 1 - smoothstep(cellM, cellM * 9, out), all = sum / weight;
        const d = close > 0 ? all + (step(Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, y))) - all) * close : all;
        shift.push([c, d * (1 - smoothstep(0, fade, out))]);
      }
      for (const [c, d] of shift) h[c] += d;
    };
    meet(patch.sizeM * 0.9);

    const plane = makePlaneGrid(side, cellM);
    const coastal = new Uint8Array(cells);
    if (o.hasSea) for (let c = 0; c < cells; c++) if (base[c] < 30) coastal[c] = 1;
    // The big river's way on from the patch is laid once, on the middle map, and cut into both finer ones.
    const wet = new Float64Array(cells).fill(NaN);
    if (gates && l === Math.min(1, wanted.length - 1)) river = layRiver(gates, h, side, cellM, sizeM, plane, fixed, coastal, seed, Math.max(120, riverM * (canyon ? 1.6 : 2.4)));
    const rugged = smoothstep(250, 1400, range[here]);
    if (l === 1 || (l === 0 && !grown)) for (const path of river) cutRiver(path, h, wet, fixed, side, cellM, sizeM, half, riverM, canyon, rugged, seed, false);

    const sink = new Uint8Array(cells);
    // The patch counts as a way out. Without that, the floor of a valley deeper than the land round it is a pit, and the land in front of it silts up to its rim.
    const markSinks = () => { for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) { const c = j * side + i; sink[c] = fixed[c] || i === 0 || j === 0 || i === side - 1 || j === side - 1 || (coastal[c] && h[c] <= 0) ? 1 : 0; } };
    const drained = (d: ReturnType<typeof flood>) => {
      const area = new Float64Array(cells).fill(cellM * cellM);
      for (let s = d.orderLength - 1; s >= 0; s--) { const c = d.order[s]; if (!sink[c] && d.recv[c] !== c) area[d.recv[c]] += area[c]; }
      return area;
    };
    const spill = (d: ReturnType<typeof flood>, silt: number) => {
      for (let s = d.orderLength - 1; s >= 0; s--) {
        const c = d.order[s], q = d.recv[c];
        if (sink[c] || sink[q] || fixed[c] || fixed[q]) continue;
        if (d.filled[c] > h[c]) h[c] += Math.min(d.filled[c] - h[c], silt * (d.filled[c] - h[c]) + 0.5);
        if (h[q] > h[c] - 0.002 * cellM) h[q] = h[c] - 0.002 * cellM;
      }
    };
    markSinks();
    if (o.hasAir) {
      const k = 0.0016 * (0.3 + 1.4 * o.wetness) * (canyon ? 3.2 : 1), steps = grown ? 5 : l === 0 ? 14 : 12, more = grown ? 1 : 26 / steps;
      const next = new Float64Array(cells), steep = canyon && l === 0 ? 2.6 : grown ? 2.2 : 0.95;
      for (let step = 0; step < steps; step++) {
        let d = flood(plane, h, sink, null, cellM * 0.002);
        // A closed hollow spills over its rim, and the spill cuts the rim down. Half is filled and half is cut.
        if (step < 5) {
          spill(d, 0.25);
          d = flood(plane, h, sink, null, cellM * 0.002);
        }
        const area = drained(d);
        for (let s = 0; s < d.orderLength; s++) {
          const c = d.order[s];
          if (sink[c] || fixed[c]) continue;
          const r = d.recv[c], below = coastal[r] && h[r] <= 0 ? 0 : h[r], f = (k * more * Math.sqrt(area[c])) / plane.nbDist[c * 8 + d.recvSlot[c]];
          if (h[c] > below) h[c] = Math.max(below + 0.02, (h[c] + f * below) / (1 + f));
        }
        for (let c = 0; c < cells; c++) {
          if (sink[c] || fixed[c]) { next[c] = h[c]; continue; }
          let sum = 0, drop = 0;
          for (let q = 0; q < 4; q++) {
            const t = plane.nb[c * 8 + q], over = h[c] - h[t];
            sum += h[t];
            if (over > steep * cellM) drop += (over - steep * cellM) * 0.16; else if (over < -steep * cellM) drop += (over + steep * cellM) * 0.16;
          }
          next[c] = h[c] + 0.05 * (sum * 0.25 - h[c]) - drop + Math.max(0, d.filled[c] - h[c]) * 0.7;
        }
        h.set(next);
        markSinks();
      }
    }
    for (const k of cones) {
      const r = k.v.rim * 1.25, i0 = Math.max(0, Math.floor((k.x - r + sizeM / 2) / cellM)), i1 = Math.min(side - 1, Math.ceil((k.x + r + sizeM / 2) / cellM));
      const j0 = Math.max(0, Math.floor((k.y - r + sizeM / 2) / cellM)), j1 = Math.min(side - 1, Math.ceil((k.y + r + sizeM / 2) / cellM));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = j * side + i, x = i * cellM - sizeM / 2 - k.x, y = j * cellM - sizeM / 2 - k.y, out = Math.sqrt(x * x + y * y);
        if (fixed[c] || out >= r) continue;
        const under = base[c] - volcanoSlope(k.v, out) + cone[c];
        h[c] = under + volcanoCrater(k.v, out, h[c] - under);
      }
    }
    // Rain has worked on one side of the edge only, so fit the two together again.
    meet(patch.sizeM * 0.4);
    if (l === 1 || (l === 0 && !grown)) for (const path of river) cutRiver(path, h, wet, fixed, side, cellM, sizeM, half, riverM, canyon, rugged, seed, false);
    if (o.hasAir) for (let q = 0; q < 2; q++) { markSinks(); spill(flood(plane, h, sink, null, cellM * 0.002), 0.4); }
    const ground = h.slice();
    if (o.hasAir && (landform === 9 || landform === 10) && !erg && l <= 1) {
      const d = flood(plane, h, sink, null);
      grindTroughs({ n: side, cellM, h, order: d.order, count: d.orderLength, recv: d.recv, area: drained(d), seed, floor: landform === 10 ? -160 : -Infinity });
      if (landform === 10) for (let c = 0; c < cells; c++) if (h[c] < 0) coastal[c] = 1;
      settle(h, ground, fixed, side, lo0, hi0, 14);
    }
    if (erg && l === 0) {
      const s = Math.abs(cy), way = cy >= 0 ? 1 : -1, field = duneField(seed ^ 0xd00e, s < 0.5 ? [-0.9, -0.42 * way] : [0.9, 0.42 * way]), m = DUNE_SIDE - 1;
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
        const c = j * side + i;
        if (fixed[c]) continue;
        const x = (i * cellM - sizeM / 2 + half) / DUNE_CELL_M + DUNE_SIDE * 64, y = (j * cellM - sizeM / 2 + half) / DUNE_CELL_M + DUNE_SIDE * 64, a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b;
        const read = (p: number, q: number) => field[(q & m) * DUNE_SIDE + (p & m)];
        const ox = Math.max(0, Math.abs(i * cellM - sizeM / 2) - half), oy = Math.max(0, Math.abs(j * cellM - sizeM / 2) - half);
        h[c] += ((read(a, b) * (1 - u) + read(a + 1, b) * u) * (1 - v) + (read(a, b + 1) * (1 - u) + read(a + 1, b + 1) * u) * v) * smoothstep(0, patch.sizeM * 0.25, Math.sqrt(ox * ox + oy * oy));
      }
    }
    if (l <= 1) for (const path of river) cutRiver(path, h, wet, fixed, side, cellM, sizeM, half, riverM, canyon, rugged, seed, true);
    works.unshift({ side, cellM, sizeM, inner, h, bare: h.slice(), wet, low: 0 });
    finish(works[0], outer, coastal, sink, markSinks, plane, drained, fixed, l, at);
  }
  return works.map((w, l) => cover(w, climates[l]));

  /** Lakes, the sea and glaciers. */
  function finish(w: Work, outer: Work | undefined, coastal: Uint8Array, sink: Uint8Array, markSinks: () => void, plane: Grid, drained: (d: ReturnType<typeof flood>) => Float64Array, fixed: Uint8Array, l: number, at: (f: number, i: number, j: number) => number) {
    const { h, wet, side, cellM } = w, cells = side * side;
    markSinks();
    const d = flood(plane, h, sink, null);
    for (let c = 0; c < cells; c++) if (coastal[c] && h[c] <= 0) wet[c] = 0;
    if (o.hasAir && o.wetness > 0.12 && !erg) {
      // The patch has its own lakes. One out here that would run into its edge is left dry.
      const lake = new Uint8Array(cells), dry: number[] = [], mid = (side - 1) / 2, near = (patch.sizeM * 0.55) / cellM + 1;
      for (let c = 0; c < cells; c++) if (!fixed[c] && wet[c] !== wet[c] && d.filled[c] - h[c] > Math.max(0.8, cellM * 0.02)) { lake[c] = 1; if (Math.max(Math.abs((c % side) - mid), Math.abs(Math.floor(c / side) - mid)) < near) { lake[c] = 2; dry.push(c); } }
      while (dry.length) { const c = dry.pop() as number; for (let q = 0; q < 8; q++) { const t = plane.nb[c * 8 + q]; if (lake[t] === 1) { lake[t] = 2; dry.push(t); } } }
      for (let c = 0; c < cells; c++) if (lake[c] === 1) wet[c] = d.filled[c];
    }
    if (o.hasAir && landform === 9 && !erg && l <= 1) {
      const mid = (side - 1) >> 1;
      const ice = growIce({ n: side, cellM, h, order: d.order, count: d.orderLength, recv: d.recv, area: drained(d), summerC: at(3, mid, mid) + 0.0065 * Math.max(0, at(0, mid, mid)) + 0.9 * at(4, mid, mid), snowMm: at(5, mid, mid), mostM: 320 });
      // The patch grew its own ice, and only that ends at its edge.
      // Out here it thickens away from that edge, and joins the ice of the wider map at the other.
      const from = mid - patch.sizeM / 2 / cellM, to = mid + patch.sizeM / 2 / cellM, reach = Math.max(4, (patch.sizeM * 0.2) / cellM);
      for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
        const c = j * side + i, edge = Math.min(i, j, side - 1 - i, side - 1 - j) / (side - 1);
        if (fixed[c]) continue;
        let thick = ice[c] * smoothstep(0, reach, Math.max(from - i, i - to, from - j, j - to, 0));
        if (outer && edge < 0.13) { const x = i * cellM - w.sizeM / 2, y = j * cellM - w.sizeM / 2, t = smoothstep(0, 0.13, edge); thick = thick * t + (readAt(outer, outer.h, x, y) - readAt(outer, outer.bare, x, y)) * (1 - t); }
        if (thick > 0.5) { h[c] += thick; wet[c] = -1e9; }
      }
    }
  }

  /** What covers each corner, by the same rules as the patch. */
  function cover(w: Work, at: (f: number, i: number, j: number) => number): CountryLevel {
    const { h, wet, side, cellM, sizeM } = w, cells = side * side, way = cy >= 0 ? 1 : -1, grain = Math.max(900, cellM * 14);
    const height = new Int32Array(cells), kinds = new Uint8Array(cells), moist = new Uint8Array(cells), deep = new Uint8Array(cells);
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const c = j * side + i, il = Math.max(0, i - 1), ir = Math.min(side - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(side - 1, j + 1);
      const sx = (h[j * side + ir] - h[j * side + il]) / ((ir - il) * cellM), sy = (h[jr * side + i] - h[jl * side + i]) / ((jr - jl) * cellM);
      // Coarse squares flatten the slopes they stand for.
      const slope = Math.sqrt(sx * sx + sy * sy) * (1 + 0.35 * smoothstep(20, 400, cellM));
      const px = i * cellM - sizeM / 2, py = j * cellM - sizeM / 2;
      const t0 = at(3, i, j) - 0.0065 * (h[c] - Math.max(0, at(0, i, j))) + 1.2 * Math.max(-1, Math.min(1, sy * way * 1.5));
      const swing = at(4, i, j), mm = at(5, i, j), rainN = Math.min(1, mm / 1800);
      const t = t0 + 1.4 * fbm(seed + 35, px / grain, py / grain, 0, 4);
      const bowl = (h[j * side + il] + h[j * side + ir] + h[jl * side + i] + h[jr * side + i]) * 0.25 - h[c];
      const m = Math.min(1, Math.max(0, rainN * 0.62 + 0.3 * smoothstep(-0.01, 0.05, bowl / cellM) - 0.22 * Math.min(1, slope) + 0.16 * fbm(seed + 31, px / grain * 1.9, py / grain * 1.9, 0, 4)));
      const [dx, dy, dz] = toSphere(px + 9000 * fbm(seed + 36, px / 16000, py / 16000, 0, 4), py + 9000 * fbm(seed + 37, px / 16000, py / 16000, 0, 4));
      const place = globe.biome[cellOfDirection(globe.n, dx, dy, dz)], sand = place === 15 || (erg && Math.abs(px) < o.sizeM * 4 && Math.abs(py) < o.sizeM * 4), pan = place === 14;
      const kind = classify(t, swing, mm * (0.85 + 0.5 * m), o.hasAir), isWet = wet[c] === wet[c] && wet[c] > -1e8;
      let k: number;
      if (isWet) k = 0;
      else if (wet[c] < -1e8) k = 13;
      else if (slope > (canyon ? 0.85 : 0.98)) k = 5;
      else if (slope > (canyon ? 0.55 : 0.68)) k = 6;
      else if (kind === 1 || (t + swing * 0.4 < -1.5 && o.hasAir && o.wetness > 0.1)) k = 7;
      else if (!o.hasAir || kind === 9) k = slope > 0.3 ? 6 : 9;
      else if (o.hasSea && h[c] < 1.5 && slope < 0.25) k = 1;
      else if (pan && slope < 0.08) k = 10;
      else if (sand && slope < 0.6) k = 1;
      else if (kind === 6) k = slope > 0.3 ? 9 : 1;
      else if (kind === 10 || kind === 2) k = m > (kind === 2 ? 0.2 : 0.45) ? 2 : 4;
      else if (kind === 3 || kind === 4 || kind === 8) k = 3;
      else k = 2;
      kinds[c] = k;
      moist[c] = Math.round((isWet ? 1 : m) * 255);
      height[c] = Math.round((isWet ? Math.max(wet[c], h[c]) : h[c]) * 100);
      if (isWet) deep[c] = Math.min(255, Math.max(1, Math.round((wet[c] - h[c]) * 4)));
    }
    return { cells: side - 1, sizeM, inner: w.inner, height, cover: kinds, moist, deep };
  }
}

/** Height at a place on a finished map. */
function readAt(w: Work, h: Float64Array, x: number, y: number): number {
  const fx = Math.min(w.side - 1.001, Math.max(0, x / w.cellM + (w.side - 1) / 2)), fy = Math.min(w.side - 1.001, Math.max(0, y / w.cellM + (w.side - 1) / 2));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, c = j * w.side + i;
  return (h[c] * (1 - u) + h[c + 1] * u) * (1 - v) + (h[c + w.side] * (1 - u) + h[c + w.side + 1] * u) * v;
}

/** Brings changes made near the patch back to nothing at its edge. */
function settle(h: Float64Array, before: Float64Array, fixed: Uint8Array, side: number, lo: number, hi: number, reach: number) {
  for (let j = Math.max(0, lo - reach); j <= Math.min(side - 1, hi + reach); j++) for (let i = Math.max(0, lo - reach); i <= Math.min(side - 1, hi + reach); i++) {
    const c = j * side + i, out = Math.max(lo - i, i - hi, lo - j, j - hi, 0);
    h[c] = fixed[c] ? before[c] : before[c] + (h[c] - before[c]) * smoothstep(0, reach, out);
  }
}

interface Gate { x: number; y: number; level: number }

/** Where the patch's big river crosses its edge: coming in, and going out unless it reaches the sea first. */
function riverGates(patch: Fit): { into: Gate | null; out: Gate | null } | null {
  const n = patch.n;
  if (patch.setting.riverKm2 < 150) return null;
  // Runs of river water along each side.
  const runs: { x: number; y: number; level: number; wide: number; flow: number }[] = [];
  let sea = false;
  for (let side = 0; side < 4; side++) {
    let open = false;
    for (let s = 0; s < n; s++) {
      const i = side === 0 || side === 2 ? s : side === 1 ? n - 1 : 0, j = side === 0 ? 0 : side === 2 ? n - 1 : s, c = j * n + i;
      if (patch.water[c] === 0) sea = true;
      if (patch.water[c] === DRY || patch.water[c] === 0) { open = false; continue; }
      const x = ((i + 0.5) / n - 0.5) * patch.sizeM, y = ((j + 0.5) / n - 0.5) * patch.sizeM, level = patch.water[c] / 100;
      if (!open) { runs.push({ x: 0, y: 0, level, wide: 0, flow: 0 }); open = true; }
      const run = runs[runs.length - 1];
      run.x += x; run.y += y; run.level = Math.min(run.level, level); run.wide++; run.flow = Math.max(run.flow, patch.flow[c]);
    }
  }
  for (const r of runs) { r.x /= r.wide; r.y /= r.wide; }
  // The mouth carries the river's whole flow. The way in is the widest other crossing, well away from it.
  runs.sort((a, b) => b.flow - a.flow || b.wide - a.wide);
  if (!runs.length || runs[0].flow < 9000) return null;
  const first = runs[0], far = runs.slice(1).filter((r) => Math.abs(r.x - first.x) + Math.abs(r.y - first.y) > patch.sizeM * 0.3).sort((a, b) => b.wide - a.wide || b.flow - a.flow)[0];
  if (!far) return sea ? { into: first, out: null } : { into: null, out: first };
  return first.level <= far.level ? { into: far, out: first } : { into: first, out: far };
}

/** The river's course outside the patch: down from where it leaves, and up from where it comes in. */
function layRiver(gates: { into: Gate | null; out: Gate | null }, h: Float64Array, side: number, cellM: number, sizeM: number, plane: Grid, fixed: Uint8Array, coastal: Uint8Array, seed: number, sway: number): Path[] {
  const cells = side * side, walled = h.slice(), sink = new Uint8Array(cells);
  // The river leaves the patch for good: the closer to its edge, the dearer the way.
  let half = 0;
  for (let i = 0; i < side; i++) if (fixed[((side - 1) >> 1) * side + i]) half++;
  half = ((half - 1) * cellM) / 2;
  const clear = half * 1.1;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const c = j * side + i, ox = Math.max(0, Math.abs(i * cellM - sizeM / 2) - half), oy = Math.max(0, Math.abs(j * cellM - sizeM / 2) - half), out = Math.sqrt(ox * ox + oy * oy);
    if (fixed[c]) walled[c] += 20000; else if (out < clear) walled[c] += 9000 * (1 - out / clear);
  }
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) { const c = j * side + i; sink[c] = !fixed[c] && (i === 0 || j === 0 || i === side - 1 || j === side - 1 || (coastal[c] && h[c] <= 0)) ? 1 : 0; }
  const start = (g: Gate): number => {
    // The first square outside the patch, straight out from the gate.
    const wayX = Math.abs(g.x) > Math.abs(g.y) ? Math.sign(g.x) : 0, wayY = wayX ? 0 : Math.sign(g.y);
    let i = Math.round((g.x + sizeM / 2) / cellM), j = Math.round((g.y + sizeM / 2) / cellM);
    while (fixed[j * side + i]) { i += wayX; j += wayY; }
    return j * side + i;
  };
  const smooth = (list: number[], g: Gate, fall: number): Path => {
    let x = list.map((c) => (c % side) * cellM - sizeM / 2), y = list.map((c) => Math.floor(c / side) * cellM - sizeM / 2);
    x.unshift(g.x); y.unshift(g.y);
    for (let pass = 0; pass < 4; pass++) {
      // Corner cutting (Chaikin 1974) turns the walk from square to square into a curve.
      const ax = [x[0]], ay = [y[0]];
      for (let q = 0; q < x.length - 1; q++) { ax.push(x[q] * 0.75 + x[q + 1] * 0.25, x[q] * 0.25 + x[q + 1] * 0.75); ay.push(y[q] * 0.75 + y[q + 1] * 0.25, y[q] * 0.25 + y[q + 1] * 0.75); }
      ax.push(x[x.length - 1]); ay.push(y[y.length - 1]);
      x = ax; y = ay;
    }
    const level = [g.level], along = [0];
    for (let q = 1; q < x.length; q++) { const dx = x[q] - x[q - 1], dy = y[q] - y[q - 1]; along.push(along[q - 1] + Math.sqrt(dx * dx + dy * dy)); }
    // Squares give straight runs. A river wanders at every scale, more on open ground than between walls.
    const sx: number[] = [], sy: number[] = [], total = along[along.length - 1], parts = Math.ceil(total / 60);
    for (let k = 0, q = 0; k <= parts; k++) {
      const s = (k / parts) * total;
      while (q < x.length - 2 && along[q + 1] < s) q++;
      const t = (s - along[q]) / Math.max(1e-6, along[q + 1] - along[q]);
      sx.push(x[q] + (x[q + 1] - x[q]) * t); sy.push(y[q] + (y[q + 1] - y[q]) * t);
    }
    x = sx; y = sy;
    let gone = 0;
    const bend: [number, number][] = [[0, 0]];
    for (let q = 1; q < x.length; q++) {
      const dx = x[q] - x[q - 1], dy = y[q] - y[q - 1], step = Math.sqrt(dx * dx + dy * dy);
      gone += step;
      // The wander grows from nothing at the gate, so the course meets the patch's own.
      const w = smoothstep(0, 3000, gone);
      bend.push([w * (sway * 9 * fbm(seed + 81, gone / (sway * 22), 0.5, 0.5, 3) + sway * 2.4 * fbm(seed + 83, gone / (sway * 6), 0.5, 0.5, 2)), w * (sway * 9 * fbm(seed + 82, gone / (sway * 22), 0.5, 0.5, 3) + sway * 2.4 * fbm(seed + 84, gone / (sway * 6), 0.5, 0.5, 2))]);
      level.push(level[q - 1] + step * fall);
    }
    for (let q = 1; q < x.length; q++) { x[q] += bend[q][0]; y[q] += bend[q][1]; }
    return { x, y, level };
  };
  const down = flood(plane, walled, sink, null, 0.01);
  const lower: number[] = [];
  let c = gates.out ? start(gates.out) : 0;
  if (gates.out) for (let k = 0; k < side * 6; k++) { lower.push(c); if (sink[c] || down.recv[c] === c) break; c = down.recv[c]; }
  if (!gates.into) return gates.out ? [smooth(lower, gates.out, -fallOf(gates.out))] : [];
  // Upstream, let everything drain to the way in, and take the way from the edge of the map that crosses the lowest passes.
  c = start(gates.into);
  const apart = new Uint8Array(cells);
  for (const q of lower) for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) {
    const i = (q % side) + di, j = Math.floor(q / side) + dj;
    if (i >= 0 && j >= 0 && i < side && j < side) apart[j * side + i] = 1;
  }
  for (let q = 0; q < cells; q++) if (apart[q]) walled[q] += 3000;
  sink.fill(0); sink[c] = 1;
  const up = flood(plane, walled, sink, null, 0.01), mouth = lower.length ? lower[lower.length - 1] : -1;
  let head0 = c, best = Infinity;
  for (let s = 0; s < side; s++) for (const e of [s, (side - 1) * side + s, s * side, s * side + side - 1]) {
    const di = mouth < 0 ? side : (e % side) - (mouth % side), dj = mouth < 0 ? 0 : Math.floor(e / side) - Math.floor(mouth / side);
    if (Math.sqrt(di * di + dj * dj) < side * 0.45 || (coastal[e] && h[e] <= 0)) continue;
    const ox = (e % side) - (c % side), oy = Math.floor(e / side) - Math.floor(c / side);
    const cost = up.filled[e] + 0.02 * cellM * Math.sqrt(ox * ox + oy * oy);
    if (cost < best) { best = cost; head0 = e; }
  }
  const upper: number[] = [];
  for (let q = head0, k = 0; k < side * 6; k++) { upper.unshift(q); if (up.recv[q] === q) break; q = up.recv[q]; }
  const head = smooth(upper, gates.into, 0.0012);
  return gates.out ? [smooth(lower, gates.out, -fallOf(gates.out)), head] : [head];

  /** A fall that brings the river down to the sea, or to the low ground at the edge of the map. */
  function fallOf(g: Gate): number {
    const end = lower[lower.length - 1], floor = coastal[end] ? 0 : Math.min(g.level, h[end]);
    return Math.max(0.0002, Math.min(0.004, (g.level - floor) / Math.max(1, lower.length * cellM * 1.2)));
  }
}

/** Every corner within reach of a river, with its distance to the water and the water's level there. */
function alongRiver(path: Path, side: number, cellM: number, sizeM: number, reachM: number): Map<number, [number, number]> {
  const near = new Map<number, [number, number]>(), reach = Math.ceil(reachM / cellM);
  for (let q = 0; q < path.x.length - 1; q++) {
    const x0 = path.x[q], y0 = path.y[q], dx = path.x[q + 1] - x0, dy = path.y[q + 1] - y0, len = Math.sqrt(dx * dx + dy * dy), parts = Math.max(1, Math.ceil(len / (cellM * 0.7)));
    for (let p = 0; p < parts; p++) {
      const t = p / parts, x = x0 + dx * t, y = y0 + dy * t, level = path.level[q] + (path.level[q + 1] - path.level[q]) * t;
      const ci = Math.round(x / cellM + (side - 1) / 2), cj = Math.round(y / cellM + (side - 1) / 2);
      for (let j = Math.max(0, cj - reach); j <= Math.min(side - 1, cj + reach); j++) for (let i = Math.max(0, ci - reach); i <= Math.min(side - 1, ci + reach); i++) {
        const c = j * side + i;
        const ox = i * cellM - sizeM / 2 - x, oy = j * cellM - sizeM / 2 - y, d = Math.sqrt(ox * ox + oy * oy);
        if (d > reachM) continue;
        const was = near.get(c);
        if (!was || d < was[0]) near.set(c, [d, level]);
      }
    }
  }
  return near;
}

/** Cuts the river's channel, flood plain and valley sides into a map. On the last pass it also lays the water. */
function cutRiver(path: Path, h: Float64Array, wet: Float64Array, fixed: Uint8Array, side: number, cellM: number, sizeM: number, patchHalf: number, width: number, canyon: boolean, rugged: number, seed: number, last: boolean) {
  const half = Math.max(width * 0.5, cellM * 0.55), plain = width * (canyon ? 1.1 : 1.2 + 2.2 * (1 - rugged)), wall = canyon ? 1.5 : 0.1 + 0.3 * rugged;
  const reachM = last ? half + cellM : plain + (canyon ? 900 : 700), near = alongRiver(path, side, cellM, sizeM, reachM);
  for (const [c, [d, level]] of near) {
    if (fixed[c]) continue;
    if (last) { if (d <= half) { h[c] = Math.min(h[c], level - 0.6 - width * 0.02); wet[c] = level; } continue; }
    const i = c % side, j = (c - i) / side, wob = 0.65 + 0.9 * (0.5 + fbm(seed + 93, i * cellM * 0.004, j * cellM * 0.004, 0, 3)), flat = plain * wob;
    const ground = d <= half ? level - 0.4 - width * 0.035 : d <= flat ? level + 0.5 + (d - half) * 0.006 : level + 0.5 + (d - flat) * wall * wob;
    const t = smoothstep(reachM * 0.72, reachM, d);
    // Next to the patch the valley keeps the shape the patch gave it, and widens to its own from there.
    const ox = Math.max(0, Math.abs(i * cellM - sizeM / 2) - patchHalf), oy = Math.max(0, Math.abs(j * cellM - sizeM / 2) - patchHalf), own = d <= half ? 1 : smoothstep(0, 600, Math.sqrt(ox * ox + oy * oy));
    if (ground < h[c]) h[c] += (ground - h[c]) * (1 - t) * own;
    else if (d <= flat) h[c] += (ground - h[c]) * own;
  }
}

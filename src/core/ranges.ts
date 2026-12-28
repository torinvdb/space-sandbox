// Mountains and hills, grown the way real ranges are: land rises slowly while streams cut
// it down as fast as their water lets them, and slopes too steep to stand slide.
//
// Left to run, this settles into branching valleys with sharp divides between them, which no
// noise gives. The scheme follows Cordonnier et al., "Large Scale Terrain Generation from
// Tectonic Uplift and Fluvial Erosion" (2016): the stream power law solved implicitly from
// the outlets upward (Braun and Willett 2013), with the slope to the cell below held under
// what the rock can bear. It starts on a coarse map wider than the wanted one, so the big
// valleys drain across its edges, and is refined in steps of two.
//
// The determinism rule of src/core applies here.

import { flood } from './erosion.ts';
import type { Grid } from './grid.ts';
import { hash3 } from './hash.ts';
import { fbm, ridged, smoothstep } from './noise.ts';

export interface RangeOptions {
  /** Cells along one edge, and the width of a cell in metres. */
  n: number;
  cellM: number;
  seed: number;
  /** Height range to aim for, in metres. */
  reliefM: number;
  /** 0 for round, soil covered hills, 1 for bare crags. */
  rugged: number;
  /** How fast the land rises at a place in metres from the middle, 0 to 1. */
  rise: (x: number, y: number) => number;
  /** Height of the land before it rose. */
  base: (x: number, y: number) => number;
  /** Level that a river or the sea holds a cell at, or NaN. Only for places on the wanted map. */
  held?: Float64Array;
  makeGrid: (n: number, cellM: number) => Grid;
}

/** True for a patch of hills or mountains. Volcanoes, canyons, sand seas and flat lands have their own ways. */
export function growsRanges(landform: number, biome: number, sizeM: number): boolean {
  return sizeM >= 700 && [2, 3, 4, 7, 9, 10].includes(landform) && (biome < 12 || biome > 15);
}

/** Where a range stands high and where it lies low, 0.08 to 1.15, read in planet space so that neighbouring maps agree. */
export function upland(seed: number, x: number, y: number, z: number): number {
  return Math.min(1.15, Math.max(0.08, 1.6 * ridged(seed + 14, x * 0.5, y * 0.5, z * 0.5, 3) - 0.45));
}

/** Shares of the full resolution, how much wider than the wanted map each is, and rounds of rising and cutting. */
const STAGES = [{ per: 8, wide: 2, rounds: 110 }, { per: 4, wide: 1.5, rounds: 36 }, { per: 2, wide: 1, rounds: 18 }, { per: 1, wide: 1, rounds: 9 }] as const;

/** Heights of the grown land, row by row from the south-west corner. */
export function growRanges(o: RangeOptions): Float64Array {
  const { seed, rugged } = o;
  let old: { h: Float64Array; n: number; cellM: number } | null = null;
  // Metres of fall over a slope that drains one square metre: sets how high the land stands above its streams.
  let push = 60 + 60 * rugged;
  // Strength of each bed of rock, 0 to 1, worked out once.
  const beds: number[] = [];
  const strength = (b: number) => { const at = b < 0 ? -2 * b - 1 : 2 * b; return (beds[at] ??= (hash3(seed + 305, b, 0, 0) & 255) / 255); };
  for (const stage of STAGES) {
    const n = Math.max(16, Math.round((o.n / stage.per) * stage.wide)), cellM = (o.n * o.cellM * stage.wide) / n, cells = n * n;
    const grid = o.makeGrid(n, cellM), h = new Float64Array(cells), rise = new Float64Array(cells), sink = new Uint8Array(cells), bear = new Float64Array(cells), tilt = new Float64Array(cells), was = new Float64Array(cells);
    const placeOf = (i: number) => (i + 0.5 - n / 2) * cellM, last = stage.per === 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i, x = placeOf(i), y = placeOf(j);
      rise[c] = o.rise(x, y); was[c] = o.base(x, y);
      const fine = fbm(seed + 301, x / (cellM * 9), y / (cellM * 9), 0.5, 3);
      h[c] = old ? readSmooth(old, x, y) + fine * cellM * 0.5 * (0.3 + rugged) : was[c] + rise[c] * o.reliefM * 0.8 + fine * o.reliefM * 0.12;
      // Rock is not the same everywhere: some of it stands steeper.
      bear[c] = (0.36 + 0.42 * rugged + 0.35 * fbm(seed + 302, x / 900, y / 900, 0.5, 4)) * (1 + 0.8 * fbm(seed + 306, x / 150, y / 150, 0.5, 5));
      // The beds lean, and are bent and broken, so no crag runs level right round a mountain.
      tilt[c] = 0.32 * x + 0.21 * y + 420 * fbm(seed + 303, x / 1500, y / 1500, 0.5, 4);
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) { sink[c] = 1; if (!old) h[c] = was[c]; }
    }
    if (o.held) hold(o, h, sink, n, cellM);
    const recv = new Int32Array(cells), slot = new Int8Array(cells), area = new Float64Array(cells);
    // Water takes the steepest way down over the filled surface. A little chance in it keeps slopes from lining up with the grid.
    const chance = new Float64Array(cells * 8);
    for (let c = 0; c < cells; c++) for (let k = 0; k < 8; k++) chance[c * 8 + k] = 0.75 + 0.5 * ((hash3(seed + 304, c, k, stage.per) & 1023) / 1024);
    const { nb, nbDist } = grid;
    const cut = 0.05; // how far one round goes: time step times erodibility
    for (let round = 0; round < stage.rounds; round++) {
      for (let c = 0; c < cells; c++) if (!sink[c]) h[c] += push * cut * rise[c];
      const d = flood(grid, h, sink, null, cellM * 0.002);
      const { order, filled } = d;
      for (let c = 0; c < cells; c++) {
        recv[c] = d.recv[c]; slot[c] = d.recvSlot[c]; area[c] = cellM * cellM;
        if (sink[c]) continue;
        const top = filled[c];
        let best = 0;
        for (let k = 0, q = c * 8; k < 8; k++, q++) {
          const t = nb[q], low = filled[t];
          if (low >= top || t === c) continue;
          const fall = ((top - low) / nbDist[q]) * chance[q];
          if (fall > best) { best = fall; recv[c] = t; slot[c] = k; }
        }
      }
      for (let s = d.orderLength - 1; s >= 0; s--) { const c = order[s]; if (!sink[c] && recv[c] !== c) area[recv[c]] += area[c]; }
      for (let s = 0; s < d.orderLength; s++) {
        const c = order[s];
        if (sink[c]) continue;
        const r = recv[c], dist = nbDist[c * 8 + slot[c]], f = (cut * Math.sqrt(area[c])) / dist;
        let next = (h[c] + f * h[r]) / (1 + f);
        // Beds of hard rock stand as crags; the rest lies at the slope its rubble holds.
        const bed = (h[c] + tilt[c]) / 70, b = Math.floor(bed), part = bed - b;
        const strong = strength(b), above = strength(b + 1);
        const hard = smoothstep(0.55, 0.95, strong + (above - strong) * smoothstep(0.7, 1, part));
        const steep = bear[c] * (1 + 1.6 * hard * rugged);
        next = Math.min(next, h[r] + steep * dist);
        h[c] = Math.max(next, h[r] + 0.002 * dist);
      }
      // Soil creeps from the ridges into the hollows, more so on rounded hills.
      soften(grid, h, sink, (0.02 + 0.1 * (1 - rugged)) * Math.min(1, 40 / cellM));
      if (last && round === stage.rounds - 1) {
        // Soil rounds the tops of hills over some tens of metres. Bare crags lose only the grid's own marks.
        const wide = 14 * (1 - rugged), passes = Math.min(60, 3 + Math.round((wide * wide) / (0.4 * cellM * cellM)));
        for (let k = 0; k < passes; k++) soften(grid, h, sink, 0.1);
      }
      if (!old && round % 10 === 9 && round < stage.rounds - 10) {
        // Rise faster or slower until the land stands as high as it should.
        const over = h.map((v, c) => v - was[c]), high = share(over, 0.985) - share(over, 0.015);
        push = Math.min(900, Math.max(12, push * Math.min(1.35, Math.max(0.75, o.reliefM / Math.max(high, 1)))));
      }
    }
    old = { h, n, cellM };
  }
  return old!.h;
}

function cellAt(n: number, cellM: number, x: number, y: number): number {
  const i = Math.min(n - 1, Math.max(0, Math.floor(x / cellM + n / 2))), j = Math.min(n - 1, Math.max(0, Math.floor(y / cellM + n / 2)));
  return j * n + i;
}

/** Marks the cells that rivers and the sea hold, on a map of any stage. The lowest level in a cell counts. */
function hold(o: RangeOptions, h: Float64Array, sink: Uint8Array, n: number, cellM: number): void {
  const low = new Float64Array(n * n).fill(Infinity);
  for (let j = 0; j < o.n; j++) for (let i = 0; i < o.n; i++) {
    const v = o.held![j * o.n + i];
    if (v !== v) continue;
    const c = cellAt(n, cellM, (i + 0.5 - o.n / 2) * o.cellM, (j + 0.5 - o.n / 2) * o.cellM);
    if (v < low[c]) low[c] = v;
  }
  for (let c = 0; c < n * n; c++) if (low[c] < Infinity) { h[c] = low[c]; sink[c] = 1; }
}

function soften(grid: Grid, h: Float64Array, sink: Uint8Array, k: number): void {
  const was = h.slice();
  for (let c = 0; c < grid.cells; c++) {
    if (sink[c]) continue;
    const o = c * 8;
    h[c] += k * ((was[grid.nb[o]] + was[grid.nb[o + 1]] + was[grid.nb[o + 2]] + was[grid.nb[o + 3]]) * 0.25 - was[c]) * 4;
  }
}

/** The height that the given share of cells lies under, found by halving. */
function share(h: Float64Array, part: number): number {
  let lo = Infinity, hi = -Infinity;
  for (let c = 0; c < h.length; c++) { if (h[c] < lo) lo = h[c]; if (h[c] > hi) hi = h[c]; }
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2;
    let under = 0;
    for (let c = 0; c < h.length; c++) if (h[c] <= mid) under++;
    if (under < part * h.length) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Height between the cells of a coarser map, through a smooth curve (Catmull and Rom 1974). */
function readSmooth(m: { h: Float64Array; n: number; cellM: number }, x: number, y: number): number {
  const fx = Math.min(m.n - 1.001, Math.max(0, x / m.cellM + m.n / 2 - 0.5)), fy = Math.min(m.n - 1.001, Math.max(0, y / m.cellM + m.n / 2 - 0.5));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, at = (a: number) => Math.min(m.n - 1, Math.max(0, a));
  const curve = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const row = (q: number) => { const o = at(q) * m.n; return curve(m.h[o + at(i - 1)], m.h[o + i], m.h[o + at(i + 1)], m.h[o + at(i + 2)], u); };
  return curve(row(j - 1), row(j), row(j + 1), row(j + 2), v);
}

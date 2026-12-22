// Glacial valleys. Ice fills a valley wall to wall and wears its whole width,
// so a V cut by a river becomes a broad trough with steep sides. Trunk glaciers
// cut far deeper than their side glaciers, which are left hanging.
//
// Trough shape: a parabola (Svensson 1959, Harbor 1992). Width and depth grow
// with the ice that passes, as fitted for real valleys by Bahr (1997) and
// Jaboyedoff and Derron (2015). Uneven beds under the ice become ribbon lakes.

import { fbm } from './noise.ts';

export interface TroughInput {
  n: number; cellM: number; h: Float64Array;
  /** Drainage of the land before the ice, sinks first. */
  order: Int32Array; count: number; recv: Int32Array; area: Float64Array;
  seed: number;
  /** Lowest the ice may cut, in metres. Fjords go below the sea. */
  floor: number;
}

export function grindTroughs(s: TroughInput): void {
  const { n, cellM, h, area } = s, cells = n * n;
  const before = h.slice(), bed = new Float64Array(cells).fill(NaN);
  // Snow gathers over at least this much ground before ice begins to move.
  const START = 90000;
  for (let i = 0; i < s.count; i++) {
    const c = s.order[i];
    if (area[c] < START) continue;
    const km2 = Math.min(area[c], 4e7) / 1e6, size = Math.sqrt(km2);
    const ci = c % n, cj = (c - ci) / n;
    const deep = Math.min(260, 26 + 62 * size) * (0.75 + 0.5 * fbm(s.seed + 81, (ci * cellM) / 900, (cj * cellM) / 900, 0, 3));
    let to = before[c] - deep;
    if (s.floor === -Infinity) to = Math.max(to, before[c] * 0.15); else to = Math.max(s.floor, to - 220 * Math.min(1, size / 3));
    bed[c] = to;
  }
  for (let i = 0; i < s.count; i++) {
    const c = s.order[i];
    if (bed[c] !== bed[c]) continue;
    const km2 = Math.min(area[c], 4e7) / 1e6, size = Math.sqrt(km2);
    const half = Math.min(850, 90 + 190 * size), reach = half * 1.35, r = Math.ceil(reach / cellM);
    // Stamps overlap, so a wide trough needs only some of its cells.
    const ci = c % n, cj = (c - ci) / n, stride = Math.max(1, Math.floor(half / cellM / 8));
    if ((ci + cj) % stride) continue;
    const wall = Math.min(620, 150 + 130 * size);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const x = ci + di, y = cj + dj;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const u = (Math.sqrt(di * di + dj * dj) * cellM) / half;
      if (u > 1.35) continue;
      const t = y * n + x;
      // Flat till floor, then a side that steepens to a wall.
      const v = Math.max(0, u - 0.16) / 0.84, ground = bed[c] + wall * v * v;
      if (ground < h[t]) h[t] = ground;
    }
  }
  // Frost and rockfall ease the joins between stamps.
  const next = new Float64Array(cells);
  for (let pass = 0; pass < 5; pass++) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const c = y * n + x;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1 || h[c] >= before[c] - 0.5) { next[c] = h[c]; continue; }
      next[c] = 0.4 * h[c] + 0.15 * (h[c - 1] + h[c + 1] + h[c - n] + h[c + n]);
    }
    h.set(next);
  }
}

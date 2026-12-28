// Running water works on slopes too small for the river model to see. Drops of storm water are
// followed one by one: each takes up soil while it speeds up and drops it where it slows, so
// slopes gather into gullies, and fans of washed-out sediment build where they flatten. The
// drops are after Musgrave, Kolb and Mace, "The Synthesis and Rendering of Eroded Fractal
// Terrains" (1989). Soil washes away fastest where rain is enough to run off but too little to
// keep the ground covered, near 300 mm a year (Langbein and Schumm 1958).
//
// The determinism rule of src/core applies here too.

import { hash3 } from './hash.ts';

/** How readily storms cut bare soil in a climate, 0 to 1, from yearly rain in millimetres. */
export function washiness(rainMm: number): number {
  const x = rainMm / 300;
  return (3 * x * x) / (1 + 2 * x * x * x);
}

export interface RillOptions {
  cellM: number;
  /** How hard storms cut, 0 to 1. */
  strength: number;
  seed: number;
  /** Cells that nothing may change. */
  fixed: Uint8Array;
  /** Drops for each cell. */
  drops?: number;
}

/** Cuts gullies into an n by n height field in place. Returns the soil moved, in cubic metres: what was cut and what settled again. */
export function cutRills(h: Float64Array, n: number, o: RillOptions): { cut: number; settled: number } {
  const { cellM, strength, fixed } = o, start = h.slice(), deepest = 0.32 * cellM * strength, highest = 0.14 * cellM * strength;
  const count = Math.floor(n * n * (o.drops ?? 0.9));
  let cut = 0, settled = 0;
  // A share goes to each of the four cells round a point.
  const put = (c: number, amount: number): number => {
    if (fixed[c]) return 0;
    const was = h[c], to = Math.min(start[c] + highest, Math.max(start[c] - deepest, was + amount));
    h[c] = to;
    return to - was;
  };
  for (let d = 0; d < count; d++) {
    let x = 1 + (hash3(o.seed, d, 1, 0) / 4294967296) * (n - 3), y = 1 + (hash3(o.seed, d, 2, 0) / 4294967296) * (n - 3);
    let vx = 0, vy = 0, water = 1, load = 0;
    for (let step = 0; step < 48; step++) {
      const i = Math.floor(x), j = Math.floor(y);
      if (i < 1 || j < 1 || i > n - 3 || j > n - 3) break;
      const u = x - i, v = y - j, c = j * n + i;
      if (fixed[c]) break;
      const a = h[c], b = h[c + 1], e = h[c + n], f = h[c + n + 1];
      const gx = ((b - a) * (1 - v) + (f - e) * v) / cellM, gy = ((e - a) * (1 - u) + (f - b) * u) / cellM;
      // Water keeps some of its heading, so gullies run on instead of zigzagging.
      vx = vx * 0.35 - gx * 0.65; vy = vy * 0.35 - gy * 0.65;
      const run = Math.sqrt(vx * vx + vy * vy);
      if (run < 1e-5) break;
      const sx = vx / run, sy = vy / run, here = a * (1 - u) * (1 - v) + b * u * (1 - v) + e * (1 - u) * v + f * u * v;
      x += sx; y += sy;
      const i2 = Math.floor(x), j2 = Math.floor(y);
      if (i2 < 1 || j2 < 1 || i2 > n - 3 || j2 > n - 3) break;
      const u2 = x - i2, v2 = y - j2, c2 = j2 * n + i2;
      const drop = here - (h[c2] * (1 - u2) * (1 - v2) + h[c2 + 1] * u2 * (1 - v2) + h[c2 + n] * (1 - u2) * v2 + h[c2 + n + 1] * u2 * v2);
      const slope = Math.max(0, drop / cellM);
      const can = slope * Math.sqrt(slope) * water * strength * 0.55 * cellM;
      let change = 0;
      if (drop < 0) change = Math.min(load, -drop * 0.5); // Fills the hollow it ran into.
      else if (load > can) change = (load - can) * 0.22;
      else change = -Math.min((can - load) * 0.16, drop * 0.45);
      const moved = put(c, change * (1 - u) * (1 - v)) + put(c + 1, change * u * (1 - v)) + put(c + n, change * (1 - u) * v) + put(c + n + 1, change * u * v);
      load -= moved;
      if (moved < 0) cut -= moved; else settled += moved;
      water *= 0.965;
    }
  }
  const area = cellM * cellM;
  return { cut: cut * area, settled: settled * area };
}

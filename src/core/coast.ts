// The shape of a coast: a sea floor that falls away from the shore, beaches in the bays, and
// headlands that the waves have cut back into cliffs with a shelf of rock at their foot.
//
// The floor follows the profile that waves settle sand into, steep at the edge and flatter
// farther out (Bruun 1954; Dean 1977). Their depth grows with distance to the power 2/3. The
// square root used here stays within a tenth of that over the first few hundred metres.
//
// The determinism rule of src/core applies here.

import { fbm, smoothstep } from './noise.ts';

export interface CoastOptions {
  n: number;
  cellM: number;
  seed: number;
  /** 1 where the sea reaches. */
  coastal: Uint8Array;
  /** Reefs, seagrass and kelp keep the floor they grew on. */
  keepFloor: boolean;
  /** Height of the plain floor in deep water, where a reef ends in a wall that drops to it. Left out, there is no wall. */
  wallTo?: ArrayLike<number>;
  /** 0 on a delta or a marsh, where the shore is mud, up to 1 where hills meet the sea. */
  bold: number;
}

/** Distance from one coral ridge to the next, in metres. */
const SPUR_M = 34;

/** Works on heights in place. Gives the distance to the shore in metres: above zero on land, below zero at sea. */
export function shapeCoast(h: Float64Array, o: CoastOptions): Float64Array | null {
  const { n, cellM, seed, coastal } = o, cells = n * n, sea = (c: number) => coastal[c] === 1 && h[c] <= 0;
  let any = 0;
  for (let c = 0; c < cells; c++) if (sea(c)) any++;
  if (any < 20 || any === cells) return null;
  const land = spread(n, cellM, sea), water = spread(n, cellM, (c) => !sea(c));
  const far = new Float64Array(cells);
  for (let c = 0; c < cells; c++) far[c] = sea(c) ? -(water[c] - cellM * 0.5) : land[c] - cellM * 0.5;
  // The line where they meet is only known to a cell. Rounding it takes the steps out of the shore.
  for (let pass = 0; pass < 3; pass++) blur(far, n);
  const [alongX, alongY] = o.wallTo ? shoreWay(far, n) : [1, 0];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, d = far[c], x = i * cellM, y = j * cellM;
    if (!coastal[c] && d <= 0) continue;
    // Bays gather sand. Headlands lose it.
    const head = o.bold * smoothstep(-0.04, 0.22, fbm(seed + 401, x / 520, y / 520, 0.5, 3));
    if (d <= 0) {
      const out = -d, sand = 0.3 * Math.sqrt(out) + 0.006 * out, rock = 1.2 + 0.03 * out + 0.9 * fbm(seed + 402, x / 26, y / 26, 0.5, 4);
      // Bars: a low ridge or two of sand where the breakers drop what they carry.
      const bar = 0.7 * smoothstep(30, 60, out) * smoothstep(130, 80, out) * (0.6 + fbm(seed + 403, x / 190, y / 190, 0.5, 2));
      const floor = -Math.max(0.03, (sand - bar) * (1 - head) + rock * head * smoothstep(0, 6, out));
      h[c] = o.keepFloor ? Math.max(Math.min(h[c], -0.05), floor * 1.5) * smoothstep(0, 60, out) + floor * (1 - smoothstep(0, 60, out)) : Math.min(floor, h[c] * smoothstep(80, 700, out));
      if (o.wallTo) {
        // The reef stops at a ragged edge and falls in a steep slope to the floor below. Just inside the edge it stands highest,
        // where the swell brings the most food. Down the slope run ridges of coral with sand channels between them, square to the
        // waves (Shinn 1963).
        const lip = 340 + 260 * fbm(seed + 408, x / 420, y / 420, 0.5, 3) + 60 * fbm(seed + 409, x / 45, y / 45, 0.5, 3), foot = Math.min(-20, o.wallTo[c] * 1.5 - 12) + 5 * fbm(seed + 410, x / 90, y / 90, 0.5, 4);
        const crest = smoothstep(lip - 95, lip - 25, out) * (1 - smoothstep(lip - 10, lip + 30, out));
        const along = (x * alongX + y * alongY + 26 * fbm(seed + 411, x / 120, y / 120, 0.5, 3)) / SPUR_M, part = Math.abs(along - Math.floor(along) - 0.5) * 2;
        const spur = smoothstep(0.28, 0.62, part) * (0.75 + 0.5 * fbm(seed + 412, x / 30, y / 30, 0.5, 2));
        const slope = smoothstep(lip - 60, lip + 5, out) * (1 - smoothstep(lip + 70, lip + 130, out));
        const drop = smoothstep(lip, lip + 85, out);
        h[c] = (h[c] * (1 - crest * 0.45) - 0.4 * crest) * (1 - drop) + foot * drop + slope * (spur * 4.6 - 2.6);
        h[c] = Math.min(h[c], -1.1);
      }
    } else {
      const wide = (22 + 34 * (0.5 + fbm(seed + 404, x / 330, y / 330, 0.5, 2))) * (1 - 0.85 * head);
      // A beach climbs to a low berm, runs flat behind it and ends in the first dune or slope.
      const beach = Math.min(1.7, 0.075 * d) + 0.012 * Math.max(0, d - 22) + 1.6 * smoothstep(wide * 0.8, wide * 1.3, d) * (0.5 + 0.8 * fbm(seed + 405, x / 24, y / 24, 0.5, 3));
      const crag = 5 + 24 * head * (0.45 + 0.8 * fbm(seed + 406, x / 160, y / 160, 0.5, 4));
      const cliff = 0.4 * smoothstep(0, 5, d) + Math.max(0, crag) * smoothstep(4, 4 + Math.max(7, cellM * 1.6), d + 5 * fbm(seed + 407, x / 18, y / 18, 0.5, 3));
      const low = Math.max(0.04, h[c]), inland = smoothstep(wide * 0.7, wide * 2.6, d);
      const soft = beach * (1 - inland) + Math.max(low, Math.min(beach, low + 1.5)) * inland;
      const hold = smoothstep(120, 420, d);
      h[c] = Math.max(0.04, soft * (1 - head) + (Math.max(low, cliff) * (1 - hold) + low * hold) * head);
    }
  }
  return far;
}

/** The way the shore runs as a whole, as a unit vector: square to the mean direction out to sea. */
function shoreWay(far: Float64Array, n: number): [number, number] {
  let gx = 0, gy = 0;
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const c = j * n + i;
    if (far[c] < 0) { gx += far[c + 1] - far[c - 1]; gy += far[c + n] - far[c - n]; }
  }
  const long = Math.sqrt(gx * gx + gy * gy);
  return long > 0 ? [-gy / long, gx / long] : [1, 0];
}

/** Distance in metres from every cell to the nearest one that is wanted (Felzenszwalb and Huttenlocher 2012). */
export function spread(n: number, cellM: number, wanted: (c: number) => boolean): Float64Array {
  const big = 1e12, d = new Float64Array(n * n), f = new Float64Array(n), at = new Int32Array(n), edge = new Float64Array(n + 1);
  for (let c = 0; c < n * n; c++) d[c] = wanted(c) ? 0 : big;
  const line = (start: number, step: number) => {
    for (let q = 0; q < n; q++) f[q] = d[start + q * step];
    let k = 0;
    at[0] = 0; edge[0] = -big; edge[1] = big;
    for (let q = 1; q < n; q++) {
      const meet = (p: number) => (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
      let s = meet(at[k]);
      while (k > 0 && s <= edge[k]) { k--; s = meet(at[k]); }
      if (s <= edge[k]) { at[k] = q; edge[k + 1] = big; continue; }
      k++; at[k] = q; edge[k] = s; edge[k + 1] = big;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (edge[k + 1] < q) k++; d[start + q * step] = (q - at[k]) * (q - at[k]) + f[at[k]]; }
  };
  for (let i = 0; i < n; i++) line(i, n);
  for (let j = 0; j < n; j++) line(j * n, 1);
  for (let c = 0; c < n * n; c++) d[c] = Math.sqrt(d[c]) * cellM;
  return d;
}

function blur(v: Float64Array, n: number): void {
  const was = v.slice(), at = (i: number) => Math.min(n - 1, Math.max(0, i));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) sum += was[at(j + b) * n + at(i + a)] * (a ? 1 : 2) * (b ? 1 : 2);
    v[j * n + i] = sum / 16;
  }
}

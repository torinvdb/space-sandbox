// Dunes grown by the wind, a slab of sand at a time.
//
// The method of Werner, "Eolian dunes: Computer simulations and attractor
// interpretation" (1995). Slabs are picked up at random, carried downwind, and
// come to rest more readily on sand than on bare ground. None lift from the
// calm air behind a dune, and piles steeper than loose sand can stand slump.
// Little sand gives crescent dunes on bare ground, plenty gives long ridges,
// and wind from two sides gives ridges along the mean wind or stars.

import { hash3 } from './hash.ts';
import { fbm } from './noise.ts';

export interface DuneOptions {
  /** Cells along one side, a power of two. */
  n: number;
  /** Mean depth of sand in slabs. */
  sand: number;
  /** Winds in turn: cells moved each hop, and how many rounds each blows before the next. */
  winds: { x: number; y: number; rounds: number }[];
  /** Moves tried for each cell in all. */
  rounds: number;
  seed: number;
}

/** Sand height in slabs, on a square that wraps round. One slab is a third of a cell high. */
export function growDunes(o: DuneOptions): Int16Array {
  const { n, seed } = o, cells = n * n, mask = n - 1;
  const h = new Int16Array(cells);
  let shift = 0;
  while (1 << shift < n) shift++;
  // Start from loose heaps, so dunes form in fewer rounds than from a level sheet.
  const f = 6;
  let sum = 0;
  const lay = new Float64Array(cells);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    // Noise that wraps: blend the far edge into the near one.
    const a = i / n, b = j / n, at = (x: number, y: number) => fbm(seed + 5, x * f, y * f, 0.5, 3);
    const v = (at(a, b) * (1 - a) + at(a - 1, b) * a) * (1 - b) + (at(a, b - 1) * (1 - a) + at(a - 1, b - 1) * a) * b;
    const u = Math.max(0, v + 0.05);
    lay[(j << shift) + i] = u; sum += u;
  }
  const scale = (o.sand * cells) / sum;
  for (let c = 0; c < cells; c++) h[c] = Math.floor(lay[c] * scale + (hash3(seed, c, 1, 0) >>> 22) / 1024);

  // Loose sand stands no steeper than about 34 degrees: two slabs of a third over one cell.
  const REST = 2;
  let state = (seed ^ 0x9e3779b9) >>> 0 || 1;
  const random = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return state >>> 0; };
  const side = (c: number, k: number) => {
    const i = c & mask, j = c >> shift;
    return k === 0 ? (j << shift) + ((i + 1) & mask) : k === 1 ? (j << shift) + ((i - 1) & mask) : k === 2 ? (((j + 1) & mask) << shift) + i : (((j - 1) & mask) << shift) + i;
  };
  /** Moves slabs until the pile at c stands: sign 1 sends them down from c, -1 draws them in. */
  const slump = (at: number, sign: number) => {
    let c = at;
    for (let guard = 0; guard < 200; guard++) {
      const start = random() & 3;
      let to = -1, drop = REST;
      for (let q = 0; q < 4; q++) { const t = side(c, (start + q) & 3), gap = (h[c] - h[t]) * sign; if (gap > drop) { drop = gap; to = t; } }
      if (to < 0) return;
      h[c] -= sign; h[to] += sign; c = to;
    }
  };
  // Calm air lies where something upwind stands above a line falling at 15 degrees.
  const FAR = 40;
  const look = o.winds.map((w) => {
    const len = Math.sqrt(w.x * w.x + w.y * w.y), di = new Int32Array(FAR + 1), dj = new Int32Array(FAR + 1);
    for (let s = 1; s <= FAR; s++) { di[s] = Math.round((-w.x / len) * s); dj[s] = Math.round((-w.y / len) * s); }
    return { di, dj };
  });
  let top = 0;
  let at = 0, blown = 0;
  for (let round = 0; round < o.rounds; round++) {
    if (blown >= o.winds[at].rounds) { at = (at + 1) % o.winds.length; blown = 0; }
    blown++;
    const w = o.winds[at], { di, dj } = look[at];
    if (round % 4 === 0) { top = 0; for (let c = 0; c < cells; c++) if (h[c] > top) top = h[c]; top += 3; }
    const wx = Math.floor(w.x), wy = Math.floor(w.y), fx = Math.floor((w.x - wx) * 1024), fy = Math.floor((w.y - wy) * 1024);
    const sheltered = (c: number) => {
      const i = c & mask, j = c >> shift, here = h[c], end = Math.min(FAR, Math.floor((top - here) / 0.8));
      for (let s = 1; s <= end; s++) if (h[(((j + dj[s]) & mask) << shift) + ((i + di[s]) & mask)] - here >= s * 0.8 + 0.5) return true;
      return false;
    };
    for (let k = 0; k < cells; k++) {
      let c = random() & (cells - 1);
      if (h[c] <= 0 || sheltered(c)) continue;
      h[c]--; slump(c, -1);
      for (let hop = 0; hop < 60; hop++) {
        // Hops that are not whole cells land on either side in proportion.
        const r = random();
        c = ((((c >> shift) + wy + ((r & 1023) < fy ? 1 : 0)) & mask) << shift) + (((c & mask) + wx + (((r >>> 10) & 1023) < fx ? 1 : 0)) & mask);
        // Sand sticks to sand and bounces off hard ground.
        if (r >>> 22 < (h[c] > 0 ? 614 : 410) || sheltered(c)) break;
      }
      h[c]++; slump(c, 1);
    }
  }
  return h;
}

/** Cells along one side of a dune field, and metres to a cell. The field repeats past its edge. */
export const DUNE_SIDE = 256;
export const DUNE_CELL_M = 12;

const kept = new Map<string, Float64Array>();

/** A field of dunes in metres for a wind blowing toward (x east, y north). The seed picks how much sand there is and how steady the wind. */
export function duneField(seed: number, wind: [number, number]): Float64Array {
  const key = `${seed} ${wind}`;
  const hit = kept.get(key);
  if (hit) return hit;
  const pick = hash3(seed, 1, 0, 0) % 4, [x, y] = wind;
  const turn = (a: number, b: number) => ({ x: (x * a - y * b) * 4, y: (x * b + y * a) * 4 });
  const plan = [
    { sand: 3.2, winds: [{ ...turn(1, 0), rounds: 1 }] }, // crescents on bare ground
    { sand: 9, winds: [{ ...turn(1, 0), rounds: 1 }] }, // ridges across the wind
    { sand: 6, winds: [{ ...turn(0.64, 0.77), rounds: 2 }, { ...turn(0.64, -0.77), rounds: 2 }] }, // two winds
    { sand: 8, winds: [{ ...turn(1, 0), rounds: 5 }, { ...turn(-0.5, 0.87), rounds: 5 }, { ...turn(-0.5, -0.87), rounds: 5 }] }, // stars
  ][pick];
  const slabs = growDunes({ n: DUNE_SIDE, rounds: 220, seed, ...plan });
  // Smooth away single slabs.
  const n = DUNE_SIDE, m = n - 1;
  let a = Float64Array.from(slabs, (v) => (v * DUNE_CELL_M) / 3), b = new Float64Array(a.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      b[c] = 0.5 * a[c] + 0.125 * (a[j * n + ((i + 1) & m)] + a[j * n + ((i - 1) & m)] + a[((j + 1) & m) * n + i] + a[((j - 1) & m) * n + i]);
    }
    [a, b] = [b, a];
  }
  kept.set(key, a);
  return a;
}

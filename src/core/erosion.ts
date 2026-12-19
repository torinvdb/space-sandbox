// Rivers and erosion on the whole globe.
//
// 1. Priority flood (Barnes, Lehman, Mulla 2014) gives every land cell a
//    downhill path to the sea, even through hollows.
// 2. Drainage area is summed down those paths.
// 3. The stream power law, solved implicitly (Braun and Willett 2013), lowers
//    each cell toward its downstream neighbour, faster where more water flows.
// Repeating this while the land rises carves branching valleys and leaves
// ridges between them.

import type { Grid } from './grid.ts';

export interface Drainage {
  /** Downstream neighbour of each cell. A cell that is its own receiver is a sink. */
  recv: Int32Array;
  /** Which of the eight neighbour slots the receiver is. */
  recvSlot: Int8Array;
  /** Cells in the order water leaves them: sinks first, headwaters last. */
  order: Int32Array;
  orderLength: number;
  /** Water surface after hollows are filled. */
  filled: Float64Array;
}

class Heap {
  keys: Float64Array; ids: Int32Array; size = 0;
  constructor(capacity: number) { this.keys = new Float64Array(capacity); this.ids = new Int32Array(capacity); }
  private less(a: number, b: number): boolean {
    return this.keys[a] < this.keys[b] || (this.keys[a] === this.keys[b] && this.ids[a] < this.ids[b]);
  }
  private swap(a: number, b: number): void {
    const k = this.keys[a]; this.keys[a] = this.keys[b]; this.keys[b] = k;
    const i = this.ids[a]; this.ids[a] = this.ids[b]; this.ids[b] = i;
  }
  push(key: number, id: number): void {
    let at = this.size++;
    this.keys[at] = key; this.ids[at] = id;
    while (at > 0) { const up = (at - 1) >> 1; if (!this.less(at, up)) break; this.swap(at, up); at = up; }
  }
  pop(): number {
    const id = this.ids[0];
    this.size--;
    if (this.size > 0) {
      this.keys[0] = this.keys[this.size]; this.ids[0] = this.ids[this.size];
      let at = 0;
      for (;;) {
        const l = at * 2 + 1, r = l + 1; let m = at;
        if (l < this.size && this.less(l, m)) m = l;
        if (r < this.size && this.less(r, m)) m = r;
        if (m === at) break;
        this.swap(at, m); at = m;
      }
    }
    return id;
  }
}

/** sink[c] is 1 for cells that swallow water: the sea, or the lowest basins of a dry world. */
export function flood(grid: Grid, h: Float64Array, sink: Uint8Array, sinkLevel: number | null, rise = 0.01): Drainage {
  const { cells, nb } = grid;
  const recv = new Int32Array(cells), recvSlot = new Int8Array(cells).fill(-1);
  const order = new Int32Array(cells), filled = new Float64Array(cells);
  const closed = new Uint8Array(cells);
  const heap = new Heap(cells);
  for (let c = 0; c < cells; c++) {
    recv[c] = c;
    if (!sink[c]) continue;
    closed[c] = 1;
    filled[c] = sinkLevel === null ? h[c] : sinkLevel;
    let edge = false;
    for (let k = 0; k < 8; k++) if (!sink[nb[c * 8 + k]]) { edge = true; break; }
    if (edge) heap.push(filled[c], c);
  }
  let count = 0;
  while (heap.size > 0) {
    const c = heap.pop();
    order[count++] = c;
    for (let k = 0; k < 8; k++) {
      const t = nb[c * 8 + k];
      if (closed[t]) continue;
      closed[t] = 1;
      recv[t] = c;
      for (let s = 0; s < 8; s++) if (nb[t * 8 + s] === c) { recvSlot[t] = s; break; }
      const level = filled[c] + rise;
      filled[t] = h[t] > level ? h[t] : level;
      heap.push(filled[t], t);
    }
  }
  return { recv, recvSlot, order, orderLength: count, filled };
}

/** Area drained through each cell, in square metres. */
export function drainageArea(grid: Grid, d: Drainage, sink: Uint8Array, radiusM: number): Float64Array {
  const area = new Float64Array(grid.cells);
  const r2 = radiusM * radiusM;
  for (let c = 0; c < grid.cells; c++) area[c] = grid.area[c] * r2;
  for (let i = d.orderLength - 1; i >= 0; i--) {
    const c = d.order[i];
    if (!sink[c] && d.recv[c] !== c) area[d.recv[c]] += area[c];
  }
  return area;
}

export interface ErosionOptions {
  radiusM: number;
  /** Erodibility. Larger wears land down faster. */
  k: number;
  /** Years per step. */
  dt: number;
  steps: number;
  /** Extra steps with the uplift nearly off, to wear an old world down. */
  restSteps: number;
  sinkLevel: number | null;
}

export function erode(grid: Grid, h: Float64Array, uplift: Float64Array, sink: Uint8Array, o: ErosionOptions): void {
  const { cells, nb, nbDist } = grid;
  const scratch = new Float64Array(cells);
  const total = o.steps + o.restSteps;
  for (let step = 0; step < total; step++) {
    const rising = step < o.steps ? 1 : 0.08;
    const d = flood(grid, h, sink, o.sinkLevel);
    const area = drainageArea(grid, d, sink, o.radiusM);
    for (let i = 0; i < d.orderLength; i++) {
      const c = d.order[i];
      if (sink[c]) continue;
      const r = d.recv[c];
      const below = sink[r] ? (o.sinkLevel === null ? h[r] : o.sinkLevel) : h[r];
      const dist = nbDist[c * 8 + d.recvSlot[c]] * o.radiusM;
      const f = (o.k * o.dt * Math.sqrt(area[c])) / dist;
      let next = (h[c] + o.dt * uplift[c] * rising + f * below) / (1 + f);
      // A hollow fills with sediment, quickly on a wet world and slowly on a dry one.
      if (next < below + 0.5) next = Math.min(below + 0.5, h[c] + (below + 0.5 - h[c]) * Math.min(1, o.k * 4e5));
      h[c] = next;
    }
    // Hillslopes creep: each land cell moves a little toward the mean of its neighbours.
    for (let c = 0; c < cells; c++) {
      if (sink[c]) { scratch[c] = h[c]; continue; }
      let sum = 0;
      for (let k2 = 0; k2 < 4; k2++) { const t = nb[c * 8 + k2]; sum += sink[t] && o.sinkLevel !== null ? o.sinkLevel : h[t]; }
      scratch[c] = h[c] + 0.1 * (sum * 0.25 - h[c]);
    }
    for (let c = 0; c < cells; c++) if (!sink[c]) h[c] = scratch[c];
  }
}

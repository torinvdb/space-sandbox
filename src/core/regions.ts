// Regions: every connected land mass gets a number, largest first.

import type { Grid } from './grid.ts';

export function labelLand(grid: Grid, land: Uint8Array): Uint16Array {
  const { cells, nb, area } = grid;
  const label = new Int32Array(cells).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < cells; start++) {
    if (!land[start] || label[start] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    label[start] = id; stack.push(start);
    while (stack.length) {
      const c = stack.pop() as number;
      size += area[c];
      for (let k = 0; k < 4; k++) {
        const t = nb[c * 8 + k];
        if (land[t] && label[t] < 0) { label[t] = id; stack.push(t); }
      }
    }
    sizes.push(size);
  }
  // Rank by area, ties by first cell found, so numbering is the same everywhere.
  const rank = sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a] || a - b);
  const number = new Int32Array(sizes.length);
  rank.forEach((id, place) => { number[id] = Math.min(65535, place + 1); });
  const out = new Uint16Array(cells);
  for (let c = 0; c < cells; c++) if (label[c] >= 0) out[c] = number[label[c]];
  return out;
}

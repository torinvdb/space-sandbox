// Per-cell lookups for a cube-sphere grid: directions, neighbours and areas.
// Neighbours cross cube edges, so the globe has no seams for flow or wind.

import { FACES, cellOfDirection, faceDirection } from './cubesphere.ts';

export interface Grid {
  n: number;
  cells: number;
  /** Unit direction of each cell centre, three numbers per cell. */
  dir: Float64Array;
  /** Eight neighbours per cell: four across edges, then four across corners. */
  nb: Int32Array;
  /** Distance to each neighbour on the unit sphere. */
  nbDist: Float64Array;
  /** Area of each cell on the unit sphere. */
  area: Float64Array;
}

const OFFSETS = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1];
const cache = new Map<number, Grid>();

export function makeGrid(n: number): Grid {
  const hit = cache.get(n);
  if (hit) return hit;
  const cells = FACES * n * n;
  const dir = new Float64Array(cells * 3);
  const nb = new Int32Array(cells * 8);
  const nbDist = new Float64Array(cells * 8);
  const area = new Float64Array(cells);
  const d = new Float64Array(3);
  const cellSide = 2 / n;
  for (let face = 0; face < FACES; face++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = face * n * n + j * n + i;
    const u = ((i + 0.5) / n) * 2 - 1, v = ((j + 0.5) / n) * 2 - 1;
    faceDirection(face, u, v, d);
    dir[c * 3] = d[0]; dir[c * 3 + 1] = d[1]; dir[c * 3 + 2] = d[2];
    const r2 = 1 + u * u + v * v;
    area[c] = (cellSide * cellSide) / (r2 * Math.sqrt(r2));
  }
  for (let face = 0; face < FACES; face++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = face * n * n + j * n + i;
    for (let k = 0; k < 8; k++) {
      const ni = i + OFFSETS[k * 2], nj = j + OFFSETS[k * 2 + 1];
      let t: number;
      if (ni >= 0 && ni < n && nj >= 0 && nj < n) t = face * n * n + nj * n + ni;
      else {
        faceDirection(face, ((ni + 0.5) / n) * 2 - 1, ((nj + 0.5) / n) * 2 - 1, d);
        t = cellOfDirection(n, d[0], d[1], d[2]);
      }
      nb[c * 8 + k] = t;
      const dx = dir[t * 3] - dir[c * 3], dy = dir[t * 3 + 1] - dir[c * 3 + 1], dz = dir[t * 3 + 2] - dir[c * 3 + 2];
      nbDist[c * 8 + k] = Math.sqrt(dx * dx + dy * dy + dz * dz) || cellSide * 0.5;
    }
  }
  const grid = { n, cells, dir, nb, nbDist, area };
  cache.set(n, grid);
  return grid;
}

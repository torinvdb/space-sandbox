// Glaciers that stand in a valley today. Snow gathers above the height where a
// year's snowfall just melts, flows down the drainage as ice, and melts away below.
//
// Snow line: summer warmth against yearly snowfall, as measured on 70 glaciers by
// Ohmura, Kasser and Funk (1992). Thickness: ice as a perfectly plastic body that
// yields at 100 kPa (Nye 1952), with a valley's walls carrying part of the load
// (Paterson's shape factor of about 0.7). The surface is level from wall to wall.

const YIELD_PA = 100000, DENSITY = 917, GRAVITY = 9.81, SHAPE = 0.7;
/** Thickness times surface slope of ice that is just on the move, in metres on Earth. */
export const plasticMetres = (gravity = GRAVITY): number => YIELD_PA / (SHAPE * DENSITY * gravity);

/** Warmest mean summer, in °C, that still leaves a year's snowfall of mm unmelted. */
export function snowLineSummer(mm: number): number {
  // P = 645 + 296 T + 9 T², turned round for T.
  const inside = 296 * 296 - 4 * 9 * (645 - Math.max(0, mm));
  return (-296 + Math.sqrt(Math.max(0, inside))) / 18;
}

export interface IceInput {
  n: number; cellM: number; h: Float64Array;
  /** Drainage of the bare valley, sinks first, and the ground each cell drains in square metres. */
  order: Int32Array; count: number; recv: Int32Array; area: Float64Array;
  /** Mean summer temperature at height 0, °C, and snowfall in mm a year. */
  summerC: number; snowMm: number;
  /** Thickest ice a valley floor may carry, in metres. Coarse squares hide the slopes that keep real ice thin. */
  mostM?: number;
}

/** Thickness of ice in metres on every cell. */
export function growIce(s: IceInput): Float64Array {
  const { n, cellM, h, order, recv, area } = s, cells = n * n, ice = new Float64Array(cells);
  const line = (s.summerC - snowLineSummer(s.snowMm)) / 0.0065;
  const START = Math.max(250000, 6 * cellM * cellM), most = s.mostM ?? Infinity; // ground, in square metres, that feeds a valley floor
  // Net snow or melt, 7 mm of water a year for each metre above or below the line.
  const flux = new Float64Array(cells);
  for (let i = s.count - 1; i >= 0; i--) {
    const c = order[i];
    flux[c] += Math.min(s.snowMm / 1000, 0.007 * (h[c] - line)) * cellM * cellM;
    // A valley side that melts takes from the glacier below it. A valley floor cannot run short.
    if (area[c] >= START) flux[c] = Math.max(0, flux[c]);
    if (recv[c] >= 0 && recv[c] !== c) flux[recv[c]] += flux[c];
  }
  // Up each valley from the snout. A cell off the valley floor takes the surface of the floor it drains to.
  const K = plasticMetres(), top = new Float64Array(cells).fill(NaN);
  for (let i = 0; i < s.count; i++) {
    const c = order[i], r = recv[c], out = r < 0 || r === c;
    if (area[c] >= START) {
      if (flux[c] <= 0) continue;
      const step = out ? cellM : cellM * (Math.abs(c - r) === 1 || Math.abs(c - r) === n ? 1 : 1.4142);
      // At the patch edge the glacier runs on, as thick as a gentle valley allows.
      const below = out ? h[c] + 140 : top[r] === top[r] ? top[r] : h[c] + 4;
      top[c] = Math.min(h[c] + most, Math.max(h[c] + 3, below + (step * K) / Math.max(18, below - h[out ? c : r])));
    } else if (!out && top[r] === top[r]) top[c] = top[r];
  }
  for (let c = 0; c < cells; c++) if (top[c] === top[c]) ice[c] = Math.max(0, top[c] - h[c]);
  // Ice sags to a smooth surface.
  const next = new Float64Array(cells);
  for (let pass = 0; pass < 160; pass++) {
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const c = y * n + x;
      if (ice[c] <= 0) { next[c] = 0; continue; }
      let sum = 0, count = 0;
      for (const t of [c - 1, c + 1, c - n, c + n]) if (ice[t] > 0) { sum += h[t] + ice[t]; count++; }
      next[c] = count ? Math.max(0, 0.2 * (h[c] + ice[c]) + (0.8 * sum) / count - h[c]) : 0;
    }
    for (let k = 0; k < n; k++) { next[k] = next[k + n]; next[cells - 1 - k] = next[cells - 1 - k - n]; }
    for (let k = 0; k < n; k++) { next[k * n] = next[k * n + 1]; next[k * n + n - 1] = next[k * n + n - 2]; }
    ice.set(next);
  }
  for (let c = 0; c < cells; c++) if (ice[c] < 2) ice[c] = 0;
  return ice;
}

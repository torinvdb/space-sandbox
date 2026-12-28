// A river that bends the way real ones do. Banks wear on the outside of each
// bend, a little downstream of where the channel curves most, so bends grow,
// drift downstream and are cut off at the neck, leaving oxbow lakes.
//
// After Howard and Knutson, "Sufficient Conditions for River Meandering: A
// Simulation Approach" (1984), with the lag of Ikeda, Parker and Sawai (1981).
// Only + - * / and sqrt, as src/core requires.

import { fbm } from './noise.ts';

export interface Course { x: number[]; y: number[]; oxbows: { x: number[]; y: number[] }[] }

export function meander(x0: number[], y0: number[], width: number, steps: number, keepIn: (x: number, y: number) => boolean, seed: number, winding = 2): Course {
  const gap = width * 0.6;
  let [x, y] = respace(x0, y0, gap);
  const oxbows: Course['oxbows'] = [];
  const end = x0.length - 1, straight = Math.sqrt((x0[end] - x0[0]) * (x0[end] - x0[0]) + (y0[end] - y0[0]) * (y0[end] - y0[0]));
  for (let step = 0; step < steps; step++) {
    const n = x.length;
    // Stop once it winds as much as mature rivers do and has cut off a few loops.
    if (n * gap > straight * winding && oxbows.length > 5) break;
    const bend = new Float64Array(n), nx = new Float64Array(n), ny = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {
      const ax = x[i] - x[i - 1], ay = y[i] - y[i - 1], bx = x[i + 1] - x[i], by = y[i + 1] - y[i];
      const la = Math.sqrt(ax * ax + ay * ay) || 1, lb = Math.sqrt(bx * bx + by * by) || 1;
      // Width over radius of the bend.
      bend[i] = (((ax * by - ay * bx) / (la * lb)) / ((la + lb) * 0.5)) * width;
      const tx = ax / la + bx / lb, ty = ay / la + by / lb, l = Math.sqrt(tx * tx + ty * ty) || 1;
      nx[i] = ty / l; ny[i] = -tx / l;
    }
    // The pull at a point is its own curve taken off, plus what the curves upstream add, fading over a few widths.
    const keep = 1 / (1 + gap / (width * 3.2));
    let carried = 0, weight = 0;
    const mx = x.slice(), my = y.slice();
    for (let i = 1; i < n - 1; i++) {
      carried = carried * keep + bend[i]; weight = weight * keep + 1;
      const push = -bend[i] + 2.5 * (carried / weight);
      // Very tight bends stall.
      const hold = 1 / (1 + 6 * bend[i] * bend[i]);
      const ends = Math.min(1, (Math.min(i, n - 1 - i) * gap) / (width * 6));
      const go = Math.max(-0.3, Math.min(0.3, push)) * hold * width * ends * 0.16
        // Banks are not alike: softer ground gives way here and there and starts new bends.
        + ends * width * 0.03 * fbm(seed, x[i] / (width * 5), y[i] / (width * 5), step * 0.004, 2);
      const px = x[i] + nx[i] * go, py = y[i] + ny[i] * go;
      if (keepIn(px, py)) { mx[i] = px; my[i] = py; }
    }
    // Ease out kinks smaller than the channel.
    for (let i = 1; i < n - 1; i++) { x[i] = mx[i] * 0.98 + (mx[i - 1] + mx[i + 1]) * 0.01; y[i] = my[i] * 0.98 + (my[i - 1] + my[i + 1]) * 0.01; }
    // Neck cutoff: where the river comes back to itself it takes the short way.
    const skip = 7, near = width * 1.25;
    for (let i = 0; i < x.length - skip; i++) {
      for (let j = x.length - 1; j > i + skip; j--) {
        const dx = x[j] - x[i], dy = y[j] - y[i];
        if (dx * dx + dy * dy > near * near) continue;
        const from = i + 2, to = j - 2;
        if (to - from > 5) oxbows.push({ x: x.slice(from, to), y: y.slice(from, to) });
        x.splice(i + 1, j - i - 1); y.splice(i + 1, j - i - 1);
        break;
      }
    }
    [x, y] = respace(x, y, gap);
  }
  // Old loops silt up. Only the latest still hold water.
  return { x, y, oxbows: oxbows.slice(-9) };
}

/** The same line with points an even distance apart. */
export function respace(x: number[], y: number[], gap: number): [number[], number[]] {
  const ox = [x[0]], oy = [y[0]];
  let left = gap;
  for (let i = 1; i < x.length; i++) {
    let ax = x[i - 1], ay = y[i - 1];
    let l = Math.sqrt((x[i] - ax) * (x[i] - ax) + (y[i] - ay) * (y[i] - ay));
    while (l >= left) {
      const f = left / l;
      ax += (x[i] - ax) * f; ay += (y[i] - ay) * f; l -= left; left = gap;
      ox.push(ax); oy.push(ay);
    }
    left -= l;
  }
  const last = x.length - 1, k = ox.length - 1;
  if (k > 0 && left > gap * 0.5) { ox[k] = x[last]; oy[k] = y[last]; } else { ox.push(x[last]); oy.push(y[last]); }
  return [ox, oy];
}

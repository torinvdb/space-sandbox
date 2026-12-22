import { describe, expect, it } from 'vitest';
import { growIce, plasticMetres, snowLineSummer } from '../src/core/ice.ts';

/** A valley that falls evenly toward low x, with sides that rise from its middle row, and the drainage down it. */
function valley(n: number, cellM: number, fall: number, foot: number, wide = 900) {
  const h = new Float64Array(n * n), recv = new Int32Array(n * n), area = new Float64Array(n * n), mid = n >> 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = y * n + x, off = Math.abs(y - mid) * cellM;
    h[c] = foot + x * cellM * fall + (off * off) / wide;
    recv[c] = y === mid ? (x ? c - 1 : c) : y < mid ? c + n : c - n;
  }
  const order = Int32Array.from({ length: n * n }, (_, i) => i).sort((a, b) => (h[a] - h[b]) || a - b);
  for (let i = n * n - 1; i >= 0; i--) { const c = order[i]; area[c] += cellM * cellM; if (recv[c] !== c) area[recv[c]] += area[c]; }
  return { n, cellM, h, recv, area, order, count: n * n };
}

describe('glacier ice', () => {
  it('puts the snow line where Ohmura and others measured it', () => {
    // Their curve: about 1.2 °C of summer at 1 m of snowfall a year, 4 °C at 2 m.
    expect(snowLineSummer(1013)).toBeCloseTo(1.2, 1);
    expect(snowLineSummer(1973)).toBeCloseTo(4, 1);
  });

  it('gives a valley glacier the thickness Nye worked out', () => {
    // 100 kPa on a slope of 1 in 10, with walls that carry 30%: about 160 m.
    expect(plasticMetres() / 0.1).toBeGreaterThan(150);
    expect(plasticMetres() / 0.1).toBeLessThan(170);
    const v = valley(96, 50, 0.1, 3000), ice = growIce({ ...v, summerC: 5, snowMm: 2000 });
    const middle = ice[(v.n >> 1) * v.n + 48];
    expect(middle).toBeGreaterThan(90); expect(middle).toBeLessThan(230);
  });

  it('melts away below the snow line and leaves warm valleys bare', () => {
    const v = valley(96, 50, 0.1, 0, 40000), row = (v.n >> 1) * v.n;
    // Snow line three quarters of the way up: the snout lies below it, and the foot of the valley is open.
    const ice = growIce({ ...v, summerC: 4 + 0.0065 * 380, snowMm: 1973 });
    expect(ice[row + 90]).toBeGreaterThan(20); expect(ice[row + 1]).toBe(0);
    expect(growIce({ ...v, summerC: 20, snowMm: 1973 }).some((t) => t > 0)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { SUN_RADIUS, layClusters, layGalaxies, layStars } from '../viewer/sim/universe.js';

const rows = (data: Float32Array, n: number) => Array.from({ length: data.length / n }, (_, i) => Array.from(data.subarray(i * n, i * n + n)));

describe('deep space', () => {
  it('lays the same sky for the same seed', () => {
    expect(layStars({ seed: 3, perShell: 50 })).toEqual(layStars({ seed: 3, perShell: 50 }));
    expect(layGalaxies({ seed: 3, side: 8 })).toEqual(layGalaxies({ seed: 3, side: 8 }));
    expect(layStars({ seed: 4, perShell: 50 })).not.toEqual(layStars({ seed: 3, perShell: 50 }));
  });

  it('keeps bright young stars in a thin disc round the middle of the galaxy', () => {
    const at = rows(layClusters({ seed: 2, count: 4000 }), 8), radii = at.map(([x, , z]) => Math.hypot(x - SUN_RADIUS, z)).sort((a, b) => a - b);
    expect(at.reduce((s, p) => s + Math.abs(p[1]), 0) / at.length).toBeLessThan(0.2);
    expect(radii[Math.floor(radii.length / 2)]).toBeGreaterThan(8);
    expect(radii[Math.floor(radii.length * 0.95)]).toBeLessThan(60);
  });

  it('gathers galaxies into dense places and leaves voids', () => {
    // Counts in cells of 50 million light years. An even random scatter has a variance equal to its mean.
    const box = 1500, cell = 50, count = new Map<string, number>(), inner = 500;
    for (const [x, y, z] of rows(layGalaxies({ seed: 5, side: 48, box }), 12)) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < inner) { const k = [x, y, z].map((v) => Math.floor(v / cell)).join(); count.set(k, (count.get(k) ?? 0) + 1); }
    const cells = (2 * inner / cell) ** 3, n = [...count.values()], mean = n.reduce((a, b) => a + b, 0) / cells, spread = (n.reduce((s, v) => s + (v - mean) ** 2, 0) + (cells - n.length) * mean ** 2) / cells;
    expect(spread / mean).toBeGreaterThan(1.5);
    expect(1 - n.length / cells).toBeGreaterThan(1.3 * Math.exp(-mean));
  });
});

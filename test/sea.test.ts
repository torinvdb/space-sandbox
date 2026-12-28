import { describe, expect, it } from 'vitest';
import { faceDirection } from '../src/core/cubesphere.ts';
import { bakeGlobe, SEABEDS } from '../src/core/globe.ts';
import { bakeRegion, DRY } from '../src/core/region.ts';
import { DEFAULTS } from '../src/recipe.ts';
import { buildPlant, KINDS, VARIANTS, VERTEX_FLOATS } from '../viewer/flora.js';

const N = 64;
const globe = bakeGlobe(DEFAULTS, N);

/** A patch on the first globe cell with this kind of sea floor. */
function patchOn(kind: (typeof SEABEDS)[number]) {
  const want = SEABEDS.indexOf(kind);
  const cell = globe.seabed.findIndex((k) => k === want);
  expect(cell).toBeGreaterThanOrEqual(0);
  const face = Math.floor(cell / (N * N)), j = Math.floor((cell % (N * N)) / N), i = cell % N;
  const dir = new Float64Array(3);
  faceDirection(face, ((i + 0.5) / N) * 2 - 1, ((j + 0.5) / N) * 2 - 1, dir);
  const l = Math.hypot(dir[0], dir[1], dir[2]);
  return bakeRegion(globe, {
    centre: [dir[0] / l, dir[1] / l, dir[2] / l], sizeM: 2000, n: 96, radiusKm: DEFAULTS.radiusKm,
    hasSea: true, hasAir: true, wetness: DEFAULTS.wetness, seed: 7,
  });
}

describe('sea floor', () => {
  it('finds trenches and vents on the globe', () => {
    const counts = SEABEDS.map((_, k) => globe.seabed.filter((v) => v === k).length);
    expect(counts[SEABEDS.indexOf('trench')]).toBeGreaterThan(0);
    expect(counts[SEABEDS.indexOf('vent field')]).toBeGreaterThan(0);
  });
  it('keeps a coral reef in shallow, sunlit water', () => {
    const patch = patchOn('coral reef');
    const depths: number[] = [];
    for (let c = 0; c < patch.height.length; c++) if (patch.water[c] !== DRY) depths.push((patch.water[c] - patch.height[c]) / 100);
    depths.sort((a, b) => a - b);
    const median = depths[depths.length >> 1];
    expect(median).toBeGreaterThan(0.5);
    expect(median).toBeLessThan(8);
  });
  it('cuts a trench hundreds of metres deep into the floor', () => {
    const patch = patchOn('trench');
    let lo = Infinity, hi = -Infinity;
    for (const h of patch.height) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
    expect((hi - lo) / 100).toBeGreaterThan(800);
  });
});

describe('viewer models', () => {
  const tiles = new Set([-1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11, -12, -13, -14, -15, -16, -17, -18, -20, -21, -22, -23, -24, -25, -27, -28, -29, -30, -31, -32, -33, -34]);
  it('builds every kind, variant and level of detail with sound numbers', () => {
    for (let kind = 0; kind < KINDS.length; kind++) for (let variant = 0; variant < VARIANTS; variant++) for (let lod = 0; lod < 3; lod++) {
      const data = buildPlant(kind, variant, lod);
      const where = `${KINDS[kind]} ${variant} ${lod}`;
      expect(data.length, where).toBeGreaterThan(0);
      expect(data.length % (VERTEX_FLOATS * 3), where).toBe(0);
      expect(data.every(Number.isFinite), where).toBe(true);
      let unknown = 0;
      for (let i = 11; i < data.length; i += VERTEX_FLOATS) if (data[i] < 0 && !tiles.has(data[i])) unknown++;
      expect(unknown, where).toBe(0);
    }
  });
});

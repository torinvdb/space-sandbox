// Noise volumes for the clouds, built once at start.
//
// Cloud shapes come from two small 3D textures that tile in every direction,
// after Schneider and Vos, "The Real-time Volumetric Cloudscapes of Horizon
// Zero Dawn" (SIGGRAPH 2015 course): a billowy "Perlin-Worley" volume for the
// body of a cloud, and cell noise at higher pitches to wear away its edges.
// Written from the course notes; see REFERENCES.md.

function hash(x, y, z, seed) {
  let h = Math.imul(x, 0x85ebca6b) ^ Math.imul(y, 0xc2b2ae35) ^ Math.imul(z, 0x27d4eb2f) ^ seed;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Cell noise that repeats every `cells` cells: 1 at a feature point, falling to 0 between them. */
function makeWorley(cells, seed) {
  const pts = new Float32Array(cells * cells * cells * 3);
  for (let z = 0; z < cells; z++) for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    const o = ((z * cells + y) * cells + x) * 3;
    pts[o] = hash(x, y, z, seed); pts[o + 1] = hash(x, y, z, seed + 1); pts[o + 2] = hash(x, y, z, seed + 2);
  }
  return (u, v, w) => {
    const px = u * cells, py = v * cells, pz = w * cells;
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      const o = ((((cz % cells) + cells) % cells) * cells + (((cy % cells) + cells) % cells)) * cells * 3 + (((cx % cells) + cells) % cells) * 3;
      const ex = cx + pts[o] - px, ey = cy + pts[o + 1] - py, ez = cz + pts[o + 2] - pz;
      const d = ex * ex + ey * ey + ez * ez;
      if (d < best) best = d;
    }
    return Math.max(0, 1 - Math.sqrt(best));
  };
}

/** Gradient noise that repeats every `period` cells, roughly in [-1, 1]. */
function makePerlin(period, seed) {
  const grad = (x, y, z) => {
    const h = Math.floor(hash(((x % period) + period) % period, ((y % period) + period) % period, ((z % period) + period) % period, seed) * 12);
    return [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]][h];
  };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v, w) => {
    const px = u * period, py = v * period, pz = w * period;
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    const fx = px - ix, fy = py - iy, fz = pz - iz;
    const a = fade(fx), b = fade(fy), c = fade(fz);
    let sum = 0;
    for (let dz = 0; dz <= 1; dz++) for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
      const g = grad(ix + dx, iy + dy, iz + dz);
      const d = g[0] * (fx - dx) + g[1] * (fy - dy) + g[2] * (fz - dz);
      sum += d * (dx ? a : 1 - a) * (dy ? b : 1 - b) * (dz ? c : 1 - c);
    }
    return sum;
  };
}

const remap = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function buildCloudNoise(device) {
  const N = 64;
  const worley = [4, 8, 16, 32].map((cells, i) => makeWorley(cells, 100 + i * 7));
  const perlin = [4, 8, 16].map((period, i) => makePerlin(period, 500 + i * 11));
  const shape = new Uint8Array(N * N * N * 4);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, w = (z + 0.5) / N;
    const w4 = worley[0](u, v, w), w8 = worley[1](u, v, w), w16 = worley[2](u, v, w), w32 = worley[3](u, v, w);
    const p = clamp01(0.5 + 0.5 * (perlin[0](u, v, w) + 0.5 * perlin[1](u, v, w) + 0.25 * perlin[2](u, v, w)) / 0.95);
    const f0 = w4 * 0.625 + w8 * 0.25 + w16 * 0.125, f1 = w8 * 0.625 + w16 * 0.25 + w32 * 0.125, f2 = w16 * 0.75 + w32 * 0.25;
    const o = ((z * N + y) * N + x) * 4;
    shape[o] = clamp01(remap(p, 0, 1, f0 * 0.75, 1)) * 255;
    shape[o + 1] = f0 * 255; shape[o + 2] = f1 * 255; shape[o + 3] = f2 * 255;
  }
  const M = 32;
  const fine = [2, 4, 8].map((cells, i) => makeWorley(cells, 900 + i * 5));
  const detail = new Uint8Array(M * M * M * 4);
  for (let z = 0; z < M; z++) for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    const u = (x + 0.5) / M, v = (y + 0.5) / M, w = (z + 0.5) / M;
    const o = ((z * M + y) * M + x) * 4;
    detail[o] = (fine[0](u, v, w) * 0.625 + fine[1](u, v, w) * 0.25 + fine[2](u, v, w) * 0.125) * 255;
    detail[o + 3] = 255;
  }
  const make = (n, data) => {
    const t = device.createTexture({ size: [n, n, n], dimension: '3d', format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: t }, data, { bytesPerRow: n * 4, rowsPerImage: n }, [n, n, n]);
    return t;
  };
  return { shape: make(N, shape), detail: make(M, detail) };
}

// Gradient noise in three dimensions, after Ken Perlin, "Improving Noise" (2002).
// Written from the paper. Uses only + - * / and floor, so it is bit-exact everywhere.

import { hash3 } from './hash.ts';

const GRAD = [
  1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0,
  1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1,
  0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1,
];

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function corner(seed: number, ix: number, iy: number, iz: number, dx: number, dy: number, dz: number): number {
  const g = (hash3(seed, ix, iy, iz) % 12) * 3;
  return GRAD[g] * dx + GRAD[g + 1] * dy + GRAD[g + 2] * dz;
}

/** Roughly in [-1, 1]. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const n000 = corner(seed, ix, iy, iz, fx, fy, fz);
  const n100 = corner(seed, ix + 1, iy, iz, fx - 1, fy, fz);
  const n010 = corner(seed, ix, iy + 1, iz, fx, fy - 1, fz);
  const n110 = corner(seed, ix + 1, iy + 1, iz, fx - 1, fy - 1, fz);
  const n001 = corner(seed, ix, iy, iz + 1, fx, fy, fz - 1);
  const n101 = corner(seed, ix + 1, iy, iz + 1, fx - 1, fy, fz - 1);
  const n011 = corner(seed, ix, iy + 1, iz + 1, fx, fy - 1, fz - 1);
  const n111 = corner(seed, ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1);
  const x00 = n000 + u * (n100 - n000);
  const x10 = n010 + u * (n110 - n010);
  const x01 = n001 + u * (n101 - n001);
  const x11 = n011 + u * (n111 - n011);
  const y0 = x00 + v * (x10 - x00);
  const y1 = x01 + v * (x11 - x01);
  return y0 + w * (y1 - y0);
}

/** Fractal sum of noise octaves. Roughly in [-1, 1]. */
export function fbm(seed: number, x: number, y: number, z: number, octaves: number): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3(seed + o * 101, x * freq, y * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** Ridged fractal: sharp crests, in [0, 1]. */
export function ridged(seed: number, x: number, y: number, z: number, octaves: number): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(noise3(seed + o * 131, x * freq, y * freq, z * freq));
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

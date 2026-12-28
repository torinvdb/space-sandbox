// Gradient noise in three dimensions, after Ken Perlin, "Improving Noise" (2002).
// Written from the paper. Uses only + - * / and floor, so it is bit-exact everywhere.


const GRAD = [
  1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0,
  1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1,
  0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1,
];

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** mix32() of hash.ts as a signed whole number, which engines keep out of floating point. */
function mix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return h ^ (h >>> 16);
}

/** Slope of one lattice corner along the way to the point. h is the hash of its x and y. */
function corner(h: number, iz: number, dx: number, dy: number, dz: number): number {
  const g = ((mix((h + Math.imul(iz, 0x27d4eb2f)) | 0) >>> 0) % 12) * 3;
  return GRAD[g] * dx + GRAD[g + 1] * dy + GRAD[g + 2] * dz;
}

/** Roughly in [-1, 1]. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  // hash3() of the eight corners, with the steps they have in common done once.
  const s = mix(seed ^ 0x9e3779b9), y0 = Math.imul(iy, 0xc2b2ae35), y1 = Math.imul(iy + 1, 0xc2b2ae35);
  const h0 = mix((s + Math.imul(ix, 0x85ebca6b)) | 0), h1 = mix((s + Math.imul(ix + 1, 0x85ebca6b)) | 0);
  const h00 = mix((h0 + y0) | 0), h10 = mix((h1 + y0) | 0), h01 = mix((h0 + y1) | 0), h11 = mix((h1 + y1) | 0);
  const n000 = corner(h00, iz, fx, fy, fz);
  const n100 = corner(h10, iz, fx - 1, fy, fz);
  const n010 = corner(h01, iz, fx, fy - 1, fz);
  const n110 = corner(h11, iz, fx - 1, fy - 1, fz);
  const n001 = corner(h00, iz + 1, fx, fy, fz - 1);
  const n101 = corner(h10, iz + 1, fx - 1, fy, fz - 1);
  const n011 = corner(h01, iz + 1, fx, fy - 1, fz - 1);
  const n111 = corner(h11, iz + 1, fx - 1, fy - 1, fz - 1);
  const x00 = n000 + u * (n100 - n000);
  const x10 = n010 + u * (n110 - n010);
  const x01 = n001 + u * (n101 - n001);
  const x11 = n011 + u * (n111 - n011);
  const low = x00 + v * (x10 - x00);
  const high = x01 + v * (x11 - x01);
  return low + w * (high - low);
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

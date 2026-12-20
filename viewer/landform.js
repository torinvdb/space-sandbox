// Display only. Smooth heights before taking the gradient so a cliff
// that climbs one grid square at a time has one coherent lighting normal.
export function landformMap(height, n, cellM) {
  const scratch = new Float32Array(height.length);
  const low = new Float32Array(height.length);
  const pixels = new Uint8Array(height.length * 4);
  // Separable binomial filter. Clamp at the edge of the region.
  function blur(src, dst, stride) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      const pos = stride === 1 ? i : j;
      const pair = (k) => src[c - Math.min(pos, k) * stride] + src[c + Math.min(n - 1 - pos, k) * stride];
      dst[c] = (20 * src[c] + 15 * pair(1) + 6 * pair(2) + pair(3)) / 64;
    }
  }
  blur(height, scratch, 1);
  blur(scratch, low, n);
  const clamp = (v) => Math.max(0, Math.min(1, v));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, o = 4 * c;
    const left = Math.max(0, i - 1), right = Math.min(i + 1, n - 1);
    const south = Math.max(0, j - 1), north = Math.min(j + 1, n - 1);
    const dx = (low[j * n + right] - low[j * n + left]) / ((right - left) * cellM);
    const dz = (low[north * n + i] - low[south * n + i]) / ((north - south) * cellM);
    // Stereographic normal. Row index increases towards negative world Z.
    const scale = 127 / (1 + Math.hypot(dx, 1, dz));
    pixels[o] = Math.round(128 - dx * scale);
    pixels[o + 1] = Math.round(128 + dz * scale);

    // Relative height across two neighbourhoods. Cancel the first
    // derivative even at the boundary by shrinking opposite arms together.
    const bend = (radius) => {
      const x = Math.min(radius, i, n - 1 - i), z = Math.min(radius, j, n - 1 - j) * n;
      return (4 * low[c] - low[c - x] - low[c + x] - low[c - z] - low[c + z]) / (4 * radius * cellM);
    };
    const relief = bend(2) + bend(8);
    pixels[o + 2] = Math.round(128 + 127 * Math.tanh(7 * relief));
    // A steep rise above a concave toe is a source of loose stone.
    const rise = Math.max(low[c - Math.min(3, i)], low[c + Math.min(3, n - i - 1)],
      low[c - n * Math.min(3, j)], low[c + n * Math.min(3, n - j - 1)]) - low[c];
    pixels[o + 3] = Math.round(255 * clamp(rise / (3 * cellM) - 0.45) * clamp(-relief * 5));
  }
  return pixels;
}

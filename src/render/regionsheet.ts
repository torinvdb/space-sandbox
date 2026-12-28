// A top-down picture of a baked patch: ground cover with hill shading, water
// by depth, and every plant as a dot. North is up.

import { DRY, type Region } from '../core/region.ts';

const COVER_RGB = [
  [40, 90, 140], [214, 196, 150], [104, 138, 62], [70, 96, 50], [150, 128, 88],
  [112, 106, 100], [138, 130, 120], [240, 244, 248], [92, 80, 60], [150, 140, 126],
  [232, 226, 214], [96, 88, 84], [58, 54, 54], [176, 208, 226],
];
const PLANT_RGB = [
  [38, 92, 30], [20, 62, 36], [24, 104, 40], [70, 130, 50], [96, 110, 40], [110, 150, 60], [120, 100, 80],
  [70, 110, 50], [140, 136, 90], [60, 120, 70], [50, 130, 50], [90, 90, 92], [150, 160, 80], [110, 90, 100], [170, 160, 100],
  [120, 150, 60], [110, 140, 60], [200, 200, 120],
  [120, 96, 40], [230, 120, 90], [60, 140, 90], [190, 80, 150],
];

export function renderRegionSheet(region: Region, size = 1024): { width: number; height: number; rgb: Uint8Array } {
  const { n } = region;
  const W = size * 2;
  const rgb = new Uint8Array(W * size * 3);
  let lo = Infinity, hi = -Infinity;
  for (let c = 0; c < n * n; c++) { const v = region.height[c]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const band = Math.max(200, Math.round((hi - lo) / 20 / 100) * 100);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const i = Math.min(n - 1, Math.floor((px / size) * n)), j = Math.min(n - 1, Math.floor((1 - (py + 0.5) / size) * n));
    const c = j * n + i;
    const hl = region.height[j * n + Math.max(0, i - 1)], hr = region.height[j * n + Math.min(n - 1, i + 1)];
    const hd = region.height[Math.max(0, j - 1) * n + i], hu = region.height[Math.min(n - 1, j + 1) * n + i];
    const sx = (hr - hl) / (200 * region.cellM), sy = (hu - hd) / (200 * region.cellM);
    const inv = 1 / Math.sqrt(sx * sx + sy * sy + 1);
    const light = Math.max(0, (sx * 0.6 - sy * 0.6 + 0.9) * inv / 1.24);
    let col = COVER_RGB[region.cover[c]];
    let shade = 0.35 + 0.85 * light;
    if (region.water[c] !== DRY) {
      const depth = Math.max(0, (region.water[c] - region.height[c]) / 100);
      const k = Math.min(1, depth / 6);
      col = [70 - 45 * k, 140 - 70 * k, 170 - 60 * k];
      shade = 1;
    }
    const o = (py * W + px) * 3;
    rgb[o] = Math.min(255, col[0] * shade); rgb[o + 1] = Math.min(255, col[1] * shade); rgb[o + 2] = Math.min(255, col[2] * shade);
    // Right panel: bare relief, tinted by height, with contour lines and streams.
    const k = (region.height[c] - lo) / Math.max(1, hi - lo);
    let r = 120 + 110 * k, g = 150 + 60 * k - 40 * k * k, b = 110 + 90 * k * k;
    const line = Math.floor(region.height[c] / band) !== Math.floor(hl / band) || Math.floor(region.height[c] / band) !== Math.floor(hd / band);
    let s2 = (0.25 + 1.0 * light) * (line ? 0.72 : 1);
    if (region.water[c] !== DRY) { r = 40; g = 100; b = 170; s2 = 1; }
    else if (region.flow[c] > 60) { const a = Math.min(1, (region.flow[c] - 60) / 200); r += (50 - r) * a; g += (110 - g) * a; b += (200 - b) * a; }
    const o2 = o + size * 3;
    rgb[o2] = Math.min(255, r * s2); rgb[o2 + 1] = Math.min(255, g * s2); rgb[o2 + 2] = Math.min(255, b * s2);
  }
  const { place, look, count } = region.plants;
  for (let p = 0; p < count; p++) {
    const kind = look[p * 4];
    const px = Math.floor((place[p * 4] / region.sizeM + 0.5) * size), py = Math.floor((place[p * 4 + 2] / region.sizeM + 0.5) * size);
    if (px < 0 || py < 0 || px >= size || py >= size) continue;
    const col = PLANT_RGB[kind];
    const o = (py * W + px) * 3;
    const a = kind < 7 ? 0.85 : 0.5;
    for (let k = 0; k < 3; k++) rgb[o + k] = rgb[o + k] * (1 - a) + col[k] * a;
  }
  return { width: W, height: size, rgb };
}

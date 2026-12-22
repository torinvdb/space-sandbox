// The check sheet: one picture that shows a baked globe from every side.
// Layout, 1024 wide:
//   row 1  flat world map in natural colour, lit from the north west
//   row 2  the globe from the front and from the back, lit by a sun
//   row 3  rainfall from tan to blue (left) and temperature from blue to red (right)
//   row 4  height in grey (left) and land masses, one colour each (right)
//   row 5  landforms, one colour each, in the order of LANDFORMS (left) and shaded relief alone (right)
// This is a software preview for review. It is not the real-time viewer.
// Display code may use sin and cos; nothing here feeds back into the globe data.

import { cellOfDirection } from '../core/cubesphere.ts';
import type { Globe } from '../core/globe.ts';
import type { Recipe } from '../recipe.ts';

type Rgb = [number, number, number];

const LAND: Rgb[] = [
  [20, 60, 110],   // ocean (unused for land)
  [236, 240, 245], // ice
  [150, 148, 128], // tundra
  [58, 88, 62],    // taiga
  [62, 110, 56],   // temperate forest
  [128, 150, 78],  // grassland
  [206, 178, 128], // desert
  [170, 158, 86],  // savanna
  [36, 96, 44],    // tropical forest
  [128, 118, 108], // bare rock
  [178, 166, 112], // steppe
  [58, 122, 172],  // lake
  [72, 104, 70],   // wetland
  [30, 82, 52],    // mangrove
  [226, 222, 210], // salt flat
  [222, 184, 120], // sand sea
  [138, 140, 110], // alpine
  [140, 138, 86],  // shrubland
  [124, 92, 70],   // scorched
  [60, 30, 22],    // molten
];

// Sea floor tints over the depth colour.
const SEABED: (Rgb | null)[] = [null, null, null, [64, 196, 190], [58, 104, 84], [70, 150, 120], null, [4, 12, 40], [110, 70, 60], null];

// One colour per landform, in the order of LANDFORMS.
const FORMS: Rgb[] = [
  [16, 22, 40], [176, 196, 130], [150, 150, 84], [120, 84, 60], [204, 160, 96], [230, 50, 30], [255, 130, 40], [170, 70, 140],
  [210, 100, 60], [130, 180, 220], [40, 120, 200], [236, 240, 245], [240, 208, 120], [70, 160, 90], [30, 200, 160],
];

const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function surfaceColour(globe: Globe, recipe: Recipe, cell: number): Rgb {
  const h = globe.height[cell];
  const kind = globe.biome[cell];
  if (kind === 0) {
    const depth = clamp01(-h / 5000);
    const sea = mixRgb([52, 128, 168], [8, 28, 72], Math.sqrt(depth));
    const tint = SEABED[globe.seabed[cell]];
    return tint ? mixRgb(sea, tint, 0.55) : sea;
  }
  if (kind === 19) return LAND[19];
  let c = LAND[kind];
  if (kind === 11) return LAND[11];
  if (kind === 9) {
    const t = clamp01((h + recipe.reliefKm * 400) / (recipe.reliefKm * 1200));
    c = mixRgb([92, 86, 80], [176, 168, 158], t);
  } else if (kind !== 1 && kind !== 18) {
    // High ground fades to rock, then to snow where it is cold.
    const rocky = clamp01((h - 2200) / 2500);
    c = mixRgb(c, [124, 112, 100], rocky * 0.8);
    if (globe.temp[cell] < -300) c = mixRgb(c, [236, 240, 245], clamp01((-300 - globe.temp[cell]) / 600));
  }
  // Rivers: cells that drain a large area, drawn stronger as they grow.
  const big = (globe.flow[cell] * 6371) / recipe.radiusKm;
  if (kind !== 1 && kind !== 9 && kind !== 6 && kind < 14 && big > 260) c = mixRgb(c, [52, 112, 168], clamp01((big - 260) / 500) * 0.75 + 0.2);
  return c;
}

/** East and north unit vectors on the sphere at a direction. Null at the poles. */
function tangents(x: number, y: number, z: number): number[] | null {
  let ex = z, ez = -x;
  const el = Math.sqrt(ex * ex + ez * ez);
  if (el < 1e-6) return null;
  ex /= el; ez /= el;
  // north = p cross east, with east.y = 0
  return [ex, 0, ez, y * ez, z * ex - x * ez, -y * ex];
}

/** Height slope at a direction, as rise per metre toward the east and toward the north. */
function slope(globe: Globe, recipe: Recipe, x: number, y: number, z: number, t: number[]): [number, number] {
  const eps = (1.6 * Math.PI) / 2 / globe.n;
  const at = (dx: number, dy: number, dz: number) => {
    const h = globe.height[cellOfDirection(globe.n, x + dx * eps, y + dy * eps, z + dz * eps)];
    return recipe.oceanFraction > 0 && h < 0 ? h * 0.25 : h;
  };
  const metres = 2 * eps * recipe.radiusKm * 1000;
  const dE = (at(t[0], t[1], t[2]) - at(-t[0], -t[1], -t[2])) / metres;
  const dN = (at(t[3], t[4], t[5]) - at(-t[3], -t[4], -t[5])) / metres;
  return [dE, dN];
}

function put(img: Uint8Array, width: number, px: number, py: number, c: Rgb): void {
  const o = (py * width + px) * 3;
  img[o] = Math.round(clamp01(c[0] / 255) * 255);
  img[o + 1] = Math.round(clamp01(c[1] / 255) * 255);
  img[o + 2] = Math.round(clamp01(c[2] / 255) * 255);
}

export interface Sheet { width: number; height: number; rgb: Uint8Array }

export function renderSheet(globe: Globe, recipe: Recipe): Sheet {
  const W = 1024, H = 512 + 512 + 256 + 256 + 256;
  const img = new Uint8Array(W * H * 3);
  const exaggerate = 26 * (6371 / recipe.radiusKm) ** 0.5;

  // Row 1: flat map.
  for (let py = 0; py < 512; py++) {
    const lat = (0.5 - (py + 0.5) / 512) * Math.PI;
    for (let px = 0; px < W; px++) {
      const lon = ((px + 0.5) / W - 0.5) * 2 * Math.PI;
      const x = Math.cos(lat) * Math.sin(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.cos(lon);
      const cell = cellOfDirection(globe.n, x, y, z);
      const t = tangents(x, y, z);
      const [dE, dN] = t ? slope(globe, recipe, x, y, z, t) : [0, 0];
      // Light from the north west and above.
      const shade = Math.min(1.25, Math.max(0, 0.5 + 0.5 * exaggerate * (dE - dN)));
      const c = surfaceColour(globe, recipe, cell);
      const s = 0.5 + 0.6 * shade;
      put(img, W, px, py, [c[0] * s, c[1] * s, c[2] * s]);
    }
  }

  // Row 2: two lit globes.
  const hasAir = recipe.atmosphere !== 'none';
  const sun = [-0.55, 0.45, 0.7];
  const sl = Math.hypot(sun[0], sun[1], sun[2]);
  for (let view = 0; view < 2; view++) {
    const flip = view === 0 ? 1 : -1;
    for (let py = 0; py < 512; py++) {
      for (let px = 0; px < 512; px++) {
        const sx = ((px + 0.5) / 512) * 2 - 1, sy = 1 - ((py + 0.5) / 512) * 2;
        const r2 = (sx * sx + sy * sy) / (0.92 * 0.92);
        let out: Rgb = [4, 5, 9];
        if (r2 < 1) {
          const vx = sx / 0.92, vy = sy / 0.92, vz = Math.sqrt(1 - r2);
          const x = vx * flip, y = vy, z = vz * flip;
          const cell = cellOfDirection(globe.n, x, y, z);
          const t = tangents(x, y, z);
          let bx = x, by = y, bz = z;
          if (t) {
            const [dE, dN] = slope(globe, recipe, x, y, z, t);
            bx -= exaggerate * (dE * t[0] + dN * t[3]);
            by -= exaggerate * (dE * t[1] + dN * t[4]);
            bz -= exaggerate * (dE * t[2] + dN * t[5]);
            const bl = Math.hypot(bx, by, bz); bx /= bl; by /= bl; bz /= bl;
          }
          const lit = clamp01((bx * flip * sun[0] + by * sun[1] + bz * flip * sun[2]) / sl);
          const c = surfaceColour(globe, recipe, cell);
          const s = 0.06 + 1.05 * lit;
          out = [c[0] * s, c[1] * s, c[2] * s];
          if (hasAir) {
            const rim = (1 - vz) ** 3;
            const day = clamp01((vx * sun[0] + vy * sun[1] + vz * sun[2]) / sl + 0.25);
            out = mixRgb(out, [120, 170, 235], clamp01(rim * 0.75 * day));
          }
        }
        put(img, W, view * 512 + px, 512 + py, out);
      }
    }
  }

  // Row 3: rainfall and temperature. Row 4: height and land masses.
  let hMin = Infinity, hMax = -Infinity, tMin = Infinity, tMax = -Infinity;
  for (let i = 0; i < globe.height.length; i++) {
    if (globe.height[i] < hMin) hMin = globe.height[i]; if (globe.height[i] > hMax) hMax = globe.height[i];
    if (globe.temp[i] < tMin) tMin = globe.temp[i]; if (globe.temp[i] > tMax) tMax = globe.temp[i];
  }
  const dryC: Rgb = [196, 160, 110], midC: Rgb = [120, 180, 90], wetC: Rgb = [20, 70, 160];
  const cold: Rgb = [40, 70, 200], mild: Rgb = [240, 240, 220], hot: Rgb = [200, 40, 30];
  for (let py = 0; py < 256; py++) {
    const lat = (0.5 - (py + 0.5) / 256) * Math.PI;
    for (let px = 0; px < 512; px++) {
      const lon = ((px + 0.5) / 512 - 0.5) * 2 * Math.PI;
      const cell = cellOfDirection(globe.n, Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
      const sea = globe.biome[cell] === 0;
      const r = clamp01(globe.rain[cell] / 2500);
      const rainC = r < 0.3 ? mixRgb(dryC, midC, r / 0.3) : mixRgb(midC, wetC, (r - 0.3) / 0.7);
      put(img, W, px, 1024 + py, sea ? mixRgb(rainC, [20, 24, 40], 0.75) : rainC);
      const t = (globe.temp[cell] - tMin) / (tMax - tMin || 1);
      put(img, W, 512 + px, 1024 + py, t < 0.5 ? mixRgb(cold, mild, t * 2) : mixRgb(mild, hot, t * 2 - 1));
      const g = ((globe.height[cell] - hMin) / (hMax - hMin || 1)) * 255;
      put(img, W, px, 1280 + py, [g, g, g]);
      put(img, W, px, 1536 + py, FORMS[globe.landform[cell]]);
      const x = Math.cos(lat) * Math.sin(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.cos(lon), tan = tangents(x, y, z);
      const [dE, dN] = tan ? slope(globe, recipe, x, y, z, tan) : [0, 0];
      const lit = 255 * clamp01(0.5 + 0.35 * exaggerate * (dE - dN));
      put(img, W, 512 + px, 1536 + py, globe.landform[cell] ? [lit, lit, lit] : [lit * 0.35, lit * 0.4, lit * 0.6]);
      const id = globe.region[cell];
      const k = Math.imul(id, 0x9e3779b1) >>> 0;
      put(img, W, 512 + px, 1280 + py, id === 0 ? [16, 22, 40] : [90 + (k & 127), 90 + ((k >>> 8) & 127), 90 + ((k >>> 16) & 127)]);
    }
  }
  return { width: W, height: H, rgb: img };
}

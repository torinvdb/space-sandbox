import { cellOfDirection } from './cubesphere.js';
import { mineralTints } from './materials.js';
import { toHalf } from './half.js';
import { weatherMaps } from './sim/globalweather.js';
// Loads a baked planet and turns its maps into two cube textures for the viewer.
//   colour   rgba8: surface colour, alpha 1 for water, 0.5 for ice, 0.25 for molten rock, 0 for land
//   shape    rgba16float: ground slope as a world-space vector, alpha is rain from 0 to 1
//
// Both maps can be drawn finer than the baked cells (detail 2 or 4). Then the
// lookup into the cells is bent by noise, so borders between biomes wander like
// real ones instead of following the cell grid; colour drifts with rain and
// height inside a biome; coasts follow a ragged line; rivers are drawn as lines
// from cell to cell; and the slope map gains relief finer than a cell.

export { cellOfDirection };

export const LAND = [
  [20, 60, 110], [236, 240, 245], [150, 148, 128], [58, 88, 62], [62, 110, 56], [128, 150, 78],
  [206, 178, 128], [170, 158, 86], [36, 96, 44], [128, 118, 108], [178, 166, 112], [40, 96, 150],
  [72, 104, 70], [30, 82, 52], [226, 222, 210], [222, 184, 120], [138, 140, 110], [140, 138, 86],
  [118, 86, 64], [52, 26, 20],
];
// Sea floor seen through shallow water, mixed over the depth colour. Index into the seabed list.
const SEABED = [null, null, null, [62, 152, 150], [40, 84, 78], [58, 122, 104], null, [3, 10, 34], null, null];
const SEABED_MIX = [0, 0, 0, 0.45, 0.4, 0.4, 0, 0.5, 0, 0];
const RIVER = [30, 58, 78];
const SILT = [120, 122, 92];

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function faceDirection(face, u, v) {
  let x, y, z;
  switch (face) {
    case 0: x = 1; y = v; z = -u; break;
    case 1: x = -1; y = v; z = u; break;
    case 2: x = u; y = 1; z = -v; break;
    case 3: x = u; y = -1; z = v; break;
    case 4: x = u; y = v; z = 1; break;
    default: x = -u; y = v; z = -1; break;
  }
  const inv = 1 / Math.hypot(x, y, z);
  return [x * inv, y * inv, z * inv];
}

// Value noise on a lattice, for ragged coasts. Display only, so ordinary maths is fine.
function hash(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = x - i, fy = y - j, fz = z - k;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash(i, j, k), hash(i + 1, j, k), sx), l(hash(i, j + 1, k), hash(i + 1, j + 1, k), sx), sy),
    l(l(hash(i, j, k + 1), hash(i + 1, j, k + 1), sx), l(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), sx), sy), sz);
}

async function loadMap(base, entry, Type) {
  const buffer = await (await fetch(`${base}/${entry.file}`)).arrayBuffer();
  return new Type(buffer);
}

const isWater = (kind) => kind === 0 || kind === 11;

/** snow: false leaves out the yearly mean snow on cold land, for views that lay it by season. */
export function colourOf(maps, recipe, c, drawRivers, tint, snow = true) {
  const h = maps.height[c], kind = maps.biome[c];
  if (kind === 0) {
    const sea = mix([44, 112, 132], [4, 16, 44], Math.sqrt(clamp01(-h / 3000)));
    const bed = maps.seabed[c];
    return SEABED[bed] ? mix(sea, SEABED[bed], SEABED_MIX[bed]) : sea;
  }
  if (kind === 11 || kind === 19) return LAND[kind];
  let col = LAND[kind] ?? LAND[9];
  if (kind === 9) col = mix([88, 82, 76], [172, 164, 154], clamp01((h + recipe.reliefKm * 400) / (recipe.reliefKm * 1200)));
  else if (kind === 18) col = mix([96, 70, 56], [160, 120, 88], clamp01((h + recipe.reliefKm * 400) / (recipe.reliefKm * 1200)));
  else if (kind !== 1 && kind !== 14) {
    col = mix(col, [124, 112, 100], clamp01((h - 2200) / 2500) * 0.8);
    if (snow && maps.temp[c] < -300) col = mix(col, [236, 240, 245], clamp01((-300 - maps.temp[c]) / 600));
  }
  // Restrict the tint to exposed minerals and dry soil.
  const mineral = kind === 9 || kind === 18 ? tint.rock : kind === 6 || kind === 15 ? tint.sand : null;
  const soil = kind === 7 || kind === 10 || kind === 17;
  if (mineral || soil) {
    const gain = mineral ?? tint.soil;
    col = col.map((v, i) => v * gain[i]);
  }
  if (drawRivers) {
    const big = (maps.flow[c] * 6371) / recipe.radiusKm;
    if (kind !== 1 && kind !== 9 && kind !== 6 && kind < 14 && big > 260) col = mix(col, RIVER, clamp01((big - 260) / 500) * 0.75 + 0.2);
  }
  return col;
}

/** Loads a baked planet. detail is how many colour texels each baked cell gets along an edge. */
export async function loadPlanet(device, id, detail = 1, elements) {
  const minerals = mineralTints(elements);
  const tint = Object.fromEntries(Object.entries(minerals).map(([key, rgb]) => [key, rgb.map((v) => v ** (1 / 2.2))]));
  const base = `data/${id}`;
  const [manifest, recipe] = await Promise.all([fetch(`${base}/manifest.json`).then((r) => r.json()), fetch(`${base}/recipe.json`).then((r) => r.json())]);
  const n = manifest.faceSize, m = manifest.maps;
  const maps = {
    height: await loadMap(base, m.height, Int16Array), temp: await loadMap(base, m.temp, Int16Array),
    rain: await loadMap(base, m.rain, Uint16Array), biome: await loadMap(base, m.biome, Uint8Array),
    flow: await loadMap(base, m.flow, Uint16Array),
    swing: m.swing ? await loadMap(base, m.swing, Int16Array) : new Int16Array(6 * n * n),
    // Planets baked before the sea floor map existed have none.
    seabed: m.seabed ? await loadMap(base, m.seabed, Uint8Array) : new Uint8Array(6 * n * n),
  };
  const hasSea = recipe.oceanFraction > 0;
  const D = Math.max(1, Math.min(8, Math.floor(detail)));
  const N = n * D;
  const colour = device.createTexture({ size: [N, N, 6], format: 'rgba8unorm-srgb', dimension: '2d', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const S0 = n * Math.min(Math.max(1, Math.min(8, Math.floor(detail))), 2);
  const shape = device.createTexture({ size: [S0, S0, 6], format: 'rgba16float', dimension: '2d', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });

  // Mean temperature and half the summer to winter gap, in C, for snow and sea ice; where rock is molten; height in metres.
  const climate = device.createTexture({ size: [n, n, 6], format: 'rgba16float', dimension: '2d', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  for (let face = 0; face < 6; face++) {
    const row = new Uint16Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = face * n * n + j * n + i, o = ((n - 1 - j) * n + i) * 4;
      row[o] = toHalf(maps.temp[c] / 100); row[o + 1] = toHalf(maps.swing[c] / 100); row[o + 2] = maps.biome[c] === 19 ? 0x3c00 : 0; row[o + 3] = toHalf(maps.height[c]);
    }
    device.queue.writeTexture({ texture: climate, origin: [0, 0, face] }, row, { bytesPerRow: n * 8, rowsPerImage: n }, [n, n, 1]);
  }

  // Per cell: colour, and whether it is water.
  const cells = 6 * n * n;
  const cellCol = new Float32Array(cells * 3), wet = new Float32Array(cells);
  const scale = 6371 / recipe.radiusKm;
  for (let c = 0; c < cells; c++) {
    const col = colourOf(maps, recipe, c, D === 1, tint, false);
    cellCol[c * 3] = col[0]; cellCol[c * 3 + 1] = col[1]; cellCol[c * 3 + 2] = col[2];
    wet[c] = isWater(maps.biome[c]) ? 1 : 0;
  }
  const neighbour = (c, di, dj) => {
    const face = Math.floor(c / (n * n)), r = c - face * n * n, j = Math.floor(r / n), i = r - j * n;
    const [x, y, z] = faceDirection(face, ((i + di + 0.5) / n) * 2 - 1, ((j + dj + 0.5) / n) * 2 - 1);
    return cellOfDirection(n, x, y, z);
  };

  // Silt clouds the sea off the mouths of big rivers.
  if (hasSea && D > 1) {
    for (let c = 0; c < cells; c++) {
      if (wet[c] || (maps.flow[c] * scale) < 300) continue;
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const t = neighbour(c, di, dj);
        if (maps.biome[t] !== 0) continue;
        const k = 0.45 / (1 + di * di + dj * dj);
        cellCol[t * 3] += (SILT[0] - cellCol[t * 3]) * k; cellCol[t * 3 + 1] += (SILT[1] - cellCol[t * 3 + 1]) * k; cellCol[t * 3 + 2] += (SILT[2] - cellCol[t * 3 + 2]) * k;
      }
    }
  }

  // Smooth fields for drift inside a biome: rain, and height within the land's range.
  const wetness = new Float32Array(cells), lift = new Float32Array(cells), icy = new Float32Array(cells), molten = new Float32Array(cells);
  for (let c = 0; c < cells; c++) {
    icy[c] = maps.biome[c] === 1 ? 1 : 0;
    molten[c] = maps.biome[c] === 19 ? 1 : 0;
    wetness[c] = clamp01(maps.rain[c] / 2000);
    lift[c] = clamp01(maps.height[c] / (recipe.reliefKm * 700));
  }
  const seaLevel = (h) => (hasSea && h < 0 ? 0 : h);
  // Bilinear lookup of a per-cell field at a direction, within the face it falls on.
  const sampleAt = (field, x, y, z, map = (v) => v) => {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let face, u, v;
    if (ax >= ay && ax >= az) { if (x > 0) { face = 0; u = -z / ax; v = y / ax; } else { face = 1; u = z / ax; v = y / ax; } }
    else if (ay >= az) { if (y > 0) { face = 2; u = x / ay; v = -z / ay; } else { face = 3; u = x / ay; v = z / ay; } }
    else if (z > 0) { face = 4; u = x / az; v = y / az; } else { face = 5; u = -x / az; v = y / az; }
    const fu = (u + 1) * 0.5 * n - 0.5, fv = (v + 1) * 0.5 * n - 0.5;
    const i0 = Math.max(0, Math.min(n - 2, Math.floor(fu))), j0 = Math.max(0, Math.min(n - 2, Math.floor(fv)));
    const tu = clamp01(fu - i0), tv = clamp01(fv - j0), b = face * n * n + j0 * n + i0;
    return (map(field[b]) * (1 - tu) + map(field[b + 1]) * tu) * (1 - tv) + (map(field[b + n]) * (1 - tu) + map(field[b + n + 1]) * tu) * tv;
  };
  // Relief finer than a cell, stronger where the land is high and broken.
  const reliefM = recipe.reliefKm * 1000;
  const qd = n * 1.4;
  const heightAt = (x, y, z) => {
    const h = sampleAt(maps.height, x, y, z, seaLevel);
    if (hasSea && h <= 0) return h;
    const amp = reliefM * (0.012 + 0.03 * clamp01(h / (reliefM * 0.5)));
    return h + amp * ((noise(x * qd, y * qd, z * qd) - 0.5) * 2 + (noise(x * qd * 2.3 + 7, y * qd * 2.3, z * qd * 2.3) - 0.5) * 0.9);
  };
  const S = n * Math.min(D, 2);
  const eps = (1.3 * Math.PI) / 2 / S;
  const metres = 2 * eps * recipe.radiusKm * 1000;
  const qw = n * 0.55, qm = n * 2;
  for (let face = 0; face < 6; face++) {
    const rgba = new Uint8Array(N * N * 4), half = new Uint16Array(S * S * 4);
    const f0 = face * n * n;
    const gather = (fu, fv, out, wantWet) => {
      const i0 = Math.max(0, Math.min(n - 2, Math.floor(fu))), j0 = Math.max(0, Math.min(n - 2, Math.floor(fv)));
      const tu = clamp01(fu - i0), tv = clamp01(fv - j0);
      const idx = [f0 + j0 * n + i0, f0 + j0 * n + i0 + 1, f0 + (j0 + 1) * n + i0, f0 + (j0 + 1) * n + i0 + 1];
      const w = [(1 - tu) * (1 - tv), tu * (1 - tv), (1 - tu) * tv, tu * tv];
      let water = 0, sum = 0;
      out[0] = out[1] = out[2] = 0;
      for (let k = 0; k < 4; k++) {
        const c = idx[k];
        water += w[k] * wet[c];
        if (wet[c] !== wantWet) continue;
        out[0] += w[k] * cellCol[c * 3]; out[1] += w[k] * cellCol[c * 3 + 1]; out[2] += w[k] * cellCol[c * 3 + 2];
        sum += w[k];
      }
      if (sum > 0) { out[0] /= sum; out[1] /= sum; out[2] /= sum; }
      return { water, sum };
    };
      // Ice and molten rock, as smooth fields so their edges wander too.
    const fieldAt = (field, fu, fv) => {
      const i0 = Math.max(0, Math.min(n - 2, Math.floor(fu))), j0 = Math.max(0, Math.min(n - 2, Math.floor(fv)));
      const tu = clamp01(fu - i0), tv = clamp01(fv - j0), b = f0 + j0 * n + i0;
      return (field[b] * (1 - tu) + field[b + 1] * tu) * (1 - tv) + (field[b + n] * (1 - tu) + field[b + n + 1] * tu) * tv;
    };
    const land = [0, 0, 0], bent = [0, 0, 0], sea = [0, 0, 0];
    for (let J = 0; J < N; J++) for (let I = 0; I < N; I++) {
      const [x, y, z] = faceDirection(face, ((I + 0.5) / N) * 2 - 1, ((J + 0.5) / N) * 2 - 1);
      const fu = (I + 0.5) / D - 0.5, fv = (J + 0.5) / D - 0.5;
      // Where land and sea split stays on the cells, so rivers still reach the coast.
      const { water, sum: lw } = gather(fu, fv, land, 0);
      gather(fu, fv, sea, 1);
      // Land colour is looked up through a bent grid, so biome borders wander.
      const wu = (noise(x * qw, y * qw, z * qw) - 0.5) * 1.8 + (noise(x * qw * 2.7 + 5, y * qw * 2.7, z * qw * 2.7) - 0.5) * 0.8;
      const wv = (noise(x * qw + 19, y * qw, z * qw) - 0.5) * 1.8 + (noise(x * qw * 2.7, y * qw * 2.7 + 7, z * qw * 2.7) - 0.5) * 0.8;
      if (gather(fu + wu, fv + wv, bent, 0).sum > 0.3) { land[0] = bent[0]; land[1] = bent[1]; land[2] = bent[2]; }
      let col, a;
      if (lw === 0) { col = sea.slice(); a = 1; }
      else if (water === 0) { col = land.slice(); a = 0; }
      else {
        const q = n * 0.9;
        const ragged = (noise(x * q, y * q, z * q) - 0.5) * 0.5 + (noise(x * q * 3.1, y * q * 3.1, z * q * 3.1) - 0.5) * 0.25;
        a = water + ragged > 0.5 ? 1 : 0;
        col = a ? sea.slice() : land.slice();
      }
      let code = a ? 255 : 0;
      if (!a) {
        const q2 = n * 1.1;
        const rag = (noise(x * q2 + 3, y * q2, z * q2) - 0.5) * 0.55 + (noise(x * q2 * 3.3, y * q2 * 3.3 + 9, z * q2 * 3.3) - 0.5) * 0.3;
        if (fieldAt(molten, fu, fv) + rag > 0.5) { col = LAND[19].slice(); code = 64; }
        else if (fieldAt(icy, fu, fv) + rag > 0.5) { col = LAND[1].slice(); code = 128; }
      }
      if (code === 0) {
        // Inside a biome: greener where wetter, paler up high, and a fine mottle.
        const rain = sampleAt(wetness, x, y, z) - 0.4, up = sampleAt(lift, x, y, z);
        const mott = noise(x * qm, y * qm, z * qm) * 0.65 + noise(x * qm * 2.9, y * qm * 2.9, z * qm * 2.9) * 0.35;
        const k = 0.9 + 0.18 * mott + 0.12 * up;
        col = [col[0] * k * (1 - 0.12 * rain), col[1] * k * (1 + 0.06 * rain), col[2] * k * (1 - 0.08 * rain)];
        // A pale beach line where land meets sea.
        if (water > 0.35) col = mix(col, [196, 184, 150], clamp01((water - 0.35) * 2.5) * 0.5);
      }
      const o = ((N - 1 - J) * N + I) * 4; // cube textures run top to bottom
      rgba[o] = Math.min(255, col[0]); rgba[o + 1] = Math.min(255, col[1]); rgba[o + 2] = Math.min(255, col[2]);
      rgba[o + 3] = code;
    }
    // Rivers: a line from each river cell to the neighbour it drains into.
    if (D > 1) {
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const c = f0 + j * n + i;
        const big = maps.flow[c] * scale;
        const kind = maps.biome[c];
        if (big < 140 || wet[c] || kind === 1 || kind === 9 || kind >= 14) continue;
        let down = -1, best = maps.flow[c], di = 0, dj = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
          if (!a && !b) continue;
          const ii = i + a, jj = j + b;
          if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          const t = f0 + jj * n + ii;
          if (maps.flow[t] > best || (wet[t] && maps.flow[c] >= best)) { best = maps.flow[t]; down = t; di = a; dj = b; }
        }
        if (down < 0) continue;
        const width = Math.min(1.9, 0.25 + (big - 140) / 800) * (D / 4);
        // Bend the segment through a point pushed sideways by noise, so rivers meander.
        const x0 = (i + 0.5) * D, y0 = (j + 0.5) * D, x1 = (i + di + 0.5) * D, y1 = (j + dj + 0.5) * D;
        const side = (noise(i * 0.7 + face * 31, j * 0.7, 3.3) - 0.5) * D * 0.9;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const mx = (x0 + x1) / 2 - ((y1 - y0) / len) * side, my = (y0 + y1) / 2 + ((x1 - x0) / len) * side;
        for (const [ax, ay, bx, by] of [[x0, y0, mx, my], [mx, my, x1, y1]]) {
          const minX = Math.max(0, Math.floor(Math.min(ax, bx) - width - 1)), maxX = Math.min(N - 1, Math.ceil(Math.max(ax, bx) + width + 1));
          const minY = Math.max(0, Math.floor(Math.min(ay, by) - width - 1)), maxY = Math.min(N - 1, Math.ceil(Math.max(ay, by) + width + 1));
          const vx = bx - ax, vy = by - ay, vv = vx * vx + vy * vy || 1;
          for (let Y = minY; Y <= maxY; Y++) for (let X = minX; X <= maxX; X++) {
            const px = X + 0.5 - ax, py = Y + 0.5 - ay;
            const t = Math.max(0, Math.min(1, (px * vx + py * vy) / vv));
            const d = Math.hypot(px - vx * t, py - vy * t);
            const cover = clamp01(width * 0.5 + 0.5 - d);
            if (cover <= 0) continue;
            const o = ((N - 1 - Y) * N + X) * 4;
            rgba[o] += (RIVER[0] - rgba[o]) * cover; rgba[o + 1] += (RIVER[1] - rgba[o + 1]) * cover; rgba[o + 2] += (RIVER[2] - rgba[o + 2]) * cover;
            if (cover > 0.5) rgba[o + 3] = 255;
          }
        }
      }
    }
    // Slope, from the fine relief, as a world-space vector.
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const o = ((S - 1 - j) * S + i) * 4;
      const [x, y, z] = faceDirection(face, ((i + 0.5) / S) * 2 - 1, ((j + 0.5) / S) * 2 - 1);
      const c = cellOfDirection(n, x, y, z);
      let ex = z, ez = -x; const el = Math.hypot(ex, ez);
      let sx = 0, sy = 0, sz = 0;
      if (el > 1e-6 && !isWater(maps.biome[c])) {
        ex /= el; ez /= el;
        const nx = y * ez, ny = z * ex - x * ez, nz = -y * ex;
        const dE = (heightAt(x + ex * eps, y, z + ez * eps) - heightAt(x - ex * eps, y, z - ez * eps)) / metres;
        const dN = (heightAt(x + nx * eps, y + ny * eps, z + nz * eps) - heightAt(x - nx * eps, y - ny * eps, z - nz * eps)) / metres;
        sx = dE * ex + dN * nx; sy = dN * ny; sz = dE * ez + dN * nz;
      }
      half[o] = toHalf(sx); half[o + 1] = toHalf(sy); half[o + 2] = toHalf(sz);
      half[o + 3] = toHalf(sampleAt(maps.rain, x, y, z) / 2500);
    }
    device.queue.writeTexture({ texture: colour, origin: [0, 0, face] }, rgba, { bytesPerRow: N * 4, rowsPerImage: N }, [N, N, 1]);
    device.queue.writeTexture({ texture: shape, origin: [0, 0, face] }, half, { bytesPerRow: S * 8, rowsPerImage: S }, [S, S, 1]);
  }
  return { recipe, colour, shape, climate, n, maps, weather: weatherMaps(maps, (x, y, z) => cellOfDirection(n, x, y, z), (c) => isWater(maps.biome[c])) };
}

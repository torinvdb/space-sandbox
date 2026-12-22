import { landformMap } from './landform.js';

// Loads a baked patch of ground and prepares it for drawing: textures for the
// ground and water, and the plants sorted into squares so only those in view
// are drawn.

export const CHUNK = 80;

export async function loadRegion(device, planet, name) {
  const base = `data/${planet}/regions/${name}`;
  const info = await fetch(`${base}/region.json`).then((r) => r.json());
  const recipe = await fetch(`data/${planet}/recipe.json`).then((r) => r.json());
  const get = async (file, Type) => new Type(await (await fetch(`${base}/${file}`)).arrayBuffer());
  const [heightCm, waterCm, moist, cover, flowMap, temp, place, look] = await Promise.all([
    get(info.files.height, Int32Array), get(info.files.water, Int32Array), get(info.files.moist, Uint8Array), get(info.files.cover, Uint8Array),
    get(info.files.flow, Uint16Array), get(info.files.temp, Int16Array), get(info.files.plantsPlace, Float32Array), get(info.files.plantsLook, Uint8Array),
  ]);
  const n = info.cells, cells = n * n, size = info.sizeM, cellM = info.cellM;
  const height = new Float32Array(cells);
  for (let c = 0; c < cells; c++) height[c] = heightCm[c] / 100;

  // Water level, spread a few cells past the shore so the surface meets the bank cleanly.
  const NONE = -10000;
  let level = new Float32Array(cells);
  for (let c = 0; c < cells; c++) level[c] = waterCm[c] === info.dryValue ? NONE : waterCm[c] / 100;
  const wet = new Uint8Array(cells);
  for (let c = 0; c < cells; c++) wet[c] = level[c] > NONE + 1 ? 1 : 0;
  for (let pass = 0; pass < 10; pass++) {
    const next = level.slice();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = j * n + i;
      if (level[c] > NONE + 1) continue;
      let sum = 0, count = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x = i + di, y = j + dj;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const v = level[y * n + x];
        if (v > NONE + 1) { sum += v; count++; }
      }
      if (count) next[c] = sum / count;
    }
    level = next;
  }

  const normal = new Uint8Array(cells * 4), splatA = new Uint8Array(cells * 4), splatB = new Uint8Array(cells * 4);
  const misc = new Uint8Array(cells * 4), flow = new Uint8Array(cells * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const c = j * n + i, o = c * 4;
    const il = Math.max(0, i - 1), ir = Math.min(n - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(n - 1, j + 1);
    const dE = (height[j * n + ir] - height[j * n + il]) / ((ir - il) * cellM), dN = (height[jr * n + i] - height[jl * n + i]) / ((jr - jl) * cellM);
    const inv = 1 / Math.hypot(dE, dN, 1);
    normal[o] = (-dE * inv * 0.5 + 0.5) * 255; normal[o + 1] = (inv * 0.5 + 0.5) * 255; normal[o + 2] = (dN * inv * 0.5 + 0.5) * 255; normal[o + 3] = cover[c] === 13 ? 255 : 0;
    const k = cover[c];
    const sea = waterCm[c] === 0;
    const kind = k === 0 ? (sea ? 1 : 8) : k;
    if (kind === 2) splatA[o] = 255; else if (kind === 3) splatA[o + 1] = 255; else if (kind === 1) splatA[o + 2] = 255; else if (kind === 4) splatA[o + 3] = 255;
    else if (kind === 5) splatB[o] = 255; else if (kind === 6 || kind === 9) splatB[o + 1] = 255; else if (kind === 7 || kind === 13) splatB[o + 2] = 255;
    else if (kind === 10) { splatB[o + 2] = 190; splatA[o + 2] = 65; } else if (kind === 11) splatA[o + 3] = 255; else if (kind === 12) splatB[o] = 255; else splatB[o + 3] = 255;
    misc[o] = moist[c]; misc[o + 1] = Math.max(0, Math.min(255, temp[c] / 100 * 4 + 100)); misc[o + 2] = Math.min(255, flowMap[c] / 8);
    // Below 255 the ground is volcanic: dark ash and basalt.
    misc[o + 3] = k === 11 || k === 12 ? 0 : 255;
    // Which way the water runs: down the slope of its own surface.
    let fx = 0, fz = 0, speed = 0;
    if (level[c] > NONE + 1) {
      const at = (x, y) => { const v = level[y * n + x]; return v > NONE + 1 ? v : level[c]; };
      const gE = (at(ir, j) - at(il, j)) / ((ir - il) * cellM), gN = (at(i, jr) - at(i, jl)) / ((jr - jl) * cellM);
      const g = Math.hypot(gE, gN);
      if (g > 1e-5 && !sea) { fx = -gE / g; fz = gN / g; speed = Math.min(1, 0.25 + g * 120); }
    }
    flow[o] = (fx * 0.5 + 0.5) * 255; flow[o + 1] = (fz * 0.5 + 0.5) * 255; flow[o + 2] = speed * 255; flow[o + 3] = 255;
  }
  // Smooth the flow field a little, so ripples do not change direction cell by cell.
  for (let pass = 0; pass < 3; pass++) {
    const copy = flow.slice();
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) for (let k = 0; k < 3; k++) {
      const o = (j * n + i) * 4 + k;
      flow[o] = (copy[o] * 2 + copy[o - 4] + copy[o + 4] + copy[o - n * 4] + copy[o + n * 4]) / 6;
    }
  }

  const tex = (format, data, bytes) => {
    const t = device.createTexture({ size: [n, n], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: t }, data, { bytesPerRow: n * bytes }, [n, n]);
    return t;
  };
  const textures = {
    landform: tex('rgba8unorm', landformMap(height, n, cellM), 4),
    height: tex('r32float', height, 4), water: tex('r32float', level, 4), normal: tex('rgba8unorm', normal, 4),
    splatA: tex('rgba8unorm', splatA, 4), splatB: tex('rgba8unorm', splatB, 4), misc: tex('rgba8unorm', misc, 4), flow: tex('rgba8unorm', flow, 4),
  };

  // Plants by square.
  const side = Math.ceil(size / CHUNK);
  const counts = new Uint32Array(side * side);
  const count = look.length / 4;
  const chunkOf = (p) => Math.min(side - 1, Math.max(0, Math.floor((place[p * 4 + 2] + size / 2) / CHUNK))) * side + Math.min(side - 1, Math.max(0, Math.floor((place[p * 4] + size / 2) / CHUNK)));
  for (let p = 0; p < count; p++) counts[chunkOf(p)]++;
  const starts = new Uint32Array(side * side + 1);
  for (let c = 0; c < side * side; c++) starts[c + 1] = starts[c] + counts[c];
  const fill = starts.slice(0, side * side);
  const order = new Uint32Array(count);
  for (let p = 0; p < count; p++) order[fill[chunkOf(p)]++] = p;

  const heightAt = (x, z) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x / size + 0.5) * n - 0.5)), fy = Math.min(n - 1.001, Math.max(0, (0.5 - z / size) * n - 0.5));
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const a = height[j * n + i], b = height[j * n + i + 1], c = height[(j + 1) * n + i], d = height[(j + 1) * n + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const cellAt = (x, z) => Math.min(n - 1, Math.max(0, Math.floor((0.5 - z / size) * n))) * n + Math.min(n - 1, Math.max(0, Math.floor((x / size + 0.5) * n)));
  return { info, recipe, n, size, cellM, height, level, wet, cover, moist, textures, plants: { place, look, count, order, starts, side }, heightAt, cellAt, waterAt: (x, z) => level[cellAt(x, z)] };
}

import { cellOfDirection, colourOf } from './data.js';
import { mineralTints } from './materials.js';
import { heightPNG } from './encode.js';

export function png(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG encoding failed.'))));
}

export function surface(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

export function checkImage(canvas) {
  const thumb = surface(96, 64).getContext('2d');
  thumb.drawImage(canvas, 0, 0, 96, 64);
  const pixels = thumb.getImageData(0, 0, 96, 64).data;
  let min = 765, max = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const value = pixels[i] + pixels[i + 1] + pixels[i + 2];
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (max - min < 10) throw new Error('No visible scene. Wait for loading or switch to Holo.');
}

export async function still() {
  const host = document.querySelector('#stageHost');
  let source = host.querySelector('canvas');
  if (!source) {
    const frame = host.querySelector('iframe:last-of-type')?.contentWindow;
    if (!frame?.__frames || frame.__error || !frame.__view) throw new Error(frame?.__error || 'Scene unavailable. Wait or switch to Holo.');
    source = new Image();
    try { source.src = URL.createObjectURL(await frame.__view.picture()); }
    catch (err) { throw new Error(frame.__error || 'WebGPU capture failed. Switch to Holo or reload the renderer. ' + err.message); }
    await source.decode();
    URL.revokeObjectURL(source.src);
  } else if (!source.sceneReady) throw new Error('Waiting for a Holo scene.');
  const canvas = surface(source.width, source.height);
  canvas.getContext('2d').drawImage(source, 0, 0);
  checkImage(canvas);
  return canvas;
}

const stops = [[-8000, 12, 27, 62], [-2000, 31, 87, 143], [-1, 95, 187, 202],
  [0, 82, 136, 96], [750, 170, 185, 109], [2000, 205, 160, 100], [4000, 137, 84, 68], [8000, 245, 246, 249]];
function relief(m) {
  const j = stops.findIndex(([v]) => v >= m);
  if (j <= 0) return stops[j === 0 ? 0 : stops.length - 1].slice(1);
  const a = stops[j - 1], b = stops[j];
  return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * (m - a[0]) / (b[0] - a[0]));
}

function legend(ctx, width, dry) {
  const y = width / 2;
  ctx.fillStyle = '#101e28';
  ctx.fillRect(0, y, width, 88);
  ctx.fillStyle = '#fff';
  ctx.font = '14px system-ui';
  ctx.fillText(`Elevation (m) above ${dry ? 'median terrain' : 'sea level'}    /    North up    /    360° × 180°`, 20, y + 21);
  const labels = [-8000, -2000, 0, 750, 2000, 4000, 8000];
  for (let i = 0; i < labels.length; i++) {
    const x = 20 + (width - 40) * i / labels.length;
    ctx.fillStyle = `rgb(${relief(labels[i]).join(',')})`;
    ctx.fillRect(x, y + 32, (width - 40) / labels.length + 1, 18);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(labels[i]), x, y + 72);
  }
}

export async function atlas({ id, recipe, elements }, width, type, signal, progress) {
  const base = `data/${id}`;
  async function read(path) {
    const res = await fetch(`${base}/${path}`, { signal });
    if (!res.ok) throw new Error('Terrain unavailable. Bake this world first.');
    return res;
  }
  const manifest = await (await read('manifest.json')).json();
  const n = manifest.faceSize;
  if (!Number.isInteger(n) || n < 1 || n > 1024) throw new Error('Unsupported globe.');
  const maps = {};
  for (const [key, ext, Type] of [['height', 'i16', Int16Array], ['temp', 'i16', Int16Array],
    ['biome', 'u8', Uint8Array], ['flow', 'u16', Uint16Array], ['seabed', 'u8', Uint8Array]]) {
    if (key !== 'height' && type !== 'natural') continue;
    maps[key] = key === 'seabed' && !manifest.maps.seabed ? new Type(6 * n * n)
      : new Type(await (await read(`globe/${key}.${ext}`)).arrayBuffer());
    if (maps[key].length !== 6 * n * n) throw new Error('Incomplete globe data.');
  }
  const tint = Object.fromEntries(Object.entries(mineralTints(elements)).map(([k, rgb]) => [k, rgb.map((v) => v ** (1 / 2.2))]));
  const height = width / 2;
  const canvas = surface(width, height + (type === 'relief' ? 88 : 0));
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const metres = new Int16Array(width * height);
  for (let y = 0; y < height; y++) {
    if (y % 32 === 0) {
      progress(y / height);
      await new Promise((done) => setTimeout(done, 0));
      signal.throwIfAborted();
    }
    const lat = (0.5 - (y + 0.5) / height) * Math.PI;
    const c = Math.cos(lat);
    for (let x = 0; x < width; x++) {
      const lon = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
      const cell = cellOfDirection(n, c * Math.cos(lon), Math.sin(lat), -c * Math.sin(lon));
      const i = y * width + x;
      const m = metres[i] = maps.height[cell];
      const rgb = type === 'natural' ? colourOf(maps, recipe, cell, true, tint)
        : type === 'relief' ? relief(m) : Array(3).fill(128 + m / 64);
      image.data.set(rgb, 4 * i);
      image.data[4 * i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  if (type === 'relief') legend(ctx, width, !recipe.oceanFraction);
  const blob = type === 'height' ? await heightPNG(width, height, metres) : await png(canvas);
  return { canvas, blob };
}

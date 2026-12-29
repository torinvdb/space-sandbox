// What a full-screen viewer shares with the studio page around it. The studio sets embed=1,
// calls window.__view, and hears back through messages on the same origin.

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const embedded = typeof window !== 'undefined' && params.get('embed') === '1' && window.parent !== window;

/** Tells the studio that something happened in this view. */
export function tell(type, data = {}) {
  if (embedded) window.parent.postMessage({ from: 'space-sandbox', type, ...data }, location.origin);
}

/** Hides this page's own panels, since the studio shows the same controls beside the view. */
export function hidePanels(ids) {
  if (!embedded) return;
  document.documentElement.classList.add('embedded');
  for (const id of ids) document.getElementById(id).style.display = 'none';
}

/**
 * Detail presets control both render resolution (`scale`) and scene geometry/shader budgets
 * (`lod` for plant/tree swap distances, `quality` for cloud raymarching, `grass`/`clutter`
 * reach, and `relief` for the close-up ground mesh).
 */
export const DETAIL_PRESETS = {
  full: { scale: 1, lod: 1, quality: 1, grass: 1, clutter: 1, far: 1, relief: true },
  balanced: { scale: 0.75, lod: 0.68, quality: 0.75, grass: 0.72, clutter: 0.7, far: 0.8, relief: true },
  fast: { scale: 0.5, lod: 0.30, quality: 0.5, grass: 0.40, clutter: 0, far: 0.55, relief: false },
};

const isPreset = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(DETAIL_PRESETS, v);
const posNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Pure resolver for render/LOD/quality settings from a preset name and optional URL parameters. */
export function resolveDetail(presetName, query = params) {
  const name = isPreset(presetName) ? presetName : 'full';
  const base = DETAIL_PRESETS[name];
  const scale = posNum(query.get('scale')) ?? base.scale;
  // Plant LOD distance uses its own `lod` param so `?detail=fast` never turns it into NaN.
  // A numeric `?detail=0.6` is still honoured for backwards compatibility.
  const lod = posNum(query.get('lod')) ?? (!isPreset(query.get('detail')) ? posNum(query.get('detail')) : null) ?? base.lod;
  const quality = posNum(query.get('quality')) ?? base.quality;
  return { name, scale, lod, quality, grass: base.grass, clutter: base.clutter, far: base.far, relief: base.relief };
}

/** Remembers the detail chosen for this kind of view on this machine. */
export function keepDetail(kind) {
  const el = document.getElementById('detail'), key = `detail-${kind}`;
  if (!el) return null;
  const fromUrl = params.get('detail');
  const fromStore = localStorage.getItem(key);
  const fallback = kind === 'ground' && params.get('offscreen') !== '1' ? 'balanced' : 'full';
  el.value = isPreset(fromUrl) ? fromUrl : isPreset(fromStore) ? fromStore : fallback;
  el.addEventListener('change', () => localStorage.setItem(key, el.value));
  return el;
}

/** Active detail preset name ('full', 'balanced', or 'fast'). */
export function detailName() {
  const v = document.getElementById('detail')?.value;
  return isPreset(v) ? v : isPreset(params.get('detail')) ? params.get('detail') : 'full';
}

/** Active resolved detail profile for the current frame. */
export function detailProfile() {
  return resolveDetail(detailName(), params);
}

/** Share of the screen's pixels to draw, along each side. scale in the address wins over the control. */
export function renderScale() {
  return detailProfile().scale;
}

/** Plant/tree LOD distance multiplier. `lod` in the address wins; never NaN when `detail=fast`. */
export function lodScale() {
  return detailProfile().lod;
}

/** Cloud/shader quality multiplier. `quality` in the address wins over the preset. */
export function qualityScale() {
  return detailProfile().quality;
}

let resting = false, waiting = null;
/** Holds a viewer on its last picture, so that the next one has the graphics card to itself while it loads. */
export function rest(on) {
  resting = on;
  if (!on && waiting) { requestAnimationFrame(waiting); waiting = null; }
}
export function nextFrame(frame) {
  if (resting) waiting = frame; else requestAnimationFrame(frame);
}

let readCache = null;
/** Reads an rgba8 texture back into a tightly packed Uint8Array, reusing the staging buffer across frames. */
export async function textureToRgba(device, texture) {
  const { width, height } = texture, rowBytes = Math.ceil((width * 4) / 256) * 256, bytes = rowBytes * height;
  if (!readCache || readCache.device !== device || readCache.bytes !== bytes) {
    readCache?.buffer.destroy();
    readCache = { device, bytes, buffer: device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), out: new Uint8Array(width * height * 4) };
  }
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture }, { buffer: readCache.buffer, bytesPerRow: rowBytes }, [width, height]);
  device.queue.submit([encoder.finish()]);
  await readCache.buffer.mapAsync(GPUMapMode.READ);
  const raw = new Uint8Array(readCache.buffer.getMappedRange()), out = readCache.out;
  if (rowBytes === width * 4) out.set(raw);
  else for (let y = 0; y < height; y++) out.set(raw.subarray(y * rowBytes, y * rowBytes + width * 4), y * width * 4);
  readCache.buffer.unmap();
  return { data: out, width, height };
}

/** Reads an rgba8 texture back into a canvas. The canvas on screen cannot be read reliably. */
export async function textureToCanvas(device, texture) {
  const { data, width, height } = await textureToRgba(device, texture);
  const image = new ImageData(new Uint8ClampedArray(data.buffer.slice(0)), width, height);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').putImageData(image, 0, 0);
  return canvas;
}

/** Exposes zero-PNG binary RGBA frame streaming to a local HTTP collector (for direct FFmpeg NVENC encoding). */
export function offerStream(readRgba) {
  window.__streamFrame = async (url) => {
    const { data, width, height } = await readRgba();
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-width': String(width), 'x-height': String(height) }, body: data });
    if (!res.ok) throw new Error(`Frame stream failed: ${res.status}`);
    return { width, height };
  };
}

/** Offers one way to draw the current view into a canvas as a data URL and as a file. */
export function offerPictures(draw) {
  window.__capture = async () => (await draw()).toDataURL('image/png');
  return async () => {
    const canvas = await draw();
    return new Promise((done, failed) => canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error('The picture came out empty.'))), 'image/png'));
  };
}

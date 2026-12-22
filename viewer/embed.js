// What a full-screen viewer shares with the studio page around it. The studio sets embed=1,
// calls window.__view, and hears back through messages on the same origin.

const params = new URLSearchParams(location.search);
export const embedded = params.get('embed') === '1' && window.parent !== window;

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

const DETAIL = { full: 1, balanced: 0.75, fast: 0.5 };
/** Remembers the detail chosen for this kind of view on this machine. */
export function keepDetail(kind) {
  const el = document.getElementById('detail'), key = `detail-${kind}`;
  el.value = params.get('detail') ?? localStorage.getItem(key) ?? (kind === 'ground' && params.get('offscreen') !== '1' ? 'balanced' : 'full');
  if (!el.value) el.value = 'full';
  el.addEventListener('change', () => localStorage.setItem(key, el.value));
}
/** Share of the screen's pixels to draw, along each side. scale in the address wins over the control. */
export function renderScale() {
  if (params.has('scale')) return Number(params.get('scale'));
  return DETAIL[document.getElementById('detail')?.value] ?? 1;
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

/** Reads an rgba8 texture back into a canvas. The canvas on screen cannot be read reliably. */
export async function textureToCanvas(device, texture) {
  const { width, height } = texture, rowBytes = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({ size: rowBytes * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: rowBytes }, [width, height]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const raw = new Uint8Array(buffer.getMappedRange()), image = new ImageData(width, height);
  for (let y = 0; y < height; y++) image.data.set(raw.subarray(y * rowBytes, y * rowBytes + width * 4), y * width * 4);
  buffer.destroy();
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').putImageData(image, 0, 0);
  return canvas;
}

/** Offers one way to draw the current view into a canvas as a data URL and as a file. */
export function offerPictures(draw) {
  window.__capture = async () => (await draw()).toDataURL('image/png');
  return async () => {
    const canvas = await draw();
    return new Promise((done, failed) => canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error('The picture came out empty.'))), 'image/png'));
  };
}

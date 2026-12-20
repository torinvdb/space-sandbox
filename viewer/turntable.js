import { createHolo, loadHoloMap } from './holo.js';
import { surface, checkImage, png } from './atlas.js';
import { zip } from './encode.js';

const fps = 12, count = 48;
const config = (width) => ({ codec: 'vp8', width, height: width * 9 / 16, framerate: fps, bitrate: width * 3200 });
export async function canEncode(width) {
  try { return (await VideoEncoder.isConfigSupported(config(width))).supported; }
  catch { return false; }
}

// A single short WebM cluster, millisecond timestamps and one VP8 video track.
// The encoder supplies complete frames. No audio, seeking index or external muxer.
const octets = (...n) => new Uint8Array(n);
const u16 = (n) => octets(n >>> 8, n);
const u32 = (n) => octets(n >>> 24, n >>> 16, n >>> 8, n);
function element(id, ...data) {
  const body = new Blob(data);
  if (body.size >= 0x0fffffff) throw new Error('Video too large.');
  const tag = u32(id);
  return new Blob([tag.subarray(tag.findIndex((x) => x !== 0)), u32(0x10000000 + body.size), body]);
}
function webm(width, height, blocks) {
  if (blocks.length !== count) throw new Error('Missing video frames. Try the PNG sequence.');
  const header = element(0x1a45dfa3, element(0x4286, octets(1)), element(0x42f7, octets(1)),
    element(0x42f2, octets(4)), element(0x42f3, octets(8)), element(0x4282, 'webm'),
    element(0x4287, octets(2)), element(0x4285, octets(2)));
  const duration = new DataView(new ArrayBuffer(8));
  duration.setFloat64(0, count * 1000 / fps);
  const info = element(0x1549a966, element(0x2ad7b1, u32(1000000)), element(0x4489, duration),
    element(0x4d80, 'Space Sandbox'), element(0x5741, 'Space Sandbox'));
  const tracks = element(0x1654ae6b, element(0xae, element(0xd7, octets(1)), element(0x73c5, octets(1)),
    element(0x83, octets(1)), element(0x86, 'V_VP8'), element(0x23e383, u32(Math.round(1e9 / fps))),
    element(0xe0, element(0xb0, u16(width)), element(0xba, u16(height)))));
  const cluster = element(0x1f43b675, element(0xe7, octets(0)), ...blocks);
  return new Blob([header, element(0x18538067, info, tracks, cluster)], { type: 'video/webm' });
}

export async function turntable(item, width, movie, signal, progress) {
  const { height } = config(width);
  const source = surface(width, height), canvas = surface(width, height);
  const ctx = canvas.getContext('2d');
  const scene = item.scene();
  if (scene.kind === 'planet') {
    scene.map = await loadHoloMap(item.globe.id, item.globe.version);
    if (!scene.map) throw new Error('Bake this planet first.');
  }
  const table = createHolo(source, { manual: true, interactive: false });
  const files = [], blocks = [];
  let encoder, failure;
  try {
    table.set(scene);
    if (movie) {
      encoder = new VideoEncoder({
        error: (err) => { failure = err; },
        output: (chunk) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          blocks.push(element(0xa3, octets(0x81), u16(Math.round(chunk.timestamp / 1000)),
            octets(chunk.type === 'key' ? 0x80 : 0), data));
        },
      });
      encoder.configure(config(width));
    }
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      if (failure) throw failure;
      const angle = Math.PI * 2 * i / count;
      if (scene.kind === 'planet') table.spin = angle;
      else table.yaw = angle - 0.35;
      table.draw(table.t0);
      ctx.fillStyle = '#03121c';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source, 0, 0);
      checkImage(canvas);
      if (encoder) {
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps) });
        try { encoder.encode(frame, { keyFrame: i % fps === 0 }); } finally { frame.close(); }
        if (encoder.encodeQueueSize > 4) await encoder.flush();
      } else {
        files.push({ name: `${item.recipe.id}-${String(i).padStart(4, '0')}.png`, blob: await png(canvas) });
      }
      progress((i + 1) / count);
      await new Promise((done) => setTimeout(done, 0));
    }
    if (encoder) await encoder.flush();
    signal.throwIfAborted();
    return { canvas, blob: encoder ? webm(width, height, blocks) : await zip(files, signal) };
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close();
    table.destroy();
  }
}

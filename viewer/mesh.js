// Models on the graphics card. Corners that are the same in every respect are kept once and
// shared through an index, so the card moves each point of a plant once, not up to six times.
import { VERTEX_FLOATS } from './flora.js';

/** data: triangles, VERTEX_FLOATS numbers a corner. Returns the distinct corners and an index into them. */
export function weld(data) {
  const n = data.length / VERTEX_FLOATS, bits = new Uint32Array(data.buffer, data.byteOffset, data.length);
  let size = 16; while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), index = new Uint32Array(n), kept = new Uint32Array(data.length);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const from = i * VERTEX_FLOATS;
    let h = 0x811c9dc5;
    for (let k = 0; k < VERTEX_FLOATS; k++) h = Math.imul(h ^ bits[from + k], 0x01000193) ^ (h >>> 15);
    let slot = (h >>> 0) & (size - 1);
    for (;;) {
      const at = table[slot];
      if (at < 0) { table[slot] = count; kept.set(bits.subarray(from, from + VERTEX_FLOATS), count * VERTEX_FLOATS); index[i] = count++; break; }
      let same = true;
      for (let k = 0; k < VERTEX_FLOATS && same; k++) same = kept[at * VERTEX_FLOATS + k] === bits[from + k];
      if (same) { index[i] = at; break; }
      slot = (slot + 1) & (size - 1);
    }
  }
  return { vertices: new Float32Array(kept.buffer.slice(0, count * VERTEX_FLOATS * 4)), index };
}

/** Puts a model on the card. */
export function uploadMesh(device, data) {
  const { vertices, index } = weld(data);
  const put = (values, usage) => { const b = device.createBuffer({ size: values.byteLength, usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, values); return b; };
  return { buffer: put(vertices, GPUBufferUsage.VERTEX), index: put(index, GPUBufferUsage.INDEX), count: index.length, corners: vertices.length / VERTEX_FLOATS, triangles: index.length / 3 };
}

/** Draws some copies of a model. The instances must already be set as vertex buffer 1. */
export function drawMesh(pass, model, copies, first) {
  pass.setVertexBuffer(0, model.buffer); pass.setIndexBuffer(model.index, 'uint32'); pass.drawIndexed(model.count, copies, 0, 0, first);
}

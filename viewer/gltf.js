// Minimal zero-dependency glTF 2.0 binary (.glb) exporter for creatures and procedural models.
// Runs in both the browser studio and the Node.js command line.
// Spec: Khronos Group glTF 2.0 (2021).
import { VERTEX_FLOATS } from './flora.js';
import { weld } from './mesh.js';

const pad4 = (n) => (n + 3) & ~3;

/**
 * Packs a procedural mesh (VERTEX_FLOATS floats per corner) into a spec-compliant glTF 2.0
 * binary (.glb) buffer with positions (in metres, +Y up), smooth normals, UVs, and linear vertex colours.
 */
export function exportGlb(data, { name = 'creature', scale = 1 } = {}) {
  const { vertices, index } = weld(data);
  const count = vertices.length / VERTEX_FLOATS;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const col = new Float32Array(count * 3);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const o = i * VERTEX_FLOATS;
    const px = vertices[o] * scale, py = vertices[o + 1] * scale, pz = vertices[o + 2] * scale;
    pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
    if (px < min[0]) min[0] = px; if (py < min[1]) min[1] = py; if (pz < min[2]) min[2] = pz;
    if (px > max[0]) max[0] = px; if (py > max[1]) max[1] = py; if (pz > max[2]) max[2] = pz;
    let nx = vertices[o + 3], ny = vertices[o + 4], nz = vertices[o + 5];
    const nl = Math.hypot(nx, ny, nz) || 1;
    nrm[i * 3] = nx / nl; nrm[i * 3 + 1] = ny / nl; nrm[i * 3 + 2] = nz / nl;
    uv[i * 2] = vertices[o + 6]; uv[i * 2 + 1] = vertices[o + 7];
    // Clamp emissive (>1) linear vertex colours into [0, 1] for standard PBR viewers.
    col[i * 3] = Math.max(0, Math.min(1, vertices[o + 8]));
    col[i * 3 + 1] = Math.max(0, Math.min(1, vertices[o + 9]));
    col[i * 3 + 2] = Math.max(0, Math.min(1, vertices[o + 10]));
  }
  const idx = new Uint32Array(index);
  const chunks = [pos, nrm, uv, col, idx];
  const offsets = [];
  let binLen = 0;
  for (const arr of chunks) { offsets.push(binLen); binLen += pad4(arr.byteLength); }
  const bin = new Uint8Array(binLen);
  chunks.forEach((arr, i) => bin.set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), offsets[i]));

  const gltf = {
    asset: { version: '2.0', generator: 'space-sandbox' },
    scene: 0,
    scenes: [{ name, nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    materials: [{
      name: `${name}-material`,
      doubleSided: true,
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.72 },
    }],
    meshes: [{
      name,
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, COLOR_0: 3 },
        indices: 4,
        material: 0,
      }],
    }],
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: pos.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[1], byteLength: nrm.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[2], byteLength: uv.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[3], byteLength: col.byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[4], byteLength: idx.byteLength, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: count ? min : [0, 0, 0], max: count ? max : [0, 0, 0] },
      { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count, type: 'VEC2' },
      { bufferView: 3, componentType: 5126, count, type: 'VEC3' },
      { bufferView: 4, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = pad4(jsonBytes.length);
  const total = 12 + 8 + jsonPad + 8 + binLen;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  // Header: magic "glTF", version 2, total byte length.
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  // Chunk 0: JSON (padded with spaces 0x20).
  view.setUint32(12, jsonPad, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  for (let i = jsonBytes.length; i < jsonPad; i++) out[20 + i] = 0x20;
  // Chunk 1: BIN.
  const binHeader = 20 + jsonPad;
  view.setUint32(binHeader, binLen, true);
  view.setUint32(binHeader + 4, 0x004e4942, true);
  out.set(bin, binHeader + 8);
  return out;
}

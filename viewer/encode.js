// Binary writers for a metre-accurate grayscale PNG and a store-only ZIP.
const bytes = (...values) => new Uint8Array(values);
const ascii = (s) => new TextEncoder().encode(s);
const be32 = (v) => bytes(v >>> 24, v >>> 16, v >>> 8, v);
const le32 = (v) => be32(v).reverse();
const le16 = (v) => bytes(v, v >>> 8);
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});
function crc32(...parts) {
  let c = -1;
  for (const part of parts) for (const b of part) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return ~c;
}

export async function heightPNG(width, height, metres) {
  const stride = width * 2 + 1;
  const raw = new Uint8Array(stride * height); // Filter byte 0 at each row start.
  const view = new DataView(raw.buffer);
  for (let i = 0; i < metres.length; i++) view.setUint16(2 * i + 1 + Math.floor(i / width), metres[i] + 32768);
  const compressed = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const data = new Uint8Array(await new Response(compressed).arrayBuffer());
  const chunk = (name, payload) => [be32(payload.length), ascii(name), payload, be32(crc32(ascii(name), payload))];
  return new Blob([bytes(137, 80, 78, 71, 13, 10, 26, 10),
    ...chunk('IHDR', bytes(...be32(width), ...be32(height), 16, 0, 0, 0, 0)),
    ...chunk('IDAT', data), ...chunk('IEND', bytes())], { type: 'image/png' });
}

// Names are generated locally. Each entry is an already compressed PNG.
export async function zip(files, signal) {
  const parts = [], index = [];
  let offset = 0;
  for (const { name, blob } of files) {
    signal.throwIfAborted();
    const path = ascii(name);
    const common = [le16(20), le16(0), le16(0), le16(0), le16(33),
      le32(crc32(new Uint8Array(await blob.arrayBuffer()))), le32(blob.size), le32(blob.size), le16(path.length), le16(0)];
    parts.push(le32(0x04034b50), ...common, path, blob);
    index.push(le32(0x02014b50), le16(20), ...common, le16(0), le16(0), le16(0), le32(0), le32(offset), path);
    offset += 30 + path.length + blob.size;
  }
  const directory = new Blob(index);
  return new Blob([...parts, directory, le32(0x06054b50), le32(0), le16(files.length), le16(files.length),
    le32(directory.size), le32(offset), le16(0)], { type: 'application/zip' });
}

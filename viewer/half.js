// 16-bit floats for textures.
const one = new Float32Array(1), bits = new Uint32Array(one.buffer);

export function toHalf(value) {
  one[0] = value;
  const x = bits[0], sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 112, frac = x & 0x7fffff;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | (frac >>> 13);
}

export function toHalfArray(values) {
  const out = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = toHalf(values[i]);
  return out;
}

// Integer hashing and seeded random numbers.
// Only integer maths is used, so results are identical on every machine.
// Mixer: lowbias32 by Chris Wellons (public domain). See REFERENCES.md.

export function mix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** FNV-1a over the UTF-16 code units of a string. */
export function seedFromString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return mix32(h);
}

export function hash3(seed: number, x: number, y: number, z: number): number {
  let h = mix32(seed ^ 0x9e3779b9);
  h = mix32((h + Math.imul(x | 0, 0x85ebca6b)) | 0);
  h = mix32((h + Math.imul(y | 0, 0xc2b2ae35)) | 0);
  h = mix32((h + Math.imul(z | 0, 0x27d4eb2f)) | 0);
  return h;
}

/** A numbered stream of values in [0, 1) for one seed. */
export function rand01(seed: number, index: number, channel = 0): number {
  return hash3(seed, index, channel, 0x51ed) / 4294967296;
}

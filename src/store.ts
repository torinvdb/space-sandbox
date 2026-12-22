// Reading and writing a baked planet on disk.
//
//   <out>/recipe.json          the full recipe, defaults filled in
//   <out>/globe/height.i16     metres, little-endian, six faces in order
//   <out>/globe/temp.i16       hundredths of a degree Celsius
//   <out>/globe/rain.u16       millimetres a year
//   <out>/globe/biome.u8       index into the biome list
//   <out>/globe/plate.u8       plate number
//   <out>/globe/swing.i16, flow.u16, region.u16   seasons, rivers, land masses
//   <out>/globe/seabed.u8      index into the seabed list
//   <out>/globe/landform.u8    index into the landform list
//   <out>/manifest.json        resolution, formats and a SHA-256 of every map
//   <out>/metrics.json         the numbers file
//   <out>/sheet.png            the check sheet

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIOMES, SEABEDS, type Globe } from './core/globe.ts';
import { LANDFORMS } from './core/landforms.ts';
import type { Recipe } from './recipe.ts';

export const FORMAT_VERSION = 1;
const MAPS = ['height', 'temp', 'swing', 'rain', 'biome', 'plate', 'flow', 'region', 'seabed', 'landform'] as const;
const EXT: Record<string, string> = { height: 'i16', temp: 'i16', swing: 'i16', rain: 'u16', biome: 'u8', plate: 'u8', flow: 'u16', region: 'u16', seabed: 'u8', landform: 'u8' };

function bytesOf(array: ArrayBufferView): Buffer {
  // Typed arrays are little-endian on every platform Node runs on.
  return Buffer.from(array.buffer, array.byteOffset, array.byteLength);
}

export function hashGlobe(globe: Globe): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const name of MAPS) hashes[name] = createHash('sha256').update(bytesOf(globe[name])).digest('hex');
  return hashes;
}

export interface Manifest {
  formatVersion: number;
  faceSize: number;
  faces: 6;
  byteOrder: 'little-endian';
  biomes: readonly string[];
  seabeds: readonly string[];
  landforms: readonly string[];
  maps: Record<string, { file: string; type: string; unit: string; sha256: string }>;
}

const UNITS: Record<string, string> = {
  height: 'metres above sea level, or above the median surface on a dry world',
  temp: 'yearly mean, hundredths of a degree Celsius',
  swing: 'half the summer to winter gap, hundredths of a degree Celsius',
  rain: 'millimetres a year',
  biome: 'index into biomes',
  plate: 'plate number',
  flow: 'square root of the drained area, in km',
  region: 'land mass number, largest first from 1; 0 is sea',
  seabed: 'index into seabeds; 0 is land',
  landform: 'index into landforms; 0 is sea',
};

export function writeGlobe(dir: string, recipe: Recipe, globe: Globe): Manifest {
  mkdirSync(join(dir, 'globe'), { recursive: true });
  const hashes = hashGlobe(globe);
  const maps: Manifest['maps'] = {};
  for (const name of MAPS) {
    const file = `globe/${name}.${EXT[name]}`;
    writeFileSync(join(dir, file), bytesOf(globe[name]));
    maps[name] = { file, type: EXT[name], unit: UNITS[name], sha256: hashes[name] };
  }
  const manifest: Manifest = { formatVersion: FORMAT_VERSION, faceSize: globe.n, faces: 6, byteOrder: 'little-endian', biomes: BIOMES, seabeds: SEABEDS, landforms: LANDFORMS, maps };
  writeFileSync(join(dir, 'recipe.json'), JSON.stringify(recipe, null, 2) + '\n');
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

export function readManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
}

export function readGlobe(dir: string): Globe {
  const manifest = readManifest(dir);
  const load = (name: string) => {
    const buf = readFileSync(join(dir, manifest.maps[name].file));
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  };
  return {
    n: manifest.faceSize,
    height: new Int16Array(load('height')),
    temp: new Int16Array(load('temp')),
    swing: new Int16Array(load('swing')),
    rain: new Uint16Array(load('rain')),
    biome: new Uint8Array(load('biome')),
    plate: new Uint8Array(load('plate')),
    flow: new Uint16Array(load('flow')),
    region: new Uint16Array(load('region')),
    seabed: manifest.maps.seabed ? new Uint8Array(load('seabed')) : new Uint8Array(6 * manifest.faceSize * manifest.faceSize),
    // Globes baked before landforms were added read as all plain.
    landform: manifest.maps.landform ? new Uint8Array(load('landform')) : new Uint8Array(6 * manifest.faceSize * manifest.faceSize).fill(1),
  };
}

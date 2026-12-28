// Reading and writing a baked patch of ground.
//
//   <planet>/regions/<name>/region.json    where it is, what it holds, a SHA-256 of every file
//   .../height.i32   ground height, centimetres       .../water.i32  water surface, centimetres, or the dry value
//   .../moist.u8     soil moisture 0 to 255           .../cover.u8   index into covers
//   .../flow.u16     square root of drained area, m   .../temp.i16   hundredths of a degree Celsius
//   .../plants.f32   x, y, z, scale per plant         .../plants.u8  kind, variant, turn, tint per plant
//   .../sheet.png    the check sheet
//   .../country-0.*  the land around the patch, three maps from near to far, with one
//                    value per corner: surface height (i32, cm), cover, moisture and
//                    water depth (u8). "country" in region.json gives their sizes.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIOMES, SEABEDS } from './core/globe.ts';
import type { CountryLevel, Fit } from './core/country.ts';
import { LANDFORMS } from './core/landforms.ts';
import { PLANT_KINDS } from './core/plants.ts';
import { COVERS, DRY, type Region } from './core/region.ts';

const FILES = { height: 'height.i32', water: 'water.i32', moist: 'moist.u8', cover: 'cover.u8', flow: 'flow.u16', temp: 'temp.i16' } as const;

function bytesOf(array: ArrayBufferView): Buffer {
  return Buffer.from(array.buffer, array.byteOffset, array.byteLength);
}

export function hashRegion(region: Region): Record<string, string> {
  const out: Record<string, string> = {};
  const sha = (a: ArrayBufferView) => createHash('sha256').update(bytesOf(a)).digest('hex');
  for (const name of Object.keys(FILES) as (keyof typeof FILES)[]) out[name] = sha(region[name]);
  out.plantsPlace = sha(region.plants.place);
  out.plantsLook = sha(region.plants.look);
  return out;
}

export interface RegionInfo {
  formatVersion: 1;
  name: string;
  centre: { latDeg: number; lonDeg: number; direction: [number, number, number] };
  sizeM: number; cells: number; cellM: number; dryValue: number;
  axes: string;
  covers: readonly string[]; plantKinds: readonly string[];
  setting: Region['setting'] & { biomeName: string; seabedName: string; landformName: string };
  numbers: Record<string, unknown>;
  files: Record<string, string>;
  sha256: Record<string, string>;
  country?: CountryInfo[];
}

export interface CountryInfo { cells: number; sizeM: number; inner: number; files: { height: string; cover: string; moist: string; deep: string } }

export function measureRegion(region: Region): Record<string, unknown> {
  const cells = region.n * region.n;
  let lo = Infinity, hi = -Infinity, wet = 0, sea = 0, steep = 0;
  const coverShare = new Array<number>(COVERS.length).fill(0);
  for (let c = 0; c < cells; c++) {
    const h = region.height[c] / 100;
    if (h < lo) lo = h; if (h > hi) hi = h;
    coverShare[region.cover[c]]++;
    if (region.water[c] !== DRY) { wet++; if (region.water[c] === 0) sea++; }
    if (region.cover[c] === 5 || region.cover[c] === 6) steep++;
  }
  const share = (v: number) => Math.round((v / cells) * 1000) / 1000;
  const covers: Record<string, number> = {};
  COVERS.forEach((name, i) => { if (coverShare[i]) covers[name] = share(coverShare[i]); });
  const plants: Record<string, number> = {};
  PLANT_KINDS.forEach((name, i) => { if (region.plants.byKind[i]) plants[name] = region.plants.byKind[i]; });
  const ha = (region.sizeM * region.sizeM) / 10000;
  const trees = region.plants.byKind.slice(0, 7).reduce((a, b) => a + b, 0);
  return {
    lowestM: Math.round(lo), highestM: Math.round(hi), reliefM: Math.round(hi - lo),
    waterShare: share(wet), seaShare: share(sea), freshWaterShare: share(wet - sea), steepShare: share(steep),
    covers, plantCount: region.plants.count, treesPerHectare: Math.round((trees / ha) * 10) / 10, plants,
  };
}

export function writeRegion(dir: string, name: string, centre: RegionInfo['centre'], region: Region): RegionInfo {
  mkdirSync(dir, { recursive: true });
  for (const key of Object.keys(FILES) as (keyof typeof FILES)[]) writeFileSync(join(dir, FILES[key]), bytesOf(region[key]));
  writeFileSync(join(dir, 'plants.f32'), bytesOf(region.plants.place));
  writeFileSync(join(dir, 'plants.u8'), bytesOf(region.plants.look));
  const info: RegionInfo = {
    formatVersion: 1, name, centre, sizeM: region.sizeM, cells: region.n, cellM: region.cellM, dryValue: DRY,
    axes: 'Maps: row 0 is the south edge, column 0 the west edge. Plants: x east, y up, z south, metres from the centre.',
    covers: COVERS, plantKinds: PLANT_KINDS,
    setting: { ...region.setting, biomeName: BIOMES[region.setting.biome], seabedName: SEABEDS[region.setting.seabed], landformName: LANDFORMS[region.setting.landform] },
    numbers: measureRegion(region),
    files: { ...FILES, plantsPlace: 'plants.f32', plantsLook: 'plants.u8' },
    sha256: hashRegion(region),
  };
  writeFileSync(join(dir, 'region.json'), JSON.stringify(info, null, 2) + '\n');
  return info;
}

export function readRegionInfo(dir: string): RegionInfo {
  return JSON.parse(readFileSync(join(dir, 'region.json'), 'utf8')) as RegionInfo;
}

/** Writes the land around a patch beside it, and lists it in its region.json. */
export function writeCountry(dir: string, levels: CountryLevel[]): RegionInfo {
  const info = readRegionInfo(dir);
  info.country = levels.map((level, i) => {
    const files = { height: `country-${i}.i32`, cover: `country-${i}-cover.u8`, moist: `country-${i}-moist.u8`, deep: `country-${i}-deep.u8` };
    for (const key of Object.keys(files) as (keyof typeof files)[]) writeFileSync(join(dir, files[key]), bytesOf(level[key]));
    return { cells: level.cells, sizeM: level.sizeM, inner: level.inner, files };
  });
  writeFileSync(join(dir, 'region.json'), JSON.stringify(info, null, 2) + '\n');
  return info;
}

/** The maps of a baked patch that the land around it is fitted to. */
export function readFit(dir: string): Fit {
  const info = readRegionInfo(dir);
  const read = (file: string) => { const b = readFileSync(join(dir, file)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
  return { n: info.cells, sizeM: info.sizeM, height: new Int32Array(read(FILES.height)), water: new Int32Array(read(FILES.water)), flow: new Uint16Array(read(FILES.flow)), setting: info.setting };
}

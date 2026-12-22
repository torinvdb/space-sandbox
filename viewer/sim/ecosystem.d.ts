import type { Forest, ForestReport, Land, Plants } from './forest.js';
import type { Climate, Wildlife, WildlifeReport } from './wildlife.js';
export { SPECIES } from './wildlife.js';
export const YEAR: number;
export interface Year { year: number; trees: number; leafArea: number; burntHa: number; rain: number; grass: number; animals: number[]; coat: number[]; legs: number[]; massKg: number[] }
export interface Ecosystem {
  day: number; readonly year: number; warming: number; forest: Forest; wildlife: Wildlife | null; fires: number; burntHa: number; forestStep: number;
  log: { year: number; text: string }[]; years: Year[]; climate(day?: number): Climate; dryness(day?: number): number;
  ignite(x: number, z: number, dry?: number, wind?: [number, number]): boolean; advance(days: number, stepDays?: number): Ecosystem;
  measure(): { year: number; fires: number; burntHa: number; forest: ForestReport; wildlife: WildlifeReport | null };
}
export function makeEcosystem(o: { land: Land; setting: object; plants: Plants; latDeg?: number; seed?: number; warming?: number }): Ecosystem;
export function landOf(info: { cells: number; cellM: number; sizeM: number; dryValue: number }, maps: { heightCm: Int32Array; waterCm: Int32Array; moist: Uint8Array; cover: Uint8Array; temp: Int16Array }): Land;

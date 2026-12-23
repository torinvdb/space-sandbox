export const DEAD: number;
export const LOG: number;
export const STUMP: number;
export const SAPLING: number;
export const TREES: { name: string; tall: number; lives: number }[];
export interface Land { n: number; cellM: number; sizeM: number; height: Float32Array; cover: Uint8Array; moist: Uint8Array; temp: Float32Array; wet: Uint8Array; deep?: Float32Array }
export interface Plants { place: Float32Array; look: Uint8Array; count: number }
export interface Log { x: number; y: number; z: number; scale: number; turn: number; kind: number; left: number; tint: number }
export interface ForestReport { trees: number; logs: number; byKind: number[]; leafArea: number; tallestM: number }
export interface Fire { when: Float32Array; burnt: number[] | Uint32Array; hectares: number }
export interface Forest {
  count: number; side: number; fside: number; since: Float32Array; shade: Float32Array; logs: Log[];
  T: Record<'x' | 'y' | 'z' | 'size' | 'full' | 'age' | 'kind', ArrayLike<number>>;
  step(dtYears: number, warming?: number, yearRain?: number): void;
  ignite(x: number, z: number, dry: number, wind: [number, number]): Fire | null;
  burn(list: number[]): number; measure(): ForestReport; plants(): Plants;
}
/** Share of dead wood lost a year, from mean temperature and ground moisture (0 to 1). */
export function rotRate(celsius: number, damp: number): number;
/** Look of dead wood from the share left: 0 sound, 1 mossy, 2 falling apart. */
export function rotStage(left: number): number;
export function stream(seed: number): () => number;
export function seedOf(text: string | number): number;
export function wetness(rainMm: number, celsius: number): number;
export function suits(kind: number, celsius: number, swing: number, wet: number): number;
export function lightAnswer(light: number, tolerant: boolean | number): number;
export function makeForest(land: Land, climate: { rainMm: number; swingC: number }, plants: Plants, seed: number): Forest;

export interface Wood { density: number; kinds: { kind: number; share: number; size: number }[] }
export interface Level { cells: number; side: number; cellM: number; sizeM: number; cover: Uint8Array; deep: Uint8Array; height: Float32Array }
export function countryHeight(levels: Level[], x: number, z: number): number | null;
export function groveOf(level: Level, woods: Map<number, Wood>, half: number, gx: number, gz: number, thin?: number): number[][];

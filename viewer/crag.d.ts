export const CRAG_LODS: { side: number; reach: number }[];
export const CRAG_MOST: number;
export const CRAG_WGSL: string;
export function cragCells(height: ArrayLike<number>, n: number, size: number, step?: number): Float32Array;
export function pickCrags(cells: Float32Array, eye: number[], fwd: number[]): { data: Float32Array; ranges: [number, number][] };
export function gridIndex(side: number): Uint32Array;

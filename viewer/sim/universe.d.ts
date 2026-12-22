export const SUN_RADIUS: number;
export const PITCH: number;
export function layStars(options?: { seed?: number; perShell?: number; shells?: number }): Float32Array;
export function layClusters(options?: { seed?: number; count?: number }): Float32Array;
export function layGalaxies(options?: { seed?: number; side?: number; box?: number; stream?: number }): Float32Array;

// Types for the plain JavaScript model builder, so the tests can import it.
export const VERTEX_FLOATS: number;
export const KINDS: string[];
export const VARIANTS: number;
export const VENT_TOP: number[];
export function buildPlant(kind: number, variant: number, q: number): Float32Array;
export function buildLeafSheet(): { width: number; height: number; data: Uint8Array }[];
export const TREE_FADE: [number, number];
export const LEAF_FADE: [number, number];
export const SPARED: Set<number>;
export const PICK_STEP: number;
export function treeLevels(distance: number, step?: number): number[];

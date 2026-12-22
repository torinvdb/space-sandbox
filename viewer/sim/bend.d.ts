export const SIDE: number;
export const CELL: number;
export const BEND_FLOATS: number;
export interface Mover { x: number; z: number; r: number; weight: number }
export function createBend(): {
  out: Float32Array;
  readonly awake: boolean;
  shift(x: number, z: number): [number, number];
  step(dt: number, cx: number, cz: number, movers: Mover[]): Float32Array;
};

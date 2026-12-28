export const HEAT: number;
export function intensity(fuelKg: number, speed: number): number;
export function flameLength(kWm: number): number;
export function frontField(o: { when: Float32Array; side: number; sizeM: number; nodes: number; fuel: (cell: number) => number }): Float32Array;
export function nearFront(o: { when: Float32Array; side: number; sizeM: number; hours: number; lasts: number; out?: Float32Array }): { distance: Float32Array; burning: number[] };

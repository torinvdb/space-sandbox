export function waveNumber(length: number, depth: number): number;
export const SECOND: { length: number; turn: number; height: number };
export function swellWay(wind: [number, number], seaward: [number, number]): [number, number];
export function shoreMap(n: number, cell: number, depth: (cell: number) => number, swell: { dir: [number, number]; length: number }): { phase: Float32Array; slope: Float32Array } | null;
export function seawardOf(n: number, isSea: (cell: number) => boolean): [number, number];
export function waveShape(turn: number, offshore: number, depth: number, length: number): { lift: number; height: number; broken: number; rate: number; at: number; over: number; throw: number };
export const LIP: { from: number; fall: number; done: number; gone: number; root: number; wide: number; far: number; down: number };
export function lipShape(ahead: number, over: number, height: number): { reach: number; lift: number; reachRate: number; liftRate: number; part: number; out: number };

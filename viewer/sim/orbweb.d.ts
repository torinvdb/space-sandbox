export interface WebLink { a: number; b: number; kind: string; rest: number; give: number; slack: number }
export interface Dew { link: number; share: number; r: number; gone?: boolean }
export interface OrbWeb {
  pos: Float64Array; was: Float64Array; vel: Float64Array; mass: Float64Array; links: WebLink[]; drops: Dew[];
  grid: number[][]; hub: number; hubTurns: number; rows: number; radii: number; angles: number[]; radius: number;
}
export function randomFrom(seed: number): () => number;
export function layOrbWeb(options: { seed?: number; radius?: number; radii?: number; turns?: number; hubTurns?: number; anchors: number[][] }): OrbWeb;
export function stepWeb(web: OrbWeb, dt: number, push?: ((node: number, x: number, y: number, z: number) => number[] | undefined) | null, drag?: number): void;
export function dropAt(web: OrbWeb, drop: Dew): number[];
export function letGo(web: OrbWeb, index: number): { p: number[]; v: number[]; r: number } | null;
export function fallSpeed(radius: number): number;
export const LEGS: number[][];
export const COXA: number;
export const ROOTS: number[][];
export function reachLeg(root: number[], foot: number[], lengths: number[], lift: number[]): number[][];

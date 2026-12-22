export interface Plan { hunter?: boolean; neck: number; rise: number; girth: number; length: number; hump: number; leg: number; muzzle: number; skull: number; tail: number; foot: number; [more: string]: unknown }
export interface Gait { froude: number; trot: number; gallop: number; stride: number; down: number; falls: number[]; name: 'walk' | 'trot' | 'gallop' }
export interface Foot { x: number; y: number; z: number; base: number; down: boolean; share: number; from: number[] | null; settle: number }
export interface Walker { x: number; y: number; z: number; size: number; turn: number; walk: number; speed: number; feet?: Foot[] | null; [part: string]: unknown }
export interface Skeleton { plan: Plan; legs: { at: number[][]; z: number; fore: boolean; long: number[] }[]; poll: number[]; nose: number[]; belly: number; [more: string]: unknown }
export const BONES: string[];
export const LEGS: string[];
export const CODE: number;
export function packShade(shade: number, bone: number, share: number): number;
export const SCALES: number, BARE: number, FURRED: number, SHELLS: number;
export const LEG_BONES: number;
export const BONE_COUNT: number;
export function froude(speed: number, shoulderM: number): number;
export function strideLength(speed: number, shoulderM: number): number;
export function gaitAt(speed: number, shoulderM: number, how?: { rotary?: boolean; pronk?: number }): Gait;
export function skeleton(plan: Plan): Skeleton;
export function plantAll(s: Skeleton, a: Walker, gait: Gait, ground: (x: number, z: number) => number): void;
export function stepFeet(s: Skeleton, a: Walker, gait: Gait, dt: number, ground: (x: number, z: number) => number): void;
export function pose(s: Skeleton, a: Walker, gait: Gait, out: Float32Array, o?: number): void;

import type { Gait, Plan, Skeleton, Walker } from './gait.js';
export interface Animal extends Walker { id: number; kind: number; mood: string; doing: string; gait: Gait; down: number; lie: number; toX: number; toZ: number; up: number; dead?: number; prey?: number; coat: number }
export const NOTICE: number;
export const PUSH: Record<'prey' | 'hunter', { up: number; down: number; turn: number }>;
export const STYLES: Record<'ambush' | 'course', { burst: number; lasts: number; rests: number }>;
export function vigilance(n: number): number;
export const FLEE: number[];
export function createHerd(o: { ground: (x: number, z: number) => number; dry: (x: number, z: number) => boolean; limit: number; plans: Plan[]; obstacles?: (x: number, z: number) => number[][]; onKill?: (id: number, pack: number) => void }): {
  animals: Map<number, Animal>;
  carcasses: Animal[];
  bodies: Skeleton[];
  sync(list: { id: number; kind: number; x: number; z: number; coat: number; size: number; pack?: number; grown?: number; store?: number }[]): void;
  step(dt: number, time: number, o?: { visitor?: { x: number; z: number } | null; danger?: ((x: number, z: number) => number[] | null) | null; hot?: number; frozen?: boolean }): void;
};

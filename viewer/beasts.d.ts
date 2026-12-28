import type { Plan, Skeleton } from './sim/gait.js';
import type { Cone } from './sim/surface.js';
export function bodyPlans(seed: number): Plan[];
export function flesh(s: Skeleton, least: number): Cone[];
export function hornLines(plan: Plan, s: Skeleton): { thick: number; ringed: boolean; points: number[][] }[];
export function buildBeast(plan: Plan, q: number): Float32Array;

import type { Plan, Skeleton } from './sim/gait.js';
import type { Part, Swell } from './sim/surface.js';
export function bodyPlans(seed: number, meanC?: number | null): Plan[];
export function flesh(s: Skeleton, least: number): { parts: Part[]; swells: Swell[] };
export function hornLines(plan: Plan, s: Skeleton): { thick: number; ringed: boolean; points: number[][] }[];
export function buildBeast(plan: Plan, q: number): Float32Array;

import type { Plan } from './gait.js';
export interface Trait { group: string; label: string; range?: [number, number]; choices?: string[]; colour?: boolean; whole?: boolean; log?: boolean; unit?: string }
export interface Genome { name: string; size: number; length: number; girth: number; leg: number; pairs: number; life: 'land' | 'fish' | 'whale'; diet: 'plants' | 'meat'; coat: string; [trait: string]: string | number }
export interface World { gravity?: number; tempC?: number; air?: number; light?: number; ground?: string; water?: string; plants?: number; trees?: number; prey?: number }
export interface Fitness { fit: number; reasons: Record<string, number>; massKg: number; speedMs: number }
export const GROUPS: string[];
export const TRAITS: Record<string, Trait>;
export const ANIMALS: Record<string, Partial<Genome>>;
export function animal(name: string): Genome;
export function lightOf(colour: string): number[];
export function readGenome(input: unknown): Genome;
export function express(genome: Genome): Plan;
export function massOf(genome: Genome): number;
export function speedOf(genome: Genome): number;
/** The part a creature is made for: grazer, heavy, hunter, flyer or swimmer. */
export function roleOf(genome: Genome): string;
export function fitness(genome: Genome, world?: World): Fitness;
export function randomCreature(seed: number | string, how?: { wild?: number; keep?: Partial<Genome> }): Genome;
export function cross(a: Genome, b: Genome, r: () => number): Genome;
export function mutate(genome: Genome, r: () => number, amount?: number, share?: number): Genome;
export function evolve(start: Genome, world: World, how?: { generations?: number; seed?: number | string; crowd?: number; keep?: Partial<Genome> }): Fitness & { creature: Genome; history: { generation: number; best: number; mean: number; sample?: Genome }[] };

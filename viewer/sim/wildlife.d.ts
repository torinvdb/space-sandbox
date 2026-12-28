export interface SpeciesReport { name: string; count: number; perKm2: number; massKg: number; coat: number; legs: number }
export interface WildlifeReport { species: SpeciesReport[]; grass: number }
export interface Wildlife { count: number; A: Record<'id' | 'kind' | 'x' | 'z' | 'age' | 'store' | 'coat' | 'bulk' | 'legs' | 'pack', ArrayLike<number>>; km2: number; step(dtDays: number, now: Climate): void; measure(): WildlifeReport; wave(z: number, yearDay: number): number; take(id: number, pack: number): boolean }
export interface Climate { phase: number; warm: number; celsius: number; growing: number; snow: number; yearDay: number; birthDay: number }
export function miami(celsius: number, rainMm: number): number;
export function forageNeed(massKg: number): number;
export function meatNeed(massKg: number): number;
export interface Species { name: string; mass: number; predator: boolean; young: number; herd: number }
export const SPECIES: Species[];
export const TREK: { kmDay: number; share: number }[];
export const TRAITS: string[];
export function makeWildlife(world: { sizeM: number; pasture: (u: number, v: number) => { kg: number; pale: number }; seed: number; reachM?: number; most?: number; species?: Species[] }): Wildlife;

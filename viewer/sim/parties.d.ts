import type { Genome } from './genome.js';
export type Role = 'flyer' | 'swimmer';
export interface Place { kg: number; grows: number; open: boolean; dry: boolean }
export interface Ways { mass: number; need: number; lasts: number; grown: number; life: number; young: number; every: number; fledge: number; risks: number[]; most: number }
export interface Member { id: number; party: number; age: number; bulk: number; store: number; female: boolean; last: number; nest: boolean; mother: number }
export interface PartiesReport { name: string; role: Role; count: number; young: number; parties: number; massKg: number; store: number; food: number; km2: number; born: number; starved: number; aged: number; lost: number }
export interface PartyView { id: number; x: number; z: number; nest: boolean; members: { id: number; grown: number; store: number; bulk: number; female: boolean; nest: boolean; mother: number }[] }
export interface Parties { role: Role; ways: Ways; span: number; day: number; parties: { id: number; x: number; z: number; nest: number[] | null; members: Member[] }[]; step(dt: number, now: { yearDay: number; birthDay: number }): void; measure(): PartiesReport; list(): PartyView[] }
export function waysOf(role: Role, genome: Genome): Ways;
export function larder(role: Role, genome: Genome, at?: { sea?: boolean; seabed?: string | null; cover?: number; green?: number }): { kg: number; grows: number };
export function makeParties(o: { role: Role; genome: Genome; sizeM: number; place: (u: number, v: number) => Place; seed: number; reachM?: number; most?: number }): Parties;

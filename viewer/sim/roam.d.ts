import type { Flock, Member as Mover } from './flock.js';
import type { PartyView, Role } from './parties.js';
export interface RoamMember extends Mover { id: number; grown: number; store: number; female: boolean; nest: boolean; mother: number; scale: number; act: string; gape: number; dead: number; leap?: boolean }
export interface Prey { x: number; y: number; z: number; vx?: number; vz?: number; eaten?: boolean }
export interface Roam { flock: Flock; members: RoamMember[]; home: number[]; caught: number; fed: number; breaths: number; leaps: number; splashes: number[][]; party: number | null; sync(party: PartyView, o?: { court?: boolean; sudden?: boolean }): void; step(dt: number, time: number, o?: { fish?: Prey[]; threats?: number[][] }): void }
export function sizeAt(m: { grown: number; bulk: number }): number;
export function invent(count: number, seed: number, o?: { whale?: boolean; flyer?: boolean }): PartyView;
export function createRoam(o: { role: Role; size: number; length: number; span?: number; whale?: boolean; meat?: boolean; speed: number; seed: number; home: number[]; nestAt?: number[] | null; ground: (x: number, z: number) => number; top: (x: number, z: number) => number; canopy?: (x: number, z: number) => number }): Roam;

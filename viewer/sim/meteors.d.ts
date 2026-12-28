import type { Body, StarSystem } from '../../src/core/system.ts';
import type { Shower } from './smallbodies.js';

export interface MeteorSource { radiant: number[] | null; perHour: number; speedKmS: number }
export interface Meteor { from: number[]; to: number[]; glow: number; green: number }
export declare function spinAxis(body: Body): number[];
export declare function toLocalSky(dir: number[], system: StarSystem, body: Body, t: number, latDeg: number, hour: number): number[];
export declare function meteorsAt(time: number, sources: MeteorSource[], seed?: number, most?: number): Meteor[];
export declare function sourcesAt(system: StarSystem, body: Body, showers: Shower[], t: number, latDeg: number, hour: number): MeteorSource[];

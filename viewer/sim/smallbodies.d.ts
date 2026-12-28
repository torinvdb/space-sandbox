import type { Belt, Comet } from '../../src/core/smallbodies.ts';
import type { Orbit, StarSystem } from '../../src/core/system.ts';

export interface Shower {
  planet: string; comet: string; name: string; peak: number; every: number; gapAu: number;
  speedKmS: number; radiant: number[]; halfWidthDays: number; perHour: number;
}
export interface SystemEvent { time: number; kind: 'comet' | 'shower'; body: string; title: string; detail: string }

export declare const DAYS: number;
export declare const KM_S: number;
export declare function starMu(system: StarSystem): number;
export declare function iceActivity(r: number, luminosity?: number): number;
export declare function propagate(pos: number[], vel: number[], mu: number, dt: number): { pos: number[]; vel: number[] };
export declare function cometState(comet: Comet, system: StarSystem, t: number): { pos: number[]; vel: number[]; r: number; activity: number };
export declare function perihelia(comet: Comet, system: StarSystem, from: number, to: number): number[];
export declare function dustTail(pos: number[], vel: number[], mu: number, luminosity: number, betas: number[], ages: number[]): { points: Float32Array; release: Float32Array };
export declare function orbitGap(planetOrbit: Orbit, muPlanet: number, cometOrbit: Orbit, muComet: number, side: 'in' | 'out'): { gap: number; planetTime: number; cometVel: number[]; cometPeriod: number };
export declare function meteorShowers(system: StarSystem, planetId: string): Shower[];
export declare function showerRate(shower: Shower, t: number): number;
export declare function systemEvents(system: StarSystem, from: number, to: number): SystemEvent[];
export declare function beltBodies(belt: Belt, count: number, seed: number): Float32Array;

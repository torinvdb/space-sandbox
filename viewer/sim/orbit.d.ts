// Types for orbit.js, so the command line tool can use the same physics as the viewer.
import type { Orbit, StarSystem } from '../../src/core/system.ts';

export declare const G: number;
export declare const SUN_EARTH_MASSES: number;
export declare const AU_KM: number;
export declare function centreMass(system: Pick<StarSystem, 'star' | 'companion'>): number;
export declare function centreLight(system: Pick<StarSystem, 'star' | 'companion'>): number;
export declare function eccentricAnomaly(M: number, e: number): number;
export declare function keplerState(orbit: Orbit, mu: number, t: number): { pos: number[]; vel: number[] };
export declare function period(orbit: Orbit, mu: number): number;

export interface SimBody { id: string; parent: string | null; mass: number; radiusKm: number; pos: number[]; vel: number[]; orbit: Orbit | null }

export declare class Sim {
  constructor(system: StarSystem);
  system: StarSystem;
  mode: 'rails' | 'gravity';
  time: number;
  bodies: SimBody[];
  index: Map<string, number>;
  maxStep: number;
  pair: { body: SimBody; orbit: Orbit; close: boolean; centre: { mass: number; pos: number[]; vel: number[] } } | null;
  anchor(id: string): { mass: number; pos: number[]; vel: number[] };
  placeOnRails(t: number): void;
  setMode(mode: 'rails' | 'gravity'): void;
  advance(dt: number): void;
  addBody(id: string, mass: number, radiusKm: number, pos: number[], vel: number[]): void;
  energy(): number;
}

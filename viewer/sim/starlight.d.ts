import type { Body, StarSystem } from '../../src/core/system.ts';

export declare function starColour(kelvin: number): number[];
export declare function secondSun(system: StarSystem, planet: Pick<Body, 'orbit' | 'massEarth'>, t: number): { east: number; up: number; light: number; radius: number } | null;

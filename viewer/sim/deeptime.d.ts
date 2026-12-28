export interface Orbit { eccentricity: number; tiltDeg: number; perihelion: number }
export interface Age { year: number; ice: number; sun: number; cooling: number; seaDrop: number; iceShare: number }
export interface DeepHistory { side: number; frames: Age[]; biome: Uint8Array; sheet: Uint8Array; today: Uint8Array; area: Float32Array; sea: Uint8Array }
export function orbitAt(yearsFrom1950: number): Orbit;
export function summerSun(orbit: Orbit, latDeg?: number, side?: number, solar?: number): number;
export function iceVolume(years: number, step?: number): { year: number; ice: number; sun: number }[];
export function warmDays(mean: number, swing: number): number;
export function climateBiome(celsius: number, swing: number, rainMm: number, heightM: number): number;
export function deepHistory(maps: { height: Int16Array; temp: Int16Array; swing?: Int16Array; rain: Uint16Array; biome: Uint8Array }, n: number, options: { radiusKm: number; years?: number; side?: number; step?: number }): DeepHistory;

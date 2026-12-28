export const NX: number, NY: number, STEP_HOURS: number, MAX_CYCLONES: number;
export interface Belts { hadleyDeg: number; cells: number; spin: number }
export interface Cyclone { lat: number; lon: number; side: number; wind: number; radius: number }
export interface WorldMaps { temp: Float32Array; swing: Float32Array; water: Float32Array; height: Float32Array; rain: Float32Array }
export interface GlobalWeather {
  belts: Belts; cyclones: Cyclone[]; state: { hour: number };
  fields: Record<'u' | 'v' | 'zeta' | 'heat' | 'vapour' | 'low' | 'deep' | 'veil' | 'rain' | 'lift', Float32Array | Float64Array>;
  step(): void; reset(season?: number, days?: number): void; setSeason(s: number): void;
  at(lat: number, lon: number): { cloud: number; rain: number; deep: number; wind: [number, number]; celsius: number };
}
export function holds(celsius: number): number;
export function windBelts(radiusKm: number, dayHours: number): Belts;
export function solveStream(vort: Float64Array, psi: Float64Array, stiff?: number): void;
export function createGlobalWeather(world: { radiusKm: number; dayHours: number; seed: string; hasSea: boolean; wetness: number; maps: WorldMaps }): GlobalWeather;

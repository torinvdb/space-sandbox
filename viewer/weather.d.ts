// Types for the plain JavaScript weather model, so the tests can import it.
export function windSpeed(wind: number, rain: number): number;
export function seaState(u: number, fetch: number): { hs: number; length: number; period: number };
export interface Flow {
  dir: [number, number]; speed: number; gustiness: number; storm: number; strength: number;
  waves: { hs: number; length: number; phase: number; dir: [number, number] };
  lake: { hs: number; length: number };
  tide: [number, number]; drift: [number, number];
  air: [number, number]; water: [number, number]; cloud: [number, number];
}
export function stepWeather(s: object, t: number, dt: number, o: { wind: number; rain: number; heading?: number; seed?: number; size?: number; tideSpeed?: number }): Flow;
export function weatherAt(t: number, seed?: number): { clouds: number; rain: number; wind: number };

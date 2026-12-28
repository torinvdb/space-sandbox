export type Rgb = [number, number, number];
export interface Air {
  radius: number; bar: number; mass: number; height: number; rayleigh: number[];
  mieHeight: number; mieScatter: number[]; mieExtinct: number[]; g: number[];
  ozone: number[]; ozoneCentre: number; ozoneWidth: number; top: number;
}
export interface AirTables { transmit: Float32Array; multi: Float32Array; sky: Float32Array }
export const WAVELENGTHS: number[];
export function rayleighCrossSection(gas: string, wavelength: number): number;
export function airOf(o: { kind?: string; gases?: [string, number][] | null; gravity?: number; kelvin?: number; radiusKm?: number; oxygen?: boolean; bar?: number; haze?: number }): Air;
export function scaleAir(air: Air, k?: number, density?: number): Omit<Air, 'radius' | 'bar' | 'mass'>;
export function airTables(air: ReturnType<typeof scaleAir>): AirTables;
export function transmittance(air: ReturnType<typeof scaleAir>, table: Float32Array, h: number, mu: number): Rgb;
export function skyColour(air: ReturnType<typeof scaleAir>, tables: AirTables, view: { height?: number; elevation: number; azimuth?: number; sunElevation: number }): Rgb;

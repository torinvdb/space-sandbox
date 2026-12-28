export interface Cone { bone: number; a: number[]; b: number[]; ra: number; rb: number; flat?: number; melt: number }
/** A stretch of body: a cone, or an outline swept through sections. */
export type Part = Cone | (Omit<Cone, 'a' | 'b' | 'ra' | 'rb'> & { bones: number[] });
/** A raised muscle or a pressed hollow. */
export interface Swell { a: number[]; b: number[]; ra: number; rb: number; by: number }
export function coresOf(parts: Part[]): Cone[];
export function coneDistance(c: Cone, x: number, y: number, z: number): number;
export function melt(a: number, b: number, k: number): number;
export interface Skin { points: number[][]; normals: number[][]; triangles: number[]; distance(x: number, y: number, z: number): number }
export type Held = [bone: number, share: number][];
export function skinCones(cones: Part[], cell: number, swells?: Swell[]): Skin;
export function drape(cones: Part[], limb: (bone: number) => number, skin: Skin, rounds: number, loose?: ((p: number[], bone: number) => [number, number] | null) | null): Held[];
export function refine(skin: Skin, held: Held[], want: (a: number, b: number) => boolean): Skin;
export function weigh(cones: Cone[], limb: (bone: number) => number, p: number[], soft?: number): [number, number, number];

export interface Cone { bone: number; a: number[]; b: number[]; ra: number; rb: number; flat?: number; melt: number }
export function coneDistance(c: Cone, x: number, y: number, z: number): number;
export function melt(a: number, b: number, k: number): number;
export interface Skin { points: number[][]; normals: number[][]; triangles: number[]; distance(x: number, y: number, z: number): number }
export type Held = [bone: number, share: number][];
export function skinCones(cones: Cone[], cell: number): Skin;
export function drape(cones: Cone[], limb: (bone: number) => number, skin: Skin, rounds: number): Held[];
export function refine(skin: Skin, held: Held[], want: (a: number, b: number) => boolean): Skin;
export function weigh(cones: Cone[], limb: (bone: number) => number, p: number[], soft?: number): [number, number, number];

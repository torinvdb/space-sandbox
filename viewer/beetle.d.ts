export const POSE_FLOATS: number;
export const MAX_BEETLES: number;
export const SCALE: number;
export function footRest(i: number): [number, number];
export function beetlePose(b: { x: number, z: number, angle: number, speed: number, radius: number }, t: number, out: Float32Array, offset?: number): void;

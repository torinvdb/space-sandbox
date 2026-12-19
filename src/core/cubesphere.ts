// The globe is stored on the six faces of a cube pushed out to a sphere.
// Cell (face, i, j) of an n by n face has index face*n*n + j*n + i.

export const FACES = 6;

/** Unit direction of a point on a face. u and v run from -1 to 1. Writes into out. */
export function faceDirection(face: number, u: number, v: number, out: Float64Array): void {
  let x = 0, y = 0, z = 0;
  switch (face) {
    case 0: x = 1; y = v; z = -u; break;
    case 1: x = -1; y = v; z = u; break;
    case 2: x = u; y = 1; z = -v; break;
    case 3: x = u; y = -1; z = v; break;
    case 4: x = u; y = v; z = 1; break;
    default: x = -u; y = v; z = -1; break;
  }
  const inv = 1 / Math.sqrt(x * x + y * y + z * z);
  out[0] = x * inv; out[1] = y * inv; out[2] = z * inv;
}

/** Index of the cell that a direction falls in. */
export function cellOfDirection(n: number, x: number, y: number, z: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let face: number, u: number, v: number;
  if (ax >= ay && ax >= az) {
    if (x > 0) { face = 0; u = -z / ax; v = y / ax; } else { face = 1; u = z / ax; v = y / ax; }
  } else if (ay >= az) {
    if (y > 0) { face = 2; u = x / ay; v = -z / ay; } else { face = 3; u = x / ay; v = z / ay; }
  } else {
    if (z > 0) { face = 4; u = x / az; v = y / az; } else { face = 5; u = -x / az; v = y / az; }
  }
  const i = Math.min(n - 1, Math.max(0, Math.floor((u + 1) * 0.5 * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor((v + 1) * 0.5 * n)));
  return face * n * n + j * n + i;
}

/** Coordinates of a direction in one face's own plane. Valid when the direction leans toward that face. */
export function faceCoords(face: number, x: number, y: number, z: number, out: Float64Array): void {
  switch (face) {
    case 0: out[0] = -z / x; out[1] = y / x; break;
    case 1: out[0] = z / -x; out[1] = y / -x; break;
    case 2: out[0] = x / y; out[1] = -z / y; break;
    case 3: out[0] = x / -y; out[1] = z / -y; break;
    case 4: out[0] = x / z; out[1] = y / z; break;
    default: out[0] = x / z; out[1] = y / -z; break;
  }
}

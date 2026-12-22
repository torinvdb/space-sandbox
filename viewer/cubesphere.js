/** Which cell of a globe with n cells to a face edge a direction falls in, as in src/core/cubesphere.ts. */
export function cellOfDirection(n, x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let face, u, v;
  if (ax >= ay && ax >= az) { if (x > 0) { face = 0; u = -z / ax; v = y / ax; } else { face = 1; u = z / ax; v = y / ax; } }
  else if (ay >= az) { if (y > 0) { face = 2; u = x / ay; v = -z / ay; } else { face = 3; u = x / ay; v = z / ay; } }
  else if (z > 0) { face = 4; u = x / az; v = y / az; } else { face = 5; u = -x / az; v = y / az; }
  const i = Math.min(n - 1, Math.max(0, Math.floor((u + 1) * 0.5 * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor((v + 1) * 0.5 * n)));
  return face * n * n + j * n + i;
}

// Light and gas around a black hole that does not spin (Schwarzschild).
// The shader in system-shaders.js uses the same formulas; these copies are here
// so the tests can check them against the exact answers.
//
// Units: the horizon radius r_s = 2GM/c^2 is 1, and c is 1.

/** Rays that pass closer than this many horizon radii fall in: sqrt(27)/2. */
export const SHADOW = Math.sqrt(27) / 2;
/** Last stable circular orbit. */
export const ISCO = 3;

/**
 * Follows a light ray from far away with impact parameter b. In these units its
 * path obeys u'' + u = 3/2 u^2 for u = 1/r (Misner, Thorne and Wheeler 1973, ch. 25),
 * which is the path of a particle pulled by -3/2 h^2 / r^4.
 * Returns whether it falls in, how far it is turned (radians) and its closest point.
 */
export function traceRay(b, far = 2000) {
  let x = -far, y = b, vx = 1, vy = 0;
  const h2 = b * b;
  let nearest = Infinity;
  const pull = (px, py) => { const r2 = px * px + py * py, k = (-1.5 * h2) / (r2 * r2 * Math.sqrt(r2)); return [k * px, k * py]; };
  for (let i = 0; i < 200000; i++) {
    const r = Math.hypot(x, y);
    nearest = Math.min(nearest, r);
    if (r < 1) return { captured: true, turn: NaN, nearest };
    if (r > far * 1.01 && x * vx + y * vy > 0) break;
    const dt = 0.02 * r;
    const [ax, ay] = pull(x, y);
    vx += (ax * dt) / 2; vy += (ay * dt) / 2;
    x += vx * dt; y += vy * dt;
    const [bx, by] = pull(x, y);
    vx += (bx * dt) / 2; vy += (by * dt) / 2;
  }
  return { captured: false, turn: Math.abs(Math.atan2(vy, vx)), nearest };
}

/**
 * Frequency seen far away over frequency given off, for gas on a circular orbit
 * at r. hz is the light ray's angular momentum about the disc axis, over its
 * energy: positive on the side moving toward the viewer.
 */
export function discShift(r, hz) {
  return Math.sqrt(1 - 1.5 / r) / (1 - Math.sqrt(0.5 / (r * r * r)) * hz);
}

/** Temperature of a thin disc at r over its peak (Shakura and Sunyaev 1973). */
export function discTemperature(r) {
  if (r <= ISCO) return 0;
  return ((ISCO / r) ** 0.75 * (1 - Math.sqrt(ISCO / r)) ** 0.25) / 0.488;
}

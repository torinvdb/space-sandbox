// How grass and low plants give way to whatever pushes through them. The land around the eye is
// a grid of squares half a metre wide. In each, the plants are one damped spring: pushed aside
// while something stands there, then swinging back. Heavy treading also flattens them, and
// flattened grass takes minutes to stand up again.

export const SIDE = 64, CELL = 0.5;
/** Numbers in the array the shaders read: the window's centre, then a sideways shift for each square. */
export const BEND_FLOATS = 4 + SIDE * SIDE * 2;
const SPRING = 8.5, DAMP = 0.2, RISE_S = 70, MOST = 0.55;

export function createBend() {
  const cells = SIDE * SIDE, out = new Float32Array(BEND_FLOATS), px = new Float32Array(cells), pz = new Float32Array(cells), vx = new Float32Array(cells), vz = new Float32Array(cells), fx = new Float32Array(cells), fz = new Float32Array(cells);
  const own = new Int32Array(cells * 2).fill(0x7fffffff);
  const at = (i, j) => (((j % SIDE) + SIDE) % SIDE) * SIDE + (((i % SIDE) + SIDE) % SIDE);
  let awake = 0;
  return {
    out,
    /** Any plant still moving or lying flat. */
    get awake() { return awake > 0; },
    /** The shift in metres of a plant at x, z. */
    shift(x, z) { const i = Math.floor(x / CELL), j = Math.floor(z / CELL), c = at(i, j); return own[c * 2] === i && own[c * 2 + 1] === j ? [px[c] + fx[c], pz[c] + fz[c]] : [0, 0]; },
    /** Moves on by dt seconds. movers: { x, z, r, weight } with r the reach in metres and weight, 0 to 1, how much it flattens. */
    step(dt, cx, cz, movers) {
      const ci = Math.floor(cx / CELL), cj = Math.floor(cz / CELL), half = SIDE / 2;
      for (let j = cj - half; j < cj + half; j++) for (let i = ci - half; i < ci + half; i++) {
        const c = at(i, j);
        if (own[c * 2] === i && own[c * 2 + 1] === j) continue;
        own[c * 2] = i; own[c * 2 + 1] = j; px[c] = pz[c] = vx[c] = vz[c] = fx[c] = fz[c] = 0;
      }
      const held = new Uint8Array(cells);
      for (const m of movers) {
        const reach = Math.ceil(m.r / CELL) + 1, mi = Math.floor(m.x / CELL), mj = Math.floor(m.z / CELL);
        for (let j = mj - reach; j <= mj + reach; j++) for (let i = mi - reach; i <= mi + reach; i++) {
          if (i < ci - half || i >= ci + half || j < cj - half || j >= cj + half) continue;
          const c = at(i, j), dx = (i + 0.5) * CELL - m.x, dz = (j + 0.5) * CELL - m.z, d = Math.hypot(dx, dz) || 1e-3;
          if (d >= m.r) continue;
          const push = MOST * Math.min(1, 1.6 * (1 - d / m.r)), tx = (dx / d) * push, tz = (dz / d) * push;
          if (Math.hypot(tx, tz) < Math.hypot(px[c], pz[c]) && held[c]) continue;
          held[c] = 1; px[c] = tx - fx[c]; pz[c] = tz - fz[c]; vx[c] = vz[c] = 0;
          const flat = m.weight * 0.6 * Math.max(0, 1 - (1.4 * d) / m.r), was = Math.hypot(fx[c], fz[c]) / MOST;
          if (flat > was) { fx[c] = (dx / d) * flat * MOST; fz[c] = (dz / d) * flat * MOST; }
        }
      }
      // Small steps keep the springs steady when a frame is slow.
      const steps = Math.min(8, Math.max(1, Math.ceil(dt / 0.02))), h = Math.min(dt, 0.16) / steps, keep = Math.exp(-dt / RISE_S);
      awake = 0;
      for (let c = 0; c < cells; c++) {
        fx[c] *= keep; fz[c] *= keep;
        if (!held[c] && (px[c] || pz[c] || vx[c] || vz[c])) {
          for (let k = 0; k < steps; k++) {
            vx[c] += (-SPRING * SPRING * px[c] - 2 * DAMP * SPRING * vx[c]) * h; vz[c] += (-SPRING * SPRING * pz[c] - 2 * DAMP * SPRING * vz[c]) * h;
            px[c] += vx[c] * h; pz[c] += vz[c] * h;
          }
          if (Math.abs(px[c]) + Math.abs(pz[c]) + 0.1 * (Math.abs(vx[c]) + Math.abs(vz[c])) < 1e-3) px[c] = pz[c] = vx[c] = vz[c] = 0;
        }
        out[4 + c * 2] = px[c] + fx[c]; out[5 + c * 2] = pz[c] + fz[c];
        if (Math.abs(out[4 + c * 2]) + Math.abs(out[5 + c * 2]) > 2e-3) awake++;
      }
      out[0] = ci; out[1] = cj; out[2] = awake ? 1 : 0;
      return out;
    },
  };
}

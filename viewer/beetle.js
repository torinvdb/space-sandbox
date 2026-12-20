// One record per close beetle. Eight vec4s hold centre, heading and six
// foot targets. The GPU supplies the height of the rendered ground triangle.
export const MAX_BEETLES = 8;
export const POSE_FLOATS = 32;
export const SCALE = 1.6;

export function footRest(i) {
  const row = 1 - i % 3;
  return [0.037 * row, (i < 3 ? -1 : 1) * (row ? 0.047 : 0.054)];
}

// Preserve the viewer's seeded circle. A brief head-first turn leads the
// curve, then settles back onto its tangent. No accumulated time step.
function path(b, t) {
  const dir = Math.sign(b.speed);
  const a = b.angle + t * b.speed / Math.max(0.3, b.radius);
  const impulse = Math.max(0, Math.sin(2.7 * t + b.angle)) ** 6;
  const yaw = a + dir * (Math.PI / 2 + 0.19 * impulse);
  return [b.x + b.radius * Math.cos(a), b.z + b.radius * Math.sin(a), Math.cos(yaw), Math.sin(yaw)];
}

export function beetlePose(b, t, out, offset = 0) {
  const period = 0.049 * Math.max(0.3, b.radius) / (Math.abs(b.speed) * b.radius);
  const cycle = t / period + b.angle;
  const [x, z, fx, fz] = path(b, t);
  const lean = 0.002 * Math.sin(2 * Math.PI * cycle);
  const bob = 0.002 * Math.cos(4 * Math.PI * cycle);
  out.set([x - fz * lean, bob, z + fx * lean, 1, fx, 0, fz, lean * 20], offset);
  for (let i = 0; i < 6; i++) {
    // Opposite tripods overlap for 8% of each half-step. The anchor is
    // evaluated at mid-stance, so it is constant even while turning.
    const step = cycle + (i % 2) * 0.5;
    const phase = step - Math.floor(step);
    const mid = (Math.floor(step) - (i % 2) * 0.5 - b.angle + 0.27) * period;
    const [u, v] = footRest(i);
    const anchor = (time) => {
      const [cx, cz, dx, dz] = path(b, time);
      return [cx + SCALE * (u * dx - v * dz), cz + SCALE * (u * dz + v * dx)];
    };
    const a = anchor(mid), c = anchor(mid + period);
    const swing = Math.max(0, (phase - 0.54) / 0.46);
    const w = swing * swing * (3 - 2 * swing);
    const lift = 0.012 * 16 * swing ** 2 * (1 - swing) ** 2;
    out.set([a[0] + (c[0] - a[0]) * w, lift, a[1] + (c[1] - a[1]) * w, lift], offset + 8 + i * 4);
  }
}

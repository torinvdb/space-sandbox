// Orbits and gravity for a baked star system. Shared by the system viewer and
// the command line tool, so it is plain JavaScript with types in orbit.d.ts.
//
// Units: AU, years and Earth masses. With these, G = 4 pi^2 / 332946.
// Two modes:
//   rails    every body follows its two-body Kepler orbit around its parent.
//   gravity  every body pulls on every other, integrated with a leapfrog
//            (kick, drift, kick) step that conserves energy well over long runs.
// Sources: Murray and Dermott, "Solar System Dynamics" (1999) for the orbit
// elements; Hut, Makino and McMillan (1995) for the leapfrog scheme.

export const G = (4 * Math.PI * Math.PI) / 332946;
export const SUN_EARTH_MASSES = 332946;
export const AU_KM = 149597871;
const DEG = Math.PI / 180;

/** Eccentric anomaly from mean anomaly by Newton steps on Kepler's equation. */
export function eccentricAnomaly(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 30; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/**
 * Position and velocity relative to the parent at time t (years), for orbit
 * elements as stored in system.json and mu = G * (parent mass + body mass).
 */
export function keplerState(orbit, mu, t) {
  const a = orbit.a, e = orbit.e;
  const n = Math.sqrt(mu / (a * a * a));
  const M = orbit.meanAnomalyDeg * DEG + n * t;
  const E = eccentricAnomaly(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), e);
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const root = Math.sqrt(1 - e * e);
  // In the orbit plane, x toward periapsis.
  const px = a * (cosE - e), py = a * root * sinE;
  const rdot = (n * a) / (1 - e * cosE);
  const vx = -rdot * sinE, vy = rdot * root * cosE;
  const O = orbit.nodeDeg * DEG, w = orbit.periapsisDeg * DEG, i = orbit.inclinationDeg * DEG;
  const cO = Math.cos(O), sO = Math.sin(O), cw = Math.cos(w), sw = Math.sin(w), ci = Math.cos(i), si = Math.sin(i);
  // Rotate into the reference plane. y is up, so the system lies in x and z. Worlds
  // turn eastward about y, from z toward x, and z is negated here so orbits run the
  // same way round, as nearly all do in the solar system.
  const r11 = cO * cw - sO * sw * ci, r12 = -cO * sw - sO * cw * ci;
  const r21 = sO * cw + cO * sw * ci, r22 = -sO * sw + cO * cw * ci;
  const r31 = sw * si, r32 = cw * si;
  return {
    pos: [r11 * px + r12 * py, r31 * px + r32 * py, -(r21 * px + r22 * py)],
    vel: [r11 * vx + r12 * vy, r31 * vx + r32 * vy, -(r21 * vx + r22 * vy)],
  };
}

/** Orbital period in years. */
export function period(orbit, mu) {
  return 2 * Math.PI * Math.sqrt((orbit.a * orbit.a * orbit.a) / mu);
}

/**
 * A running simulation. Bodies are the star, every body in system.json and
 * every comet, in that order, each with mass, position and velocity in the star's starting frame.
 */
export class Sim {
  constructor(system) {
    this.system = system;
    this.mode = 'rails';
    this.time = 0;
    const starMass = system.star.massSun * SUN_EARTH_MASSES;
    this.bodies = [{ id: 'star', parent: null, mass: starMass, radiusKm: system.star.radiusKm, pos: [0, 0, 0], vel: [0, 0, 0], orbit: null }];
    this.index = new Map([['star', 0]]);
    for (const b of system.bodies) {
      this.index.set(b.id, this.bodies.length);
      this.bodies.push({ id: b.id, parent: b.parent, mass: b.massEarth, radiusKm: b.radiusKm, pos: [0, 0, 0], vel: [0, 0, 0], orbit: b.orbit });
    }
    // Comets feel every pull but are far too light to give one back.
    for (const c of system.comets ?? []) {
      this.index.set(c.id, this.bodies.length);
      this.bodies.push({ id: c.id, parent: 'star', mass: 0, radiusKm: c.nucleusKm, pos: [0, 0, 0], vel: [0, 0, 0], orbit: c.orbit });
    }
    this.placeOnRails(0);
    this.acc = this.bodies.map(() => [0, 0, 0]);
    // The shortest orbit sets the largest safe step for gravity mode.
    let shortest = Infinity;
    for (const b of this.bodies) if (b.orbit) shortest = Math.min(shortest, period(b.orbit, G * (this.bodies[this.index.get(b.parent)].mass + b.mass)));
    this.maxStep = Number.isFinite(shortest) ? shortest / 200 : 0.001;
  }

  /** Puts every body on its Kepler orbit at time t. Parents come before moons. */
  placeOnRails(t) {
    for (const b of this.bodies) {
      if (!b.orbit) continue;
      const parent = this.bodies[this.index.get(b.parent)];
      const s = keplerState(b.orbit, G * (parent.mass + b.mass), t);
      for (let k = 0; k < 3; k++) { b.pos[k] = parent.pos[k] + s.pos[k]; b.vel[k] = parent.vel[k] + s.vel[k]; }
    }
  }

  /** Switches between rails and gravity. Gravity starts from the current state. */
  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'gravity') {
      // Move to the frame where the total momentum is zero, so the system does not drift.
      let m = 0; const p = [0, 0, 0];
      for (const b of this.bodies) { m += b.mass; for (let k = 0; k < 3; k++) p[k] += b.mass * b.vel[k]; }
      for (const b of this.bodies) for (let k = 0; k < 3; k++) b.vel[k] -= p[k] / m;
      this.computeAcc();
    }
  }

  computeAcc() {
    const n = this.bodies.length;
    for (const a of this.acc) a[0] = a[1] = a[2] = 0;
    for (let i = 0; i < n; i++) {
      const bi = this.bodies[i];
      for (let j = i + 1; j < n; j++) {
        const bj = this.bodies[j];
        const dx = bj.pos[0] - bi.pos[0], dy = bj.pos[1] - bi.pos[1], dz = bj.pos[2] - bi.pos[2];
        // Softening at the sum of the radii keeps a close pass from blowing up.
        const soft = (bi.radiusKm + bj.radiusKm) / AU_KM;
        const r2 = dx * dx + dy * dy + dz * dz + soft * soft;
        const inv = 1 / (r2 * Math.sqrt(r2));
        const fi = G * bj.mass * inv, fj = G * bi.mass * inv;
        this.acc[i][0] += dx * fi; this.acc[i][1] += dy * fi; this.acc[i][2] += dz * fi;
        this.acc[j][0] -= dx * fj; this.acc[j][1] -= dy * fj; this.acc[j][2] -= dz * fj;
      }
    }
  }

  /** Advances by dt years. Gravity mode takes as many sub-steps as it needs. */
  advance(dt) {
    if (this.mode === 'rails') { this.time += dt; this.placeOnRails(this.time); return; }
    const steps = Math.max(1, Math.ceil(Math.abs(dt) / this.maxStep));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i], a = this.acc[i];
        for (let k = 0; k < 3; k++) { b.vel[k] += a[k] * h * 0.5; b.pos[k] += b.vel[k] * h; }
      }
      this.computeAcc();
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i], a = this.acc[i];
        for (let k = 0; k < 3; k++) b.vel[k] += a[k] * h * 0.5;
      }
    }
    this.time += dt;
  }

  /** Adds a free body, for example one thrown in by hand. Gravity mode only moves it. */
  addBody(id, mass, radiusKm, pos, vel) {
    this.index.set(id, this.bodies.length);
    this.bodies.push({ id, parent: null, mass, radiusKm, pos: [...pos], vel: [...vel], orbit: null });
    this.acc.push([0, 0, 0]);
    if (this.mode === 'gravity') this.computeAcc();
  }

  /** Total energy, for checking the integrator. Kinetic plus potential, in sim units. */
  energy() {
    let e = 0;
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      e += 0.5 * b.mass * (b.vel[0] * b.vel[0] + b.vel[1] * b.vel[1] + b.vel[2] * b.vel[2]);
      for (let j = i + 1; j < n; j++) {
        const c = this.bodies[j];
        const r = Math.hypot(c.pos[0] - b.pos[0], c.pos[1] - b.pos[1], c.pos[2] - b.pos[2]);
        e -= (G * b.mass * c.mass) / r;
      }
    }
    return e;
  }
}

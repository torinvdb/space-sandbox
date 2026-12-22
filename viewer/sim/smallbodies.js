// Comets, belts and meteor showers. Shared by the viewers and the command line
// tool, so it is plain JavaScript with types in smallbodies.d.ts.
//
// Units: AU, years and Earth masses, as in orbit.js. Sources:
//   comet gas release    Marsden, Sekanina and Yeomans (1973)
//   dust tail            Finson and Probstein (1968)
//   two-body motion      Curtis, "Orbital Mechanics for Engineering Students"
import { AU_KM, G, SUN_EARTH_MASSES, keplerState, period } from './orbit.js';

const YEAR_S = 3.15576e7;
export const DAYS = 365.25;
/** One AU a year in km/s. */
export const KM_S = AU_KM / YEAR_S;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export const starMu = (system) => G * system.star.massSun * SUN_EARTH_MASSES;

/**
 * Water ice turned to gas at r AU from a star of luminosity L Suns, against the
 * rate at 1 AU from the Sun. It falls off steeply past 2.8 AU, which is why
 * comets grow tails only near their star.
 */
export function iceActivity(r, luminosity = 1) {
  const x = r / Math.sqrt(luminosity) / 2.808;
  return 0.111262 * x ** -2.15 * (1 + x ** 5.093) ** -4.6142;
}

// Stumpff functions, which carry one formula across ellipses and hyperbolas.
function stumpff(z) {
  if (z > 1e-6) { const s = Math.sqrt(z); return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * z)]; }
  if (z < -1e-6) { const s = Math.sqrt(-z); return [(1 - Math.cosh(s)) / z, (Math.sinh(s) - s) / (s * -z)]; }
  return [0.5 - z / 24, 1 / 6 - z / 120];
}

/** Position and velocity after dt years for a body at pos with velocity vel under pull mu, on any kind of orbit. */
export function propagate(pos, vel, mu, dt) {
  const r0 = len(pos), vr = dot(pos, vel) / r0;
  const alpha = 2 / r0 - dot(vel, vel) / mu;
  const root = Math.sqrt(mu);
  // An ellipse turns at a steady mean rate. An open path starts from the straight-line guess.
  let x = alpha * r0 > 0.05 ? root * alpha * dt : (root * dt) / r0;
  for (let i = 0; i < 60; i++) {
    const z = alpha * x * x, [C, S] = stumpff(z);
    const F = ((r0 * vr) / root) * x * x * C + (1 - alpha * r0) * x * x * x * S + r0 * x - root * dt;
    const dF = ((r0 * vr) / root) * x * (1 - z * S) + (1 - alpha * r0) * x * x * C + r0;
    const step = F / dF;
    x -= step;
    if (Math.abs(step) < 1e-10) break;
  }
  const z = alpha * x * x, [C, S] = stumpff(z);
  const f = 1 - ((x * x) / r0) * C, g = dt - ((x * x * x) / root) * S;
  const at = pos.map((p, k) => p * f + vel[k] * g), r = len(at);
  const fd = (root / (r * r0)) * (z * S - 1) * x, gd = 1 - ((x * x) / r) * C;
  return { pos: at, vel: pos.map((p, k) => p * fd + vel[k] * gd) };
}

/** Where a comet is, how far from the star, and how hard it is boiling. */
export function cometState(comet, system, t) {
  const s = keplerState(comet.orbit, starMu(system), t);
  const r = len(s.pos);
  return { ...s, r, activity: iceActivity(r, system.star.luminosity) };
}

/** Times of closest approach between two dates. */
export function perihelia(comet, system, from, to) {
  const T = period(comet.orbit, starMu(system));
  const first = -(comet.orbit.meanAnomalyDeg / 360) * T;
  const out = [];
  for (let k = Math.ceil((from - first) / T); first + k * T <= to; k++) out.push(first + k * T);
  return out;
}

/**
 * The dust tail of a comet at pos moving at vel (relative to its star), as
 * positions relative to the comet for grains released `ages` years ago. Light
 * pushes on a grain with a share beta of the star's pull, so the smaller the
 * grain, the weaker the pull it feels and the further it drifts. Returns
 * betas.length * ages.length points, ages varying fastest, with the gas activity
 * at the time each age was released.
 */
export function dustTail(pos, vel, mu, luminosity, betas, ages) {
  const points = new Float32Array(betas.length * ages.length * 3), release = new Float32Array(ages.length);
  ages.forEach((age, j) => {
    const s = propagate(pos, vel, mu, -age);
    release[j] = iceActivity(len(s.pos), luminosity);
    betas.forEach((beta, i) => {
      points.set(sub(propagate(s.pos, s.vel, mu * (1 - beta), age).pos, pos), (i * ages.length + j) * 3);
    });
  });
  return { points, release };
}

/** Closest gap between two orbits, with the point on the planet's orbit. A coarse sweep, then finer ones round the best. */
export function orbitGap(planetOrbit, muPlanet, cometOrbit, muComet, side) {
  const Tp = period(planetOrbit, muPlanet), e = cometOrbit.e, Tc = period(cometOrbit, muComet);
  // Step the comet in eccentric anomaly, so the fast inner part of the path gets its share of samples.
  const cometAt = (E) => keplerState({ ...cometOrbit, meanAnomalyDeg: ((E - e * Math.sin(E)) * 180) / Math.PI }, muComet, 0);
  let best = { gap: Infinity, u: 0, E: 0 };
  let du = 1 / 90, dE = (2 * Math.PI) / 360;
  const E0 = side === 'in' ? -Math.PI : 0;
  for (let i = 0; i < 180; i++) {
    const c = cometAt(E0 + i * dE).pos;
    for (let k = 0; k < 90; k++) {
      const gap = len(sub(keplerState(planetOrbit, muPlanet, k * du * Tp).pos, c));
      if (gap < best.gap) best = { gap, u: k * du, E: E0 + i * dE };
    }
  }
  for (let pass = 0; pass < 5; pass++) {
    const centre = best;
    for (let i = -8; i <= 8; i++) for (let k = -8; k <= 8; k++) {
      const u = centre.u + (k * du) / 8, E = centre.E + (i * dE) / 8;
      const gap = len(sub(keplerState(planetOrbit, muPlanet, u * Tp).pos, cometAt(E).pos));
      if (gap < best.gap) best = { gap, u, E };
    }
    du /= 6; dE /= 6;
  }
  return { gap: best.gap, planetTime: best.u * Tp, cometVel: cometAt(best.E).vel, cometPeriod: Tc };
}

/**
 * Meteor showers of a planet. Grains spread all the way round a comet's orbit,
 * so a planet that crosses the path meets them on the same dates every year.
 * The speed adds the planet's own pull to the closing speed.
 */
export function meteorShowers(system, planetId) {
  const planet = system.bodies.find((b) => b.id === planetId);
  if (!planet || planet.parent !== 'star' || planet.atmosphere === 'none') return [];
  const mu = starMu(system), muP = mu + G * planet.massEarth;
  const escape = 11.186 * Math.sqrt((planet.massEarth * 6371) / planet.radiusKm);
  const showers = [];
  for (const comet of system.comets ?? []) {
    for (const side of ['in', 'out']) {
      const g = orbitGap(planet.orbit, muP, comet.orbit, mu, side);
      // Streams are a few hundredths of an AU across.
      if (g.gap > 0.06 * planet.orbit.a) continue;
      const vp = keplerState(planet.orbit, muP, g.planetTime).vel;
      const rel = sub(g.cometVel, vp), closing = len(rel) * KM_S;
      const speed = Math.hypot(closing, escape);
      showers.push({
        planet: planetId, comet: comet.id, name: `${comet.name}, ${side === 'in' ? 'inbound' : 'outbound'} stream`,
        /** Years after time zero, once each orbit of the planet. */
        peak: g.planetTime, every: period(planet.orbit, muP), gapAu: g.gap, speedKmS: speed,
        /** Direction the meteors come from, in the frame of the system. */
        radiant: rel.map((v) => -v / len(rel)),
        // Half width of the stream in days, and meteors an hour for one watcher at the peak.
        halfWidthDays: Math.max(0.6, (0.012 * planet.orbit.a) / len(vp) * DAYS),
        perHour: Math.round(120 * Math.exp(-((g.gap / (0.03 * planet.orbit.a)) ** 2)) * (comet.nucleusKm / 5) ** 0.5),
      });
    }
  }
  return showers.filter((s) => s.perHour >= 3);
}

/** Meteors an hour from one shower at time t, falling off on either side of the peak. */
export function showerRate(shower, t) {
  let d = (t - shower.peak) / shower.every;
  d -= Math.round(d);
  return shower.perHour * Math.exp(-Math.abs((d * shower.every * DAYS) / shower.halfWidthDays));
}

/** Everything dated between two times, in order: closest approaches of comets, shower peaks. */
export function systemEvents(system, from, to) {
  const events = [];
  for (const c of system.comets ?? []) for (const time of perihelia(c, system, from, to)) {
    events.push({ time, kind: 'comet', body: c.id, title: `${c.name} closest to the star`, detail: `${c.perihelionAu.toFixed(2)} AU` });
  }
  for (const b of system.bodies) {
    if (b.parent !== 'star' || !b.world || !(b.world.oceanFraction > 0)) continue;
    for (const s of meteorShowers(system, b.id)) {
      for (let time = s.peak + Math.ceil((from - s.peak) / s.every) * s.every; time <= to; time += s.every) {
        events.push({ time, kind: 'shower', body: b.id, title: `Meteor shower on ${b.id}`, detail: `${s.perHour} an hour from ${s.comet}, ${s.speedKmS.toFixed(0)} km/s` });
      }
    }
  }
  return events.sort((a, b) => a.time - b.time);
}

/**
 * Bodies of a belt as orbit elements: a (AU), e, inclination, node, periapsis,
 * mean anomaly (radians), radius in km and a tint from 0 (stony) to 1 (dark, carbon-rich).
 */
export function beltBodies(belt, count, seed) {
  let h = seed >>> 0;
  const rand = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const out = new Float32Array(count * 8);
  const ice = belt.kind === 'ice belt';
  const gaps = belt.resonances.filter((r) => r.effect === 'gap'), crowds = belt.resonances.filter((r) => r.effect === 'crowd');
  for (let i = 0; i < count; i++) {
    let a = 0, crowded = false;
    for (let tries = 0; tries < 40; tries++) {
      crowded = crowds.length > 0 && rand() < 0.18;
      a = crowded ? crowds[0].a + gauss() * crowds[0].halfWidthAu * 0.5 : belt.innerAu + (belt.outerAu - belt.innerAu) * (ice ? (rand() + rand()) / 2 : rand());
      if (!gaps.some((g) => Math.abs(a - g.a) < g.halfWidthAu * (0.7 + 0.6 * rand()))) break;
    }
    // Rayleigh spreads: the asteroid belt has a mean e near 0.15 and i near 8 degrees.
    const e = Math.min(0.35, (crowded ? 0.16 : ice ? 0.05 : 0.11) * Math.sqrt(-2 * Math.log(1 - rand())));
    const inc = Math.min(0.6, (ice ? 0.06 : 0.11) * Math.sqrt(-2 * Math.log(1 - rand())));
    // Collisions leave ten times as many bodies for each 2.5 step down in size (Dohnanyi 1969).
    const radius = Math.min(500, (ice ? 25 : 5) * (1 - rand()) ** (-1 / 2.5));
    const across = (a - belt.innerAu) / (belt.outerAu - belt.innerAu);
    out.set([a, e, inc, rand() * 2 * Math.PI, rand() * 2 * Math.PI, rand() * 2 * Math.PI, radius, ice ? 0.5 + 0.5 * rand() : rand() < 0.15 + 0.7 * across ? 1 : 0], i * 8);
  }
  return out;
}

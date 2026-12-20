// Wind, waves and sea currents for the ground view, worked out from the weather.
// Units are metres and seconds. Angles are in radians from +x toward +z.
//
// The wind has a steady direction and speed set by the sliders. Both drift slowly,
// and a storm swings and shakes them harder. Waves grow toward the sea state for
// that wind, limited by how far the wind has blown over open water. The sea also
// carries a tidal stream, which turns every few minutes (sped up from 12.4 hours),
// and a drift at the surface pushed by the wind.

const G = 9.81;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Wind speed in m/s for the wind slider (0 to 1) and rain (0 to 1). */
export const windSpeed = (wind, rain) => wind * 16 + rain * 7;

/**
 * Significant wave height (m) and wavelength of the longest waves (m) for a wind
 * of speed u (m/s) blowing over fetch metres of water. Fetch-limited growth from
 * JONSWAP, capped at a fully developed sea (Pierson and Moskowitz).
 */
export function seaState(u, fetch) {
  const v = Math.max(u, 0.5);
  const x = (G * fetch) / (v * v);
  const hs = Math.min(1.6e-3 * Math.sqrt(x), 0.21) * (v * v) / G;
  const tp = (Math.min(0.286 * Math.cbrt(x), 7.14) * v) / G;
  const period = Math.max(tp, 0.6);
  return { hs, length: (G * period * period) / (2 * Math.PI), period };
}

/**
 * Turn the sliders into the motion of air and water at time t (seconds), and step
 * the running totals in s forward by dt. s is any object; it is filled in on the first call.
 * Returns the values the shaders read.
 */
export function stepWeather(s, t, dt, { wind, rain, heading = 0.6, seed = 0, size = 4000, tideSpeed = 0.25 }) {
  const storm = clamp((rain - 0.25) / 0.6);
  // Direction: a slow wander, and in a storm larger, quicker swings.
  const veer = 0.2 * Math.sin(t / 97 + seed) + 0.08 * Math.sin(t / 31 + seed * 2.1) + storm * 0.35 * Math.sin(t / 23 + seed * 3.7);
  const angle = heading + veer;
  // Speed: spells of stronger and lighter wind over tens of seconds.
  const breathe = 1 + (0.12 + 0.25 * storm) * Math.sin(t / 17 + seed) + 0.06 * Math.sin(t / 7.3 + seed * 5);
  const speed = windSpeed(wind, rain) * Math.max(0.2, breathe);
  const dir = [Math.cos(angle), Math.sin(angle)];
  const gustiness = clamp(0.25 + 0.2 * Math.min(1, wind) + 0.5 * storm, 0, 1);

  // Waves at sea build up toward the state for this wind and lag behind its direction.
  // A long swell from far-off storms is always there. Lakes see only their own width.
  const sea = seaState(speed, 300000);
  const lake = seaState(speed, size);
  const first = s.hs === undefined;
  const ease = first ? 1 : Math.min(1, dt / 25);
  const swellH = Math.max(sea.hs, 0.5);
  s.hs = first ? swellH : s.hs + (swellH - s.hs) * ease;
  s.length = first ? Math.max(sea.length, 60) : s.length + (Math.max(sea.length, 60) - s.length) * ease;
  s.waveAngle = first ? angle : s.waveAngle + Math.atan2(Math.sin(angle - s.waveAngle), Math.cos(angle - s.waveAngle)) * Math.min(1, dt / 30);
  // The phase of the longest waves; shorter ones run at sqrt(length ratio) of this.
  s.phase = (s.phase ?? 0) + Math.sqrt((2 * Math.PI * G) / s.length) * dt;

  // Tidal stream along one axis, turning every four minutes, and wind drift at the surface (3% of the wind).
  const tideAxis = heading + 1.1 + seed;
  const tide = tideSpeed * Math.sin((2 * Math.PI * t) / 480 + seed);
  const tideV = [Math.cos(tideAxis) * tide, Math.sin(tideAxis) * tide];
  const driftV = [dir[0] * speed * 0.03, dir[1] * speed * 0.03];

  s.air = s.air ?? [0, 0];
  s.air[0] += dir[0] * speed * dt; s.air[1] += dir[1] * speed * dt;
  s.water = s.water ?? [0, 0];
  s.water[0] += (tideV[0] + driftV[0]) * dt; s.water[1] += (tideV[1] + driftV[1]) * dt;
  // Clouds ride faster air aloft.
  const aloft = 5 + speed * 1.4;
  s.cloud = s.cloud ?? [0, 0];
  s.cloud[0] += dir[0] * aloft * dt; s.cloud[1] += dir[1] * aloft * dt;

  return {
    dir, speed, gustiness, storm,
    // The old 0 to 1.5 scale that the clouds, rain and plants were tuned to.
    strength: speed / 16,
    waves: { hs: s.hs, length: s.length, phase: s.phase, dir: [Math.cos(s.waveAngle), Math.sin(s.waveAngle)] },
    lake: { hs: Math.min(lake.hs, 1.5), length: Math.max(lake.length, 1.5) },
    tide: tideV, drift: driftV,
    air: s.air, water: s.water, cloud: s.cloud,
  };
}

/**
 * Weather that changes by itself: fronts pass every few minutes, bringing cloud,
 * then rain and stronger wind, then clearing. Returns slider values from 0 to 1.
 */
export function weatherAt(t, seed = 0) {
  const front = Math.sin((2 * Math.PI * t) / 420 + seed) + 0.45 * Math.sin((2 * Math.PI * t) / 173 + seed * 2.3);
  const p = clamp((front + 1.45) / 2.9);
  const clouds = clamp(0.1 + 0.95 * p);
  const rain = clamp((p - 0.62) / 0.3);
  const wind = clamp(0.12 + 0.35 * p + 0.25 * rain + 0.08 * Math.sin(t / 19 + seed));
  return { clouds, rain, wind };
}

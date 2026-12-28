// Meteors as streaks on the sky dome, for the ground view. Each second of the
// clock has its own draw, so a frame at a given time always shows the same sky.
//
// Directions are [east, up, south], the ground view's x, y and z.
import { keplerState } from './orbit.js';
import { showerRate, starMu } from './smallbodies.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const DEG = Math.PI / 180;
/** Meteors start to glow at about this height. */
const GLOW_KM = 105;

function hash(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x7feb352d) ^ Math.imul(b + 0x51ed, 0x846ca68b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** The planet's spin axis in the frame of the system, as the system view tips it. */
export function spinAxis(body) {
  const tilt = (body.axialTiltDeg ?? 0) * DEG, node = (body.orbit.nodeDeg ?? 0) * DEG;
  return [Math.sin(tilt) * Math.cos(node), Math.cos(tilt), Math.sin(tilt) * Math.sin(node)];
}

/**
 * Turns a direction in the system's frame into [east, up, south] for someone at
 * latitude latDeg when the local clock reads `hour`, at time t in years.
 */
export function toLocalSky(dir, system, body, t, latDeg, hour) {
  const axis = spinAxis(body);
  const sun = unit(keplerState(body.orbit, starMu(system), t).pos.map((v) => -v));
  // The spot on the equator facing the star, then turned east by the hours past noon.
  const noon = unit(sun.map((v, k) => v - axis[k] * dot(sun, axis)));
  const east0 = cross(axis, noon), a = (hour - 12) * 15 * DEG, lat = latDeg * DEG;
  const under = noon.map((v, k) => v * Math.cos(a) + east0[k] * Math.sin(a));
  const up = under.map((v, k) => v * Math.cos(lat) + axis[k] * Math.sin(lat));
  const east = unit(cross(axis, under)), north = cross(up, east);
  return [dot(dir, east), dot(dir, up), -dot(dir, north)];
}

/**
 * The meteors glowing at `time` seconds. sources: [{ radiant, perHour, speedKmS }],
 * with radiant null for strays from anywhere. perHour is for a radiant overhead;
 * fewer come as it sinks, and none once it has set.
 * Returns up to `most` of { from, to, glow, green }: the streak's two ends on the
 * sky, how bright it is now, and how green (magnesium, in fast ones).
 */
export function meteorsAt(time, sources, seed = 1, most = 6) {
  const out = [];
  sources.forEach((s, si) => {
    const height = s.radiant ? s.radiant[1] : 1;
    if (height <= 0.02) return;
    const perSecond = (s.perHour * height) / 3600;
    for (let sec = Math.floor(time) - 3; sec <= time; sec++) for (let k = 0; k < Math.ceil(perSecond); k++) {
      const d = (ch) => hash(sec * 64 + si * 16 + k, seed * 32 + ch);
      if (d(0) >= perSecond - k) continue;
      const began = sec + d(1);
      // Where it shows: anywhere on the dome, thicker low down where one looks through more sky.
      const el = Math.asin(0.12 + 0.83 * d(2)), az = 2 * Math.PI * d(3);
      const at = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
      const source = s.radiant ?? unit([d(4) - 0.5, 0.2 + d(5), d(6) - 0.5]);
      // It runs along the great circle that leads back to the radiant.
      const away = Math.acos(Math.max(-1, Math.min(1, dot(at, source))));
      const heading = unit(at.map((v, i) => v * Math.cos(away) - source[i]));
      const range = GLOW_KM / Math.max(at[1], 0.15);
      const rate = (s.speedKmS * Math.sin(away)) / range;
      // Bright ones are rare: magnitudes follow a population index near 2.5.
      const bright = Math.min(12, 0.5 * (1 - d(7)) ** -0.75);
      const lasts = 0.25 + 0.35 * d(8) + 0.12 * bright, age = time - began;
      const train = s.speedKmS > 45 ? 0.9 : 0.25;
      if (age < 0 || age > lasts + train || rate * lasts < 0.01) continue;
      const point = (angle) => at.map((v, i) => v * Math.cos(angle) + heading[i] * Math.sin(angle));
      const head = Math.min(age, lasts), tail = Math.max(0, head - 0.22 - 0.05 * bright, age - lasts);
      const flare = Math.sin(Math.PI * Math.min(1, (head / lasts) ** 0.7)) + 0.15;
      out.push({ from: point(rate * Math.min(tail, head * 0.98)), to: point(rate * head), glow: bright * (age <= lasts ? flare : 0.25 * (1 - (age - lasts) / train)), green: Math.min(1, s.speedKmS / 70) });
    }
  });
  return out.sort((a, b) => b.glow - a.glow).slice(0, most);
}

/** Meteor sources over a place at time t (years) and local hour: its showers that are on, and strays. */
export function sourcesAt(system, body, showers, t, latDeg, hour) {
  const list = [{ radiant: null, perHour: 8, speedKmS: 30 }];
  for (const s of showers) {
    const perHour = showerRate(s, t);
    if (perHour > 0.5) list.push({ radiant: toLocalSky(s.radiant, system, body, t, latDeg, hour), perHour, speedKmS: s.speedKmS });
  }
  return list;
}

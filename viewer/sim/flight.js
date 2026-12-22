// Camera paths between the star system, a planet and the ground. Pure maths, shared with the tests.
// Longitude and latitude are in radians here. A planet camera is { lon, lat, dist }, with dist in planet radii.

const TAU = 2 * Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** An angle brought into -pi to pi. */
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const ease = (p) => { const t = clamp(p, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

/** Unit vector from the planet's centre, with y through the north pole. */
export const direction = (lon, lat) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
export const angleBetween = (a, b) => {
  const u = direction(a.lon, a.lat), v = direction(b.lon, b.lat);
  return Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1));
};

/** Hour of the day at a longitude, 0 to 24, with the sun over sunLon at noon. East is later. */
export const localHour = (lon, sunLon) => (((12 + (wrap(lon - sunLon) * 24) / TAU) % 24) + 24) % 24;
/** Where the sun has to stand for it to be this hour at a longitude. */
export const sunLonFor = (lon, hour) => wrap(lon - ((hour - 12) / 24) * TAU);

/** The nearest hour with enough light to land by: unchanged by day, early morning or late afternoon by night. */
export function landingHour(hour) {
  if (hour >= 8 && hour <= 16.5) return hour;
  return hour < 8 ? 8 : 16.5;
}

/**
 * A path from one planet camera to another along the great circle between them. Height above
 * the ground changes by an equal factor each moment. A long trip rises first, so that the
 * ground does not race past.
 */
export function planetPath(from, to) {
  const u = direction(from.lon, from.lat), v = direction(to.lon, to.lat), angle = angleBetween(from, to), s = Math.sin(angle);
  const h0 = Math.max(1e-4, from.dist - 1), h1 = Math.max(1e-4, to.dist - 1);
  const crest = Math.max(0, Math.log(clamp(angle, 0, 1.6) / Math.max(h0, h1)));
  return (p) => {
    // Turn over the target before the last of the descent.
    const turn = ease(Math.min(1, p / 0.7)), t = ease(p);
    const a = s < 1e-5 ? 1 - turn : Math.sin((1 - turn) * angle) / s, b = s < 1e-5 ? turn : Math.sin(turn * angle) / s;
    const d = u.map((x, k) => a * x + b * v[k]), len = Math.hypot(...d) || 1;
    return {
      lon: Math.atan2(d[0], d[2]), lat: Math.asin(clamp(d[1] / len, -1, 1)),
      dist: 1 + Math.exp(Math.log(h0) + (Math.log(h1) - Math.log(h0)) * t + crest * Math.sin(Math.PI * t) ** 2),
    };
  };
}

/** Straight down from high over a patch to eye height: metres above the ground and pitch in radians. */
export function groundPath(top, eye, pitch) {
  return (p) => {
    const t = ease(p);
    return {
      above: Math.exp(Math.log(top) + (Math.log(Math.max(0.5, eye)) - Math.log(top)) * t),
      // Stay looking down until the ground is near, then level out.
      pitch: -1.5 + (pitch + 1.5) * ease((p - 0.35) / 0.65),
    };
  };
}

/** The baked place nearest to a spot, and how far away it is in km. */
export function nearestPlace(places, spot, radiusKm) {
  let best = null;
  for (const place of places) {
    const km = angleBetween(place, spot) * radiusKm;
    if (!best || km < best.km) best = { ...place, km };
  }
  return best;
}

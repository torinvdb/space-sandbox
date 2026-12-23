// Height of the moving water surface at a point, by the same six wave trains the shaders
// draw (waveTrain and waveShift in ground-shaders.js). The viewer needs it to tell
// whether the eye is under a crest or over a trough.

const TURN = [0, 0.42, -0.5, 0.8, -0.24, 1.05], LEN = [1, 0.61, 0.4, 0.26, 0.16, 0.1], AMP = [0.5, 0.33, 0.24, 0.16, 0.11, 0.08];

/**
 * How far the surface stands above still water at (x, z), in metres. waves holds the height and length of the
 * longest train in metres, its phase in radians and the way it runs. depth is the depth of the water. Trains
 * shorter than smallest are left out, as they are from a mesh too coarse to show them. first skips the longest trains,
 * where the map of the swell (shore.js) stands in for them.
 */
export function waveLift(x, z, { hs, length, phase, dir }, depth, smallest = 0, first = 0) {
  const ease = (low, high, v) => { const t = Math.max(0, Math.min(1, (v - low) / (high - low))); return t * t * (3 - 2 * t); };
  const trains = LEN.map((part, i) => {
    const c = Math.cos(TURN[i]), s = Math.sin(TURN[i]), k = (2 * Math.PI) / Math.max(length * part, 0.2);
    const keep = smallest > 0 ? ease(smallest, smallest * 2, length * part) : 1;
    const a = Math.min(hs * AMP[i], 0.09 / k, depth * 0.35);
    return { dx: dir[0] * c - dir[1] * s, dz: dir[0] * s + dir[1] * c, k, a, phase: phase / Math.sqrt(part), steep: Math.min(0.75 / (k * Math.max(a, 1e-4) * LEN.length), 1) * a * keep, lift: a * keep };
  }).slice(first);
  // The water at (x, z) was carried there from the side, so step back to where it started.
  let px = x, pz = z;
  for (let pass = 0; pass < 4; pass++) {
    let sx = 0, sz = 0;
    for (const t of trains) { const push = t.steep * Math.cos(t.k * (t.dx * px + t.dz * pz) - t.phase); sx += t.dx * push; sz += t.dz * push; }
    px = x - sx; pz = z - sz;
  }
  return trains.reduce((sum, t) => sum + t.lift * Math.sin(t.k * (t.dx * px + t.dz * pz) - t.phase), 0) * ease(0, 1.5, depth);
}

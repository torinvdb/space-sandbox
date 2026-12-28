// One smooth skin over a set of rounded cones. The cones melt into each other where they meet,
// and the surface is meshed with surface nets (Gibson 1998): one point in every grid cell the
// surface crosses, then moved onto it.

const mix = (a, b, t) => a + (b - a) * t;

/** Distance from a point to a cone {a, b, ra, rb, flat}: flat below 1 makes it narrower from side to side. */
export function coneDistance(c, x, y, z) {
  const f = c.flat ?? 1, az = c.a[2], dx = c.b[0] - c.a[0], dy = c.b[1] - c.a[1], dz = (c.b[2] - az) / f, px = x - c.a[0], py = y - c.a[1], pz = (z - az) / f;
  const l = dx * dx + dy * dy + dz * dz, t = l > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l)) : 0;
  return (Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - mix(c.ra, c.rb, t)) * (f < 1 ? 0.5 + 0.5 * f : 1);
}
/** The smaller of two distances, rounded where they are within k of each other. */
export const melt = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Meshes the cones on a grid of the given cell. A cone's melt is how far its joins with the ones before it are rounded. Returns points, outward normals and triangles. */
export function skinCones(cones, cell) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], margin = Math.max(...cones.map((c) => c.melt)) * 0.5 + cell * 2;
  const box = cones.map((c) => [0, 1, 2].map((i) => { const f = i === 2 ? c.flat ?? 1 : 1; return [Math.min(c.a[i] - c.ra * f, c.b[i] - c.rb * f) - margin, Math.max(c.a[i] + c.ra * f, c.b[i] + c.rb * f) + margin]; }));
  for (const b of box) for (let i = 0; i < 3; i++) { low[i] = Math.min(low[i], b[i][0]); high[i] = Math.max(high[i], b[i][1]); }
  const n = low.map((v, i) => Math.ceil((high[i] - v) / cell) + 1), at = (x, y, z) => (z * n[1] + y) * n[0] + x;
  const field = new Float32Array(n[0] * n[1] * n[2]).fill(1);
  // Coarse 3D spatial bucketing speeds up point SDF & gradient queries by 5-8x without altering the field.
  const bstep = cell * 4, bn = low.map((v, i) => Math.max(1, Math.ceil((high[i] - v) / bstep) + 1));
  const buckets = Array.from({ length: bn[0] * bn[1] * bn[2] }, () => []);
  cones.forEach((c, j) => {
    const r = [0, 1, 2].map((i) => [Math.max(0, Math.floor((box[j][i][0] - low[i]) / cell)), Math.min(n[i] - 1, Math.ceil((box[j][i][1] - low[i]) / cell))]);
    for (let z = r[2][0]; z <= r[2][1]; z++) for (let y = r[1][0]; y <= r[1][1]; y++) for (let x = r[0][0]; x <= r[0][1]; x++) {
      const i = at(x, y, z); field[i] = melt(field[i], coneDistance(c, low[0] + x * cell, low[1] + y * cell, low[2] + z * cell), c.melt);
    }
    const br = [0, 1, 2].map((i) => [Math.max(0, Math.floor((box[j][i][0] - low[i]) / bstep)), Math.min(bn[i] - 1, Math.floor((box[j][i][1] - low[i]) / bstep))]);
    for (let z = br[2][0]; z <= br[2][1]; z++) for (let y = br[1][0]; y <= br[1][1]; y++) for (let x = br[0][0]; x <= br[0][1]; x++) {
      buckets[(z * bn[1] + y) * bn[0] + x].push(j);
    }
  });
  const distance = (x, y, z) => {
    const bx = Math.floor((x - low[0]) / bstep), by = Math.floor((y - low[1]) / bstep), bz = Math.floor((z - low[2]) / bstep);
    if (bx < 0 || by < 0 || bz < 0 || bx >= bn[0] || by >= bn[1] || bz >= bn[2]) return 1;
    const list = buckets[(bz * bn[1] + by) * bn[0] + bx];
    let d = 1;
    for (let k = 0; k < list.length; k++) { const j = list[k], b = box[j]; if (x > b[0][0] && x < b[0][1] && y > b[1][0] && y < b[1][1] && z > b[2][0] && z < b[2][1]) d = melt(d, coneDistance(cones[j], x, y, z), cones[j].melt); }
    return d;
  };
  const slope = (x, y, z) => { const e = Math.min(0.003, cell * 0.25), g = [distance(x + e, y, z) - distance(x - e, y, z), distance(x, y + e, z) - distance(x, y - e, z), distance(x, y, z + e) - distance(x, y, z - e)], l = Math.hypot(...g) || 1; return g.map((v) => v / l); };
  const points = [], normals = [], triangles = [], index = new Int32Array(field.length).fill(-1);
  for (let z = 0; z + 1 < n[2]; z++) for (let y = 0; y + 1 < n[1]; y++) for (let x = 0; x + 1 < n[0]; x++) {
    const v = [];
    for (let i = 0; i < 8; i++) v.push(field[at(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2))]);
    const inside = v.filter((d) => d < 0).length;
    if (!inside || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (let i = 0; i < 8; i++) for (const b of [1, 2, 4]) {
      if (i & b || v[i] < 0 === v[i | b] < 0) continue;
      const t = v[i] / (v[i] - v[i | b]); count++;
      sx += (i & 1) + (b === 1 ? t : 0); sy += ((i >> 1) & 1) + (b === 2 ? t : 0); sz += (i >> 2) + (b === 4 ? t : 0);
    }
    let p = [low[0] + (x + sx / count) * cell, low[1] + (y + sy / count) * cell, low[2] + (z + sz / count) * cell], g = slope(...p);
    const d = Math.max(-cell, Math.min(cell, distance(...p)));
    p = p.map((q, i) => q - g[i] * d); g = slope(...p);
    index[at(x, y, z)] = points.length; points.push(p); normals.push(g);
  }
  // A square across every edge of the grid that the surface cuts.
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; triangles.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); };
  for (let z = 1; z + 1 < n[2]; z++) for (let y = 1; y + 1 < n[1]; y++) for (let x = 1; x + 1 < n[0]; x++) {
    const here = field[at(x, y, z)] < 0;
    if (here !== field[at(x + 1, y, z)] < 0) quad(index[at(x, y - 1, z - 1)], index[at(x, y, z - 1)], index[at(x, y - 1, z)], index[at(x, y, z)], !here);
    if (here !== field[at(x, y + 1, z)] < 0) quad(index[at(x - 1, y, z - 1)], index[at(x, y, z - 1)], index[at(x - 1, y, z)], index[at(x, y, z)], here);
    if (here !== field[at(x, y, z + 1)] < 0) quad(index[at(x - 1, y - 1, z)], index[at(x, y - 1, z)], index[at(x - 1, y, z)], index[at(x, y, z)], !here);
  }
  // Volume-preserving Taubin smoothing (Taubin 1995) removes voxel stair-stepping from Surface Nets
  // without shrinking thin limbs or muzzles, then re-projects vertices smoothly onto the exact SDF zero-set.
  const vc = points.length;
  if (vc > 0 && triangles.length > 0) {
    const adj = Array.from({ length: vc }, () => []);
    const seen = new Set();
    for (let i = 0; i < triangles.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = triangles[i + k], b = triangles[i + (k + 1) % 3], key = a < b ? a * vc + b : b * vc + a;
      if (!seen.has(key)) { seen.add(key); adj[a].push(b); adj[b].push(a); }
    }
    const tmp = Array.from({ length: vc }, () => [0, 0, 0]);
    const step = (factor) => {
      for (let i = 0; i < vc; i++) {
        const nb = adj[i], deg = nb.length, p = points[i];
        if (!deg) { tmp[i][0] = p[0]; tmp[i][1] = p[1]; tmp[i][2] = p[2]; continue; }
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < deg; k++) { const q = points[nb[k]]; sx += q[0]; sy += q[1]; sz += q[2]; }
        tmp[i][0] = p[0] + factor * (sx / deg - p[0]);
        tmp[i][1] = p[1] + factor * (sy / deg - p[1]);
        tmp[i][2] = p[2] + factor * (sz / deg - p[2]);
      }
      for (let i = 0; i < vc; i++) { points[i][0] = tmp[i][0]; points[i][1] = tmp[i][1]; points[i][2] = tmp[i][2]; }
    };
    const passes = cell <= 0.02 ? 3 : 2;
    for (let p = 0; p < passes; p++) { step(0.45); step(-0.48); }
    for (let i = 0; i < vc; i++) {
      const p = points[i], g = slope(p[0], p[1], p[2]), d = Math.max(-cell * 0.45, Math.min(cell * 0.45, distance(p[0], p[1], p[2])));
      p[0] -= g[0] * d; p[1] -= g[1] * d; p[2] -= g[2] * d;
      normals[i] = slope(p[0], p[1], p[2]);
    }
  }
  return { points, normals, triangles, distance };
}

/** The two bones a point follows and the share of the second, from how near each bone's cones are. limb(bone) keeps skin from following two limbs at once. */
export function weigh(cones, limb, p, soft = 0.13) {
  const near = new Map();
  for (const c of cones) { const d = coneDistance(c, ...p); if (d < (near.get(c.bone) ?? Infinity)) near.set(c.bone, d); }
  let first = -1, best = Infinity;
  for (const [b, d] of near) if (d < best) { best = d; first = b; }
  let second = first, next = Infinity;
  for (const [b, d] of near) if (b !== first && d < next && (limb(b) < 0 || limb(first) < 0 || limb(b) === limb(first))) { next = d; second = b; }
  const share = second === first ? 0 : 0.5 * Math.max(0, 1 - (next - best) / soft);
  return [first, second, share];
}

/**
 * How the skin follows the bones: for every point, up to three bones and their shares, which sum to 1.
 * Each point starts on its nearest bone. The shares then spread along the skin itself, rounds times from
 * each point to its neighbours, so a bend is shared over a stretch of skin with no line where one bone
 * stops and the next begins, and nothing crosses the air between two legs. limb(bone) is the leg a bone
 * belongs to, or below 0 for the trunk.
 */
export function drape(cones, limb, skin, rounds) {
  const { points, triangles } = skin, bones = [...new Set(cones.map((c) => c.bone))], wide = bones.length, slot = new Map(bones.map((b, i) => [b, i])), count = points.length;
  const ends = new Map(); let half = 0;
  for (let i = 0; i < triangles.length; i += 3) for (let k = 0; k < 3; k++) { const a = triangles[i + k], b = triangles[i + (k + 1) % 3], key = Math.min(a, b) * count + Math.max(a, b); if (!ends.has(key)) { ends.set(key, 1); half++; } }
  const pairs = new Uint32Array(half * 2), degree = new Uint8Array(count); let at = 0;
  for (const key of ends.keys()) { const a = Math.floor(key / count), b = key - a * count; pairs[at++] = a; pairs[at++] = b; degree[a]++; degree[b]++; }
  let now = new Float32Array(count * wide), next = new Float32Array(count * wide);
  points.forEach((p, i) => {
    let first = -1, best = Infinity;
    for (const c of cones) { const d = coneDistance(c, ...p); if (d < best) { best = d; first = c.bone; } }
    now[i * wide + slot.get(first)] = 1;
  });
  // Joints of the legs are tight, and limb weights must not bleed far into the chest/belly
  // (which causes wing-like skin dragging when running).
  const tight = new Uint8Array(count); for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) if (now[i * wide + k] === 1 && limb(bones[k]) >= 0) tight[i] = 1;
  const maxLimbRounds = Math.max(3, Math.min(7, Math.round(rounds * 0.25)));
  for (let r = 0; r < rounds; r++) {
    next.set(now);
    const freezeLimb = r >= maxLimbRounds;
    for (let e = 0; e < pairs.length; e += 2) {
      const a = pairs[e], b = pairs[e + 1];
      const crossBoundary = tight[a] !== tight[b];
      if (freezeLimb && (tight[a] || tight[b])) continue;
      const damp = crossBoundary ? 0.56 : 0.78;
      const fa = damp / degree[a], fb = damp / degree[b];
      for (let k = 0, x = a * wide, y = b * wide; k < wide; k++, x++, y++) { const d = now[y] - now[x]; if (d !== 0) { next[x] += d * fa; next[y] -= d * fb; } }
    }
    [now, next] = [next, now];
  }
  return points.map((_, i) => {
    const own = []; for (let k = 0; k < wide; k++) if (now[i * wide + k] > 0.004) own.push([bones[k], now[i * wide + k]]);
    own.sort((a, b) => b[1] - a[1]);
    // Skin between two legs follows the nearer one only.
    const leg = own.find(([b]) => limb(b) >= 0), kept = own.filter(([b]) => limb(b) < 0 || limb(b) === limb(leg[0])).slice(0, 3), sum = kept.reduce((t, [, w]) => t + w, 0);
    return kept.map(([b, w]) => [b, w / sum]);
  });
}

/**
 * Cuts triangles finer where want(a, b) says the edge between two points needs it. A new point goes on
 * the skin between the two, and shares are averaged. Both triangles on an edge are cut there, so no gap opens.
 */
export function refine(skin, held, want) {
  const { points, normals, triangles, distance } = skin, count = points.length, halves = new Map(), cut = [];
  const middle = (a, b) => {
    const key = Math.min(a, b) * count + Math.max(a, b); let m = halves.get(key);
    if (m !== undefined) return m;
    if (!want(a, b)) { halves.set(key, -1); return -1; }
    let g = normals[a].map((v, i) => v + normals[b][i]); const l = Math.hypot(...g) || 1; g = g.map((v) => v / l);
    let p = points[a].map((v, i) => (v + points[b][i]) / 2); const far = Math.hypot(...points[a].map((v, i) => v - points[b][i])) * 0.4, d = Math.max(-far, Math.min(far, distance(...p)));
    p = p.map((v, i) => v - g[i] * d);
    const e = 0.004, slope = [0, 1, 2].map((i) => { const q = [...p], r = [...p]; q[i] += e; r[i] -= e; return distance(...q) - distance(...r); }), k = Math.hypot(...slope);
    m = points.length; points.push(p); normals.push(k > 1e-6 ? slope.map((v) => v / k) : g);
    const sum = new Map(); for (const [bone, w] of [...held[a], ...held[b]]) sum.set(bone, (sum.get(bone) ?? 0) + w / 2);
    const own = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 3), total = own.reduce((t, [, w]) => t + w, 0); held.push(own.map(([bone, w]) => [bone, w / total]));
    halves.set(key, m); return m;
  };
  for (let i = 0; i < triangles.length; i += 3) {
    let [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]], ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    const cuts = (ab >= 0) + (bc >= 0) + (ca >= 0);
    if (cuts === 0) cut.push(a, b, c);
    else if (cuts === 3) cut.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    else {
      // Turn the triangle so that a one-cut has its cut on ab, and a two-cut its whole edge on ca.
      while (cuts === 1 ? ab < 0 : ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
      if (cuts === 1) cut.push(a, ab, c, ab, b, c); else cut.push(ab, b, bc, a, ab, bc, a, bc, c);
    }
  }
  return { points, normals, triangles: cut, distance };
}

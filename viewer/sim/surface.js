// One smooth skin over a set of parts: rounded cones, and lofts drawn through sections along a
// curve. The parts melt into each other where they meet, swells raise muscles and press hollows
// into them, and the surface is meshed with surface nets (Gibson 1998): one point in every grid cell the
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

// Values between rows of numbers without overshoot (Fritsch and Carlson 1980).
function monotone(at, rows, t) {
  const n = rows.length; let i = 0; while (i < n - 2 && t > at[i + 1]) i++;
  const h = at[i + 1] - at[i] || 1e-9, w = Math.min(1, Math.max(0, (t - at[i]) / h)), step = (k) => (k < 0 || k >= n - 1 ? null : (at[k + 1] - at[k]) || 1e-9);
  return rows[i].map((a, e) => {
    const b = rows[i + 1][e], d = (b - a) / h, near = (k) => { const l = step(k); return l === null ? null : (rows[k + 1][e] - rows[k][e]) / l; };
    const slope = (o) => (o === null ? d : o * d <= 0 ? 0 : (2 * o * d) / (o + d)), m0 = slope(near(i - 1)) * h, m1 = slope(near(i + 1)) * h, w2 = w * w, w3 = w2 * w;
    return (2 * w3 - 3 * w2 + 1) * a + (w3 - 2 * w2 + w) * m0 + (3 * w2 - 2 * w3) * b + (w3 - w2) * m1;
  });
}
/**
 * A loft: sections along a smooth curve through rows of { p, up, down, wide, bone, peak, keel, mid }. up lies to the left of
 * the way the curve runs in the plane of the body, down to its right, wide to each side. peak and keel are how pointed the
 * two halves of a section are (2 round, 1.4 a ridge, 3 flat), and mid, -1 to 1, is the height at which it is widest.
 */
export function loft(rows, melt, steps = 6) {
  const at = [0]; rows.slice(1).forEach((o, i) => at.push(at[i] + Math.max(1e-5, Math.hypot(...o.p.map((v, e) => v - rows[i].p[e])))));
  const numbers = rows.map((o) => [...o.p, o.up, o.down, o.wide, o.peak ?? 2, o.keel ?? 2, o.mid ?? 0]), curve = (t) => {
    // The line itself is a smooth curve through the points (Catmull and Rom 1974, by length); sizes never overshoot.
    let i = 0; while (i < rows.length - 2 && t > at[i + 1]) i++; const w = (t - at[i]) / (at[i + 1] - at[i]), q = (k) => rows[Math.max(0, Math.min(rows.length - 1, k))].p, h = at[i + 1] - at[i];
    const pull = (k) => { const a = Math.max(0, k - 1), b = Math.min(rows.length - 1, k + 1); return q(b).map((v, e) => ((v - q(a)[e]) / (at[b] - at[a])) * h); }, m0 = pull(i), m1 = pull(i + 1), w2 = w * w, w3 = w2 * w;
    return q(i).map((v, e) => (2 * w3 - 3 * w2 + 1) * v + (w3 - 2 * w2 + w) * m0[e] + (3 * w2 - 2 * w3) * q(i + 1)[e] + (w3 - w2) * m1[e]);
  };
  const n = (rows.length - 1) * steps, on = [], sizes = [], bones = [];
  for (let k = 0; k <= n; k++) { const i = Math.min(rows.length - 2, Math.floor(k / steps)), t = at[i] + (at[i + 1] - at[i]) * (k / steps - i); on.push(curve(t)); sizes.push(monotone(at, numbers, t).slice(3)); bones.push(rows[k / steps - i > 0.5 ? i + 1 : i].bone); }
  const lie = on.map((_, k) => { const a = on[Math.max(0, k - 1)], b = on[Math.min(n, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  return { on, sizes, bones, lie, melt, bone: rows[0].bone };
}
let lastBone = 0;
/** Distance from a point to a loft, to first order (Taubin 1994). Leaves the bone of the nearest section in lastBone. */
function loftDistance(c, x, y, z) {
  const { on, sizes, lie } = c, last = on.length - 1; let best = Infinity, k = 0, w = 0;
  for (let i = 0; i < last; i++) {
    const a = on[i], b = on[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1e-12)));
    const e = (px - dx * t) ** 2 + (py - dy * t) ** 2 + (pz - dz * t) ** 2; if (e < best) { best = e; k = i; w = t; }
  }
  const a = on[k], b = on[k + 1], s = sizes[k], o = sizes[k + 1], v = (e) => s[e] + (o[e] - s[e]) * w; lastBone = c.bones[w > 0.5 ? k + 1 : k];
  let ux = mix(lie[k][0], lie[k + 1][0], w), uy = mix(lie[k][1], lie[k + 1][1], w); const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
  const px = x - mix(a[0], b[0], w), py = y - mix(a[1], b[1], w), pz = Math.abs(z - mix(a[2], b[2], w)), up = v(0), down = v(1), wide = v(2), mid = v(5) * (v(5) > 0 ? up : down);
  const u = px * ux + py * uy - mid, tall = u > 0 ? up - mid : down + mid, e = u > 0 ? v(3) : v(4), over = Math.max(0, Math.hypot(px - (u + mid) * ux, py - (u + mid) * uy) - 1e-4);
  const A = pz / wide, H = Math.abs(u) / tall, sum = A ** e + H ** e;
  let d;
  if (sum < 1e-9) d = -Math.min(wide, tall);
  else { const r = sum ** (1 / e), f = r ** (1 - e), g = Math.hypot((f * A ** (e - 1)) / wide, (f * H ** (e - 1)) / tall); d = (r - 1) / Math.max(g, 1 / (3 * Math.max(wide, tall))); }
  // Past the ends the loft closes over with a flat cap.
  return over > 0 && (k === 0 && w === 0 || k === last - 1 && w === 1) ? (d > 0 ? Math.hypot(d, over) : Math.max(d, over)) : d;
}
/** Distance from a point to any part. */
export const partDistance = (c, x, y, z) => { if (c.on) return loftDistance(c, x, y, z); lastBone = c.bone; return coneDistance(c, x, y, z); };
/** How far the swells lift the skin at a point. A swell {a, b, ra, rb, by} lies on both sides of the body and fades out at its radius. */
function lifted(swells, x, y, z) {
  let sum = 0; const pz = Math.abs(z);
  for (const c of swells) {
    if (x < c.box[0] || x > c.box[1] || y < c.box[2] || y > c.box[3]) continue;
    const dx = c.b[0] - c.a[0], dy = c.b[1] - c.a[1], dz = c.b[2] - c.a[2], px = x - c.a[0], py = y - c.a[1], pw = pz - c.a[2], l = dx * dx + dy * dy + dz * dz, t = l > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy + pw * dz) / l)) : 0;
    const q = ((px - dx * t) ** 2 + (py - dy * t) ** 2 + (pw - dz * t) ** 2) / mix(c.ra, c.rb, t) ** 2; if (q < 1) sum += c.by * (1 - q) ** 2;
  }
  return sum;
}
/** A swell between two points of the right side, by high (or deep, below 0). It reaches both sides. */
export const swell = (a, b, ra, rb, by) => { const r = Math.max(ra, rb); return { a, b, ra, rb, by, box: [Math.min(a[0], b[0]) - r, Math.max(a[0], b[0]) + r, Math.min(a[1], b[1]) - r, Math.max(a[1], b[1]) + r] }; };
/** Cones that fill the same space as a set of parts, for measuring against a body that has been posed. */
export const coresOf = (parts) => parts.flatMap((c) => (c.on ? c.on.slice(1).map((b, i) => { const [p, q] = [c.sizes[i], c.sizes[i + 1]], off = (at, k, s) => { const m = (s[0] - s[1]) / 2; return [at[0] + c.lie[k][0] * m, at[1] + c.lie[k][1] * m, at[2]]; }, ra = (p[0] + p[1]) / 2, rb = (q[0] + q[1]) / 2; return { bone: c.bones[i], a: off(c.on[i], i, p), b: off(b, i + 1, q), ra, rb, melt: c.melt, flat: Math.min(1, p[2] / ra) }; }) : [c]));

/** Meshes parts on a grid of the given cell. A part's melt is how far its joins with the ones before it are rounded. Returns points, outward normals and triangles. */
export function skinCones(cones, cell, swells = []) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], margin = Math.max(...cones.map((c) => c.melt)) * 0.5 + cell * 2;
  const boxOf = (c) => { const wide = [0, 1, 2].map(() => [Infinity, -Infinity]); c.on.forEach((p, i) => { const [up, down, side] = c.sizes[i], r = Math.max(up, down); for (let e = 0; e < 3; e++) { const w = e === 2 ? side : r; wide[e][0] = Math.min(wide[e][0], p[e] - w - margin); wide[e][1] = Math.max(wide[e][1], p[e] + w + margin); } }); return wide; };
  const box = cones.map((c) => c.on ? boxOf(c) : [0, 1, 2].map((i) => { const f = i === 2 ? c.flat ?? 1 : 1; return [Math.min(c.a[i] - c.ra * f, c.b[i] - c.rb * f) - margin, Math.max(c.a[i] + c.ra * f, c.b[i] + c.rb * f) + margin]; }));
  for (const b of box) for (let i = 0; i < 3; i++) { low[i] = Math.min(low[i], b[i][0]); high[i] = Math.max(high[i], b[i][1]); }
  const n = low.map((v, i) => Math.ceil((high[i] - v) / cell) + 1), at = (x, y, z) => (z * n[1] + y) * n[0] + x;
  const field = new Float32Array(n[0] * n[1] * n[2]).fill(1);
  // Coarse 3D spatial bucketing speeds up point SDF & gradient queries by 5-8x without altering the field.
  const bstep = cell * 4, bn = low.map((v, i) => Math.max(1, Math.ceil((high[i] - v) / bstep) + 1));
  const buckets = Array.from({ length: bn[0] * bn[1] * bn[2] }, () => []);
  cones.forEach((c, j) => {
    const r = [0, 1, 2].map((i) => [Math.max(0, Math.floor((box[j][i][0] - low[i]) / cell)), Math.min(n[i] - 1, Math.ceil((box[j][i][1] - low[i]) / cell))]);
    for (let z = r[2][0]; z <= r[2][1]; z++) for (let y = r[1][0]; y <= r[1][1]; y++) for (let x = r[0][0]; x <= r[0][1]; x++) {
      const i = at(x, y, z); field[i] = melt(field[i], partDistance(c, low[0] + x * cell, low[1] + y * cell, low[2] + z * cell), c.melt);
    }
    const br = [0, 1, 2].map((i) => [Math.max(0, Math.floor((box[j][i][0] - low[i]) / bstep)), Math.min(bn[i] - 1, Math.floor((box[j][i][1] - low[i]) / bstep))]);
    for (let z = br[2][0]; z <= br[2][1]; z++) for (let y = br[1][0]; y <= br[1][1]; y++) for (let x = br[0][0]; x <= br[0][1]; x++) {
      buckets[(z * bn[1] + y) * bn[0] + x].push(j);
    }
  });
  if (swells.length) for (let z = 0, i = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) if (Math.abs(field[i]) < cell * 4) field[i] -= lifted(swells, low[0] + x * cell, low[1] + y * cell, low[2] + z * cell);
  const distance = (x, y, z) => {
    const bx = Math.floor((x - low[0]) / bstep), by = Math.floor((y - low[1]) / bstep), bz = Math.floor((z - low[2]) / bstep);
    if (bx < 0 || by < 0 || bz < 0 || bx >= bn[0] || by >= bn[1] || bz >= bn[2]) return 1;
    const list = buckets[(bz * bn[1] + by) * bn[0] + bx];
    let d = 1;
    for (let k = 0; k < list.length; k++) { const j = list[k], b = box[j]; if (x > b[0][0] && x < b[0][1] && y > b[1][0] && y < b[1][1] && z > b[2][0] && z < b[2][1]) d = melt(d, partDistance(cones[j], x, y, z), cones[j].melt); }
    return swells.length && d < 0.25 ? d - lifted(swells, x, y, z) : d;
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
  for (const c of cones) { const d = partDistance(c, ...p); if (d < (near.get(lastBone) ?? Infinity)) near.set(lastBone, d); }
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
 * belongs to, or below 0 for the trunk. loose(point, bone) may hand part of a bone's share to another:
 * it returns [that bone, the part], or null.
 */
export function drape(cones, limb, skin, rounds, loose = null) {
  const { points, triangles } = skin, bones = [...new Set(cones.flatMap((c) => c.bones ?? [c.bone]))], wide = bones.length, slot = new Map(bones.map((b, i) => [b, i])), count = points.length;
  const ends = new Map(); let half = 0;
  for (let i = 0; i < triangles.length; i += 3) for (let k = 0; k < 3; k++) { const a = triangles[i + k], b = triangles[i + (k + 1) % 3], key = Math.min(a, b) * count + Math.max(a, b); if (!ends.has(key)) { ends.set(key, 1); half++; } }
  const pairs = new Uint32Array(half * 2), degree = new Uint8Array(count); let at = 0;
  for (const key of ends.keys()) { const a = Math.floor(key / count), b = key - a * count; pairs[at++] = a; pairs[at++] = b; degree[a]++; degree[b]++; }
  let now = new Float32Array(count * wide), next = new Float32Array(count * wide);
  points.forEach((p, i) => {
    let first = -1, best = Infinity;
    for (const c of cones) { const d = partDistance(c, ...p); if (d < best) { best = d; first = lastBone; } }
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
  return points.map((p, i) => {
    const own = []; for (let k = 0; k < wide; k++) if (now[i * wide + k] > 0.004) own.push([bones[k], now[i * wide + k]]);
    if (loose) for (const o of [...own]) { const give = loose(p, o[0]); if (give && give[1] > 0) { const w = o[1] * give[1], to = own.find(([b]) => b === give[0]); o[1] -= w; if (to) to[1] += w; else own.push([give[0], w]); } }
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

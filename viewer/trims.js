// The parts laid on over the skin of an animal: tail, ears, eyes, teeth, claws, horns, wings, fins,
// crests and feelers. Each is fixed to one bone, or to the bones of the skin it grows from.
import { ball, VERTEX_FLOATS } from './flora.js';
import { eyesOf, feetOf, headOf, hornLines, toesOf, topOf } from './flesh.js';
import { clamp, coverOf, mix, mul } from './hide.js';
import { BARE, BONES, CODE, FEATHERED, FURRED, HAIR_CARD, HIDE, LEG_BONES, WING_BONES, WINGS } from './sim/gait.js';

const B = Object.fromEntries(BONES.map((name, i) => [name, i]));
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mixed = (a, b, t) => a + (b - a) * t;
const code = (a, b = a, share = 0) => a + CODE * b + Math.min(0.5, share);
const coated = (hair) => BARE + (FURRED - BARE) * clamp(hair);

/** The way each kind of ear points and opens on the right side of the head, its half width and how sharp its tip is, at rest. */
function earSet(plan) {
  const head = headOf(plan);
  if (head === 'feline') return { way: [-0.3, 0.9, 0.62], open: [0.8, 0.1, 0.55], broad: 0.56, point: 3, bow: 0.12, wide: 1, hair: 1, deep: 0.2 };
  if (head === 'canine') return { way: [-0.16, 1, 0.3], open: [0.86, 0, 0.5], broad: 0.33, point: 1.5, bow: 0.04, wide: 1, hair: 1, deep: 0.22 };
  if (head === 'horse' || head === 'rhinoceros') return { way: [-0.05, 1, 0.24], open: [0.72, 0, 0.7], broad: head === 'horse' ? 0.25 : 0.31, point: 2.4, bow: 0.12 };
  if (head === 'ox') return { way: plan.horns === 'wide' ? [-0.6, -0.6, 1] : [-0.75, -0.5, 1], open: [0.75, -0.35, 0.3], broad: 0.29, point: 3, bow: -0.1 };
  if (head === 'giraffe') return { way: [-0.5, 0.42, 1], open: [0.8, 0.1, 0.5], broad: 0.25, point: 2, bow: 0.05 };
  return { way: plan.horns === 'curved' || plan.horns === 'spikes' ? [-0.42, 0.42, 1] : plan.horns === 'branched' ? [-0.6, 0.12, 1] : [-0.42, 0.5, 1], open: [0.8, 0.1, 0.5], broad: 0.24, point: 2, bow: 0.05 };
}
/** Moves out sideways from a point in the middle of the head to just under the skin. */
function onSkin(skin, p, side) { let z = 0; while (z < 0.4 && skin.distance(p[0], p[1], z * side) < -0.006) z += 0.003; return [p[0], p[1], z * side]; }
/** A point between two of a list, on a smooth curve through all of them (Catmull and Rom 1974). */
function bow(points, j, w) {
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))], [a, b, c, d] = [at(j - 1), at(j), at(j + 1), at(j + 2)];
  return b.map((v, i) => v + 0.5 * w * (c[i] - a[i] + w * (2 * a[i] - 5 * v + 4 * c[i] - d[i] + w * (3 * (v - c[i]) + d[i] - a[i]))));
}

/** What every part needs: the mesh m, the plan and skeleton s, the coat, the skin with its bones (bind), and the level of detail q. */
export function trimmer(m, plan, s, coat, skin, held, q) {
  const k = plan.skull, g = plan.girth, hunter = !!plan.hunter, cat = plan.style === 'ambush', heavy = g > 0.25, head = headOf(plan), feet = feetOf(plan), furry = (plan.skin ?? 'fur') === 'fur', dark = coat.dark;
  const at = (f, up, z = 0) => [...s.along(f, up * k), z * k];
  /** Sets the sheet coordinates of the points added since first to their place on the body. */
  const place = (first) => { for (let j = first; j < m.v.length; j += VERTEX_FLOATS) { m.v[j + 6] = m.v[j]; m.v[j + 7] = m.v[j + 1]; } };
  const tube = (bone, path, sides, col, cover = BARE) => { const first = m.v.length; m.tube(path, sides, plan.coat, cover, typeof bone === 'function' ? bone : () => code(bone), 1, typeof col === 'function' ? col : () => col); place(first); };
  /** The two bones the skin nearest a point follows. */
  const bind = (p) => { let best = 0, d = Infinity; skin.points.forEach((o, i) => { const e = (o[0] - p[0]) ** 2 + (o[1] - p[1]) ** 2 + (o[2] - p[2]) ** 2; if (e < d) { d = e; best = i; } }); const [[a, wa], [b, wb] = [a, 0]] = held[best]; return code(a, b, wb / (wa + wb)); };
  /** A thin sheet with two faces through rows of {p, code, col, n?, uv?}. Optional o.n overrides flat card normals with smooth volume-transferred normals; optional o.uv preserves local hair-card UVs. A card with both needs one face only. */
  const sheet = (rows, thick, cover, shade = 1) => {
    const first = m.v.length, hasUv = Boolean(rows[0]?.[0]?.uv), n = rows.map((row, i) => row.map((_, j) => {
      const u = rows[Math.min(i + 1, rows.length - 1)][j].p.map((v, a) => v - rows[Math.max(i - 1, 0)][j].p[a]), v = row[Math.min(j + 1, row.length - 1)].p.map((w, a) => w - row[Math.max(j - 1, 0)].p[a]); return unit(cross(u, v));
    }));
    // Where a sheet runs out to a point it has no slope of its own there, so it takes its neighbour's.
    n.forEach((row, i) => row.forEach((w, j) => { if (Math.hypot(...w) < 0.5) row[j] = [n[i - 1]?.[j], n[i + 1]?.[j], row[j - 1], row[j + 1]].find((o) => o && Math.hypot(...o) > 0.5) ?? [0, 1, 0]; }));
    for (const side of rows[0][0].n && hasUv ? [1] : [1, -1]) for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) for (const [a, b] of [[i, j], [i, j + 1], [i + 1, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]]) {
      const o = rows[a][b], w = n[a][b];
      const nrm = o.n ? unit([o.n[0] * 0.78 + w[0] * side * 0.22, o.n[1] * 0.78 + w[1] * side * 0.22, o.n[2] * 0.78 + w[2] * side * 0.22]) : w.map((v) => v * side);
      const u0 = o.uv ? o.uv[0] : o.p[0], v0 = o.uv ? o.uv[1] : o.p[1];
      m.push(o.p.map((v, e) => v + w[e] * side * thick * (o.thin ?? 1)), nrm, u0, v0, o.col, cover, o.code, o.shade ?? shade);
    }
    if (!hasUv) place(first);
  };

  /** The tail as one smooth tapered tube along a curve, plus flowing HAIR_CARD brush/tuft locks at the tip. */
  function tail() {
    const root = [s.dock[0] + 0.1, s.dock[1] + 0.03], joints = [root, s.dock, ...s.tail].map((p) => [p[0], p[1], 0]), end = plan.marks === 'mane' || !hunter || cat ? dark : mul(plan.coat, 0.45), chain = [B.pelvis, B.dock, B.tail, B.tuft];
    const dog = hunter && !cat && furry, thick = cat ? 0.025 : dog ? 0.036 : heavy ? 0.019 : 0.024, steps = [32, 12, 5][q], last = joints.length - 1, tailed = [], ruled = [];
    const tuft = plan.tailEnd === 'tuft' || heavy;
    // Smooth organic taper: dogs have a fuller plumed brush tapering cleanly to a point, cats a sleek curved whip, oxen a thin shaft with a silky tassel.
    const wide = (u) => (dog ? (1.1 + 0.72 * Math.sin(Math.PI * clamp(u * 0.92))) * (1 - u ** 2.6) : tuft ? (1.28 - 0.78 * u) * (1 - 0.65 * u ** 4) : cat ? (1.35 - 0.5 * u) * (1 - 0.6 * u ** 3) : 1.45 * (1 - 0.75 * u ** 1.4)) * Math.min(1, (hunter || heavy ? 7 : 2.6) * (1 - u) + 0.04);
    for (let i = 0; i <= steps; i++) { const u = i / steps, f = Math.min(last - 0.001, u * last), j = Math.floor(f); tailed.push({ p: bow(joints, j, f - j), r: Math.max(0.003, thick * wide(u) + (u < 0.28 ? (0.28 - u) * 0.05 : 0)) }); ruled.push(u * last); }
    const along = (p) => { let best = 0, d = Infinity; tailed.forEach(({ p: c }, i) => { const e = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2; if (e < d) { d = e; best = i; } }); return ruled[best]; };
    const follow = (p) => { const f = along(p), n = Math.min(3, Math.floor(f)), w = f - n; return w < 0.3 && n > 0 ? code(chain[n], chain[n - 1], 0.5 - w / 0.6) : w > 0.7 && n < 3 ? code(chain[n], chain[n + 1], (w - 0.7) / 0.6) : code(chain[n]); };
    const start = m.v.length;
    // Short nap on thin whip tails prevents ringed-caterpillar shell slicing; bushy tails keep soft fur on the base plus flowing cards.
    m.tube(tailed, [14, 7, 4][q], plan.coat, coverOf(plan, dog ? 0.5 : 0.14), follow, 0.92, (p, u) => mix(cat && (plan.marks === 'spots' || plan.marks === 'rosettes') ? mix(plan.coat, dark, clamp((Math.sin(u * 62 + 2.2 * Math.sin(Math.atan2(p[2], 0.004) * 1.5) * (1 - u)) - 0.25 + 0.5 * u) * 4)) : plan.coat, !hunter && !heavy && p[0] > s.dock[0] - 0.02 ? coat.under : end, clamp((u - (dog ? 0.65 : 0.78)) * 6)));
    place(start);
    // Flowing tapered hair-card brush for lions, oxen, and bushy wolf tails (no blocky shell extrusion).
    if (q < 2 && (tuft || dog)) {
      const tipIdx = tailed.length - 1, baseP = tailed[Math.max(1, tipIdx - Math.round(steps * (dog ? 0.55 : 0.18)))].p, endP = tailed[tipIdx].p;
      const dir = unit([endP[0] - baseP[0], endP[1] - baseP[1], 0]), sideA = [0, 0, 1], sideB = unit(cross(dir, sideA));
      const lockCount = q === 0 ? (dog ? 24 : 18) : 8;
      for (let k = 0; k < lockCount; k++) {
        const a = (k / lockCount) * Math.PI * 2 + (k % 2) * 0.15, frac = dog ? 0.32 + 0.58 * ((k * 0.618) % 1) : 0.8 + 0.16 * ((k * 0.618) % 1);
        const idx = Math.min(tipIdx - 1, Math.floor(frac * steps)), rootP = tailed[idx].p, r0 = tailed[idx].r;
        const rad = [sideA[0] * Math.cos(a) + sideB[0] * Math.sin(a), sideA[1] * Math.cos(a) + sideB[1] * Math.sin(a), sideA[2] * Math.cos(a) + sideB[2] * Math.sin(a)];
        const tan = unit(cross(dir, rad)), long = dog ? 0.085 + 0.045 * (1 - frac) : 0.095 + 0.04 * ((k * 0.37) % 1), w0 = dog ? 0.018 : 0.015;
        const boneAt = follow(rootP), strip = [], rows = q === 0 ? 5 : 3;
        for (let r = 0; r <= rows; r++) {
          const t = r / rows, flare = (dog ? 0.028 : 0.022) * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.12)), w = w0 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.82)) * (1 - t ** 2.2) + 0.001;
          const c = [rootP[0] + dir[0] * long * t + rad[0] * (r0 * 0.75 + flare), rootP[1] + dir[1] * long * t + rad[1] * (r0 * 0.75 + flare) - 0.025 * t * t, rootP[2] + dir[2] * long * t + rad[2] * (r0 * 0.75 + flare)];
          const shadeCol = mul(mix(dog ? plan.coat : end, end, clamp(t * 1.1)), 0.72 + 0.36 * t);
          strip.push([-1, 0, 1].map((v) => ({ p: [c[0] + tan[0] * v * w, c[1] + tan[1] * v * w, c[2] + tan[2] * v * w], n: rad, uv: [v, t], code: boneAt, col: v ? shadeCol : mul(shadeCol, 0.86), thin: 1 - 0.7 * t })));
        }
        sheet(strip, 0.0012, HAIR_CARD, 0.92);
      }
    }
  }

  /** What the tail ends in: a fan of feathers, a club of bone, a fin that stands or one that lies flat. */
  function tailEnd() {
    const kind = plan.swim ? (plan.swim === 'fluke' ? 'fluke' : plan.tailEnd === 'ribbon' ? 'none' : 'fin') : plan.tailEnd, [, b, c] = s.tail, w = plan.tailWide ?? 0.3, rows = [], follow = code(B.tuft), n = [9, 5, 3][q];
    if (kind === 'fluke' || kind === 'fin') {
      // Two swept lobes, thick at the leading edge, with a notch between them.
      const flat = kind === 'fluke', x0 = b[0] + w * 0.1, col = plan.marks === 'back' ? dark : plan.coat;
      for (let i = -n; i <= n; i++) { const u = i / n, v = Math.abs(u), row = []; for (let j = 0; j <= 4; j++) { const t = j / 4, chord = w * (0.4 * (1 - v) ** 0.7 + 0.03) * (v < 0.12 ? 0.8 + v * 1.6 : 1), x = x0 - w * 0.62 * v ** 1.25 - chord * t + 0.02, off = u * w * (flat ? 0.62 : u < 0 ? 0.52 : 0.66); row.push({ p: flat ? [x, c[1], off] : [x, c[1] + off, 0], code: follow, col: mix(col, dark, 0.3 * t), thin: 0.15 + Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)) * (1.1 - v) }); } rows.push(row); }
      sheet(rows, 0.011, coverOf(plan, 0)); return;
    }
    if (kind === 'fan') { const root = [c[0] + 0.05, c[1], 0]; for (let i = -4; i <= 4; i++) feather(root, unit([-1, 0.35 - 0.04 * Math.abs(i), i * 0.16]), [0, 1, 0], w * 1.3, w * 0.17, follow, i & 1 ? plan.coat : mix(plan.coat, dark, 0.4)); }
    if (kind === 'club') { const first = m.v.length; for (const z of [-1, 0, 1]) ball(m, [c[0] - 0.02 * Math.abs(z), c[1], z * w * 0.15], [w * 0.22, w * 0.15, w * 0.16], mix(plan.coat, dark, 0.35), HIDE, follow, 8, 10); place(first); }
    if (kind === 'sting') tube(B.tuft, [{ p: [c[0] + 0.02, c[1], 0], r: w * 0.09 }, { p: [c[0] - w * 0.12, c[1] + w * 0.12, 0], r: w * 0.07 }, { p: [c[0] - w * 0.05, c[1] + w * 0.34, 0], r: 0.001 }], 8, mul(dark, 0.6));
  }

  /** An ear is a leaf of gristle rolled into a tube at its root and opening toward the tip. It grows from the skin behind and below the horn, and points away from it. */
  function ear(side) {
    const set = earSet(plan), way = unit([set.way[0], set.way[1], set.way[2] * side]), from = onSkin(skin, [...s.along(plan.ear[0], k * plan.ear[1])], side), L = plan.ears;
    let open = [set.open[0], set.open[1], set.open[2] * side]; const over = open[0] * way[0] + open[1] * way[1] + open[2] * way[2]; open = unit(open.map((v, i) => v - over * way[i]));
    const across = [way[1] * open[2] - way[2] * open[1], way[2] * open[0] - way[0] * open[2], way[0] * open[1] - way[1] * open[0]], rows = [18, 6][q], turns = [14, 5][q], bone = code(side < 0 ? B.earLeft : B.earRight), leaf = [];
    for (let i = 0; i <= rows; i++) {
      const u = i / rows, half = set.broad * L * (0.42 + 0.58 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95)) ** 0.8) * Math.sqrt(Math.max(0, 1 - u ** set.point)), span = set.wide ? 2.3 - 1.45 * clamp(u * 2.4) : 2.75 - 1.75 * clamp(u * 1.5), R = half / Math.max(0.5, Math.sin(Math.min(span, Math.PI / 2))), thin = Math.min(R * 0.45, L * (0.05 - 0.028 * u)), ring = [];
      const put = (r, a, v) => { const o = R * 0.35 - r * Math.cos(a), w = r * Math.sin(a), up = (u - (set.deep ?? 0.1)) * L * (0.9 + (set.deep ?? 0.1)) - 0.05 * L * Math.abs(v) * u; ring.push({ p: from.map((c, n) => c + way[n] * up + open[n] * (o + set.bow * L * u * u) + across[n] * w), inner: r < R }); };
      for (let j = 0; j <= turns; j++) { const v = (j / turns) * 2 - 1; put(R, v * span, v); }
      for (let j = turns; j >= 0; j--) { const v = (j / turns) * 2 - 1; put(R - thin, v * span * 0.96, v); }
      ring.push(ring[0]); leaf.push(ring);
    }
    // Each point takes the mean slope of the faces round it, except across the thin edge between outside and lining.
    const lining = set.hair ? mix(plan.coat, coat.under, 0.55) : mix(coat.under, mul([0.3, 0.16, 0.13], 0.25 + 0.75 * clamp(coat.under[0] * 4)), 0.45), first = m.v.length, faces = [];
    for (const ring of leaf) for (const o of ring) o.n = [0, 0, 0];
    for (let i = 0; i < rows; i++) for (let j = 0; j + 1 < leaf[i].length; j++) {
      const c = [leaf[i][j], leaf[i][j + 1], leaf[i + 1][j], leaf[i + 1][j + 1]], e = c[1].p.map((v, n) => v - c[0].p[n] + c[3].p[n] - c[2].p[n]), f = c[2].p.map((v, n) => v - c[0].p[n] + c[3].p[n] - c[1].p[n]);
      const n = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]], edge = c[0].inner !== c[1].inner;
      if (!edge) for (const o of c) o.n = o.n.map((v, k) => v + n[k]);
      faces.push([c, i, edge ? unit(n) : null]);
    }
    const col = (o, row) => (o.inner ? mul(lining, 0.55 + 0.45 * clamp((row / rows) * 1.6)) : row > rows * 0.8 ? mix(plan.coat, dark, 0.7) : plan.coat);
    for (const [c, i, flat] of faces) for (const [o, row] of [[c[0], i], [c[1], i], [c[2], i + 1], [c[1], i], [c[3], i + 1], [c[2], i + 1]]) m.push(o.p, flat ?? unit(o.n), o.p[0], o.p[1], col(o, row), o.inner ? coated(set.hair ? 0.3 : 0.02) : coverOf(plan, set.hair ? 0.16 : 0.1), bone, o.inner ? 0.75 : 1);
    place(first);
  }

  /** A photorealistic eyeball seated inside sculpted upper/lower eyelids: uv holds gaze-plane coordinates for sharp per-pixel iris/pupil/cornea shading. */
  function eye(e, side) {
    const forward = hunter || head === 'mask', look = e.middle ? [1, 0.22, 0] : forward ? (cat ? [0.88, 0.02, 0.47] : [0.8, 0.04, 0.6]) : [0.18, 0.02, 0.98], gaze = unit([look[0], look[1], side * look[2]]);
    const up0 = [0, 1, 0], right = unit(cross(up0, gaze)), up = unit(cross(gaze, right));
    const iris = plan.iris ?? (hunter ? (cat ? [0.58, 0.36, 0.06] : [0.46, 0.26, 0.05]) : [0.09, 0.055, 0.03]);
    // Pupil type encoded in shade above 1.5: 2.0 round (hunter/bird), 2.25 vertical slit (feline/reptile), 2.5 horizontal slot (grazer).
    const pupilKind = head === 'reptile' || head === 'crocodile' ? 2.25 : hunter || head === 'beak' || head === 'mask' ? 2.0 : 2.5;
    const center = [e.at[0], e.at[1], side * e.at[2]], rings = q === 0 ? 18 : 7, sides = q === 0 ? 28 : 10, R = e.size;
    // Emit eyeball with exact local gaze-plane UVs so eyeAt() renders crisp iris fibers, limbal ring, pupil, sclera & cornea specular.
    const ringAt = (i, j) => {
      const phi = (i / rings) * Math.PI, theta = (j / sides) * Math.PI * 2;
      const ca = Math.cos(phi), sa = Math.sin(phi), ct = Math.cos(theta), st = Math.sin(theta);
      // Pole points along gaze (+gaze at i=0).
      const d = [gaze[0] * ca + (right[0] * ct + up[0] * st) * sa, gaze[1] * ca + (right[1] * ct + up[1] * st) * sa, gaze[2] * ca + (right[2] * ct + up[2] * st) * sa];
      // Slight corneal bulge on the front dome.
      const bulge = ca > 0.65 ? 1 + 0.08 * ((ca - 0.65) / 0.35) ** 2 : 1;
      const p = [center[0] + d[0] * R * bulge, center[1] + d[1] * R * bulge, center[2] + d[2] * R * bulge];
      const u = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / Math.max(0.35, ca > 0 ? 1 : 1 - ca);
      const v = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / Math.max(0.35, ca > 0 ? 1 : 1 - ca);
      return [p, d, ca < 0 ? 9 : u, ca < 0 ? 9 : v, iris, coated(0), code(B.head), pupilKind];
    };
    for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) {
      const a = ringAt(i, j), b = ringAt(i + 1, j), c = ringAt(i, j + 1), d = ringAt(i + 1, j + 1);
      m.push(...a); m.push(...b); m.push(...c);
      m.push(...c); m.push(...b); m.push(...d);
    }
    // Sculpted upper and lower fleshy eyelids tightly framing the eye opening so it looks deeply set and intense.
    if (q === 0 && !e.stalk && head !== 'beak') {
      const lidCol = mix(hunter ? mix(plan.coat, coat.under, 0.25) : coat.colour(e.at, 0), [0.025, 0.02, 0.018], 0.2), rimCol = [0.016, 0.012, 0.01];
      const lid = (isUpper) => {
        const segs = 16, rows = [];
        for (let i = 0; i <= segs; i++) {
          const t = (i / segs) * 2 - 1, arch = Math.sqrt(Math.max(0, 1 - t * t));
          // Hooded upper lid shades the top of the iris; lower lid cups tightly beneath.
          // The corners meet, the inner one lower than the outer, so the opening is a slanted almond in a hunter and rounder in the hunted.
          const tilt = (hunter ? 0.2 : 0.08) * t * side * (right[0] > 0 ? 1 : -1) * (side > 0 ? -1 : 1), round = hunter ? 1 : 1.25;
          const openY = tilt + (isUpper ? 0.46 * round * arch ** 1.1 : -0.42 * round * arch ** 1.2);
          const outerY = isUpper ? Math.max(openY + 0.2, 1.02 * arch) : Math.min(openY - 0.2, -1.02 * arch);
          const row = [];
          for (let j = 0; j <= 2; j++) {
            const w = j / 2, yv = openY + (outerY - openY) * w, xv = t * 1.02;
            const z2 = Math.max(0.06, 1 - xv * xv * 0.72 - yv * yv * 0.62), zv = Math.sqrt(z2) * (1.11 - 0.24 * w);
            const p = [0, 1, 2].map((a) => center[a] + (gaze[a] * zv + right[a] * xv + up[a] * yv) * R * 1.08);
            const nSmooth = unit([0, 1, 2].map((a) => gaze[a] * zv + right[a] * xv + up[a] * yv));
            row.push({ p, n: nSmooth, code: code(B.head), col: j === 0 ? rimCol : lidCol, thin: j === 0 ? 0.75 : 1.15 });
          }
          rows.push(row);
        }
        sheet(rows, R * 0.16, coated(0.04), 0.78);
      };
      lid(true); lid(false);
    }
  }

  function mouth(side) {
    const first = m.v.length;
    if (!plan.swim) ball(m, at(head === 'beak' ? 0.62 : 0.955, head === 'beak' ? 0.24 : head === 'feline' ? 0.2 : head === 'canine' ? 0.1 : 0.12, side * (hunter ? 0.12 : 0.2)), [k * 0.07, k * 0.055, k * 0.075], [0.006, 0.004, 0.004], coated(0), code(B.head), 5, 7);
    place(first);
    const ivory = [0.62, 0.56, 0.42];
    if (head === 'canine' || head === 'feline') {
      // The long teeth, plus delicate curved vibrissae (whiskers) on the muzzle pads.
      tube(B.head, [{ p: at(0.86, -0.24, side * 0.15), r: k * 0.055 }, { p: at(0.865, -0.33, side * 0.14), r: k * 0.03 }, { p: at(0.85, -0.42, side * 0.13), r: 0.001 }], 6, ivory);
      tube(B.jaw, [{ p: at(0.86, -0.42, side * 0.11), r: k * 0.04 }, { p: at(0.875, -0.26, side * 0.11), r: 0.001 }], 6, ivory);
      const whisk = [0.78, 0.75, 0.7];
      for (let w = 0; w < 5; w++) {
        const f = 0.78 + (w % 3) * 0.06, upW = -0.14 - Math.floor(w / 3) * 0.1, len = k * (head === 'feline' ? 1.15 : 0.65) * (0.8 + 0.15 * (w % 3));
        const root = at(f, upW, side * (head === 'feline' ? 0.44 : 0.28));
        tube(B.head, [
          { p: root, r: k * 0.011 },
          { p: [root[0] - len * 0.16, root[1] - len * 0.08 - 0.02 * w * k, root[2] + side * len * 0.52], r: k * 0.006 },
          { p: [root[0] - len * 0.44, root[1] - len * 0.24 - 0.04 * w * k, root[2] + side * len * 0.96], r: k * 0.0015 },
        ], 4, whisk);
      }
    }
    if (head === 'crocodile') {
      // Teeth show with the mouth shut, upper and lower ones side by side. The fourth lower tooth is the longest and fits a notch behind the nose.
      const wide = (f) => 0.9 - (f - 0.34) * 0.6 + 0.08 * clamp((f - 0.82) * 12);
      for (let i = 0; i < 13; i++) {
        const f = 0.34 + i * 0.049, big = 0.05 + 0.06 * Math.abs(Math.sin(i * 1.3)) + (i === 10 || i === 3 ? 0.08 : 0), z = side * wide(f) * 0.93;
        tube(B.head, [{ p: at(f, -0.19, z), r: k * 0.052 }, { p: at(f, -0.26 - big, z * 1.03), r: 0.001 }], 5, ivory);
        const low = i === 11 ? 0.22 : 0.04 + 0.05 * Math.abs(Math.sin(i * 2.3)); tube(B.jaw, [{ p: at(f + 0.022, -0.33, z * 0.93), r: k * 0.038 }, { p: at(f + 0.022, -0.25 + low, z * 0.99), r: 0.001 }], 5, ivory);
      }
    }
    if (head === 'reptile') for (let i = 0; i < 9; i++) { const f = 0.5 + i * 0.053, z = side * (0.5 - (f - 0.5) * 0.42), long = 0.16 + 0.07 * Math.sin(i * 2.1); tube(B.head, [{ p: at(f, -0.17, z), r: k * 0.034 }, { p: at(f - 0.008, -0.2 - long, z), r: 0.001 }], 5, ivory); }
    if (plan.tusks > 0) { const t = plan.tusks; tube(B.head, [{ p: at(0.72, -0.25, side * 0.3), r: 0.02 }, { p: at(0.95, -0.7, side * 0.5).map((v, i) => v + (i === 0 ? t * 0.25 : 0)), r: 0.018 }, { p: at(1.0, -0.6, side * 0.55).map((v, i) => v + (i === 0 ? t * 0.8 : i === 1 ? t * 0.15 : 0)), r: 0.002 }], 9, ivory); }
  }

  /** Horns grow from the bone of the skull. Each starts inside it, so its root is always closed by skin. */
  function horns(side) {
    const lines = hornLines(plan, s), root = lines[0].points[1], h = plan.horn, col = (p) => mix(mul([0.17, 0.135, 0.1], plan.horns === 'wide' ? 0.5 : 1), [0.055, 0.045, 0.038], clamp(Math.hypot(p[0] - root[0], p[1] - root[1], Math.abs(p[2]) - root[2]) / h));
    for (const { points, thick: r, ringed, middle, blunt } of lines) {
      if (middle && side < 0) continue;
      const path = [], n = q === 0 ? 40 : 7;
      for (let i = 0; i <= n; i++) { const u = i / n, f = Math.min(points.length - 1.001, u * (points.length - 1)), j = Math.floor(f), p = bow(points, j, f - j); path.push({ p: [p[0], p[1], p[2] * side], r: r * (blunt ? 1.1 * Math.sqrt(Math.max(0, 1 - u ** 10)) : (1 - u) ** 0.7) * (ringed && q === 0 && u > 0.12 && u < 0.72 && i % 2 ? 1.12 : 1) + 0.0012 }); }
      tube(B.head, path, q === 0 ? 12 : 4, blunt ? (p, t) => mix(plan.coat, [0.03, 0.022, 0.018], clamp((t - 0.62) * 5)) : col, blunt ? coated(0.15) : BARE);
    }
  }

  /** Claws: a dog's show and a cat's stay sheathed. A bird's are long and hooked. */
  function claws() {
    const horny = [0.05, 0.04, 0.035];
    s.legs.forEach((leg, i) => {
      const J = leg.at, t = plan.leg, bone = BONES.length + i * LEG_BONES + 4;
      if (feet === 'paw' && !cat) for (const o of toesOf(plan, leg)) { const on = (l, y) => [o.tip[0] + o.way[0] * l, y, o.tip[2] + o.way[2] * l], r = o.r / 0.0162; tube(bone, [{ p: on(0.002, o.tip[1] + 0.003), r: 0.0062 * r ** 0.6 }, { p: on(0.014 * r, o.tip[1] + 0.001), r: 0.0044 * r ** 0.6 }, { p: on(0.027 * r, 0.002), r: 0.0008 }], 5, horny); }
      if (feet === 'talon') for (const o of toesOf(plan, leg)) { const on = (l, y) => [o.tip[0] + o.way[0] * l, y, o.tip[2] + o.way[2] * l]; tube(o.back ? bone - 1 : bone, [{ p: on(-0.008, 0.013), r: o.r * 0.66 }, { p: on(0.018 * t, 0.014), r: o.r * 0.44 }, { p: on(0.036 * t, 0.001), r: 0.001 }], 6, horny); }
      if (feet === 'pad') for (const w of [-1, 0, 1]) { const first = m.v.length; ball(m, [J[4][0] + 0.036 * t - 0.008 * Math.abs(w), 0.018, leg.z + w * 0.021 * t], [0.012 * t, 0.015 * t, 0.011 * t], [0.2, 0.17, 0.13], BARE, code(bone), 5, 7); place(first); }
    });
  }

  /** One feather: a shaft with a vane that is widest past the middle and cups a little, from root along way. */
  function feather(root, way, up, long, wide, follow, col, tip = dark) {
    const side = unit(cross(way, up)), n = [7, 3, 2][q], rows = [];
    for (let i = 0; i <= n; i++) { const u = i / n, w = wide * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.62))) * Math.sqrt(Math.max(0, 1 - u ** 5)), sag = -long * 0.07 * u * u, c = mix(col, tip, 0.75 * clamp((u - 0.72) * 5)); rows.push([-0.5, 0, 0.5].map((v) => ({ p: root.map((r, a) => r + way[a] * long * u + side[a] * w * v + up[a] * (sag + (v ? 0 : w * 0.07))), code: follow, col: v ? c : mul(c, 0.8) }))); }
    sheet(rows, 0.0012, FEATHERED);
  }

  // A bird too heavy for its wings has no use for stiff vanes: its feathers are loose plumes that hang.
  const loose = plan.skin === 'feathers' && !plan.swim && (!plan.wings || plan.wings.span < 2.2), pale = plan.marks === 'bare' ? dark : mix(plan.coat, coat.under, 0.5);
  /** One loose plume: it leaves its root along way, bends down as it goes and curls at the tip. */
  function plume(root, way, out, long, wide, droop, follow, col, own) {
    const rows = [7, 4, 2][q], strip = [], across = unit(cross(way, out)), curl = 0.25 + 0.5 * own;
    let p = root, d = way;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, w = wide * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.7))) * Math.sqrt(Math.max(0.02, 1 - t ** 3.2));
      const at0 = p; strip.push([-1, 0, 1].map((v) => ({ p: at0.map((c, a) => c + across[a] * v * w - out[a] * Math.abs(v) * w * (0.35 + 0.5 * t)), n: out, uv: [v, t], code: follow, col: mul(col, (v ? 0.95 : 0.75) * (0.64 + 0.48 * t) * (0.85 + 0.3 * own)) })));
      d = unit([d[0] + across[0] * (own - 0.5) * 0.16, d[1] - (droop * (0.5 + t * curl * 2)) / rows, d[2] + across[2] * (own - 0.5) * 0.16]); p = p.map((c, a) => c + (d[a] * long) / rows);
    }
    sheet(strip, 0.0012, HAIR_CARD);
  }
  /** The plumage of such a bird: body plumes lapped from the breast back, over the arms, and the great soft tail. */
  function plumage() {
    const wanted = [1150, 170, 40][q], h = plan.length / 2, able = skin.points.filter((p) => !(coat.naked?.(p[0], p[1], 0) > 0.4) && p[1] > plan.back - g * 1.7 && p[1] < s.spine[1][1] && (!s.wing || Math.abs(p[2]) < s.wing[0][2] + 0.035)), step = Math.max(1, able.length / wanted), size = [1, 1.7, 2.6][q];
    const slope = (p) => { const e = 0.014, f = (a) => skin.distance(p[0] + (a === 0 ? e : 0), p[1] + (a === 1 ? e : 0), p[2] + (a === 2 ? e : 0)) - skin.distance(p[0] - (a === 0 ? e : 0), p[1] - (a === 1 ? e : 0), p[2] - (a === 2 ? e : 0)); return unit([f(0), f(1), f(2)]); };
    const chance = (p) => Math.abs(Math.sin(p[0] * 911 + p[1] * 577 + p[2] * 353) * 4375.85) % 1;
    for (let f = 0; f < able.length; f += step) {
      const p = able[Math.floor(f)], own = chance(p), out = slope(p), up = clamp((p[1] - plan.back) * 9), low = clamp((plan.back - g * 1.3 - p[1]) * 12), long = (0.13 + 0.07 * own) * (1 - 0.45 * up - 0.35 * low) * Math.sqrt(size), side = Math.abs(out[2]);
      const way = unit([-1 + out[0] * 0.3, out[1] * 0.42 - 0.1 - 0.5 * side - 1.1 * up, out[2] * 0.42]);
      plume(p.map((v, a) => v - out[a] * 0.012), way, out, long, 0.02 * size, 0.35 + 0.3 * side, bind(p), mix(coat.colour(p, 0), plan.coat, 0.5), own);
    }
    // The tail: rows of plumes from the rump, the upper ones longest, that rise, spread and fall over.
    if (plan.tailEnd !== 'fan') return;
    const many = [54, 20, 7][q], w = plan.tailWide;
    for (let i = 0; i < many; i++) {
      const own = Math.abs(Math.sin(i * 91.7) * 4375.85) % 1, row = i % 3, a = (((i * 0.618034) % 1) * 2 - 1) * (1.15 - row * 0.12), root = [-h * 0.93 + 0.02 * row, plan.croup - g * (0.42 + 0.2 * row + 0.3 * a * a), Math.sin(a) * g * 0.5];
      const way = unit([-1, 0.75 - 0.34 * row - 0.45 * Math.abs(a), Math.sin(a) * 0.75]), out = unit([way[1] * 0.9 + 0.1, 1, Math.sin(a) * 0.5]);
      plume(root, way, out, w * (0.95 - 0.16 * row + 0.3 * own), 0.034 * Math.sqrt(size), 1.15 + 0.5 * own, code(B.pelvis, B.dock, 0.4), mix(pale, plan.coat, row === 0 ? 0.03 : 0.12 * row), own);
    }
  }

  /** The sheet of a wing, or a fin. Bones carry its front edge. */
  function wing(side) {
    const i = side < 0 ? 0 : 1, J = s.wing.map(([x, y, z]) => [x, y, z * side]), bones = [0, 1, 2].map((n) => WINGS + i * WING_BONES + n), w = plan.wings.span / 2, kind = plan.wings.kind, spanAt = [0, 0.26, 0.58, 1];
    /** A point on the front edge, u of the way out, and the bones it follows. */
    const front = (u) => { const j = u < spanAt[1] ? 0 : u < spanAt[2] ? 1 : 2, f = (u - spanAt[j]) / (spanAt[j + 1] - spanAt[j]), near = f > 0.8 && j < 2 ? code(bones[j], bones[j + 1], (f - 0.8) * 2.5) : f < 0.2 && j > 0 ? code(bones[j], bones[j - 1], (0.2 - f) * 2.5) : code(bones[j]); return { p: J[j].map((v, a) => v + (J[j + 1][a] - v) * f), code: near }; };
    if (kind === 'feather' && loose) {
      // Soft plumes in three tiers: long pale ones along the hand and forearm, darker ones over their roots.
      const lay = (n, from, to, long, wide, lift, col) => { for (let j = 0; j < n; j++) { const u = from + ((to - from) * (j + 0.5)) / n, own = Math.abs(Math.sin(j * 57.3 + lift * 999) * 4375.85) % 1, o = front(Math.min(0.97, u)); plume([o.p[0] + 0.012, o.p[1] + lift, o.p[2]], unit([-1, 0.06 - 0.12 * own, side * (0.05 + 0.75 * clamp((u - 0.7) * 3.4))]), [0, 1, 0], long * (0.85 + 0.3 * own) * w, wide, 0.12, o.code, col, own); } }, size = [1, 1.6, 2.4][q];
      lay([22, 10, 5][q], 0.5, 0.98, 0.52, 0.034 * size, 0, pale); lay([40, 14, 6][q], 0.02, 0.86, 0.42, 0.032 * size, 0.012, plan.coat); if (q < 2) for (const [lift, long] of [[0.022, 0.3], [0.034, 0.2]]) lay([46, 14][q], 0, 0.95, long, 0.028 * size, lift, plan.coat);
      return;
    }
    if (kind === 'feather') {
      // Long quills on the hand, shorter ones on the forearm and arm, and two rows of small feathers over their roots.
      const many = [22, 11, 6][q], lay = (n, from, to, long, wide, lift, tint) => { for (let j = 0; j < n; j++) { const u = from + ((to - from) * j) / (n - 1), o = front(Math.min(0.97, u)), back = u < spanAt[2] ? 0 : ((u - spanAt[2]) / 0.42) ** 1.15; feather([o.p[0] + 0.01, o.p[1] + lift, o.p[2]], unit([-Math.cos(back * 1.05), -0.03, side * (0.12 + Math.sin(back * 1.05))]), [0, 1, 0], long(u) * w, wide * w, o.code, mix(plan.coat, dark, tint(u)), plan.ink ?? dark); } };
      lay(many, 0.03, 0.98, (u) => (u < spanAt[2] ? 0.34 + 0.08 * u : 0.4 + 0.16 * Math.sin((u - 0.58) * 3.6)), 0.105, 0, (u) => 0.35 + 0.5 * clamp((u - 0.55) * 4));
      if (q < 2) { lay(many, 0.02, 0.92, () => 0.2, 0.085, 0.006, () => 0.18); lay(many, 0.02, 0.86, () => 0.11, 0.075, 0.011, () => 0); }
      return;
    }
    const fin = kind === 'fin', across = [26, 12, 6][q], deep = [8, 5, 3][q], chord = plan.wings.chord ?? (fin ? 0.34 * w : Math.max(plan.length * 0.5, 0.32 * w)), rows = [], fingers = fin ? 0 : 4;
    for (let n = 0; n <= across; n++) {
      const u = n / across, o = front(u), row = [], scallop = fin || u < spanAt[2] * 0.2 ? 0 : 0.055 * w * Math.abs(Math.sin(Math.PI * u * fingers)), shape = fin ? (1 - u) ** 0.55 * (0.75 + 0.5 * u) + 0.02 : Math.max(0.02, (1 - u ** 2.2) * (0.9 + 0.1 * Math.cos(u * 9))), body = bind([o.p[0] - chord * 0.65, plan.back - g * 0.42, side * g * 0.6]);
      for (let j = 0; j <= deep; j++) {
        const v = j / deep, len = chord * shape - scallop * v, p = [o.p[0] - len * v + (fin ? 0 : 0.012), o.p[1] - (fin ? 0 : 0.024 * w * Math.sin(Math.PI * v) * (1 - u)) - (u < 0.08 && !fin ? g * 0.24 * v : 0), o.p[2]];
        const vein = fin ? 0.1 * Math.cos(j + n) : 0.5 * Math.abs(Math.sin(Math.PI * u * fingers)) ** 0.3; row.push({ p, code: u < 0.08 && v > 0.4 && !fin ? body : o.code, col: mix(plan.wings.colour ?? mix(plan.coat, dark, 0.35), mul(plan.coat, 0.7), 1 - vein - 0.3 * v), thin: fin ? 0.3 + 1.1 * Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.12)) * (1 - 0.7 * u) : 1 });
      }
      rows.push(row);
    }
    sheet(rows, fin ? 0.009 * Math.sqrt(w) : 0.0016, fin ? coverOf(plan, 0) : HIDE);
    // The long fingers that hold the sheet open.
    if (!fin && q < 2) for (let f = 0; f < 3; f++) { const u = spanAt[2] + 0.02 + f * 0.13, o = front(u), c = chord * Math.max(0.02, 1 - (0.62 + f * 0.13) ** 2.4); tube(bones[2], [{ p: J[2], r: w * 0.014 }, { p: [o.p[0] - c * 0.35, o.p[1], o.p[2]], r: w * 0.009 }, { p: [o.p[0] - c * 0.94, o.p[1] - 0.004, o.p[2] + side * 0.03 * w], r: 0.002 }], q === 0 ? 7 : 4, mul(plan.coat, 0.7), HIDE); }
  }

  /** Fins that stand on the back, and the small ones under the tail. */
  function fins() {
    const { back = 0, at: where = 0.1, long = 0.3, spiny = false } = plan.fins, n = [10, 6, 3][q];
    const stand = (x0, y0, tall, base, lean, up) => { const rows = [], follow = bind([x0 - base * 0.4, y0, 0]); for (let i = 0; i <= n; i++) { const u = i / n, row = []; for (let j = 0; j <= 4; j++) { const t = j / 4, c = base * (0.06 + 0.94 * (1 - u) ** 0.62) * (1 - 0.15 * u); const saw = spiny ? 0.12 * tall * Math.abs(Math.sin(t * 9)) * u : 0; row.push({ p: [x0 - lean * tall * u ** 1.3 - c * t, y0 + up * (tall * u - saw - 0.03), 0], code: follow, col: mix(plan.coat, dark, 0.35 + 0.3 * u), thin: (0.2 + Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1))) * (1 - 0.8 * u) }); } rows.push(row); } sheet(rows, 0.012, coverOf(plan, 0)); };
    const topAt = (x, sign) => { let y = plan.back - g; while (Math.abs(y - plan.back + g) < g * 1.6 && skin.distance(x, y, 0) < 0) y += 0.006 * sign; return y; };
    const x = plan.length * (where + long / 2);
    if (back > 0) stand(x, topAt(x - plan.length * long * 0.4, 1), back, plan.length * long, 0.75, 1);
    if (plan.swim && plan.swim !== 'fluke') { const u = -plan.length * 0.28; stand(u, topAt(u, -1), back * 0.45 + 0.03, plan.length * 0.12, 0.8, -1); stand(u - 0.02, topAt(u, 1), back * 0.35 + 0.02, plan.length * 0.1, 0.8, 1); }
  }

  /** The armour of a crocodile: keeled plates of bone in cross rows over the back, a shield on the nape, and a double fin of tall plates along the tail that joins into one. */
  function armour(tall) {
    const h = plan.length / 2, axis = [[s.spine[3][0], s.spine[3][1]], s.spine[1], [h * 0.8, plan.back], [-h * 0.6, plan.croup], s.dock, ...s.tail], bony = mix(plan.coat, dark, 0.3);
    const top = (x, z) => { const i = Math.max(0, Math.min(axis.length - 2, axis.findIndex((p) => p[0] < x) - 1)), [a, b] = [axis[i], axis[i + 1]]; let y = mixed(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0] || -1))) + g * 1.1; while (y > 0 && skin.distance(x, y, z) > 0) y -= 0.006; return y; };
    /** One plate: long and wide at the foot, with a keel that rises toward its rear end. */
    const plate = (x, z, long, wide, high) => {
      const first = m.v.length, y = top(x, z), way = (top(x + 0.03, z) - top(x - 0.03, z)) / 0.06, out = z ? (top(x, z + 0.02) - top(x, z - 0.02)) / 0.04 : 0, up = unit([-way, 1, -out]), bone = bind([x, y, z]);
      const on = (u, v, r) => [x + u * long + up[0] * r, y + u * long * way + v * wide * out + up[1] * r, z + v * wide + up[2] * r], hue = mul(mix(coat.colour([x, y, z], 0), bony, 0.35), 0.92 + 0.16 * Math.abs(Math.sin(x * 57 + z * 91)));
      const foot = [on(0.5, -0.32, -0.012), on(0.5, 0.32, -0.012), on(0.1, 0.5, -0.012), on(-0.5, 0.42, -0.012), on(-0.5, -0.42, -0.012), on(0.1, -0.5, -0.012)], keel = [on(0.36, 0, high * 0.3), on(-0.36, 0, high)];
      const face = (a, b, c) => { let n = unit(cross(b.map((e, i) => e - a[i]), c.map((e, i) => e - a[i]))); const mid = [0, 1, 2].map((i) => (a[i] + b[i] + c[i]) / 3), flip = n[0] * (mid[0] - x) + n[1] * (mid[1] - y + 0.05) + n[2] * (mid[2] - z) < 0; if (flip) n = n.map((e) => -e); for (const p of flip ? [a, c, b] : [a, b, c]) m.push(p, n, p[0], p[1], p === keel[1] ? mul(hue, 1.25) : hue, HIDE, bone, 0.95); };
      face(foot[0], foot[1], keel[0]); face(foot[1], foot[2], keel[0]); face(foot[2], keel[1], keel[0]); face(foot[2], foot[3], keel[1]); face(foot[3], foot[4], keel[1]); face(foot[4], foot[5], keel[1]); face(foot[5], keel[0], keel[1]); face(foot[5], foot[0], keel[0]);
      place(first);
    };
    if (q === 2) return;
    // Seventeen cross rows of six on a Nile crocodile (Ross and Mayer 1983).
    const rows = 17, x0 = h * 0.78, x1 = -h * 0.96, gap = (x0 - x1) / rows, half = g * (plan.broad ?? 1) * 0.72;
    for (let i = 0; i <= rows; i++) { const x = x0 - i * gap, w = half * Math.sin(Math.PI * (0.24 + 0.52 * (i / rows))); for (const c of [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]) plate(x, (c / 2.5) * w * 0.84, gap * 0.94, w * 0.34, tall * (Math.abs(c) > 2 ? 0.2 : 0.32)); }
    const nape = mixed(s.spine[1][0], s.spine[2][0], 0.4); for (const [dx, z, big] of [[0.05, 0.05, 1], [0.05, 0.15, 0.8], [-0.06, 0.055, 1], [-0.06, 0.16, 0.7], [0.24, 0.05, 0.55], [0.24, 0.13, 0.5]]) for (const side of [-1, 1]) plate(nape + dx, z * side, 0.12 * big, 0.1 * big, tall * 0.7 * big);
    const from = x1 - gap, to = s.tail[2][0], many = 30;
    for (let i = 0; i < many; i++) { const u = i / many, x = mixed(from, to, u), one = u > 0.55, z = 0.085 * (1 - u / 0.6), long = ((from - to) / many) * 0.98, high = tall * (0.35 + 1.15 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95))); for (const side of one ? [0] : [-1, 1]) plate(x, z * side, long, one ? 0.03 : 0.045, high); if (u < 0.5) for (const side of [-1, 1]) plate(x, side * (z + 0.075 * (1 - u)), long, 0.07 * (1 - u), tall * 0.25); }
  }

  /** What stands along the back or on the head: a sail, spines, plates, a mane or a frill. */
  function crest() {
    const kind = plan.crest, tall = plan.crestTall ?? 0.2, line = [], colour = plan.crestColour ?? mix(plan.coat, dark, 0.45);
    if (kind === 'frill') {
      const rows = [], n = [16, 8, 5][q]; for (let i = -n; i <= n; i++) { const a = (i / n) * 2.05, row = []; for (let j = 0; j <= 5; j++) { const r = k * 0.5 + tall * (j / 5) * (1 + (j === 5 && i & 1 ? 0.08 : 0)); row.push({ p: [...s.along(0.02 - 0.5 * (r - k * 0.5), Math.cos(a) * r + k * 0.1), Math.sin(a) * r], code: code(B.head), col: mix(plan.coat, colour, j / 5) }); } rows.push(row); }
      sheet(rows, 0.008, coverOf(plan, 0)); return;
    }
    if (kind === 'scutes' && plan.squat) { armour(tall); return; }
    // The line of the back from the crown of the head to the root of the tail, on the skin.
    const n = [64, 30, 14][q], path = [s.poll, s.spine[2], s.spine[1], ...(plan.swim ? [s.spine[0]] : []), [plan.length * 0.3, plan.back], [0, plan.back], [-plan.length * 0.3, plan.croup], s.dock, ...(plan.tailThick && kind !== 'sail' ? s.tail.slice(0, 2) : [])].map((p) => [p[0], p[1], 0]);
    for (let i = 0; i <= n; i++) { const f = Math.min(path.length - 1.001, (i / n) * (path.length - 1)), j = Math.floor(f), p = bow(path, j, f - j), ahead = bow(path, j, Math.min(1, f - j + 0.05)), d = unit([ahead[0] - p[0], ahead[1] - p[1], 0]); let up = [-d[1], d[0], 0]; if (up[1] < 0) up = up.map((v) => -v); if (Math.abs(d[1]) > 0.9) up = [-1, 0, 0]; let t = skin.distance(p[0] - up[0] * 0.12, p[1] - up[1] * 0.12, 0) < 0 ? -0.12 : 0; while (t < 0.4 && skin.distance(p[0] + up[0] * t, p[1] + up[1] * t, 0) < 0) t += 0.006; line.push({ p: p.map((v, a) => v + up[a] * (t - 0.012)), up, u: i / n }); }
    const swell = (u) => (kind === 'mane' ? clamp(u * 12) * clamp((0.5 - u) * 6) : kind === 'sail' ? Math.sin(Math.PI * clamp((u - 0.3) / 0.62)) ** 0.7 : Math.sin(Math.PI * clamp(0.04 + u * 0.94)) ** 0.6), rooted = line.map((o) => ({ ...o, code: bind(o.p), high: tall * swell(o.u) }));
    if (kind === 'sail') sheet(rooted.filter((o) => o.high > 0.01).map((o, i) => [0, 0.25, 0.5, 0.75, 1].map((t) => ({ p: o.p.map((v, a) => v + o.up[a] * o.high * t * (1 - 0.05 * (i & 1) * t)), code: o.code, col: mix(plan.coat, colour, t * 0.8 + (i & 1) * 0.2) }))), 0.006, HIDE);
    else if (kind === 'mane') {
      // A brush of short stiff hair that stands up along the neck and keeps the pattern of the skin it grows from.
      const many = q < 2 ? [260, 70][q] : 0;
      for (let i = 0; i < many; i++) {
        const own = Math.abs(Math.sin(i * 91.7) * 4375.85) % 1, f = (i / many) * (rooted.length - 1.001) * 0.52, a = Math.floor(f), o = rooted[a], next = rooted[a + 1], w = f - a, z = ((i % 5) - 2) * 0.0045, high = mixed(o.high, next.high, w) * (0.86 + 0.26 * own); if (high < 0.008) continue;
        const p = o.p.map((v, e) => mixed(v, next.p[e], w)), along = unit(next.p.map((v, e) => v - o.p[e])), hue = coat.colour([p[0], p[1], 0], 0), wide = (tall * 0.13 + 0.004) * [1, 2.6][q], lean = 0.12 + 0.16 * (own - 0.5);
        sheet([0, 0.35, 0.7, 1].map((t) => [-1, 0, 1].map((v) => ({ p: p.map((c, e) => c + o.up[e] * high * t + along[e] * (v * wide * (1 - 0.35 * t) - lean * high * t) + (e === 2 ? z * (1 + t) : 0)), uv: [v, t * 0.72], n: unit([o.up[0] * 0.5, o.up[1] * 0.5, z * 90]), code: o.code, col: mix(mul(hue, 0.55 + 0.45 * t), dark, 0.9 * clamp((t - 0.72) * 5)) }))), 0.0012, HAIR_CARD);
      }
    }
    else rooted.forEach((o, i) => {
      if (o.high < 0.02 || i % (kind === 'plates' ? 4 : 3) || o.u < 0.05) return;
      if (kind === 'spines') tube(() => o.code, [0, 0.38, 0.75, 1].map((t) => ({ p: o.p.map((v, a) => v + (o.up[a] * (1 - 0.15 * t) - (a === 0 ? 0.55 * t * t : 0)) * o.high * t), r: Math.max(0.0012, 0.085 * tall * (1 - t ** 1.3) + 0.0015) })), q === 0 ? 8 : 4, (p, t) => mix(colour, dark, t * 0.85));
      else { const z = (i % 8 ? 1 : -1) * 0.022, rows = []; for (let a = 0; a <= 6; a++) { const t = a / 6, w = o.high * 0.36 * Math.sin(Math.PI * Math.min(1, 0.28 + t * 0.72)) + 0.002; rows.push([-1, 0, 1].map((v) => ({ p: [o.p[0] + o.up[0] * o.high * t + v * w * o.up[1], o.p[1] + o.up[1] * o.high * t - v * w * o.up[0], z * (1 + t)], code: o.code, col: mix(plan.coat, colour, t) }))); } sheet(rows, 0.007, HIDE); }
    });
  }

  /** Locks of long hair wherever the coat asks for them: a lion's mane, a wolf's ruff, the beard and shaggy front of a bison. */
  function locks() {
    const able = [], big = coat.locks; let sum = 0; for (const p of skin.points) { const o = big.at(p[0], p[1], Math.abs(p[2])); if (o[0] > 0.12) { sum += o[0]; able.push([p, o, sum]); } }
    if (!able.length) return;
    const wanted = Math.min(able.length, [big.many, big.many / 6][q]), rows = [big.long > 0.1 ? 6 : 4, 3][q]; let next = 0;
    for (const [p, [amount, length], reached] of able) {
      if (reached < next) continue; next += sum / wanted;
      const own = Math.abs(Math.sin(p[0] * 911 + p[1] * 577 + p[2] * 353) * 4375.85) % 1, e = 0.014, d = (a) => skin.distance(p[0] + (a === 0 ? e : 0), p[1] + (a === 1 ? e : 0), p[2] + (a === 2 ? e : 0)) - skin.distance(p[0] - (a === 0 ? e : 0), p[1] - (a === 1 ? e : 0), p[2] - (a === 2 ? e : 0));
      const out = unit([d(0), d(1), d(2)]), face = clamp((p[0] - (s.poll[0] - 0.16)) * 6), fall = big.fall * clamp(0.35 + (s.poll[1] - p[1]) * 2.2);
      // Hair leaves the skin along its slope, is swept back, and hangs the more the longer it is.
      const ring = (big.ring ?? 0) * face, way = unit([out[0] * 0.45 - 0.8 * (1 - 0.45 * face), out[1] * (0.45 + 0.7 * ring) - 0.2 * (1 - ring) - 0.75 * fall * (1 - 0.35 * ring), out[2] * (0.55 + 0.75 * ring)]), across = unit(cross(way, out)), long = length * (0.7 + 0.6 * own) * (0.5 + 0.5 * amount), wide = long * (q ? 0.2 : big.fine ?? 0.115) + 0.004, held = bind(p), shade = big.colour(p[0], p[1], Math.abs(p[2])), strip = [];
      for (let i = 0; i <= rows; i++) {
        const t = i / rows, w = wide * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.76)) * (1 - 0.45 * t ** 2.2) + 0.0015, lift = long * big.puff * Math.sin(Math.PI * Math.min(1, t * 0.8));
        const mid = p.map((v, a) => v - out[a] * 0.01 + way[a] * long * t + out[a] * lift - (a === 1 ? long * 0.45 * big.fall * t * t : 0) + across[a] * long * 0.1 * Math.sin(t * 3.2 + own * 6.28)), col = mul(shade, (0.55 + 0.5 * Math.sqrt(t)) * (0.82 + 0.36 * own));
        strip.push([-1, 0, 1].map((v) => ({ p: mid.map((c, a) => c + across[a] * v * w - out[a] * Math.abs(v) * w * 0.25), n: out, uv: [v, t], shade: 0.45 + 0.55 * Math.sqrt(t), code: held, col, thin: 1 - 0.72 * t })));
      }
      sheet(strip, 0.001, HAIR_CARD, 0.9);
    }
  }

  /** Feelers round the mouth that hang and curl. */
  function tendrils() {
    const { count, long } = plan.tendrils, n = [12, 6, 3][q];
    for (let i = 0; i < count; i++) for (const side of [-1, 1]) { const f = 0.94 - 0.1 * i, path = []; for (let j = 0; j <= n; j++) { const u = j / n, root = at(f, -0.3 - 0.08 * i, side * (0.18 + 0.07 * i)); path.push({ p: [root[0] + long * u * (0.35 - 0.25 * i / count) + 0.06 * long * Math.sin(u * 5 + i), root[1] - long * u * (0.9 - 0.45 * u), root[2] + side * long * (0.22 * u + 0.05 * Math.sin(u * 6 + i * 2))], r: k * 0.075 * (1 - u) ** 0.8 + 0.0012 }); } tube(i & 1 ? B.jaw : B.head, path, q === 0 ? 7 : 4, (p, t) => mix(plan.coat, plan.glow ? plan.glow.map((v) => 1 + 3 * v) : dark, plan.glow ? clamp((t - 0.85) * 9) : t * 0.6), HIDE); }
  }

  return {
    /** Lays on every part the plan asks for. */
    all() {
      if (loose) plumage();
      if (!plan.tailThick && !plan.swim && plan.tail > 0.02 && !(loose && plan.tailEnd === 'fan')) tail();
      if ((q < 2 || plan.swim) && !(loose && plan.tailEnd === 'fan')) tailEnd();
      if (s.wing) for (const side of [-1, 1]) wing(side);
      if (plan.fins) fins();
      if (plan.crest && plan.crest !== 'none') crest();
      if (q === 2) return;
      if (coat.locks) locks();
      for (const side of [-1, 1]) {
        if (plan.ears > 0) ear(side);
        if (q === 0) mouth(side);
        if (plan.horns !== 'none') horns(side);
      }
      if (q === 0 || plan.eyes) for (const e of eyesOnSkin(plan, s, skin)) for (const side of e.middle ? [1] : [-1, 1]) eye(e, side);
      if (q === 0) { claws(); if (head === 'canine' || head === 'feline' || head === 'reptile') tube(B.jaw, [{ p: at(0.3, -0.42), r: k * 0.2 }, { p: at(0.66, -0.36), r: k * 0.17 }, { p: at(0.88, -0.32), r: k * 0.05 }], 8, [0.42, 0.13, 0.12]); }
      if (plan.tendrils?.count) tendrils();
    },
  };
}

/** The eyes, each moved out until it sits in the skin of the head. */
export function eyesOnSkin(plan, s, skin) {
  // Hunters look ahead with both eyes, so theirs sit in the front of the face. The others see to the side.
  const k = plan.skull, head = headOf(plan), ahead = head === 'feline' ? 0.95 : head === 'canine' ? 0.88 : head === 'mask' ? 0.45 : 0, step = k * 0.02;
  return eyesOf(plan, s).map((e) => {
    if (e.stalk > 0) return e;
    const p = [...e.at], raised = head === 'crocodile', way = raised && !e.middle ? [0.12, 0.42, 0.9] : e.middle ? [0, 1, 0] : [ahead * Math.cos(s.nod), ahead * Math.sin(s.nod), Math.sqrt(1 - ahead * ahead)], deep = e.size * (e.middle ? 0.6 : raised ? 0.3 : 0.72);
    if (!e.middle) { p[2] = raised ? k * 0.3 : ahead ? k * (head === 'mask' ? 0.26 : head === 'feline' ? 0.36 : 0.3) : 0; for (const i of [0, 1]) p[i] -= way[i] * k * 0.5; }
    for (let n = 0; n < 70 && skin.distance(...p) < -deep; n++) for (const i of [0, 1, 2]) p[i] += way[i] * step;
    return { ...e, at: p };
  });
}

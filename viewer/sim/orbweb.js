// An orb web and the spider on it, in metres, with the hub at the origin, y up and the web in the plane z = 0.
// Threads are springs between point masses, stepped with small substeps and position corrections
// (Macklin, Mueller and Chentanez, "XPBD", 2016). The layout follows garden spider webs: about thirty radii,
// a sticky spiral that turns outward from a free zone, and more web below the hub than above it.

export function randomFrom(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const SUBSTEPS = 48;
const GRAVITY = 9.81;

/** Lays out a web of the given radius. `anchors` are the ends of the frame threads, as [x, y, z]. */
export function layOrbWeb({ seed = 1, radius = 0.15, radii = 31, turns = 25, hubTurns = 4, anchors }) {
  const rnd = randomFrom(seed);
  const pos = [], mass = [], links = [], drops = [];
  const node = (p, m) => { pos.push(...p); mass.push(m); return mass.length - 1; };
  const link = (a, b, kind, slack = 1) => { links.push({ a, b, kind, slack }); return links.length - 1; };
  // The frame: a polygon of thicker thread between the anchors, cut where the radii meet it.
  const fixed = anchors.map((p) => node(p, 0));
  const frameAt = (angle) => {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    for (let i = 0; i < anchors.length; i++) {
      const p = anchors[i], q = anchors[(i + 1) % anchors.length], ex = q[0] - p[0], ey = q[1] - p[1];
      const det = dx * -ey + dy * ex; if (Math.abs(det) < 1e-9) continue;
      const t = (p[0] * -ey + p[1] * ex) / det, u = (dx * p[1] - dy * p[0]) / det;
      if (t > 0 && u >= 0 && u <= 1) return { side: i, u, r: t * 0.985, z: p[2] + (q[2] - p[2]) * u };
    }
    return null;
  };
  const angles = Array.from({ length: radii }, (_, i) => ((i + 0.5 + (rnd() - 0.5) * 0.5) / radii) * 2 * Math.PI);
  const hub = node([0, 0, 0], 2e-6);
  const rows = hubTurns + turns, grid = [], onFrame = anchors.map(() => []);
  // Turns sit closer above the hub than below it.
  const reach = (angle) => { const f = frameAt(angle); return { ...f, web: Math.min(f.r * 0.93, radius * (1 - 0.16 * Math.sin(angle))) }; };
  angles.forEach((angle, i) => {
    const end = reach(angle), row = [], along = i / radii;
    let last = hub;
    for (let k = 0; k < rows; k++) {
      const turn = k + along;
      const r = k < hubTurns ? 0.004 + 0.0032 * turn : end.web * (0.24 + 0.76 * Math.min(1, (turn - hubTurns + (rnd() - 0.5) * 0.12) / turns));
      const n = node([Math.cos(angle) * r, Math.sin(angle) * r, end.z * (r / end.r)], 1.2e-6);
      link(last, n, 'radius', 0.965); row.push(n); last = n;
    }
    const tip = node([Math.cos(angle) * end.r, Math.sin(angle) * end.r, end.z], 3e-6);
    link(last, tip, 'radius', 0.965);
    onFrame[end.side].push([end.u, tip]);
    grid.push(row);
  });
  onFrame.forEach((list, i) => {
    list.sort((a, b) => a[0] - b[0]);
    let last = fixed[i];
    for (const [, tip] of list) { link(last, tip, 'frame', 0.95); last = tip; }
    link(last, fixed[(i + 1) % fixed.length], 'frame', 0.95);
  });
  for (let k = 0; k < rows; k++) for (let i = 0; i < radii; i++) {
    const wrap = i === radii - 1;
    if (wrap && k === rows - 1) continue;
    // A few cells are torn, as in any web that has been used.
    if (k >= hubTurns && rnd() < 0.012) continue;
    link(grid[i][k], wrap ? grid[0][k + 1] : grid[i + 1][k], k < hubTurns ? 'hub' : 'spiral', k < hubTurns ? 0.97 : 0.985);
  }
  // Dew gathers in even beads along the sticky thread, with small beads between large ones (Plateau 1873, Rayleigh 1878).
  const place = (index, share, r) => {
    drops.push({ link: index, share, r });
    const { a, b } = links[index], m = (4 / 3) * Math.PI * r ** 3 * 1000;
    mass[a] += mass[a] ? m * (1 - share) : 0; mass[b] += mass[b] ? m * share : 0;
  };
  links.forEach((l, index) => {
    const a = l.a * 3, b = l.b * 3, long = Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]);
    const gap = { spiral: 0.0017, radius: 0.0048, frame: 0.0036, hub: 0.006 }[l.kind], size = { spiral: 0.00044, radius: 0.00024, frame: 0.0006, hub: 0.0001 }[l.kind];
    const n = Math.floor(long / gap + rnd()), wet = 0.65 + 0.7 * rnd();
    for (let i = 0; i < n; i++) {
      const share = (i + 0.5 + (rnd() - 0.5) * 0.35) / n;
      place(index, share, size * wet * (0.6 + 0.65 * rnd() ** 2 + (rnd() < 0.04 ? 0.5 : 0)));
      if (l.kind === 'spiral' && i + 1 < n) place(index, share + 0.5 / n, size * 0.28 * (0.7 + 0.6 * rnd()));
    }
  });
  const p = Float64Array.from(pos);
  for (const l of links) {
    l.rest = Math.hypot(p[l.a * 3] - p[l.b * 3], p[l.a * 3 + 1] - p[l.b * 3 + 1], p[l.a * 3 + 2] - p[l.b * 3 + 2]) * l.slack;
    // How far a newton stretches the thread. Sticky thread gives far more than the radii (Vollrath and Edmonds 1989).
    l.give = { radius: 0.02, frame: 0.008, hub: 0.05, spiral: 0.6 }[l.kind] * l.rest * 10;
  }
  return { pos: p, was: p.slice(), vel: new Float64Array(p.length), mass: Float64Array.from(mass), links, drops, grid, hub, hubTurns, rows, radii, angles, radius };
}

/** Steps the threads by dt seconds. `push(i, x, y, z)` returns the air's pull on a node in m/s2, or nothing. */
export function stepWeb(web, dt, push = null, drag = 2.2) {
  if (!(dt > 0)) return;
  const { pos, was, vel, mass, links } = web, steps = Math.max(1, Math.ceil(dt * 30 * SUBSTEPS - 1e-6)), h = dt / steps, keep = Math.exp(-drag * h);
  // A slow picture gets more small steps, not longer ones: long steps let the threads sag.
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < mass.length; i++) {
      const k = i * 3;
      was[k] = pos[k]; was[k + 1] = pos[k + 1]; was[k + 2] = pos[k + 2];
      if (!mass[i]) continue;
      const f = push?.(i, pos[k], pos[k + 1], pos[k + 2]);
      vel[k] = (vel[k] + (f ? f[0] * h : 0)) * keep; vel[k + 1] = (vel[k + 1] - GRAVITY * h + (f ? f[1] * h : 0)) * keep; vel[k + 2] = (vel[k + 2] + (f ? f[2] * h : 0)) * keep;
      pos[k] += vel[k] * h; pos[k + 1] += vel[k + 1] * h; pos[k + 2] += vel[k + 2] * h;
    }
    // Forward and back, so pulls spread both ways.
    for (let n = 0; n < links.length * 2; n++) {
      const l = links[n < links.length ? n : links.length * 2 - 1 - n], a = l.a * 3, b = l.b * 3, wa = mass[l.a] ? 1 / mass[l.a] : 0, wb = mass[l.b] ? 1 / mass[l.b] : 0;
      if (!(wa + wb)) continue;
      const dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2], long = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (long <= l.rest) continue; // threads pull and never push
      const c = (long - l.rest) / (long * (wa + wb + (2 * l.give) / (h * h)));
      pos[a] -= dx * c * wa; pos[a + 1] -= dy * c * wa; pos[a + 2] -= dz * c * wa;
      pos[b] += dx * c * wb; pos[b + 1] += dy * c * wb; pos[b + 2] += dz * c * wb;
    }
    for (let i = 0; i < pos.length; i++) vel[i] = (pos[i] - was[i]) / h;
  }
}

/** Where a drop sits on its thread. */
export function dropAt(web, drop) {
  const l = web.links[drop.link], a = l.a * 3, b = l.b * 3, t = drop.share, p = web.pos;
  return [p[a] + (p[b] - p[a]) * t, p[a + 1] + (p[b + 1] - p[a + 1]) * t, p[a + 2] + (p[b + 2] - p[a + 2]) * t];
}

/** Takes a drop off the web. Its thread, lighter by the drop, springs back, and the tremor runs down the radii. */
export function letGo(web, index) {
  const d = web.drops[index]; if (!d || d.gone) return null;
  const p = dropAt(web, d), l = web.links[d.link], m = (4 / 3) * Math.PI * d.r ** 3 * 1000;
  for (const [n, share] of [[l.a, 1 - d.share], [l.b, d.share]]) if (web.mass[n]) web.mass[n] = Math.max(1.2e-6, web.mass[n] - m * share);
  d.gone = true;
  return { p, v: [0, 0, 0], r: d.r };
}

/** Speed a falling drop tends to: weight against drag on a sphere with the Schiller and Naumann (1935) coefficient. */
export function fallSpeed(r) {
  let v = 1;
  for (let i = 0; i < 60; i++) { const re = Math.max(1e-3, (1.204 * v * 2 * r) / 1.81e-5), cd = re < 1000 ? (24 / re) * (1 + 0.15 * re ** 0.687) : 0.44; v = 0.5 * v + 0.5 * Math.sqrt((8 * 998 * GRAVITY * r) / (3 * 1.204 * cd)); }
  return v;
}

// ---- The spider ----------------------------------------------------------------
// Leg segment lengths of a female garden spider, Araneus diadematus, 15 mm long: femur, patella, tibia, metatarsus, tarsus, in mm.
export const LEGS = [
  [6.4, 2.7, 5.1, 5.3, 1.9], [5.8, 2.6, 4.4, 4.7, 1.7], [3.9, 1.7, 2.4, 2.5, 1.2], [5.6, 2.2, 3.7, 4.0, 1.4],
].map((l) => l.map((v) => v / 1000));
export const COXA = 0.0013;
// Each leg's root on the carapace (forward along +y, right along +x) and where it points.
export const ROOTS = [[1.05, 1.75, 0.62], [1.45, 0.75, 1.15], [1.45, -0.35, 1.95], [1.1, -1.35, 2.5]].map(([x, y, turn]) => [x / 1000, y / 1000, turn]);

/** Joint positions of a leg from its root to a foot, bent in the plane that holds `lift` (the way the knee rises). */
export function reachLeg(root, foot, lengths, lift) {
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  const total = lengths.reduce((a, b) => a + b, 0), to = sub(foot, root), far = Math.min(Math.hypot(...to), total * 0.985), x = unit(to);
  const y = unit(sub(lift, x.map((v) => v * dot(lift, x))));
  // Turns shared out between the joints: most at the knee, a little at each one after it. Solved by halving.
  const share = [0, 0.42, 0.24, 0.2, 0.14];
  const lay = (bend) => {
    let angle = 0, px = 0, py = 0; const out = [[0, 0]];
    lengths.forEach((l, i) => { angle -= share[i] * bend; px += Math.cos(angle) * l; py += Math.sin(angle) * l; out.push([px, py]); });
    return out;
  };
  let lo = 0, hi = 4.6;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2, e = lay(mid)[5]; if (Math.hypot(...e) > far) lo = mid; else hi = mid; }
  const flat = lay((lo + hi) / 2), e = flat[5], a = -Math.atan2(e[1], e[0]), c = Math.cos(a), s = Math.sin(a);
  return flat.map(([u, v]) => { const m = u * c - v * s, n = u * s + v * c; return root.map((r, i) => r + x[i] * m + y[i] * n); });
}

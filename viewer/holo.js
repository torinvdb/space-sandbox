// The holo table: star systems and planets drawn as holograms floating over a
// projection table. Canvas 2D with a small perspective camera, so it runs in any
// browser and in headless screenshots. No libraries.
//
//   const holo = createHolo(canvas, { mini: false });
//   holo.set({ kind: 'planet', map, info });      // map from /api/studio/holo
//   holo.set({ kind: 'system', system, selected });
//   holo.onPick = (id) => {};
//   holo.destroy();

import { SUN_EARTH_MASSES, centreLight, centreMass } from './sim/orbit.js';

const TAU = Math.PI * 2;
const CYAN = [95, 240, 255];
const AMBER = [255, 176, 64];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const matchMediaMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Shared frame loop ---------------------------------------------------------------

const live = new Set();
let looping = false;
function loop(now) {
  for (const h of live) {
    if (!h.canvas.isConnected) { h.destroy(); continue; }
    if (h.visible && (!h.mini || (h.frame++ & 1) === 0)) h.draw(now);
  }
  if (live.size) requestAnimationFrame(loop); else looping = false;
}
function start(h) { live.add(h); if (!looping) { looping = true; requestAnimationFrame(loop); } }

// ---- Orbits ----------------------------------------------------------------------------

/** Position in the orbit plane, AU, after days, by Kepler's equation. */
export function orbitAt(o, days, centralSunMasses) {
  const period = 365.25 * Math.sqrt((o.a ** 3) / centralSunMasses);
  const M = (o.meanAnomalyDeg * Math.PI) / 180 + (TAU * days) / period;
  let E = M;
  for (let i = 0; i < 8; i++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
  return orbitPoint(o, E);
}
function orbitPoint(o, E) {
  const x = o.a * (Math.cos(E) - o.e), y = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  const w = ((o.periapsisDeg + o.nodeDeg) * Math.PI) / 180;
  // The second axis points toward the viewer, so it is negated to run the same way round as the rendered view.
  return [x * Math.cos(w) - y * Math.sin(w), -(x * Math.sin(w) + y * Math.cos(w))];
}

// ---- Planet point clouds ----------------------------------------------------------------

const decode = (b64, Type) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Type(u.buffer); };

// Colour classes for globe points.
const SEA = 0, LAND = 1, HIGH = 2, ICE = 3, HOT = 4;
const CLASS_RGB = [[40, 150, 230], [110, 235, 255], [225, 255, 255], [200, 225, 255], [255, 150, 60]];

/** Points on the unit sphere from a holo map: x, y, z, lift, class. Thinned near the poles. */
export function globePoints(map, step = 1) {
  const height = decode(map.height, Int16Array), biome = decode(map.biome, Uint8Array);
  const names = map.biomes;
  const ocean = names.indexOf('ocean'), lake = names.indexOf('lake'), ice = names.indexOf('ice');
  const hot = new Set([names.indexOf('scorched'), names.indexOf('molten')]);
  let top = 1;
  for (let k = 0; k < height.length; k++) if (height[k] > top) top = height[k];
  const out = [];
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let j = 0; j < map.h; j += step) {
    const lat = (0.5 - (j + 0.5) / map.h) * Math.PI, c = Math.cos(lat), s = Math.sin(lat);
    for (let i = 0; i < map.w; i += step) {
      if (rnd() > c * 1.05) continue;
      const k = j * map.w + i, b = biome[k];
      const sea = b === ocean || b === lake;
      if (sea && ((i / step + j / step) & 1)) continue;
      const lon = ((i + 0.5) / map.w - 0.5) * TAU;
      const h = Math.max(0, height[k]) / top;
      const cls = sea ? SEA : b === ice ? ICE : hot.has(b) ? HOT : h > 0.42 ? HIGH : LAND;
      out.push(c * Math.cos(lon), s, -c * Math.sin(lon), sea ? 0 : h, cls);
    }
  }
  return new Float32Array(out);
}

// ---- The holo table ---------------------------------------------------------------------

export function createHolo(canvas, { mini = false, interactive = !mini, manual = false } = {}) {
  const reduced = manual || matchMediaMotion;
  const ctx = canvas.getContext('2d');
  const layer = document.createElement('canvas');
  const lctx = layer.getContext('2d');
  const h = {
    canvas, mini, visible: true, frame: 0, scene: null, onPick: null, points: null,
    yaw: -0.35, pitch: 0.36, userPitch: false, zoom: mini ? 1.3 : 1, spin: 0, last: 0, t0: performance.now(), days: 0,
    hits: [], hover: null, W: 0, H: 0, dpr: 1, stripes: null,
  };
  const sparks = Array.from({ length: mini ? 30 : 140 }, (_, i) => ({ a: (i * 2.399) % TAU, r: 0.15 + ((i * 0.618) % 1) * 0.6, y: (i * 0.377) % 1.2, v: 0.04 + ((i * 0.41) % 1) * 0.08, hue: i % 5 }));

  function resize() {
    const r = manual ? canvas : canvas.getBoundingClientRect();
    h.dpr = manual ? 1 : Math.min(2, devicePixelRatio || 1) * (mini ? 0.9 : 1);
    h.W = Math.max(1, Math.round(r.width * h.dpr)); h.H = Math.max(1, Math.round(r.height * h.dpr));
    canvas.width = layer.width = h.W; canvas.height = layer.height = h.H;
    // Scanline pattern for the hologram layer.
    const p = document.createElement('canvas'); p.width = 1; p.height = Math.max(3, Math.round(3 * h.dpr));
    const pc = p.getContext('2d'); pc.fillStyle = 'rgba(0,0,0,0.5)'; pc.fillRect(0, 0, 1, Math.max(1, Math.round(h.dpr)));
    h.stripes = lctx.createPattern(p, 'repeat');
  }
  const ro = new ResizeObserver(resize); if (!manual) ro.observe(canvas);
  const io = new IntersectionObserver((e) => { h.visible = e[0].isIntersecting; }); if (!manual) io.observe(canvas);
  resize();

  // Camera ------------------------------------------------------------------------------
  let ex, ey, ez, rx, rz, ux, uy, uz, fx, fy, fz, F, CX, CY;
  function camera() {
    const sys = h.scene?.kind === 'system';
    const fov = 0.62;
    F = h.H / (2 * Math.tan(fov / 2));
    // Fit the table's width, and the hologram's height above it.
    const fit = Math.max((1.04 * F) / (h.W * 0.5), ((sys ? 0.55 : 0.95) * F) / (h.H * 0.5), 1.5);
    const dist = fit * h.zoom;
    const ty = sys ? 0.08 : 0.5;
    const cp = Math.cos(h.pitch), sp = Math.sin(h.pitch), cy = Math.cos(h.yaw), sy = Math.sin(h.yaw);
    ex = dist * cp * sy; ey = ty + dist * sp; ez = dist * cp * cy;
    fx = -cp * sy; fy = -sp; fz = -cp * cy;
    rx = cy; rz = -sy; // right = forward x up, flattened
    ux = -sp * sy * 1; uy = cp; uz = -sp * cy;
    // Aim at the target height, slightly below the middle of the screen.
    CX = h.W / 2; CY = h.H * (sys ? 0.54 : 0.5);
  }
  const P = [0, 0, 0];
  /** Screen x, y and depth of a world point, into P. Returns false behind the eye. */
  function proj(x, y, z) {
    const dx = x - ex, dy = y - ey, dz = z - ez;
    const d = dx * fx + dy * fy + dz * fz;
    if (d < 0.05) return false;
    P[0] = CX + (F * (dx * rx + dz * rz)) / d;
    P[1] = CY - (F * (dx * ux + dy * uy + dz * uz)) / d;
    P[2] = d;
    return true;
  }
  const px = (worldSize, depth) => (F * worldSize) / depth;

  function ring(c, r, y, a0 = 0, a1 = TAU, n = 96, join = false) {
    let first = !join;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      if (!proj(Math.cos(a) * r, y, Math.sin(a) * r)) { first = true; continue; }
      if (first) { c.moveTo(P[0], P[1]); first = false; } else c.lineTo(P[0], P[1]);
    }
  }

  // Table ---------------------------------------------------------------------------------
  function table(t) {
    const s = h.dpr;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Surface glow.
    if (proj(0, 0, 0)) {
      const [cx, cy, d] = P;
      const rr = px(1.1, d);
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, Math.sin(h.pitch) * 1.05);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
      g.addColorStop(0, rgba(CYAN, 0.16)); g.addColorStop(0.6, rgba(CYAN, 0.05)); g.addColorStop(1, rgba(CYAN, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.fill(); ctx.restore();
    }
    // Square grid inside the disc.
    ctx.lineWidth = s * 0.8;
    ctx.strokeStyle = rgba(CYAN, mini ? 0.07 : 0.06);
    ctx.beginPath();
    for (let k = -9; k <= 9; k++) {
      const x = k / 10, z = Math.sqrt(1 - x * x);
      if (proj(x, 0, -z)) { ctx.moveTo(P[0], P[1]); if (proj(x, 0, z)) ctx.lineTo(P[0], P[1]); }
      if (proj(-z, 0, x)) { ctx.moveTo(P[0], P[1]); if (proj(z, 0, x)) ctx.lineTo(P[0], P[1]); }
    }
    ctx.stroke();
    // Rings and spokes.
    ctx.strokeStyle = rgba(CYAN, 0.16);
    ctx.beginPath();
    for (let r = 0.2; r < 0.95; r += 0.2) ring(ctx, r, 0);
    for (let a = 0; a < TAU - 0.01; a += TAU / 12) { if (proj(Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16)) { ctx.moveTo(P[0], P[1]); if (proj(Math.cos(a), 0, Math.sin(a))) ctx.lineTo(P[0], P[1]); } }
    ctx.stroke();
    // Rim.
    ctx.lineWidth = s * 2; ctx.strokeStyle = rgba(CYAN, 0.55); ctx.shadowColor = rgba(CYAN, 0.9); ctx.shadowBlur = 10 * s;
    ctx.beginPath(); ring(ctx, 1, 0, 0, TAU, 160); ctx.stroke();
    ctx.shadowBlur = 0;
    // Ticks round the rim, a long one every 30 degrees.
    ctx.lineWidth = s; ctx.strokeStyle = rgba(CYAN, 0.45);
    ctx.beginPath();
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU, l = i % 6 === 0 ? 0.06 : 0.025;
      if (proj(Math.cos(a), 0, Math.sin(a))) { ctx.moveTo(P[0], P[1]); if (proj(Math.cos(a) * (1 + l), 0, Math.sin(a) * (1 + l))) ctx.lineTo(P[0], P[1]); }
    }
    ctx.stroke();
    // Turning outer segments, amber.
    const turn = reduced ? 0 : t * 0.00012;
    ctx.lineWidth = s * 2.5; ctx.strokeStyle = rgba(AMBER, 0.55);
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ring(ctx, 1.1, 0, turn + (i * TAU) / 6, turn + (i * TAU) / 6 + 0.42, 24); ctx.stroke(); }
    ctx.lineWidth = s; ctx.strokeStyle = rgba(CYAN, 0.25);
    ctx.setLineDash([3 * s, 6 * s]); ctx.beginPath(); ring(ctx, 1.16, 0, -turn * 0.6, TAU - turn * 0.6, 160); ctx.stroke(); ctx.setLineDash([]);
    // Bearing numbers.
    if (!mini) {
      ctx.fillStyle = rgba(CYAN, 0.55); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        if (!proj(Math.cos(a) * 1.25, 0, Math.sin(a) * 1.25)) continue;
        ctx.font = `${Math.max(8, Math.min(13, px(0.05, P[2]))).toFixed(1)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.fillText(String(i * 30).padStart(3, '0'), P[0], P[1]);
      }
    }
    // Radar sweep.
    if (!reduced) {
      const a0 = (t * 0.0006) % TAU;
      for (let k = 0; k < 10; k++) {
        ctx.fillStyle = rgba(CYAN, 0.05 * (1 - k / 10));
        ctx.beginPath();
        if (!proj(0, 0, 0)) break;
        ctx.moveTo(P[0], P[1]);
        ring(ctx, 1, 0, a0 - (k + 1) * 0.06, a0 - k * 0.06, 6, true);
        ctx.closePath(); ctx.fill();
      }
    }
    // Emitter, under a planet hologram. A system's star sits in its place.
    if (h.scene?.kind === 'planet' && proj(0, 0, 0)) {
      const [cx, cy, d] = P;
      const rr = px(0.16, d);
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, Math.sin(h.pitch) * 1.05);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
      g.addColorStop(0, 'rgba(230,255,255,0.95)'); g.addColorStop(0.25, rgba(CYAN, 0.7)); g.addColorStop(1, rgba(CYAN, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.fill();
      ctx.strokeStyle = rgba(AMBER, 0.7); ctx.lineWidth = s * 1.5 / Math.max(0.3, Math.sin(h.pitch));
      ctx.beginPath(); ctx.arc(0, 0, rr * 0.75, turn * 8, turn * 8 + 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, rr * 0.75, turn * 8 + 3.1, turn * 8 + 5.1); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /** A soft cone of light from the emitter up to a hologram of radius r at height y. */
  function cone(y, r) {
    const pts = [];
    for (const [rad, yy] of [[-0.14, 0], [-r, y], [r, y], [0.14, 0]]) { if (!proj(rx * rad, yy, rz * rad)) return; pts.push(P[0], P[1]); }
    if (!proj(0, 0, 0)) return;
    const bx = P[0], by = P[1];
    proj(0, y, 0);
    const g = ctx.createLinearGradient(bx, by, P[0], P[1]);
    g.addColorStop(0, rgba(CYAN, 0.22)); g.addColorStop(0.7, rgba(CYAN, 0.04)); g.addColorStop(1, rgba(CYAN, 0));
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < 8; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function sparkle(dt, y0, spread) {
    if (reduced) return;
    lctx.save(); lctx.globalCompositeOperation = 'lighter';
    for (const [k, p] of sparks.entries()) {
      if (h.scene.kind === 'system' && k % 3) continue;
      p.y += p.v * dt; if (p.y > 1.25) p.y = 0.05;
      const a = p.a + h.spin * 0.3;
      if (!proj(Math.cos(a) * p.r * spread, y0 + p.y * 0.9 - 0.1, Math.sin(a) * p.r * spread)) continue;
      const fade = Math.sin(Math.min(1, p.y / 1.25) * Math.PI);
      lctx.fillStyle = p.hue === 0 ? `rgba(255,90,60,${0.8 * fade})` : p.hue < 3 ? rgba(AMBER, 0.75 * fade) : rgba(CYAN, 0.6 * fade);
      const sz = Math.max(1, h.dpr * (p.hue === 0 ? 2.2 : 1.5));
      lctx.fillRect(P[0], P[1], sz, sz * 2.2);
    }
    lctx.restore();
  }

  // Planet ----------------------------------------------------------------------------------
  function planet(t, dt) {
    const sc = h.scene;
    const Y = 0.6, R = 0.4;
    const s = h.dpr;
    if (!reduced) h.spin += dt * 0.16;
    const tilt = ((sc.info?.tiltDeg ?? 23.5) * Math.PI) / 180 * 0.6;
    const cs = Math.cos(h.spin), ss = Math.sin(h.spin), ct = Math.cos(tilt), st = Math.sin(tilt);
    // Direction from the planet's centre to the eye, for the near side.
    let vx = ex, vy = ey - Y, vz = ez; const vl = Math.hypot(vx, vy, vz); vx /= vl; vy /= vl; vz /= vl;
    const rot = (x, y, z, out) => {
      const x1 = x * cs + z * ss, z1 = -x * ss + z * cs; // spin about the axis
      out[0] = x1 * ct - y * st; out[1] = x1 * st + y * ct; out[2] = z1; // tilt
    };
    const q = [0, 0, 0];
    cone(Y - R * 0.9, R * 0.85);
    const c = lctx;
    c.save(); c.globalCompositeOperation = 'lighter';
    // Silhouette glow and air.
    if (proj(0, Y, 0)) {
      const [cx, cy, d] = P, pr = px(R, d);
      const air = sc.info?.atmosphere ?? 'standard';
      const g = c.createRadialGradient(cx, cy, pr * 0.82, cx, cy, pr * (air === 'none' ? 1.05 : air === 'thick' ? 1.2 : 1.13));
      const ac = sc.info?.hot ? AMBER : CYAN;
      g.addColorStop(0, rgba(ac, 0)); g.addColorStop(0.62, rgba(ac, air === 'none' ? 0.12 : 0.3)); g.addColorStop(1, rgba(ac, 0));
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, pr * 1.25, 0, TAU); c.fill();
      const core = c.createRadialGradient(cx, cy, 0, cx, cy, pr);
      core.addColorStop(0, rgba(CYAN, 0.05)); core.addColorStop(1, rgba(CYAN, 0.1));
      c.fillStyle = core; c.beginPath(); c.arc(cx, cy, pr, 0, TAU); c.fill();
    }
    // Latitude and longitude grid, far side faint.
    for (const front of [false, true]) {
      c.lineWidth = s * (front ? 0.9 : 0.6);
      c.strokeStyle = rgba(CYAN, front ? 0.26 : 0.08);
      c.beginPath();
      const seg = (pts) => {
        let first = true;
        for (let i = 0; i < pts.length; i += 3) {
          rot(pts[i], pts[i + 1], pts[i + 2], q);
          const isFront = q[0] * vx + q[1] * vy + q[2] * vz > 0;
          if (isFront !== front || !proj(q[0] * R, Y + q[1] * R, q[2] * R)) { first = true; continue; }
          if (first) { c.moveTo(P[0], P[1]); first = false; } else c.lineTo(P[0], P[1]);
        }
      };
      for (let lat = -60; lat <= 60; lat += 30) {
        const pts = []; const la = (lat * Math.PI) / 180;
        for (let i = 0; i <= 72; i++) { const lo = (i / 72) * TAU; pts.push(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)); }
        seg(pts);
      }
      for (let lon = 0; lon < 360; lon += 30) {
        const pts = []; const lo = (lon * Math.PI) / 180;
        for (let i = 0; i <= 48; i++) { const la = -Math.PI / 2 + (i / 48) * Math.PI; pts.push(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)); }
        seg(pts);
      }
      c.stroke();
    }
    // Axis.
    rot(0, 1.32, 0, q); const a1 = [q[0], q[1], q[2]]; rot(0, -1.32, 0, q);
    c.strokeStyle = rgba(AMBER, 0.5); c.lineWidth = s; c.setLineDash([4 * s, 4 * s]); c.beginPath();
    if (proj(a1[0] * R, Y + a1[1] * R, a1[2] * R)) { c.moveTo(P[0], P[1]); if (proj(q[0] * R, Y + q[1] * R, q[2] * R)) c.lineTo(P[0], P[1]); }
    c.stroke(); c.setLineDash([]);
    // Surface points, bucketed by colour and side so each bucket is one fill.
    const pts = h.points;
    if (pts) {
      const buckets = Array.from({ length: 10 }, () => []);
      const spikes = [];
      for (let i = 0; i < pts.length; i += 5) {
        rot(pts[i], pts[i + 1], pts[i + 2], q);
        const lift = 1 + pts[i + 3] * 0.05;
        if (!proj(q[0] * R * lift, Y + q[1] * R * lift, q[2] * R * lift)) continue;
        const front = q[0] * vx + q[1] * vy + q[2] * vz > 0;
        const cls = pts[i + 4];
        buckets[cls * 2 + (front ? 1 : 0)].push(P[0], P[1]);
        if (front && pts[i + 3] > 0.55 && !mini && (i / 5) % 3 === 0) spikes.push(P[0], P[1], q[0], q[1], q[2], pts[i + 3]);
      }
      const size = Math.max(1, s * (mini ? 1.1 : 1.45));
      for (let b = 0; b < 10; b++) {
        const arr = buckets[b], cls = b >> 1, front = b & 1;
        if (!arr.length) continue;
        const sea = cls === SEA;
        c.fillStyle = rgba(CLASS_RGB[cls], front ? (sea ? 0.26 : 0.95) : sea ? 0.04 : 0.12);
        const sz = sea ? size * 0.8 : size * 1.25;
        for (let k = 0; k < arr.length; k += 2) c.fillRect(arr[k] - sz / 2, arr[k + 1] - sz / 2, sz, sz);
      }
      // Height spikes on the highest ground.
      c.strokeStyle = rgba([255, 230, 150], 0.5); c.lineWidth = s * 0.8; c.beginPath();
      for (let k = 0; k < spikes.length; k += 6) {
        const l = 1.05 + spikes[k + 5] * 0.12;
        if (!proj(spikes[k + 2] * R * l, Y + spikes[k + 3] * R * l, spikes[k + 4] * R * l)) continue;
        c.moveTo(spikes[k], spikes[k + 1]); c.lineTo(P[0], P[1]);
      }
      c.stroke();
    }
    // Orbit rings with moving markers.
    const moons = Math.max(1, Math.min(3, sc.info?.moons ?? 1));
    for (let m = 0; m < (mini ? 1 : moons + 1); m++) {
      const rr = R * (1.32 + m * 0.2), inc = 0.25 + m * 0.35;
      const ci = Math.cos(inc), si = Math.sin(inc);
      for (const front of [false, true]) {
        c.strokeStyle = m === 0 ? rgba(AMBER, front ? 0.6 : 0.18) : rgba(CYAN, front ? 0.4 : 0.1);
        c.lineWidth = s * (m === 0 ? 1.4 : 1); c.beginPath();
        let first = true;
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * TAU;
          const x = Math.cos(a), z = Math.sin(a) * ci, y = Math.sin(a) * si;
          const isFront = x * vx + y * vy + z * vz > 0;
          if (isFront !== front || !proj(x * rr, Y + y * rr, z * rr)) { first = true; continue; }
          if (first) { c.moveTo(P[0], P[1]); first = false; } else c.lineTo(P[0], P[1]);
        }
        c.stroke();
      }
      const a = t * 0.0004 * (1.4 - m * 0.3) + m * 2;
      if (proj(Math.cos(a) * rr, Y + Math.sin(a) * si * rr, Math.sin(a) * ci * rr)) {
        c.fillStyle = m === 0 ? rgba(AMBER, 1) : rgba(CYAN, 1);
        c.beginPath(); c.arc(P[0], P[1], s * (m === 0 ? 3 : 2.2), 0, TAU); c.fill();
      }
    }
    c.restore();
    sparkle(dt, Y - R, 0.9);
    if (!mini && sc.info?.labels) h.after = () => callouts(sc.info.labels, Y, R);
  }

  /** Callouts with leader lines from the hologram's edge. */
  function callouts(labels, Y, R) {
    if (h.W < 640 * h.dpr || !proj(0, Y, 0)) return;
    const [cx, cy, d] = P, pr = px(R, d), s = h.dpr;
    ctx.save();
    ctx.font = `${Math.round(12 * s)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    labels.forEach((l, i) => {
      const right = i % 2 === 0, row = Math.floor(i / 2);
      const ang = right ? -0.75 + row * 0.62 : Math.PI + 0.75 - row * 0.62;
      const ax = cx + Math.cos(ang) * pr * 1.04, ay = cy + Math.sin(ang) * pr * 1.04;
      const bx = cx + (right ? 1 : -1) * pr * 1.32, by = ay + (row === 0 ? -14 * s : 0);
      const tx = bx + (right ? 10 : -10) * s;
      ctx.strokeStyle = rgba(CYAN, 0.6); ctx.lineWidth = s;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(tx + (right ? 1 : -1) * ctx.measureText(l[1]).width * 1.05, by); ctx.stroke();
      ctx.fillStyle = rgba(CYAN, 1); ctx.beginPath(); ctx.arc(ax, ay, 2.5 * s, 0, TAU); ctx.fill();
      ctx.textAlign = right ? 'left' : 'right';
      ctx.fillStyle = rgba(AMBER, 0.85); ctx.fillText(l[0].toUpperCase(), tx, by - 9 * s);
      ctx.fillStyle = 'rgba(210,252,255,0.95)'; ctx.fillText(l[1], tx, by + 8 * s);
    });
    ctx.restore();
  }

  // System ------------------------------------------------------------------------------------
  function system(t, dt) {
    const sc = h.scene, sys = sc.system, s = h.dpr;
    const Y = 0.13;
    if (!reduced) h.days += dt * (sc.daysPerSecond ?? 30);
    const planets = sys.bodies.filter((b) => b.parent === 'star'), central = centreMass(sys) / SUN_EARTH_MASSES;
    const amin = Math.min(...planets.map((p) => p.orbit.a * (1 - p.orbit.e))), amax = Math.max(...planets.map((p) => p.orbit.a * (1 + p.orbit.e)), sys.zones.frostLine);
    const scale = (a) => 0.16 + (0.8 * Math.log(a / (amin * 0.8))) / Math.log((amax * 1.04) / (amin * 0.8));
    const place = (x, y) => { const r = Math.hypot(x, y) || 1e-9; const k = scale(r) / r; return [x * k, -y * k]; };
    const selected = sc.selected;
    const c = lctx;
    c.save(); c.globalCompositeOperation = 'lighter';
    // Habitable zone band.
    const hzI = scale(sys.zones.habitableInner), hzO = scale(sys.zones.habitableOuter);
    if (hzO > 0.1) {
      c.fillStyle = 'rgba(90,255,170,0.07)'; c.beginPath(); ring(c, Math.max(0.1, hzO), Y); ring(c, Math.max(0.1, hzI), Y, TAU, 0); c.fill('evenodd');
      c.strokeStyle = 'rgba(90,255,170,0.35)'; c.lineWidth = s; c.setLineDash([2 * s, 4 * s]);
      c.beginPath(); ring(c, Math.max(0.1, hzI), Y); c.stroke(); c.beginPath(); ring(c, Math.max(0.1, hzO), Y); c.stroke(); c.setLineDash([]);
    }
    // Frost line.
    const fr = scale(sys.zones.frostLine);
    c.strokeStyle = rgba(AMBER, 0.4); c.lineWidth = s; c.setLineDash([6 * s, 6 * s]); c.beginPath(); ring(c, fr, Y, 0, TAU, 160); c.stroke(); c.setLineDash([]);
    // Orbits as their true ellipses, mapped through the same scale as the planets.
    for (const p of planets) {
      const on = p.id === selected;
      c.strokeStyle = on ? rgba(AMBER, 0.85) : rgba(CYAN, 0.3); c.lineWidth = s * (on ? 1.6 : 1);
      c.beginPath();
      for (let i = 0; i <= 120; i++) {
        const [x, y] = orbitPoint(p.orbit, (i / 120) * TAU), [X, Z] = place(x, y);
        if (!proj(X, Y, Z)) continue;
        if (i === 0) c.moveTo(P[0], P[1]); else c.lineTo(P[0], P[1]);
      }
      c.stroke();
    }
    // Belts, as dust turning with the planets, and comets with their tails.
    for (const [bi, b] of (sys.belts ?? []).entries()) {
      const count = mini ? 160 : 700, ice = b.kind === 'ice belt';
      c.fillStyle = ice ? 'rgba(170,215,255,0.5)' : 'rgba(255,196,130,0.55)';
      for (let i = 0; i < count; i++) {
        const f = (i * 0.7548776662) % 1, a = b.innerAu + (b.outerAu - b.innerAu) * f;
        if (b.resonances.some((r) => r.effect === 'gap' && Math.abs(r.a - a) < r.halfWidthAu)) continue;
        const r = scale(a);
        if (r > 1.02) continue;
        const angle = i * 2.399963 + bi + (h.days / (365.25 * Math.sqrt(a ** 3 / central))) * TAU;
        if (!proj(Math.cos(angle) * r, Y + (((i * 0.5698402) % 1) - 0.5) * 0.03, -Math.sin(angle) * r)) continue;
        c.fillRect(P[0], P[1], s * 1.2, s * 1.2);
      }
    }
    for (const k of sys.comets ?? []) {
      const [x, y] = orbitAt(k.orbit, h.days, central), away = Math.hypot(x, y), [X, Z] = place(x, y), at = Math.hypot(X, Z);
      if (at > 1.02 || !proj(X, Y, Z)) continue;
      const hx = P[0], hy = P[1], heat = Math.min(1, (1.5 * Math.sqrt(centreLight(sys))) / away);
      if (heat > 0.35 && proj(X * (1 + (0.22 * heat) / at), Y, Z * (1 + (0.22 * heat) / at))) {
        const tail = c.createLinearGradient(hx, hy, P[0], P[1]);
        tail.addColorStop(0, `rgba(190,240,255,${0.9 * heat})`); tail.addColorStop(1, 'rgba(120,190,255,0)');
        c.strokeStyle = tail; c.lineWidth = 2.5 * s; c.beginPath(); c.moveTo(hx, hy); c.lineTo(P[0], P[1]); c.stroke();
      }
      c.fillStyle = 'rgba(200,255,235,0.95)'; c.beginPath(); c.arc(hx, hy, 2 * s, 0, TAU); c.fill();
    }
    // Star, or a black hole as a dark disc inside a bright ring.
    if (sys.star.blackHole && proj(0, Y, 0)) {
      const [cx, cy, d] = P, sr = px(0.05, d);
      c.globalCompositeOperation = 'source-over';
      const g = c.createRadialGradient(cx, cy, sr * 0.9, cx, cy, sr * 3.4);
      g.addColorStop(0, 'rgba(255,240,215,0.95)'); g.addColorStop(0.25, 'rgba(255,190,120,0.6)'); g.addColorStop(1, 'rgba(255,150,70,0)');
      c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, sr * 3.4, sr * 3.4 * Math.max(0.12, Math.sin(h.pitch)), 0, 0, TAU); c.fill();
      c.fillStyle = 'rgba(0,4,8,1)'; c.beginPath(); c.arc(cx, cy, sr, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,236,205,0.95)'; c.lineWidth = 2 * s; c.beginPath(); c.arc(cx, cy, sr * 1.04, 0, TAU); c.stroke();
      c.globalCompositeOperation = 'lighter';
    } else if (proj(0, Y, 0)) {
      const [cx, cy, d] = P;
      const sr = px(0.05 * Math.max(0.6, Math.min(2.2, Math.sqrt(sys.star.radiusKm / 695700))), d);
      const col = sc.starRgb ?? [255, 230, 180];
      // In a close pair the glow is kept in, so both stars can be told apart.
      const reach = sys.companion?.mode === 'close' ? 3.4 : 6;
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, sr * reach);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.1, 'rgba(255,255,255,0.95)'); g.addColorStop(0.2, rgba(col, 0.75)); g.addColorStop(0.45, rgba(col, 0.16)); g.addColorStop(1, rgba(col, 0));
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, sr * reach, 0, TAU); c.fill();
      // Wire shell turning round the star, and four flare rays.
      c.strokeStyle = rgba(col, 0.55); c.lineWidth = s;
      for (let k = 0; k < 3; k++) { c.beginPath(); c.ellipse(cx, cy, sr * 1.5, sr * 1.5 * Math.abs(Math.sin(t * 0.0005 + k * 1.05)), 0, 0, TAU); c.stroke(); }
      c.beginPath(); c.arc(cx, cy, sr * 1.5, 0, TAU); c.stroke();
      const ray = c.createLinearGradient(cx - sr * 9, cy, cx + sr * 9, cy);
      ray.addColorStop(0, rgba(col, 0)); ray.addColorStop(0.5, rgba(col, 0.55)); ray.addColorStop(1, rgba(col, 0));
      c.fillStyle = ray; c.fillRect(cx - sr * 9, cy - s * 0.75, sr * 18, s * 1.5);
      // Its foot on the table.
      if (proj(0, 0, 0)) { c.strokeStyle = rgba(col, 0.5); c.setLineDash([2 * s, 3 * s]); c.beginPath(); c.moveTo(cx, cy); c.lineTo(P[0], P[1]); c.stroke(); c.setLineDash([]); }
    }
    // The second star: beside the first in a close pair, on its own far ring in a wide one.
    const other = sys.companion;
    if (other) {
      const [x, y] = orbitAt(other.orbit, h.days, sys.star.massSun + other.massSun), near = other.mode === 'close', turn = Math.hypot(x, y);
      const [X, Z] = near ? [(x / turn) * 0.14, (-y / turn) * 0.14] : [(x / turn) * 1.1, (-y / turn) * 1.1];
      const col2 = sc.star2Rgb ?? [255, 200, 150];
      if (!near) { c.strokeStyle = rgba(col2, 0.35); c.lineWidth = s; c.setLineDash([3 * s, 7 * s]); c.beginPath(); ring(c, 1.1, Y, 0, TAU, 160); c.stroke(); c.setLineDash([]); }
      if (proj(X, Y, Z)) {
        const [cx, cy, d] = P, sr = px(0.05 * Math.max(0.45, Math.min(2, Math.sqrt(other.radiusKm / 695700))), d);
        const g = c.createRadialGradient(cx, cy, 0, cx, cy, sr * 4);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.9)'); g.addColorStop(0.3, rgba(col2, 0.7)); g.addColorStop(1, rgba(col2, 0));
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, sr * 4, 0, TAU); c.fill();
      }
    }
    // Planets.
    h.hits = [];
    const labels = [];
    for (const p of planets) {
      const [x, y] = orbitAt(p.orbit, h.days, central), [X, Z] = place(x, y);
      if (!proj(X, 0, Z)) continue;
      const fx0 = P[0], fy0 = P[1];
      if (!proj(X, Y, Z)) continue;
      const [sx, sy, d] = P;
      const on = p.id === selected, hov = p.id === h.hover;
      // Drop line to the table and a mark where it lands.
      c.strokeStyle = rgba(on ? AMBER : CYAN, on ? 0.6 : 0.25); c.lineWidth = s; c.setLineDash([2 * s, 3 * s]);
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(fx0, fy0); c.stroke(); c.setLineDash([]);
      c.beginPath(); c.ellipse(fx0, fy0, 5 * s, 5 * s * Math.sin(h.pitch), 0, 0, TAU); c.stroke();
      const giant = p.kind !== 'rocky';
      const wr = (giant ? 0.026 : 0.012) + 0.006 * Math.log10(p.massEarth + 1);
      const pr = Math.max(2.5 * s, px(wr, d) * (mini ? 0.8 : 1));
      const col = sc.colours?.[p.id] ?? CYAN;
      const g = c.createRadialGradient(sx - pr * 0.3, sy - pr * 0.3, 0, sx, sy, pr * 1.9);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, rgba(col, 0.9)); g.addColorStop(0.55, rgba(col, 0.25)); g.addColorStop(1, rgba(col, 0));
      c.fillStyle = g; c.beginPath(); c.arc(sx, sy, pr * 1.9, 0, TAU); c.fill();
      c.strokeStyle = rgba(CYAN, 0.7); c.lineWidth = s; c.beginPath(); c.arc(sx, sy, pr, 0, TAU); c.stroke();
      if (p.rings) { c.strokeStyle = rgba(col, 0.7); c.beginPath(); c.ellipse(sx, sy, pr * 2.3, pr * 0.7, -0.35, 0, TAU); c.stroke(); }
      // Moons as small dots turning round their planet.
      const moons = sys.bodies.filter((m) => m.parent === p.id).length;
      for (let m = 0; m < Math.min(moons, 4); m++) {
        const a = t * 0.0012 * (1 + m * 0.4) + m * 1.7, mr = pr * (1.9 + m * 0.55);
        c.fillStyle = rgba(CYAN, 0.8); c.fillRect(sx + Math.cos(a) * mr - s, sy + Math.sin(a) * mr * 0.45 - s, 2 * s, 2 * s);
      }
      if (on || hov) {
        const spin = t * 0.002, br = pr + 8 * s;
        c.strokeStyle = rgba(AMBER, 0.95); c.lineWidth = 1.5 * s;
        for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(sx, sy, br, spin + (k * TAU) / 4, spin + (k * TAU) / 4 + 0.7); c.stroke(); }
      }
      h.hits.push({ id: p.id, x: sx / h.dpr, y: sy / h.dpr, r: Math.max(14, pr / h.dpr + 8) });
      labels.push({ p, sx, sy, pr, on, hov });
    }
    c.restore();
    sparkle(dt, 0.05, 0.25);
    if (!mini) h.after = () => systemLabels(labels, sys, Y, scale);
  }

  function systemLabels(labels, sys, Y, scale) {
    const s = h.dpr;
    ctx.save();
    ctx.textBaseline = 'middle';
    const mono = (px) => `${Math.round(px * s)}px ui-monospace, Menlo, Consolas, monospace`;
    for (const { p, sx, sy, pr, on, hov } of labels) {
      const lx = sx + pr + 12 * s, ly = sy - pr - 10 * s;
      ctx.strokeStyle = rgba(on ? AMBER : CYAN, on ? 0.9 : 0.45); ctx.lineWidth = s;
      ctx.beginPath(); ctx.moveTo(sx + pr * 0.7, sy - pr * 0.7); ctx.lineTo(lx - 4 * s, ly); ctx.lineTo(lx + (on || hov ? 70 : 18) * s, ly); ctx.stroke();
      ctx.font = mono(12); ctx.textAlign = 'left';
      ctx.fillStyle = on ? rgba(AMBER, 1) : 'rgba(210,252,255,0.9)';
      ctx.fillText(p.id.toUpperCase(), lx, ly - 8 * s);
      if ((on || hov) && lx + 180 * s < h.W) {
        ctx.font = mono(12); ctx.fillStyle = rgba(CYAN, 0.85);
        ctx.fillText(`${p.kind === 'rocky' ? 'ROCKY' : p.kind === 'gas giant' ? 'GAS GIANT' : 'ICE GIANT'}  ${p.orbit.a.toFixed(2)} AU`, lx, ly + 9 * s);
        ctx.fillText(`${p.massEarth < 10 ? p.massEarth.toFixed(2) : Math.round(p.massEarth)} EARTHS  ${Math.round(p.surfaceK - 273.15)} °C`, lx, ly + 22 * s);
      }
    }
    // Zone labels on the near side of the plane.
    ctx.font = mono(12); ctx.textAlign = 'center';
    const near = Math.atan2(ez, ex);
    const tag = (r, text, col) => { if (proj(Math.cos(near) * r, Y, Math.sin(near) * r)) { ctx.fillStyle = col; ctx.fillText(text, P[0], P[1] + 12 * s); } };
    tag(scale((sys.zones.habitableInner + sys.zones.habitableOuter) / 2), 'HABITABLE ZONE', 'rgba(90,255,170,0.85)');
    tag(scale(sys.zones.frostLine), `FROST LINE ${sys.zones.frostLine.toFixed(1)} AU`, rgba(AMBER, 0.85));
    ctx.restore();
  }

  // Frame --------------------------------------------------------------------------------------
  h.draw = (now) => {
    const dt = Math.min(0.1, h.last ? (now - h.last) / 1000 : 0.016);
    h.last = now;
    const t = reduced ? 0 : now - h.t0;
    if (!h.scene) return;
    canvas.sceneReady = true;
    if (!h.dragging && interactive && !reduced) h.yaw += dt * 0.012;
    camera();
    h.after = null;
    ctx.clearRect(0, 0, h.W, h.H);
    lctx.clearRect(0, 0, h.W, h.H);
    table(t);
    if (h.scene.kind === 'planet') planet(t, dt); else if (h.scene.kind === 'system') system(t, dt);
    // Scanlines and a slow bright band over the hologram, then add it on top of the table.
    lctx.save();
    if (!reduced) {
      lctx.globalCompositeOperation = 'destination-out';
      lctx.fillStyle = h.stripes; lctx.fillRect(0, 0, h.W, h.H);
      lctx.globalCompositeOperation = 'source-atop';
      const band = ((t * 0.00012) % 1.4 - 0.2) * h.H;
      const g = lctx.createLinearGradient(0, band - 40 * h.dpr, 0, band + 40 * h.dpr);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(220,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = g; lctx.fillRect(0, band - 40 * h.dpr, h.W, 80 * h.dpr);
    }
    lctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = reduced ? 1 : 0.9 + 0.1 * Math.sin(t * 0.031) * Math.sin(t * 0.0047);
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
    // Labels go on last, unstriped, so the text stays sharp.
    if (!manual && !document.body.classList.contains('clean')) h.after?.();
  };

  // Input ------------------------------------------------------------------------------------
  if (interactive) {
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, yaw: h.yaw, pitch: h.pitch, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) { down.moved = true; h.dragging = true; }
        h.yaw = down.yaw - dx * 0.006;
        h.pitch = Math.max(0.12, Math.min(1.25, down.pitch + dy * 0.004)); h.userPitch = true;
        return;
      }
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const hit = h.hits.find((k) => Math.hypot(k.x - x, k.y - y) < k.r);
      h.hover = hit?.id ?? null;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    });
    canvas.addEventListener('pointerup', (e) => {
      const r = canvas.getBoundingClientRect();
      if (down && !down.moved && h.onPick) {
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const hit = h.hits.find((k) => Math.hypot(k.x - x, k.y - y) < k.r);
        if (hit) h.onPick(hit.id);
      }
      down = null; h.dragging = false;
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); h.zoom = Math.max(0.45, Math.min(2.2, h.zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
  }

  h.set = (scene) => {
    if (!h.userPitch) h.pitch = scene.kind === 'system' ? 0.52 : mini ? 0.32 : 0.3;
    if (scene.kind === 'planet' && scene.map && scene.map !== h.scene?.map) h.points = globePoints(scene.map, mini ? 2 : 1);
    h.scene = scene;
    canvas.sceneReady = false;
  };
  h.destroy = () => { live.delete(h); ro.disconnect(); io.disconnect(); };
  if (!manual) start(h);
  return h;
}

// ---- Data loading ------------------------------------------------------------------------

const maps = new Map();
/** The holo map of a baked planet, fetched once per version. */
export function loadHoloMap(planet, version = '') {
  const key = `${planet}@${version}`;
  if (!maps.has(key)) maps.set(key, fetch(`api/studio/holo?planet=${encodeURIComponent(planet)}&v=${encodeURIComponent(version)}`).then((r) => (r.ok ? r.json() : null)));
  return maps.get(key);
}

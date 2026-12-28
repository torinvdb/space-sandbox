// Flocks of birds and schools of fish. Each member steers by the few nearest to it: keep clear,
// head the way they head, stay with them (Reynolds 1987). Birds also land to feed and take off
// together when something comes close.

const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const NEAREST = 7;

/**
 * count members about centre [x, y, z]. roam: metres they range from it. speed: metres a second.
 * room: metres between neighbours. low(x, z), high(x, z): the heights they keep between.
 * A member with a goal { x, y, z, pace } leaves the others to go there: low lets it below the usual floor, steep sets how
 * sharply it may climb or dive, and sit makes it land.
 * lands: they come down to feed. ground(x, z): the land they come down on, or null where they cannot.
 */
export function createFlock({ seed, count, centre, roam, speed, room, low, high, lands = false, ground = null, climb = 0.35 }) {
  const members = [], flock = { members, centre, mood: 'fly', clock: 6 + 30 * hash(seed, 1), startled: 0 };
  const lead = hash(seed, 2) * Math.PI * 2, way = hash(seed, 3) < 0.5 ? -1 : 1;
  /** Adds member number i, at a place [x, y, z] or somewhere in the flock, and returns it. */
  flock.add = (i, at = null) => {
    const a = lead + (hash(seed + i, 4) - 0.5) * 0.9, r = roam * 0.6 + (hash(seed + i, 5) - 0.5) * room * Math.cbrt(Math.max(8, count)) * 1.6, dir = a + (way * Math.PI) / 2;
    const m = { x: at?.[0] ?? centre[0] + Math.cos(a) * r, y: at?.[1] ?? centre[1] + (hash(seed + i, 6) - 0.5) * room * 3, z: at?.[2] ?? centre[2] + Math.sin(a) * r, vx: Math.cos(dir) * speed, vy: 0, vz: Math.sin(dir) * speed, bank: 0, beat: hash(seed + i, 7), power: 0.6, own: hash(seed + i, 8), sit: false, fold: 0, turn: dir, peck: 0, goal: null };
    members.push(m);
    return m;
  };
  for (let i = 0; i < count; i++) flock.add(i);

  /** threats: [x, y, z, metres it frightens from]. */
  flock.step = (dt, time, threats = []) => {
    flock.clock -= dt; flock.startled = Math.max(0, flock.startled - dt);
    // Members sitting on the ground watch for anything coming near.
    let scared = false;
    for (const t of threats) for (const m of members) if (Math.hypot(m.x - t[0], m.y - t[1], m.z - t[2]) < t[3] * (0.8 + 0.4 * m.own)) scared = true;
    if (scared && (flock.mood !== 'fly' || !lands)) { flock.mood = 'fly'; flock.startled = 5; flock.clock = 25 + 25 * hash(seed, Math.floor(time)); }
    if (lands && flock.clock <= 0) {
      if (flock.mood === 'fly') {
        const a = hash(seed, Math.floor(time)) * 6.28, d = roam * hash(seed, Math.floor(time) + 1), x = centre[0] + Math.cos(a) * d, z = centre[2] + Math.sin(a) * d;
        if (ground(x, z) !== null && !threats.some((t) => Math.hypot(x - t[0], z - t[2]) < t[3] * 2.5)) { flock.mood = 'land'; flock.spot = [x, z]; flock.clock = 40 + 60 * hash(seed, Math.floor(time) + 2); } else flock.clock = 3;
      } else { flock.mood = 'fly'; flock.clock = 20 + 40 * hash(seed, Math.floor(time) + 3); }
    }
    // The point they follow wanders round the centre.
    const w = (way * time * speed * 0.55) / roam + lead, gx = centre[0] + Math.cos(w) * roam * (0.75 + 0.25 * Math.sin(time * 0.11 + seed)), gz = centre[2] + Math.sin(w * 1.07) * roam * 0.8, gy = centre[1] + Math.sin(time * 0.17 + seed) * room * 3;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.sit) {
        if (m.goal ? !m.goal.sit : flock.mood === 'fly' && (flock.startled > 0 || hash(i + seed, Math.floor(time * 4)) < 0.2)) {
          m.sit = false; const a = threats.length && flock.startled > 0 ? Math.atan2(m.z - threats[0][2], m.x - threats[0][0]) + (m.own - 0.5) : m.turn;
          m.vx = Math.cos(a) * speed * 0.35; m.vz = Math.sin(a) * speed * 0.35; m.vy = speed * 0.4;
        } else {
          // Hop and peck.
          const beat = time * 0.8 + m.own * 9, k = Math.floor(beat), at = beat - k, act = hash(i + seed, k);
          m.peck = act < 0.55 ? Math.sin(Math.PI * Math.min(1, at * 2.2)) ** 2 : 0;
          if (act > 0.85 && at < 0.3) { m.turn += dt * 6 * (hash(k, i) - 0.5); const nx = m.x + Math.cos(m.turn) * dt * room, nz = m.z + Math.sin(m.turn) * dt * room; if (ground(nx, nz) !== null) { m.x = nx; m.z = nz; } }
          if (m.goal) m.turn = m.goal.face ?? m.turn;
          m.y = ground(m.x, m.z) ?? m.y; m.vx = m.vy = m.vz = 0; m.bank = 0; m.power = 0; m.fold += (1 - m.fold) * Math.min(1, dt * 5);
          continue;
        }
      }
      m.peck = 0; m.fold += (0 - m.fold) * Math.min(1, dt * 9);
      // The nearest few, kept in order of distance.
      const near = [];
      for (const o of members) {
        if (o === m || o.sit) continue;
        const d = (o.x - m.x) ** 2 + (o.y - m.y) ** 2 + (o.z - m.z) ** 2;
        if (near.length < NEAREST || d < near[near.length - 1][0]) { let j = near.length; while (j > 0 && near[j - 1][0] > d) j--; near.splice(j, 0, [d, o]); if (near.length > NEAREST) near.pop(); }
      }
      let ax = 0, ay = 0, az = 0;
      if (near.length) {
        let cx = 0, cy = 0, cz = 0, hx = 0, hy = 0, hz = 0;
        for (const [d2, o] of near) { const d = Math.sqrt(d2) || 1e-3, push = Math.max(0, 1 - d / (room * 1.3)) * 2.6; ax += ((m.x - o.x) / d) * push; ay += ((m.y - o.y) / d) * push; az += ((m.z - o.z) / d) * push; cx += o.x; cy += o.y; cz += o.z; hx += o.vx; hy += o.vy; hz += o.vz; }
        const n = near.length, far = Math.hypot(cx / n - m.x, cy / n - m.y, cz / n - m.z) || 1, pull = Math.min(1.1, far / (room * 4));
        ax += ((cx / n - m.x) / far) * pull + ((hx / n - m.vx) / speed) * 1.5; ay += ((cy / n - m.y) / far) * pull + ((hy / n - m.vy) / speed) * 1.5; az += ((cz / n - m.z) / far) * pull + ((hz / n - m.vz) / speed) * 1.5;
      }
      let tx = gx, ty = gy, tz = gz, pace = speed * (0.9 + 0.2 * m.own);
      const aim = m.goal, land = !aim && flock.mood === 'land';
      if (aim) {
        tx = aim.x; ty = aim.y; tz = aim.z; pace = aim.pace; ax *= 0.12; ay *= 0.12; az *= 0.12;
        if (aim.sit && Math.hypot(tx - m.x, tz - m.z) < 1.2 && m.y - (ground(tx, tz) ?? ty) < 1) { m.sit = true; m.y = ground(m.x, m.z) ?? m.y; continue; }
      }
      if (land) {
        const r = room * 1.1 * Math.sqrt(i + 1), a = i * 2.4 + seed; tx = flock.spot[0] + Math.cos(a) * r; tz = flock.spot[1] + Math.sin(a) * r;
        const floor = ground(tx, tz) ?? ground(flock.spot[0], flock.spot[1]) ?? low(tx, tz), d = Math.hypot(tx - m.x, tz - m.z);
        ty = floor + Math.min(d * 0.3, 40); pace = speed * clamp(d / 14, 0.25, 1);
        // Close to the ground each one minds its own landing.
        const mind = clamp(d / 25, 0.1, 1); ax *= mind; ay *= mind; az *= mind;
        if (d < 0.9 && m.y - floor < 0.8) { m.sit = true; m.turn = Math.atan2(m.vz, m.vx); m.y = floor; continue; }
      }
      const gap = Math.hypot(tx - m.x, ty - m.y, tz - m.z) || 1, want = Math.min(1, gap / (roam * 0.3)) * 0.9;
      if (land || aim) {
        // Cancel what carries it past the spot, so it comes in straight instead of circling.
        ax += (((tx - m.x) / gap) * pace - m.vx) / speed * 3; ay += (((ty - m.y) / gap) * pace - m.vy) / speed * 3; az += (((tz - m.z) / gap) * pace - m.vz) / speed * 3;
      } else { ax += ((tx - m.x) / gap) * want; ay += ((ty - m.y) / gap) * want; az += ((tz - m.z) / gap) * want; }
      for (const t of threats) { const d = Math.hypot(m.x - t[0], m.y - t[1], m.z - t[2]) || 1, f = Math.max(0, 1.6 - d / t[3]) * 3.4; ax += ((m.x - t[0]) / d) * f; ay += ((m.y - t[1]) / d) * f * 0.6 + f * 0.1; az += ((m.z - t[2]) / d) * f; if (f > 0) pace = speed * 1.7; }
      const floor = low(m.x, m.z), roof = high(m.x, m.z);
      if (!land && !aim?.low && m.y < floor) ay += Math.min(4, (floor - m.y) / room + 0.6);
      if (m.y > roof && !aim?.steep) ay -= Math.min(4, (m.y - roof) / room + 0.6);
      // Turning takes the same time whatever the size: about a second to come round.
      const v = Math.hypot(m.vx, m.vy, m.vz) || 1, force = Math.max(speed, aim ? pace : 0) * (aim ? 2.2 : 1.5), l = Math.max(1, Math.hypot(ax, ay, az) / 2.4);
      const before = Math.atan2(m.vz, m.vx);
      m.vx += (ax / l) * force * dt; m.vy += (ay / l) * force * dt; m.vz += (az / l) * force * dt;
      const now = Math.hypot(m.vx, m.vy, m.vz) || 1, held = now + (pace - now) * Math.min(1, dt * 2);
      m.vx *= held / now; m.vy *= held / now; m.vz *= held / now;
      m.vy = clamp(m.vy, -held * Math.max(climb * 1.4, aim?.steep ?? (aim ? 0.6 : 0)), held * (flock.startled > 0 ? 0.75 : Math.max(climb, aim?.steep ?? (aim ? 0.5 : 0))));
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      let turned = Math.atan2(m.vz, m.vx) - before; turned -= Math.PI * 2 * Math.round(turned / (Math.PI * 2));
      m.turn = Math.atan2(m.vz, m.vx);
      m.bank += (clamp(Math.atan((dt ? turned / dt : 0) * v / 9.81), -1.1, 1.1) - m.bank) * Math.min(1, dt * 4);
      // Climbing and speeding up take work. Level or sinking, they glide between bursts.
      const work = clamp(0.35 + m.vy / (speed * climb) * 0.7 + (flock.startled > 0 ? 0.6 : 0) + (pace > v ? 0.3 : 0), 0, 1), rests = Math.sin(time * (0.5 + 0.3 * m.own) + m.own * 40) > 0.25 ? 0 : 1;
      m.power += (Math.max(rests * 0.7, work > 0.6 ? work : 0) - m.power) * Math.min(1, dt * 4);
    }
  };
  return flock;
}

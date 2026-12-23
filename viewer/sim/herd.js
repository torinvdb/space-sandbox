// What the animals near the eye do from second to second. Grazers feed, look up, lie down to
// chew, walk to water and keep together. Hunters stalk or run them down, by the kind of body
// they have. Where animals live and how many there are comes from the slow simulation in
// ecosystem.js; this walks them there in between, and tells it what was killed.
//
// Speeds, turns and stamina follow Wilson and others (2018), watching for hunters follows
// Pulliam (1973), leaping high to show fitness follows FitzGibbon and Fanshawe (1988), and
// young that lie hidden follow Lent (1974). See REFERENCES.md.
import { gaitAt, plantAll, skeleton, stepFeet } from './gait.js';

const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (d) => d - Math.PI * 2 * Math.round(d / (Math.PI * 2));
const LIGHT = 0, HEAVY = 1, HUNTER = 2, WALK = [1.05, 0.95, 1.15];
/** Metres at which a grazer notices a hunter or a visitor, and at which it runs. */
export const NOTICE = 55, FLEE = [24, 17, 0];
/** Speeding up, slowing down and turning, in m/s2. Hunters are stronger in all three (Wilson and others 2018). */
export const PUSH = { prey: { up: 5.5, down: 6, turn: 10.5 }, hunter: { up: 8.2, down: 10.2, turn: 12 } };
/** How each kind of hunter works: metres at which it breaks cover, seconds it can sprint, and seconds to get its wind back. */
export const STYLES = { ambush: { burst: 19, lasts: 14, rests: 90 }, course: { burst: 34, lasts: 55, rests: 110 } };
/** Share of its feeding time a grazer spends looking up, in a group of n. It falls as others share the watch (Pulliam 1973). */
export const vigilance = (n) => clamp(0.5 / Math.sqrt(Math.max(1, n)), 0.07, 0.5);
/** Seconds a carcass lies before the last of it is gone. */
const CARCASS = 600;

/**
 * ground(x, z) and dry(x, z) describe the land, limit is half its width in metres, and plans are the bodies of the
 * three kinds. obstacles(x, z) lists [x, z, radius] of the trunks and rocks round a place. onKill(id, pack) is told of each kill.
 */
export function createHerd({ ground, dry, limit, plans, obstacles = () => [], onKill = () => {} }) {
  const bodies = plans.map(skeleton), animals = new Map(), carcasses = [], gone = new Set(), trips = new Map();
  const style = STYLES[plans[HUNTER].style] ?? STYLES.course, ambush = style === STYLES.ambush, top = plans.map((p, k) => p.top ?? [15, 10, 17][k]);
  let cells = new Map();
  const cellOf = (x, z) => Math.floor(x / 12) * 4096 + Math.floor(z / 12);
  const around = (a, visit) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of cells.get(cellOf(a.x + i * 12, a.z + j * 12)) ?? []) if (b !== a) visit(b); };

  /** Takes in the simulation's list: {id, kind, x, z, coat, size, pack, grown, store}. */
  const sync = (list) => {
    const alive = new Set();
    for (const { id, kind, x, z, coat, size, pack = 0, grown = 1, store = 0.5 } of list) {
      alive.add(id);
      if (gone.has(id)) continue;
      let a = animals.get(id);
      if (!a) {
        a = { id, kind, x, z, y: ground(x, z), turn: hash(id, 3) * Math.PI * 2, walk: hash(id, 5), speed: 0, down: 0, lie: 0, sit: 0, crouch: 0, look: 0, up: 0, lean: 0, bank: 0, flag: 0, gape: 0, pronk: 0, chew: 0, wag: 0, ears: 0, flick: [0, 0], blink: 0, breath: hash(id, 6) * 6, pant: 0, feet: null, mood: 'roam', wind: 1, others: 0 };
        animals.set(id, a);
      }
      a.kind = kind; a.toX = x; a.toZ = z; a.coat = coat; a.size = size; a.pack = pack; a.young = clamp((0.75 - grown) * 2.5, 0, 1); a.store = store;
    }
    for (const id of animals.keys()) if (!alive.has(id)) animals.delete(id);
    for (const id of gone) if (!alive.has(id)) gone.delete(id);
  };

  /** What an animal does when nothing presses it. Each stretch of time has its own draw, so a still picture always shows the same. */
  const idle = (a, time, hot) => {
    const long = Math.floor(time / 80 + hash(a.id, 11)), short = Math.floor(time / 8 + hash(a.id, 2) * 5);
    // A herd lies down to chew the cud at much the same time, most of it by day in the heat.
    const herd = hash(a.pack + 7, long) < 0.18 + 0.3 * hot;
    if (hash(a.id + 101, long) < (a.kind === HUNTER ? 0.55 + 0.35 * hot : herd ? 0.7 : 0.1 + 0.3 * hot)) return a.kind === HUNTER && hash(a.id + 55, long) < 0.3 ? 'sit' : 'rest';
    const r = hash(a.id + 31, short);
    if (a.kind === HUNTER) return r < 0.5 ? 'look' : 'stand';
    const watch = vigilance(a.others + 1);
    return r < watch ? 'look' : r < watch + 0.12 ? 'stand' : 'graze';
  };

  /** Where a herd goes to drink: the edge of the nearest water within a few hundred metres, or null. */
  const waterNear = (x, z) => {
    for (let r = 12; r < 260; r += 12) for (let k = 0; k < 16; k++) {
      const c = Math.cos((k * Math.PI) / 8), n = Math.sin((k * Math.PI) / 8);
      if (Math.abs(x + c * r) > limit || Math.abs(z + n * r) > limit || dry(x + c * r, z + n * r)) continue;
      let lo = r - 12, hi = r;
      for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (dry(x + c * m, z + n * m)) lo = m; else hi = m; }
      return [x + c * (lo - 0.4), z + n * (lo - 0.4), Math.atan2(n, c)];
    }
    return null;
  };
  /** A herd drinks together, every few minutes of the view's time. Returns where this animal should be, or null. */
  const thirst = (a, time) => {
    const span = 300, turn = Math.floor(time / span + hash(a.pack, 41)), at = (time / span + hash(a.pack, 41)) % 1, key = a.pack || a.id;
    if (hash(key + 3, turn) > 0.45 || at > 0.5) return null;
    let trip = trips.get(key);
    if (!trip || trip.turn !== turn) trips.set(key, trip = { turn, spot: waterNear(a.x, a.z) });
    if (!trip.spot) return null;
    // They spread along the bank.
    const [x, z, way] = trip.spot, side = (hash(a.id, 43) - 0.5) * Math.min(24, 4 + a.others * 2), sx = x - Math.sin(way) * side, sz = z + Math.cos(way) * side;
    if (a.drink?.turn !== turn) a.drink = { turn, spot: dry(sx, sz) ? waterNear(sx, sz) ?? trip.spot : trip.spot };
    return a.drink.spot;
  };

  /** Whether a body at height y can go to a place far metres off: dry, and no steeper than an animal climbs. */
  const footing = (x, z, y, far, steep = 1) => dry(x, z) && Math.abs(ground(x, z) - y) < 0.35 + steep * far;
  /** Turns a wanted heading away from trunks, rocks, cliffs and water in the way. */
  const steer = (a, face, bank) => {
    const see = 1.6 * a.size + a.speed * 0.75, c = Math.cos(face), n = Math.sin(face), body = 0.34 * a.size; let near = see, turn = 0;
    for (const [x, z, r] of obstacles(a.x, a.z)) {
      const dx = x - a.x, dz = z - a.z, ahead = dx * c + dz * n, side = dz * c - dx * n, clear = r + body + 0.15;
      if (ahead < -r || ahead - r > near || Math.abs(side) > clear) continue;
      near = Math.max(0, ahead - r); turn = (side > 0 || (side === 0 && a.id % 2) ? -1 : 1) * Math.atan2(clear - Math.abs(side) + 0.05, Math.max(0.35, ahead));
    }
    let way = face + clamp(turn, -1.4, 1.4);
    if (!bank && dry(a.x, a.z)) for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4]) {
      const t = way + off * (a.id % 2 ? 1 : -1);
      if (footing(a.x + Math.cos(t) * see, a.z + Math.sin(t) * see, a.y, see) && footing(a.x + Math.cos(t) * see * 0.45, a.z + Math.sin(t) * see * 0.45, a.y, see * 0.45)) { way = t; break; }
    }
    return way;
  };
  /** Moves a body that has run into a trunk or rock out to its edge. */
  const apart = (a) => { for (const [x, z, r] of obstacles(a.x, a.z)) { const dx = a.x - x, dz = a.z - z, d = Math.hypot(dx, dz) || 0.01, room = r + 0.26 * a.size; if (d < room && dry(x + (dx / d) * room, z + (dz / d) * room)) { a.x = x + (dx / d) * room; a.z = z + (dz / d) * room; } } };

  const kill = (a, prey) => {
    animals.delete(prey.id); gone.add(prey.id);
    Object.assign(prey, { mood: 'dead', doing: 'dead', dead: 0, lie: 0, sit: 0, pronk: 0, flag: 0, bank: 0, age: 0, meat: 1 });
    carcasses.push(prey);
    for (const h of animals.values()) if (h.kind === HUNTER && (h === a || (h.pack === a.pack && a.pack && Math.hypot(h.x - a.x, h.z - a.z) < 200))) { h.mood = 'feed'; h.food = prey; h.prey = 0; h.store = 1; }
    onKill(prey.id, a.pack);
  };

  /** One hunter. A pack shares its quarry. Returns the animal it is after, or null. */
  const hunt = (a, dt, time, hot) => {
    if (a.mood !== 'chase') a.wind = Math.min(1, a.wind + dt / style.rests);
    if (a.mood === 'feed') { if (!a.food || a.food.meat <= 0 || a.food.age > CARCASS) { a.mood = 'roam'; a.food = null; a.next = 120; } return null; }
    const prey = a.prey ? animals.get(a.prey) : null, gap = prey ? Math.hypot(prey.x - a.x, prey.z - a.z) : Infinity;
    if (a.mood === 'chase') {
      a.wind -= dt / style.lasts;
      if (prey && gap < 0.75 * (a.size + prey.size)) {
        // Close enough to bring it down. Large and fit animals mostly shake off a lone hunter.
        a.grip = (a.grip ?? 0) - dt;
        if (a.grip <= 0) {
          a.grip = 0.8;
          const helpers = 1 + around2(prey, 6), hold = prey.kind === HEAVY ? 0.12 * helpers : 0.45 + 0.1 * helpers;
          if (hash(a.id, Math.floor(time * 10)) < hold + 0.3 * prey.young) { kill(a, prey); return null; }
          a.speed *= 0.35;
        }
      }
      if (!prey || a.wind <= 0.05 || gap > 110) { a.mood = 'pant'; a.rest = 14; a.prey = 0; }
      return prey;
    }
    if (a.mood === 'pant') { a.rest -= dt; if (a.rest <= 0) a.mood = 'roam'; return null; }
    if (a.mood === 'stalk') {
      if (!prey || gap > 170) { a.mood = 'roam'; a.prey = 0; return null; }
      if (gap < style.burst || prey.mood === 'flee') a.mood = gap < style.burst * 2.2 ? 'chase' : 'roam';
      return prey;
    }
    // One of a pack that has begun brings in the rest.
    if (a.pack) for (const h of animals.values()) if (h.pack === a.pack && h !== a && h.kind === HUNTER && h.prey && a.wind > 0.5 && Math.hypot(h.x - a.x, h.z - a.z) < 160) { a.prey = h.prey; a.mood = 'stalk'; return null; }
    a.next = (a.next ?? 4 + 30 * hash(a.id, 77)) - dt * (1 - 0.6 * hot);
    if (a.next > 0 || a.wind < 0.9 || a.young > 0.2 || a.store > 0.93) return null;
    a.next = 35;
    let best = 150;
    for (const b of animals.values()) if (b.kind !== HUNTER) { const d = Math.hypot(b.x - a.x, b.z - a.z) * (b.kind === HEAVY ? (a.pack && !ambush ? 1.25 : 1.7) : 1) * (1 - 0.35 * b.young) * (0.75 + 0.05 * Math.min(8, b.others)); if (d < best) { best = d; a.prey = b.id; } }
    if (a.prey) a.mood = 'stalk';
    return null;
  };
  const around2 = (a, far) => { let n = 0; around(a, (b) => { if (b.kind === HUNTER && b.mood === 'chase' && Math.hypot(b.x - a.x, b.z - a.z) < far) n++; }); return n; };

  /**
   * Moves everything on by dt seconds. visitor: {x, z} or null when nobody is on foot.
   * danger(x, z) returns [x, z, metres] of the nearest flames, or null. hot is the share of
   * animals lying up in the heat of the day or the dark. frozen lays them out for a still picture.
   */
  const step = (dt, time, { visitor = null, danger = null, hot = 0, frozen = false } = {}) => {
    cells = new Map();
    const hunters = [];
    for (const a of animals.values()) { const c = cellOf(a.x, a.z); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(a); if (a.kind === HUNTER && (a.mood === 'stalk' || a.mood === 'chase')) hunters.push(a); }
    for (const a of animals.values()) {
      if (!animals.has(a.id)) continue;
      const hunter = a.kind === HUNTER, fast = top[a.kind] * (1 - 0.35 * a.young) * (0.94 + 0.12 * hash(a.id, 17)), walk = WALK[a.kind] * Math.sqrt(a.size);
      const beat = Math.floor(time / 23 + hash(a.id, 1) * 9), roam = 5 + 14 * hash(a.id, 9);
      const tx = clamp(a.toX + (hash(a.id, beat) - 0.5) * roam, -limit, limit), tz = clamp(a.toZ + (hash(a.id + 7, beat) - 0.5) * roam, -limit, limit);
      if (frozen || a.fresh === undefined) { a.x = tx; a.z = tz; a.fresh = false; apart(a); a.y = ground(a.x, a.z); }
      if (Math.hypot(tx - a.x, tz - a.z) > 320) { a.x = tx; a.z = tz; a.y = ground(tx, tz); a.feet = null; }
      let others = 0, mx = 0, mz = 0, scare2 = null;
      around(a, (b) => { if (b.kind !== a.kind) return; others++; mx += b.x; mz += b.z; if (b.mood === 'flee' && b.fled > 0.25 + 0.5 * hash(a.id, 61) && b.from) scare2 = b.from; });
      a.others = others;
      let want = 0, face = null, prey = null, drinks = null, turnTo = null;
      // The nearest thing to be afraid of. One that creeps is hard to see, more so with the head in the grass.
      let fx = 0, fz = 0, fear = Infinity, foe = null;
      const scare = (x, z, d, who = null) => { if (d < fear) { fear = d; fx = x; fz = z; foe = who; } };
      if (visitor) scare(visitor.x, visitor.z, Math.hypot(a.x - visitor.x, a.z - visitor.z) * (hunter ? 0.8 : 1));
      if (!hunter) for (const h of hunters) scare(h.x, h.z, Math.hypot(a.x - h.x, a.z - h.z) * (h.mood === 'chase' ? 0.5 : (1.15 + 0.35 * h.crouch + 0.25 * a.down) * (h.speed < 0.1 ? 1.8 : 1)), h);
      const flames = !frozen && danger?.(a.x, a.z);
      if (flames && flames[2] < 70) scare(flames[0], flames[1], flames[2] * 0.35);
      const runs = hunter ? 16 : FLEE[a.kind];
      const hides = a.kind === LIGHT && a.young > 0.6 && fear > 3.5 && foe;
      // Large grazers in a group stand shoulder to shoulder and face a hunter. Fire and people they run from.
      const holds = a.kind === HEAVY && foe && others >= 3 && a.mood !== 'flee';
      if (!frozen && !hides && !holds && (fear < runs || scare2 || (a.mood === 'flee' && fear < runs * 2.6) || (a.mood === 'flee' && a.fled < 4))) {
        if (a.mood !== 'flee') { a.fled = 0; a.shows = a.kind === LIGHT && foe && fear > 9 && hash(a.id, Math.floor(time / 30)) < 0.4; }
        a.mood = 'flee'; a.fled += dt; a.wind = Math.max(0, a.wind - dt / 45);
        if (fear < runs * 3) a.from = [fx, fz]; else if (scare2) a.from = scare2;
      } else if (hunter && !frozen) { if (a.mood === 'flee') a.mood = 'roam'; prey = hunt(a, dt, time, hot); }
      else a.mood = hides && fear < NOTICE ? 'hide' : holds && fear < NOTICE * 0.8 && !frozen ? 'stand' : 'roam';
      if (!hunter && a.mood !== 'flee') a.wind = Math.min(1, a.wind + dt / 60);
      a.pronk += ((a.mood === 'flee' && a.shows && a.fled < 3.5 && fear > 5 ? 1 : 0) - a.pronk) * Math.min(1, dt * 6);
      let doing = null;
      if (a.mood === 'flee') {
        const [ox, oz] = a.from ?? [fx, fz], close = foe?.mood === 'chase' ? Math.hypot(foe.x - a.x, foe.z - a.z) : 99;
        want = fast * (0.72 + 0.28 * clamp(1.6 - fear / runs, 0, 1)) * Math.sqrt(Math.min(1, a.size)) * (1 - 0.55 * a.pronk) * (0.7 + 0.3 * Math.min(1, a.wind * 1.6)); face = Math.atan2(a.z - oz, a.x - ox);
        // A runner keeps in hand the speed it needs to turn, and jinks late, when the hunter is on its heels.
        if (close < 7) { if (!(a.jinked > time)) { a.jinked = time + 0.7 + 0.8 * hash(a.id, Math.floor(time * 3)); a.jink = (hash(a.id + 1, Math.floor(time * 3)) < 0.5 ? -1 : 1) * (0.8 + 0.6 * hash(a.id + 2, Math.floor(time * 3))); } face += a.jink; want *= 0.86; }
        else face += 0.35 * Math.sin(time * 1.3 + a.id * 2.1) * hash(a.id, Math.floor(time / 2));
      } else if (a.mood === 'stand') {
        // Close up on the middle of the herd, then turn to the hunter. One near enough gets charged.
        const cx = mx / others, cz = mz / others, d = Math.hypot(cx - a.x, cz - a.z), hunts = Math.hypot(fx - a.x, fz - a.z);
        turnTo = Math.atan2(fz - a.z, fx - a.x); doing = 'alert';
        if (hunts < 7 && a.young < 0.3 && hash(a.id, Math.floor(time / 4)) < 0.6) { want = fast * 0.6; face = turnTo; doing = 'go'; if (hunts < 3 && foe) { foe.mood = 'pant'; foe.rest = 8; foe.prey = 0; } }
        else if (d > 4 + 0.5 * others) { want = walk * 2.4; face = Math.atan2(cz - a.z, cx - a.x); }
      } else if (a.mood === 'hide') doing = 'hide';
      else if (prey) {
        const gap = Math.hypot(prey.x - a.x, prey.z - a.z), way = Math.atan2(prey.z - a.z, prey.x - a.x);
        if (a.mood === 'chase') {
          // Runs to cut it off, not at where it is. The pack comes in from both sides.
          const lead = clamp(gap / Math.max(6, fast), 0, 1.6), out = ambush ? 0 : (hash(a.id, 71) - 0.5) * Math.min(12, gap * 0.8);
          face = Math.atan2(prey.z + Math.sin(prey.turn) * prey.speed * lead + Math.cos(way) * out - a.z, prey.x + Math.cos(prey.turn) * prey.speed * lead - Math.sin(way) * out - a.x); want = fast * (ambush || gap < 14 ? 1 : 0.88);
          // It brakes to follow a turn, and closes the last metres no faster than it can still swing round.
          want *= clamp(1.25 - Math.abs(wrap(face - a.turn)), 0.35, 1); if (gap < 5) want = Math.min(want, prey.speed + 3.5);
        } else {
          // It creeps while they feed, and freezes when one looks up.
          let seen = prey.up > 0.45; around(prey, (b) => { if (b.kind === prey.kind && b.up > 0.8) seen = true; });
          // It will not wait for ever.
          a.held = seen ? (a.held ?? 0) + dt : Math.max(0, (a.held ?? 0) - dt * 2); if (a.held > 6) seen = false; if (a.held > 12) a.held = 0;
          const flank = ambush ? 0.25 : 1.1, side = (hash(a.id, 73) - 0.5) * 2 * flank * clamp((gap - 15) / 50, 0, 1);
          face = way + side; want = gap > 70 ? walk * (ambush ? 1.2 : 2.2) : seen && gap < 60 ? 0 : ambush ? 0.65 : 1.1; if (!want) doing = 'freeze';
        }
      } else if (a.mood === 'feed') {
        const f = a.food, turn = hash(a.id, 91) * Math.PI * 2, x = f.x + Math.cos(turn) * 0.95 * f.size, z = f.z + Math.sin(turn) * 0.95 * f.size, d = Math.hypot(x - a.x, z - a.z);
        if (d > 0.6) { want = d > 12 ? walk * 2.5 : walk; face = Math.atan2(z - a.z, x - a.x); } else { doing = 'feed'; turnTo = Math.atan2(f.z - a.z, f.x - a.x); f.meat -= (dt / 150) * a.size / f.size; f.eaters = 3; }
      } else if (a.mood !== 'pant') {
        drinks = !frozen && time > 5 ? thirst(a, time) : null;
        const gx = drinks ? drinks[0] : tx, gz = drinks ? drinks[1] : tz, d = Math.hypot(gx - a.x, gz - a.z);
        if (drinks && d < 0.9) { doing = 'drink'; turnTo = drinks[2]; }
        else if (d > 1.2 && !frozen) { want = d < 14 || drinks ? walk : Math.min(fast * 0.45, walk + (d - 14) * 0.12); face = Math.atan2(gz - a.z, gx - a.x); }
      }
      doing ??= want > 0.05 ? 'go' : a.mood === 'pant' ? 'pant' : idle(a, time, hot);
      if (a.mood === 'roam' && !hunter && fear < NOTICE * (a.down > 0.5 ? 0.75 : 1) && doing !== 'go') doing = 'alert';
      // Feeding, an animal takes a step now and then.
      if (doing === 'graze' && !frozen && hash(a.id + 5, Math.floor(time / 3.7 + hash(a.id, 8) * 3)) < 0.3) want = 0.32;
      // Room for each other, and a pull to run the way the others run.
      if (!frozen && doing !== 'hide') {
        let px = 0, pz = 0, vx = 0, vz = 0;
        around(a, (b) => { const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz) || 0.01, room = (a.size + b.size) * (b.id === a.prey || a.id === b.prey ? 0 : a.mood === 'feed' && b.mood === 'feed' ? 0.6 : 1.05); if (d < room) { px += (dx / d) * (1 - d / room); pz += (dz / d) * (1 - d / room); } if (b.mood === 'flee' && b.kind === a.kind) { vx += Math.cos(b.turn); vz += Math.sin(b.turn); } });
        if (a.mood === 'flee' && vx * vx + vz * vz > 0.01) face += 0.35 * wrap(Math.atan2(vz, vx) - face);
        const push = Math.hypot(px, pz);
        if (push > 0.15) { const away = Math.atan2(pz, px); if (want > 0.3) face = (face ?? a.turn) + clamp(wrap(away - (face ?? a.turn)), -0.6, 0.6) * Math.min(1, push); else if (doing !== 'rest' && doing !== 'sit' && doing !== 'freeze') { want = Math.max(want, 0.5); face = away; } }
      }
      if (face !== null && want > 0 && !frozen) face = steer(a, face, drinks && Math.hypot(drinks[0] - a.x, drinks[1] - a.z) < 6);
      const P = hunter ? PUSH.hunter : PUSH.prey, hurry = a.mood === 'flee' || a.mood === 'chase' ? 1 : 0.4;
      // Push falls away as speed nears the most the legs can do.
      a.speed += clamp((want - a.speed) * 4 * dt, -P.down * hurry * dt, P.up * hurry * dt);
      if (a.speed < 0.02 && want === 0) a.speed = 0;
      const before = a.turn, heading = face ?? turnTo;
      if (heading !== null && a.lie < 0.2 && a.sit < 0.3) {
        // At speed the grip of the feet sets how tight it can turn; standing, it steps round on the spot.
        const most = dt * (a.speed > 2 ? Math.min(2.6, P.turn / a.speed) : 0.9 + 0.8 * clamp(a.speed, 0, 2));
        a.turn += clamp(wrap(heading - a.turn) * Math.min(1, dt * (hurry === 1 ? 7 : 3.5)), -most, most);
      }
      if (a.speed > 0 && a.lie < 0.35 && a.sit < 0.35) {
        const nx = a.x + Math.cos(a.turn) * a.speed * dt, nz = a.z + Math.sin(a.turn) * a.speed * dt, open = Math.abs(nx) < limit + 2 && Math.abs(nz) < limit + 2;
        if ((open && dry(nx, nz) && Math.abs(ground(nx, nz) - a.y) < 0.12 + 2.5 * a.speed * dt) || !dry(a.x, a.z)) { a.x = nx; a.z = nz; } else { a.turn += dt * 2.2; a.speed *= 1 - Math.min(1, dt * 3); }
        apart(a);
      }
      a.y = ground(a.x, a.z);
      const gait = (a.gait = gaitAt(a.speed, a.size, { rotary: a.kind !== HEAVY, pronk: a.pronk, pairs: Math.max(1, bodies[a.kind].pairs) }));
      a.walk = (a.walk + (a.speed * dt) / gait.stride) % 1;
      // The pose follows what it is doing, each part at its own pace.
      const reach = (key, to, rate) => { a[key] += (to - a[key]) * (frozen ? 1 : Math.min(1, dt * rate)); }, on = (key, to, seconds) => { a[key] = frozen ? to : a[key] + clamp(to - a[key], -dt / seconds, dt / seconds); };
      const lying = doing === 'rest' || doing === 'hide', turning = dt > 0 && !frozen ? wrap(a.turn - before) / dt : 0;
      on('lie', lying && a.speed < 0.3 ? 1 : 0, a.mood === 'flee' ? 0.7 : lying ? 2.6 : 1.9); on('sit', doing === 'sit' && a.speed < 0.3 ? 1 : 0, 1.3);
      reach('down', doing === 'drink' || doing === 'feed' ? 1 : doing === 'graze' && a.speed < 0.6 ? 1 : doing === 'pant' ? 0.12 : 0, 1.8);
      reach('crouch', a.mood === 'stalk' ? (ambush ? 1 : 0.45) : 0, 1.6);
      reach('up', doing === 'alert' ? 1 : doing === 'look' ? 0.55 : doing === 'hide' ? -1 : 0, 3);
      reach('pant', doing === 'pant' ? 0.6 + 0.4 * Math.sin(time * 14) : 0, 12);
      reach('gape', doing === 'feed' ? 0.35 + 0.35 * Math.sin(time * 5 + a.id) : 0, 9);
      reach('lean', clamp(turning / 2.2, -0.5, 0.5), 5);
      // It leans into a turn as far as the turn pulls it out.
      reach('bank', clamp(-Math.atan((a.speed * turning) / 9.81) * 0.55, -0.45, 0.45), 7);
      reach('flag', a.mood === 'flee' && a.kind === LIGHT ? 1 : a.mood === 'flee' ? 0.35 : 0, 6);
      const seen = prey ?? (doing === 'alert' ? { x: fx, z: fz } : null);
      const glance = seen ? wrap(Math.atan2(seen.z - a.z, seen.x - a.x) - a.turn) : doing === 'look' || doing === 'rest' || doing === 'sit' ? 1.7 * (hash(a.id + 13, Math.floor(time / 2.9 + hash(a.id, 4))) - 0.5) : 0.25 * Math.sin(time * 0.6 + a.id) * a.down;
      reach('look', clamp(glance, -1.35, 1.35) * (a.speed > 4 ? 0.2 : 1), 3.2);
      reach('ears', a.mood === 'flee' ? 1 : doing === 'alert' || prey ? -0.7 : 0, 5);
      a.chew = hunter ? 0 : doing !== 'drink' && (a.down > 0.6 || (a.lie > 0.6 && hash(a.id, 21) < 0.7)) ? (time * 1.25 + hash(a.id, 12)) % 1 : 0;
      a.breath += dt * (1.4 + a.speed * 0.5 + (doing === 'pant' ? 6 : 0));
      const asleep = doing === 'rest' && hash(a.id, Math.floor(time / 40)) < (hunter ? 0.6 : 0.2), wink = time / 4.2 + hash(a.id, 19) * 7;
      a.blink = asleep ? 0.9 : Math.max(0, 1 - Math.abs((wink % 1) * 4.2 - 0.12) / 0.12);
      const swish = hash(a.id + 3, Math.floor(time / 2.3 + hash(a.id, 14))) < 0.4;
      a.wag = a.speed > 3 ? 0.2 * Math.sin(time * 6) - clamp(turning, -1, 1) * 0.7 : (swish ? 0.9 : 0.15) * Math.sin(time * (swish ? 6.5 : 1.3) + a.id);
      a.flick = [0, 1].map((i) => { const u = time / 1.7 + hash(a.id, 15 + i) * 3; return hash(a.id + i, Math.floor(u)) < 0.3 ? Math.sin(Math.min(1, (u % 1) * 5) * Math.PI) : 0; });
      a.doing = doing;
      if (frozen || dt === 0) plantAll(bodies[a.kind], a, gait, ground); else stepFeet(bodies[a.kind], a, gait, Math.min(dt, 0.1), ground);
    }
    for (let i = carcasses.length - 1; i >= 0; i--) {
      const c = carcasses[i];
      c.age += dt; c.eaters = Math.max(0, (c.eaters ?? 0) - dt); c.dead = Math.min(1, c.dead + dt / 0.9); c.speed *= 1 - Math.min(1, dt * 5);
      c.x += Math.cos(c.turn) * c.speed * dt; c.z += Math.sin(c.turn) * c.speed * dt; c.y = ground(c.x, c.z);
      c.gait = gaitAt(0, c.size); c.blink = 0.4; c.chew = 0; c.gape = 0.25; c.wag = 0; c.look = 0; c.crouch = 0; c.up = 0; c.down = 0; c.lean = 0; c.pant = 0;
      if (dt > 0) stepFeet(bodies[c.kind], c, c.gait, Math.min(dt, 0.1), ground); else plantAll(bodies[c.kind], c, c.gait, ground);
      if (c.age > CARCASS) carcasses.splice(i, 1);
    }
  };
  return { animals, carcasses, bodies, sync, step };
}

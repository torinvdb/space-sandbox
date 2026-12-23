// What the members of one party do from moment to moment: they keep together, look for food, dive
// or give chase, carry a catch to the nest, come up for air, and keep their young beside them. The years,
// and who is born and who dies, belong to parties.js. This only acts out the party as it is now.
//
// No drawing here: tests run it too.
import { createFlock } from './flock.js';

const hash = (a, b) => { let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), G = 9.81;

/** Size of an animal beside a full-grown one of its kind. grown runs from 0 to 1. */
export const sizeAt = ({ grown, bulk }) => Math.exp(bulk / 3) * (0.42 + 0.58 * Math.sqrt(grown));

/** A party made up on the spot, for a picture of a place whose years are not being run. */
export function invent(count, seed, { whale = false, flyer = false } = {}) {
  const members = [], young = Math.floor(count / 4);
  for (let i = 0; i < count; i++) members.push({ id: i + 1, grown: i < young ? 0.12 + 0.3 * hash(seed, i) : 1, store: 0.35 + 0.6 * hash(seed + 5, i), bulk: (hash(seed + 9, i) - 0.5) * 0.2, female: i % 2 === 0, nest: false, mother: whale && i < young ? young + 1 + 2 * i : 0 });
  // Two hatchlings more, so that the nest is not empty.
  if (flyer) for (let i = 0; i < 2; i++) members.push({ id: count + 1 + i, grown: 0.05 + 0.03 * i, store: 0.6, bulk: 0, female: !i, nest: true, mother: count });
  return { id: 0, x: 0, z: 0, nest: flyer, members };
}

/**
 * role: 'flyer' or 'swimmer'. size: shoulder height or its like in metres of a full-grown one, length and span: of its body and wings
 * in the same metres. canopy(x, z): how high the trees reach there. home: [x, y, z] they keep round. ground(x, z), top(x, z): the bed or land, and the surface of the water.
 */
export function createRoam({ role, size, length, span = 0, whale = false, meat = true, speed, seed, home, nestAt = null, ground, top, canopy = () => 0 }) {
  const swims = role === 'swimmer', wide = Math.max(size, length), clear = 0.75 * size, dry = (x, z) => top(x, z) < ground(x, z) + 0.05;
  const flock = createFlock({
    seed, count: 0, centre: home, roam: swims ? 7 + 4 * wide : 50 + 14 * size, speed, room: swims ? wide * 0.95 : Math.max(size * 5, 1.4 * span), climb: 0.3, lands: !swims,
    ground: swims ? null : (x, z) => (dry(x, z) && canopy(x, z) < 2 ? ground(x, z) : null),
    low: (x, z) => (swims ? ground(x, z) + clear : Math.max(ground(x, z), top(x, z)) + canopy(x, z) + 9 + 2 * size),
    high: (x, z) => (swims ? Math.max(ground(x, z) + clear, top(x, z) - 0.95 * size) : home[1] + 60),
  });
  const roam = { flock, members: [], home, caught: 0, fed: 0, breaths: 0, leaps: 0, splashes: [], party: null };
  let courting = false, dives = 0;

  /** Takes over the party as the simulation has it. Members keep their places from one report to the next. sudden: do not act out deaths. */
  roam.sync = (party, { court = false, sudden = false } = {}) => {
    const fresh = roam.party !== party.id, old = new Map(roam.members.map((m) => [m.id, m])); courting = court; roam.party = party.id;
    if (fresh) { roam.members = []; flock.members.length = 0; old.clear(); }
    for (const p of party.members) {
      let m = old.get(p.id); old.delete(p.id);
      if (!m) {
        const mother = roam.members.find((o) => o.id === p.mother);
        m = p.nest ? { x: home[0], y: home[1], z: home[2], vx: 0, vy: 0, vz: 0, bank: 0, beat: 0, own: hash(p.id, 3), sit: true, fold: 1, turn: hash(p.id, 4) * 6.28, peck: 0 } : flock.add(p.id, mother && [mother.x, mother.y - 0.4 * size, mother.z]);
        Object.assign(m, { id: p.id, act: 'cruise', wait: 2 + 14 * hash(p.id, 11), gape: 0, dead: 0, air: 20 * hash(p.id, 12) }); roam.members.push(m);
      }
      if (m.nest && !p.nest) { m.sit = false; m.vy = speed * 0.3; m.vx = Math.cos(m.turn) * speed * 0.5; m.vz = Math.sin(m.turn) * speed * 0.5; flock.members.push(m); }
      Object.assign(m, { grown: p.grown, store: p.store, female: p.female, nest: p.nest, mother: p.mother, scale: sizeAt(p) });
    }
    for (const m of old.values()) if (!m.dead) { if (sudden || m.nest) drop(m); else { m.dead = 0.01; m.goal = null; const i = flock.members.indexOf(m); if (i >= 0) flock.members.splice(i, 1); } }
    // Hatchlings sit close together, off the ground they were laid on.
    const chicks = roam.members.filter((m) => m.nest);
    chicks.forEach((m, i) => { const a = i * 2.4 + 0.7, r = nestAt ? 0.75 * wide * Math.sqrt(i) * 0.6 : 0; m.x = (nestAt ?? home)[0] + Math.cos(a) * r; m.z = (nestAt ?? home)[2] + Math.sin(a) * r; m.y = ground(m.x, m.z); });
  };
  /** Where the water was broken lately: [x, z, seconds ago, how hard in metres]. */
  const splash = (x, z, hard) => { if (Math.abs(top(x, z)) < 0.5) roam.splashes.push([x, z, 0, hard]); };
  const drop = (m) => { roam.members = roam.members.filter((o) => o !== m); const i = flock.members.indexOf(m); if (i >= 0) flock.members.splice(i, 1); };
  const free = (m) => { m.act = 'cruise'; m.goal = null; m.prey = null; m.wait = (8 + 26 * hash(m.id, (dives += 1))) * (0.35 + m.store); };

  /** Somewhere to swoop: over water where there is any near, else over open land. */
  function mark(m) {
    let land = null;
    for (let k = 0; k < 14; k++) {
      const a = m.turn + (hash(m.id + k, dives) - 0.5) * 2.4, d = 24 + 60 * hash(dives, m.id + k), x = m.x + Math.cos(a) * d, z = m.z + Math.sin(a) * d;
      if (top(x, z) - ground(x, z) > 0.4) return [x, top(x, z) + 0.12 * size, z, true];
      if (!land && dry(x, z) && canopy(x, z) < 2) land = [x, ground(x, z) + 0.9 * size, z, false];
    }
    return land;
  }

  /** fish: animals to hunt, { x, y, z, eaten }. Moves everything on by dt seconds. */
  roam.step = (dt, time, { fish = [], threats = [] } = {}) => {
    for (const s of roam.splashes) s[2] += dt;
    roam.splashes = roam.splashes.filter((s) => s[2] < 2);
    const chicks = roam.members.filter((m) => m.nest);
    for (const m of [...roam.members]) {
      m.gape = Math.max(0, m.gape - dt * 2.2);
      if (m.dead) {
        // It rolls over and sinks, or falls.
        m.dead = Math.min(1, m.dead + dt / 3); m.age = (m.age ?? 0) + dt; m.sit = false; const floor = ground(m.x, m.z) + 0.3 * size;
        m.vy = swims ? -0.35 : Math.max(-14, m.vy - 6 * dt); m.vx *= 1 - Math.min(1, dt); m.vz *= 1 - Math.min(1, dt); m.y = Math.max(floor, m.y + m.vy * dt); m.x += m.vx * dt; m.z += m.vz * dt; if (m.age > 40) drop(m);
        continue;
      }
      if (m.nest) {
        // Hatchlings beg when one of the old ones comes in.
        const near = roam.members.some((o) => !o.nest && Math.hypot(o.x - m.x, o.z - m.z) < 14 * size); m.peck = 0; m.beg = clamp((m.beg ?? 0) + (near ? dt * 2 : -dt)); m.gape = m.beg * (0.55 + 0.45 * Math.sin(time * 7 + m.own * 9)); continue;
      }
      if (m.leap) {
        // Out of the water nothing steers it: it flies as a stone would, nose along its path.
        m.vy -= G * dt; m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt; m.power = 0.3; if (m.vy < 0 && m.y < top(m.x, m.z) && !m.wetted) { m.wetted = true; splash(m.x + 0.4 * m.vx * 0.2, m.z + 0.4 * m.vz * 0.2, size * m.scale); } if (m.y < top(m.x, m.z) - 0.4 * size && m.vy < 0) { m.leap = m.wetted = false; free(m); } continue;
      }
      m.wait -= dt; m.air -= dt;
      const mother = m.mother && m.grown < 0.5 && whale ? roam.members.find((o) => o.id === m.mother && !o.dead) : null;
      const mate = courting && !m.female && m.grown >= 1 && m.act === 'cruise' ? roam.members.find((o) => o.female && o.grown >= 1 && !o.dead && !o.sit && (o.id * 7) % 5 === (m.id * 3) % 5) : null, beside = mother ?? mate;
      if (beside) {
        // A calf rides in the slipstream beside its mother, just behind her middle; a pair keeps wing to wing.
        const side = m.id & 1 ? 1 : -1, apart = mother ? 0.42 * wide : swims ? 0.55 * wide : 0.75 * span, back = mother ? 0.22 * wide : 0.3 * wide, c = Math.cos(beside.turn), s = Math.sin(beside.turn), pace = Math.hypot(beside.vx, beside.vy, beside.vz);
        const x = beside.x - c * back - s * side * apart, y = beside.y - (mother ? 0.12 * size : 0), z = beside.z - s * back + c * side * apart, off = Math.hypot(x - m.x, y - m.y, z - m.z);
        // It aims ahead of the place, so that it holds the same way as well as the same spot.
        m.goal = { x: x + beside.vx * 0.9, y: y + beside.vy * 0.9, z: z + beside.vz * 0.9, pace: pace + clamp(off - 0.1 * wide, 0, 2 * wide) * 0.8 };
        if (!swims) m.goal.low = 1; continue;
      }
      if (m.act === 'cruise') {
        m.goal = null;
        if (m.sit) { if (flock.mood !== 'fly') continue; }
        if (whale && m.air <= 0) { m.act = 'breathe'; m.till = 9; continue; }
        if (m.wait > 0) continue;
        if (swims && meat) {
          let best = 14 + 5 * wide; m.prey = null;
          for (const f of fish) { const d = Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z); if (!f.eaten && d < best) { best = d; m.prey = f; } }
          if (m.prey) { m.act = 'chase'; m.till = 6; } else m.wait = 2;
        } else if (swims) { const a = m.turn + (m.own - 0.5), x = m.x + Math.cos(a) * 3 * wide, z = m.z + Math.sin(a) * 3 * wide; m.act = 'browse'; m.till = 16; m.spot = [x, ground(x, z) + 0.6 * size, z]; if (top(x, z) - ground(x, z) < 1.7 * size) free(m); }
        else if (meat && flock.mood === 'fly') { m.spot = mark(m); if (m.spot) { m.act = 'swoop'; m.till = 14; } else m.wait = 5; } else m.wait = 5;
      }
      if (m.act === 'cruise') continue;
      m.till -= dt; if (m.till <= 0) { free(m); continue; }
      if (m.act === 'chase') {
        const f = m.prey, d = Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z), low = ground(m.x, m.z) + 0.5 * size;
        if (f.eaten) { free(m); continue; }
        m.goal = { x: f.x + (f.vx ?? 0) * 0.25, y: Math.max(low, f.y), z: f.z + (f.vz ?? 0) * 0.25, pace: speed * 2.6 }; if (d < 1.1 * wide) m.gape = Math.max(m.gape, clamp(1.4 - d / wide));
        if (d < 0.62 * wide) { f.eaten = true; m.gape = 1; roam.caught++; free(m); }
      } else if (m.act === 'browse') { m.goal = { x: m.spot[0], y: m.spot[1], z: m.spot[2], pace: speed * 0.35 }; m.peck = 1; if (Math.hypot(m.spot[0] - m.x, m.spot[2] - m.z) < wide) { roam.caught++; free(m); m.peck = 0; } }
      else if (m.act === 'breathe') {
        const roof = top(m.x, m.z), c = Math.cos(m.turn), s = Math.sin(m.turn), deep = [4, 8].every((k) => { const x = m.x + c * k * wide * 0.6, z = m.z + s * k * wide * 0.6; return top(x, z) - ground(x, z) > 2.6 * size; });
        // They leap only where there is water enough to come down in.
        const eager = deep && m.store > 0.6 && m.grown > 0.5 && hash(m.id, Math.floor(roam.breaths / 3)) < 0.45;
        m.goal = { x: m.x + c * 9 * size, y: roof + (eager ? 1.5 * size : -0.28 * size), z: m.z + s * 9 * size, pace: speed * (eager ? 3 : 1.3), steep: eager ? 1 : 0.5 };
        if (m.y > roof - (eager ? 0.25 : 0.42) * size) {
          roam.breaths++; m.air = 25 + 45 * hash(m.id, roam.breaths);
          if (eager) { const up = Math.sqrt(2 * G * (0.8 + 0.6 * m.own) * Math.min(3.5, 1.9 * size)), on = Math.max(1.1 * up, speed * 1.6); m.vx = c * on; m.vz = s * on; m.vy = up; m.leap = true; m.goal = null; roam.leaps++; splash(m.x, m.z, 0.6 * size * m.scale); } else free(m);
        }
      } else if (m.act === 'swoop') {
        const [x, y, z, wet] = m.spot, d = Math.hypot(x - m.x, z - m.z);
        m.goal = { x, y: y + clamp((d - 6) * 0.45, 0, 60), z, pace: speed * 1.45, low: 1, steep: 1 };
        if (d < 10) m.gape = Math.max(m.gape, 0.6);
        if (d < Math.max(1.6, 0.8 * wide) || (d < 9 && (x - m.x) * m.vx + (z - m.z) * m.vz < 0)) {
          m.gape = 0; roam.caught++; if (wet) splash(m.x, m.z, 0.35 * size); free(m); m.vy = Math.max(m.vy, speed * 0.25);
          if (chicks.length && nestAt && m.grown >= 1) { m.act = 'carry'; m.till = 60; }
        }
      } else if (m.act === 'carry') {
        const a = m.own * 6.28, r = 1.25 * wide, x = nestAt[0] + Math.cos(a) * r, z = nestAt[2] + Math.sin(a) * r, d = Math.hypot(x - m.x, z - m.z), y = ground(x, z);
        m.goal = { x, y: y + Math.min(d * 0.3, 40), z, pace: speed * clamp(d / 14, 0.25, 1), low: 1, sit: true };
        if (m.sit) { m.turn = Math.atan2(nestAt[2] - m.z, nestAt[0] - m.x); m.stay = (m.stay ?? 0) + dt; m.peck = Math.max(0, Math.sin(m.stay * 2.2)); if (m.stay > 6) { m.stay = 0; roam.fed++; m.goal = null; free(m); m.sit = false; m.vx = -Math.cos(m.turn) * speed * 0.4; m.vz = -Math.sin(m.turn) * speed * 0.4; m.vy = speed * 0.35; } }
      }
    }
    flock.step(dt, time, threats);
    // No chase ends in the bed.
    if (swims) for (const m of flock.members) { const low = ground(m.x, m.z) + 0.45 * size; if (m.y < low) { m.y = low; m.vy = Math.max(0, m.vy); } }
  };
  return roam;
}

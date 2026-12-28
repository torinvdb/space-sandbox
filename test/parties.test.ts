// Flyers and swimmers: the years of whole populations, and what one party does from moment to moment.
import { describe, expect, it } from 'vitest';
import { makeEcosystem, YEAR } from '../viewer/sim/ecosystem.js';
import { createFlock } from '../viewer/sim/flock.js';
import { animal } from '../viewer/sim/genome.js';
import { larder, makeParties, waysOf, type Role } from '../viewer/sim/parties.js';
import { createRoam, invent, sizeAt } from '../viewer/sim/roam.js';

const START = { yearDay: 0, birthDay: 120 };
/** West half sea, east half land. */
function settle(role: Role, name: string, seabed: string | null, seed = 1, kg = 1) {
  const genome = animal(name);
  const place = (u: number) => {
    const sea = u < 0, food = role === 'swimmer' ? larder(role, genome, { sea, seabed }) : larder(role, genome, sea ? { sea } : { green: 0.7 });
    return { kg: food.kg * kg, grows: food.grows, open: role === 'flyer' || sea, dry: !sea };
  };
  return makeParties({ role, genome, sizeM: 4000, place, seed });
}
function live(sim: ReturnType<typeof settle>, years: number) {
  const counts: number[] = [];
  for (let y = 0; y < years; y++) { for (let d = 0; d < YEAR; d += 5) sim.step(5, { ...START, yearDay: d }); counts.push(sim.measure().count); }
  return counts;
}

describe('the years of flyers and swimmers', () => {
  it('gives each kind the needs of its size', () => {
    // A great white of 175 kg eats well under 1% of its mass a day; a small whale of the same mass, warm-blooded, eats several times that.
    const shark = waysOf('swimmer', animal('shark')), dolphin = waysOf('swimmer', animal('dolphin')), flyer = waysOf('flyer', animal('pterosaur'));
    expect((shark.need / shark.mass) * 100).toBeGreaterThan(0.3);
    expect((shark.need / shark.mass) * 100).toBeLessThan(2.5);
    expect(dolphin.need / dolphin.mass ** 0.75).toBeGreaterThan(3 * (shark.need / shark.mass ** 0.75));
    expect(flyer.young).toBeGreaterThan(0);
    expect(dolphin.young).toBe(1);
  });
  for (const [role, name, seabed] of [['flyer', 'pterosaur', null], ['swimmer', 'shark', 'coral reef'], ['swimmer', 'dolphin', 'coral reef']] as const) {
    it(`keeps ${name}s going for a century, by births against deaths`, () => {
      const sim = settle(role, name, seabed), counts = live(sim, 100), late = counts.slice(40), m = sim.measure();
      expect(Math.min(...late)).toBeGreaterThan(5);
      expect(Math.max(...late)).toBeLessThan(6 * Math.min(...late));
      expect(m.born).toBeGreaterThan(counts[99]);
      expect(m.aged).toBeGreaterThan(0);
      expect(m.lost + m.starved).toBeGreaterThan(m.aged);
    });
  }
  it('feeds more of them where there is more food, and starves them where there is none', () => {
    const rich = live(settle('swimmer', 'dolphin', 'coral reef', 3), 40), poor = live(settle('swimmer', 'dolphin', 'coral reef', 3, 0.3), 40), mean = (a: number[]) => a.slice(20).reduce((s, v) => s + v, 0) / 20;
    expect(mean(rich)).toBeGreaterThan(1.5 * mean(poor));
    expect(live(settle('swimmer', 'dolphin', null, 3, 0), 3).at(-1)).toBe(0);
  });
  it('raises young in nests on dry land, and they fly within half a year', () => {
    const sim = settle('flyer', 'pterosaur', null, 2);
    let nested = 0, wet = 0;
    for (let d = 0; d < 3 * YEAR; d++) {
      sim.step(1, { yearDay: d % YEAR, birthDay: 120 });
      for (const p of sim.parties) for (const m of p.members) if (m.nest) { nested++; if (m.age > 151) wet++; if (!p.nest) wet++; }
    }
    expect(nested).toBeGreaterThan(20);
    expect(wet).toBe(0);
  });
  it('moves over the country and keeps to where it can be', () => {
    const sim = settle('swimmer', 'shark', 'coral reef'), first = sim.parties.map((p) => [p.id, p.x, p.z]);
    live(sim, 1);
    const moved = first.map(([id, x, z]) => { const p = sim.parties.find((q) => q.id === id); return p ? Math.hypot(p.x - x, p.z - z) : 0; });
    expect(Math.max(...moved)).toBeGreaterThan(500);
  });
  it('repeats exactly from the same seed', () => {
    expect(live(settle('flyer', 'pterosaur', null, 7), 15)).toEqual(live(settle('flyer', 'pterosaur', null, 7), 15));
  });
  it('runs on a sea bed, where nothing else is simulated', () => {
    const n = 32, all = n * n, land = { n, cellM: 60, sizeM: n * 60, height: new Float32Array(all).fill(-20), deep: new Float32Array(all).fill(20), cover: new Uint8Array(all), moist: new Uint8Array(all), temp: new Float32Array(all).fill(25), wet: new Uint8Array(all).fill(1) };
    const world = makeEcosystem({ land, setting: { rainMm: 1000, swingC: 3, tempC: 25, seabed: 3, seabedName: 'coral reef' }, plants: { place: new Float32Array(0), look: new Uint8Array(0), count: 0 }, seed: 4, placed: { swimmer: animal('shark') } });
    world.advance(5 * YEAR, 5);
    const now = world.measure();
    expect(now.forest).toBeNull();
    expect(now.parties[0].count).toBeGreaterThan(5);
    expect(world.years.at(-1)!.parties).toEqual([expect.any(Number)]);
    expect(world.ignite(0, 0)).toBe(false);
  });
});

describe('one party from moment to moment', () => {
  const run = (role: Role, whale: boolean, seconds: number, each: (roam: ReturnType<typeof createRoam>, time: number) => void) => {
    const swims = role === 'swimmer', ground = (x: number) => (swims ? -14 : x < 0 ? -6 : 0.02 * x + 1);
    const roam = createRoam({ role, size: swims ? 0.7 : 1.4, length: swims ? 1.6 : 1.5, span: swims ? 0 : 7, whale, speed: swims ? 1.8 : 11, seed: 5, home: swims ? [0, -7, 0] : [0, 34, 0], nestAt: swims ? null : [30, 1.6, 8], ground, top: () => 0 });
    roam.sync(invent(8, 5, { whale, flyer: !swims }));
    const school = createFlock({ seed: 9, count: swims ? 60 : 0, centre: [4, -8, 3], roam: 6, speed: 1, room: 0.4, low: () => -13, high: () => -1, climb: 0.5 });
    for (let i = 0; i < seconds * 20; i++) {
      roam.step(0.05, i / 20, { fish: school.members });
      if (swims) { school.members.splice(0, 1e9, ...school.members.filter((m) => !(m as { eaten?: boolean }).eaten)); school.step(0.05, i / 20); }
      each(roam, i / 20);
    }
    return { roam, school };
  };
  it('dives for food and carries it to the nest', () => {
    let low = Infinity;
    const { roam } = run('flyer', false, 240, (r) => { for (const m of r.members) if (m.act === 'swoop') low = Math.min(low, m.y); });
    expect(roam.caught).toBeGreaterThan(8);
    expect(roam.fed).toBeGreaterThan(3);
    expect(low).toBeLessThan(3);
    expect(roam.members.filter((m) => m.nest)).toHaveLength(2);
  });
  it('hunts fish, comes up to breathe and leaps, and keeps a calf at its mother\'s side', () => {
    const apart: number[] = []; let top = -9, low = 0;
    let splashes = 0;
    const { roam, school } = run('swimmer', true, 180, (r, time) => {
      splashes = Math.max(splashes, r.splashes.length);
      const calf = r.members.find((m) => m.mother)!, mother = r.members.find((m) => m.id === calf.mother)!;
      if (time > 20 && !mother.leap) apart.push(Math.hypot(calf.x - mother.x, calf.y - mother.y, calf.z - mother.z));
      for (const m of r.members) { top = Math.max(top, m.y); low = Math.min(low, m.y); }
    });
    apart.sort((a, b) => a - b);
    expect(roam.caught).toBeGreaterThan(5);
    expect(school.members.length).toBeLessThan(60);
    expect(roam.breaths).toBeGreaterThan(8);
    expect(roam.leaps).toBeGreaterThan(0);
    expect(splashes).toBeGreaterThan(0);
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(3);
    expect(low).toBeGreaterThan(-13.8);
    expect(apart[Math.floor(apart.length / 2)]).toBeLessThan(2);
  });
  it('never jumps from place to place', () => {
    const before = new Map<number, number[]>(); let fastest = 0;
    run('swimmer', true, 60, (r) => { for (const m of r.members) { const b = before.get(m.id); if (b) fastest = Math.max(fastest, Math.hypot(m.x - b[0], m.y - b[1], m.z - b[2]) / 0.05); before.set(m.id, [m.x, m.y, m.z]); } });
    expect(fastest).toBeLessThan(14);
  });
  it('takes in births and deaths, and small ones start small', () => {
    const party = invent(6, 1), roam = createRoam({ role: 'swimmer', size: 0.9, length: 2, speed: 2, seed: 1, home: [0, -8, 0], ground: () => -16, top: () => 0 });
    roam.sync(party);
    const born = { id: 99, grown: 0, store: 0.8, bulk: 0, female: true, nest: false, mother: 0 };
    roam.sync({ ...party, members: [...party.members.slice(1), born] });
    expect(roam.members.filter((m) => m.dead)).toHaveLength(1);
    expect(roam.members.find((m) => m.id === 99)!.scale).toBeCloseTo(0.42);
    for (let i = 0; i < 20 * 60; i++) roam.step(0.05, i / 20);
    expect(roam.members).toHaveLength(6);
    expect(sizeAt({ grown: 1, bulk: 0 })).toBe(1);
  });
});

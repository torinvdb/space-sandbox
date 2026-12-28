import { describe, expect, it } from 'vitest';
import { bodyPlans, buildBeast, flesh, hornLines } from '../viewer/beasts.js';
import { BONES, BONE_COUNT, CODE, LEG_BONES, froude, gaitAt, plantAll, pose, skeleton, stepFeet, strideLength } from '../viewer/sim/gait.js';
import { animal, express } from '../viewer/sim/genome.js';
import type { Walker } from '../viewer/sim/gait.js';
import { createHerd, PUSH, vigilance } from '../viewer/sim/herd.js';
import { coneDistance, coresOf, drape, refine, skinCones } from '../viewer/sim/surface.js';

const plans = bodyPlans(7), hilly = (x: number, z: number) => 0.6 * Math.sin(x * 0.11) + 0.4 * Math.cos(z * 0.13);
const walker = (o: Partial<Walker> = {}): Walker => ({ x: 0, y: 0, z: 0, size: 1.2, turn: 0.4, walk: 0, speed: 1, ...o });

describe('gaits', () => {
  it('change from walk to trot near a Froude number of 0.5 and to gallop between 2 and 3 (Alexander and Jayes 1983)', () => {
    for (const shoulder of [0.4, 0.9, 1.6]) {
      const at = (f: number) => gaitAt(Math.sqrt(f * 9.81 * 0.78 * shoulder), shoulder).name;
      expect([at(0.3), at(0.8), at(1.8), at(3.5)]).toEqual(['walk', 'trot', 'trot', 'gallop']);
    }
  });
  it('take strides of the length a horse takes', () => {
    // A horse 1.6 m at the shoulder: about 1.7 m a stride at a 1.6 m/s walk, 5 to 6 m at a 12 m/s gallop.
    expect(strideLength(1.6, 1.6)).toBeGreaterThan(1.4); expect(strideLength(1.6, 1.6)).toBeLessThan(2);
    expect(strideLength(12, 1.6)).toBeGreaterThan(4.8); expect(strideLength(12, 1.6)).toBeLessThan(6.6);
    expect(froude(2, 1)).toBeCloseTo(4 / (9.81 * 0.78), 5);
  });
  it('keep more than two feet down at a walk and leave the ground at a gallop', () => {
    const down = (speed: number) => { const g = gaitAt(speed, 1); return Array.from({ length: 200 }, (_, i) => g.falls.filter((f) => { const u = i / 200 - f; return u - Math.floor(u) < g.down; }).length); };
    expect(Math.min(...down(0.9))).toBeGreaterThanOrEqual(2);
    expect(Math.min(...down(10))).toBe(0);
  });
});

describe('feet', () => {
  it('stay put while they are down, at any gait, on a slope and in a turn', () => {
    for (const plan of plans) for (const speed of [0.8, 3, 9]) {
      const s = skeleton(plan), a = walker(), held = new Map<number, number[]>();
      let landings = 0;
      for (let i = 0; i < 400; i++) {
        const dt = 1 / 60;
        a.speed = speed; a.turn += 0.25 * dt; a.x += Math.cos(a.turn) * speed * dt; a.z += Math.sin(a.turn) * speed * dt; a.y = hilly(a.x, a.z);
        const g = gaitAt(speed, a.size); a.walk = (a.walk + (speed * dt) / g.stride) % 1;
        stepFeet(s, a, g, dt, hilly);
        a.feet!.forEach((f, k) => {
          if (!f.down) { held.delete(k); return; }
          const before = held.get(k);
          if (before) { expect(Math.hypot(f.x - before[0], f.z - before[1])).toBe(0); expect(f.y).toBeCloseTo(hilly(f.x, f.z), 6); } else { held.set(k, [f.x, f.z]); landings++; }
        });
      }
      expect(landings).toBeGreaterThan(8);
    }
  });
  it('come to rest under the body when an animal stops', () => {
    const s = skeleton(plans[0]), a = walker({ speed: 1.2 });
    for (let i = 0; i < 100; i++) { a.x += 0.02; a.walk = (a.walk + 0.012) % 1; stepFeet(s, a, gaitAt(1.2, a.size), 1 / 60, hilly); }
    a.speed = 0;
    for (let i = 0; i < 300; i++) stepFeet(s, a, gaitAt(0, a.size), 1 / 60, hilly);
    expect(a.feet!.every((f) => f.down)).toBe(true);
    for (const [i, f] of a.feet!.entries()) expect(Math.abs((f.x - a.x) * Math.cos(a.turn) + (f.z - a.z) * Math.sin(a.turn) - s.legs[i].at[3][0] * a.size)).toBeLessThan(0.14 * a.size);
  });
});

describe('poses', () => {
  const bones = new Float32Array(BONE_COUNT * 12);
  const carry = (b: number, p: number[]) => [0, 1, 2].map((r) => { const o = b * 12 + r * 4; return bones[o] * p[0] + bones[o + 1] * p[1] + bones[o + 2] * p[2] + bones[o + 3]; });
  it('turn bones without stretching them and join them end to end', () => {
    for (const plan of plans) for (const speed of [0, 1, 3, 11]) for (const walk of [0, 0.23, 0.5, 0.81]) {
      const s = skeleton(plan), a = walker({ speed, walk, down: speed ? 0 : 0.8, lie: walk > 0.8 && !speed ? 1 : 0 }), g = gaitAt(speed, a.size);
      plantAll(s, a, g, hilly); pose(s, a, g, bones);
      for (let b = 0; b < BONE_COUNT; b++) for (let r = 0; r < 3; r++) expect(Math.hypot(...bones.subarray(b * 12 + r * 4, b * 12 + r * 4 + 3)) / a.size).toBeCloseTo(1, 4);
      s.legs.forEach((leg, i) => {
        for (let k = 0; k < 3; k++) {
          const j = [...leg.at[k + 1], leg.z], first = BONES.length + i * LEG_BONES + k, p = carry(first, j), q = carry(first + 1, j);
          expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeLessThan(0.02);
        }
      });
    }
  });
  it('put the hoof where the foot is', () => {
    for (const plan of plans) for (const speed of [0, 1, 2.5]) for (let w = 0; w < 1; w += 0.1) {
      const s = skeleton(plan), a = walker({ speed, walk: w }), g = gaitAt(speed, a.size);
      plantAll(s, a, g, () => 0); pose(s, a, g, bones);
      s.legs.forEach((leg, i) => { if (!a.feet![i].down) return; const p = carry(BONES.length + i * LEG_BONES + 4, [leg.at[5][0] - plan.foot, 0, leg.z]), f = a.feet![i]; expect(Math.hypot(p[0] - f.x, p[2] - f.z)).toBeLessThan(0.06 * a.size); });
    }
  });
  it('stand wide of the hips on a crocodile, with the belly low but clear of the ground', () => {
    const plan = express(animal('crocodile')), s = skeleton(plan), a = walker({ size: 1, turn: 0, speed: 0 }), g = gaitAt(0, 1);
    plantAll(s, a, g, () => 0); pose(s, a, g, bones);
    s.legs.forEach((leg, i) => { const foot = carry(BONES.length + i * LEG_BONES + 4, [leg.at[5][0] - plan.foot, 0, leg.z]); expect(Math.abs(foot[2])).toBeGreaterThan(Math.abs(leg.z) + 0.15); expect(Math.abs(foot[1])).toBeLessThan(0.03); });
    const belly = carry(BONES.indexOf('loin'), [0, (plan.back as number) - 2 * (plan.girth as number), 0])[1]; expect(belly).toBeGreaterThan(0.03); expect(belly).toBeLessThan(0.2);
  });
  it('leave the tail of an animal lying down on top of the ground', () => {
    for (const name of ['lion', 'wolf', 'leopard', 'crocodile']) {
      const s = skeleton(express(animal(name))), a = walker({ size: 1, turn: 0, speed: 0, lie: 1 }), g = gaitAt(0, 1);
      plantAll(s, a, g, () => 0); pose(s, a, g, bones); expect(carry(BONES.indexOf('tuft'), [...(s.tail as number[][])[2]!, 0])[1], name).toBeGreaterThan(-0.05);
    }
  });
  it('bring the muzzle to the grass to graze', () => {
    for (const plan of plans.slice(0, 2)) {
      const s = skeleton(plan), a = walker({ speed: 0, down: 1 }), g = gaitAt(0, a.size);
      plantAll(s, a, g, () => 0); pose(s, a, g, bones);
      expect(carry(BONES.indexOf('head'), [s.nose[0], s.nose[1], 0])[1] / a.size).toBeLessThan(0.14);
    }
  });
});

describe('heads', () => {
  // Every species, and every kind of horn and neck.
  const all = Array.from({ length: 24 }, (_, i) => bodyPlans(i + 1)).flatMap((set) => set).filter((p, i, list) => list.findIndex((o) => o.like === p.like && o.horns === p.horns) === i);
  const bones = new Float32Array(BONE_COUNT * 12), head = BONES.indexOf('head');
  const carry = (b: number, p: number[]) => [0, 1, 2].map((r) => { const o = b * 12 + r * 4; return bones[o] * p[0] + bones[o + 1] * p[1] + bones[o + 2] * p[2] + bones[o + 3]; });
  it('grow their horns from inside the skull, so no open end shows', () => {
    for (const plan of all) if (plan.horns !== 'none') {
      const s = skeleton(plan), skin = skinCones(flesh(s, 0.01).parts, 0.04), [main] = hornLines(plan, s);
      expect(skin.distance(...(main.points[0] as [number, number, number]))).toBeLessThan(-main.thick * 0.3);
      expect(skin.distance(...(main.points.at(-1) as [number, number, number]))).toBeGreaterThan(main.thick);
    }
  });
  it('carry horns that never reach the neck or the body, however the animal holds itself', () => {
    let least = Infinity;
    for (const plan of all) if (plan.horns !== 'none') {
      const s = skeleton(plan), cones = coresOf(flesh(s, 0.01).parts).filter((c) => !['head', 'jaw', 'throat'].includes(BONES[c.bone] ?? ''));
      for (const o of [{}, { down: 1 }, { down: 0.5, look: 0.5 }, { look: 0.9 }, { up: 1 }, { speed: 11, walk: 0.1 }, { speed: 11, walk: 0.6 }, { lie: 1 }]) {
        const a = walker({ size: 1, turn: 0, speed: 0, ...o }), g = gaitAt(a.speed, 1); plantAll(s, a, g, () => 0); pose(s, a, g, bones);
        for (const { points } of hornLines(plan, s)) for (const p of points.slice(2)) for (const side of [-1, 1]) {
          const at = carry(head, [p[0], p[1], p[2] * side]);
          for (const c of cones) least = Math.min(least, coneDistance({ ...c, a: carry(c.bone, c.a), b: carry(c.bone, c.b) }, at[0], at[1], at[2]));
        }
      }
    }
    expect(least).toBeGreaterThan(0.01);
  });
  it('keep their ears clear of their horns, at rest, laid back, pricked, flicked and at a gallop', () => {
    let least = Infinity;
    for (const plan of all) if (plan.horns !== 'none') {
      const s = skeleton(plan), v = buildBeast(plan, 1), ears = ['earLeft', 'earRight'].map((e) => BONES.indexOf(e)), own: number[] = [];
      for (let i = 0; i < v.length; i += 14) if (ears.includes(v[i + 12] % CODE) && v[i + 12] === (v[i + 12] % CODE) * (CODE + 1)) own.push(i);
      expect(own.length).toBeGreaterThan(100);
      for (const o of [{}, { ears: 1 }, { ears: -0.5 }, { flick: [1, 1] }, { speed: 11, ears: 1 }]) {
        const a = walker({ size: 1, turn: 0, speed: 0, ...o }), g = gaitAt(a.speed, 1); plantAll(s, a, g, () => 0); pose(s, a, g, bones);
        for (const { points, thick } of hornLines(plan, s)) for (const side of [-1, 1]) for (let k = 1; k + 1 < points.length; k++) {
          const [from, to] = [points[k], points[k + 1]].map((p) => carry(head, [p[0], p[1], p[2] * side])), wide = (at: number) => thick * (1 - at / (points.length - 1)) ** 0.7;
          for (const i of own) least = Math.min(least, coneDistance({ bone: 0, a: from, b: to, ra: wide(k), rb: wide(k + 1), melt: 0 }, ...(carry(v[i + 12] % CODE, [v[i], v[i + 1], v[i + 2]]) as [number, number, number])));
        }
      }
    }
    expect(least).toBeGreaterThan(0.005);
  });
  it('wear ears that face the light the right way on both sides', () => {
    for (const plan of plans) {
      const v = buildBeast(plan, 0);
      for (const name of ['earLeft', 'earRight']) {
        // For a thin shell, the area times how far each face looks away from the middle adds up to more than nothing only if normals point out.
        const id = BONES.indexOf(name), own: number[] = []; for (let i = 0; i < v.length; i += 14) if (v[i + 12] === id + CODE * id) own.push(i);
        const mid = [0, 1, 2].map((k) => own.reduce((sum, i) => sum + v[i + k], 0) / own.length); let out = 0;
        for (let t = 0; t < own.length; t += 3) {
          const [a, b, c] = own.slice(t, t + 3), u = [0, 1, 2].map((k) => v[b + k] - v[a + k]), w = [0, 1, 2].map((k) => v[c + k] - v[a + k]);
          const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
          out += area * [0, 1, 2].reduce((sum, k) => sum + (v[a + k] - mid[k]) * v[a + 3 + k], 0);
        }
        expect(own.length).toBeGreaterThan(300); expect(out).toBeGreaterThan(0);
      }
    }
  });
  it('rest their legs on the ground when they lie down', () => {
    for (const plan of all) {
      const s = skeleton(plan), a = walker({ size: 1, turn: 0, speed: 0, lie: 1 }), g = gaitAt(0, 1); plantAll(s, a, g, () => 0); pose(s, a, g, bones);
      s.legs.forEach((leg, i) => { const p = carry(BONES.length + i * LEG_BONES + 2, [...leg.at[3], leg.z]); expect(p[1]).toBeLessThan(0.11); expect(p[1]).toBeGreaterThan(-0.06); });
    }
  });
});

describe('skin', () => {
  it('shares every bend between bones without a sudden step from one point to the next', () => {
    for (const plan of plans) {
      const s = skeleton(plan), cones = flesh(s, 0.025).parts, skin = skinCones(cones, 0.034), limb = (b: number) => (b < BONES.length ? -1 : Math.floor((b - BONES.length) / LEG_BONES)), held = drape(cones, limb, skin, 8);
      let off = 0, legs = 0; const steps: number[] = [];
      for (const h of held) { off = Math.max(off, Math.abs(h.reduce((sum, [, w]) => sum + w, 0) - 1)); legs = Math.max(legs, new Set(h.map(([b]) => limb(b)).filter((l) => l >= 0)).size); }
      for (let i = 0; i < skin.triangles.length; i += 3) { const [a, b] = [held[skin.triangles[i]], held[skin.triangles[i + 1]]]; let d = 0; for (const [bone, w] of a) d = Math.max(d, Math.abs(w - (b.find(([o]) => o === bone)?.[1] ?? 0))); steps.push(d); }
      steps.sort((a, b) => a - b);
      expect(off).toBeLessThan(1e-6); expect(legs).toBeLessThanOrEqual(1);
      expect(steps[Math.floor(steps.length * 0.99)]).toBeLessThan(0.6);
    }
  });
  it('stays closed where it is cut finer', () => {
    const cones = [{ bone: 0, a: [0, 0, 0], b: [1, 0, 0], ra: 0.3, rb: 0.2, melt: 0.1 }], coarse = skinCones(cones, 0.08), held = drape(cones, () => -1, coarse, 2), before = coarse.points.length;
    const fine = refine(coarse, held, (a, b) => coarse.points[a][0] > 0.5 && coarse.points[b][0] > 0.4), edges = new Map<string, number>();
    for (let i = 0; i < fine.triangles.length; i += 3) for (let k = 0; k < 3; k++) { const key = `${fine.triangles[i + k]},${fine.triangles[i + (k + 1) % 3]}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
    let open = 0; for (const [key, n] of edges) { const [a, b] = key.split(','); if (n !== 1 || edges.get(`${b},${a}`) !== 1) open++; }
    expect(fine.points.length).toBeGreaterThan(before); expect(open).toBe(0); expect(held.length).toBe(fine.points.length);
  });
  it('is closed and faces outward', () => {
    const { points, normals, triangles } = skinCones([{ bone: 0, a: [0, 0, 0], b: [1, 0, 0], ra: 0.3, rb: 0.2, melt: 0.1 }], 0.05), edges = new Map<string, number>();
    let volume = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const t = triangles.slice(i, i + 3), [a, b, c] = t.map((v) => points[v]);
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      for (let k = 0; k < 3; k++) { const key = `${t[k]},${t[(k + 1) % 3]}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
    }
    for (const [key, n] of edges) { const [a, b] = key.split(','); expect(n).toBe(1); expect(edges.get(`${b},${a}`)).toBe(1); }
    // A cone frustum with a half ball at each end.
    const real = (Math.PI / 3) * (0.09 + 0.06 + 0.04) + (2 / 3) * Math.PI * (0.027 + 0.008);
    expect(volume / real).toBeGreaterThan(0.93); expect(volume / real).toBeLessThan(1.05);
    expect(normals.every((n) => Math.abs(Math.hypot(...n) - 1) < 1e-6)).toBe(true);
  });
  it('gives every body whole numbers for its bones and no broken points', () => {
    for (const plan of plans) for (const q of [0, 1, 2]) {
      const v = buildBeast(plan, q);
      expect(v.length % 42).toBe(0); expect(v.every(Number.isFinite)).toBe(true);
      expect(v.length / 42).toBeLessThan([100000, 10000, 3000][q]);
      let most = 0; for (let i = 0; i < v.length; i += 14) { const code = Math.floor(v[i + 12]); most = Math.max(most, code % CODE, Math.floor(code / CODE)); }
      expect(most).toBeLessThan(BONE_COUNT);
    }
  }, 20000);
});

describe('herds', () => {
  const make = () => createHerd({ ground: () => 0, dry: () => true, limit: 500, plans });
  const run = (h: ReturnType<typeof make>, from: number, to: number, o = {}) => { for (let t = from; t < to; t += 1 / 30) h.step(1 / 30, t, o); };
  it('graze when nothing disturbs them and run from someone close by', () => {
    const h = make(); h.sync(Array.from({ length: 12 }, (_, i) => ({ id: i + 1, kind: 0, x: (i % 4) * 5, z: Math.floor(i / 4) * 5, coat: 0.5, size: 0.85 })));
    run(h, 0, 20);
    expect([...h.animals.values()].some((a) => a.down > 0.5 || a.lie > 0.5)).toBe(true);
    const a = h.animals.get(1)!, by = { x: a.x - 5, z: a.z };
    run(h, 20, 26, { visitor: by });
    expect(Math.hypot(a.x - by.x, a.z - by.z)).toBeGreaterThan(24);
  });
  it('keep out of each other', () => {
    const h = make(); h.sync(Array.from({ length: 10 }, (_, i) => ({ id: i + 1, kind: 1, x: 0, z: 0, coat: 0.5, size: 1.4 })));
    run(h, 0, 40);
    const all = [...h.animals.values()]; let close = 0;
    for (const a of all) for (const b of all) if (a.id < b.id && Math.hypot(a.x - b.x, a.z - b.z) < 1) close++;
    expect(close).toBeLessThanOrEqual(1);
  });
  it('are stalked, then chased, and the hunter tires', () => {
    // Some hunts end in a catch, so a few are watched.
    const moods = new Set<string>(); let fled = false;
    for (const far of [60, 70, 80, 90]) {
      const h = createHerd({ ground: () => 0, dry: () => true, limit: 500, plans: bodyPlans(3) }); h.sync([{ id: 1, kind: 0, x: far, z: 0, coat: 0.5, size: 0.85 }, { id: 2, kind: 0, x: far + 6, z: 4, coat: 0.5, size: 0.85 }, { id: 9, kind: 2, x: 0, z: 0, coat: 0.5, size: 0.75 }]);
      for (let t = 0; t < 160; t += 1 / 30) { h.step(1 / 30, t); moods.add(h.animals.get(9)!.mood); fled ||= h.animals.get(1)?.mood === 'flee'; }
    }
    for (const m of ['stalk', 'chase', 'pant']) expect(moods).toContain(m);
    expect(fled).toBe(true);
  });
  const group = (n: number, kind: number, x = 0, z = 0, from = 1, more = {}) => Array.from({ length: n }, (_, i) => ({ id: from + i, kind, x: x + (i % 4) * 3, z: z + Math.floor(i / 4) * 3, coat: 0.5, size: [0.85, 1.42, 0.75][kind], pack: from, ...more }));
  it('look up less when more of them share the watch (Pulliam 1973)', () => {
    expect(vigilance(1)).toBeGreaterThan(vigilance(4)); expect(vigilance(4)).toBeGreaterThan(vigilance(30)); expect(vigilance(1000)).toBeGreaterThan(0);
  });
  it('go round trunks and never into the water', () => {
    const trees = Array.from({ length: 60 }, (_, i) => [10 + (i % 10) * 4 + 2 * (Math.floor(i / 10) % 2), Math.floor(i / 10) * 4 - 10, 0.4]);
    const h = createHerd({ ground: () => 0, dry: (_, z) => z < 16, limit: 500, plans, obstacles: (x, z) => trees.filter((t) => Math.hypot(t[0] - x, t[1] - z) < 9) });
    h.sync(group(4, 0)); h.step(1 / 30, 0);
    h.sync(group(4, 0, 70, 8)); let far = 0, deep = -99, gap = 99;
    for (let t = 0; t < 90; t += 1 / 30) {
      h.step(1 / 30, t);
      for (const a of h.animals.values()) { far = Math.max(far, a.x); deep = Math.max(deep, a.z); for (const [x, z, r] of trees) gap = Math.min(gap, Math.hypot(a.x - x, a.z - z) - r); }
    }
    expect(deep).toBeLessThan(16); expect(gap).toBeGreaterThan(0.1); expect(far).toBeGreaterThan(55);
  });
  it('do not run up or down a cliff', () => {
    const cliff = (x: number) => (x > 20 ? 30 : 0), h = createHerd({ ground: cliff, dry: () => true, limit: 500, plans }); let high = 0;
    h.sync(group(4, 0)); h.step(1 / 30, 0); h.sync(group(4, 0, 60, 0));
    for (let t = 0; t < 60; t += 1 / 30) { h.step(1 / 30, t); for (const a of h.animals.values()) high = Math.max(high, a.y); }
    expect(high).toBe(0);
  });
  it('are killed, eaten and reported once', () => {
    const killed: number[] = [], h = createHerd({ ground: () => 0, dry: () => true, limit: 500, plans, onKill: (id) => killed.push(id) });
    const list = [...group(6, 0, 50, 0), ...group(4, 2, 0, 0, 101, { store: 0.3 })]; h.sync(list);
    for (let t = 0; t < 600 && !killed.length; t += 1 / 30) h.step(1 / 30, t);
    expect(killed.length).toBeGreaterThan(0);
    h.sync(list); expect(h.animals.has(killed[0])).toBe(false);
    let fed = false;
    for (let t = 600; t < 640; t += 1 / 30) { h.step(1 / 30, t); fed ||= [...h.animals.values()].some((a) => a.doing === 'feed'); }
    expect(fed).toBe(true); expect(h.carcasses[0].dead).toBe(1);
  });
  it('spread alarm, stand their ground when large, and hide when newborn', () => {
    const h = make(); h.sync([...group(8, 1, 0, 0), ...group(1, 2, -34, 0, 101)]); const moods = new Set<string>();
    run(h, 0, 1); const wolf = h.animals.get(101)!; wolf.mood = 'stalk'; wolf.prey = 1;
    for (let t = 1; t < 14; t += 1 / 30) { h.step(1 / 30, t); for (const a of h.animals.values()) if (a.kind === 1) moods.add(a.mood); }
    expect(moods).toContain('stand');
    const f = make(); f.sync([...group(1, 0, 0, 0, 1, { size: 0.42, grown: 0.1 }), ...group(1, 2, -20, 0, 101)]); run(f, 0, 1);
    const cat = f.animals.get(101)!; cat.mood = 'stalk'; cat.prey = 1; f.step(1 / 30, 1);
    expect(f.animals.get(1)!.mood).toBe('hide');
  });
  it('keep to the speeds, turns and pushes measured on wild animals (Wilson and others 2018)', () => {
    const h = make(); h.sync([...group(5, 0, 60, 0), ...group(1, 2, 0, 0, 101)]); const was = new Map<number, number[]>(), most = { up: 0, turn: 0, speed: 0 };
    for (let t = 0; t < 200; t += 1 / 30) {
      h.step(1 / 30, t);
      for (const a of h.animals.values()) {
        const b = was.get(a.id), P = a.kind === 2 ? PUSH.hunter : PUSH.prey;
        if (b) { most.up = Math.max(most.up, ((a.speed - b[0]) * 30) / P.up); if (a.speed > 5) most.turn = Math.max(most.turn, (Math.abs(a.turn - b[1]) * 30 * a.speed) / P.turn); }
        was.set(a.id, [a.speed, a.turn]); most.speed = Math.max(most.speed, a.speed);
      }
    }
    expect(most.up).toBeLessThan(1.001); expect(most.turn).toBeLessThan(1.1); expect(most.speed).toBeLessThan(25); expect(most.speed).toBeGreaterThan(8);
  });
});

describe('anatomy', () => {
  it('keeps limb bones in the ratios measured on the animal it is modelled on', () => {
    // Metatarsal over femur, Garland and Janis (1993).
    const known: Record<string, number> = { wolf: 0.437, lion: 0.348, leopard: 0.401, cheetah: 0.438, pronghorn: 1, 'fallow deer': 0.971, bison: 0.68, buffalo: 0.572 };
    for (let seed = 1; seed < 30; seed++) for (const plan of bodyPlans(seed)) {
      const leg = skeleton(plan).legs[0], ratio = leg.long[2] / leg.long[0], real = known[plan.like as string];
      if (real) expect(Math.abs(ratio / real - 1)).toBeLessThan(0.16);
    }
  });
  it('lies on its side on the ground when dead, and stands no higher than its shoulder', () => {
    const b = new Float32Array(BONE_COUNT * 12);
    for (const plan of plans) { const s = skeleton(plan), g = gaitAt(0, 1), high = (dead: number) => { const a = walker({ size: 1, speed: 0, dead }); plantAll(s, a, g, () => 0); pose(s, a, g, b); const o = BONES.indexOf('ribs') * 12; return b[o + 5] * (plan.back as number) + b[o + 7]; }; expect(high(0)).toBeGreaterThan(0.75); expect(high(1)).toBeLessThan(0.45); }
  });
});

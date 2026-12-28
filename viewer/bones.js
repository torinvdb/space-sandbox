// The skeleton of an animal as a mesh, for the creature lab. Joints and lengths are the ones
// sim/gait.js moves, so what is drawn is what carries the body.
import { ball, Mesh, VERTEX_FLOATS } from './flora.js';
import { eyesOf } from './flesh.js';
import { BARE, BONES, CODE, LEG_BONES, skeleton, WING_BONES, WINGS } from './sim/gait.js';

const B = Object.fromEntries(BONES.map((name, i) => [name, i]));
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Every bone of a plan, in the vertex layout of buildBeast(). */
export function buildBones(plan) {
  const m = new Mesh(), s = skeleton(plan), g = plan.girth, k = plan.skull, h = plan.length / 2, ivory = [0.68, 0.62, 0.48], code = (b) => b + CODE * b;
  const place = (first) => { for (let j = first; j < m.v.length; j += VERTEX_FLOATS) { m.v[j + 6] = m.v[j]; m.v[j + 7] = m.v[j + 1]; } };
  const three = (p, z = 0) => (p.length > 2 ? p : [p[0], p[1], z]);
  /** A long bone: a shaft with a knob at each end. */
  const long = (bone, a, b, r, sides = 9) => { const first = m.v.length, A = three(a), C = three(b); m.tube([0, 0.05, 0.14, 0.3, 0.5, 0.7, 0.86, 0.95, 1].map((u, i) => ({ p: lerp(A, C, u), r: r * [0.5, 1.45, 1.3, 0.85, 0.75, 0.85, 1.25, 1.4, 0.5][i] })), sides, ivory, BARE, () => code(bone)); place(first); };
  const knob = (bone, p, r) => { const first = m.v.length; ball(m, three(p), r, ivory, BARE, code(bone), 6, 8); place(first); };
  /** Vertebrae along a line, each with its spine standing up. */
  const spine = (bone, a, b, n, r, tall) => { for (let i = 0; i < n; i++) { const p = lerp(three(a), three(b), (i + 0.5) / n); knob(bone, p, [r * 1.1, r, r * 1.2]); if (tall > 0) long(bone, p, [p[0] - tall * 0.35, p[1] + tall, 0], r * 0.35, 5); } };
  const top = plan.back - (plan.swim ? g * 0.75 : 0.075), hip = plan.swim ? top : plan.croup - 0.08, r = 0.02 * Math.sqrt(plan.leg);
  spine(B.pelvis, [-h * 0.95, hip - g * 0.1], [-h * 0.4, top], 5, r, 0.03); spine(B.loin, [-h * 0.4, top], [0, top], 6, r, 0.05); spine(B.ribs, [0, top], [h * 0.34, top], 5, r, 0.06 + plan.hump * 0.4); spine(B.chest, [h * 0.34, top], [s.spine[0][0], s.spine[0][1]], 6, r, 0.07 + plan.hump * 0.8);
  [B.neck, B.crest, B.throat].forEach((bone, i) => spine(bone, s.spine[i], s.spine[i + 1], 3, r, 0.02));
  [s.dock, ...s.tail].slice(0, 3).forEach((p, i) => spine([B.dock, B.tail, B.tuft][i], p, s.tail[i], 6, r * (0.85 - i * 0.22), plan.tailThick || plan.swim ? 0.03 : 0));
  // Ribs curve down and back from the spine to the breastbone.
  const ribs = 13;
  for (let i = 0; i < ribs; i++) for (const side of [-1, 1]) {
    const u = i / (ribs - 1), x = h * 0.72 - u * h * 0.92, bone = x > h * 0.34 ? B.chest : x > 0 ? B.ribs : B.loin, deep = g * 1.6 * Math.sin(Math.PI * (0.32 + 0.5 * (1 - u))), wide = g * (plan.broad ?? 0.8) * 0.78, first = m.v.length;
    m.tube(Array.from({ length: 9 }, (_, j) => { const a = (j / 8) * Math.PI * (u < 0.6 ? 0.92 : 0.7); return { p: [x - Math.sin(a * 0.5) * 0.1, top - (deep * (1 - Math.cos(a))) / 2, side * wide * Math.sin(a)], r: 0.0075 }; }), 5, ivory, BARE, () => code(bone)); place(first);
  }
  long(B.chest, [h * 0.78, top - g * 0.95], [h * 0.1, top - g * 1.55], 0.014, 6);
  // Hips and shoulder blades.
  if (s.legs.length) for (const z of [-1, 1]) { long(B.pelvis, [-h * 0.42, hip, z * g * 0.3], [s.legs[0].at[0][0], s.legs[0].at[0][1], z * Math.abs(s.legs[0].z)], 0.026); long(B.pelvis, [s.legs[0].at[0][0], s.legs[0].at[0][1], z * Math.abs(s.legs[0].z)], [-h * 0.92, plan.croup - g * 0.62, z * g * 0.26], 0.02); }
  s.legs.forEach((leg, i) => {
    const at = BONES.length + i * LEG_BONES, J = leg.at.map((p) => [...p, leg.z]), t = plan.leg;
    if (leg.body === B.chest) { const first = m.v.length; m.tube([{ p: [s.blade[0] - 0.03, s.blade[1] - 0.05, leg.z * 0.75], r: 0.05 }, { p: lerp([s.blade[0], s.blade[1] - 0.05, leg.z * 0.75], J[0], 0.5), r: 0.036 }, { p: J[0], r: 0.018 }], 4, ivory, BARE, () => code(leg.z < 0 ? B.bladeLeft : B.bladeRight)); place(first); }
    long(at, J[0], J[1], 0.0215 * t); long(at + 1, J[1], J[2], 0.018 * t); long(at + 2, J[2], J[3], 0.0145 * t); long(at + 3, J[3], J[4], 0.0125 * t, 7); long(at + 4, J[4], [J[5][0], J[5][1] + 0.01, leg.z], 0.011 * t, 7);
    if (!leg.fore) { knob(at, [J[1][0] + 0.02, J[1][1], leg.z], [0.017 * t, 0.02 * t, 0.017 * t]); long(at + 2, J[2], [J[2][0] - 0.05 * Math.sqrt(t), J[2][1] + 0.035, leg.z], 0.014 * t, 6); } else long(at + 1, J[1], [J[1][0] - 0.045 * Math.sqrt(t), J[1][1] + 0.035, leg.z], 0.013 * t, 6);
  });
  s.arms.forEach((arm, i) => { const at = BONES.length + (s.legs.length + i) * LEG_BONES; for (let j = 0; j < 5; j++) long(at + j, [...arm.at[j], arm.z], [...arm.at[j + 1], arm.z], 0.016 - j * 0.0024, 7); });
  if (s.wing) for (const [i, out] of [-1, 1].entries()) for (let j = 0; j < 3; j++) long(WINGS + i * WING_BONES + j, [s.wing[j][0], s.wing[j][1], s.wing[j][2] * out], [s.wing[j + 1][0], s.wing[j + 1][1], s.wing[j + 1][2] * out], 0.016 - j * 0.004, 8);
  // Skull: brain case, the bridge of the nose, cheek arches and the jaw. The rings are the eye sockets.
  const on = (f, up, z = 0) => [...s.along(f, up * k), z * k], shape = (bone, list) => { const first = m.v.length; m.tube(list, 12, ivory, BARE, () => code(bone)); place(first); };
  shape(B.head, [{ p: on(-0.12, 0.1), r: k * 0.24 }, { p: on(0.08, 0.2), r: k * 0.56 }, { p: on(0.3, 0.2), r: k * 0.52 }, { p: on(0.5, 0.1), r: k * 0.32 }, { p: on(0.8, 0.02), r: k * 0.24 }, { p: on(0.98, 0), r: k * 0.13 }]);
  for (const z of [-1, 1]) { long(B.head, on(0.1, -0.1, z * 0.55), on(0.48, -0.1, z * 0.34), k * 0.08, 6); long(B.jaw, on(0.08, -0.32, z * 0.4), on(0.95, -0.42, z * 0.1), k * 0.1, 7); }
  for (const e of eyesOf(plan, s)) for (const z of e.middle ? [0] : [-1, 1]) { const c = [e.root[0], e.root[1], e.root[2] * z], first = m.v.length; m.tube(Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return { p: [c[0] + Math.cos(a) * e.size * 1.15, c[1] + Math.sin(a) * e.size * 1.15, c[2] * 1.05], r: k * 0.045 }; }), 5, ivory, BARE, () => code(B.head)); place(first); }
  return m.done();
}

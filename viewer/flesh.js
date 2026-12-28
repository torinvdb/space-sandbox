// The flesh of an animal: smooth lofts through the outlines in sim/anatomy.js for the trunk, neck,
// head and each part of a leg, rounded cones for toes, hooves and arms, and swells where muscles
// stand out or the skin sinks between them. surface.js melts them into one skin. All of it is in the
// rest space of sim/gait.js, and every size comes from the body plan (see sim/genome.js).
import { BUILDS, HEADS, LEGS_OF, SPINDLES, buildOf } from './sim/anatomy.js';
import { BONES, LEG_BONES, WING_BONES, WINGS } from './sim/gait.js';
import { loft, partDistance, swell } from './sim/surface.js';

const clamp = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const B = Object.fromEntries(BONES.map((name, i) => [name, i]));

/** The top of a head, f of the way from the back of the skull to the nose, in units of plan.skull. */
export function topOf(plan, f) { const rows = HEADS[headOf(plan)].skull; if (!rows) return 0.5; const i = Math.max(0, Math.min(rows.length - 2, rows.findIndex((r) => r[0] > f) - 1)), [a, b] = [rows[i], rows[i + 1]]; return lerp(a[1], b[1], clamp((f - a[0]) / (b[0] - a[0]))); }

// Where a horn stands: place along the head, how far out from the middle, and how far below the top of the head.
const SEATS = { spikes: [0.17, 0.32, 0.06], curved: [0.14, 0.34, 0.06], branched: [0.1, 0.34, 0.08], short: [0.08, 0.66, 0.34], wide: [0.05, 0.5, 0.12], ram: [0.12, 0.42, 0.08], nose: [0.87, 0, 0.1], crown: [0.06, 0.4, 0.14], knobs: [0.12, 0.3, 0.06] };
/** The lines the horns of one side follow, on the right. The first point of a horn is inside the skull and the second at its skin. */
export function hornLines(plan, s) {
  const k = plan.skull, h = plan.horn, heavy = plan.girth > 0.25, [f, side, low] = SEATS[plan.horns], up = (topOf(plan, f) - low) * k, root = [...s.along(f, up), side * k], deep = [...s.along(f + (heavy ? 0.02 : 0.04), k * 0.1), side * k * (heavy ? 0.3 : 0.55)], tip = (x, y, z) => [root[0] + x * h, root[1] + y * h, root[2] + z * h];
  // A buffalo's horns meet over the forehead in a broad boss.
  if (plan.horns === 'wide') { deep[0] = root[0] - 0.01; deep[1] = root[1] + k * 0.02; deep[2] = k * 0.12; }
  const one = (thick, ringed, ...points) => ({ thick, ringed, points: [deep, root, ...points] }), tine = (thick, ...points) => ({ thick, ringed: false, points });
  if (plan.horns === 'spikes') return [one(0.022, true, tip(-0.12, 0.3, 0.08), tip(-0.3, 0.62, 0.2), tip(-0.3, 0.98, 0.16))];
  if (plan.horns === 'curved') return [one(0.027, true, tip(-0.12, 0.3, 0.1), tip(-0.36, 0.56, 0.24), tip(-0.62, 0.7, 0.42), tip(-0.8, 0.92, 0.5))];
  if (plan.horns === 'short') return [one(0.036, false, tip(-0.06, 0.02, 0.36), tip(-0.06, 0.3, 0.62), tip(-0.02, 0.66, 0.66), tip(0.02, 0.94, 0.5))];
  if (plan.horns === 'wide') return [one(0.056, false, tip(-0.04, -0.2, 0.3), tip(-0.1, -0.34, 0.7), tip(-0.1, -0.1, 1.06), tip(-0.16, 0.34, 1))];
  if (plan.horns === 'ram') return [one(0.045, true, tip(-0.3, 0.2, 0.2), tip(-0.66, -0.06, 0.4), tip(-0.62, -0.5, 0.56), tip(-0.2, -0.62, 0.68), tip(0.06, -0.3, 0.78))];
  if (plan.horns === 'knobs') return [{ ...one(0.0135, false, tip(-0.18, 0.5, 0.06), tip(-0.34, 1, 0.12)), blunt: true }];
  // Two horns in the middle of the snout, the front one long and swept back.
  if (plan.horns === 'nose') { const r2 = [...s.along(0.63, (topOf(plan, 0.63) - 0.1) * k), 0]; return [{ ...one(k * 0.36, false, tip(0.2, 0.34, 0), tip(0.26, 0.7, 0), tip(0.16, 1.02, 0)), middle: true }, { thick: k * 0.3, ringed: false, middle: true, points: [[...s.along(0.63, 0), 0], r2, [r2[0] + 0.16 * h, r2[1] + 0.2 * h, 0], [r2[0] + 0.2 * h, r2[1] + 0.42 * h, 0]] }]; }
  // A crown of horns sweeps back in an arch.
  if (plan.horns === 'crown') return [
    one(0.024, true, tip(-0.28, 0.32, 0.14), tip(-0.62, 0.56, 0.24), tip(-1, 0.66, 0.22)),
    one(0.016, true, tip(-0.34, 0.14, 0.28), tip(-0.68, 0.24, 0.44), tip(-0.92, 0.2, 0.5)),
    one(0.012, false, tip(-0.26, -0.06, 0.32), tip(-0.52, -0.1, 0.5)),
  ];
  // Antlers of a red stag: a beam that sweeps back, out and up, two tines low in front, one half way and a crown.
  return [one(0.0205, false, tip(-0.18, 0.18, 0.18), tip(-0.36, 0.46, 0.4), tip(-0.38, 0.8, 0.54), tip(-0.24, 1.1, 0.54)),
    tine(0.0125, tip(-0.05, 0.05, 0.04), tip(0.14, 0.08, 0.14), tip(0.3, 0.26, 0.17)), tine(0.0115, tip(-0.13, 0.13, 0.13), tip(0.06, 0.2, 0.25), tip(0.19, 0.38, 0.28)),
    tine(0.012, tip(-0.35, 0.45, 0.39), tip(-0.17, 0.52, 0.52), tip(-0.05, 0.72, 0.56)), tine(0.0105, tip(-0.38, 0.79, 0.54), tip(-0.5, 0.96, 0.64), tip(-0.52, 1.16, 0.68)), tine(0.0095, tip(-0.34, 0.92, 0.54), tip(-0.28, 1.08, 0.42), tip(-0.3, 1.22, 0.36))];
}

/** The kind of head, feet and build a plan has. */
export const headOf = (plan) => plan.head ?? (plan.hunter ? (plan.style === 'ambush' ? 'feline' : 'canine') : plan.girth > 0.25 ? 'ox' : 'deer');
export const feetOf = (plan) => plan.feet ?? (plan.hunter ? 'paw' : 'hoof');
export const shapeOf = (plan) => plan.build ?? buildOf({ ...plan, foot: feetOf(plan), head: headOf(plan) });

/** The toes of a foot that has them, from the inner to the outer: where each knuckle and tip is. out is the side of the body. */
export function toesOf(plan, leg) {
  const t = plan.leg, J = leg.at, out = Math.sign(leg.z), feet = feetOf(plan), build = shapeOf(plan);
  if (feet === 'talon') {
    const L = plan.foot + 0.05 * t, x = J[4][0] - 0.01, set = build === 'bird' && plan.skin === 'feathers' && !(plan.wings?.span > 2.2) ? [[0, 1.25, 1.35], [0.5, 0.78, 1]] : [[-0.4, 0.82, 1], [0, 1, 1], [0.4, 0.88, 1], [Math.PI, 0.45, 0.8]];
    return set.map(([turn, long, thick]) => { const c = Math.cos(turn), n = Math.sin(turn) * out; return { back: turn > 3, root: [x, 0.03, leg.z], mid: [x + c * L * long * 0.5, 0.026 * thick, leg.z + n * L * long * 0.5], tip: [x + c * L * long, 0.013 * thick, leg.z + n * L * long], way: [c, 0, n], r: 0.0145 * t * thick }; });
  }
  const long = build === 'crocodile' ? 0.05 * t : 0, spread = build === 'crocodile' ? 0.024 : 0.0168;
  return [[-1.5, 0.02], [-0.5, 0], [0.5, 0], [1.5, 0.02]].map(([w, short]) => {
    const z = w * spread * t, turn = long ? w * 0.28 : 0, k = [J[4][0] - short * 0.6 * t ** 0.5 + 0.004, long ? 0.026 : 0.034 * t ** 0.35, leg.z + z];
    return { back: false, root: [J[3][0] + 0.004, J[3][1] - 0.002, leg.z + z * 0.62], mid: k, tip: [J[5][0] - short * t ** 0.5 - 0.01 + long * Math.cos(turn), 0.016 * t ** 0.35, leg.z + z * 1.06 + long * Math.sin(turn)], way: [Math.cos(turn), 0, Math.sin(turn)], r: 0.0162 * t };
  });
}

/** The parts and swells a body is made of, in rest space. least is the thinnest the grid can show. */
export function flesh(s, least) {
  const { plan, along } = s, h = plan.length / 2, g = plan.girth, t = plan.leg, back = plan.back, hump = plan.hump, head = HEADS[headOf(plan)], feet = feetOf(plan), shape = shapeOf(plan), build = BUILDS[shape], legs = LEGS_OF[build.legs], cones = [], swells = [];
  let round = 0.03;
  const big = (v) => Math.max(v, least), three = (p) => (p.length < 3 ? [...p, 0] : p);
  const add = (bone, a, b, ra, rb, flat = 1) => cones.push({ bone, melt: round, a: three(a), b: three(b), ra: big(ra), rb: big(rb), flat });
  const both = (bone, a, b, ra, rb, flat) => { for (const z of [-1, 1]) add(bone, [a[0], a[1], a[2] * z], [b[0], b[1], b[2] * z], ra, rb, flat); };
  const sweep = (rows, steps) => cones.push(loft(rows.map((o) => ({ ...o, p: three(o.p), up: big(o.up), down: big(o.down), wide: big(o.wide) })), round, steps));
  const broad = plan.broad ?? 0.84, tuck = (plan.tuck ?? build.tuck) - build.tuck, line = (u) => (u < 0.3 ? plan.croup + (back - plan.croup) * (u / 0.3) : back);
  if (plan.swim) swimmer(s, sweep, add, swells);
  else {
    // The trunk from the seat bones to the breast.
    sweep(build.trunk.map(([u, top, bottom, wide, peak]) => {
      const x = -h * 0.96 + u * h * 1.86, up = line(u) + top * g + hump * 0.9 * Math.exp(-(((u - 0.72) / 0.23) ** 2)), down = back - 2 * g * (bottom - tuck * 0.55 * Math.exp(-(((u - 0.2) / 0.22) ** 2)) - tuck * 0.12 * clamp((0.7 - u) * 3)), half = (up - down) / 2;
      return { p: [x, down + half], up: half, down: half, wide: wide * g * broad, peak, keel: 2.1, mid: -0.1, bone: u < 0.24 ? B.pelvis : u < 0.44 ? B.loin : u < 0.64 ? B.ribs : B.chest };
    }), 6);
  }
  // The neck, from inside the chest to the back of the skull.
  const thick = plan.nape ?? 0.1, [n0, n1, n2, n3] = s.spine, k = plan.skull;
  if (!plan.swim) {
    round = Math.min(0.1, thick * 0.8);
    const last = build.neck.at(-1), path = [[h * 0.6, Math.min(back - g * 0.62, n0[1] - g * 0.2)], n0, n1, n2, n3, along(0.24, -0.05 * k)], bones = [B.chest, B.neck, B.crest, B.throat, B.throat, B.head];
    sweep([...build.neck, last.map((v) => v * 0.62)].map(([up, down, wide], i) => ({ p: path[i], up: up * thick, down: down * thick, wide: wide * thick * (i ? 1 : 0.9), peak: 1.8, keel: 1.9, bone: bones[i] })), 8);
  }
  // Head: the skull and upper jaw move as one, the lower jaw on its hinge.
  const at = (f, up, z = 0) => [...along(f, up * k), z * k];
  if (!plan.swim) {
    const outline = (rows, bone) => rows.map(([f, top, bottom, wide, peak = 2]) => ({ p: along(f, ((top + bottom) / 2) * k), up: ((top - bottom) / 2) * k, down: ((top - bottom) / 2) * k, wide: wide * k, peak, keel: 2.3, mid: -0.15, bone }));
    round = Math.min(0.045, k * 0.4); sweep(outline(head.skull, B.head), 5);
    round = k * 0.12; sweep(outline(head.jaw, B.jaw), 5);
    if (head.nose) { round = k * 0.08; const up = head.noseUp ?? 0.24; if (head.forms) add(B.head, at(0.95, up), at(0.99, up - 0.06), k * head.nose, k * head.nose * 0.86, 1.6); else add(B.head, at(0.955, up), at(1.005, up - 0.07), k * head.nose, k * head.nose * 0.8, 1.15); }
    for (const [bone, a, b, ra, rb, soft] of head.forms ?? []) { round = k * soft; (a[2] ? both : add)(B[bone], at(...a), at(...b), k * ra, k * rb, a[2] ? 1 : 1.2); }
    // Cheek and chewing muscle close the gap between skull and jaw, from the hinge to the corner of the mouth.
    if (!head.bill && !head.forms) { const [mf, mu] = head.mouth, z = head.jaw[1][3] * 0.62; round = k * 0.3; both(B.head, at(0.1, -0.46, z), at(Math.min(mf - 0.1, 0.5), mu - 0.1, z * 0.86), k * 0.36, k * 0.24); }
  }
  // A crocodile's eyes stand on mounds, so that they look out of the water while the head is under it.
  if (headOf(plan) === 'crocodile') { round = k * 0.16; both(B.head, at(plan.eye[0] - 0.05, 0.22, 0.42), at(plan.eye[0] + 0.03, 0.26, 0.42), k * 0.25, k * 0.22); }
  for (const e of eyesOf(plan, s)) if (e.stalk > 0) { round = 0.02; add(B.head, e.root, e.at, e.size * 0.8, e.size * 0.74); }
  // A collar of bone and skin round the root of each horn.
  if (!['none', 'wide', 'nose', 'knobs'].includes(plan.horns ?? 'none')) { const [{ points: [deep, root, next], thick: r }] = hornLines(plan, s), up = root.map((v, i) => v + (next[i] - v) * 0.09); round = 0.02; both(B.head, deep, up, r * 1.35, r * 1.08); }
  // A tail with muscle in it, as reptiles have, belongs to the skin of the body.
  if (plan.tailThick && !plan.swim) {
    const [a, b, c] = s.tail, r = plan.tailThick, flat = shape === 'crocodile', end = plan.tailEnd === 'sting' || plan.tailEnd === 'club' ? 0.16 : 0.07; round = 0.06;
    const rows = [[[-h * 0.45, plan.croup - g * 0.75], g * 0.72, B.pelvis], [[s.dock[0], s.dock[1] - g * 0.08], Math.min(r * 1.35, g * 0.72), B.dock], [a, r * 0.86, B.tail], [b, r * 0.5, B.tuft], [c, r * end, B.tuft]].reverse();
    sweep(rows.map(([p, size, bone], i) => ({ p, up: size, down: size * 0.96, wide: size * (flat ? [0.35, 0.42, 0.62, 1, 1.15][i] : 0.86) * (i > 2 ? Math.max(1, broad * 0.9) : 1), peak: flat ? 1.7 : 1.9, bone })), 8);
  }
  s.legs.forEach((leg, i) => {
    const b = BONES.length + i * LEG_BONES, out = Math.sign(leg.z), J = leg.at.map((p) => [...p, leg.z]), T = Math.pow(t, 0.72), form = leg.fore ? legs.fore : legs.hind;
    const on = (j, f, x = 0, z = 0) => [J[j][0] + (J[j + 1][0] - J[j][0]) * f + x, J[j][1] + (J[j + 1][1] - J[j][1]) * f, leg.z + z * out];
    /** One bone of the leg with its muscle. Upper parts grow less with a stout leg than lower ones do. */
    const limb = (bone, j, rows, size, zAt = () => 0, melt = 0.012) => { round = melt; sweep(rows.map(([f, front, behind, side]) => ({ p: on(j, f, 0, zAt(f)), up: front * size, down: behind * size, wide: side * size, bone })), 5); };
    if (leg.fore && shape === 'crocodile') {
      limb(b, 0, form.arm, T, (f) => -0.3 * Math.max(0, 0.45 - f), 0.06); limb(b + 1, 1, form.forearm, lerp(T, t, 0.5), undefined, 0.02);
    } else if (leg.fore) {
      const chest = leg.body === B.chest, blade = !chest ? leg.body : out < 0 ? B.bladeLeft : B.bladeRight, hi = chest ? [s.blade[0], Math.min(s.blade[1], back - g * 0.12)] : [J[0][0] - 0.02, back - g * 0.5], half = g * broad * 0.62, z = Math.max(Math.abs(leg.z), half * 0.92);
      // The shoulder blade lies flat on the ribs with a muscle either side of its ridge.
      round = 0.05;
      sweep([[0, 0.05, 0.06, 0.018, 0.66], [0.35, 0.052, 0.07, 0.03, 0.8], [0.75, 0.05, 0.066, 0.036, 0.94], [1, 0.042, 0.05, 0.034, 1], [1.12, 0.024, 0.03, 0.02, 0.98]].map(([f, front, behind, side, w]) => ({ p: [lerp(hi[0], J[0][0], f), lerp(hi[1], J[0][1], f), z * w * out], up: front * T, down: behind * T, wide: side * T, bone: blade })), 5);
      // The triceps fills the corner between the blade and the point of the elbow.
      round = 0.035;
      const elbow = [J[1][0] - 0.026 * T, J[1][1] + 0.03 * T, z * 0.94 * out];
      sweep([[[lerp(hi[0], J[0][0], 0.3) - 0.05, lerp(hi[1], J[0][1], 0.4), z * 0.84 * out], 0.03, 0.03, 0.018, blade], [[lerp(J[0][0], J[1][0], 0.45) - 0.03, lerp(J[0][1], J[1][1], 0.3), z * 0.98 * out], 0.06, 0.05, 0.036, b], [elbow, 0.032, 0.022, 0.024, b]].map(([p, front, behind, side, bone]) => ({ p, up: front * T, down: behind * T, wide: side * T, bone })), 6);
      limb(b, 0, form.arm, T, (f) => (z - Math.abs(leg.z)) * (1 - 0.3 * clamp(f)), 0.03);
      limb(b + 1, 1, form.forearm, lerp(T, t, 0.5), (f) => (z - Math.abs(leg.z)) * 0.7 * clamp(1 - f * 1.6), 0.018);
      swells.push(swell([hi[0], hi[1] - 0.03, z * 0.9], [J[0][0] - 0.02, J[0][1] + 0.05, z * 1.15], 0.05, 0.04, 0.006 * T));
      swells.push(swell([hi[0] - 0.1 * T, hi[1] - g * 0.6, z * 1.12], [elbow[0] - 0.035 * T, elbow[1] + 0.02, z * 1.05], 0.075, 0.045, -0.007));
      if (feet === 'hoof') swells.push(swell([J[2][0] - 0.02 * t, J[2][1] + 0.012, Math.abs(leg.z)], [J[2][0] - 0.022 * t, J[2][1] + 0.002, Math.abs(leg.z)], 0.018 * t, 0.018 * t, 0.007 * t));
    } else {
      const seat = [-h * 0.88, plan.croup - g * 0.8, leg.z * 0.86];
      limb(b, 0, form.thigh, T * Math.min(1.12, g / 0.2), (f) => (f < 0 ? f * 0.05 : 0), 0.05);
      // The hamstrings run from the seat bone to the back of the shank.
      round = 0.08; if (shape !== 'crocodile') add(b, seat, on(1, 0.16, -0.028 * T), Math.min(0.056 * T, g * 0.28), 0.036 * T, 0.8);
      if (s.pairs > 1 && shape !== 'crocodile') { const flank = [-h * 0.3, back - g * (1.5 - (plan.tuck ?? 0) * 0.8), leg.z * 0.7], knee = [J[1][0] + 0.004, J[1][1] + 0.05, leg.z * 0.88], turn = flank.map((v, i) => lerp(v, knee[i], 0.4)); round = 0.05; add(B.loin, flank, turn, 0.026, 0.024, 0.5); add(b, turn, knee, 0.024, 0.026, 0.5); }
      limb(b + 1, 1, form.shank, lerp(T, t, 0.5), undefined, 0.022);
      // The tendon of the heel stands clear of the bone and ends on the point of the hock.
      const heel = [J[2][0] - (feet === 'talon' ? 0.012 : 0.036) * Math.sqrt(t), J[2][1] + (feet === 'talon' ? 0.004 : 0.022) * Math.sqrt(t), leg.z];
      round = 0.026; add(b + 1, on(1, 0.42, -0.02 * T), heel, 0.016 * T, 0.0115 * t, 0.9); add(b + 2, heel, on(2, 0.16, -0.012 * t), 0.0155 * t, 0.013 * t, 0.86);
      const wide = g * broad;
      if (s.pairs > 1) { swells.push(swell([-h * 0.3, plan.croup - g * 0.62, wide * 0.78], [-h * 0.14, back - g * 1.1, wide * 0.86], 0.1, 0.09, -0.01 * (1 + tuck))); if (feet === 'hoof') swells.push(swell([-h * 0.42, plan.croup - g * 0.2, wide * 0.58], [-h * 0.48, plan.croup - g * 0.28, wide * 0.6], 0.07, 0.06, 0.006)); }
      swells.push(swell([seat[0] + 0.05, seat[1] - 0.02, Math.abs(leg.z) * 1.4], [J[1][0] - 0.075 * T, J[1][1] + 0.03, Math.abs(leg.z) * 1.4], 0.05, 0.045, -0.004));
    }
    limb(b + 2, 2, form.cannon, t);
    foot(b, leg, J, on);
  });
  /** Toes, hooves or a column. */
  function foot(b, leg, J, on) {
    round = 0.01;
    if (feet === 'paw' || feet === 'talon') {
      const bird = feet === 'talon', wide = bird ? 0.02 : 0.026; add(b + 3, J[3], [J[4][0] - 0.012, bird ? 0.032 : 0.028 * t ** 0.4, leg.z], (bird ? 0.021 : 0.025) * t, wide * t, bird ? 1 : 1.2);
      round = 0.007; for (const o of toesOf(plan, leg)) { const end = o.back ? b + 3 : b + 4; if (!bird) add(b + 3, o.root, o.mid, o.r * 0.95, o.r * 1.06); else add(end, o.root, o.mid, o.r * 1.1, o.r * 0.9); add(end, o.mid, o.tip, o.r * (bird ? 0.9 : 1.06), o.r * (bird ? 0.68 : 0.82)); }
    } else if (feet === 'pad') {
      sweep([[[J[3][0], J[3][1] + 0.01, leg.z], 0.031, 0.031, 0.031, b + 3], [[J[4][0] + 0.002, 0.045, leg.z], 0.034, 0.034, 0.034, b + 3], [[J[4][0] + 0.004, 0.018, leg.z], 0.04, 0.036, 0.038, b + 4], [[J[4][0] + 0.004, 0, leg.z], 0.039, 0.035, 0.037, b + 4]].map(([p, front, behind, side, bone]) => ({ p, up: front * t, down: behind * t, wide: side * t, bone })), 4);
    } else if (feet === 'point') {
      add(b + 3, J[3], J[4], 0.016 * t, 0.012 * t); add(b + 4, J[4], [J[5][0] - plan.foot * 0.5, 0.004, leg.z], 0.0125 * t, 0.004);
    } else {
      sweep([[-0.12, 0.018, 0.024, 0.0185], [0.05, 0.0195, 0.026, 0.02], [0.45, 0.016, 0.0185, 0.0165], [0.85, 0.0185, 0.0175, 0.0195], [1.05, 0.0205, 0.018, 0.021]].map(([f, front, behind, side]) => ({ p: on(3, f), up: front * t, down: behind * t, wide: side * t, bone: b + 3 })), 4);
      const size = 0.55 + 0.45 * t, hoof = (z, wide) => sweep([[plan.sole + 0.006, 0, 0.0215, 0.0185, 0.9], [plan.sole * 0.5, 0.006, 0.03, 0.0205, 1.05], [0.004, 0.012, 0.0385, 0.0215, 1.16], [0, 0.012, 0.0385, 0.0215, 1.16]].map(([y, x, front, behind, w]) => ({ p: [J[4][0] + x * size, y, leg.z + z], up: front * size, down: behind * size, wide: wide * w * t, peak: 1.7, bone: b + 4 })), 4);
      round = 0.004;
      if (build.single) hoof(0, 0.0235);
      else for (const w of [-1, 1]) { hoof(w * 0.0118 * t, 0.0112); add(b + 3, on(3, 0.12, -0.021 * t, w * 0.01 * t), on(3, 0.42, -0.0235 * t, w * 0.0115 * t), 0.0075 * t, 0.006 * t); }
    }
  }
  // Arms: shoulder, biceps and triceps, forearm, palm and three fingers.
  s.arms.forEach((arm, i) => {
    const b = BONES.length + (s.legs.length + i) * LEG_BONES, J = arm.at.map((p) => [...p, arm.z]), w = (plan.armLong ?? 0.4) * 0.115;
    const mid = (j, f, x = 0) => [J[j][0] + (J[j + 1][0] - J[j][0]) * f + x, J[j][1] + (J[j + 1][1] - J[j][1]) * f, arm.z];
    round = 0.02;
    add(B.chest, [J[0][0] - 0.05, J[0][1] + 0.05, arm.z * 0.7], J[0], w * 1.3, w * 1.25, 0.8);
    add(b, J[0], J[1], w * 1.15, w * 0.72); add(b, mid(0, 0.25, -w * 0.6), mid(0, 0.95, -w * 0.3), w * 0.75, w * 0.5);
    add(b + 1, J[1], mid(1, 0.4), w * 0.78, w * 0.72); add(b + 1, mid(1, 0.4), J[2], w * 0.72, w * 0.42);
    round = 0.01; add(b + 2, J[2], J[3], w * 0.44, w * 0.5, 1.2);
    for (const f of [-1, 0, 1]) { const z = f * w * 0.55; add(b + 3, [J[3][0], J[3][1], arm.z + z], [J[4][0], J[4][1], arm.z + z * 1.25], w * 0.26, w * 0.2); add(b + 4, [J[4][0], J[4][1], arm.z + z * 1.25], [J[5][0], J[5][1], arm.z + z * 1.3], w * 0.2, w * 0.1); }
  });
  // The arm of a wing. Its sheet is laid on later.
  if (s.wing) for (const [i, out] of [-1, 1].entries()) {
    const b = WINGS + i * WING_BONES, J = s.wing.map(([x, y, z]) => [x, y, z * out]), w = Math.max(0.012, Math.sqrt(plan.wings.span) * 0.022) * (plan.swim ? 0.7 : 1);
    round = 0.03; add(B.chest, [J[0][0], J[0][1] - (plan.swim ? 0 : g * 0.2), J[0][2] * 0.6], J[0], w * 2.2, w * 1.9);
    round = 0.015; add(b, J[0], J[1], w * 1.7, w); add(b + 1, J[1], J[2], w * 1.05, w * 0.62); add(b + 2, J[2], [J[2][0] + (J[3][0] - J[2][0]) * 0.75, J[2][1], J[2][2] + (J[3][2] - J[2][2]) * 0.75], w * 0.6, w * 0.24);
  }
  // The modelling of the face: brows, cheek arches, chewing muscles, hollows of the temples and eyes, and nostrils.
  if (!plan.swim) {
    const reach = (p) => { let z = 0.5; while (z > 0 && !cones.some((c) => partDistance(c, p[0], p[1], z) < 0)) z -= 0.004; return [p[0], p[1], z]; }, eyes = !plan.eyes || plan.eyes.count > 1, [ef, eu] = plan.eye ?? head.eye;
    const model = (a, b, ra, rb, by) => swells.push(swell(reach(at(...a)), reach(at(...b)), ra * k, rb * k, by * k));
    for (const [a, b, ra, rb, by] of head.folds ?? []) model(a, b, ra, rb, by);
    if (eyes && !head.folds) { model([ef + 0.01, eu], [ef + 0.01, eu], 0.36, 0.36, -0.1); model([ef - 0.1, eu + 0.26], [ef + 0.07, eu + 0.27], 0.22, 0.18, head.brow); model([ef - 0.2, eu - 0.42], [ef + 0.14, eu - 0.42], 0.2, 0.16, head.cheek); model([ef - 0.17, eu + 0.02], [ef - 0.17, eu + 0.02], 0.24, 0.24, -0.07); }
    if (head.bulk) model([0.14, -0.6], [0.28, -0.72], 0.4, 0.34, head.bulk);
    if (!head.folds) model([head.mouth[0] - 0.05, head.mouth[1] + 0.02], [head.mouth[0] + 0.2, head.mouth[1] + 0.06], 0.14, 0.12, -0.03);
    if (head.nostril) { const [f, up, z] = head.nostril; if (head.forms) swells.push(swell(at(f + 0.01, up, z), at(f - 0.02, up - 0.06, z + 0.06), 0.09 * k, 0.07 * k, -0.07 * k)); else swells.push(swell(at(f, up, z), at(f + 0.02, up - 0.04, z), 0.15 * k, 0.12 * k, -0.13 * k), swell(at(f - 0.05, up + 0.12, z), at(f + 0.03, up + 0.12, z), 0.16 * k, 0.13 * k, 0.05 * k)); }
  }
  return { parts: cones, swells };
}


/** A body that swims: one spindle from the root of the tail fin to the snout, with the lower jaw let into it. */
function swimmer({ plan, dock, tail, poll, nose }, sweep, add, swells) {
  const g = plan.girth, y = plan.back - g, flat = plan.broad ?? 0.9, whale = plan.swim === 'fluke', from = tail[1][0], to = nose[0], h = plan.length / 2, rows = SPINDLES[whale ? 'whale' : 'shark'];
  const boneAt = (x) => (x < tail[0][0] ? B.tail : x < dock[0] ? B.dock : x < -h * 0.4 ? B.pelvis : x < 0 ? B.loin : x < h * 0.34 ? B.ribs : x < h * 0.8 ? B.chest : x < poll[0] ? B.throat : B.head);
  sweep(rows.map(([u, up, down, wide]) => { const x = lerp(from, to, u), half = ((up + down) / 2) * g; return { p: [x, y + ((up - down) / 2) * g], up: half, down: half, wide: wide * g * flat, keel: 2.1, bone: boneAt(x) }; }), 6);
  const row = (u, top, bottom, wide) => ({ p: [lerp(from, to, u), y + ((top + bottom) / 2) * g], up: ((top - bottom) / 2) * g, down: ((top - bottom) / 2) * g, wide: wide * g * flat, bone: B.jaw });
  if (whale) sweep([row(0.87, -0.3, -0.62, 0.5), row(0.91, -0.3, -0.5, 0.36), row(0.945, -0.2, -0.36, 0.22), row(0.98, -0.16, -0.27, 0.15), row(1.004, -0.13, -0.2, 0.07)], 5);
  else sweep([row(0.85, -0.42, -0.72, 0.5), row(0.89, -0.36, -0.6, 0.44), row(0.925, -0.3, -0.45, 0.3), row(0.94, -0.28, -0.36, 0.14)], 5);
  const line = (a, b, r, by) => swells.push(swell([lerp(from, to, a[0]), y + a[1] * g, a[2] * g * flat], [lerp(from, to, b[0]), y + b[1] * g, b[2] * g * flat], r * g, r * g, by * g));
  if (whale) line([0.87, -0.24, 0.56], [0.99, -0.14, 0.12], 0.05, -0.035); else line([0.87, -0.4, 0.56], [0.945, -0.32, 0.14], 0.06, -0.05);
}

/** Every eye on the right side and in the middle of the head: where it sits, its size, and the stalk it stands on. plan.eyes holds count, size, spread and stalk. */
export function eyesOf(plan, s) {
  const k = plan.skull, cat = plan.style === 'ambush', e = plan.eyes ?? { count: 2 }, size = e.size ? e.size * k : k * (cat ? 0.128 : plan.hunter ? 0.135 : plan.girth > 0.25 ? 0.15 : 0.2), list = [];
  const pairs = Math.floor(e.count / 2), stalk = (e.stalk ?? 0) * k;
  for (let i = 0; i < pairs; i++) {
    const back = i * 0.17, up = i * (i % 2 ? 0.16 : -0.1), root = [...s.along(plan.eye[0] - back, k * (plan.eye[1] + up)), k * (headOf(plan) === 'feline' ? 0.4 : 0.42)], own = size * (1 - 0.18 * i);
    list.push({ root, at: stalk ? [root[0] + stalk * 0.25, root[1] + stalk, root[2] + stalk * 0.5] : root, size: own, stalk, middle: false });
  }
  if (e.count % 2) { const root = [...s.along(plan.eye[0] + 0.02, k * (plan.eye[1] + 0.28)), 0]; list.push({ root, at: stalk ? [root[0] + stalk * 0.2, root[1] + stalk * 1.1, 0] : root, size: size * (e.count === 1 ? 1.9 : 1), stalk, middle: true }); }
  return list;
}

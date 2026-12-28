// The flesh of an animal: rounded cones laid where bones, muscles and tendons lie under the skin.
// surface.js melts them into one skin. All of it is in the rest space of sim/gait.js, and every
// size comes from the body plan (see beasts.js and sim/genome.js).
import { BONES, LEG_BONES, WING_BONES, WINGS } from './sim/gait.js';

const clamp = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const B = Object.fromEntries(BONES.map((name, i) => [name, i]));

/** The lines the horns of one side follow, on the right. The first point of a horn is inside the skull and the second at its skin. */
export function hornLines(plan, s) {
  const k = plan.skull, h = plan.horn, heavy = plan.girth > 0.25, seat = { spikes: [0.17, 0.62, 0.34], curved: [0.14, 0.64, 0.34], branched: [0.13, 0.64, 0.36], short: [0.07, 0.52, 0.66], wide: [0.05, 0.62, 0.5], ram: [0.12, 0.6, 0.42], nose: [0.8, 0.34, 0], crown: [0.12, 0.7, 0.4] }[plan.horns];
  const root = [...s.along(seat[0], k * seat[1]), seat[2] * k], deep = [...s.along(seat[0] + (heavy ? 0.02 : 0.04), k * 0.1), seat[2] * k * (heavy ? 0.3 : 0.55)], tip = (x, y, z) => [root[0] + x * h, root[1] + y * h, root[2] + z * h];
  // A buffalo's horns meet over the forehead in a broad boss.
  if (plan.horns === 'wide') { deep[0] = root[0] - 0.01; deep[1] = root[1] + k * 0.02; deep[2] = k * 0.12; }
  const one = (thick, ringed, ...points) => ({ thick, ringed, points: [deep, root, ...points] }), tine = (thick, ...points) => ({ thick, ringed: false, points });
  if (plan.horns === 'spikes') return [one(0.024, true, tip(-0.1, 0.32, 0.06), tip(-0.22, 0.66, 0.13), tip(-0.26, 1, 0.2))];
  if (plan.horns === 'curved') return [one(0.027, true, tip(-0.12, 0.3, 0.1), tip(-0.36, 0.56, 0.24), tip(-0.62, 0.7, 0.42), tip(-0.8, 0.92, 0.5))];
  if (plan.horns === 'short') return [one(0.036, false, tip(-0.05, 0.06, 0.26), tip(-0.04, 0.26, 0.46), tip(0, 0.52, 0.5), tip(0, 0.74, 0.4))];
  if (plan.horns === 'wide') return [one(0.056, false, tip(-0.1, -0.05, 0.32), tip(-0.14, 0.0, 0.68), tip(-0.1, 0.24, 0.98), tip(-0.12, 0.6, 0.94))];
  if (plan.horns === 'ram') return [one(0.045, true, tip(-0.3, 0.2, 0.2), tip(-0.66, -0.06, 0.4), tip(-0.62, -0.5, 0.56), tip(-0.2, -0.62, 0.68), tip(0.06, -0.3, 0.78))];
  // One horn in the middle of the snout, and a crown of straight ones.
  if (plan.horns === 'nose') return [{ ...one(k * 0.42, false, tip(0.12, 0.4, 0), tip(0.02, 1, 0)), middle: true }];
  // A dragon's crown of horns sweeps gracefully backward in an arch rather than stiff straight spikes.
  if (plan.horns === 'crown') return [
    one(0.022, true, tip(-0.28, 0.38, 0.14), tip(-0.62, 0.72, 0.24), tip(-0.96, 0.92, 0.22)),
    one(0.015, true, tip(-0.34, 0.24, 0.28), tip(-0.7, 0.44, 0.48), tip(-0.95, 0.52, 0.56)),
    one(0.012, false, tip(-0.28, 0.08, 0.34), tip(-0.56, 0.14, 0.54)),
  ];
  return [one(0.02, false, tip(-0.14, 0.26, 0.16), tip(-0.3, 0.54, 0.36), tip(-0.25, 0.92, 0.5), tip(0, 1.27, 0.45)),
    tine(0.012, tip(-0.05, 0.08, 0.05), tip(0.15, 0.24, 0.12), tip(0.3, 0.46, 0.14)), tine(0.011, tip(-0.3, 0.54, 0.36), tip(-0.02, 0.7, 0.46), tip(0.14, 0.92, 0.52)), tine(0.0095, tip(-0.26, 0.86, 0.48), tip(-0.4, 1.08, 0.58), tip(-0.42, 1.28, 0.62))];
}

// Outlines of heads from the back of the skull (0) to the tip of the nose (1): place, top, bottom and half width, in
// units of plan.skull. Drawn after the skulls and living heads in Goldfinger, Animal Anatomy for Artists (2004).
const HEADS = {
  canine: { skull: [[-0.14, 0.44, -0.58, 0.54], [0.06, 0.82, -0.56, 0.8], [0.24, 0.84, -0.44, 0.76], [0.38, 0.58, -0.34, 0.54], [0.54, 0.36, -0.3, 0.38], [0.78, 0.31, -0.27, 0.3], [0.98, 0.24, -0.18, 0.23]], jaw: [[0.06, -0.22, -0.82, 0.52], [0.28, -0.32, -0.78, 0.44], [0.58, -0.26, -0.62, 0.29], [0.92, -0.18, -0.44, 0.2]] },
  feline: { skull: [[-0.14, 0.54, -0.64, 0.7], [0.1, 0.94, -0.62, 0.94], [0.34, 0.96, -0.5, 0.9], [0.5, 0.82, -0.46, 0.72], [0.68, 0.62, -0.44, 0.52], [0.94, 0.46, -0.42, 0.44]], jaw: [[0.08, -0.24, -0.92, 0.7], [0.36, -0.24, -0.9, 0.64], [0.66, -0.22, -0.78, 0.56], [0.89, -0.22, -0.74, 0.48]] },
  deer: { skull: [[-0.1, 0.56, -0.68, 0.56], [0.08, 0.92, -0.62, 0.76], [0.27, 0.92, -0.52, 0.78], [0.44, 0.64, -0.46, 0.54], [0.66, 0.46, -0.42, 0.4], [0.88, 0.38, -0.32, 0.36], [1.0, 0.16, -0.18, 0.3]], jaw: [[0.07, -0.28, -1.2, 0.42], [0.24, -0.4, -1.1, 0.36], [0.48, -0.36, -0.82, 0.26], [0.74, -0.28, -0.62, 0.23], [0.96, -0.18, -0.44, 0.24]] },
  ox: { skull: [[-0.08, 0.52, -0.7, 0.74], [0.1, 0.78, -0.62, 0.92], [0.3, 0.74, -0.54, 0.88], [0.5, 0.58, -0.48, 0.66], [0.7, 0.52, -0.44, 0.58], [0.88, 0.5, -0.4, 0.64], [1.0, 0.26, -0.26, 0.54]], jaw: [[0.08, -0.28, -1.06, 0.52], [0.3, -0.4, -1.0, 0.46], [0.62, -0.36, -0.78, 0.38], [0.92, -0.24, -0.64, 0.46]] },
  reptile: { skull: [[-0.14, 0.52, -0.36, 0.76], [0.08, 0.86, -0.34, 1.02], [0.28, 0.84, -0.3, 0.92], [0.48, 0.56, -0.26, 0.68], [0.74, 0.44, -0.22, 0.52], [0.98, 0.32, -0.14, 0.38]], jaw: [[0.0, -0.18, -0.66, 0.86], [0.28, -0.22, -0.64, 0.78], [0.62, -0.2, -0.48, 0.54], [0.95, -0.15, -0.34, 0.36]] },
  beak: { skull: [[-0.1, 0.52, -0.62, 0.62], [0.12, 0.86, -0.6, 0.8], [0.32, 0.8, -0.42, 0.68], [0.46, 0.5, -0.22, 0.42], [0.72, 0.42, -0.14, 0.27], [0.92, 0.2, -0.2, 0.13], [1.0, -0.12, -0.34, 0.05]], jaw: [[0.08, -0.4, -0.74, 0.5], [0.36, -0.3, -0.56, 0.42], [0.56, -0.2, -0.4, 0.28], [0.9, -0.2, -0.32, 0.08]] },
  shark: { skull: [[-0.32, 0.88, -0.86, 0.88], [0.08, 0.82, -0.76, 0.92], [0.44, 0.64, -0.46, 0.78], [0.78, 0.42, -0.22, 0.54], [1.04, 0.22, -0.04, 0.24]], jaw: [[0.0, -0.46, -0.92, 0.66], [0.3, -0.48, -0.84, 0.54], [0.58, -0.38, -0.54, 0.34]] },
  whale: { skull: [[-0.25, 0.95, -0.85, 0.85], [0.12, 0.96, -0.7, 0.84], [0.36, 0.72, -0.5, 0.66], [0.5, 0.18, -0.24, 0.4], [0.78, 0.06, -0.2, 0.26], [1, 0.0, -0.18, 0.18]], jaw: [[0.05, -0.4, -0.88, 0.62], [0.42, -0.32, -0.62, 0.44], [0.72, -0.24, -0.42, 0.26], [0.99, -0.2, -0.34, 0.17]] },
  mask: { skull: [[-0.42, 0.7, -0.4, 0.5], [-0.1, 1.24, -0.5, 0.92], [0.24, 1.2, -0.46, 0.98], [0.5, 0.74, -0.4, 0.72], [0.76, 0.36, -0.36, 0.46], [0.96, 0.1, -0.3, 0.3]], jaw: [[0.12, -0.36, -0.72, 0.5], [0.45, -0.38, -0.74, 0.42], [0.8, -0.32, -0.6, 0.26]] },
};
/** The kind of head a plan has. */
export const headOf = (plan) => plan.head ?? (plan.hunter ? (plan.style === 'ambush' ? 'feline' : 'canine') : plan.girth > 0.25 ? 'ox' : 'deer');
export const feetOf = (plan) => plan.feet ?? (plan.hunter ? 'paw' : 'hoof');

// Outline of the trunk from the seat bones (0) to the point of the breast (1): place, top, bottom and half width in girths.
// Top is measured from the line of the back. A bottom of 1 is the depth of the chest; tuck draws the flank up from it.
const TRUNK = [[0, -0.62, 0.52, 0.3], [0.07, -0.26, 0.66, 0.5], [0.18, -0.02, 0.74, 0.68], [0.3, 0.0, 0.8, 0.66], [0.43, -0.05, 0.9, 0.8], [0.57, -0.05, 0.98, 0.88], [0.71, 0.03, 1.0, 0.8], [0.83, 0.06, 0.98, 0.7], [0.93, -0.4, 0.86, 0.6], [1, -0.86, 0.68, 0.36]];

/** The rounded cones a body is made of, in rest space: muscle, tendon and bone near the skin. least is the thinnest the grid can show. */
export function flesh(s, least) {
  const { plan, along } = s, h = plan.length / 2, g = plan.girth, hunter = !!plan.hunter, heavy = plan.girth > 0.25, hump = plan.hump, t = plan.leg, back = plan.back, cones = [], head = HEADS[headOf(plan)], feet = feetOf(plan);
  let round = 0.1;
  const add = (bone, a, b, ra, rb, flat = 1) => cones.push({ bone, melt: round, a: a.length < 3 ? [...a, 0] : a, b: b.length < 3 ? [...b, 0] : b, ra: Math.max(ra, least), rb: Math.max(rb, least), flat });
  const both = (bone, a, b, ra, rb, flat) => { for (const z of [-1, 1]) add(bone, [a[0], a[1], a[2] * z], [b[0], b[1], b[2] * z], ra, rb, flat); };
  /** A run of cones through sections given as [x, y, half height, half width]. */
  const run = (list, boneAt) => { for (let i = 0; i + 1 < list.length; i++) { const [a, b] = [list[i], list[i + 1]]; add(boneAt(i), [a[0], a[1]], [b[0], b[1]], a[2], b[2], Math.max(0.3, (a[3] / a[2] + b[3] / b[2]) / 2)); } };
  const broad = plan.broad ?? (hunter ? 0.8 : heavy ? 1.04 : 0.84), tuck = plan.tuck ?? (hunter ? (plan.style === 'ambush' ? 0.28 : 0.42) : heavy ? 0.04 : 0.2);
  if (plan.swim) swimmer(s, add, run);
  else {
    // The trunk, station by station: croup, loin, ribs, withers and breast.
    round = 0.07;
    const low = plan.pairs === 1 ? -0.1 : 0, trunk = TRUNK.map(([u, top, bottom, wide]) => {
      const x = -h * 0.96 + u * h * 1.86, line = u < 0.3 ? plan.croup + (back - plan.croup) * (u / 0.3) : back, up = line + top * g + hump * 0.9 * Math.exp(-(((u - 0.74) / 0.15) ** 2)), flank = Math.exp(-(((u - 0.2) / 0.22) ** 2)), down = back - 2 * g * (bottom - (tuck * 0.55 + low) * flank - tuck * 0.12 * clamp((0.7 - u) * 3));
      // Sleek runners taper laterally toward the brisket so foreleg elbows articulate cleanly outside the ribcage.
      const narrow = !heavy && plan.pairs > 1 && u > 0.65 && u < 0.9 ? 0.84 : 1;
      return [x, (up + down) / 2, (up - down) / 2, wide * g * broad * narrow];
    });
    run(trunk, (i) => (i < 3 ? B.pelvis : i < 4 ? B.loin : i < 6 ? B.ribs : B.chest));
    if (!plan.wings || plan.pairs !== 1) both(B.pelvis, [-h * 0.5, plan.croup - g * 0.2, g * 0.42 * broad], [-h * 0.66, plan.croup - g * 0.32, g * 0.4 * broad], 0.03, 0.042);
    round = 0.03;
    both(B.pelvis, [-h * 0.95, plan.croup - g * 0.6, g * 0.22], [-h * 0.84, plan.croup - g * 0.56, g * 0.3], 0.034, 0.05);
    // The long muscles either side of the spine, and the breast muscles between the fore legs.
    round = 0.05;
    both(B.loin, [-h * 0.45, back - 0.05, 0.034], [h * 0.05, back - 0.05, 0.036], 0.04, 0.042);
    both(B.ribs, [h * 0.05, back - 0.05, 0.036], [h * 0.45, back - 0.03, 0.03], 0.042, 0.04);
    if (plan.pairs !== 1) both(B.chest, [h * 0.86, plan.point - 0.03, g * 0.2], [h * 0.52, back - 2 * g + 0.05, g * 0.14], 0.055 * Math.sqrt(t), 0.045, 0.9);
  }
  // Neck: deep where it leaves the chest, with the strong band along its crest that holds the head up.
  const thick = plan.nape ?? (hunter ? (plan.style === 'ambush' ? 0.108 : 0.122) : heavy ? 0.165 + hump * 0.25 : 0.09), [n0, n1, n2, n3] = s.spine;
  if (!plan.swim) {
    round = 0.09;
    add(B.chest, [h * 0.56, back - g * 0.52], [n0[0] - 0.02, n0[1] - 0.01], Math.max(g * 0.6, thick * 1.4), thick * 1.5, 0.62);
    // A long neck is one even column: its parts melt together only a little, or it would swell at every joint.
    round = Math.min(0.09, thick * lerp(0.7, 0.12, clamp((plan.neck - 0.4) * 2.5))) * (plan.neck > 0.8 ? 0.4 : 1);
    const joints = [[n0[0] - 0.02, n0[1] - 0.01], n1, n2, n3], wide = [1.5, 1.12, 0.92, Math.max(0.7, (plan.skull * 0.6) / thick)].map((v) => v * thick), flat = [0.64, 0.68, 0.76], bones = [B.neck, B.crest, B.throat];
    if (plan.neck <= 0.8) for (let i = 0; i < 3; i++) add(bones[i], joints[i], joints[i + 1], wide[i], wide[i + 1], flat[i]);
    else {
      // Drawn as straight parts it would show its joints, so it follows a smooth curve through them (Catmull and Rom 1974).
      const steps = 6, near = (i) => joints[Math.max(0, Math.min(3, i))], on = (i, w) => near(i).map((b, e) => { const a = near(i - 1)[e], c = near(i + 1)[e], d = near(i + 2)[e]; return b + 0.5 * w * (c - a + w * (2 * a - 5 * b + 4 * c - d + w * (3 * (b - c) + d - a))); });
      for (let i = 0; i < 3; i++) for (let j = 0; j < steps; j++) add(bones[i], on(i, j / steps), on(i, (j + 1) / steps), lerp(wide[i], wide[i + 1], j / steps), lerp(wide[i], wide[i + 1], (j + 1) / steps), flat[i]);
    }
    round = 0.03;
    // The muscle from the skull to the arm, which leaves the groove of the jugular vein below it.
    if (thick > 0.075) both(B.neck, [n1[0], n1[1] - thick * 0.2, thick * 0.52], [h * 0.84, plan.point + 0.04, g * 0.38 * broad], thick * 0.36, 0.05 * t);
    if (thick > 0.075) both(B.crest, [n2[0], n2[1] - thick * 0.1, thick * 0.44], [n1[0], n1[1] - thick * 0.2, thick * 0.52], thick * 0.28, thick * 0.36);
  }
  // A hunter's mane: subtle muscular neck fullness underneath, while trims.js builds the flowing layered hair locks.
  if (hunter && plan.marks === 'mane' && !plan.swim) {
    round = 0.045; const r = thick * 0.78;
    add(B.throat, [n3[0] - 0.04, n3[1] - 0.02], [n2[0] - 0.02, n2[1] - 0.04], Math.max(r * 0.88, plan.skull * 0.94), r * 0.95, 0.88);
    add(B.crest, [n2[0] - 0.02, n2[1] - 0.04], [n1[0] + 0.02, n1[1] - 0.06], r * 0.95, r * 1.02, 0.78);
    add(B.neck, [n3[0] - 0.02, n3[1] - thick * 0.65], [h * 0.84, plan.point + 0.01], r * 0.6, r * 0.65, 0.82);
  }
  // Head: the skull and upper jaw move as one, the lower jaw on its hinge.
  const k = plan.skull, at = (f, up, z = 0) => [...along(f, up * k), z * k], section = ([f, top, bottom, wide]) => [...along(f, ((top + bottom) / 2) * k), ((top - bottom) / 2) * k, wide * k];
  round = 0.02;
  run(head.skull.map(section), () => B.head);
  // Sculpted orbital framing: strong supraorbital brow ridge, zygomatic cheekbone arch, nasal bridge, and chewing masseter.
  const brow = plan.eye[1], bulk = headOf(plan) === 'feline' ? 0.32 : headOf(plan) === 'canine' ? 0.26 : headOf(plan) === 'reptile' ? 0.28 : 0.22;
  round = 0.018;
  if (!plan.eyes || plan.eyes.count >= 2) {
    // Supraorbital brow overhang frames the eye from above so it sits naturally in an orbital socket.
    both(B.head, at(plan.eye[0] - 0.14, brow + 0.24, 0.42), at(plan.eye[0] + 0.09, brow + 0.2, 0.44), k * 0.19, k * 0.16);
    both(B.head, at(plan.eye[0] - 0.16, brow - 0.02, 0.56), at(plan.eye[0] - 0.06, brow + 0.12, 0.52), k * 0.14, k * 0.12);
  }
  if (![HEADS.beak, HEADS.mask, HEADS.shark, HEADS.whale].includes(head)) {
    both(B.head, at(plan.eye[0] - 0.14, brow - 0.34, 0.58), at(plan.eye[0] + 0.2, brow - 0.36, 0.36), k * 0.18, k * 0.14);
    both(B.jaw, at(0.08, hunter ? -0.28 : -0.48, 0.48), at(0.28, hunter ? -0.48 : -0.68, 0.42), k * bulk * 1.32, k * bulk);
    // Defined, gracefully tapered nasal bridge ridge along the snout (sleeker on canine/deer, bolder on feline/ox).
    const bridge = head === HEADS.feline ? [0.18, 0.14] : head === HEADS.canine ? [0.12, 0.08] : head === HEADS.deer ? [0.11, 0.075] : [0.16, 0.12];
    add(B.head, at(0.44, 0.46), at(0.92, 0.28), k * bridge[0], k * bridge[1], 0.85);
  }
  if (head === HEADS.canine || head === HEADS.feline) {
    // Sculpted whisker pads, upper lip folds, fleshy nose pad (rhinarium), and defined chin.
    const cat = head === HEADS.feline;
    both(B.head, at(0.66, cat ? -0.16 : -0.14, cat ? 0.32 : 0.2), at(cat ? 0.96 : 0.95, cat ? -0.18 : -0.12, cat ? 0.3 : 0.14), k * (cat ? 0.31 : 0.24), k * (cat ? 0.32 : 0.21));
    add(B.head, at(0.92, cat ? 0.28 : 0.12), at(cat ? 1.06 : 1.02, cat ? 0.18 : 0.06), k * 0.2, k * 0.16, cat ? 1.55 : 1.25);
    add(B.jaw, at(0.84, cat ? -0.58 : -0.44), at(0.96, cat ? -0.62 : -0.42), k * (cat ? 0.28 : 0.18), k * (cat ? 0.25 : 0.15), 1.25);
  }
  if (head === HEADS.deer || head === HEADS.ox) both(B.head, at(0.88, 0.12, heavy ? 0.3 : 0.18), at(0.98, 0.04, heavy ? 0.32 : 0.19), k * (heavy ? 0.21 : 0.16), k * (heavy ? 0.2 : 0.14));
  run(head.jaw.map(section), () => B.jaw);
  if (hump > 0.1 && !hunter && head === HEADS.ox) { round = 0.06; add(B.head, at(-0.1, 0.5), at(0.3, 0.42), k * 0.62, k * 0.42, 1); add(B.jaw, at(0.3, -0.9), at(0.42, -1.5), k * 0.34, k * 0.12, 0.7); }
  // Stalks for eyes that stand off the head.
  for (const e of eyesOf(plan, s)) if (e.stalk > 0) { round = 0.02; add(B.head, e.root, e.at, e.size * 0.8, e.size * 0.74); }
  // A collar of bone and skin round the root of each horn.
  if (plan.horns !== 'none' && plan.horns !== 'wide' && plan.horns !== 'nose') { const [{ points: [deep, root, next], thick: r }] = hornLines(plan, s), up = root.map((v, i) => v + (next[i] - v) * 0.09); round = 0.025; both(B.head, deep, up, r * 1.5, r * 1.12); }
  // A tail with muscle in it, as reptiles have, belongs to the skin of the body.
  if (plan.tailThick && !plan.swim) {
    const [a, b, c] = s.tail, r = plan.tailThick; round = Math.min(0.06, r * 0.5);
    add(B.pelvis, [-h * 0.5, plan.croup - g * 0.6], [s.dock[0], s.dock[1] - g * 0.1], g * 0.62, r * 1.15, 0.84);
    add(B.dock, [s.dock[0], s.dock[1] - g * 0.1], a, r * 1.15, r * 0.82, 0.86); add(B.tail, a, b, r * 0.82, r * 0.5, 0.9); add(B.tuft, b, c, r * 0.5, r * 0.12, 1);
  }
  // Legs. J holds the joints, out points away from the body.
  s.legs.forEach((leg, i) => {
    const b = BONES.length + i * LEG_BONES, out = Math.sign(leg.z), J = leg.at.map((p) => [...p, leg.z]);
    const on = (j, f, x = 0, z = 0) => [J[j][0] + (J[j + 1][0] - J[j][0]) * f + x, J[j][1] + (J[j + 1][1] - J[j][1]) * f, leg.z + z * out];
    if (leg.fore) {
      const shoulder = leg.body === B.chest, blade = !shoulder ? leg.body : out < 0 ? B.bladeLeft : B.bladeRight, hi = shoulder ? [s.blade[0], s.blade[1] - 0.05] : [J[0][0] - 0.02, back - g * 0.5];
      // Seat upper arm and elbow cleanly outside the lower chest wall so galloping never drags ribcage skin forward.
      const armZ = out * Math.max(Math.abs(leg.z) * 1.06, g * broad * (heavy ? 0.56 : 0.62));
      const shPt = [J[0][0], J[0][1], armZ], elPt = [J[1][0], J[1][1], armZ * 0.97], elbow = [J[1][0] - 0.02 * t, J[1][1] + 0.018, armZ * 0.98];
      round = 0.018;
      // Shoulder blade: one muscle in front of its ridge and one behind.
      add(blade, [hi[0] + 0.04, hi[1], leg.z * 0.68], [J[0][0] - 0.01, J[0][1] + 0.03, armZ], 0.044 * t, 0.054 * t, 0.6);
      add(blade, [hi[0] - 0.04, hi[1] - 0.01, leg.z * 0.72], [J[0][0] - 0.045, J[0][1] + 0.02, armZ], 0.048 * t, 0.052 * t, 0.58);
      // Upper arm & triceps: tighter SDF melt preserves a crisp anatomical axillary (armpit) crease.
      round = 0.013;
      add(b, shPt, elPt, 0.054 * t, 0.039 * t, 0.76);
      add(blade, [hi[0] - 0.04, hi[1] - 0.08, armZ * 0.88], [J[0][0] - 0.025, J[0][1] - 0.03, armZ * 0.96], 0.054 * t, 0.044 * t, 0.6);
      add(b, [J[0][0] - 0.032, J[0][1] - 0.01, armZ], elbow, 0.044 * t, 0.028 * t, 0.72);
      round = 0.018;
      add(b + 1, elbow, [on(1, 0.14, -0.01)[0], on(1, 0.14, -0.01)[1], armZ * 0.94], 0.02 * t, 0.029 * t);
      add(b + 1, [elPt[0] + 0.008, elPt[1], armZ * 0.98], on(1, 0.58, 0.005), 0.044 * t, 0.022 * t, 0.84);
      add(b + 1, [on(1, 0.04, -0.022 * t)[0], on(1, 0.04, -0.022 * t)[1], armZ * 0.96], on(1, 0.7, -0.011), 0.032 * t, 0.015 * t, 0.88);
      add(b + 1, on(1, 0.6), on(1, 0.95), 0.021 * t, 0.02 * t);
      // The knee is a wrist: broad and flat in front, a small bone standing out behind.
      add(b + 1, on(1, 0.95, 0.003), on(2, 0.06, 0.002), 0.0245 * t, 0.0225 * t, 1.08);
      add(b + 1, on(1, 0.95, -0.01), on(1, 0.99, -0.02 * t), 0.012 * t, 0.012 * t);
    } else {
      round = 0.024;
      // Rump and thigh: the seat, the great muscle of the thigh, the front of the thigh and the hamstring.
      add(B.pelvis, [-h * 0.5, plan.croup - g * 0.4, leg.z * 0.7], [J[0][0] - 0.01, J[0][1] + 0.02, leg.z], g * 0.38, g * 0.44, 0.7);
      round = 0.05;
      add(b, [J[0][0] - 0.05, J[0][1] + 0.01, leg.z * 0.94], [J[1][0] - 0.04, J[1][1] + 0.012, leg.z * 1.05], 0.112 * t ** 0.5, 0.06 * t, 0.6);
      add(b, [J[0][0] + 0.04, J[0][1] + 0.005, leg.z * 0.94], [J[1][0] - 0.004, J[1][1] + 0.02, leg.z], 0.094 * t ** 0.6, 0.054 * t, 0.62);
      round = 0.024;
      add(b, [-h * 0.88, plan.croup - g * 0.74, leg.z * 0.8], on(1, 0.24, -0.032 * t), Math.min(0.056 * t, g * 0.24), 0.026 * t, 0.68);
      add(b, [J[0][0] - 0.02, J[0][1] - 0.04, leg.z * 0.5], [J[1][0] - 0.03, J[1][1] + 0.03, leg.z * 0.8], 0.07 * t, 0.036 * t, 0.6);
      // The fold of skin from the flank to the stifle.
      if (s.pairs > 1) add(B.loin, [-h * 0.3, back - g * (1.62 - tuck * 0.9), leg.z * 0.7], [J[1][0] + 0.004, J[1][1] + 0.05, leg.z * 0.88], 0.03, 0.032, 0.5);
      round = 0.022;
      // Kneecap, shank, calf, and the tendon of the heel running clear of the bone to the point of the hock.
      const heel = [J[2][0] - 0.036 * Math.sqrt(t), J[2][1] + 0.024, leg.z];
      add(b, [J[1][0] + 0.012, J[1][1] + 0.012, leg.z], [J[1][0] + 0.01, J[1][1] - 0.012, leg.z], 0.027 * t, 0.023 * t);
      add(b + 1, on(1, 0.0, 0.0, 0.004), on(1, 0.62, 0.006), 0.05 * t, 0.021 * t, 0.78);
      add(b + 1, on(1, 0.02, -0.038 * t), on(1, 0.52, -0.021), 0.043 * t, 0.014 * t, 0.76);
      add(b + 1, on(1, 0.48, -0.022), heel, 0.012 * t, 0.0095 * t, 0.8);
      add(b + 1, on(1, 0.6, 0.004), on(1, 1), 0.02 * t, 0.021 * t);
      add(b + 2, heel, on(2, 0.1, -0.004), 0.0145 * t, 0.0205 * t);
      add(b + 2, on(2, -0.02), on(2, 0.12), 0.0235 * t, 0.0185 * t);
    }
    // Cannon with the flexor tendons standing off behind it, and the fetlock with its two small bones.
    round = 0.012;
    const thin = feet === 'hoof' ? 0.0172 : feet === 'pad' ? 0.03 : 0.0195;
    add(b + 2, on(2, 0.05), on(2, 0.94), thin * t, thin * 0.96 * t);
    add(b + 2, on(2, 0.12, -0.015 * t), on(2, 0.92, -0.014 * t), 0.0095 * t, 0.0095 * t);
    if (feet === 'paw') {
      // Four toes and the big pad, as on a dog or cat.
      add(b + 3, J[3], [J[3][0] - 0.006, J[3][1] - 0.022, leg.z], 0.022 * t, 0.024 * t, 1.25);
      for (const [w, short] of [[-1.5, 0.018], [-0.52, 0], [0.52, 0], [1.5, 0.018]]) {
        const z = w * 0.0165 * t, knuckle = [J[4][0] - short * 0.5 + 0.002, 0.038, leg.z + z];
        add(b + 3, [J[3][0] + 0.004, J[3][1] - 0.004, leg.z + z * 0.6], knuckle, 0.0155 * t, 0.0165 * t);
        add(b + 4, knuckle, [J[5][0] - short - 0.012, 0.015, leg.z + z * 1.08], 0.0165 * t, 0.0125 * t);
      }
    } else if (feet === 'talon') {
      // Three long toes to the front and one behind, as on a bird.
      add(b + 3, J[3], [J[4][0] - 0.01, 0.03, leg.z], 0.02 * t, 0.018 * t);
      for (const [turn, long] of [[-0.42, 0.85], [0, 1], [0.42, 0.85], [Math.PI, 0.5]]) {
        const L = (plan.foot + 0.05 * t) * long, x = Math.cos(turn), z = Math.sin(turn), mid = [J[4][0] - 0.01 + x * L * 0.5, 0.024, leg.z + z * L * 0.5];
        add(turn > 3 ? b + 3 : b + 4, [J[4][0] - 0.01, 0.028, leg.z], mid, 0.015 * t, 0.0115 * t); add(turn > 3 ? b + 3 : b + 4, mid, [J[4][0] - 0.01 + x * L, 0.011, leg.z + z * L], 0.0125 * t, 0.0085 * t);
      }
    } else if (feet === 'pad') {
      // A broad column on a cushion of fat, as under an elephant.
      add(b + 3, J[3], [J[4][0], 0.05, leg.z], 0.03 * t, 0.036 * t); add(b + 4, [J[4][0] - 0.008, 0.032, leg.z], [J[4][0] + 0.012, 0.026, leg.z], 0.04 * t, 0.036 * t, 1.06);
    } else if (feet === 'point') {
      add(b + 3, J[3], J[4], 0.016 * t, 0.012 * t); add(b + 4, J[4], [J[5][0] - plan.foot * 0.5, 0.004, leg.z], 0.0125 * t, 0.004);
    } else {
      add(b + 2, on(3, -0.06), on(3, 0.06), 0.0225 * t, 0.022 * t);
      add(b + 3, [J[3][0] - 0.017 * t, J[3][1] - 0.004, leg.z], [J[3][0] - 0.012 * t, J[3][1] - 0.016, leg.z], 0.011 * t, 0.009 * t);
      add(b + 3, on(3, 0.05), on(3, 0.9), 0.0175 * t, 0.0195 * t);
      // Two hooves side by side, and the two small ones above them at the back.
      for (const w of [-1, 1]) {
        const z = w * 0.0125 * t;
        add(b + 4, [J[4][0] - 0.004 * t, plan.sole - 0.008, leg.z + z], [J[5][0] - 0.012, 0.012, leg.z + z * 0.85], 0.0155 * t, 0.0115 * t, 0.9);
        add(b + 4, [J[4][0] - 0.016 * t, 0.018, leg.z + z], [J[5][0] - 0.02, 0.012, leg.z + z], 0.0135 * t, 0.0125 * t, 0.9);
        add(b + 3, on(3, 0.2, -0.018 * t, w * 0.009 * t), on(3, 0.42, -0.021 * t, w * 0.011 * t), 0.007 * t, 0.006 * t);
      }
    }
  });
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
  return cones;
}

/** A body that swims: one spindle from the tail stock to the head, deepest a third of the way back from the nose. */
function swimmer({ plan, dock, tail, poll }, add, run) {
  const g = plan.girth, y = plan.back - g, flat = plan.broad ?? 0.62, k = plan.skull, front = poll[0] + plan.muzzle * 0.12, back = tail[0][0], list = [], n = 12;
  for (let i = 0; i <= n; i++) {
    const u = i / n, r = u < 0.62 ? lerp(0.2, 1, Math.sin((Math.PI / 2) * (u / 0.62)) ** 1.25) * g : lerp(Math.max(0.2 * g, k * 0.86), g, Math.cos((Math.PI / 2) * ((u - 0.62) / 0.38)) ** 0.75);
    list.push([back + (front - back) * u, u > 0.62 ? lerp(y, poll[1], ((u - 0.62) / 0.38) ** 2) : y, r, r * lerp(flat, Math.max(flat, 0.86), u)]);
  }
  run(list, (i) => { const x = (list[i][0] + list[i + 1][0]) / 2, h = plan.length / 2; return x < dock[0] ? B.dock : x < -h * 0.4 ? B.pelvis : x < 0 ? B.loin : x < h * 0.34 ? B.ribs : x < h * 0.8 ? B.chest : B.throat; });
  const [a, b, c] = tail, r = 0.2 * g; add(B.tail, a, b, r * 0.92, r * 0.48, 0.76); add(B.tuft, b, [lerp(b[0], c[0], 0.65), c[1]], r * 0.46, r * 0.14, 0.62);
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

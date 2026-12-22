// Bodies for the grazers and predators of a world, built from a plan drawn from the planet's
// seed. The bones keep proportions measured on living animals, the muscles lie where they do on
// them, and one smooth skin is drawn over the lot. sim/gait.js moves the bones.
// In a vertex of tile -26, sway holds the two bones it follows and the share of the second
// (first + CODE second + share), and the sheet coordinates hold its place on the body at rest,
// so the coat stays with the skin. The tile number itself runs from -26.4 for bare skin and horn
// to -26 for the longest hair. A shade above 1 marks an eye.
import { ball, Mesh, VERTEX_FLOATS } from './flora.js';
import { stream } from './sim/forest.js';
import { BARE, BONES, CODE, FURRED, LEG_BONES, packShade, skeleton } from './sim/gait.js';
import { drape, refine, skinCones } from './sim/surface.js';

const mul = (a, s) => a.map((v) => v * s);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v) => Math.max(0, Math.min(1, v));
const B = Object.fromEntries(BONES.map((name, i) => [name, i]));

/** Forearm / upper arm, fore cannon / upper arm, shank / thigh, hind cannon / thigh (Christiansen 2002; Garland and Janis 1993). */
export const PROPORTIONS = {
  pronghorn: [1.08, 1.065, 1.123, 0.963], 'red deer': [1.079, 1.061, 1.175, 0.96], 'fallow deer': [1.023, 1.018, 1.111, 0.922],
  wolf: [0.995, 0.426, 1.027, 0.453], leopard: [0.866, 0.366, 0.957, 0.386], lion: [0.91, 0.353, 0.848, 0.357], cheetah: [0.949, 0.386, 1.004, 0.43],
  // Forearm, fore cannon and shank of the two wild cattle are set by eye. Their hind cannons are measured.
  bison: [0.93, 0.6, 0.95, 0.68], buffalo: [0.95, 0.54, 0.93, 0.572],
};

/** The body plans of a planet: light grazer, heavy grazer, predator. */
export function bodyPlans(seed) {
  const r = stream(seed ^ 0xb0d1e5), pick = (list) => list[Math.floor(r() * list.length)];
  const coat = () => pick([[0.42, 0.26, 0.13], [0.46, 0.31, 0.16], [0.33, 0.21, 0.12], [0.41, 0.33, 0.21], [0.48, 0.27, 0.1], [0.34, 0.26, 0.18]]);
  const deer = pick(['pronghorn', 'red deer', 'fallow deer']), ox = pick(['bison', 'buffalo']), hump = ox === 'bison' ? 0.12 + 0.06 * r() : 0.03;
  const light = { like: deer, bones: PROPORTIONS[deer], neck: 0.46 + 0.16 * r(), rise: 0.95, nod: -0.68, girth: 0.215, length: 1, back: 0.945, croup: 0.96, hip: 0.8, point: 0.68, pastern: 0.092, sole: 0.045, foot: 0.036, horns: pick(['spikes', 'curved', 'branched']), horn: 0.35 + 0.3 * r(), hump: 0, marks: pick(['plain', 'stripes', 'spots', 'band']), coat: coat(), leg: 1, muzzle: 0.275, skull: 0.08, eye: [0.27, 0.3], ear: [-0.18, 0.16], ears: 0.15, tail: 0.17, fur: 0.35, top: 22 };
  const heavy = { like: ox, bones: PROPORTIONS[ox], neck: 0.37 + 0.05 * r(), rise: ox === 'bison' ? 0.12 : 0.26, nod: -0.86, girth: 0.285, length: 1.2, back: 0.93, croup: 0.92 - hump * 0.6, hip: 0.72, point: 0.62, pastern: 0.075, sole: 0.045, foot: 0.045, horns: ox === 'bison' ? 'short' : 'wide', horn: 0.3 + 0.25 * r(), hump, marks: ox === 'bison' ? 'mane' : pick(['plain', 'plain', 'stripes']), coat: mul(coat(), 0.55), leg: 1.55, muzzle: 0.35, skull: 0.145, eye: [0.32, 0.12], ear: ox === 'bison' ? [-0.15, -0.1] : [-0.1, -0.3], ears: 0.13, tail: 0.44, fur: ox === 'bison' ? 0.8 : 0.3, top: 15.8 };
  const cat = r() < 0.5, paw = { hunter: true, horns: 'none', horn: 0, hump: 0, back: 0.95, croup: 0.95 };
  const like = cat ? pick(['lion', 'leopard', 'cheetah']) : 'wolf';
  const predator = cat
    ? { ...paw, like, style: 'ambush', coat: pick([[0.5, 0.34, 0.17], [0.46, 0.33, 0.19], [0.4, 0.31, 0.21]]), bones: PROPORTIONS[like], neck: 0.33, rise: 0.42, nod: -0.32, girth: 0.21, length: 1.24, hip: 0.77, point: 0.69, pastern: 0.05, sole: 0.03, foot: 0.075, marks: like === 'lion' ? 'plain' : pick(['spots', 'spots', 'stripes']), leg: 1.45, muzzle: 0.235, skull: 0.115, eye: [0.42, 0.42], ear: [0.02, 0.62], ears: 0.085, tail: 0.68, fur: 0.4, top: like === 'cheetah' ? 23.8 : 18 }
    : { ...paw, like, style: 'course', coat: pick([[0.3, 0.26, 0.21], [0.36, 0.3, 0.22], [0.24, 0.22, 0.2], [0.42, 0.33, 0.22]]), bones: PROPORTIONS.wolf, neck: 0.34, rise: 0.46, nod: -0.3, girth: 0.22, length: 1.08, hip: 0.77, point: 0.7, pastern: 0.045, sole: 0.03, foot: 0.065, marks: pick(['saddle', 'saddle', 'plain']), leg: 1.12, muzzle: 0.315, skull: 0.118, eye: [0.36, 0.36], ear: [0.0, 0.58], ears: 0.15, tail: 0.5, fur: 0.75, top: 17.8 };
  return [light, heavy, predator];
}

const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
/** The way each kind of ear points and opens on the right side of the head, its half width and how sharp its tip is, at rest. */
function earSet(plan) {
  if (plan.hunter) return plan.style === 'ambush' ? { way: [-0.12, 1, 0.42], open: [0.8, 0, 0.6], broad: 0.5, point: 5, bow: 0.06 } : { way: [-0.1, 1, 0.3], open: [0.85, 0, 0.5], broad: 0.34, point: 2.2, bow: 0.04 };
  if (plan.girth > 0.25) return { way: plan.horns === 'wide' ? [-0.35, -0.38, 1] : [-0.5, -0.1, 1], open: [0.75, -0.35, 0.3], broad: 0.27, point: 3, bow: -0.1 };
  return { way: plan.horns === 'curved' || plan.horns === 'spikes' ? [-0.42, 0.42, 1] : [-0.4, 0.55, 1], open: [0.8, 0.1, 0.5], broad: 0.24, point: 2.4, bow: 0.05 };
}
/** Moves out sideways from a point in the middle of the head to just under the skin. */
function onSkin(skin, p, side) { let z = 0; while (z < 0.4 && skin.distance(p[0], p[1], z * side) < -0.006) z += 0.003; return [p[0], p[1], z * side]; }
/** The lines the horns of one side follow, on the right. The first point of a horn is inside the skull and the second at its skin. */
export function hornLines(plan, s) {
  const k = plan.skull, h = plan.horn, heavy = plan.girth > 0.25, seat = { spikes: [0.17, 0.62, 0.34], curved: [0.14, 0.64, 0.34], branched: [0.13, 0.64, 0.36], short: [0.07, 0.52, 0.66], wide: [0.05, 0.62, 0.5] }[plan.horns];
  const root = [...s.along(seat[0], k * seat[1]), seat[2] * k], deep = [...s.along(seat[0] + (heavy ? 0.02 : 0.04), k * 0.1), seat[2] * k * (heavy ? 0.3 : 0.55)], tip = (x, y, z) => [root[0] + x * h, root[1] + y * h, root[2] + z * h];
  // A buffalo's horns meet over the forehead in a broad boss.
  if (plan.horns === 'wide') { deep[0] = root[0] - 0.01; deep[1] = root[1] + k * 0.02; deep[2] = k * 0.12; }
  const one = (thick, ringed, ...points) => ({ thick, ringed, points: [deep, root, ...points] }), tine = (thick, ...points) => ({ thick, ringed: false, points });
  if (plan.horns === 'spikes') return [one(0.024, true, tip(-0.1, 0.32, 0.06), tip(-0.22, 0.66, 0.13), tip(-0.26, 1, 0.2))];
  if (plan.horns === 'curved') return [one(0.027, true, tip(-0.12, 0.3, 0.1), tip(-0.36, 0.56, 0.24), tip(-0.62, 0.7, 0.42), tip(-0.8, 0.92, 0.5))];
  if (plan.horns === 'short') return [one(0.036, false, tip(-0.05, 0.06, 0.26), tip(-0.04, 0.26, 0.46), tip(0, 0.52, 0.5), tip(0, 0.74, 0.4))];
  if (plan.horns === 'wide') return [one(0.056, false, tip(-0.1, -0.05, 0.32), tip(-0.14, 0.0, 0.68), tip(-0.1, 0.24, 0.98), tip(-0.12, 0.6, 0.94))];
  return [one(0.02, false, tip(-0.14, 0.26, 0.16), tip(-0.3, 0.54, 0.36), tip(-0.25, 0.92, 0.5), tip(0, 1.27, 0.45)),
    tine(0.012, tip(-0.05, 0.08, 0.05), tip(0.15, 0.24, 0.12), tip(0.3, 0.46, 0.14)), tine(0.011, tip(-0.3, 0.54, 0.36), tip(-0.02, 0.7, 0.46), tip(0.14, 0.92, 0.52)), tine(0.0095, tip(-0.26, 0.86, 0.48), tip(-0.4, 1.08, 0.58), tip(-0.42, 1.28, 0.62))];
}

/** The rounded cones a body is made of, in rest space: muscle, tendon and bone near the skin. least is the thinnest the grid can show. */
export function flesh(s, least) {
  const { plan, along } = s, h = plan.length / 2, g = plan.girth, hunter = !!plan.hunter, cat = plan.style === 'ambush', hump = plan.hump, t = plan.leg, back = plan.back, cones = [];
  let round = 0.1;
  const add = (bone, a, b, ra, rb, flat = 1) => cones.push({ bone, melt: round, a: a.length < 3 ? [...a, 0] : a, b: b.length < 3 ? [...b, 0] : b, ra: Math.max(ra, least), rb: Math.max(rb, least), flat });
  const both = (bone, a, b, ra, rb, flat) => { for (const z of [-1, 1]) add(bone, [a[0], a[1], a[2] * z], [b[0], b[1], b[2] * z], ra, rb, flat); };
  // The barrel: deep and narrow between the shoulders, widest at the last ribs, drawn up at the loin.
  const heavy = plan.girth > 0.25, keel = back - 2 * g, tuck = hunter ? (cat ? 0.66 : 0.58) : heavy ? 0.95 : 0.76;
  add(B.chest, [h * 0.62, back - g * 1.02], [h * 0.2, back - g], g * 0.86, g * 0.98, heavy ? 0.6 : 0.5);
  add(B.ribs, [h * 0.2, back - g], [-h * 0.16, back - g * 0.98], g * 0.98, g * 0.96, heavy ? 0.8 : 0.66);
  add(B.loin, [-h * 0.16, back - g * 0.98], [-h * 0.5, back - g * (0.2 + tuck * 0.72)], g * 0.96, g * tuck, heavy ? 0.88 : 0.76);
  add(B.chest, [h * 0.86, plan.point - 0.02], [h * 0.36, keel + 0.055], 0.07 * t, 0.055, 0.8);
  // Croup, with the points of the hip, and the seat bones behind.
  add(B.pelvis, [-h * 0.42, plan.croup - g * 0.6], [-h * 0.8, plan.croup - g * 0.66], g * 0.6, g * 0.5, 0.86);
  round = 0.05;
  both(B.pelvis, [-h * 0.46, plan.croup - g * 0.32, g * 0.38], [-h * 0.6, plan.croup - g * 0.36, g * 0.32], 0.032, 0.05);
  both(B.pelvis, [-h * 0.9, plan.croup - g * 0.62, g * 0.2], [-h * 0.8, plan.croup - g * 0.6, g * 0.26], 0.036, 0.05);
  // The long muscles either side of the spine, and the spines of the withers, which carry a hump.
  round = 0.07;
  both(B.loin, [-h * 0.45, back - 0.055, 0.032], [h * 0.05, back - 0.052, 0.036], 0.045, 0.045);
  both(B.ribs, [h * 0.05, back - 0.052, 0.036], [h * 0.42, back - 0.03, 0.03], 0.045, 0.045);
  add(B.chest, [h * 0.56, 0.955 + hump * 0.4], [h * 0.16, back - 0.03 + hump * 0.3], 0.04 + hump * 0.65, 0.03 + hump * 0.45, 0.7);
  // Neck: deep where it leaves the chest, with the strong band along its crest that holds the head up.
  const thick = hunter ? (cat ? 0.108 : 0.122) : heavy ? 0.165 + hump * 0.25 : 0.09, [n0, n1, n2, n3] = s.spine;
  round = 0.1;
  add(B.chest, [h * 0.52, 0.86], [n0[0], n0[1] - 0.02], g * 0.62, thick * 1.55, 0.66);
  add(B.neck, [n0[0], n0[1] - 0.015], n1, thick * 1.5, thick * 1.12, 0.66);
  add(B.crest, n1, n2, thick * 1.12, thick * 0.92, 0.7);
  add(B.throat, n2, n3, thick * 0.92, Math.max(thick * 0.66, plan.skull * 0.58), 0.76);
  round = 0.05;
  // The muscle from the skull to the arm, which leaves the groove of the jugular vein below it.
  both(B.neck, [n1[0], n1[1] - thick * 0.2, thick * 0.5], [h * 0.84, plan.point + 0.04, g * 0.36], thick * 0.36, 0.05 * t);
  both(B.crest, [n2[0], n2[1] - thick * 0.1, thick * 0.42], [n1[0], n1[1] - thick * 0.2, thick * 0.5], thick * 0.3, thick * 0.36);
  // Head.
  const k = plan.skull, at = (f, up, z = 0) => [...along(f, up * k), z * k];
  round = 0.03;
  if (hunter) {
    add(B.head, at(-0.06, 0.02), at(0.3, 0.06), k * 0.72, k * 0.74, 0.94);
    both(B.head, at(0.12, -0.2, 0.52), at(0.42, -0.12, 0.44), k * (cat ? 0.32 : 0.2), k * (cat ? 0.24 : 0.18));
    add(B.head, at(0.34, 0.1), at(0.9, -0.06), k * (cat ? 0.56 : 0.48), k * (cat ? 0.4 : 0.3), cat ? 1 : 0.88);
    both(B.head, at(0.3, 0.42, 0.3), at(0.42, 0.3, 0.26), k * 0.26, k * 0.2);
    both(B.head, at(0.66, -0.2, 0.17), at(0.93, -0.18, 0.13), k * (cat ? 0.32 : 0.26), k * (cat ? 0.3 : 0.25));
    add(B.head, at(0.93, 0.04), at(0.99, 0.02), k * 0.2, k * 0.17, 1.2);
    both(B.jaw, at(0.1, -0.5, 0.42), at(0.36, -0.58, 0.32), k * (cat ? 0.34 : 0.28), k * 0.26);
    add(B.jaw, at(0.34, -0.62), at(0.9, -0.46), k * (cat ? 0.34 : 0.29), k * (cat ? 0.24 : 0.2));
  } else {
    add(B.head, at(-0.05, 0.05), at(0.26, 0.1), k * 0.68, k * 0.72, heavy ? 1.02 : 0.86);
    both(B.head, at(0.2, plan.eye[1] + 0.12, 0.42), at(0.32, plan.eye[1] + 0.04, 0.4), k * 0.24, k * 0.22);
    add(B.head, at(0.28, 0.16), at(0.84, 0.06), k * (heavy ? 0.56 : 0.46), k * (heavy ? 0.42 : 0.28), heavy ? 1 : 0.86);
    add(B.head, at(0.3, -0.16), at(0.86, -0.06), k * (heavy ? 0.58 : 0.5), k * (heavy ? 0.42 : 0.3), heavy ? 0.92 : 0.8);
    // Cheekbone, and the flare of each nostril.
    both(B.head, at(0.3, plan.eye[1] - 0.3, 0.44), at(0.52, -0.02, 0.26), k * 0.16, k * 0.12);
    both(B.head, at(0.88, 0.1, heavy ? 0.26 : 0.16), at(0.97, 0.04, heavy ? 0.28 : 0.17), k * (heavy ? 0.2 : 0.15), k * (heavy ? 0.2 : 0.13));
    add(B.head, at(0.84, 0), at(0.97, -0.03), k * (heavy ? 0.44 : 0.33), k * (heavy ? 0.4 : 0.27), heavy ? 1.2 : 1);
    if (hump > 0.1) { round = 0.06; add(B.head, at(-0.1, 0.5), at(0.3, 0.42), k * 0.62, k * 0.42, 1); add(B.jaw, at(0.3, -0.9), at(0.42, -1.5), k * 0.34, k * 0.12, 0.7); round = 0.03; }
    both(B.jaw, at(0.12, -0.42, 0.36), at(0.4, -0.56, 0.28), k * 0.4, k * 0.26, 0.7);
    add(B.jaw, at(0.38, -0.62), at(0.92, -0.34), k * (heavy ? 0.34 : 0.24), k * (heavy ? 0.28 : 0.19), 0.9);
  }
  // A collar of bone and skin round the root of each horn.
  if (plan.horns !== 'none' && plan.horns !== 'wide') { const [{ points: [deep, root, next], thick: r }] = hornLines(plan, s), up = root.map((v, i) => v + (next[i] - v) * 0.09); round = 0.025; both(B.head, deep, up, r * 1.5, r * 1.12); }
  // Legs. J holds the joints, out points away from the body.
  s.legs.forEach((leg, i) => {
    const b = BONES.length + i * LEG_BONES, out = Math.sign(leg.z), J = leg.at.map((p) => [...p, leg.z]);
    const on = (j, f, x = 0, z = 0) => [J[j][0] + (J[j + 1][0] - J[j][0]) * f + x, J[j][1] + (J[j + 1][1] - J[j][1]) * f, leg.z + z * out];
    if (leg.fore) {
      const blade = i === 2 ? B.bladeLeft : B.bladeRight, hi = [s.blade[0], s.blade[1] - 0.05];
      round = 0.022;
      // Shoulder blade: one muscle in front of its ridge and one behind.
      add(blade, [hi[0] + 0.045, hi[1], leg.z * 0.62], [J[0][0] - 0.01, J[0][1] + 0.03, leg.z * 1.02], 0.05 * t, 0.06 * t, 0.64);
      add(blade, [hi[0] - 0.035, hi[1] - 0.01, leg.z * 0.66], [J[0][0] - 0.05, J[0][1] + 0.02, leg.z * 1.04], 0.054 * t, 0.057 * t, 0.62);
      // Upper arm, and the triceps filling the angle behind it to the point of the elbow.
      const elbow = [J[1][0] - 0.03 * t, J[1][1] + 0.022, leg.z * 1.02];
      add(b, J[0], J[1], 0.062 * t, 0.044 * t, 0.76);
      add(b, [hi[0] - 0.07, hi[1] - 0.12, leg.z * 0.98], elbow, 0.076 * t, 0.036 * t, 0.62);
      round = 0.025;
      add(b + 1, elbow, on(1, 0.12, -0.012), 0.021 * t, 0.03 * t);
      add(b + 1, on(1, 0.02, 0.006, 0.004), on(1, 0.62, 0.004), 0.041 * t, 0.021 * t, 0.86);
      add(b + 1, on(1, 0.05, -0.022 * t), on(1, 0.72, -0.01), 0.031 * t, 0.014 * t, 0.9);
      add(b + 1, on(1, 0.6), on(1, 0.95), 0.02 * t, 0.019 * t);
      // The knee is a wrist: broad and flat in front, a small bone standing out behind.
      add(b + 1, on(1, 0.95, 0.003), on(2, 0.06, 0.002), 0.024 * t, 0.022 * t, 1.08);
      add(b + 1, on(1, 0.95, -0.01), on(1, 0.99, -0.02 * t), 0.012 * t, 0.012 * t);
    } else {
      round = 0.026;
      // Rump and thigh: the seat, the great muscle of the thigh, the front of the thigh and the hamstring.
      add(B.pelvis, [-h * 0.5, plan.croup - g * 0.4, leg.z * 0.66], [J[0][0] + 0.01, J[0][1] + 0.02, leg.z * 0.98], g * 0.34, g * 0.4, 0.74);
      add(b, [J[0][0] - 0.05, J[0][1] + 0.005, leg.z * 0.95], [J[1][0] - 0.035, J[1][1] + 0.015, leg.z * 1.02], 0.096 * t, 0.056 * t, 0.66);
      add(b, [J[0][0] + 0.035, J[0][1], leg.z * 0.92], [J[1][0] - 0.004, J[1][1] + 0.02, leg.z], 0.082 * t, 0.05 * t, 0.68);
      add(b, [-h * 0.9, plan.croup - g * 0.72, leg.z * 0.72], on(1, 0.2, -0.03 * t), 0.05 * t, 0.026 * t, 0.7);
      // The fold of skin from the flank to the stifle.
      add(B.loin, [-h * 0.34, back - g * (0.36 + tuck * 1.18), leg.z * 0.7], [J[1][0] + 0.004, J[1][1] + 0.05, leg.z * 0.86], 0.03, 0.03, 0.6);
      round = 0.025;
      // Kneecap, shank, calf, and the tendon of the heel running clear of the bone to the point of the hock.
      const heel = [J[2][0] - 0.036 * Math.sqrt(t), J[2][1] + 0.024, leg.z];
      add(b, [J[1][0] + 0.012, J[1][1] + 0.012, leg.z], [J[1][0] + 0.01, J[1][1] - 0.012, leg.z], 0.026 * t, 0.022 * t);
      add(b + 1, on(1, 0.02, 0.0, 0.004), on(1, 0.62, 0.006), 0.044 * t, 0.02 * t, 0.8);
      add(b + 1, on(1, 0.04, -0.034 * t), on(1, 0.55, -0.02), 0.036 * t, 0.013 * t, 0.8);
      add(b + 1, on(1, 0.5, -0.022), heel, 0.011 * t, 0.009 * t, 0.8);
      add(b + 1, on(1, 0.6, 0.004), on(1, 1), 0.019 * t, 0.02 * t);
      add(b + 2, heel, on(2, 0.1, -0.004), 0.014 * t, 0.02 * t);
      add(b + 2, on(2, -0.02), on(2, 0.12), 0.023 * t, 0.018 * t);
    }
    // Cannon with the flexor tendons standing off behind it, and the fetlock with its two small bones.
    round = 0.012;
    const thin = hunter ? 0.0195 : 0.0165;
    add(b + 2, on(2, 0.05), on(2, 0.94), thin * t, thin * 0.96 * t);
    add(b + 2, on(2, 0.12, -0.015 * t), on(2, 0.92, -0.014 * t), 0.0095 * t, 0.0095 * t);
    if (hunter) {
      // Four toes and the big pad, as on a dog or cat.
      add(b + 3, J[3], [J[3][0] - 0.006, J[3][1] - 0.022, leg.z], 0.022 * t, 0.022 * t, 1.2);
      for (const [w, short] of [[-1.5, 0.018], [-0.52, 0], [0.52, 0], [1.5, 0.018]]) {
        const z = w * 0.0165 * t, knuckle = [J[4][0] - short * 0.5 + 0.004, 0.04, leg.z + z];
        add(b + 3, [J[3][0] + 0.004, J[3][1] - 0.004, leg.z + z * 0.6], knuckle, 0.0145 * t, 0.0145 * t);
        add(b + 4, knuckle, [J[5][0] - short - 0.012, 0.014, leg.z + z * 1.08], 0.0145 * t, 0.012 * t);
      }
    } else {
      add(b + 2, on(3, -0.06), on(3, 0.06), 0.022 * t, 0.0215 * t);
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
  return cones;
}

/** A point between two of a list, on a smooth curve through all of them (Catmull and Rom 1974). */
function bow(points, j, w) {
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))], [a, b, c, d] = [at(j - 1), at(j), at(j + 1), at(j + 2)];
  return b.map((v, i) => v + 0.5 * w * (c[i] - a[i] + w * (2 * a[i] - 5 * v + 4 * c[i] - d[i] + w * (3 * (v - c[i]) + d[i] - a[i]))));
}

/** One animal. q is the level of detail, 0 near to 2 far. */
export function buildBeast(plan, q) {
  const m = new Mesh(), s = skeleton(plan), hunter = !!plan.hunter, cat = plan.style === 'ambush', heavy = plan.girth > 0.25, k = plan.skull, g = plan.girth, cell = [0.0145, 0.034, 0.07][q];
  const belly = mix(plan.coat, [0.72, 0.66, 0.55], 0.6), dark = mul(plan.coat, 0.22), hoof = [0.05, 0.042, 0.036], nosed = hunter ? [0.03, 0.022, 0.02] : [0.05, 0.04, 0.036];
  const at = (f, up, z = 0) => [...s.along(f, up * k), z * k], cones = flesh(s, cell * 0.72), coarse = skinCones(cones, cell), limb = (b) => (b < BONES.length ? -1 : Math.floor((b - BONES.length) / LEG_BONES));
  const held = drape(cones, limb, coarse, [32, 8, 3][q]);
  let skin = coarse;
  // The eyes sit in the skin at the sides of the head, where a grazer sees nearly all round. A hunter's look forward.
  const eye = [...s.eye, 0], size = k * (cat ? 0.128 : hunter ? 0.135 : heavy ? 0.15 : 0.2);
  while (eye[2] < k * 1.2 && skin.distance(...eye) < -size * 0.62) eye[2] += k * 0.02;
  // Colour of the coat. Dark above and pale below hides the body's own shading, as on most real grazers (Thayer 1909).
  const keel = plan.back - 2 * g, stain = (x, y, z) => Math.sin(x * 21 + z * 9) * 0.05 + Math.sin(x * 47 + y * 17) * 0.025 + Math.sin(x * 9 - y * 23) * 0.04;
  const hide = (p) => {
    const [x, y] = p, z = Math.abs(p[2]), trunk = clamp((y - keel + 0.05) * 14), wave = Math.sin(y * 13 + x * 4) * 0.5;
    let c = mix(plan.coat, belly, trunk * clamp((keel + 0.13 - y) / 0.09) * clamp(1.4 - (z - g * 0.4) * 11) * 0.95);
    c = mix(c, belly, 0.8 * clamp((0.62 - y) * 6) * clamp((y - 0.34) * 9) * clamp((g * 0.44 - z) * 40));
    c = mix(c, mul(plan.coat, 0.62), clamp((y - plan.back + 0.05) * 14) * clamp(1.6 - z * 24));
    if (y > keel - 0.1) {
      if (plan.marks === 'stripes') c = mix(c, dark, 0.85 * clamp((Math.sin(x * 40 + wave * 3.4 + z * 11) - 0.25) * 3.5));
      if (plan.marks === 'spots' && !hunter) c = mix(c, belly, 0.85 * clamp((Math.sin(x * 44 + Math.sin(y * 31) * 2) * Math.sin(y * 46 + p[2] * 30 + Math.sin(x * 23)) - 0.36) * 3.2));
      if (plan.marks === 'saddle') c = mix(c, mul(plan.coat, 0.36), 0.85 * clamp((y - 0.76 + stain(x, y, z)) * 5) * clamp((x + s.plan.length * 0.56) * 6));
      if (plan.marks === 'mane') c = mix(c, dark, 0.75 * clamp((x - 0.1) * 5));
    }
    if (hunter && plan.marks === 'spots') {
      // Rosettes: rings of dark hair round a warmer middle, small and solid on the legs and head.
      const [d, own] = nearest(x * 15 + z * 5, y * 15 - z * 6), wide = (plan.like === 'cheetah' ? 0 : 1) * clamp((y - 0.45) * 5) * clamp((s.poll[0] - 0.12 - x) * 8), ring = Math.abs(d - 0.3 * wide) - 0.09 - 0.04 * own - (1 - wide) * 0.1;
      c = mix(c, mul(plan.coat, 0.75), clamp((0.3 - d) * 6) * wide); c = mix(c, dark, 0.92 * clamp(0.5 - ring * 14));
    }
    if (plan.marks === 'band') c = mix(c, dark, 0.88 * clamp((0.045 - Math.abs(y - keel - 0.15 - 0.06 * x)) * 50) * clamp((0.36 - Math.abs(x + 0.02)) * 14));
    if (plan.marks !== 'plain' && !hunter || heavy) c = mix(c, dark, 0.6 * clamp((0.3 - y) * 6));
    // Pale throat and lips, a dark bridge to the nose, a pale ring round the eye with a dark corner.
    const near = Math.hypot(x - eye[0], y - eye[1], z - eye[2]), f = ((x - s.poll[0]) * (s.nose[0] - s.poll[0]) + (y - s.poll[1]) * (s.nose[1] - s.poll[1])) / plan.muzzle ** 2, up = (x - s.poll[0]) * -Math.sin(s.nod) + (y - s.poll[1]) * Math.cos(s.nod);
    if (f > 0 && x > s.poll[0] - 0.05) {
      c = mix(c, belly, (heavy ? 0.15 : 0.8) * clamp((-0.3 * k - up) / (0.3 * k)) * clamp(f * 5) * clamp((up + 2.2 * k) / (0.5 * k)));
      c = mix(c, mul(plan.coat, 0.5), 0.55 * clamp((up - 0.18 * k) / (0.2 * k)) * clamp((f - 0.3) * 5) * clamp(1.4 - (z / k) * 4));
      c = mix(c, belly, (heavy ? 0.1 : hunter ? 0.2 : 0.4) * clamp(1 - (near - size * 1.35) / (size * 0.5)));
      c = mix(c, [0.02, 0.016, 0.014], clamp(1 - (near - size * 1.02) / (size * 0.25)));
      // The line of the lips, and the tear groove running down from the front corner of the eye.
      const lips = up + (hunter ? 0.33 : 0.2) * k + 0.1 * k * Math.sin(f * 5), tear = Math.abs((y - eye[1]) + 1.1 * (x - eye[0])) / size;
      c = mix(c, [0.03, 0.022, 0.02], 0.85 * clamp(1.5 - Math.abs(lips) / (0.035 * k)) * clamp((f - (hunter ? 0.42 : 0.62)) * 14));
      c = mix(c, mul(plan.coat, 0.3), (heavy ? 0 : 0.6) * clamp(1.3 - tear * 3) * clamp((x - eye[0]) / size * 2 - 1) * clamp(3 - (x - eye[0]) / size));
    }
    return c;
  };
  // Bare skin: the nose and lips. Hair is short on the face and legs, and long on the neck, the breast and the brush of the tail.
  const bare = (p) => { const f = (p[0] - s.poll[0]) * Math.cos(s.nod) + (p[1] - s.poll[1]) * Math.sin(s.nod), up = -(p[0] - s.poll[0]) * Math.sin(s.nod) + (p[1] - s.poll[1]) * Math.cos(s.nod); return hunter ? clamp((f - plan.muzzle * 0.985) * 120) * clamp((up + 0.1 * k) * 160) * clamp((0.2 * k - Math.abs(p[2])) * 160 + 0.5) : clamp((f - plan.muzzle * 0.9) * 40) * clamp((k * 0.42 - Math.abs(p[2])) * 80 + 0.3); };
  const long = (p, legs) => { if (legs) return 0.12 + 0.5 * plan.fur * clamp((p[1] - 0.3) * 3); if (p[0] > s.poll[0] - 0.02) return 0.1; const ruff = clamp((p[0] - plan.length * 0.28) * 6); return plan.fur * (0.6 + 0.4 * ruff) + (plan.marks === 'mane' ? 0.2 * ruff : 0); };
  const code = (a, b = a, share = 0) => a + CODE * b + Math.min(0.5, share), coated = (hair) => BARE + (FURRED - BARE) * clamp(hair);
  // The near model is finer on the face, and wherever the pattern of the coat changes from one point to the next.
  if (q === 0) for (let k2 = 0; k2 < 2; k2++) {
    const shades = skin.points.map(hide), face = skin.points.map((p) => p[0] > s.poll[0] - 0.03 && Math.hypot(p[0] - s.poll[0], p[1] - s.poll[1]) < plan.muzzle * 1.25), lip = skin.points.map((p) => p[0] > s.poll[0] + 0.03 && Math.hypot(p[0] - eye[0], p[1] - eye[1]) < size * 2.4);
    skin = refine(skin, held, (a, b) => (k2 === 0 ? face[a] && face[b] : lip[a] && lip[b]) || (k2 === 0 && Math.abs(shades[a][0] - shades[b][0]) > 0.11));
  }
  const ready = skin.points.map((p, i) => {
    const [[a, wa], [b, wb] = [a, 0], [c, wc] = [a, 0]] = held[i], n = skin.normals[i], toe = (a - BONES.length) % LEG_BONES === 4 && a >= BONES.length, horny = !hunter && toe && p[1] < plan.sole + 0.004, wet = bare(p);
    // Less sky reaches the belly, the inside of the legs and the folds between them.
    const out = skin.distance(p[0] + n[0] * 0.07, p[1] + n[1] * 0.07, p[2] + n[2] * 0.07) / 0.07, q0 = p[1] < 0 ? [p[0], 0, p[2]] : p;
    return [q0, n, p[0], p[1], horny ? hoof : mix(hide(p), nosed, wet), coated(horny || wet > 0.5 ? 0 : long(p, a >= BONES.length)), code(a, b, wb / (wa + wb)), packShade((0.3 + 0.7 * clamp(out)) * (0.8 + 0.2 * clamp(n[1] + 0.8)), c, wc)];
  });
  for (const i of skin.triangles) m.push(...ready[i]);
  // Thin parts are laid on as tubes, each fixed to one bone.
  const place = (first) => { for (let j = first; j < m.v.length; j += VERTEX_FLOATS) { m.v[j + 6] = m.v[j]; m.v[j + 7] = m.v[j + 1]; } };
  const tube = (bone, path, sides, col, hair = 0) => { const first = m.v.length; m.tube(path, sides, plan.coat, coated(hair), () => code(bone), 1, typeof col === 'function' ? col : () => col); place(first); };
  // The tail is one tube along a curve. Each ring follows the two bones it lies between.
  const root = [s.dock[0] + 0.08, s.dock[1] - 0.01], joints = [root, s.dock, ...s.tail].map((p) => [p[0], p[1], 0]), end = plan.marks === 'mane' || !hunter || cat ? dark : mul(plan.coat, 0.5);
  const dog = hunter && !cat, thick = cat ? 0.026 : dog ? 0.034 : heavy ? 0.02 : 0.024, steps = [28, 12, 5][q], last = joints.length - 1, tailed = [], ruled = [];
  // How thick it is along its length: a dog's is a brush, an ox's a whip with a tassel, a deer's short and broad.
  const wide = (u) => (dog ? 1.15 + 0.85 * Math.sin(Math.PI * clamp((u - 0.2) / 0.85)) : cat ? 1.35 - 0.45 * u : heavy ? 1.25 - 0.7 * u + 1.5 * Math.exp(-(((u - 0.88) / 0.08) ** 2)) : 1.5 - 0.35 * u) * Math.min(1, (hunter || heavy ? 9 : 2.4) * (1 - u) + 0.05);
  for (let i = 0; i <= steps; i++) { const u = i / steps, f = Math.min(last - 0.001, u * last), j = Math.floor(f); tailed.push({ p: bow(joints, j, f - j), r: thick * wide(u) + (u < 0.25 ? (0.25 - u) * 0.09 : 0) }); ruled.push(u * last); }
  const along = (p) => { let best = 0, d = Infinity; tailed.forEach(({ p: c }, i) => { const e = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + p[2] ** 2 * 0; if (e < d) { d = e; best = i; } }); return ruled[best]; };
  const chain = [B.pelvis, B.dock, B.tail, B.tuft], follow = (p) => { const f = along(p), n = Math.min(3, Math.floor(f)), w = f - n; return w < 0.3 && n > 0 ? code(chain[n], chain[n - 1], 0.5 - w / 0.6) : w > 0.7 && n < 3 ? code(chain[n], chain[n + 1], (w - 0.7) / 0.6) : code(chain[n]); };
  const start = m.v.length;
  m.tube(tailed, [12, 7, 4][q], plan.coat, coated(dog ? 1 : 0.45), follow, 0.9, (p, u) => mix(plan.coat, !hunter && !heavy && p[0] > s.dock[0] - 0.02 ? belly : end, clamp((u - (dog ? 0.72 : 0.78)) * 7)));
  place(start);
  if (q === 2) return m.done();
  for (const side of [-1, 1]) {
    // An ear is a leaf of gristle rolled into a tube at its root and opening toward the tip. It grows from the
    // skin behind and below the horn, and points away from it.
    const set = earSet(plan), way = unit([set.way[0], set.way[1], set.way[2] * side]), from = onSkin(skin, [...s.along(plan.ear[0], k * plan.ear[1])], side), L = plan.ears;
    let open = [set.open[0], set.open[1], set.open[2] * side]; const over = open[0] * way[0] + open[1] * way[1] + open[2] * way[2]; open = unit(open.map((v, i) => v - over * way[i]));
    const across = [way[1] * open[2] - way[2] * open[1], way[2] * open[0] - way[0] * open[2], way[0] * open[1] - way[1] * open[0]], rows = [18, 6][q], turns = [14, 5][q], bone = code(side < 0 ? B.earLeft : B.earRight), leaf = [];
    for (let i = 0; i <= rows; i++) {
      const u = i / rows, half = set.broad * L * (0.42 + 0.58 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95)) ** 0.8) * Math.sqrt(Math.max(0, 1 - u ** set.point)), span = 2.75 - 1.75 * clamp(u * 1.5), R = half / Math.max(0.5, Math.sin(Math.min(span, Math.PI / 2))), thin = Math.min(R * 0.45, L * (0.05 - 0.028 * u)), ring = [];
      const put = (r, a, v) => { const o = R * 0.35 - r * Math.cos(a), w = r * Math.sin(a), up = (u - 0.1) * L - 0.05 * L * Math.abs(v) * u; ring.push({ p: from.map((c, n) => c + way[n] * up + open[n] * (o + set.bow * L * u * u) + across[n] * w), inner: r < R }); };
      for (let j = 0; j <= turns; j++) { const v = (j / turns) * 2 - 1; put(R, v * span, v); }
      for (let j = turns; j >= 0; j--) { const v = (j / turns) * 2 - 1; put(R - thin, v * span * 0.96, v); }
      ring.push(ring[0]); leaf.push(ring);
    }
    // Each point takes the mean slope of the faces round it, except across the thin edge between outside and lining.
    const lining = mix(belly, [0.3, 0.16, 0.13], 0.45), first = m.v.length, faces = [];
    for (const ring of leaf) for (const o of ring) o.n = [0, 0, 0];
    for (let i = 0; i < rows; i++) for (let j = 0; j + 1 < leaf[i].length; j++) {
      const c = [leaf[i][j], leaf[i][j + 1], leaf[i + 1][j], leaf[i + 1][j + 1]], e = c[1].p.map((v, n) => v - c[0].p[n] + c[3].p[n] - c[2].p[n]), f = c[2].p.map((v, n) => v - c[0].p[n] + c[3].p[n] - c[1].p[n]);
      const n = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]], edge = c[0].inner !== c[1].inner;
      if (!edge) for (const o of c) o.n = o.n.map((v, k) => v + n[k]);
      faces.push([c, i, edge ? unit(n) : null]);
    }
    const col = (o, row) => (o.inner ? mul(lining, 0.55 + 0.45 * clamp((row / rows) * 1.6)) : row > rows * 0.8 ? mix(plan.coat, dark, 0.7) : plan.coat);
    for (const [c, i, flat] of faces) for (const [o, row] of [[c[0], i], [c[1], i], [c[2], i + 1], [c[1], i], [c[3], i + 1], [c[2], i + 1]]) m.push(o.p, flat ?? unit(o.n), o.p[0], o.p[1], col(o, row), coated(o.inner ? 0.02 : 0.1), bone, o.inner ? 0.75 : 1);
    place(first);
    if (q === 0) {
      // An eyeball with its iris and pupil: a long slot lying level in a grazer, round in a hunter.
      const look = hunter ? [0.5, 0.12, 0.86] : [0.1, 0.02, 1], l = Math.hypot(...look), gaze = [look[0] / l, look[1] / l, (side * look[2]) / l], iris = hunter ? (cat ? [0.42, 0.27, 0.05] : [0.36, 0.2, 0.04]) : [0.03, 0.018, 0.011], first2 = m.v.length;
      ball(m, [eye[0], eye[1], side * eye[2]], [size, size, size], (p) => { const d = [p[0] / size, p[1] / size, p[2] / size], to = d[0] * gaze[0] + d[1] * gaze[1] + d[2] * gaze[2], flat = hunter ? Math.sqrt(Math.max(0, 1 - to * to)) : Math.hypot(d[0] * 0.55, d[1] * 1.7); return to < 0.5 ? [0.1, 0.06, 0.05] : flat < (hunter ? 0.3 : 0.42) ? [0.003, 0.003, 0.004] : iris; }, coated(0), code(B.head), 16, 24, 2);
      place(first2);
      ball(m, at(0.955, hunter ? 0.02 : 0.12, side * (hunter ? 0.12 : 0.2)), [k * 0.07, k * 0.055, k * 0.075], [0.006, 0.004, 0.004], coated(0), code(B.head), 5, 7);
      if (hunter) {
        // The long teeth, and claws: a dog's show, a cat's stay sheathed.
        tube(B.head, [{ p: at(0.86, -0.28, side * 0.19), r: k * 0.055 }, { p: at(0.87, -0.56, side * 0.2), r: k * 0.03 }, { p: at(0.85, -0.68, side * 0.2), r: 0.001 }], 6, [0.62, 0.56, 0.42]);
        tube(B.jaw, [{ p: at(0.92, -0.42, side * 0.14), r: k * 0.045 }, { p: at(0.93, -0.24, side * 0.15), r: 0.001 }], 6, [0.62, 0.56, 0.42]);
      }
    }
    // Horns grow from the bone of the skull. Each starts inside it, so its root is always closed by skin.
    if (plan.horns !== 'none') {
      const lines = hornLines(plan, s), root = lines[0].points[1], h = plan.horn, horn = (p) => mix([0.17, 0.135, 0.1], [0.055, 0.045, 0.038], clamp(Math.hypot(p[0] - root[0], p[1] - root[1], Math.abs(p[2]) - root[2]) / h)), hs = q === 0 ? 12 : 4;
      for (const { points, thick: r, ringed } of lines) {
        const path = [], n = q === 0 ? 40 : 7;
        for (let i = 0; i <= n; i++) { const u = i / n, f = Math.min(points.length - 1.001, u * (points.length - 1)), j = Math.floor(f), p = bow(points, j, f - j); path.push({ p: [p[0], p[1], p[2] * side], r: r * (1 - u) ** 0.7 * (ringed && q === 0 && u > 0.12 && u < 0.72 && i % 2 ? 1.12 : 1) + 0.0012 }); }
        tube(B.head, path, hs, horn);
      }
    }
  }
  if (hunter && q === 0) {
    tube(B.jaw, [{ p: at(0.3, -0.42), r: k * 0.2 }, { p: at(0.66, -0.36), r: k * 0.17 }, { p: at(0.88, -0.32), r: k * 0.05 }], 8, [0.42, 0.13, 0.12]);
    for (const leg of [0, 1, 2, 3]) for (const w of [-1.5, -0.52, 0.52, 1.5]) { const J = s.legs[leg].at, z = s.legs[leg].z + w * 0.0178 * plan.leg, x = J[5][0] - (Math.abs(w) > 1 ? 0.018 : 0); if (!cat) tube(BONES.length + leg * LEG_BONES + 4, [{ p: [x - 0.012, 0.018, z], r: 0.006 }, { p: [x + 0.008, 0.012, z], r: 0.004 }, { p: [x + 0.018, 0.002, z], r: 0.0008 }], 5, [0.05, 0.04, 0.035]); }
  }
  return m.done();
}
/** Distance to the nearest of a scatter of points, one to a square, and that point's own number. */
function nearest(u, v) {
  const hash = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); }, i0 = Math.floor(u), j0 = Math.floor(v); let best = 9, own = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) { const d = Math.hypot(i + 0.2 + 0.6 * hash(i, j) - u, j + 0.2 + 0.6 * hash(i + 57, j) - v); if (d < best) { best = d; own = hash(i, j + 91); } }
  return [best, own];
}

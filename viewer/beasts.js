// Bodies for the grazers and predators of a world, built from a plan drawn from the planet's
// seed. The bones keep proportions measured on living animals, the muscles lie where they do on
// them, and one smooth skin is drawn over the lot. sim/gait.js moves the bones.
// In a vertex of tile -26, sway holds the two bones it follows and the share of the second
// (first + CODE second + share), and the sheet coordinates hold its place on the body at rest,
// so the coat stays with the skin. The tile number itself runs from -26.4 for bare skin and horn
// to -26 for the longest hair. A shade above 1 marks an eye.
import { Mesh } from './flora.js';
import { feetOf, flesh, hornLines } from './flesh.js';
import { clamp, coatOf, coverOf, mix, mul } from './hide.js';
import { stream } from './sim/forest.js';
import { BARE, BONES, CODE, FURRED, LEG_BONES, packShade, skeleton, WING_BONES, WINGS } from './sim/gait.js';
import { drape, refine, skinCones } from './sim/surface.js';
import { eyesOnSkin, trimmer } from './trims.js';

export { flesh, hornLines };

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

/** One animal. q is the level of detail, 0 near to 2 far. */
export function buildBeast(plan, q) {
  const m = new Mesh(), s = skeleton(plan), cell = [0.0145, 0.034, 0.074][q] * (plan.length > 1.6 ? 1.25 : 1), hoof = [0.05, 0.042, 0.036];
  const cones = flesh(s, cell * 0.72), coarse = skinCones(cones, cell), limb = (b) => (b < BONES.length ? -1 : b < WINGS ? Math.floor((b - BONES.length) / LEG_BONES) : 100 + Math.floor((b - WINGS) / WING_BONES)), held = drape(cones, limb, coarse, [32, 8, 3][q] * (plan.neck > 0.8 ? 3 : 1));
  const eyes = eyesOnSkin(plan, s, coarse), coat = coatOf(plan, s, eyes), hoofed = feetOf(plan) === 'hoof', code = (a, b = a, share = 0) => a + CODE * b + Math.min(0.5, share);
  // How much of a point belongs to a leg, so that a pale belly stops there.
  const limbed = (i) => held[i].reduce((sum, [b, w]) => sum + (b >= BONES.length && b < WINGS ? w : 0), 0);
  let skin = coarse;
  // The near model is finer on the face, and wherever the pattern of the coat changes from one point to the next.
  if (q === 0) for (let pass = 0; pass < 2; pass++) {
    const shades = skin.points.map((p, i) => coat.colour(p, limbed(i))), face = skin.points.map((p) => p[0] > s.poll[0] - 0.03 && Math.hypot(p[0] - s.poll[0], p[1] - s.poll[1]) < plan.muzzle * 1.25), lip = skin.points.map((p) => p[0] > s.poll[0] + 0.03 && eyes.some((e) => Math.hypot(p[0] - e.at[0], p[1] - e.at[1]) < e.size * 2.4));
    skin = refine(skin, held, (a, b) => (pass === 0 ? face[a] && face[b] : lip[a] && lip[b]) || Math.abs(shades[a][0] - shades[b][0]) + Math.abs(shades[a][2] - shades[b][2]) > (pass === 0 ? 0.09 : 0.16));
  }
  const ready = skin.points.map((p, i) => {
    const [[a, wa], [b, wb] = [a, 0], [c, wc] = [a, 0]] = held[i], n = skin.normals[i], leg = a >= BONES.length && a < WINGS, horny = hoofed && leg && (a - BONES.length) % LEG_BONES === 4 && a < WINGS && p[1] < plan.sole + 0.004, wet = coat.bare(p);
    // Less sky reaches the belly, the inside of the legs and the folds between them.
    const out = skin.distance(p[0] + n[0] * 0.07, p[1] + n[1] * 0.07, p[2] + n[2] * 0.07) / 0.07, on = p[1] < 0 && !plan.swim ? [p[0], 0, p[2]] : p;
    return [on, n, p[0], p[1], horny ? hoof : mix(coat.colour(p, limbed(i)), coat.nosed, wet), horny || wet > 0.5 ? BARE : coat.naked?.(p[0], p[1], limbed(i)) > 0.5 ? BARE + (FURRED - BARE) * (p[1] > plan.back ? 0.07 : 0) : coverOf(plan, coat.hair(p, leg)), code(a, b, wb / (wa + wb)), packShade((0.3 + 0.7 * clamp(out)) * (0.8 + 0.2 * clamp(n[1] + 0.8)), c, wc)];
  });
  for (const i of skin.triangles) m.push(...ready[i]);
  trimmer(m, plan, s, coat, coarse, held, q).all();
  return m.done();
}

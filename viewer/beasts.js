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
import { animal, express } from './sim/genome.js';
import { drape, refine, skinCones } from './sim/surface.js';
import { eyesOnSkin, trimmer } from './trims.js';

export { flesh, hornLines };

// The animals a planet may have for each part, all known species. Seeds pick one and vary its coat and size of parts a little.
const RANKS = [['red deer', 'pronghorn', 'zebra', 'gazelle'], ['bison', 'buffalo', 'rhinoceros'], ['wolf', 'lion', 'cheetah', 'leopard']];
// Those of cool country, and those of hot country.
const COOL = ['red deer', 'pronghorn', 'bison', 'wolf'];
/** The body plans of a planet: light grazer, heavy grazer, predator. With a mean temperature in C, only kinds that live in such a climate. */
export function bodyPlans(seed, meanC = null) {
  const r = stream(seed ^ 0xb0d1e5);
  return RANKS.map((all) => { const names = meanC === null ? all : all.filter((n) => COOL.includes(n) === meanC < 18), o = animal(names[Math.floor(r() * names.length)]), plan = express({ ...o, horn: o.horn * (0.9 + 0.2 * r()), neck: o.neck * (0.96 + 0.08 * r()) }), warm = 0.92 + 0.16 * r(); return { ...plan, coat: plan.coat.map((v, i) => v * (i === 2 ? 2 - warm : warm)) }; });
}

/** The parts of its share a bone hands to its neighbour. The skin over the top of a thigh or upper arm stays with the trunk, more so ahead of the thigh, where it is the loose fold of the flank. */
const rootsOf = (s) => (p, bone) => {
  // The jaw carries nothing above the hinge.
  if (bone === BONES.indexOf('jaw')) { const up = (p[1] - s.poll[1]) * Math.cos(s.nod) - (p[0] - s.poll[0]) * Math.sin(s.nod); return [p[0] < s.poll[0] ? BONES.indexOf('throat') : BONES.indexOf('head'), Math.max(0, Math.min(1, (up / s.plan.skull + 0.45) * 5))]; }
  const n = bone - BONES.length, leg = n >= 0 && n % LEG_BONES === 0 ? s.legs[n / LEG_BONES] : null; if (!leg) return null;
  const [[ax, ay], [bx, by]] = leg.at, dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy, t = ((p[0] - ax) * dx + (p[1] - ay) * dy) / long, ahead = ((p[0] - ax) * -dy + (p[1] - ay) * dx) / Math.sqrt(long), ramp = Math.max(0, Math.min(1, (t + 0.1) / 0.85)), own = ramp * ramp * (3 - 2 * ramp);
  const front = leg.fore ? 0 : 0.75 * Math.max(0, Math.min(1, (ahead - 0.02) / 0.07)) * (1 - own * own); return [leg.fore ? leg.body : p[0] > ax + 0.03 ? BONES.indexOf('loin') : BONES.indexOf('pelvis'), 1 - own * (1 - front)];
};

/** One animal. q is the level of detail, 0 near to 2 far. */
export function buildBeast(plan, q) {
  const m = new Mesh(), s = skeleton(plan), cell = [0.0145, 0.034, 0.074][q] * (plan.length > 1.6 ? 1.25 : 1), hoof = [0.05, 0.042, 0.036];
  const { parts, swells } = flesh(s, cell * 0.72), coarse = skinCones(parts, cell, swells), limb = (b) => (b < BONES.length ? -1 : b < WINGS ? Math.floor((b - BONES.length) / LEG_BONES) : 100 + Math.floor((b - WINGS) / WING_BONES)), held = drape(parts, limb, coarse, [32, 8, 3][q] * (plan.neck > 0.8 ? 3 : 1), rootsOf(s));
  const eyes = eyesOnSkin(plan, s, coarse), coat = coatOf(plan, s, eyes), hoofed = feetOf(plan) === 'hoof', code = (a, b = a, share = 0) => a + CODE * b + Math.min(0.5, share);
  // How much of a point belongs to a leg, so that a pale belly stops there.
  const limbed = (i) => held[i].reduce((sum, [b, w]) => sum + (b >= BONES.length && b < WINGS ? w : 0), 0);
  let skin = coarse;
  // The near model is finer on the face, and wherever the pattern of the coat changes from one point to the next.
  if (q === 0) for (let pass = 0; pass < 2; pass++) {
    const shades = skin.points.map((p, i) => coat.colour(p, limbed(i))), face = skin.points.map((p) => p[0] > s.poll[0] - 0.03 && Math.hypot(p[0] - s.poll[0], p[1] - s.poll[1]) < plan.muzzle * 1.25), lip = skin.points.map((p) => p[0] > s.poll[0] + 0.03 && eyes.some((e) => Math.hypot(p[0] - e.at[0], p[1] - e.at[1]) < e.size * 2.4));
    skin = refine(skin, held, (a, b) => (pass === 0 ? (face[a] && face[b]) || Math.abs(shades[a][0] - shades[b][0]) + Math.abs(shades[a][2] - shades[b][2]) > 0.12 : lip[a] && lip[b]));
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

// Creatures as data. A genome is a flat list of traits, each with a range taken from living
// animals or a little beyond. express() turns it into the body plan that beasts.js builds and gait.js
// moves. A genome can be written by hand, started from a known animal, drawn at random, crossed
// with another, or left to evolve until it fits a world. The studio, the command line and the
// ground view all use this one file. The same seed always gives the same creature.
import { stream, seedOf } from './forest.js';

export const GROUPS = ['Body', 'Legs', 'Head', 'Eyes', 'Limbs', 'Tail', 'Back', 'Skin'];
const G = 9.81, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;

/** Every trait: its group, label, range or choices, and the unit it is counted in. Lengths are shares of the shoulder height unless they say metres. */
export const TRAITS = {
  size: { group: 'Body', label: 'Height at the shoulder', range: [0.15, 6], unit: 'm', log: true },
  length: { group: 'Body', label: 'Length of the trunk', range: [0.75, 2.4] },
  girth: { group: 'Body', label: 'Depth of the chest', range: [0.12, 0.34] },
  broad: { group: 'Body', label: 'Width of the chest', range: [0.55, 1.4] },
  tuck: { group: 'Body', label: 'Drawn-in belly', range: [0, 0.5] },
  hump: { group: 'Body', label: 'Shoulder hump', range: [0, 0.28] },
  slope: { group: 'Body', label: 'Slope of the back', range: [-0.22, 0.1] },
  erect: { group: 'Body', label: 'Upright on two legs', range: [0, 1.1], unit: 'rad' },
  life: { group: 'Body', label: 'Way of life', choices: ['land', 'fish', 'whale'] },
  diet: { group: 'Body', label: 'Food', choices: ['plants', 'meat'] },
  pairs: { group: 'Legs', label: 'Pairs of legs', range: [0, 4], whole: true },
  leg: { group: 'Legs', label: 'Thickness', range: [0.6, 2.4] },
  spring: { group: 'Legs', label: 'Long lower legs', range: [0, 1] },
  stance: { group: 'Legs', label: 'Width of the stance', range: [0.8, 2] },
  foot: { group: 'Legs', label: 'Foot', choices: ['hoof', 'paw', 'talon', 'pad', 'point'] },
  neck: { group: 'Head', label: 'Length of the neck', range: [0.18, 1.7] },
  rise: { group: 'Head', label: 'Angle of the neck', range: [0, 1.4], unit: 'rad' },
  nape: { group: 'Head', label: 'Thickness of the neck', range: [0.05, 0.22] },
  head: { group: 'Head', label: 'Kind of head', choices: ['deer', 'ox', 'canine', 'feline', 'reptile', 'beak', 'shark', 'whale', 'mask'] },
  skull: { group: 'Head', label: 'Height of the head', range: [0.05, 0.19] },
  muzzle: { group: 'Head', label: 'Length of the head', range: [0.14, 0.55] },
  ears: { group: 'Head', label: 'Ears', range: [0, 0.4] },
  horns: { group: 'Head', label: 'Horns', choices: ['none', 'spikes', 'curved', 'branched', 'short', 'wide', 'ram', 'nose', 'crown'] },
  horn: { group: 'Head', label: 'Length of the horns', range: [0.06, 0.8] },
  tusks: { group: 'Head', label: 'Tusks', range: [0, 0.6] },
  tendrils: { group: 'Head', label: 'Feelers at the mouth', range: [0, 4], whole: true },
  tendril: { group: 'Head', label: 'Length of the feelers', range: [0.05, 0.4] },
  eyes: { group: 'Eyes', label: 'Eyes', range: [0, 8], whole: true },
  eye: { group: 'Eyes', label: 'Size', range: [0.07, 0.36] },
  stalk: { group: 'Eyes', label: 'Stalks', range: [0, 1.6] },
  iris: { group: 'Eyes', label: 'Colour', colour: true },
  arms: { group: 'Limbs', label: 'Pairs of arms', range: [0, 2], whole: true },
  arm: { group: 'Limbs', label: 'Length of the arms', range: [0.15, 0.9] },
  wings: { group: 'Limbs', label: 'Wings or side fins', choices: ['none', 'skin', 'feather', 'fin'] },
  span: { group: 'Limbs', label: 'Span', range: [0.5, 7] },
  tail: { group: 'Tail', label: 'Length', range: [0.05, 1.8] },
  muscle: { group: 'Tail', label: 'Muscle', range: [0, 0.2] },
  end: { group: 'Tail', label: 'End', choices: ['plain', 'tuft', 'fan', 'club', 'fin', 'fluke', 'sting', 'ribbon'] },
  endWide: { group: 'Tail', label: 'Size of the end', range: [0.12, 1.2] },
  crest: { group: 'Back', label: 'Along the back', choices: ['none', 'mane', 'sail', 'spines', 'plates', 'frill'] },
  crestTall: { group: 'Back', label: 'Height', range: [0.05, 0.6] },
  fin: { group: 'Back', label: 'Fin on the back', range: [0, 0.6] },
  skin: { group: 'Skin', label: 'Skin', choices: ['fur', 'hide', 'scales', 'feathers'] },
  fur: { group: 'Skin', label: 'Length of the fur', range: [0.1, 1] },
  marks: { group: 'Skin', label: 'Pattern', choices: ['plain', 'stripes', 'spots', 'rosettes', 'net', 'patches', 'saddle', 'band', 'back', 'rings', 'mane', 'bare'] },
  coat: { group: 'Skin', label: 'Coat', colour: true },
  under: { group: 'Skin', label: 'Belly', colour: true },
  ink: { group: 'Skin', label: 'Pattern colour', colour: true },
  glow: { group: 'Skin', label: 'Light it gives off', range: [0, 1] },
  glowColour: { group: 'Skin', label: 'Colour of the light', colour: true },
};

const DEER = {
  name: 'red deer', size: 1.2, length: 1, girth: 0.215, broad: 0.84, tuck: 0.2, hump: 0, slope: 0.015, erect: 0, life: 'land', diet: 'plants',
  pairs: 2, leg: 1, spring: 1, stance: 1, foot: 'hoof', neck: 0.54, rise: 0.95, nape: 0.09, head: 'deer', skull: 0.08, muzzle: 0.275, ears: 0.15, horns: 'branched', horn: 0.6, tusks: 0, tendrils: 0, tendril: 0.15,
  eyes: 2, eye: 0.2, stalk: 0, iris: '#2b1d12', arms: 0, arm: 0.4, wings: 'none', span: 2.5, tail: 0.17, muscle: 0, end: 'plain', endWide: 0.3, crest: 'none', crestTall: 0.2, fin: 0,
  skin: 'fur', fur: 0.35, marks: 'plain', coat: '#8d6a49', under: '#cfc3ae', ink: '#3a2a1c', glow: 0, glowColour: '#4be0ff',
};
const MEAT = { diet: 'meat', foot: 'paw', horns: 'none', rise: 0.46, neck: 0.34, eye: 0.135, iris: '#a3762f', slope: 0 };
/** Known animals to start from. Shoulder heights and shapes are typical of the living species, and the last ones are made up. */
export const ANIMALS = {
  'red deer': {},
  giraffe: { size: 2.9, length: 0.75, girth: 0.18, broad: 0.8, tuck: 0.1, slope: -0.12, leg: 0.95, neck: 1.35, rise: 1.12, nape: 0.075, skull: 0.065, muzzle: 0.24, ears: 0.09, horns: 'spikes', horn: 0.07, tail: 0.4, end: 'tuft', fur: 0.2, marks: 'net', coat: '#e6cfa4', under: '#efe2c6', ink: '#9a5a2a' },
  zebra: { size: 1.35, length: 1.1, girth: 0.235, broad: 0.92, tuck: 0.12, leg: 1.12, neck: 0.5, rise: 0.8, nape: 0.12, skull: 0.095, muzzle: 0.34, ears: 0.13, horns: 'none', tail: 0.42, end: 'tuft', crest: 'mane', crestTall: 0.09, fur: 0.25, marks: 'stripes', coat: '#efe9dc', under: '#f4f0e6', ink: '#1a1512' },
  bison: { size: 1.6, length: 1.2, girth: 0.285, broad: 1.04, tuck: 0.04, hump: 0.15, slope: -0.09, leg: 1.55, spring: 0.55, neck: 0.38, rise: 0.12, nape: 0.2, head: 'ox', skull: 0.145, muzzle: 0.35, ears: 0.13, horns: 'short', horn: 0.35, eye: 0.15, tail: 0.44, end: 'tuft', fur: 0.8, marks: 'mane', coat: '#7a5636' },
  rhinoceros: { size: 1.7, length: 1.5, girth: 0.33, broad: 1.1, tuck: 0, hump: 0.03, slope: -0.02, leg: 2.0, spring: 0.1, foot: 'pad', neck: 0.36, rise: 0.05, nape: 0.21, head: 'ox', skull: 0.14, muzzle: 0.46, ears: 0.12, horns: 'nose', horn: 0.34, eye: 0.1, tail: 0.38, end: 'tuft', skin: 'hide', coat: '#8d867c', under: '#9c948a' },
  wolf: { ...MEAT, size: 0.8, length: 1.08, girth: 0.22, broad: 0.8, tuck: 0.42, leg: 1.12, spring: 0.35, nape: 0.122, head: 'canine', skull: 0.118, muzzle: 0.315, ears: 0.15, tail: 0.5, fur: 0.75, marks: 'saddle', coat: '#8f8574', under: '#cfc6b2' },
  lion: { ...MEAT, size: 1.05, length: 1.24, girth: 0.215, broad: 0.85, tuck: 0.26, leg: 1.62, spring: 0.12, nape: 0.17, head: 'feline', skull: 0.132, muzzle: 0.25, ears: 0.085, tail: 0.68, end: 'tuft', fur: 0.45, marks: 'mane', coat: '#b0916a', under: '#d8c8ab', ink: '#4a3019', eye: 0.155 },
  cheetah: { ...MEAT, size: 0.8, length: 1.2, girth: 0.2, broad: 0.72, tuck: 0.48, leg: 1.1, spring: 0.32, nape: 0.095, head: 'feline', skull: 0.1, muzzle: 0.21, ears: 0.08, tail: 0.78, fur: 0.35, marks: 'spots', coat: '#bf9c69', under: '#e6dcc6', ink: '#1d1510' },
  ostrich: { size: 1.2, length: 0.92, girth: 0.185, broad: 1, tuck: 0.05, pairs: 1, leg: 1.25, spring: 1, stance: 0.9, foot: 'talon', neck: 1.0, rise: 1.25, nape: 0.05, head: 'beak', skull: 0.062, muzzle: 0.17, ears: 0, horns: 'none', eye: 0.36, wings: 'feather', span: 1.5, tail: 0.2, end: 'fan', endWide: 0.42, skin: 'feathers', marks: 'bare', coat: '#2a2523', under: '#b99c8c', ink: '#efe8dc' },
  raptor: { ...MEAT, size: 0.75, length: 1.05, girth: 0.17, broad: 0.72, tuck: 0.35, erect: 0.1, pairs: 1, leg: 1.2, spring: 0.7, foot: 'talon', neck: 0.52, rise: 0.85, nape: 0.085, head: 'reptile', skull: 0.095, muzzle: 0.34, ears: 0, eye: 0.17, iris: '#d8a020', arms: 1, arm: 0.5, tail: 1.25, muscle: 0.1, skin: 'scales', marks: 'rings', coat: '#8a7a50', under: '#d6cba4', ink: '#39301f' },
  crocodile: { ...MEAT, size: 0.42, length: 2.4, girth: 0.32, broad: 1.4, tuck: 0, leg: 1.9, spring: 0.1, stance: 1.5, neck: 0.36, rise: 0.05, nape: 0.2, head: 'reptile', skull: 0.16, muzzle: 0.55, ears: 0, eye: 0.12, tail: 1.8, muscle: 0.2, crest: 'plates', crestTall: 0.07, skin: 'scales', marks: 'back', coat: '#7c7a5a', under: '#c9c19a', ink: '#3b3a28' },
  dolphin: { ...MEAT, size: 0.9, life: 'whale', pairs: 0, length: 1.9, girth: 0.25, broad: 0.86, neck: 0.3, rise: 0.02, nape: 0.2, head: 'whale', skull: 0.13, muzzle: 0.42, ears: 0, eye: 0.1, wings: 'fin', span: 1.35, tail: 0.75, end: 'fluke', endWide: 0.62, fin: 0.24, skin: 'hide', marks: 'back', coat: '#a9b4bd', under: '#e8ecee', ink: '#4c5965' },
  shark: { ...MEAT, size: 0.9, life: 'fish', pairs: 0, length: 2.2, girth: 0.25, broad: 0.9, neck: 0.3, rise: 0, nape: 0.2, head: 'shark', skull: 0.17, muzzle: 0.4, ears: 0, eye: 0.1, iris: '#0b0b0b', wings: 'fin', span: 1.7, tail: 0.95, end: 'fin', endWide: 0.85, fin: 0.36, skin: 'hide', marks: 'back', coat: '#a4aaac', under: '#eceeec', ink: '#59636a' },
  dragon: { ...MEAT, size: 1.9, length: 1.35, girth: 0.21, broad: 0.85, tuck: 0.35, leg: 1.6, spring: 0.25, foot: 'talon', neck: 0.95, rise: 0.8, nape: 0.12, head: 'reptile', skull: 0.115, muzzle: 0.36, ears: 0, horns: 'crown', horn: 0.4, eye: 0.13, iris: '#ffb400', wings: 'skin', span: 6.2, tail: 1.55, muscle: 0.13, end: 'sting', endWide: 0.35, crest: 'spines', crestTall: 0.13, skin: 'scales', marks: 'back', coat: '#5b4337', under: '#a98a68', ink: '#2c1d18' },
  pterosaur: { ...MEAT, size: 0.5, length: 0.8, girth: 0.13, broad: 0.85, tuck: 0.3, leg: 0.75, spring: 0.55, foot: 'talon', neck: 0.95, rise: 0.75, nape: 0.055, head: 'beak', skull: 0.1, muzzle: 0.55, ears: 0, wings: 'skin', span: 7, tail: 0.1, horns: 'none', skin: 'fur', fur: 0.15, marks: 'back', coat: '#a08a6c', under: '#e4dccb', ink: '#41332a' },
  strider: { size: 2.2, length: 1.5, girth: 0.17, broad: 0.95, tuck: 0.1, pairs: 3, leg: 0.85, spring: 0.9, stance: 1.9, foot: 'point', neck: 0.6, rise: 0.9, nape: 0.075, head: 'mask', skull: 0.1, muzzle: 0.26, ears: 0, horns: 'none', eyes: 6, eye: 0.2, iris: '#0d2f38', tendrils: 2, tendril: 0.26, tail: 0.7, muscle: 0.07, crest: 'sail', crestTall: 0.32, skin: 'hide', marks: 'net', coat: '#5d7f86', under: '#b9c9bd', ink: '#22363c', glow: 0.6, glowColour: '#4be0ff' },
};
/** The full genome of a known animal. */
export function animal(name) { if (!(name in ANIMALS)) throw new Error(`No animal called "${name}".`); return { ...DEER, ...ANIMALS[name], name }; }

const hex = (rgb) => `#${rgb.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('')}`;
const rgbOf = (text) => [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16) / 255);
/** A colour as light, from the way it is written on a screen. */
export const lightOf = (text) => rgbOf(text).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const hsl = (h, s, l) => hex([0, 8, 4].map((n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }));

/** Checks a genome and fills in what is missing from a red deer. Throws an Error that names the trait and what it may be. */
export function readGenome(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('A creature is an object of traits.');
  const out = { ...DEER, name: 'creature' };
  for (const [key, value] of Object.entries(input)) {
    if (key === 'name') { if (typeof value !== 'string' || !value.trim() || value.length > 60) throw new Error('name must be 1 to 60 characters.'); out.name = value.trim(); continue; }
    if (key === 'format' || key === 'from') continue;
    const trait = TRAITS[key]; if (!trait) throw new Error(`There is no trait called "${key}".`);
    if (trait.choices && !trait.choices.includes(value)) throw new Error(`${key} must be one of: ${trait.choices.join(', ')}.`);
    if (trait.colour && !(typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))) throw new Error(`${key} must be a colour such as "#a5784b".`);
    if (trait.range && (typeof value !== 'number' || !(value >= trait.range[0] && value <= trait.range[1]) || (trait.whole && !Number.isInteger(value)))) throw new Error(`${key} must be a ${trait.whole ? 'whole ' : ''}number from ${trait.range[0]} to ${trait.range[1]}.`);
    out[key] = value;
  }
  return settle(out);
}

/** Changes that keep a body able to live: what swims has no legs, what grazes can reach the ground, what stands has legs. */
function settle(g) {
  // Limits are rounded inward to the steps traits are kept in, so that settling a settled creature changes nothing.
  const o = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1000) / 1000 : v])), under = (v) => Math.floor(v * 1000 + 1e-6) / 1000;
  if (o.life !== 'land') { o.pairs = 0; o.arms = 0; o.erect = 0; if (o.wings !== 'none') o.wings = 'fin'; o.girth = Math.max(o.girth, o.length * 0.09); o.neck = Math.min(o.neck, 0.5); o.rise = Math.min(o.rise, 0.3); o.tail = Math.max(o.tail, 0.4); if (o.end !== 'ribbon') o.end = o.life === 'whale' ? 'fluke' : 'fin'; if (o.skin === 'fur') o.skin = 'hide'; o.ears = 0; } else {
    o.pairs = Math.max(1, o.pairs); if (o.pairs > 1) o.erect = 0; o.arms = Math.min(o.arms, 4 - o.pairs);
    if (o.end === 'fin' || o.end === 'fluke' || o.end === 'ribbon') o.end = 'plain'; if (o.wings === 'fin') o.wings = 'skin';
    // A leg cannot be thicker than the space between it and the next one.
    // The body is made long enough for its legs first, so that the thinnest leg always fits.
    o.length = Math.max(o.length, o.pairs > 2 ? 0.62 * o.pairs * 0.72 : 0.47); o.leg = Math.min(o.leg, under((2.6 * o.length) / Math.max(2, o.pairs)));
  }
  // A mouth that cannot reach the ground cannot drink. A hunter may crouch, so it can do with less.
  if (o.life === 'land') { const reach = o.neck + o.muzzle * 0.9, need = o.diet === 'meat' ? 0.52 : 0.62; if (reach < need) o.neck = clamp(need - o.muzzle * 0.9, ...TRAITS.neck.range); }
  o.skull = Math.min(o.skull, under(o.muzzle * 0.62));
  return Object.fromEntries(['name', ...Object.keys(TRAITS)].map((k) => [k, typeof o[k] === 'number' ? Math.round(o[k] * 1000) / 1000 : o[k]]));
}

// Ratios of the leg bones of a slow heavy animal and of a runner (see PROPORTIONS in beasts.js).
const SLOW = [0.86, 0.34, 0.8, 0.33], FAST = [1.08, 1.06, 1.17, 0.96], BIRD = [1.08, 1.06, 1.6, 1.25];
const EYE = { deer: [0.27, 0.3], ox: [0.32, 0.12], canine: [0.36, 0.36], feline: [0.52, 0.42], reptile: [0.3, 0.36], beak: [0.24, 0.3], shark: [0.42, 0.2], whale: [0.34, -0.3], mask: [0.36, 0.1] };
/** The body plan of a genome. */
export function express(genome) {
  const o = genome, swim = o.life !== 'land', hunter = !swim && (o.foot === 'paw' || o.foot === 'talon'), heavy = o.girth > 0.25, ends = o.pairs === 1 ? BIRD : FAST, bones = SLOW.map((v, i) => lerp(v, ends[i], o.spring));
  const nod = { deer: -0.68, ox: -0.86, canine: -0.3, feline: -0.32, reptile: -0.18, beak: -0.25, shark: 0, whale: 0, mask: -0.75 }[o.head], sole = o.foot === 'pad' ? 0.06 : hunter ? 0.03 : 0.045;
  return {
    name: o.name, genome: o, hunter, style: o.head === 'feline' ? 'ambush' : 'course', head: o.head, feet: o.foot, like: o.name,
    bones, back: 0.945, croup: 0.945 + o.slope - o.hump * 0.3, hip: 0.8 + Math.min(0, o.slope) * 0.8, point: heavy ? 0.64 : 0.68, pastern: hunter ? 0.048 : o.foot === 'pad' ? 0.03 : 0.088, sole, foot: hunter ? 0.066 : 0.04,
    length: o.length, girth: o.girth, broad: o.broad, tuck: o.tuck, hump: o.hump, erect: o.erect, pairs: o.pairs, stance: o.stance, leg: o.leg,
    neck: o.neck, rise: o.rise, nape: o.nape, nod: swim ? -0.04 : nod, skull: o.skull, muzzle: o.muzzle, eye: EYE[o.head], ear: o.head === 'ox' ? [-0.12, -0.2] : o.head === 'deer' ? [-0.18, 0.16] : [0.01, 0.6], ears: o.ears < 0.03 ? 0 : o.ears,
    horns: o.horns, horn: o.horn, tusks: o.tusks < 0.04 ? 0 : o.tusks, tendrils: { count: o.tendrils, long: o.tendril },
    eyes: { count: o.eyes, size: o.eye, stalk: o.stalk < 0.1 ? 0 : o.stalk }, iris: lightOf(o.iris),
    arms: o.arms, armLong: o.arm, wings: o.wings === 'none' ? undefined : { kind: o.wings, span: o.span }, swim: swim ? (o.life === 'whale' ? 'fluke' : 'fish') : undefined,
    tail: o.tail, tailThick: o.muscle > 0.03 ? o.muscle : 0, tailEnd: o.end, tailWide: o.endWide, crest: o.crest, crestTall: o.crestTall, fins: o.fin > 0.03 ? { back: o.fin, at: 0, long: 0.2 } : undefined,
    skin: o.skin, fur: o.skin === 'fur' ? o.fur : 0, marks: o.marks, coat: lightOf(o.coat), under: lightOf(o.under), ink: lightOf(o.ink), glow: o.glow > 0.05 ? lightOf(o.glowColour).map((v) => v * o.glow) : undefined,
    top: speedOf(o) , size: o.size,
  };
}

/** Body mass in kg, from the volume of the trunk, neck, head, tail and legs at the density of water. */
export function massOf(o) {
  const trunk = Math.PI * o.girth ** 2 * o.broad * o.length * 0.48, neck = Math.PI * o.nape ** 2 * 0.6 * o.neck, head = 2.1 * o.skull ** 2 * o.muzzle, tail = Math.PI * Math.max(0.018, o.muscle * 0.62) ** 2 * o.tail, legs = o.pairs * 2 * 0.0088 * o.leg ** 2;
  return 1000 * o.size ** 3 * (trunk + neck + head + tail + legs + o.arms * 0.004 + (o.wings === 'none' ? 0 : 0.0016 * o.span ** 2) + (o.horns === 'none' ? 0 : 0.0035 * o.horn));
}
/** Top speed in m/s from body mass (Hirt and others 2017, running and swimming animals), quicker on long lower legs, slower on many or stout
 * ones, and quicker again for a sprinter's narrow waist, whose back bends and stretches with every bound (Hildebrand 1989). */
export function speedOf(o) {
  const m = massOf(o); if (o.life !== 'land') return ((11.2 * m ** 0.36 * (1 - Math.exp(-19.5 * m ** -0.56))) / 3.6) * lerp(0.75, 1.2, clamp(o.length / o.girth / 12));
  return ((25.5 * m ** 0.26 * (1 - Math.exp(-22 * m ** -0.6))) / 3.6) * lerp(0.72, 1.18, o.spring) * lerp(1.12, 0.8, clamp((o.leg - 0.8) / 1.4)) * (o.pairs > 2 ? 0.92 ** (o.pairs - 2) : 1) * (o.diet === 'meat' ? 1.12 : 1) * (1 + 0.5 * clamp((o.tuck - 0.42) / 0.06));
}

const EARTH = { gravity: G, tempC: 15, air: 1.225, light: 1, ground: '#8b7f58', plants: 0.4, trees: 6, water: '#2c6a78', prey: 11 };
/**
 * How well a creature is made for a world, 0 to 1, with each reason. world: gravity in m/s2, tempC, air density in kg/m3,
 * light (1 is Earth's), ground and water colours, plants (cover 0 to 1), trees (height in m) and prey (speed in m/s).
 */
export function fitness(o, world = {}) {
  const w = { ...EARTH, ...world }, m = massOf(o), land = o.life === 'land', reasons = {}, bell = (x, wide) => Math.exp(-((x / wide) ** 2));
  if (land) {
    // Bones of the upper legs must be as stout as in living four-legged animals of the same weight (Campione and Evans 2012: grams and millimetres).
    const load = (m * 1000 * (w.gravity / G) * 2) / o.pairs, need = 10 ** ((Math.log10(load) + 1.104) / 2.749), have = 2 * Math.PI * 12.7 * o.leg * o.size * 2, ratio = have / need;
    reasons.bones = ratio < 1 ? clamp((ratio - 0.45) / 0.5) ** 1.5 : bell(ratio - 1.05, 0.9);
  }
  // Heat made at rest (Kleiber 1932) against what a furred skin loses (Scholander and others 1950). Below the lower critical temperature an animal must burn food to stay warm.
  const made = 3.4 * m ** 0.75, cover = o.skin === 'fur' ? 0.25 + 0.75 * o.fur : o.skin === 'feathers' ? 0.7 : 0.1, conduct = land ? (0.224 * m ** 0.426 * 5.4) / (1 + 5.5 * cover * Math.min(1, o.size / 0.5)) : 1.6 * m ** 0.5, lowest = 38 - made / conduct;
  const cold = Math.max(0, lowest - w.tempC), hot = Math.max(0, w.tempC - 14 - (1 - cover) * 22 + Math.log10(m) * 2 - (o.ears * 12 + (o.crest === 'sail' ? o.crestTall * 14 : 0)));
  reasons.warmth = bell(cold, 34) * bell(hot, 26);
  const speed = speedOf(o), reach = o.size * (0.75 + o.neck * Math.sin(o.rise));
  if (o.diet === 'plants') {
    // Leaves within reach, less what others already browse. A long neck pays where there are trees and little grass.
    const grass = w.plants * (1 - 0.35 * clamp(reach / 6)), leaves = clamp(w.trees / 12) * clamp((reach - 0.6) / 3) * clamp(1.6 - reach / Math.max(1, w.trees)); reasons.food = clamp(0.25 + 0.9 * Math.max(grass, leaves) + 0.25 * Math.min(grass, leaves)) * clamp(1.25 - (m / 9000) * (1.2 - w.plants));
    reasons.escape = clamp(0.3 + 0.5 * (speed / w.prey) + 0.25 * clamp(m / 2500) + (o.horns === 'none' ? 0 : 0.07) + (o.crest === 'spines' || o.crest === 'plates' ? 0.1 : 0));
  } else {
    const bite = { canine: 1, feline: 1, reptile: 0.95, beak: 0.7, shark: 1, whale: 0.85, mask: 0.5, deer: 0.3, ox: 0.25 }[o.head], grip = { paw: 1, talon: 1, point: 0.75, pad: 0.45, hoof: 0.4 }[o.foot]; reasons.food = clamp((speed / w.prey) * 0.85) * lerp(0.4, 1, land ? bite * grip : bite) * clamp(1.4 - m / 1800) * clamp(0.35 + m / 25);
  }
  // Hidden by a coat of the colour of the ground, or of the water with a pale belly below.
  const shade = lightOf(o.coat), place = lightOf(land ? w.ground : w.water), off = Math.hypot(...shade.map((v, i) => Math.sqrt(v) - Math.sqrt(place[i]))), broken = o.marks === 'plain' ? 0 : 0.12, pale = lightOf(o.under).reduce((a, b) => a + b) > shade.reduce((a, b) => a + b) ? 0.08 : 0;
  reasons.hidden = clamp(bell(off, 0.45) + broken + pale - 0.5 * o.glow * (w.light > 0.2 ? 1 : -0.5));
  // Eyes gather light by their area. Too many cost more than they see.
  const eye = o.eyes ? o.eye * o.skull * Math.sqrt(Math.min(o.eyes, 4) / 2) * Math.sqrt(w.light) * Math.min(1, o.size) ** 0.4 : 0; reasons.sight = o.eyes ? clamp(0.35 + eye * 48) * (o.eyes > 4 ? 0.95 ** (o.eyes - 4) : 1) : w.light < 0.02 ? 0.9 : 0.3;
  // Wings are worth their weight only if they lift it: the slowest speed in level flight, at a lift coefficient of 1.5 (Pennycuick 2008).
  let upkeep = 1 - 0.03 * o.arms - 0.02 * o.tendrils - 0.05 * Math.max(0, o.pairs - 2) - 0.12 * o.stalk ** 2 * 0.3 - (o.horns === 'none' ? 0 : 0.05 * o.horn) - 0.06 * o.tusks - (o.crest === 'none' ? 0 : 0.05 * o.crestTall);
  if (land && o.wings !== 'none') { const area = 0.16 * (o.span * o.size) ** 2, stall = Math.sqrt((2 * m * w.gravity) / (w.air * area * 1.5)), flies = clamp((16 - stall) / 8); reasons.flight = lerp(0.62, 1, flies); }
  if (!land) reasons.flow = bell(o.length / (2 * o.girth) - 4.5, 3.2) * (o.wings === 'fin' ? 1 : 0.6) * (o.fin > 0.05 ? 1 : 0.8);
  reasons.upkeep = clamp(upkeep);
  const all = Object.values(reasons); return { fit: Math.exp(all.reduce((a, v) => a + Math.log(Math.max(0.01, v)), 0) / all.length), reasons, massKg: m, speedMs: speed };
}

/** The part a creature is made for: grazer, heavy, hunter, flyer or swimmer. */
export const roleOf = (o) => (o.life !== 'land' ? 'swimmer' : o.wings !== 'none' && fitness(o).reasons.flight > 0.8 ? 'flyer' : o.diet === 'meat' ? 'hunter' : o.girth > 0.25 ? 'heavy' : 'grazer');

/** A creature nobody has seen, from a seed (a number or any text). wild, 0 to 1, is how far it may stray from life on Earth. keep holds traits that are already chosen. */
export function randomCreature(seed, { wild = 0.6, keep = {} } = {}) {
  const r = stream(typeof seed === 'number' ? seed : seedOf(String(seed))), names = Object.keys(ANIMALS).filter((n) => !keep.life || animal(n).life === keep.life), pick = (list) => list[Math.floor(r() * list.length)];
  for (let i = 0; i < 4; i++) r();
  // Start from two animals so that the parts belong together, then let traits wander.
  let o = cross(animal(pick(names)), animal(pick(names)), r);
  const hue = r(), rich = 0.1 + 0.42 * wild * r(), light = 0.2 + 0.36 * r();
  Object.assign(o, { coat: hsl(hue, rich, light), under: hsl((hue + 0.05 * r()) % 1, rich * 0.6, 0.62 + 0.25 * r()), ink: hsl((hue + (r() < 0.35 * wild ? 0.5 : 0.06 * r())) % 1, rich, r() < 0.7 ? 0.08 + 0.1 * r() : 0.75), iris: hsl(r(), 0.8, 0.35), marks: pick(TRAITS.marks.choices), glowColour: hsl(r(), 0.9, 0.6), glow: r() < 0.3 * wild ? 0.3 + 0.7 * r() : 0 });
  o = mutate(o, r, wild * 0.8, 0.55);
  if (r() < 0.5 * wild) o.eyes = pick([1, 3, 4, 4, 6, 8]); if (r() < 0.35 * wild) o.pairs = pick([1, 3, 3, 4]); if (r() < 0.25 * wild) o.stalk = 0.4 + r(); if (r() < 0.3 * wild) o.tendrils = 1 + Math.floor(r() * 4); if (r() < 0.3 * wild) o.head = 'mask';
  return { ...settle({ ...o, ...keep }), name: keep.name ?? nameOf(r) };
}
function nameOf(r) { const pick = (list) => list[Math.floor(r() * list.length)], a = ['Va', 'Or', 'Thu', 'Ke', 'Si', 'Mo', 'Ari', 'Ulo', 'Pe', 'Zan', 'Eri', 'Ho'], b = ['ra', 'lo', 'mi', 'the', 'ku', 'na', 'ves', 'ro', 'di', 'sha'], c = ['th', 'x', 'n', 'la', 'dor', 'ris', 'mu', 'ke', 's', 'l']; return pick(a) + pick(b) + (r() < 0.4 ? pick(b) : '') + pick(c); }

/** A child of two genomes. Parts come whole from one parent, sizes fall between the two. r is a source of random numbers. */
export function cross(a, b, r) {
  const from = Object.fromEntries(GROUPS.map((g) => [g, r() < 0.5 ? a : b])), out = { name: a.name };
  for (const [key, t] of Object.entries(TRAITS)) out[key] = t.range && !t.whole && r() < 0.5 ? lerp(a[key], b[key], r()) : from[t.group][key];
  // What a body stands on and how it lives go together.
  for (const key of ['life', 'pairs', 'foot', 'erect', 'spring', 'girth']) out[key] = from.Body[key];
  return settle(out);
}
/** A copy with some traits changed: share is how many, amount how far, both 0 to 1. */
export function mutate(o, r, amount = 0.25, share = 0.2) {
  const out = { ...o }, bump = () => (r() + r() + r() - 1.5) * amount;
  for (const [key, t] of Object.entries(TRAITS)) {
    if (key === 'life' || key === 'diet' || r() > share) continue;
    if (t.colour) out[key] = hex(rgbOf(o[key]).map((v) => v + bump() * 0.5));
    else if (t.choices) { if (r() < amount * 0.5) out[key] = t.choices[Math.floor(r() * t.choices.length)]; }
    else if (t.whole) { if (r() < amount * 0.4) out[key] = clamp(o[key] + (r() < 0.5 ? -1 : 1), ...t.range); }
    else if (t.log) out[key] = clamp(o[key] * Math.exp(bump() * 1.2), ...t.range);
    else out[key] = clamp(o[key] + bump() * (t.range[1] - t.range[0]) * 0.6, ...t.range);
  }
  return settle(out);
}

/**
 * Lets a creature evolve in a world. Each generation the fittest quarter breed, and their young differ a little.
 * Returns the fittest of the last generation and the best and mean fitness of each one.
 */
export function evolve(start, world, { generations = 60, seed = 1, crowd = 48, keep = {} } = {}) {
  const r = stream(typeof seed === 'number' ? seed : seedOf(String(seed))), score = (o) => ({ o, fit: fitness(o, world).fit }), kept = { life: start.life, diet: start.diet, ...keep }, history = [];
  let herd = Array.from({ length: crowd }, (_, i) => score(i ? settle({ ...mutate(start, r, 0.35, 0.3), ...kept }) : start));
  for (let g = 0; g <= generations; g++) {
    herd.sort((a, b) => b.fit - a.fit);
    history.push({ generation: g, best: herd[0].fit, mean: herd.reduce((a, h) => a + h.fit, 0) / crowd, sample: g % Math.max(1, Math.round(generations / 6)) === 0 || g === generations ? herd[0].o : undefined });
    if (g === generations) break;
    const parents = herd.slice(0, Math.ceil(crowd / 4)), young = parents.slice(0, 2);
    while (young.length < crowd) { const a = parents[Math.floor(r() * parents.length)].o, b = parents[Math.floor(r() * parents.length)].o; young.push(score(settle({ ...mutate(cross(a, b, r), r, 0.16, 0.14), ...kept }))); }
    herd = young;
  }
  return { creature: { ...herd[0].o, name: start.name }, ...fitness(herd[0].o, world), history };
}

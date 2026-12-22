// Bodies for the grazers and predators of a world, built from a plan drawn from the
// planet's seed: how long the neck is, what grows on the head, how the coat is marked.
// The vertex shader moves the parts (tile -26). Sway holds the part: 0 body, 1 to 4 the
// upper legs, 5 to 8 the lower legs, 9 neck and head, 10 tail. The sheet coordinates hold
// the point it turns about. A model stands 1 unit high at the shoulder with its nose along +x.
import { ball, Mesh, VERTEX_FLOATS } from './flora.js';
import { stream } from './sim/forest.js';

export const HIP = 0.62, KNEE = 0.33;
const mul = (a, s) => a.map((v) => v * s);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** The body plans of a planet: light grazer, heavy grazer, predator. */
export function bodyPlans(seed) {
  const r = stream(seed ^ 0xb0d1e5), pick = (list) => list[Math.floor(r() * list.length)];
  const coat = () => pick([[0.46, 0.3, 0.16], [0.5, 0.36, 0.2], [0.36, 0.24, 0.15], [0.42, 0.37, 0.3], [0.52, 0.31, 0.13], [0.33, 0.31, 0.28]]);
  return [
    { neck: 0.55 + 0.3 * r(), girth: 0.19, length: 0.95, horns: pick(['spikes', 'curved', 'branched']), horn: 0.35 + 0.3 * r(), hump: 0, marks: pick(['plain', 'stripes', 'spots', 'band']), coat: coat(), leg: 0.034, muzzle: 0.17, ears: 0.1, tail: 0.16 },
    { neck: 0.36 + 0.14 * r(), girth: 0.3, length: 1.12, horns: pick(['curved', 'wide', 'branched']), horn: 0.3 + 0.25 * r(), hump: 0.05 + 0.13 * r(), marks: pick(['plain', 'mane', 'stripes']), coat: mul(coat(), 0.7), leg: 0.055, muzzle: 0.2, ears: 0.09, tail: 0.36 },
    { neck: 0.34, girth: 0.17, length: 1.15, horns: 'none', horn: 0, hump: 0, marks: pick(['plain', 'spots', 'stripes', 'mane']), coat: coat(), leg: 0.045, muzzle: 0.22, ears: 0.09, tail: 0.5 },
  ];
}

/** One animal. q is the level of detail, 0 near to 2 far. */
export function buildBeast(plan, q) {
  const m = new Mesh(), hunter = plan.horns === 'none', half = plan.length / 2, g = plan.girth;
  const belly = mix(plan.coat, [0.75, 0.68, 0.56], 0.55), dark = mul(plan.coat, 0.3);
  // Dark above and pale below hides the body's own shading, as on most real grazers.
  const hide = (p) => {
    let c = mix(plan.coat, belly, Math.max(0, Math.min(1, (0.68 - p[1]) / 0.16)));
    if (p[1] > 0.6) {
      if (plan.marks === 'stripes' && Math.sin(p[0] * 30 + p[1] * 9) > 0.35) c = mix(c, dark, 0.75);
      if (plan.marks === 'spots' && Math.sin(p[0] * 34 + Math.sin(p[1] * 31) * 2) * Math.sin(p[1] * 38 + p[2] * 25) > 0.35) c = mix(c, belly, 0.8);
      if (plan.marks === 'mane' && p[0] > 0.2) c = mix(c, dark, 0.6);
    }
    if (plan.marks === 'band' && p[1] < 0.7 && p[1] > 0.62) c = dark;
    return c;
  };
  const part = (first, number, x, y) => { for (let j = first; j < m.v.length; j += VERTEX_FLOATS) { m.v[j + 12] = number; m.v[j + 6] = x; m.v[j + 7] = y; } };
  const sides = [12, 7, 5][q], none = () => 0;
  const chest = hunter ? 1.12 : 1, back = 0.86;
  // The trunk: rump, loins, chest, shoulders.
  m.tube([
    { p: [-half * 0.98, back - 0.05, 0], r: 0.03 }, { p: [-half * 0.86, back - 0.06, 0], r: g * 0.78 }, { p: [-half * 0.52, back - g * 0.72, 0], r: g * 1.0 },
    { p: [-half * 0.05, back - g * 0.8, 0], r: g * (hunter ? 0.86 : 1.06) }, { p: [half * 0.42, back - g * 0.72 + plan.hump * 0.6, 0], r: g * 1.06 * chest + plan.hump * 0.5 },
    { p: [half * 0.78, back - g * 0.45 + plan.hump * 0.4, 0], r: g * 0.8 }, { p: [half * 0.98, back - g * 0.2, 0], r: g * 0.35 },
  ], sides, plan.coat, -26, none, 1, hide);
  // Legs: thigh to knee, knee to foot. Fore legs under the shoulder, hind legs under the rump.
  const legs = [[half * 0.62, 1], [half * 0.62, -1], [-half * 0.72, 1], [-half * 0.72, -1]];
  legs.forEach(([x, s], i) => {
    const z = s * g * 0.56, hind = i > 1, r = plan.leg;
    let first = m.v.length;
    m.tube([{ p: [x, HIP + 0.1, z * 0.9], r: r * (hind ? 2.5 : 1.9) }, { p: [x + (hind ? 0.02 : 0), HIP - 0.06, z], r: r * (hind ? 1.9 : 1.45) }, { p: [x + (hind ? 0.03 : -0.01), KNEE, z], r: r * 1.05 }], Math.max(4, sides - 4), plan.coat, -26, none, 1, (p) => mix(hide([0, 0.65, 0]), dark, Math.max(0, 0.5 - p[1]) * 1.2));
    part(first, 1 + i, x, HIP);
    if (q === 2) return;
    first = m.v.length;
    const shin = (p) => mix(plan.coat, dark, Math.max(0, Math.min(1, (0.3 - p[1]) * 3)));
    m.tube([{ p: [x + (hind ? 0.03 : -0.01), KNEE + 0.01, z], r: r * 1.05 }, { p: [x + (hind ? -0.035 : 0.0), KNEE * 0.55, z], r: r * 0.72 }, { p: [x + (hind ? -0.03 : 0), 0.06, z], r: r * 0.68 }, { p: [x + 0.015, 0.0, z], r: r * (hunter ? 1.2 : 1.0) }], Math.max(4, sides - 5), plan.coat, -26, none, 1, shin);
    part(first, 5 + i, x, HIP);
  });
  // Neck and head turn together about the base of the neck, down to graze.
  const base = [half * 0.74, back - g * 0.35 + plan.hump * 0.3, 0], L = plan.neck, rise = hunter ? 0.35 : 0.8;
  const n = Math.hypot(1, rise), poll = [base[0] + L * 0.72 / n, base[1] + (L * 0.95 * rise) / n + 0.03, 0];
  let first = m.v.length;
  const thick = g * (hunter ? 0.6 : 0.5);
  m.tube([{ p: [base[0] - 0.1, base[1] - 0.05, 0], r: thick * 1.35 }, { p: mix(base, poll, 0.45), r: thick }, { p: poll, r: thick * 0.72 }], sides, plan.coat, -26, none, 1, hide);
  const nose = [poll[0] + plan.muzzle + 0.06, poll[1] - (hunter ? 0.05 : 0.13), 0], skull = thick * 0.82;
  m.tube([{ p: [poll[0] - 0.05, poll[1] + 0.02, 0], r: skull * 0.6 }, { p: [poll[0] + 0.03, poll[1] + 0.015, 0], r: skull }, { p: mix(poll, nose, 0.6), r: skull * 0.62 }, { p: nose, r: skull * 0.45 }, { p: [nose[0] + 0.015, nose[1] - 0.005, 0], r: 0.008 }], sides, plan.coat, -26, none, 1, (p) => (p[0] > nose[0] - 0.02 ? dark : mix(plan.coat, belly, p[1] < poll[1] - 0.05 ? 0.5 : 0)));
  if (q < 2) for (const s of [-1, 1]) {
    const ear = [poll[0] - 0.02, poll[1] + skull * 0.7, s * skull * 0.7];
    m.tube([{ p: ear, r: 0.022 }, { p: [ear[0] - 0.01, ear[1] + plan.ears * 0.55, ear[2] + s * plan.ears * 0.4], r: 0.03 }, { p: [ear[0] - 0.02, ear[1] + plan.ears, ear[2] + s * plan.ears * 0.6], r: 0.004 }], 4, plan.coat, -26, none);
    if (q === 0) ball(m, [poll[0] + 0.07, poll[1] + 0.03, s * skull * 0.82], [0.016, 0.016, 0.01], [0.01, 0.01, 0.012], -26, 0, 4, 6);
    const root = [poll[0] + 0.0, poll[1] + skull * 0.8, s * skull * 0.4], h = plan.horn, horn = [0.16, 0.13, 0.1];
    const at = (x, y, z) => [root[0] + x * h, root[1] + y * h, root[2] + s * z * h], hs = q === 0 ? 6 : 4;
    if (plan.horns === 'spikes') m.tube([{ p: root, r: 0.02 }, { p: at(-0.25, 0.55, 0.12), r: 0.014 }, { p: at(-0.4, 1.0, 0.2), r: 0.003 }], hs, horn, -26, none);
    if (plan.horns === 'curved') m.tube([{ p: root, r: 0.026 }, { p: at(-0.35, 0.4, 0.2), r: 0.022 }, { p: at(-0.75, 0.35, 0.45), r: 0.015 }, { p: at(-0.8, 0.05, 0.6), r: 0.004 }], hs, horn, -26, none);
    if (plan.horns === 'wide') m.tube([{ p: root, r: 0.034 }, { p: at(0, 0.05, 0.6), r: 0.028 }, { p: at(0.1, 0.35, 1.0), r: 0.018 }, { p: at(0.05, 0.75, 0.95), r: 0.004 }], hs, horn, -26, none);
    if (plan.horns === 'branched') {
      m.tube([{ p: root, r: 0.02 }, { p: at(-0.3, 0.5, 0.35), r: 0.016 }, { p: at(-0.25, 0.9, 0.5), r: 0.011 }, { p: at(0.0, 1.25, 0.45), r: 0.003 }], hs, horn, -26, none);
      for (const [y, x, z] of [[0.3, 0.3, 0.3], [0.65, 0.2, 0.6]]) m.tube([{ p: at(-0.25, y, z * 0.7), r: 0.012 }, { p: at(x, y + 0.3, z), r: 0.003 }], 4, horn, -26, none);
    }
  }
  part(first, 9, base[0], base[1]);
  first = m.v.length;
  const dock = [-half * 0.95, back - 0.04, 0];
  m.tube([{ p: dock, r: 0.024 }, { p: [dock[0] - 0.05, dock[1] - plan.tail * 0.5, 0], r: 0.018 }, { p: [dock[0] - (hunter ? 0.22 : 0.05), dock[1] - plan.tail, 0], r: hunter ? 0.022 : 0.03 }, { p: [dock[0] - (hunter ? 0.25 : 0.05), dock[1] - plan.tail - 0.04, 0], r: 0.004 }], 4, plan.coat, -26, none, 1, (p) => (p[1] < dock[1] - plan.tail * 0.6 ? dark : plan.coat));
  part(first, 10, dock[0], dock[1]);
  return m.done();
}

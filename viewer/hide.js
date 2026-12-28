// What covers an animal: the colour of its coat at any point of the body at rest, how long the
// hair is there, and where the skin is bare, scaled or feathered.
import { headOf } from './flesh.js';
import { BARE, FEATHERED, FURRED, HIDE, SCALED } from './sim/gait.js';

export const mul = (a, s) => a.map((v) => v * s);
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const clamp = (v) => Math.max(0, Math.min(1, v));

/** Distance to the nearest of a scatter of points, one to a square, to the next nearest, and the nearest one's own number. */
export function nearest(u, v) {
  const hash = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); }, i0 = Math.floor(u), j0 = Math.floor(v); let best = 9, next = 9, own = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
    const d = Math.hypot(i + 0.2 + 0.6 * hash(i, j) - u, j + 0.2 + 0.6 * hash(i + 57, j) - v);
    if (d < best) { next = best; best = d; own = hash(i, j + 91); } else if (d < next) next = d;
  }
  return [best, next, own];
}

/** Tile number of a skin with hair of a length from 0 to 1 (skin 'fur'), or of the other skins, which have none. */
export const coverOf = (plan, hair) => (plan.skin === 'scales' ? SCALED : plan.skin === 'feathers' ? FEATHERED : plan.skin === 'hide' ? (plan.swim ? BARE : HIDE) : BARE + (FURRED - BARE) * clamp(hair));

/**
 * The coat of a plan. Colours: coat, under (belly), ink (the marks) and glow (light the marks give off, as a colour).
 * Returns colour(point, share of it that is leg), hair(point, on a leg) and bare(point), 1 where the skin is naked and wet.
 */
export function coatOf(plan, s, eyes) {
  const hunter = !!plan.hunter, heavy = plan.girth > 0.25, k = plan.skull, g = plan.girth, head = headOf(plan), furry = (plan.skin ?? 'fur') === 'fur', muzzled = furry && head !== 'beak' && head !== 'mask';
  const under = plan.under ?? mix(plan.coat, [0.72, 0.66, 0.55], 0.6), dark = plan.ink ?? mul(plan.coat, 0.22), glow = plan.glow ? mul(plan.glow, 3) : null, keel = plan.back - g * 1.35, marks = plan.marks;
  // Marks keep their size on the skin as it curves over the back: the way round the body takes over from height.
  const lay = (x, y, z, n) => [x * n, (y - z) * n];
  /** A lion's mane: how much of it covers a point. Its back edge runs out in locks. */
  const mane = hunter && marks === 'mane' && !plan.swim ? (x, y, z) => clamp((x - plan.length * 0.25 + 0.03 * Math.sin(y * 43 + z * 31) + 0.022 * Math.sin(y * 97 - z * 61 + x * 20)) * 9) * clamp((s.poll[0] + 0.05 - x + 0.35 * (s.poll[1] - y)) * 14) * clamp((y - 0.5) * 8) : null;
  // Fair golden hair frames the face and transitions smoothly to rich warm umber across the shoulders and breast.
  const maneHair = (x, y, z) => mul(mix(mul(plan.coat, 0.74), mul(dark, 0.62), 0.18 + 0.82 * clamp((s.poll[0] - x) * 1.9 + (s.poll[1] - y) * 1.65)), 1 + 0.11 * Math.sin(y * 53 + z * 41 + x * 13) * Math.sin(y * 23 - z * 29));
  /** Where a bird with a bare neck and legs has no feathers, 0 to 1. */
  const naked = marks === 'bare' && s.legs.length ? (x, y, limb) => Math.max(clamp((limb - 0.35) * 5) * clamp((plan.back - g * 1.15 - y) * 12), clamp((y - s.spine[0][1] - (s.spine[1][1] - s.spine[0][1]) * 0.35) * 14) * clamp((x - plan.length * 0.47) * 16)) : null;
  /** How strongly the pattern marks a point, 0 to 1, and the colour it has there. limb is the share of the point that is leg. */
  const mark = (x, y, z, c, limb) => {
    const wave = Math.sin(x * 9 + 1.3) + 0.6 * Math.sin(y * 13 + x * 5);
    if (marks === 'stripes') {
      // Stripes run round the trunk, round the legs, and close together on the face.
      const leg = clamp(limb * 1.4) * clamp((0.75 - y) * 4), run = (x * 40 + 34 * Math.max(0, x - s.poll[0] + 0.03) + wave * 1.9 + z * 11) * (1 - leg) + (y * 62 + 0.5 * wave) * leg;
      return [dark, 0.92 * clamp((Math.sin(run) - 0.2 + 0.5 * clamp((keel - y) * 5) * (1 - leg)) * 3.5)];
    }
    if (marks === 'spots' && !hunter) { const [d, , own] = nearest(...lay(x, y, z, 13)); return [plan.ink ?? mix(under, [0.8, 0.76, 0.66], 0.4), 0.9 * clamp((0.2 + 0.1 * own - d) * 14) * clamp((y - keel + 0.02) * 12)]; }
    if (marks === 'spots' || marks === 'rosettes') {
      // Rosettes: rings of dark hair round a warmer middle, small and solid on the legs and head.
      const [d, , own] = nearest(...lay(x, y, z, 15)), wide = (plan.like === 'cheetah' ? 0 : 1) * clamp((y - 0.45) * 5) * clamp((s.poll[0] - 0.12 - x) * 8), ring = Math.abs(d - 0.3 * wide) - 0.09 - 0.04 * own - (1 - wide) * 0.1;
      const middle = clamp((0.3 - d) * 6) * wide, edge = 0.92 * clamp(0.5 - ring * 14); return [mix(mul(plan.coat, 0.75), dark, edge), Math.max(middle, edge)];
    }
    if (marks === 'net') { const [d, next] = nearest(...lay(x, y, z, 7.5)); return [dark, 0.9 * clamp((next - d - 0.1) * 16) * clamp((y - 0.32) * 5)]; }
    if (marks === 'patches') { const n = Math.sin(x * 7.1 + z * 6 + 2 * Math.sin(y * 5.3)) + Math.sin(y * 8.7 - x * 4.1 + 1.9 * Math.sin(x * 6.1 + z * 9)); return [dark, 0.92 * clamp((n - 0.35) * 9)]; }
    if (marks === 'saddle') return [mul(plan.coat, 0.36), 0.8 * clamp((y - plan.back + g * 0.75 + 0.05 * wave - z * 0.2) * 7) * clamp((x + plan.length * 0.56) * 6)];
    if (mane) return [maneHair(x, y, z), 0.95 * mane(x, y, z)];
    if (marks === 'mane') return [dark, 0.75 * clamp((x - 0.1) * 5)];
    if (marks === 'band') return [dark, 0.88 * clamp((0.045 * Math.sqrt(Math.max(0, 1 - (x / (plan.length * 0.42)) ** 2)) - Math.abs(y - keel - 0.15 - 0.06 * x - 0.008 * wave)) * 50)];
    if (naked) return [mul(under, 0.92 + 0.12 * Math.sin(x * 31 + y * 83) * Math.sin(z * 71 + y * 37)), naked(x, y, limb)];
    if (marks === 'back') return [dark, 0.95 * clamp((y - plan.back + g * 0.95 + 0.03 * wave) * 9)];
    if (marks === 'rings') return [dark, 0.88 * clamp((Math.sin((x + 0.12 * Math.sin(y * 3)) * 21) - 0.35) * 5)];
    return [c, 0];
  };
  const colour = (p, limb = 0) => {
    const [x, y] = p, z = Math.abs(p[2]), stain = 0.05 * Math.sin(x * 7.3 + z * 5) + 0.04 * Math.sin(x * 17 - y * 11);
    let c = mul(plan.coat, 1 + 0.1 * Math.sin(x * 11 + y * 7) * Math.sin(z * 19 - y * 5));
    // Dark above and pale below hides the body's own shading, as on most real grazers (Thayer 1909).
    if (!naked) c = mix(c, under, 0.85 * (1 - 0.9 * limb) * clamp((keel + 0.02 - y + stain) * 7) * clamp((y - 0.36) * 9 + (s.legs.length ? 0 : 9)));
    if (s.legs.length && !naked) c = mix(c, under, 0.8 * clamp((0.62 - y) * 6) * clamp((y - 0.34) * 9) * clamp((g * 0.38 - z) * 25));
    if (furry) c = mix(c, mul(plan.coat, 0.62), clamp((y - plan.back + 0.05) * 14) * clamp(1.6 - z * 24));
    // Five curved lateral gill slits behind the head on sharks.
    if (head === 'shark' && z > g * 0.25) {
      const gx = x - (s.poll[0] - plan.length * 0.14), gy = y - (plan.back - g * 0.95);
      if (gx > -0.18 && gx < 0.08 && Math.abs(gy) < g * 0.46) {
        const slit = Math.sin((gx + 0.18) * 125) * clamp(1 - Math.abs(gy) / (g * 0.44));
        if (slit > 0.72) c = mix(c, [0.04, 0.045, 0.055], 0.72 * clamp((slit - 0.72) * 5));
      }
    }
    const [ink, share] = mark(x, y, z, c, limb); c = mix(c, ink, share);
    if (furry && (marks !== 'plain' && marks !== 'stripes' && !hunter || heavy)) c = mix(c, dark, 0.6 * clamp((0.3 - y) * 6));
    // Pale throat and lips, a dark bridge to the nose, a pale ring round the eye with a dark corner.
    const f = ((x - s.poll[0]) * (s.nose[0] - s.poll[0]) + (y - s.poll[1]) * (s.nose[1] - s.poll[1])) / plan.muzzle ** 2, up = (x - s.poll[0]) * -Math.sin(s.nod) + (y - s.poll[1]) * Math.cos(s.nod);
    if (f > 0 && x > s.poll[0] - 0.05) {
      if (head === 'beak') c = mix(c, plan.bill ?? [0.2, 0.15, 0.08], clamp((f - 0.42 - 0.05 * Math.sin(up / k * 4)) * 30) * clamp((up / k + 1.3) * 6));
      if (muzzled) {
        c = mix(c, under, (1 - (hunter && marks === 'mane' ? share : 0)) * (heavy ? 0.15 : head === 'feline' ? 0.5 : 0.8) * clamp((-0.3 * k - up) / (0.3 * k)) * clamp(f * 5) * clamp((up + 2.2 * k) / (0.5 * k)));
        c = mix(c, mul(plan.coat, 0.5), 0.55 * clamp((up - 0.18 * k) / (0.2 * k)) * clamp((f - 0.3) * 5) * clamp(1.4 - (z / k) * 4));
        // A cat's whisker pads and chin are pale, with a dark line down from the nose.
        if (head === 'feline') { c = mix(c, mix(under, [0.85, 0.82, 0.76], 0.5), 0.8 * clamp((f - 0.72) * 9) * clamp((0.08 * k - up) / (0.12 * k))); c = mix(c, [0.03, 0.022, 0.02], 0.85 * clamp(1.5 - z / (0.03 * k)) * clamp((f - 0.9) * 20) * clamp((0.12 * k - up) / (0.05 * k)) * clamp((up + 0.36 * k) / (0.05 * k))); }
        const lips = up + (hunter ? 0.33 : 0.2) * k + 0.1 * k * Math.sin(f * 5);
        c = mix(c, [0.03, 0.022, 0.02], 0.85 * clamp(1.5 - Math.abs(lips) / (0.035 * k)) * clamp((f - (hunter ? 0.42 : 0.62)) * 14));
      }
      for (const e of eyes) {
        const near = Math.hypot(x - e.at[0], y - e.at[1], z - e.at[2]);
        if (near > e.size * 3) continue;
        if (furry) c = mix(c, under, (heavy ? 0.1 : hunter ? 0.2 : 0.4) * clamp(1 - (near - e.size * 1.35) / (e.size * 0.5)));
        c = mix(c, [0.02, 0.016, 0.014], clamp(1 - (near - e.size * 1.02) / (e.size * 0.25)));
        // The tear groove runs down from the front corner of the eye.
        const tear = Math.abs((y - e.at[1]) + 1.1 * (x - e.at[0])) / e.size;
        if (muzzled) c = mix(c, mul(plan.coat, 0.3), (heavy ? 0 : 0.6) * clamp(1.3 - tear * 3) * clamp((x - e.at[0]) / e.size * 2 - 1) * clamp(3 - (x - e.at[0]) / e.size));
      }
    }
    if (glow) {
      // Light organs: rows of spots along the flank, or the marks themselves where there are any. Colour above 1 is light given off.
      const [d, , own] = nearest(...lay(x, y, z, 9)), spot = marks === 'plain' || marks === 'back' ? clamp((0.13 + 0.07 * own - d) * 20) * clamp(1 - Math.abs(y - plan.back + g * 0.9) / (g * 0.7)) : marks === 'net' ? 1 - share : share ** 2;
      if (spot > 0.5) c = glow.map((v) => 1.4 + v);
    }
    return c;
  };
  // Bare skin: the nose and lips. Hair is short on the face and legs, and long on the neck, the breast and the brush of the tail.
  const bare = (p) => {
    if (!muzzled) return 0;
    const f = (p[0] - s.poll[0]) * Math.cos(s.nod) + (p[1] - s.poll[1]) * Math.sin(s.nod), up = -(p[0] - s.poll[0]) * Math.sin(s.nod) + (p[1] - s.poll[1]) * Math.cos(s.nod);
    return hunter ? clamp((f - plan.muzzle * 0.985) * 120) * clamp((up + (head === 'feline' ? -0.04 : 0.1) * k) * 160) * clamp(((head === 'feline' ? 0.3 * clamp((up / k + 0.02) / 0.3) : 0.2) * k - Math.abs(p[2])) * 160 + 0.5) : clamp((f - plan.muzzle * 0.9) * 40) * clamp((k * 0.42 - Math.abs(p[2])) * 80 + 0.3);
  };
  const hair = (p, leg) => {
    if (leg) return 0.12 + 0.5 * plan.fur * clamp((p[1] - 0.3) * 3);
    if (mane && mane(p[0], p[1], Math.abs(p[2])) > 0.3) return 1;
    if (p[0] > s.poll[0] - 0.02) return 0.1;
    const ruff = clamp((p[0] - plan.length * 0.28) * 6); return plan.fur * (0.6 + 0.4 * ruff) + (marks === 'mane' || plan.crest === 'mane' ? (hunter ? 0.7 : 0.2) * ruff : 0);
  };
  return { colour, bare, hair, naked, mane, maneHair, under, dark, nosed: hunter ? [0.03, 0.022, 0.02] : [0.05, 0.04, 0.036] };
}

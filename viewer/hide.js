// What covers an animal: the colour of its coat at any point of the body at rest, how long the
// hair is there, and where the skin is bare, scaled or feathered.
import { headOf } from './flesh.js';
import { HEADS } from './sim/anatomy.js';
import { BARE, FEATHERED, FURRED, HIDE, SCALED } from './sim/gait.js';

export const mul = (a, s) => a.map((v) => v * s);
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const clamp = (v) => Math.max(0, Math.min(1, v));

/** Distance to the nearest of a scatter of points, one to a square, to the next nearest, the nearest one's own number, and the way to it. */
export function nearest(u, v) {
  const hash = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); }, i0 = Math.floor(u), j0 = Math.floor(v); let best = 9, next = 9, own = 0, turn = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
    const d = Math.hypot(i + 0.2 + 0.6 * hash(i, j) - u, j + 0.2 + 0.6 * hash(i + 57, j) - v);
    if (d < best) { next = best; best = d; own = hash(i, j + 91); turn = Math.atan2(j + 0.2 + 0.6 * hash(i + 57, j) - v, i + 0.2 + 0.6 * hash(i, j) - u); } else if (d < next) next = d;
  }
  return [best, next, own, turn];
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
  /** How far a point is behind the edge of the face, which runs from between the ears down behind the cheek and forward under the chin. */
  const faceEdge = (x, y) => { const dx = x - s.poll[0], dy = y - s.poll[1], f = (dx * Math.cos(s.nod) + dy * Math.sin(s.nod)) / k, up = (dy * Math.cos(s.nod) - dx * Math.sin(s.nod)) / k; return k * (0.1 + 0.45 * clamp((1 - up) * 1.3) + 0.7 * clamp((-0.55 - up) * 2.4) - f); };
  /** A lion's mane: how much of it covers a point. It rings the face, runs down the throat and breast and ends in locks over the shoulders. */
  const mane = hunter && marks === 'mane' && !plan.swim ? (x, y, z) => clamp((x - plan.length * 0.27 + 0.03 * Math.sin(y * 43 + z * 31) + 0.022 * Math.sin(y * 97 - z * 61 + x * 20)) * 9) * clamp((faceEdge(x, y) + 0.02 * Math.sin(y * 71 + z * 53)) * 26) * clamp((y - 0.44) * 8) : null;
  // Fair hair frames the face and turns to dark umber over the shoulders and breast.
  const maneHair = (x, y, z) => mul(mix(mul(plan.coat, 0.6), dark, 0.12 + 0.88 * clamp((s.poll[0] - x) * 2 + (s.poll[1] - y) * 1.5 - 0.08)), 1 + 0.2 * Math.sin(y * 53 + z * 41 + x * 13) * Math.sin(y * 23 - z * 29));
  /** Where a bird with a bare neck and legs has no feathers, 0 to 1. */
  const naked = marks === 'bare' && s.legs.length ? (x, y, limb) => Math.max(clamp((limb - 0.35) * 5) * clamp((plan.back - g * 1.15 - y) * 12), clamp((y - s.spine[0][1] - (s.spine[1][1] - s.spine[0][1]) * 0.35) * 14) * clamp((x - plan.length * 0.47) * 16)) : null;
  // How far along the spine a point lies, from the root of the tail over the neck to the nose, and how far above that line.
  const h = plan.length / 2, chain = plan.swim ? [[-h * 2, plan.back - g], s.nose] : [[-h, plan.croup - g], [h * 0.55, plan.back - g], s.spine[0], s.spine[1], s.spine[2], s.spine[3], s.nose], runs = [0]; chain.slice(1).forEach((p, i) => runs.push(runs[i] + Math.hypot(p[0] - chain[i][0], p[1] - chain[i][1])));
  const poll = runs[chain.length - 2], chestAt = runs[1];
  const spineAt = (x, y) => { let best = Infinity, at = 0, off = 0; for (let i = 0; i + 1 < chain.length; i++) { const [a, b] = [chain[i], chain[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)), d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); if (d < best) { best = d; at = runs[i] + (runs[i + 1] - runs[i]) * t; off = d * Math.sign((x - a[0]) * -dy + (y - a[1]) * dx); } } return [at, off]; };
  const soft = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, wander = (x, y, z) => Math.sin(x * 9.1 + z * 7 + 1.7 * Math.sin(y * 7.3)) * 0.6 + Math.sin(y * 15.7 - x * 6.3 + z * 11) * 0.4;
  /** Which stripe a point of a zebra lies on: upright on the trunk and neck, turning level over the rump, in rings down the legs and close together on the face. */
  const stripe = (x, y, z, limb) => {
    const w = 0.13 * wander(x * 1.3, y * 1.3, z), px = -h * 0.3, py = plan.back - g * 1.62, bent = 0.082, level = 0.05, ring = (v) => v / 0.043;
    if (limb > 0.5 && x > 0) return ring(y) + w;
    if (x < px) { const a = Math.atan2(px - x, y - py), base = (px + h) / bent; return a < Math.PI / 2 ? base - (a * 0.42) / 0.074 + w : base - (Math.PI * 0.21) / 0.074 - (py - y) / mixed(level, 0.043, clamp((py - y) * 3)) + w; }
    const [at] = spineAt(x, y), face = Math.max(0, at - poll - 0.02), neck = Math.max(0, Math.min(at, poll + 0.02) - chestAt); return Math.min(at, chestAt) / bent + neck / 0.074 + face / 0.034 + w;
  };
  const mixed = (a, b, t) => a + (b - a) * t;
  /** How strongly the pattern marks a point, 0 to 1, and the colour it has there. limb is the share of the point that is leg. */
  const mark = (x, y, z, c, limb) => {
    const wave = wander(x, y, z), high = y - plan.back;
    if (marks === 'stripes') { const v = stripe(x, y, z, limb), low = soft(keel + 0.02, plan.back - 2 * g, y) * (limb > 0.4 ? 0 : 1), [at] = spineAt(x, y); return [dark, Math.max(soft(-0.1, 0.12, Math.cos(v * Math.PI * 2) - 0.02 - 0.9 * low), soft(0.84, 0.88, (at - poll) / plan.muzzle + 0.02 * wave) * (limb > 0.1 ? 0 : 1))]; }
    if (marks === 'spots' && !hunter) { const [d, , own] = nearest(...lay(x, y, z, 13)); return [plan.ink ?? mix(under, [0.8, 0.76, 0.66], 0.4), soft(0.24, 0.16, d - 0.08 * own) * soft(keel - 0.02, keel + 0.04, y)]; }
    if (marks === 'spots') {
      // Solid round spots, small on the face, joined into rings toward the end of the tail, and none on the throat and belly.
      const [at] = spineAt(x, y), face = soft(poll - 0.12, poll + 0.04, at) * (limb > 0.1 ? 0 : 1), n = mixed(23, 40, face), [d, , own] = nearest(...lay(x + 0.012 * wave, y, z, n)), r = mixed(0.2 + 0.11 * own, 0.17 + 0.08 * own, face);
      return [dark, soft(r + 0.05, r - 0.05, d) * soft(plan.back - 2 * g, plan.back - 1.7 * g, y + limb) * (1 - soft(0.42, 0.56, (at - poll) / plan.muzzle) * face)];
    }
    if (marks === 'rosettes') {
      const [at] = spineAt(x, y), wide = soft(0.42, 0.6, y) * soft(poll - 0.1, poll - 0.24, at) * (1 - clamp(limb * 1.3)), n = mixed(24, 13.5, wide), [d, , own, a] = nearest(...lay(x + 0.01 * wave, y, z, n));
      const ring = Math.abs(d - (0.3 + 0.06 * own + 0.04 * Math.sin(a * 2 + own * 40))) - 0.075 - 0.075 * Math.max(-0.9, Math.sin(a * (own > 0.5 ? 3 : 4) + own * 20)), solid = d - 0.2 - 0.1 * own, edge = mixed(soft(0.05, -0.05, solid), soft(0.045, -0.045, ring), wide), middle = soft(0.36, 0.26, d) * wide * 0.85; return [mix(mul(plan.coat, 0.72), dark, edge), Math.max(edge, middle)];
    }
    if (marks === 'net') {
      // Patches with narrow pale lanes between them, darkest in the middle, smaller toward the head and gone below the knees.
      const [at] = spineAt(x, y), up = soft(chestAt, poll, at) * (limb > 0.1 ? 0 : 1), n = mixed(6.6, 12, Math.max(up, clamp(limb) * 0.8)), [d, next, own] = nearest(...lay(x + 0.012 * wave, y + 0.01 * wave, z, n)), gap = next - d; return [mul(dark, 0.72 + 0.5 * own + 0.5 * clamp(d)), soft(0.1, 0.17, gap) * soft(0.3, 0.42, y - 0.04 * own) * (1 - 0.75 * soft(poll + 0.08, poll + 0.16, at) * (limb > 0.1 ? 0 : 1))];
    }
    if (marks === 'patches') { const n = Math.sin(x * 7.1 + z * 6 + 2 * Math.sin(y * 5.3)) + Math.sin(y * 8.7 - x * 4.1 + 1.9 * Math.sin(x * 6.1 + z * 9)); return [dark, soft(0.3, 0.42, n)]; }
    if (marks === 'saddle') return [mul(plan.coat, 0.36), 0.8 * clamp((high + g * 0.75 + 0.05 * wave - z * 0.2) * 7) * clamp((x + plan.length * 0.56) * 6)];
    if (marks === 'wolf') {
      // Black-tipped guard hair over the back and shoulders, a darker crest, tawny ears and legs, pale cheeks and flanks.
      const [at, off] = spineAt(x, y), nose = (at - poll) / plan.muzzle, over = soft(-g * 0.35, g * 0.6, off + 0.05 * wave + 0.05 * soft(-h, h, x)) * (1 - soft(poll - 0.02, poll + 0.05, at)) * (1 - 0.8 * limb), tip = 0.5 + 0.5 * Math.sin(x * 23 + 4 * wave + z * 30) * Math.sin(y * 47 + 3 * wave - x * 31), crown = soft(0.1, 0.3, nose) * soft(0.95, 0.6, nose) * soft(0.1 * k, 0.45 * k, off);
      return [mix(dark, plan.coat, 0.06 + 0.16 * tip), Math.min(1, over * (0.74 + 0.26 * tip) + 0.42 * crown + 0.5 * soft(0.05, 0, Math.abs(z)) * soft(-0.1, -0.02, high))];
    }
    if (mane) return [maneHair(x, y, z), 0.95 * mane(x, y, z)];
    if (marks === 'mane') { const at = x < s.spine[0][0] ? chestAt + x - h * 0.55 : spineAt(x, y)[0]; return [mix(dark, plan.coat, 0.25 * soft(poll, chestAt, at)), 0.92 * soft(chestAt - 0.62 + 0.05 * wave, chestAt + 0.2, at + 0.22 * clamp(limb) * (x > 0 ? 1 : 0))]; }
    if (marks === 'band') { const mid = keel + 0.035 + 0.09 * x, b = Math.abs(y - mid - 0.012 * wave); return x > -h * 0.86 && x < h * 0.86 && limb < 0.5 ? [dark, soft(0.036, 0.026, b + 0.034 * soft(h * 0.5, h * 0.86, Math.abs(x + 0.03)))] : rumped(x, y, z); }
    if (marks === 'rump') { const [at, off] = spineAt(x, y), rough = soft(chestAt, poll - 0.05, at) * soft(poll + 0.02, poll - 0.06, at); const [ink, share] = rumped(x, y, z); return share > 0.02 ? [ink, share] : [mul(plan.coat, 0.5), 0.55 * rough * soft(g * 0.5, -g * 0.6, off) + 0.5 * soft(0.34, 0.18, y) + 0.35 * soft(0.035, 0, z) * soft(-0.08, 0, high)]; }
    if (marks === 'pronghorn') {
      // White flank and rump, two white bands across the throat, a black face and cheek patch.
      const [at, off] = spineAt(x, y), way = (at - chestAt) / (poll - chestAt), front = soft(0.01, -0.03, off); const bands = way > 0.12 && way < 0.95 ? soft(-0.1, 0.12, Math.sin(way * 13 + 0.6)) * front : 0, [ink, share] = rumped(x, y, z), flank = soft(keel + 0.03, keel + 0.01, y - 0.01 * wave) * (Math.abs(x) < h * 0.72 && limb < 0.4 ? 1 : 0), nose = (at - poll) / plan.muzzle;
      return share > 0.02 ? [ink, share] : nose > 0.36 && limb < 0.1 ? [dark, 0.85 * soft(0.36, 0.5, nose) * soft(-0.2 * k, 0.1 * k, off)] : [under, Math.max(bands, flank)];
    }
    if (naked) return [mul(under, 0.92 + 0.12 * Math.sin(x * 31 + y * 83) * Math.sin(z * 71 + y * 37)), naked(x, y, limb)];
    if (marks === 'dolphin') {
      // A dark cape that dips under the fin, a pale flank in front of it and a grey one behind (the hourglass of a common dolphin, made softer).
      const v = (y - plan.back + g) / g, cape = 0.34 - 0.42 * Math.exp(-(((x - h * 0.02) / (h * 0.4)) ** 2)) + 0.02 * wave; const flank = mix(under, plan.coat, 0.75 * soft(-0.62, -0.2, v)); return [mix(flank, dark, soft(cape - 0.06, cape + 0.06, v)), 1];
    }
    if (marks === 'shark') { const v = (y - plan.back + g) / g, line = -0.16 + 0.035 * Math.sin(x * 11 + 2 * Math.sin(x * 5)) + 0.02 * Math.sin(x * 37); return v > line - 0.05 ? [mix(under, mix(plan.coat, dark, 0.7 * soft(line, 0.9, v)), soft(line - 0.05, line + 0.05, v)), 1] : [under, 1]; }
    if (marks === 'back' && plan.squat) {
      // Olive with broken dark bars across the back and right round the tail, and blotches down the flank.
      const [a, b, e] = s.tail, axis = x > s.dock[0] ? plan.back - g : x > a[0] ? mixed(s.dock[1], a[1], (s.dock[0] - x) / (s.dock[0] - a[0])) : x > b[0] ? mixed(a[1], b[1], (a[0] - x) / (a[0] - b[0])) : mixed(b[1], e[1], clamp((b[0] - x) / (b[0] - e[0])));
      const tail = clamp((s.dock[0] + 0.2 - x) * 2), upper = soft(-0.2, 0.2, y - axis + 0.07 * wave + 0.12 * tail), bar = soft(0.05, 0.55, Math.sin(x * 21 + 1.5 * wave)), spot = soft(0.25, 0.65, wander(x * 2.6, y * 2.6, z * 2)); const trunk = 1 - soft(s.spine[1][0], s.spine[2][0], x), broken = 0.35 + 0.65 * soft(-0.5, 0.5, wander(x * 3 + 5, y * 3, z * 4)); return [dark, (1 - 0.7 * limb) * clamp(0.26 * upper + bar * upper * trunk * broken * (0.34 + 0.4 * tail) + 0.34 * spot * upper)];
    }
    if (marks === 'back') {
      // A tail with muscle in it hangs below the back, so its dark top is measured from its own bones, with bars across it.
      const [a, b, e] = s.tail ?? [], along = plan.tailThick && a && x < a[0] ? (x < b[0] ? clamp((x - b[0]) / (e[0] - b[0] || -1)) : -1) : null;
      if (along !== null) { const axis = along < 0 ? a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0] || -1)) : b[1] + (e[1] - b[1]) * along; return [dark, 0.95 * clamp((y - axis + 0.03 + 0.05 * Math.sin(x * 17) + 0.02 * wave) * 9)]; }
      return [dark, 0.95 * clamp((high + g * 0.95 + 0.03 * wave) * 9)];
    }
    if (marks === 'rings') return [dark, soft(0.1, 0.5, Math.sin((x + 0.12 * Math.sin(y * 3)) * 21)) * soft(plan.back - 1.7 * g, plan.back - g, y)];
    return [c, 0];
  };
  /** The pale patch round the tail that deer and antelopes show as they run. */
  const rumped = (x, y, z) => [under, soft(-h * 0.8, -h * 0.9, x + 0.35 * Math.max(0, z - 0.02) - 0.01 * wander(x * 3, y * 3, z)) * soft(plan.croup - g * 1.7, plan.croup - g * 1.35, y)];
  const colour = (p, limb = 0) => {
    const [x, y] = p, z = Math.abs(p[2]), stain = 0.05 * Math.sin(x * 7.3 + z * 5) + 0.04 * Math.sin(x * 17 - y * 11);
    let c = mul(plan.coat, 1 + 0.1 * Math.sin(x * 11 + y * 7) * Math.sin(z * 19 - y * 5));
    // Dark above and pale below hides the body's own shading, as on most real grazers (Thayer 1909).
    if (plan.squat) c = mix(c, under, 0.9 * (1 - 0.8 * limb) * clamp((plan.back - g * 1.38 - y + 0.4 * stain) * 7) * soft(s.dock[0] - 0.4, s.dock[0], x));
    else if (!naked) c = mix(c, under, (plan.swim ? 1 : 0.85) * (1 - 0.9 * limb) * clamp((keel - 0.04 - y + (plan.swim ? 0 : stain)) * 5) * clamp((y - 0.36) * 9 + (s.legs.length ? 0 : 9)));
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
    if (furry && heavy) c = mix(c, dark, 0.6 * clamp((0.3 - y) * 6));
    // Pale throat and lips, a dark bridge to the nose, a pale ring round the eye with a dark corner.
    const f = ((x - s.poll[0]) * (s.nose[0] - s.poll[0]) + (y - s.poll[1]) * (s.nose[1] - s.poll[1])) / plan.muzzle ** 2, up = (x - s.poll[0]) * -Math.sin(s.nod) + (y - s.poll[1]) * Math.cos(s.nod);
    if (f > 0 && x > s.poll[0] - 0.05) {
      if (head === 'beak') c = mix(c, plan.bill ?? [0.2, 0.15, 0.08], clamp((f - 0.42 - 0.05 * Math.sin(up / k * 4)) * 30) * clamp((up / k + 1.3) * 6));
      if (muzzled) {
        c = mix(c, under, (1 - (hunter && marks === 'mane' ? share : 0)) * (heavy ? 0.15 : head === 'feline' ? 0.5 : 0.8) * clamp((-0.3 * k - up) / (0.3 * k)) * (head === 'feline' ? soft(0.3, 0.7, f) : clamp(f * 5)) * clamp((up + 2.2 * k) / (0.5 * k)));
        c = mix(c, mul(plan.coat, 0.5), 0.55 * clamp((up - 0.18 * k) / (0.2 * k)) * clamp((f - 0.3) * 5) * clamp(1.4 - (z / k) * 4));
        // A wolf's mask: a dark crown and bridge, pale cheeks, lips and spots over the eyes.
        if (marks === 'wolf') {
          const u = up / k, w = z / k, pale = mix(under, [0.8, 0.77, 0.7], 0.45);
          c = mix(c, mix(plan.coat, dark, 0.45), 0.6 * soft(0.45, 0.75, u) * soft(0.6, 0.35, f));
          c = mix(c, pale, 0.8 * soft(0.16, -0.12, u - 0.1 * wander(x, y, z)) * soft(0.0, 0.14, f) * soft(0.62, 0.5, f));
          c = mix(c, pale, 0.85 * soft(0.2, 0.02, u) * soft(0.5, 0.62, f));
          c = mix(c, pale, 0.4 * soft(0.24, 0.04, Math.hypot((f - 0.41) * 2.4, u - 0.62, (w - 0.36) * 0.9)));
          c = mix(c, mix(plan.coat, dark, 0.4), 0.7 * soft(0.2, 0.32, u) * soft(0.5, 0.6, f) * soft(0.34, 0.16, w));
        }
        // Cats are pale under the eye and dark along the bridge of the nose.
        if (head === 'feline') c = mix(c, mix(under, [0.85, 0.82, 0.76], 0.5), 0.28 * soft(0.3, 0.05, Math.hypot((f - 0.58) * 2.1, up / k - 0.26, (z / k - 0.45) * 0.8)));
        // A cat's whisker pads and chin are pale, with a dark line down from the nose.
        if (head === 'feline') { c = mix(c, mix(under, [0.85, 0.82, 0.76], 0.5), 0.55 * clamp((f - 0.76) * 9) * clamp((up + 0.75 * k) / (0.2 * k)) * clamp((0.08 * k - up) / (0.12 * k))); c = mix(c, [0.03, 0.022, 0.02], 0.85 * clamp(1.5 - z / (0.03 * k)) * clamp((f - 0.9) * 20) * clamp((0.12 * k - up) / (0.05 * k)) * clamp((up + 0.36 * k) / (0.05 * k))); }
        const { lip, mouth: [corner, low] } = HEADS[head], lips = lip === undefined ? up + (hunter ? 0.33 : 0.2) * k + 0.1 * k * Math.sin(f * 5) : up - k * mixed(low, lip, soft(corner, 1, f) - 0.35 * Math.sin(Math.PI * soft(corner, 1, f)));
        c = mix(c, [0.03, 0.022, 0.02], 0.85 * clamp(1.5 - Math.abs(lips) / (0.035 * k)) * clamp((f - (lip === undefined ? (hunter ? 0.42 : 0.62) : corner)) * 14));
      }
      for (const e of eyes) {
        const near = Math.hypot(x - e.at[0], y - e.at[1], z - e.at[2]);
        // A cheetah's tear line: black, from the eye to the corner of the mouth.
        if (marks === 'spots' && hunter) {
          const k = plan.skull, u = clamp((e.at[1] + 0.05 * k - y) / (k * 0.78)), line = e.at[0] + e.size * 0.75 + k * 0.42 * Math.sin(u * 1.9);
          c = mix(c, dark, soft(0.1, 0.055, Math.abs(x - line) / k) * soft(-0.02, 0.05, (e.at[1] + 0.05 * k - y) / k) * soft(0.8, 0.7, (e.at[1] + 0.05 * k - y) / k));
        }
        if (near > e.size * 3) continue;
        if (furry) c = mix(c, under, (heavy ? 0.1 : hunter ? 0.2 : 0.4) * clamp(1 - (near - e.size * 1.35) / (e.size * 0.5)));
        c = mix(c, [0.02, 0.016, 0.014], (head === 'beak' ? 0.25 : 1) * clamp(1 - (near - e.size * 1.02) / (e.size * 0.25)));
        // The tear groove runs down from the front corner of the eye.
        const tear = Math.abs((y - e.at[1]) + 1.1 * (x - e.at[0])) / e.size;
        if (muzzled) c = mix(c, mul(plan.coat, 0.3), (heavy || head === 'canine' ? 0 : head === 'feline' ? 0.2 : 0.6) * clamp(1.3 - tear * 3) * clamp((x - e.at[0]) / e.size * 2 - 1) * clamp(3 - (x - e.at[0]) / e.size));
      }
    }
    if (glow) {
      // Light organs: rows of spots along the flank, or the marks themselves where there are any. Colour above 1 is light given off.
      const [d, , own] = nearest(...lay(x, y, z, 9)), spot = marks === 'plain' || marks === 'back' ? clamp((0.13 + 0.07 * own - d) * 20) * clamp(1 - Math.abs(y - plan.back + g * 0.9) / (g * 0.7)) : marks === 'net' ? 1 - share : share ** 2;
      if (spot > 0.5) c = glow.map((v) => 1.4 + v);
    }
    return c;
  };
  /** Where long locks grow: at(x, y, z) gives how thick they stand, 0 to 1, and how long they are. fall is how far they hang and puff how far they stand off. */
  const fromPoll = (x, y) => (spineAt(x, y)[0] - poll), locks = mane ? { at: (x, y, z) => { const o = mane(x, y, z); const [ex, ey] = s.along(plan.ear[0], k * plan.ear[1]), ear = clamp((Math.hypot(x - ex, y - ey) - plan.ears * 0.5) * 30); return [o * (0.15 + 0.85 * ear), (0.13 + 0.07 * clamp((s.poll[1] - y) * 3)) * (0.75 + 0.25 * clamp((s.poll[1] + k * 0.75 - y) * 7))]; }, colour: maneHair, many: 3400, long: 0.17, fall: 1, puff: 0.2, fine: 0.06, ring: 1 }
    : marks === 'wolf' || (furry && hunter && plan.fur > 0.65) ? { at: (x, y, z) => { const v = fromPoll(x, y), [, off] = spineAt(x, y); return y < 0.5 ? [0, 0] : [clamp((v + 0.42) * 6) * clamp((k * (0.42 + 0.75 * clamp(-off / k * 3 - 0.3) * clamp(2.4 + off / k * 2.6)) - v) * 16) * (0.45 + 0.55 * clamp(-off * 8 + 0.3)) + 0.5 * clamp((-h * 0.72 - x) * 9), 0.055 + 0.035 * clamp((v + 0.2) * 5) * clamp(-off * 9)]; }, colour: (x, y, z) => colour([x, y, z]), many: 2400, long: 0.08, fall: 0.45, puff: 0.16, fine: 0.1, ring: 0.7 }
    : marks === 'mane' ? { at: (x, y, z) => { const [at, off] = spineAt(x, y), v = at - poll, beard = clamp((v - 0.05) * 14) * clamp((plan.muzzle * 0.72 - v) * 14) * clamp((-off - k * 0.35) * 30), crown = clamp((v + 0.12) * 10) * clamp((plan.muzzle * 0.42 - v) * 14) * clamp((off - k * 0.1) * 20), front = clamp((at - chestAt + 0.3) * 6) * clamp((-v) * 9) * clamp((y - 0.3) * 8) * (0.3 + 0.7 * clamp((plan.back - g - y) * 5)), legs = clamp((x - h * 0.3) * 6) * clamp((y - 0.3) * 14) * clamp((0.52 - y) * 9); return [Math.max(beard, crown, front, legs), 0.045 + 0.13 * beard + 0.02 * crown + 0.045 * Math.max(front * clamp((0.62 - y) * 6), legs)]; }, colour: (x, y, z) => mul(colour([x, y, z]), 1.15), many: 1300, long: 0.12, fall: 1.1, puff: 0.18 } : null;
  // Bare skin: the nose and lips. Hair is short on the face and legs, and long on the neck, the breast and the brush of the tail.
  const bare = (p) => {
    if (!muzzled) return 0;
    const f = (p[0] - s.poll[0]) * Math.cos(s.nod) + (p[1] - s.poll[1]) * Math.sin(s.nod), up = -(p[0] - s.poll[0]) * Math.sin(s.nod) + (p[1] - s.poll[1]) * Math.cos(s.nod);
    return hunter ? clamp((f - plan.muzzle * 0.985) * 120) * clamp((up + (head === 'feline' ? -0.14 : 0) * k) * 160) * clamp(((head === 'feline' ? 0.08 + 0.2 * clamp((up / k - 0.12) / 0.24) : 0.22) * k - Math.abs(p[2])) * 160 + 0.5) : clamp((f - plan.muzzle * 0.9) * 40) * clamp((k * 0.42 - Math.abs(p[2])) * 80 + 0.3);
  };
  const hair = (p, leg) => {
    if (leg) return 0.12 + 0.5 * plan.fur * clamp((p[1] - 0.3) * 3);
    if (mane && mane(p[0], p[1], Math.abs(p[2])) > 0.3) return 1;
    if (p[0] > s.poll[0] - 0.02) return 0.1;
    const ruff = clamp((p[0] - plan.length * 0.28) * 6); return plan.fur * (0.6 + 0.4 * ruff) + (marks === 'mane' || plan.crest === 'mane' ? (hunter ? 0.7 : 0.2) * ruff : 0);
  };
  return { colour, bare, hair, naked, mane, maneHair, locks, under, dark, nosed: hunter ? [0.03, 0.022, 0.02] : [0.05, 0.04, 0.036] };
}

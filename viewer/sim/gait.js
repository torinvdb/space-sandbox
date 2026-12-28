// How an animal is jointed and how it moves, on two to eight legs or none, with or without arms and
// wings. Speed picks the gait and the length of a stride, each foot is set down once and stays where
// it is until it lifts, and the legs bend to reach their feet the way their tendons let them.
// A body is described in its own rest space: x toward the nose, y up, z to its right, and one
// unit is the height of the shoulder. pose() returns a matrix for every bone.

export const BONES = ['loin', 'pelvis', 'ribs', 'chest', 'neck', 'crest', 'throat', 'head', 'jaw', 'earLeft', 'earRight', 'dock', 'tail', 'tuft', 'bladeLeft', 'bladeRight'];
/** Legs run from the hind pair to the fore pair, left before right. Arms take the places after the last leg. */
export const LEGS = ['hindLeft', 'hindRight', 'foreLeft', 'foreRight'], MOST_LIMBS = 8;
/** Thigh, shank, cannon, pastern and hoof, or upper arm, forearm, cannon, pastern and hoof. Each wing has three bones: arm, forearm and hand. */
export const LEG_BONES = 5, WING_BONES = 3, WINGS = BONES.length + MOST_LIMBS * LEG_BONES, BONE_COUNT = WINGS + 2 * WING_BONES;
/** A vertex names its two bones as first + CODE second. */
export const CODE = 64;
/** A third bone, its share (0 to 1) and the shade (0 to 1) in one number of at least 4096. The shader takes them apart again (thirdOf and shadeOf). */
export const packShade = (shade, bone, share) => Math.max(1, Math.round(shade * 255)) * 4096 + Math.round(share * 63) * CODE + bone;
/** Tile numbers of an animal's outside: a fish's scales or a small bird's feathers, large feathers, a reptile's scales, thick hide, hair cards (mane/tuft without shell extrusion), bare skin and horn, and the longest hair. SHELLS is how many layers fur is drawn in. */
export const SCALES = -26.48, FEATHERED = -26.465, SCALED = -26.45, HIDE = -26.43, HAIR_CARD = -26.415, BARE = -26.4, FURRED = -26, SHELLS = 14;
const B = Object.fromEntries(BONES.map((name, i) => [name, i]));
const G = 9.81, TAU = Math.PI * 2, HIP = 0.78, DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (v) => v - Math.floor(v);

/** Speed against leg length and gravity. Animals of any size change gait at about the same value (Alexander and Jayes 1983). */
export const froude = (speed, shoulderM) => (speed * speed) / (G * HIP * shoulderM);
/** Metres covered by one full stride (Alexander and Jayes 1983, running mammals with upright legs). */
export function strideLength(speed, shoulderM) {
  const f = Math.max(froude(speed, shoulderM), 0.004);
  return HIP * shoulderM * mix(2.4 * f ** 0.34, 1.9 * f ** 0.4, ramp(0.35, 0.8, f));
}
// When each foot comes down, as a share of the stride: hind left, hind right, fore left, fore right.
// Heavy grazers gallop with the fore feet in the same order as the hind (transverse); antelopes,
// dogs and cats in the opposite order (rotary). Hildebrand 1989; Biancardi and Minetti 2012.
// On other numbers of legs the walk is a wave that runs from back to front, and the trot sets down
// every other leg together, three and three on six legs (Wilson 1966).
const TRANSVERSE = [0, 0.12, 0.44, 0.58], ROTARY = [0, 0.1, 0.58, 0.47];
const wave = (pairs) => Array.from({ length: pairs * 2 }, (_, i) => (i & 1) * 0.5 + ((i >> 1) * 0.5) / pairs);
const every = (pairs) => Array.from({ length: pairs * 2 }, (_, i) => (i & 1) * 0.5 + ((i >> 1) & 1) * 0.5);
const bound = (pairs) => Array.from({ length: pairs * 2 }, (_, i) => (i & 1) * 0.1 + ((i >> 1) * 0.5) / (pairs - 1));
/** The gait at a speed: how much it is a trot and a gallop, when each foot falls and how long it stays down. pronk, 0 to 1, springs off all four feet at once. */
export function gaitAt(speed, shoulderM, { rotary = false, pronk = 0, pairs = 2 } = {}) {
  const f = froude(speed, shoulderM), trot = ramp(0.4, 0.62, f), gallop = ramp(2, 3.2, f) * (1 - pronk), stride = strideLength(speed, shoulderM) * (1 - 0.25 * pronk);
  // The share of the stride a foot is down falls with speed. A leg can only sweep so far under the body.
  const down = mix(Math.min(clamp(0.52 * Math.max(f, 0.01) ** -0.14, 0.2, 0.72), (0.98 * HIP * shoulderM) / stride), 0.24, pronk), step = every(pairs), run = pairs === 1 ? step : pairs > 2 ? bound(pairs) : rotary ? ROTARY : TRANSVERSE;
  return { froude: f, trot, gallop, pronk, stride, down, falls: wave(pairs).map((w, i) => mix(mix(mix(w, step[i], trot), run[i], gallop), 0, pronk)), name: pronk > 0.5 ? 'pronk' : gallop > 0.5 ? 'gallop' : trot > 0.5 ? 'trot' : 'walk' };
}

/**
 * The joints of a body at rest, from its plan (see beasts.js). A hind leg runs hip, stifle, hock,
 * fetlock, coronet, toe; a fore leg shoulder, elbow, knee, fetlock, coronet, toe. The lengths of
 * its bones keep the measured ratios in plan.bones: [forearm / upper arm, fore cannon / upper arm,
 * shank / thigh, hind cannon / thigh]. plan.pairs counts the pairs of legs, 2 when left out; an
 * animal on one pair carries its body level over them, or raised by plan.erect radians. plan.arms,
 * plan.wings ({ span, kind }) and plan.swim add arms, wings or fins, and a body that swims.
 */
export function skeleton(plan) {
  const h = plan.length / 2, g = plan.girth, hunter = !!plan.hunter, pairs = plan.pairs ?? 2, side = g * 0.5 * (plan.stance ?? 1) * Math.max(1, (plan.broad ?? 0.84) / 0.9), [rh, mh, tf, mf] = plan.bones;
  // Standing angles of each bone, down its length, from straight ahead.
  const lean = hunter ? { fore: [-128, -84, -82], hind: [-68, -128, -84] } : { fore: [-131, -89, -90], hind: [-66, -127, -88] };
  // On two legs the thigh points forward, so that the feet come under the weight of the body (Hutchinson and Gatesy 2000).
  if (pairs === 1) lean.hind = [-34, -116, -74];
  if (plan.lean) Object.assign(lean, plan.lean);
  const pastern = plan.pastern, slant = (hunter ? -36 : -55) * DEG, sole = plan.sole, fetlock = sole - pastern * Math.sin(slant);
  const chain = (top, ratios, degrees) => {
    const w = degrees.map((d) => d * DEG), one = (top[1] - fetlock) / -ratios.reduce((sum, r, i) => sum + r * Math.sin(w[i]), 0), at = [top];
    ratios.forEach((r, i) => { const p = at[i]; at.push([p[0] + one * r * Math.cos(w[i]), p[1] + one * r * Math.sin(w[i])]); });
    const f = at[3], c = [f[0] + pastern * Math.cos(slant), sole];
    at.push(c, [c[0] + plan.foot, 0]);
    return { at, long: ratios.map((r) => r * one), rest: [...w, slant, Math.atan2(-sole, plan.foot)] };
  };
  const hind = chain([-h * 0.66, plan.hip], [1, tf, mf], lean.hind), fore = chain([h * 0.8, plan.point], [1, rh, mh], lean.fore);
  const legs = [], pair = (c, z, fore, body) => { for (const out of [-1, 1]) legs.push({ ...c, z: out * z, foot: out * (z + (plan.splay ?? 0)), fore, body, home: c.at[4][0] }); };
  if (pairs) pair(hind, side * 0.95, false, B.pelvis);
  // Legs in the middle are built like fore legs. The body carries them a little further out.
  for (let i = 1; i < pairs - 1; i++) { const u = i / (pairs - 1), x = mix(-h * 0.66, h * 0.8, u); pair(chain([x, mix(plan.hip, plan.point, u) - 0.02], [1, rh, mh], lean.fore), side * 1.16, true, u < 0.5 ? B.loin : B.ribs); }
  if (pairs > 1) pair(fore, side * 0.94, true, B.chest);
  const arms = [];
  for (let i = 0; i < (plan.arms ?? 0) && legs.length + arms.length < MOST_LIMBS; i++) {
    const L = plan.armLong ?? 0.4, w = [-118, -28, -34, -52, -70].map((d) => d * DEG), long = [L * 0.42, L * 0.36, L * 0.1, L * 0.12, L * 0.1], at = [[h * 0.74 - i * 0.16, plan.point + 0.05]];
    long.forEach((l, k) => at.push([at[k][0] + l * Math.cos(w[k]), at[k][1] + l * Math.sin(w[k])]));
    for (const out of [-1, 1]) arms.push({ at, long, rest: w, z: out * side * 1.02, fore: true, arm: true, body: B.chest });
  }
  // Neck of three spans: rising out of the chest, then easing over toward the poll.
  const L = plan.neck, rise = plan.rise, neckAt = [h * 0.8, plan.point + 0.13 + (plan.hump ?? 0) * 0.2], bends = [rise * 0.8, rise * 1.02, rise * 1.16], spine = [neckAt];
  for (const [i, share] of [0.38, 0.33, 0.29].entries()) spine.push([spine[i][0] + L * share * Math.cos(bends[i]), spine[i][1] + L * share * Math.sin(bends[i])]);
  const poll = spine[3], nod = plan.nod, nose = [poll[0] + plan.muzzle * Math.cos(nod), poll[1] + plan.muzzle * Math.sin(nod)];
  const along = (f, up) => [poll[0] + (nose[0] - poll[0]) * f - Math.sin(nod) * up, poll[1] + (nose[1] - poll[1]) * f + Math.cos(nod) * up];
  // A tail with muscle in it is held out behind and sags a little. Others hang.
  const strong = plan.tailThick > 0 || plan.swim, dock = [-h * (strong ? 0.98 : 0.92), plan.swim ? plan.back - g : plan.croup - g * (strong ? 0.5 : 0.46)], drop = hunter ? 0.5 : 0.14;
  return {
    plan, pairs, legs, arms, neckAt, spine, bends, poll, nose, dock, nod, rise, along,
    tail: strong ? [0.36, 0.7, 1].map((u) => [dock[0] - plan.tail * u, dock[1] - (plan.swim ? 0 : plan.squat ? (dock[1] - plan.squat - 0.05) * u ** 1.2 : Math.min(0.16 * plan.tail, dock[1] * 0.55) * u ** 0.8)]) : [[dock[0] - drop * plan.tail * 0.6, dock[1] - plan.tail * 0.36], [dock[0] - drop * plan.tail, dock[1] - plan.tail * 0.72], [dock[0] - drop * plan.tail * 1.3, dock[1] - plan.tail]],
    hinge: { pelvis: [-h * 0.4, plan.back - 0.06], ribs: [-h * 0.02, plan.back - 0.05], chest: [h * 0.34, plan.back - 0.06] },
    blade: [h * 0.52, 0.93], eye: along(plan.eye[0], plan.skull * plan.eye[1]), belly: plan.back - g * 1.92,
    // A wing is laid out straight to the side. Folding it is a pose.
    wing: plan.wings ? wingAt(plan) : null,
  };
}

/** Shoulder, elbow, wrist and tip of the right wing or fin, spread. */
function wingAt(plan) {
  const { span, at = plan.swim ? 0.45 : 0.42, up = plan.swim ? -plan.girth * 1.25 : -0.09 } = plan.wings, x = (plan.length / 2) * at, y = plan.back + up, z = plan.girth * (plan.broad ?? 0.8) * (plan.swim ? 0.6 : 0.86), w = span / 2;
  // A fin sweeps back and droops as it goes out.
  if (plan.swim) return [[x, y, z], [x - 0.08 * w, y - 0.07 * w, z + w * 0.24], [x - 0.3 * w, y - 0.18 * w, z + w * 0.52], [x - 0.7 * w, y - 0.3 * w, z + w * 0.82]];
  return [[x, y, z], [x + 0.03 * w, y, z + w * 0.26], [x + 0.1 * w, y, z + w * 0.58], [x - 0.12 * w, y, z + w]];
}

const ease = (t) => t * t * (3 - 2 * t);
/** How high a foot swings, in shoulder heights, t of the way through its swing. */
const lift = (gait, t) => mix(mix(mix(0.055, 0.11, gait.trot), 0.2, gait.gallop), 0.34, gait.pronk ?? 0) * Math.sin(Math.PI * t ** 0.85);

/** Feet of an animal at (x, z) in metres, laid out for a moment of its stride without any history. */
export function plantAll(s, a, gait, ground) {
  const c = Math.cos(a.turn), n = Math.sin(a.turn), going = ramp(0.05, 0.3, a.speed), reach = gait.down * gait.stride * going;
  a.feet = s.legs.map((leg, i) => {
    const at = frac(a.walk - gait.falls[i]), stance = at < gait.down, t = stance ? at / gait.down : (at - gait.down) / (1 - gait.down);
    // A foot in the air starts from where it stood while the body runs on, as in stepFeet.
    const along = leg.home * a.size + (stance ? 0.5 - t : -0.5) * reach + (stance ? 0 : (ease(t) - (1 - gait.down) * t) * gait.stride * going), x = a.x + c * along - n * leg.foot * a.size, z = a.z + n * along + c * leg.foot * a.size;
    const base = ground(x, z);
    return { x, z, base, y: base + (stance ? 0 : lift(gait, t) * a.size * going), down: stance, share: t * (stance ? 0 : 1) * going, held: stance ? mix(0.4, t, going) : 0, from: null, settle: 0 };
  });
}

/** Moves an animal's feet on by dt seconds. A foot that is down does not move at all. */
export function stepFeet(s, a, gait, dt, ground) {
  if (!a.feet) { plantAll(s, a, gait, ground); return; }
  const c = Math.cos(a.turn), n = Math.sin(a.turn), still = a.speed < 0.06, period = gait.stride / Math.max(a.speed, 0.05);
  let busy = a.feet.some((f) => f.settle > 0);
  a.feet.forEach((f, i) => {
    const leg = s.legs[i], at = frac(a.walk - gait.falls[i]);
    const spot = (along) => { const l = leg.home * a.size + along, x = a.x + c * l - n * leg.foot * a.size, z = a.z + n * l + c * leg.foot * a.size; return [x, z]; };
    if (still) {
      // Standing: feet left behind step back under the body, one after another.
      const [hx, hz] = spot(0), off = Math.hypot(f.x - hx, f.z - hz);
      f.held += (0.4 - f.held) * Math.min(1, dt * 5);
      if (f.settle <= 0 && (!f.down || (!busy && off > 0.13 * a.size))) { f.settle = 1e-3; f.from = [f.x, f.y, f.z]; f.down = false; busy = true; }
      if (f.settle > 0) {
        f.settle = Math.min(1, f.settle + dt / 0.42);
        const t = ease(f.settle);
        f.x = mix(f.from[0], hx, t); f.z = mix(f.from[2], hz, t);
        f.base = ground(f.x, f.z); f.y = mix(f.from[1], f.base, t) + 0.05 * a.size * Math.sin(Math.PI * t); f.share = f.settle * 0.6;
        if (f.settle >= 1) { f.settle = 0; f.down = true; f.share = 0; f.held = 0.4; f.y = f.base = ground(f.x, f.z); }
      }
      return;
    }
    f.settle = 0;
    if (at < gait.down) {
      if (!f.down) { f.down = true; f.share = 0; f.y = f.base = ground(f.x, f.z); }
      f.held = at / gait.down;
      return;
    }
    if (f.down || !f.from) { f.down = false; f.from = [f.x, f.y, f.z]; }
    // In the air: head for where the body will want it when it lands.
    const t = (at - gait.down) / (1 - gait.down), left = (1 - t) * (1 - gait.down) * period;
    const [tx, tz] = spot(a.speed * left + gait.down * gait.stride * 0.5), e = ease(t);
    f.x = mix(f.from[0], tx, e); f.z = mix(f.from[2], tz, e);
    f.base = mix(Math.min(f.from[1], f.base), ground(tx, tz), e); f.y = mix(f.from[1], ground(tx, tz), e) + lift(gait, t) * a.size; f.share = t; f.held = 0;
  });
}

/**
 * Bends a leg of three bones to span d. The joints flex together: in a hind leg the stifle and hock
 * are tied by tendons and close by the same angle; in a fore leg the knee locks straight while it
 * bears weight and folds as it swings (tie is its share of the elbow's bend). Returns the angle of
 * each bone when the leg hangs along angle 0, and the span reached.
 */
export function flexLeg(leg, d, tie) {
  const [a, b, c] = leg.long, [u, v, w] = leg.rest, sign = leg.fore ? 1 : -1;
  const shape = (bend) => { const q = v - u + sign * bend, k = q + (w - v) - sign * bend * tie; return [q, k, a + b * Math.cos(q) + c * Math.cos(k), b * Math.sin(q) + c * Math.sin(k)]; };
  // Straightest: the middle joint keeps a few degrees.
  let lo = -Math.abs(v - u) + 7 * DEG, hi = 105 * DEG;
  if (tie > 0 && !leg.fore) lo = Math.max(lo, -(Math.abs(w - v) - 6 * DEG) / tie);
  const span = (bend) => { const [, , x, y] = shape(bend); return Math.hypot(x, y); };
  if (span(lo) > d) { if (span(hi) >= d) lo = hi; else for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (span(m) > d) lo = m; else hi = m; } }
  const [q, k, x, y] = shape(lo), turn = Math.atan2(y, x);
  return { angles: [-turn, q - turn, k - turn], reach: Math.hypot(x, y) };
}

// Matrices are 9 numbers of turn, by rows.
const turnZY = (z, y) => { const c = Math.cos(z), s = Math.sin(z), d = Math.cos(y), e = Math.sin(y); return [d * c, -d * s, -e, s, c, 0, e * c, -e * s, d]; };
const turnX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const times = (m, n) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = m[r * 3] * n[c] + m[r * 3 + 1] * n[c + 3] + m[r * 3 + 2] * n[c + 6]; return o; };
const apply = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];

// How the bend of the neck is shared between its three spans.
const NECK = [0.5, 0.3, 0.2];
/** The neck angle that brings the muzzle to the grass on level ground, and how far a short neck needs the chest to dip as well. */
function grazing(s) {
  if (s.graze) return s.graze;
  const L = s.plan.neck; let lo = -1.35 - s.rise * 1.1, hi = 0;
  const muzzle = (p) => { let y = s.neckAt[1] - 0.03, w = 0; [0.38, 0.33, 0.29].forEach((share, i) => { w += p * NECK[i]; y += L * share * Math.sin(s.bends[i] + w); }); return y + s.plan.muzzle * Math.sin(-1.2); };
  const dip = Math.min(0.34, Math.max(0, muzzle(lo) - 0.03) / (s.neckAt[0] - s.hinge.pelvis[0] + 0.2));
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (muzzle(m) > 0.03 + dip * 0.4) hi = m; else lo = m; }
  return (s.graze = { angle: lo, dip });
}
// Angles of the leg bones of an animal lying on its chest, and of one lying dead on its side.
const FOLDED = { hoofFore: [-152, -6, -176, -185, -185], hoofHind: [-22, -166, -4, -12, -12], pawFore: [-140, -8, -3, -2, -14], pawHind: [-28, -160, -4, -2, -14] };
const LIMP = { fore: [-118, -72, -84, -78, -70], hind: [-74, -112, -86, -78, -70] };

/**
 * Poses an animal. a: {x, y, z, size, turn, walk, speed, feet, down, lie, crouch, look, up, lean, chew, wag, ears, bank,
 * flag, gape, dead, sit, young, spread, flap, fly}. down is how far the head is lowered to graze, look and up turn the head, all 0 when standing
 * at ease. bank leans the whole body into a turn, flag lifts the tail, gape opens the jaw, dead lays it on its side, young
 * gives it the large head of a calf. spread opens the wings, flap is where they are in their beat, in turns, and fly, 0 to 1,
 * takes the animal off the ground with its legs tucked up.
 * Writes BONE_COUNT matrices of 12 numbers into out from offset o. They take rest space to the world.
 */
export function pose(s, a, gait, out, o = 0) {
  const { legs, plan, pairs } = s, swim = plan.swim ? 1 : 0, fly = a.fly ?? 0, hunter = !!plan.hunter, size = a.size, c = Math.cos(a.turn), n = Math.sin(a.turn), going = ramp(0.05, 0.4, a.speed);
  const dead = a.dead ?? 0, rest = Math.max(a.lie ?? 0, dead), crouch = a.crouch ?? 0, w = TAU * a.walk, pronk = (gait.pronk ?? 0) * going, run = gait.gallop * going, trot = gait.trot * (1 - gait.gallop) * (1 - (gait.pronk ?? 0)) * going;
  // A cow goes down on its knees first and gets up hindquarters first. Dogs and cats do the reverse, and can sit half way.
  const first = ramp(0, 0.62, rest), last = ramp(0.38, 1, rest), low = hunter ? [Math.max(first, 0.66 * (a.sit ?? 0)), last] : [last, first];
  const down = (a.down ?? 0) * (1 - rest);
  const local = a.feet.map((f) => { const x = (f.x - a.x) / size, z = (f.z - a.z) / size; return [x * c + z * n, (f.y - a.y) / size, z * c - x * n]; });
  // The body rides over the mean height of its feet and tips with the slope.
  const ground = a.feet.map((f) => (f.base - a.y) / size);
  const many = ground.length, rear = many ? (ground[0] + ground[1]) / 2 : 0, front = many ? (ground[many - 2] + ground[many - 1]) / 2 : 0, span = pairs > 1 ? legs[many - 1].home - legs[0].home : 1;
  const slope = clamp((front - rear) / span, -0.7, 0.7) * (1 - fly), tip = Math.atan(slope) * 0.85 + (a.nose ?? 0);
  // Walking, the body vaults over each stiff leg; trotting, it sinks onto the leg and springs off it (Cavagna and others 1977).
  const air = clamp((frac(a.walk) - gait.down) / (1 - gait.down), 0, 1);
  // Subtle stance-load suspension dip softens impact on each foot strike.
  let loadSum = 0;
  for (let i = 0; i < a.feet.length; i++) if (a.feet[i].down) loadSum += Math.sin(Math.PI * clamp(a.feet[i].held, 0, 1));
  const cushion = a.feet.length ? -0.012 * going * (loadSum / a.feet.length) : 0;
  const bob = 0.014 * (1 - gait.trot) * going * Math.cos(2 * w - 0.6) - 0.028 * trot * Math.cos(2 * (w - TAU * gait.down * 0.5)) + 0.044 * run * Math.sin(w - 2.4) + cushion + pronk * (1.5 * air * (1 - air) - 0.05 * Math.sin(Math.PI * clamp(frac(a.walk) / gait.down, 0, 1)));
  // An animal with its feet set wide carries its belly low, and its body winds from side to side as it walks.
  const squat = plan.squat ?? 0, sprawl = plan.splay ? going * (1 - run) : 0, sink = s.belly - 0.015, height = Math.min(rear, front) * 0.35 + (rear + front) * 0.325 + fly * 0.06 * Math.sin(TAU * (a.flap ?? 0) + 0.6) - Math.abs(slope) * 0.05 - 0.03 * run + bob - crouch * (hunter ? 0.24 : 0.12) - (low[0] + low[1]) * 0.5 * sink * (1 - dead) - squat * (1 - Math.max(dead, (low[0] + low[1]) * 0.5)) - dead * (plan.back - plan.girth * 0.7) * (1 - swim);
  const breath = Math.sin(a.breath ?? 0) * (1 - dead);
  // The back folds and stretches at a gallop, most in a hunter, and counter-twists from pelvis to chest at a walk/trot.
  const flex = (pairs === 1 ? 0.04 : hunter ? 0.34 : 0.15) * run * Math.cos(w + 0.35), sway = (0.055 + 0.08 * sprawl) * going * (1 - run) * Math.sin(w), hipRoll = 0.055 * going * (1 - run) * Math.sin(w + 0.35), bend = clamp(a.lean ?? 0, -0.6, 0.6);
  const pitch = (tip + 0.07 * run * Math.sin(w - 0.4) - 0.03 * down + ((low[0] - low[1]) * sink) / (s.hinge.chest[0] - s.hinge.pelvis[0] + 0.26 * plan.length)) * (1 - dead) * (pairs > 1 ? 1 : 0.3) + (pairs === 1 ? (plan.erect ?? 0) * (1 - 0.45 * run) * (1 - fly) * (1 - down) : 0);
  const M = new Array(BONE_COUNT), P = new Array(BONE_COUNT), R = new Array(BONE_COUNT);
  const set = (i, m, from, at) => { M[i] = m; R[i] = from; P[i] = at; };
  const carry = (i, p) => { const r = R[i], q = apply(M[i], p[0] - r[0], p[1] - r[1], (p[2] ?? 0) - r[2]); return [q[0] + P[i][0], q[1] + P[i][1], q[2] + P[i][2]]; };
  const hang = (i, parent, joint, z, y, x = 0) => { const at = [joint[0], joint[1], joint[2] ?? 0], m = turnZY(z, y); set(i, times(M[parent], x ? times(m, turnX(x)) : m), at, carry(parent, at)); };
  // A swimmer's body carries a wave from head to tail that grows on its way (Lighthill 1970). Fish swing it from side to side, whales up and down.
  const beat = TAU * (a.flap ?? a.walk), stroke = swim * (0.35 + 0.65 * Math.min(1, a.speed / 2.5)) * (1 - dead), wavy = (late, by) => stroke * by * Math.sin(beat - late), sideways = plan.swim === 'fluke' ? 0 : 1;
  const swing = (late, by) => wavy(late, by) * sideways, heave = (late, by) => wavy(late, by) * (1 - sideways);
  const roll = clamp(a.bank ?? 0, -0.5, 0.5) * (1 - rest) + dead * 1.5;
  set(B.loin, times(turnZY(pitch, 0), turnX(roll)), [0, plan.back - 0.05, 0], [0, plan.back - 0.05 + height, 0]);
  const dip = grazing(s).dip * down + 0.05 * (a.kneel ?? 0);
  hang(B.pelvis, B.loin, s.hinge.pelvis, flex * 0.9 - (hunter ? 0.1 * low[0] : 0) + heave(1.4, 0.1), -bend * 0.4 + sway + swing(1.4, 0.13), hipRoll);
  hang(B.ribs, B.loin, s.hinge.ribs, -flex * 0.5 - dip * 0.35 + heave(0.5, 0.04) + 0.01 * breath, bend * 0.25 - sway * 0.65 + swing(0.5, 0.05));
  hang(B.chest, B.ribs, s.hinge.chest, -flex * 0.4 - dip * 0.65 - 0.04 * down + heave(0, 0.05), bend * 0.25 - sway * 0.55 + swing(0, 0.06), -hipRoll * 0.65);
  // Neck and head. The head keeps itself level against the pitching of the body, as a runner's does.
  const graze = grazing(s).angle * down, nodding = 0.06 * going * (1 - run) * (1 - gait.trot * 0.7) * Math.sin(2 * w + 0.8) - 0.12 * run * Math.sin(w - 0.4);
  const stretch = (hunter ? -0.42 : -0.3) * run - (hunter ? 0.5 : 0.2) * crouch - 0.9 * dead, raise = ((a.up ?? 0) * 0.24 * (1 - down) - pitch * (pairs === 1 ? 0.45 : 0.7) * (1 - down)) * (1 - dead), look = (a.look ?? 0) * (1 - 0.6 * down) * (1 - dead);
  const neck = graze + stretch + raise + nodding;
  [B.neck, B.crest, B.throat].forEach((b, i) => hang(b, i ? b - 1 : B.chest, s.spine[i], neck * NECK[i] + (i === 0 ? -0.1 * (a.nuzzle ?? 0) : 0), look * [0.22, 0.24, 0.24][i] + bend * [0.2, 0.15, 0.1][i]));
  const nose = -1.2 - (s.nod + graze);
  hang(B.head, B.throat, s.poll, nose * down - (stretch + raise * 1.3 + nodding) * 0.8 + 0.12 * (a.toss ?? 0) - (hunter ? 0.75 * pitch * low[0] * (1 - low[1]) : 0), look * 0.3, 0.25 * (a.tilt ?? 0));
  const chew = a.chew ?? 0, gape = Math.max(a.gape ?? 0, 0.3 * (a.pant ?? 0));
  hang(B.jaw, B.head, s.along(0.14, -plan.skull * 0.35), -0.13 * (0.5 - 0.5 * Math.cos(chew * TAU)) - 0.75 * gape - 0.12 * dead, 0.07 * Math.sin(chew * TAU));
  for (const z of [-1, 1]) hang(z < 0 ? B.earLeft : B.earRight, B.head, [...s.along(plan.ear[0], plan.skull * plan.ear[1]), z * plan.skull * 0.6], (a.ears ?? 0) * 0.55 + run * 0.5, z * (-(a.ears ?? 0) * 0.5 + 0.4 * (a.flick?.[z < 0 ? 0 : 1] ?? 0)));
  // On two legs the tail balances the body and stays level as it pitches.
  const level = pairs === 1 ? pitch * 0.9 : squat ? Math.asin(clamp((-height - squat) / plan.tail, 0, 0.5)) * (1 - dead) : 0;
  const wag = (a.wag ?? 0) * (1 - dead), stream = (plan.tailThick ? 0.1 : hunter ? 1 : 0.55) * run, flag = (a.flag ?? 0) * (hunter ? 0.5 : 1);
  // Lying down, a hanging tail is laid out along the ground behind.
  const end = s.tail[2], hung = Math.atan2(s.dock[1] - end[1], s.dock[0] - end[0]), laid = plan.tailThick || plan.swim ? 0 : low[0] * low[1] * (1 - dead) * Math.max(0, hung + 0.2 - Math.asin(clamp((s.dock[1] + height - 0.03) / Math.hypot(s.dock[0] - end[0], s.dock[1] - end[1]), 0, 0.98)));
  hang(B.dock, B.pelvis, s.dock, heave(2.2, 0.2) - laid - level - stream * 0.55 - flag * 1.5 - crouch * 0.1 + (squat ? 0.1 : 0.25) * low[0] - (hunter ? 1.3 * low[0] * (1 - low[1]) * (1 - dead) : 0), wag * 0.25 - bend * 0.5 * run + swing(2.2, 0.24) + 0.16 * sprawl * Math.sin(w - 1));
  hang(B.tail, B.dock, s.tail[0], heave(3, 0.32) - stream * 0.35 - flag * 0.7 + 0.1 * Math.sin(w) * going, wag * 0.35 - bend * 0.7 * run + swing(3, 0.36) + 0.22 * sprawl * Math.sin(w - 1.9));
  hang(B.tuft, B.tail, s.tail[1], heave(3.8, 0.42) - stream * 0.2 - flag * 0.3 + 0.12 * Math.sin(w - 0.9) * going, wag * 0.45 - bend * 0.6 * run + swing(3.8, 0.46) + 0.26 * sprawl * Math.sin(w - 2.8));
  // Weight on a foot rises and falls while it is down, and peaks higher the shorter it is down (Alexander 1980).
  const weight = (Math.PI / 4) * Math.min(2.6, 0.75 / gait.down);
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i], at = BONES.length + i * LEG_BONES, J = leg.at, foot = a.feet[i], f = local[i], body = leg.body, blade = leg.body === B.chest, fold = low[leg.fore ? 1 : 0];
    let top;
    const ahead = clamp(f[0] - leg.home, -0.7, 0.7) * (1 - fold);
    if (blade) {
      // There is no collar bone. The shoulder blade turns on the ribs and slides, which adds to the reach of the leg.
      const b = leg.z < 0 ? B.bladeLeft : B.bladeRight, pivot = [s.blade[0], s.blade[1], leg.z * 0.8];
      hang(b, B.chest, pivot, clamp(ahead * 0.62, -0.34, 0.34) - 0.25 * fold * (1 - dead), 0);
      P[b] = carry(B.chest, [pivot[0] - ahead * 0.05, pivot[1] + (crouch * 0.05 + down * 0.02) * (foot.down ? 1 : 0.3), pivot[2]]);
      top = carry(b, [J[0][0], J[0][1], leg.z]);
    } else top = carry(body, [J[0][0], J[0][1], leg.z]);
    if (fly > 0) { const off = [J[4][0] - 0.05 - 0.2 * (leg.fore ? 0 : 1), leg.fore ? 0.34 : 0.3]; f[0] = mix(f[0], off[0], fly); f[1] = mix(f[1], off[1], fly); }
    // The foot. Under load the fetlock sinks toward the ground; at break-over the heel lifts smoothly and trails in a natural arc without hyper-bending the wrist/pastern.
    const flat = Math.atan(slope), going2 = foot.down && a.speed > 0.05 ? 1 : 0, load = foot.down ? mix(0.42, weight * Math.sin(Math.PI * clamp(foot.held, 0, 1)), going * going2) : 0;
    const quick = Math.max(gait.trot, pronk), curl = mix(0.32, 0.55, quick) * (leg.fore ? 0.78 : 0.72);
    let heel = foot.down
      ? ramp(hunter ? 0.62 : 0.7, 1, foot.held) * going * (hunter ? 0.62 : 0.58)
      : foot.share > 0
        ? Math.min(0.75, mix((hunter ? 0.6 : 0.55) * going, 0, ramp(0, 0.58, foot.share)) + curl * Math.sin(Math.PI * Math.min(1, foot.share * 1.25)) * (1 - ramp(0.62, 0.85, foot.share)) * Math.min(1, going + 0.3))
        : 0;
    const sag = (load - 0.42) * (hunter ? 10 : 15) * DEG, toe = [f[0] + plan.foot, f[1], f[2]];
    const ankle = () => {
      const r = flat - heel * 0.68, cx = toe[0] - plan.foot * Math.cos(r) - plan.sole * Math.sin(r), cy = toe[1] - plan.foot * Math.sin(r) + plan.sole * Math.cos(r), p = leg.rest[3] + sag * (heel > 0 ? 1 - Math.min(1, heel) : 1) - heel * (hunter ? 0.42 : 0.6) + flat * 0.5;
      return { r, p, x: cx - plan.pastern * Math.cos(p), y: cy - plan.pastern * Math.sin(p) };
    };
    const tie = leg.fore ? (foot.share > 0 ? Math.min(0.85, Math.sin(Math.PI * Math.min(1, foot.share * 1.15)) * 0.9) : 0) : 1;
    let hoof = ankle(), dx, dy, dz, b0, bent;
    for (let k = 0; k < 7; k++) {
      dx = hoof.x - top[0]; dy = hoof.y - top[1]; dz = toe[2] - top[2]; b0 = Math.hypot(dy, dz) || 1;
      bent = flexLeg(leg, Math.hypot(dx, b0), tie);
      // Out of reach with the foot flat, the heel comes up.
      if (bent.reach > Math.hypot(dx, b0) - 0.004 || heel > 1.1) break;
      heel += 0.16; hoof = ankle();
    }
    const swing = Math.atan2(-b0, dx), angles = [...bent.angles.map((v) => v + swing), hoof.p, hoof.r + leg.rest[4]];
    let up = [0, -dy / b0, -dz / b0];
    if (rest > 0) {
      // Lying, the bones take set angles in the plane of the body.
      const set1 = (hunter ? (leg.fore ? FOLDED.pawFore : FOLDED.pawHind) : leg.fore ? FOLDED.hoofFore : FOLDED.hoofHind), limp = leg.fore ? LIMP.fore : LIMP.hind, away = Math.sign(leg.z), share = mix(fold, 1, dead);
      // The top bone hangs as far as it takes to bring the rest of the leg down onto the ground beside the body.
      const flat1 = [...set1], long = leg.long, reach = Math.max(0, top[1] - Math.min(f[1], ground[0], ground[many - 2]) - 0.035) / 0.9 + long[1] * Math.sin(set1[1] * DEG);
      flat1[0] = (leg.fore ? -180 + Math.asin(clamp(reach / long[0], 0.15, 0.97)) / DEG : -Math.asin(clamp(reach / long[0], 0.15, 0.97)) / DEG);
      for (let k = 0; k < 5; k++) angles[k] = mix(angles[k], mix(flat1[k], limp[k] + (i % 2 ? 9 : -6), dead) * DEG + pitch * 0.5, share);
      const u = apply(M[body], 0, 1, -away * mix(leg.fore ? 0.35 : 0.6, 0.1, dead)), l = Math.hypot(u[1], u[2]) || 1;
      up = [0, mix(up[1], u[1] / l, share), mix(up[2], u[2] / l, share)]; const m = Math.hypot(up[1], up[2]) || 1; up[1] /= m; up[2] /= m;
    }
    const across = [0, -up[2], up[1]], long = [...leg.long, plan.pastern], flatFoot = plan.splay ? (1 - Math.max(fold, dead)) : 0;
    let p = [...top];
    for (let k = 0; k < LEG_BONES; k++) {
      const turn = angles[k] - leg.rest[k];
      // The foot of a splayed leg stands flat however far the leg leans out.
      let u = up, v = across; if (k > 2 && flatFoot > 0) { const z = up[2] * (1 - flatFoot), l = Math.hypot(up[1], z) || 1; u = [0, up[1] / l, z / l]; v = [0, -u[2], u[1]]; }
      set(at + k, legFrame(Math.cos(turn), Math.sin(turn), u, v), [J[k][0], J[k][1], leg.z], [...p]);
      if (k < 4) { const rise = long[k] * Math.sin(angles[k]); p = [p[0] + long[k] * Math.cos(angles[k]), p[1] + u[1] * rise, p[2] + u[2] * rise]; }
    }
  }
  // Arms are held folded in front of the chest and swing a little against the stride.
  (s.arms ?? []).forEach((arm, i) => {
    const at = BONES.length + (legs.length + i) * LEG_BONES, beat2 = Math.sin(w + (i & 1 ? Math.PI : 0)) * going, reach = a.reach ?? 0, tuck = 0.35 * run + 0.5 * fly, turns = [0.22 * beat2 + 0.9 * reach - tuck, 0.12 * beat2 - 0.5 * reach + tuck * 1.5, 0.1 * breath * 0.2 - 0.2 * reach, 0.25 - 0.3 * reach, 0.2];
    for (let k = 0; k < LEG_BONES; k++) hang(at + k, k ? at + k - 1 : B.chest, [arm.at[k][0], arm.at[k][1], arm.z], turns[k], k ? 0 : Math.sign(arm.z) * 0.12);
  });
  if (s.wing) {
    // A folded wing lies along the flank in a Z: arm back, forearm forward, hand back. Its sheet gathers toward the bones.
    const open = Math.max(a.spread ?? 0, fly, swim), shut = 1 - open, up2 = Math.sin(TAU * (a.flap ?? 0)), late = Math.sin(TAU * (a.flap ?? 0) - 0.9), big = swim ? 0.3 : 0.75 * fly + 0.06 * (a.spread ?? 0), skinWing = plan.wings.kind === 'skin', plume = !skinWing && !swim;
    for (const [i, out] of [-1, 1].entries()) {
      const at = WINGS + i * WING_BONES, J = s.wing.map(([x, y, z]) => [x, y, z * out]);
      if (plume) {
        hang(at, B.chest, J[0], 1.05 * shut, out * (1.38 * shut - 0.12 * open), out * (-big * up2 - 0.1 * open + 0.12 * shut));
        const k = mix(0.52, 1, open); M[at] = M[at].map((v, e) => (e % 3 === 2 ? v * k : v));
      } else hang(at, B.chest, J[0], 0.12 * shut, out * (1.42 * shut - (swim ? 0 : 0.12) * open), out * (-big * up2 - (swim ? 0 : 0.1) * open - 0.1 * shut));
      hang(at + 1, at, J[1], 0, out * (skinWing ? -2.72 : -0.45) * shut, out * -big * 0.45 * late + (skinWing ? out * 0.1 * shut : 0));
      hang(at + 2, at + 1, J[2], 0, out * ((skinWing ? 2.86 : 0.48) * shut + 0.25 * fly * Math.max(0, late)), out * -big * 0.6 * late);
      if (skinWing && shut > 0) {
        const k = mix(0.16, 1, open);
        for (let b = 0; b < 3; b++) { const m = M[at + b], x = J[b][0] - R[at + b][0]; M[at + b] = m.map((v, e) => (e % 3 === 0 ? v * k : v)); P[at + b] = P[at + b].map((v, e) => v + m[e * 3] * x * (1 - k)); }
      }
    }
  }
  // Breathing swells the ribs from side to side.
  for (const [b, by] of [[B.ribs, 0.028], [B.loin, 0.014]]) { const k = 1 + by * breath; M[b] = M[b].map((v, e) => (e % 3 === 2 ? v * k : v)); }
  if (a.young) for (const b of [B.head, B.jaw, B.earLeft, B.earRight]) M[b] = M[b].map((v) => v * (1 + 0.3 * a.young));
  for (let i = 0; i < BONE_COUNT; i++) {
    if (!M[i]) set(i, M[B.loin], R[B.loin], P[B.loin]);
    const m = M[i], r = R[i], p = P[i], q = apply(m, r[0], r[1], r[2]), sx = p[0] - q[0], sy = p[1] - q[1], sz = p[2] - q[2], k = o + i * 12;
    for (let e = 0; e < 3; e++) { out[k + e] = size * (c * m[e] - n * m[6 + e]); out[k + 4 + e] = size * m[3 + e]; out[k + 8 + e] = size * (n * m[e] + c * m[6 + e]); }
    out[k + 3] = a.x + size * (c * sx - n * sz); out[k + 7] = a.y + size * sy; out[k + 11] = a.z + size * (n * sx + c * sz);
  }
}
/** A turn in the plane of a leg, which contains the way the body faces and the line from hip to foot. */
const legFrame = (co, si, up, across) => [co, -si, 0, up[1] * si, up[1] * co, across[1], up[2] * si, up[2] * co, across[2]];

// How a four-legged animal is jointed and how it moves. Speed picks the gait and the length of a
// stride, each foot is set down once and stays where it is until it lifts, and the legs bend to
// reach their feet the way their tendons let them.
// A body is described in its own rest space: x toward the nose, y up, z to its right, and one
// unit is the height of the shoulder. pose() returns a matrix for every bone.

export const BONES = ['loin', 'pelvis', 'ribs', 'chest', 'neck', 'crest', 'throat', 'head', 'jaw', 'earLeft', 'earRight', 'dock', 'tail', 'tuft', 'bladeLeft', 'bladeRight'];
export const LEGS = ['hindLeft', 'hindRight', 'foreLeft', 'foreRight'];
/** Thigh, shank, cannon, pastern and hoof, or upper arm, forearm, cannon, pastern and hoof. */
export const LEG_BONES = 5, BONE_COUNT = BONES.length + LEGS.length * LEG_BONES;
/** A vertex names its two bones as first + CODE second. */
export const CODE = 64;
/** A third bone, its share (0 to 1) and the shade (0 to 1) in one number of at least 4096. The shader takes them apart again (thirdOf and shadeOf). */
export const packShade = (shade, bone, share) => Math.max(1, Math.round(shade * 255)) * 4096 + Math.round(share * 63) * CODE + bone;
/** Tile numbers of an animal's outside: feathers and scales, bare skin and horn, and the longest hair. SHELLS is how many layers fur is drawn in. */
export const SCALES = -26.48, BARE = -26.4, FURRED = -26, SHELLS = 12;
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
const WALK = [0, 0.5, 0.25, 0.75], TROT = [0, 0.5, 0.5, 1], TRANSVERSE = [0, 0.12, 0.44, 0.58], ROTARY = [0, 0.1, 0.58, 0.47], PRONK = [0, 0, 0, 0];
/** The gait at a speed: how much it is a trot and a gallop, when each foot falls and how long it stays down. pronk, 0 to 1, springs off all four feet at once. */
export function gaitAt(speed, shoulderM, { rotary = false, pronk = 0 } = {}) {
  const f = froude(speed, shoulderM), trot = ramp(0.4, 0.62, f), gallop = ramp(2, 3.2, f) * (1 - pronk), stride = strideLength(speed, shoulderM) * (1 - 0.25 * pronk);
  // The share of the stride a foot is down falls with speed. A leg can only sweep so far under the body.
  const down = mix(Math.min(clamp(0.52 * Math.max(f, 0.01) ** -0.14, 0.2, 0.72), (0.98 * HIP * shoulderM) / stride), 0.24, pronk), run = rotary ? ROTARY : TRANSVERSE;
  return { froude: f, trot, gallop, pronk, stride, down, falls: WALK.map((w, i) => mix(mix(mix(w, TROT[i], trot), run[i], gallop), PRONK[i], pronk)), name: pronk > 0.5 ? 'pronk' : gallop > 0.5 ? 'gallop' : trot > 0.5 ? 'trot' : 'walk' };
}

/**
 * The joints of a body at rest, from its plan (see beasts.js). A hind leg runs hip, stifle, hock,
 * fetlock, coronet, toe; a fore leg shoulder, elbow, knee, fetlock, coronet, toe. The lengths of
 * its bones keep the measured ratios in plan.bones: [forearm / upper arm, fore cannon / upper arm,
 * shank / thigh, hind cannon / thigh].
 */
export function skeleton(plan) {
  const h = plan.length / 2, g = plan.girth, hunter = !!plan.hunter, side = g * 0.5, [rh, mh, tf, mf] = plan.bones;
  // Standing angles of each bone, down its length, from straight ahead.
  const lean = hunter ? { fore: [-128, -84, -82], hind: [-68, -128, -84] } : { fore: [-131, -89, -90], hind: [-66, -127, -88] };
  const pastern = plan.pastern, slant = (hunter ? -24 : -55) * DEG, sole = plan.sole, fetlock = sole - pastern * Math.sin(slant);
  const chain = (top, ratios, degrees) => {
    const w = degrees.map((d) => d * DEG), one = (top[1] - fetlock) / -ratios.reduce((sum, r, i) => sum + r * Math.sin(w[i]), 0), at = [top];
    ratios.forEach((r, i) => { const p = at[i]; at.push([p[0] + one * r * Math.cos(w[i]), p[1] + one * r * Math.sin(w[i])]); });
    const f = at[3], c = [f[0] + pastern * Math.cos(slant), sole];
    at.push(c, [c[0] + plan.foot, 0]);
    return { at, long: ratios.map((r) => r * one), rest: [...w, slant, Math.atan2(-sole, plan.foot)] };
  };
  const hind = chain([-h * 0.66, plan.hip], [1, tf, mf], lean.hind), fore = chain([h * 0.8, plan.point], [1, rh, mh], lean.fore);
  const legs = [[hind, -side * 0.95], [hind, side * 0.95], [fore, -side * 0.94], [fore, side * 0.94]].map(([c, z]) => ({ ...c, z, fore: c === fore, home: c.at[4][0] }));
  // Neck of three spans: rising out of the chest, then easing over toward the poll.
  const L = plan.neck, rise = plan.rise, neckAt = [h * 0.8, plan.point + 0.13 + (plan.hump ?? 0) * 0.2], bends = [rise * 0.8, rise * 1.02, rise * 1.16], spine = [neckAt];
  for (const [i, share] of [0.38, 0.33, 0.29].entries()) spine.push([spine[i][0] + L * share * Math.cos(bends[i]), spine[i][1] + L * share * Math.sin(bends[i])]);
  const poll = spine[3], nod = plan.nod, nose = [poll[0] + plan.muzzle * Math.cos(nod), poll[1] + plan.muzzle * Math.sin(nod)];
  const along = (f, up) => [poll[0] + (nose[0] - poll[0]) * f - Math.sin(nod) * up, poll[1] + (nose[1] - poll[1]) * f + Math.cos(nod) * up];
  const dock = [-h * 0.98, plan.croup - g * 0.28], drop = hunter ? 0.5 : 0.14;
  return {
    plan, legs, neckAt, spine, bends, poll, nose, dock, nod, rise, along,
    tail: [[dock[0] - drop * plan.tail * 0.6, dock[1] - plan.tail * 0.36], [dock[0] - drop * plan.tail, dock[1] - plan.tail * 0.72], [dock[0] - drop * plan.tail * 1.3, dock[1] - plan.tail]],
    hinge: { pelvis: [-h * 0.4, plan.back - 0.06], ribs: [-h * 0.02, plan.back - 0.05], chest: [h * 0.34, plan.back - 0.06] },
    blade: [h * 0.52, 0.93], eye: along(plan.eye[0], plan.skull * plan.eye[1]), belly: plan.back - g * 1.92,
  };
}

const ease = (t) => t * t * (3 - 2 * t);
/** How high a foot swings, in shoulder heights, t of the way through its swing. */
const lift = (gait, t) => mix(mix(mix(0.055, 0.11, gait.trot), 0.2, gait.gallop), 0.34, gait.pronk ?? 0) * Math.sin(Math.PI * t ** 0.85);

/** Feet of an animal at (x, z) in metres, laid out for a moment of its stride without any history. */
export function plantAll(s, a, gait, ground) {
  const c = Math.cos(a.turn), n = Math.sin(a.turn), going = ramp(0.05, 0.3, a.speed), reach = gait.down * gait.stride * going;
  a.feet = s.legs.map((leg, i) => {
    const at = frac(a.walk - gait.falls[i]), stance = at < gait.down, t = stance ? at / gait.down : (at - gait.down) / (1 - gait.down);
    const along = leg.home * a.size + (stance ? 0.5 - t : ease(t) - 0.5) * reach, x = a.x + c * along - n * leg.z * a.size, z = a.z + n * along + c * leg.z * a.size;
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
    const spot = (along) => { const l = leg.home * a.size + along, x = a.x + c * l - n * leg.z * a.size, z = a.z + n * l + c * leg.z * a.size; return [x, z]; };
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
 * flag, gape, dead, sit, young}. down is how far the head is lowered to graze, look and up turn the head, all 0 when standing
 * at ease. bank leans the whole body into a turn, flag lifts the tail, gape opens the jaw, dead lays it on its side, young
 * gives it the large head of a calf.
 * Writes BONE_COUNT matrices of 12 numbers into out from offset o. They take rest space to the world.
 */
export function pose(s, a, gait, out, o = 0) {
  const { legs, plan } = s, hunter = !!plan.hunter, size = a.size, c = Math.cos(a.turn), n = Math.sin(a.turn), going = ramp(0.05, 0.4, a.speed);
  const dead = a.dead ?? 0, rest = Math.max(a.lie ?? 0, dead), crouch = a.crouch ?? 0, w = TAU * a.walk, pronk = (gait.pronk ?? 0) * going, run = gait.gallop * going, trot = gait.trot * (1 - gait.gallop) * (1 - (gait.pronk ?? 0)) * going;
  // A cow goes down on its knees first and gets up hindquarters first. Dogs and cats do the reverse, and can sit half way.
  const first = ramp(0, 0.62, rest), last = ramp(0.38, 1, rest), low = hunter ? [Math.max(first, 0.66 * (a.sit ?? 0)), last] : [last, first];
  const down = (a.down ?? 0) * (1 - rest);
  const local = a.feet.map((f) => { const x = (f.x - a.x) / size, z = (f.z - a.z) / size; return [x * c + z * n, (f.y - a.y) / size, z * c - x * n]; });
  // The body rides over the mean height of its feet and tips with the slope.
  const ground = a.feet.map((f) => (f.base - a.y) / size);
  const rear = (ground[0] + ground[1]) / 2, front = (ground[2] + ground[3]) / 2, span = legs[2].home - legs[0].home;
  const slope = clamp((front - rear) / span, -0.7, 0.7), tip = Math.atan(slope) * 0.85;
  // Walking, the body vaults over each stiff leg; trotting, it sinks onto the leg and springs off it (Cavagna and others 1977).
  const air = clamp((frac(a.walk) - gait.down) / (1 - gait.down), 0, 1);
  const bob = 0.012 * (1 - gait.trot) * going * Math.cos(2 * w - 0.6) - 0.026 * trot * Math.cos(2 * (w - TAU * gait.down * 0.5)) + 0.04 * run * Math.sin(w - 2.4) + pronk * (1.5 * air * (1 - air) - 0.05 * Math.sin(Math.PI * clamp(frac(a.walk) / gait.down, 0, 1)));
  const sink = s.belly - 0.015, height = Math.min(rear, front) * 0.35 + (rear + front) * 0.325 - Math.abs(slope) * 0.05 - 0.03 * run + bob - crouch * (hunter ? 0.24 : 0.12) - (low[0] + low[1]) * 0.5 * sink * (1 - dead) - dead * (plan.back - plan.girth * 0.7);
  const breath = Math.sin(a.breath ?? 0) * (1 - dead);
  // The back folds and stretches at a gallop, most in a hunter, and swings from side to side at a walk.
  const flex = (hunter ? 0.36 : 0.15) * run * Math.cos(w + 0.35), sway = 0.045 * going * (1 - run) * Math.sin(w), bend = clamp(a.lean ?? 0, -0.6, 0.6);
  const pitch = (tip + 0.07 * run * Math.sin(w - 0.4) - 0.03 * down + ((low[0] - low[1]) * sink) / (s.hinge.chest[0] - legs[0].at[0][0])) * (1 - dead);
  const M = new Array(BONE_COUNT), P = new Array(BONE_COUNT), R = new Array(BONE_COUNT);
  const set = (i, m, from, at) => { M[i] = m; R[i] = from; P[i] = at; };
  const carry = (i, p) => { const r = R[i], q = apply(M[i], p[0] - r[0], p[1] - r[1], (p[2] ?? 0) - r[2]); return [q[0] + P[i][0], q[1] + P[i][1], q[2] + P[i][2]]; };
  const hang = (i, parent, joint, z, y, x = 0) => { const at = [joint[0], joint[1], joint[2] ?? 0], m = turnZY(z, y); set(i, times(M[parent], x ? times(m, turnX(x)) : m), at, carry(parent, at)); };
  const roll = clamp(a.bank ?? 0, -0.5, 0.5) * (1 - rest) + dead * 1.5;
  set(B.loin, times(turnZY(pitch, 0), turnX(roll)), [0, plan.back - 0.05, 0], [0, plan.back - 0.05 + height, 0]);
  const dip = grazing(s).dip * down + 0.05 * (a.kneel ?? 0);
  hang(B.pelvis, B.loin, s.hinge.pelvis, flex * 0.9 - (hunter ? 0.1 * low[0] : 0), -bend * 0.4 + sway, 0.05 * going * (1 - run) * Math.sin(w + 0.4));
  hang(B.ribs, B.loin, s.hinge.ribs, -flex * 0.5 - dip * 0.35, bend * 0.25 - sway * 0.6);
  hang(B.chest, B.ribs, s.hinge.chest, -flex * 0.4 - dip * 0.65 - 0.04 * down, bend * 0.25 - sway * 0.5, -0.03 * going * (1 - run) * Math.sin(w + 0.4));
  // Neck and head. The head keeps itself level against the pitching of the body, as a runner's does.
  const graze = grazing(s).angle * down, nodding = 0.06 * going * (1 - run) * (1 - gait.trot * 0.7) * Math.sin(2 * w + 0.8) - 0.12 * run * Math.sin(w - 0.4);
  const stretch = (hunter ? -0.42 : -0.3) * run - (hunter ? 0.5 : 0.2) * crouch - 0.9 * dead, raise = ((a.up ?? 0) * 0.24 * (1 - down) - pitch * 0.7 * (1 - down)) * (1 - dead), look = (a.look ?? 0) * (1 - 0.6 * down) * (1 - dead);
  const neck = graze + stretch + raise + nodding;
  [B.neck, B.crest, B.throat].forEach((b, i) => hang(b, i ? b - 1 : B.chest, s.spine[i], neck * NECK[i] + (i === 0 ? -0.1 * (a.nuzzle ?? 0) : 0), look * [0.22, 0.24, 0.24][i] + bend * [0.2, 0.15, 0.1][i]));
  const nose = -1.2 - (s.nod + graze);
  hang(B.head, B.throat, s.poll, nose * down - (stretch + raise * 1.3 + nodding) * 0.8 + 0.12 * (a.toss ?? 0) - (hunter ? 0.75 * pitch * low[0] * (1 - low[1]) : 0), look * 0.3, 0.25 * (a.tilt ?? 0));
  const chew = a.chew ?? 0, gape = Math.max(a.gape ?? 0, 0.3 * (a.pant ?? 0));
  hang(B.jaw, B.head, s.along(0.14, -plan.skull * 0.35), -0.13 * (0.5 - 0.5 * Math.cos(chew * TAU)) - 0.75 * gape - 0.12 * dead, 0.07 * Math.sin(chew * TAU));
  for (const z of [-1, 1]) hang(z < 0 ? B.earLeft : B.earRight, B.head, [...s.along(plan.ear[0], plan.skull * plan.ear[1]), z * plan.skull * 0.6], (a.ears ?? 0) * 0.55 + run * 0.5, z * (-(a.ears ?? 0) * 0.5 + 0.4 * (a.flick?.[z < 0 ? 0 : 1] ?? 0)));
  const wag = (a.wag ?? 0) * (1 - dead), stream = (hunter ? 1 : 0.55) * run, flag = (a.flag ?? 0) * (hunter ? 0.5 : 1);
  hang(B.dock, B.pelvis, s.dock, -stream * 0.55 - flag * 1.5 - crouch * 0.1 + low[0] * 0.25 - (hunter ? 1.3 * low[0] * (1 - low[1]) * (1 - dead) : 0), wag * 0.25 - bend * 0.5 * run);
  hang(B.tail, B.dock, s.tail[0], -stream * 0.35 - flag * 0.7 + 0.1 * Math.sin(w) * going, wag * 0.35 - bend * 0.7 * run);
  hang(B.tuft, B.tail, s.tail[1], -stream * 0.2 - flag * 0.3 + 0.12 * Math.sin(w - 0.9) * going, wag * 0.45 - bend * 0.6 * run);
  // Weight on a foot rises and falls while it is down, and peaks higher the shorter it is down (Alexander 1980).
  const weight = (Math.PI / 4) * Math.min(2.6, 0.75 / gait.down);
  for (let i = 0; i < 4; i++) {
    const leg = legs[i], at = BONES.length + i * LEG_BONES, J = leg.at, foot = a.feet[i], f = local[i], body = leg.fore ? B.chest : B.pelvis, fold = low[leg.fore ? 1 : 0];
    let top;
    const ahead = clamp(f[0] - leg.home, -0.7, 0.7) * (1 - fold);
    if (leg.fore) {
      // There is no collar bone. The shoulder blade turns on the ribs and slides, which adds to the reach of the leg.
      const b = i === 2 ? B.bladeLeft : B.bladeRight, pivot = [s.blade[0], s.blade[1], leg.z * 0.8];
      hang(b, B.chest, pivot, clamp(ahead * 0.62, -0.34, 0.34) - 0.25 * fold * (1 - dead), 0);
      P[b] = carry(B.chest, [pivot[0] - ahead * 0.05, pivot[1] + (crouch * 0.05 + down * 0.02) * (foot.down ? 1 : 0.3), pivot[2]]);
      top = carry(b, [J[0][0], J[0][1], leg.z]);
    } else top = carry(B.pelvis, [J[0][0], J[0][1], leg.z]);
    // The foot. Under load the fetlock sinks toward the ground; at the end the heel lifts and the hoof rolls over its toe, then trails.
    const flat = Math.atan(slope), going2 = foot.down && a.speed > 0.05 ? 1 : 0, load = foot.down ? mix(0.42, weight * Math.sin(Math.PI * clamp(foot.held, 0, 1)), going * going2) : 0;
    const quick = Math.max(gait.trot, pronk), curl = mix(0.95, 1.75, quick) * (leg.fore ? 1 : 0.8);
    let heel = foot.down ? ramp(hunter ? 0.55 : 0.68, 1, foot.held) * going * (hunter ? 0.95 : 0.8) : foot.share > 0 ? mix((hunter ? 0.95 : 0.8) * going, 0, ramp(0, 0.8, foot.share)) + curl * Math.sin(Math.PI * Math.min(1, foot.share * 1.06) ** 0.75) * Math.min(1, going + 0.4) : 0;
    const sag = (load - 0.42) * (hunter ? 11 : 17) * DEG, toe = [f[0] + plan.foot, f[1], f[2]];
    const ankle = () => {
      const r = flat - heel, cx = toe[0] - plan.foot * Math.cos(r) - plan.sole * Math.sin(r), cy = toe[1] - plan.foot * Math.sin(r) + plan.sole * Math.cos(r), p = leg.rest[3] + sag * (heel > 0 ? 1 - Math.min(1, heel) : 1) - heel * 1.02 + flat * 0.5;
      return { r, p, x: cx - plan.pastern * Math.cos(p), y: cy - plan.pastern * Math.sin(p) };
    };
    const tie = leg.fore ? (foot.share > 0 ? Math.min(1, Math.sin(Math.PI * foot.share ** 0.7) * 1.5) * 1.55 : 0) : 1;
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
      const flat1 = [...set1], long = leg.long, reach = Math.max(0, top[1] - Math.min(f[1], ground[0], ground[2]) - 0.035) / 0.9 + long[1] * Math.sin(set1[1] * DEG);
      flat1[0] = (leg.fore ? -180 + Math.asin(clamp(reach / long[0], 0.15, 0.97)) / DEG : -Math.asin(clamp(reach / long[0], 0.15, 0.97)) / DEG);
      for (let k = 0; k < 5; k++) angles[k] = mix(angles[k], mix(flat1[k], limp[k] + (i % 2 ? 9 : -6), dead) * DEG + pitch * 0.5, share);
      const u = apply(M[body], 0, 1, -away * mix(leg.fore ? 0.35 : 0.6, 0.1, dead)), l = Math.hypot(u[1], u[2]) || 1;
      up = [0, mix(up[1], u[1] / l, share), mix(up[2], u[2] / l, share)]; const m = Math.hypot(up[1], up[2]) || 1; up[1] /= m; up[2] /= m;
    }
    const across = [0, -up[2], up[1]], long = [...leg.long, plan.pastern];
    let x = 0, y = 0;
    for (let k = 0; k < LEG_BONES; k++) {
      const turn = angles[k] - leg.rest[k];
      set(at + k, legFrame(Math.cos(turn), Math.sin(turn), up, across), [J[k][0], J[k][1], leg.z], [top[0] + x, top[1] + up[1] * y, top[2] + up[2] * y]);
      if (k < 4) { x += long[k] * Math.cos(angles[k]); y += long[k] * Math.sin(angles[k]); }
    }
  }
  // Breathing swells the ribs from side to side.
  for (const [b, by] of [[B.ribs, 0.028], [B.loin, 0.014]]) { const k = 1 + by * breath; M[b] = M[b].map((v, e) => (e % 3 === 2 ? v * k : v)); }
  if (a.young) for (const b of [B.head, B.jaw, B.earLeft, B.earRight]) M[b] = M[b].map((v) => v * (1 + 0.3 * a.young));
  for (let i = 0; i < BONE_COUNT; i++) {
    const m = M[i], r = R[i], p = P[i], q = apply(m, r[0], r[1], r[2]), sx = p[0] - q[0], sy = p[1] - q[1], sz = p[2] - q[2], k = o + i * 12;
    for (let e = 0; e < 3; e++) { out[k + e] = size * (c * m[e] - n * m[6 + e]); out[k + 4 + e] = size * m[3 + e]; out[k + 8 + e] = size * (n * m[e] + c * m[6 + e]); }
    out[k + 3] = a.x + size * (c * sx - n * sz); out[k + 7] = a.y + size * sy; out[k + 11] = a.z + size * (n * sx + c * sz);
  }
}
/** A turn in the plane of a leg, which contains the way the body faces and the line from hip to foot. */
const legFrame = (co, si, up, across) => [co, -si, 0, up[1] * si, up[1] * co, across[1], up[2] * si, up[2] * co, across[2]];

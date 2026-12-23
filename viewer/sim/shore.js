// How a swell comes ashore: where each crest is at any moment, how it bends round the coast,
// how high it stands over shallow ground, and when it breaks.
//
// A wave slows down as the water gets shallow, so its crest turns toward the shore and the
// waves behind it close up. The phase of the swell therefore obeys |grad phase| = k, where the
// wave number k comes from w^2 = g k tanh(k d). It is solved once for a patch by fast sweeping
// (Zhao 2005), for the swell and for a second, shorter train.
//
// Height follows Green's law, H ~ d^(-1/4), until it reaches 0.78 of the depth and the wave
// breaks (McCowan 1894). Past that it runs in as a bore about half as high as the water is deep.
// The shaders in ground-shaders.js work out the same shape (shoreWave).

const G = 9.81, TAU = 2 * Math.PI;

/** Wave number in still water of the given depth, for a wave that is `length` long in deep water. */
export function waveNumber(length, depth) {
  const deep = TAU / length, d = Math.max(depth, 0.05) * deep;
  // Eckart's estimate, then two Newton steps.
  let x = d / Math.sqrt(Math.tanh(d));
  for (let i = 0; i < 2; i++) { const t = Math.tanh(x); x -= (x * t - d) / (t + x * (1 - t * t)); }
  return (x / d) * deep;
}

/** The second train is this much shorter than the first, and turned by this angle. */
export const SECOND = { length: 0.58, turn: 0.38, height: 0.5 };

/** Which way the swell travels: with the wind, but never off the land. seaward points from the land to the open sea. */
export function swellWay(wind, seaward) {
  const open = Math.hypot(...seaward);
  if (open < 0.05) return wind;
  const inward = [-seaward[0] / open, -seaward[1] / open], along = wind[0] * inward[0] + wind[1] * inward[1];
  // The swell comes from within about 45 degrees of straight ashore.
  const side = wind[0] * -inward[1] + wind[1] * inward[0], angle = Math.max(-0.7, Math.min(0.7, Math.atan2(side, Math.max(along, 0.2)) * 0.6));
  const c = Math.cos(angle), s = Math.sin(angle);
  return [inward[0] * c - inward[1] * s, inward[0] * s + inward[1] * c];
}

/**
 * Maps of the swell over a patch of n by n cells, `cell` metres apart. Row 0 is the south edge, so z falls as j grows.
 * depth(c) is the still depth in metres, above zero where the sea is. Returns null where there is no sea.
 *   phase: four floats a cell. Phase of the first and second train in radians, the share of the swell that
 *          gets there (0 in the lee of land), and metres from the shore (above zero at sea, below on land).
 *   slope: four floats a cell. The gradient of both phases, in radians per metre along x and z.
 */
export function shoreMap(n, cell, depth, { dir, length }) {
  const cells = n * n, sea = new Uint8Array(cells), d = new Float32Array(cells);
  let any = 0;
  for (let c = 0; c < cells; c++) { d[c] = depth(c); if (d[c] > 0) { sea[c] = 1; any++; } }
  if (!any) return null;
  const phase = new Float32Array(cells * 4), slope = new Float32Array(cells * 4), away = coastDistance(n, cell, sea);
  for (let train = 0; train < 2; train++) {
    const turn = train * SECOND.turn, c = Math.cos(turn), s = Math.sin(turn), way = [dir[0] * c - dir[1] * s, dir[0] * s + dir[1] * c];
    const long = length * (train ? SECOND.length : 1), table = new Float32Array(512), most = long * 0.6;
    for (let i = 0; i < 512; i++) table[i] = waveNumber(long, 0.35 + (i / 511) * most);
    const k = new Float32Array(cells);
    for (let q = 0; q < cells; q++) k[q] = table[Math.max(0, Math.min(511, Math.round(((d[q] - 0.35) / most) * 511)))];
    const field = travel(n, cell, k, way);
    for (let q = 0; q < cells; q++) phase[q * 4 + train] = field[q];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = j * n + i, w = i ? q - 1 : q, e = i < n - 1 ? q + 1 : q, b = j ? q - n : q, a = j < n - 1 ? q + n : q;
      let gx = (field[e] - field[w]) / ((e - w) * cell), gz = -(field[a] - field[b]) / (((a - b) / n) * cell);
      // Where two fronts meet behind an island the gradient means nothing. Its size is known, so it is held to that.
      const size = Math.hypot(gx, gz), fix = size > 1e-6 ? Math.min(1.15 * k[q], Math.max(0.6 * k[q], size)) / size : 1;
      slope[q * 4 + train * 2] = gx * fix; slope[q * 4 + train * 2 + 1] = gz * fix;
    }
  }
  const lee = shelter(n, sea, dir);
  for (let q = 0; q < cells; q++) { phase[q * 4 + 2] = lee[q]; phase[q * 4 + 3] = away.distance[q]; }
  // Dry ground takes the phase of the nearest water, so a wave runs up the beach all at once.
  for (let q = 0; q < cells; q++) if (!sea[q]) { const from = away.nearest[q]; for (let e = 0; e < 3; e++) phase[q * 4 + e] = phase[from * 4 + e]; for (let e = 0; e < 4; e++) slope[q * 4 + e] = slope[from * 4 + e]; }
  return { n, cell, length, dir, phase, slope };
}

function travel(n, cell, k, way) {
  // Waves come in over the edges they face, already in step.
  const f = new Float32Array(n * n).fill(1e9), deep = k.reduce((least, v) => Math.min(least, v), Infinity);
  const edge = (i, j) => { f[j * n + i] = deep * (way[0] * i - way[1] * j) * cell; };
  for (let i = 0; i < n; i++) {
    if (way[1] < 0) edge(i, 0);
    if (way[1] > 0) edge(i, n - 1);
    if (way[0] > 0) edge(0, i);
    if (way[0] < 0) edge(n - 1, i);
  }
  for (let round = 0; round < 8; round++) {
    const right = (round & 1) === (way[0] < 0 ? 1 : 0), up = ((round >> 1) & 1) === (way[1] > 0 ? 1 : 0);
    for (let b = 0; b < n; b++) {
      const j = up ? b : n - 1 - b;
      for (let a = 0; a < n; a++) {
        const i = right ? a : n - 1 - a, q = j * n + i;
        const x = Math.min(i ? f[q - 1] : 1e9, i < n - 1 ? f[q + 1] : 1e9), y = Math.min(j ? f[q - n] : 1e9, j < n - 1 ? f[q + n] : 1e9), step = k[q] * cell;
        const gap = Math.abs(x - y), t = gap >= step ? Math.min(x, y) + step : (x + y + Math.sqrt(2 * step * step - gap * gap)) / 2;
        if (t < f[q]) f[q] = t;
      }
    }
  }
  return f;
}

// The share of the swell that reaches each cell. It arrives from a fan of directions round the main one.
function shelter(n, sea, dir) {
  const sum = new Float32Array(n * n), one = new Float32Array(n * n);
  let whole = 0;
  for (let f = -4; f <= 4; f++) {
    const turn = f * 0.19, part = Math.cos(turn) ** 6, c = Math.cos(turn), s = Math.sin(turn);
    const x = dir[0] * c - dir[1] * s, y = -(dir[0] * s + dir[1] * c), flat = Math.abs(x) >= Math.abs(y);
    const major = flat ? x : y, lean = (flat ? y : x) / Math.abs(major), stride = flat ? 1 : n, cross = flat ? n : 1;
    for (let a = 0; a < n; a++) {
      const m = major > 0 ? a : n - 1 - a;
      for (let b = 0; b < n; b++) {
        const q = m * stride + b * cross;
        let v = 1;
        if (a) {
          const from = Math.max(0, Math.min(n - 1, b - lean)), low = Math.floor(from), high = Math.min(n - 1, low + 1), t = from - low, back = (major > 0 ? m - 1 : m + 1) * stride;
          v = one[back + low * cross] * (1 - t) + one[back + high * cross] * t;
        }
        // Bent waves fill in behind a headland bit by bit.
        one[q] = sea[q] ? Math.min(1, v + 0.0015) : 0;
        sum[q] += one[q] * part;
      }
    }
    whole += part;
  }
  for (let q = 0; q < n * n; q++) sum[q] /= whole;
  return sum;
}

// Metres to the shoreline by two chamfer passes, above zero at sea, and for land cells the nearest sea cell.
function coastDistance(n, cell, sea) {
  const make = (inside) => {
    const f = new Float32Array(n * n), from = new Int32Array(n * n);
    for (let q = 0; q < n * n; q++) { f[q] = inside(q) ? 0 : 1e6; from[q] = q; }
    const look = (q, i, j, steps) => { for (const [di, dj, w] of steps) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= n || b >= n) continue; const o = b * n + a; if (f[o] + w < f[q]) { f[q] = f[o] + w; from[q] = from[o]; } } };
    const before = [[-1, 0, 1], [0, -1, 1], [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2]], after = before.map(([a, b, w]) => [-a, -b, w]);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) look(j * n + i, i, j, before);
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) look(j * n + i, i, j, after);
    return { f, from };
  };
  const toSea = make((q) => sea[q] === 1), toLand = make((q) => sea[q] === 0), distance = new Float32Array(n * n);
  for (let q = 0; q < n * n; q++) distance[q] = (sea[q] ? toLand.f[q] - 0.5 : 0.5 - toSea.f[q]) * cell;
  return { distance, nearest: toSea.from };
}

/** Points from the land toward the open sea: from the middle of the dry cells to the middle of the sea cells, in patch widths. */
export function seawardOf(n, isSea) {
  let sx = 0, sz = 0, s = 0, lx = 0, lz = 0, l = 0;
  for (let j = 0; j < n; j += 4) for (let i = 0; i < n; i += 4) { const x = i / n - 0.5, z = 0.5 - j / n; if (isSea(j * n + i)) { sx += x; sz += z; s++; } else { lx += x; lz += z; l++; } }
  return s && l ? [sx / s - lx / l, sz / s - lz / l] : [0, 0];
}

/** When a lip leaves the crest, how much more it takes to land, when it is gone, and its shape in wave heights. */
export const LIP = { from: 0.9, fall: 0.26, done: 1.24, gone: 1.5, root: 0.25, wide: 0.3, far: 1.45, down: 1.3 };

const ease = (low, high, v) => { const t = Math.max(0, Math.min(1, (v - low) / (high - low))); return t * t * (3 - 2 * t); };

/**
 * One wave of height `offshore` in water `depth` deep, at `turn` radians from its crest (above zero ahead of it).
 * length is its length in deep water. Returns the lift over still water, its rate per radian, how far the water is
 * thrown forward, how broken the wave is (0 to 1) and its height.
 */
export function waveShape(turn, offshore, depth, length) {
  const d = Math.max(depth, 0.05), grown = offshore * Math.max(0.92, Math.sqrt(Math.sqrt((length * 0.055) / d))), limit = 0.78 * d, over = grown / limit;
  const broken = ease(0.85, 1.25, over), height = Math.min(grown, limit * (1 - 0.35 * ease(1, 2.4, over)));
  const shallow = 1 - ease(0.03, 0.3, d / length), sharp = 1 + 4.5 * shallow, lean = 0.62 * ease(0.45, 1.05, over);
  const front = Math.PI * (1 - lean), back = TAU - front;
  // Ahead of the crest the slope is squeezed, behind it is drawn out.
  const at = turn - TAU * Math.floor((turn + back) / TAU), w = at > 0 ? (at * Math.PI) / front : (at * Math.PI) / back, rate = Math.PI / (at > 0 ? front : back);
  const half = Math.max(0.5 + 0.5 * Math.cos(w), 1e-5), crest = half ** sharp;
  const mean = 1 / Math.sqrt(Math.PI * sharp + 0.86);
  const curl = ease(0.72, 1.0, over) * (1 - ease(1.2, 1.7, over));
  return { lift: height * (crest - mean), rate: height * -0.5 * Math.sin(w) * sharp * half ** (sharp - 1) * rate, throw: height * curl * 0.8 * crest ** 3, broken, height, at, over };
}

/**
 * The lip a steep wave throws ahead of itself. Water at the crest leaves the wave at a little more than the wave's own
 * speed and falls freely, so the sheet hangs along a parabola (Longuet-Higgins 1982) until it lands in the trough.
 * ahead is the distance in metres before the crest, over the wave's height as a share of the highest that depth can carry.
 * Returns how far that point is carried forward and lifted, both rates per metre, and its place on the lip: 0 at the root, 1 at the tip.
 */
export function lipShape(ahead, over, height) {
  const out = Math.max(0, Math.min(1, (over - LIP.from) / LIP.fall)), life = 1 - ease(LIP.done, LIP.gone, over), wide = LIP.wide * height;
  if (out <= 0 || life <= 0) return { reach: 0, lift: 0, reachRate: 0, liftRate: 0, part: 0, out };
  const m = (ahead - LIP.root * height) / wide, part = Math.exp(-m * m) * life, rate = (-2 * m / wide) * part;
  const far = LIP.far * height * out, up = 0.25 * far, down = LIP.down * height * out * out;
  return { reach: far * part, lift: up * part - down * part * part, reachRate: far * rate, liftRate: (up - 2 * down * part) * rate, part, out };
}


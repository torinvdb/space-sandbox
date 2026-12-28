// A living forest on a patch of ground: every tree seeds, grows, is shaded by its
// neighbours, ages, burns and dies. It is a gap model, the kind foresters use, after
// Botkin, Janak and Wallis, "Some Ecological Consequences of a Computer Model of
// Forest Growth" (1972): light falls through the leaves above by Beer's law, each kind
// of tree grows by its own answer to that light, 1 in 100 reaches the greatest age of
// its kind, and one that hardly grows is likely to die within a few years.
//
// No drawing here: tests and the command line run it too.

/** Indexes match PLANT_KINDS in src/core/plants.ts. */
export const DEAD = 6, LOG = 48, STUMP = 49, SAPLING = 51;
export const TREES = [
  // height m, years to grow most of it, greatest age, leaf area m2, shade tolerant, coldest month C, mean C low and high, wetness wanted, share that survives a ground fire when grown
  { name: 'broadleaf', tall: 18, slow: 55, age: 350, leaf: 170, tolerant: true, frost: -14, low: 3, high: 26, wet: [1.35, 2.0], bark: 0.45, tinder: 0.7 },
  { name: 'conifer', tall: 22, slow: 45, age: 300, leaf: 120, tolerant: true, frost: -60, low: -9, high: 16, wet: [0.7, 1.25], bark: 0.2, tinder: 1.35 },
  { name: 'tropical', tall: 26, slow: 40, age: 300, leaf: 200, tolerant: true, frost: 16, low: 19, high: 34, wet: [1.9, 2.8], bark: 0.05, tinder: 0.6 },
  { name: 'palm', tall: 14, slow: 30, age: 100, leaf: 35, tolerant: false, frost: 12, low: 17, high: 36, wet: [1.5, 2.6], bark: 0.7, tinder: 0.8 },
  { name: 'flat-top', tall: 9, slow: 35, age: 130, leaf: 90, tolerant: false, frost: 8, low: 16, high: 36, wet: [0.65, 1.1], bark: 0.92, tinder: 0.7 },
  { name: 'birch', tall: 16, slow: 22, age: 110, leaf: 75, tolerant: false, frost: -50, low: -8, high: 16, wet: [0.85, 1.5], bark: 0.15, tinder: 0.9 },
];
/**
 * Share of a fallen trunk's wood lost in a year. Rot doubles in speed for every 10 C and slows
 * where wood is dry or waterlogged. Logs in cool temperate forest lose about 3% a year, in the
 * wet tropics ten times that in small wood (Harmon and others 1986, Mackensen and others 2003).
 */
export const rotRate = (celsius, damp) => (celsius < -8 ? 0.002 : 0.031 * 2 ** ((Math.min(celsius, 32) - 10) / 10)) * (0.35 + 0.65 * ramp(0.1, 0.5, damp)) * (1 - 0.5 * ramp(0.85, 1, damp));
/** How far gone a log looks, from the share of its wood left: 0 sound, 1 mossy, 2 a red mound. */
export const rotStage = (left) => (left > 0.74 ? 0 : left > 0.34 ? 1 : 2);
const GONE = 0.09, LOG_M = 8, SAPLING_M = 2.4;
const LIGHT_CELL = 8, TIERS = 8, TIER_M = 3.5, FIRE_CELL = 16, PER_CELL = 4;

const ramp = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A repeatable stream of random numbers (mulberry32, public domain). */
export function stream(seed) {
  let s = seed | 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A whole number from a recipe's seed text, by the FNV-1a hash (public domain). */
export function seedOf(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193);
  return h >>> 0;
}
/** Rain against the dry limit for the heat, after Koppen: under 0.5 is desert, 1 is the edge of open woodland. */
export const wetness = (rainMm, celsius) => rainMm / (20 * Math.max(0, celsius) + 140);

/** How well a kind of tree does in a climate, 0 to 1. */
export function suits(kind, celsius, swing, wet) {
  const t = TREES[kind];
  return ramp(t.frost - 3, t.frost + 3, celsius - swing) * ramp(9, 12, celsius + swing) * ramp(t.low - 3, t.low + 2, celsius) * (1 - ramp(t.high - 2, t.high + 3, celsius)) * ramp(t.wet[0], t.wet[1], wet);
}

/** Growth in shade against growth in the open, from the share of light that gets through (Botkin 1972). */
export const lightAnswer = (light, tolerant) => Math.max(0, tolerant ? 1 - Math.exp(-4.64 * (light - 0.05)) : 2.24 * (1 - Math.exp(-1.136 * (light - 0.08))));

/**
 * land: { n, cellM, sizeM, height, cover, moist (0-255), temp (C), wet (0 or 1) } on the patch grid,
 * plants: { place, look, count } as baked. climate: { rainMm, swingC, seabed }.
 */
export function makeForest(land, climate, plants, seed) {
  const { n, cellM, sizeM } = land;
  const rnd = stream(seed ^ 0x5eed);
  const side = Math.max(1, Math.floor(sizeM / LIGHT_CELL)), fside = Math.max(1, Math.floor(sizeM / FIRE_CELL));
  const under = (x, z) => Math.min(n - 1, Math.max(0, Math.floor((0.5 - z / sizeM) * n))) * n + Math.min(n - 1, Math.max(0, Math.floor((x / sizeM + 0.5) * n)));
  const lit = (x, z) => Math.min(side - 1, Math.max(0, Math.floor((0.5 - z / sizeM) * side))) * side + Math.min(side - 1, Math.max(0, Math.floor((x / sizeM + 0.5) * side)));

  let room = 1 << 15, count = 0;
  const T = { x: new Float32Array(room), y: new Float32Array(room), z: new Float32Array(room), size: new Float32Array(room), full: new Float32Array(room), age: new Float32Array(room), kind: new Uint8Array(room), was: new Uint8Array(room), look: new Uint32Array(room) };
  const grow = () => { room *= 2; for (const k of Object.keys(T)) { const b = new T[k].constructor(room); b.set(T[k]); T[k] = b; } };
  const heightAt = (x, z) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x / sizeM + 0.5) * n - 0.5)), fy = Math.min(n - 1.001, Math.max(0, (0.5 - z / sizeM) * n - 0.5));
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, h = land.height, c = j * n + i;
    return h[c] + (h[c + 1] - h[c]) * u + (h[c + n] - h[c]) * v + (h[c] - h[c + 1] - h[c + n] + h[c + n + 1]) * u * v;
  };
  const add = (x, y, z, kind, size, full, age, look) => {
    if (count === room) grow();
    T.x[count] = x; T.y[count] = y; T.z[count] = z; T.kind[count] = kind; T.was[count] = kind; T.size[count] = size; T.full[count] = full; T.age[count] = age; T.look[count] = look;
    count++;
  };
  // Baked trees keep their places and sizes. Their ages follow from how grown they are.
  const rest = [];
  for (let p = 0; p < plants.count; p++) {
    const kind = plants.look[p * 4];
    if (kind > DEAD) { rest.push(p); continue; }
    const t = TREES[kind] ?? TREES[0], scale = plants.place[p * 4 + 3], full = 1.05 + 0.4 * rnd(), size = Math.min(0.99, scale / full);
    add(plants.place[p * 4], plants.place[p * 4 + 1], plants.place[p * 4 + 2], kind, size, full, kind === DEAD ? 0 : Math.min(t.age * 0.8, -t.slow * Math.log(1 - size) * 0.7), plants.look[p * 4 + 1] | (plants.look[p * 4 + 2] << 8) | (plants.look[p * 4 + 3] << 16));
  }

  // Ground a tree can root in, how wet it is, and what the climate lets grow there.
  const cells = side * side;
  const rootable = new Float32Array(cells), damp = new Float32Array(cells), mild = new Float32Array(cells), open = new Uint8Array(fside * fside);
  const ROOTS = { 1: 0.12, 2: 1, 3: 1, 4: 0.8, 6: 0.05, 8: 0.25, 9: 0.12, 11: 0.25, 12: 0.04 };
  for (let c = 0; c < cells; c++) {
    const i = c % side, j = Math.floor(c / side);
    const x = ((i + 0.5) / side - 0.5) * sizeM, z = (0.5 - (j + 0.5) / side) * sizeM, g = under(x, z);
    const e = Math.min(n - 1, (g % n) + 1) - (g % n), slope = Math.hypot(land.height[g + e] - land.height[g], land.height[Math.min(n * n - 1, g + n)] - land.height[g]) / cellM;
    rootable[c] = land.wet[g] ? 0 : (ROOTS[land.cover[g]] ?? 0) * (1 - ramp(0.45, 0.8, slope));
    damp[c] = land.moist[g] / 255; mild[c] = land.temp[g];
  }
  for (let c = 0; c < open.length; c++) {
    const g = under((((c % fside) + 0.5) / fside - 0.5) * sizeM, (0.5 - (Math.floor(c / fside) + 0.5) / fside) * sizeM);
    open[c] = land.wet[g] || ![2, 3, 4, 8].includes(land.cover[g]) ? 0 : 1;
  }
  const leaves = new Float32Array(cells * TIERS), stems = new Uint8Array(cells), seeds = new Float32Array(cells * TREES.length);
  const since = new Float32Array(fside * fside).fill(30), shade = new Float32Array(fside * fside);

  const wetAt = (c, warming, year) => wetness(climate.rainMm * (0.85 + 0.5 * damp[c]) * year, mild[c] + warming) + 1.4 * ramp(0.68, 0.92, damp[c]);

  function canopy() {
    leaves.fill(0); stems.fill(0); seeds.fill(0);
    for (let p = 0; p < count; p++) {
      const c = lit(T.x[p], T.z[p]), kind = T.kind[p];
      if (kind === DEAD) continue;
      const t = TREES[kind], s = T.size[p], area = (t.leaf * s * s * T.full[p] * T.full[p]) / (LIGHT_CELL * LIGHT_CELL * 1.3);
      const tier = Math.min(TIERS - 1, Math.floor((s * T.full[p] * t.tall * 0.8) / TIER_M));
      leaves[c * TIERS + tier] += area * 0.6;
      const i = c % side, share = area * 0.1;
      if (i > 0) leaves[(c - 1) * TIERS + tier] += share;
      if (i < side - 1) leaves[(c + 1) * TIERS + tier] += share;
      if (c >= side) leaves[(c - side) * TIERS + tier] += share;
      if (c < cells - side) leaves[(c + side) * TIERS + tier] += share;
      if (stems[c] < 255) stems[c]++;
      if (s > 0.45) seeds[c * TREES.length + kind] += s;
    }
    // Leaves above each level, and the total.
    for (let c = 0; c < cells; c++) for (let k = TIERS - 2; k >= 0; k--) leaves[c * TIERS + k] += leaves[c * TIERS + k + 1];
    shade.fill(0);
    const per = FIRE_CELL / LIGHT_CELL;
    for (let c = 0; c < cells; c++) {
      const i = Math.floor((c % side) / per), j = Math.floor(Math.floor(c / side) / per);
      if (i < fside && j < fside) shade[j * fside + i] += leaves[c * TIERS] / (per * per);
    }
  }
  canopy();

  // Fallen trunks and the stumps they leave: place, direction, size against the log model, and the share of wood left.
  const logs = [];
  const fall = (p, left = 1) => {
    const grown = T.size[p] * T.full[p], tall = (TREES[T.was[p]] ?? TREES[0]).tall * grown;
    if (tall < 4) return;
    const turn = Math.floor(rnd() * 256), a = (turn / 255) * 6.283, reach = Math.min(1.7, (tall * 0.72) / LOG_M), away = reach * LOG_M * 0.5 + 0.4;
    const x = T.x[p] + Math.cos(a) * away, z = T.z[p] - Math.sin(a) * away, edge = sizeM / 2 - 2 * cellM;
    if (Math.abs(x) < edge && Math.abs(z) < edge && !land.wet[under(x, z)]) logs.push({ x, y: heightAt(x, z), z, scale: reach, turn, kind: LOG, left, tint: Math.floor(rnd() * 256) });
    logs.push({ x: T.x[p], y: T.y[p], z: T.z[p], scale: 0.55 + 0.65 * grown, turn, kind: STUMP, left, tint: Math.floor(rnd() * 256) });
  };
  // A forest that has stood a while already has its share of dead wood, at every stage.
  for (let p = 0; p < count; p++) if (T.kind[p] !== DEAD && T.size[p] > 0.5 && rnd() < 0.09) { T.was[p] = T.kind[p]; const x = T.x[p], z = T.z[p]; T.x[p] += 5 * (rnd() - 0.5); T.z[p] += 5 * (rnd() - 0.5); T.y[p] = heightAt(T.x[p], T.z[p]); fall(p, Math.exp(-3 * rnd())); T.x[p] = x; T.z[p] = z; T.y[p] = heightAt(x, z); }
  function rot(dt, warming) {
    for (let i = logs.length - 1; i >= 0; i--) { const l = logs[i], c = lit(l.x, l.z); l.left *= Math.exp(-dt * rotRate(mild[c] + warming, damp[c])); if (l.left < GONE) { logs[i] = logs[logs.length - 1]; logs.pop(); } }
  }

  let soil = 1;
  /** Passes dt years. year is this year's rain against the usual, warming is in C. */
  function step(dt, warming = 0, year = 1) {
    canopy(); rot(dt, warming);
    // Deep soil evens out one dry year.
    soil += (year - soil) * (1 - Math.exp(-dt / 4));
    const fit = new Float32Array(cells * TREES.length), room4 = new Float32Array(cells);
    for (let c = 0; c < cells; c++) {
      if (!rootable[c]) continue;
      const w = wetAt(c, warming, soil);
      for (let k = 0; k < TREES.length; k++) fit[c * TREES.length + k] = suits(k, mild[c] + warming, climate.swingC, w);
      // Water sets how many leaves a place can carry, so dry country stays open.
      const most = Math.max(0.03, Math.min(7, 3 * (w - 0.62)));
      room4[c] = Math.max(0, 1 - leaves[c * TIERS] / most);
    }
    let died = 0, born = 0;
    for (let p = 0; p < count; p++) {
      const kind = T.kind[p], c = lit(T.x[p], T.z[p]);
      T.age[p] += dt;
      if (kind === DEAD) {
        // A dead trunk stands for a decade or two, then falls.
        if (rnd() < 1 - Math.exp(-dt / 14)) { fall(p, 0.85); remove(p); p--; }
        continue;
      }
      const t = TREES[kind], s = T.size[p], good = fit[c * TREES.length + kind];
      const tier = Math.min(TIERS - 1, Math.floor((s * T.full[p] * t.tall * 0.8) / TIER_M));
      const above = tier + 1 < TIERS ? leaves[c * TIERS + tier + 1] : 0;
      const beside = Math.max(0, leaves[c * TIERS + tier] - above) * 0.35;
      const light = Math.exp(-0.5 * (above + beside));
      const vigour = lightAnswer(light, t.tolerant) * Math.min(1, good * 1.6);
      T.size[p] = Math.min(0.995, s + (1 - s) * (1 - Math.exp((-dt / t.slow) * vigour * 1.4)));
      // 1 in 100 lives to the greatest age. One that hardly grows has 1 chance in 100 of ten more years.
      let risk = 4.605 / t.age;
      if (vigour < 0.12 && s < 0.9) risk += t.tolerant && good > 0.2 ? 0.12 : 0.368;
      if (good < 0.05) risk += 0.12;
      if (T.age[p] > t.age) risk += 0.1;
      if (rnd() < 1 - Math.exp(-risk * dt)) {
        died++;
        if (s > 0.55 && rnd() < 0.5) { T.was[p] = kind; T.kind[p] = DEAD; T.age[p] = 0; } else { fall(p); remove(p); p--; }
      }
    }
    // Seedlings: from trees near by, and a few seeds carried in by wind and birds from far off.
    for (let c = 0; c < cells; c++) {
      if (!rootable[c] || stems[c] >= PER_CELL || !room4[c]) continue;
      const light = Math.exp(-0.5 * leaves[c * TIERS]), i = c % side;
      let total = 0;
      for (let k = 0; k < TREES.length; k++) {
        const good = fit[c * TREES.length + k];
        let near = 0;
        if (good > 0.02) {
          near = seeds[c * TREES.length + k];
          if (i > 1) near += seeds[(c - 2) * TREES.length + k]; if (i < side - 2) near += seeds[(c + 2) * TREES.length + k];
          if (c >= 2 * side) near += seeds[(c - 2 * side) * TREES.length + k]; if (c < cells - 2 * side) near += seeds[(c + 2 * side) * TREES.length + k];
        }
        odds[k] = good * (Math.min(1, near * 0.45) + (TREES[k].tolerant ? 0.012 : 0.05)) * Math.min(1, lightAnswer(light, TREES[k].tolerant)) * (TREES[k].tolerant ? 1 : 1.7);
        total += odds[k];
      }
      if (rnd() >= 1 - Math.exp(-dt * 0.14 * total * rootable[c] * room4[c])) continue;
      let pick = rnd() * total, kind = 0;
      while (kind < TREES.length - 1 && pick >= odds[kind]) { pick -= odds[kind]; kind++; }
      const x = ((i + rnd()) / side - 0.5) * sizeM, z = (0.5 - (Math.floor(c / side) + rnd()) / side) * sizeM, g = under(x, z);
      if (land.wet[g] || Math.abs(x) > sizeM / 2 - 2 * cellM || Math.abs(z) > sizeM / 2 - 2 * cellM) continue;
      add(x, heightAt(x, z), z, kind, 0.03 + 0.03 * rnd(), 0.95 + 0.45 * rnd(), 1, Math.floor(rnd() * 0xffffff));
      born++;
    }
    for (let c = 0; c < since.length; c++) since[c] += dt;
    return { born, died };
  }
  const odds = new Float64Array(TREES.length);
  function remove(p) { count--; if (p !== count) for (const k of Object.keys(T)) T[k][p] = T[k][count]; }

  /** How readily a 16 m square burns: 0 cannot, 1 like dry grass. Grass dries fast, litter under trees slowly. */
  function tinder(c, dry) {
    if (!open[c]) return 0;
    const shut = 1 - Math.exp(-0.5 * shade[c]);
    const grass = (1 - shut) * (1 - Math.exp(-since[c] / 1.1)) * ramp(0.05, 0.5, dry + 0.18) * lush;
    const litter = shut * (1 - Math.exp(-since[c] / 35)) * ramp(0.45, 1, dry) * 0.85;
    return Math.min(1, grass + litter);
  }
  // Dry and cold country grows too little grass to carry a fire.
  const lush = ramp(0.35, 0.95, wetness(climate.rainMm, land.temp[under(0, 0)])) * (0.25 + 0.75 * ramp(4, 13, land.temp[under(0, 0)]));

  /**
   * Lights a fire and works out when its front reaches each square, in hours from the start.
   * It runs faster uphill, twice as fast for every 10 degrees (McArthur 1967), and with the wind.
   */
  function ignite(x, z, dry, wind = [2, 0]) {
    const at = Math.min(fside - 1, Math.max(0, Math.floor((0.5 - z / sizeM) * fside))) * fside + Math.min(fside - 1, Math.max(0, Math.floor((x / sizeM + 0.5) * fside)));
    if (tinder(at, dry) < 0.05) return null;
    const when = new Float32Array(fside * fside).fill(Infinity), heap = [[0, at]], done = new Uint8Array(fside * fside);
    when[at] = 0;
    const tall = (c) => heightAt((((c % fside) + 0.5) / fside - 0.5) * sizeM, (0.5 - (Math.floor(c / fside) + 0.5) / fside) * sizeM);
    const burnt = [];
    while (heap.length) {
      const [t, c] = pop(heap);
      if (done[c]) continue;
      done[c] = 1; burnt.push(c);
      const i = c % fside, j = Math.floor(c / fside), h = tall(c);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= fside || b >= fside) continue;
        const k = b * fside + a, dist = FIRE_CELL * Math.hypot(di, dj);
        if (done[k]) continue;
        const fuel = tinder(k, dry), up = Math.max(-20, Math.min(35, Math.atan((tall(k) - h) / dist) * 57.3));
        const withWind = (di * wind[0] - dj * wind[1]) / Math.hypot(di, dj);
        const push = Math.exp(0.069 * up) * Math.exp(0.17 * withWind);
        if (rnd() > Math.min(0.97, fuel * (0.3 + 0.2 * Math.min(2, push)))) continue;
        const at2 = t + dist / (Math.max(0.03, 0.32 * fuel * push) * 3600);
        if (at2 < when[k]) { when[k] = at2; insert(heap, [at2, k]); }
      }
    }
    return { when, burnt, hectares: (burnt.length * FIRE_CELL * FIRE_CELL) / 1e4 };
  }

  /** The front has passed over these squares: burn what stands there. */
  function burn(list) {
    const hot = new Uint8Array(fside * fside);
    for (const c of list) { hot[c] = 1; since[c] = 0; }
    let lost = 0;
    // Dry rotten wood burns through. Sound logs char.
    for (let i = logs.length - 1; i >= 0; i--) { const l = logs[i], c = Math.min(fside - 1, Math.max(0, Math.floor((0.5 - l.z / sizeM) * fside))) * fside + Math.min(fside - 1, Math.max(0, Math.floor((l.x / sizeM + 0.5) * fside))); if (hot[c] && rnd() < 1.15 - l.left) { logs[i] = logs[logs.length - 1]; logs.pop(); } }
    for (let p = 0; p < count; p++) {
      const c = Math.min(fside - 1, Math.max(0, Math.floor((0.5 - T.z[p] / sizeM) * fside))) * fside + Math.min(fside - 1, Math.max(0, Math.floor((T.x[p] / sizeM + 0.5) * fside)));
      if (!hot[c]) continue;
      if (T.kind[p] === DEAD) { if (rnd() < 0.5) { remove(p); p--; } continue; }
      const t = TREES[T.kind[p]], s = T.size[p];
      // Thick bark and a high crown get a grown tree through. Saplings burn.
      if (rnd() < t.bark * ramp(0.12, 0.6, s) * (1 - 0.35 * (1 - Math.exp(-0.5 * shade[c])))) continue;
      lost++;
      if (s > 0.3) { T.was[p] = T.kind[p]; T.kind[p] = DEAD; T.age[p] = 0; } else { remove(p); p--; }
    }
    return lost;
  }

  const forest = {
    T, get count() { return count; }, rest, logs, side, fside, since, shade, open, step, ignite, burn, tinder, canopy, wetAt,
    /** Counts by kind, leaf area per ground area, and mean height of the trees that make the canopy. */
    measure() {
      const byKind = new Array(TREES.length + 1).fill(0);
      let tallest = 0, leaf = 0, land8 = 0;
      for (let p = 0; p < count; p++) { byKind[T.kind[p]]++; if (T.kind[p] !== DEAD) tallest = Math.max(tallest, T.size[p] * T.full[p] * TREES[T.kind[p]].tall); }
      for (let c = 0; c < cells; c++) if (rootable[c] > 0) { land8++; leaf += leaves[c * TIERS]; }
      return { trees: count - byKind[DEAD], logs: logs.filter((l) => l.kind === LOG).length, byKind, leafArea: land8 ? leaf / land8 : 0, tallestM: tallest };
    },
    /** The baked format again: place (x, y, z, scale) and look (kind, variant, turn, tint), with the plants that are not trees. */
    plants() {
      const total = rest.length + count + logs.length, place = new Float32Array(total * 4), look = new Uint8Array(total * 4);
      let o = 0;
      for (const p of rest) { place.set(plants.place.subarray(p * 4, p * 4 + 4), o * 4); look.set(plants.look.subarray(p * 4, p * 4 + 4), o * 4); o++; }
      for (let p = 0; p < count; p++, o++) {
        place[o * 4] = T.x[p]; place[o * 4 + 1] = T.y[p]; place[o * 4 + 2] = T.z[p]; place[o * 4 + 3] = T.size[p] * T.full[p];
        const l = T.look[p], kind = T.kind[p], tall = kind === DEAD ? 99 : T.size[p] * T.full[p] * TREES[kind].tall;
        look[o * 4] = kind; look[o * 4 + 1] = l & 3; look[o * 4 + 2] = (l >>> 8) & 255; look[o * 4 + 3] = (l >>> 16) & 255;
        // Young trees have a form of their own, not a small copy of the old one's.
        if (tall < SAPLING_M && kind !== 3) { look[o * 4] = SAPLING; look[o * 4 + 1] = kind === 1 ? 1 : kind === 2 ? 2 : 0; place[o * 4 + 3] = tall; }
      }
      for (const l of logs) { place.set([l.x, l.y - (l.kind === LOG ? 0.03 : 0), l.z, l.scale], o * 4); look.set([l.kind, rotStage(l.left), l.turn, l.tint], o * 4); o++; }
      return { place, look, count: total };
    },
  };
  return forest;
}

// A small binary heap of [time, square].
function insert(h, v) { let i = h.length; h.push(v); while (i) { const p = (i - 1) >> 1; if (h[p][0] <= v[0]) break; h[i] = h[p]; i = p; } h[i] = v; }
function pop(h) {
  const top = h[0], v = h.pop();
  if (!h.length) return top;
  let i = 0;
  for (;;) { let k = 2 * i + 1; if (k >= h.length) break; if (k + 1 < h.length && h[k + 1][0] < h[k][0]) k++; if (h[k][0] >= v[0]) break; h[i] = h[k]; i = k; }
  h[i] = v;
  return top;
}

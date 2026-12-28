// Weather for a whole world: moving air, moisture, fronts and storms.
//
// The air is one layer on a turning sphere. It obeys the barotropic vorticity
// equation, stirred in the latitudes where the temperature changes fastest, as in
// Vallis et al., "A Mechanism and Simple Dynamical Model of the North Atlantic
// Oscillation and Annular Modes" (2004). The planet's spin does the rest: highs
// and lows turn opposite ways in each hemisphere, and the number of wind belts
// follows from the day length and the size of the world.
//
// Moisture and warm and cold air masses ride that wind. Water evaporates from
// warm sea, rises in lows, along fronts and up mountains, condenses to cloud and
// falls out. Tropical cyclones form over sea warmer than 26.5 C, drift with the
// wind and toward the pole, feed on warm water and die over land or cold sea.
//
// Same world, same seed, same hour: same weather. Advection is semi-Lagrangian
// (Staniforth and Cote 1991). Written from the papers; see REFERENCES.md.

export const NX = 128, NY = 64;
/** Hours of weather in one step. */
export const STEP_HOURS = 1;
/** Hours after which the cloud texture is laid afresh, so it never winds up too far. */
export const RENEW_HOURS = 48;
export const MAX_CYCLONES = 6;

const TAU = 2 * Math.PI;
const EARTH_SPIN = 7.2921e-5;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedOf(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Water vapour the air can hold, relative to air at 27 C (Magnus form of Clausius-Clapeyron). */
export const holds = (celsius) => Math.exp((17.62 * celsius) / (243.12 + celsius) - (17.62 * 27) / (243.12 + 27));

/**
 * Wind belts for a world. The Hadley cell reaches the latitude where rising air
 * carried poleward becomes unstable, which moves toward the pole on worlds that
 * turn slowly or are small (Held and Hou 1980, scaled to Earth's 30 degrees).
 * The count of jets follows sqrt(2 spin radius / wind) (Showman et al. 2010).
 */
export function windBelts(radiusKm, dayHours) {
  const spin = TAU / (Math.max(dayHours, 1) * 3600);
  const pace = (spin * radiusKm) / (EARTH_SPIN * 6371);
  const hadley = Math.min(80, 30 / Math.sqrt(pace));
  const cells = hadley >= 60 ? 1 : Math.max(1, Math.round(90 / hadley)) | 1;
  return { hadleyDeg: hadley, cells, spin };
}

/** Mean wind to the east in m/s at a latitude (radians): trade winds, then belts that alternate toward the pole. */
export function meanWind(lat, belts) {
  const edge = (belts.hadleyDeg * Math.PI) / 180, a = Math.abs(lat);
  if (a < edge) return -6.5 * Math.sin((Math.PI * Math.min(1, a / edge + 0.18)) ** 1) * (1 - (a / edge) ** 6);
  const left = Math.PI / 2 - edge;
  if (left < 0.05) return 0;
  const bands = Math.max(1, belts.cells - 1), x = ((a - edge) / left) * bands, k = Math.floor(x);
  const s = Math.sin(Math.PI * (x - k));
  return (k % 2 === 0 ? 17 : -5) * s * s * Math.cos(a) ** 0.3;
}

function fft(re, im, n, inverse) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, stride = n / len;
    for (let k = 0; k < half; k++) {
      const wr = COS[(k * stride * NX) / n], wi = (inverse ? 1 : -1) * SIN[(k * stride * NX) / n];
      for (let i = k; i < n; i += len) {
        const j = i + half, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const COS = new Float64Array(NX), SIN = new Float64Array(NX);
for (let i = 0; i < NX; i++) { COS[i] = Math.cos((TAU * i) / NX); SIN[i] = Math.sin((TAU * i) / NX); }

/**
 * Solves del^2 psi - stiff psi = vort on a sphere of radius 1: Fourier series round
 * each circle of latitude, and a tridiagonal solve from pole to pole for each wave.
 * stiff is (radius / deformation radius)^2. It keeps the longest waves from racing
 * round a fast-turning world (Cressman 1958) and is left out of the zonal mean.
 */
export function solveStream(vort, psi, stiff = 0) {
  const d = Math.PI / NY, re = new Float64Array(NX), im = new Float64Array(NX);
  const R = solveStream.R ??= new Float64Array(NX * NY), I = solveStream.I ??= new Float64Array(NX * NY);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) { re[i] = vort[j * NX + i]; im[i] = 0; }
    fft(re, im, NX, false);
    R.set(re, j * NX); I.set(im, j * NX);
  }
  const cp = new Float64Array(NY), rr = new Float64Array(NY), ri = new Float64Array(NY);
  for (let m = 0; m <= NX / 2; m++) {
    for (let j = 0; j < NY; j++) {
      const lat = -Math.PI / 2 + (j + 0.5) * d, c = Math.cos(lat);
      const lo = j > 0 ? Math.cos(lat - d / 2) / (c * d * d) : 0, hi = j < NY - 1 ? Math.cos(lat + d / 2) / (c * d * d) : 0;
      // The circle-wide mean of psi is free, so the flat wave gets a tiny restoring term.
      const b = -(lo + hi) - (m * m) / (c * c) - (m === 0 ? 1e-7 : stiff);
      const den = b - (j > 0 ? lo * cp[j - 1] : 0);
      cp[j] = hi / den;
      rr[j] = (R[j * NX + m] - (j > 0 ? lo * rr[j - 1] : 0)) / den;
      ri[j] = (I[j * NX + m] - (j > 0 ? lo * ri[j - 1] : 0)) / den;
    }
    for (let j = NY - 1; j >= 0; j--) {
      if (j < NY - 1) { rr[j] -= cp[j] * rr[j + 1]; ri[j] -= cp[j] * ri[j + 1]; }
      R[j * NX + m] = rr[j]; I[j * NX + m] = ri[j];
      if (m > 0 && m < NX / 2) { R[j * NX + NX - m] = rr[j]; I[j * NX + NX - m] = -ri[j]; }
    }
  }
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) { re[i] = R[j * NX + i]; im[i] = I[j * NX + i]; }
    fft(re, im, NX, true);
    for (let i = 0; i < NX; i++) psi[j * NX + i] = re[i];
  }
}

const latOf = (j) => -Math.PI / 2 + ((j + 0.5) * Math.PI) / NY;
/** The viewers' world axes: y is the north pole, longitude runs from +z toward +x (east). */
export const directionOf = (lat, lon) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];

/** Index of the cell across the pole for rows past the ends. */
function wrap(i, j) {
  if (j < 0) { j = -1 - j; i += NX / 2; } else if (j >= NY) { j = 2 * NY - 1 - j; i += NX / 2; }
  return j * NX + (i & (NX - 1)); // NX is a power of two
}

/**
 * world: { radiusKm, dayHours, seed, hasSea, wetness, airKind } and maps, each NX by NY from
 * the south pole up and from longitude 0 east: temp (C), swing (C), water (0 to 1), height (m), rain (mm a year).
 */
export function createGlobalWeather(world) {
  const { radiusKm, maps } = world;
  const belts = windBelts(radiusKm, world.dayHours || 24);
  const spin = belts.spin, metres = radiusKm * 1000, cells = NX * NY;
  const dt = STEP_HOURS * 3600;
  const rand = random(seedOf(world.seed ?? 'weather'));
  const dry = !(world.wetness > 0);

  const f = new Float64Array(NY), cosLat = new Float64Array(NY), sinLat = new Float64Array(NY), storm = new Float64Array(NY), zonal = new Float64Array(NY), target = new Float64Array(NY);
  for (let j = 0; j < NY; j++) { const lat = latOf(j); cosLat[j] = Math.cos(lat); sinLat[j] = Math.sin(lat); f[j] = 2 * spin * sinLat[j]; target[j] = meanWind(lat, belts); }
  // Vorticity of the mean wind: -(1 / (a cos)) d(u cos)/dlat.
  const d = Math.PI / NY;
  for (let j = 0; j < NY; j++) {
    const up = j < NY - 1 ? target[j + 1] * cosLat[j + 1] : 0, down = j > 0 ? target[j - 1] * cosLat[j - 1] : 0;
    zonal[j] = -(up - down) / (2 * d * metres * cosLat[j]);
  }
  // Storms grow where the mean temperature falls fastest toward the pole, outside the Hadley cell.
  const meanT = new Float64Array(NY);
  for (let j = 0; j < NY; j++) { let s = 0; for (let i = 0; i < NX; i++) s += maps.temp[j * NX + i]; meanT[j] = s / NX; }
  let steep = 1e-9;
  for (let j = 1; j < NY - 1; j++) {
    const slope = Math.abs(meanT[j + 1] - meanT[j - 1]) / (2 * d);
    storm[j] = slope * smooth(belts.hadleyDeg * 0.85, belts.hadleyDeg * 1.35, (Math.abs(latOf(j)) * 180) / Math.PI) * smooth(0.12, 0.5, cosLat[j]);
    steep = Math.max(steep, storm[j]);
  }
  // 40 degrees C a radian is about Earth's gradient; weaker ones stir less.
  const vigour = Math.sqrt(clamp(steep / 60, 0, 1.6));
  for (let j = 0; j < NY; j++) storm[j] = (storm[j] / steep) * vigour;

  const zeta = new Float64Array(cells), psi = new Float64Array(cells), next = new Float64Array(cells);
  const u = new Float32Array(cells), v = new Float32Array(cells), lift = new Float32Array(cells);
  const heat = new Float32Array(cells), vapour = new Float32Array(cells);
  const low = new Float32Array(cells), deep = new Float32Array(cells), veil = new Float32Array(cells), rain = new Float32Array(cells);
  const tmp = new Float32Array(cells);
  const from = { i: new Float32Array(cells), j: new Float32Array(cells) };
  const grid = [new Float32Array(cells * 3), new Float32Array(cells * 3)], gridNew = new Float32Array(cells * 3);
  const slopeE = new Float32Array(cells), slopeN = new Float32Array(cells);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const c = j * NX + i, up = (k) => Math.max(0, maps.height[k]);
    slopeE[c] = (up(wrap(i + 1, j)) - up(wrap(i - 1, j))) / (2 * d * metres * Math.max(cosLat[j], 0.1));
    slopeN[c] = (up(wrap(i, j + 1)) - up(wrap(i, j - 1))) / (2 * d * metres);
  }
  const base = new Float32Array(cells * 3);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) base.set(directionOf(latOf(j), (TAU * (i + 0.5)) / NX), (j * NX + i) * 3);
  grid[0].set(base); grid[1].set(base);

  // Stirring: a few waves round the globe whose strength and position wander over two days.
  const waves = [];
  for (let m = 3; m <= 10; m++) for (const side of [-1, 1]) waves.push({ m, side, a: rand() * 2 - 1, b: rand() * 2 - 1, tilt: rand() * 6 - 3, shift: rand() * TAU });
  // Clusters of rising air, a few hundred km wide, that last about a day and drift with the wind.
  const cluster = new Float32Array(cells), meet = new Float32Array(NX);
  const stirKeep = Math.exp(-STEP_HOURS / 48), stirGain = Math.sqrt(1 - stirKeep * stirKeep);

  // External deformation radius: gravity wave speed of the whole air column over 2 x spin.
  const stiff = (metres / (280 / (2 * spin))) ** 2;
  const lastU = new Float32Array(cells), lastV = new Float32Array(cells), midU = new Float32Array(cells), midV = new Float32Array(cells);
  let first = true;

  const cyclones = [];
  const state = { hour: 0 };
  let season = 0;

  const groundT = (c, j) => maps.temp[c] + maps.swing[c] * season * (sinLat[j] >= 0 ? 1 : -1);

  function bilinear(field, x, y) {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    return (field[wrap(i, j)] * (1 - a) + field[wrap(i + 1, j)] * a) * (1 - b) + (field[wrap(i, j + 1)] * (1 - a) + field[wrap(i + 1, j + 1)] * a) * b;
  }
  function cubic(field, x, y) {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    // Catmull-Rom weights along and across.
    const a0 = ((-0.5 * a + 1) * a - 0.5) * a, a1 = (1.5 * a - 2.5) * a * a + 1, a2 = ((-1.5 * a + 2) * a + 0.5) * a, a3 = (0.5 * a - 0.5) * a * a;
    const row = (q) => a0 * field[wrap(i - 1, q)] + a1 * field[wrap(i, q)] + a2 * field[wrap(i + 1, q)] + a3 * field[wrap(i + 2, q)];
    return row(j - 1) * ((-0.5 * b + 1) * b - 0.5) * b + row(j) * ((1.5 * b - 2.5) * b * b + 1) + row(j + 1) * ((-1.5 * b + 2) * b + 0.5) * b + row(j + 2) * (0.5 * b - 0.5) * b * b;
  }
  function advect(field, sharp) {
    const read = sharp ? cubic : bilinear;
    for (let c = 0; c < cells; c++) tmp[c] = read(field, from.i[c], from.j[c]);
    field.set(tmp);
  }

  function winds() {
    lastU.set(u); lastV.set(v);
    solveStream(zeta, psi, stiff);
    const k = metres; // psi is on the unit sphere: speed = grad(psi) * radius
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      u[c] = (-(psi[wrap(i, j + 1)] - psi[wrap(i, j - 1)]) / (2 * d)) * k;
      v[c] = ((psi[wrap(i + 1, j)] - psi[wrap(i - 1, j)]) / ((2 * TAU) / NX) / cosLat[j]) * k;
      if (j === 0 || j === NY - 1) u[c] = 0;
    }
    // The wind half a step ahead carries the air, which keeps long waves steady.
    for (let c = 0; c < cells; c++) {
      midU[c] = first ? u[c] : 1.5 * u[c] - 0.5 * lastU[c];
      midV[c] = first ? v[c] : 1.5 * v[c] - 0.5 * lastV[c];
    }
    first = false;
  }

  /** Where the air now over each cell was one step ago, in grid coordinates. */
  function trace() {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i, b = c * 3, px = base[b], py = base[b + 1], pz = base[b + 2];
      let x = i, y = j;
      for (let it = 0; it < 2; it++) {
        // Wind at the middle of the path.
        const mx = it ? i + near(x - i) / 2 : i, my = it ? (y + j) / 2 : j;
        const uu = bilinear(midU, mx, my), vv = bilinear(midV, mx, my);
        const lon = (TAU * (i + 0.5)) / NX, ex = Math.cos(lon), ez = -Math.sin(lon);
        const nx = -py * Math.sin(lon), ny = cosLat[j], nz = -py * Math.cos(lon);
        const s = dt / metres;
        const qx = px - (uu * ex + vv * nx) * s, qy = py - vv * ny * s, qz = pz - (uu * ez + vv * nz) * s;
        const len = Math.hypot(qx, qy, qz);
        let g = (Math.atan2(qx, qz) / TAU) * NX - 0.5;
        if (g < -0.5) g += NX;
        x = g; y = ((Math.asin(clamp(qy / len, -1, 1)) + Math.PI / 2) / Math.PI) * NY - 0.5;
      }
      from.i[c] = x; from.j[c] = y;
    }
  }
  const near = (dx) => (dx > NX / 2 ? dx - NX : dx < -NX / 2 ? dx + NX : dx);

  function stir() {
    for (const w of waves) {
      const g = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(TAU * rand());
      w.a = w.a * stirKeep + g() * stirGain; w.b = w.b * stirKeep + g() * stirGain;
    }
  }

  function moveCyclones() {
    // One new storm every few days, over warm sea off the equator where the spin can wind it up.
    const live = cyclones.length;
    if (world.hasSea && live < MAX_CYCLONES && rand() < 0.035) {
      const lat = (rand() < 0.5 + 0.35 * season ? 1 : -1) * (0.14 + 0.2 * rand()), lon = rand() * TAU;
      const x = (lon / TAU) * NX - 0.5, y = ((lat + Math.PI / 2) / Math.PI) * NY - 0.5;
      const sea = bilinear(maps.water, x, y), t = bilinear(maps.temp, x, y) + bilinear(maps.swing, x, y) * season * Math.sign(lat);
      const crowded = cyclones.some((o) => Math.hypot(o.lat - lat, near(((o.lon - lon) / TAU) * NX) * (TAU / NX)) < 0.45);
      if (!crowded && sea > 0.95 && t > 26.5 && Math.abs(2 * spin * Math.sin(lat)) > 1.2e-5) {
        cyclones.push({ id: `${Math.floor(state.hour)}`, lat, lon, wind: 14, peak: 35 + 45 * rand(), radius: 0.03 + 0.03 * rand(), age: 0, spinAngle: rand() * TAU, side: Math.sign(lat) });
      }
    }
    for (let k = cyclones.length - 1; k >= 0; k--) {
      const s = cyclones[k];
      const x = (s.lon / TAU) * NX - 0.5, y = ((s.lat + Math.PI / 2) / Math.PI) * NY - 0.5;
      const sea = bilinear(maps.water, x, y), t = bilinear(maps.temp, x, y) + bilinear(maps.swing, x, y) * season * s.side;
      // Carried by the wind round it, plus the drift toward the pole and west that spin gives a vortex.
      const uu = bilinear(u, x, y) * 0.8 - 1.8, vv = bilinear(v, x, y) * 0.6 + 1.9 * s.side;
      s.lon = (s.lon + ((uu * dt) / metres) / Math.cos(s.lat) + TAU) % TAU;
      s.lat += (vv * dt) / metres;
      const feed = sea > 0.6 ? clamp((t - 25.5) / 3, -0.6, 1) : -1.6;
      s.wind += (feed > 0 ? (s.peak - s.wind) * 0.03 * feed : s.wind * 0.03 * feed) * STEP_HOURS;
      s.age += STEP_HOURS;
      if (s.wind < 11 || Math.abs(s.lat) > 1.05) cyclones.splice(k, 1);
    }
  }

  function sproutClusters() {
    for (let c = 0; c < cells; c++) cluster[c] *= 0.955;
    for (let k = 0; k < 9; k++) {
      const s = 2 * rand() - 1, j0 = ((Math.asin(s) + Math.PI / 2) / Math.PI) * NY - 0.5, i0 = rand() * NX, size = 1.1 + 2 * rand(), gain = (rand() < 0.62 ? 1 : -0.8) * (0.35 + 0.4 * rand());
      const wide = size / Math.max(Math.sqrt(1 - s * s), 0.2);
      for (let j = Math.floor(j0 - 2 * size); j <= j0 + 2 * size; j++) for (let i = Math.floor(i0 - 2 * wide); i <= i0 + 2 * wide; i++) {
        if (j < 0 || j >= NY) continue;
        const c = wrap(i, j);
        cluster[c] = clamp(cluster[c] + gain * Math.exp(-(((i - i0) / wide) ** 2) - ((j - j0) / size) ** 2), -1, 1.2);
      }
    }
  }

  function moisture() {
    const had = (belts.hadleyDeg * Math.PI) / 180;
    // The line where the trade winds meet follows the sun with the seasons, and snakes a little.
    for (let i = 0; i < NX; i++) {
      const lon = (TAU * i) / NX, t = state.hour / 60;
      meet[i] = 0.14 * season + 0.05 * Math.sin(2 * lon + waves[0].shift) + 0.035 * Math.sin(5 * lon + t + waves[1].shift);
    }
    for (let j = 0; j < NY; j++) {
      const lat = latOf(j), a = Math.abs(lat);
      const sink = 0.7 * Math.exp(-(((a - had * 0.92) / 0.2) ** 2));
      const signF = Math.sign(sinLat[j]), fAbs = Math.max(Math.abs(f[j]), 0.35 * spin);
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i, tg = groundT(c, j);
        // Slow up and down motion of the belts: rising where the trade winds meet, sinking at the edge of the Hadley cell.
        const rise = 0.55 * Math.exp(-(((lat - meet[i]) / 0.12) ** 2)) - sink;
        // Air masses warm or cool toward the ground under them over about five days.
        heat[c] += (tg - heat[c]) * (STEP_HOURS / 110);
        const gx = (heat[wrap(i + 1, j)] - heat[wrap(i - 1, j)]) / (2 * d * Math.max(cosLat[j], 0.15)), gy = (heat[wrap(i, j + 1)] - heat[wrap(i, j - 1)]) / (2 * d);
        const front = smooth(45, 130, Math.hypot(gx, gy));
        // Air spirals into lows and rises (Ekman pumping), and climbs hills it is blown against.
        const eddy = zeta[c] - zonal[j];
        const spiral = clamp((eddy * signF) / fAbs * 2.6, -1, 1.4) * smooth(0.05, 0.25, a);
        const hills = clamp((u[c] * slopeE[c] + v[c] * slopeN[c]) * 22, -0.6, 1);
        // Clusters matter most where the air is warm; they do little in the sinking belts.
        const bubbling = cluster[c] * (0.25 + 0.75 * smooth(8, 26, heat[c])) * (rise < 0 ? 1 + rise * 0.8 : 1);
        const w = rise + spiral + bubbling + hills * 0.7 + front * (0.25 + 0.5 * Math.max(0, spiral));
        lift[c] = w;
        if (dry) { low[c] = 0; deep[c] = 0; rain[c] = 0; veil[c] *= 0.97; continue; }
        const most = holds(heat[c]);
        const sea = maps.water[c] * (tg < -4 ? 0.25 : 1);
        const wet = Math.max(sea, smooth(100, 1700, maps.rain[c]) * 0.97);
        const speed = Math.min(20, Math.hypot(u[c], v[c]));
        vapour[c] += Math.max(0, holds(tg) * 0.86 * wet - vapour[c]) * (0.008 + 0.0016 * speed);
        // Rising air cools, so it can hold less; sinking air dries.
        const limit = most * clamp(0.88 - 0.3 * w, 0.4, 1.25);
        const spare = vapour[c] - limit;
        const humid = clamp(vapour[c] / most, 0, 1.3);
        if (spare > 0) {
          const out = spare * (0.07 + 0.08 * Math.max(0, w));
          vapour[c] -= out;
          rain[c] += (clamp(out / Math.max(most, 0.12) * 14) - rain[c]) * 0.25;
          // Warm, wet, rising air makes tall clouds; cool or gently lifted air makes sheets.
          const tall = smooth(0.3, 0.9, most) * smooth(-0.1, 0.7, w);
          deep[c] += (clamp(tall * (0.5 + 4 * spare / most)) - deep[c]) * 0.22;
          low[c] += (clamp(0.35 + 2.4 * spare / most + 0.3 * front) * (1 - 0.45 * tall) * (1 + 0.3 * Math.min(0, w)) - low[c]) * 0.2;
        } else {
          rain[c] *= 0.78;
          deep[c] *= 0.9;
          // Sheets of low cloud where humid air lies over water colder than itself.
          const sheet = smooth(0.62, 0.95, humid) * (0.32 + 0.3 * maps.water[c] * smooth(0.15, -0.5, rise + bubbling) + 0.25 * smooth(0, 4, heat[c] - tg)) * (1 - 0.75 * smooth(0, -0.8, spiral));
          low[c] += (clamp(sheet) - low[c]) * 0.1;
        }
        // High ice cloud streams off the tall clouds and out ahead of fronts, and lasts.
        const source = Math.max(deep[c] * 0.95, front * smooth(-0.1, 0.6, spiral) * smooth(0.4, 0.8, humid) * 0.8);
        veil[c] += source > veil[c] ? (source - veil[c]) * 0.3 : -veil[c] * 0.035;
      }
    }
  }

  function step() {
    winds();
    trace();
    // Vorticity: carried whole with the planet's own spin included.
    for (let c = 0; c < cells; c++) next[c] = cubicAbs(from.i[c], from.j[c]);
    stir();
    const drag = STEP_HOURS / (24 * 5), pull = STEP_HOURS / (24 * 3);
    for (let j = 0; j < NY; j++) {
      let mean = 0;
      for (let i = 0; i < NX; i++) mean += next[j * NX + i] - f[j];
      mean /= NX;
      const strength = storm[j] * spin * 0.0045 * STEP_HOURS;
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i;
        let push = 0;
        if (strength > 0) for (const w of waves) {
          if (w.side * sinLat[j] <= 0) continue;
          const k = (w.m * i) % NX, ph = w.shift + w.tilt * latOf(j) * 3, cs = Math.cos(ph), sn = Math.sin(ph);
          push += w.a * (COS[k] * cs - SIN[k] * sn) + w.b * (SIN[k] * cs + COS[k] * sn);
        }
        const eddy = next[c] - f[j] - mean;
        zeta[c] = mean + (zonal[j] - mean) * pull + eddy * (1 - drag) + push * strength;
      }
    }
    // The grid cannot hold ever finer curls: smooth a little, more so near the poles.
    for (let pass = 0; pass < 1; pass++) for (let j = 0; j < NY; j++) {
      const k = 0.02 + 0.2 * smooth(0.3, 0.08, cosLat[j]);
      for (let i = 0; i < NX; i++) next[j * NX + i] = zeta[j * NX + i] + k * (zeta[wrap(i + 1, j)] + zeta[wrap(i - 1, j)] - 2 * zeta[j * NX + i]) + 0.02 * (zeta[wrap(i, j + 1)] + zeta[wrap(i, j - 1)] - 2 * zeta[j * NX + i]);
    }
    let sum = 0, area = 0;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { sum += next[j * NX + i] * cosLat[j]; area += cosLat[j]; }
    for (let c = 0; c < cells; c++) zeta[c] = next[c] - sum / area;

    for (const [field, sharp] of [[heat, true], [vapour, true], [cluster, false], [low, false], [deep, false], [veil, false], [rain, false]]) advect(field, sharp);
    for (let c = 0; c < cells; c++) if (vapour[c] < 0) vapour[c] = 0;
    sproutClusters();
    moisture();
    moveCyclones();
    // The cloud texture rides the wind. Two copies are renewed in turn, so one is always settled.
    for (let k = 0; k < 2; k++) {
      const g = grid[k];
      if ((((state.hour + STEP_HOURS + (k * RENEW_HOURS) / 2) % RENEW_HOURS) + RENEW_HOURS) % RENEW_HOURS < STEP_HOURS) { g.set(base); continue; }
      for (let c = 0; c < cells; c++) {
        const x = from.i[c], y = from.j[c], i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
        const p0 = wrap(i, j) * 3, p1 = wrap(i + 1, j) * 3, p2 = wrap(i, j + 1) * 3, p3 = wrap(i + 1, j + 1) * 3;
        for (let q = 0; q < 3; q++) gridNew[c * 3 + q] = (g[p0 + q] * (1 - a) + g[p1 + q] * a) * (1 - b) + (g[p2 + q] * (1 - a) + g[p3 + q] * a) * b;
      }
      g.set(gridNew);
    }
    state.hour += STEP_HOURS;
  }
  const absolute = new Float64Array(cells);
  function cubicAbs(x, y) { return cubic(absolute, x, y); }
  const stepAll = () => {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) absolute[j * NX + i] = zeta[j * NX + i] + f[j];
    step();
  };

  /** Starts the weather afresh for a season (-1 to 1, 1 is northern midsummer) and runs it in. */
  function reset(seasonNow = 0, days = 8) {
    season = seasonNow;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      let s = 0;
      for (const w of waves) if (w.side * sinLat[j] > 0) s += w.a * Math.cos((w.m * i * TAU) / NX + w.shift + w.tilt * latOf(j) * 3);
      zeta[c] = zonal[j] + s * storm[j] * spin * 0.06;
      heat[c] = groundT(c, j); vapour[c] = holds(heat[c]) * 0.6 * Math.max(maps.water[c], 0.4);
    }
    // Hours before zero, so the cloud texture is already drawn out by the wind when the clock starts.
    state.hour = -days * 24;
    while (state.hour < 0) stepAll();
  }

  return {
    belts, cyclones, state, fields: { u, v, zeta, heat, vapour, low, deep, veil, rain, lift }, grid, zonal,
    step: stepAll, reset,
    setSeason(s) { season = clamp(s, -1, 1); },
    /** Weight of the first copy of the cloud texture at an hour; the second takes the rest. */
    blend(hour) {
      const a = ((hour % RENEW_HOURS) + RENEW_HOURS) % RENEW_HOURS / RENEW_HOURS;
      return 1 - Math.abs(2 * a - 1);
    },
    /** Weather over one place: cloud and rain 0 to 1, wind (east, north) in m/s, air temperature in C. */
    at(lat, lon) {
      const x = ((((lon / TAU) % 1) + 1) % 1) * NX - 0.5, y = ((lat + Math.PI / 2) / Math.PI) * NY - 0.5;
      const get = (k) => bilinear(k, x, y);
      let east = get(u), north = get(v), wet = get(rain), tall = get(deep), sheet = get(low);
      for (const s of cyclones) {
        const [ax, ay, az] = directionOf(s.lat, s.lon), [bx, by, bz] = directionOf(lat, lon);
        const gap = Math.acos(clamp(ax * bx + ay * by + az * bz, -1, 1)) / s.radius;
        if (gap > 5) continue;
        const speed = s.wind * (gap < 0.25 ? gap * 4 : (0.25 / gap) ** 0.6), turn = -s.side;
        const dx = Math.sin(lon - s.lon) * Math.cos(lat), dy = lat - s.lat, len = Math.hypot(dx, dy) || 1;
        east += (turn * dy / len) * speed; north += (-turn * dx / len) * speed;
        const near = Math.exp(-gap * gap * 0.35) * clamp(s.wind / 35);
        wet = Math.max(wet, near); tall = Math.max(tall, near); sheet = Math.max(sheet, near);
      }
      return { cloud: clamp(1 - (1 - sheet) * (1 - tall)), rain: clamp(wet), deep: clamp(tall), wind: [east, north], celsius: get(heat) };
    },
  };
}

/** Resamples a baked cube-sphere planet onto the weather grid. lookup(x, y, z) gives a cell number. */
export function weatherMaps(maps, lookup, isWater) {
  const cells = NX * NY, out = { temp: new Float32Array(cells), swing: new Float32Array(cells), water: new Float32Array(cells), height: new Float32Array(cells), rain: new Float32Array(cells) };
  const S = 4;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const c = j * NX + i;
    for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
      const lat = -Math.PI / 2 + ((j + (b + 0.5) / S) * Math.PI) / NY, lon = (TAU * (i + (a + 0.5) / S)) / NX;
      const k = lookup(...directionOf(lat, lon));
      out.temp[c] += maps.temp[k] / 100 / (S * S);
      if (maps.swing) out.swing[c] += maps.swing[k] / 100 / (S * S);
      out.water[c] += (isWater(k) ? 1 : 0) / (S * S);
      out.height[c] += Math.max(0, maps.height[k]) / (S * S);
      out.rain[c] += maps.rain[k] / (S * S);
    }
  }
  return out;
}

// The last several hundred thousand years of a planet: the wobble of its orbit, ice ages, ice
// sheets, sea level and the biomes that move with them. It ends at the baked planet of today.
//
// The orbit's cycles are Earth's own (Berger 1978, first terms), laid over the planet's tilt.
// The world's ice volume follows summer sunlight (Imbrie and Imbrie 1980), and with it goes the
// global cooling (Tierney and others 2020). Ice sheets then grow or melt cell by cell.

import { cellOfDirection } from '../cubesphere.js';

const ARC = Math.PI / 180 / 3600, DEG = Math.PI / 180;
// Amplitude, turn in arc seconds a year, phase in degrees.
const TILT = [[-2462.2214466, 31.609974, 251.9025], [-857.3232075, 32.620504, 280.8325], [-629.3231835, 24.172203, 128.3057], [-414.2804924, 31.983787, 292.7252], [-311.7632587, 44.828336, 15.3747], [308.9408604, 30.973257, 263.7951]];
const SHAPE = [[0.01860798, 4.207205, 28.620089], [0.01627522, 7.346091, 193.788772], [-0.0130066, 17.857263, 308.307024], [0.00988829, 17.220546, 320.199637], [-0.003367, 16.846733, 279.376984], [0.00333077, 5.199079, 87.195], [-0.002354, 18.231076, 349.129677], [0.00140015, 26.216758, 128.443387]];
const TURN = [[7391.022589, 31.609974, 251.9025], [2555.1526947, 32.620504, 280.8325], [2022.7629188, 24.172203, 128.3057], [-1973.6517951, 0.636717, 348.1074], [1240.2321818, 31.983787, 292.7252], [953.8679112, 3.138886, 165.1686], [-931.7537108, 30.973257, 263.7951], [872.3795383, 44.828336, 15.3747]];

/** Earth's orbit t years from 1950: eccentricity, tilt in degrees, and where in its year it is nearest the Sun. */
export function orbitAt(t) {
  let h = 0, k = 0, tilt = 23.320556, turn = 50.439273 * ARC * t + 3.392506 * DEG;
  for (const [a, rate, phase] of SHAPE) { h += a * Math.sin(rate * ARC * t + phase * DEG); k += a * Math.cos(rate * ARC * t + phase * DEG); }
  for (const [a, rate, phase] of TILT) tilt += (a / 3600) * Math.cos(rate * ARC * t + phase * DEG);
  for (const [a, rate, phase] of TURN) turn += a * ARC * Math.sin(rate * ARC * t + phase * DEG);
  return { eccentricity: Math.hypot(h, k), tiltDeg: tilt, perihelion: Math.atan2(h, k) + turn + Math.PI };
}

/** Sunlight over one day at the top of the air at midsummer, W/m2. side is 1 for June in the north, -1 for December in the south. */
export function summerSun(orbit, latDeg = 65, side = 1, solar = 1361) {
  const lat = latDeg * DEG, tilt = orbit.tiltDeg * DEG, e = orbit.eccentricity;
  const near = (1 + side * e * Math.sin(orbit.perihelion)) / (1 - e * e), set = -Math.tan(lat) * Math.tan(tilt);
  const H = set <= -1 ? Math.PI : set >= 1 ? 0 : Math.acos(set);
  return (solar / Math.PI) * near * near * (H * Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.sin(H));
}

/** The world's ice, by the model of Imbrie and Imbrie 1980, for the last `years`: 0 today and 1 at the last glacial maximum, 21,000 years ago. */
export function iceVolume(years, step = 1000) {
  const lead = 150000, n = Math.round((years + lead) / step) + 1, sun = new Float64Array(n), y = new Float64Array(n);
  let mean = 0, spread = 0;
  for (let i = 0; i < n; i++) { sun[i] = summerSun(orbitAt((i - n + 1) * step)); mean += sun[i] / n; }
  for (let i = 0; i < n; i++) spread += (sun[i] - mean) ** 2 / n;
  spread = Math.sqrt(spread);
  // Ice melts four times as fast as it grows: b = 0.6 and a time of 17,000 years.
  for (let i = 1; i < n; i++) {
    const want = -(sun[i] - mean) / spread, rate = (want > y[i - 1] ? 1 - 0.6 : 1 + 0.6) / 17000;
    y[i] = y[i - 1] + (want - y[i - 1]) * (1 - Math.exp(-rate * step));
  }
  const now = y[n - 1], glacial = y[n - 1 - Math.round(21000 / step)], from = n - 1 - Math.round(years / step);
  // Today is already a warm spell, and the warmest of the others were only a degree or two warmer
  // (Past Interglacials Working Group 2016), so the curve is flattened below today.
  const ice = (v) => { const x = (v - now) / (glacial - now); return x < 0 ? 0.2 * x : x; };
  return Array.from({ length: n - from }, (_, i) => ({ year: (from + i - n + 1) * step, ice: ice(y[from + i]), sun: (sun[from + i] - mean) / spread }));
}

const COOLING = 6.1; // C, global mean at the last glacial maximum (Tierney and others 2020)
const MELT = 0.006;  // m of water for each degree day above freezing, between snow at 3 mm and ice at 8 mm (Braithwaite 1995)
const LAPSE = 6.5;   // C to the km

/** Degree days above freezing in a year whose months swing evenly about the mean. */
export function warmDays(mean, swing) {
  if (mean >= swing) return 365 * mean;
  if (mean <= -swing) return 0;
  const a = Math.acos(-mean / swing);
  return (365 / Math.PI) * (mean * a + swing * Math.sin(a));
}

/** The biome a climate brings, by the same rules the generator uses for open land. */
export function climateBiome(t, swing, mm, high) {
  const warmest = t + swing, coldest = t - swing, dry = 20 * Math.max(0, t) + 140;
  let kind;
  if (warmest < 0) kind = 1;
  else if (warmest < 10) kind = 2;
  else if (mm < dry * 0.5) kind = 6;
  else if (mm < dry) kind = 10;
  else if (coldest >= 18) kind = mm > 1500 ? 8 : 7;
  else if (coldest < -3 && t < 5) kind = 3;
  else kind = mm < dry * 1.6 ? (t >= 12 && mm < dry * 1.3 ? 17 : 5) : 4;
  if (high > 1800 && warmest < 18 && (kind === 2 || kind === 3 || kind === 4 || kind === 5 || kind === 10)) kind = 16;
  return kind;
}

/**
 * maps: a baked globe { height m, temp C x100, swing C x100, rain mm, biome }, n cells to a face edge.
 * Returns { side, frames: [{ year, ice, sun, cooling, seaDrop, iceShare }], biome, sheet } where biome and
 * sheet hold one byte for each cell of each frame, on a globe of `side` cells to a face edge. sheet is the
 * height of the ice in units of 20 m.
 */
export function deepHistory(maps, n, { radiusKm, years = 400000, side = Math.min(48, n), step = 1000 }) {
  const cells = 6 * side * side, block = n / side, S = Math.max(1, Math.round(block));
  const height = new Float32Array(cells), temp = new Float32Array(cells), swing = new Float32Array(cells), rain = new Float32Array(cells), area = new Float32Array(cells);
  const lat = new Float32Array(cells), sea = new Uint8Array(cells), today = new Uint8Array(cells), next = new Int32Array(cells * 4);
  const point = (face, u, v) => {
    const p = [[1, v, -u], [-1, v, u], [u, 1, -v], [u, -1, v], [u, v, 1], [-u, v, -1]][face], l = 1 / Math.hypot(...p);
    return [p[0] * l, p[1] * l, p[2] * l];
  };
  for (let f = 0, c = 0; f < 6; f++) for (let j = 0; j < side; j++) for (let i = 0; i < side; i++, c++) {
    const votes = new Map();
    for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
      const k = f * n * n + Math.min(n - 1, Math.floor((j + (b + 0.5) / S) * block)) * n + Math.min(n - 1, Math.floor((i + (a + 0.5) / S) * block));
      height[c] += maps.height[k] / (S * S); temp[c] += maps.temp[k] / 100 / (S * S); swing[c] += (maps.swing?.[k] ?? 0) / 100 / (S * S); rain[c] += maps.rain[k] / (S * S);
      votes.set(maps.biome[k], (votes.get(maps.biome[k]) ?? 0) + 1);
    }
    today[c] = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    sea[c] = height[c] <= 0 && (today[c] === 0 || today[c] === 1) ? 1 : 0;
    const u = ((i + 0.5) / side) * 2 - 1, v = ((j + 0.5) / side) * 2 - 1, d = point(f, u, v);
    lat[c] = Math.asin(d[1]); area[c] = (4 / (side * side)) * radiusKm * radiusKm / (1 + u * u + v * v) ** 1.5;
    const e = 2 / side;
    [[u + e, v], [u - e, v], [u, v + e], [u, v - e]].forEach(([a, b], k) => { next[c * 4 + k] = cellOfDirection(side, ...point(f, a, b)); });
  }
  const seaKm2 = area.reduce((s, a, c) => s + (sea[c] ? a : 0), 0), allKm2 = 4 * Math.PI * radiusKm * radiusKm, cellKm = Math.sqrt(allKm2 / cells);

  const lead = 40000, curve = iceVolume(years + lead, step), skip = Math.round(lead / step), total = curve.length - skip;
  const H = new Float32Array(cells), far = new Float32Array(cells), sheets = new Float32Array(total * cells), biomes = new Uint8Array(total * cells), frames = [], queue = new Int32Array(cells);
  for (let c = 0; c < cells; c++) if (!sea[c] && today[c] === 1) H[c] = 300;
  const cooled = (c, cooling) => cooling * (0.4 + 1.8 * Math.sin(lat[c]) ** 2);
  let drop = 0;
  curve.forEach((now, i) => {
    const cooling = COOLING * now.ice;
    for (let sub = 0; sub < 4; sub++) {
      // How far each cell lies inside the edge of its sheet, in cells.
      let head = 0, tail = 0;
      for (let c = 0; c < cells; c++) { far[c] = H[c] > 10 ? 1e9 : 0; if (!far[c]) queue[tail++] = c; }
      while (head < tail) { const c = queue[head++]; for (let k = 0; k < 4; k++) { const b = next[c * 4 + k]; if (far[b] > far[c] + 1) { far[b] = far[c] + 1; queue[tail++] = b; } } }
      const dt = step / 4;
      for (let c = 0; c < cells; c++) {
        // Ice sheets stand on land and on shelves the sea has left or that they can ground on.
        if (sea[c] && height[c] < -drop - 150) { H[c] = 0; continue; }
        const side0 = lat[c] >= 0 ? 1 : -1, high = Math.max(0, H[c]) / 1000;
        // Strong summer sun warms summers far from the equator, by about 5 C between the extremes.
        const t = temp[c] - cooled(c, cooling) - LAPSE * high, w = swing[c] + 1.3 * now.sun * side0 * Math.sin(lat[c]) ** 2;
        const mm = rain[c] * Math.exp(-0.03 * (temp[c] - t));
        const snowy = Math.max(0, Math.min(1, 0.5 - t / (2 * Math.max(w, 1))));
        const gain = (mm / 1000) * snowy - MELT * warmDays(t, Math.max(w, 0.1));
        let flow = 0;
        if (H[c] < 200) for (let k = 0; k < 4; k++) { const b = next[c * 4 + k]; if (H[b] > 700) flow = Math.max(flow, 0.6); }
        // Ice flows away under its own weight: a sheet stands no higher than 3.4 times the root of its width in metres (Vialov 1958).
        const most = far[c] > 1e8 ? 4000 : 3.4 * Math.sqrt(Math.max(1, far[c]) * cellKm * 1000 * 0.6);
        H[c] = Math.max(0, Math.min(Math.max(most, H[c] * 0.9), H[c] + (gain + flow) * dt));
      }
      let km3 = 0;
      for (let c = 0; c < cells; c++) if (H[c] > 0) km3 += (H[c] / 1000) * area[c];
      drop = seaKm2 > allKm2 * 0.02 ? Math.min(400, ((km3 * 0.917) / seaKm2) * 1000) : 0;
    }
    if (i < skip) return;
    const f = i - skip;
    sheets.set(H, f * cells);
    for (let c = 0; c < cells; c++) {
      const t = temp[c] - cooled(c, cooling);
      biomes[f * cells + c] = climateBiome(t, swing[c], rain[c] * Math.exp(-0.03 * (temp[c] - t)), height[c]);
    }
    frames.push({ year: now.year, ice: now.ice, sun: now.sun, cooling, seaDrop: drop, iceShare: 0 });
  });

  // Everything is measured against today, so the last frame is the baked planet itself.
  const end = (total - 1) * cells, base = frames[total - 1].seaDrop, sheet = new Uint8Array(total * cells), biome = new Uint8Array(total * cells);
  for (let f = 0; f < total; f++) {
    let iced = 0;
    for (let c = 0; c < cells; c++) {
      const o = f * cells + c, always = today[c] === 1, more = sheets[o] - (always ? 0 : sheets[end + c]);
      sheet[o] = always ? Math.max(1, Math.min(255, sheets[o] / 20)) : more > 60 ? Math.min(255, more / 20) : 0;
      if (sheet[o] && !sea[c]) iced += area[c];
      // A biome moves only where the climate has crossed into another one. Water and bare ground stay.
      const stays = biomes[o] === biomes[end + c] || today[c] === 0 || today[c] === 11 || today[c] === 9 || today[c] >= 18;
      biome[o] = sheet[o] ? 1 : stays ? today[c] : biomes[o];
    }
    frames[f].iceShare = iced / Math.max(1, allKm2 - seaKm2);
    frames[f].seaDrop -= base;
  }
  return { side, frames, biome, sheet, today, area, sea };
}

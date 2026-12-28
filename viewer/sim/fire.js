// How a grass or forest fire looks and moves between the squares the simulation knows.
//
// The simulation gives the hour the front reaches each 16 m square. Here that becomes a
// smooth field, with the speed of the front and the length of its flames, and a map of
// how far each place is from the flames.
//
// Flame length after Byram, "Combustion of forest fuels" (1959): 0.0775 I^0.46 metres for
// a front that gives off I kW per metre of its length. No drawing here: tests run it too.

/** Heat of burning plant matter, kJ per kg. */
export const HEAT = 18000;
/** Heat given off by a metre of fire front, kW, for fuel in kg/m2 and speed in m/s. */
export const intensity = (fuelKg, speed) => HEAT * fuelKg * speed;
/** Length of the flames in metres for a front of that intensity (Byram 1959). */
export const flameLength = (kWm) => 0.0775 * Math.max(0, kWm) ** 0.46;

/**
 * The front as a smooth field of nodes by nodes points over a patch, rows from north to south.
 * Four numbers a point: hour of arrival, share of the ground around it that burns, speed in m/s,
 * flame length in m. fuel(c) gives kg/m2 of a square.
 */
export function frontField({ when, side, sizeM, nodes, fuel }) {
  const cell = sizeM / side, data = new Float32Array(nodes * nodes * 4);
  // Speed of the front in each square, from how fast the hour of arrival grows across it.
  const speed = new Float32Array(side * side), long = new Float32Array(side * side);
  for (let c = 0; c < when.length; c++) {
    if (!Number.isFinite(when[c])) continue;
    const i = c % side, j = Math.floor(c / side);
    const slope = (a, b, d) => { const p = when[a], q = when[b]; return Number.isFinite(p) && Number.isFinite(q) ? (q - p) / d : 0; };
    const gx = slope(j * side + Math.max(0, i - 1), j * side + Math.min(side - 1, i + 1), 2 * cell), gz = slope(Math.max(0, j - 1) * side + i, Math.min(side - 1, j + 1) * side + i, 2 * cell);
    const hours = Math.hypot(gx, gz);
    speed[c] = Math.min(1.5, Math.max(0.03, hours > 0 ? 1 / (hours * 3600) : 0.1));
    long[c] = flameLength(intensity(fuel(c), speed[c]));
  }
  for (let n = 0; n < nodes; n++) for (let m = 0; m < nodes; m++) {
    const x = ((m + 0.5) / nodes) * side - 0.5, y = ((n + 0.5) / nodes) * side - 0.5, i0 = Math.floor(x), j0 = Math.floor(y);
    let w = 0, all = 0, t = 0, s = 0, l = 0;
    // A round weight two squares wide, so the front has no corners.
    for (let j = j0 - 1; j <= j0 + 2; j++) for (let i = i0 - 1; i <= i0 + 2; i++) {
      const k = Math.max(0, 1 - ((x - i) ** 2 + (y - j) ** 2) / 4) ** 2;
      all += k;
      if (i < 0 || j < 0 || i >= side || j >= side) continue;
      const c = j * side + i;
      if (!Number.isFinite(when[c])) continue;
      w += k; t += k * when[c]; s += k * speed[c]; l += k * long[c];
    }
    data.set(w > 0 ? [t / w, w / all, s / w, l / w] : [1e6, 0, 0.1, 0], (n * nodes + m) * 4);
  }
  return data;
}

/**
 * Distance in metres from each square to the nearest burning one, and the squares burning now.
 * A square burns from when the front enters it until the last of it has burnt out.
 */
export function nearFront({ when, side, sizeM, hours, lasts, out = new Float32Array(side * side) }) {
  const cell = sizeM / side, burning = [], D = Math.SQRT2;
  const crossing = 0.03;
  for (let c = 0; c < when.length; c++) {
    const age = hours - when[c];
    if (age > -crossing && age < lasts + crossing) { out[c] = 0; burning.push(c); } else out[c] = 1e6;
  }
  if (burning.length) {
    const at = (i, j) => (i < 0 || j < 0 || i >= side || j >= side ? 1e6 : out[j * side + i]);
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) { const c = j * side + i; out[c] = Math.min(out[c], at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + D, at(i + 1, j - 1) + D); }
    for (let j = side - 1; j >= 0; j--) for (let i = side - 1; i >= 0; i--) { const c = j * side + i; out[c] = Math.min(out[c], at(i + 1, j) + 1, at(i, j + 1) + 1, at(i + 1, j + 1) + D, at(i - 1, j + 1) + D); }
  }
  for (let c = 0; c < out.length; c++) out[c] = Math.min(1e4, out[c] * cell);
  return { distance: out, burning };
}

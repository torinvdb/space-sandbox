// Magnetic field of a rocky world and where its aurora sits.
//
// The dipole comes from the convection-driven dynamo scaling of Olson and
// Christensen, "Dipole Moment Scaling for Convection-Driven Planetary Dynamos"
// (2006), taken relative to Earth with the same heat flow out of the core. Slow
// spin breaks the field up, so its dipole fades. The field holds off the star's
// wind at a distance that goes as (B^2 / pressure)^(1/6), and the aurora falls on
// the ring where field lines reach that far. See REFERENCES.md.

const EARTH = { coreKm: 3480, coreDensity: 10900, radiusKm: 6371 };

/**
 * core: outer radius of the iron core in km and its mean density in kg/m^3.
 * Returns the dipole moment (Earth 1), field at the equator in microtesla and the
 * latitude of the aurora ring in radians from the magnetic equator.
 */
export function magneticField({ coreKm, coreDensity, radiusKm, dayHours, aAu = 1, windStrength = 1 }) {
  if (!(coreKm > 0) || !(dayHours > 0)) return { moment: 0, equatorMicrotesla: 0, ovalLat: Math.PI / 2 };
  // Local Rossby number, about 0.09 for Earth. Past about 0.12 the dipole gives way to a patchy field.
  const rossby = 0.09 * (dayHours / 24) ** (7 / 6);
  const dipolar = 1 / (1 + (rossby / 0.2) ** 4) / (1 / (1 + (0.09 / 0.2) ** 4));
  const moment = Math.sqrt(coreDensity / EARTH.coreDensity) * (coreKm / EARTH.coreKm) ** (10 / 3) * dipolar;
  const field = moment * (EARTH.radiusKm / radiusKm) ** 3;
  const standoff = 10 * (field * field * aAu * aAu / windStrength) ** (1 / 6);
  const shell = Math.max(1.05, 0.65 * standoff);
  return { moment, equatorMicrotesla: 31 * field, standoffRadii: standoff, ovalLat: Math.acos(1 / Math.sqrt(shell)) };
}

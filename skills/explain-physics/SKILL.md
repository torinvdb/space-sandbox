---
name: explain-physics
description: Read a body's physics from the baked files and explain it in plain numbers, with the model's limits. Use when someone asks why a world has its gravity, density, air, sea or make-up, or how real the physics is.
---

# Explain the physics

Goal: answers that quote the baked numbers and say where they come from.

## Where the numbers are

For a world in a system, everything is in `out/<system>/system.json`, in the body's entry under `bodies`:

| Key | Holds |
| --- | --- |
| `massEarth`, `radiusKm` | Mass in Earths, radius in km |
| `orbit` | `a` in AU, `e`, inclination and angles in degrees |
| `equilibriumK`, `surfaceK` | Temperature without and with greenhouse warming |
| `composition.bulk` | Mass shares of iron, rock, water and gas |
| `composition.elements` | Element mass shares, largest first, as `[symbol, share]` |
| `composition.interior` | `density` in kg/m³, `gravity` in m/s², `escapeKms`, `centralPressureGPa`, `inertiaFactor`, and `layers` from the centre out |
| `composition.atmosphere` | `exobaseK`, and the gases `kept` and `lost` to space |
| `composition.air` | Main gases of the air as `[formula, share]` |
| `composition.waterLayerKm` | Depth of all surface water spread evenly |
| `composition.formed`, `notes` | Where it formed relative to the frost line, and anything unusual |

For a single planet, `out/<id>/metrics.json` has the surface numbers: sea share, heights, temperature, rain, biomes and sea floor. The studio shows the same physics for any recipe.

## How to answer

1. Quote the number and its unit from the file. Compare it with Earth: 1 Earth mass, 6371 km, 5514 kg/m³, 9.81 m/s², 11.2 km/s escape speed, 0.33 moment of inertia factor.
2. Explain the cause with the model's steps:
   - Iron share comes from the star's iron to magnesium ratio, scaled by `metallicity`.
   - Water depends on where it formed: a trace inside the frost line, 30 to 50 percent beyond it.
   - Radius and density come from solving hydrostatic equilibrium through the layers with measured equations of state. Rock and ice change phase with pressure.
   - A gas stays if escape speed is at least six times its thermal speed at the exobase.
   - A giant's heavy element mass follows the measured mass relation. Rings sit inside the Roche limit.
3. For an element, the periodic table data is in `src/core/elements.ts`, with its sources in the file header.
4. For ice ages, run `space-sandbox history <planet dir>` and read `history.json`: temperature, ice and sea level every thousand years.
5. For a what-if, change one thing with `edits` (`skills/build-star-system`), bake, and compare the two entries.

## How real it is

Say it plainly: published physics with documented simplifications, not an exact simulation. The test `test/physics.test.ts` checks Earth, Venus, Mars, Mercury, the Moon and Ganymede within 3.5 percent of their real radii. Every simplification is in `docs/roadmap.md` and every relation is cited in `REFERENCES.md`. Quote the relevant line from `docs/roadmap.md` when a question touches a limit.

## Rules

- Never state a number you did not read from a file or compute from one. Show the arithmetic for anything derived.
- Do not claim a result is exact or one to one with reality.

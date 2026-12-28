---
name: build-star-system
description: Write, bake and check a star system recipe, then change single bodies with edits. Use when someone asks for a star system, a sun, orbits, moons or a change to one body in a system.
---

# Build a star system

Goal: a system recipe that validates, bakes, and gives the star and bodies the brief asks for.

## Steps

1. Run `space-sandbox new <id> --system`. It writes `<id>.json` with every field. Or copy `recipes/sunlike.json` or `recipes/red-dwarf.json`.
2. Set fields from the brief using the table below. Leave the rest at their defaults so the seed decides.
3. Run `space-sandbox validate <id>.json`. Fix every reported problem.
4. Run `space-sandbox bake <id>.json`. Output goes to `out/<id>/`: `system.json` and one planet folder per rocky world in `worlds/<body>/`. A first look at bodies is fine at the default `--size 128`. Use `--size 256` for close views.
5. Read `out/<id>/system.json` and check it against the brief:
   - `star`: `massSun`, `temperatureK`, `spectralClass`, `luminosity`.
   - `zones`: `habitableInner`, `habitableOuter` and `frostLine`, in AU.
   - Each entry in `bodies`: `kind` (rocky, ice giant, gas giant), `orbit.a` in AU, `massEarth`, `radiusKm`, `surfaceK`, `atmosphere`, `rings`, and `parent` (`star` for planets, a planet id for moons).
   - `comets`: `perihelionAu` and `crosses`, the planet that gets its meteor showers. `belts`: `innerAu`, `outerAu` and `resonances`. `space-sandbox events <id>` lists the dates.
6. To change one body, add it to `edits` and bake again. Change one thing at a time.
7. Review rocky worlds with `skills/review-planet`, using the folder `out/<id>/worlds/<body>`.
8. Show it: `space-sandbox view`, then `system.html?system=<id>`, or take a picture with `skills/take-pictures`.

## Recipe fields

| The brief says | Field | Value |
| --- | --- | --- |
| A Sun-like star | `starMass` | 1 |
| A red dwarf | `starMass` | 0.1 to 0.5 |
| A hot blue-white star | `starMass` | 2 to 8 |
| A black hole at the centre | `centre`, `starMass` | `black hole`, 3 to 40 |
| Two suns, planets round both | `companion` | `close` |
| A far second star | `companion` | `wide` |
| Let the seed pick the star | `starMass` | 0 |
| A set number of planets | `planets` | 1 to 12. 0 lets the seed pick 5 to 9 |
| Many moons, or none | `moons` | 2 for twice the usual, 0 for none |
| A world with liquid water | `habitable` | true (the default) |
| Metal-rich star, iron-heavy worlds, more giants | `metallicity` | 0.2 to 0.5 |
| Many comets, or none | `comets` | 6 to 8, or 0 |
| Thick belts, or none | `belts` | 1.5 to 2, or 0 |
| Old metal-poor star, fewer giants | `metallicity` | -1 to -0.3 |
| Same kind of system, different layout | `seed` | any new text |

## Edits

`edits` maps a body id to changes. Planets are `b` to `m` outward from the star. Moons are the planet id and a number: `c1` is the first moon of `c`.

```json
"edits": {
  "d": { "massEarth": 2.5, "water": 0.3 },
  "e": { "a": 1.2, "e": 0.1 },
  "c1": { "axialTiltDeg": 40 }
}
```

| Field | Range | Effect |
| --- | --- | --- |
| `massEarth` | 0.001 to 5000 | At 10 or more a rocky world becomes a giant |
| `iron` | 0.01 to 0.9 | Iron core share of the mass |
| `water` | 0 to 0.8 | Water and ice share. `iron + water` at most 0.98 |
| `a` | up to 1000 | Orbit size in AU. Spacing to neighbours is not checked |
| `e` | 0 to 0.9 | Eccentricity |
| `axialTiltDeg` | 0 to 180 | Over 90 spins backwards |

After an edit, radius, density, gravity, air and the world's own planet recipe are solved again. Check the body in `system.json` after the bake.

## Rules

- Body ids depend on the seed and planet count. Read them from `system.json` before writing edits.
- An orbit moved with `a` can cross a neighbour's. Check the `orbit.a` values of the bodies on each side and warn if they come within a few percent.
- Gravity mode in the viewer integrates the real N-body problem, so an unstable edit shows as bodies being thrown out. That is a result, not a bug.
- The schema is `schema/system.schema.json`. Never invent a field.

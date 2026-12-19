---
name: concept-to-recipe
description: Turn a written planet concept or reference pictures into a valid recipe file for space-sandbox. Use when someone describes a world and wants it generated.
---

# Concept to recipe

Goal: a recipe that validates, bakes, and matches the brief by the numbers.

## Steps

1. Read the brief. Pull out what it says about sea cover, heat, rain, air, age of the land and size. Do not ask about anything you can reasonably infer.
2. Copy the nearest example from `recipes/` to `recipes/<id>.json`. Put the brief in `description`. Pick a fresh `seed`.
3. Set fields from the table below. Leave the rest at their defaults.
4. Run `npm run sandbox -- validate recipes/<id>.json`. Fix every reported problem.
5. Run `npm run sandbox -- bake recipes/<id>.json`.
6. Review with the `review-planet` skill. Change one field at a time and bake again until it passes.
7. Report the recipe path, each assumption you made, and which review checks passed.

## From words to fields

| The brief says | Field | Typical values |
| --- | --- | --- |
| Water world, archipelago | `oceanFraction` | 0.85 to 0.95 |
| Earth-like seas | `oceanFraction` | 0.6 to 0.75 |
| Dry, few seas | `oceanFraction` | 0.05 to 0.3 |
| No water at all | `oceanFraction` | 0 |
| Airless moon, vacuum | `atmosphere` `none`, `oceanFraction` 0, `wetness` 0 | |
| Thin air, Mars-like | `atmosphere` `thin` | |
| Dense, heavy air | `atmosphere` `thick` | |
| Frozen | `equatorTempC`, `poleTempC` | 5 and -70 |
| Temperate | `equatorTempC`, `poleTempC` | 28 and -30 |
| Scorching | `equatorTempC`, `poleTempC` | 50 and 10 |
| Jungle, humid | `wetness` | 0.7 to 1 |
| Arid | `wetness` | 0 to 0.15 |
| Young, jagged, volcanic | `age` 0 to 0.2, `reliefKm` 8 to 12 | |
| Ancient, worn, flat | `age` 0.8 to 1, `reliefKm` 3 to 5 | |
| One supercontinent | `plates` 4 to 7, `continentalShare` 0.3 | |
| Many small continents | `plates` 20 to 30 | |
| Small moon | `radiusKm` | 500 to 2500 |
| Cratered, battered | `craters` | 0.5 to 1 on airless worlds, up to 0.2 with thin air |
| Harsh seasons | `axialTiltDeg` | 35 to 60 |
| No seasons | `axialTiltDeg` | 0 to 5 |

## Rules

- A seed changes the layout, not the character. If the layout is wrong but the climate is right, change only the seed.
- A world with `atmosphere` `none` cannot have a sea. The validator rejects it.
- Never invent a field. Unknown fields are rejected.

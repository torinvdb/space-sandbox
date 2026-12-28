---
name: review-ground
description: Bake a patch of ground on a baked planet and judge it from numbers, its map sheet and ground pictures. Use after review-planet, when the task is about what a place looks like on foot.
---

# Review a patch of ground

## Steps

1. Pick the place. Use `space-sandbox region <planet dir> --biome "<biome>"` for a typical spot, or `--lat` and `--lon` for an exact one. For a kind of country use `--landform "<name>"` (volcano, canyon, glacial valley, fjord, dune field, river plain, delta, ...). For an open shore add `--coast`. For the sea floor use `--seabed "<kind>"`. Biome and seabed names are in the planet's `manifest.json`, and `landformShare` in `metrics.json` lists the landforms it has.
2. Read the JSON it prints. `setting` is what the globe handed down: height, relief, rain, temperature, biome, and the river's catchment in square kilometres. `numbers` is what was built.
3. Check the numbers against the brief.

| Number | Read it as |
| --- | --- |
| `reliefM` | Height range inside the patch. Under 40 is flat country, over 400 is mountain |
| `waterShare` | Share of the patch under water. A river valley is near 0.02, a lake shore far more |
| `steepShare` | Share too steep for soil. Cliffs and scree |
| `covers` | Share of each ground cover. It should match the biome |
| `treesPerHectare` | Closed forest is roughly 150 to 300. Savanna is under 20 |
| `plants` | Count of each kind. A kind that should be there and is missing is a finding |

4. Look at `sheet.png` in the patch folder if you can see images. Left: cover, water and every plant as a dot. Right: bare relief, contour lines and streams. Streams should branch like veins and reach the river. Straight ruled lines are a fault.
5. Take pictures: `space-sandbox shot <planet dir> --region <name> --out <file.png>`. Take at least one at eye height (`--h 1.8`), one from above (`--h 150 --pitch -20`), and one in other weather (`--rain 80 --clouds 100`) if weather matters. Move with `--x` and `--z` in metres from the centre, and turn with `--yaw`.
6. To see how the plants and animals fare over time, run `space-sandbox life <planet dir> --region <name> --years 200` and read `life.json` beside `region.json`. Add `--years 200` to `shot` to picture the same place after that time.
7. Report findings as a list: what was asked, what the numbers and pictures show, and what to change. Change the recipe or the place, bake again, and compare.

## Rules

- Never claim a look you have not checked. If you cannot see images, say so and report numbers only.
- A patch depends on its planet. If the setting is wrong (too dry, too cold, no river), fix the recipe and bake the planet again before the patch.

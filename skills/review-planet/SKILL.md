---
name: review-planet
description: Review a baked planet against its brief using the numbers file and the check sheet, and name what to change. Use after every bake and before calling a planet done.
---

# Review a planet

Never call a planet done from the recipe alone. Review the baked result.

## Steps

1. Run `npm run sandbox -- verify out/<id>`. It must print `"ok": true`. If not, stop and report a determinism problem.
2. Read `out/<id>/metrics.json` and run the number checks below.
3. If you can see images, open `out/<id>/sheet.png` and run the picture checks. If you cannot, say so in the report and rely on the numbers.
4. Report each check as pass or fail with the value you saw. For each fail, name one recipe field to change and the direction.

## Number checks

| Check | Pass when |
| --- | --- |
| Sea cover | `1 - landFraction` is within 0.01 of the recipe's `oceanFraction` |
| Tallest land | `heightM.max` is between 0.3 and 1.5 times `reliefKm` in metres |
| Land is not all lowland or all peaks | `landHeightPercentilesM.p50` is below half of `p99` |
| Heat matches the brief | `tempC.mean` suits the brief's words (frozen below -10, temperate 0 to 20, hot above 25) |
| Biomes match the brief | The largest land biomes in `biomeShare` are the ones the brief describes |
| No single plate dominates | `plates.largestShare` is below 0.45 |
| Rivers exist on a wet world | `water.largestBasinKm2` is above 500000 on an Earth-sized world with rain |
| Landforms are varied | On an Earth-like world `landformShare` has no single class above 0.4, and `mountains`, `river plain` and `delta` are above 0 |
| Land masses match the brief | `regions` lists the continents the brief asks for, with fitting biomes and heat |

## Picture checks

The sheet has a flat map on top, then the globe from front and back, then rainfall and temperature, then height and land masses, then landforms and shaded relief. For a lit view with air and clouds, run `npm run sandbox -- shot out/<id> --out out/<id>/view.png`.

| Check | Pass when |
| --- | --- |
| Continents read as continents | Land forms a few large masses with irregular coasts, not confetti and not one blob |
| Mountains sit in belts | Bright ridges in the height map run in lines, mostly near plate edges |
| Colour matches the brief | The globe's overall colour is what the brief would look like from space |
| No grid shows | No straight lines or squares that follow the six cube faces |

## What to change

| Problem | Change |
| --- | --- |
| Too much or too little sea | `oceanFraction` |
| Land is confetti | Fewer `plates`, higher `continentalShare` |
| One blob of land | More `plates` |
| Mountains too low or too tall | `reliefKm`, then `age` |
| Too much ice | Raise `poleTempC` |
| Too much desert | Raise `wetness` |
| Seasons too mild or too harsh | `axialTiltDeg` |
| Wants craters | `craters`, and thin or no air so they last |
| Right character, wrong layout | Change only `seed` |

# Commands

| Command | What it does |
| --- | --- |
| `doctor` | Checks Node, files, write access, a test bake, the viewer port and Playwright |
| `demo` | Bakes the Sun-like system and ground on its temperate world, then serves the viewer |
| `new <id> [--system]` | Writes `<id>.json` with every field at its default |
| `validate <recipe>` | Checks a recipe and lists the fields left at their defaults |
| `bake <recipe> [--size n] [--out dir] [--no-sheet]` | Bakes a planet, or a system and all its rocky worlds |
| `measure <planet>` | Prints the numbers for a baked planet |
| `sheet <planet>` | Renders the check sheet again |
| `verify <planet>` | Bakes again and compares every map hash with the stored ones |
| `region <planet> --biome <name>` | Bakes a patch of ground at a typical spot in that biome |
| `region <planet> --landform <name>` | Bakes the clearest case of a landform: `volcano`, `canyon`, `glacial valley`, `fjord`, `dune field`, `river plain`, `delta`, ... |
| `region <planet> --seabed <name>` | Bakes a patch of sea floor of that kind: `coral reef`, `kelp forest`, `seagrass meadow`, `continental shelf`, ... |
| `region <planet> --lat <deg> --lon <deg>` | Bakes a patch of ground at an exact spot |
| `life <planet> --region <name>` | Lets the plants and animals of a patch live on for `--years`, with `--warming` in C, and writes `life.json` |
| `history <planet>` | Works out the ice ages of the last 400,000 years and writes `history.json` |
| `region <planet> --coast` | Bakes a stretch of open shore. Add `--biome` or `--seabed` to choose which |
| `creature [file] [--like animal] [--random seed]` | Makes, changes, evolves or places a creature |
| `events <system> [--from y] [--to y]` | Lists comets at their closest and meteor showers, by date |
| `view [dir] [--port n] [--host addr]` | Serves the studio and viewers for everything under `dir` (default `out`) |
| `shot <target> --out file.png` | Renders a viewer picture with no window (hardware WebGPU by default, `--cpu` for SwiftShader) |
| `film <storyboard.json> [--preview]` | Directs a multi-shot 1080p60 trailer with hardware WebGPU, ambient audio and animated logo outro |

`<recipe>` is a file or an example. Systems: `sunlike`, `red-dwarf`, `black-hole`, `two-suns`. Planets: `airless`, `desert`, `ice`, `lava`, `ocean`, `temperate`, `volcanic`.

`<planet>` is a baked folder, a planet id under `out/`, or `<system>/<body>` such as `sunlike/f`.

`space-sandbox help` lists every option.

## Results and errors

Commands print JSON. A failure prints an error and a fix:

```
{"ok":false,"error":"No recipe file or example named \"nope\".","fix":"Examples: airless, desert, ice, lava, ocean, red-dwarf, sunlike, temperate, volcanic. Or write one with: space-sandbox new nope"}
```

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | A check failed (`verify`, `doctor`, a biome missing from the planet) |
| 2 | Bad input |

## Pictures

`shot` and `film` need Playwright. Install it once:

```
npm install --no-save playwright
npx playwright install chromium
```

They use your graphics card. Add `--cpu` to render without one.

```
space-sandbox shot sunlike --out system.png --focus h --dist 0.02
space-sandbox shot sunlike/f --out planet.png --clouds 60
space-sandbox shot temperate --region temperate-forest --out ground.png --h 1.8
space-sandbox shot temperate --region coral-reef --out reef.png --h -1.2 --pitch -18
space-sandbox shot temperate --region vent-field --out vents.png
space-sandbox shot temperate --region grassland --out night.png --hour 21.5
space-sandbox shot temperate --region grassland --out wind.png --wind 70 --frames 48 --fps 12
space-sandbox shot deep-space --out galaxy.png --ly 120000
```

## Trailers

`film` turns a storyboard into a video with sound and the logo at the end. It needs FFmpeg. `--preview` makes one sheet with a picture of every shot.

```
space-sandbox film trailers/space-sandbox-trailer.json --preview
space-sandbox film trailers/space-sandbox-trailer.json
```

## Output files

```
out/<planet>/
  recipe.json        the recipe with defaults filled in
  manifest.json      resolution, map formats, SHA-256 of every map
  metrics.json       the numbers
  sheet.png          the check sheet
  globe/*.i16|u16|u8 raw maps: height, temp, swing, rain, biome, plate, flow, region, seabed
  regions/<name>/    baked ground patches: region.json, height, water, moisture, cover, plants, sheet.png
  creatures/<role>.json   creatures placed on the planet: grazer, heavy, hunter, flyer, swimmer

out/<system>/
  system.json        star, bodies, orbits, rings, habitable zone
  worlds/<body>/     one planet folder, as above, for each rocky world

out/.studio/
  recipes/           recipes made in the studio
  preview/           quick low resolution bakes for previews
```

Map formats are described at the top of `src/store.ts` and `src/regionstore.ts`. `verify` bakes a planet again and compares every map with the hashes in its manifest.

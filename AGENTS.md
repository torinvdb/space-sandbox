# Working on space-sandbox

Instructions for any coding agent, and a fair summary for people.

## Using it

If you were pointed here to use the tool rather than change it, start with `skills/get-started/SKILL.md`. It installs, runs `doctor`, bakes the demo and opens the viewer.

| Skill | Use it to |
| --- | --- |
| `skills/get-started` | Install, check the machine, bake the demo, open the viewers |
| `skills/concept-to-recipe` | Turn a description of a planet into a recipe and bake it |
| `skills/build-star-system` | Write and bake a star system, change single bodies with `edits` |
| `skills/review-planet` | Check a baked planet against its brief |
| `skills/review-ground` | Bake and check a patch of ground or sea floor |
| `skills/make-creature` | Make a creature, fit it to a planet and place it there |
| `skills/take-pictures` | Save pictures and clips with no browser window |
| `skills/explain-physics` | Explain gravity, density, air and make-up from the baked numbers |

Skills are plain SKILL.md files. `.agents/skills` and `.claude/skills` link to `skills/` so tools that look in those folders find them.

## Commands

| Command | What it does |
| --- | --- |
| `npm run sandbox -- doctor` | Check the machine. Run this first when something fails |
| `npm test` | Unit and command line tests, including the determinism checks |
| `npm run typecheck` | TypeScript, no emit |
| `npm run sandbox -- bake recipes/temperate.json` | Bake an example planet into `out/` |
| `npm run sandbox -- events sunlike` | List a baked system's comets and meteor showers by date |
| `npm run sandbox -- region out/temperate --biome "temperate forest"` | Bake a patch of ground on it |
| `npm run sandbox -- creature --like wolf --out wolf.json` | Make a creature file |

There is no build step in development. Node runs the TypeScript sources directly, so use only erasable syntax: no enums, no namespaces, no parameter properties. `npm run build` compiles `src/` to `dist/` for the installed `space-sandbox` command and runs on install. Code that finds bundled files does so relative to `import.meta.url` one level up, which works from both `src/` and `dist/`.

## Rules that keep the project what it is

- Clean room. Never copy code, shaders or constants from a closed project. Every new technique cites a paper or a permissively licensed source in `REFERENCES.md`. Never use GPL code as a source.
- No paid or hosted services. No network calls at run time. Bundled assets are CC0 only, with a licence record.
- No vendor lock. Nothing in code, skills or docs may require a particular AI model or tool.
- Determinism. Files under `src/core/` may use only `+ - * /`, `Math.sqrt`, `floor`, `abs`, `min`, `max`, `round` and integer maths. No `sin`, `cos`, `pow`, `exp`, `log` or `Math.random`. Stored maps are integers. Display and report code (`src/render/`, `src/report/`, `viewer/`) is free of this rule.
- The command line is the interface. A new capability is a command or an option that reads and writes plain files, with JSON on standard output. The studio (`src/studio.ts`, `viewer/studio.*`) runs bakes by calling the command line; it must not grow a second way to bake.
- Physics claims need a test against a real body or a published number. Every simplification goes in `docs/roadmap.md`.
- Every error goes through `fail(error, fix)` in `src/cli.ts` and names the next step. Exit 1 for a failed check, 2 for bad input.
- If a change alters baked output on purpose, update the recorded hash in `test/globe.test.ts` and say so in the change description.

## Reviewing a planet

Never judge a planet from the recipe alone. Bake it, then read `metrics.json`, and look at `sheet.png` if you can see images. For the lit view with air and clouds, use `space-sandbox shot`. Follow `skills/review-planet/SKILL.md`.

A patch of ground is reviewed the same way: read the `numbers` in its `region.json`, look at its `sheet.png` (cover and plants on the left, bare relief with contours and streams on the right), and take ground pictures with `space-sandbox shot <dir> --region <name>`. Follow `skills/review-ground/SKILL.md`.

## Layout

| Path | Holds |
| --- | --- |
| `src/recipe.ts` | Planet recipe fields, defaults, validation |
| `src/core/system.ts` | Star systems: the star, orbits, moons, rings, hand edits, and a planet recipe for each rocky world |
| `src/core/smallbodies.ts` | Comets and belts of a star system |
| `src/core/interior.ts` | Interior solver: equations of state, phases, hydrostatic layers |
| `src/core/composition.ts` | Bulk make-up, elements, air from escape speed, giant heavy elements, Roche limit |
| `src/core/elements.ts` | Periodic table data from the sources in its header. Change it only from a source |
| `src/core/` | Deterministic generation: the globe, `region.ts` and `plants.ts` for a patch of ground, and `landforms.ts`, `rills.ts`, `glacier.ts`, `ice.ts`, `dunes.ts` and `meander.ts` for its landforms, `country.ts` for the land around it out to the horizon |
| `src/creature.ts` | Creature files, what a planet asks of its animals, and placing them |
| `src/regionstore.ts` | On-disk format of a baked patch |
| `src/render/` | Check sheet and PNG writer |
| `src/report/` | The numbers file |
| `src/serve.ts` | Local server for the viewer |
| `src/studio.ts` | Studio API under `/api/studio/`: library, previews, physics, holo maps, background bakes, delete |
| `viewer/` | The browser viewers: plain WebGPU and WGSL, no libraries. `studio.html` is the studio served at `/`, `holo.js` its holo table (Canvas 2D, so it also renders in headless screenshots), `hud.css` the look shared by the full-screen viewers, `system.html` is the star system, `index.html` the planet, `ground.html` the ground, `sim/` the orbit, comet, meteor and black hole maths shared with the tests and the command line, `deepspace.js` comets, belts and black holes, `timeline.js` the time bar, `creature.html` the creature maker, `sim/genome.js` the traits, weight, speed and fitness of a creature, `sim/gait.js` its skeleton and movement, `flesh.js`, `hide.js` and `trims.js` its muscle, skin and parts, `roamers.js` placed flyers and swimmers, `surf.js` and `sim/shore.js` waves on a coast, `eye.js` exposure, glare and tone, `flora.js` the plant and sea life models with `undergrowth.js` (ferns, moss, ivy) and `sealife.js` (larger sea animals and reef fish), `flocks.js` birds and schools, `country.js` the land past a patch, `mesh.js` shares model corners before they go to the card, `crag.js` the broken rock of cliffs, `cloud-noise.js` the cloud volumes, `water-sim.js` the moving water, `weather.js` wind, waves and currents from the weather sliders, `sim/air.js` sky physics, `sim/globalweather.js` the global weather, `sim/magnetic.js` fields and aurora rings, `*-gpu.js` their textures and shader chunks, `localweather.js` the weather over one patch, `sound.js` wind, rain, surf and thunder |
| `viewer/scenes.js`, `viewer/embed.js` | How the studio keeps one viewer on screen while the next loads over it, and what each viewer offers the studio as `window.__view`. `viewer/sim/flight.js` holds the camera paths |
| `viewer/inspector.js`, `viewer/palette.js`, `viewer/camera.js` | Copies of a viewer's controls in the side panel, the command palette, camera mode |
| `viewer/life.js`, `viewer/life-worker.js`, `viewer/beasts.js`, `viewer/era.js` | The living ground, its worker, the grazers and predators, and the ice ages on the globe |
| `viewer/sim/herd.js`, `viewer/sim/gait.js`, `viewer/sim/surface.js` | How grazers and predators near the eye behave, how they walk, and the skin over their bones |
| `viewer/sim/anatomy.js` | Outlines of trunks, necks, heads and legs for each build of animal |
| `viewer/logo.js`, `viewer/mark.svg` | The animated logo, drawn with WebGL 2, and its small still version |
| `viewer/materials.js` | Close-up ground, bark and wood tiles, drawn on the graphics card at start |
| `viewer/sim/bend.js` | Grass that gives way to the viewer and to animals |
| `viewer/decay.js`, `viewer/sealife.js` | Models of logs, stumps, mushrooms and saplings; rays, sharks, turtles and sea floor animals |
| `viewer/flocks.js`, `viewer/sim/flock.js` | Birds and schooling fish: models, and how they move together |
| `viewer/roamers.js`, `viewer/sim/roam.js`, `viewer/sim/parties.js` | Placed flyers and swimmers: drawing them, what a party does from moment to moment, and how whole populations feed, breed and die |
| `viewer/wildfire.js`, `viewer/sim/fire.js` | Flames, smoke and embers, and the maths of a fire front |
| `viewer/spider.js`, `viewer/web.js`, `viewer/sim/orbweb.js` | A spider on its web with dew, and the lens blur for pictures this close |
| `viewer/cosmos.html`, `viewer/cosmos.js`, `viewer/sim/universe.js` | Deep space: from the nearest stars to the galaxy and the galaxies beyond |
| `src/core/companion.ts`, `viewer/sim/starlight.js` | Second stars: stable orbits and light; their place in a planet's sky |
| `src/life.ts` | The `life` and `history` commands: they run `viewer/sim/ecosystem.js` and `viewer/sim/deeptime.js` on baked files |
| `viewer/sim/` | Simulations with no drawing, shared by the viewers, the command line and the tests: orbits, air, weather, small bodies, forest, fire, wildlife and ice ages |
| `src/store.ts` | On-disk format of a baked planet |
| `src/cli.ts` | The command line tool |
| `src/doctor.ts` | The `doctor` checks |
| `test/` | `globe.test.ts` for generation, `system.test.ts` for systems and orbits, `pairs.test.ts` for systems with two stars, `beasts.test.ts` and `flock.test.ts` for animals that move, `creature.test.ts` for made creatures, `coast.test.ts` and `shore.test.ts` for coasts and their waves, `ranges.test.ts` for mountains, `fire.test.ts` for flames, `rills.test.ts` for gullies, `ice.test.ts` for glaciers, `orbweb.test.ts` for the web, `universe.test.ts` for deep space, `bend.test.ts` for trodden grass, `deepspace.test.ts` for comets, belts, meteors and black holes, `cli.test.ts` for the commands, `air.test.ts` and `globalweather.test.ts` for sky, magnetic fields and weather, `physics.test.ts` for interiors against real planets, `landscape.test.ts` for landforms, `life.test.ts` and `deeptime.test.ts` for living worlds, `studio.test.ts` for the studio API |
| `recipes/` | Example planets and systems |
| `skills/` | Agent skills |

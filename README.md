<p align="center">
  <img src="docs/logo.png" alt="Space Sandbox" width="100%">
</p>

# space-sandbox

Generate star systems and planets from short JSON recipes, or build them in the browser studio. Each rocky world's size, density and gravity come from what it is made of, solved layer by layer. Watch the system run on real orbits or full N-body gravity, fly down to any rocky world, then bake a few kilometres of ground or sea floor on it and walk, fly or dive around.

Runs on your own machine. No account, key, network call or paid service. Every step is a command that reads and writes plain files, so a person, a script or an AI agent can drive it.

## Trailer

[![Watch the Space Sandbox trailer](docs/trailer-poster.png)](docs/space-sandbox-trailer.mp4)

[Watch `space-sandbox-trailer.mp4`](docs/space-sandbox-trailer.mp4) — rendered in real time from the WebGPU viewers via `space-sandbox film trailers/space-sandbox-trailer.json`. Vector logo source: [docs/logo.svg](docs/logo.svg).

![A Sun-like system in the system viewer](docs/system.png)

![Its temperate world from orbit](docs/orbit.png)

![A coral reef on that world](docs/reef.png)

![The creature maker](docs/creatures.png)

![A comet with its gas and dust tails](docs/comet.png)

![A black hole and its gas disc, bending the light behind them](docs/black-hole.png)

## Quick start

Needs Node 22 or newer.

```
npx github:torinvdb/space-sandbox demo
```

This bakes the `sunlike` example system, every rocky world in it, and a patch of ground on its temperate world (about 45 seconds). Then it starts the viewer and prints the studio address and direct links to the system, the temperate planet and the ground. Open them in a browser with WebGPU (current Chrome, Edge or Safari, or Firefox on Windows).

Something not working? Run `doctor` first. It checks every requirement and prints the fix for each failure.

```
npx github:torinvdb/space-sandbox doctor
```

## Install

| Method | Command | Then run |
| --- | --- | --- |
| npx, no install | `npx github:torinvdb/space-sandbox <command>` | |
| Global | `npm install -g github:torinvdb/space-sandbox` | `space-sandbox <command>` |
| Docker | `docker build -t space-sandbox .` in a clone | `docker run --rm -v "$PWD:/work" --user "$(id -u):$(id -g)" space-sandbox <command>` |
| From source | `git clone`, then `npm install` | `npm run sandbox -- <command>` (Node 22.18 or newer) |

The viewer in Docker needs the port published and the server bound to all interfaces:

```
docker run --rm -v "$PWD:/work" -p 4173:4173 space-sandbox view --host 0.0.0.0
```

The examples below use `space-sandbox`. Swap in the form for your install method.

## Usage

### The studio

```
space-sandbox view
```

Open the printed address. The studio lists every system, planet and place under `out/` and lets you make new ones without writing JSON. Systems and planets show as holograms over a projection table, drawn from the baked data, or as rendered views. In the rendered view you fly from the star system to a planet and down to the ground without leaving the page. Press `/` to find anything by name and C for camera mode.

![A planet open in the studio](docs/studio.png)

| Page | What you can do |
| --- | --- |
| Library | Open anything baked, or start from an example |
| System | The system on the holo table: orbits, habitable zone and frost line, planets moving on their real orbits. Or the rendered 3D view. The star's numbers. For every body: radius, mass, density, gravity, escape speed, orbit, temperature, its layers drawn as a cross-section, its air by gas, its elements by mass and a periodic table of what it holds. Bake a place on any world |
| New system | A star, a pair of stars or a black hole at the centre, and sliders for its mass, metallicity, planets, moons, comets and belts. The holo table updates as you drag. Pick a body and change its mass, iron, water, orbit and tilt; radius, density, gravity and air are solved again |
| New planet | Start from an example, set size, sea, relief, climate and make-up, and see a quick hologram of the globe before baking |
| Elements | The periodic table with atomic data and the Sun's abundances |

Side panels open with the four key numbers for the selected body, then tabs: Overview, Interior, Air, Elements, Places and System on a system page; Surface, Recipe and Places on a planet page. Editors group their controls the same way (Star, Planets, Name and seed; Basics, Shape, Climate, Make-up). The open tab is kept while you move between bodies. Less used actions sit under More.

Use the Holo / Rendered switch or press V to change views. See [Studio navigation](docs/studio/README.md) and [Local files](docs/files/README.md) for project and export controls. The studio remembers the last choice. Double-click a spot on a rendered planet for its facts and to bake the ground there. In the system editor, Rendered shows the last bake under that name, so bake again to see changes rendered. The full-screen viewers have a link back to the holo view.

On the holo table, drag to turn, scroll to zoom and click a planet to select it. Planet holograms are built from the baked height and biome maps: land, sea, ice and molten ground each have a colour, and the highest ground shows as spikes. The full-screen viewers keep their rendered look with the same terminal panels.

Bakes run in the background. The jobs drawer shows progress and opens the result when it is done. Delete removes a baked folder after a confirm.

### A star system

```
space-sandbox bake sunlike
space-sandbox view
```

`bake` on a system recipe writes `out/sunlike/system.json` (the star, every planet, moon and ring, with orbits and physical numbers) and bakes a full globe for each rocky planet and large moon into `out/sunlike/worlds/<body>/`. Each world's climate comes from its distance to the star and its air.

Open `system.html` at the printed address. `cosmos.html` carries on outward, from the nearest stars to the galaxy and the galaxies beyond.

| Control | Effect |
| --- | --- |
| Drag, scroll | Turn and zoom the camera |
| Click a body, or keys 1 to 9 | Follow it and show its numbers. Esc goes back to the star |
| Fly to this world, Enter | Fly down to the selected rocky world and carry on in the planet viewer |
| Time bar | Drag along it to change the date. Diamonds are comets at their closest to the star and thin lines are meteor showers: click one to go there. `[` and `]` step between events, Space pauses |
| Each second, Show | How much time passes in a second, and how many years the bar covers |
| Click a comet | Follow it. The panel shows its distance, speed and gas output as they change |
| See it close up | At a black hole, move in until its shadow and disc fill the view |
| Kepler orbits / N-body gravity | Fixed orbits, or every body pulling on every other |
| Throw a planet | Sends a rogue planet across the selected body's orbit and switches to gravity |
| Throw a black hole | Sends in a black hole of ten Suns from beyond the planets and switches to gravity |
| Comets, Belts | Show or hide them |
| Reset | Back to the baked orbits |
| Smallest body size, Exposure | Keep small moons visible; brighten or darken the scene |

### A single planet

```
space-sandbox bake temperate
space-sandbox view
```

Open the printed address. Drag to turn, scroll to zoom, right drag to move the sun. A world inside a system is `<system>/<body>`, for example `sunlike/f`. "Back to the star system" flies out again.

The air is drawn taller than true scale so it reads from space. The "Air height" slider sets the stretch: 10 is true scale, 80 is the default.

`bake` writes `out/temperate/`: the maps, `metrics.json` (land fraction, heights, rain, biomes, rivers) and `sheet.png` (a flat map check sheet).

### Ground

```
space-sandbox region temperate --biome "temperate forest"
space-sandbox region sunlike/f --biome wetland
space-sandbox view
```

Add `--coast` for an open shore, with beaches in the bays and cliffs on the headlands:

```
space-sandbox region temperate --coast --biome "tropical forest"
space-sandbox region temperate --coast --seabed "coral reef"
```

`region` also bakes the land around the patch, out past the horizon. That takes about 20 seconds more, and up to a minute in mountains; `--no-around` leaves it out, and `--around <name>` adds it to a patch baked earlier.

Open `ground.html` at the printed address. Drag to look, W A S D to move. With walking off, E rises and Q sinks, down through the water surface to the sea floor. L switches the lamp on or off. The panel sets time of day, clouds, rain, wind, haze and mist. Turn walking off to fly up through the clouds. Add `&quality=0.5` to the address on a weak graphics card or `&quality=2` on a strong one. `&flow=0` turns the water simulation off.

Wind blows from the panel's speed and the rain, wanders in direction and strength, and comes in gusts that roll across the ground and water downwind: grass, trees and leaves bend and rock with it, harder in a storm. "Weather runs by itself" takes cloud, rain and wind from the same global simulation the planet view shows, so a front seen from orbit is the one that arrives overhead. "Weather speed" sets how many hours pass each second, and "Time of year" moves the season: cold rain falls as snow and settles. "Sound" plays wind, rain, surf and thunder, with thunder delayed by its distance. `&winddir=90` sets the wind's main heading in degrees.

Waves come from the wind: a long swell is always running at sea, chop and whitecaps build above about 5 m/s, foam streaks along the wind in a gale, and on a coast the swell bends toward the shore, stands up as the water gets shallow, breaks at about 0.8 of the depth, curls over in a falling lip that throws spray, and runs up the sand as foam. Lakes get only the short waves their width allows, and fast rivers only ripples.

Within about 35 m, trees and shrubs carry real leaves: each one a blade folded along its midrib and curling toward the tip, cut to its outline with veins and a toothed edge in the shader, set in pairs or spirals along short shoots and turned to the light. Conifers carry flat sprays of needles, ferns, acacias and palms carry fronds of leaflets. Leaves are paler underneath, catch the sun on their waxy top side, and glow with the veins dark when the sun is behind them. Further off they become leaf cards, and far away solid leaf masses. Grass, reeds and tussock blades are folded along the midrib and curve over. Close to the eye the ground is a fine mesh of its own, a vertex every 25 cm, raised into real relief by what it is made of: hummocks under grass, roots and leaf drifts on the forest floor, ripples in sand, pebbles in bare earth, blocks of rock, loose stones in scree. Moss spreads over damp ground and up trunks, clay cracks as it dries, and rain cuts rills into bare slopes. Pebbles, fallen sticks and dead leaves lie about within about 20 m. Grass and low plants part around you and around animals, and trodden grass takes about a minute to stand up again. `&off=relief` and `&off=clutter` turn these off.

Water meets the land where its surface runs into the ground, so shores follow the ground exactly. Sand and soil stay dark and wet just above the waterline, and on the sea shore each wave runs up the beach and drains back.

Cliffs near the eye have real depth: beds of rock stand out as ledges or lie back in hollows, joints cut them into blocks, clefts run from top to bottom, and fallen blocks lie at the foot.

Grazers and hunters are built bone by bone, with limb proportions measured on living species, muscles over the bones, and fur, hooves, paws and horns. They walk, trot and gallop with planted feet. Grazers feed, watch, lie down to chew and walk to water together. Light ones leap and dodge when chased, heavy ones stand and face the hunter, and newborns lie hidden. Cats stalk and sprint; wolves run in packs. A kill feeds the pack, and birds come down to what is left.

### Creatures

Open Creatures in the studio, or use the command. Start from one of 16 animals, or draw one nobody has seen. Every part has its own control: trunk, legs, neck, head, eyes, horns, wings, fins, tail and coat. The body is built again on its bones with each change, and its weight, top speed and fitness follow from it.

```
space-sandbox creature --list
space-sandbox creature --like wolf --set leg=1.4 --set coat=#5a5048 --out wolf.json
space-sandbox creature --random 7 --wild 0.8 --out alien.json
space-sandbox creature alien.json --on sunlike/f --evolve 60 --out adapted.json
space-sandbox creature adapted.json --on sunlike/f --place
space-sandbox creature adapted.json --glb adapted.glb
space-sandbox shot adapted.json --act run --out alien.png
```

`--evolve` breeds 48 at a time and keeps the ones that suit the planet: legs that carry the weight in its gravity, a coat for its cold, eyes for its light, a colour that hides, and a neck that reaches the food. `--place` puts a creature on every patch of a planet as its grazer, heavy grazer, hunter, flyer or swimmer. All of them then live, feed, breed and die there with their own weight and speed. `--remove grazer` brings the planet's own animals back.

### Animals and small life

Animals are placed around the eye from the biome and the time of day. Birds flock, land to feed and take off together. There are butterflies over grass by day, dragonflies at the water's edge, beetles on the forest floor, crabs on sandy shores and fireflies after dusk. At night the moon and stars light the ground, and lightning lights it for a moment. `&off=animals` leaves the animals out; `&moon=0` takes the moon away.

### Landforms

```
space-sandbox region temperate --landform volcano
space-sandbox region temperate --landform canyon
space-sandbox region temperate --landform "dune field"
```

Every land cell of a globe is one of 14 landforms, set by its height, relief, climate, rivers and plates. `landformShare` in `metrics.json` lists how much of the land each one covers, and a patch of ground is shaped to match.

| Landform | What shapes it |
|---|---|
| plain, hills, mountains, plateau | Height and relief on the globe, cut by streams |
| volcano, shield volcano | A cone of ash at the angle loose ash holds, or a broad flat shield, with a crater. Active ones hold a lava lake that lights the crater |
| rift valley | Ground pulled apart between plates |
| canyon | A river cut through flat beds of hard and soft rock: cliffs in the hard beds, slopes in the soft |
| glacial valley, fjord | U-shaped troughs ground out in the last ice age, dry or flooded by the sea |
| ice sheet | Snow over ice |
| dune field | Sand moved slab by slab by the wind until it forms crescents, ridges or stars |
| river plain | A river that has wandered for centuries, with cut-off loops left as lakes |
| delta | Branching channels over silt the river laid down where it meets the sea |

### Life and time

A patch on land is alive. Trees sprout, shade each other, grow old and burn. Dead ones stand for some years, then fall and leave a log and a stump, which gather moss and rot at the pace the climate allows. Grazers follow the grass and predators follow the grazers. Many herds travel through the year after the wave of new grass. Pick a speed under "Speed of time", from real time to 100 years a second. The panel shows the year, how many of each kind there are, a chart of their numbers and a list of what happened. Near you the animals graze, rest, keep to their herd, hunt, and run from hunters, from flames and from you. "Climate change" makes the place colder or warmer, and "Start a fire ahead" lights the grass in front of you.

```
space-sandbox life temperate --region savanna --years 200
space-sandbox life temperate --region savanna --years 200 --warming 4
space-sandbox shot temperate --region savanna --years 200 --out later.png
```

Flyers and swimmers you place live here too, one by one, in parties that range over the country round the patch. They follow the food, starve where it runs out, raise young once a year and grow old. Near you, flyers dive for food, rest on open ground and carry their catch to a nest. Swimmers chase the fish round them. Those that breathe air come up for it, sometimes leap, and keep their calves beside them. A stretch of sea floor runs through the years with these alone.

`life` writes `life.json` next to the patch, with one row for each year. The same seed gives the same history. Growth, food, hunting and fire use published rates, listed in [REFERENCES.md](REFERENCES.md).

### Ice ages

In the planet view, "Ice ages" goes back through the last 400,000 years. Ice sheets grow and melt, the sea falls and leaves its shelves dry, and tundra, steppe and forest move toward the equator and back. The cycles follow Earth's orbit.

```
space-sandbox history temperate
space-sandbox shot temperate --ago 21000 --out glacial.png
```

### Under the sea

```
space-sandbox region temperate --seabed "coral reef"
space-sandbox region temperate --seabed "kelp forest"
space-sandbox region temperate --seabed "vent field"
space-sandbox region temperate --seabed trench
space-sandbox view
```

Open `ground.html`, untick walking and hold Q to dive. Under water, light fades with distance (red first), the sky shows through a bright circle overhead that wobbles with the waves, caustics slide over the floor, sun shafts fall through the water and are shadowed by kelp and rock, and the picture is white balanced the way a diver's camera would be. It gets darker as you go down: blue-green near the top, deep blue by 60 m and black past about 150 m, where only the lamp and living lights show.

Kelp, seagrass and sea fans lean with the current and sway to and fro with the swell, which is felt less the deeper you go. The current is a tidal stream that turns every four minutes plus a drift the wind pushes along the surface. Jellyfish, fish and marine snow move with the water.

| Sea floor | What lives there |
|---|---|
| coral reef | Branching, table, plate and pillar coral, soft coral, sea fans, sponges, anemones with clownfish, reef fish, turtles, rays, sharks, octopuses, giant clams, crabs, sea stars. Coral stands in patches in the lagoon. With `--coast`, the reef ends in a slope cut into ridges with sand channels between them. |
| kelp forest | Giant kelp from a holdfast to a canopy at the surface, with a gas float under every blade, all moving with the swell. Fish, jellyfish, urchins and crabs. |
| seagrass meadow | Dense seagrass, turtles, crabs and sea stars. |
| vent field | Sulphide chimneys with glowing mouths and rising smoke, giant tube worms, white crabs, bacterial mats on black basalt. |
| trench | A cleft about 1.4 km deep with stepped walls. |
| abyssal plain | Pale ooze, brittle stars and urchins. |

The deep floors are dark: the view starts a few metres above the bed with the lamp on, next to a vent or beside a trench wall. Marine snow drifts through the lamp's beam, and jellyfish, anglerfish, lanternfish and dragonfish carry lights of their own that light what is near them.

### Your own

```
space-sandbox new my-world            # a planet recipe
space-sandbox new my-system --system  # a star system recipe
space-sandbox bake my-system.json
```

## Commands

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

`<recipe>` is a file path or an example name. Systems: `sunlike`, `red-dwarf`, `black-hole`, `two-suns`. Planets: `airless`, `desert`, `ice`, `lava`, `ocean`, `temperate`, `volcanic`.
`<planet>` is a baked planet folder, a planet id under `out/`, or `<system>/<body>`.

`space-sandbox help` lists every option.

### Output and errors

Every command prints JSON on standard output. On failure it prints an error and a fix, as JSON when the output is not a terminal:

```
{"ok":false,"error":"No recipe file or example named \"nope\".","fix":"Examples: airless, desert, ice, lava, ocean, red-dwarf, sunlike, temperate, volcanic. Or write one with: space-sandbox new nope"}
```

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | A check failed (`verify`, `doctor`, a biome missing from the planet) |
| 2 | Bad input |

### Headless pictures and trailers

`shot` and `film` drive headless Chromium through Playwright using hardware GPU WebGPU by default (`--cpu` falls back to SwiftShader software rendering). Install Playwright once:

```
npm install --no-save playwright
npx playwright install chromium
```

```
space-sandbox shot sunlike --out system.png --focus h --dist 0.02
space-sandbox shot sunlike/f --out planet.png --clouds 60
space-sandbox shot temperate --region temperate-forest --out ground.png --h 1.8
space-sandbox shot temperate --region coral-reef --out reef.png --h -1.2 --pitch -18
space-sandbox shot temperate --region vent-field --out vents.png
space-sandbox shot temperate --region grassland --out night.png --hour 21.5
space-sandbox shot temperate --region grassland --out wind.png --wind 70 --frames 48 --fps 12
space-sandbox shot deep-space --out galaxy.png --ly 120000
space-sandbox film trailers/space-sandbox-trailer.json --preview
space-sandbox film trailers/space-sandbox-trailer.json
```

`film` reads a declarative JSON storyboard, streams raw RGBA frames directly into FFmpeg (NVENC when available, otherwise x264), renders Orbitron/Saira typography and the animated cosmic sandbox logo outro, and mixes a clean-room procedural ambient soundtrack. `--preview` renders a single contact sheet of every shot in seconds before running a full 1080p60 pass.

## System recipe

| Field | Default | Range | Effect |
| --- | --- | --- | --- |
| `kind` | | `system` | Marks the file as a system recipe |
| `id` | `system` | lowercase, digits, `-` | Output folder name |
| `seed` | `first-light` | any text | Changes the layout |
| `description` | | any text | The brief. Not used by the generator |
| `centre` | `star` | `star`, `black hole` | What the planets go round |
| `starMass` | 0 | 0, or 0.08 to 8 for a star, 3 to 40 for a black hole | Mass of the centre in Suns. 0 picks one from the seed |
| `companion` | `none` | `none`, `close`, `wide` | A second star. In a `close` pair the planets go round both. A `wide` one circles outside the planets |
| `companionMass` | 0 | 0, or 0.08 to `starMass` | Mass of the second star in Suns. 0 picks one from the seed |
| `companionAu` | 0 | 0 to 10000 | Mean distance between the two stars. 0 leaves room for every planet. Planets that a pair would throw out are left out |
| `planets` | 0 | 0 to 12 | Number of planets. 0 picks 5 to 9 from the seed |
| `moons` | 1 | 0 to 2 | Moon count scale. 0 gives none, 2 twice the usual |
| `habitable` | true | true, false | Place one rocky world with liquid water in the habitable zone |
| `metallicity` | 0 | -1 to 0.5 | Star [Fe/H] in dex. Higher gives more giants and more iron |
| `comets` | 3 | 0 to 8 | Bright comets. The first crosses the orbit of a temperate world, which gets its meteor showers |
| `belts` | 1 | 0 to 2 | Debris in the asteroid and ice belts. 1 is like the solar system |
| `edits` | `{}` | see below | Hand changes to single bodies |

`edits` maps a body id (`b` to `m` for planets, `c1` for the first moon of `c`) to any of these fields:

| Field | Range | Effect |
| --- | --- | --- |
| `massEarth` | 0.001 to 5000 | Mass in Earths. At 10 or more a rocky world becomes a giant: ice giant beyond the frost line under 40, gas giant otherwise |
| `iron` | 0.01 to 0.9 | Iron core share of mass |
| `water` | 0 to 0.8 | Water and ice share of mass. `iron + water` at most 0.98 |
| `a` | up to 1000 | Orbit size in AU. Spacing to neighbours is not checked |
| `e` | 0 to 0.9 | Orbit eccentricity |
| `axialTiltDeg` | 0 to 180 | Axial tilt. Over 90 spins backwards |

The generator works from the star's mass: brightness, radius and colour follow main sequence relations, and the habitable zone and frost line follow the brightness. Planets are spaced by mutual Hill radii so the orbits stay stable. Rocky worlds form inside the frost line and giants beyond it. Gas giants get rings and moon families. An asteroid belt forms inside the innermost giant where there is room, with gaps at its resonances, and an ice belt beyond the last planet when that is a giant. Each rocky world gets a planet recipe of its own, written into its folder as `recipe.json`, so it can be baked again or edited.

The JSON Schema is `schema/system.schema.json`.

## Planet recipe

A small JSON file. Every field has a default, so `{ "id": "mine", "seed": "anything" }` is a complete planet.

| Field | Default | Range | Effect |
| --- | --- | --- | --- |
| `id` | `planet` | lowercase, digits, `-` | Output folder name |
| `seed` | `first-light` | any text | Changes the layout, keeps the character |
| `description` | | any text | The brief. Not used by the generator |
| `radiusKm` | 6371 | 200 to 100000 | Planet radius |
| `oceanFraction` | 0.68 | 0 to 0.95 | Share of the surface under sea |
| `reliefKm` | 6 | 0.5 to 30 | Height range of the land |
| `plates` | 14 | 2 to 40 | Tectonic plates |
| `continentalShare` | 0.4 | 0 to 1 | Share of plates that carry continents |
| `age` | 0.4 | 0 to 1 | 0 young and jagged, 1 old and worn |
| `atmosphere` | `standard` | `none`, `thin`, `standard`, `thick` | Air. `none` cannot hold a sea |
| `equatorTempC` | 28 | -250 to 1500 | Sea level temperature at the equator |
| `poleTempC` | -30 | -270 to 1500 | Sea level temperature at the poles |
| `wetness` | 0.5 | 0 to 1 | Rainfall |
| `axialTiltDeg` | 23.5 | 0 to 90 | Season strength |
| `craters` | 0 | 0 to 1 | Impact craters. Rain wears them down |

The JSON Schema is `schema/recipe.schema.json`. The examples are in `recipes/`.

The same recipe gives the same world on any machine. The generation core uses only integer maths and basic arithmetic, and `verify` checks the result against SHA-256 hashes stored at bake time.

## Physics

Rocky worlds are built from what they are made of.

1. **Bulk make-up.** The star's iron to magnesium ratio, from solar abundances scaled by `metallicity`, sets the iron core share. Water depends on where the world formed: a trace inside the frost line, 30 to 50 percent beyond it. Small close-in worlds can lose part of the mantle to a giant impact.
2. **Interior.** The world is solved under its own weight: hydrostatic equilibrium integrated from the centre out through an iron core, a silicate mantle and a water or ice layer. Each material has a measured equation of state (Vinet for iron, third order Birch-Murnaghan for rock and ice) and changes phase with pressure: olivine to bridgmanite at 23 GPa, water to ice VII at 2.2 GPa. The result is radius, density, gravity, escape speed, central pressure and moment of inertia. Earth, Venus, Mars, Mercury, the Moon and Ganymede come out within 3.5 percent of their real radii (`test/physics.test.ts`).
3. **Elements.** Mantle oxides and core alloy are split into elements by mass using measured Earth compositions. The periodic table data covers all 118 elements.
4. **Air.** A gas stays if escape speed is at least six times its thermal speed at the top of the atmosphere (Jeans escape). Which gases stay decides the atmosphere class and the main gases. Worlds too hot for liquid water lose their seas to a runaway greenhouse.
5. **Sea.** Surface water spread over the world as a global layer, compared with the relief, sets the share under sea.
6. **Giants.** Heavy element mass follows the measured mass relation for giant planets. Rings sit inside the Roche limit and moons outside it, within the stable part of the Hill sphere.

This is a physical model, not an exact one. The simplifications are listed in `docs/roadmap.md`, and every relation and data set is cited in `REFERENCES.md`.

## What a planet has

- Plates, mountain belts, river erosion, lakes, river deltas where large rivers meet the sea, and craters.
- A climate with wind, rain shadows and seasons.
- 20 biomes: ocean, ice, tundra, taiga, temperate forest, grassland, desert, savanna, tropical forest, bare rock, steppe, lake, wetland, mangrove, salt flat, sand sea, alpine, shrubland, scorched and molten. Worlds above 100 C bake to scorched rock; above 600 C the lowlands melt.
- A sea floor map: continental shelf, coral reef (warm, clear, shallow), kelp forest (cool, shallow, near land), seagrass meadow, open ocean, abyssal plain, trench, vent field (deep plate edges) and under ice. `metrics.json` gives the share of each.
- From orbit: a sky worked out from the gases of each world (Rayleigh, dust and ozone, with light scattered many times), so Earth-like air is blue with red sunsets and thin dusty air is tan with blue ones. Clouds, fronts and storms come from a global weather simulation that spins each way in its own hemisphere, with cyclones over warm sea and lightning on the night side. Aurora rings sit where the magnetic field puts them. Snow and sea ice follow the season. Star colour, sun glitter, silt plumes, reefs and glowing lava are drawn too.
- On the ground: plants by biome with real leaves, needle sprays and fronds up close, fine 3D relief and loose stones, sticks and leaves near the eye, dunes in sand seas, pools and mud in marshes, white crust on salt flats, volumetric clouds, sun shafts, rain, lightning and a shallow water simulation. Animals: birds, butterflies, dragonflies, beetles, crabs and fireflies.
- Wind and water: gusty wind that shifts with the weather and bends plants, wind-driven waves with swell, whitecaps and surf, a tidal current, and weather that runs by itself.
- Light: sun with shadows, sky light, moonlight and stars at night, lightning that lights the ground, and local lights from vents, glowing animals and a lamp.
- Under the sea: reefs, kelp forests, seagrass, vent fields and trenches (see the table above), with light lost to depth, caustics, shadowed sun shafts, Snell's window, marine snow, and plants and animals moved by current and swell.
- In the system view: moons and planets cast soft-edged shadows on each other, and a planet lights the night side of its moons.

- Comets: gas output follows the measured rate for water ice, so tails grow only near the star. The dust tail is worked out from grains released over the past weeks, each pushed by starlight, so it curves and fans as real ones do. The gas tail points away from the star.
- Black holes: every pixel's ray is followed through curved space, so the shadow, the bright ring and the bent image of the disc come from the equations. The side of the disc turning toward you is brighter and bluer.
- Meteor showers: dates, speed and the point they come from follow from where a planet's orbit crosses a comet's.

## Output layout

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

Map formats are documented at the top of `src/store.ts` and `src/regionstore.ts`.

## AI agents

Point the agent at this repository, or at `AGENTS.md`. The `skills/` folder has step by step skills in the SKILL.md format, and `.agents/skills` and `.claude/skills` link to it for tools that look there.

| Skill | What it does |
| --- | --- |
| `get-started` | Install, run `doctor`, bake the demo, open the viewers |
| `concept-to-recipe` | Write a planet recipe from a description |
| `build-star-system` | Write and bake a star system, change single bodies |
| `review-planet` | Check a baked planet against its brief |
| `review-ground` | Bake and check a patch of ground or sea floor |
| `make-creature` | Make a creature, fit it to a planet and place it there |
| `take-pictures` | Save pictures and clips with no browser window |
| `explain-physics` | Explain a body's gravity, density, air and make-up from its numbers |

They call only the commands above and name no model or vendor.

## Status

The ground viewer has only been run on a software renderer. Its speed on real graphics cards is not measured yet. Known limits and the plan are in `docs/roadmap.md`.

## Development

```
npm install
npm test
npm run typecheck
npm run sandbox -- bake sunlike
```

No build step for development. Node runs the TypeScript sources directly. `npm run build` compiles to `dist/` for the installed command, and runs on install. Rules for contributors are in `AGENTS.md`.

## Licence

Code is MIT, see `LICENSE`. Every technique cites its source in `REFERENCES.md`. Clean room rules are in `docs/clean-room.md`.

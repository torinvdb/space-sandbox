<p align="center">
  <img src="docs/logo.webp" alt="Space Sandbox: a wooden sandbox with galaxies rippling in the sand" width="100%">
</p>

# Space Sandbox

Make star systems and planets, fly from orbit down to the ground, and fill them with animals. Orbits, gravity and planet interiors come from published physics.

It runs on your own computer. No account, no key, no network calls.

[Watch the trailer](docs/space-sandbox-trailer.mp4)

![A planet in the studio](docs/studio.png)

## Quick start

You need [Node](https://nodejs.org) 22 or newer and a browser with WebGPU: current Chrome, Edge or Safari, or Firefox on Windows.

```
npx github:torinvdb/space-sandbox demo
```

The demo takes about a minute. It bakes a Sun-like system with nine planets, then prints an address. Open the address to start.

If something fails, run this. It checks your machine and prints a fix for each problem.

```
npx github:torinvdb/space-sandbox doctor
```

## Install

| Method | Command | Run it with |
| --- | --- | --- |
| npx | none | `npx github:torinvdb/space-sandbox <command>` |
| Global | `npm install -g github:torinvdb/space-sandbox` | `space-sandbox <command>` |
| Docker | `docker build -t space-sandbox .` in a clone | `docker run --rm -v "$PWD:/work" --user "$(id -u):$(id -g)" space-sandbox <command>` |
| Source | `git clone`, then `npm install` | `npm run sandbox -- <command>` (Node 22.18 or newer) |

To open the studio from Docker, publish the port: `docker run --rm -v "$PWD:/work" -p 4173:4173 space-sandbox view --host 0.0.0.0`.

The rest of this page writes `space-sandbox`. Swap in the form for your install.

## Use the studio

```
space-sandbox view
```

| To | Do this |
| --- | --- |
| Make a system, planet or creature | Press **New** |
| Open something you made | Pick it in **Library** |
| Fly to a planet | Select it, then **Open world** |
| Walk on it | Choose a place, or bake a new one under **Bake a place** |
| Switch between the hologram and the real view | Press `V` |
| Find anything | Press `/` |
| See every control | Press `?` |

More in the [studio guide](docs/studio/README.md).

## Use the command line

Every command reads and writes plain files and prints JSON.

```
space-sandbox bake sunlike                                  # a star system
space-sandbox bake temperate                                # a single planet
space-sandbox region temperate --biome "temperate forest"   # a patch of ground
space-sandbox region temperate --coast                      # a beach
space-sandbox region temperate --seabed "coral reef"        # a reef
space-sandbox creature --random 7 --out alien.json          # an animal
space-sandbox shot temperate --out planet.png               # a picture
space-sandbox view                                          # open it all in the studio
```

To make your own, write a recipe and bake it. Every field has a default.

```
space-sandbox new my-world
space-sandbox bake my-world.json
```

## What you can make

| | |
| --- | --- |
| ![A star system](docs/system.png) | **Star systems.** One star, two stars or a black hole, with planets, moons, rings, comets and belts. Run them on fixed orbits or full gravity, and throw things in. |
| ![A planet from orbit](docs/orbit.png) | **Planets.** Plates, rivers, climate, weather, seasons and ice ages, on worlds from lava to ice. |
| ![A coral reef](docs/reef.png) | **Places.** Forests, canyons, volcanoes, beaches, reefs and deep sea vents. Plants grow and die, and animals hunt, graze and breed. |
| ![Animals](docs/creatures.png) | **Creatures.** Start from 20 animals, change any part, draw a random alien, or let one evolve to fit a planet. |

## Guides

| Guide | Covers |
| --- | --- |
| [Studio](docs/studio/README.md) | Panels, controls, camera mode and the creature maker |
| [Places](docs/places.md) | Ground, coasts, sea floors, landforms, wildlife and ice ages |
| [Creatures](docs/creatures.md) | Making, evolving and placing animals |
| [Recipes](docs/recipes.md) | Every field of a system and planet recipe |
| [Commands](docs/commands.md) | Every command, exit codes, pictures, trailers and output files |
| [Physics](docs/physics.md) | How worlds are worked out, and how close they come to real ones |
| [Files and exports](docs/files/README.md) | Projects, maps, pictures and videos |
| [Limits and plans](docs/roadmap.md) | What is simplified, missing or next |

AI agents can start from [AGENTS.md](AGENTS.md) and the step by step [skills](skills).

## Status

The graphics have mostly been tested on a software renderer. If a view runs slowly on your graphics card, lower **Detail** in the side panel.

## Develop

```
npm install
npm test
npm run typecheck
```

There is no build step: Node runs the TypeScript directly. Read [AGENTS.md](AGENTS.md) before you change anything.

## Licence

Code is [MIT](LICENSE). Fonts keep their own licences. Sources for every technique are in [REFERENCES.md](REFERENCES.md).

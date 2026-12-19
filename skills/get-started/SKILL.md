---
name: get-started
description: Install space-sandbox, check the machine, bake the demo and open the viewers. Use first, when someone points you at this repository or asks how to start using it.
---

# Get started

Goal: a working install, a baked example, and the viewer open, in that order.

## Pick the command form

| Situation | Run commands as |
| --- | --- |
| Inside a clone of this repository | `npm install` once, then `npm run sandbox -- <command>` |
| Not in a clone, Node 22 or newer installed | `npx github:torinvdb/space-sandbox <command>` |
| Installed globally | `space-sandbox <command>` |
| Docker | `docker build -t space-sandbox .` in a clone, then `docker run --rm -v "$PWD:/work" --user "$(id -u):$(id -g)" space-sandbox <command>` |

The steps below write `space-sandbox`. Use the form from the table.

## Steps

1. Run `space-sandbox doctor`. Every line must pass. Each failure prints its fix. Apply it and run `doctor` again before going on.
2. Run `space-sandbox demo`. It bakes the `sunlike` example system, every rocky world in it and a patch of ground on its temperate world, then starts the viewer. It prints JSON with the studio address and direct links. Report those links.
3. If the person only wants files, run `space-sandbox bake sunlike` instead and skip the viewer. Output goes to `out/sunlike/`.
4. To serve what is already baked, run `space-sandbox view`. In Docker add `-p 4173:4173` and `--host 0.0.0.0`.
5. Tell the person what they can open: the studio at `/`, the star system at `system.html`, a planet at `index.html`, a patch of ground at `ground.html`. They need a browser with WebGPU: current Chrome, Edge or Safari, or Firefox on Windows.

## Where to go next

| The person wants to | Use |
| --- | --- |
| A planet from a description | `skills/concept-to-recipe` |
| A whole star system, or to change bodies in one | `skills/build-star-system` |
| To know if a baked planet is right | `skills/review-planet` |
| To walk, fly or dive somewhere on a planet | `skills/review-ground` |
| Pictures or a clip without opening a browser | `skills/take-pictures` |
| Numbers explained: gravity, density, air, elements | `skills/explain-physics` |
| To build things by hand | The studio: `space-sandbox view`, open the address, use New system or New planet |

## What every command does

Every command reads and writes plain files and prints JSON on standard output. Errors print JSON with `error` and `fix`. Exit code 0 is success, 1 a failed check, 2 bad input. `space-sandbox --help` lists every command and option.

## Rules

- Run `doctor` before reporting any failure as a bug.
- Nothing needs an account, key or network once installed. Do not add one.
- A ground bake takes about a minute and a ground picture one to two minutes on a machine without a GPU. Say so before starting one.

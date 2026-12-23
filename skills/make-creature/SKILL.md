---
name: make-creature
description: Make an animal or alien, change its parts, let it evolve to fit a planet, and place it there. Use when someone describes a creature or wants a planet to have its own animals.
---

# Make a creature

## Steps

1. List what there is: `space-sandbox creature --list`. It prints the animals to start from, the roles, and every trait with its range or choices.
2. Start from the animal nearest to the description, or from a seed:

```
space-sandbox creature --like zebra --set size=1.8 --set neck=0.9 --out creature.json
space-sandbox creature --random 12 --wild 0.8 --out creature.json
```

3. Read the JSON it prints.

| Field | Read it as |
| --- | --- |
| `massKg`, `topSpeedKmh` | Estimates from its shape. Compare them with a living animal of that build |
| `fit` | 0 to 1, how well it suits the world |
| `reasons` | One number from 0 to 1 for each rule. The lowest one says what to change |

4. Fit it to a planet: add `--on <planet>` to judge it there, and `--evolve 60` to let it adapt. Traits that matter to the description may drift, so set them again afterwards with `--set`.
5. Look at it: `space-sandbox shot creature.json --act walk --yaw 0.7 --out creature.png`. Angles are in radians. Take one with `--act run` as well, or a run of pictures with `--frames 24 --fps 24`. Check that nothing passes through the body and that the feet meet the ground.
6. Place it: `space-sandbox creature creature.json --on <planet> --place`. It takes the role it is made for, or the one given with `--role`.
7. See it at home: `space-sandbox shot <planet> --region <name> --years 5 --out home.png`. Animals wander, so one may not be in the picture. `space-sandbox life <planet> --region <name>` tells whether they last: grazers and hunters under `species`, flyers and swimmers under `parties`. Swimmers need a patch with deep enough water, such as one made with `--coast` or `--seabed`.

## Rules

- Never claim a look you have not checked. If you cannot see images, say so and report the numbers.
- Placing a creature replaces the one that had its role. `--remove <role>` brings the planet's own animals back.
- Report the seed or the file, so the creature can be made again.

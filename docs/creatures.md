# Creatures

All animals share one skeleton system: bones, muscle, skin and coat are built from a short list of traits. Changing a trait builds the body again, and its weight, top speed and fitness follow.

![Animals made with Space Sandbox](creatures.png)

## In the studio

Open **Creatures**.

| To | Do this |
| --- | --- |
| Start from a real animal | Choose one under **Start from** |
| Get something nobody has seen | Set **Strangeness**, then **Random alien** |
| Change a part | Use the sliders on the right |
| Breed | Pick a young one under **Offspring**, or press **New litter** |
| Fit it to a planet | Open **World**, choose a planet, then evolve |
| Let it live there | Open **World**, choose its role, then place it |
| Use it elsewhere | **GLB** saves a 3D model |

## On the command line

```
space-sandbox creature --list
space-sandbox creature --like wolf --set leg=1.4 --set coat=#5a5048 --out wolf.json
space-sandbox creature --random 7 --wild 0.8 --out alien.json
space-sandbox creature alien.json --on sunlike/f --evolve 60 --out adapted.json
space-sandbox creature adapted.json --on sunlike/f --place
space-sandbox creature adapted.json --glb adapted.glb
space-sandbox shot adapted.json --act run --out alien.png
```

`--list` prints the 20 animals and every trait with its range.

`--evolve` breeds 48 at a time and keeps those that suit the planet: legs that carry the weight in its gravity, a coat for its cold, eyes for its light, a colour that hides, and a neck that reaches the food.

`--place` puts the creature on every patch of the planet as a grazer, heavy grazer, hunter, flyer or swimmer. `--remove grazer` brings the planet's own animals back.

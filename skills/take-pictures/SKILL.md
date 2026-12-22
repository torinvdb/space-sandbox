---
name: take-pictures
description: Save pictures and clips of star systems, planets and ground patches with no browser window, using the shot command. Use when someone wants images, a thumbnail, a comparison or a short clip.
---

# Take pictures

Goal: PNG files that show what was asked, taken by the tool itself.

## Before you start

`shot` needs Playwright and its Chromium. If `space-sandbox doctor` reports it missing, run `npm install --no-save playwright` and `npx playwright install chromium`. With no GPU it renders on the software renderer: a system or planet picture takes a few seconds, a ground picture one to two minutes.

## A star system

`space-sandbox shot <system> --out system.png`

| Option | Meaning |
| --- | --- |
| `--focus <body>` | Body to look at, such as `f`, `h1` or `comet-1`. Default: the star or black hole |
| `--dist <au>` | Camera distance in AU from the focus |
| `--yaw`, `--pitch` | Camera angles in radians |
| `--day <n>` | Days since the start, to move bodies along their orbits |
| `--frames <n> --fps <n> --speed <days>` | A run of numbered pictures, moving that many days for each second of film |
| `--orbits 0`, `--comets 0`, `--belts 0` | Hide them |
| `--mode gravity` | N-body gravity instead of Kepler orbits |
| `--boost <px>` | Smallest body size on screen, so far planets stay visible |

## A planet

`space-sandbox shot <planet> --out planet.png`. A world in a system is `<system>/<body>`, such as `sunlike/f`.

| Option | Meaning |
| --- | --- |
| `--lon`, `--lat` | Point under the camera, in degrees |
| `--dist` | Distance in planet radii. 3.2 shows the whole globe, 1.1 is low orbit |
| `--sun`, `--sunh` | Sun direction and height in degrees. The height also sets the season: above 0 is northern summer |
| `--clouds 0..100`, `--air` | Cloud amount and air density percent |
| `--hours` | Hours of weather since the start |
| `--aurora 0..100`, `--exposure` | Strength of the aurora, brightness of the picture |
| `--ago <years>` | The planet as it was, up to 400000 years ago. `21000` and `340000` are deep in ice ages |
| `--airheight` | 10 is true scale. The default 80 stretches the air so it shows |
| `--size WxH` | Picture size, such as `1920x1080` |

## A patch of ground

Bake the patch first (`skills/review-ground`), then `space-sandbox shot <planet> --region <name> --out ground.png`.

| Option | Meaning |
| --- | --- |
| `--x`, `--z` | Metres east and south of the patch centre |
| `--h` | Eye height above ground or water. Negative goes under water |
| `--yaw`, `--pitch` | View angles in degrees |
| `--hour 0..24` | Time of day |
| `--shower <n> --meteors <times>` | At night, a meteor shower by number from 0 and how many times its real rate |
| `--clouds`, `--rain`, `--wind` | Weather, 0 to 100 |
| `--auto 1 --hours <n>` | Take the weather over this place from the global simulation, `n` hours in |
| `--years <n> --warming <C>` | Let the plants and animals live on for this many years first. `--years 0` shows today's animals |
| `--fire <hours>` | With `--years`, a wildfire lit ahead of the eye this long ago. `0.2` puts the front in view |
| `--month`, `--snow`, `--temp` | Time of year 1 to 12, snow on the ground 0 to 1, air temperature in C |
| `--aurora`, `--maglat` | Aurora 0 to 100, and the magnetic latitude to stand at. The ring is near 66 on an Earth-like world |
| `--frames <n> --fps <n>` | A run of numbered pictures for a clip |

Turn frames into a video with ffmpeg if it is installed:

```
space-sandbox shot temperate --region grassland --out wind.png --wind 70 --frames 48 --fps 12
ffmpeg -framerate 12 -i wind-%03d.png -pix_fmt yuv420p wind.mp4
```

## Good defaults

- Whole planet: `--dist 3.2 --sunh 15 --sun -40`. Night side lights: `--sun 140`.
- A comet: read the date from `space-sandbox events <system>`, then `--focus comet-2 --day <day> --orbits 0`. It is brightest within a few weeks of that date.
- A black hole: distances are tiny. For ten Suns, `--dist 0.000007 --pitch 0.05` fills the view.
- Eye height on land: `--h 1.8`. Over the trees: `--h 150 --pitch -20`. Under the sea: `--h -3 --pitch -5`.
- Aurora: `--hour 21 --clouds 0 --maglat 60 --yaw 0 --pitch 20`. Snowfall: `--snow 1 --temp -5 --rain 50 --clouds 80`.
- A comparison: keep every camera option the same and change one recipe field, then bake and shoot again.

## Rules

- Look at every picture before you describe it. If you cannot see images, report the file paths and say you did not check them.
- Pictures are written only where `--out` says. Do not overwrite files the person made.

## Deep space

`space-sandbox shot deep-space --out galaxy.png --ly 120000`

`--ly` is the distance from the Sun in light years: 10 for the nearest stars, 120000 for the whole galaxy, 4000000 for its neighbours, 300000000 for the web of galaxies. No bake is needed.

## A spider's web

Add `--web 1 --webx <m> --webz <m>` to a ground picture to hang a web with dew at that spot. Put the eye 0.1 to 0.5 m in front of it.

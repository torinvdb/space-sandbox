# Places

A place is a patch of ground or sea floor, a few kilometres wide, baked on a planet.

```
space-sandbox region temperate --biome "temperate forest"
space-sandbox region temperate --landform canyon
space-sandbox region temperate --coast --biome "tropical forest"
space-sandbox region temperate --seabed "coral reef"
space-sandbox region temperate --lat 12 --lon 40
space-sandbox view
```

The land around the patch is baked too, out to the horizon. That adds about 20 seconds, or up to a minute in mountains. `--no-around` leaves it out.

## Moving around

| Key | Does |
| --- | --- |
| Drag | Look |
| W A S D | Move |
| E, Q | Rise and sink, with walking off. Q goes under water |
| L | Lamp |

The side panel sets the time of day, season, clouds, rain, wind and haze. Weather can also run by itself, from the same simulation the planet view shows.

## Landforms

Each land cell of a planet is one of 14 landforms, set by its height, climate, rivers and plates. `landformShare` in `metrics.json` lists how much land each one covers.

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

## Sea floors

| Sea floor | What lives there |
|---|---|
| coral reef | Branching, table, plate and pillar coral, soft coral, sea fans, sponges, anemones with clownfish, reef fish, turtles, rays, sharks, octopuses, giant clams, crabs, sea stars. Coral stands in patches in the lagoon. With `--coast`, the reef ends in a slope cut into ridges with sand channels between them. |
| kelp forest | Giant kelp from a holdfast to a canopy at the surface, with a gas float under every blade, all moving with the swell. Fish, jellyfish, urchins and crabs. |
| seagrass meadow | Dense seagrass, turtles, crabs and sea stars. |
| vent field | Sulphide chimneys with glowing mouths and rising smoke, giant tube worms, white crabs, bacterial mats on black basalt. |
| trench | A cleft about 1.4 km deep with stepped walls. |
| abyssal plain | Pale ooze, brittle stars and urchins. |

Light fades with depth, red first. It is deep blue by 60 m and black past about 150 m, so bring the lamp.

## Life

A patch on land is alive. Trees sprout, compete, grow old, burn and rot. Grazers follow the grass, hunters follow the grazers, and many herds move with the seasons. Set the pace under **Speed of time**, from real time to 100 years a second.

```
space-sandbox life temperate --region savanna --years 200
space-sandbox life temperate --region savanna --years 200 --warming 4
space-sandbox shot temperate --region savanna --years 200 --out later.png
```

`life` writes `life.json` next to the patch, with one row a year. The same seed gives the same history.

## Ice ages

**Ice ages** in the planet view goes back 400,000 years. Ice sheets grow and melt, the sea falls, and forests move toward the equator and back.

```
space-sandbox history temperate
space-sandbox shot temperate --ago 21000 --out glacial.png
```

## Address options

Add these to the address of `ground.html`.

| Option | Does |
| --- | --- |
| `quality=0.5` | Faster and softer. `2` is sharper |
| `flow=0` | Turns the water simulation off |
| `winddir=90` | Main wind heading in degrees |
| `moon=0` | Takes the moon away |
| `off=animals` | Leaves out `animals`, `relief` or `clutter` |

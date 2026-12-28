# Recipes

A recipe is a small JSON file. Every field has a default, so `{ "id": "mine", "seed": "anything" }` is a complete planet. The same recipe gives the same world on any machine.

```
space-sandbox new my-world
space-sandbox new my-system --system
space-sandbox validate my-world.json
space-sandbox bake my-world.json
```

`validate` lists the fields left at their defaults. The examples are in `recipes/`.

## Planet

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

Schema: `schema/recipe.schema.json`.

## Star system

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

Schema: `schema/system.schema.json`.

Each rocky world gets its own planet recipe in `worlds/<body>/recipe.json`, which you can edit and bake again.

## Changing one body

`edits` maps a body id to new values. Planets are `b` to `m`. The first moon of `c` is `c1`.

```json
{ "edits": { "f": { "massEarth": 1.4, "axialTiltDeg": 30 } } }
```

| Field | Range | Effect |
| --- | --- | --- |
| `massEarth` | 0.001 to 5000 | Mass in Earths. At 10 or more a rocky world becomes a giant: ice giant beyond the frost line under 40, gas giant otherwise |
| `iron` | 0.01 to 0.9 | Iron core share of mass |
| `water` | 0 to 0.8 | Water and ice share of mass. `iron + water` at most 0.98 |
| `a` | up to 1000 | Orbit size in AU. Spacing to neighbours is not checked |
| `e` | 0 to 0.9 | Orbit eccentricity |
| `axialTiltDeg` | 0 to 180 | Axial tilt. Over 90 spins backwards |

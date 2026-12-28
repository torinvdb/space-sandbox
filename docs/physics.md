# Physics

Rocky worlds are built from what they are made of.

1. **Bulk make-up.** The star's iron to magnesium ratio, from solar abundances scaled by `metallicity`, sets the iron core share. Water depends on where the world formed: a trace inside the frost line, 30 to 50 percent beyond it. Small close-in worlds can lose part of the mantle to a giant impact.
2. **Interior.** The world is solved under its own weight: hydrostatic equilibrium integrated from the centre out through an iron core, a silicate mantle and a water or ice layer. Each material has a measured equation of state (Vinet for iron, third order Birch-Murnaghan for rock and ice) and changes phase with pressure: olivine to bridgmanite at 23 GPa, water to ice VII at 2.2 GPa. The result is radius, density, gravity, escape speed, central pressure and moment of inertia. Earth, Venus, Mars, Mercury, the Moon and Ganymede come out within 3.5 percent of their real radii (`test/physics.test.ts`).
3. **Elements.** Mantle oxides and core alloy are split into elements by mass using measured Earth compositions. The periodic table data covers all 118 elements.
4. **Air.** A gas stays if escape speed is at least six times its thermal speed at the top of the atmosphere (Jeans escape). Which gases stay decides the atmosphere class and the main gases. Worlds too hot for liquid water lose their seas to a runaway greenhouse.
5. **Sea.** Surface water spread over the world as a global layer, compared with the relief, sets the share under sea.
6. **Giants.** Heavy element mass follows the measured mass relation for giant planets. Rings sit inside the Roche limit and moons outside it, within the stable part of the Hill sphere.

Comets lose gas at the rate measured for water ice, so their tails grow only near the star. Dust tails are worked out from grains released over the past weeks and pushed by starlight. Meteor showers fall where a planet's orbit crosses a comet's.

Near a black hole, the ray behind every pixel is followed through curved space. The shadow, the bright ring and the bent disc come from the equations.

The sky of each world is worked out from its gases. A weather simulation moves clouds, fronts and cyclones over it.

Simplifications are listed in the [roadmap](roadmap.md#physics-simplifications). Every relation and data set is cited in [REFERENCES.md](../REFERENCES.md).

## How a system is laid out

The generator works from the star's mass: brightness, radius and colour follow main sequence relations, and the habitable zone and frost line follow the brightness. Planets are spaced by mutual Hill radii so the orbits stay stable. Rocky worlds form inside the frost line and giants beyond it. Gas giants get rings and moon families. An asteroid belt forms inside the innermost giant where there is room, with gaps at its resonances, and an ice belt beyond the last planet when that is a giant. Each rocky world gets a planet recipe of its own, written into its folder as `recipe.json`, so it can be baked again or edited.

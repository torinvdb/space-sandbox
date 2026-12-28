# Roadmap

Each phase ends at a gate that is checked with pictures and numbers. No phase starts before the one before it passes.

| Phase | Builds | Gate |
| --- | --- | --- |
| 0. Foundations | Recipe format, command line tool, check sheets, numbers file | The same recipe gives the same globe on two machines |
| 1. Planet from orbit | Plates, climate, rivers and biomes on the graphics card; sky, sea and clouds in a live viewer | Six planet classes pass the orbit and limb checklists |
| 1b. Star systems | Star from mass, stable planet spacing, moons and rings, Kepler and N-body viewer, one globe per rocky world | Two example systems bake and run; energy drift under 1e-4 a year in gravity mode |
| 1c. Studio and physics | Browser studio for making, editing and viewing; interiors solved from composition; periodic table data; air from Jeans escape | Solar system planets within 3.5% of real radius; every studio action covered by a test |
| 1d. Deep space | Comets, belts, meteor showers, black holes, and a time bar of dated events | The shadow and light bending match the textbook values; dust tails point away from the star; resonances land where the solar system has them |
| 1e. Air and weather | Sky from each world's gases, global weather simulation, volumetric cloud layers, aurora, seasons, snow, sound | Sky colours and optical depth match Earth and Mars; belts and storm spin match Earth; same seed gives the same weather |
| 2. Orbit to ground | Detail levels, erosion that follows global rivers, ground materials | A seamless descent; vista and ground checklists pass |
| 3. Living surface | Rocks, plants, lakes, weather, time of day | Three biomes pass at eye height at 60 frames a second |
| 4. Exports and skills | Godot first, then other engines; the full skill set | Two agents from different vendors finish the same brief |
| 1.0 | Public release, documentation site, live demo | Owner approval |

## Known limits today

- The globe is baked on the processor at up to a few hundred cells per cube face edge. One cell is tens of kilometres wide.
- The planet view and the ground view are two pages. There is no continuous descent yet, and a ground patch must be baked by command first.
- Past the edge of a ground patch the country is coarser: squares of a hundredth of the patch or more, one big river and its lakes, no small streams, and nobody can walk there. Trees stand on it out to 2.2 km from the eye, one for every three. Farther woods are a colour. A patch baked with `--no-around`, or before this existed, still ends in plain ground.
- Glaciers outside a patch are at most 320 m thick, and water in that country drains into the patch's edge as if it left there.
- The shade under trees comes from one map of how closed the crowns are. It does not follow single gaps, and the shadows of far trees are not drawn past 120 m from the view.
- Corals, anemones and kelp more than 7 m away use models with half the points around and along each part.
- Geese that cross overhead fly in a straight line at one height, and are not part of the simulated animals.
- Cliffs are pushed out from the height map by up to 9 m of ledges, blocks and clefts, drawn only. A walker, an animal and the water still meet the plain slope under them, the rock draws back within a few metres of the eye, and there are no caves or arches.
- There are three variants per kind. Dark areas remain beneath closed canopies.
- Water moves by a shallow-water model on the patch grid, 5 m to a cell. Rivers are held near their baked level by springs, and rain runs off far faster than real rain. There are no waterfalls.
- Clouds on the ground view are one layer of volumes with a bank of low cloud under it and a sheet of cirrus above. There are no rain shafts under single clouds. The planet view has three layers. March steps show as a fine dither, most at low `quality`.
- Lightning casts no shadows. Thunder has the right delay for its distance but does not echo off hills.
- The moon seen from the ground renders spherical solar phases and procedural maria albedo, though it does not cast directional phase-modulated lunar shadows.
- Local lights (vents, glowing animals, fireflies, the lamp) cast no shadows, and only the eight nearest are used at a time.
- The ground view has only been run in a software renderer. Its speed on a real graphics card is not measured.
- Weather is simulated in the viewers on a 128 by 64 grid, about 300 km a cell on an Earth-sized world. Fronts and storm spirals below that size are drawn, not simulated.
- Gas giants and the star are drawn, not simulated. Flying from the system to a planet hands over between two pages with a short fade.
- N-body mode uses a fixed step tied to the shortest orbit. Very close passes can still lose accuracy.
- Worlds in a system bake at 128 cells per face edge by default, so one cell is 50 to 100 km. Bake the system with `--size 256` for finer coasts and rivers.
- Turtles, rays, sharks, octopuses, reef fish, crabs, insects and jellyfish follow fixed paths. Grazers, predators, birds and schooling fish near the eye move by themselves, but they do not steer round trees or rocks.
- A kill seen on the ground is real to the slow simulation, which removes the animal and feeds the pack. The slow simulation also makes its own kills, which are not acted out.
- Body and head outlines are drawn by hand from anatomy books, not measured from scans. Random creatures borrow the nearest of these outlines.
- Animals have the outer shape of muscle over bone, not a layer of simulated muscle. Skin does not slide, and fat, moult and antler growth are left out. Only the nearest six carry layered fur.
- A crocodile walks with its body off the ground at every speed. It does not slide on its belly, and its gallop is that of any other four-legged animal.
- Skin follows at most three bones using Dual-Quaternion Skinning to preserve joint volume, though simulated muscle bulge and sliding fascia are not yet modelled.
- Limb proportions are measured for nine species. The other animals, and every random one, take theirs from a scale between a slow heavy animal and a runner. Horns and coat patterns are drawn from the planet's seed and can sit on a body that has other horns on Earth.
- A hunter's success is not set directly. It follows from speed, turning, stamina and how soon it is seen, and was only compared with field studies in rough terms.
- Drinking, the daily rest and hunts run on the view's own clock, a few minutes apart, so there is something to see. Thirst has no effect on the slow simulation.
- The wave of new grass crosses the simulated country once a year at a steady pace. It is not worked out from the planet's own rain belts.
- The feet of a running animal stay on the ground no longer than its legs can reach, so a fast stride is a little shorter than the published fit.
- Up to eight close beetles plant their feet on the rendered triangles. Legs stretch with the foot targets. Contact shadows use a soft footprint. The switch back to the simple walking mesh at 5.5 m from the spawn centre is abrupt and depends on the last instance refresh.
- Waves on a coast come in trains worked out from a map of the sea floor. The lip of a breaker follows a parabola and every breaker plunges: none spill or surge by the slope of the beach. Spray is drawn where waves break and moves no water. Waves do not bounce back from cliffs.
- Coral ridges are a regular pattern along the reef edge, 34 m apart. They do not grow, and the waves over them do not follow their channels.
- The planet and system views do not use the ground view's exposure and tone yet.
- Vents, deep fish and most reef pieces are placed by the viewer around the eye, not baked, so they differ from the baked sheet.
- The view from under the water surface is an approximation: Snell's window and the mirror outside it are drawn from the sky picture, not from the scene above.
- The sea floor map is per baked cell, tens of kilometres wide. A patch takes the kind of its centre cell.
- The sea ice edge is too straight, and there are no ocean currents in the baked climate. The ground view has a tidal stream and wind drift, the same across the whole patch, with the tide sped up to turn every four minutes.
- The fine ground relief shades itself but does not cast shadows on plants, and plants are set on the coarse ground, so on rough rock a stem can stand a few centimetres off the relief.
- A dry patch of ground lower than the water beside it floods only as far as one cell from the water.
- Wind is one direction and speed for the patch, with gusts on top. It does not flow round hills or through gaps. Waves all come from that wind and the swell lags it by about half a minute.
- Under water, sun shafts are shadowed with the sun's shadow map from above the water, so shadows fall along the unbent sun direction.
- Erosion strength depends a little on resolution.
- Gullies are cut by single drops that do not meet or pool. Their depth is held to a third of a cell. The finest rills, under a cell wide, are drawn in the shader and carry no water.
- Grass bends in squares half a metre wide, within 16 m of the eye. Trees do not give way.
- Trees far from the eye thin out: half are drawn past 500 m and a quarter past 1,100 m, each a little larger so the canopy stays closed. The simulation still counts them all.
- Tree leaves fade to cards from 24 to 32 m. Near broadleaf trees use about 57,000 triangles each. Both meshes are submitted in a narrow band around the fade. Understory and the switch to distant crown masses still use hard thresholds.
- The sun glint seen from orbit uses wind of 2 to 13 m/s from a noise pattern, not from the simulated wind.
- The flight from a planet to the ground joins two viewers with a fade near 200 km up. The planet's cells are tens of km wide, so the country between 200 km and 1 km up is not drawn. The weather on the ground starts from the simulated weather there, but single clouds do not match across the fade.
- A landing at night moves the sun on to 8:00 or 16:30 local time.
- The studio's holograms are drawn from a 192 by 96 resample of the baked globe, about 200 km a cell on an Earth-sized world. They show where land, sea and ice are, not fine detail. Use Rendered for the globe itself.
- The holo table draws orbits flat, with distances on a log scale so inner and outer planets both show. Inclinations are left out. The rendered 3D view uses true scale.

## Physics simplifications

- Black holes do not spin and carry no charge. Only the background sky and the disc are bent; planets, orbits and belts near the line of sight are drawn unbent, and planets behind the disc are hidden.
- A black hole's disc shines mostly in X-rays. It is drawn as if its hottest part were 6,000 K (`--discK` changes this), and its turning is slowed: near the inner edge a real orbit takes about seven thousandths of a second at ten Suns. The habitable zone counts total light and ignores what X-rays would do to air.
- The camera near a black hole is treated as standing still and far away, so the view is not corrected for its own depth in the pull.
- The supernova that makes a black hole would strip or scatter most planets. How these came to be there is not modelled.
- Comets give off water only. Jets, outbursts, break-up and the slow drift that jets cause are left out, and a comet never runs out of ice.
- Comet tails are drawn brighter than an eye would see them. Sizes and shapes are to scale.
- Two stars: planets take the mean light of both, so seasons and eclipses from the second star are left out of the climate. On rails the second star does not bend the orbits; gravity mode does. The planet and ground views are lit by the first star. The ground sky shows the second sun's disc and glow, but it casts no light or shadow of its own.
- The stable limits of a pair are fits for orbits in one plane and hold best where the smaller star has 10 to 50 percent of the mass.
- Belt bodies follow fixed Kepler orbits in both modes, so a thrown planet does not scatter them. About 14,000 stand for the millions in a real belt.
- Resonance gaps are placed by formula, not cleared by simulation. The 5:2 and 7:3 gaps use measured solar system widths scaled by the giant's mass.
- Meteor streams are the same every year, with a width taken from strong showers on Earth. The ground view has a clock for the hour but not yet for the date, so a shower is chosen from a list.
- The sky's stars are generated. They are the same from every world and do not shift with position.

- Equations of state are cold: no thermal pressure. Hot interiors would be a few percent larger.
- Three materials only: iron alloy, silicate rock and water. No separate crust, light elements in the core, or high pressure ice phases past ice VII.
- Gas giants and ice giants are not solved layer by layer. Their heavy element mass comes from a fit to measured giants and their radius from a mass to radius relation.
- Atmospheres use the Jeans rule at an exobase temperature estimated from the equilibrium temperature. Hydrodynamic escape, stellar wind stripping, CO2 cooling of the upper air and outgassing history are not modelled.
- The surface air pressure and greenhouse warming are taken from the atmosphere class, not computed from the gases.
- Ocean cover comes from a global water layer depth compared with the relief, calibrated on Earth's hypsometry, not from the baked terrain.
- Hand edits to orbits are not checked for stability. Two planets can be placed on crossing orbits; N-body mode in the viewer shows what follows.
- Rock wears at one rate everywhere on the globe. Hard and soft beds exist only in canyon patches.
- Each landform is set by the globe cell a patch sits in, so a patch does not blend from one landform to the next.
- The Earth check uses one seed: mean land height, landform shares and river lengths are tested on the default recipe at 128 cells a face.
- Valleys are cut to the shape and size ice leaves, where it would have been cold enough in an ice age.
- Glacier ice stands only in glacial valleys. Its thickness is worked out once, for ice that has settled, and it does not move while you watch. Cracks are drawn on a smooth surface.
- One spider sits on one web. It does not hunt or spin.
- Moons seen from a planet have made-up craters. Their orbits are right.
- In the view of deep space, far galaxies are drawn up to 9 times too large so that they can be seen. The galaxy and its neighbours are made up from measured shapes and spacings, not from a catalogue.
- Volcanoes have one vent and do not grow. An erupting one keeps a lava lake but sends out no flows, ash or gas.
- Dune fields repeat every 3 km and do not move while you watch.
- The living world has six kinds of tree and three kinds of animal: a light grazer, a heavy grazer and a predator. Shrubs, ferns, reeds, birds, insects and sea life do not live or die.
- A creature's weight comes from the volume of simple shapes and its top speed from its weight and legs, so both are estimates. Fitness adds up a few rules of thumb. It is a guide for breeding, not a forecast.
- A creature placed on a planet does not go on evolving there beyond the small drift of traits every animal has.
- Placed flyers and swimmers feed, breed, age and die one by one in parties over up to 9 km of country, which mirrors the patch. What they eat is a store of food in each 256 m square that grows back, not the fish and insects drawn. The party nearest the eye is drawn close to it, wherever the simulation has it, with at most 14 of its members, and nests are placed where the picture can show them. Their traits do not evolve on a patch: only size is inherited.
- A year of the living world is 365 days on every planet.
- Predators come to a tenth to a half of the 0.9% of prey mass measured on Earth (Carbone and Gittleman 2002).
- Traits change faster than in nature, so that a change shows within a few centuries.
- The land around a patch is taken to be like the patch. Animals that walk out of the simulated country come back in on the other side.
- The same seed gives the same history at the same step length. The viewer takes longer steps at higher speeds, so a history watched at 100 years a second differs in detail from one at a year a second.
- Dead wood rots at one rate for every kind of tree. Standing dead trees keep their size until they fall. Logs feed no nutrients back into the soil and shelter no seedlings. Mushrooms are placed by the viewer and do not follow the simulation.
- Fire does not make its own wind, and rain does not put it out.
- Smoke rises and drifts on a grid that follows the ground. It has no pressure step, so it does not pile up against cliffs, and it casts no shadow on the ground.
- Ice ages use the cycles of Earth's orbit on every planet, with Earth's cooling. The real cycles of a system's own planets are not worked out.
- Ice sheets have no moving ice inside, no bedrock that sinks under them and no icebergs. Mountains and rivers do not change over the 400,000 years.
- Weather is one layer of air with random stirring where the temperature falls fastest toward the pole. It has highs, lows, belts and moist air, but no true fronts, no jet at height and no mountains that split the flow.
- Tropical cyclones form and move by rule over sea warmer than 26.5 C. Their winds are added to the layer, not grown from it.
- The baked climate gives the mean temperature and rain. The simulated weather does not feed back into it.
- Air pressure is one value for each atmosphere class. Dust on thin worlds and haze on thick ones are set amounts, with no dust storms.
- Snow on the ground view builds and melts by simple rates per hour. It has no depth, and does not drift or slide.
- Magnetic poles are tilted 10 degrees on every world, and stellar wind is taken as the Sun's, thinned by distance.
- Planets made on their own (not in a system) get physics numbers in the studio, but their bake still uses the recipe's radius.
- Systems baked before the physics was added have no make-up data. Bake them again to see it.
- Element shares come from fixed Earth mantle and core compositions scaled by the star's iron to magnesium ratio. Trace elements outside those tables show as zero.

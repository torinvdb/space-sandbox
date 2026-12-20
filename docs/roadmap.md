# Roadmap

Each phase ends at a gate that is checked with pictures and numbers. No phase starts before the one before it passes.

| Phase | Builds | Gate |
| --- | --- | --- |
| 0. Foundations | Recipe format, command line tool, check sheets, numbers file | The same recipe gives the same globe on two machines |
| 1. Planet from orbit | Plates, climate, rivers and biomes on the graphics card; sky, sea and clouds in a live viewer | Six planet classes pass the orbit and limb checklists |
| 1b. Star systems | Star from mass, stable planet spacing, moons and rings, Kepler and N-body viewer, one globe per rocky world | Two example systems bake and run; energy drift under 1e-4 a year in gravity mode |
| 1c. Studio and physics | Browser studio for making, editing and viewing; interiors solved from composition; periodic table data; air from Jeans escape | Solar system planets within 3.5% of real radius; every studio action covered by a test |
| 2. Orbit to ground | Detail levels, erosion that follows global rivers, ground materials | A seamless descent; vista and ground checklists pass |
| 3. Living surface | Rocks, plants, lakes, weather, time of day | Three biomes pass at eye height at 60 frames a second |
| 4. Exports and skills | Godot first, then other engines; the full skill set | Two agents from different vendors finish the same brief |
| 1.0 | Public release, documentation site, live demo | Owner approval |

## Known limits today

- The globe is baked on the processor at up to a few hundred cells per cube face edge. One cell is tens of kilometres wide.
- The planet view and the ground view are two pages. There is no continuous descent yet, and a ground patch must be baked by command first.
- A ground patch ends at its edge. Beyond it the country is drawn as plain ground in the patch's average colour, with no hills.
- Shading smooths cliff normals and suggests talus and channels. Grid steps in the outline and tall single-cell river banks remain in the mesh. The cliff shadow offset can soften contact at a narrow ledge.
- There are three variants per kind. Dark areas remain beneath closed canopies.
- Water moves by a shallow-water model on the patch grid, 5 m to a cell. Rivers are held near their baked level by springs, and rain runs off far faster than real rain. There are no breaking waves, splashes or waterfalls.
- Clouds are one layer of volumes. There is no high cirrus, and no rain shafts under single clouds. March steps show as a fine dither, most at low `quality`.
- Lightning has bolts and lights the clouds and ground, but makes no sound and casts no shadows.
- At night the moon and stars light the ground, but there is no twilight glow after sunset and the moon has no phases.
- Local lights (vents, glowing animals, fireflies, the lamp) cast no shadows, and only the eight nearest are used at a time.
- The ground view has only been run in a software renderer. Its speed on a real graphics card is not measured.
- Clouds and storms are drawn in the viewers. They follow climate belts and the sea but are not stored maps from the baked climate.
- Gas giants and the star are drawn, not simulated. Flying from the system to a planet hands over between two pages with a short fade.
- N-body mode uses a fixed step tied to the shortest orbit. Very close passes can still lose accuracy.
- Worlds in a system bake at 128 cells per face edge by default, so one cell is 50 to 100 km. Bake the system with `--size 256` for finer coasts and rivers.
- Animals follow fixed paths: fish, turtles and birds circle, crabs scuttle to and fro, jellyfish drift. They do not flee, feed or steer round obstacles, and none are stored in the patch.
- Up to eight close beetles plant their feet on the rendered triangles. Legs stretch with the foot targets. Contact shadows use a soft footprint. The switch back to the simple walking mesh at 5.5 m from the spawn centre is abrupt and depends on the last instance refresh.
- Vents, deep fish and most reef pieces are placed by the viewer around the eye, not baked, so they differ from the baked sheet.
- The view from under the water surface is an approximation: Snell's window and the mirror outside it are drawn from the sky picture, not from the scene above.
- The sea floor map is per baked cell, tens of kilometres wide. A patch takes the kind of its centre cell.
- The sea ice edge is too straight, and there are no ocean currents in the baked climate. The ground view has a tidal stream and wind drift, the same across the whole patch, with the tide sped up to turn every four minutes.
- The fine ground relief does not cast shadows, and plants are set on the coarse ground, so on rough rock a stem can stand a few centimetres off the relief.
- A dry patch of ground lower than the water beside it floods only as far as one cell from the water.
- Wind is one direction and speed for the patch, with gusts on top. It does not flow round hills or through gaps. Waves all come from that wind and the swell lags it by about half a minute.
- Under water, sun shafts are shadowed with the sun's shadow map from above the water, so shadows fall along the unbent sun direction.
- Erosion strength depends a little on resolution.
- Tree leaves fade to cards from 24 to 32 m. Near broadleaf trees use about 57,000 triangles each. Both meshes are submitted in a narrow band around the fade. Understory and the switch to distant crown masses still use hard thresholds.
- The studio's holograms are drawn from a 192 by 96 resample of the baked globe, about 200 km a cell on an Earth-sized world. They show where land, sea and ice are, not fine detail. Use "Real view" for the rendered globe.
- The holo table draws orbits flat, with distances on a log scale so inner and outer planets both show. Inclinations are left out. The rendered 3D view uses true scale.

## Physics simplifications

- Equations of state are cold: no thermal pressure. Hot interiors would be a few percent larger.
- Three materials only: iron alloy, silicate rock and water. No separate crust, light elements in the core, or high pressure ice phases past ice VII.
- Gas giants and ice giants are not solved layer by layer. Their heavy element mass comes from a fit to measured giants and their radius from a mass to radius relation.
- Atmospheres use the Jeans rule at an exobase temperature estimated from the equilibrium temperature. Hydrodynamic escape, stellar wind stripping, CO2 cooling of the upper air and outgassing history are not modelled.
- The surface air pressure and greenhouse warming are taken from the atmosphere class, not computed from the gases.
- Ocean cover comes from a global water layer depth compared with the relief, calibrated on Earth's hypsometry, not from the baked terrain.
- Hand edits to orbits are not checked for stability. Two planets can be placed on crossing orbits; N-body mode in the viewer shows what follows.
- Planets made on their own (not in a system) get physics numbers in the studio, but their bake still uses the recipe's radius.
- Systems baked before the physics was added have no make-up data. Bake them again to see it.
- Element shares come from fixed Earth mantle and core compositions scaled by the star's iron to magnesium ratio. Trace elements outside those tables show as zero.

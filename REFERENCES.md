# References

Every technique in this repository is written from a published source or a permissively licensed one. Add a row before you add a technique.

| Used in | Technique | Source | Licence or status |
| --- | --- | --- | --- |
| `src/core/hash.ts` | 32-bit integer mixer "lowbias32" | Chris Wellons, "Prospecting for Hash Functions" (2018) | Public domain |
| `src/core/hash.ts` | FNV-1a string hash | Fowler, Noll, Vo | Public domain |
| `src/core/noise.ts` | Gradient noise with quintic fade and 12 edge gradients | Ken Perlin, "Improving Noise", SIGGRAPH 2002 | Published paper, own implementation |
| `src/core/noise.ts` | Fractal and ridged sums of noise | Musgrave, Kolb, Mace, "The Synthesis and Rendering of Eroded Fractal Terrains", SIGGRAPH 1989 | Published paper, own implementation |
| `src/core/cubesphere.ts` | Cube faces projected to a sphere | Standard construction, public knowledge | Not applicable |
| `src/core/tectonics.ts` | Plates as cells around random centres, with rigid rotation giving edge closing speed | Plate kinematics as in any geology text (Euler poles); cell partition after Worley, "A Cellular Texture Basis Function", SIGGRAPH 1996 | Published, own implementation |
| `src/core/globe.ts` | Biome choice from temperature and rainfall | Whittaker, "Communities and Ecosystems" (1975) | Published, own thresholds |
| `src/core/tectonics.ts`, `src/core/erosion.ts` | Mountains from an uplift map carved by rivers | Cordonnier et al., "Large Scale Terrain Generation from Tectonic Uplift and Fluvial Erosion", Eurographics 2016 | Published paper, own implementation |
| `src/core/erosion.ts` | Priority flood for drainage through hollows | Barnes, Lehman, Mulla, "Priority-Flood" (2014) | Published paper, own implementation |
| `src/core/erosion.ts` | Implicit stream power erosion in drainage order | Braun and Willett, "A very efficient O(n), implicit and parallel method to solve the stream power equation" (2013) | Published paper, own implementation |
| `src/core/craters.ts` | Crater depth, rim and floor shapes; size distribution | Melosh, "Impact Cratering: A Geologic Process" (1989) | Published, simplified |
| `src/core/climate.ts` | Three-cell wind belts, moisture carried downwind, rain forced by rising ground | Standard climatology, for example Barry and Chorley, "Atmosphere, Weather and Climate" | Published, own model |
| `src/core/globe.ts` | Dry limit for deserts and steppe | Koppen climate classification | Published, own thresholds |
| `viewer/shader.js` | Single scattering atmosphere with Rayleigh and Mie terms | Nishita et al., "Display of the Earth Taking into Account Atmospheric Scattering", SIGGRAPH 1993 | Published paper, own implementation |
| `viewer/shader.js` | Filmic tone curve | Narkowicz, "ACES Filmic Tone Mapping Curve" (2016) | Public domain fit |
| `viewer/shader.js` | Hash without sine for shader noise | Dave Hoskins, "Hash without Sine" | MIT |
| `src/render/png.ts` | PNG file layout | W3C PNG specification | Open standard |
| `src/core/region.ts` | Valleys cut by the stream power law on a fine grid; slopes limited to the angle loose rock holds | Braun and Willett (2013), as above; talus slumping after Musgrave, Kolb, Mace (1989) | Published papers, own implementation |
| `src/core/region.ts` | Soil moisture from drained area and slope | Beven and Kirkby, "A physically based, variable contributing area model of basin hydrology" (1979), the topographic wetness index | Published, simplified |
| `src/core/plants.ts` | One candidate per jittered grid square, kept by a chance that depends on the site | Cook, "Stochastic Sampling in Computer Graphics" (1986) for the jittered grid; Deussen et al., "Realistic Modeling and Rendering of Plant Ecosystems", SIGGRAPH 1998 for site-driven planting | Published papers, own rules |
| `viewer/flora.js` | Trees as recursive branches with fixed angles, length ratios and golden-angle turns | Honda, "Description of the form of trees by the parameters of the tree-like body" (1971); Weber and Penn, "Creation and Rendering of Realistic Trees", SIGGRAPH 1995 | Published papers, own implementation |
| `viewer/flora.js` | Leaf cards with normals bent away from the crown centre | Common practice in real-time foliage, public knowledge | Not applicable |
| `viewer/ground-shaders.js` | Fresnel reflection | Schlick, "An Inexpensive BRDF Model for Physically-based Rendering" (1994) | Published paper |
| `viewer/ground-shaders.js` | Colour lost with depth in water | Beer-Lambert law | Public knowledge |
| `viewer/ground-shaders.js` | Shadow map with percentage closer filtering | Williams, "Casting Curved Shadows on Curved Surfaces" (1978); Reeves, Salesin, Cook (1987) | Published papers, own implementation |
| `viewer/cloud-noise.js`, `viewer/ground-shaders.js` | Cloud shapes from tiling Perlin-Worley and Worley noise volumes, with a height profile and edge wear | Schneider and Vos, "The Real-time Volumetric Cloudscapes of Horizon Zero Dawn", SIGGRAPH 2015 course | Published course notes, own implementation |
| `viewer/ground-shaders.js` | Cloud lighting: Beer-Lambert march toward the sun, with slower-fading terms standing in for light scattered many times | Hillaire, "Physically Based Sky, Atmosphere and Cloud Rendering in Frostbite", SIGGRAPH 2016 course; Wrenninge, Kulla, Lundqvist, "Oz: The Great and Volumetric" (2013) | Published, own weights |
| `viewer/ground-shaders.js` | Henyey-Greenstein phase function | Henyey and Greenstein, "Diffuse radiation in the Galaxy" (1941) | Published paper |
| `viewer/ground-shaders.js` | Sun shafts by marching the air against shadow maps | Toth and Umenhoffer, "Real-time Volumetric Lighting in Participating Media", Eurographics 2009 | Published paper, own implementation |
| `viewer/ground-shaders.js` | Interleaved gradient noise to hide march steps | Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare", SIGGRAPH 2014 course | Published constants |
| `viewer/ground-shaders.js` | Cell noise for stones, leaf litter and cracks | Worley, "A Cellular Texture Basis Function", SIGGRAPH 1996 | Published paper, own implementation |
| `viewer/ground.js` | Lightning paths by repeated midpoint displacement | Fournier, Fussell, Carpenter, "Computer Rendering of Stochastic Models" (1982) | Published paper, own implementation |
| `viewer/water-sim.js` | Shallow water moved through pipes between grid cells | O'Brien and Hodgins, "Dynamic Simulation of Splashing Fluids" (1995); Mei, Decaudin, Hu, "Fast Hydraulic Erosion Simulation and Visualization on GPU" (2007) | Published papers, own implementation |
| `src/core/system.ts` | Star luminosity and radius from mass | Main sequence mass-luminosity and mass-radius relations, for example Kippenhahn, Weigert, Weiss, "Stellar Structure and Evolution" | Published, own fit |
| `src/core/system.ts` | Habitable zone edges from luminosity | Kopparapu et al., "Habitable Zones around Main-sequence Stars: New Estimates", ApJ 2013 | Published, simplified |
| `src/core/system.ts` | Planet spacing in mutual Hill radii | Chambers, Wetherill, Boss, "The Stability of Multi-Planet Systems", Icarus 1996 | Published, own rule |
| `src/core/system.ts` | Equilibrium temperature from luminosity, distance and albedo | Radiative balance, public knowledge | Not applicable |
| `viewer/sim/orbit.js` | Kepler orbits: Kepler's equation by Newton iteration, orbital elements to position and velocity | Murray and Dermott, "Solar System Dynamics" (1999) | Published, own implementation |
| `viewer/sim/orbit.js` | N-body gravity by kick-drift-kick leapfrog with softening | Hut, Makino, McMillan, "Building a Better Leapfrog", ApJ 1995 | Published, own implementation |
| `viewer/system-shaders.js`, `viewer/main.js` | Star colour from temperature | Tanner Helland, "How to Convert Temperature (K) to RGB" (2012) | Published fit |
| `viewer/system-shaders.js` | Limb darkening of the star disc | Linear limb darkening law, public knowledge | Not applicable |
| `viewer/shader.js` | Optical depth toward the sun by the Chapman function approximation | Schüler, "An Approximation to the Chapman Grazing-Incidence Function for Atmospheric Scattering", GPU Pro 3 (2012) | Published, own implementation |
| `viewer/shader.js` | Ozone absorption layer and a multiple scattering term | Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", EGSR 2020 | Published paper, own simplified version |
| `viewer/shader.js` | Sun glitter on water with the GGX distribution | Walter et al., "Microfacet Models for Refraction through Rough Surfaces", EGSR 2007 | Published paper |
| `src/core/globe.ts` | Deltas, mangrove, salt flat and sand sea rules | Standard physical geography, for example Strahler, "Physical Geography" | Published, own thresholds |
| `src/core/region.ts` | Dune profile: long windward slope, short slip face at the angle of repose | Bagnold, "The Physics of Blown Sand and Desert Dunes" (1941) | Published, own shape |
| `src/core/globe.ts` | Sea floor kinds from depth, sea temperature, river silt and plate edges | Standard marine ecology and geology, for example Castro and Huber, "Marine Biology"; Kennett, "Marine Geology" | Published, own thresholds |
| `viewer/ground-shaders.js` | Light lost per metre in clear sea water, by colour | Pope and Fry, "Absorption spectrum (380-700 nm) of pure water", Applied Optics 1997 | Published data; red set below the measured value so reef colour carries a few metres |
| `viewer/ground-shaders.js` | Snell's window: the sky seen from under water inside 48.6 degrees of straight up | Snell's law of refraction, public knowledge | Not applicable |
| `viewer/ground-shaders.js` | Caustics as ridges where two drifting noise fields cross | Common real-time approximation, public knowledge | Not applicable |
| `viewer/weather.js` | Wave height and period for a wind speed and fetch (fetch-limited growth, capped at a fully developed sea) | Hasselmann et al., "Measurements of wind-wave growth and swell decay during the Joint North Sea Wave Project (JONSWAP)" (1973); Pierson and Moskowitz, J. Geophys. Res. 69 (1964) | Published fits |
| `viewer/weather.js` | Surface drift at about 3% of the wind speed | Standard oceanography, for example Stewart, "Introduction to Physical Oceanography" | Published rule of thumb |
| `viewer/ground-shaders.js` | Gerstner (trochoidal) waves summed in trains, and the dispersion relation for their speed | Gerstner (1802); Tessendorf, "Simulating Ocean Water", SIGGRAPH course notes (2001) | Published method, own code |
| `viewer/ground-shaders.js` | Water motion under a wave shrinking as e^(-kd); waves breaking where height is about 0.78 of depth | Airy linear wave theory; McCowan (1894), public knowledge | Not applicable |
| `viewer/ground-shaders.js` | Whitecaps starting at about 4 to 5 m/s of wind | Monahan and O'Muircheartaigh, "Optimal power-law description of oceanic whitecap coverage", J. Phys. Oceanogr. (1980) | Published threshold |
| `viewer/ground-shaders.js` | Light scattered by sea water summed along the view ray, with sunlight marched through the shadow map for shafts | Single scattering in a participating medium, public knowledge | Not applicable |
| `viewer/shader.js` | Molten rock glowing red above about 525 C | Draper point, public knowledge | Not applicable |
| `viewer/flora.js` | Crowns built from leaf clusters around a solid core, with normals bent away from the crown's centre for soft, volumetric shading | Common real-time foliage practice, public knowledge | Not applicable |
| `viewer/flora.js`, `viewer/ground-shaders.js` | Leaves as folded blades on shoots, alternate (distichous) or spiral (golden angle) leaf arrangement, outline and veins cut in the shader, needle and leaflet sprays widened to a pixel at distance | Botany of phyllotaxis, public knowledge; common real-time foliage practice | Not applicable |
| `viewer/flora.js` | Giant kelp form: holdfast, stipes, a gas float (pneumatocyst) at the base of each blade, surface canopy | North, "The Biology of Giant Kelp Beds (Macrocystis) in California" (1971) | Published description, own model |
| `viewer/flora.js`, `viewer/ground.js` | Reef zones: branching and table coral on the shallow top, plates, sponges and fans on deeper slopes | Veron, "Corals of the World" (2000); Sheppard, Davy, Pilling, "The Biology of Coral Reefs" (2009) | Published description, own weights |
| `viewer/flora.js`, `viewer/ground.js` | Vent chimneys, black and white smokers, tube worm (Riftia) clusters, bacterial mats | Van Dover, "The Ecology of Deep-Sea Hydrothermal Vents" (2000) | Published description, own model |
| `viewer/ground-shaders.js` | Marine snow drifting in deep water | Alldredge and Silver, "Characteristics, dynamics and significance of marine snow", Progress in Oceanography 1988 | Published description |
| `viewer/ground-shaders.js` | White balance under water by undoing a set distance of absorption | Common underwater photography practice | Not applicable |
| `viewer/system-shaders.js` | Eclipse shadows with a penumbra that widens with distance from the caster | Umbra and penumbra geometry of an extended light source, public knowledge | Not applicable |
| `src/core/elements.ts` | Atomic number, symbol, name, standard atomic weight, density, period, group, block for all 118 elements | IUPAC, "Standard atomic weights of the elements 2021", Pure Appl. Chem. 2022; densities from the CRC Handbook as compiled in the `periodictable` Python package 2.1.0 (Kienzle et al.) | Public domain data |
| `src/core/elements.ts`, `src/core/composition.ts` | Solar photosphere abundances | Asplund, Grevesse, Sauval, Scott, "The Chemical Composition of the Sun", ARA&A 2009 | Published data |
| `src/core/interior.ts` | Hydrostatic equilibrium integrated in mass with fourth order Runge-Kutta; central pressure by bisection | Seager, Kuchner, Hier-Majumder, Militzer, "Mass-Radius Relationships for Solid Exoplanets", ApJ 2007 | Published method, own implementation |
| `src/core/interior.ts` | Vinet equation of state; epsilon iron parameters | Vinet et al., J. Geophys. Res. 1987; Anderson et al., "The equation of state of epsilon iron" (2001), as tabulated by Seager et al. 2007 | Published data |
| `src/core/interior.ts` | Third order Birch-Murnaghan equation of state | Birch, "Finite Elastic Strain of Cubic Crystals", Phys. Rev. 1947 | Published |
| `src/core/interior.ts` | Olivine and bridgmanite (MgSiO3 perovskite) parameters; 23 GPa transition | Downs et al. 1996 (olivine); Karki et al., Phys. Rev. B 2000 (perovskite); Ringwood, "Composition and Petrology of the Earth's Mantle" (1975) | Published data |
| `src/core/interior.ts` | Ice VII parameters and the 2.2 GPa liquid water to ice VII boundary | Frank, Fei, Hu, "Constraining the equation of state of fluid H2O to 80 GPa", GCA 2004 | Published data |
| `src/core/composition.ts` | Mantle oxides of the bulk silicate Earth | McDonough and Sun, "The composition of the Earth", Chem. Geol. 1995 | Published data |
| `src/core/composition.ts` | Core alloy (Fe, Ni, light elements) | McDonough, "Compositional model for the Earth's core", Treatise on Geochemistry 2003 | Published data |
| `src/core/composition.ts`, `src/core/system.ts` | Core share from the star's iron, magnesium and silicon; spread of [Fe/H] and Fe/Mg between stars | Dorn et al., A&A 2015; Hinkel et al., "Stellar Abundances in the Solar Neighborhood: The Hypatia Catalog", AJ 2014 | Published, own simplified rule |
| `src/core/system.ts` | Giant planet rate rising as 10^(2 [Fe/H]) | Fischer and Valenti, "The Planet-Metallicity Correlation", ApJ 2005 | Published fit |
| `src/core/composition.ts` | Heavy element mass of giant planets | Thorngren, Fortney, Murray-Clay, Lopez, "The Mass-Metallicity Relation for Giant Planets", ApJ 2016 | Published fit |
| `src/core/composition.ts` | Jeans escape: a gas stays when escape speed is at least six times its thermal speed | Catling and Kasting, "Atmospheric Evolution on Inhabited and Lifeless Worlds" (2017) | Published rule of thumb |
| `src/core/system.ts` | Runaway greenhouse limit for liquid water | Kasting, Whitmire, Reynolds, "Habitable Zones around Main Sequence Stars", Icarus 1993 | Published, simplified |
| `src/core/composition.ts`, `src/core/system.ts` | Roche limit for a fluid satellite, 2.44 (rho_planet / rho_ring)^(1/3) | Roche (1849); Murray and Dermott, "Solar System Dynamics" (1999) | Public knowledge |
| `src/core/system.ts` | Ocean cover from a global water layer depth and the relief | Own fit to Earth's hypsometric curve (Cogley, "Continental margins and the extent and number of the continents", Rev. Geophys. 1984) | Own fit |
| `viewer/holo.js` | Pinhole perspective projection from a look-at camera basis | Standard computer graphics, for example Foley, van Dam, Feiner, Hughes, "Computer Graphics: Principles and Practice" | Public knowledge |
| `viewer/holo.js` | Equal-area thinning of a latitude and longitude grid by the cosine of latitude | Lambert cylindrical equal-area projection, public knowledge | Not applicable |
| `viewer/materials.js` | Periodic noise at several scales, surface normals from height differences | Musgrave et al. (1989), above; Blinn, "Simulation of Wrinkled Surfaces", SIGGRAPH 1978 | Published methods, own implementation |
| `viewer/ground-shaders.js` | Random tile translations blended over triangles | Heitz and Neyret, "High-Performance By-Example Noise using a Histogram-Preserving Blending Operator", 2018 | Own simplified blend without histogram correction |
| `viewer/materials.js` | Mineral colours from the bulk fractions in `src/core/composition.ts` | Project element tables above, artist-selected colours | Display heuristic |
| `viewer/flora.js` | Branch collars and shared branching at two resolutions | Weber and Penn (1995), above | Own geometry |
| `viewer/ground-shaders.js` | Flexible branches and faster leaf motion | Stam, "Stochastic Dynamics: Simulating the Effects of Turbulence on Flexible Structures", 1997 | Own procedural approximation |
| `viewer/ground-shaders.js` | Complementary pixel coverage between levels of detail | Cook, "Stochastic Sampling in Computer Graphics", 1986 | Own screen-door blend |
| `viewer/ground-shaders.js` | Diffuse light through a leaf | Hanrahan and Krueger, "Reflection from Layered Surfaces Due to Subsurface Scattering", 1993 | Own thin surface approximation |
| `viewer/beetle.js` | Alternating tripods and stance overlap | R. J. Full and M. S. Tu, "Mechanics of six-legged runners", Journal of Experimental Biology 148 (1990) | Published gait description, own timing and geometry |
| `viewer/ground-shaders.js` | Stance targets and local contact darkening | Kovar, Schreiner and Gleicher, "Footskate Cleanup for Motion Capture Editing" (2002), and Landis, "Production-Ready Global Illumination" (2002) | Own procedural anchors and analytic falloff |
| `viewer/landform.js` | Shaded relief from elevation gradients and relative elevation at two scales | Horn, "Hill Shading and the Reflectance Map" (1981), Weiss, "Topographic Position Index and Landforms Analysis" (2001) | Published methods, own filter and weights |
| `viewer/ground-shaders.js` | Plane projections blended by surface orientation, drainage and loose rock | Geiss, "Generating Complex Procedural Terrains Using the GPU", GPU Gems 3 (2007), Beven and Kirkby (1979) and Musgrave et al. (1989) above | Own two-plane projection and display approximations |

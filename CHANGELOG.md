# Changelog

All notable changes to **space-sandbox** are documented here.

## Unreleased

- Made the Detail selector (Full, Balanced, Fast) scale plant and tree swap distances, grass and clutter reach, close-up ground relief, and cloud raymarching alongside render resolution, fixed the URL parameter collision where `detail=fast` produced `NaN`, and reduced per-frame allocation and culling overhead in the ground viewer.
- Added an on-screen performance telemetry HUD with live FPS, frame-time sparkline, triangle and draw counts, resolution, detail/LOD readout, GPU info, and one-click spec report copy across the WebGPU viewers.
- Added lightweight `npm audit` vulnerability scanning to CI and configured weekly Dependabot updates for npm and GitHub Actions.

- Upgraded procedural creature geometry with spatial-accelerated signed-distance meshing, volume-preserving Taubin smoothing, sculpted orbital eye sockets, eyelids, nasal bridges, whiskers, tapered tails, shark gill slits, and feathered local-UV mane/tail/plume hair cards with transferred smooth normals.
- Replaced linear skinning with Dual-Quaternion Skinning (DQS) for creatures in both the Creature Lab and ground viewer, eliminating joint pinching and galloping shoulder-chest skin drag.
- Upgraded biomechanical locomotion with smoother foreleg swing and pastern break-over, stance suspension cushioning, spinal counter-rotation, and compact swept-back folded wings.
- Rebuilt fur, hair-card, eye, and studio shaders with triplanar soft alpha-blended fur shells, dual-lobe Marschner hair sheen, photorealistic radial iris/limbal-ring/cornea eye shading, and 3-point studio lighting with camera presets.
- Rebuilt low-poly ambient animals and sea life (birds, butterflies, dragonflies, crabs, jellyfish, deep-sea fish, and sea stars) with detailed sculpted anatomy.
- Overhauled flora, foliage, and reefs: botanical species-specific serrated/lobed/needle/tropical leaf atlas, fluted pleated saguaro cacti with curved arms, ringed palm trunks with coconuts and lower skirt fronds, curled dead-leaf litter, stratified boulders, and 3D labyrinth-ridged brain corals.
- Upgraded all 12 compute-generated 1024x1024 PBR terrain material tiles (quartz-veined fractured rock, asymmetric wind-rippled sand, glossy puddle mud, crystalline sastrugi snow, moss-furrowed bark, carbonate reef sand, and layered leaf litter).
- Enhanced ground, sky, and underwater shaders with 3D phase-lit lunar disc and maria, Belt of Venus twilight glow, chromatic-dispersed underwater caustics, richer Indo-Pacific coral palettes, sedimentary cliff strata, canopy-occluded wet reflections, and warmer dappled canopy bounce lighting.
- Added zero-dependency glTF 2.0 binary (`.glb`) export in the Creature Lab and CLI (`space-sandbox creature --glb`), welded indexed rendering in the Creature Lab, GitHub Actions CI, and open-source package metadata.
- Added a hardware-GPU storyboard director (`film` command) with raw RGBA frame streaming into hardware video encoding, smooth spline camera paths, a calm ambient soundtrack synthesizer, preview contact sheets, an animated cosmic sandbox logo, and the official Space Sandbox trailer and logo assets.

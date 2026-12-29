# procedural-webgpu-voxel-engine

Raw WebGPU engine demo. No libraries, no build step, no asset files.

    python3 -m http.server   # in this folder, then open http://localhost:8000

- `js/world.js`: room generator (mesh, voxels, decay map, lamp). Pure maths, runs in a worker.
- `js/shaders.js`: all WGSL. Order: shared, rooms, probes, fog, far view, materials, post.
- `js/main.js`: streaming, portal culling, passes, frame loop, controls. Tuning table `QUALITY` is at the top.
- `tools/shot.js`: renders fixed views headless with Playwright, for checking changes.

## Frame
1. Flashlight shadow map (only when it moved). Sun shadow map only when rooms stream in.
2. Light probes: N blocks of 24x4x24, three quarters of them in visible rooms, a quarter of the budget once the light has settled. Rays leap: every empty voxel stores its distance to the nearest solid.
3. Far view: a few 64x64 tiles into the spare panorama, cross-faded when complete.
4. Fog volume, one march per column.
5. Floor mirror: all floors share one plane, so one small mirrored picture serves every puddle. Skipped when no wet or glossy floor is visible.
6. Rooms (nearest first), orbs, sky in one 4x MSAA pass. Depth and MSAA colour are discarded, never written to memory.
7. Bloom, then tone map + sharpen + upscale in one pass.

## Levels of detail along a corridor
- Up to 11 m: full mesh. Beyond: the same index buffer, stopped before the fine detail.
- Past the loaded window (18 m or more): no geometry. The background shader walks from room to room through a 64x20 texel table (`farTable`), up to 16 rooms.

## Measurements
Arm Valhall phone, medium, 912x1648, before the changes above (ms):
far view 1.65, fog 0.07, light probes 6.53, rooms 25.94, bloom and output 1.93. Average 22.2 fps.

Same phone, high, 960x1736, after them: far view 2.11, fog 0.19, light probes 2.17, floor mirror 0.55,
rooms 14.23, bloom and output 1.87. Average 36.3 fps. Pass times in both runs lean towards the final seconds;
newer benchmarks average the whole run.

First cost test (high, flashlight on, rooms pass): 22.2 with everything, 20.1 without the rust and moss layer,
19.4 without sun and flashlight, 21.6 without antialiasing, 15.3 with every tested feature off. Parallax,
mirror lookup and probe lookup were within noise.

The panel has a cost test that replays the same frames with one feature removed at a time.

## Optimisation candidates
- 16-bit shader floats where the GPU offers them.
- Fewer probes in open air (50 cm grid away from surfaces).
- Rendering only the half of the panorama that visible windows face.

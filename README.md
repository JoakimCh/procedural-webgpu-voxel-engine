# procedural-webgpu-voxel-engine

Raw WebGPU engine demo. No libraries, no build step, no asset files.

    python3 -m http.server   # in this folder, then open http://localhost:8000

- `js/world.js`: room generator (mesh, voxels, decay map, lamp). Pure maths, runs in a worker.
- `js/shaders.js`: all WGSL. Order: shared, rooms, probes, fog, far view, materials, post.
- `js/main.js`: streaming, portal culling, passes, frame loop, controls. Tuning table `QUALITY` is at the top.
- `tools/shot.js`: renders fixed views headless with Playwright, for checking changes.

## Frame
1. Flashlight shadow map (only when it moved). Sun shadow map only when rooms stream in.
2. Light probes: N blocks of 24x4x24, three quarters of them in visible rooms. Copied into the 168x16x96 grid.
3. Far view: a few 64x64 tiles into the spare panorama, cross-faded when complete.
4. Fog volume, one march per column.
5. Rooms, orbs, sky in one 4x MSAA pass. Depth and MSAA colour are discarded, never written to memory.
6. Bloom, then tone map + sharpen + upscale in one pass.

## Optimisation candidates
- Empty-space skipping for the voxel march (4x4x4 occupancy level).
- Low-tier shader without the rust layer fetch where the decay map says there is none.
- 16-bit shader floats where the GPU offers them.
- Stop updating probes that have settled.
- Rendering only the half of the panorama that visible windows face.

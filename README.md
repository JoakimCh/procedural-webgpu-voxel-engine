# procedural-webgpu-voxel-engine

Raw WebGPU engine demo. No libraries, no build step, no asset files.

    python3 -m http.server   # in this folder, then open http://localhost:8000

- `js/mesh.js`: mesh builder. `js/props.js`, `js/objects.js`: things that can be pushed or opened.
- `js/world.js`: room generator (mesh, voxels, decay map, lamp). Pure maths, runs in a worker.
- `js/menu.js`: the menu and its tabs, fullscreen, the build number. A new tab is a button and a section in `index.html`, and `tab('name', { show, hide })` where it is filled.
- `js/action.js`: the one action E and the Use button do, and the line of text that tells it.
- `js/font.js`, `js/plates.js`, `js/letters.js`: the ship's lettering, the plates it is on, and drawing it.
- `js/shaders.js`: all WGSL. Order: shared, rooms, probes, fog, space, materials, post.
- `js/config.js`: quality levels and other tuning. `js/main.js`: start-up.
- `js/rooms.js`: streaming and portal culling. `js/doors.js`: sliding doors. `js/bots.js`: maintenance robots. `js/game.js`: player, tour, orbs.
- `js/frame.js`: the GPU passes of one frame. `js/gpu.js`: textures and pipelines. `js/light.js`: which light to refresh, and the map of space.
- `js/measure.js`: frame loop, adaptive resolution, benchmark, cost test. `js/controls.js`: input and buttons.
- `js/state.js`, `js/maths.js`: shared state and helpers. The world's layout comes from the ship's plan (`deck.js`); the shaders read it from there.
- `js/tram.js`: the tram that drives.
- `tools/`: checks and measurements, see [Testing](#testing).
- [`TODO.md`](TODO.md): what is planned and what is done.

## Frame
1. Flashlight shadow map (only when it moved). Sun shadow map only when rooms stream in.
2. Light probes: N blocks of 24x4x24, three quarters of them in visible rooms, a quarter of the budget once the light has settled. Rays leap: every empty voxel stores its distance to the nearest solid.
3. Space (stars, planet, moon, sun) is drawn once, into one map, while loading. Nothing per frame. The ray-marched landscapes of Build 14 and earlier are in the git history.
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

Second cost test (high, flashlight on, before the shader diet; baseline 28.6, repeats within 0.3):
half the pixels 20.0, flat colour 1.8, no anisotropic filtering 22.7, no fog lookup 24.1, no rust and moss 21.2,
no sun and flashlight 14.2, depth first 28.4. So geometry and overdraw are nearly free and the room shader is everything.

Third cost test (build 5, after the shader diet, same phone and settings, 960x1688; baseline 8.95, repeats within 0.3):
half the pixels 4.9, flat colour 1.4, no window view 8.7, no anisotropic filtering 8.7, no fog lookup 8.6,
no rust and moss 8.4, no flashlight 7.1, no sun and flashlight 6.7, depth first 9.0, no optional features 4.4.
From an inner room 9.2, and 8.9 there without the window view. No single feature dominates any more.

Build 6 (doors), high, 960x1688, 20 s benchmark: 75.8 fps, slowest 1% 16.8 ms, 99% of frames at 60 fps or better.
Rooms 5.8, probes 2.5, bloom and output 2.0, far view 1.3, mirror 1.1, fog 0.4, GPU total 13.1 ms.
Cost test baseline 8.8 (build 5: 9.0), flashlight 1.8, sun 0.5, every other single feature under 0.3.

Build 7 (movable objects, fuller rooms), same phone and settings: 71.1 fps, slowest 1% 25.0 ms, 98% of frames at 60 fps or better. GPU 14.25 ms: rooms 6.20, probes 2.61, bloom 2.11, far view 1.75, mirror 1.12, fog 0.46. Cost test baseline 9.46 ms, flashlight 1.9 ms.

Build 8 (robots) was slower: 55.8 fps, slowest 1% 25.2 ms, 81% of frames at 60 fps or better. GPU 17.84 ms: rooms 7.23, probes 4.46, bloom 2.02, sun shadow 1.43, far view 1.42, mirror 0.83, fog 0.46. Build 9 answers that:

- Sun shadow: everything at rest is drawn once and kept; only moving things are drawn on top of a copy. Triangles per frame on the benchmark tour with robots: 80,700 before, under 1,000 now. The result is identical to a full redraw.
- Probes: the headlamp is a shader variant, used only when a robot's light is in sight, and it adds no extra copy of the ray march. It no longer resets the history of nearby probes, which kept them from resting.
- Rooms: the light borrowed in narrow gaps is one texture read instead of a second full probe lookup.

The software GPU used for tests cannot show whether a shader change helps a phone: interleaved timings of the probe variants differ by 1 to 3%. Compare on the phone, with the Robots switch on and off.

### Tablet

Lenovo TB310FU, Mali-G52 MC2 (Bifrost, much slower than the phone), low, 736x1024, 20 s benchmark over ADB, one tab, runs in mirrored order. Milliseconds, average of the runs:

| | Build 7 | Build 8 | Build 9 | Build 9, robots off |
|---|---|---|---|---|
| Probes | 2.77 | 4.47 | 3.24 | 2.84 |
| Sun shadow | 0.11 | 1.86 | 0.22 | 0.08 |
| Rooms | 14.23 | 14.67 | 14.20 | 14.22 |
| GPU total | 26.96 | 30.38 | 27.29 | 26.88 |

16-bit floats (`shader-f16`), GPU total and rooms:

| | GPU total | Rooms | Bloom and output |
|---|---|---|---|
| 32 bit | 27.06 | 13.90 | 5.04 |
| Colours in 16 bit | 25.51 | 13.18 | 4.47 |
| Same, helper functions pasted in | 25.88 | 13.25 | 4.47 |
| Directions and highlights too (used) | 25.05 | 12.78 | 4.47 |

Helper functions cost nothing: the compiler already pastes them in, so one source serves both precisions. The pictures differ by 45 to 58 dB PSNR from 32 bit. If a 16-bit shader fails to start, the engine starts again in 32 bit and remembers it. 
On high the tablet goes from 46.1 to 43.3 ms and 22.8 to 24.3 fps. The Galaxy A26 (Mali, Valhall) at high, 960x1736: rooms 7.07 ms in 32 bit, 6.30 with colours in 16 bit, 6.38 with everything. It holds its 60 fps screen limit either way.

## The ship

A planned, abandoned spaceship: 396 m, five decks and 1,869 rooms by default. "Choose another ship" sets seed, size and what is aboard.

| File | Job |
|---|---|
| `js/ship.js` | the planner: rooms, corridors, lifts, stairs, ladders, tram, wear, damp. Same options, same ship |
| `js/power.js`, `js/crawl.js`, `js/signs.js` | electrical systems, bot ways and big ducts, room codes and signs |
| `js/deck.js` | the plan as the game reads it: what is on each side of a cell, routes, ways up and down |
| `js/interior.js` | looks per room type, and the pieces of furniture |
| `js/travel.js`, `js/climb.js` | lifts, tram and the ship panel; climbing by hand |
| `js/crawlway.js` | moving about behind the walls: hatches, shafts, crawling |
| `js/body.js` | the player's body on foot: jumping, falling, crouching, what it stands on |
| `js/shipmap.js` | the one painter of every map: the small one (`minimap.js`), the big one you open from it (`bigmap.js`) and the ship map page (`map.html`) |

- One deck is loaded at a time, as a window of 7x5 cells that follows the player.
- Ladders and stairs are paths the feet follow (`PATHS`), used for both the mesh and the climbing. Walk into one to climb; back turns round.
- Some lifts are stuck and some stairs blocked. The planner takes rubble away again if a room could then not be reached without a lift.
- `plan.lock` on a door is respected but never set yet.

### Corridors
Corridors are about 3 m wide inside a 6 m cell. `thickSide` in `js/ship.js` says which walls of a cell stand `INSET` into it, for the game (`thick()` in `js/deck.js`) and the map alike. Behind their panels is the room for pipes and cables, and doorways are as deep as the wall. An opening wider than the corridor behind it is closed off to the corridor's width. The far table carries the same four bits, so distant corridors are narrow too.

Some panels are missing (`recess` in `js/world.js`). The room lists them as `spots`, which is how the welder finds them.

### Crawlways
They run 3 m up inside the thick corridor walls, 1 m wide and 75 cm high, so they pass over the doors, and cross a corridor in a box under its ceiling. In the middle of some blank walls a shaft with rungs leads down to a hatch, or on to the next deck. `crawl()` in `js/crawl.js` finds the shortest ways from every hatch to a bot bay and keeps only those. It writes them as bits per corridor cell; `crawlBoxes()` turns the bits into boxes, and those same boxes are cut out of the voxels by `world.js`, painted by the maps and tried by `tools/built.mjs`.

A hatch is an ordinary object that opens. Jammed ones need the crowbar, or a push from inside. Room culling goes on through crawlways only while you are in one, and through a hatch only while it stands open.

### One ship, one source
The builder, the maps and the checks ask the same functions (`newDeck()` in `js/deck.js`), so none of them can show another ship. `tools/built.mjs` builds every cell and walks and crawls through the result: every planned room, door, crawlway, shaft and hatch must be there and passable, and nothing drawn may stick into a crawlway. When something new takes up space, add it to that check.

### Rot
Wood darkens with `room.rot`, which follows damp. Mushrooms grow on it in clusters (`shroom`): the stem leaves the wood straight out, then bends until the cap looks up. The room lists them as `fungi`, and snails settle there.

### Not built yet, although it is in the plan
- Lifts move the player at once instead of driving. The tram does drive, see below.
- The large air ducts cannot be entered, and robots do not use their hatches yet.
- Tall rooms are not open from deck to deck.

## Memory

Only 35 rooms exist at a time (the measurements below are from the older world, with 28). Each has a fixed slot in buffers and textures that are allocated once, and a new room overwrites the slot of the one left behind. Measured over 300 columns (1,200 rooms): no new GPU buffers or textures, room data constant at 2.8 MB, JavaScript heap 2.5 to 2.8 MB. The one thing that grows is the list of objects somebody moved or opened, which is what makes them stay put. Opening everything in 40 columns added about 0.4 MB.

Garbage matters as much as leaks: collecting it can cost a frame. Code that runs per object per step should compare numbers first and only then build arrays (`close` before `boxOf` in `js/objects.js`), and `sizeOf` returns shared objects.

## Robots

`js/bots.js`: two maintenance robots roam the loaded rooms, open doors, push light things and step aside for the player. A robot is an ordinary object of kind `robot`, so drawing, voxels, shadows and collisions come for free. It is never saved: one that is left behind disappears, and a new one starts in a room out of sight. The nearest robot's headlamp is traced by the light probes, so it costs nothing per pixel. The rooms it lights get a small fixed share of the probe updates (`s.bot`).

The gardener is the second one: it looks for the greener rooms and waters what grows there.

## Life
`js/life.js`: roaches, spiders of two kinds, snails, moths, rats, cats, and the welder, a six-legged robot that climbs. `SPECIES` says what each is, where it lives and how it moves: walk, crawl on any surface, or fly. A new animal is a row there and an entry in `LOOK`. `js/bodies.js` draws them from a few instanced shapes, one draw per shape.
- Crawling uses at most three rays per step: what is ahead, what is underfoot, and what is round the edge. The welder uses one more, to see that its body fits.
- The welder heads for the nearest open panel. When its goal lies behind the surface it stands on, the way is outwards and over the edge: that one rule takes it past lockers and out of deep doorways. When blocked, it takes the smallest turn that is free and keeps to that side.
- Big ones place each foot by themselves (`footing`), half of them at a time.
- They cast no shadows and do not show in mirrors.

## Hits
One event, one table, no special cases. A tool (or a robot, or a game) calls `impact()`; whoever cares listens with `onImpact()`.

| File | Job |
|---|---|
| `js/surfaces.js` | the table: what each surface does when hit (mark, chips, dust, sparks, sound), per kind of damage |
| `js/raycast.js` | exact hits against the triangles that are drawn: rooms, doors, every part of every object |
| `js/impact.js` | the event, its queue and its listeners |
| `js/marks.js` | bullet holes and dents, cut out of the mesh they lie on, following parts that move |
| `js/debris.js` | chips, dust, sparks, drops: written to the GPU once, then moved by the vertex shader |
| `js/sound.js`, `js/synth.js` | sounds worked out from notes and noise, in a worker, after the first touch |
| `js/tools.js` | the pistol and the crowbar, as data |

- A surface is not a texture. A book and a steel panel share the paint texture, so every vertex has a surface number. It stays on the CPU: the GPU's vertex format did not change.
- Adding to it: `defineSurface('ice', { on: { any: { mark, chips } }, sound })`, then build meshes inside `as(SURF.ice, () => ...)`. A new kind of damage is just a new word in a tool and in `on`; `any` covers surfaces that do not know it.
- `e.at` names the object and part that was hit, so a game can add damage or breaking as one more listener.
- Budgets are in `FX` in `js/config.js`: 256 marks, 512 pieces, 6 impacts per frame, 12 voices. The oldest makes room.
- Cost: a ray takes about 35 us on a desktop. Answering an impact takes about 0.2 ms. The data for exact hits is 8.3 MB for 28 rooms.
- Measured with 10 shots a second for 20 s: rooms pass +0.35 ms on the tablet (low), +0.05 ms on the phone (high). Nothing while nothing is hit.
- Lesson: do not make textures visible to the vertex stage. Geometry then waits for the compute passes that write them, which cost the tablet 0.7 ms in every frame, used or not.

## Glass and mirrors
`js/glass.js`. Any object kind can carry a `pane` (see `mirror` in `js/props.js`).
- A hit cuts the pane into pieces around that point: uneven rays and rings, clipped to the outline. Cracked glass is those pieces, still in place, each tilted a little. One blow of the crowbar or three bullets lets go of them.
- A falling piece is written to the GPU once and lands where a walk through the voxels says it will. It stays on the floor, and some pieces stay in the frame. Broken mirrors stay broken when you come back.
- One mirror at a time gets a true reflection: the nearest one on screen within 9 m. It is a second, small picture (`glass` in `QUALITY`) from the camera reflected in the mirror's plane, limited to the mirror's outline. Which rooms it needs comes from the same doorway search as the main view, started at the mirror.
- Loose pieces, and mirrors without a picture, follow one short ray through the voxels.
- Measured in front of a mirror: phone (high) +1.0 ms, tablet (low) +1.9 ms, 0 when none is in view. Before the doorway search the tablet needed 2.4 ms.

## Water and aquariums
`js/water.js`, drawn by `fsTank` in `js/shaders.js`. An object kind with a `tank` holds water behind its `pane`.
- What is inside is not geometry. Each pixel of the front glass follows its ray into the tank: refraction, the surface seen from above or below, gravel, weeds and fish. The patterns are painted into one small texture at the start (`TANKART`).
- The CPU keeps one number per tank, the water level, plus the holes. Water drains down to the lowest hole and no further, faster the deeper the hole. Four bullets or one blow of the crowbar burst the glass.
- The litres that ran out become a puddle in the map the floors already read, so it reflects and darkens like any other, and a shot into it splashes.
- Fish live on the CPU (`waterOf(id).fish`), flee from hits, and end up on the gravel.
- Quality decides the number of fish and weeds, light patterns on the walls, and bubbles.

Cost in the rooms pass, standing in front of a tank / with it filling the view:

| | Worked out per pixel | Painted once (now) |
|---|---|---|
| Phone, high | 2.0 / 3.3 ms | 0.8 / 1.0 ms |
| Tablet, low | 2.6 / 4.7 ms | 1.1 / 1.3 ms |
| Tablet, medium | 5.1 / 10 ms | 2.4 / 3.8 ms |

## Light at rest
Once the light in view has settled, only a quarter of the probe updates run. Rooms whose light never settles (a flickering lamp, a robot's headlamp) get a small steady share of their own. Before Build 14 one flickering lamp kept every visible probe at full rate: 5.9 ms instead of 3.7 on the phone (high), 5.8 instead of 3.2 on the tablet (low).

## The ship's plan
`js/ship.js` plans a whole ship from one number; `map.html` shows it and the game builds it.
- Hull, corridors and shafts first, then districts (each near where its zone belongs), rooms, doors, lines, damp and condition.
- Length, width and number of decks can be changed: 36 to 120 cells of 6 m, 8 to 18 cells, 2 to 9 decks.
- Every pipe (air, water, coolant) is a way from its source to a room that needs it, along corridors, up and down only at shafts. So none stops in the middle of nowhere.
- Damp comes from wet rooms and burst water pipes, passes doors easily and walls badly, and seeps down. Rust, mould, plants and rotten wood follow from damp, daylight and what a room is made of.
- Shared rooms are counted by the people aboard (`per` in `ROOMS`) and spread out, so no two mess halls or gyms are neighbours.
- Rooms that belong together are placed as one group (`with`): mess, kitchen, freezer and pantry; sickbay, surgery, pharmacy and quarantine. Those marked `inside` open only onto their parent. If a group has no space it moves; on cramped ships the last try may leave a part out.
- `tall` rooms (hangar, reactor, engines, gardens, loading bays, cinema, atrium) are open through several decks, with gallery doors from the decks above.
- Ships of 360 m and more with a deck below the atrium have a tram, with a stop at every crossing. Its tunnel can be walked, with service doors at most some 25 m apart.
- The tram (`js/tram.js`) is one real car. Call it at a stop, step in, choose where to go. It carries whatever is in it, waits for the player on the track and nudges crates along. In a tunnel without power it stands dead until somebody starts its battery on board, and then crawls until it reaches power.
- It is an object with `solids` in `KINDS`: a list of boxes instead of one, so a thing can be hollow, and `door` boxes that are gone while it is open. While it moves it is left out of the voxels, which are slow to rebuild; standing still it blocks and gives light like anything else.
- `js/power.js`: reactor, main switchboards, a board per district, junction boxes, a fuse per room. Each board has a second feed. Change a part's `fault`, call `settle(P)`, and exactly what hangs below it goes dark or comes back (`room.live`).
- `js/signs.js`: location codes and signs. `D 14 P2` is deck D, 14 frames (6 m) from the bow, port side, second lane from the middle; `S` is starboard, `C` spans the middle. Direction signs come from real walking routes.
- A sign with a wall (`k`) and `rows` is hung up in the ship exactly as planned; the maps read the same list. `js/plates.js` turns it into a plate in the room's mesh and one instance per letter, `js/font.js` is the lettering (strokes turned into a distance field at start), `js/letters.js` draws it, one call per cell. Plates claim their place before shelves and pipes do. To add a kind: a `hangUp` in `signs.js` and a colour in `LOOK` in `plates.js`.
- `from` keeps leisure rooms and shops off ships with too few people; small ships only get kiosks (`P.kiosks`), and long narrow versions of what they do need. Officers' cabins lie near the bridge, windowless bunkrooms far from it.
- Every district has its own janitor's closet, waste, ventilation and heating rooms (`every`). Waste rooms stack where they can, for a trash chute.
- `js/crawl.js`: crawlways inside the walls, under the floor below doorways, and between decks beside the shafts. Small hatches for maintenance bots, larger ones for crew, all connected to a bot bay.
- Air ducts (`P.ducts`) are as large as the rooms they serve ask for: some can be walked in, more can be crawled in. They join the crawlways, open by grilles, and are blocked by fire dampers at bulkheads and a fan at each plant. The fan's button swings it aside (`pressFan`); without power it stands still in the way and has to be cranked (`crankFan`).
- `room.lamps` is `on`, `emergency` (dim red, from the district's battery: ways out and large rooms) or `off`.
- Checked on 200 ships of nine sizes: every room can be reached, one bridge and one reactor each. On samples of five sizes: every part of the power chain, every direction sign's route and distance, pod seats for everyone.

## Moving objects
Doors (`js/doors.js`) are the pattern to follow for anything that moves and should affect light:
- Drawn as instances with the room shader; their mesh sits after the last room in the shared buffers.
- Written into the voxels when they cross a voxel boundary, both on the GPU (light) and in the CPU copy (collision).
- The distance field stored in empty voxels must never overstate the distance to something solid. Whenever something
  crosses a voxel boundary, the room is rebuilt from its still copy (`base`), everything in it is stamped again and the
  distances are recomputed: about 0.4 ms of CPU on a desktop, once per drawn frame at most. Doors count as shut.
- Nearby rooms shorten their light history (`age`), so the light follows within a few frames.
- A shut door ends the portal search, so the rooms behind it are not drawn. The far corridor table knows shut doors too.

Crates, drums, stools, lockers, cabinets and drawers (`js/props.js` is the catalogue, `js/objects.js` the behaviour):
- Each part is one instance: place, turn, tint, and where on the decay map its wear comes from, so rust travels along.
- Pushing moves boxes along one axis at a time, passes the push on to neighbours and carries what stands on top.
- Open furniture leaves the voxels, so light gets in. What is inside is only drawn once open.
- An object belongs to the room it stands in. Touched ones are remembered (in memory only) and return with that room.
- To add a kind: an entry in `KINDS`, a mesh in `propMeshes`, and a place for it in `genRoom` in `world.js`.

## Frame rate cap
On by default, off while benchmarking. It shows every 2nd refresh on a 120 Hz screen. A 90 Hz screen runs at 90 and a
144 Hz screen at 72, because skipping refreshes there would mean uneven waits or 45 fps.

## Testing
| Command | What it does |
|---|---|
| `node tools/plan.mjs 1 24` | plans 24 ships and builds the rooms of one, without a GPU: everything reachable, everything fits |
| `node tools/menu.js 390x780` | goes through the menu's tabs, fullscreen and the action line; under 600 wide it is a phone |
| `node tools/built.mjs 7 all` | builds a whole ship, then walks and crawls through its voxels: is it the planned ship? One deck: `7 1` |
| `node tools/maps.js 390x780` | presses the buttons of both maps, with pictures (needs Playwright) |
| `node tools/check.js tram` | plays through `tools/checks/tram.js` headless on this machine (needs Playwright). `tram:ride,walls` runs only those |
| `node tools/device.mjs` | lists the devices: this PC, and phones and tablets over adb |
| `node tools/device.mjs all bench` | the benchmark on all of them at once, as one table. `phone,tablet`, a check and a quality also work |
| `node tools/shot.js '[...]'` | pictures of fixed views. `"sim":1` runs the simulation meanwhile, `"open":1` opens all furniture |

- Checks: `tram`, `crawl` (hatches, crawlways, shafts), `body` (jump, crouch, action key), `climb`, `welder`, `roam` (is everything in view drawn?) and `bench`. A new one is a function in a file in `tools/checks`; `kit.js` there has the helpers.
- `device.mjs` makes sure the engine is in the only open tab. It closes other tabs only with `--close-tabs`; without it, it stops and says so.
- On Linux, headless Chrome needs `--enable-features=Vulkan --use-angle=vulkan` to reach the GPU. `device.mjs` sets both.

## Room shader rules
- Code a room cannot need is compiled out, not branched around: `G.build` makes variants without flashlight and without sun.
- Debug views live in their own variant, compiled on first use.
- Rust and moss share one packed texel (normal, height, colour ramp). Only albedo uses anisotropic filtering.
- The fog volume is 8 bits per channel, stored as sqrt(light / 4).

## Optimisation candidates
- Fewer probes in open air (50 cm grid away from surfaces).
- Rendering only the half of the panorama that visible windows face.

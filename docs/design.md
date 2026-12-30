# How it works

Notes for whoever changes the engine or builds a game on it. Numbers and their history are in [measurements.md](measurements.md).

- [Files](#files)
- [Frame](#frame)
- [Levels of detail along a corridor](#levels-of-detail-along-a-corridor)
- [Light at rest](#light-at-rest)
- [Room shader rules](#room-shader-rules)
- [Frame rate cap](#frame-rate-cap)
- [Memory](#memory)
- [The plan is the blueprint](#the-plan-is-the-blueprint): read this before adding anything to the ship
- [The ship](#the-ship)
- [The ship's plan](#the-ships-plan)
- [Moving objects](#moving-objects)
- [Robots](#robots)
- [Life](#life)
- [Hits](#hits)
- [Glass and mirrors](#glass-and-mirrors)
- [Water and aquariums](#water-and-aquariums)
- [The menu](#the-menu)
- [Testing](#testing)
- [Optimisation candidates](#optimisation-candidates)

## Files

| Files | Job |
|---|---|
| `js/main.js`, `js/config.js`, `js/state.js`, `js/maths.js` | start-up, quality levels and tuning, shared state, helpers |
| `js/world.js`, `js/mesh.js` | the room generator: mesh, voxels, decay map, lamp. Pure maths, runs in a worker |
| `js/rooms.js`, `js/doors.js` | streaming and portal culling, sliding doors |
| `js/frame.js`, `js/gpu.js`, `js/light.js`, `js/lampshade.js`, `js/shaders.js` | the GPU passes of one frame, the kept lamp shadows, textures and pipelines, which light to refresh, all WGSL |
| `js/interior.js`, `js/things.js` | furniture and what each kind of room gets, small things on shelves and tables |
| `js/props.js`, `js/objects.js` | things that can be pushed or opened: the catalogue and the behaviour |
| `js/game.js`, `js/body.js`, `js/climb.js`, `js/crawlway.js` | the player and the tour, the body on foot, ladders and stairs, behind the walls |
| `js/travel.js`, `js/tram.js`, `js/lift.js` | the place label and its buttons, the tram that drives, the lifts |
| `js/bots.js`, `js/errands.js`, `js/life.js`, `js/railarm.js`, `js/bodies.js` | robots and where they go, animals and the welder, the arms on rails, and how they are drawn |
| `js/controls.js`, `js/action.js`, `js/menu.js` | input, the one action that E and the Use button do, the menu |
| `js/minimap.js`, `js/bigmap.js`, `js/shipmap.js` | the small and the big map, and the painter both share with `map.html` |
| `js/font.js`, `js/plates.js`, `js/letters.js` | the ship's lettering, the plates it is on, and drawing it |
| `js/measure.js` | frame loop, adaptive resolution, benchmark, cost test |

The planner's files are listed under [The ship](#the-ship), those for hits under [Hits](#hits).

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

## Light at rest

Once the light in view has settled, only a quarter of the probe updates run. Rooms whose light never settles (a flickering lamp, a robot's headlamp) get a small steady share of their own. Before Build 14 one flickering lamp kept every visible probe at full rate: 5.9 ms instead of 3.7 on the phone (high), 5.8 instead of 3.2 on the tablet (low).

## Lamp shadows

The probes hold every lamp's light, softened over 25 cm. That is too coarse for a bottle on a table or the space under a bench. So each cell's ceiling lamp also gets a picture of what it sees (`js/lampshade.js`): the real shapes of its cell, drawn once into a depth texture and kept. It is drawn again only when something in the cell has moved or been rebuilt, at most one picture per frame. Robots and animals are left out, or their cell would be drawn all the time.

Nothing is counted twice, and there is no second light lookup. A probe had one number free, and it now remembers how much of its own cell's lamp it saw. A pixel works out the lamp's light, takes away the share the probes gave and adds what the picture says (`lampLight()` in `js/shaders.js`). Where both agree nothing changes.

- Lamps of other cells keep their soft shadows. Towards an open side the sharp shadows fade out, so no line shows where one cell's lamp hands over to the next.
- Where light skims along a wall, one pixel of the picture covers a long streak, so the probes keep the say there. Shadows thinner than such a pixel are left out: they would show as teeth.
- Setting: *Lamp shadows*. Off on low, a picture of 512 pixels on medium, 1024 on high. Four soft reads per pixel: with one, thin posts threw toothed shadows.
- The lamp is looked up per pixel. Handing it over from the corners of each triangle was tried and is slower (see measurements).

The idea of keeping each lamp's shadow comes from Lost in Deep Space, which keeps them in small 3D boxes worked out from its voxels.

## Room shader rules
- With 16 bits the square of anything below .008 is zero. So never divide by the length of a vector that may be short, and give every quotient the bound it has on paper. `tools/device.mjs all dots` looks for the white pixels this leaves.

- Code a room cannot need is compiled out, not branched around: `G.build` makes variants without flashlight and without sun.
- Debug views live in their own variant, compiled on first use.
- Rust and moss share one packed texel (normal, height, colour ramp). Only albedo uses anisotropic filtering.
- The fog volume is 8 bits per channel, stored as sqrt(light / 4).

## Frame rate cap

On by default, off while benchmarking. It shows every 2nd refresh on a 120 Hz screen. A 90 Hz screen runs at 90 and a
144 Hz screen at 72, because skipping refreshes there would mean uneven waits or 45 fps.

## Memory

Only 35 rooms exist at a time (the measurements below are from the older world, with 28). Each has a fixed slot in buffers and textures that are allocated once, and a new room overwrites the slot of the one left behind. Measured over 300 columns (1,200 rooms): no new GPU buffers or textures, room data constant at 2.8 MB, JavaScript heap 2.5 to 2.8 MB. The one thing that grows is the list of objects somebody moved or opened, which is what makes them stay put. Opening everything in 40 columns added about 0.4 MB.

Garbage matters as much as leaks: collecting it can cost a frame. Code that runs per object per step should compare numbers first and only then build arrays (`close` before `boxOf` in `js/objects.js`), and `sizeOf` returns shared objects.

## The plan is the blueprint

The ship is planned once, as a whole, before anything is built. The world, the maps, the signs and the checks only read that plan. So the ship you walk through, the ship on the map and the ship the signs talk about cannot differ, and every space on the map can be entered.

```
options (seed, size, what is aboard)
   |  planShip()   js/ship.js, with power, lines, crawl, signs, trails
   v
the plan P ------ pack() in js/deck.js: plain data, sent to the worker
   |
   v
newDeck()        js/deck.js: every question about the plan has one function here
   |-- js/world.js     builds a cell: mesh, voxels, objects
   |-- js/shipmap.js   paints every map: small, big and map.html
   |-- js/rooms.js     loads and culls; js/crawlway.js, climb.js, lift.js, tram.js move you
   `-- tools/built.mjs builds the ship and compares it with the plan
```

### The rules

1. **Plan it first.** Whatever takes up space, can be entered, leads somewhere, has a name or a state, or is used by more than one file belongs in the plan. Never decide it while building a cell: a cell sees only itself, and the maps would not know.
2. **One place for the shape.** Sizes and positions come from one function or constant that builder, map, movement and check all use, such as `crawlBoxes()`, `ductBoxes()`, `holesAt()` or `SHAFT`. Do not type the same number twice.
3. **Ask `js/deck.js`.** Builder, game and maps do not read the raw plan where a question exists. If it does not, add it to `newDeck()`.
4. **Nothing virtual.** No teleporting, no doors painted on walls, no space that is larger inside. What moves between two places travels the way between them.
5. **Same options, same ship.** Planner and builder use only their seeded random numbers (`rnd`, `H`), never `Math.random()`. That is for things that move, such as animals and sparks.
6. **The way stays open.** Every room must be reachable, also by climbing alone, without power, and every part of a deck on foot from its corridors. The planner takes rubble away again where it would cut a room off, and whatever is stuck can be forced.
7. **The plan is not changed by playing.** What the player opens, breaks or moves is kept apart, by the object's `id`. The exception is `js/power.js`: change a `fault` and call `settle(P)`.

Loose things may be left to the builder: which cupboard stands in which corner, crates, plants, rust. They follow the plan's room type, `state`, `comfort` and damp, and keep clear of what was planned. Give a piece a fixed place in the plan as soon as something else depends on it.

### Adding something

| Step | Where | Air ducts, as an example |
|---|---|---|
| 1. Plan it | `js/ship.js`, or a file of its own that it calls | `ducts(P, rnd)` in `js/crawl.js` sets `P.ducts` |
| 2. Send it on | `pack()` in `js/deck.js`, plain data only | `ducts: { cells, grilles, dampers, fans }` |
| 3. Ask for it | a function per cell in `newDeck()` | `ductAt(i, j)`, `airAt(i, j)` |
| 4. Build it | `js/world.js`: cut or fill the voxels, draw the mesh, add objects | `ductBoxes()`, `drawDuct()`, `KINDS.fan` |
| 5. Leave it room | whatever else is drawn there | pipes dip under it, lamps move aside |
| 6. Use it | movement, loading and culling, if you can go in | `js/crawlway.js`, `js/rooms.js` |
| 7. Show it | `js/shipmap.js`, and the key and room text in `map.html` | `paintDucts()` |
| 8. Check it | `tools/built.mjs`, and a play-through in `tools/checks/` | nothing sticks in, a way in exists; `duct.js` |
| 9. Write it down | this file, and [TODO.md](../TODO.md) | [Air ducts](#air-ducts) |

A new room type needs only a row in `ROOMS` (`js/ship.js`) and one in `LOOKS` (`js/interior.js`): size, zone, how many, what it wants to be next to, and what stands in it.

### Prototype on real hardware

Anything that draws is tried on the PC, phone or tablet, not in a headless browser with a software renderer. A light measurement that took ten minutes there takes seconds on the slowest tablet. So:

- Looks, light, speed: write a check in `tools/checks/` and run `node tools/device.mjs all <file>:<check>`. All devices at once, one tab each. Start with `pc` alone while you are still changing things.
- Before and after: keep the old version in a folder of its own, copy the check into it, and run both. Average many samples (`still.js` takes ten pairs of pictures per place): one pair says little about something that changes at random.
- The headless run (`tools/check.js`, `tools/pair.js`) is for logic, and for a picture of what changed.
- What needs no drawing (`plan.mjs`, `built.mjs`) runs anywhere.

### Before you push

- `node tools/plan.mjs`: many ships of several sizes. Is every room reachable, and does every cell fit its buffers?
- `node tools/built.mjs 7 all`: builds every cell, then walks and crawls through its voxels. Every planned room, door, crawlway, duct, shaft, hatch, sign and pipe must be there, and nothing may stick into a way through. Try another seed too.
- `node tools/holes.mjs`: do openings between decks line up?
- `node tools/check.js` with the checks concerned, and `node tools/device.mjs all bench` for the cost.

A check that fails means the plan or the builder is wrong. Do not make the check looser to get past it.

## The ship

A planned, abandoned spaceship: 396 m, five decks and 1,869 rooms by default. The Ship tab in the menu sets seed, size and what is aboard.

| File | Job |
|---|---|
| `js/ship.js` | the planner: rooms, corridors, lifts, stairs, ladders, tram, wear, damp. Same options, same ship |
| `js/lines.js` | pipes, ducts and cable trays, drawn as planned |
| `js/power.js`, `js/crawl.js`, `js/signs.js`, `js/poster.js`, `js/fittings.js`, `js/wallgear.js` | electrical systems, bot ways and big ducts, room codes and signs, what has a fixed place |
| `js/deck.js` | the plan as the game reads it: what is on each side of a cell, routes, ways up and down |
| `js/interior.js` | looks per room type, and the pieces of furniture |
| `js/travel.js`, `js/climb.js` | lifts, tram and the ship panel; climbing by hand |
| `js/crawlway.js` | moving about behind the walls: hatches, crawling in the air ducts |
| `js/body.js` | the player's body on foot: jumping, falling, crouching, what it stands on |
| `js/shipmap.js` | the one painter of every map: the small one (`minimap.js`), the big one you open from it (`bigmap.js`) and the ship map page (`map.html`) |

- A window of 7x5 cells follows the player on their deck. Cells of the decks above and below join in near an opening. See [What is loaded](#what-is-loaded).
- Ladders and stairs are paths the feet follow (`PATHS`), used for both the mesh and the climbing. Walk into one to climb; back turns round; a jump lets go of a ladder.
- Openings are planned (`holesAt()` in `js/deck.js`) and really cut out of floor and ceiling, voxels and mesh. Both decks ask for the same hole, and `tools/holes.mjs` checks that they line up.
- Some lifts are stuck and some stairs blocked. The planner takes rubble away again if a room could then not be reached without a lift.
- Locked doors are an option of the ship, off by default (`options.extra: ['locks']`). `js/locks.js` plans which doors and where the key cards ended up: never a room with others behind it, never a card behind a lock. `js/keys.js` is the game's side: a card opens a door for good, so do a few blows with the crowbar, and a lock without power holds nothing. A locked door wears the colour of its card, in the game and on every map.

### What is loaded
Loading follows need, not distance. `needs()` in `js/rooms.js` counts the shut doors between you and a cell:

| Shut doors | Cells of the 35 | What happens |
|---|---|---|
| 0 | about 12 | can be seen and lights what you see: built first, nearest and ahead of you first. Arriving somewhere waits for these |
| 1 | about 14 | built quietly, so the next door can open at any moment |
| more | the rest | nothing, until you come closer. Solid and dark in the light grid |

Whatever else needs a cell says so with `want(who, cells)` in `js/state.js`, and it is built like one behind a shut door. Robots do that for the way to their dock.

The worker gets three cells at a time, so it never builds what you have already left. On the other decks at most 36 cells are loaded: those with a stair, ladder or lift within about 15 m, what lies open around the nearest one, and the tall rooms in sight. They are drawn and lit, but nothing moves there.

Heights count from the floor of the deck your eyes are on. When they pass a deck, `crossDeck()` renumbers: the cells change lists (`slots`, `sides`), nothing is built or lit again, and there is no pause. The light grid is three decks high and wraps, so each deck keeps its layer.

### Corridors
Corridors are about 3 m wide inside a 6 m cell. `thickSide` in `js/ship.js` says which walls of a cell stand `INSET` into it, for the game (`thick()` in `js/deck.js`) and the map alike. Behind their panels is the room for pipes and cables, and doorways are as deep as the wall. An opening wider than the corridor behind it is closed off to the corridor's width. The far table carries the same four bits, so distant corridors are narrow too.

Some panels are missing (`recess` in `js/world.js`). The room lists them as `spots`, which is how the welder finds them.

### Lines
Pipes, ducts and cable trays under the ceiling come from the plan (`lines` in `js/ship.js`, `linesAt()` in `js/deck.js`), never from chance. `js/lines.js` draws them: every system has its own lane, colour and height, the same everywhere, so lines cross without touching and go on from cell to cell. Thickness follows the number of rooms served. A line ends where it is used: air in a grille, pipes at a valve, cables in a junction box. In lifts and stairs they go up and down beside the door. Pipes on walls take the colours of what runs there. `tools/built.mjs` compares what is drawn with the plan.

### Air ducts
The large ducts are real spaces: `world.js` cuts them out of the voxels like the crawlways, and `drawDuct()` in `js/lines.js` puts the sheet metal round them. Beams, ceiling tiles, lamps, frames over openings and sign rods leave room for them, and pipes that cross dip under them.
- In and out: rungs lead up to the fan in the wall of an air plant; grilles in the floor can be kicked out. A stretch without a way in is not planned large.
- The fan's button swings it aside if there is power and the motor works, otherwise it is cranked by hand. Dampers sit where a bulkhead can cut a duct off; stuck ones are forced open. A grille that is screwed shut needs the crowbar.
- `js/crawlway.js` moves you, `ductAt()` and `airAt()` in `js/deck.js` say what is where. Checks: `tools/built.mjs` and `node tools/check.js duct`.

### Colours and floor strips
`ZONE_COLOURS` in `js/ship.js` is the ship's only colour code. Every room has a `section`; corridors and halls take that of the district they run through. Wall bands wear the colour of where you are, a door frame that of what lies behind it (the far view too), and the maps use the same table.

Corridors take after the part of the ship they run through (`HALLS` in `js/interior.js`): dark bare plates and hard light near engineering, concrete by the holds, cream walls and floorboards among the homes, white tiles by the wards. Side corridors (`SIDES`) are dimmer, and between homes they have wood and carpet. `lookOf()` is the only place that decides, so walls, floors, lamps, furniture, small things and the far view all follow. Doors keep the look of theme 0.

Kiosks are planned with what they sell: stands in the great halls with their back to the middle line (never over a ladder's opening), vending machines at tram stops and corridor crossings. `js/fittings.js` and `js/wallgear.js` place them, `SETS` in `js/things.js` says what lies on them. Shops take their goods from the same table by their kind. A lit stand has a row of glowing voxels under its roof, so the probes light its counter at no extra cost.

`js/traces.js` plans what the people left: names beside the cabins, notes, luggage dropped on the way to the escape pods, warnings at dead lifts and blocked stairs with the nearest ladder, and up to four rooms where some stayed on and counted the days. Notes only name places that exist, and those camps are where the notes say. Writing goes through the same signs as everything else, so maps show it and `tools/built.mjs` finds it. It has its own seed, so the rest of the plan does not change with it.

Dirt is the fourth number of the decay map. The worker adds to it wherever a solid block stands within a metre, so it gathers along walls and around furniture, and the floor shader turns it into dust that fills the gaps first. It needs no texture read of its own.

`js/litter.js` lays things on the floor and `js/wallthings.js` hangs them on walls, both by the kind of room and only where nothing planned is in the way. They have dice of their own, so adding a thing changes nothing else in the ship, and rooms that are already full get none. They are part of the room's mesh: no draw calls of their own, and left out from afar.

`js/trails.js` plans the painted strips: from every lift and stairway within 18 cells of a surgery, sickbay, lab or morgue, along `routes()`, the same ways the signs point. Each has its own lane, so strips lie side by side and stay in place from cell to cell. `tools/built.mjs` follows every piece; `tools/checks/trails.js` walks them.

### Comfort by rank
`comfort` in `ROOMS` says how well people live: 0 bunkroom, 1 crew cabin, 2 family cabin, 3 officers, 4 the captain. The planner gives officers cabins near the bridge, with a window if there is one, and the most senior two cells; bunkrooms lie far away without a view. The captain has a suite with a private bathroom. Bedrooms never open into a neighbour's.
- `LOOKS` in `js/interior.js` gives each its materials, light and furniture. `must` lists what has to stand in each cell, before anything is left to chance; `tools/built.mjs` reports what found no space.
- Rugs lie from family cabins up, larger and finer with rank, one colour per room.
- Bedding, sofas and rugs are `MAT.cloth`, a woven texture that neither flakes nor rusts.

### Tall rooms
Great halls, gardens, the hangar, engine rooms, cryo halls and the reactor go through two or three decks and are open from their floor to the ceiling of the highest. `hallAt()` in deck.js says which part of a cell is open; it is one more hole of `holesAt()`, so floors, ceilings, beams, light and sight treat it like the hole of a ladder.
- Every deck above the lowest has a walkway, `WALK` wide, along all walls, with a railing. It joins the corridors that pass there (`GALLERY` doors), and ladders lead from walkway to walkway and to the floor. Great halls open at both ends.
- Lamps hang under the walkways, and at the ceiling on the highest deck. Pipes from machines go on up to the real ceiling (`risen` in world.js); such a cell is marked `high`, so it is also drawn when only the space above it is in sight.
- Loading: three decks at a time. `grid.low` is the lowest of them: usually the deck below yours, but in a room three decks high it is the room's own three. `others()` in rooms.js lists what is wanted of the other decks, the most important first, within `SIDE` cells.
- The far view knows from its table how many decks a room goes on up and down, and draws the walkways as ledges.
- Check with `tools/built.mjs` and `node tools/check.js tall`.

### Lifts
A shaft is empty from its lowest deck to its highest (`SHAFT` in `js/ship.js`, cut by `holesAt()`), with a wall and doors at every landing. There is one car, an object like the tram, and `shafts[k].at` in the plan says where it stands, in decks, so every map shows the same. A stuck car hangs between two decks for good.

- The car is only in the world while it is within a deck of you. Elsewhere it is a number that moves, so all lifts together cost next to nothing.
- What is in the car is carried: you, crates, robots. Passing a deck is the same seamless `crossDeck()` as on a ladder; the next deck is loaded before the car may enter it.
- The lamp is in the voxels while the car stands still. Moving, it takes the one slot for a travelling light (`headlamp()` in `js/bots.js`).
- `tools/checks/lift.js` rides them, `tools/built.mjs` looks for anything in a shaft.

### Crawlways
They run at floor level inside the thick corridor walls, 1 m wide and 1 m high, so robots on wheels need no ladders. At a doorway, and where the corridor goes on or crosses another, they come out of the wall through a yellow-edged opening, cross the open floor and go in again on the other side. Each deck has its own network. `crawl()` in `js/crawl.js` finds the shortest ways from every hatch to a bot bay and keeps only those; crossing open floor costs extra, so it stays rare. It writes them as bits per corridor cell; `crawlBoxes()` turns the bits into the open space, and builder, map, culling and robots all use that. For you they are ordinary space: crouch and walk in (`js/body.js`). A light in the roof marks every hatch from inside, where the room has power.

A hatch is an ordinary object that opens: it slides up inside the wall (`rise` in `KINDS`), so nothing swings into the corridor. Jammed ones need the crowbar, or a push from inside. Room culling goes on through crawlways only while you are in one, and through a hatch only while it stands open.

### Washrooms
`js/plumbing.js` draws what they are made of. A stall or shower is an object in `KINDS`, hollow, with a door in its list of `solids`, so it stops you and the light only while it is shut. `enter: true` lets you use the door from inside. `ROWS` in `world.js` sets them side by side along a wall. In the plan `wc` is placed by `every`, with `but` naming the district that has washrooms already.

### Graphics settings
`EFFECTS` in `js/config.js` is one table: a row per effect, with its levels and which level each preset picks. `js/effects.js` turns it into the menu, into what is saved and into `G.Qs`, which the engine reads. What a shader needs is compiled in (`shaderSettings()` in `js/gpu.js`), so an effect that is off costs nothing. Changes wait until the menu closes and then share one short reload.
- To add an effect: one row, and read `G.Qs.name` where it matters.
- What does it cost? `node tools/device.mjs all bench:hall --effects='{"shine":0}'`. Do they all work? `node tools/device.mjs all effects`.

### What is in the light's grid
The light travels through 25 cm voxels. Things that stand still belong there (`stampProp()` in `js/props.js`). What is always on the move, or thinner than a voxel, does not: its shadow would jump and the light would lag behind. Those have `cells: false` and a `shade`, a soft shadow drawn exactly under them.

### Materials
Nothing is downloaded: `MATERIALS` in `js/shaders.js` paints every picture once at the start. A surface is put together from three sizes, so that no picture has to do everything:
- **The material** (`height()`), 2 m wide, repeats. It holds what is regular anyway: seams, rivets, tread, planks, grain. Never put a patch or stain in it, because the eye finds it again on every panel.
- **Wear**, from the whole ship. The spare channels of the paint picture hold slow noise that `fs()` reads tilted and stretched over 5 m. With the maps of rust, moss and damp it decides where paint flakes off, steel is walked bright and concrete is stained, and the height of the material shapes the edges.
- **Close up** (`close()`), 38 cm wide, one picture per material: scratches, brush strokes, fibres, threads, grains. It fades in within about 5 m, on medium and high.

`node tools/device.mjs pc look high --pictures` shows them all, close and from afar.

- **One read, many looks.** A vertex carries a material number, and `matLayer()` turns it into a layer of the pictures. Furniture wood (`MAT.board`) is a layer of its own, porcelain (`MAT.china`) is the middle of a tile. A new look that is a new layer costs memory, not time.

### Rot
Rot has a picture of its own: split along the grain, crumbling, grey where it dried. It is layer 9 of the first material texture, packed like rust, and `fs()` reads it in the step where metal reads rust, so dry wood pays nothing. The wear map holds one number for both: rust in most rooms, rot in rooms with wooden walls, and none there when the room is dry. In a rotten mess hall it costs the phone and the tablet less than one frame per second.

Wood darkens with `room.rot`, which follows damp. Mushrooms grow on it in clusters (`shroom`): the stem leaves the wood straight out, then bends until the cap looks up. The room lists them as `fungi`, and snails settle there.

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
- A sign with a wall (`k`) and `rows` is hung up in the ship exactly as planned; the maps read the same list. `js/plates.js` turns it into a plate in the room's mesh and one instance per letter, `js/font.js` is the lettering, in a plain cut for small text and a display cut for large (strokes turned into a distance field at start), `js/letters.js` draws it, one call per cell. Plates claim their place before shelves and pipes do. To add a kind: a `hangUp` in `signs.js` and a colour in `LOOK` in `plates.js`.
- `from` keeps leisure rooms and shops off ships with too few people; small ships only get kiosks (`P.kiosks`), and long narrow versions of what they do need. Officers' cabins lie near the bridge, windowless bunkrooms far from it.
- Every district has its own janitor's closet, waste, ventilation and heating rooms (`every`). Waste rooms stack where they can, for a trash chute.
- `js/crawl.js`: crawlways inside the walls, at floor level, over the open floor of doorways and crossings. Small hatches for maintenance bots, larger ones for crew, all connected to a bot bay.
- Air ducts (`P.ducts`): a duct that serves `CRAWL` rooms or more is a box under the ceiling with room for a person lying down (`ductBoxes()`). See [Air ducts](#air-ducts).
- `room.lamps` is `on`, `emergency` (dim red, from the district's battery: ways out and large rooms) or `off`.
- Checked on 200 ships of nine sizes: every room can be reached, one bridge and one reactor each. On samples of five sizes: every part of the power chain, every direction sign's route and distance, pod seats for everyone.

## Small things

`js/things.js` holds what people left behind: mugs, plates, pots, books, radios, toolboxes, spanners, pill bottles, test tubes, seedlings. A thing is its size and a short drawing. `SETS` says which things belong to which type of room, else to which part of the ship, so a pharmacy gets pills and folders and a workshop gets tape and helmets. To add one, draw it in `THINGS` and name it in its sets.

Whatever has a surface calls `clutter()` in `js/world.js`, which fills it with what fits in width, depth and height. The things are part of the room's own mesh: no extra draw calls, and their finest parts are dropped with distance like other fine detail. A cell may spend 9000 corners on them. From half of that on shelves get emptier, so a room full of racks does not leave the last one bare.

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

## Robots

`js/bots.js`: two maintenance robots roam the loaded rooms, open doors, push light things and step aside for the player. A robot is an ordinary object of kind `robot`, so drawing, voxels, shadows and collisions come for free. It is never saved: one that is left behind disappears, and a new one starts in a room out of sight. The nearest robot's headlamp is traced by the light probes, so it costs nothing per pixel. The rooms it lights get a small fixed share of the probe updates (`s.bot`).

The gardener is the second one: it looks for the greener rooms and waters what grows there.

### Side corridors
Rooms are placed in this order: the big shared ones, then side corridors, then cabins and small rooms. A side corridor is a straight branch off a corridor into a block so deep that the rooms at the back could only be reached through others. The planner puts each one where it gives the most rooms a door of their own for the space it takes, and stops when none is worth it. They are ordinary corridor cells with `lane: true`, so pipes, crawlways, map and walls follow. Rooms that reach from a corridor to the back come next, and a bedroom that still lies behind another becomes part of that home. Rooms that belong together (`with` in `ROOMS`) stay nested.

A board over the mouth says what is in there, and on its other side where to go when you come out. Every board over a crossing has two sides: `direction` for whoever arrives, `reverse` for whoever leaves that way. `js/poster.js` draws a plan of the deck on a wall near every lift and stairway, from the same plan as the map.

### On the corridor walls
`js/wallgear.js` gives the junction boxes and district boards of the power grid, the emergency points and the warnings beside high-voltage doors a fixed place each, at the end of a stretch of corridor wall. They are `fittings`, so they are built, mapped and tested like the docks in a bot bay. Nothing electrical in a corridor is decoration: a box you see is a box in the grid, and its lamp shows whether it has power. `power.js` only puts boxes where there is room to hang them. Tram stops have a sign on both sides with the next stop each way.
- Check: `node tools/check.js gear --pictures`.

### Repairing the power
`js/repair.js`: stand in front of a junction box, a district board or a main switchboard and the label says whether it has power, and if not, which part is to blame and where it hangs. Mending takes a few seconds; walking off stops it. The fuses of the rooms are in the junction box that feeds them.
- The plan goes to the game with its whole grid (`S.power`). `mend()` in `js/power.js` works it out again and returns the cells that look different. The page and the worker both call it, so they agree.
- `rebuild()` in `js/rooms.js` builds loaded cells anew in place. The old one is drawn until the new one arrives, and whatever stands or moves there is left alone. It holds for any change to the plan that does not move furniture.
- Check: `node tools/check.js repair`.

### Errands
`js/errands.js` is where robots go on purpose. An errand is a list of legs (drive there, open or shut a hatch, charge) along places the plan says are open, so a robot always has a real position.
- The cleaner is lower than the 1 m crawlways. Every third room it looks for a hatch: it opens it, drives in, follows `tunnel()` (`js/crawl.js`) and comes out of another one. The gardener is too tall and takes the corridors.
- A battery lasts seven minutes (`LIFE`). Below a quarter the robot heads for a bot bay in the loaded window, on foot or through the walls, and reverses into a free dock.
- It waits when you are in the way. In a tunnel it then backs out the way it came.
- Check: `node tools/check.js errands`.

### Bot bays, surgeries and the arm on a rail
- `js/fittings.js` plans what needs a fixed place (`P.fittings.items`: charging docks, shelves of parts, the repair stand, the operating table) and the rails above them (`P.fittings.rails`). A bay lies along a corridor (`front` in `ROOMS`), so one part of its long wall has the door and another a hatch into the crawlways.
- `js/world.js` builds the pieces (`fitsAt()`) and the rail (`railsAt()`), which hangs below all ducts and pipes. `js/railarm.js` moves the arm: one carriage, mast and joint for both kinds, with its own hand and its own list of work in `WORK`. To add a third kind, plan a rail with a new `kind`, give it a `WORK` entry and a hand in `showArms()`.
- An arm drives only with its mast drawn in, stops and looks at you when you are within reach, and hangs limp without power or when its rail is stuck. The first of each kind on a ship always works. Its arc, or the lamp over the table, takes the one slot for a moving light.
- Checks: `tools/built.mjs` (each piece in its room, a way to it, nothing in the arm's path) and `node tools/check.js bay`.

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
| `js/ambience.js` | what the ship sounds like where you are: `BEDS` that never stop, `NOW_AND_THEN` for single sounds with a reason, footsteps by the floor |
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
- One mirror at a time gets a true reflection: the nearest one on screen within 9 m. It is a second, small picture (`glass` in `EFFECTS`) from the camera reflected in the mirror's plane, limited to the mirror's outline. Which rooms it needs comes from the same doorway search as the main view, started at the mirror.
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

## The menu

A tab is a button and a section in `index.html`, and `tab('name', { show, hide })` where it is filled. While the menu is open, the game, the renderer and the sound stand still, except on the Tests tab. `redraw()` in `js/measure.js` asks for a new picture when something behind the menu changed.

## Testing

How to run the tools is in the [README](../README.md#testing).

- Checks: `tram`, `crawl` (hatches, crawlways), `body` (jump, crouch, action key), `climb`, `welder`, `roam` (is everything in view drawn?) and `bench`. A new one is a function in a file in `tools/checks`; `kit.js` there has the helpers.
- `device.mjs` makes sure the engine is in the only open tab. It closes other tabs only with `--close-tabs`; without it, it stops and says so.
- On Linux, headless Chrome needs `--enable-features=Vulkan --use-angle=vulkan` to reach the GPU. `device.mjs` sets both.

## Optimisation candidates

- Fewer probes in open air (50 cm grid away from surfaces).
- Rendering only the half of the panorama that visible windows face.

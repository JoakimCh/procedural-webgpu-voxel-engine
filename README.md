# Deck

An abandoned spaceship you can walk through in the browser, drawn with raw WebGPU. Everything in it, from the ship's plan down to the rust and the sounds, is worked out by code when the page loads: no libraries, no build step, no models or images to download.

![A corridor in the ship](docs/corridor.jpg)

It runs on phones and tablets as well as on a PC. A Galaxy A26 holds 60 frames per second at low quality and about 55 at high. An older Lenovo tablet is slower: about 40 at low quality and half resolution.

## What is in it

![An overgrown garden with a moon outside its windows](docs/garden.jpg)

- A whole ship: 396 m long, five decks and 1,869 rooms by default. Seed, size and what is aboard can be changed.
- Light that bounces, traced through voxels, with puddles that reflect and rooms that go dark when their power fails.
- Doors, lifts, stairs, ladders, a tram that drives, crawlways behind the walls and air ducts to crawl through.
- Signs that lead the way, and a map of every deck.
- Robots at work, bays where an arm on a rail repairs them, and small animals.
- Lockers to open, crates to push, glass, mirrors and aquariums to break.

## Run it

You need a browser with WebGPU: a recent Chrome or Edge, or Safari 26.

    git clone https://github.com/JoakimCh/procedural-webgpu-voxel-engine
    cd procedural-webgpu-voxel-engine
    python3 -m http.server

Then open http://localhost:8000. `http://localhost:8000/map.html` shows the ship's plan with its pipes, power, damp and signs.

## Controls

| | Keyboard | Touch |
|---|---|---|
| Walk and look | click, then the mouse and W A S D, Shift to run, Esc to let go of the mouse | drag on the left side and the right side |
| Open, press, crawl in | E | Use |
| Jump, crouch | Space, C | Jump, Crouch |
| Flashlight, throw an orb | F, G | the buttons at the bottom |
| Hands, pistol, crowbar | 1, 2, 3, and click or Q to use | the button at the bottom right, then tap |
| Map | M | tap the small map |

Quality, fullscreen, another ship and the benchmark are in the menu.

## The code

Plain JavaScript modules in `js/`, started by `js/main.js`:

- **The plan**: `ship.js` plans a ship from one number, and `deck.js` answers every question about it, for the game and the maps alike.
- **The world**: `world.js` builds one 6 m cell at a time in a worker, as a mesh and as voxels. `rooms.js` keeps 35 of them loaded around you.
- **The picture**: `frame.js` runs the passes of a frame, and `shaders.js` holds all WGSL.
- **The game**: objects, robots, animals, hits, water, sound and controls each have their own file.

The plan is the blueprint: the world, the maps and the signs are all made from it. Read [how to add to the ship](docs/design.md#the-plan-is-the-blueprint) before you change it.

[docs/design.md](docs/design.md) explains how each part works and how to add to it, [docs/measurements.md](docs/measurements.md) has the numbers, and [TODO.md](TODO.md) shows what comes next.

## Testing

| Command | What it does |
|---|---|
| `node tools/plan.mjs 1 24` | plans 24 ships and builds the rooms of one, without a GPU: everything reachable, everything fits |
| `node tools/menu.js 390x780` | goes through the menu's tabs, fullscreen and the action line; under 600 wide it is a phone |
| `node tools/built.mjs 7 all` | builds a whole ship, then walks and crawls through its voxels: is it the planned ship? One deck: `7 1` |
| `node tools/holes.mjs 1 24` | do stairs, ladders and shafts of 24 ships go through the same opening on both decks? |
| `node tools/mouse.js` | a click takes hold of the mouse, the map lets go |
| `node tools/maps.js 390x780` | presses the buttons of both maps, with pictures |
| `node tools/check.js tram` | plays through `tools/checks/tram.js` headless on this machine. `tram:ride,walls` runs only those |
| `node tools/pair.js '{...}'` | two pictures with a small change in time, place or angle between them, and a third of what changed |
| `node tools/device.mjs` | lists the devices: this PC, and phones and tablets over adb |
| `node tools/device.mjs all bench` | the benchmark on all of them at once, as one table. `phone,tablet`, a check and a quality also work |
| `node tools/duel.mjs tablet low --a='{"shade":0}' --b='{"shade":1}'` | two settings, or two copies of the engine, by turns: is one really faster, or was it luck? |
| `sh tools/ab.sh pc look desk medium '{"shade":0}' '{"shade":1}'` | the same views with two settings, side by side |
| `node tools/shot.js '[...]'` | pictures of fixed views. `"sim":1` runs the simulation meanwhile, `"open":1` opens all furniture |

`plan.mjs` and `built.mjs` need only Node, `device.mjs` needs Chrome, plus adb for phones and tablets, and the others need Playwright. More about the checks is in [docs/design.md](docs/design.md#testing).

# What is planned

Ticked when it is built, checked and on `main`. New ideas go in as soon as they come up.

## Next
- [x] Light that rests: no patches drifting over still walls (drifts about 40 % less on the PC)
- [x] Robot light and shadow that follow the robot without lagging behind
- [x] Darker corners: soft shadow where ducts, pipes and furniture meet a wall, floor or ceiling
- [x] Climbing creatures cast a shadow from the flashlight
- [x] The mouse looks around after a click, without dragging
- [x] Ladders: walk freely past them, get on with the action key, off by itself at the ends or with the key on a deck between. A jump off lands you on the deck just below
- [x] Crawlways for robots at floor level inside the corridor walls, without ladders. At a junction they come out, cross the floor and go in again. Air ducts stay as what people crawl through
- [x] Danger labels on electrical parts, names at tram stops, emergency points
- [x] Tall rooms open from deck to deck, with the galleries looking into them
- [x] Comfort by rank: from bunkroom to captain's cabin, seen in space, materials, light, furniture and private bathrooms
- [x] Air ducts you can enter: grilles, fire dampers, fans with a button to turn them aside
- [x] Robots that use their hatches and bot bays
  - [x] Bot bays as a real storage and maintenance room: charging docks, spare parts, parked robots, a hatch in every bay
  - [x] Robots that go there to charge and rest, and travel through their hatches and the crawlways
  - [x] A repair bot hanging from a rail under the ceiling, working on parked and broken robots while you watch
  - [x] The same rail and arm in some surgeries, as a surgical robot with lamps and fine instruments over the operating table (build the rail once, for both)

## Later
- [x] Side corridors, so that no family walks through another's cabin
- [x] Signs on both sides of the boards over crossings, and plans of the deck on the walls
- [x] Power you can repair in the ship: fuses, junction boxes, switchboards
- [x] More materials
- [x] Rust with scales and pits, moss with tufts, both finer up close
- [x] Ceiling lamps shine down only
- [x] Benches, tables, racks and sinks are in the light grid, so it is darker under them
- [x] Real shadows from the ceiling lamps, drawn once per lamp and kept, as a graphics setting
- [x] Speed comparisons that tell a real difference from luck
- [x] No furniture without a shadow: the light grid knows all of it now, toilets were the last
- [x] Robots that meet in a doorway: one backs off
- [x] Rats, cats, roaches and robots go over fallen wall panels, not through them
- [x] Graphics settings: each effect its own choice (`EFFECTS` in `js/config.js`); low, medium and high are presets
- [x] Corner shadows as a choice of their own
- [x] Sharper close up: a picture of 38 cm per material with scratches, brush strokes, wood fibres, threads and grains, on medium and high
- [x] No pattern that repeats from afar: flaking paint, stains and worn steel come from slow noise laid across the ship
- [x] What that costs, measured again with drawn frames: about one frame per second or less
- [x] Close-up detail on low too, if the tablet can afford it
- [x] Finer detail up close, with the new materials: scratches, brushed metal, wood grain, threads in cloth; fading in near you so that distance costs nothing
- [x] Corridors with a feel of their own, with the new materials: bare metal, open pipes and harsher light near engineering; warmer walls, softer light and wood by the family cabins. Side corridors get a smaller, more private version of the same
- [x] Toilets and showers: stalls and shower cabins to walk into, urinals, toilets in every part of the ship, a private one for senior officers
- [x] Rotten wood that splits and crumbles, furniture wood without floorboard joints, porcelain without tile joints
- [x] Small things by the kind of room, on shelves, tables and counters
- [x] Denser dirt: along walls, around furniture and in patches
- [x] More modelled things on floors (`js/litter.js`) and walls (`js/wallthings.js`)
- [x] Pass fewer values from corners to pixels: they are dear on the phone, so packing them should make rooms faster
- [x] Kiosks in the great halls, machines at tram stops, shops with their own goods
- [x] Traces of the people who lived here: names, notes, lost luggage, camps
- [x] Sounds of the ship: engines, air, hum, dripping, a working hull, footsteps; each can be switched off
- [ ] A faster tablet: about 40 fps on low at half resolution. Rooms, the final picture and the light probes are its three largest parts
- [x] Locks on doors and key cards, as an option of the ship (off by default)

## Not now
- Space walks
- Landscapes outside the windows (they show space)

## Built
- [x] One colour code for the sections: door frames show what lies behind, wall bands and plates where you are, maps the same
- [x] Coloured strips on the floor to follow, from lifts and stairs to surgery, sickbay, lab and morgue, with boards that name them
- [x] Lifts that really move: a car and a shaft you can look along, landing doors, riding past the decks
- [x] Pipes, ducts and cable trays follow the ship's plan, in corridors and rooms
- [x] Decks above and below are really there: open slabs, a real view, climbing without a pause
- [x] A jump lets go of a ladder, and you fall through the opening
- [x] Cells are loaded by need: in sight first, then behind the next door, nothing further
- [x] README as a front page, with design notes and measurements in `docs/`
- [x] One menu with tabs (map, settings, ship, tests, controls), fullscreen, build number at the start and in the menu
- [x] What you can do shows as a line of text; E or a fixed Use button does it
- [x] A plate at every door, directions over crossings and along corridors, location codes, deck lists at lifts and stairs, hatch labels
- [x] Crawlways behind the corridor walls, with hatches
- [x] Automatic check that the built ship is the planned ship
- [x] One painter for every map, and a big map opened from the small one
- [x] Space jumps, C crouches, E is the action key; buttons for touch
- [x] A tram that drives, and a tunnel to walk through
- [x] Ladders and stairs climbed by hand
- [x] Welding robot, plant-care robot, cleaners, animals
- [x] Mushrooms on rotten wood

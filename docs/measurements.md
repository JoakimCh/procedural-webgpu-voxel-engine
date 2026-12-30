# Measurements

From oldest to newest. `node tools/device.mjs all bench` makes new ones.

## Phone

Arm Valhall phone, medium, 912x1648, first version (ms):
far view 1.65, fog 0.07, light probes 6.53, rooms 25.94, bloom and output 1.93. Average 22.2 fps.

Same phone, high, 960x1736, after the first round of changes: far view 2.11, fog 0.19, light probes 2.17, floor mirror 0.55,
rooms 14.23, bloom and output 1.87. Average 36.3 fps. Pass times in both runs lean towards the final seconds;
newer benchmarks average the whole run.

First cost test (high, flashlight on, rooms pass): 22.2 with everything, 20.1 without the rust and moss layer,
19.4 without sun and flashlight, 21.6 without antialiasing, 15.3 with every tested feature off. Parallax,
mirror lookup and probe lookup were within noise.

The Tests tab in the menu has a cost test that replays the same frames with one feature removed at a time.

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

## Tablet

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

## Build 38, counting frames that were drawn

Until Build 38 `tools/device.mjs bench` counted how often the screen asked for a frame. With the GPU behind, the page lets such a request pass without drawing, so the tool reported 55 to 60 fps for a tablet that drew 20 to 40. Its fps from before are worthless where the GPU was behind; resolution and GPU times were right, and so were the game's own counter and the benchmark in the menu. It now counts drawn frames.

| | tour, fps | great hall, fps | resolution |
|---|---|---|---|
| PC (Intel gen 9), high | 60 | 60 | 1 |
| Galaxy A26, low | 60 | 60 | 1 |
| Galaxy A26, medium | 57.5 | 54.3 | 1 |
| Galaxy A26, high | 55.4 | 53.5 | .89, .76 |
| Lenovo TB310FU, low | 42.2 | 36.8 | .52, .50 |
| Lenovo TB310FU, medium | 33.2 | 28.7 | .57, .55 |
| Lenovo TB310FU, high | 24.7 | 19.2 | .62, .60 |

The tablet on low at fixed resolutions: 24.5 fps at 1, 28.5 at .8, 36.2 at .6, 44.1 at .5.

Switched off one at a time, rotten mess hall: rot 57.7 to 58.4 fps on the phone (high), 21.8 to 22.3 on the tablet (high), 39.1 to 39.7 (low). Ship-wide wear 57.7 to 58.9, 21.8 to 22.5, 39.1 to 39.8. Single runs of 10 s, so differences this small are close to noise.

**Tried and taken out:** reading one stored size of a picture instead of blending two. `headroom` shows such reads 5 to 7 times cheaper by themselves, but in the game GPU times stayed the same on all three devices.

Memory: the tablet has 4 GB, shared with the GPU, with about 1.6 GB available while the game runs. 768 MB of extra textures fitted on every device, which is where the test stops.

## Build 39, against Build 38

From here on versions are compared with `tools/duel.mjs`: runs in the order A B B A, and the chance that the difference is luck. Milliseconds a picture at a fixed resolution, 4 runs each.

| | Build 38 | Build 39 | |
|---|---|---|---|
| Galaxy A26, medium | 12.4 | 15.2 | a real difference; lamp shadows are about 2.2 of the 2.9 ms |
| Lenovo TB310FU, low | 22.9 | 22.6 | could be luck; lamp shadows are off on low |

Walks: A26 on low 59.9 (tour) and 60 fps (great hall), on medium 56.0 and 54.8 at resolution .92 and .84. TB310FU on low 41.6 and 36.2 at .52 and .50. Intel gen 9 on high 60 and 59.8. One run each, before kiosks were added.

Lamp shadows on low on the tablet would cost about 2 ms with one read, 4 to 5 with four (single runs).

**Tried and taken out:**
- Looking up a lamp's shadow per corner instead of per pixel: slower on the phone (18.6 against 13.9 ms, a real difference). Eight more numbers handed from corners to pixels cost 3 to 5 ms there.
- Uploading in the way of Lost in Deep Space: no gain.

## Build 40

Handing fewer numbers from corners to pixels (colour, normal and glow in 16 bit, material and glow in one number), 4 runs each, both sides in 16 bit:

| | before | packed | |
|---|---|---|---|
| Galaxy A26, medium | 14.7 | 13.6 | a real difference; mess hall 16.1 to 13.0 |
| Lenovo TB310FU, low | 22.9 | 22.6 | could be luck |

Walks with kiosks, sounds and traces of people, TB310FU on low: 41.9 (tour) and 36.1 fps (great hall), as in Build 39. The phone could not be reached for its walk.

## Build 41 against Build 40: dirt, litter, things on walls

Tablet, low, 16 bit, still views, four runs of each by turns, ms a picture: corridor 22.9 and 22.8, mess hall 26.5 and 26.0, cabin 15.9 and 16.5, garden 28.8 and 28.9, all 23.5 and 23.5 (97% likely to be luck). So the modelled things cost nothing that can be measured. The phone could not be reached.

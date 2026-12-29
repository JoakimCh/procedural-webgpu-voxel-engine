// What things are made of, and how each substance answers a hit. Pure data: the worker, the engine and a game all share it.
// A surface is not a texture: painted metal, a book and a cable can all use the 'paint' texture. Every triangle has one
// surface number, kept on the CPU only, so it costs the GPU nothing.
//
// on: the answer to each kind of damage; `any` covers the kinds not named.
//   mark: name from MARKS, size: its half width in metres
//   chips, dust, sparks, drops: how many pieces (see debris.js). debris: their colour, otherwise the colour of the thing hit
// hard: 0..1, how fast pieces fly off. pass: a bullet goes on through, losing this share of its power.
// sound: modes [Hz, loudness, seconds] are the notes it rings with, noise [loudness, seconds, low cut Hz, high cut Hz] is the crunch.
export const MARKS = ['holeMetal', 'holeTile', 'holeWood', 'holeStone', 'crackGlass', 'holeSoft', 'dentMetal', 'dentWood', 'dentStone', 'dentTile'];

export const SURF = {}, SURFACES = [];
export function defineSurface(name, data) { if (SURF[name] == null) SURF[name] = SURFACES.length; if (SURF[name] > 255) throw Error('Too many surfaces'); SURFACES[SURF[name]] = { name, hard: .5, on: {}, ...data }; return SURF[name]; }
export const answer = (id, damage) => SURFACES[id].on[damage] ?? SURFACES[id].on.any;

defineSurface('metal', { hard: 1, on: { bullet: { mark: 'holeMetal', size: .045, sparks: 9, dust: 1 }, any: { mark: 'dentMetal', size: .06, sparks: 5 } },
  sound: { modes: [[410, .5, .22], [935, .7, .3], [1720, .55, .24], [2890, .4, .16], [4350, .25, .1]], noise: [.5, .02, 900, 9000] } });
defineSurface('tile', { hard: .9, debris: [.8, .82, .8], on: { bullet: { mark: 'holeTile', size: .1, chips: 9, dust: 2 }, any: { mark: 'dentTile', size: .12, chips: 11, dust: 1 } },
  sound: { modes: [[1450, .5, .05], [2750, .7, .045], [4600, .5, .03], [6900, .3, .02]], noise: [.9, .05, 1800, 12000] } });
defineSurface('wood', { hard: .5, debris: [.72, .56, .36], on: { bullet: { mark: 'holeWood', size: .055, chips: 7, dust: 1 }, any: { mark: 'dentWood', size: .055, chips: 5 } },
  sound: { modes: [[180, 1, .07], [335, .8, .055], [610, .5, .035], [1130, .2, .02]], noise: [.7, .025, 250, 3500] } });
defineSurface('concrete', { hard: .7, debris: [.62, .6, .56], on: { bullet: { mark: 'holeStone', size: .075, chips: 8, dust: 3 }, any: { mark: 'dentStone', size: .065, chips: 6, dust: 2 } },
  sound: { modes: [[240, .5, .03], [520, .4, .022], [1900, .25, .012]], noise: [1, .055, 300, 6000] } });
defineSurface('glass', { hard: .8, debris: [.75, .88, .86], on: { any: { mark: 'crackGlass', size: .07, chips: 9, sparks: 1 } },
  sound: { modes: [[2350, .5, .12], [3710, .6, .16], [5230, .5, .1], [7900, .4, .08]], noise: [.6, .07, 3000, 14000] } });
defineSurface('plant', { hard: .15, pass: .1, on: { any: { chips: 5 } }, sound: { modes: [], noise: [.35, .05, 1500, 7000] } });
defineSurface('soft', { hard: .2, on: { any: { mark: 'holeSoft', size: .03, chips: 3 } }, sound: { modes: [[120, .8, .035], [210, .3, .02]], noise: [.45, .03, 100, 1800] } });
defineSurface('plastic', { hard: .5, on: { any: { mark: 'holeSoft', size: .03, chips: 5 } }, sound: { modes: [[620, .7, .03], [1180, .6, .025], [2100, .3, .015]], noise: [.5, .02, 500, 6000] } });
defineSurface('soil', { hard: .3, debris: [.2, .14, .09], on: { any: { chips: 9, dust: 2 } }, sound: { modes: [[90, .7, .04]], noise: [.7, .05, 80, 1200] } });
defineSurface('water', { hard: .45, debris: [.6, .68, .7], on: { any: { drops: 14 } }, sound: { modes: [[430, .5, .05], [690, .5, .07], [1050, .3, .05]], noise: [.7, .11, 500, 5000] } });

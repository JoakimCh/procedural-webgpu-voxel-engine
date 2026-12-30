// What the ship itself sounds like. BEDS never stop, only their loudness changes with where you are; NOW_AND_THEN are single sounds that
// come by chance, where there is a reason for them. Both ask the plan (rooms, lines, leaks, faults), so a dead part of the ship is silent
// and a leak drips where the water is. A game adds a row; the sounds are described in OWN in sound.js. Footsteps ask for the floor.
import { st, cam, slotOf, here } from './state.js';
import { deck, roomAt, dampAt, linesAt, ductAt, fitsAt } from './deck.js';
import { THEMES, lookOf } from './interior.js';
import { MAT } from './mesh.js';
import { SURF } from './surfaces.js';
import { wetAt } from './water.js';
import { body } from './body.js';
import { playOwn, playStep, setBed, volume, soundInfo } from './sound.js';

const RUMBLE = ['engines', 'reactor'], BUZZ = { switchgear: .2, reactor: .16, engines: .1, servers: .12, control: .1, battery: .12 };
const engineFar = (x, z) => { let best = 1e9; for (const r of deck.S.rooms) if (r.live && RUMBLE.includes(r.type)) { const a = Math.max(r.x * 6 - x, 0, x - (r.x + r.w) * 6), b = Math.max(r.z * 6 - z, 0, z - (r.z + r.h) * 6), up = Math.max(r.d - deck.d, 0, deck.d - r.d - (r.tall || 1) + 1) * 7; best = Math.min(best, Math.hypot(a, b, up)); } return best; };
// q: { r: the room, i, j: the cell, x, z, damp, lines, duct, fits, lamp }. The answer is a loudness, 0 for silence.
export const BEDS = {
  deep: q => .05 + .5 / (1 + (engineFar(q.x, q.z) / 12) ** 2),
  air: q => cam.inside ? .22 : !q.r.live ? 0 : q.duct ? .12 : q.lines?.air ? .07 : .03,
  hum: q => !q.r.live ? 0 : (BUZZ[q.r.type] || 0) + (q.lamp ? .012 : 0) + q.fits.reduce((n, f) => n + (f.live && f.node !== undefined ? .08 / (1 + (f.x - q.x) ** 2 + (f.z - q.z) ** 2) : 0), 0),
};
const about = (q, y, far = 2.6) => [q.i * 6 + 3 + (Math.random() - .5) * 2 * far, y, q.j * 6 + 3 + (Math.random() - .5) * 2 * far], away = y => { const a = Math.random() * 6.283, d = 9 + 9 * Math.random(); return [cam.x + Math.cos(a) * d, y, cam.z + Math.sin(a) * d]; };
const broken = q => q.fits.find(f => f.node !== undefined && f.whole === false && f.live);
// every: seconds between two of them on average, 0 for never here. at: where it comes from.
export const NOW_AND_THEN = [
  { sound: 'drip', gain: .3, vary: .5, every: q => q.lines?.leak ? 1 : q.damp > .22 ? .9 / q.damp : 0, at: q => about(q, .3) },
  { sound: 'strain', gain: .9, vary: .4, every: () => 75, at: () => away(2) },                                    // the hull works
  { sound: 'tick', gain: .25, vary: .5, every: q => q.r.live ? 22 : 45, at: q => about(q, 3.6) },                 // metal that warms or cools
  { sound: 'knock', gain: .4, vary: .3, every: q => q.lines?.water ? 38 : 0, at: q => about(q, 3.4) },            // water in the pipes
  { sound: 'crackle', gain: .35, vary: .3, every: q => broken(q) ? 4 : 0, at: q => { const f = broken(q); return [f.x, 1.4, f.z]; } },
  { sound: 'crackle', gain: .12, vary: .4, every: q => q.lamp?.flicker ? 1.6 : 0, at: q => [q.lamp.x, q.lamp.y, q.lamp.z] },
];

let q = null, next = 0, walked = 0, foot = 0, flying = false; export const heard = { beds: {}, count: {}, steps: 0, floor: '' };
function look() {
  const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), r = roomAt(i, j); if (!r) return null; const s = slotOf(i, j), l = here(s, i, j) ? s.lamp : null;
  return { r, i, j, x: cam.x, z: cam.z, damp: dampAt(cam.x, cam.z), lines: linesAt(i, j), duct: ductAt(i, j), fits: fitsAt(i, j), lamp: l && l.r + l.g + l.b > .5 && st.lamps > .3 ? l : null };
}
const FLOORS = new Map([[MAT.tile, SURF.tile], [MAT.wood, SURF.wood], [MAT.conc, SURF.concrete], [MAT.cloth, SURF.soft]]), STRIDE = .75;
function step(gain) {
  const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), r = roomAt(i, j); if (!r) return; const wet = wetAt(cam.x, cam.z) * 1.25 > .55;
  const s = body.y > .3 ? SURF.metal : wet ? SURF.water : FLOORS.get(THEMES[lookOf(r).t].floor) ?? SURF.metal; heard.steps++; heard.floor = s; foot ^= 1; playStep(s, gain, foot);
}
export function moveSounds(dt) {
  const m = cam.walk || 0; if (m - walked >= STRIDE || m < walked) { if (m - walked < 2 * STRIDE && m > walked && volume.steps) step(body.down ? .35 : Math.hypot(cam.vx, cam.vz) > 3.6 ? 1 : .6); walked = m; }
  if (flying && !body.air && volume.steps) step(1.3); flying = body.air;
  if (soundInfo.state !== 'running') return;
  if ((next -= dt) <= 0) { next = .4; q = look(); for (const k in BEDS) setBed(k, heard.beds[k] = q && volume.ship ? BEDS[k](q) : 0); }
  if (!q || !volume.ship) return;
  for (const e of NOW_AND_THEN) { const t = e.every(q); if (!t || Math.random() > dt / t) continue; heard.count[e.sound] = (heard.count[e.sound] || 0) + 1; playOwn(e.sound, e.gain * (.6 + .4 * Math.random()), e.at(q), 1 + e.vary * (Math.random() - .5)); }
}

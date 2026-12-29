// The tram: one real car on the track of the tram tunnel. You step in, choose a stop, and it drives there with everything that is in it.
// It is an object like a crate (KINDS.tram in props.js), but hollow, so drawing, light, marks and collisions come for free. This file only drives.
// Where the tunnel has no power it runs on its battery: slowly, and only once somebody has started it on board.
import { cam, slotOf, here, loaded } from './state.js';
import { deck, roomAt } from './deck.js';
import { live, addLive, removeLive, shove, wake, boxOf } from './objects.js';
import { playOwn } from './sound.js';

const FAST = 7, SLOW = 1.6, PULL = 1.1, BRAKE = 1.3, HALF = 2.3, SIDE = 1.2, GAP = .3, Y = .25;   // m/s, m/s2, metres
export const tram = { car: null, why: () => why };      // car: { x, v (along x, signed), to: a stop or null, power, lit, ... }, null on ships without one
let ship = null;

function build(S) { // it stands where the plan says it stopped
  const c = S.tram.car, x = (c.x + .5) * 6, z = S.tram.z * 6 + 3; ship = S;
  tram.car = { id: 'tram', k: 'tram', tint: [1, 1, 1], x, y: Y, z, yaw: Math.PI / 2, home: [x, z], t: 1, open: 1, vx: 0, vy: 0, vz: 0, v: 0, to: null, power: !c.stranded, lit: !c.stranded, wait: 0, held: 0, joint: 0, alive: false };
}
const stopX = q => q.x * 6 + 3, powered = x => !!roomAt(Math.floor(x / 6), deck.S.tram.z)?.live, ready = x => { const i = Math.floor(x / 6), j = deck.S.tram.z, s = slotOf(i, j); return here(s, i, j) && s.ready; };
const within = (c, p, m = 0) => Math.abs(p.x - c.x) < HALF + m && Math.abs(p.z - c.z) < SIDE + m;
export const aboard = () => { const c = tram.car; return !!c && deck.S.tram.d === deck.d && within(c, cam); };
const inDoorway = c => Math.abs(cam.x - c.x) < 1 && Math.abs(Math.abs(cam.z - c.z) - SIDE) < .36 || live.some(o => { if (o === c || o.k === 'block' || Math.abs(o.x - c.x) > 1.2 || Math.abs(o.z - c.z) > 2) return false; const b = boxOf(o); return b[3] > c.x - .7 && b[0] < c.x + .7 && [-1, 1].some(s => b[5] > c.z + s * SIDE - .12 && b[2] < c.z + s * SIDE + .12); });

// How far the track is clear ahead, and what is in the way.
const way = { d: 0, o: null }; let why = '';   // why: what slows it down, for the checks
function look(c, dir, far) {
  way.d = far; way.o = null; const front = c.x + dir * HALF; if (!within(c, cam) && Math.abs(cam.z - c.z) < SIDE + GAP) { const d = (cam.x - front) * dir - .24; if (d > -.6 && d < way.d) { way.d = d; way.o = cam; } }
  for (const o of live) { if (o === c || o.k === 'block' || Math.abs(o.z - c.z) > SIDE + 1 || within(c, o)) continue; const b = boxOf(o); if (b[5] < c.z - SIDE || b[2] > c.z + SIDE || b[1] > Y + 2.6) continue; const d = dir > 0 ? b[0] - front : front - b[3]; if (d > -.6 && d < way.d) { way.d = d; way.o = o; } }
  return way;
}
function drive(c, dt) {
  const gap = stopX(c.to) - c.x, dir = Math.sign(gap) || 1, d = Math.abs(gap), can = m => Math.sqrt(2 * BRAKE * Math.max(0, m));
  if (d < .02) { c.x = stopX(c.to); c.v = 0; c.to = null; c.open = 1; playOwn('chime', .5, [c.x, 2, c.z]); return 0; }
  let most = Math.min(powered(c.x) ? FAST : SLOW, Math.max(.12, can(d))); const w = look(c, dir, c.v * c.v / BRAKE + 2);
  why = w.o ? w.o === cam ? 'you' : w.o.k : ''; if (c.alive && !ready(c.x + dir * (HALF + 3))) { most = 0; why = 'building ahead'; }                          // the way ahead is still being built
  most = Math.min(most, can(w.d - .3)); if (w.o && w.d < .5) { // something stands on the track: ring, and nudge it along if it can be
    if ((c.held += dt) % 3 < dt) playOwn('bell', .7, [c.x + dir * HALF, 1, c.z]); if (c.held > 2.5 && w.o !== cam) { if (w.d > .02) most = .35; else if (shove(w.o, 0, dir * .35 * dt)) return dir * .35 * dt; }
  } else c.held = 0;
  const want = dir * most; c.v += Math.max(-1.6 * BRAKE * dt, Math.min((Math.abs(want) > Math.abs(c.v) ? PULL : 1.6 * BRAKE) * dt, want - c.v)); return Math.abs(c.v * dt) > d && c.v * dir > 0 ? gap : c.v * dt;
}
export function moveTram(dt) {
  const T = deck.S?.tram; if (!T) { tram.car = null; ship = null; return; } if (ship !== deck.S) build(deck.S); const c = tram.car; if (T.d !== deck.d) return;
  if (c.alive && !loaded(Math.floor(c.x / 6), T.z)) removeLive(c); if (!c.alive && ready(c.x)) addLive(c);
  let dx = 0; if (c.to) {
    if (c.t > 0 || c.open) { c.wait -= dt; if (inDoorway(c)) { c.wait = .8; c.open = 1; } else if (c.wait <= 0) c.open = 0; } else dx = drive(c, dt);
  } else c.v = 0;
  if (!c.alive) c.t = c.open;                                                      // out of sight nothing swings, it just is
  const lit = c.power, run = dx !== 0; if (c.lit !== lit || c.moving !== run) { c.lit = lit; c.moving = run; c.awake = .5; }
  if (!run) return; c.x += dx; c.awake = .5;
  if (within(c, cam)) cam.x += dx; for (const o of live) if (o !== c && o.k !== 'block' && within(c, o)) { o.x += dx; wake(o); }   // whatever is on board comes along
  if ((c.joint += Math.abs(dx)) > 3) { c.joint -= 3; playOwn('rail', .12 + .05 * Math.abs(c.v), [c.x, .3, c.z]); }
}
export function go(stop) { const c = tram.car; if (!c?.power || !stop) return; if (c.to !== stop) { c.to = stop; c.wait = 1.2; c.held = 0; } }

// The headlight, for the probes: [position, on, direction, 0, colour, 0].
export function tramLamp(out, at) {
  const c = tram.car; if (!c?.alive || !c.lit || !c.moving) return null; const far = Math.abs(c.x - cam.x); if (far > 20) return null; const s = Math.sign(c.v) || 1, k = Math.min(1, (20 - far) / 4) * (powered(c.x) ? 1 : .45);
  out.set([c.x + s * (HALF + .1), 1.15, c.z, 1, s * .985, -.17, 0, 0, 17 * k, 15.5 * k, 12 * k, 0], at); return { x: c.x + s * HALF, z: c.z, yaw: s * Math.PI / 2, head: 0 };
}

// What you can do and what you are told, for the label and its buttons (travel.js).
const metres = (a, b) => `${Math.max(10, Math.round(Math.abs(a - b) / 10) * 10)} m`;
export function tramWays() {
  const T = deck.S.tram, c = tram.car; if (!c || T.d !== deck.d) return []; const [i, j] = [Math.floor(cam.x / 6), Math.floor(cam.z / 6)];
  if (aboard()) return c.power ? T.stops.filter(q => q !== c.to && (c.moving || Math.abs(stopX(q) - c.x) > 1)).map(q => [q.name, () => go(q)]) : [['Start on battery', () => { c.power = true; playOwn('chime', .5, [c.x, 2, c.z]); }]];
  const q = j === T.z && T.stops.find(q => q.x === i); return q && c.power && c.to !== q && Math.abs(stopX(q) - c.x) > 1 ? [['Call the tram', () => go(q)]] : [];
}
export function tramTip() {
  const T = deck.S?.tram, c = tram.car; if (!c || T.d !== deck.d) return ''; if (aboard()) return !c.power ? 'The tram has no power' : !c.to ? 'Aboard the tram: choose a stop' : c.held > 1 ? 'Something is on the track' : `To ${c.to.name}, ${metres(stopX(c.to), c.x)}`;
  const j = Math.floor(cam.z / 6), q = T.stops.find(q => q.x === Math.floor(cam.x / 6)); if (j !== T.z || !q) return ''; if (Math.abs(stopX(q) - c.x) < 1) return 'The tram is here'; if (c.to === q) return `The tram is coming, ${metres(c.x, cam.x)} away`;
  if (c.power) return ''; const at = T.stops.reduce((a, s) => (s.x - q.x) * (c.x - stopX(q)) > 0 && (!a || Math.abs(s.x - q.x) < Math.abs(a.x - q.x)) ? s : a, null); return `The tram stands dead in the tunnel, ${metres(c.x, stopX(q))} towards ${at?.name ?? 'the end'}`;
}

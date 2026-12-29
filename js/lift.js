// THE LIFTS: one real car in every shaft. It stands where it stood when the ship was left, comes when it is called, and takes you and whatever
// is in it to another deck, past the landings in between. Where each car is lives in the plan (shafts[k].at, in decks), so the maps know too.
// The car is an object like the tram (KINDS.lift), and so are the doors at the landings (KINDS.liftdoor), which open only when it is there.
import { cam, slotOf, here } from './state.js';
import { deck, deckName } from './deck.js';
import { live, objects, addLive, removeLive, wake } from './objects.js';
import { body, carry } from './body.js';
import { travel } from './travel.js';
import { playOwn } from './sound.js';
import { SHAFT_CAR } from './ship.js';

const FAST = 1.7, PULL = 1.1, HIGH = 4, FLOOR = .25, { x: MX, z: MZ, hx: HX, hz: HZ, front: FRONT } = SHAFT_CAR;   // m/s, m/s2, metres. The car's middle within the cell and half its size
let ship = null; export const lifts = [];
function build(S) {
  ship = S; lifts.length = 0; S.shafts.forEach((s, k) => { if (s.type !== 'lift') return; const x = s.x * 6 + MX, z = s.z * 6 + MZ;
    const own = S.rooms.filter(r => r.type === 'lift' && r.x === s.x && r.z === s.z);
    lifts.push({ s, to: null, v: 0, hold: 0, load: [], get power() { return own.some(r => r.live); }, car: { id: 'lift' + k, k: 'lift', tint: [1, 1, 1], x, y: 0, z, yaw: Math.PI / 2, home: [x, z], t: 0, open: 0, vx: 0, vy: 0, vz: 0, lit: false, moving: false, alive: false } }); });
}
const within = (c, p) => Math.abs(p.x - c.x) < HX && Math.abs(p.z - c.z) < HZ, aboard = ({ car: c }) => c.alive && !cam.inside && within(c, cam) && Math.abs(body.y - c.y) < 1;
const inDoorway = c => { const y = c.z + FRONT, bar = (p, r) => Math.abs(p.x - c.x) < .75 + r && p.z + r > y - .05 && p.z - r < y + .25; return bar(cam, .24) || live.some(o => o.k !== 'liftdoor' && o !== c && o.k !== 'block' && Math.abs(o.x - c.x) < 1 && Math.abs(o.z - y) < 1 && bar(o, .3)); };
const door = s => live.find(o => o.k === 'liftdoor' && Math.floor(o.x / 6) === s.x && Math.floor(o.z / 6) === s.z);

// Puts the car, and what is in it, at the height it has now, counted from the floor of your deck. Out of sight it is not in the world at all.
function place(L, seen) {
  const { car: c, s } = L; c.y = (s.at - deck.d) * HIGH + FLOOR; const near = seen && Math.abs(c.y - FLOOR) < HIGH - .05; if (near && !c.alive) addLive(c); else if (!near && c.alive) removeLive(c);
  for (const o of L.load) { o.base = c.y; o.y = c.y + o.above; o.d = near ? deck.d : Math.round(s.at); if (!near) o.y = FLOOR + o.above; if (near && !o.alive) addLive(o); else if (!near && o.alive) removeLive(o); }
}
export function moveLift(dt) {
  if (!deck.S) return; if (ship !== deck.S) build(deck.S);
  for (const L of lifts) {
    const { s, car: c } = L, seen = here(slotOf(s.x, s.z), s.x, s.z), at = Math.round(s.at); if (c.lit !== L.power) { c.lit = L.power; c.awake = .5; }
    if (L.to === null) {
      const D = seen && at === deck.d && !s.stuck ? door(s) : null; L.hold = Math.max(0, L.hold - dt); if (s.stuck) c.moving = true; place(L, seen);
      if (D) { const by = Math.hypot(cam.x - c.x, cam.z - c.z - FRONT) < 2.3 && !cam.inside; D.open = c.open = L.power && (by || L.hold > 0 || inDoorway(c)) ? 1 : 0; } else if (!c.alive) c.t = c.open = 0; continue;
    }
    const D = seen && c.alive && at === deck.d && !L.v ? door(s) : null;       // close up first
    if (D && (D.t > 0 || c.t > 0 || D.open)) { L.hold -= dt; const free = !inDoorway(c); if (!free) L.hold = .8; D.open = c.open = free && L.hold <= 0 ? 0 : 1; continue; }
    if (!c.moving) { c.moving = true; c.awake = .5; if (c.alive) L.load = live.filter(o => o !== c && !['block', 'liftdoor'].includes(o.k) && within(c, o) && Math.abs(o.y - c.y) < 2); for (const o of L.load) { o.above = Math.max(0, o.y - (c.alive ? c.y : FLOOR)); if (o.alive) wake(o); } }
    const rider = aboard(L), dir = Math.sign(L.to - s.at), left = Math.abs(L.to - s.at) * HIGH, on = dir * (L.to - deck.d) > 0;
    let most = Math.min(FAST, Math.sqrt(2 * PULL * left) + .02); if (rider && on && !here(slotOf(s.x, s.z, dir), s.x, s.z)) most = 0;       // the next deck is still being built
    L.v = most ? Math.min(most, L.v + PULL * dt) : Math.max(0, L.v - 3 * PULL * dt); const step = Math.min(left, L.v * dt), before = c.y; s.at = step >= left - 1e-6 ? L.to : s.at + dir * step / HIGH; objects.version++;
    place(L, seen); if (rider) { cam.y += c.y - before; carry(c.y - before); const up = cam.y > HIGH ? 1 : cam.y < 0 ? -1 : 0; if (up && deck.d + up >= 0 && deck.d + up < deck.S.D) { for (const o of L.load) o.alive = false; travel.cross(up); for (const o of L.load) o.d = deck.d; place(L, true); } }
    if (c.alive && (L.hum = (L.hum || 0) + step) > .7) { L.hum = 0; playOwn('rail', .1, [c.x, c.y + 2.4, c.z]); }
    if (s.at === L.to) { L.to = null; L.v = 0; L.hold = 4; c.moving = false; c.awake = .5; if (c.alive) playOwn('chime', .5, [c.x, c.y + 2, c.z]); for (const o of L.load) { if (o.alive) wake(o); delete o.base; } }
  }
}
export function send(L, d) { if (L.power && !L.s.stuck && L.to === null && d !== L.s.at) { L.to = d; L.hold = .6; } }

// What you can do and what you are told, for the label and its buttons (travel.js).
const mine = () => lifts.find(({ s }) => s.x === Math.floor(cam.x / 6) && s.z === Math.floor(cam.z / 6) && deck.d >= s.from && deck.d <= s.to);
export function liftWays() {
  const L = mine(); if (!L || L.s.stuck || !L.power || L.to !== null) return []; const { s } = L; if (!aboard(L)) return s.at === deck.d ? [] : [['Call the lift', () => send(L, deck.d)]];
  const out = []; for (let d = s.to; d >= s.from; d--) if (d !== deck.d) out.push([`Deck ${deckName(d)}`, () => send(L, d)]); return out;
}
export function liftTip() {
  const L = mine(); if (!L) return ''; const { s } = L; if (s.stuck) return 'Lift: out of order'; if (!L.power) return 'Lift: no power';
  if (aboard(L)) return L.to === null ? 'In the lift: choose a deck' : `To deck ${deckName(L.to)}`; return L.to !== null ? `The lift is ${s.at > deck.d ? 'above' : s.at < deck.d ? 'below' : 'here'}, going to deck ${deckName(L.to)}` : s.at === deck.d ? 'The lift is here: step in' : `The lift is at deck ${deckName(Math.round(s.at))}`;
}
// Its lamp while it moves, for headlamp() in bots.js. Standing still it is in the voxels, like any lamp.
export function liftLamp(out, at) {
  const L = lifts.find(L => L.car.alive && L.car.moving && L.car.lit && !L.s.stuck); if (!L) return null; const c = L.car, y = c.y + 2.2;
  out.set([c.x, y, c.z, 1, 0, -1, 0, 0, 9, 8.1, 6.5, 0], at); return { x: c.x, z: c.z, yaw: 0, head: 0, up: [Math.floor(c.y / HIGH), Math.floor(y / HIGH)] };
}
export const inLift = () => lifts.find(aboard) || null;

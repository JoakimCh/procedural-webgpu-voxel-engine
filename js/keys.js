// Locked doors in the game: what the plan locked (locks.js) opens with a key card, with a few good blows of the crowbar, or by itself when the power
// of the room behind it is gone. Robots carry a card of their own, so a door also opens for whoever walks close behind one.
import { cam } from './state.js';
import { deck, planned, roomAt } from './deck.js';
import { doors } from './doors.js';
import { live, take } from './objects.js';
import { LEVELS } from './locks.js';
import { codeAt } from './signs.js';
import { basis } from './maths.js';
import { playOwn } from './sound.js';

const RS = 6, BLOWS = 3.2, REACH = 1.9; export const keys = new Set(); let said = '', until = 0;
export const dropKeys = () => { keys.clear(); said = ''; };   // another ship
const rooms = d => [roomAt(d.i, d.j), roomAt(d.i - (d.ax ? 0 : 1), d.j - (d.ax ? 1 : 0))];
// Does it hold? plan.free: somebody opened it before, with a card or by force.
export const locked = d => !!d.plan?.lock && !d.plan.free && rooms(d).every(r => r && (r.type === 'corridor' || r.live));
const level = d => LEVELS[d.plan.lock], say = t => { said = t; until = performance.now() + 4000; };
const middle = d => [d.i * RS + (d.ax ? 3 : .125), 1.3, d.j * RS + (d.ax ? .125 : 3)];
function facing() { if (cam.inside || cam.tunnel) return null; const [f0, , f2] = basis(cam.yaw, 0).f; for (const d of doors) { if (!d.has || d.d !== deck.d || !d.plan?.lock || d.t > 0) continue; const [x, , z] = middle(d), a = x - cam.x, b = z - cam.z, l = Math.hypot(a, b); if (l < REACH && a * f0 + b * f2 > l * .6 && locked(d)) return d; } return null; }
const card = () => live.find(o => o.k === 'card' && Math.hypot(o.x - cam.x, o.z - cam.z) < 1.4 && Math.abs(o.y - .25) < 1);
export function keyWays() {
  const c = card(); if (c) return [[`Take the ${LEVELS[c.level].name} key card`, () => { keys.add(c.level); take(c); playOwn('chime', .35); say(`You have the ${LEVELS[c.level].name} key card`); }]];
  const d = facing(); return d && keys.has(d.plan.lock) ? [['Unlock the door', () => { d.plan.free = true; playOwn('chime', .5, middle(d)); }]] : [];
}
export function keyTip() {
  const d = facing(); if (d) { const c = deck.S.cards.filter(c => c.level === d.plan.lock), who = [...new Set(c.map(c => `${c.who} in ${deck.S.rooms[c.home].code}`))]; return keys.has(d.plan.lock) ? `Locked: your ${level(d).name} key card fits` : `Locked: takes the ${level(d).name} key card. ${who.join(' and ')} had one. Or force it with the crowbar`; }
  return performance.now() < until ? said : '';
}
// One of those who answer a hit, see main.js.
export function forceDoor(e) { const d = e.at?.door; if (!d || e.damage !== 'blunt' || !locked(d)) return; d.plan.force = (d.plan.force || 0) + e.power; if (d.plan.force < BLOWS) return; d.plan.free = true; playOwn('bell', .7, middle(d)); say('The lock gave way'); }

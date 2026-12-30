// WHICH DOORS ARE LOCKED, AND WHERE THE CARDS FOR THEM ENDED UP. Part of the plan, and an option of the ship (FEATURES.locks in ship.js), off by default.
//   door.lock   the level of a door in P.doors, one of LEVELS       P.cards   { d, i, j, x, z, level, who }: a key card on a corridor floor
// The rules, which tools/plan.mjs checks: a room is only locked if nothing else lies behind it, so the ship can be walked from end to end without a card;
// a card is never behind a lock; and every level that is used has one. keys.js is the game's side of it.
import { DOOR, BULKHEAD, HATCH } from './ship.js';
export const LEVELS = {
  officer: { name: 'blue', colour: [.16, .34, .68], rooms: ['captain', 'senior', 'officer', 'briefing'], often: .6 },
  technical: { name: 'yellow', colour: [.72, .54, .1], rooms: ['server', 'control', 'switchgear', 'samples', 'comms', 'cryocontrol'], often: .7 },
  security: { name: 'red', colour: [.66, .13, .09], rooms: ['armoury', 'brig', 'security', 'pharmacy', 'morgue'], often: 1 },
};
const shuts = t => t === DOOR || t === BULKHEAD || t === HATCH, levelOf = type => Object.keys(LEVELS).find(k => LEVELS[k].rooms.includes(type));

// Rooms you can walk to when these are shut.
export function openTo(P, shut) {
  const next = new Map(), link = (a, b) => { if (a < 0 || b < 0) return; for (const [p, q] of [[a, b], [b, a]]) (next.get(p) || next.set(p, []).get(p)).push(q); };
  for (const q of P.doors) link(P.own(q.x, q.z, q.d), P.own(q.x + 1 - q.ax, q.z + q.ax, q.d)); for (const s of P.shafts) for (let d = s.from; d < s.to; d++) link(P.own(s.x, s.z, d), P.own(s.x, s.z, d + 1)); for (const l of P.ladders) link(P.own(l.x, l.z, l.d), P.own(l.x, l.z, l.d + 1));
  const s = P.rooms.find(r => r.type === 'corridor').id, seen = new Set([s]), Q = [s]; for (const a of Q) for (const b of next.get(a) || []) if (!seen.has(b) && !shut.has(b)) { seen.add(b); Q.push(b); } return seen;
}
export function locks(P, rnd) {
  const { L, rooms, own, at } = P, ways = new Map(); P.cards = []; for (const q of P.doors) for (const r of [own(q.x, q.z, q.d), own(q.x + 1 - q.ax, q.z + q.ax, q.d)]) if (r >= 0) (ways.get(r) || ways.set(r, []).get(r)).push(q);
  const shut = new Set(), used = new Set(), all = openTo(P, shut).size;
  for (const r of rooms) { const level = levelOf(r.type), W = ways.get(r.id); if (!level || r.camp || r.shaft !== undefined || !W || rnd() > LEVELS[level].often || !W.every(q => shuts(q.t))) continue; shut.add(r.id); if (openTo(P, shut).size < all - shut.size) { shut.delete(r.id); continue; } for (const q of W) q.lock = level; used.add(level); }
  // Two cards of each, lost outside the home of somebody who had one.
  const homes = rooms.filter(r => r.names && !shut.has(r.id)), floor = new Set(P.traces.map(t => at(t.i, t.j, t.d))), hall = r => { for (const q of ways.get(r.id) || []) for (const [x, z] of [[q.x, q.z], [q.x + 1 - q.ax, q.z + q.ax]]) if (rooms[own(x, z, q.d)]?.type === 'corridor' && !floor.has(at(x, z, q.d))) return [x, z, q.d]; };
  for (const level of used) for (let n = 0, k = 0; n < 2 && k < 200 && homes.length; k++) { const r = homes[Math.floor(rnd() * homes.length)], c = hall(r); if (!c) continue; const [i, j, d] = c; floor.add(at(i, j, d)); n++;
    P.cards.push({ d, i, j, x: i * 6 + (rnd() < .5 ? 2.2 : 3.8), z: j * 6 + (rnd() < .5 ? 2.2 : 3.8), level, who: r.names[0], home: r.id }); }
  for (const level of used) if (!P.cards.some(c => c.level === level)) for (const q of P.doors) if (q.lock === level) q.lock = undefined;   // nobody could have opened it
}

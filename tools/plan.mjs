// Checks the ship planner and the room generator without a GPU: node tools/plan.mjs [first seed] [ships]
// Every room must be reachable, also by climbing alone; the tram tunnel must have ways out; every room of the first ship must fit its buffers.
import { planShip } from '../js/ship.js';
import * as D from '../js/deck.js';
import * as W from '../js/world.js';
const [first = 1, count = 24] = process.argv.slice(2).map(Number), bad = []; let t = Date.now(), trams = 0, doors = 0, stretch = 0;
for (let k = 0; k < count; k++) { const [length, width, decks] = [[66, 12, 5], [36, 8, 2], [100, 16, 7], [48, 10, 4]][k % 4], seed = first + (k >> 2), o = { length, width, decks, seed, without: k & 4 ? ['stairs'] : [] }, P = planShip(o), tell = s => bad.push(`${s} on ship ${JSON.stringify(o)}`);
  if (P.reached < P.rooms.length) tell(`${P.rooms.length - P.reached} rooms cannot be reached`); const c = P.climbable(); if (c < P.rooms.length) tell(`${P.rooms.length - c} rooms cannot be reached by climbing`);
  if (P.tram) { trams++; const d = P.tram.d, xs = P.tram.stops.map(s => s.x), id = new Set(P.rooms.filter(r => r.type === 'tram').map(r => r.id)); for (const q of P.doors) if (q.d === d && q.ax === 1 && (id.has(P.own(q.x, q.z, d)) || id.has(P.own(q.x, q.z + 1, d)))) { xs.push(q.x); doors++; } xs.sort((a, b) => a - b); for (let e = 1; e < xs.length; e++) { stretch = Math.max(stretch, (xs[e] - xs[e - 1]) * 6); if (xs[e] - xs[e - 1] > 5) tell(`${(xs[e] - xs[e - 1]) * 6} m of tunnel without a way out`); } } }
console.log(`${count} ships in ${Date.now() - t} ms. ${trams} have a tram, with ${(doors / (trams || 1)).toFixed(1)} service doors each and at most ${stretch} m between ways out.`);
t = Date.now(); const S = D.plan({ seed: first }); D.useShip(S); let n = 0, nv = 0, ni = 0; for (let d = 0; d < S.D; d++) { D.useDeck(d); for (let j = 0; j < S.W; j++) for (let i = 0; i < S.L; i++) if (D.roomId(i, j) >= 0 && n++ % 2 === 0) try { const r = W.genRoom(i, j); nv = Math.max(nv, r.nv); ni = Math.max(ni, r.ni); } catch (e) { bad.push(`room ${d}:${i},${j}: ${e.message}`); } }
console.log(`Every other cell of ship ${first} built (${Math.ceil(n / 2)}), ${((Date.now() - t) / n * 2).toFixed(1)} ms each. Largest: ${nv} of ${W.MAXV} vertices, ${ni} of ${W.MAXI} indices.`); console.log(bad.length ? 'FAIL\n' + bad.slice(0, 20).join('\n') : 'ok'); process.exit(bad.length ? 1 : 0);

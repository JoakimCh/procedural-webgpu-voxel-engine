// WHAT HANGS ON THE CORRIDOR WALLS BY PLAN: the junction boxes and district boards of the power grid (power.js), emergency points, and warnings
// beside the doors to high voltage. A stretch of wall has two places for them, one at each end, clear of doors, hatches, ladders and signs.
// They are fixed places like those in fittings.js, so the ship is built from them, the map shows them, and tools/built.mjs tries to reach them.
import { NEXT, RUN, corridorWalls, has } from './crawl.js';
import { DOOR, deckLetter } from './ship.js';
export const POSTER = { w: 1.72, y0: 1.4, y1: 2 };                        // a plan of the deck, drawn by poster.js
export const ENDS = [.8, 5.2];                                                // metres along the wall
const FACING = [1, 3, 0, 2], INTO = 1.5;                                      // quarter turns of a piece on wall k, and how far the wall stands into the cell

// The places in a corridor cell, as [wall, end]. An end counts only where the corridor goes on past it: elsewhere the corner is solid.
export function places(W4, x, z, d) {
  const out = []; if (!W4.isWay(x, z, d)) return out; const S = [0, 1, 2, 3].map(k => W4.side(x, z, d, k));
  for (const e of [0, 1]) for (let k = 0; k < 4; k++) { const { next, t, thick } = S[k], open = S[k < 2 ? 2 + e : e]; if (next && thick && (!t || t === DOOR) && !W4.laddered(x, z, d, k) && !open.thick) out.push([k, e]); } return out;
}
// Before the grid is wired: which cells have room for a box.
export const roomFor = P => { const W4 = corridorWalls(P); return (x, z, d) => places(W4, x, z, d).length > 1; };

// Adds the pieces to P.fittings and returns their labels, for signs.js.
export function wallgear(P) {
  const { L, W, at } = P, taken = new Set(), labels = [];
  const claim = (x, z, d, ok = () => true) => { const b = P.crawl.cells[at(x, z, d)], q = places(P.walls4, x, z, d).find(([k, e]) => ok(k) && !taken.has(at(x, z, d) * 8 + k * 2 + e) && !has(b, RUN, k < 2 ? 2 + e : e));   // a crawlway comes out of the wall there
    if (q) taken.add(at(x, z, d) * 8 + q[0] * 2 + q[1]); return q; };
  const put = (piece, x, z, d, [k, e], more) => { const v = k & 1 ? 6 - INTO : INTO, [a, b] = k < 2 ? [v, ENDS[e]] : [ENDS[e], v]; P.fittings.items.push({ d, i: x, j: z, x: x * 6 + a, z: z * 6 + b, q: FACING[k], piece, room: P.own(x, z, d), ...more }); };
  const label = (kind, x, z, d, [k, e], y, rows, what, more) => labels.push({ kind, x, z, d, k, rows, what, more: { y, u: ENDS[e], big: .075, room3: .74, ...more } });
  // A part of the grid hangs in its own cell. Crawlways are planned after the wiring, and where one comes out in just that place the part moves
  // along its feed, cell by cell: the cable passes there anyway. Its end mark moves with it, so the map and the repair notes agree.
  const feed = new Map(P.power.edges.filter(e => !e.spare && e.level < 3).map(e => [e.a * 4 + e.level, e.b]));
  const along = function* (n) { let a = n.a, l = n.kind === 'box' ? 2 : 1; for (let k = 0; k < 12 && a >= 0; k++) { yield a; if (!feed.has(a * 4 + l)) l = 1; a = feed.get(a * 4 + l) ?? -1; } for (const e of P.power.edges) if (e.b === n.a) yield e.a; };   // and last the first step of what leaves it
  const stand = n => { for (const a of along(n)) { const x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), s = claim(x, z, d); if (!s) continue;
    if (a !== n.a) { for (const e of P.ends) if (e.sys === 'power' && e.a === n.a && e.room < 0) e.a = a; n.a = a; } return [x, z, d, s]; } return []; };
  // What has to be somewhere comes first: the warnings at the doors, then the parts of the grid.
  for (const q of P.doors) { if (q.t !== DOOR) continue; const A = [q.x, q.z], B = [q.x + 1 - q.ax, q.z + q.ax]; for (const [me, it, k] of [[A, B, q.ax ? 3 : 1], [B, A, q.ax ? 2 : 0]]) { const r = P.rooms[P.own(...it, q.d)]; if (!['switchgear', 'reactor'].includes(r?.type) || !P.walls4.isWay(...me, q.d)) continue; const s = claim(...me, q.d, w => w === k); if (s) label('danger', ...me, q.d, s, 1.75, [{ t: 'DANGER' }, { t: r.type === 'reactor' ? 'RADIATION' : 'HIGH VOLTAGE', s: .8 }], `Beside the door to the ${r.kind || P.types[r.type].name}: `); } }
  for (const n of P.power.nodes) { if (n.kind !== 'box' && n.kind !== 'board') continue; const [x, z, d, s] = stand(n); if (!s) continue; const board = n.kind === 'board'; put(board ? 'board' : 'junction', x, z, d, s, { node: n.id, live: n.live, whole: !n.fault }); label('danger', x, z, d, s, board ? .69 : 1.32, [{ t: n.name }, { t: 'DANGER 400 V', s: .7 }], `${board ? 'District board' : 'Junction box'}: `, { node: n.id }); }
  for (const k of P.kiosks) if (P.rooms[k.room].type === 'corridor') { const s = claim(k.x, k.z, k.d); if (s) put('vending', k.x, k.z, k.d, s, { sells: k.sells, live: P.rooms[k.room].live }); else k.kind = 'none'; }
  // a main switchboard is worked on at one place in its room: the middle of a wall without a door
  for (const n of P.power.nodes) { if (n.kind !== 'main') continue; const r = P.rooms[n.room], d = r.d, door = (x, z, k) => P.doors.some(q => q.d === d && q.ax === k >> 1 && q.x === x - (k === 0) && q.z === z - (k === 2)); let done = false;
    for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) for (let k = 0; k < 4 && !done; k++) { if (P.own(x + NEXT[k][0], z + NEXT[k][1], d) === r.id || door(x, z, k)) continue; const v = k & 1 ? 5.63 : .37, [a, b] = k < 2 ? [v, 3] : [3, v]; done = true;
      P.fittings.items.push({ d, i: x, j: z, x: x * 6 + a, z: z * 6 + b, q: FACING[k], piece: 'mains', room: r.id, node: n.id, live: n.live, whole: !n.fault }); } }
  // a plan of the deck near every crossing, in the middle of a blank wall
  const W4 = P.walls4, hatched = new Set(P.crawl.hatches.map(h => { const [u, v] = h.inner ? [0, 0] : NEXT[h.k]; return at(h.i + u, h.j + v, h.d) * 8 + (h.inner ? h.k : h.k ^ 1); })), ways = P.rooms.filter(r => r.type === 'corridor' && !r.lane), seen = []; P.postered = new Set();
  for (const s of P.shafts) for (let d = s.from; d <= s.to; d++) { if (seen.some(q => q.d === d && Math.abs(q.x - s.x) + Math.abs(q.z - s.z) < 7)) continue; let best = null, bd = 6; for (const r of ways) { if (r.d !== d) continue; const l = Math.abs(r.x - s.x) + Math.abs(r.z - s.z); if (l < bd) for (let k = 0; k < 4; k++) if (W4.blank(r.x, r.z, d, k) && !hatched.has(at(r.x, r.z, d) * 8 + k)) { bd = l; best = { x: r.x, z: r.z, k }; break; } } if (!best) continue;
    const { x, z, k } = best, v = k & 1 ? 6 - INTO : INTO, [a, b] = k < 2 ? [v, 3] : [3, v]; seen.push({ d, x, z }); P.postered.add(at(x, z, d) * 4 + k); P.fittings.items.push({ d, i: x, j: z, x: x * 6 + a, z: z * 6 + b, q: FACING[k], piece: 'poster', room: P.own(x, z, d) });
    labels.push({ kind: 'poster', x, z, d, k, rows: [{ t: `DECK ${deckLetter(d, P.D)}` }, { t: 'YOU ARE HERE', s: .5, ink: 'red' }], what: 'Plan of the deck: ', more: { y: POSTER.y1 + .16, u: 3, big: .1, room3: 1.6 } }); }
  for (const r of P.rooms) if (r.type === 'corridor' && !r.lane && (L - r.x) % 5 === 2) { const s = claim(r.x, r.z, r.d); if (!s) continue; put('emergency', r.x, r.z, r.d, s, { live: r.lamps !== 'off' }); label('emergency', r.x, r.z, r.d, s, 2.1, [{ t: 'EMERGENCY' }, { t: 'EXTINGUISHER, FIRST AID', s: .5 }], 'Emergency point: '); }
  return labels;
}

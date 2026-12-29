// Is the ship you walk through the ship that was planned? node tools/built.mjs [seed] [deck, or all]
// Builds every cell of every deck, puts the voxels together, and then goes through them like a person does: half a metre wide, 1.5 m tall on
// foot, 75 cm tall in the crawlways. Every planned room, door, crawlway, shaft and hatch must be there and passable, and nothing else.
import * as D from '../js/deck.js';
import { planShip, SHAFT } from '../js/ship.js';
import * as W from '../js/world.js';
import { LANE, crawlBoxes } from '../js/crawl.js';
import { PLACES, routes } from '../js/signs.js';
import { TRAILS, sidesOf } from '../js/trails.js';
import { known } from '../js/font.js';
import { MAXG } from '../js/plates.js';
const seed = +(process.argv[2] || 7), only = process.argv[3] && process.argv[3] !== 'all' ? +process.argv[3] : null, P = D.plan({ seed }), bad = [], { VR, VY } = W; D.useShip(P);
const sum = { cells: 0, rooms: 0, doors: 0, runs: 0, hatches: 0, signs: 0, arrows: 0, lines: 0, lifts: 0, strips: 0 }, bit = (b, k) => b >> k & 1, t0 = Date.now();
// The signs: all that was planned hangs there, every letter exists, and every arrow, as seen by whoever reads the plate, takes you one cell closer.
const F = planShip({ seed }), ways = new Map(PLACES.map(([n, t]) => [n.toUpperCase(), routes(F, t)])), SIDE = [[-1, 0], [1, 0], [0, -1], [0, 1]];
function signs(g, i, j, d, tell) {
  const want = D.signsAt(i, j), a = F.at(i, j, d); if (want.length !== g.plates.length || g.glyphs > MAXG) tell(`${g.plates.length} of ${want.length} signs at ${i},${j}, ${g.glyphs} letters`);
  want.forEach((s, k) => { sum.signs++; const { n } = g.plates[k]; for (const r of s.rows) { if (!known(r.t) || r.m && !known(r.m)) tell(`no letters for "${r.t}" at ${i},${j}`); if (!r.a || s.kind === 'directory') continue; sum.arrows++;
    const [u, v] = r.a === '^' ? [-n[0], -n[1]] : r.a === '>' ? [n[1], -n[0]] : [-n[1], n[0]], w = ways.get(r.t.split(',')[0]), b = F.at(i + u, j + v, d); if (!D.passable(i, j, u, v) || w.cells[b] * 6 !== parseInt(r.m) - 6 || w.cells[a] * 6 !== parseInt(r.m)) tell(`the sign at ${i},${j} side ${s.k} points the wrong way to ${r.t}`); } });
}
// The lines: whatever leaves this cell in the plan is drawn to that side, and nothing else is. In a lift or stairs one side feeds the pipes beside the door.
function lines(g, i, j, tell) {
  const l = D.linesAt(i, j), want = !l ? [] : ['air', 'water', 'coolant', 'power'].flatMap(s => { const k = (l[s]?.side || []).flatMap((n, k) => n ? [s + k] : []); return D.shaftAt(i, j) ? k.slice(0, 1) : k; }); sum.lines += want.length;
  if (want.join() !== g.drawn.join()) tell(`lines at ${i},${j}: planned ${want}, drawn ${g.drawn}`);
}
// The strips on the floor: each goes on in the next cell, and ends at a lift, a stairway or the room it promises.
function strips(i, j, d, tell) {
  const bits = D.trailsAt(i, j); if (bits) TRAILS.forEach(({ type }, k) => { const s = sidesOf(bits, k); if (s) sum.strips++; for (let e = 0; e < 4; e++) if (s >> e & 1) { const a = i + [-1, 1, 0, 0][e], b = j + [0, 0, -1, 1][e], r = D.roomAt(a, b); if (!r || !D.passable(i, j, a - i, b - j)) tell(`the ${type} strip at ${i},${j} runs into a wall`); else if (r.type === 'corridor' ? !(sidesOf(D.trailsAt(a, b), k) >> (e ^ 1) & 1) : r.type !== type && r.shaft === undefined) tell(`the ${type} strip at ${i},${j} ends in ${r.type}`); } });
}
// A lift's shaft is empty from the bottom deck to the top, walled in, with doors at every landing.
function shaft(v, g, i, j, d, tell) {
  const s = D.shaftAt(i, j); if (s?.type !== 'lift') return; sum.lifts++; const full = (x, y, z) => v[(x + VR * (y + VY * z)) * 4 + 3] > 127, q = v => Math.round(v * 4), top = d === s.to ? 15 : 16; let bad = 0, open = 0;
  for (let y = 0; y < top; y++) for (let x = q(SHAFT.x0); x < q(SHAFT.x1); x++) for (let z = q(SHAFT.z0); z < q(SHAFT.z1); z++) if (full(x, y, z)) bad++; if (bad) tell(`${bad} blocks stand in the lift shaft at ${i},${j}`);
  for (let y = 1; y < 10; y++) for (let x = q(SHAFT.x0); x < q(SHAFT.x1); x++) if (!full(x, y, q(SHAFT.z1))) open++; if (open !== 54 || !g.objs.some(o => o.k === 'liftdoor')) tell(`the landing of the lift at ${i},${j} is not a doorway with doors`);
}
for (let d = 0; d < P.D; d++) { if (only !== null && d !== only) continue; D.useDeck(d); const X = P.L * VR, Z = P.W * VR, full = new Uint8Array(X * VY * Z).fill(1), at = (x, y, z) => x + X * (y + VY * z), tell = s => bad.push(`deck ${d + 1}: ${s}`);
  for (let j = 0; j < P.W; j++) for (let i = 0; i < P.L; i++) { if (D.roomId(i, j) < 0) continue; sum.cells++; const g = W.genRoom(i, j), v = new Uint8Array(g.base); signs(g, i, j, d, tell); lines(g, i, j, tell); strips(i, j, d, tell); shaft(v, g, i, j, d, tell); for (let z = 0; z < VR; z++) for (let y = 0; y < VY; y++) for (let x = 0; x < VR; x++) full[at(i * VR + x, y, j * VR + z)] = v[(x + VR * (y + VY * z)) * 4 + 3] > 127 ? 1 : 0;
    for (const ax of [0, 2]) if (W.doorAt(ax, i, j)) for (let y = 1; y < 11; y++) for (let c = 9; c < 15; c++) full[at(i * VR + (ax ? c : 0), y, j * VR + (ax ? 0 : c))] = 0;                              // doors slide open
    const cut = crawlBoxes(D.crawlAt(i, j), D.hatchesAt(i, j)); if (cut.length && D.crawlAt(i, j)) { // nothing drawn may stick into the crawlway, except what was put there for it (vertices g.behind)
      const s16 = new Int16Array(g.vb), step = g.vb.byteLength / g.nv / 2, ib = new Uint16Array(g.ib), M = .07; let hit = null;
      for (let k = 0; k < g.ni && !hit; k += 3) { if (ib[k] >= g.behind[0] && ib[k] < g.behind[1]) continue; const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let c = 0; c < 3; c++) for (let e = 0; e < 3; e++) { const v = s16[ib[k + c] * step + e] / 32767 * 8; lo[e] = Math.min(lo[e], v); hi[e] = Math.max(hi[e], v); } for (const [a, b] of cut) if ([0, 1, 2].every(e => hi[e] > a[e] + M && lo[e] < b[e] - M)) hit = [lo, hi]; }
      if (hit) tell(`something drawn sticks into the crawlway at ${i},${j}: ${hit.map(p => p.map(v => v.toFixed(2)).join(' ')).join(' to ')}`); }
    for (const o of g.objs) if (o.k === 'block') for (let z = Math.ceil((o.z - o.hz) * 4 - .5); z < (o.z + o.hz) * 4 - .5; z++) for (let x = Math.ceil((o.x - o.hx) * 4 - .5); x < (o.x + o.hx) * 4 - .5; x++) for (let y = 1; y < Math.min(VY, (o.y + o.h) * 4); y++) if (x >= 0 && z >= 0 && x < X && z < Z) full[at(x, y, z)] = 1; }
  // go: which half-metre squares can be reached at this height; each connected part gets a number
  const go = (y0, y1) => { const free = new Uint8Array(X * Z), part = new Int32Array(X * Z); for (let z = 0; z + 1 < Z; z++) for (let x = 0; x + 1 < X; x++) { let ok = 1; for (let y = y0; ok && y <= y1; y++) if (full[at(x, y, z)] || full[at(x + 1, y, z)] || full[at(x, y, z + 1)] || full[at(x + 1, y, z + 1)]) ok = 0; free[x + X * z] = ok; }
    let n = 0; const size = [0]; for (let s = 0; s < free.length; s++) { if (!free[s] || part[s]) continue; const Q = [s]; part[s] = ++n; for (let q = 0; q < Q.length; q++) { const p = Q[q]; for (const e of [p + 1, p - 1, p + X, p - X]) if (free[e] && !part[e]) { part[e] = n; Q.push(e); } } size.push(Q.length); } return { part, size, near: (x, z, r = 0) => { const a = Math.round(x * 4) - 1, b = Math.round(z * 4) - 1; for (let e = 0; e <= r; e++) for (let v = -e; v <= e; v++) for (let u = -e; u <= e; u++) { const p = part[a + u + X * (b + v)]; if (p) return p; } return 0; } }; };
  const foot = go(1, 6), main = foot.size.indexOf(Math.max(...foot.size)), on = foot.size.length > 1;
  for (const r of P.rooms) { if (r.d !== d) continue; sum.rooms++; let yes = false; for (let z = r.z * VR; !yes && z < (r.z + r.h) * VR; z++) for (let x = r.x * VR; x < (r.x + r.w) * VR; x++) if (foot.part[x + X * z] === main) { yes = true; break; } if (!yes && on) tell(`${r.name} at ${r.x},${r.z} cannot be walked into`); }
  for (const q of P.doors) { if (q.d !== d || q.t === 'gallery') continue; sum.doors++; const x = q.ax ? q.x * 6 + 3 : q.x * 6 + 6.125, z = q.ax ? q.z * 6 + 6.125 : q.z * 6 + 3; let yes = false; for (let e = -1.9; e <= 1.9; e += .25) if (foot.near(q.ax ? x + e : x, q.ax ? z : z + e) === main) yes = true; if (!yes) tell(`${q.t} at ${q.x},${q.z} is not passable`); }
  const plates = new Set(P.signs.filter(s => s.d === d && ['door', 'bulkhead', 'hatch'].includes(s.kind)).map(s => [s.x, s.z, s.k].join())); for (const q of P.doors) if (q.d === d && q.t !== 'arch' && q.t !== 'gallery') for (const p of [[q.x, q.z, q.ax ? 3 : 1], [q.x + 1 - q.ax, q.z + q.ax, q.ax ? 2 : 0]]) if (!plates.has(p.join())) tell(`no plate at the door ${p}`);
  const knees = go(12, 14), used = new Set(), c = (P.crawl.cells);
  for (let j = 0; j < P.W; j++) for (let i = 0; i < P.L; i++) { const b = D.crawlAt(i, j); if (!b) continue; let own = 0; for (let k = 0; k < 4; k++) { const lane = (LANE[k & 1][0] + LANE[k & 1][1]) / 2, spot = a => k < 2 ? [i * 6 + lane, j * 6 + a] : [i * 6 + a, j * 6 + lane]; if (bit(b, k)) { sum.runs++; const p = knees.near(...spot(.75)), q = knees.near(...spot(5.25)), m = knees.near(...spot(3)); if (!p || p !== q || p !== m) tell(`the crawlway at ${i},${j} side ${k} is blocked`); used.add(p); }
      if (bit(b, 12 + k)) for (let y = 1; y < 15; y++) { const [x, z] = spot(3); if (full[at(Math.round(x * 4) - 1, y, Math.round(z * 4) - 1)]) { tell(`the shaft at ${i},${j} side ${k} is blocked`); break; } }
      for (const e of [0, 1]) if (bit(b, 4 + k * 2 + e)) { const v = (LANE[e][0] + LANE[e][1]) / 2, w = k & 1 ? 6 : 0; if (!knees.near(...(k < 2 ? [i * 6 + w, j * 6 + v] : [i * 6 + v, j * 6 + w]))) tell(`the crawlway from ${i},${j} to the next cell, side ${k}, is blocked`); } } }
  for (const h of P.crawl.hatches) { if (h.d !== d) continue; sum.hatches++; const e = h.k & 1 ? (h.inner ? 4.625 : 5.875) : h.inner ? 1.375 : .125, [x, z] = h.k < 2 ? [h.i * 6 + e, h.j * 6 + 3] : [h.i * 6 + 3, h.j * 6 + e]; for (let y = 1; y < 5; y++) if (full[at(Math.floor(x * 4), y, Math.floor(z * 4))]) { tell(`hatch ${h.name} at ${h.i},${h.j} has no hole behind it`); break; }
    const s = [[-1, 0], [1, 0], [0, -1], [0, 1]][h.k], f = h.inner ? -1 : 1, o = h.inner ? 1.3 : .8; if (foot.near(x + s[0] * f * o, z + s[1] * f * o, 1) !== main) tell(`${h.name} at ${h.i},${h.j} side ${h.k}${h.inner ? ' inner' : ''}: something stands in front of it`); }
}
console.log(`Ship ${seed}: ${sum.cells} cells built and searched in ${((Date.now() - t0) / 1000).toFixed(0)} s. Planned and tried: ${sum.rooms} rooms, ${sum.doors} doors and openings, ${sum.runs} stretches of crawlway, ${sum.hatches} hatches, ${sum.signs} signs with ${sum.arrows} arrows, ${sum.lines} stretches of pipe, duct and cable, ${sum.lifts} landings of lifts, ${sum.strips} pieces of floor strip.`); console.log(bad.length ? `FAIL, ${bad.length} differences\n` + bad.slice(0, 25).join('\n') : 'ok, the built ship is the planned ship'); process.exit(bad.length ? 1 : 0);

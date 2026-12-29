import { deckLetter } from './ship.js';
import { NEXT } from './crawl.js';
import { TRAILS } from './trails.js';
// FINDING YOUR WAY: a location code for every spot, and the signs a crew would have put up.
// Code: deck, frame (6 m steps from the bow), side and lane from the middle. D 14 P2 = deck D, frame 14, port side, second lane.
export const codeAt = (P, x, z, d) => `${deckLetter(d, P.D)} ${P.L - x} ${z < P.W / 2 ? 'P' + (P.W / 2 - z) : 'S' + (z - P.W / 2 + 1)}`;
export const codeOf = (P, r) => { const x = r.x + r.w - 1; return r.z < P.W / 2 && r.z + r.h > P.W / 2 ? codeAt(P, x, P.W / 2, r.d).replace(/S1$/, 'C') : codeAt(P, x, r.z < P.W / 2 ? r.z + r.h - 1 : r.z, r.d); };
export const PLACES = [['Bridge', 'bridge'], ['Sickbay', 'sickbay'], ['Mess hall', 'mess'], ['Lift', 'lift'], ['Stairs', 'stairs'], ['Escape pods', 'pods'], ['Tram', 'station'], ['Hangar', 'hangar'], ['Engines', 'engines'], ['Garden', 'garden'], ['Atrium', 'atrium'], ['School', 'school'], ['Cryo hall', 'cryo'], ['Storm shelter', 'shelter']];

// The way on foot from every cell to the nearest of some rooms: next cell and metres left. Never through hatches or the tram tunnel if there is any other way.
export function routes(P, type) {
  const { L, W, D, rooms, cell, at } = P, N = cell.length, dist = new Float64Array(N).fill(1e9), next = new Int32Array(N).fill(-1), cells = new Int32Array(N), Q = [], open = P.walls ||= new Set(P.doors.filter(d => d.t !== 'hatch' && d.t !== 'gallery').map(d => at(d.x, d.z, d.d) * 2 + d.ax));
  const cost = rooms.map(r => ({ corridor: 1, atrium: 1, station: 1, tram: 60, lift: 2, stairs: 2 })[r.type] || 6); for (const r of rooms) if (r.type === type) for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) { const a = at(x, z, r.d); dist[a] = 0; (Q[0] ||= []).push(a); }
  for (let c = 0; c < Q.length; c++) for (const a of Q[c] || []) { if (dist[a] !== c) continue; const me = cell[a], w = cost[me], x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), go = (b, wall) => { const o = cell[b]; if (o < 0 || o !== me && !open.has(wall) || c + w >= dist[b]) return; dist[b] = c + w; next[b] = a; cells[b] = cells[a] + 1; (Q[c + w] ||= []).push(b); };
    if (x + 1 < L) go(a + 1, a * 2); if (x) go(a - 1, (a - 1) * 2); if (z + 1 < W) go(a + L, a * 2 + 1); if (z) go(a - L, (a - L) * 2 + 1); const s = rooms[me].shaft; if (s !== undefined) for (const e of [-1, 1]) if (d + e >= 0 && d + e < D) { const b = a + e * L * W, o = cell[b]; if (o >= 0 && rooms[o].shaft === s && c + 3 < dist[b]) { dist[b] = c + 3; next[b] = a; cells[b] = cells[a] + 1; (Q[c + 3] ||= []).push(b); } } }
  return { next, cells };
}

// Every sign of the ship. The ones with k are hung up in the ship just as they are here (plates.js): x, z, d the cell, k the wall of that cell
// they are on (0 low x, 1 high x, 2 low z, 3 high z), rows of text with an arrow (a) and metres or a code (m), y the height of the middle,
// u the place along the wall. The arrows are as seen by whoever reads the sign. The ones without k are only planned so far.
const FIRST = ['lift', 'stairs', 'station', 'pods'];                         // what a crew needs most often comes first
export function signs(P) {
  const { L, W, D, rooms, cell, at, get, own } = P, { side, blank } = P.walls4, out = [], ways = PLACES.filter(([, t]) => rooms.some(r => r.type === t)).map(([name, type]) => ({ name, type, ...routes(P, type) })), step = (a, b) => b - a === 1 ? 1 : b - a === -1 ? 0 : b - a === L ? 3 : b - a === -L ? 2 : -1, letter = d => deckLetter(d, D);
  const put = (kind, x, z, d, lines, more) => out.push({ kind, x, z, d, code: codeAt(P, x, z, d), lines, ...more }), zone = (x, d) => P.districts.find(q => q.d === d && x >= q.x0 && x <= q.x1)?.zone, up = t => t.toUpperCase(), ARROW = { '<': '←', '>': '→', '^': '↑' };
  const say = rows => rows.map(r => `${r.a ? ARROW[r.a] + ' ' : ''}${r.t}${r.m ? ', ' + r.m.toLowerCase().replace(/^\w \d.*/, m => m.toUpperCase()) : ''}`).join('; '), hangUp = (kind, x, z, d, k, rows, more = {}, what = '') => put(kind, x, z, d, [what + say(rows)], { k, rows, ...more });
  const name = r => r.kind || P.types[r.type].name;
  // What a deck is known for near a shaft: its closest place worth a sign, or else what that part of the deck is for.
  const known = (s, d) => { let best = 60 / 6, is = zone(s.x, d) || ''; for (const [n, t] of PLACES) if (!FIRST.includes(t)) for (const r of rooms) if (r.type === t && r.d === d) { const l = Math.abs(r.x - s.x) + Math.abs(r.z - s.z); if (l < best) { best = l; is = n; } } return is; };
  // Rows for somebody walking (or looking) towards side h: the way to the nearest of everything, unless it is behind them.
  const rowsFrom = (a, h, most) => { const [u, v] = NEXT[h], list = []; for (const w of ways) { const b = w.next[a]; if (b < 0) continue; const s = step(a, b); if (s < 0) continue; const [x, z] = NEXT[s], ahead = x * u + z * v, right = -x * v + z * u; if (ahead < 0) continue; let e = a; while (w.next[e] >= 0) e = w.next[e]; const to = Math.floor(e / L / W), m = w.cells[a] * 6, k = FIRST.indexOf(w.type); list.push({ a: ahead > 0 ? '^' : right > 0 ? '>' : '<', t: up(w.name) + (to === Math.floor(a / L / W) ? '' : `, DECK ${letter(to)}`), m: `${m} M`, k: k < 0 ? 100 + m : k, ink: w.type === 'pods' ? 'green' : undefined }); }
    return list.sort((p, q) => p.k - q.k).slice(0, most).map(({ k, ...r }) => r); };
  // over the way into every crossing, for whoever comes from that side; and between crossings on a blank wall, not too close together
  const hatched = new Set(P.crawl.hatches.map(h => { const [u, v] = h.inner ? [0, 0] : NEXT[h.k]; return at(h.i + u, h.j + v, h.d) * 4 + (h.inner ? h.k : h.k ^ 1); }).concat([...P.postered])), free = (x, z, d, k) => blank(x, z, d, k) && !hatched.has(at(x, z, d) * 4 + k);
  // what opens onto a side corridor, most of a kind first
  const doorsAt = new Map(); for (const q of P.doors) { const A = own(q.x, q.z, q.d), B = own(q.x + 1 - q.ax, q.z + q.ax, q.d); for (const [a, b] of [[A, B], [B, A]]) if (rooms[a]?.lane) (doorsAt.get(a) || doorsAt.set(a, []).get(a)).push(b); }
  const behind = c => { const Q = [c.id], n = new Map(); for (const a of Q) for (const b of doorsAt.get(a) || []) { const r = rooms[b]; if (r.lane) { if (!Q.includes(b)) Q.push(b); } else if (r.type !== 'corridor') n.set(name(r), (n.get(name(r)) || 0) + 1); } return [...n].sort((p, q) => q[1] - p[1]).slice(0, 3).map(([t, k]) => ({ t: (k > 1 ? k + ' X ' : '') + up(t) })); };
  // Boards over a crossing have two sides: 'direction' for whoever comes to it, 'reverse' for whoever leaves it that way
  const near = []; for (const r of rooms) if (r.type === 'corridor') { const { x, z, d } = r, a = at(x, z, d), arms = [0, 1, 2, 3].filter(k => { const c = get(x + NEXT[k][0], z + NEXT[k][1], d); return c >= 0 && ['corridor', 'station', 'atrium'].includes(rooms[c].type); });
    const main = arms.filter(k => !rooms[get(x + NEXT[k][0], z + NEXT[k][1], d)].lane).length; if (arms.length > 2 && !r.lane) for (const k of arms) { const c = rooms[get(x + NEXT[k][0], z + NEXT[k][1], d)], t = side(x, z, d, k).t; if (c.type !== 'corridor' || t === 'bulkhead' || !c.lane && main < 3) continue; const rows = rowsFrom(a, k ^ 1, 5), b = at(c.x, c.z, d), back = c.lane ? behind(c) : rowsFrom(b, k, 4).filter(r => r.a === '^'); if (back.length) hangUp('reverse', x, z, d, k, back, { big: .1, room3: 2.7 }, c.lane ? 'Side corridor: ' : ''); if (rows.length) { hangUp('direction', x, z, d, k, rows, { big: .1, room3: 2.7 }); near.push([x, z, d]); } }
  }
  for (const r of rooms) if (r.type === 'corridor') { const { x, z, d } = r; if (near.some(([p, q, e]) => e === d && Math.abs(p - x) + Math.abs(q - z) < 3)) continue; const k = [0, 1, 2, 3].filter(k => free(x, z, d, k))[(x + z) % 2] ?? [0, 1, 2, 3].find(k => free(x, z, d, k)); if (k === undefined) continue; near.push([x, z, d]); hangUp('guide', x, z, d, k, [{ t: codeAt(P, x, z, d), s: 1.9 }, ...rowsFrom(at(x, z, d), k, 5).filter(r => r.a !== '^')], { big: .085, y: 2.12, room3: 1.7 }); }
  // boards that name the strips on the floor, on the first blank wall along each way
  const told = new Map(); for (const { k, way } of P.trails.from) { const spot = way.slice(1, -1).map(a => [a % L, Math.floor(a / L) % W, Math.floor(a / L / W), a]).find(([x, z, d, a]) => told.has(a) || [2, 3, 0, 1].some(s => free(x, z, d, s) && !out.some(o => o.kind === 'guide' && o.x === x && o.z === z && o.d === d && o.k === s))); if (!spot) continue; const a = spot[3], list = told.get(a) || told.set(a, []).get(a); if (!list.some(q => q.k === k)) list.push({ k, m: (way.length - 1 - way.indexOf(a)) * 6 }); }
  for (const [a, list] of told) { const x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), k = [2, 3, 0, 1].find(s => free(x, z, d, s) && !out.some(o => o.kind === 'guide' && o.x === x && o.z === z && o.d === d && o.k === s)); hangUp('follow', x, z, d, k, [{ t: 'FOLLOW THE LINE', s: .8 }, ...list.sort((p, q) => p.k - q.k).map(q => ({ t: up(TRAILS[q.k].type), m: `${q.m} M`, ink: TRAILS[q.k].ink }))], { big: .085, y: 1.95, room3: 1.6 }); }
  // a plate over every door, on both sides: what is behind it
  for (const q of P.doors) { if (q.t === 'arch' || q.t === 'gallery') continue; const A = [q.x, q.z], B = [q.x + (q.ax ? 0 : 1), q.z + (q.ax ? 1 : 0)]; for (const [me, it, k] of [[A, B, q.ax ? 3 : 1], [B, A, q.ax ? 2 : 0]]) { const r = rooms[own(...it, q.d)], mine = rooms[own(...me, q.d)], hall = r.type === 'corridor';
      const kind = q.t === 'bulkhead' ? 'bulkhead' : q.t === 'hatch' ? 'hatch' : 'door', text = q.t === 'bulkhead' ? up(zone(it[0], q.d) || '') : hall ? 'CORRIDOR' : up(name(r)), code = hall || q.t === 'bulkhead' ? codeAt(P, ...it, q.d) : r.code;
      hangUp(kind, ...me, q.d, k, [{ t: text, m: code }], { big: .13, y: 3.05, room3: mine.type === 'corridor' ? 2.8 : 5, ax: q.ax, section: r.section, ...(hall ? {} : { room: r.id }) }, { door: 'Door plate: ', hatch: 'Service door: ', bulkhead: 'Bulkhead door: ' }[kind]);
      const s = r.shaft === undefined ? null : P.shafts[r.shaft]; if (s && mine.type === 'corridor') hangUp('directory', ...me, q.d, k, Array.from({ length: s.to - s.from + 1 }, (_, e) => s.to - e).map(e => ({ ...(e === q.d ? { a: '>' } : {}), t: `${letter(e)} ${up(known(s, e))}` })), { big: .055, y: 1.65, u: 4.2, room3: .54, min: .5 }, (s.type === 'lift' ? 'Lift' : 'Stairs') + ' to decks: '); } }
  // over both sides of every tram stop: its name, and the next stop each way as seen by whoever reads that side
  if (P.tram) { const { stops, z, d } = P.tram; stops.forEach((s, n) => { for (const k of [2, 3]) { if (rooms[get(s.x, z + NEXT[k][1], d)]?.type !== 'corridor') continue; const next = [[-1, k === 2 ? '<' : '>'], [1, k === 2 ? '>' : '<']].map(([e, a]) => [stops[n + e], a]).filter(q => q[0]).sort((p, q) => p[1] < q[1] ? -1 : 1);
    hangUp('tram', s.x, z, d, k, [{ t: up(s.name), s: 1.7 }, ...next.map(([q, a]) => ({ a, t: up(q.name), m: `${Math.abs(q.x - s.x) * 6} M` }))], { big: .1, room3: 2.6 }, 'Tram stop: '); } }); }
  for (const q of P.labels) hangUp(q.kind, q.x, q.z, q.d, q.k, q.rows, q.more, q.what);          // on and beside what hangs on the walls, see wallgear.js
  for (const h of P.crawl.hatches) { const [u, v] = h.inner ? [0, 0] : NEXT[h.k]; hangUp('crawl', h.i + u, h.j + v, h.d, h.inner ? h.k : h.k ^ 1, [{ t: `${h.kind === 'bot' ? 'BOTS' : 'CREW'} ${h.name}` }], { big: .07, y: 1.49, hatch: h.name }, 'Hatch label: '); }
  for (const g of P.ducts.grilles) put('grille', g.x, g.z, g.d, [`Air grille ${g.name}`], { grille: g });
  return out;
}

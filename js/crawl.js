// BEHIND THE WALLS: crawlways for pipes, crew and the maintenance bots, in the thick walls of the corridors (INSET in ship.js), the only
// walls with room for a person. They run high up, so they pass over the doors, and cross a corridor in a box under its ceiling. In the
// middle of some blank walls a shaft with rungs goes down to a hatch, or on to the next deck. Every run is a way from a hatch to a bot bay.
import { thickSide, ARCH, GALLERY } from './ship.js';
// What is in one corridor cell, as bits. Sides k: 0 low x, 1 high x, 2 low z, 3 high z.
export const RUN = 0, LINK = 4, SHAFT = 12, UP = 16, DOWN = 20, has = (bits, what, k = 0) => (bits >> what + k & 1) === 1;   // RUN + k: along that side, in the wall or in a box across the corridor. LINK + k * 2 + c: on into the next corridor cell, c the low or high corner
export const NEXT = [[-1, 0], [1, 0], [0, -1], [0, 1]], CORNERS = [[0, 2], [1, 3], [0, 1], [2, 3]];     // corner number: high x + 2 * high z
// What the four walls of a corridor cell are like. side: what is behind one, the way through it, and is it thick? blank: a plain thick wall with nothing on it.
export function corridorWalls(P) {
  const { rooms, own, at } = P;
  const ways = new Map(P.doors.map(q => [(q.ax ? at(q.x, q.z + 1, q.d) : at(q.x + 1, q.z, q.d)) * 2 + q.ax, q.t])), typeAt = (x, z, d) => rooms[own(x, z, d)]?.type, isWay = (x, z, d) => typeAt(x, z, d) === 'corridor';
  const way = (x, z, d, k) => ways.get(at(x + (k === 1), z + (k === 3), d) * 2 + (k >> 1)), side = (x, z, d, k) => { const [u, v] = NEXT[k], next = typeAt(x + u, z + v, d), t = way(x, z, d, k); return { next, t, thick: thickSide('corridor', next, !!t) }; };
  const laddered = new Set(P.ladders.flatMap(l => [l.d, l.d + 1].map(d => at(l.x, l.z, d) * 4 + l.wall)));
  const blank = (x, z, d, k) => { const s = side(x, z, d, k); return !!s.next && s.thick && !s.t && !laddered.has(at(x, z, d) * 4 + k); };      // room for a shaft
  return { isWay, side, blank, laddered: (x, z, d, k) => laddered.has(at(x, z, d) * 4 + k) };
}
// The space itself, in metres within one corridor cell, as [low corner, high corner]: what world.js cuts out of the walls.
export const FLOOR = 3, ROOF = 3.75, HOLE = [2.5, 3.5, .25, 1.25], LANE = [[.25, 1.25], [4.75, 5.75]];    // HOLE: a hatch, along the wall and up
export function crawlBoxes(bits, hatches) {
  const out = [], put = (ax, a, b, u, v, y0, y1) => { const p = [0, y0, 0], q = [0, y1, 0]; p[ax] = a; q[ax] = b; p[2 - ax] = u; q[2 - ax] = v; out.push([p, q]); };   // ax: across the wall, 0 or 2
  for (let k = 0; k < 4; k++) { const ax = k < 2 ? 0 : 2, [a, b] = LANE[k & 1]; if (has(bits, RUN, k)) put(ax, a, b, .25, 5.75, FLOOR, ROOF); if (has(bits, SHAFT, k)) put(ax, a, b, HOLE[0], HOLE[1], .25, ROOF); for (const c of [0, 1]) if (has(bits, LINK, k * 2 + c)) put(ax, k & 1 ? 4.75 : 0, k & 1 ? 6 : 1.25, ...LANE[c], FLOOR, ROOF); }
  for (const { k, inner } of hatches) { const s = k & 1; put(k < 2 ? 0 : 2, ...(inner ? s ? [4.5, 4.75] : [1.25, 1.5] : s ? [5.75, 6] : [0, .25]), ...HOLE); } return out;
}
// The way through the crawlways of one deck from the shaft at a to the one at b ({ i, j, k }), as points [x, z] in metres, or null.
// bitsAt(i, j): the bits of a cell, 0 where it may not go.
const SPOT = n => n > 3 ? [[.75, 3], [5.25, 3], [3, .75], [3, 5.25]][n - 4] : [n & 1 ? 5.25 : .75, n & 2 ? 5.25 : .75];
export function tunnel(bitsAt, a, b) {
  const key = (i, j, n) => i + ',' + j + ',' + n, Q = [[a.i, a.j, 4 + a.k]], from = new Map([[key(...Q[0]), null]]), goal = key(b.i, b.j, 4 + b.k);
  for (const q of Q) { if (key(...q) === goal) { const out = []; for (let p = q; p; p = from.get(key(...p))) { const [x, z] = SPOT(p[2]); out.unshift([p[0] * 6 + x, p[1] * 6 + z]); } return out; }
    const [i, j, n] = q, bits = bitsAt(i, j), go = (...p) => { const k = key(...p); if (!from.has(k) && bitsAt(p[0], p[1])) { from.set(k, q); Q.push(p); } };
    for (let k = 0; k < 4; k++) { if (has(bits, RUN, k)) if (n === 4 + k) for (const c of CORNERS[k]) go(i, j, c); else if (CORNERS[k].includes(n)) go(i, j, 4 + k);
      for (const c of [0, 1]) if (has(bits, LINK, k * 2 + c) && n === (k < 2 ? k + 2 * c : c + 2 * (k - 2))) go(i + NEXT[k][0], j + NEXT[k][1], n ^ (k < 2 ? 1 : 2)); } }
  return null;
}
export function crawl(P, rnd) {
  const { L, W, rooms, own, get, districts, at } = P, pick = a => a[Math.floor(rnd() * a.length)], cells = {}, runs = [], ladders = [], none = { cells, runs, ladders, hatches: [] };
  const { isWay, side, blank } = P.walls4 = corridorWalls(P);
  const wall = (x, z, d, k) => { const s = side(x, z, d, k); return !!s.next && s.thick && s.t !== ARCH && s.t !== GALLERY; }, over = (x, z, d, k) => { const s = side(x, z, d, k); return s.next === 'corridor' && !s.thick; };
  // hatches: a small one for bots every few rooms, a larger one for crew now and then, and one in the long wall of every bot bay
  const hatches = [], used = new Set(), NOT = ['tram', 'lift', 'stairs', 'pods', 'airlock', 'reactor', 'fuel', 'atrium', 'station'], CREW = ['corridor', 'machinery', 'service', 'parts', 'filters', 'lockers', 'workshop', 'janitor', 'vent', 'heating'];
  const spots = r => { const out = []; if (r.type === 'corridor') { for (let k = 0; k < 4; k++) if (blank(r.x, r.z, r.d, k)) out.push([r.x, r.z, k, 1]); return out; } for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) for (let k = 0; k < 4; k++) { const [u, v] = NEXT[k], a = x + u, b = z + v; if (isWay(a, b, r.d) && blank(a, b, r.d, k ^ 1) && (r.type !== 'bots' || r.w > r.h === k > 1)) out.push([a, b, k ^ 1, 0]); } return out; };
  const hatch = (r, kind) => { const ok = spots(r).filter(([x, z, k, inner]) => !used.has(at(x, z, r.d) * 8 + k * 2 + inner)); if (!ok.length) return null; const [i, j, k, inner] = pick(ok); used.add(at(i, j, r.d) * 8 + k * 2 + inner); const h = { i, j, d: r.d, k, inner: !!inner, room: r.id, kind, x: i + (k === 1), z: j + (k === 3), ax: k >> 1 }; hatches.push(h); return h; };   // x, z, ax: the line between cells it is on, for signs and maps
  const home = rooms.filter(r => r.type === 'bots').map(r => hatch(r, 'bot')).filter(Boolean);
  for (const q of districts) { const pool = rooms.filter(r => r.d === q.d && r.x >= q.x0 && r.x <= q.x1 && !NOT.includes(r.type) && r.type !== 'bots'), crew = pool.filter(r => CREW.includes(r.type)); for (const [list, kind, n] of [[crew.length ? crew : pool, 'crew', Math.max(2, Math.round(q.cells / 50))], [pool, 'bot', Math.max(2, Math.round(q.cells / 12))]]) for (let k = 0, m = 0; m < n && k < n * 6 && list.length; k++) if (hatch(pick(list), kind)) m++; }
  if (!home.length) { if (!hatches.length) return none; home.push(hatches[0]); }
  // Shortest ways from the bays, over points in the walls: the four corners of a corridor cell and the middles of its sides. Only what a hatch needs is kept.
  const dist = new Map(), up = new Map(), Q = [[]], node = h => at(h.i, h.j, h.d) * 8 + 4 + h.k; for (const h of home) { dist.set(node(h), 0); Q[0].push(node(h)); }
  for (let c = 0; c < Q.length; c++) for (const v of Q[c] || []) { if (dist.get(v) !== c) continue; const n = v & 7, a = v >> 3, x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), go = (b, w) => { if (c + w < (dist.get(b) ?? 1e9)) { dist.set(b, c + w); up.set(b, v); (Q[c + w] ||= []).push(b); } };
    if (n > 3) { const k = n - 4; for (const e of CORNERS[k]) go(a * 8 + e, 1); for (const e of [1, -1]) if (isWay(x, z, d + e) && blank(x, z, d, k) && blank(x, z, d + e, k)) go(at(x, z, d + e) * 8 + n, 9); continue; }
    for (let k = 0; k < 4; k++) { if (!CORNERS[k].includes(n)) continue; if (wall(x, z, d, k)) go(a * 8 + 4 + k, 1); else if (over(x, z, d, k)) go(a * 8 + CORNERS[k][CORNERS[k][0] === n ? 1 : 0], 8); const [u, w] = NEXT[k]; if (isWay(x + u, z + w, d)) go(at(x + u, z + w, d) * 8 + (n ^ (k < 2 ? 1 : 2)), 1); } }
  const load = new Map(), kept = hatches.filter(h => { let v = node(h); if (!dist.has(v)) return false; for (; up.has(v); v = up.get(v)) { const w = up.get(v), key = Math.min(v, w) + ',' + Math.max(v, w); load.set(key, (load.get(key) || 0) + 1); } return true; });
  const set = (a, bit) => { cells[a] = (cells[a] || 0) | 1 << bit; }, where = v => { const n = v & 7, a = v >> 3, p = n > 3 ? [[.125, .5], [.875, .5], [.5, .125], [.5, .875]][n - 4] : [n & 1 ? .875 : .125, n & 2 ? .875 : .125]; return [a % L + p[0], Math.floor(a / L) % W + p[1]]; };
  for (const h of kept) { const a = at(h.i, h.j, h.d); set(a, SHAFT + h.k); set(a, RUN + h.k); }
  for (const [key, n] of load) { const [v, w] = key.split(',').map(Number), a = v >> 3, b = w >> 3, m = v & 7, o = w & 7, d = Math.floor(a / L / W); let across = false;
    if (Math.floor(b / L / W) !== d) { const [lo, hi] = a < b ? [a, b] : [b, a], k = m - 4, [x, z] = where(v); set(lo, SHAFT + k); set(lo, UP + k); set(lo, RUN + k); set(hi, SHAFT + k); set(hi, DOWN + k); set(hi, RUN + k); ladders.push({ x, z, d, n }); continue; }
    if (a === b) { let k = m > 3 ? m - 4 : o > 3 ? o - 4 : -1; if (k < 0) { k = CORNERS.findIndex(c => c.includes(m) && c.includes(o)); across = true; } set(a, RUN + k); }
    else { const k = NEXT.findIndex(([u, q]) => a + u + q * L === b); set(a, LINK + k * 2 + (k < 2 ? m >> 1 : m & 1)); set(b, LINK + (k ^ 1) * 2 + (k < 2 ? o >> 1 : o & 1)); }
    runs.push({ d, a: where(v), b: where(w), over: across, n }); }
  const no = { bot: 0, crew: 0 }; for (const h of kept) { const r = rooms[h.room], t = rnd(); h.name = (h.kind === 'bot' ? 'B' : 'C') + ++no[h.kind]; h.state = r.damp > .6 || t < .08 ? 'jammed' : t < .22 ? 'open' : 'shut'; }
  return { cells, runs, ladders, hatches: kept };
}

// AIR DUCTS you can get into. A duct is as large as the number of rooms it serves asks for: from CRAWL rooms on it is a box under the
// ceiling with room for a person lying down. It leaves the air plant through the fan in its wall, meets the crawlways where they cross, has
// grilles to drop out of, and fire dampers where a bulkhead can cut it off. Smaller ones, and those with no way in, are drawn flat by lines.js.
export const CRAWL = 14, DUCT = [3.5, 4.25], DUCT_FLOOR = 3.25, MOUTH = 4, GRILLE = 8;   // bits of a cell: 0..3 it goes on to that side, MOUTH + k: it opens into this room through that wall, GRILLE: in its floor
export function ductBoxes(bits) { // the space inside, like crawlBoxes()
  const out = [], [p, q] = DUCT, put = (x0, x1, z0, z1) => out.push([[x0, DUCT_FLOOR, z0], [x1, ROOF, z1]]);
  if (bits & 3) put(bits & 1 ? 0 : p, bits & 2 ? 6 : q, p, q); if (bits & 12) put(p, q, bits & 4 ? 0 : p, bits & 8 ? 6 : q);
  if (bits >> MOUTH & 1) put(0, .25, p, q); if (bits >> MOUTH + 2 & 1) put(p, q, 0, .25); return out;
}
// A fan fills the duct. Its service button stops it and swings it aside on a hinge, or back again; that needs power and a working motor.
// Without either it stands still and blocks the way until somebody cranks it aside by hand.
export function ducts(P, rnd) {
  const { L, W, rooms, cell } = P, cells = {}, runs = [], grilles = [], dampers = [], fans = [], pos = a => ({ i: a % L, j: Math.floor(a / L) % W, d: Math.floor(a / L / W) });
  const room = a => rooms[cell[a]], plant = a => P.types[room(a).type].feeds === 'air', set = (a, b) => { cells[a] = (cells[a] || 0) | 1 << b; }, side = (a, b) => b - a === -1 ? 0 : b - a === 1 ? 1 : b < a ? 2 : 3;
  const near = P.lines.air.filter(e => (e.n || 1) >= CRAWL && Math.abs(e.a - e.b) <= L && [e.a, e.b].every(a => room(a).shaft === undefined && !['lift', 'stairs'].includes(room(a).type)) && !(plant(e.a) && plant(e.b)));
  for (const e of near) for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) set(a, plant(a) ? MOUTH + side(a, b) : side(a, b));
  // Only what can be got into: every connected stretch needs a mouth, or a crawlway that runs into it.
  const next = new Map(), link = (a, b) => (next.get(a) || next.set(a, []).get(a)).push(b), seen = new Set(), meets = a => { const b = P.crawl.cells[a]; return !!b && crawlBoxes(b, []).some(([p, q]) => ductBoxes(cells[a]).some(([r, s]) => [0, 1, 2].every(e => Math.min(q[e], s[e]) - Math.max(p[e], r[e]) > .4))); };
  for (const e of near) { link(e.a, e.b); link(e.b, e.a); }
  for (const s of next.keys()) { if (seen.has(s)) continue; const Q = [s]; seen.add(s); for (const a of Q) if (!plant(a)) for (const b of next.get(a)) if (!seen.has(b)) { seen.add(b); Q.push(b); } if (!Q.some(a => plant(a) || meets(a))) for (const a of Q) delete cells[a]; }
  const shut = new Set(P.doors.filter(q => q.t === 'bulkhead').map(q => P.at(q.x, q.z, q.d) * 2 + q.ax)), done = new Set();
  for (const e of near) { const lo = Math.min(e.a, e.b), hi = Math.max(e.a, e.b), ax = hi - lo === 1 ? 0 : 1; if (!cells[lo] || !cells[hi] || done.has(lo * 2 + ax)) continue; done.add(lo * 2 + ax); runs.push({ a: lo, b: hi });
    if (shut.has(lo * 2 + ax)) { const t = rnd(); dampers.push({ ...pos(lo), ax, a: lo, b: hi, name: 'D' + (dampers.length + 1), state: t < .45 ? 'open' : t < .8 ? 'shut' : 'stuck' }); }
    if (plant(e.a) || plant(e.b)) { const a = plant(e.a) ? e.a : e.b, b = a === e.a ? e.b : e.a; fans.push({ ...pos(a), k: side(a, b), a, b, room: cell[a], name: 'F' + (fans.length + 1), broken: rnd() < .25 }); } }
  // a grille every few cells, and always one at a dead end
  seen.clear(); for (const start of next.keys()) { if (seen.has(start) || !cells[start] || plant(start)) continue; const Q = [[start, 3]]; seen.add(start); for (const [a, g] of Q) { const ways = [0, 1, 2, 3].filter(k => cells[a] >> k & 1), G = room(a).type !== 'atrium' && (g >= 6 || ways.length === 1);
    if (G) { const { i, j, d } = pos(a); set(a, GRILLE); grilles.push({ i, j, x: i, z: j, d, room: cell[a], state: room(a).damp > .6 || rnd() < .15 ? 'fallen off' : rnd() < .2 ? 'screwed shut' : 'loose' }); }
    for (const b of next.get(a)) if (!plant(b) && cells[b] && !seen.has(b)) { seen.add(b); Q.push([b, G ? 1 : g + 1]); } } }
  grilles.forEach((g, k) => g.name = 'G' + (k + 1)); return { cells, runs, grilles, dampers, fans };
}

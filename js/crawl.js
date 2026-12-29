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
  const laddered = new Set(P.ladders.flatMap(l => [l.d, l.d + 1].map(d => at(l.x, l.z, d) * 4 + (l.side < 0 ? 2 : 3))));
  const blank = (x, z, d, k) => { const s = side(x, z, d, k); return !!s.next && s.thick && !s.t && !laddered.has(at(x, z, d) * 4 + k); };      // room for a shaft
  return { isWay, side, blank };
}
// The space itself, in metres within one corridor cell, as [low corner, high corner]: what world.js cuts out of the walls.
export const FLOOR = 3, ROOF = 3.75, HOLE = [2.5, 3.5, .25, 1.25], LANE = [[.25, 1.25], [4.75, 5.75]];    // HOLE: a hatch, along the wall and up
export function crawlBoxes(bits, hatches) {
  const out = [], put = (ax, a, b, u, v, y0, y1) => { const p = [0, y0, 0], q = [0, y1, 0]; p[ax] = a; q[ax] = b; p[2 - ax] = u; q[2 - ax] = v; out.push([p, q]); };   // ax: across the wall, 0 or 2
  for (let k = 0; k < 4; k++) { const ax = k < 2 ? 0 : 2, [a, b] = LANE[k & 1]; if (has(bits, RUN, k)) put(ax, a, b, .25, 5.75, FLOOR, ROOF); if (has(bits, SHAFT, k)) put(ax, a, b, HOLE[0], HOLE[1], .25, ROOF); for (const c of [0, 1]) if (has(bits, LINK, k * 2 + c)) put(ax, k & 1 ? 4.75 : 0, k & 1 ? 6 : 1.25, ...LANE[c], FLOOR, ROOF); }
  for (const { k, inner } of hatches) { const s = k & 1; put(k < 2 ? 0 : 2, ...(inner ? s ? [4.5, 4.75] : [1.25, 1.5] : s ? [5.75, 6] : [0, .25]), ...HOLE); } return out;
}
export function crawl(P, rnd) {
  const { L, W, rooms, own, get, districts, at } = P, pick = a => a[Math.floor(rnd() * a.length)], cells = {}, runs = [], ladders = [], none = { cells, runs, ladders, hatches: [] };
  const { isWay, side, blank } = P.walls4 = corridorWalls(P);
  const wall = (x, z, d, k) => { const s = side(x, z, d, k); return !!s.next && s.thick && s.t !== ARCH && s.t !== GALLERY; }, over = (x, z, d, k) => { const s = side(x, z, d, k); return s.next === 'corridor' && !s.thick; };
  // hatches: a small one for bots every few rooms, a larger one for crew now and then, and one in every bot bay that touches a corridor
  const hatches = [], used = new Set(), NOT = ['tram', 'lift', 'stairs', 'pods', 'airlock', 'reactor', 'fuel', 'atrium', 'station'], CREW = ['corridor', 'machinery', 'service', 'parts', 'filters', 'lockers', 'workshop', 'janitor', 'vent', 'heating'];
  const spots = r => { const out = []; if (r.type === 'corridor') { for (let k = 0; k < 4; k++) if (blank(r.x, r.z, r.d, k)) out.push([r.x, r.z, k, 1]); return out; } for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) for (let k = 0; k < 4; k++) { const [u, v] = NEXT[k], a = x + u, b = z + v; if (isWay(a, b, r.d) && blank(a, b, r.d, k ^ 1)) out.push([a, b, k ^ 1, 0]); } return out; };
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

// AIR DUCTS you can get into. A duct is as wide as the number of rooms it serves asks for, so it narrows away from the air plants:
// tall enough to walk in, then to crawl in, then a pipe. The large ones join the crawlways where they touch, open into rooms
// and corridors by grilles, and are blocked by fire dampers at the bulkheads and by the fan at each plant.
export const WALK = 90, CRAWL = 14;
// A fan fills the duct. Its service button stops it and swings it aside on a hinge, or back again; that needs power and a working motor.
// Without either it stands still and blocks the way until the power is back or somebody cranks it open by hand.
export const fanState = (P, fan) => fan.aside ? 'aside' : fan.broken || !P.rooms[fan.room].live ? 'still' : 'turning';
export const pressFan = (P, fan) => { if (fan.broken || !P.rooms[fan.room].live) return false; fan.aside = !fan.aside; return true; };
export const crankFan = fan => { fan.aside = !fan.aside; };
export function ducts(P, rnd) {
  const { L, W, rooms, cell } = P, runs = [], joins = [], grilles = [], dampers = [], fans = [], net = new Map(), pos = a => ({ x: a % L, z: Math.floor(a / L) % W, d: Math.floor(a / L / W) });
  for (const e of P.crawl.runs) for (const p of [e.a, e.b]) net.set(P.at(Math.floor(p[0]), Math.floor(p[1]), e.d), p);   // a duct joins the crawlway of a corridor it passes through
  for (const e of P.lines.air) { e.size = e.n >= WALK ? 'walk' : e.n >= CRAWL ? 'crawl' : 'pipe'; if (e.size !== 'pipe') runs.push(e); }
  const shut = new Set(P.doors.filter(q => q.t === 'bulkhead').map(q => P.at(q.x, q.z, q.d) * 2 + q.ax)), next = new Map(), link = (a, b) => (next.get(a) || next.set(a, []).get(a)).push(b); for (const e of runs) { link(e.a, e.b); link(e.b, e.a); }
  for (const e of runs) { const lo = Math.min(e.a, e.b), s = Math.abs(e.a - e.b), t = rnd(); if (s === 1 && shut.has(lo * 2) || s === L && shut.has(lo * 2 + 1)) dampers.push({ a: e.a, b: e.b, state: t < .45 ? 'open' : t < .8 ? 'shut' : 'stuck half open' }); const r = rooms[cell[e.b]]; if (P.types[r.type].feeds === 'air' && cell[e.a] !== cell[e.b]) fans.push({ a: e.a, b: e.b, room: r.id, broken: rnd() < .25, aside: false }); }
  // walk every duct from its plant: a join or a grille every few cells, always one where it gets too narrow to go on
  const seen = new Set(), corner = a => net.get(a);
  for (const start of next.keys()) { if (seen.has(start)) continue; const Q = [[start, 3, 9]]; seen.add(start); for (const [a, g, j] of Q) { const r = rooms[cell[a]], p = pos(a), c = corner(a), end = next.get(a).length === 1, G = r.shaft === undefined && r.type !== 'atrium' && (g >= 6 || end), J = !!c && j >= 9; if (G) grilles.push({ ...p, room: r.id, state: r.damp > .6 || rnd() < .15 ? 'fallen off' : rnd() < .2 ? 'screwed shut' : 'loose' }); if (J) joins.push({ ...p, to: c }); for (const b of next.get(a)) if (!seen.has(b)) { seen.add(b); Q.push([b, G ? 1 : g + 1, J ? 1 : j + 1]); } } }
  grilles.forEach((g, k) => g.name = 'G' + (k + 1)); return { runs, joins, grilles, dampers, fans };
}

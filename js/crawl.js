// BEHIND THE WALLS: crawlways inside the walls, for pipes, crew and the maintenance bots, with hatches into rooms and corridors.
// They run along the lines between cells, not through rooms: in a wall where there is one, under the floor below doorways and
// across open rooms, and between decks on ladders beside the lifts and stairs. Every run is a way from a hatch to a bot bay.
export function crawl(P, rnd) {
  const { L, W, D, rooms, own, get, shafts, districts } = P, V = L + 1, H = W + 1, id = (x, z, d) => x + V * (z + H * d), pick = a => a[Math.floor(rnd() * a.length)], open = new Set(P.doors.map(q => (q.ax ? id(q.x, q.z + 1, q.d) : id(q.x + 1, q.z, q.d)) * 2 + q.ax));
  const side = (x, z, d, ax) => ax ? [[x, z - 1, d], [x, z, d]] : [[x - 1, z, d], [x, z, d]];   // the two cells an edge lies between; ax 1 runs along the ship
  const wall = (x, z, d, ax) => { const [p, q] = side(x, z, d, ax), a = own(...p), b = own(...q); return a >= 0 && b >= 0 && a !== b && !open.has(id(x, z, d) * 2 + ax); };
  const cost = (x, z, d, ax) => { const [p, q] = side(x, z, d, ax), a = own(...p), b = own(...q); if (a < 0 || b < 0) return 0; return a !== b ? open.has(id(x, z, d) * 2 + ax) ? 6 : 2 : get(...p) < 0 ? 0 : 12; };
  // hatches: a small one for bots every few rooms, a larger one for crew now and then, and one in every bot bay
  const hatches = [], used = new Set(), NOT = ['tram', 'lift', 'stairs', 'pods', 'airlock', 'reactor', 'fuel', 'atrium'], CREW = ['corridor', 'machinery', 'service', 'parts', 'filters', 'lockers', 'workshop', 'janitor', 'vent', 'heating'];
  const hatch = (r, kind) => { const e = []; for (let x = r.x; x < r.x + r.w; x++) for (const z of [r.z, r.z + r.h]) e.push([x, z, 1]); for (let z = r.z; z < r.z + r.h; z++) for (const x of [r.x, r.x + r.w]) e.push([x, z, 0]); const ok = e.filter(([x, z, ax]) => wall(x, z, r.d, ax) && !used.has(id(x, z, r.d) * 2 + ax)); if (!ok.length) return null; const [x, z, ax] = pick(ok); used.add(id(x, z, r.d) * 2 + ax); const h = { x, z, d: r.d, ax, room: r.id, kind }; hatches.push(h); return h; };
  const bays = rooms.filter(r => r.type === 'bots'), home = bays.map(r => hatch(r, 'bot')).filter(Boolean); if (!home.length) return { runs: [], ladders: [], hatches: [] };
  for (const q of districts) { const pool = rooms.filter(r => r.d === q.d && r.x >= q.x0 && r.x <= q.x1 && !NOT.includes(r.type) && r.type !== 'bots'), crew = pool.filter(r => CREW.includes(r.type)); for (const [list, kind, n] of [[crew.length ? crew : pool, 'crew', Math.max(2, Math.round(q.cells / 50))], [pool, 'bot', Math.max(2, Math.round(q.cells / 12))]]) for (let k = 0, m = 0; m < n && k < n * 4 && list.length; k++) if (hatch(pick(list), kind)) m++; }
  // shortest ways from the bays, then keep only what a hatch needs
  const N = V * H * D, dist = new Float64Array(N).fill(1e9), up = new Int32Array(N).fill(-1), Q = [[]], shaft = new Set(shafts.flatMap(s => Array.from({ length: s.to - s.from }, (_, k) => id(s.x, s.z, s.from + k)))), ends = h => [id(h.x, h.z, h.d), h.ax ? id(h.x + 1, h.z, h.d) : id(h.x, h.z + 1, h.d)];
  for (const h of home) for (const v of ends(h)) { dist[v] = 0; Q[0].push(v); }
  for (let c = 0; c < Q.length; c++) for (const v of Q[c] || []) { if (dist[v] !== c) continue; const x = v % V, z = Math.floor(v / V) % H, d = Math.floor(v / V / H), go = (b, w) => { if (w && c + w < dist[b]) { dist[b] = c + w; up[b] = v; (Q[c + w] ||= []).push(b); } }; if (x < L) go(v + 1, cost(x, z, d, 1)); if (x) go(v - 1, cost(x - 1, z, d, 1)); if (z < W) go(v + V, cost(x, z, d, 0)); if (z) go(v - V, cost(x, z - 1, d, 0)); if (shaft.has(v)) go(v + V * H, 3); if (shaft.has(v - V * H)) go(v - V * H, 3); }
  const load = new Map(), add = k => load.set(k, (load.get(k) || 0) + 1), kept = hatches.filter(h => { const e = ends(h), v = dist[e[0]] <= dist[e[1]] ? e[0] : e[1]; if (dist[v] > 1e8) return false; add(id(h.x, h.z, h.d) * 4 + h.ax); for (let a = v; up[a] >= 0; a = up[a]) { const lo = Math.min(a, up[a]), s = Math.abs(a - up[a]); add(lo * 4 + (s === 1 ? 1 : s === V ? 0 : 2)); } return true; });
  const runs = [], ladders = []; for (const [k, n] of load) { const v = k >> 2, t = k & 3, x = v % V, z = Math.floor(v / V) % H, d = Math.floor(v / V / H); if (t === 2) ladders.push({ x, z, d, n }); else runs.push({ x, z, d, ax: t, n, floor: !wall(x, z, d, t) }); }
  const no = { bot: 0, crew: 0 }; for (const h of kept) { const r = rooms[h.room], t = rnd(); h.name = (h.kind === 'bot' ? 'B' : 'C') + ++no[h.kind]; h.state = r.damp > .6 || t < .08 ? 'jammed' : t < .22 ? 'open' : 'shut'; }
  return { runs, ladders, hatches: kept };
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
  const { L, W, rooms, cell } = P, V = L + 1, H = W + 1, runs = [], joins = [], grilles = [], dampers = [], fans = [], net = new Set(), pos = a => ({ x: a % L, z: Math.floor(a / L) % W, d: Math.floor(a / L / W) }), id = (x, z, d) => x + V * (z + H * d);
  for (const e of P.crawl.runs) { net.add(id(e.x, e.z, e.d)); net.add(e.ax ? id(e.x + 1, e.z, e.d) : id(e.x, e.z + 1, e.d)); }
  for (const e of P.lines.air) { e.size = e.n >= WALK ? 'walk' : e.n >= CRAWL ? 'crawl' : 'pipe'; if (e.size !== 'pipe') runs.push(e); }
  const shut = new Set(P.doors.filter(q => q.t === 'bulkhead').map(q => P.at(q.x, q.z, q.d) * 2 + q.ax)), next = new Map(), link = (a, b) => (next.get(a) || next.set(a, []).get(a)).push(b); for (const e of runs) { link(e.a, e.b); link(e.b, e.a); }
  for (const e of runs) { const lo = Math.min(e.a, e.b), s = Math.abs(e.a - e.b), t = rnd(); if (s === 1 && shut.has(lo * 2) || s === L && shut.has(lo * 2 + 1)) dampers.push({ a: e.a, b: e.b, state: t < .45 ? 'open' : t < .8 ? 'shut' : 'stuck half open' }); const r = rooms[cell[e.b]]; if (P.types[r.type].feeds === 'air' && cell[e.a] !== cell[e.b]) fans.push({ a: e.a, b: e.b, room: r.id, broken: rnd() < .25, aside: false }); }
  // walk every duct from its plant: a join or a grille every few cells, always one where it gets too narrow to go on
  const seen = new Set(), corner = a => { const { x, z, d } = pos(a); return [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]].find(([u, v]) => net.has(id(u, v, d))); };
  for (const start of next.keys()) { if (seen.has(start)) continue; const Q = [[start, 3, 9]]; seen.add(start); for (const [a, g, j] of Q) { const r = rooms[cell[a]], p = pos(a), c = corner(a), end = next.get(a).length === 1, G = r.shaft === undefined && r.type !== 'atrium' && (g >= 6 || end), J = !!c && j >= 9; if (G) grilles.push({ ...p, room: r.id, state: r.damp > .6 || rnd() < .15 ? 'fallen off' : rnd() < .2 ? 'screwed shut' : 'loose' }); if (J) joins.push({ ...p, to: c }); for (const b of next.get(a)) if (!seen.has(b)) { seen.add(b); Q.push([b, G ? 1 : g + 1, J ? 1 : j + 1]); } } }
  grilles.forEach((g, k) => g.name = 'G' + (k + 1)); return { runs, joins, grilles, dampers, fans };
}

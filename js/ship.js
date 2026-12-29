// THE SHIP'S PLAN: which room is where, how they connect, what the pipes are for and how wet it has become.
// Pure maths, no drawing: the same numbers always give the same ship. A cell is one 6 x 6 m square of one deck.
// x runs from the stern (0) to the bow, z across, d from the lowest deck up.
// Order: hull -> corridors and shafts -> districts -> rooms -> doors -> lines -> damp -> condition.
export const DEFAULTS = { seed: 7, length: 66, width: 12, decks: 5 };
export const LIMITS = { length: [36, 120], width: [8, 18], decks: [2, 9] };

// at: where a zone likes to be (0 = stern .. 1 = bow, 0 = lowest .. 1 = top deck). share: part of all districts.
export const ZONES = {
  command: { at: [1, .85], share: .08 }, living: { at: [.62, .85], share: .26 }, medical: { at: [.5, .5], share: .1 },
  life: { at: [.32, .5], share: .14 }, engineering: { at: [0, .35], share: .2 }, cargo: { at: [.55, 0], share: .22 }, transit: { at: [0, 0], share: 0 },
};
// size: [along, deep], either way round. n: wanted per district. once: one on the whole ship. fill: used for what is left over.
// likes: window, inner (away from the hull), or the name of a room to be next to. damp: how wet it is by its own doing. light: grows things.
// wood: rots. uses: the lines it needs besides air and power. feeds: the line it is the source of.
export const ROOMS = {
  bridge: { zone: 'command', size: [3, 2], once: 1, likes: 'bow' }, comms: { zone: 'command', size: [2, 1], n: 1 }, server: { zone: 'command', name: 'server room', size: [2, 2], n: 1, likes: 'inner', uses: ['coolant'] }, security: { zone: 'command', size: [2, 1], n: 1 }, office: { zone: 'command', size: [1, 1], fill: 1, wood: 1 }, briefing: { zone: 'command', name: 'briefing room', size: [2, 1], fill: 1, wood: 1 },
  mess: { zone: 'living', size: [3, 2], n: 1, likes: 'window', wood: 1 }, kitchen: { zone: 'living', size: [2, 1], n: 1, likes: 'mess', damp: .4, uses: ['water'], fire: 1 }, lounge: { zone: 'living', size: [2, 2], n: 1, likes: 'window', wood: 1 }, gym: { zone: 'living', size: [2, 2], n: .5 }, washroom: { zone: 'living', size: [1, 1], n: 2, damp: .5, uses: ['water'] }, laundry: { zone: 'living', size: [1, 1], n: .6, likes: 'washroom', damp: .45, uses: ['water'] }, cabins: { zone: 'living', size: [2, 1], fill: 3, wood: 1 }, cabin: { zone: 'living', size: [1, 1], fill: 1, wood: 1 },
  sickbay: { zone: 'medical', size: [2, 2], n: 1, uses: ['water'] }, lab: { zone: 'medical', size: [2, 1], n: 2, uses: ['water'], fire: 1 }, specimens: { zone: 'medical', name: 'specimen tanks', size: [2, 2], n: 1, damp: .5, uses: ['water'] }, quarantine: { zone: 'medical', size: [1, 1], n: 2, likes: 'sickbay' }, ward: { zone: 'medical', size: [2, 1], fill: 2 }, pharmacy: { zone: 'medical', size: [1, 1], fill: 1 },
  garden: { zone: 'life', size: [3, 3], n: 1, likes: 'window', damp: .72, light: 1, uses: ['water'] }, treatment: { zone: 'life', name: 'water treatment', size: [2, 2], n: .5, damp: .7, feeds: 'water' }, airplant: { zone: 'life', name: 'air plant', size: [2, 2], n: 1, feeds: 'air' }, algae: { zone: 'life', name: 'algae tanks', size: [2, 1], n: 1, likes: 'garden', damp: .62, light: 1, uses: ['water'] }, seeds: { zone: 'life', name: 'seed store', size: [1, 1], fill: 1, wood: 1 }, filters: { zone: 'life', name: 'filter room', size: [2, 1], fill: 1, damp: .3 },
  reactor: { zone: 'engineering', size: [3, 3], once: 1, likes: 'inner', feeds: 'power', uses: ['coolant'] }, coolant: { zone: 'engineering', name: 'coolant plant', size: [2, 2], n: .6, likes: 'reactor', damp: .3, feeds: 'coolant' }, pumps: { zone: 'engineering', name: 'pump room', size: [2, 1], n: 1, damp: .5, uses: ['water'] }, workshop: { zone: 'engineering', size: [2, 2], n: 1, fire: 1 }, switchgear: { zone: 'engineering', size: [2, 1], n: 1, likes: 'inner', fire: 1, uses: ['coolant'] }, parts: { zone: 'engineering', name: 'parts store', size: [1, 1], fill: 1 }, machinery: { zone: 'engineering', size: [2, 1], fill: 2 },
  loading: { zone: 'cargo', name: 'loading bay', size: [3, 3], n: 1, likes: 'window' }, vehicles: { zone: 'cargo', name: 'vehicle bay', size: [3, 2], n: .6, fire: 1 }, cold: { zone: 'cargo', name: 'cold store', size: [2, 1], n: 1, likes: 'inner', damp: .35, uses: ['coolant'] }, storage: { zone: 'cargo', size: [2, 2], fill: 2, wood: 1 }, lockers: { zone: 'cargo', size: [1, 1], fill: 1 }, crates: { zone: 'cargo', name: 'crate store', size: [2, 1], fill: 2, wood: 1 },
  airlock: { zone: 'transit', size: [1, 1] }, pods: { zone: 'transit', name: 'escape pods', size: [2, 1] }, lift: { zone: 'transit', size: [1, 1] }, stairs: { zone: 'transit', size: [1, 1] }, atrium: { zone: 'transit', size: [1, 1], light: .7 }, corridor: { zone: 'transit', size: [1, 1] },
};
for (const [k, r] of Object.entries(ROOMS)) { r.id = k; r.name ??= k; }
export const SYSTEMS = { air: 'air plant', water: 'water treatment', power: 'reactor', coolant: 'coolant plant' };
export const OUT = -1, VOID = -2, ARCH = 'arch', DOOR = 'door', BULKHEAD = 'bulkhead';

const step = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export function random(seed) { let a = Math.imul(seed | 0, 0x9E3779B1) ^ 0x5bf03635; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function planShip(options = {}) {
  const o = { ...DEFAULTS, ...options }; for (const k in LIMITS) o[k] = Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], Math.round(o[k]))); o.width += o.width & 1;
  const L = o.length, W = o.width, D = o.decks, N = L * W * D, rnd = random(o.seed), at = (x, z, d) => x + L * (z + W * d), pick = a => a[Math.floor(rnd() * a.length)], dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const cell = new Int16Array(N).fill(OUT), rooms = [], doors = [], inside = (x, z, d) => x >= 0 && z >= 0 && d >= 0 && x < L && z < W && d < D, get = (x, z, d) => inside(x, z, d) ? cell[at(x, z, d)] : OUT, FREE = -3;

  // ---- hull: blunt stern, pointed bow, widest and longest amidships
  const mid = (D - 1) * .55; for (let d = 0; d < D; d++) { const off = Math.abs(d - mid) / Math.max(1, D - 1), a = Math.round(off * L * .1), b = L - 1 - Math.round(off * L * .16); for (let x = a; x <= b; x++) { const t = (x - a) / (b - a), w = Math.min(t < .06 ? .8 : 1, 1 - .72 * Math.max(0, (t - .72) / .28) ** 2) * (1 - .22 * off), h = Math.max(2, Math.round(W / 2 * w)); for (let z = W / 2 - h; z < W / 2 + h; z++) cell[at(x, z, d)] = FREE; } }

  const add = (type, d, x, z, w, h, extra) => { const r = { id: rooms.length, type, zone: ROOMS[type].zone, d, x, z, w, h, ...extra }; rooms.push(r); for (let a = x; a < x + w; a++) for (let b = z; b < z + h; b++) cell[at(a, b, d)] = r.id; return r; };
  const isWay = id => id >= 0 && rooms[id].type === 'corridor';
  // ---- corridors: two along the ship, one across at every district border, and a great hall between them
  const inner = W >= 16 ? 2 : 1, s0 = W / 2 - 2 - inner, s1 = W - 1 - s0, count = Math.max(3, Math.round(L / 11)), cross = Array.from({ length: count - 1 }, (_, k) => Math.round((k + 1) * L / count)), hallD = D > 2 ? [1, D - 2] : [0, D - 1], hall = [cross[Math.floor(count * .25)], cross[Math.min(count - 2, Math.ceil(count * .62))]];
  for (let d = 0; d < D; d++) {
    const ok = (x, z) => get(x, z, d) === FREE, ends = z => { let a = 0, b = L - 1; while (a < L && !(ok(a, z) && ok(a, z < W / 2 ? z - 1 : z + 1))) a++; while (b > a && !(ok(b, z) && ok(b, z < W / 2 ? z - 1 : z + 1))) b--; return [a + 1, b]; };
    const [a, b] = ends(s0); for (let x = a; x <= b; x++) for (const z of [s0, s1]) if (ok(x, z)) add('corridor', d, x, z, 1, 1); for (const x of cross) if (x >= a && x <= b) for (let z = s0 + 1; z < s1; z++) if (ok(x, z)) add('corridor', d, x, z, 1, 1);
    if (d >= hallD[0] && d <= hallD[1]) for (let k = 0; k < cross.length; k++) if (cross[k] >= hall[0] && cross[k] < hall[1]) { const x0 = cross[k] + 1, w = cross[k + 1] - x0; if (d === hallD[0]) add('atrium', d, x0, W / 2 - 1, w, 2); else for (let x = x0; x < x0 + w; x++) for (const z of [W / 2 - 1, W / 2]) cell[at(x, z, d)] = VOID; }
  }
  // ---- shafts: lifts on one side, stairs on the other, straight through every deck they reach
  const shafts = []; cross.forEach((x, k) => { for (const [type, z] of [['lift', s0 - 1], ['stairs', s1 + 1]]) { if (type === 'stairs' && k % 2 && cross.length > 3) continue; const ds = []; for (let d = 0; d < D; d++) if (get(x, z, d) === FREE && isWay(get(x, z < W / 2 ? z + 1 : z - 1, d))) ds.push(d); if (ds.length > 1) { ds.forEach(d => add(type, d, x, z, 1, 1, { shaft: shafts.length })); shafts.push({ type, x, z, from: ds[0], to: ds.at(-1) }); } } });

  // ---- districts: every stretch between two crossings, on every deck, gets a zone near where that zone belongs
  const edges = [-1, ...cross, L - 1], districts = []; for (let d = 0; d < D; d++) for (let k = 0; k < count; k++) { let n = 0; for (let x = edges[k] + 1; x <= edges[k + 1]; x++) for (let z = 0; z < W; z++) if (get(x, z, d) === FREE) n++; if (n) districts.push({ d, k, x0: edges[k] + 1, x1: edges[k + 1], cells: n, zone: null }); }
  const names = Object.keys(ZONES).filter(z => ZONES[z].share), quota = {}, total = districts.length; names.forEach(z => quota[z] = Math.max(1, Math.round(ZONES[z].share * total)));
  const pairs = districts.flatMap(q => names.map(z => { const [a, b] = ZONES[z].at; return { q, z, s: Math.hypot(((q.x0 + q.x1) / 2 / L - a) * 1.25, q.d / Math.max(1, D - 1) - b) + rnd() * .14 }; })).sort((a, b) => a.s - b.s);
  for (const z of names) { const p = pairs.find(p => p.z === z && !p.q.zone && p.q.cells >= Math.min(24, W * 2)) || pairs.find(p => p.z === z && !p.q.zone); if (p) { p.q.zone = z; quota[z]--; } } for (const p of pairs) if (!p.q.zone && quota[p.z] > 0 && p.s < .62) { p.q.zone = p.z; quota[p.z]--; } for (const p of pairs) p.q.zone ||= p.z;

  // ---- rooms: big ones first, each on the best free spot; then small ones until nothing is left
  const free = (x, z, w, h, q) => { if (x < q.x0 || x + w - 1 > q.x1) return false; for (let a = x; a < x + w; a++) for (let b = z; b < z + h; b++) if (get(a, b, q.d) !== FREE) return false; return true; };
  const around = (x, z, w, h, d, f) => { for (let a = x; a < x + w; a++) { f(a, z - 1, a, z); f(a, z + h, a, z + h - 1); } for (let b = z; b < z + h; b++) { f(x - 1, b, x, b); f(x + w, b, x + w - 1, b); } };
  const place = (t, q, must) => { let best = null; for (const [w, h] of t.size[0] === t.size[1] ? [t.size] : [t.size, [t.size[1], t.size[0]]]) for (let x = q.x0; x <= q.x1; x++) for (let z = 0; z < W; z++) { if (!free(x, z, w, h, q)) continue; let way = 0, win = 0, mate = 0, tight = 0; around(x, z, w, h, q.d, (a, b) => { const c = get(a, b, q.d); if (isWay(c)) way++; else if (c === OUT || c === VOID) win++; else if (c >= 0) { tight++; if (rooms[c].type === t.likes) mate++; } });
    const s = (way ? 4 : 0) + (t.likes === 'window' ? Math.min(win, 3) * 1.2 : t.likes === 'inner' ? -win * 1.5 : 0) + (mate ? 5 : 0) + tight * .12 + (t.likes === 'bow' ? x * 3 - Math.abs(z + h / 2 - W / 2) : 0) + rnd() * .8; if ((way || !must) && (!best || s > best.s)) best = { s, x, z, w, h }; } return best && add(t.id, q.d, best.x, best.z, best.w, best.h, { district: q }); };
  // What the ship cannot do without goes first: one bridge, one reactor, and a source for every line
  const vital = Object.values(ROOMS).filter(t => t.once || t.feeds).sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
  for (const t of vital) { const order = [...districts].sort((a, b) => (b.zone === t.zone) - (a.zone === t.zone) || (t.likes === 'bow' ? b.x1 - a.x1 || b.d - a.d : b.cells - a.cells)); for (const q of order) if (place(t, q, true)) break; }
  for (const q of districts) {
    const own = Object.values(ROOMS).filter(t => t.zone === q.zone), scale = Math.max(1, q.cells / 45), list = [];
    for (const t of own) { const n = (t.n || 0) * (t.feeds ? 1 : scale) - rooms.filter(r => r.type === t.id && r.district === q).length; for (let k = 0; k < Math.floor(n) + (rnd() < n % 1); k++) list.push(t); }
    list.sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]); for (const t of list) place(t, q, true);
    if (q.d <= mid + 1 && rnd() < .8) place(ROOMS.pods, q);
    const fill = own.filter(t => t.fill), bag = fill.flatMap(t => Array(t.fill).fill(t)); for (let k = 0; k < 400; k++) { const t = pick(bag); if (!place(t, q, k < 60)) { if (k < 60) continue; if (!place(fill.find(t => t.size[0] * t.size[1] === 1), q)) break; } }
  }
  // An airlock takes over a small room at the hull, a few on every deck
  for (let d = 0; d < D; d++) { const c = rooms.filter(r => r.d === d && r.w * r.h === 1 && ROOMS[r.type].fill && (get(r.x, r.z - 1, d) === OUT || get(r.x, r.z + 1, d) === OUT)); for (let k = 0; k < 2 && c.length; k++) { const r = c.splice(Math.floor(rnd() * c.length), 1)[0]; r.type = 'airlock'; r.zone = 'transit'; } }

  // ---- doors: corridors run on, every room gets a way out, kitchens open to the mess, and some neighbours are joined so there are loops
  const linked = new Map(), join = (a, b, d, x, z, u, v, t) => { doors.push({ d, x: Math.min(x, u), z: Math.min(z, v), ax: x === u ? 1 : 0, t }); const k = Math.min(a, b) * 32768 + Math.max(a, b); linked.set(k, t); }, has = (a, b) => linked.has(Math.min(a, b) * 32768 + Math.max(a, b));
  const sides = r => { const m = new Map(); around(r.x, r.z, r.w, r.h, r.d, (a, b, u, v) => { const c = get(a, b, r.d); if (c >= 0) (m.get(c) || m.set(c, []).get(c)).push([a, b, u, v]); }); return m; };
  for (const r of rooms) { const S = r.sides = sides(r); if (r.type === 'corridor') { for (const [c, w] of S) if (c > r.id && isWay(c)) { const x = Math.max(r.x, rooms[c].x), along = r.x !== rooms[c].x; join(r.id, c, r.d, ...w[0], along && cross.includes(x - 1) && r.z === rooms[c].z ? BULKHEAD : ARCH); } continue; }
    if (r.type === 'atrium') { for (const [c, w] of S) if (isWay(c)) join(r.id, c, r.d, ...w[0], ARCH); continue; }
    const ways = [...S].filter(([c]) => isWay(c)), n = r.type === 'lift' || r.type === 'stairs' ? 1 : r.w * r.h >= 6 ? 2 : 1; if (r.type === 'lift' || r.type === 'stairs') { const w = ways.find(([c]) => rooms[c].x === r.x) || ways[0]; join(r.id, w[0], r.d, ...w[1][0], DOOR); continue; }
    for (let k = 0; k < n && ways.length; k++) { const [c, w] = ways.splice(k ? ways.length - 1 : Math.floor(rnd() * ways.length), 1)[0]; join(r.id, c, r.d, ...w[0], r.w * r.h >= 6 ? ARCH : DOOR); }
    for (const [c, w] of S) { const q = rooms[c]; if (isWay(c) || q.type === 'lift' || q.type === 'stairs' || has(r.id, c)) continue; const mates = ROOMS[r.type].likes === q.type || ROOMS[q.type].likes === r.type; if (mates || q.type === 'atrium' && rnd() < .3 || c > r.id && r.zone === q.zone && r.w * r.h + q.w * q.h > 3 && rnd() < .16) join(r.id, c, r.d, ...pick(w), mates ? ARCH : DOOR); } }
  const next = new Map(rooms.map(r => [r.id, []])), wire = () => { next.forEach(a => a.length = 0); for (const k of linked.keys()) { const a = Math.floor(k / 32768), b = k % 32768; next.get(a).push(b); next.get(b).push(a); } for (const s of shafts) for (let d = s.from; d < s.to; d++) { const a = get(s.x, s.z, d), b = get(s.x, s.z, d + 1); next.get(a).push(b); next.get(b).push(a); } };
  const reach = () => { wire(); const first = rooms.find(r => r.type === 'lift')?.id ?? 0, seen = new Set([first]), Q = [first]; for (const a of Q) for (const b of next.get(a)) if (!seen.has(b)) { seen.add(b); Q.push(b); } return seen; };
  let seen = reach(); for (let k = 0; k < 60 && seen.size < rooms.length; k++) { let done = false; const now = new Set(seen); for (const r of rooms) if (!now.has(r.id)) { const c = [...r.sides].filter(([c]) => now.has(c) && rooms[c].type !== 'lift' && rooms[c].type !== 'stairs' ); if (c.length) { const [b, w] = pick(c); join(r.id, b, r.d, ...pick(w), DOOR); now.add(r.id); done = true; } } seen = reach(); if (!done) break; }

  // ---- lines: from their source to every room that needs them, along corridors, up and down only at shafts.
  // Every stretch therefore belongs to a way from a source to a user: nothing stops in the middle of nowhere.
  const lines = {}, ends = []; for (const sys of Object.keys(SYSTEMS)) {
    const from = rooms.filter(r => ROOMS[r.type].feeds === sys), dist = new Float64Array(N).fill(1e9), up = new Int32Array(N).fill(-1), Q = []; for (const r of from) { const a = at(r.x + (r.w >> 1), r.z + (r.h >> 1), r.d); dist[a] = 0; (Q[0] ||= []).push(a); }
    for (let c = 0; c < Q.length; c++) for (const a of Q[c] || []) { if (dist[a] !== c) continue; const x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), here = cell[a], go = (b, w) => { if (c + w < dist[b]) { dist[b] = c + w; up[b] = a; (Q[c + w] ||= []).push(b); } }; for (const [u, v] of dirs) { const t = get(x + u, z + v, d); if (t < 0) continue; const T = rooms[t].type; go(at(x + u, z + v, d), T === 'corridor' ? 2 : T === 'lift' || T === 'stairs' ? 3 : T === 'atrium' ? 40 : t === here ? 5 : 14); } if (here >= 0 && rooms[here].shaft !== undefined) for (const e of [-1, 1]) { const t = get(x, z, d + e); if (t >= 0 && rooms[t].shaft === rooms[here].shaft) go(at(x, z, d + e), 3); } }
    const load = new Map(); for (const r of rooms) { const T = ROOMS[r.type]; if (r.type === 'corridor' || T.feeds === sys || r.shaft !== undefined || !(sys === 'air' || sys === 'power' && r.type !== 'atrium' || T.uses?.includes(sys))) continue; let b = -1; for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) { const a = at(x, z, r.d); if (b < 0 || dist[a] < dist[b]) b = a; } if (dist[b] > 1e8) continue; ends.push({ sys, room: r.id, a: b }); while (up[b] >= 0) { load.set(b, (load.get(b) || 0) + 1); b = up[b]; } }
    lines[sys] = [...load].map(([a, n]) => ({ a, b: up[a], n })); }

  // ---- damp: from wet rooms and from burst water pipes. It passes doors easily, walls badly, and seeps down through the decks.
  const damp = new Float32Array(N), leaks = [], big = lines.water.filter(e => Math.abs(e.a - e.b) < L * W); for (let k = 0; k < Math.round(N / 200) && big.length; k++) { const e = pick(big), w = .8 + .25 * rnd(); leaks.push({ a: e.a, w }); damp[e.a] = Math.max(damp[e.a], w); }
  rooms.forEach(r => { const w = ROOMS[r.type].damp; if (w) { const v = w * (.55 + .7 * rnd()); for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) damp[at(x, z, r.d)] = Math.max(damp[at(x, z, r.d)], v); } });
  const open = new Map(doors.map(q => [at(q.x, q.z, q.d) * 2 + q.ax, q.t])), pass = (a, b, ax) => cell[a] === cell[b] ? .95 : { arch: .8, door: .6, bulkhead: .4 }[open.get(Math.min(a, b) * 2 + ax)] || .28;
  for (let turn = 0, moved = true; moved && turn < 60; turn++) { moved = false; for (let a = 0; a < N; a++) { if (cell[a] < 0) { if (cell[a] !== VOID) continue; } const x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), v = damp[a]; if (v < .05) continue; const give = (b, k) => { if (cell[b] !== OUT && v * k > damp[b] + .002) { damp[b] = v * k; moved = true; } }; if (x + 1 < L) give(a + 1, pass(a, a + 1, 0)); if (x) give(a - 1, pass(a, a - 1, 0)); if (z + 1 < W) give(a + L, pass(a, a + L, 1)); if (z) give(a - L, pass(a, a - L, 1)); if (d) give(a - L * W, cell[a] === VOID ? .9 : .6); if (d + 1 < D) give(a + L * W, .15); } }

  // ---- condition: follows from damp, daylight, what the room is made of, and a few old fires
  const burnt = new Set(), hot = rooms.filter(r => ROOMS[r.type].fire); for (let k = 0; k < Math.max(1, Math.round(hot.length * .22)) && hot.length; k++) { const r = pick(hot); burnt.add(r.id); for (const c of next.get(r.id)) if (rooms[c].type !== 'corridor' && rnd() < .5) burnt.add(c); }
  const way = {}; for (const r of rooms) { const T = ROOMS[r.type]; let s = 0, win = 0; for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) s += damp[at(x, z, r.d)]; around(r.x, r.z, r.w, r.h, r.d, (a, b) => { const c = get(a, b, r.d); if ((c === OUT || c === VOID) && r.shaft === undefined) win++; }); const w = r.damp = s / (r.w * r.h), light = r.light = Math.max(T.light || 0, win ? .75 : .12); r.windows = win; r.layout = Math.floor(rnd() * 4);
    r.growth = step(.3, .75, w) * light; r.mould = step(.35, .8, w) * (1 - light); r.rust = step(.15, .6, w); r.rot = T.wood ? step(.3, .7, w) : 0;
    r.state = burnt.has(r.id) && w < .75 ? 'burnt' : w > .78 ? 'flooded' : r.growth > .35 ? 'overgrown' : r.rot > .4 ? 'rotten' : r.mould > .4 ? 'mouldy' : w > .3 ? 'rusted' : w > .12 ? 'worn' : 'dusty'; way[r.state] = (way[r.state] || 0) + 1; }
  return { ...o, L, W, D, cell, rooms, doors, shafts, districts, lines, ends, leaks, damp, states: way, reached: seen.size, at, get, cross };
}

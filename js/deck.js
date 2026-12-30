// THE SHIP AS THE GAME SEES IT. ship.js plans; this turns the plan into plain data, and answers what the world generator, the
// streaming, the robots and the far view ask about one deck. The page and the worker each hold a copy of the same data.
import { planShip, OUT, VOID, ARCH, HATCH, GALLERY, BULKHEAD, INSET, WALK, thickSide, deckLetter } from './ship.js';
import { SHAFT as WELL } from './ship.js';
export { INSET };

export const SOLID = 0, DOOR = 1, OPENING = 2, WIN = 3, GAP = 4;     // what is between two cells. GAP: nothing, both are the same room
const RS = 6, KEEP = ['id', 'type', 'zone', 'section', 'kind', 'code', 'state', 'd', 'x', 'z', 'w', 'h', 'tall', 'lamps', 'live', 'growth', 'mould', 'rust', 'rot', 'layout', 'shaft', 'fuse', 'battery', 'lane', 'camp', 'vigil', 'names'];
// Which rooms have windows where they touch the hull: a share of their outer cells.
const VIEW = { living: .9, command: .9, medical: .7, life: .75, engineering: .3, cargo: .35, transit: .5 }, BLIND = new Set(['freezer', 'pantry', 'fuel', 'tank', 'reactor', 'server', 'cold', 'shelter', 'brig', 'armoury', 'morgue', 'switchgear', 'linen', 'changing', 'washroom', 'wc', 'bath', 'lift', 'stairs', 'airlock', 'pods', 'service', 'waste', 'vent', 'cryo', 'cinema', 'bots', 'surgery']), WIDE = new Set(['bridge', 'observation', 'lounge', 'garden', 'mess', 'captain', 'senior', 'school', 'atrium']);

// Everything the game needs of a plan, without functions, so it can be sent between threads.
export function pack(P) {
  // Lines: for each system, how many rooms are served through the cell's sides towards larger x, larger z and the deck above.
  const lines = {}, LW = P.L * P.W; for (const sys in P.lines) { const n = lines[sys] = new Uint16Array(P.L * P.W * P.D * 3); for (const e of P.lines[sys]) { const lo = Math.min(e.a, e.b), s = Math.abs(e.a - e.b), k = s === 1 ? 0 : s === P.L ? 1 : s === LW ? 2 : -1; if (k >= 0) n[lo * 3 + k] += e.n || 1; } }
  const N = P.L * P.W * P.D, room = new Int16Array(N); for (let d = 0, a = 0; d < P.D; d++) for (let z = 0; z < P.W; z++) for (let x = 0; x < P.L; x++, a++) room[a] = Math.max(-1, P.own(x, z, d));
  return { power: P.power, fittings: P.fittings, traces: P.traces, cards: P.cards, trails: P.trails.bits, lines, leaks: P.leaks.map(q => q.a), ducts: { cells: P.ducts.cells, grilles: P.ducts.grilles.map(({ i, j, d, name, state }) => ({ i, j, d, name, state })), dampers: P.ducts.dampers.map(({ i, j, d, ax, name, state }) => ({ i, j, d, ax, name, state })), fans: P.ducts.fans.map(({ i, j, d, k, name, broken, room }) => ({ i, j, d, k, name, broken, room })) }, options: P.options, L: P.L, W: P.W, D: P.D, seed: P.seed, room, damp: P.damp, rooms: P.rooms.map(r => { const q = { name: P.types[r.type].name, wood: P.types[r.type].wood, comfort: P.types[r.type].comfort }; for (const k of KEEP) q[k] = r[k]; return q; }), upper: Uint8Array.from(P.cell, c => c === VOID), doors: P.doors.map(({ d, x, z, ax, t, lock }) => ({ d, x, z, ax, t, lock })), shafts: P.shafts, ladders: P.ladders, tram: P.tram, crawl: { cells: P.crawl.cells, hatches: P.crawl.hatches.map(({ i, j, d, k, inner, room, kind, name, state }) => ({ i, j, d, k, inner, room, kind, name, state })) }, signs: P.signs.filter(s => s.k !== undefined).map(({ kind, x, z, d, k, rows, big, y, u, min, room3, over, section }) => ({ kind, x, z, d, k, rows, big, y, u, min, room3, over, section })), people: P.people, sleepers: P.sleepers };
}
export const plan = options => pack(planShip(options));

const hash = (a, b, c) => { let h = Math.imul(a + 7, 0x9E3779B1) ^ Math.imul(b + 3, 0x85EBCA77) ^ Math.imul(c, 0xC2B2AE3D); h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h = Math.imul(h ^ h >>> 12, 0x297A2D39); return ((h ^ h >>> 15) >>> 0) / 4294967296; };
export const heavy = q => q?.t === BULKHEAD || q?.t === HATCH;
export const local = ([x, z, q], a, b) => q === 0 ? [x + a, z + b] : q === 1 ? [x + b, z - a] : q === 2 ? [x - a, z - b] : [x - b, z + a];
export const PATHS = { ladder: [[0, .95, 0], [0, .6, .3], [0, .6, 3.9], [0, 1.25, 4]], stairs: [[-1.75, .55, 0], [-1.25, .55, .1], [1.1, .55, 3.95], [1.75, .55, 4]] };
export const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// One deck, and every question about it. The game, the worker and the maps ask the same functions, so what a map shows is what gets built.
// newDeck(): another one beside the game's own, for a map that shows a deck you are not on.
export function newDeck() {
const deck = { S: null, d: 0, L: 0, W: 0, hull: [0, 0], ajar: new Set() };       // hull: z of the two outer sides where this deck is widest, metres
let edges = null, doorAtlas = null, inside = null, hatches = null, airs = null, plates = null, fits = null, lost = null, holes = null; const known = [];   // known: the tables of every deck that was asked for
const at = (i, j) => i + deck.L * (j + deck.W * deck.d), within = (i, j) => i >= 0 && j >= 0 && i < deck.L && j < deck.W;

const deckName = d => deckLetter(d, deck.S.D);
function useShip(S) { known.length = 0; deck.S = S; deck.L = S.L; deck.W = S.W; }
function useDeck(d) { turn(d); deck.ajar.clear(); }
// Asks something about another deck, above or below, and turns back.
function onDeck(d, f) { if (d === deck.d) return f(); const was = deck.d; turn(d); try { return f(); } finally { turn(was); } }
function turn(d) { deck.d = d; const t = known[d] ||= tables(d); ({ edges, doorAtlas, inside, hatches, airs, plates, fits, lost, holes } = t); deck.hull = t.hull; }
function tables(d) {
  const { S } = deck, { L, W } = S; let edges, doorAtlas, inside, hatches, airs, plates, hull; inside = (i, j) => within(i, j) ? S.room[at(i, j)] : -1; doorAtlas = new Map(S.doors.filter(q => q.d === d).map(q => [(q.x + (q.ax ? 0 : 1)) * 2 + q.ax + (q.z + q.ax) * 4096, q]));   // kept under the cell on the far side, whose wall it is
  plates = new Map(); for (const s of S.signs) if (s.d === d) { const c = s.x + s.z * 4096; (plates.get(c) || plates.set(c, []).get(c)).push(s); }
  hatches = new Map(); for (const h of S.crawl.hatches) if (h.d === d) { const put = (i, j, k) => { const c = i + j * 4096; (hatches.get(c) || hatches.set(c, []).get(c)).push({ h, k, inner: h.inner }); }; put(h.i, h.j, h.k); if (!h.inner) put(h.i + [-1, 1, 0, 0][h.k], h.j + [0, 0, -1, 1][h.k], h.k ^ 1); }
  airs = new Map(); for (const kind of ['grille', 'damper', 'fan']) for (const q of S.ducts[kind + 's']) if (q.d === d) { const c = q.i + q.j * 4096; (airs.get(c) || airs.set(c, []).get(c)).push({ kind, ...q }); }
  const lost = new Map(); for (const q of S.traces) if (q.d === d) { const c = q.i + q.j * 4096; (lost.get(c) || lost.set(c, []).get(c)).push(q); }
  const fits = new Map(); for (const q of S.fittings.items) if (q.d === d) { const c = q.i + q.j * 4096; (fits.get(c) || fits.set(c, []).get(c)).push(q); }
  let a = W, b = 0; for (let j = 0; j < W; j++) for (let i = 0; i < L; i++) if (inside(i, j) >= 0) { a = Math.min(a, j); b = Math.max(b, j + 1); } hull = [a * RS, b * RS];
  edges = new Uint8Array((L + 1) * (W + 1) * 2);
  for (let j = 0; j <= W; j++) for (let i = 0; i <= L; i++) for (const ax of [0, 1]) {
    const p = ax ? inside(i, j - 1) : inside(i - 1, j), q = inside(i, j); let t = SOLID;
    if (p < 0 && q < 0) t = SOLID; else if (p < 0 || q < 0) { const r = S.rooms[Math.max(p, q)]; t = !BLIND.has(r.type) && (WIDE.has(r.type) || hash(i, j, ax + 5 + S.seed * 9 + d * 77) < VIEW[r.zone]) ? WIN : SOLID; }
    else if (p === q) t = GAP; else { const w = doorAtlas.get(i * 2 + ax + j * 4096); t = !w ? SOLID : w.t === ARCH || w.t === GALLERY ? OPENING : DOOR; }
    edges[(i + (L + 1) * j) * 2 + ax] = t;
  }
  return { edges, doorAtlas, inside, hatches, airs, plates, fits, lost, hull, holes: new Map() };
}
const edge = (ax, i, j) => i < 0 || j < 0 || i > deck.L || j > deck.W ? SOLID : edges[(i + (deck.L + 1) * j) * 2 + ax];
const roomId = (i, j) => inside(i, j), roomAt = (i, j) => deck.S.rooms[inside(i, j)];
const planned = (ax, i, j) => doorAtlas.get(i * 2 + ax + j * 4096);      // the plan's door: its type, and later its lock
// Behind the walls: the bits of crawl.js, and the hatches in a cell's four walls. One into a room is listed on both sides of its wall.
const NONE = [], crawlAt = (i, j) => within(i, j) ? deck.S.crawl.cells[at(i, j)] || 0 : 0, hatchesAt = (i, j) => hatches?.get(i + j * 4096) || NONE, signsAt = (i, j) => plates?.get(i + j * 4096) || NONE, fitsAt = (i, j) => fits?.get(i + j * 4096) || NONE, lostAt = (i, j) => lost?.get(i + j * 4096) || NONE;
// The rails with an arm in this cell's room, see fittings.js.
const railsAt = (i, j) => { const id = inside(i, j); return id < 0 ? NONE : deck.S.fittings.rails.filter(r => r.room === id); };
// Air ducts large enough to crawl in: the bits of crawl.js, and the grilles, dampers and fans of a cell.
const ductAt = (i, j) => within(i, j) ? deck.S.ducts.cells[at(i, j)] || 0 : 0, airAt = (i, j) => airs?.get(i + j * 4096) || NONE;
// A tall room is one space over several decks. up, down: whether it goes on above and below this cell. x0 to z1: the open middle, inside the
// walkway that runs along its walls. The same on every deck, so floor and ceiling always agree.
const hallAt = (i, j) => { const r = roomAt(i, j); return !r || r.tall < 2 ? null : { up: deck.d < r.d + r.tall - 1, down: deck.d > r.d, x0: i === r.x ? WALK : 0, x1: i === r.x + r.w - 1 ? 6 - WALK : 6, z0: j === r.z ? WALK : 0, z1: j === r.z + r.h - 1 ? 6 - WALK : 6 }; };
const upper = (i, j) => within(i, j) && deck.S.upper[at(i, j)] === 1;    // the higher part of a tall room
const shaftAt = (i, j) => { const r = roomAt(i, j); return r?.shaft === undefined ? null : deck.S.shafts[r.shaft]; };

// Ways up and down that are climbed on foot. A cell's four walls: 0 low x, 1 high x, 2 low z, 3 high z.
// anchor: the middle of a wall, where wall pieces are put, and the quarter turn that faces them into the room.
// Corridors are narrow: their walls stand INSET into the cell, with room behind the panels for pipes, ducts and doorways as deep as
// the wall. Not where a corridor goes on: thick() says which of the four walls of a cell are like that.
const thick = (i, j, wall) => { const t = edge(wall >> 1, i + (wall === 1), j + (wall === 3)); return thickSide(roomAt(i, j)?.type, roomAt(i + [-1, 1, 0, 0][wall], j + [0, 0, -1, 1][wall])?.type, t !== SOLID && t !== WIN); };
const anchor = (i, j, wall) => thick(i, j, wall) ? [[INSET + .07, 3, 1], [6 - INSET - .07, 3, 3], [3.05, INSET + .07, 0], [3.05, 6 - INSET - .07, 2]][wall] : [[.32, 3, 1], [(roomId(i + 1, j) < 0 ? 5.75 : 6) - .07, 3, 3], [3.05, .32, 0], [3.05, (roomId(i, j + 1) < 0 ? 5.75 : 6) - .07, 2]][wall];
const plain = (i, j, d) => onDeck(d, () => [0, 1, 2, 3].filter(k => edge(k >> 1, i + (k === 1), j + (k === 3)) === SOLID && !(k === 2 && shaftAt(i, j)?.type === 'lift')));   // a flight needs a wall without openings on both of its decks
// at: where it stands, the anchor of its wall. Where the hull ends sooner on one of its two decks, that one counts for both.
function climbsAt(i, j) { const { d } = deck, all = flights(i, j); for (const c of all) { const p = anchor(i, j, c.wall), q = onDeck(d + (c.up ? 1 : -1), () => anchor(i, j, c.wall)), inner = c.wall & 1 ? Math.min : Math.max; c.at = [inner(p[0], q[0]), inner(p[1], q[1]), p[2]]; } return all; }
function flights(i, j) {
  const { S, d } = deck, r = roomAt(i, j); if (!r) return []; const out = S.ladders.filter(l => l.x === i && l.z === j && (l.d === d || l.d === d - 1)).map(l => ({ kind: 'ladder', wall: l.wall, up: l.d === d, blocked: false })), s = r.shaft === undefined ? null : S.shafts[r.shaft]; if (!s) return out;
  const kind = s.type === 'stairs' ? 'stairs' : 'ladder', put = (low, up) => { const free = plain(i, j, low).filter(k => plain(i, j, low + 1).includes(k)); if (free.length) out.push({ kind, wall: free[low % 2 % free.length], up, blocked: s.blocked.includes(low) }); };   // every second flight is on the other wall, so the way up and the way down never meet
  if (s.to > d) put(d, true); if (s.from < d) put(d - 1, false); return out;
}
// The holes in a cell's floor and ceiling (up), in metres within the cell: where stairs and ladders go through, and the shafts behind the walls (inner).
function holesAt(i, j) {
  const key = i + j * 4096; let out = holes.get(key); if (out) return out; holes.set(key, out = []); const r4 = v => Math.round(v * 4) / 4;
  for (const c of climbsAt(i, j)) { const a = c.at, [u0, u1, v] = c.kind === 'stairs' ? [-.5, 1.25, 1.2] : [-.5, .5, .95], p = local(a, u0, 0), q = local(a, u1, v); out.push({ up: c.up, x0: r4(Math.min(p[0], q[0])), x1: r4(Math.max(p[0], q[0])), z0: r4(Math.min(p[1], q[1])), z1: r4(Math.max(p[1], q[1])), c }); }
  const hall = hallAt(i, j); if (hall) for (const up of [true, false]) if (up ? hall.up : hall.down) out.push({ up, hall: true, x0: hall.x0, x1: hall.x1, z0: hall.z0, z1: hall.z1 });
  const lift = shaftAt(i, j); if (lift?.type === 'lift') for (const [to, up] of [[deck.d + 1, true], [deck.d - 1, false]]) if (to >= lift.from && to <= lift.to) out.push({ up, lift: true, x0: WELL.x0, x1: WELL.x1, z0: WELL.z0, z1: WELL.z1 });
  return out;
}
// The line the feet follow, from one deck's floor to the next, in the wall's own frame: [along, out, height].

// How damp a place is: smooth within a room, but walls keep it in.
function dampAt(x, z) {
  const i = Math.floor(x / RS), j = Math.floor(z / RS), r = inside(i, j); if (r < 0) return 0; const u = x / RS - i - .5, v = z / RS - j - .5, a = u < 0 ? -1 : 1, b = v < 0 ? -1 : 1, D = deck.S.damp, near = inside(i + a, j) === r, side = inside(i, j + b) === r, p = near ? Math.abs(u) : 0, q = side ? Math.abs(v) : 0, k = at(i, j);
  return (D[k] * (1 - p) + (near ? D[k + a] : 0) * p) * (1 - q) + (side ? D[k + b * deck.L] * (1 - p) + (near ? D[k + a + b * deck.L] : 0) * p : 0) * q;
}

// The way from one cell to another through openings a person can use, as a list of cells. ok: which cells may be entered.
const passable = (i, j, a, b) => { if (upper(i + a, j + b)) return false; const t = a ? edge(0, a > 0 ? i + 1 : i, j) : edge(1, i, b > 0 ? j + 1 : j); return t === DOOR || t === OPENING || t === GAP; };
function route(from, goal, ok = () => true) { // goal: a function that says whether a cell will do
  const L = deck.L, key = (i, j) => i + j * L, came = new Map([[key(...from), -1]]), Q = [from]; for (const [i, j] of Q) { if (goal(i, j)) { const out = []; for (let k = key(i, j); k >= 0; k = came.get(k)) out.unshift([k % L, Math.floor(k / L)]); return out; } for (const [a, b] of STEPS) { const k = key(i + a, j + b); if (within(i + a, j + b) && !came.has(k) && passable(i, j, a, b) && ok(i + a, j + b)) { came.set(k, key(i, j)); Q.push([i + a, j + b]); } } } return null;
}
// Where a visit starts: a room with a view and lamps that work, the greener the better.
function start() {
  const { S } = deck, nice = { garden: 9, observation: 8, lounge: 7, mess: 5, school: 3, bridge: 4, atrium: 4, corridor: -20 }; let best = null, bs = -1e9;
  for (const r of S.rooms) { const s = (nice[r.type] || 0) + (r.lamps === 'on' ? 6 : 0) + Math.min(r.growth, .6) * 8 - (r.state === 'flooded' || r.state === 'burnt' ? 8 : 0) + (r.d ? 1 : 0) + hash(r.id, 1, S.seed); if (s > bs) { bs = s; best = r; } }
  return { room: best, d: best.d, i: best.x + (best.w >> 1), j: best.z + (best.h >> 1) };
}
// What runs under the ceiling here: { air: { side: [4 numbers of rooms served], up, down }, ... }, null for a cell without lines.
function linesAt(i, j) {
  const { S, d, L, W } = deck, a = i + L * (j + W * d); let out = null; if (!within(i, j)) return null; for (const sys in S.lines) { const n = S.lines[sys], side = [i > 0 ? n[(a - 1) * 3] : 0, n[a * 3], j > 0 ? n[(a - L) * 3 + 1] : 0, n[a * 3 + 1]], up = n[a * 3 + 2], down = d > 0 ? n[(a - L * W) * 3 + 2] : 0; if (up || down || side.some(Boolean)) (out ||= {})[sys] = { side, up, down }; }
  return out && { ...out, leak: S.leaks.includes(a) };
}
const trailsAt = (i, j) => within(i, j) ? deck.S.trails[at(i, j)] : 0;       // the strips on the floor, see trails.js
  return { fitsAt, lostAt, railsAt, ductAt, airAt, hallAt, trailsAt, linesAt, deck, deckName, useShip, useDeck, onDeck, holesAt, edge, roomId, planned, upper, shaftAt, thick, anchor, climbsAt, dampAt, passable, route, start, roomAt, hatchesAt, signsAt, crawlAt };
}
export const { fitsAt, lostAt, railsAt, ductAt, airAt, hallAt, trailsAt, linesAt, deck, deckName, useShip, useDeck, onDeck, holesAt, edge, roomId, planned, upper, shaftAt, thick, anchor, climbsAt, dampAt, passable, route, start, roomAt, hatchesAt, signsAt, crawlAt } = newDeck();

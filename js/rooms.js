// Which rooms exist, and which can be seen.
import * as W from './world.js';
import { mod } from './maths.js';
import { cam, G, grid, slots, slotOf, ringOf, listOf, sides, spare, pages, here, SIDE, UPS, wanted, loaded } from './state.js';
import { deck, plan, roomId, useShip, useDeck, onDeck, holesAt, hallAt, edge, OPENING, GAP, crawlAt, hatchesAt, ductAt } from './deck.js';
import { sendLetters } from './letters.js';
import { MAXG } from './plates.js';
import { has, LINK, NEXT, MOUTHS, HOLE, DUCT, DUCT_FLOOR, DUCT_ROOF, MOUTH } from './crawl.js';
import { resetDoors, doorGap } from './doors.js';
import { wetRoom } from './water.js';
import { SHAFT as WELL } from './ship.js';
import { shapeOf } from './raycast.js';
import { loadRoom, dropRoom, dropAll, showRoom, hideRoom, markDirty } from './objects.js';

const { RS, VR, VY, NX, NZ, FR } = W, { floor } = Math;

// ============================================================ the ship and its worker
let worker = null, turn = 0, waiting = null;   // turn: raised with every new ship or worker, so late answers are thrown away
export function startWorker() {
  turn++; grid.pending.clear(); grid.queue = []; grid.inbox = []; worker?.terminate();
  try {
    worker = new Worker(new URL('./world.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { if (data.v !== turn) return; if (data.ship) waiting?.(data.ship); else { grid.pending.delete(data.i + ',' + data.j + ',' + data.d); grid.inbox.push(data); build(); } };
    worker.onerror = () => { worker = null; waiting?.(null); grid.queue.push(...grid.pending.values()); grid.pending.clear(); };
  } catch { worker = null; }
  if (deck.S) worker?.postMessage({ ship: deck.S, v: turn });
}
// Plan a ship (in the worker, so the page stays alive) and make it the current one. Nothing is loaded yet: go to a deck first.
export async function loadShip(options) {
  turn++; let S = null; if (worker) S = await new Promise(ok => { waiting = ok; worker.postMessage({ ship: options, v: turn }); }); waiting = null; useShip(S ?? plan(options)); useDeck(0); return deck.S;
}
export function goDeck(d) { useDeck(d); turnDeck(); }
export function turnDeck() { grid.i0 = grid.j0 = 1e9; grid.at = ''; grid.pending.clear(); grid.queue = []; grid.inbox = []; for (const up of UPS) sides[up].forEach((s, k) => s && drop(up, k)); for (const s of slots) { s.i = s.j = 1e9; s.ready = false; } grid.low = deck.d - 1; if (G.dev) for (const d of [-1, 1]) shutOut(deck.d + d); farMap(); }
function farMap() { if (G.dev) G.dev.queue.writeTexture({ texture: G.far }, W.farTable(), { bytesPerRow: W.FARW * 4 }, [W.FARW, W.FARH]); }

// How much higher than the floor whatever stands at this place is: thin things that lie there are not in the 25 cm grid.
export function onFlat(x, z) { const s = slotOf(floor(x / RS), floor(z / RS)); if (s?.flats && here(s, floor(x / RS), floor(z / RS))) for (const [a, b, c, d, h] of s.flats) if (x > a && x < c && z > b && z < d) return h; return 0; }

// ============================================================ streaming rooms
// What is needed, not what is near: s.need counts the shut doors between you and a cell. 0: it can be seen and lights what you see, so it
// comes first, and you wait for these when you arrive somewhere. 1: behind the next door, built quietly so the door can open any moment.
// Further away nothing is built until you come closer; it stays solid and dark in the light grid.
export const ONWARD = 1, settled = () => ![slots, ...UPS.map(up => sides[up])].some(l => l.some(s => s && !s.need && !s.ready));
function needs() {
  const { i0, j0 } = grid, start = slotOf(floor(cam.x / RS), floor(cam.z / RS)), q = [start]; for (const s of slots) s.need = 9; start.need = 0;
  const step = (s, k, n) => { const a = s.i + NEXT[k][0], b = s.j + NEXT[k][1], t = slotOf(a, b); if (a < i0 || b < j0 || a >= i0 + NX || b >= j0 + NZ || t.out || t.need <= s.need + n) return; t.need = s.need + n; if (n) q.push(t); else q.unshift(t); };
  while (q.length) { const s = q.shift(), { i, j } = s; if (s.out || s.need > ONWARD) continue; const b = crawlAt(i, j);
    for (let k = 0; k < 4; k++) { const ax = k > 1 ? 2 : 0, u = i + (k === 1), v = j + (k === 3); if (W.OPENS(ax ? W.edgeZ(u, v) : W.edgeX(u, v))) step(s, k, W.doorAt(ax, u, v) ? 1 : 0); }
    if (b) for (let k = 0; k < 8; k++) if (has(b, LINK, k)) step(s, k >> 1, cam.tunnel ? 0 : 2); const air = cam.inside && ductAt(i, j); if (air) for (let k = 0; k < 4; k++) if (has(air, 0, k) || has(air, MOUTH, k)) step(s, k, 0); for (const { h, k } of hatchesAt(i, j)) if (!h.inner) step(s, k, 1); }
  for (const cells of wanted.by.values()) for (const [i, j] of cells) if (loaded(i, j)) { const s = slotOf(i, j); if (s.need > ONWARD) s.need = ONWARD; }   // built quietly, after what you can see
  for (const s of slots) if (!s.ready && s.need <= ONWARD) request(s);
}
// Builds loaded cells anew where the plan has changed, such as the lamps after a repair. What stands and moves there stays as it is, and the old
// room is drawn until the new one arrives. news: what the worker has to know first. hit(i, j, d): is this cell touched?
let edition = 0, touched = null;
export function rebuild(news, hit) { const old = touched, mine = ++edition; touched = (i, j, d, e) => hit(i, j, d) && e < mine || !!old?.(i, j, d, e); worker?.postMessage(news); for (const l of [slots, ...UPS.map(up => sides[up])]) for (const s of l) if (s?.ready && !s.out && hit(s.i, s.j, s.d)) { s.again = true; request(s); } farMap(); }
function request(s) { const k = s.i + ',' + s.j + ',' + s.d; if (grid.pending.has(k)) return; const q = grid.queue.find(q => q.k === k); if (q) q.s = s; else grid.queue.push({ k, s, i: s.i, j: s.j, d: s.d }); }
// Hands the worker a few cells at a time, the most needed first, so that it never builds what you have already left behind.
function build() {
  if (!grid.queue.length || grid.pending.size > 2) return; const fx = Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const rank = ({ s, i, j, d }) => { const x = i * RS + 3 - cam.x, z = j * RS + 3 - cam.z, l = Math.hypot(x, z); return s.need * 100 + (d === deck.d ? 0 : 50) + l - .4 * Math.max(0, x * fx + z * fz); };
  grid.queue = grid.queue.filter(({ s, i, j, d }) => s.i === i && s.j === j && s.d === d && (!s.ready || s.again) && s.need <= ONWARD); for (const q of grid.queue) q.r = rank(q); grid.queue.sort((a, b) => a.r - b.r);
  while (grid.queue.length && grid.pending.size < 3) { const q = grid.queue.shift(), { i, j, d } = q; grid.pending.set(q.k, q); if (worker) worker.postMessage({ i, j, d, v: turn, e: edition }); else setTimeout(() => { if (d >= grid.low && d < grid.low + 3) grid.inbox.push(onDeck(d, () => W.genRoom(i, j))); grid.pending.delete(q.k); }, 0); }
}
// Where a cell's voxels and light live: the light grid is three decks high and wraps, so a deck keeps its layer while you climb.
const layer = d => mod(d, 3), spot = (i, j, d) => [mod(i, NX) * VR, layer(d) * VY, mod(j, NZ) * VR];
// Outside the ship there is nothing to build: its voxels say "sky", and light has no business there.
const SKY = new Uint8Array(VR * VY * VR * 4), DARK = new Uint8Array(VR * VY * VR * 8); for (let k = 3; k < SKY.length; k += 4) SKY[k] = 51;
// The decks above and below are solid and dark wherever they are not loaded, so no light comes from there.
const BLACK = new Uint8Array(VR * NX * VY * VR * NZ * 4); for (let k = 3; k < BLACK.length; k += 4) BLACK[k] = 128;
function shutOut(d0, i = null, j = 0) { const one = i !== null, [x, y, z] = one ? spot(i, j, d0) : [0, layer(d0) * VY, 0], [w, d] = one ? [VR, VR] : [VR * NX, VR * NZ]; G.dev.queue.writeTexture({ texture: G.vox, origin: [x, y, z] }, BLACK, { bytesPerRow: w * 4, rowsPerImage: VY }, [w, VY, d]); }
function outside(s) {
  const at = spot(s.i, s.j, s.d), q = G.dev.queue, size = [VR, VY, VR]; q.writeTexture({ texture: G.vox, origin: at }, SKY, { bytesPerRow: VR * 4, rowsPerImage: VY }, size); for (const texture of [G.pA, G.pB]) q.writeTexture({ texture, origin: at }, DARK, { bytesPerRow: VR * 8, rowsPerImage: VY }, size);
  Object.assign(s, { out: true, ready: true, glyphs: 0, lamp: null, spots: null, flats: null, fungi: null, vox: null, base: null, field: null, wet: false, gloss: false, shape: null, holes: null, list: null }); resetDoors(s);
}
const follow = (x, at, half) => { const n = Math.floor(x / RS) - half; return Math.abs(x / RS - (at + half + .5)) > .62 ? n : at; };   // a little slack, so pacing up and down at a border loads nothing
export function stream(max) {
  const n = follow(cam.x, grid.i0, NX >> 1), m = follow(cam.z, grid.j0, NZ >> 1);
  if (n !== grid.i0 || m !== grid.j0) { grid.i0 = n; grid.j0 = m; grid.sunRooms = true; fill(true); }
  const at = `${floor(cam.x / RS)},${floor(cam.z / RS)},${deck.d},${n},${m},${!!cam.inside},${!!cam.tunnel},${mod(cam.z, RS) < WELL.z1},${wanted.v}`; if (at !== grid.at) { grid.at = at; needs(); lookIn(); }
  build();
  while (max-- > 0 && grid.inbox.length) {
    let at = 0; if (grid.inbox.length > 1) { const need = r => slotOf(r.i, r.j, r.d - deck.d)?.need ?? 9; grid.inbox.forEach((r, k) => { if (need(r) < need(grid.inbox[at])) at = k; }); }   // the most needed first
    const [r] = grid.inbox.splice(at, 1), up = r.d - deck.d, s = slotOf(r.i, r.j, up), q = G.dev.queue; if (!s || s.ready && !s.again || s.i !== r.i || s.j !== r.j || s.d !== r.d) continue; const id = s.id, again = s.ready; s.again = false;
    q.writeBuffer(G.vb, id * W.MAXV * W.STRIDE, r.vb); q.writeBuffer(G.ib, id * W.MAXI * 2, r.ib);
    q.writeTexture({ texture: G.vox, origin: spot(r.i, r.j, r.d) }, r.vox, { bytesPerRow: VR * 4, rowsPerImage: VY }, [VR, VY, VR]);
    q.writeTexture({ texture: G.field, origin: [mod(r.i, NX) * FR, mod(r.j, NZ) * FR, layer(r.d)] }, r.field, { bytesPerRow: FR * 4 }, [FR, FR]);
    s.glyphs = Math.min(r.glyphs, MAXG); s.text = r.text; sendLetters(s, up);
    s.ready = true; s.built = (s.built || 0) + 1; s.ni = r.ni; s.nFar = r.nFar; s.wet = r.wet; s.gloss = r.gloss; s.high = r.high; s.shape = shapeOf(r); s.field = new Uint8Array(r.field); wetRoom(s); s.vox = new Uint8Array(r.vox); s.base = new Uint8Array(r.base); s.lamp = r.lamp; s.spots = r.spots; s.flats = r.flats; s.fungi = r.fungi; s.age = [0, 0, 0, 0]; s.list = r.objs; if (touched?.(r.i, r.j, r.d, r.e ?? edition)) { s.again = true; request(s); }   // built before the last repair
    if (again) { markDirty(s); continue; } s.holes = onDeck(r.d, () => holesAt(r.i, r.j)); resetDoors(s); if (up) showRoom(s); else { if (loadRoom(s, r.objs)) markDirty(s); if (inSun(r.j)) grid.sunRooms = true; }
  }
}
// Every place in the window that shows another cell than it should is emptied for the right one.
function fill(moved = false) { // moved: the window did, so the decks above and below are out of place too
  const { i0: n, j0: m } = grid; for (let i = n; i < n + NX; i++) for (let j = m; j < m + NZ; j++) { const s = slotOf(i, j); if (s.i === i && s.j === j && s.d === deck.d) continue; if (moved) for (let d = grid.low; d < grid.low + 3; d++) if (d !== deck.d) { const k = ringOf(i, j), up = d - deck.d; if (sides[up][k]) drop(up, k); shutOut(d, i, j); }
    if (s.ready && !s.out) dropRoom(s.i, s.j); s.i = i; s.j = j; s.d = deck.d; s.ready = s.out = false; s.need = 0; if (roomId(i, j) < 0) outside(s); else shutOut(deck.d, i, j); }
}

// ============================================================ the other decks, where you can see or climb into them
function drop(up, k) { const s = sides[up][k]; sides[up][k] = null; hideRoom(s); s.ready = false; s.i = s.j = 1e9; spare.push(s); }
const inShaft = (i, j) => floor(cam.x / RS) === i && floor(cam.z / RS) === j && cam.z - j * RS < WELL.z1;       // a lift's shaft can only be looked along from inside
// Three decks can be loaded at once: yours, and as a rule the one above and the one below. In a room three decks high it is the three of the room.
// What is wanted of the others, the most important first: [deck, i, j, need].
//   Small holes, for stairs, ladders and lifts: the cells right behind the nearest ones, and from there what is in open view.
//   Tall rooms that can be seen from here, or from behind the next door: every cell in the window, and what their walkways open to.
function others() {
  const { i0, j0 } = grid, own = deck.d, ci = floor(cam.x / RS), cj = floor(cam.z / RS), all = [], had = new Set(), near = { [-1]: [], 1: [] }, halls = [], tall = [];
  const within = (i, j) => i >= i0 && j >= j0 && i < i0 + NX && j < j0 + NZ && roomId(i, j) >= 0, want = (d, i, j, need, r) => { const k = `${d},${i},${j}`; if (d === own || had.has(k)) return; had.add(k); all.push([d, i, j, need, r]); };
  for (const s of slots) { const { i, j } = s; if (s.out || roomId(i, j) < 0) continue; const l = Math.hypot(i - ci, j - cj), r = deck.S.rooms[roomId(i, j)];
    if (l < 2.6) for (const h of holesAt(i, j)) if (!h.hall && !cam.inside && (!h.lift || inShaft(i, j))) near[h.up ? 1 : -1].push([l, i, j]);
    if (r.tall > 1 && s.need <= ONWARD && !cam.inside) { halls.push([l, i, j, r, s.need]); if (r.tall > 2) tall.push([l, r.d]); } }
  // Where a hole and a room three decks high ask for different decks, the nearer one gets them.
  const first = a => a.length ? a.reduce((p, q) => q[0] < p[0] ? q : p) : [9, own - 1], [far, base] = first(tall), low = base === own && first(near[-1])[0] < far || base === own - 2 && first(near[1])[0] < far ? own - 1 : Math.max(base, own - 2); const step = (i, j, f) => NEXT.forEach(([u, v]) => { const a = i + u, b = j + v, t = u ? edge(0, i + (u > 0), j) : edge(1, i, j + (v > 0)); if (within(a, b)) f(a, b, t); });
  for (const up of [-1, 1]) { const d = own + up, list = near[up].sort((a, b) => a[0] - b[0]).slice(0, 4); if (d < low || d > low + 2 || !list.length) continue;
    onDeck(d, () => { const cells = list.map(q => q.slice(1)), Q = cells.slice(0, 1), got = new Set(cells.map(String)); for (const [i, j] of Q) step(i, j, (a, b, t) => { if ((t === OPENING || t === GAP) && cells.length < 8 && !got.has(a + ',' + b)) { got.add(a + ',' + b); cells.push([a, b]); Q.push([a, b]); } }); cells.forEach(([i, j], k) => want(d, i, j, 0, k * .1)); }); }
  for (const [l, i, j, r, need] of halls) for (let d = Math.max(low, r.d); d < Math.min(low + 3, r.d + r.tall); d++) want(d, i, j, l < 2.6 ? need : Math.max(need, .5), 1 + l + need * 20);
  for (const [l, i, j, r, need] of halls) for (let d = Math.max(low, r.d); d < Math.min(low + 3, r.d + r.tall); d++) if (d !== own) onDeck(d, () => step(i, j, (a, b, t) => { if (t === OPENING) want(d, a, b, Math.max(need, .5), 9 + l + need * 20); }));
  return { low, list: all.sort((a, b) => a[4] - b[4]).slice(0, SIDE) };
}
function lookIn() {
  const { low, list } = others(), want = new Set(list.map(([d, i, j]) => d + ',' + ringOf(i, j))), was = grid.low;
  for (const up of UPS) sides[up].forEach((s, k) => { if (s && !want.has(s.d + ',' + k)) drop(up, k); });
  if (low !== was) { grid.low = low; for (let d = low; d < low + 3; d++) if (d < was || d > was + 2) shutOut(d); }   // its layer held another deck
  for (const [d, i, j, need] of list) { const k = ringOf(i, j), up = d - deck.d; let s = sides[up][k]; if (s) { s.need = need; if (!s.ready) request(s); continue; } if (!spare.length) continue; s = sides[up][k] = spare.pop(); s.i = i; s.j = j; s.d = d; s.ready = s.out = false; s.need = need; request(s); }
}
export const readyAt = (i, j, up) => here(slotOf(i, j, up), i, j);      // can you go through the hole here?
// Your eyes pass from one deck to the next. Nothing is built or lit again: the lists change places, and the rest of the new deck streams in.
export function crossDeck(up) {
  dropAll(); const loaded = pages.filter(s => s.ready && !s.out && s.i < 1e9), low = grid.low; useDeck(deck.d + up); for (const u of UPS) sides[u].fill(null); slots.fill(null); spare.length = 0; const kept = new Set();
  grid.low = Math.min(deck.d, Math.max(deck.d - 2, low)); if (grid.low === low && Math.abs(deck.d - 1 - low) === 1 && !tallHere()) grid.low = deck.d - 1; for (let d = grid.low; d < grid.low + 3; d++) if (d < low || d > low + 2) shutOut(d);
  const rank = s => s.d === deck.d ? -99 : Math.hypot(s.i + .5 - cam.x / RS, s.j + .5 - cam.z / RS) + (onDeck(s.d, () => hallAt(s.i, s.j)) ? 0 : 5), own = loaded.filter(s => s.d === deck.d).length;   // no more of the other decks than there is room for; lookIn() sorts out the rest
  for (const s of loaded.filter(s => s.d >= grid.low && s.d < grid.low + 3).sort((a, b) => rank(a) - rank(b)).slice(0, own + SIDE)) { listOf(s.d - deck.d)[ringOf(s.i, s.j)] = s; kept.add(s); }
  for (const s of pages) if (!kept.has(s)) { s.ready = false; s.i = s.j = 1e9; spare.push(s); } for (let k = 0; k < slots.length; k++) slots[k] ||= spare.pop();
  for (const u of UPS) for (const s of sides[u]) if (s) showRoom(s); farMap(); grid.at = ''; grid.sunRooms = true; fill(); for (const s of kept) sendLetters(s, s.d - deck.d);
  for (const s of slots) if (s.ready && !s.out && loadRoom(s, s.list)) markDirty(s);
}
const tallHere = () => deck.S.rooms[roomId(floor(cam.x / RS), floor(cam.z / RS))]?.tall > 2;
// Direct sun comes in through the windows of the far hull only, and reaches the outer rows of cells.
export const inSun = j => (j + 1) * RS > deck.hull[1] - 11.9 && j * RS < deck.hull[1];

// ============================================================ portal culling: only rooms seen through a chain of open doorways
export const vis = [];
// Sight is straight, so the search only ever moves away from where it began.
// Also used for mirrors: then the search starts in the mirror's room, inside the mirror's outline.
export function cull(vp, out = vis, start = null, rect = [-1, -1, 1, 1]) {
  let fl = 0;                       // the floor of the deck being looked at
  out.length = 0; const own = deck.d, [ci, cj] = start ?? [floor(cam.x / RS), floor(cam.z / RS)], seen = new Map();
  const rectOf = (ax, pl, a, b, y0, y1) => { // clip the doorway to the near plane, then take its screen rectangle
    return outline([[a, y0], [b, y0], [b, y1], [a, y1]].map(([s, y]) => ax ? [s, fl + y, pl] : [pl, fl + y, s]));
  };
  const outline = Q => { const P = Q.map(([x, y, z]) => { return [vp[0] * x + vp[4] * y + vp[8] * z + vp[12], vp[1] * x + vp[5] * y + vp[9] * z + vp[13], vp[3] * x + vp[7] * y + vp[11] * z + vp[15]]; });
    const o = []; P.forEach((p, k) => { const q = P[(k + 1) % 4], pi = p[2] > .05, qi = q[2] > .05; if (pi) o.push(p); if (pi !== qi) { const t = (.05 - p[2]) / (q[2] - p[2]); o.push(p.map((v, e) => v + (q[e] - v) * t)); } });
    if (!o.length) return null; const r = [9, 9, -9, -9]; for (const [x, y, w] of o) { r[0] = Math.min(r[0], x / w); r[1] = Math.min(r[1], y / w); r[2] = Math.max(r[2], x / w); r[3] = Math.max(r[3], y / w); } return r;
  };
  const visit = (i, j, r, depth, up) => { const s = slotOf(i, j, up); if (!s || s.i !== i || s.j !== j || s.out) return; const was = fl; fl = up * 4; onDeck(own + up, () => go(s, i, j, r, depth, up)); fl = was; };
  const go = (s, i, j, r, depth, up) => {
    const k = i + j * 1000 + (up + 2) * 1e6, old = seen.get(k); if (!old && s.ready) out.push({ id: s.id, s });
    if (old) { for (const q of old) if (q[0] <= r[0] && q[1] <= r[1] && q[2] >= r[2] && q[3] >= r[3]) return; old.push(r); } else seen.set(k, [r]); if (depth > 9) return;   // seen through this already: nothing new behind it
    for (const [ax, di, type, pl] of [[0, -1, W.edgeX(i, j), i * RS], [0, 1, W.edgeX(i + 1, j), i * RS + RS], [1, -1, W.edgeZ(i, j), j * RS], [1, 1, W.edgeZ(i, j + 1), j * RS + RS]]) {
      if (!W.OPENS(type) || (ax ? j - cj : i - ci) * di < 0) continue; let o = W.OPEN[type]; const base = (ax ? i : j) * RS, inside = Math.abs((ax ? cam.z : cam.x) - pl - .12) < .45 && depth === 0 && !start;
      // A shut door hides everything behind it. The margin allows for looking through a narrow gap at an angle.
      const gap = doorGap(ax ? 2 : 0, ax || di < 0 ? i : i + 1, ax && di > 0 ? j + 1 : j, up); if (gap === 0) continue; if (gap != null) { const w = Math.min(.75, gap + .15); o = [3 - w, 3 + w, o[2], o[3]]; }
      const q = inside ? r : rectOf(ax, pl, base + o[0], base + o[1], o[2], o[3]); if (!q) continue;
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) visit(ax ? i : i + di, ax ? j + di : j, c, depth + 1, up);
    }
    // Behind the walls: on through the crawlway while you are in it or look into its mouth, along an air duct from inside, and through hatches that stand open.
    const on = (k, a0, a1, y0, y1) => { const [u, v] = NEXT[k], ax = k > 1, at = ax ? cam.z : cam.x, pl = ((ax ? j : i) + (k & 1)) * RS, base = (ax ? i : j) * RS; if ((ax ? j - cj : i - ci) * (u + v) < 0) return; const q = Math.abs(at - pl) < .5 && depth === 0 ? r : rectOf(ax, pl, base + a0, base + a1, y0, y1); if (!q) return; const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) visit(i + u, j + v, c, depth + 1, up); };
    if (!start && !up && (cam.tunnel || depth < 2)) { const b = crawlAt(i, j); if (b) for (let k = 0; k < 8; k++) if (has(b, LINK, k)) on(k >> 1, ...MOUTHS[k & 1]); }
    if (cam.inside && !start) { const air = ductAt(i, j); if (air) for (let k = 0; k < 4; k++) if (has(air, 0, k) || has(air, MOUTH, k)) on(k, ...DUCT, DUCT_FLOOR, DUCT_ROOF); }
    if (deck.ajar.size) for (const { h, k } of hatchesAt(i, j)) if (!h.inner && deck.ajar.has(h.name)) on(k, ...HOLE);
    // Up and down through the holes in ceiling and floor.
    if (s.holes) for (const h of s.holes) { const to = h.up ? 1 : -1; if (up * to < 0 || own + up + to < grid.low || own + up + to > grid.low + 2 || start || cam.inside || h.lift && !inShaft(i, j)) continue; const y = fl + (h.up ? 4 : 0), x = i * RS, z = j * RS, q = Math.abs(cam.y - y) < .35 && cam.x > x + h.x0 - .3 && cam.x < x + h.x1 + .3 && cam.z > z + h.z0 - .3 && cam.z < z + h.z1 + .3 ? r : outline([[x + h.x0, y, z + h.z0], [x + h.x1, y, z + h.z0], [x + h.x1, y, z + h.z1], [x + h.x0, y, z + h.z1]]); if (!q) continue; if (h.hall && !h.up && slotOf(i, j, up - 1)?.high) { const t = outline([[x + h.x0, y + 3.75, z + h.z0], [x + h.x1, y + 3.75, z + h.z0], [x + h.x1, y + 3.75, z + h.z1], [x + h.x0, y + 3.75, z + h.z1]]); if (t) for (const e of [0, 1]) { q[e] = Math.min(q[e], t[e]); q[e + 2] = Math.max(q[e + 2], t[e + 2]); } }   // pipes from below stand up through it
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) visit(i, j, c, depth + 1, up + to); }
  };
  visit(ci, cj, rect, 0, 0);
  for (const v of out) { const x = v.s.i * RS + 3, z = v.s.j * RS + 3; v.d = Math.hypot(Math.max(Math.abs(cam.x - x) - 3, 0), Math.max(Math.abs(cam.z - z) - 3, 0)) + Math.abs(v.s.d - deck.d); }
  out.sort((a, b) => a.d - b.d); return out; // nearest first, so walls hide what is behind them before it is shaded
}

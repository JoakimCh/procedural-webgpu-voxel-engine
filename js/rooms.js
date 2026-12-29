// Which rooms exist, and which can be seen.
import * as W from './world.js';
import { mod } from './maths.js';
import { cam, G, grid, slots, slotOf, ringOf, listOf, sides, spare, pages, here, SIDE } from './state.js';
import { deck, plan, roomId, useShip, useDeck, onDeck, holesAt, edge, OPENING, GAP, crawlAt, hatchesAt } from './deck.js';
import { sendLetters } from './letters.js';
import { MAXG } from './plates.js';
import { has, LINK, NEXT, LANE, FLOOR, ROOF, HOLE } from './crawl.js';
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
export function turnDeck() { grid.i0 = grid.j0 = 1e9; grid.at = ''; grid.pending.clear(); grid.queue = []; grid.inbox = []; for (const up of [-1, 1]) sides[up].forEach((s, k) => s && drop(up, k)); for (const s of slots) { s.i = s.j = 1e9; s.ready = false; } if (G.dev) { shutOut(1); shutOut(-1); } farMap(); }
function farMap() { if (G.dev) G.dev.queue.writeTexture({ texture: G.far }, W.farTable(), { bytesPerRow: W.FARW * 4 }, [W.FARW, W.FARH]); }

// ============================================================ streaming rooms
// What is needed, not what is near: s.need counts the shut doors between you and a cell. 0: it can be seen and lights what you see, so it
// comes first, and you wait for these when you arrive somewhere. 1: behind the next door, built quietly so the door can open any moment.
// Further away nothing is built until you come closer; it stays solid and dark in the light grid.
export const ONWARD = 1, settled = () => ![slots, sides[1], sides[-1]].some(l => l.some(s => s && !s.need && !s.ready));
function needs() {
  const { i0, j0 } = grid, start = slotOf(floor(cam.x / RS), floor(cam.z / RS)), q = [start]; for (const s of slots) s.need = 9; start.need = 0;
  const step = (s, k, n) => { const a = s.i + NEXT[k][0], b = s.j + NEXT[k][1], t = slotOf(a, b); if (a < i0 || b < j0 || a >= i0 + NX || b >= j0 + NZ || t.out || t.need <= s.need + n) return; t.need = s.need + n; if (n) q.push(t); else q.unshift(t); };
  while (q.length) { const s = q.shift(), { i, j } = s; if (s.out || s.need > ONWARD) continue; const b = crawlAt(i, j);
    for (let k = 0; k < 4; k++) { const ax = k > 1 ? 2 : 0, u = i + (k === 1), v = j + (k === 3); if (W.OPENS(ax ? W.edgeZ(u, v) : W.edgeX(u, v))) step(s, k, W.doorAt(ax, u, v) ? 1 : 0); }
    if (b) for (let k = 0; k < 8; k++) if (has(b, LINK, k)) step(s, k >> 1, cam.inside ? 0 : 2); for (const { h, k } of hatchesAt(i, j)) if (!h.inner || cam.inside) step(s, k, 1); }
  for (const s of slots) if (!s.ready && s.need <= ONWARD) request(s);
}
function request(s) { const k = s.i + ',' + s.j + ',' + s.d; if (!grid.pending.has(k) && !grid.queue.some(q => q.k === k)) grid.queue.push({ k, s, i: s.i, j: s.j, d: s.d }); }
// Hands the worker a few cells at a time, the most needed first, so that it never builds what you have already left behind.
function build() {
  if (!grid.queue.length || grid.pending.size > 2) return; const fx = Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const rank = ({ s, i, j, d }) => { const x = i * RS + 3 - cam.x, z = j * RS + 3 - cam.z, l = Math.hypot(x, z); return s.need * 100 + (d === deck.d ? 0 : 50) + l - .4 * Math.max(0, x * fx + z * fz); };
  grid.queue = grid.queue.filter(({ s, i, j, d }) => s.i === i && s.j === j && s.d === d && !s.ready && s.need <= ONWARD); for (const q of grid.queue) q.r = rank(q); grid.queue.sort((a, b) => a.r - b.r);
  while (grid.queue.length && grid.pending.size < 3) { const q = grid.queue.shift(), { i, j, d } = q; grid.pending.set(q.k, q); if (worker) worker.postMessage({ i, j, d, v: turn }); else setTimeout(() => { if (Math.abs(d - deck.d) < 2) grid.inbox.push(onDeck(d, () => W.genRoom(i, j))); grid.pending.delete(q.k); }, 0); }
}
// Where a cell's voxels and light live: the light grid is three decks high and wraps, so a deck keeps its layer while you climb.
const layer = d => mod(d, 3), spot = (i, j, d) => [mod(i, NX) * VR, layer(d) * VY, mod(j, NZ) * VR];
// Outside the ship there is nothing to build: its voxels say "sky", and light has no business there.
const SKY = new Uint8Array(VR * VY * VR * 4), DARK = new Uint8Array(VR * VY * VR * 8); for (let k = 3; k < SKY.length; k += 4) SKY[k] = 51;
// The decks above and below are solid and dark wherever they are not loaded, so no light comes from there.
const BLACK = new Uint8Array(VR * NX * VY * VR * NZ * 4); for (let k = 3; k < BLACK.length; k += 4) BLACK[k] = 128;
function shutOut(up, i = null, j = 0) { const one = i !== null, [x, y, z] = one ? spot(i, j, deck.d + up) : [0, layer(deck.d + up) * VY, 0], [w, d] = one ? [VR, VR] : [VR * NX, VR * NZ]; G.dev.queue.writeTexture({ texture: G.vox, origin: [x, y, z] }, BLACK, { bytesPerRow: w * 4, rowsPerImage: VY }, [w, VY, d]); }
function outside(s) {
  const at = spot(s.i, s.j, s.d), q = G.dev.queue, size = [VR, VY, VR]; q.writeTexture({ texture: G.vox, origin: at }, SKY, { bytesPerRow: VR * 4, rowsPerImage: VY }, size); for (const texture of [G.pA, G.pB]) q.writeTexture({ texture, origin: at }, DARK, { bytesPerRow: VR * 8, rowsPerImage: VY }, size);
  Object.assign(s, { out: true, ready: true, glyphs: 0, lamp: null, spots: null, fungi: null, vox: null, base: null, field: null, wet: false, gloss: false, shape: null, holes: null, list: null }); resetDoors(s);
}
const follow = (x, at, half) => { const n = Math.floor(x / RS) - half; return Math.abs(x / RS - (at + half + .5)) > .62 ? n : at; };   // a little slack, so pacing up and down at a border loads nothing
export function stream(max) {
  const n = follow(cam.x, grid.i0, NX >> 1), m = follow(cam.z, grid.j0, NZ >> 1);
  if (n !== grid.i0 || m !== grid.j0) { grid.i0 = n; grid.j0 = m; grid.sunRooms = true; fill(true); }
  const at = `${floor(cam.x / RS)},${floor(cam.z / RS)},${deck.d},${n},${m},${!!cam.inside},${mod(cam.z, RS) < WELL.z1}`; if (at !== grid.at) { grid.at = at; for (const up of [-1, 1]) lookIn(up); needs(); }
  build();
  while (max-- > 0 && grid.inbox.length) {
    const r = grid.inbox.shift(), up = r.d - deck.d, s = slotOf(r.i, r.j, up), q = G.dev.queue; if (!s || s.ready || s.i !== r.i || s.j !== r.j || s.d !== r.d) continue; const id = s.id;
    q.writeBuffer(G.vb, id * W.MAXV * W.STRIDE, r.vb); q.writeBuffer(G.ib, id * W.MAXI * 2, r.ib);
    q.writeTexture({ texture: G.vox, origin: spot(r.i, r.j, r.d) }, r.vox, { bytesPerRow: VR * 4, rowsPerImage: VY }, [VR, VY, VR]);
    q.writeTexture({ texture: G.field, origin: [mod(r.i, NX) * FR, mod(r.j, NZ) * FR, layer(r.d)] }, r.field, { bytesPerRow: FR * 4 }, [FR, FR]);
    s.glyphs = Math.min(r.glyphs, MAXG); s.text = r.text; sendLetters(s, up);
    s.ready = true; s.ni = r.ni; s.nFar = r.nFar; s.wet = r.wet; s.gloss = r.gloss; s.shape = shapeOf(r); s.field = new Uint8Array(r.field); wetRoom(s); s.vox = new Uint8Array(r.vox); s.base = new Uint8Array(r.base); s.lamp = r.lamp; s.spots = r.spots; s.fungi = r.fungi; s.age = [0, 0, 0, 0]; s.list = r.objs; s.holes = onDeck(r.d, () => holesAt(r.i, r.j)); resetDoors(s); if (up) showRoom(s); else { if (loadRoom(s, r.objs)) markDirty(s); if (inSun(r.j)) grid.sunRooms = true; }
  }
}
// Every place in the window that shows another cell than it should is emptied for the right one.
function fill(moved = false) { // moved: the window did, so the decks above and below are out of place too
  const { i0: n, j0: m } = grid; for (let i = n; i < n + NX; i++) for (let j = m; j < m + NZ; j++) { const s = slotOf(i, j); if (s.i === i && s.j === j && s.d === deck.d) continue; if (moved) for (const up of [-1, 1]) { const k = ringOf(i, j); if (sides[up][k]) drop(up, k); shutOut(up, i, j); }
    if (s.ready && !s.out) dropRoom(s.i, s.j); s.i = i; s.j = j; s.d = deck.d; s.ready = s.out = false; s.need = 0; if (roomId(i, j) < 0) outside(s); else shutOut(0, i, j); }
}

// ============================================================ the decks above and below, where you can see or climb into them
function drop(up, k) { const s = sides[up][k]; sides[up][k] = null; hideRoom(s); s.ready = false; s.i = s.j = 1e9; spare.push(s); }
// Which cells of that deck: the ones the nearest holes lead to, and from there what is in open view.
function cellsOf(up) {
  if (deck.d + up < 0 || deck.d + up >= deck.S.D) return []; const { i0, j0 } = grid, ci = floor(cam.x / RS), cj = floor(cam.z / RS), mine = [];
  for (let i = i0; i < i0 + NX; i++) for (let j = j0; j < j0 + NZ; j++) if (roomId(i, j) >= 0 && holesAt(i, j).some(h => h.up === up > 0 && !!h.inner === !!cam.inside && (!h.lift || inShaft(i, j)))) { const d = Math.hypot(i - ci, j - cj); if (d < 2.6) mine.push([d, i, j]); }
  const out = mine.sort((a, b) => a[0] - b[0]).slice(0, 4).map(([, i, j]) => [i, j]), has = (i, j) => out.some(q => q[0] === i && q[1] === j); if (!out.length) return out;
  return onDeck(deck.d + up, () => { const near = out.slice(0, 1); for (const [i, j] of near) for (const [u, v] of NEXT) { const a = i + u, b = j + v, t = u ? edge(0, i + (u > 0), j) : edge(1, i, j + (v > 0)); if (out.length < SIDE && (t === OPENING || t === GAP) && a >= i0 && b >= j0 && a < i0 + NX && b < j0 + NZ && roomId(a, b) >= 0 && !has(a, b)) { out.push([a, b]); near.push([a, b]); } } return out; });
}
const inShaft = (i, j) => floor(cam.x / RS) === i && floor(cam.z / RS) === j && cam.z - j * RS < WELL.z1;       // a lift's shaft can only be looked along from inside
function lookIn(up) {
  const list = cellsOf(up), want = new Set(list.map(([i, j]) => ringOf(i, j))); sides[up].forEach((s, k) => { if (s && !want.has(k)) drop(up, k); });
  for (const [i, j] of list) { const k = ringOf(i, j); if (sides[up][k] || !spare.length) continue; const s = sides[up][k] = spare.pop(); s.i = i; s.j = j; s.d = deck.d + up; s.ready = s.out = false; s.need = 0; request(s); }
}
export const readyAt = (i, j, up) => here(slotOf(i, j, up), i, j);      // can you go through the hole here?
// Your eyes pass from one deck to the next. Nothing is built or lit again: the lists change places, and the rest of the new deck streams in.
export function crossDeck(up) {
  dropAll(); sides[-up].forEach((s, k) => s && drop(-up, k)); useDeck(deck.d + up); const keep = new Set(cellsOf(-up).map(([i, j]) => ringOf(i, j))), old = slots.slice(), near = sides[up].slice();
  old.forEach((s, k) => { if (s.ready && !s.out && keep.has(k)) { sides[-up][k] = s; showRoom(s); } else { s.ready = false; s.i = s.j = 1e9; spare.push(s); } });
  sides[up].fill(null); for (const s of near) if (s) hideRoom(s); near.forEach((s, k) => { slots[k] = s || spare.pop(); }); shutOut(up); farMap(); grid.at = ''; grid.sunRooms = true; fill(); for (const s of pages) if (s.ready && !s.out) sendLetters(s, s.d - deck.d);
  for (const s of slots) if (s.ready && !s.out && loadRoom(s, s.list)) markDirty(s);
}
// Direct sun comes in through the windows of the far hull only, and reaches the outer rows of cells.
export const inSun = j => (j + 1) * RS > deck.hull[1] - 11.9 && j * RS < deck.hull[1];

// ============================================================ portal culling: only rooms seen through a chain of open doorways
export const vis = [];
// Sight is straight, so the search only ever moves away from where it began.
// Also used for mirrors: then the search starts in the mirror's room, inside the mirror's outline.
export function cull(vp, out = vis, start = null, rect = [-1, -1, 1, 1]) {
  let fl = 0;                       // the floor of the deck being looked at
  out.length = 0; const own = deck.d, [ci, cj] = start ?? [floor(cam.x / RS), floor(cam.z / RS)], seen = new Set();
  const rectOf = (ax, pl, a, b, y0, y1) => { // clip the doorway to the near plane, then take its screen rectangle
    return outline([[a, y0], [b, y0], [b, y1], [a, y1]].map(([s, y]) => ax ? [s, fl + y, pl] : [pl, fl + y, s]));
  };
  const outline = Q => { const P = Q.map(([x, y, z]) => { return [vp[0] * x + vp[4] * y + vp[8] * z + vp[12], vp[1] * x + vp[5] * y + vp[9] * z + vp[13], vp[3] * x + vp[7] * y + vp[11] * z + vp[15]]; });
    const o = []; P.forEach((p, k) => { const q = P[(k + 1) % 4], pi = p[2] > .05, qi = q[2] > .05; if (pi) o.push(p); if (pi !== qi) { const t = (.05 - p[2]) / (q[2] - p[2]); o.push(p.map((v, e) => v + (q[e] - v) * t)); } });
    if (!o.length) return null; const r = [9, 9, -9, -9]; for (const [x, y, w] of o) { r[0] = Math.min(r[0], x / w); r[1] = Math.min(r[1], y / w); r[2] = Math.max(r[2], x / w); r[3] = Math.max(r[3], y / w); } return r;
  };
  const visit = (i, j, r, depth, up) => { const s = slotOf(i, j, up); if (!s || s.i !== i || s.j !== j || s.out) return; const was = fl; fl = up * 4; onDeck(own + up, () => go(s, i, j, r, depth, up)); fl = was; };
  const go = (s, i, j, r, depth, up) => {
    const k = i + j * 1000 + (up + 1) * 1e6; if (!seen.has(k)) { seen.add(k); if (s.ready) out.push({ id: s.id, s }); } if (depth > 9) return;
    for (const [ax, di, type, pl] of [[0, -1, W.edgeX(i, j), i * RS], [0, 1, W.edgeX(i + 1, j), i * RS + RS], [1, -1, W.edgeZ(i, j), j * RS], [1, 1, W.edgeZ(i, j + 1), j * RS + RS]]) {
      if (!W.OPENS(type) || (ax ? j - cj : i - ci) * di < 0) continue; let o = W.OPEN[type]; const base = (ax ? i : j) * RS, inside = Math.abs((ax ? cam.z : cam.x) - pl - .12) < .45 && depth === 0 && !start;
      // A shut door hides everything behind it. The margin allows for looking through a narrow gap at an angle.
      const gap = doorGap(ax ? 2 : 0, ax || di < 0 ? i : i + 1, ax && di > 0 ? j + 1 : j, up); if (gap === 0) continue; if (gap != null) { const w = Math.min(.75, gap + .15); o = [3 - w, 3 + w, o[2], o[3]]; }
      const q = inside ? r : rectOf(ax, pl, base + o[0], base + o[1], o[2], o[3]); if (!q) continue;
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) visit(ax ? i : i + di, ax ? j + di : j, c, depth + 1, up);
    }
    // Behind the walls: on through the crawlway while you are in it, and through hatches that stand open.
    const on = (k, a0, a1, y0, y1) => { const [u, v] = NEXT[k], ax = k > 1, at = ax ? cam.z : cam.x, pl = ((ax ? j : i) + (k & 1)) * RS, base = (ax ? i : j) * RS; if ((ax ? j - cj : i - ci) * (u + v) < 0) return; const q = Math.abs(at - pl) < .5 && depth === 0 ? r : rectOf(ax, pl, base + a0, base + a1, y0, y1); if (!q) return; const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) visit(i + u, j + v, c, depth + 1, up); };
    if (cam.inside && !start) { const b = crawlAt(i, j); if (b) for (let k = 0; k < 8; k++) if (has(b, LINK, k)) on(k >> 1, ...LANE[k & 1], FLOOR, ROOF); }
    if (deck.ajar.size) for (const { h, k } of hatchesAt(i, j)) if (!h.inner && deck.ajar.has(h.name)) on(k, ...HOLE);
    // Up and down through the holes in ceiling and floor.
    if (s.holes) for (const h of s.holes) { const to = h.up ? 1 : -1; if (up * to < 0 || Math.abs(up + to) > 1 || start || !!h.inner !== !!cam.inside || h.lift && !inShaft(i, j)) continue; const y = fl + (h.up ? 4 : 0), x = i * RS, z = j * RS, q = Math.abs(cam.y - y) < .35 && cam.x > x + h.x0 - .3 && cam.x < x + h.x1 + .3 && cam.z > z + h.z0 - .3 && cam.z < z + h.z1 + .3 ? r : outline([[x + h.x0, y, z + h.z0], [x + h.x1, y, z + h.z0], [x + h.x1, y, z + h.z1], [x + h.x0, y, z + h.z1]]); if (!q) continue;
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) visit(i, j, c, depth + 1, up + to); }
  };
  visit(ci, cj, rect, 0, 0);
  for (const v of out) { const x = v.s.i * RS + 3, z = v.s.j * RS + 3; v.d = Math.hypot(Math.max(Math.abs(cam.x - x) - 3, 0), Math.max(Math.abs(cam.z - z) - 3, 0)) + Math.abs(v.s.d - deck.d); }
  out.sort((a, b) => a.d - b.d); return out; // nearest first, so walls hide what is behind them before it is shaded
}

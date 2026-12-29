// Which rooms exist, and which can be seen.
import * as W from './world.js';
import { mod } from './maths.js';
import { cam, G, grid, slots, slotOf } from './state.js';
import { deck, plan, roomId, useShip, useDeck, crawlAt, hatchesAt } from './deck.js';
import { sendLetters } from './letters.js';
import { MAXG } from './plates.js';
import { has, LINK, NEXT, LANE, FLOOR, ROOF, HOLE } from './crawl.js';
import { resetDoors, doorGap } from './doors.js';
import { wetRoom } from './water.js';
import { shapeOf } from './raycast.js';
import { loadRoom, dropRoom, markDirty } from './objects.js';

const { RS, VR, VY, NX, NZ, FR } = W, { floor } = Math;

// ============================================================ the ship and its worker
let worker = null, turn = 0, waiting = null;   // turn: raised with every new ship or worker, so late answers are thrown away
export function startWorker() {
  turn++; grid.pending.clear(); grid.inbox = []; worker?.terminate();
  try {
    worker = new Worker(new URL('./world.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { if (data.v !== turn) return; if (data.ship) waiting?.(data.ship); else grid.inbox.push(data); };
    worker.onerror = () => { worker = null; waiting?.(null); const p = [...grid.pending]; grid.pending.clear(); p.forEach(k => request(...k.split(',').map(Number))); };
  } catch { worker = null; }
  if (deck.S) worker?.postMessage({ ship: deck.S, v: turn });
}
// Plan a ship (in the worker, so the page stays alive) and make it the current one. Nothing is loaded yet: go to a deck first.
export async function loadShip(options) {
  turn++; let S = null; if (worker) S = await new Promise(ok => { waiting = ok; worker.postMessage({ ship: options, v: turn }); }); waiting = null; useShip(S ?? plan(options)); useDeck(0); return deck.S;
}
export function goDeck(d) { useDeck(d); turnDeck(); }
export function turnDeck() { grid.i0 = grid.j0 = 1e9; grid.pending.clear(); grid.inbox = []; for (const s of slots) { s.i = s.j = 1e9; s.ready = false; } if (G.dev) G.dev.queue.writeTexture({ texture: G.far }, W.farTable(), { bytesPerRow: W.FARW * 4 }, [W.FARW, W.FARH]); }

// ============================================================ streaming rooms
export function request(i, j) {
  const k = i + ',' + j; if (grid.pending.has(k)) return; grid.pending.add(k);
  if (worker) worker.postMessage({ i, j, d: deck.d, v: turn }); else { const d = deck.d; setTimeout(() => { if (d === deck.d) grid.inbox.push(W.genRoom(i, j)); }, 0); }
}
// Outside the ship there is nothing to build: its voxels say "sky", and light has no business there.
const SKY = new Uint8Array(VR * VY * VR * 4), DARK = new Uint8Array(VR * VY * VR * 8); for (let k = 3; k < SKY.length; k += 4) SKY[k] = 51;
function outside(s) {
  const at = [mod(s.i, NX) * VR, 0, mod(s.j, NZ) * VR], q = G.dev.queue, size = [VR, VY, VR]; q.writeTexture({ texture: G.vox, origin: at }, SKY, { bytesPerRow: VR * 4, rowsPerImage: VY }, size); for (const texture of [G.pA, G.pB]) q.writeTexture({ texture, origin: at }, DARK, { bytesPerRow: VR * 8, rowsPerImage: VY }, size);
  Object.assign(s, { out: true, ready: true, glyphs: 0, lamp: null, spots: null, fungi: null, vox: null, base: null, field: null, wet: false, gloss: false, shape: null }); resetDoors(slots.indexOf(s), s.i, s.j);
}
const follow = (x, at, half) => { const n = Math.floor(x / RS) - half; return Math.abs(x / RS - (at + half + .5)) > .62 ? n : at; };   // a little slack, so pacing up and down at a border loads nothing
export function stream(max) {
  const n = follow(cam.x, grid.i0, NX >> 1), m = follow(cam.z, grid.j0, NZ >> 1);
  if (n !== grid.i0 || m !== grid.j0) { grid.i0 = n; grid.j0 = m; grid.sunRooms = true; for (let i = n; i < n + NX; i++) for (let j = m; j < m + NZ; j++) { const s = slotOf(i, j); if (s.i === i && s.j === j) continue; if (s.ready && !s.out) dropRoom(s.i, s.j); s.i = i; s.j = j; s.ready = s.out = false; if (roomId(i, j) < 0) outside(s); else request(i, j); } }
  while (max-- > 0 && grid.inbox.length) {
    const r = grid.inbox.shift(), s = slotOf(r.i, r.j), id = slots.indexOf(s), q = G.dev.queue; grid.pending.delete(r.i + ',' + r.j); if (s.i !== r.i || s.j !== r.j || r.d !== deck.d) continue;
    q.writeBuffer(G.vb, id * W.MAXV * W.STRIDE, r.vb); q.writeBuffer(G.ib, id * W.MAXI * 2, r.ib);
    q.writeTexture({ texture: G.vox, origin: [mod(r.i, NX) * VR, 0, mod(r.j, NZ) * VR] }, r.vox, { bytesPerRow: VR * 4, rowsPerImage: VY }, [VR, VY, VR]);
    q.writeTexture({ texture: G.field, origin: [mod(r.i, NX) * FR, mod(r.j, NZ) * FR] }, r.field, { bytesPerRow: FR * 4 }, [FR, FR]);
    sendLetters(id, r); s.glyphs = Math.min(r.glyphs, MAXG);
    s.ready = true; s.ni = r.ni; s.nFar = r.nFar; s.wet = r.wet; s.gloss = r.gloss; s.shape = shapeOf(r); s.field = new Uint8Array(r.field); wetRoom(s); s.vox = new Uint8Array(r.vox); s.base = new Uint8Array(r.base); s.lamp = r.lamp; s.spots = r.spots; s.fungi = r.fungi; s.age = [0, 0, 0, 0]; resetDoors(id, r.i, r.j); if (loadRoom(s, r.objs)) markDirty(s); if (inSun(r.j)) grid.sunRooms = true;
  }
}
// Direct sun comes in through the windows of the far hull only, and reaches the outer rows of cells.
export const inSun = j => (j + 1) * RS > deck.hull[1] - 11.9 && j * RS < deck.hull[1];

// ============================================================ portal culling: only rooms seen through a chain of open doorways
export const vis = [];
// Sight is straight, so the search only ever moves away from where it began.
// Also used for mirrors: then the search starts in the mirror's room, inside the mirror's outline.
export function cull(vp, out = vis, start = null, rect = [-1, -1, 1, 1]) {
  out.length = 0; const [ci, cj] = start ?? [floor(cam.x / RS), floor(cam.z / RS)], seen = new Set();
  const rectOf = (ax, pl, a, b, y0, y1) => { // clip the doorway to the near plane, then take its screen rectangle
    let P = [[a, y0], [b, y0], [b, y1], [a, y1]].map(([s, y]) => { const x = ax ? s : pl, z = ax ? pl : s; return [vp[0] * x + vp[4] * y + vp[8] * z + vp[12], vp[1] * x + vp[5] * y + vp[9] * z + vp[13], vp[3] * x + vp[7] * y + vp[11] * z + vp[15]]; });
    const o = []; P.forEach((p, k) => { const q = P[(k + 1) % 4], pi = p[2] > .05, qi = q[2] > .05; if (pi) o.push(p); if (pi !== qi) { const t = (.05 - p[2]) / (q[2] - p[2]); o.push(p.map((v, e) => v + (q[e] - v) * t)); } });
    if (!o.length) return null; const r = [9, 9, -9, -9]; for (const [x, y, w] of o) { r[0] = Math.min(r[0], x / w); r[1] = Math.min(r[1], y / w); r[2] = Math.max(r[2], x / w); r[3] = Math.max(r[3], y / w); } return r;
  };
  const go = (i, j, r, depth) => {
    const k = i + j * 1e5, s = slotOf(i, j); if (s.i !== i || s.j !== j || s.out) return;
    if (!seen.has(k)) { seen.add(k); if (s.ready) out.push({ id: slots.indexOf(s), s }); } if (depth > 9) return;
    for (const [ax, di, type, pl] of [[0, -1, W.edgeX(i, j), i * RS], [0, 1, W.edgeX(i + 1, j), i * RS + RS], [1, -1, W.edgeZ(i, j), j * RS], [1, 1, W.edgeZ(i, j + 1), j * RS + RS]]) {
      if (!W.OPENS(type) || (ax ? j - cj : i - ci) * di < 0) continue; let o = W.OPEN[type]; const base = (ax ? i : j) * RS, inside = Math.abs((ax ? cam.z : cam.x) - pl - .12) < .45 && depth === 0 && !start;
      // A shut door hides everything behind it. The margin allows for looking through a narrow gap at an angle.
      const gap = doorGap(ax ? 2 : 0, ax || di < 0 ? i : i + 1, ax && di > 0 ? j + 1 : j); if (gap === 0) continue; if (gap != null) { const w = Math.min(.75, gap + .15); o = [3 - w, 3 + w, o[2], o[3]]; }
      const q = inside ? r : rectOf(ax, pl, base + o[0], base + o[1], o[2], o[3]); if (!q) continue;
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) go(ax ? i : i + di, ax ? j + di : j, c, depth + 1);
    }
    // Behind the walls: on through the crawlway while you are in it, and through hatches that stand open.
    const on = (k, a0, a1, y0, y1) => { const [u, v] = NEXT[k], ax = k > 1, at = ax ? cam.z : cam.x, pl = ((ax ? j : i) + (k & 1)) * RS, base = (ax ? i : j) * RS; if ((ax ? j - cj : i - ci) * (u + v) < 0) return; const q = Math.abs(at - pl) < .5 && depth === 0 ? r : rectOf(ax, pl, base + a0, base + a1, y0, y1); if (!q) return; const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) go(i + u, j + v, c, depth + 1); };
    if (cam.inside && !start) { const b = crawlAt(i, j); if (b) for (let k = 0; k < 8; k++) if (has(b, LINK, k)) on(k >> 1, ...LANE[k & 1], FLOOR, ROOF); }
    if (deck.ajar.size) for (const { h, k } of hatchesAt(i, j)) if (!h.inner && deck.ajar.has(h.name)) on(k, ...HOLE);
  };
  go(ci, cj, rect, 0);
  for (const v of out) { const x = v.s.i * RS + 3, z = v.s.j * RS + 3; v.d = Math.hypot(Math.max(Math.abs(cam.x - x) - 3, 0), Math.max(Math.abs(cam.z - z) - 3, 0)); }
  out.sort((a, b) => a.d - b.d); return out; // nearest first, so walls hide what is behind them before it is shaded
}

// Which rooms exist, and which can be seen.
import * as W from './world.js';
import { mod, clamp } from './maths.js';
import { cam, G, grid, slots, slotOf } from './state.js';
import { resetDoors, doorGap } from './doors.js';
import { wetRoom } from './water.js';
import { shapeOf } from './raycast.js';
import { loadRoom, dropRoom, markDirty } from './objects.js';

const { RS, VR, VY, NX, NZ, FR } = W;

// ============================================================ streaming rooms
let worker = null;
export function startWorker() {
  try {
    worker = new Worker(new URL('./world.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => grid.inbox.push(e.data);
    worker.onerror = () => { worker = null; const p = [...grid.pending]; grid.pending.clear(); p.forEach(k => request(...k.split(',').map(Number))); };
  } catch { worker = null; }
}
export function request(i, j) {
  const k = i + ',' + j; if (grid.pending.has(k)) return; grid.pending.add(k);
  if (worker) worker.postMessage({ i, j }); else setTimeout(() => grid.inbox.push(W.genRoom(i, j)), 0);
}
export function stream(max) {
  const n = Math.floor(cam.x / RS) - 3;
  if (n !== grid.i0) { grid.i0 = n; grid.sunRooms = true; G.dev.queue.writeTexture({ texture: G.far }, W.farTable(n), { bytesPerRow: W.FARN * 4 }, [W.FARN, NZ * 5]); for (let i = n; i < n + NX; i++) for (let j = 0; j < NZ; j++) { const s = slotOf(i, j); if (s.i !== i) { if (s.ready) dropRoom(s.i, s.j); s.i = i; s.j = j; s.ready = false; request(i, j); } } }
  while (max-- > 0 && grid.inbox.length) {
    const r = grid.inbox.shift(), id = mod(r.i, NX) + r.j * NX, s = slots[id], q = G.dev.queue; grid.pending.delete(r.i + ',' + r.j); if (s.i !== r.i) continue;
    q.writeBuffer(G.vb, id * W.MAXV * W.STRIDE, r.vb); q.writeBuffer(G.ib, id * W.MAXI * 2, r.ib);
    q.writeTexture({ texture: G.vox, origin: [mod(r.i, NX) * VR, 0, r.j * VR] }, r.vox, { bytesPerRow: VR * 4, rowsPerImage: VY }, [VR, VY, VR]);
    q.writeTexture({ texture: G.field, origin: [mod(r.i, NX) * FR, r.j * FR] }, r.field, { bytesPerRow: FR * 4 }, [FR, FR]);
    s.ready = true; s.ni = r.ni; s.nFar = r.nFar; s.wet = r.wet; s.gloss = r.gloss; s.shape = shapeOf(r); s.field = new Uint8Array(r.field); wetRoom(s); s.vox = new Uint8Array(r.vox); s.base = new Uint8Array(r.base); s.lamp = r.lamp; s.age = [0, 0, 0, 0]; resetDoors(id, r.i, r.j); if (loadRoom(s, r.objs)) markDirty(s); if (r.j > 1) grid.sunRooms = true;
  }
}

// ============================================================ portal culling: only rooms seen through a chain of open doorways
export const vis = [];
// Also used for mirrors: then the search starts in the mirror's room, inside the mirror's outline.
export function cull(vp, out = vis, start = null, rect = [-1, -1, 1, 1]) {
  out.length = 0; const [ci, cj] = start ?? [Math.floor(cam.x / RS), clamp(Math.floor(cam.z / RS), 0, NZ - 1)], seen = new Set(), path = [];
  const rectOf = (ax, pl, a, b, y0, y1) => { // clip the doorway to the near plane, then take its screen rectangle
    let P = [[a, y0], [b, y0], [b, y1], [a, y1]].map(([s, y]) => { const x = ax ? s : pl, z = ax ? pl : s; return [vp[0] * x + vp[4] * y + vp[8] * z + vp[12], vp[1] * x + vp[5] * y + vp[9] * z + vp[13], vp[3] * x + vp[7] * y + vp[11] * z + vp[15]]; });
    const o = []; P.forEach((p, k) => { const q = P[(k + 1) % 4], pi = p[2] > .05, qi = q[2] > .05; if (pi) o.push(p); if (pi !== qi) { const t = (.05 - p[2]) / (q[2] - p[2]); o.push(p.map((v, e) => v + (q[e] - v) * t)); } });
    if (!o.length) return null; const r = [9, 9, -9, -9]; for (const [x, y, w] of o) { r[0] = Math.min(r[0], x / w); r[1] = Math.min(r[1], y / w); r[2] = Math.max(r[2], x / w); r[3] = Math.max(r[3], y / w); } return r;
  };
  const go = (i, j, r, depth) => {
    const k = i + j * 1e5; if (i < grid.i0 || i >= grid.i0 + NX || j < 0 || j >= NZ || path.includes(k)) return;
    if (!seen.has(k)) { seen.add(k); if (slotOf(i, j).ready) out.push({ id: mod(i, NX) + j * NX, s: slotOf(i, j) }); } if (depth > 7) return;
    path.push(k);
    for (const [ax, di, type, pl] of [[0, -1, W.edgeX(i, j), i * RS], [0, 1, W.edgeX(i + 1, j), i * RS + RS], [1, -1, W.edgeZ(i, j), j * RS], [1, 1, W.edgeZ(i, j + 1), j * RS + RS]]) {
      if (type !== W.DOOR && type !== W.ARCH) continue; let o = W.OPEN[type]; const base = (ax ? i : j) * RS, inside = Math.abs((ax ? cam.z : cam.x) - pl - .12) < .45 && depth === 0 && !start;
      // A shut door hides everything behind it. The margin allows for looking through a narrow gap at an angle.
      const gap = doorGap(ax ? 2 : 0, ax || di < 0 ? i : i + 1, ax && di > 0 ? j + 1 : j); if (gap === 0) continue; if (gap != null) { const w = Math.min(.75, gap + .15); o = [3 - w, 3 + w, o[2], o[3]]; }
      const q = inside ? r : rectOf(ax, pl, base + o[0], base + o[1], o[2], o[3]); if (!q) continue;
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) go(ax ? i : i + di, ax ? j + di : j, c, depth + 1);
    }
    path.pop();
  };
  go(ci, cj, rect, 0);
  for (const v of out) { const x = v.s.i * RS + 3, z = v.s.j * RS + 3; v.d = Math.hypot(Math.max(Math.abs(cam.x - x) - 3, 0), Math.max(Math.abs(cam.z - z) - 3, 0)); }
  out.sort((a, b) => a.d - b.d); return out; // nearest first, so walls hide what is behind them before it is shaded
}
export const restartWorker = () => { grid.pending.clear(); grid.inbox = []; worker?.terminate(); startWorker(); };

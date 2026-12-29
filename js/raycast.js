// Exact hits: a ray against the very triangles that are drawn, so marks sit on what you see and every hit knows its surface.
// Triangles are tested in runs of 32 behind one box per run (made by the worker), so a ray looks at a few hundred of them.
import * as W from './world.js';
import { bounds, RUN } from './mesh.js';
import { KINDS } from './props.js';
import { pages, G } from './state.js';
import { deck } from './deck.js';
import { live, partRow, partMoves } from './objects.js';
import { doors } from './doors.js';

const { RS } = W, U = 8 / 32767, WORDS = W.STRIDE / 2;     // vertex positions: 16-bit steps of 0.24 mm
export const shapeOf = m => ({ v: new Int16Array(m.vb), b: new Uint8Array(m.vb), ix: new Uint16Array(m.ib), sf: m.sf, box: m.box, first: 0, n: m.ni });
const parts = new WeakMap(); // shapes of the instanced meshes, made when first hit
function partShape([first, n]) { let M = parts.get(G.meshes); if (!M) parts.set(G.meshes, M = new Map([['all', shapeOf(G.meshes)]])); let s = M.get(first); if (!s) M.set(first, s = { ...M.get('all'), first, n, box: bounds(G.meshes.vb, G.meshes.ib, first, n) }); return s; }

export const extra = [];   // more things a ray can meet: f(origin, direction, best distance) returns a hit or null. See glass.js
let tri = 0; // the triangle the last call to cast() ended on
function cast(S, ox, oy, oz, dx, dy, dz, best) { // origin and direction in mesh units; returns the distance in metres, or best
  const { v, ix, box, first, n } = S, ax = 1 / (dx || 1e-9), ay = 1 / (dy || 1e-9), az = 1 / (dz || 1e-9);
  for (let r = 0, q = 0; r < n; r += RUN * 3, q += 6) {
    let a = (box[q] - ox) * ax, b = (box[q + 3] - ox) * ax, t0 = Math.min(a, b), t1 = Math.max(a, b); a = (box[q + 1] - oy) * ay; b = (box[q + 4] - oy) * ay; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); a = (box[q + 2] - oz) * az; b = (box[q + 5] - oz) * az; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1 || t1 < 0 || t0 > best) continue;
    for (let k = first + r, e = first + Math.min(n, r + RUN * 3); k < e; k += 3) {
      const i = ix[k] * WORDS, j = ix[k + 1] * WORDS, l = ix[k + 2] * WORDS, x = v[i], y = v[i + 1], z = v[i + 2], ex = v[j] - x, ey = v[j + 1] - y, ez = v[j + 2] - z, fx = v[l] - x, fy = v[l + 1] - y, fz = v[l + 2] - z;
      const px = dy * fz - dz * fy, py = dz * fx - dx * fz, pz = dx * fy - dy * fx, det = ex * px + ey * py + ez * pz; if (det < 1e-3) continue;   // edge on, or seen from behind
      const sx = ox - x, sy = oy - y, sz = oz - z, u = sx * px + sy * py + sz * pz; if (u < 0 || u > det) continue;
      const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, w = dx * qx + dy * qy + dz * qz; if (w < 0 || u + w > det) continue;
      const t = (fx * qx + fy * qy + fz * qz) / det; if (t > 0 && t < best) { best = t; tri = k; }
    }
  }
  return best;
}
// Where a moving part is now: [x, y, z, cos, sin], or null once it is gone. `at` is what a hit stores to remember the part.
const P = [0, 0, 0, 1, 0];
export function poseOf(at) {
  if (at.door) { const d = at.door, m = (at.h ? 1 : -1) * d.s; if (!d.has || d.i !== at.i || d.j !== at.j) return null; P[0] = d.i * RS + (d.ax ? m : 0); P[1] = (d.d - deck.d) * 4; P[2] = d.j * RS + (d.ax ? 0 : m); P[3] = 1; P[4] = 0; return P; }
  if (!at.o.alive) { const o = live.find(o => o.id === at.o.id); if (!o) return null; at.o = o; } return partRow(at.o, at.k, P);
}
export function raycast(o, d, far = 60) { // o, d: world space, d of length 1. Returns null or { t, p, n, surface, colour, at, shape, i, j }
  let best = far, S = null, hit = 0, at = null, room = null;
  for (const s of pages) { if (!s.ready || s.out) continue; const x = o[0] - s.i * RS, y = o[1] - (s.d - deck.d) * 4, z = o[2] - s.j * RS;
    let t0 = 0, t1 = best; for (const [q, w, a, b] of [[x, d[0], -.4, RS + .4], [z, d[2], -.4, RS + .4]]) { const k = 1 / (w || 1e-9), u = (a - q) * k, v = (b - q) * k; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } if (t0 > t1) continue;
    const t = cast(s.shape, x / U, y / U, z / U, d[0] / U, d[1] / U, d[2] / U, best); if (t < best) { best = t; S = s.shape; hit = tri; room = s; } }
  const part = (shape, m, where) => { const x = o[0] - m[0], z = o[2] - m[2], c = m[3], s = m[4], t = cast(shape, (c * x - s * z) / U, (o[1] - m[1]) / U, (s * x + c * z) / U, (c * d[0] - s * d[2]) / U, d[1] / U, (s * d[0] + c * d[2]) / U, best); if (t < best) { best = t; S = shape; hit = tri; at = where; } };
  const near = (x, y, z, r) => { const a = x - o[0], b = y - o[1], c = z - o[2], t = a * d[0] + b * d[1] + c * d[2]; return t > -r && t < best + r && a * a + b * b + c * c - t * t < r * r; };
  for (const e of doors) if (e.has && pages[e.id].ready && near(e.i * RS + (e.ax ? 3 : 0), 1.5 + (e.d - deck.d) * 4, e.j * RS + (e.ax ? 0 : 3), 2.2)) for (const h of [0, 1]) { const a = { door: e, h, i: e.i, j: e.j }; part(partShape(G.meshes.doors[(e.theme * 2 + e.ax / 2) * 2 + h]), poseOf(a), a); }
  for (const e of live) { const K = KINDS[e.k]; if (!K.parts.length || !near(e.x, e.y + K.h / 2, e.z, Math.hypot(K.hx, K.hz, K.h / 2) + (partMoves(e) ? .7 : .1))) continue; K.parts.forEach((q, k) => { if (q.inside && !e.t || q.lit !== undefined && q.lit !== !!e.lit) return; const a = { o: e, k }; part(partShape(G.meshes.props[q.mesh]), poseOf(a), a); }); }
  for (const f of extra) { const h = f(o, d, best); if (h) return { ...h, i: Math.floor(h.p[0] / RS), j: Math.floor(h.p[2] / RS) }; }   // so far only panes, which are always nearest when they are hit at all
  if (!S) return null;
  const { v, b, ix } = S, i = ix[hit] * WORDS, j = ix[hit + 1] * WORDS, l = ix[hit + 2] * WORDS, e = [0, 1, 2].map(k => v[j + k] - v[i + k]), f = [0, 1, 2].map(k => v[l + k] - v[i + k]);
  let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const len = Math.hypot(...n); n = n.map(x => x / len); const local = n; if (at) { const m = poseOf(at); n = [m[3] * n[0] + m[4] * n[2], n[1], m[3] * n[2] - m[4] * n[0]]; }
  const p = o.map((x, k) => x + d[k] * best), c = i * 2 + 12, tint = at?.o?.tint; return { t: best, p, n, local, surface: S.sf[ix[hit]], colour: [0, 1, 2].map(k => Math.min(1, b[c + k] / 255 * (tint?.[k] ?? 1))), at, shape: S, i: Math.floor(p[0] / RS), j: Math.floor(p[2] / RS), room };
}
// Every triangle of a shape that comes within r of a point (mesh space, metres): f(ax, ay, az, bx, ...).
export function around(S, x, y, z, r, f) {
  const { v, ix, sf, box, first, n } = S; x /= U; y /= U; z /= U; r /= U;
  for (let k = 0, q = 0; k < n; k += RUN * 3, q += 6) { if (box[q] > x + r || box[q + 3] < x - r || box[q + 1] > y + r || box[q + 4] < y - r || box[q + 2] > z + r || box[q + 5] < z - r) continue;
    for (let t = first + k, e = first + Math.min(n, k + RUN * 3); t < e; t += 3) { const a = ix[t] * WORDS, b = ix[t + 1] * WORDS, c = ix[t + 2] * WORDS;
      if (Math.min(v[a], v[b], v[c]) > x + r || Math.max(v[a], v[b], v[c]) < x - r || Math.min(v[a + 1], v[b + 1], v[c + 1]) > y + r || Math.max(v[a + 1], v[b + 1], v[c + 1]) < y - r || Math.min(v[a + 2], v[b + 2], v[c + 2]) > z + r || Math.max(v[a + 2], v[b + 2], v[c + 2]) < z - r) continue;
      if (f([v[a] * U, v[a + 1] * U, v[a + 2] * U], [v[b] * U, v[b + 1] * U, v[b + 2] * U], [v[c] * U, v[c + 1] * U, v[c + 2] * U], sf[ix[t]]) === false) return; } }
}

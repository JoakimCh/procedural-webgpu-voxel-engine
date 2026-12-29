// Bullet holes and dents. A mark is cut out of the triangles it lies on, so it wraps edges and never hangs in the air, and a
// surface without marks costs nothing. They are drawn over the picture with their own colour.
import { FX } from './config.js';
import { MARKS } from './surfaces.js';
import { G } from './state.js';
import { deck } from './deck.js';
import { around, poseOf } from './raycast.js';

const N = FX.marks, V = FX.verts, FL = 9;   // floats per vertex: position, uv, layer, normal
const world = new Float32Array(N * V * FL), local = new Float32Array(N * V * 6);
export const marks = Array.from({ length: N }, () => ({ n: 0, i: 0, j: 0, at: null, pose: [0, 0, 0, 0, 0], hidden: false }));
let next = 0; export const marksInfo = { count: 0, drawn: 0 };

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
// Cut polygon P (points [u, v, xyz]) by the side s * P[axis] <= 1.
function clip(P, axis, s) { const out = []; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], da = 1 - s * a[axis], db = 1 - s * b[axis]; if (da >= 0) out.push(a); if (da * db < 0) { const t = da / (da - db); out.push(a.map((x, e) => x + (b[e] - x) * t)); } } return out; }

export function addMark(e) {
  const { mark, size = .05 } = e.answer; if (!mark || !G.pMark || !e.shape) return; const layer = MARKS.indexOf(mark), r = size * (.85 + .3 * Math.random());
  const id = next, m = marks[id]; next = (next + 1) % N; if (!m.n) marksInfo.count++;
  // Texture axes: v points up on walls, because the marks are painted as if lit from above. A little tilt and a mirror flip hide the repeats.
  const n = e.local, pose = e.at ? poseOf(e.at) : null, up = Math.abs(n[1]) > .9 ? [0, 0, 1] : [0, 1, 0], t0 = unit(cross(up, n)), b0 = cross(n, t0), q = (Math.random() - .5) * .8, c = Math.cos(q), s = Math.sin(q), flip = Math.random() < .5 ? -1 : 1;
  const T = t0.map((x, k) => (x * c + b0[k] * s) * flip), B = b0.map((x, k) => x * c - t0[k] * s), slot = e.room;
  let O; if (pose) { const x = e.p[0] - pose[0], z = e.p[2] - pose[2]; O = [pose[3] * x - pose[4] * z, e.p[1] - pose[1], pose[4] * x + pose[3] * z]; } else O = [e.p[0] - slot.i * 6, e.p[1] - (slot.d - deck.d) * 4, e.p[2] - slot.j * 6];
  let w = 0; const deep = Math.max(.012, r * .4), offs = pose ? [0, 0, 0] : [slot.i * 6, (slot.d - deck.d) * 4, slot.j * 6];
  around(e.shape, ...O, r * 1.45, (a, b, c3, surface) => {
    if (surface !== e.shot) return; const fn = unit(cross(b.map((x, k) => x - a[k]), c3.map((x, k) => x - a[k]))); if (dot(fn, n) < .4) return;
    let P = [a, b, c3].map(p => { const d = p.map((x, k) => x - O[k]); return [dot(d, T) / r, dot(d, B) / r, ...p]; }); if (Math.abs(dot(a.map((x, k) => x - O[k]), fn)) > deep) return;
    for (const [ax, sd] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { P = clip(P, ax, sd); if (P.length < 3) return; }
    for (let k = 2; k < P.length; k++) { if (w + 3 > V) return false; for (const p of [P[0], P[k - 1], P[k]]) { const o = (id * V + w) * FL, l = (id * V + w++) * 6; for (let x = 0; x < 3; x++) { world[o + 6 + x] = local[l + 3 + x] = fn[x]; local[l + x] = p[2 + x] + fn[x] * .0008; world[o + x] = local[l + x] + offs[x]; } world[o + 3] = p[0] * .5 + .5; world[o + 4] = .5 - p[1] * .5; world[o + 5] = layer; } }
  });
  world.fill(0, (id * V + w) * FL, (id + 1) * V * FL);   // what is left of the slot draws nothing
  Object.assign(m, { n: w, i: e.i, j: e.j, at: e.at, hidden: false }); m.pose[3] = 9; if (!e.at) send(id); else follow(m, id);
}
const send = id => G.dev.queue.writeBuffer(G.markV, id * V * FL * 4, world, id * V * FL, V * FL);
function follow(m, id) { // a mark on something that moves goes with it
  const p = poseOf(m.at); m.hidden = !p; if (!p) return; let same = true; for (let k = 0; k < 5; k++) if (p[k] !== m.pose[k]) { m.pose[k] = p[k]; same = false; } if (same) return;
  m.i = Math.floor(p[0] / 6); m.j = Math.floor(p[2] / 6); if (m.at.door) { m.i = m.at.i; m.j = m.at.j; }
  for (let k = id * V, e = k + m.n; k < e; k++) { const l = k * 6, x = local[l], z = local[l + 2], nx = local[l + 3], nz = local[l + 5], o = k * FL; world[o] = p[0] + p[3] * x + p[4] * z; world[o + 1] = p[1] + local[l + 1]; world[o + 2] = p[2] + p[3] * z - p[4] * x; world[o + 6] = p[3] * nx + p[4] * nz; world[o + 8] = p[3] * nz - p[4] * nx; } send(id);
}
export function moveMarks() { if (marksInfo.count) marks.forEach((m, id) => { if (m.n && m.at) follow(m, id); }); }
export function shiftMarks(y) { if (marksInfo.count) marks.forEach((m, id) => { if (!m.n || m.at) return; for (let k = id * V * FL + 1, e = k + m.n * FL; k < e; k += FL) world[k] += y; send(id); }); }   // you are on another deck now: heights count from its floor
export function clearMarks() { for (const m of marks) { m.n = 0; m.at = null; } marksInfo.count = 0; next = 0; }

export function drawMarks(p, vis) { // neighbours in the ring go out as one draw call
  if (!marksInfo.count || !G.pMark) return; marksInfo.drawn = 0; let from = -1, bound = false;
  const seen = m => m.n && !m.hidden && vis.some(v => v.s.i === m.i && v.s.j === m.j || m.at && Math.abs(v.s.i - m.i) + Math.abs(v.s.j - m.j) < 2);
  for (let k = 0; k <= N; k++) { const on = k < N && seen(marks[k]); if (on) { marksInfo.drawn++; if (from < 0) from = k; } else if (from >= 0) { if (!bound) { bound = true; p.setPipeline(G.pMark); p.setBindGroup(1, G.bgMark); p.setVertexBuffer(0, G.markV); } p.draw((k - from) * V, 1, from * V); from = -1; } }
}

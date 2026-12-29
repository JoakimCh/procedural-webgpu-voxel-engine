// Living and climbing things are drawn from a few simple shapes, each part placed at any angle. All parts of one shape are one
// draw call, however many creatures there are. Rooms and furniture turn only about the vertical, so they have their own, cheaper way.
import { G } from './state.js';

export const BALL = 0, BOX = 1, LIMB = 2, WING = 3, SHADE = 4;          // SHADE: the soft dark spot under a body
const FL = 12, MAX = 1400, KINDS = 5;
const F = new Float32Array(MAX * FL), C = new Uint32Array(F.buffer), kind = new Uint8Array(MAX), sorted = new Float32Array(MAX * FL), sortedC = new Uint32Array(sorted.buffer);
let n = 0; const first = [0, 0, 0, 0, 0], count = [0, 0, 0, 0, 0]; export const bodiesInfo = { get parts() { return n; }, tris: 0 };

// ============================================================ the shapes: position and normal, size 1
function shapes() {
  const v = [], range = [], start = () => v.length / 6, tri = (...ps) => { for (const [p, m] of ps) v.push(...p, ...m); }, done = s => range.push([s, start() - s]);
  { const s = start(), W = 10, H = 7, at = (a, b) => { const t = b / H * Math.PI, u = a / W * Math.PI * 2, p = [Math.sin(t) * Math.cos(u), Math.cos(t), Math.sin(t) * Math.sin(u)]; return [p, p]; }; for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) { const A = at(a, b), B = at(a + 1, b), D = at(a, b + 1), E = at(a + 1, b + 1); if (b) tri(A, B, E); if (b < H - 1) tri(A, E, D); } done(s); }
  { const s = start(), k = .86; for (let a = 0; a < 3; a++) for (const e of [-1, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3, at = (x, y, z) => { const p = [0, 0, 0]; p[a] = e * z; p[b] = x; p[c] = y; return p; }, q = [[-k, -k], [k, -k], [k, k], [-k, k]].map(([x, y]) => at(x, y, 1)), m = at(0, 0, 1), o = e > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; tri(...o.map(i => [q[i], m]));
      for (const f of [-1, 1]) { const g = [0, 0, 0], h = (u, z) => { const p = [0, 0, 0]; p[a] = e * (z ? k : 1); p[b] = f * (z ? 1 : k); p[c] = u * k; return p; }; g[a] = e * .7071; g[b] = f * .7071; const r = [h(-1, 0), h(-1, 1), h(1, 1), h(1, 0)], w = e * f > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; tri(...w.map(i => [r[i], g])); } } done(s); }
  { const s = start(), W = 7, at = (a, y) => { const u = a / W * Math.PI * 2; return [[Math.cos(u), y, Math.sin(u)], [Math.cos(u), 0, Math.sin(u)]]; }; for (let a = 0; a < W; a++) { const A = at(a, 1), B = at(a + 1, 1), D = at(a, -1), E = at(a + 1, -1); tri(A, B, E); tri(A, E, D); for (const [y, p, q] of [[1, B, A], [-1, D, E]]) tri([[0, y * 1.0, 0], [0, y, 0]], [p[0], [0, y, 0]], [q[0], [0, y, 0]]); } done(s); }
  { const s = start(), P = [[0, 0, -.25], [.55, 0, -.75], [1, 0, -.35], [.9, 0, .45], [.45, 0, .8], [0, 0, .25]]; for (const e of [1, -1]) for (let k = 1; k < P.length - 1; k++) { const t = [P[0], P[k], P[k + 1]].map(p => [p, [0, e, 0]]); tri(...(e > 0 ? [t[0], t[2], t[1]] : t)); } done(s); }
  { const s = start(), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [[x, 0, z], [0, 1, 0]]); tri(q[0], q[2], q[1]); tri(q[0], q[3], q[2]); done(s); }
  return { v: new Float32Array(v), range };
}
const S = shapes();
// So a mistake in the winding cannot hide a face: every triangle must face the way its normals do.
for (let k = 0; k < S.v.length; k += 18) { const a = S.v.subarray(k, k + 18), e = [0, 1, 2].map(i => a[6 + i] - a[i]), f = [0, 1, 2].map(i => a[12 + i] - a[i]), c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], m = [0, 1, 2].map(i => a[3 + i] + a[9 + i] + a[15 + i]); if (c[0] * m[0] + c[1] * m[1] + c[2] * m[2] < 0) for (let i = 0; i < 6; i++) { const t = a[6 + i]; a[6 + i] = a[12 + i]; a[12 + i] = t; } }

// ============================================================ filling them in
export const clearBodies = () => { n = 0; };
const pack = (c, glow) => (Math.min(255, c[0] * 255) | Math.min(255, c[1] * 255) << 8 | Math.min(255, c[2] * 255) << 16 | Math.min(255, glow * 255) << 24) >>> 0;
// p: middle, q: turn (quaternion), half sizes, colour, glow 0..1, taper: how wide a limb's far end is.
export function part(k, p, q, sx, sy, sz, c, glow = 0, taper = 1) {
  if (n >= MAX) return; const o = n * FL; kind[n++] = k; F[o] = p[0]; F[o + 1] = p[1]; F[o + 2] = p[2]; F[o + 3] = taper; F[o + 4] = q[0]; F[o + 5] = q[1]; F[o + 6] = q[2]; F[o + 7] = q[3]; F[o + 8] = sx; F[o + 9] = sy; F[o + 10] = sz; C[o + 11] = pack(c, glow);
}
const Q = [0, 0, 0, 1];
export function limb(a, b, r, c, taper = 1, glow = 0) { // from a to b
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = Math.hypot(x, y, z) || 1e-6, w = 1 + y / l; if (w < 1e-4) { Q[0] = 1; Q[1] = Q[2] = Q[3] = 0; } else { const k = 1 / Math.sqrt(2 * w); Q[0] = z / l * k; Q[1] = 0; Q[2] = -x / l * k; Q[3] = w * k; }
  part(LIMB, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], Q, r, l / 2, r, c, glow, taper);
}
export function quat(X, Y, Z, out = [0, 0, 0, 1]) { // the turn that takes x, y, z to these three directions
  const t = X[0] + Y[1] + Z[2]; let s; if (t > 0) { s = Math.sqrt(t + 1) * 2; out[3] = s / 4; out[0] = (Y[2] - Z[1]) / s; out[1] = (Z[0] - X[2]) / s; out[2] = (X[1] - Y[0]) / s; }
  else if (X[0] > Y[1] && X[0] > Z[2]) { s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2; out[3] = (Y[2] - Z[1]) / s; out[0] = s / 4; out[1] = (Y[0] + X[1]) / s; out[2] = (Z[0] + X[2]) / s; }
  else if (Y[1] > Z[2]) { s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2; out[3] = (Z[0] - X[2]) / s; out[0] = (Y[0] + X[1]) / s; out[1] = s / 4; out[2] = (Z[1] + Y[2]) / s; }
  else { s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2; out[3] = (X[1] - Y[0]) / s; out[0] = (Z[0] + X[2]) / s; out[1] = (Z[1] + Y[2]) / s; out[2] = s / 4; } return out;
}

// ============================================================ GPU
export function makeBodies(buf, USE) { G.shapeV = buf(S.v.byteLength, USE.VERTEX | USE.COPY_DST); G.dev.queue.writeBuffer(G.shapeV, 0, S.v); G.bodies = buf(MAX * FL * 4, USE.VERTEX | USE.COPY_DST); }
export const LAYOUT = [{ arrayStride: 24, attributes: [0, 1].map(k => ({ shaderLocation: k, offset: k * 12, format: 'float32x3' })) }, { arrayStride: FL * 4, stepMode: 'instance', attributes: [['float32x4', 0], ['float32x4', 16], ['float32x3', 32], ['unorm8x4', 44]].map(([format, offset], k) => ({ shaderLocation: k + 2, offset, format })) }];
export function sendBodies() { // sorted by shape, once a frame
  if (!n || !G.bodies) return; count.fill(0); for (let k = 0; k < n; k++) count[kind[k]]++; let s = 0; for (let k = 0; k < KINDS; k++) { first[k] = s; s += count[k]; } const at = [...first];
  for (let k = 0; k < n; k++) { const o = k * FL, w = at[kind[k]]++ * FL; for (let e = 0; e < 11; e++) sorted[w + e] = F[o + e]; sortedC[w + 11] = C[o + 11]; } G.dev.queue.writeBuffer(G.bodies, 0, sorted, 0, n * FL);
}
// The parts the flashlight can reach, as a text that changes when one moves: its shadow map is only drawn again when something in it did.
export function bodiesNear(p, f) { let c = 0, sum = 0; for (let k = 0; k < n; k++) { if (kind[k] === SHADE) continue; const o = k * FL, x = F[o] - p[0], y = F[o + 1] - p[1], z = F[o + 2] - p[2], d = Math.hypot(x, y, z); if (d > 14 || x * f[0] + y * f[1] + z * f[2] < d * .75) continue; c++; sum += (x + p[0]) * 3.1 + (y + p[1]) * 7.3 + (z + p[2]) * 5.7; } return '|' + c + ',' + sum.toFixed(2); }
export function drawBodiesFlat(p) { if (!n || !G.pBodyFlash) return; p.setVertexBuffer(0, G.shapeV); p.setVertexBuffer(1, G.bodies); p.setPipeline(G.pBodyFlash); for (let k = 0; k < SHADE; k++) if (count[k]) p.draw(S.range[k][1], count[k], S.range[k][0], first[k]); }   // into the flashlight's shadow map
export function drawBodies(p) {
  bodiesInfo.tris = 0; if (!n || !G.pBody) return; p.setVertexBuffer(0, G.shapeV); p.setVertexBuffer(1, G.bodies); p.setPipeline(G.pBody);
  for (let k = 0; k < KINDS; k++) if (count[k]) { if (k === SHADE) p.setPipeline(G.pShade); p.draw(S.range[k][1], count[k], S.range[k][0], first[k]); bodiesInfo.tris += S.range[k][1] / 3 * count[k]; }
}

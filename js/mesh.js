// Mesh builder, shared by rooms, doors and movable objects. Pure maths, no GPU.
import { SURF } from './surfaces.js';

export const STRIDE = 20;                 // bytes per vertex
export const MAXV = 24000, MAXI = 46000;  // budget per room in the shared buffers
export const RUN = 32;                    // triangles per box, see raycast.js
// materials: texture layers, then special cases
export const MAT = { paint: 0, rust: 1, tread: 2, tile: 3, wood: 4, conc: 5, leaf: 6, cloth: 7, china: 8, board: 9, glow: 15 };
// What each texture is made of, unless the mesh says otherwise with as().
const MADE = { 0: SURF.metal, 1: SURF.metal, 2: SURF.metal, 3: SURF.tile, 4: SURF.wood, 5: SURF.concrete, 6: SURF.plant, 7: SURF.soft, 8: SURF.tile, 9: SURF.wood, 15: SURF.glass };

// One box per RUN triangles, in vertex units: [min xyz, max xyz].
export function bounds(vb, ib, first, n) {
  const v = new Int16Array(vb), ix = new Uint16Array(ib), out = new Int16Array(Math.ceil(n / 3 / RUN) * 6);
  for (let q = 0, r = 0; r < n; r += RUN * 3, q += 6) { out.fill(32767, q, q + 3); out.fill(-32767, q + 3, q + 6); for (let k = first + r, e = first + Math.min(n, r + RUN * 3); k < e; k++) for (let a = 0, w = ix[k] * STRIDE / 2; a < 3; a++) { if (v[w + a] < out[q + a]) out[q + a] = v[w + a]; if (v[w + a] > out[q + 3 + a]) out[q + 3 + a] = v[w + a]; } }
  return out;
}

// Mesh builder. Index order is the LOD and the draw order: near things, then floor/ceiling, then wall backs, then
// fine detail. Drawing only the first part of the buffer drops the detail, so distant rooms cost no extra memory.
export function mesher(stamp) {
  const P = [], N = [], C = [], UV = [], M = [], SW = [], SF = [], parts = [[], [], [], []]; let I = parts[0];
  const use = k => { I = parts[k]; }, into = (k, f) => { const o = I; I = parts[k]; f(); I = o; };
  let made = null; const as = (surface, f) => { const o = made; made = surface; f(); made = o; };
  const vert = (p, n, c, u, v, m, ao = 1, sw = 0) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(c[0], c[1], c[2], ao); UV.push(u, v); M.push(m); SW.push(sw); SF.push(made ?? MADE[m]); return M.length - 1; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  // Same tangent rule as the vertex shader, so no tangents are stored.
  let ou = 0, ov = 0; // texture offset, so neighbouring panels do not share paint chips
  const poly = (ps, n, m, c, ao = 1) => {
    const t = Math.abs(n[1]) > .9 ? [1, 0, 0] : norm(cross([0, 1, 0], n)), b = cross(n, t);
    const f = dot(cross(sub(ps[1], ps[0]), sub(ps[2], ps[0])), n) < 0, s = M.length;
    for (const p of ps) vert(p, n, c, dot(p, t) / 2 + ou, dot(p, b) / 2 + ov, m, ao);
    for (let k = 2; k < ps.length; k++) f ? I.push(s, s + k, s + k - 1) : I.push(s, s + k - 1, s + k);
  };
  // Box with real bevelled edges; `skip` drops faces nobody can see ('x-','y+',...).
  const box = (a, b, m, c, bev = .02, { skip = '', solid = false, ao = 1 } = {}) => {
    const at = (s, ins) => [0, 1, 2].map(k => s[k] > 0 ? b[k] - ins[k] : a[k] + ins[k]);
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
      if (skip.includes('xyz'[k] + (s < 0 ? '-' : '+'))) continue;
      const u = (k + 1) % 3, v = (k + 2) % 3, n = [0, 0, 0], ins = [bev, bev, bev]; n[k] = s; ins[k] = 0;
      poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => { const e = [0, 0, 0]; e[k] = s; e[u] = q[0]; e[v] = q[1]; return at(e, ins); }), n, m, c, ao);
    }
    if (bev > 0) {
      for (let k = 0; k < 3; k++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
        const u = (k + 1) % 3, v = (k + 2) % 3;
        if (skip.includes('xyz'[u] + (s < 0 ? '-' : '+')) || skip.includes('xyz'[v] + (t < 0 ? '-' : '+'))) continue;
        const e = w => { const q = [0, 0, 0]; q[k] = w; q[u] = s; q[v] = t; return q; }, i1 = [bev, bev, bev], i2 = [bev, bev, bev]; i1[u] = 0; i2[v] = 0;
        const n = [0, 0, 0]; n[u] = s; n[v] = t;
        poly([at(e(-1), i1), at(e(1), i1), at(e(1), i2), at(e(-1), i2)], norm(n), m, c.map(x => Math.min(1, x * 1.12)), ao);
      }
    }
    if (bev > .012) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      if (skip.includes('x' + (x < 0 ? '-' : '+')) || skip.includes('y' + (y < 0 ? '-' : '+')) || skip.includes('z' + (z < 0 ? '-' : '+'))) continue;
      const e = [x, y, z]; poly([at(e, [0, bev, bev]), at(e, [bev, 0, bev]), at(e, [bev, bev, 0])], norm(e), m, c, ao);
    }
    if (solid) stamp(a, b, c);
  };
  const tube = (pts, r, seg, m, c, sw = 0) => {
    let prev = -1, len = 0;
    pts.forEach((p, q) => {
      const d = norm(sub(pts[Math.min(q + 1, pts.length - 1)], pts[Math.max(q - 1, 0)]));
      const s = norm(cross(Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0], d)), t = cross(d, s), st = M.length;
      if (q) len += Math.hypot(...sub(p, pts[q - 1]));
      for (let k = 0; k <= seg; k++) {
        const an = k / seg * Math.PI * 2, n = [0, 1, 2].map(e => s[e] * Math.cos(an) + t[e] * Math.sin(an));
        vert(p.map((x, e) => x + n[e] * r), n, c, k / seg * .25, len / 2, m, 1, sw * Math.sin(q / (pts.length - 1) * Math.PI));
      }
      if (q) for (let k = 0; k < seg; k++) { const a = prev + k, b = st + k; I.push(a, a + 1, b, b, a + 1, b + 1); }
      prev = st;
    });
  };
  // Leaf: an arched, tapered blade. Both sides are emitted so the whole room can cull back faces.
  const blade = (p, an, len, w, up, c, droop) => {
    const dx = Math.cos(an), dz = Math.sin(an), S = 4, rows = [];
    for (let k = 0; k <= S; k++) { const t = k / S, o = len * t * (1 - .25 * t); rows.push([p[0] + dx * o, p[1] + up * t - droop * t * t, p[2] + dz * o, w * Math.sin(Math.PI * Math.min(.98, t * .8 + .16)), t]); }
    for (const f of [1, -1]) {
      const s = M.length;
      for (const [x, y, z, ww, t] of rows) for (const e of [-1, 1]) vert([x - dz * ww * e, y, z + dx * ww * e], norm([dx * .5 * (t - .4) - dz * e * .35, f, dz * .5 * (t - .4) + dx * e * .35]), c.map(v => v * (.55 + .6 * t)), e * .1, t * .5, MAT.leaf, .5 + .5 * t, t);
      for (let k = 0; k < S; k++) { const a = s + k * 2; f > 0 ? I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3) : I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  };
  const pack = (name, maxV = MAXV, maxI = MAXI) => {
  const I = parts.flat(), nFar = I.length - parts[3].length;
    const nv = M.length, vb = new ArrayBuffer(nv * STRIDE), dv = new DataView(vb), s16 = x => Math.max(-32767, Math.min(32767, Math.round(x * 32767))), s8 = x => Math.max(-127, Math.min(127, Math.round(x * 127)));
    if (nv > maxV || I.length > maxI) throw Error(`${name} over budget: ${nv} verts, ${I.length} indices`);
    for (let k = 0, o = 0; k < nv; k++, o += STRIDE) {
      for (let e = 0; e < 3; e++) { dv.setInt16(o + e * 2, s16(P[k * 3 + e] / 8), true); dv.setInt8(o + 8 + e, s8(N[k * 3 + e])); }
      dv.setInt16(o + 6, s16(SW[k]), true); dv.setInt8(o + 11, M[k]);
      for (let e = 0; e < 4; e++) dv.setUint8(o + 12 + e, Math.max(0, Math.min(255, C[k * 4 + e] * 255)));
      dv.setInt16(o + 16, s16(UV[k * 2] / 8), true); dv.setInt16(o + 18, s16(UV[k * 2 + 1] / 8), true);
    }
    const ib = new Uint16Array(I.length + (I.length & 1)); ib.set(I);
      return { vb, ib: ib.buffer, nv, ni: I.length, nFar, sf: new Uint8Array(SF), box: bounds(vb, ib.buffer, 0, I.length) };
  };
  return { vert, poly, box, tube, blade, as, into, use, pack, shift: (u, v) => { ou = u; ov = v; }, count: () => I.length, size: () => M.length };
}

// WORLD GENERATOR: pure maths, no GPU. Runs in a worker (see bottom), also importable.
// A deck is infinite along x (rooms i) and 4 rooms deep along z (rows j = 0..3).
// Row 0 looks into the giant hall, row 3 looks out into space.
// One room call returns: a merged mesh, its 25 cm voxels, its decay map and its lamp.

export const RS = 6;        // room size, metres
export const VR = 24;       // voxels per room side (25 cm)
export const VY = 16;       // voxels in height (4 m)
export const NX = 7, NZ = 4;// loaded window, in rooms
export const FR = 48;       // decay-map texels per room side
export const STRIDE = 20;   // bytes per vertex
export const MAXV = 14000, MAXI = 30000; // per-room budget in the shared buffers
export const SOLID = 0, DOOR = 1, ARCH = 2, WIN = 3, SHUT = 5; // SHUT: a doorway with a closed door, far table only
// opening shapes: [from, to, bottom, top] in metres along the wall
export const OPEN = { 1: [2.25, 3.75, .25, 2.75], 2: [1, 5, .25, 3.25], 3: [.75, 5.25, .75, 3.25] };
const MAT = { paint: 0, rust: 1, tread: 2, tile: 3, wood: 4, conc: 5, leaf: 6, glow: 15 };

export function H(a, b, c = 0, d = 0) {
  let h = Math.imul(a | 0, 0x9E3779B1) ^ Math.imul(b | 0, 0x85EBCA77) ^ Math.imul(c | 0, 0xC2B2AE3D) ^ Math.imul(d | 0, 0x27D4EB2F);
  h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h = Math.imul(h ^ h >>> 12, 0x297A2D39);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
function noise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z); let u = x - xi, v = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return (H(xi, zi, s) * (1 - u) + H(xi + 1, zi, s) * u) * (1 - v) + (H(xi, zi + 1, s) * (1 - u) + H(xi + 1, zi + 1, s) * u) * v;
}
const fbm = (x, z, s) => noise(x, z, s) * .55 + noise(x * 2.1, z * 2.1, s + 1) * .3 + noise(x * 4.3, z * 4.3, s + 2) * .15;

// Decay at a world position. The shader reads this same map, and plants are planted from it.
export function decay(x, z) {
  const d = fbm(x * .17, z * .17, 11);
  return [
    smooth(.52, .66, d),                                   // water
    smooth(.46, .66, fbm(x * .23 + 9, z * .23, 21) * .55 + d * .45), // moss
    smooth(.42, .68, fbm(x * .3, z * .3 + 5, 31)),          // rust
    fbm(x * .6, z * .6, 41)];                               // dirt
}

// Wall on the low side of a room. Both neighbours ask the same question and get the same answer.
export const edgeX = (i, j) => { const h = H(i, j, 1); return j === 1 ? (h < .5 ? ARCH : DOOR) : j === 3 ? (h < .5 ? ARCH : h < .8 ? DOOR : SOLID) : h < .22 ? ARCH : h < .5 ? DOOR : SOLID; };
export const edgeZ = (i, j) => { if (j === 0 || j === NZ) return WIN; const h = H(i, j, 2); return h < .35 ? ARCH : h < .75 ? DOOR : SOLID; };

// Some of the plain doorways have a sliding door in them. ax: 0 = wall on the low x side, 2 = low z side.
export const doorAt = (ax, i, j) => (ax ? edgeZ(i, j) : edgeX(i, j)) === DOOR && H(i, j, 8 + ax) < .55;

const THEMES = [
  { wall: MAT.paint, wc: [.62, .66, .62], floor: MAT.tread, fc: [.5, .52, .54], trim: [.72, .34, .1], lamp: [1, .78, .5] },
  { wall: MAT.tile, wc: [.72, .78, .74], floor: MAT.tile, fc: [.42, .5, .48], trim: [.2, .36, .36], lamp: [.78, .95, 1] },
  { wall: MAT.wood, wc: [.64, .54, .45], floor: MAT.wood, fc: [.5, .4, .32], trim: [.24, .2, .18], lamp: [1, .76, .52] },
  { wall: MAT.conc, wc: [.6, .58, .54], floor: MAT.conc, fc: [.42, .42, .4], trim: [.75, .56, .1], lamp: [1, .84, .62] },
  { wall: MAT.paint, wc: [.3, .47, .5], floor: MAT.tread, fc: [.46, .46, .46], trim: [.65, .62, .55], lamp: [1, .7, .42] },
];
export const themeOf = (i, j) => Math.floor(H(i >> 1, j, 3) * THEMES.length);

export function lampOf(i, j) {
  const c = THEMES[themeOf(i, j)].lamp, h = H(i, j, 4), dead = h < .16, along = H(i, j, 5) < .5;
  const I = dead ? 0 : 15 + 9 * H(i, j, 6);
  return { x: i * RS + 3.1, y: 3.5, z: j * RS + 3.1, hx: along ? 1.1 : .16, hz: along ? .16 : 1.1, r: c[0] * I, g: c[1] * I, b: c[2] * I, flicker: h > .9 ? 1 : 0 };
}

// Mesh builder. Index order is the LOD and the draw order: near things, then floor/ceiling, then wall backs, then
// fine detail. Drawing only the first part of the buffer drops the detail, so distant rooms cost no extra memory.
function mesher(stamp) {
  const P = [], N = [], C = [], UV = [], M = [], SW = [], parts = [[], [], [], []]; let I = parts[0];
  const use = k => { I = parts[k]; }, into = (k, f) => { const o = I; I = parts[k]; f(); I = o; };
  const vert = (p, n, c, u, v, m, ao = 1, sw = 0) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(c[0], c[1], c[2], ao); UV.push(u, v); M.push(m); SW.push(sw); return M.length - 1; };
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
  const pack = name => {
  const I = parts.flat(), nFar = I.length - parts[3].length;
    const nv = M.length, vb = new ArrayBuffer(nv * STRIDE), dv = new DataView(vb), s16 = x => Math.max(-32767, Math.min(32767, Math.round(x * 32767))), s8 = x => Math.max(-127, Math.min(127, Math.round(x * 127)));
    if (nv > MAXV || I.length > MAXI) throw Error(`${name} over budget: ${nv} verts, ${I.length} indices`);
    for (let k = 0, o = 0; k < nv; k++, o += STRIDE) {
      for (let e = 0; e < 3; e++) { dv.setInt16(o + e * 2, s16(P[k * 3 + e] / 8), true); dv.setInt8(o + 8 + e, s8(N[k * 3 + e])); }
      dv.setInt16(o + 6, s16(SW[k]), true); dv.setInt8(o + 11, M[k]);
      for (let e = 0; e < 4; e++) dv.setUint8(o + 12 + e, Math.max(0, Math.min(255, C[k * 4 + e] * 255)));
      dv.setInt16(o + 16, s16(UV[k * 2] / 8), true); dv.setInt16(o + 18, s16(UV[k * 2 + 1] / 8), true);
    }
    const ib = new Uint16Array(I.length + (I.length & 1)); ib.set(I);
      return { vb, ib: ib.buffer, nv, ni: I.length, nFar };
  };
  return { vert, poly, box, tube, blade, into, use, pack, shift: (u, v) => { ou = u; ov = v; }, count: () => I.length };
}

export function genRoom(i, j) {
  const T = THEMES[themeOf(i, j)];
  const vox = new Uint8Array(VR * VY * VR * 4);
  let rs = 100; const rnd = () => H(i, j, 7, rs++);

  // ---- voxels
  const stamp = (a, b, c, glow = 0) => {
    const lo = k => Math.max(0, Math.ceil(a[k] * 4 - .5)), hi = (k, n) => Math.min(n, Math.ceil(b[k] * 4 - .5));
    for (let z = lo(2); z < hi(2, VR); z++) for (let y = lo(1); y < hi(1, VY); y++) for (let x = lo(0); x < hi(0, VR); x++) {
      const o = (x + VR * (y + VY * z)) * 4;
      for (let k = 0; k < 3; k++) vox[o + k] = Math.min(255, c[k] * 255);
      vox[o + 3] = glow ? 255 : 128;
    }
  };
  const { vert, poly, box, tube, blade, into, use, shift, pack } = mesher(stamp);
  const green = () => { const h = rnd(); return [.16 + .22 * h, .34 + .2 * rnd(), .07 + .06 * h]; };
  const fern = (p, s) => { const n = 7 + Math.floor(rnd() * 5), o = rnd() * 6; for (let k = 0; k < n; k++) blade(p, o + k / n * 6.283 + rnd() * .4, s * (.6 + .5 * rnd()), .045 * (.7 + s), s * (.7 + .6 * rnd()), green(), s * (.5 + .5 * rnd())); };

  // ---- shell
  const zEnd = j === NZ - 1 ? 5.75 : 6, dark = T.wc.map(x => x * .35), ceil = [.5, .5, .49];
  stamp([0, 0, 0], [6, .25, 6], T.fc); stamp([0, 3.75, 0], [6, 4, 6], ceil);
  use(1);
  poly([[0, .25, 0], [6, .25, 0], [6, .25, 6], [0, .25, 6]], [0, 1, 0], T.floor, T.fc);
  poly([[0, 3.75, 0], [6, 3.75, 0], [6, 3.75, 6], [0, 3.75, 6]], [0, -1, 0], MAT.conc, ceil);
  use(0);

  // side: ax = axis the wall blocks, pl = its plane, s = direction into the room
  const wall = (ax, pl, s, type, lo, hi, owner) => {
    const map = (a, y, d) => ax === 0 ? [pl + s * d, y, a] : [a, y, pl + s * d];
    const wbox = (a0, a1, y0, y1, d1, m, c, bev, o) => { const p = map(a0, y0, 0), q = map(a1, y1, d1); box(p.map((x, k) => Math.min(x, q[k])), p.map((x, k) => Math.max(x, q[k])), m, c, bev, { skip: 'xyz'[ax] + (s > 0 ? '-' : '+'), ...o }); };
    const n = [0, 0, 0]; n[ax] = s;
    const o = OPEN[type], rects = o ? [[lo, o[0], .25, 3.75], [o[1], hi, .25, 3.75], [o[0], o[1], o[3], 3.75]] : [[lo, hi, .25, 3.75]];
    if (o && o[2] > .25) rects.push([o[0], o[1], .25, o[2]]);
    for (const [a0, a1, y0, y1] of rects) {
      if (a1 - a0 < .02) continue;
      const lo2 = y0 === .25 ? .2 : y0, hi2 = y1 === 3.75 ? 3.8 : y1; // tuck under floor and ceiling: no hairline seams
      into(2, () => poly([map(a0, lo2, 0), map(a1, lo2, 0), map(a1, hi2, 0), map(a0, hi2, 0)], n, T.wall, dark, .6));
      const cnt = Math.max(1, Math.round((a1 - a0) / 1.45)), w = (a1 - a0) / cnt;
      if (w < .3) continue;
      const ys = y1 - y0 > 2.5 ? [y0 + .16, y0 + 1.15, y1 - .1] : [y0 + .04, y1 - .04];
      for (let k = 0; k < cnt; k++) for (let q = 0; q + 1 < ys.length; q++) {
        shift(Math.floor(rnd() * 4) / 4, Math.floor(rnd() * 4) / 4);
        const sh = .88 + .2 * rnd(), lower = ys.length > 2 && q === 0;
        wbox(a0 + k * w + .02, a0 + (k + 1) * w - .02, ys[q] + .015, ys[q + 1] - .015, lower ? .07 : .045, T.wall, T.wc.map((x, e) => Math.min(1, (lower ? x * .55 + T.trim[e] * .2 : x) * sh)), .018);
      }
      shift(0, 0);
      if (y0 < .3 && y1 > 3) wbox(a0, a1, .25, .39, .1, MAT.paint, dark, .015);
    }
    if (owner) { // the voxels in the wall, and the inside faces of the opening
      const p0 = ax === 0 ? [pl === .25 ? 0 : pl, .25, 0] : [0, .25, pl === .25 ? 0 : pl], p1 = [...p0]; p1[ax] += .25; p1[1] = 3.75; p1[2 - ax] = 6;
      const r2 = o ? [[0, o[0], .25, 3.75], [o[1], 6, .25, 3.75], [o[0], o[1], o[3], 3.75], [o[0], o[1], .25, o[2]]] : [[0, 6, .25, 3.75]];
      for (const [a0, a1, y0, y1] of r2) { const a = [...p0], b = [...p1]; a[2 - ax] = a0; b[2 - ax] = a1; a[1] = y0; b[1] = y1; stamp(a, b, T.wc); }
      if (doorAt(ax, i, j)) { const a = [...p0], b = [...p1]; a[2 - ax] = o[0]; b[2 - ax] = o[1]; b[1] = o[3]; stamp(a, b, doorColour(T)); } // shut to begin with
      if (o) {
        const F = (a, y, d) => ax === 0 ? [p0[0] + d, y, a] : [a, y, p0[2] + d], nn = (a, y) => ax === 0 ? [0, y, a] : [a, y, 0], q = (a0, y0, a1, y1, n) => poly([F(a0, y0, 0), F(a1, y1, 0), F(a1, y1, .25), F(a0, y0, .25)], n, MAT.paint, T.trim.map(x => x * .6), .8);
        q(o[0], o[2], o[0], o[3], nn(1, 0)); q(o[1], o[2], o[1], o[3], nn(-1, 0)); q(o[0], o[3], o[1], o[3], nn(0, -1));
        if (o[2] > .25) q(o[0], o[2], o[1], o[2], nn(0, 1));
        if (type === WIN) for (const a of [2.25, 3.75]) { const p = F(a - .05, o[2], .08), r = F(a + .05, o[3], .2); box(p, r, MAT.paint, [.2, .2, .2], .015, { skip: 'y-y+' }); }
        if (type === WIN) { const p = F(o[0], 1.3, .1), r = F(o[1], 1.35, .16); box(p, r, MAT.paint, [.2, .2, .2], .01); }
      }
    }
    if (o) { // frame
      const f = .16, d = .12, y0 = o[2] > .25 ? o[2] - f : .25;
      wbox(o[0] - f, o[0], y0, o[3] + f, d, MAT.paint, T.trim, .03); wbox(o[1], o[1] + f, y0, o[3] + f, d, MAT.paint, T.trim, .03);
      wbox(o[0], o[1], o[3], o[3] + f, d, MAT.paint, T.trim, .03);
      if (type === WIN) wbox(o[0] - .25, o[1] + .25, y0, o[2], .3, MAT.paint, T.trim, .03);
    }
  };
  wall(0, .25, 1, edgeX(i, j), .25, zEnd, true);
  wall(0, 6, -1, edgeX(i + 1, j), .25, zEnd, false);
  wall(2, .25, 1, edgeZ(i, j), .25, 6, true);
  wall(2, zEnd, -1, edgeZ(i, j + 1), .25, 6, j === NZ - 1);

  // ---- ceiling: ribs, pipes, a sagging cable
  const across = H(i, j, 5) < .5;
  for (const a of [1, 2.35, 3.85, 5.2]) box(across ? [a, 3.57, .25] : [.25, 3.57, a], across ? [a + .16, 3.75, zEnd] : [6, 3.75, a + .16], MAT.paint, T.trim.map(x => x * .5 + .08), .025, { skip: 'y+' });
  const pc = [[.55, .16, .09], [.5, .5, .48], [.24, .36, .3]][Math.floor(rnd() * 3)];
  for (let k = 0; k < 2 + rnd() * 2; k++) { const a = .55 + k * .19, r = .04 + .045 * rnd(); tube(across ? [[.25, 3.44, a], [6, 3.44, a]] : [[a, 3.44, .25], [a, 3.44, zEnd]], r, 8, k & 1 ? MAT.rust : MAT.paint, k & 1 ? [.8, .8, .8] : pc); }
  for (let k = 0; k < 2; k++) { const a = [.6 + rnd() * 4.8, 3.6, .3 + rnd() * .3], b = [.6 + rnd() * 4.8, 3.6, zEnd - .4], q = [], sag = .25 + .5 * rnd(); for (let t = 0; t <= 10; t++) q.push([a[0] + (b[0] - a[0]) * t / 10, 3.6 - sag * 4 * (t / 10) * (1 - t / 10), a[2] + (b[2] - a[2]) * t / 10]); into(3, () => tube(q, .014, 5, MAT.paint, [.07, .07, .07], .35)); }

  // ---- lamp
  const L = lampOf(i, j), lx = L.x - i * RS, lz = L.z - j * RS, on = L.r > 0;
  box([lx - L.hx - .05, 3.52, lz - L.hz - .05], [lx + L.hx + .05, 3.62, lz + L.hz + .05], MAT.paint, [.16, .16, .16], .015);
  const lm = Math.max(L.r, L.g, L.b) || 1;
  poly([[lx - L.hx, 3.515, lz - L.hz], [lx + L.hx, 3.515, lz - L.hz], [lx + L.hx, 3.515, lz + L.hz], [lx - L.hx, 3.515, lz + L.hz]], [0, -1, 0], on ? MAT.glow : MAT.paint, on ? [L.r / lm, L.g / lm, L.b / lm] : [.3, .3, .3]);
  for (const s of [-1, 1]) into(3, () => tube([[lx + s * L.hx * .7, 3.6, lz + s * L.hz * .7], [lx + s * L.hx * .7, 3.76, lz + s * L.hz * .7]], .015, 5, MAT.paint, [.1, .1, .1]));

  // ---- props: corners only, so the middle cross stays walkable
  const solidBox = (a, b, m, c, bev) => box(a, b, m, c, bev, { solid: true, skip: a[1] < .26 ? 'y-' : '' });
  for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const X = cx ? 5.88 : .37, Z = cz ? zEnd - .12 : .37, sx = cx ? -1 : 1, sz = cz ? -1 : 1, k = rnd();
    const at = (x0, x1, y0, y1, z0, z1, m, c, bev = .025) => { const p = [X + sx * x0, y0, Z + sz * z0], q = [X + sx * x1, y1, Z + sz * z1]; solidBox(p.map((v, e) => Math.min(v, q[e])), p.map((v, e) => Math.max(v, q[e])), m, c, bev); };
    if (k < .3) { // crates
      const s = .62 + .2 * rnd(), c = rnd() < .5 ? [.55, .4, .22] : [.34, .42, .36], m = rnd() < .5 ? MAT.wood : MAT.paint;
      at(.02, s, .25, .25 + s, .02, s, m, c); if (rnd() < .6) at(.08, .1 + s * .72, .25 + s, .25 + s * 1.72, .1, .1 + s * .7, m, c.map(x => x * .85)); if (rnd() < .5) at(s + .08, s + .55, .25, .7, .06, .5, m, c.map(x => x * 1.1));
    } else if (k < .55) { // planter
      const w = .8 + .3 * rnd(); at(0, w, .25, .72, 0, .62, MAT.conc, [.55, .52, .47], .035);
      poly([[X + sx * .06, .725, Z + sz * .06], [X + sx * (w - .06), .725, Z + sz * .06], [X + sx * (w - .06), .725, Z + sz * .56], [X + sx * .06, .725, Z + sz * .56]], [0, 1, 0], MAT.conc, [.12, .08, .05]);
      for (let q = 0; q < 4; q++) fern([X + sx * (.15 + rnd() * (w - .3)), .72, Z + sz * (.15 + rnd() * .32)], .4 + .45 * rnd());
    } else if (k < .72) { // tall locker / rack
      at(0, .62, .25, 2.35, 0, .55, MAT.paint, T.trim.map(x => x * .5 + .18), .03);
      for (let q = 0; q < 5; q++) { const y = .6 + q * .32, g = rnd() < .4, p = [X + sx * .1, y, Z + sz * .55], r = [X + sx * .5, y + .025, Z + sz * .565]; box(p.map((v, e) => Math.min(v, r[e])), p.map((v, e) => Math.max(v, r[e])), g ? MAT.glow : MAT.paint, g ? [.1, .5, .42] : [.06, .06, .06], 0); }
    } else if (k < .86) { // drum
      const r = .29, px = X + sx * .36, pz = Z + sz * .36, c = [[.6, .2, .08], [.16, .3, .42], [.62, .5, .12]][Math.floor(rnd() * 3)];
      tube([[px, .25, pz], [px, .5, pz], [px, .51, pz], [px, .55, pz], [px, .56, pz], [px, 1.12, pz]].map((p, q) => p), r, 16, MAT.paint, c);
      const ring = []; for (let q = 0; q < 16; q++) ring.push([px + Math.cos(q / 8 * Math.PI) * r, 1.12, pz + Math.sin(q / 8 * Math.PI) * r]); poly(ring, [0, 1, 0], MAT.rust, [.8, .8, .8]);
      for (const y of [.27, .68, 1.1]) { const q = []; for (let e = 0; e <= 16; e++) q.push([px + Math.cos(e / 8 * Math.PI) * r, y, pz + Math.sin(e / 8 * Math.PI) * r]); into(3, () => tube(q, .016, 5, MAT.paint, c)); }
      stamp([px - .25, .25, pz - .25], [px + .25, 1.1, pz + .25], c);
    }
  }

  // ---- plants, straight from the decay map
  for (let k = 0; k < 46; k++) {
    const x = .4 + rnd() * 5.4, z = .4 + rnd() * (zEnd - .8), e = Math.min(x - .25, 6 - x, z - .25, zEnd - z), d = decay(i * RS + x, j * RS + z);
    if (d[1] * (1.15 - e * .55) < .5 + rnd() * .35) continue;
    const vx = Math.floor(x * 4), vz = Math.floor(z * 4); if (vox[(vx + VR * (1 + VY * vz)) * 4 + 3]) continue;
    fern([x, .24, z], .16 + .34 * rnd() * d[1]);
  }
  use(3);
  for (let k = 0; k < 9; k++) { // hanging vines
    const x = .5 + rnd() * 5, z = rnd() < .5 ? .42 : zEnd - .2, d = decay(i * RS + x, j * RS + z); if (d[1] < .45) continue;
    const l = .4 + rnd() * 1.1, q = []; for (let t = 0; t <= 6; t++) q.push([x + Math.sin(t * 1.3 + k) * .04, 3.72 - l * t / 6, z + Math.cos(t + k) * .03]);
    tube(q, .007, 3, MAT.leaf, [.2, .26, .08]);
    for (let t = 1; t <= 6; t++) for (let e = 0; e < 3; e++) blade(q[t], rnd() * 6.28, .1 + .07 * rnd(), .024, .02, green(), .07);
  }

  // ---- distance to the nearest solid, stored in the alpha of empty voxels so light rays can leap over open space
  {
    const D = new Uint8Array(VR * VY * VR), at = (x, y, z) => x + VR * (y + VY * z);
    for (let z = 0; z < VR; z++) for (let y = 0; y < VY; y++) for (let x = 0; x < VR; x++) { const o = at(x, y, z); D[o] = vox[o * 4 + 3] ? 0 : Math.min(20, x + 1, VR - x, y + 1, VY - y, z + 1, VR - z); }
    for (const s of [1, -1]) for (let c = 0; c < VR; c++) for (let b = 0; b < VY; b++) for (let a = 0; a < VR; a++) {
      const x = s > 0 ? a : VR - 1 - a, y = s > 0 ? b : VY - 1 - b, z = s > 0 ? c : VR - 1 - c, o = at(x, y, z); let m = D[o]; if (m < 2) continue; // m >= 2 means every neighbour is inside the room
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) m = Math.min(m, D[at(x + dx, y + dy, z - s)] + 1);
      for (let dx = -1; dx <= 1; dx++) m = Math.min(m, D[at(x + dx, y - s, z)] + 1);
      D[o] = Math.min(m, D[at(x - s, y, z)] + 1);
    }
    for (let o = 0; o < D.length; o++) if (D[o]) vox[o * 4 + 3] = D[o];
  }

  // ---- pack
  const field = new Uint8Array(FR * FR * 4);
  for (let z = 0; z < FR; z++) for (let x = 0; x < FR; x++) decay(i * RS + (x + .5) * RS / FR, j * RS + (z + .5) * RS / FR).forEach((v, e) => field[(x + z * FR) * 4 + e] = v * 255);
  let wet = 0; for (let k = 0; k < field.length; k += 4) wet = Math.max(wet, field[k] / 255);
  return { i, j, wet: wet > .27, gloss: T.floor === MAT.tile, ...pack(`room ${i},${j}`), vox: vox.buffer, field: field.buffer, lamp: L };
}

const doorColour = T => T.trim.map(x => x * .5 + .16);
// Both halves of a sliding door, for both wall directions, in every theme's colours: one small buffer.
export function doorMeshes() {
  const { box, pack, count } = mesher(null), part = [];
  for (const T of THEMES) for (const ax of [0, 2]) for (const side of [0, 1]) {
    const first = count(), c = doorColour(T), dark = c.map(x => x * .55);
    const at = (a0, a1, y0, y1, d0, d1, m, col, bev, skip = '') => {
      if (side) [a0, a1] = [6 - a1, 6 - a0];
      box(ax ? [a0, y0, d0] : [d0, y0, a0], ax ? [a1, y1, d1] : [d1, y1, a1], m, col, bev, { skip });
    };
    at(2.21, 2.995, .2, 2.8, .07, .18, MAT.paint, dark, .01, 'y-y+');
    at(2.9, 2.998, .2, 2.8, .04, .21, MAT.paint, T.trim.map(x => x * .8), .015, 'y-y+');           // meeting edge
    for (const [y0, y1, k] of [[.32, 1.08, .9], [1.14, 1.66, .7], [1.72, 2.68, 1]]) for (const f of [0, 1]) // raised plates, front and back
      at(2.3, 2.87, y0, y1, f ? .18 : .04, f ? .21 : .07, k < .8 ? MAT.tread : MAT.paint, c.map(x => x * k), .015, (ax ? 'z' : 'x') + (f ? '-' : '+'));
    at(2.93, 2.955, 1.2, 1.6, .035, .215, MAT.glow, [.1, .5, .42], 0, 'y-y+');                      // status light
    part.push([first, count() - first]);
  }
  return { ...pack('doors'), part };
}

// ---- the far corridor table: 5 texels per room, enough to draw a room as a plain lit box
export const FARN = 64;
export function farTable(i0) {
  const t = new Uint8Array(FARN * NZ * 5 * 4), avg = { 0: .44, 2: .22, 3: .5, 4: .2, 5: .36 };
  for (let i = i0 - 28; i < i0 + 36; i++) for (let j = 0; j < NZ; j++) {
    const T = THEMES[themeOf(i, j)], L = lampOf(i, j), x = ((i % FARN) + FARN) % FARN, put = (k, a) => a.forEach((v, e) => t[(x + (j * 5 + k) * FARN) * 4 + e] = Math.max(0, Math.min(255, v)));
    let moss = 0, water = 0; for (const a of [1.5, 4.5]) for (const b of [1.5, 4.5]) { const d = decay(i * RS + a, j * RS + b); moss += d[1] / 4; water += d[0] / 4; }
    const tint = (c, m, dirt) => c.map(v => Math.sqrt(v * v * 1.7 * avg[m] * dirt) * 255), fl = tint(T.fc, T.floor, .8 - .3 * water), mo = [.085, .125, .02].map(v => Math.sqrt(v) * 255), mk = smooth(.3, .7, moss);
    const edge = ax => doorAt(ax, i, j) ? SHUT : ax ? edgeZ(i, j) : edgeX(i, j);
    put(0, [edge(0), edge(2), L.hx > .5 ? 1 : 0, 255]); put(1, [L.r * 8, L.g * 8, L.b * 8, 255]); put(2, [...tint(T.wc, T.wall, .75), 255]); put(3, [...fl.map((v, e) => v + (mo[e] - v) * mk), 255]); put(4, [...tint(T.trim, MAT.paint, .7), 255]);
  }
  return t;
}

// Worker entry
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = e => { const r = genRoom(e.data.i, e.data.j); self.postMessage(r, [r.vb, r.ib, r.vox, r.field]); };

// WORLD GENERATOR: pure maths, no GPU. Runs in a worker (see bottom), also importable.
// A deck is infinite along x (rooms i) and 4 rooms deep along z (rows j = 0..3).
// Row 0 looks into the giant hall, row 3 looks out into space.
// One room call returns: a merged mesh, its 25 cm voxels, its decay map and its lamp.

import { MAT, STRIDE, MAXV, MAXI, mesher } from './mesh.js';
import { SURF } from './surfaces.js';
import { KINDS, propMeshes, stampProp } from './props.js';
export { STRIDE, MAXV, MAXI };
export const INST = 9;       // floats per instance: xyz, lamp flicker, cos, sin, decay-map offset xz, tint (rgba8, 127 = 1)

export const RS = 6;        // room size, metres
export const VR = 24;       // voxels per room side (25 cm)
export const VY = 16;       // voxels in height (4 m)
export const NX = 7, NZ = 4;// loaded window, in rooms
export const FR = 48;       // decay-map texels per room side
export const SOLID = 0, DOOR = 1, ARCH = 2, WIN = 3, SHUT = 5; // SHUT: a doorway with a closed door, far table only
// opening shapes: [from, to, bottom, top] in metres along the wall
export const OPEN = { 1: [2.25, 3.75, .25, 2.75], 2: [1, 5, .25, 3.25], 3: [.75, 5.25, .75, 3.25] };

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

// Distance to the nearest solid, stored in the alpha of empty voxels so light rays can leap over open space.
const D = new Uint8Array(VR * VY * VR);
export function distances(vox) {
  const at = (x, y, z) => x + VR * (y + VY * z);
  for (let z = 0; z < VR; z++) for (let y = 0; y < VY; y++) for (let x = 0; x < VR; x++) { const o = at(x, y, z); D[o] = vox[o * 4 + 3] ? 0 : Math.min(20, x + 1, VR - x, y + 1, VY - y, z + 1, VR - z); }
  for (const s of [1, -1]) for (let c = 0; c < VR; c++) for (let b = 0; b < VY; b++) for (let a = 0; a < VR; a++) {
    const x = s > 0 ? a : VR - 1 - a, y = s > 0 ? b : VY - 1 - b, z = s > 0 ? c : VR - 1 - c, o = at(x, y, z); let m = D[o]; if (m < 2) continue; // m >= 2 means every neighbour is inside the room
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) m = Math.min(m, D[at(x + dx, y + dy, z - s)] + 1);
    for (let dx = -1; dx <= 1; dx++) m = Math.min(m, D[at(x + dx, y - s, z)] + 1);
    D[o] = Math.min(m, D[at(x - s, y, z)] + 1);
  }
  for (let o = 0; o < D.length; o++) if (D[o]) vox[o * 4 + 3] = D[o];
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
  const { vert, poly, box, tube, blade, as, into, use, shift, pack } = mesher(stamp);
  const green = () => { const h = rnd(); return [.16 + .22 * h, .34 + .2 * rnd(), .07 + .06 * h]; };
  const fern = (p, s) => { const n = 7 + Math.floor(rnd() * 5), o = rnd() * 6; for (let k = 0; k < n; k++) blade(p, o + k / n * 6.283 + rnd() * .4, s * (.6 + .5 * rnd()), .045 * (.7 + s), s * (.7 + .6 * rnd()), green(), s * (.5 + .5 * rnd())); };

  // ---- shell
  const zEnd = j === NZ - 1 ? 5.75 : 6, dark = T.wc.map(x => x * .35), ceil = [.5, .5, .49];
  stamp([0, 0, 0], [6, .25, 6], T.fc); stamp([0, 3.75, 0], [6, 4, 6], ceil);
  use(1);
  poly([[0, .25, 0], [6, .25, 0], [6, .25, 6], [0, .25, 6]], [0, 1, 0], T.floor, T.fc);
  poly([[0, 3.75, 0], [6, 3.75, 0], [6, 3.75, 6], [0, 3.75, 6]], [0, -1, 0], MAT.conc, ceil);
  use(0);

  // ---- furniture: corners and the middle of solid walls, so the cross through the doorways stays walkable.
  // Static pieces go into the room mesh. Pieces that move or open are only listed; js/objects.js brings them to life.
  const objs = [], busy = []; // busy: boxes no wall fixture may touch
  const S = Math.sin, tint = c => c.map(x => Math.min(1, x));
  let clean = [i * RS + 3, j * RS + 3], least = 9; for (let a = 1; a < 6; a++) for (let b = 1; b < 6; b++) { const p = [i * RS + a, j * RS + b], d = decay(...p), w = d[2] + d[1]; if (w < least) { least = w; clean = p; } } // furniture you can open wears like the room's cleanest spot, so it stays readable
  const obj = (k, x, z, y, yaw, c = [1, 1, 1]) => { objs.push({ home: KINDS[k].open ? clean : undefined, id: `${i},${j},${objs.length}`, k, x: i * RS + x, y, z: j * RS + z, yaw, tint: tint(c) }); };
  // Local frame of a piece: x along the wall, z out into the room. q = quarter turns.
  const frame = (x, z, q, w, d, h) => {
    const m = p => q === 0 ? [x + p[0], p[1], z + p[2]] : q === 1 ? [x + p[2], p[1], z - p[0]] : q === 2 ? [x - p[0], p[1], z - p[2]] : [x - p[2], p[1], z + p[0]];
    const bb = (a, b) => { const p = m(a), r = m(b); return [p.map((v, e) => Math.min(v, r[e])), p.map((v, e) => Math.max(v, r[e]))]; };
    busy.push(bb([-w / 2, .25, 0], [w / 2, .25 + h, d]));
    return { m, box: (a, b, mt, c, bev = .012, o = {}) => box(...bb(a, b), mt, c, bev, o), tube: (p, ...a) => tube(p.map(m), ...a), stamp: (a, b, c) => stamp(...bb(a, b), c), solid: () => { const [a, b] = bb([-w / 2, .25, 0], [w / 2, .25 + h, d]); objs.push({ id: `${i},${j},${objs.length}`, k: 'block', x: i * RS + (a[0] + b[0]) / 2, y: .25, z: j * RS + (a[2] + b[2]) / 2, yaw: 0, hx: (b[0] - a[0]) / 2, hz: (b[2] - a[2]) / 2, h, tint: [1, 1, 1] }); } };
  };
  const pick = a => a[Math.floor(rnd() * a.length)], paintC = () => pick([[.6, .2, .08], [.16, .3, .42], [.62, .5, .12], [.34, .42, .36], [.5, .48, .44]]);
  const lid = (p, w, c) => { const q = []; for (let k = 0; k < 7; k++) q.push([p[0] + Math.cos(k / 7 * 6.2832) * w, p[1], p[2] + S(k / 7 * 6.2832) * w]); poly(q, [0, 1, 0], MAT.paint, c); };
  const bottle = (F, x, y, z) => { const h = .12 + .12 * rnd(), c = paintC(), w = .03 + .02 * rnd(); F.tube([[x, y, z], [x, y + h, z]], w, 7, MAT.paint, c); lid(F.m([x, y + h, z]), w, c.map(v => v * .8)); F.tube([[x, y + h, z], [x, y + h + .05, z]], w * .4, 6, MAT.paint, c); lid(F.m([x, y + h + .05, z]), w * .4, [.12, .12, .12]); };
  const clutter = (F, x0, x1, y, z0, z1, room) => { // things left on a surface
    let x = x0 + .05; while (x < x1 - .12) { const k = rnd(), w = .08 + .16 * rnd(), z = z0 + .04, d = Math.min(z1 - z0 - .06, .12 + .14 * rnd()); if (x + w > x1) break;
      if (k < .4) F.box([x, y, z], [x + w, y + Math.min(room, .08 + .16 * rnd()), z + d], pick([MAT.paint, MAT.wood, MAT.tread]), paintC(), .008, { skip: 'y-' });
      else if (k < .6) as(SURF.glass, () => bottle(F, x + .05, y, z + d * .5)); else if (k < .75) as(SURF.soft, () => { let b = x; for (let n = 0; n < 5; n++) { const t = .025 + .02 * rnd(); F.box([b, y, z], [b + t, y + Math.min(room, .17 + .06 * rnd()), z + .15], MAT.paint, paintC(), 0, { skip: 'y-' }); b += t + .003; } x = b - w; });
      x += w + .03 + .12 * rnd(); }
  };
  const metal = T.trim.map(x => x * .45 + .2), darkM = [.13, .13, .13];
  const pieces = {
    rack: [1.1, .42, 1.85, F => {
      for (const x of [-.54, .5]) for (const z of [.01, .37]) F.box([x, .24, z], [x + .04, 2.1, z + .04], MAT.paint, metal, .006);
      for (const y of [.42, .9, 1.38, 1.86]) { F.box([-.52, y, .02], [.52, y + .03, .4], MAT.tread, metal, .006); clutter(F, -.48, .48, y + .03, .04, .38, .38); }
      into(3, () => { for (const s of [-1, 1]) F.tube([[s * .5, .5, .02], [-s * .5, 1.8, .02]], .008, 4, MAT.paint, darkM); }); F.solid(); }],
    machine: [.95, .6, 1.3, F => {
      F.box([-.46, .24, 0], [.46, .36, .58], MAT.paint, darkM, .02); F.box([-.44, .36, .02], [.44, 1.3, .52], MAT.paint, metal, .03); F.stamp([-.44, .25, 0], [.44, 1.3, .5], metal);
      F.box([-.38, .42, .52], [.05, 1.0, .55], MAT.paint, metal.map(x => x * .6), .01); for (let k = 0; k < 9; k++) F.box([-.35, .46 + k * .058, .55], [.02, .485 + k * .058, .568], MAT.paint, darkM, 0);
      F.box([.1, .8, .52], [.39, 1.2, .56], MAT.paint, darkM, .01); for (let k = 0; k < 6; k++) F.box([.14 + (k % 3) * .08, .86 + (k > 2) * .07, .56], [.18 + (k % 3) * .08, .89 + (k > 2) * .07, .568], rnd() < .5 ? MAT.glow : MAT.paint, rnd() < .3 ? [.6, .2, .05] : [.1, .5, .42], 0);
      F.box([.13, 1.02, .56], [.36, 1.16, .565], MAT.glow, [.05, .22, .2], 0);
      for (const [x, r] of [[-.3, .06], [-.1, .045], [.25, .07]]) { F.tube([[x, 1.28, .26], [x, 3.45, .26]], r, 9, MAT.rust, [.75, .75, .75]); F.box([x - r - .02, 1.3, .26 - r - .02], [x + r + .02, 1.36, .26 + r + .02], MAT.paint, darkM, .01); }
      const w = []; for (let k = 0; k <= 12; k++) w.push([.25 + .1 * S(k / 6 * Math.PI), 1.75 + .1 * Math.cos(k / 6 * Math.PI), .4]); F.tube(w, .013, 5, MAT.paint, [.65, .1, .06]); F.tube([[.25, 1.75, .3], [.25, 1.75, .4]], .02, 5, MAT.paint, darkM); }],
    table: [1.35, .62, .78, F => {
      const top = T.wall === MAT.wood ? MAT.wood : MAT.tread; F.box([-.66, .95, 0], [.66, 1.0, .6], top, T.fc.map(x => x * 1.15), .012); for (const x of [-.62, .57]) for (const z of [.03, .52]) F.box([x, .24, z], [x + .05, .95, z + .05], MAT.paint, metal, .008);
      F.box([-.6, .42, .27], [.6, .46, .32], MAT.paint, metal, .006); F.box([-.6, .87, .03], [.6, .95, .06], MAT.paint, metal, .006); clutter(F, -.62, .2, 1.0, .03, .4, .3);
      F.box([.26, 1.0, .1], [.62, 1.27, .34], MAT.paint, darkM, .015); F.box([.29, 1.03, .34], [.59, 1.24, .345], MAT.glow, [.08, .36, .3], 0); F.box([.24, 1.0, .4], [.6, 1.018, .54], MAT.paint, [.3, .3, .28], .005); // terminal and keyboard
      into(3, () => as(SURF.plastic, () => { for (let k = 0; k < 24; k++) F.box([.255 + (k % 8) * .042, 1.018, .41 + (k >> 3) * .04], [.285 + (k % 8) * .042, 1.026, .438 + (k >> 3) * .04], MAT.paint, darkM, 0, { skip: 'y-' }); })); F.solid(); }],
    pipes: [1.3, .3, 3.2, F => {
      for (let k = 0; k < 5; k++) { const x = -.52 + k * .26, rr = .045 + .035 * rnd(); F.tube([[x, .24, .14], [x, 3.6, .14]], rr, 9, k & 1 ? MAT.rust : MAT.paint, k & 1 ? [.8, .8, .8] : paintC()); for (const y of [.7, 1.9, 3]) F.box([x - rr - .015, y, 0], [x + rr + .015, y + .05, .14 + rr + .015], MAT.paint, darkM, .008);
        if (rnd() < .6) { const w = [], y = 1.1 + .6 * rnd(); for (let q = 0; q <= 12; q++) w.push([x + .085 * S(q / 6 * Math.PI), y + .085 * Math.cos(q / 6 * Math.PI), .28]); F.tube(w, .012, 5, MAT.paint, [.65, .1, .06]); F.tube([[x, y, .14], [x, y, .28]], .018, 5, MAT.paint, darkM); into(3, () => { F.tube([[x - .08, y, .28], [x + .08, y, .28]], .008, 4, MAT.paint, [.65, .1, .06]); F.tube([[x, y - .08, .28], [x, y + .08, .28]], .008, 4, MAT.paint, [.65, .1, .06]); }); } } }],
  };
  const CAST = [['locker', 'crates', 'machine', 'drums', 'rack'], ['cabinet', 'rack', 'planter', 'drums', 'locker'], ['cabinet', 'drawers', 'table', 'crates', 'planter'], ['crates', 'machine', 'rack', 'drums', 'planter'], ['locker', 'drawers', 'table', 'crates', 'rack']][themeOf(i, j)];
  const types = { x0: edgeX(i, j), x1: edgeX(i + 1, j), z0: edgeZ(i, j), z1: edgeZ(i, j + 1) }, tints = { locker: T.trim.map(x => x * .7 + .55), cabinet: T.trim.map(x => x * .7 + .6), drawers: T.trim.map(x => x * .6 + .65) };
  const YAW = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (let n = 0; n < 4; n++) {
    const cx = n & 1, cz = n >> 1, X = cx ? 5.88 : .37, Z = cz ? zEnd - .12 : .37, sx = cx ? -1 : 1, sz = cz ? -1 : 1;
    const roomOn = (t, tall) => t === ARCH ? .62 : t === DOOR ? 1.68 : t === WIN ? (tall ? .5 : 1.9) : 2.2; // free wall before the opening begins
    const settle = (w, d, h) => { const lx = roomOn(cz ? types.z1 : types.z0, h > .8), lz = roomOn(cx ? types.x1 : types.x0, h > .8), a = w <= lx && d <= lz, b = w <= lz && d <= lx; if (!a && !b) return null; const alongX = a && (!b || rnd() < .5); // back to the z wall or the x wall
      return alongX ? { x: X + sx * w / 2, z: Z, q: cz ? 2 : 0 } : { x: X, z: Z + sz * w / 2, q: cx ? 3 : 1 }; };
    const put = k => {
      if (pieces[k]) { const [w, d, h, make] = pieces[k], p = settle(w, d, h); if (!p) return false; make(frame(p.x, p.z, p.q, w, d, h)); if (k === 'table' && rnd() < .8) { const o = [p.x + [0, 1, 0, -1][p.q] * .92, p.z + [1, 0, -1, 0][p.q] * .92]; if (Math.abs(o[0] - 3.1) > .75 && Math.abs(o[1] - 3) > .75) obj('stool', ...o, .25, rnd() * 6, metal.map(x => x * 1.5)); } return true; }
      if (tints[k]) { const K = KINDS[k], p = settle(K.hx * 2, K.hz * 2, K.h); if (!p) return false; const o = [[0, 1], [1, 0], [0, -1], [-1, 0]][p.q]; obj(k, p.x + o[0] * K.hz, p.z + o[1] * K.hz, .25, YAW[p.q], tints[k]); const a = p.q & 1 ? [K.hz, K.hx] : [K.hx, K.hz], c = [p.x + o[0] * K.hz, p.z + o[1] * K.hz]; busy.push([[c[0] - a[0], .25, c[1] - a[1]], [c[0] + a[0], .25 + K.h, c[1] + a[1]]]); return true; }
      if (k === 'crates') { const wood = rnd() < .5, c = wood ? [1, 1, 1] : pick([[1, 1, 1], [1.3, .8, .5], [.7, .9, 1.2]]), big = wood ? 'crateW' : 'crateM', a = .37; obj(big, X + sx * a, Z + sz * a, .25, 0, c); if (rnd() < .6) obj('crateS', X + sx * (a - .04 + .1 * rnd()), Z + sz * (a - .02), .25 + KINDS[big].h, 0, c); if (rnd() < .6 && roomOn(cz ? types.z1 : types.z0) > 1.3) obj('crateS', X + sx * (.98 + .1 * rnd()), Z + sz * (.26 + .06 * rnd()), .25, 0, c.map(x => x * .9)); return true; }
      if (k === 'drums') { const n = 1 + Math.floor(rnd() * 3); [[.32, .32], [.95, .34], [.34, .95]].slice(0, n).forEach(([a, b], e) => { if (e === 1 && roomOn(cz ? types.z1 : types.z0) < 1.3 || e === 2 && roomOn(cx ? types.x1 : types.x0) < 1.3) return; obj('drum', X + sx * a, Z + sz * b, .25, rnd() * 6, pick([[1.15, .5, .25], [.4, .7, .95], [1.15, .95, .35], [.8, .8, .75]])); }); return true; }
      return false;
    };
    const k = pick(CAST), order = [k, ...CAST.filter(x => x !== k)];
    if (rnd() < .92) for (const k of order) {
      if (k === 'planter') { const w = .62 + .4 * rnd(); if (w > roomOn(cz ? types.z1 : types.z0) || .62 > roomOn(cx ? types.x1 : types.x0)) continue;
        const at = (x0, x1, y0, y1, z0, z1, m, c, bev = .025) => { const p = [X + sx * x0, y0, Z + sz * z0], q = [X + sx * x1, y1, Z + sz * z1]; box(p.map((v, e) => Math.min(v, q[e])), p.map((v, e) => Math.max(v, q[e])), m, c, bev, { solid: true, skip: 'y-' }); };
        at(0, w, .25, .72, 0, .62, MAT.conc, [.55, .52, .47], .035); busy.push([[X + (cx ? -w : 0), .25, Z + (cz ? -.62 : 0)], [X + (cx ? 0 : w), 1.5, Z + (cz ? 0 : .62)]]);
        as(SURF.soil, () => poly([[X + sx * .06, .725, Z + sz * .06], [X + sx * (w - .06), .725, Z + sz * .06], [X + sx * (w - .06), .725, Z + sz * .56], [X + sx * .06, .725, Z + sz * .56]], [0, 1, 0], MAT.conc, [.12, .08, .05]));
        for (let q = 0; q < 5; q++) fern([X + sx * (.15 + rnd() * (w - .3)), .72, Z + sz * (.15 + rnd() * .32)], .4 + .45 * rnd()); break; }
      if (put(k)) break;
    }
  }
  // the middle of a wall without an opening
  for (const [k, x, z, q] of [['x0', .32, 3, 1], ['x1', 5.93, 3, 3], ['z0', 3.05, .32, 0], ['z1', 3.05, zEnd - .07, 2]]) if (types[k] === SOLID && rnd() < .85) { const n = pick(['pipes', 'pipes', 'rack', 'table']), [w, d, h, make] = H(i, j, 70 + q) < .4 ? [1, .1, 2.4, () => { }] : H(i, j, 70 + q) < .62 ? [1.3, .62, 2.41, () => { }] : pieces[n], glass = h > 2.4 - .001 && h < 2.42; const F0 = [x + (q === 1 ? d / 2 : q === 3 ? -d / 2 : 0), z + (q === 0 ? d / 2 : q === 2 ? -d / 2 : 0)], a = q & 1 ? [d / 2, w / 2] : [w / 2, d / 2];
    if (!busy.some(b => b[0][0] < F0[0] + a[0] && b[1][0] > F0[0] - a[0] && b[0][2] < F0[1] + a[1] && b[1][2] > F0[1] - a[1])) { if (!glass) make(frame(x, z, q, w, d, h)); else { busy.push([[F0[0] - a[0], .25, F0[1] - a[1]], [F0[0] + a[0], 2.65, F0[1] + a[1]]]); const tank = h > 2.405, off = tank ? .33 : .1; obj(tank ? 'tank' : 'mirror', x + (q === 1 ? off : q === 3 ? -off : 0), z + (q === 0 ? off : q === 2 ? -off : 0), tank ? .25 : 1.02, [0, Math.PI / 2, Math.PI, -Math.PI / 2][q]); } } }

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
      if (y0 < .3 && y1 > 3) {
        wbox(a0, a1, .25, .39, .1, MAT.paint, dark, .015); if (a1 - a0 < .7) continue;
        const fits = (b0, b1, y, Y, d) => { const p = map(b0, y, 0), q = map(b1, Y, d); return !busy.some(([a, b]) => [0, 1, 2].every(e => Math.min(p[e], q[e]) < b[e] && Math.max(p[e], q[e]) > a[e])); };
        const wtube = (pts, r, m, c) => tube(pts.map(p => map(...p)), r, 7, m, c), m = (a0 + a1) / 2, f = rnd(), W2 = Math.min(.4, (a1 - a0) / 2 - .1), grey = T.trim.map(x => x * .4 + .22), black = [.1, .1, .1];
        if (f < .25 && fits(m - W2, m + W2, 2.55, 3.05, .2)) { // vent
          wbox(m - W2, m + W2, 2.55, 3.05, .075, MAT.paint, grey, .015); wbox(m - W2 + .05, m + W2 - .05, 2.6, 3.0, .08, MAT.paint, [.04, .04, .04], 0); for (let k = 0; k < 7; k++) wbox(m - W2 + .05, m + W2 - .05, 2.615 + k * .055, 2.645 + k * .055, .1, MAT.paint, grey, .005);
        } else if (f < .5 && fits(m - .22, m + .22, 1.45, 2.1, .25)) { // junction box, conduit up to the ceiling
          wbox(m - .18, m + .18, 1.5, 2.02, .17, MAT.paint, grey, .015); wbox(m - .15, m + .15, 1.54, 1.98, .18, MAT.paint, grey.map(x => x * 1.2), .008); wtube([[m - .08, 2, .1], [m - .08, 3.74, .1]], .02, MAT.paint, black); wtube([[m + .07, 2, .1], [m + .07, 3.2, .1], [m + .07, 3.3, .1], [a1 - .05, 3.32, .1]], .014, MAT.paint, black);
          for (let k = 0; k < 3; k++) wbox(m - .1 + k * .07, m - .07 + k * .07, 1.88, 1.91, .19, k === 1 ? MAT.glow : MAT.paint, k === 1 ? [.7, .3, .06] : black, 0); wbox(m + .09, m + .12, 1.68, 1.82, .21, MAT.paint, black, .006);
        } else if (f < .72 && fits(m - W2, m + W2, 1.5, 2.3, .34)) { // shelf
          const q = ax === 0 ? (s > 0 ? 1 : 3) : (s > 0 ? 0 : 2), o = map(m, 0, .05), F = { box: null }, g = p => q === 0 ? [o[0] + p[0], p[1], o[2] + p[2]] : q === 1 ? [o[0] + p[2], p[1], o[2] - p[0]] : q === 2 ? [o[0] - p[0], p[1], o[2] - p[2]] : [o[0] - p[2], p[1], o[2] + p[0]];
          F.box = (a, b, mt, c, bev, op) => { const p = g(a), r = g(b); box(p.map((v, e) => Math.min(v, r[e])), p.map((v, e) => Math.max(v, r[e])), mt, c, bev, op); }; F.tube = (p, ...a) => tube(p.map(g), ...a); F.m = g;
          F.box([-W2, 1.6, 0], [W2, 1.635, .27], T.wall === MAT.wood ? MAT.wood : MAT.tread, grey.map(x => x * 1.2), .008); for (const x of [-W2 + .06, W2 - .09]) { F.box([x, 1.42, 0], [x + .03, 1.6, .03], MAT.paint, black, 0); F.box([x, 1.57, .03], [x + .03, 1.6, .22], MAT.paint, black, 0); } clutter(F, -W2, W2, 1.635, .02, .25, .4);
        } else if (f < .88 && fits(m - .12, m + .2, .4, 3.7, .2)) { // two pipes with clamps
          for (const [d, r, c] of [[-.05, .035, [.75, .75, .75]], [.09, .05, grey]]) { wtube([[m + d, .3, .12], [m + d, 3.74, .12]], r, d < 0 ? MAT.rust : MAT.paint, c); for (const y of [.8, 1.9, 3.1]) wbox(m + d - r - .012, m + d + r + .012, y, y + .04, .12 + r + .012, MAT.paint, black, .005); }
        } else if (fits(m - .2, m + .2, 1.75, 2.1, .15)) { wbox(m - .2, m + .2, 1.8, 2.05, .06, MAT.paint, black, .008); wbox(m - .16, m + .16, 1.9, 1.96, .065, MAT.glow, [.08, .3, .26], 0); } // sign
        if (T.wall !== MAT.wood && T.wall !== MAT.tile) into(3, () => { for (let k = 0; k < cnt; k++) for (const e of [.09, w - .09]) for (const y of [.52, 1.27, 1.53, 3.5]) { const a = a0 + k * w + e; wbox(a - .013, a + .013, y - .013, y + .013, y < 1.4 ? .08 : .055, MAT.paint, grey, 0); } }); // bolts
      }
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
  for (let k = 0; k < 2; k++) { const a = [.6 + rnd() * 4.8, 3.6, .3 + rnd() * .3], b = [.6 + rnd() * 4.8, 3.6, zEnd - .4], q = [], sag = .25 + .5 * rnd(); for (let t = 0; t <= 10; t++) q.push([a[0] + (b[0] - a[0]) * t / 10, 3.6 - sag * 4 * (t / 10) * (1 - t / 10), a[2] + (b[2] - a[2]) * t / 10]); into(3, () => as(SURF.plastic, () => tube(q, .014, 5, MAT.paint, [.07, .07, .07], .35))); }

  { // tiles between the ribs, a duct along one side, a cable tray along the other
    const bays = [.25, 1.08, 2.43, 3.93, 5.28, across ? 6 : zEnd], span = across ? zEnd : 6;
    into(3, () => { for (let b = 0; b < 5; b++) for (let k = 0; k < 4; k++) { const l = (span - .25) / 4, p0 = bays[b] + (b ? .1 : .02), p1 = bays[b + 1] - .02, q0 = .25 + k * l + .02, q1 = q0 + l - .04, y = 3.72 - .012 * rnd(); if (rnd() < .12) continue; const c = ceil.map(x => x * (.85 + .25 * rnd())); box(across ? [p0, y, q0] : [q0, y, p0], across ? [p1, 3.75, q1] : [q1, 3.75, p1], MAT.conc, c, 0, { skip: 'y+' }); } });
    const D = (a0, a1, y0, y1, b0, b1, m, c, bev, o) => box(across ? [b0, y0, a0] : [a0, y0, b0], across ? [b1, y1, a1] : [a1, y1, b1], m, c, bev, o); // a: across the duct, b: along it
    const end = across ? 6 : zEnd, wide = across ? zEnd : 6, da = wide - .85, duct = T.trim.map(x => x * .25 + .36);
    if (rnd() < .7) { D(da, da + .5, 3.18, 3.5, .25, end, MAT.paint, duct, .02); for (let b = .8; b < end - .3; b += 1.1) D(da - .03, da + .53, 3.15, 3.53, b, b + .05, MAT.paint, duct.map(x => x * .7), .01); for (let k = 0; k < 6; k++) D(da + .08, da + .42, 3.165, 3.185, 1.95 + k * .06, 1.98 + k * .06, MAT.paint, darkM, 0); }
    else { for (const a of [da, da + .3]) D(a, a + .02, 3.42, 3.48, .25, end, MAT.paint, darkM, 0); into(3, () => { for (let b = .4; b < end; b += .3) D(da, da + .32, 3.42, 3.435, b, b + .03, MAT.paint, darkM, 0); }); for (let k = 0; k < 4; k++) { const a = da + .06 + k * .06, q = []; for (let t = 0; t <= 8; t++) q.push(across ? [.25 + (end - .25) * t / 8, 3.45 + .012 * rnd(), a + .02 * rnd()] : [a + .02 * rnd(), 3.45 + .012 * rnd(), .25 + (end - .25) * t / 8]); as(SURF.plastic, () => tube(q, .016, 5, MAT.paint, pick([[.08, .08, .08], [.5, .12, .05], [.1, .16, .3], [.45, .4, .1]]))); } }
  }
  if (rnd() < .5) { const x = pick([1.7, 4]), z = pick([1.7, 4]); box([x, .24, z], [x + .6, .262, z + .6], MAT.paint, metal, .006, { skip: 'y-' }); box([x + .04, .25, z + .04], [x + .56, .2625, z + .56], MAT.paint, [.03, .03, .03], 0, { skip: 'y-' }); for (let k = 0; k < 9; k++) box([x + .04, .25, z + .055 + k * .057], [x + .56, .268, z + .08 + k * .057], MAT.paint, metal, 0, { skip: 'y-' }); } // floor grate
  into(3, () => { // litter: scraps, flakes and small parts where it is dirty
    for (let k = 0; k < 40; k++) { const x = .45 + rnd() * 5.1, z = .45 + rnd() * (zEnd - .9), d = decay(i * RS + x, j * RS + z), a = rnd() * 6.28, s = .02 + .07 * rnd() * rnd(), kind = rnd(); if (d[3] < .3 + .3 * rnd()) continue;
      const c = kind < .5 ? T.wc.map(v => v * (.5 + .4 * rnd())) : kind < .75 ? [.62, .6, .52] : [.35, .2, .12], u = [Math.cos(a) * s, 0, S(a) * s], v = [-S(a) * s * .7, 0, Math.cos(a) * s * .7], y = .254 + .004 * rnd();
      poly([[x - u[0] - v[0], y, z - u[2] - v[2]], [x + u[0] - v[0], y + .006, z + u[2] - v[2]], [x + u[0] + v[0], y + .012, z + u[2] + v[2]], [x - u[0] + v[0], y, z - u[2] + v[2]]], [0, 1, 0], kind < .5 ? T.wall : MAT.paint, c); }
  });

  // ---- lamp
  const L = lampOf(i, j), lx = L.x - i * RS, lz = L.z - j * RS, on = L.r > 0;
  box([lx - L.hx - .05, 3.52, lz - L.hz - .05], [lx + L.hx + .05, 3.62, lz + L.hz + .05], MAT.paint, [.16, .16, .16], .015);
  const lm = Math.max(L.r, L.g, L.b) || 1;
  poly([[lx - L.hx, 3.515, lz - L.hz], [lx + L.hx, 3.515, lz - L.hz], [lx + L.hx, 3.515, lz + L.hz], [lx - L.hx, 3.515, lz + L.hz]], [0, -1, 0], on ? MAT.glow : MAT.paint, on ? [L.r / lm, L.g / lm, L.b / lm] : [.3, .3, .3]);
  for (const s of [-1, 1]) into(3, () => tube([[lx + s * L.hx * .7, 3.6, lz + s * L.hz * .7], [lx + s * L.hx * .7, 3.76, lz + s * L.hz * .7]], .015, 5, MAT.paint, [.1, .1, .1]));

  // ---- plants, straight from the decay map
  for (let k = 0; k < 46; k++) {
    const x = .4 + rnd() * 5.4, z = .4 + rnd() * (zEnd - .8), e = Math.min(x - .25, 6 - x, z - .25, zEnd - z), d = decay(i * RS + x, j * RS + z);
    if (d[1] * (1.15 - e * .55) < .5 + rnd() * .35) continue;
    const vx = Math.floor(x * 4), vz = Math.floor(z * 4); if (vox[(vx + VR * (1 + VY * vz)) * 4 + 3] || busy.some(([a, b]) => x > a[0] - .1 && x < b[0] + .1 && z > a[2] - .1 && z < b[2] + .1)) continue;
    fern([x, .24, z], .16 + .34 * rnd() * d[1]);
  }
  use(3);
  for (let k = 0; k < 9; k++) { // hanging vines
    const x = .5 + rnd() * 5, z = rnd() < .5 ? .42 : zEnd - .2, d = decay(i * RS + x, j * RS + z); if (d[1] < .45) continue;
    const l = .4 + rnd() * 1.1, q = []; for (let t = 0; t <= 6; t++) q.push([x + Math.sin(t * 1.3 + k) * .04, 3.72 - l * t / 6, z + Math.cos(t + k) * .03]);
    tube(q, .007, 3, MAT.leaf, [.2, .26, .08]);
    for (let t = 1; t <= 6; t++) for (let e = 0; e < 3; e++) blade(q[t], rnd() * 6.28, .1 + .07 * rnd(), .024, .02, green(), .07);
  }

  // The voxels as they are without movable objects, kept so the room can be rebuilt when one moves.
  const base = vox.slice(); for (const o of objs) stampProp(vox, o, i, j); distances(vox);

  // ---- pack
  const field = new Uint8Array(FR * FR * 4);
  for (let z = 0; z < FR; z++) for (let x = 0; x < FR; x++) decay(i * RS + (x + .5) * RS / FR, j * RS + (z + .5) * RS / FR).forEach((v, e) => field[(x + z * FR) * 4 + e] = v * 255);
  let wet = 0; for (let k = 0; k < field.length; k += 4) wet = Math.max(wet, field[k] / 255);
  return { i, j, wet: wet > .27, gloss: T.floor === MAT.tile, ...pack(`room ${i},${j}`), vox: vox.buffer, base: base.buffer, objs, field: field.buffer, lamp: L };
}

const doorColour = T => T.trim.map(x => x * .5 + .16);
// Everything drawn as instances shares one buffer: both halves of a sliding door, for both wall directions, in every
// theme's colours, then the objects.
export function instancedMeshes() {
  const M = mesher(null), { box, count } = M, doors = [];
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
    doors.push([first, count() - first]);
  }
  const props = propMeshes(M); return { ...M.pack('instanced meshes', 65535, 1e6), doors, props };
}

// ---- the far corridor table: 5 texels per room, enough to draw a room as a plain lit box
export const FARN = 64;
const farT = new Uint8Array(FARN * NZ * 5 * 4), farHas = new Array(FARN).fill(NaN);
export function farTable(i0) { // a ring: moving one room on only needs one new column
  const t = farT, avg = { 0: .44, 2: .22, 3: .5, 4: .2, 5: .36 };
  for (let i = i0 - 28; i < i0 + 36; i++) { const col = ((i % FARN) + FARN) % FARN; if (farHas[col] === i) continue; farHas[col] = i; for (let j = 0; j < NZ; j++) {
    const T = THEMES[themeOf(i, j)], L = lampOf(i, j), x = ((i % FARN) + FARN) % FARN, put = (k, a) => a.forEach((v, e) => t[(x + (j * 5 + k) * FARN) * 4 + e] = Math.max(0, Math.min(255, v)));
    let moss = 0, water = 0; for (const a of [1.5, 4.5]) for (const b of [1.5, 4.5]) { const d = decay(i * RS + a, j * RS + b); moss += d[1] / 4; water += d[0] / 4; }
    const tint = (c, m, dirt) => c.map(v => Math.sqrt(v * v * 1.7 * avg[m] * dirt) * 255), fl = tint(T.fc, T.floor, .8 - .3 * water), mo = [.085, .125, .02].map(v => Math.sqrt(v) * 255), mk = smooth(.3, .7, moss);
    const edge = ax => doorAt(ax, i, j) ? SHUT : ax ? edgeZ(i, j) : edgeX(i, j);
    put(0, [edge(0), edge(2), L.hx > .5 ? 1 : 0, 255]); put(1, [L.r * 8, L.g * 8, L.b * 8, 255]); put(2, [...tint(T.wc, T.wall, .75), 255]); put(3, [...fl.map((v, e) => v + (mo[e] - v) * mk), 255]); put(4, [...tint(T.trim, MAT.paint, .7), 255]);
  } }
  return t;
}

// Worker entry
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = e => { const r = genRoom(e.data.i, e.data.j); self.postMessage(r, [r.vb, r.ib, r.sf.buffer, r.box.buffer, r.vox, r.base, r.field]); };

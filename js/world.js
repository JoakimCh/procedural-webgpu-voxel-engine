// WORLD GENERATOR: pure maths, no GPU. Runs in a worker (see bottom), also importable.
// It builds one 6 x 6 m cell of the current deck; what the cell is comes from the ship's plan (deck.js), what stands in it from interior.js.
// One call returns: a merged mesh, its 25 cm voxels, its decay map and its lamp.

import { MAT, STRIDE, MAXV, MAXI, mesher } from './mesh.js';
import { SURF } from './surfaces.js';
import { SETS, leave } from './things.js';
import { litter } from './litter.js';
import { LEVELS } from './locks.js';
import { hangOn } from './wallthings.js';
import { KINDS, propMeshes, stampProp } from './props.js';
import { CUBICLE } from './plumbing.js';
const ROWS = { stalls: ['stall', 2], showers: ['shower', 2], privy: ['stall', 1] };   // cubicles side by side: which, and how many at most
import { SHAFT as WELL } from './ship.js';
import { THEMES, lookOf, makePieces } from './interior.js';
import { deck, hallAt, edge, roomAt, roomId, dampAt, anchor, climbsAt, holesAt, shaftAt, thick, crawlAt, hatchesAt, signsAt, linesAt, ductAt, airAt, fitsAt, lostAt, railsAt, trailsAt, planned, INSET, useShip, useDeck, plan } from './deck.js';
import { LIMITS } from './ship.js';
export { STRIDE, MAXV, MAXI };
export const INST = 9;       // floats per instance: xyz, lamp flicker, cos, sin, decay-map offset xz, tint (rgba8, 127 = 1)

export const RS = 6;        // room size, metres
export const VR = 24;       // voxels per room side (25 cm)
export const VY = 16;       // voxels in height (4 m)
export const NX = 7, NZ = 5;// loaded window, in cells: it follows the player along and across
export const FR = 48;       // decay-map texels per room side
export const SOLID = 0, DOOR = 1, ARCH = 2, WIN = 3, GAP = 4, SHUT = 5; // GAP: no wall, the room goes on. SHUT: a doorway with a closed door, far table only
// opening shapes: [from, to, bottom, top] in metres along the wall
export const OPEN = { 1: [2.25, 3.75, .25, 2.75], 2: [1, 5, .25, 3.25], 3: [.75, 5.25, .75, 3.25], 4: [0, 6, .25, 3.75] };
export const OPENS = t => t === DOOR || t === ARCH || t === GAP;   // a person can pass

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
// The plan says how damp, overgrown and rusty a room is; noise says where in the room.
export function decay(x, z) {
  const q = roomAt(Math.floor(x / RS), Math.floor(z / RS)); if (!q) return [0, 0, 0, 0]; const w = dampAt(x, z), d = fbm(x * .17, z * .17, 11 + q.d * 7), s = q.d * 7;
  return [
    smooth(.52, .66, d * .55 + w * .5),                                                                                  // water
    smooth(.46, .66, fbm(x * .23 + 9, z * .23, 21 + s) * .42 + d * .12 + q.growth * .45 + q.mould * .18 + w * .1),    // moss
    smooth(.42, .68, q.wood ? q.rot > 0 ? fbm(x * .3, z * .3 + 5, 31 + s) * .7 + q.rot * .32 : 0 : fbm(x * .3, z * .3 + 5, 31 + s) * .75 + q.rust * .25),   // rust; in wooden rooms rot, and none where it is dry
    fbm(x * .6, z * .6, 41 + s)];                                                                                        // dirt
}

// Wall on the low side of a cell. Both neighbours ask the same question and get the same answer.
export const edgeX = (i, j) => edge(0, i, j), edgeZ = (i, j) => edge(1, i, j);
// Most doorways have a sliding door in them. ax: 0 = wall on the low x side, 2 = low z side.
export const doorAt = (ax, i, j) => (ax ? edgeZ(i, j) : edgeX(i, j)) === DOOR && (H(i, j, 8 + ax, deck.d) < .85 || !!planned(ax >> 1, i, j)?.lock);
export const themeOf = (i, j) => { const q = roomAt(i, j); if (!q) return 0; const t = lookOf(q).t; return THEMES[t].door ?? t; };   // which doors go with it
// A room's own shade of its theme; soot where it burned.
export function coat(q) { const T = THEMES[lookOf(q).t], k = q.state === 'burnt' ? .3 : .9 + .16 * H(q.id, 3), hue = [0, 1, 2].map(e => 1 + .1 * (H(q.id, 4, e) - .5)), c = (a, m) => a.map((x, e) => Math.min(1, x * m * hue[e])); return { ...T, wc: c(T.wc, k), fc: c(T.fc, q.state === 'burnt' ? .4 : k), trim: c(SECTION[q.section], q.state === 'burnt' ? .5 : 1) }; }

import { hang, place, SECTION } from './plates.js';
import { TRAILS, LANE_W, laneAt, sidesOf } from './trails.js';
import { drawLines, drawDuct, COLOURS } from './lines.js';
import { RAIL, STAND } from './fittings.js';
import { mend } from './power.js';
import { crawlBoxes, has, RUN, LINK, SPOT, HOLE, MOUTHS, LANE, FLOOR, ROOF as LID, ductBoxes, DUCT, DUCT_FLOOR, MOUTH, GRILLE } from './crawl.js';
const lengthwise = (q, i, j) => q.type === 'lift' || q.type === 'corridor' ? !thick(i, j, 0) || !thick(i, j, 1) : H(q.id, 5) < .5;   // which way ribs, pipes, ducts and lamps run, the same all through a room
export function lampOf(i, j) {
  const q = roomAt(i, j); if (!q) return null; const big = q.w * q.h > 1, h = H(i, j, 4, deck.d), red = q.lamps === 'emergency', c = red ? [1, .2, .07] : THEMES[lookOf(q).t].lamp, along = lengthwise(q, i, j);
  const look = lookOf(q), I = q.lamps === 'off' || (big ? h < .14 : h < .03) ? 0 : red ? 5 : (15 + 9 * H(i, j, 6)) * (THEMES[look.t].dim ?? 1) * (look.dim ?? 1);
  const hall = hallAt(i, j); if (hall?.up) { // in a tall room, all but the highest hang under the walkway; the middle has none
    const x = hall.x0 ? 1.1 : hall.x1 < 6 ? 4.9 : 0, z = hall.z0 ? 1.1 : hall.z1 < 6 ? 4.9 : 0; if (!x && !z) return { x: i * RS + 3, y: 3.5, z: j * RS + 3, hx: .1, hz: .1, r: 0, g: 0, b: 0, flicker: 0, none: true }; const l = !!z;
    return { x: i * RS + (l ? 3.1 : x), y: 3.5, z: j * RS + (l ? z : 3.1), hx: l ? 1.1 : .16, hz: l ? .16 : 1.1, r: c[0] * I, g: c[1] * I, b: c[2] * I, flicker: h > .95 && I > 0 ? 1 : 0 }; }
  const air = ductAt(i, j), off = air >> (along ? 2 : 0) & 1 ? .6 : 0, half = off ? .75 : 1.1;   // shorter, beside a duct that runs across
  return { x: i * RS + 3.1 - (along ? off : 0), y: 3.5, z: j * RS + (q.type === 'lift' ? 4.1 : 3.1 - (along ? 0 : off)), hx: along ? half : .16, hz: along ? .16 : half, r: c[0] * I, g: c[1] * I, b: c[2] * I, flicker: h > .95 && I > 0 ? 1 : 0 };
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
  const q0 = roomAt(i, j), T = coat(q0), look = lookOf(q0), D0 = deck.d;
  const vox = new Uint8Array(VR * VY * VR * 4);
  let rs = 100; const rnd = () => H(i + D0 * 131, j, 7, rs++);

  // ---- voxels
  const stamp = (a, b, c, glow = 0) => {
    const lo = k => Math.max(0, Math.ceil(a[k] * 4 - .5)), hi = (k, n) => Math.min(n, Math.ceil(b[k] * 4 - .5));
    for (let z = lo(2); z < hi(2, VR); z++) for (let y = lo(1); y < hi(1, VY); y++) for (let x = lo(0); x < hi(0, VR); x++) {
      const o = (x + VR * (y + VY * z)) * 4;
      for (let k = 0; k < 3; k++) vox[o + k] = Math.min(255, c[k] * 255);
      vox[o + 3] = glow ? 255 : 128;
    }
  };
  const { vert, poly, box, tube, blade, as, into, use, shift, pack, size } = mesher(stamp);
  const green = () => { const h = rnd(); return [.16 + .22 * h, .34 + .2 * rnd(), .07 + .06 * h]; };
  const fern = (p, s) => { if (size() > 22000) return; const n = 7 + Math.floor(rnd() * 5), o = rnd() * 6; for (let k = 0; k < n; k++) blade(p, o + k / n * 6.283 + rnd() * .4, s * (.6 + .5 * rnd()), .045 * (.7 + s), s * (.7 + .6 * rnd()), green(), s * (.5 + .5 * rnd())); };

  // ---- shell
  // A wall belongs to the cell on its far side. At the hull there is no such cell: then this one holds it, and ends 25 cm sooner.
  const types = { x0: edgeX(i, j), x1: edgeX(i + 1, j), z0: edgeZ(i, j), z1: edgeZ(i, j + 1) }, lastX = roomId(i + 1, j) < 0, lastZ = roomId(i, j + 1) < 0;
  const xEnd = lastX ? 5.75 : 6, zEnd = lastZ ? 5.75 : 6, x0 = types.x0 === GAP ? 0 : .25, z0 = types.z0 === GAP ? 0 : .25, dark = T.wc.map(x => x * .35), ceil = [.5, .5, .49];
  // The space you can use: the shell, or the narrower inside of a corridor.
  const narrow = q0.type === 'corridor', deep = [0, 1, 2, 3].map(k => thick(i, j, k)), nx0 = deep[0] ? INSET : x0, nx1 = deep[1] ? 6 - INSET : xEnd, lift = q0.type === 'lift' ? shaftAt(i, j) : null, nz0 = deep[2] ? INSET : lift ? WELL.wall : z0, nz1 = deep[3] ? 6 - INSET : zEnd, inWall = (x, z) => openAt(x, z, false, .1) || lift && z < WELL.wall || narrow && ((x < INSET || x > 6 - INSET) && (z < INSET || z > 6 - INSET) || x < nx0 || x > nx1 || z < nz0 || z > nz1);
  const rot = T.wall === MAT.wood ? Math.min(1, (q0.rot || 0) * 1.1 + (q0.state === 'rotten' ? .35 : 0)) : 0, spoil = (c, k) => c.map((x, e) => x * (1 - k * [.62, .6, .66][e]));   // wood goes dark and grey as it rots
  stamp([0, 0, 0], [6, .25, 6], T.fc); stamp([0, 3.75, 0], [6, 4, 6], ceil);
  // Where stairs, ladders and shafts go through, floor and ceiling really are open: no voxels, no faces, only the edge of the deck.
  const holes = lift && deck.d === lift.from ? [...holesAt(i, j), { up: false, lift: true, x0: WELL.x0, x1: WELL.x1, z0: WELL.z0, z1: WELL.z1 }] : holesAt(i, j), hall = hallAt(i, j), openAt = (x, z, up, m = 0) => holes.some(h => h.up === up && x > h.x0 - m && x < h.x1 + m && z > h.z0 - m && z < h.z1 + m);
  for (const h of holes) { const y = h.up ? VY - 1 : 0; for (let z = h.z0 * 4; z < h.z1 * 4; z++) for (let x = h.x0 * 4; x < h.x1 * 4; x++) vox[(x + VR * (y + VY * z)) * 4 + 3] = 0; }
  const slab = (y, up, m, c) => { const mine = holes.filter(h => h.up === up), cuts = (a, b) => [...new Set([0, 6, ...mine.flatMap(h => [h[a], h[b]])])].sort((p, q) => p - q), X = cuts('x0', 'x1'), Z = cuts('z0', 'z1');
    for (let a = 0; a + 1 < X.length; a++) for (let b = 0; b + 1 < Z.length; b++) if (!openAt((X[a] + X[a + 1]) / 2, (Z[b] + Z[b + 1]) / 2, up)) poly([[X[a], y, Z[b]], [X[a + 1], y, Z[b]], [X[a + 1], y, Z[b + 1]], [X[a], y, Z[b + 1]]], [0, up ? -1 : 1, 0], m, c); };
  use(1); slab(.25, false, T.floor, T.floor === MAT.wood ? spoil(T.fc, rot * .8) : T.fc); slab(3.75, true, MAT.conc, ceil); use(0);
  for (const { up, lift: shaft, x0: a, x1: b, z0: c, z1: d } of holes) { const y = up ? 3.75 : 0, Y = y + .25, side = (x, z, X, Z, n) => poly([[x, y, z], [X, y, Z], [X, Y, Z], [x, Y, z]], n, MAT.paint, T.trim.map(v => v * .45), .85); if (a) side(a, c, a, d, [1, 0, 0]); if (b < 6) side(b, c, b, d, [-1, 0, 0]); if (c) side(a, c, b, c, [0, 0, 1]); if (d < 6) side(a, d, b, d, [0, 0, -1]); if (shaft) continue;
    const [e, f] = up ? [3.69, 3.76] : [.24, .272], w = .07; for (const [p, q, r, s, wall] of [[a - w, a, c - w, d + w, a < .5], [b, b + w, c - w, d + w, b > 5.5], [a, b, c - w, c, c < .5], [a, b, d, d + w, d > 5.5]]) if (!wall) box([p, e, r], [q, f, s], MAT.paint, T.trim, .008); }

  // ---- furniture: corners and the middle of solid walls, so the cross through the doorways stays walkable.
  // Static pieces go into the room mesh. Pieces that move or open are only listed; js/objects.js brings them to life.
  const objs = [], busy = []; // busy: boxes no wall fixture may touch
  const S = Math.sin, tint = c => c.map(x => Math.min(1, x));
  let clean = [i * RS + 3, j * RS + 3], least = 9; for (let a = 1; a < 6; a++) for (let b = 1; b < 6; b++) { const p = [i * RS + a, j * RS + b], d = decay(...p), w = d[2] + d[1]; if (w < least) { least = w; clean = p; } } // furniture you can open wears like the room's cleanest spot, so it stays readable
  const obj = (k, x, z, y, yaw, c = [1, 1, 1]) => { objs.push({ home: KINDS[k].open ? clean : undefined, d: D0, id: `${D0}:${i},${j},${objs.length}`, k, x: i * RS + x, y, z: j * RS + z, yaw, tint: tint(c) }); };
  // What goes up into the ceiling goes on to the real one in the open middle of a tall room. A mesh ends 8 m up: with more above, it ends in a capped stub.
  let high = false; const rise = hall?.up ? (q0.d + q0.tall - 1 - deck.d === 1 ? 4 : -1.2) : 0, risen = p => { if (!rise || p[1] < 3.4 || !openAt(p[0], p[2], true)) return p; if (rise > 0) high = true; return [p[0], p[1] + rise, p[2]]; };
  const faceIn = m => (p, n, mt, c) => { const o = m([0, 0, 0]), e = m(n); poly(p.map(m), [0, 1, 2].map(k => Math.round(e[k] - o[k])), mt, c); };   // a flat face in such a frame
  // Local frame of a piece: x along the wall, z out into the room. q = quarter turns.
  const frame = (x, z, q, w, d, h) => {
    const m = p => q === 0 ? [x + p[0], p[1], z + p[2]] : q === 1 ? [x + p[2], p[1], z - p[0]] : q === 2 ? [x - p[0], p[1], z - p[2]] : [x - p[2], p[1], z + p[0]];
    const bb = (a, b) => { const p = m(a), r = m(b); return [p.map((v, e) => Math.min(v, r[e])), p.map((v, e) => Math.max(v, r[e]))]; };
    busy.push(bb([-w / 2, .25, 0], [w / 2, .25 + h, d]));
    return { m, box: (a, b, mt, c, bev = .012, o = {}) => box(...bb(a, b), mt, c, bev, o), tube: (p, ...a) => tube(p.map(m).map(risen), ...a), face: faceIn(m), stamp: (a, b, c, glow) => stamp(...bb(a, b), c, glow),
      plate: (y, c, u = -w / 2, v = w / 2) => { const m = (Math.floor(y * 4 - .04) + .5) / 4; stamp(...bb([u, m - .01, 0], [v, m + .01, d]), c); },      // a thin top or shelf at height y: light does not pass it, but reaches in below
      solid: (u = -w / 2, v = w / 2) => { const [a, b] = bb([u, .25, 0], [v, .25 + h, d]); objs.push({ d: D0, id: `${D0}:${i},${j},${objs.length}`, k: 'block', x: i * RS + (a[0] + b[0]) / 2, y: .25, z: j * RS + (a[2] + b[2]) / 2, yaw: 0, hx: (b[0] - a[0]) / 2, hz: (b[2] - a[2]) / 2, h, tint: [1, 1, 1] }); } };
  };
  // Behind the walls: hatches in this cell's walls, and crawlways. mouths[k]: one crosses the floor where the corridor goes on to side k, out of one wall's end and into the other's.
  const bits = crawlAt(i, j), hatches = hatchesAt(i, j), holeAt = (k, inner) => hatches.some(q => q.k === k && q.inner === inner) ? HOLE : null, mouths = [0, 1, 2, 3].map(k => narrow && !deep[k] && has(bits, RUN, k)), mouth = k => mouths[k] ? MOUTHS[k & 1] : null;
  for (let k = 0; k < 4; k++) if (narrow && has(bits, RUN, k)) { const [a, b] = LANE[k & 1]; busy.push(k < 2 ? [[a - .1, .25, 0], [b + .1, LID, 6]] : [[0, .25, a - .1], [6, LID, b + .1]]); }
  const X0 = narrow ? nx0 : x0, X1 = narrow ? nx1 : xEnd, Z0 = narrow ? nz0 : z0, Z1 = narrow ? nz1 : zEnd;
  const plates = signsAt(i, j), boards = place(plates, { plane: k => narrow ? deep[k] ? INSET : .25 : k === 0 || k === 2 ? .25 : k === 1 ? 6 - xEnd : 6 - zEnd }); for (const { a, b } of boards) busy.push([a.map(v => v - .04), b.map(v => v + .04)]);   // known before anything else goes on a wall
  for (const { h, k, inner } of hatches) if (inner || !narrow) { const pl = narrow ? k & 1 ? 6 - INSET : INSET : k & 1 ? 6 : .25, q = [1, 3, 0, 2][k], e = pl + (k & 1 ? -.02 : .02), [x, z] = k < 2 ? [e, 3] : [3, e]; frame(x, z, q, 1.4, .9, 1.4); obj('hatch', x, z, .25, [0, Math.PI / 2, Math.PI, -Math.PI / 2][q], h.kind === 'bot' ? [.75, 1, 1.15] : [1.1, 1, .9]); Object.assign(objs.at(-1), { id: `${D0}:hatch ${h.name}`, hatch: h.name, open: h.state === 'open' ? 1 : 0, jam: h.state === 'jammed' }); }
  // Air ducts one can crawl in. through: does one pass this wall? Where it opens into a room there is a fan in the wall, and rungs under it.
  const air = ductAt(i, j), through = k => (air >> k & 1 || air >> MOUTH + k & 1) === 1, DM = (DUCT[0] + DUCT[1]) / 2;
  for (const q of airAt(i, j)) { const yaw = [0, Math.PI / 2, Math.PI, -Math.PI / 2], own = (id, more) => Object.assign(objs.at(-1), { id: `${D0}:${q.kind} ${q.name}`, [q.kind]: q.name }, more);
    if (q.kind === 'grille') { const off = q.state === 'fallen off'; obj('grille', DM + (off ? -.5 : 0), DM + (off ? .3 : 0), off ? .25 : DUCT_FLOOR - .05, 0, [1, 1, 1]); own(q, { jam: q.state === 'screwed shut' }); }
    else if (q.kind === 'damper') { obj('damper', q.ax ? DM : 5.88, q.ax ? 5.88 : DM, DUCT_FLOOR, yaw[q.ax ? 2 : 3], [1, 1, 1]); own(q, { open: q.state === 'open' ? 1 : q.state === 'stuck' ? .35 : 0, jam: q.state === 'stuck' }); }
    else { const e = q.k & 1 ? 5.9 : .14, w = [1, 3, 0, 2][q.k]; obj('fan', q.k < 2 ? e : DM, q.k < 2 ? DM : e, DUCT_FLOOR - .04, yaw[w], [1, 1, 1]); own(q, { broken: q.broken, room: q.room }); busy.push(q.k < 2 ? [[q.k & 1 ? 5.4 : 0, .25, 3.4], [q.k & 1 ? 6 : .6, 4, 5]] : [[3.4, .25, q.k & 1 ? 5.4 : 0], [5, 4, q.k & 1 ? 6 : .6]]); } }
  const underAir = (x, z, m = .05) => ductBoxes(air & 15).some(([a, b]) => x > a[0] - m && x < b[0] + m && z > a[2] - m && z < b[2] + m);
  const pick = a => a[Math.floor(rnd() * a.length)], paintC = () => pick([[.6, .2, .08], [.16, .3, .42], [.62, .5, .12], [.34, .42, .36], [.5, .48, .44]]);
  const lid = (p, w, c) => { const q = []; for (let k = 0; k < 7; k++) q.push([p[0] + Math.cos(k / 7 * 6.2832) * w, p[1], p[2] + S(k / 7 * 6.2832) * w]); poly(q, [0, 1, 0], MAT.paint, c); };
  const bottle = (F, x, y, z) => { const h = .12 + .12 * rnd(), c = paintC(), w = .03 + .02 * rnd(); F.tube([[x, y, z], [x, y + h, z]], w, 7, MAT.paint, c); lid(F.m([x, y + h, z]), w, c.map(v => v * .8)); F.tube([[x, y + h, z], [x, y + h + .05, z]], w * .4, 6, MAT.paint, c); lid(F.m([x, y + h + .05, z]), w * .4, [.12, .12, .12]); };
  const left = SETS[q0.kind] || SETS[q0.type] || SETS[q0.section], near = { used: 0, size, fine: f => into(3, f), as, SURF, leaves: (p, s) => fern(p, s), lit: q0.live && q0.lamps !== 'off' };
  const clutter = (F, x0, x1, y, z0, z1, room, what = left) => leave(F, { x0, x1, y, z0, z1, room }, what, rnd, near);   // things left on a surface
  const metal = T.trim.map(x => x * .45 + .2), darkM = [.13, .13, .13];
  const lineSet = linesAt(i, j), has2 = ['water', 'coolant'].filter(s => lineSet?.[s]);   // pipes down a wall only where there is one to come from
  const pieces = makePieces({ poly: (...a) => into(3, () => poly(...a)), cell: [i, j], flow: has2.map(s => COLOURS[s]), T, rnd, pick, metal, darkM, paintC, clutter, lid, bottle, as, into, fernAt: fern, vigil: q0.vigil, dead: shaftAt(i, j)?.stuck || !q0.live || !!look.must && q0.lamps === 'off' });
  const must = [...look.must?.[((i - q0.x) + (j - q0.z) * q0.w) % look.must.length] || []];   // still to be placed in this cell
  if (q0.camp && (i - q0.x) + (j - q0.z) * q0.w < 2) must.push('camp');   // beds on the floor, where people stayed on
  const tints = { locker: T.trim.map(x => x * .7 + .55), cabinet: T.trim.map(x => x * .7 + .6), drawers: T.trim.map(x => x * .6 + .65) }, full = look.full ?? .85, noWall = [types.x0 === GAP, types.x1 === GAP, types.z0 === GAP, types.z1 === GAP];
  const got = k => { const n = must.indexOf(k); if (n >= 0) must.splice(n, 1); };
  const YAW = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (const f of fitsAt(i, j)) { // what the plan gives a fixed place, see fittings.js
    const [w, d, h, make] = pieces[f.piece], F = frame(f.x - i * RS, f.z - j * RS, f.q, w, d, h); make(F, narrow ? { ...f, roof: 3.74 } : f); const one = (k, a, y, b, turn, c) => { const p = F.m([a, 0, b]); obj(k, p[0], p[2], y, YAW[f.q] + turn, c); }, worn = f.whole ? [1, 1, 1] : [.62, .58, .54];
    if (f.piece === 'dock' && f.bot) one(f.bot === 'robot' ? 'parkedRobot' : 'parkedGardener', 0, .265, .39, 0, worn); if (f.piece === 'stand') one('openRobot', 0, STAND.top + .01, .33, Math.PI / 2, [.8, .76, .72]);
    if (f.lamp) { const at = (a, y, b) => [a, y, b]; F.tube([at(.1, 3.72, .3), at(.1, 2.75, .3), at(0, 2.6, .35)], .025, 7, MAT.paint, metal); F.tube([at(0, 2.5, .35), at(0, 2.6, .35)], .26, 16, MAT.paint, [.68, .7, .68]); F.box([-.12, 2.49, .23], [.12, 2.502, .47], q0.lamps === 'on' ? MAT.glow : MAT.paint, q0.lamps === 'on' ? [.8, .85, .8] : [.3, .3, .3], 0); }
  }
  for (const c of deck.S.cards || []) if (c.d === D0 && c.i === i && c.j === j) { obj('card', c.x - i * RS, c.z - j * RS, .25, 1 + c.x, LEVELS[c.level].colour.map(v => v * 2.6)); objs.at(-1).level = c.level; }   // see locks.js
  for (const f of lostAt(i, j)) { // what people dropped, see traces.js
    if (f.what === 'case') { const c = pick([[.42, .2, .12], [.16, .24, .32], [.3, .32, .26], [.46, .38, .24]]); obj('case', f.x - i * RS, f.z - j * RS, .25, f.yaw * Math.PI / 2 + .5 * (rnd() - .5), c.map(v => v * 2.2)); continue; }
    const F = frame(f.x - i * RS, f.z - j * RS, f.yaw, .4, .36, .1); clutter(F, -.24, .28, .252, 0, .4, .9, [f.what]); }
  for (const r of railsAt(i, j)) { // the rail of an arm (js/railarm.js), hung from the ceiling
    const c0 = (r.ax ? j : i) * RS, a = Math.max(r.a, c0) - c0, b = Math.min(r.b, c0 + RS) - c0, m = r.at - (r.ax ? i : j) * RS; if (b <= a || m < 0 || m > RS) continue; const bar = (u, v, w, y0, y1, c, bev = .006) => box(r.ax ? [m - w, y0, u] : [u, y0, m - w], r.ax ? [m + w, y1, v] : [v, y1, m + w], MAT.paint, c, bev), yellow = [.7, .53, .1];
    bar(a, b, RAIL.wide, RAIL.y0, RAIL.y0 + .025, yellow); bar(a, b, .02, RAIL.y0 + .02, RAIL.y1, yellow.map(v => v * .8), 0); bar(a, b, RAIL.wide, RAIL.y1 - .02, RAIL.y1, yellow); for (let u = a + .3; u < b; u += 1.35) { bar(u - .012, u + .012, .012, RAIL.y1, 3.76, metal, 0); bar(u - .05, u + .05, .09, RAIL.y1, RAIL.y1 + .02, metal, .004); } if (r.a >= c0) bar(a - .03, a + .03, .1, RAIL.y0 - .05, RAIL.y1 + .02, [.6, .14, .07]); if (r.b <= c0 + RS) bar(b - .03, b + .03, .1, RAIL.y0 - .05, RAIL.y1 + .02, [.6, .14, .07]);
  }
  for (let n = 0; n < 4 && !hall?.down; n++) {   // nothing stands on a walkway
    const cx = n & 1, cz = n >> 1, freeX = noWall[cx], freeZ = noWall[2 + cz], X = freeX ? (cx ? 5.4 : .6) : cx ? nx1 - .12 : nx0 + .12, Z = freeZ ? (cz ? 5.4 : .6) : cz ? nz1 - .12 : nz0 + .12, sx = cx ? -1 : 1, sz = cz ? -1 : 1;
    if (narrow && (!deep[cx] && !deep[2 + cz] || mouths[cx] || mouths[2 + cz])) continue;            // the corner of a crossing is solid, and nothing stands where a crawlway comes out
    if (fitsAt(i, j).some(f => f.piece === 'mains' ? freeX || freeZ : (narrow || f.piece === 'kiosk' || f.piece === 'vending') && f.x - i * RS > 3 === !!cx && f.z - j * RS > 3 === !!cz)) continue;   // nothing in front of what hangs on this end of the wall
    const roomOn = (t, tall, less = 0) => (t === ARCH ? .62 : t === DOOR ? 1.68 : t === WIN ? (tall ? .5 : 1.9) : 2.2) - less, lessX = narrow ? (cx ? 6 - X : X) - .37 : 0, lessZ = narrow ? (cz ? 6 - Z : Z) - .37 : 0; // free wall before the opening begins
    const settle = (w, d, h) => { const lx = roomOn(cz ? types.z1 : types.z0, h > .8, lessX), lz = roomOn(cx ? types.x1 : types.x0, h > .8, lessZ), a = !freeZ && (!narrow || deep[2 + cz]) && w <= lx && (d <= lz || narrow && !deep[cx]), b = !freeX && (!narrow || deep[cx]) && w <= lz && (d <= lx || narrow && !deep[2 + cz]);
      if (freeX && freeZ) { if (w > 2.2 || d > 2.2) return null; const q = look.isle ? H(q0.id, 40) < .5 ? 0 : 2 : 0; return { x: cx ? 4.55 : 1.55, z: (cz ? 4.5 : 1.5) + (q ? d : -d) / 2, q }; }   // no wall near: it stands free, in rows with its like
      if (!a && !b) return null; const alongX = a && (!b || rnd() < .5); // back to the z wall or the x wall
      return alongX ? { x: X + sx * w / 2, z: Z, q: cz ? 2 : 0 } : { x: X, z: Z + sz * w / 2, q: cx ? 3 : 1 }; };
    const put = k => {
      if (pieces[k]) { const [w, d, h, make] = pieces[k], p = settle(w, d, h); if (!p) return false; make(frame(p.x, p.z, p.q, w, d, h)); if (k === 'table' && rnd() < .8) { const o = [p.x + [0, 1, 0, -1][p.q] * .92, p.z + [1, 0, -1, 0][p.q] * .92]; if (Math.abs(o[0] - 3.1) > .75 && Math.abs(o[1] - 3) > .75) obj('stool', ...o, .25, rnd() * 6, metal.map(x => x * 1.5)); } return true; }
      if (tints[k]) { const K = KINDS[k], p = settle(K.hx * 2, K.hz * 2, K.h); if (!p) return false; const o = [[0, 1], [1, 0], [0, -1], [-1, 0]][p.q]; obj(k, p.x + o[0] * K.hz, p.z + o[1] * K.hz, .25, YAW[p.q], tints[k]); const a = p.q & 1 ? [K.hz, K.hx] : [K.hx, K.hz], c = [p.x + o[0] * K.hz, p.z + o[1] * K.hz]; busy.push([[c[0] - a[0], .25, c[1] - a[1]], [c[0] + a[0], .25 + K.h, c[1] + a[1]]]); return true; }
      if (ROWS[k]) { const [name, most] = ROWS[k], { hx, hz, h } = CUBICLE; for (let n = most; n; n--) { const p = settle(n * hx * 2, hz * 2, h); if (!p) continue; const o = [[0, 1], [1, 0], [0, -1], [-1, 0]][p.q], c = T.wc.map((v, e) => v * .75 + T.trim[e] * .35);
        for (let e = 0; e < n; e++) { const u = (e - (n - 1) / 2) * hx * 2, x = p.x + Math.abs(o[1]) * u + o[0] * hz, z = p.z + Math.abs(o[0]) * u + o[1] * hz; obj(name, x, z, .25, YAW[p.q], c); if (rnd() < .4) objs.at(-1).open = 1; } const a = p.q & 1 ? [hz, n * hx] : [n * hx, hz], m = [p.x + o[0] * hz, p.z + o[1] * hz]; busy.push([[m[0] - a[0], .25, m[1] - a[1]], [m[0] + a[0], .25 + h, m[1] + a[1]]]); return true; } return false; }
      if (narrow && (k === 'crates' || k === 'drums') && (roomOn(cz ? types.z1 : types.z0, false, lessX) < .8 || roomOn(cx ? types.x1 : types.x0, false, lessZ) < .8)) return false;
      if (k === 'crates') { const wood = rnd() < .5, c = wood ? [1, 1, 1] : pick([[1, 1, 1], [1.3, .8, .5], [.7, .9, 1.2]]), big = wood ? 'crateW' : 'crateM', a = .37; obj(big, X + sx * a, Z + sz * a, .25, 0, c); if (rnd() < .6) obj('crateS', X + sx * (a - .04 + .1 * rnd()), Z + sz * (a - .02), .25 + KINDS[big].h, 0, c); if (rnd() < .6 && roomOn(cz ? types.z1 : types.z0, false, lessX) > 1.3) obj('crateS', X + sx * (.98 + .1 * rnd()), Z + sz * (.26 + .06 * rnd()), .25, 0, c.map(x => x * .9)); return true; }
      if (k === 'drums') { const n = 1 + Math.floor(rnd() * 3); [[.32, .32], [.95, .34], [.34, .95]].slice(0, n).forEach(([a, b], e) => { if (e === 1 && roomOn(cz ? types.z1 : types.z0, false, lessX) < 1.3 || e === 2 && roomOn(cx ? types.x1 : types.x0, false, lessZ) < 1.3) return; obj('drum', X + sx * a, Z + sz * b, .25, rnd() * 6, pick([[1.15, .5, .25], [.4, .7, .95], [1.15, .95, .35], [.8, .8, .75]])); }); return true; }
      return false;
    };
    const cast = freeX && freeZ ? look.isle || [] : look.corner; if (!must.length && (!cast.length || rnd() > full)) continue; const k = pick(cast), order = [...must, k, ...cast.filter(x => x !== k)];
    for (const k of order) {
      if (k === 'planter') { const w = .62 + .4 * rnd(); if (w > roomOn(cz ? types.z1 : types.z0, false, lessX) || .62 > roomOn(cx ? types.x1 : types.x0, false, lessZ)) continue;
        const at = (x0, x1, y0, y1, z0, z1, m, c, bev = .025) => { const p = [X + sx * x0, y0, Z + sz * z0], q = [X + sx * x1, y1, Z + sz * z1]; box(p.map((v, e) => Math.min(v, q[e])), p.map((v, e) => Math.max(v, q[e])), m, c, bev, { solid: true, skip: 'y-' }); };
        at(0, w, .25, .72, 0, .62, MAT.conc, [.55, .52, .47], .035); busy.push([[X + (cx ? -w : 0), .25, Z + (cz ? -.62 : 0)], [X + (cx ? 0 : w), 1.5, Z + (cz ? 0 : .62)]]);
        as(SURF.soil, () => poly([[X + sx * .06, .725, Z + sz * .06], [X + sx * (w - .06), .725, Z + sz * .06], [X + sx * (w - .06), .725, Z + sz * .56], [X + sx * .06, .725, Z + sz * .56]], [0, 1, 0], MAT.conc, [.12, .08, .05]));
        for (let q = 0; q < 5; q++) fern([X + sx * (.15 + rnd() * (w - .3)), .72, Z + sz * (.15 + rnd() * .32)], .4 + .45 * rnd()); got(k); break; }
      if (put(k)) { got(k); break; }
    }
  }
  // the middle of a wall without an opening
  if (lift) { // the shaft along the back: solid beside it, a wall with a doorway in front, and the landing's doors in that. The car is js/lift.js
    const { x0: a, x1: b, z0: c, z1: d, wall: w, door: [p, q, top] } = WELL, P = MAT.paint, side = T.wc.map(v => v * .5), trim = T.trim; busy.push([[0, 0, 0], [6, 4, w - .01]]);
    for (const [u, v] of [[.25, a], [b, xEnd]]) { stamp([u, 0, c], [v, 4, w], side); const x = u < 1 ? v : u; poly([[x, 0, c], [x, 0, d], [x, 4, d], [x, 4, c]], [u < 1 ? 1 : -1, 0, 0], P, side); }
    for (const [u, v, y0, y1] of [[.25, p, .25, 3.75], [q, xEnd, .25, 3.75], [p, q, top, 3.75]]) { stamp([Math.max(u, a), y0, d], [Math.min(v, b), y1, w], T.wc); box([u, y0, d + .02], [v, y1, w], T.wall, T.wc, 0, { skip: 'z-' }); }
    for (const [u, v, y0, y1] of [[a, p, 0, 4], [q, b, 0, 4], [p, q, top, 4], [p, q, 0, .25]]) poly([[u, y0, d], [v, y0, d], [v, y1, d], [u, y1, d]], [0, 0, -1], P, side);
    for (const [x, n] of [[p, 1], [q, -1]]) poly([[x, .25, d], [x, .25, w], [x, top, w], [x, top, d]], [n, 0, 0], P, trim); poly([[p, top, d], [q, top, d], [q, top, w], [p, top, w]], [0, -1, 0], P, trim); box([p, .24, d], [q, .258, w], MAT.tread, metal, 0, { skip: 'y-' });
    for (const [u, v, y0, y1] of [[p - .16, p, .25, top + .16], [q, q + .16, .25, top + .16], [p, q, top, top + .16]]) box([u, y0, w], [v, y1, w + .07], P, trim, .02, { skip: 'z-' }); box([.25, .25, w], [p - .16, .39, w + .05], P, dark, .012); box([q + .16, .25, w], [xEnd, .39, w + .05], P, dark, .012);
    box([q + .3, 1.2, w], [q + .46, 1.62, w + .035], P, [.13, .13, .13], .006); for (const y of [1.3, 1.44]) box([q + .345, y, w + .03], [q + .415, y + .07, w + .042], q0.live && !lift.stuck ? MAT.glow : P, q0.live && !lift.stuck ? [.8, .45, .1] : [.2, .1, .08], 0);
    for (const x of [a + .02, b - .09]) box([x, 0, 1.2], [x + .07, 4, 1.3], P, [.36, .37, .38], .004, { skip: 'y-y+' }); into(3, () => { for (let k = 0; k < 4; k++) tube([[a + .5 + k * .05, 0, c + .02], [a + .5 + k * .05, 4, c + .02]], .012, 5, P, [.08, .08, .08]); for (const y of [1, 3]) for (const x of [a, b - .12]) box([x, y, 1.14], [x + .12, y + .06, 1.36], P, metal, .004); });
    if (q0.lamps !== 'off') { const g = q0.lamps === 'emergency' ? [1, .2, .07] : T.lamp; box([2.55, 3.02, c], [3.45, 3.2, c + .02], MAT.glow, g, 0, { skip: 'z-' }); stamp([2.5, 3, 0], [3.5, 3.25, .25], g, 1); }
    if (deck.d === lift.from) { poly([[a, .012, c], [b, .012, c], [b, .012, d], [a, .012, d]], [0, 1, 0], MAT.rust, [.5, .5, .5]); } obj('liftdoor', (p + q) / 2, (d + w) / 2, .25, Math.PI / 2);
  }
  const KEYS = ['x0', 'x1', 'z0', 'z1'], used = Object.fromEntries([...hatches.filter(q => q.inner || !narrow), ...plates.filter(s => s.kind === 'guide' || s.kind === 'follow')].map(q => [KEYS[q.k], true]));
  const climbs = climbsAt(i, j); for (const l of climbs) { const [x, z, q] = l.at; for (const n of [l.kind === 'stairs' ? (l.up ? 'stairway' : 'stairwell') : l.up ? 'rungsUp' : 'rungsDown', l.blocked && 'rubble']) if (n) { const [w, d, h, make] = pieces[n]; make(frame(x, z, q, w, d, h)); } used[KEYS[l.wall]] = true; }
  for (const [k, x, z, q] of [0, 1, 2, 3].map(k => [KEYS[k], ...anchor(i, j, k)])) if (types[k] === SOLID && !used[k] && !hall?.down && look.wall.length && rnd() < Math.max(full, .5)) { const n = pick(look.wall), glass = n === 'mirror' || n === 'tank'; if (!glass && !pieces[n]) continue; const [w, d, h, make] = glass ? n === 'mirror' ? [1, .1, 2.4] : [1.3, .62, 2.41] : pieces[n]; const F0 = [x + (q === 1 ? d / 2 : q === 3 ? -d / 2 : 0), z + (q === 0 ? d / 2 : q === 2 ? -d / 2 : 0)], a = q & 1 ? [d / 2, w / 2] : [w / 2, d / 2];
    if (!busy.some(b => b[0][0] < F0[0] + a[0] && b[1][0] > F0[0] - a[0] && b[0][2] < F0[1] + a[1] && b[1][2] > F0[1] - a[1])) { if (!glass) make(frame(x, z, q, w, d, h)); else { busy.push([[F0[0] - a[0], .25, F0[1] - a[1]], [F0[0] + a[0], 2.65, F0[1] + a[1]]]); const tank = n === 'tank', off = tank ? .33 : .1; obj(tank ? 'tank' : 'mirror', x + (q === 1 ? off : q === 3 ? -off : 0), z + (q === 0 ? off : q === 2 ? -off : 0), tank ? .25 : 1.02, [0, Math.PI / 2, Math.PI, -Math.PI / 2][q]); } } }

  // The railing of a walkway: posts, three bars and a kick plate along the open middle of a tall room.
  if (hall?.down) { const P = MAT.paint, bar = T.trim.map(v => v * .8 + .05), y = .25, rail = (x, X, z, Z) => { const l = X > x + .1, a = l ? x : z, b = l ? X : Z, at = u => l ? [u, z] : [x, u], n = Math.max(1, Math.round((b - a) / 1.5));
      for (let k = 0; k <= n; k++) { const [u, v] = at(Math.min(b - .03, Math.max(a + .03, a + (b - a) * k / n))); box([u - .025, y, v - .025], [u + .025, y + 1.02, v + .025], P, bar, .006, { skip: 'y-' }); }
      for (const [h, r] of [[1.04, .028], [.72, .014], [.42, .014]]) { const [p, q] = at(a), [s, t] = at(b); tube([[p, y + h, q], [s, y + h, t]], r, h > 1 ? 8 : 5, P, h > 1 ? metal : bar); } { const [p, q] = at(a), [s, t] = at(b); box([p - (l ? 0 : .012), y, q - (l ? .012 : 0)], [s + (l ? 0 : .012), y + .12, t + (l ? .012 : 0)], P, bar.map(v => v * .6), 0, { skip: 'y-' }); }
      objs.push({ d: D0, id: `${D0}:${i},${j},${objs.length}`, k: 'block', x: i * RS + (x + X) / 2, y, z: j * RS + (z + Z) / 2, yaw: 0, hx: Math.max(.03, (X - x) / 2), hz: Math.max(.03, (Z - z) / 2), h: 1.06, tint: [1, 1, 1] }); };
    const { x0: a, x1: b, z0: c, z1: d } = hall, m = .05, A = a && a - m, B = b < 6 ? b + m : 6, C = c && c - m, E = d < 6 ? d + m : 6; if (a) rail(A, A, C, E); if (b < 6) rail(B, B, C, E); if (c) rail(A, B, C, C); if (d < 6) rail(A, B, E, E); }

  // A rug, from family cabins up; the better the quarters, the larger and finer. It lies under whatever stands there.
  if (q0.comfort > 1 && !((i - q0.x + j - q0.z) & 1) && T.floor === MAT.wood && !hall) { const c = [[.36, .1, .07], [.1, .17, .3], [.13, .25, .17], [.4, .28, .12]][Math.floor(H(q0.id, 71) * 4)], g = q0.comfort > 2 ? [.62, .5, .28] : [.5, .47, .4], u = .75 + .2 * q0.comfort, v = .55 + .14 * q0.comfort, turn = H(q0.id, 72) < .5, flat = (a, b, y, col) => { const [p, q] = turn ? [b, a] : [a, b]; box([3 - p, .24, 3 - q], [3 + p, y, 3 + q], MAT.cloth, col, 0, { skip: 'y-' }); };
    as(SURF.soft, () => { flat(u, v, .262, c); if (q0.comfort > 2) { flat(u - .08, v - .08, .2628, g); flat(u - .11, v - .11, .2636, c.map(x => x * .8)); } for (let k = 0; k < (q0.comfort > 2 ? 3 : 1); k++) flat((u - .3) * (1 - k * .3), (v - .25) * (1 - k * .3), .2644 + k * .0008, k & 1 ? c : g.map(x => x * (.8 + .1 * k))); }); }

  // side: ax = axis the wall blocks, pl = its plane, s = direction into the room
  const spots = [], flats = [], fungi = [], hung = [];   // hung: what people put on the walls: [what, x, y, z, and the way it faces]
                                       // open panels: where there is something to mend
  const carve = (a, b) => { const g = v => Math.round(v * 4); for (let z = g(a[2]); z < g(b[2]); z++) for (let y = g(a[1]); y < g(b[1]); y++) for (let x = g(a[0]); x < g(b[0]); x++) if (x >= 0 && z >= 0 && x < VR && z < VR) vox[(x + VR * (y + VY * z)) * 4 + 3] = 0; };
  // face: false for the hidden core of a thick wall, which is only voxels and the sides of its opening
  const wall = (ax, pl, s, type, lo, hi, owner, face = true, hole = null, whole = false) => { // hole: a hatch or a crawlway's mouth. whole: no panel may be missing
    const map = (a, y, d) => ax === 0 ? [pl + s * d, y, a] : [a, y, pl + s * d];
    const wbox = (a0, a1, y0, y1, d1, m, c, bev, o) => { const p = map(a0, y0, 0), q = map(a1, y1, d1); box(p.map((x, k) => Math.min(x, q[k])), p.map((x, k) => Math.max(x, q[k])), m, c, bev, { skip: 'xyz'[ax] + (s > 0 ? '-' : '+'), ...o }); };
    const n = [0, 0, 0]; n[ax] = s;
    const w0 = hole || OPEN[type], o = w0 && [Math.max(w0[0], lo), Math.min(w0[1], hi), w0[2], w0[3]]; let rects = o ? [[lo, o[0], .25, 3.75], [o[1], hi, .25, 3.75], [o[0], o[1], o[3], 3.75]] : [[lo, hi, .25, 3.75]];
    if (o && o[2] > .25) rects.push([o[0], o[1], .25, o[2]]);
    if (through(ax + (s < 0 ? 1 : 0))) { const [p, q] = DUCT; rects = rects.flatMap(([a, b, y, Y]) => a < q && b > p && Y > DUCT_FLOOR ? [[a, p, y, Y], [q, b, y, Y], [Math.max(a, p), Math.min(b, q), y, DUCT_FLOOR]].filter(r => r[1] - r[0] > .01 && r[3] - r[2] > .01) : [[a, b, y, Y]]); }
    if (face) for (const [a0, a1, y0, y1] of rects) {
      if (a1 - a0 < .02) continue;
      const lo2 = y0 === .25 ? .2 : y0, hi2 = y1 === 3.75 ? 3.8 : y1; // tuck under floor and ceiling: no hairline seams
      const cnt = Math.max(1, Math.round((a1 - a0) / 1.45)), w = (a1 - a0) / cnt, back = (b0, b1, v0, v1) => into(2, () => poly([map(b0, v0, 0), map(b1, v0, 0), map(b1, v1, 0), map(b0, v1, 0)], n, T.wall, dark, .6)), clear = (b0, b1, y, Y, d) => { const p = map(b0, y, 0), q = map(b1, Y, d); return !busy.some(([a, b]) => [0, 1, 2].every(e => Math.min(p[e], q[e]) < b[e] && Math.max(p[e], q[e]) > a[e])); };
      const gone = !whole && (pl === INSET || pl === 6 - INSET) && y1 - y0 > 2.5 && w > .6 && rnd() < .22 + .25 * (q0.rust || 0) ? Math.floor(rnd() * cnt) : -1, high = gone >= 0 && (rnd() < .5 || narrow && bits > 0), G0 = a0 + gone * w + .03, G1 = G0 + w - .06, V0 = high ? 1.42 : .42, V1 = high ? 2.44 : 1.38, open = gone >= 0 && clear(G0, G1, V0, V1, .5);
      if (open) { back(a0, a1, lo2, V0); back(a0, a1, V1, hi2); back(a0, G0, V0, V1); back(G1, a1, V0, V1); recess(map, n, ax, s, G0, G1, V0, V1, high); } else back(a0, a1, lo2, hi2);
      if (w < .3) continue;
      const ys = y1 - y0 > 2.5 ? [y0 + .16, y0 + 1.15, y1 - .1] : [y0 + .04, y1 - .04];
      for (let k = 0; k < cnt; k++) for (let q = 0; q + 1 < ys.length; q++) {
        shift(Math.floor(rnd() * 4) / 4, Math.floor(rnd() * 4) / 4);
        const sh = .88 + .2 * rnd(), lower = ys.length > 2 && q === 0; if (open && k === gone && lower !== high) continue;   // this one is off
        const cut = open && k === gone && high && q === 1; if (cut) continue;
        wbox(a0 + k * w + .02, a0 + (k + 1) * w - .02, ys[q] + .015, ys[q + 1] - .015, lower ? .07 : .045, T.wall, spoil(T.wc, rot * (.5 + .5 * rnd())).map((x, e) => Math.min(1, (lower ? x * .55 + T.trim[e] * .2 : x) * sh)), .018);
      }
      shift(0, 0);
      if (y0 < .3 && y1 > 3) {
        wbox(a0, a1, .25, .39, .1, MAT.paint, dark, .015); if (a1 - a0 < .7) continue;
        if (open) { wbox(G0 - .01, G1 + .01, high ? 2.48 : 1.415, y1 - .115, .045, T.wall, T.wc, .018); if (high) wbox(G0 - .01, G1 + .01, .425, 1.385, .07, T.wall, T.wc.map((x, e) => x * .55 + T.trim[e] * .2), .018); continue; }
        const fits = clear, roof = through(ax + (s < 0 ? 1 : 0)) && (a0 + a1) / 2 > DUCT[0] - .25 && (a0 + a1) / 2 < DUCT[1] + .25 ? DUCT_FLOOR - .05 : 3.74;   // how far up a pipe on this wall can go
        const wtube = (pts, r, m, c) => tube(pts.map(p => map(...p)), r, 7, m, c), m = (a0 + a1) / 2, f = rnd(), W2 = Math.min(.4, (a1 - a0) / 2 - .1), grey = T.trim.map(x => x * .4 + .22), black = [.1, .1, .1];
        if (f < .25 && fits(m - W2, m + W2, 2.55, 3.05, .2)) { // vent
          wbox(m - W2, m + W2, 2.55, 3.05, .075, MAT.paint, grey, .015); wbox(m - W2 + .05, m + W2 - .05, 2.6, 3.0, .08, MAT.paint, [.04, .04, .04], 0); for (let k = 0; k < 7; k++) wbox(m - W2 + .05, m + W2 - .05, 2.615 + k * .055, 2.645 + k * .055, .1, MAT.paint, grey, .005);
        } else if (f < .5 && narrow) { // bare: what is electrical in a corridor hangs where the plan says, see wallgear.js
        } else if (f < .5 && fits(m - .22, m + .22, 1.45, 2.1, .25)) { // junction box, conduit up to the ceiling
          wbox(m - .18, m + .18, 1.5, 2.02, .17, MAT.paint, grey, .015); wbox(m - .15, m + .15, 1.54, 1.98, .18, MAT.paint, grey.map(x => x * 1.2), .008); wtube([[m - .08, 2, .1], [m - .08, roof, .1]], .02, MAT.paint, black); wtube([[m + .07, 2, .1], [m + .07, 3.2, .1], [m + .07, 3.3, .1], [a1 - .05, 3.32, .1]], .014, MAT.paint, black);
          for (let k = 0; k < 3; k++) wbox(m - .1 + k * .07, m - .07 + k * .07, 1.88, 1.91, .19, k === 1 ? MAT.glow : MAT.paint, k === 1 ? [.7, .3, .06] : black, 0); wbox(m + .09, m + .12, 1.68, 1.82, .21, MAT.paint, black, .006);
        } else if (f < .72 && fits(m - W2, m + W2, 1.5, 2.3, .34)) { // shelf
          const q = ax === 0 ? (s > 0 ? 1 : 3) : (s > 0 ? 0 : 2), o = map(m, 0, .05), F = { box: null }, g = p => q === 0 ? [o[0] + p[0], p[1], o[2] + p[2]] : q === 1 ? [o[0] + p[2], p[1], o[2] - p[0]] : q === 2 ? [o[0] - p[0], p[1], o[2] - p[2]] : [o[0] - p[2], p[1], o[2] + p[0]];
          F.box = (a, b, mt, c, bev, op) => { const p = g(a), r = g(b); box(p.map((v, e) => Math.min(v, r[e])), p.map((v, e) => Math.max(v, r[e])), mt, c, bev, op); }; F.tube = (p, ...a) => tube(p.map(g), ...a); F.m = g; F.face = faceIn(g);
          F.box([-W2, 1.6, 0], [W2, 1.635, .27], T.wall === MAT.wood ? MAT.board : MAT.tread, grey.map(x => x * 1.2), .008); for (const x of [-W2 + .06, W2 - .09]) { F.box([x, 1.42, 0], [x + .03, 1.6, .03], MAT.paint, black, 0); F.box([x, 1.57, .03], [x + .03, 1.6, .22], MAT.paint, black, 0); } clutter(F, -W2, W2, 1.635, .02, .25, .4);
        } else if (f < .88 && has2.length && fits(m - .12, m + .2, .4, 3.7, .2)) { // two pipes with clamps
          for (const [d, r, c] of [[-.05, .035, [.75, .75, .75]], [.09, .05, has2.length ? COLOURS[has2[0]] : grey]]) { wtube([[m + d, .3, .12], [m + d, roof, .12]], r, d < 0 ? MAT.rust : MAT.paint, c); for (const y of [.8, 1.9, 3.1]) wbox(m + d - r - .012, m + d + r + .012, y, y + .04, .12 + r + .012, MAT.paint, black, .005); }
        } else if (fits(m - .2, m + .2, 1.75, 2.1, .15)) { wbox(m - .2, m + .2, 1.8, 2.05, .06, MAT.paint, black, .008); wbox(m - .16, m + .16, 1.9, 1.96, .065, MAT.glow, [.08, .3, .26], 0); } // sign
        if (size() < 15000) into(3, () => { let e = 0; const key = ax * 2 + (s > 0 ? 1 : 0) + Math.round(a0 * 40) * 4; hangOn(q0, a0, a1, f < .25 || f >= .5 || !narrow ? [[m - W2, m + W2]] : [], { box: (p, q, mt, c, bev) => { const u = map(...p), v = map(...q); box(u.map((x, k) => Math.min(x, v[k])), u.map((x, k) => Math.max(x, v[k])), mt, c, bev, { skip: 'xyz'[ax] + (s > 0 ? '-' : '+') }); },   // what people hung up
          tube: (ps, w, n, mt, c) => tube(ps.map(p => map(...p)), w, n, mt, c), face: (ps, mt, c) => poly(ps.map(p => map(...p)), n, mt, c), slope: (ps, o, mt, c) => { const p = map(0, 0, 0), q = map(...o); poly(ps.map(p => map(...p)), q.map((v, k) => v - p[k]), mt, c); }, fits: clear, fine: f => f(), soft: f => as(SURF.soft, f), lit: near.lit, r: () => H(i + D0 * 131, j, 31 + key, e++), note: (what, u, y) => { const p = map(u, y, 0); hung.push([what, i * RS + p[0], y, j * RS + p[2], n[0], n[2]]); } }); });
        if (T.wall !== MAT.wood && T.wall !== MAT.tile) into(3, () => { for (let k = 0; k < cnt; k++) for (const e of [.09, w - .09]) for (const y of [.52, 1.27, 1.53, 3.5]) { if (y > y1) continue; const a = a0 + k * w + e; wbox(a - .013, a + .013, y - .013, y + .013, y < 1.4 ? .08 : .055, MAT.paint, grey, 0); } }); // bolts
      }
    }
    if (owner) { // the voxels in the wall, and the inside faces of the opening
      const p0 = ax === 0 ? [pl === .25 ? 0 : pl, .25, 0] : [0, .25, pl === .25 ? 0 : pl], p1 = [...p0]; p1[ax] += .25; p1[1] = 3.75; p1[2 - ax] = 6;
      const r2 = o ? [[0, o[0], .25, 3.75], [o[1], 6, .25, 3.75], [o[0], o[1], o[3], 3.75], [o[0], o[1], .25, o[2]]] : [[0, 6, .25, 3.75]];
      for (const [a0, a1, y0, y1] of r2) { const a = [...p0], b = [...p1]; a[2 - ax] = a0; b[2 - ax] = a1; a[1] = y0; b[1] = y1; stamp(a, b, T.wc); }
      if (s > 0 && doorAt(ax, i, j)) { const a = [...p0], b = [...p1]; a[2 - ax] = o[0]; b[2 - ax] = o[1]; b[1] = o[3]; stamp(a, b, doorColour(T)); } // shut to begin with
      if (o) {
        const F = (a, y, d) => ax === 0 ? [p0[0] + d, y, a] : [a, y, p0[2] + d], nn = (a, y) => ax === 0 ? [0, y, a] : [a, y, 0], q = (a0, y0, a1, y1, n) => poly([F(a0, y0, 0), F(a1, y1, 0), F(a1, y1, .25), F(a0, y0, .25)], n, MAT.paint, T.trim.map(x => x * .6), .8);
        q(o[0], o[2], o[0], o[3], nn(1, 0)); q(o[1], o[2], o[1], o[3], nn(-1, 0)); q(o[0], o[3], o[1], o[3], nn(0, -1));
        if (o[2] > .25) q(o[0], o[2], o[1], o[2], nn(0, 1));
        if (type === WIN) for (const a of [2.25, 3.75]) { const p = F(a - .05, o[2], .08), r = F(a + .05, o[3], .2); box(p, r, MAT.paint, [.2, .2, .2], .015, { skip: 'y-y+' }); }
        if (type === WIN) { const p = F(o[0], 1.3, .1), r = F(o[1], 1.35, .16); box(p, r, MAT.paint, [.2, .2, .2], .01); }
      }
    }
    const beam = (a, b, y0, y1, d, c) => { for (const [p, q] of through(ax + (s < 0 ? 1 : 0)) && y1 > DUCT_FLOOR - .05 ? [[a, DUCT[0] - .03], [DUCT[1] + .03, b]] : [[a, b]]) if (q - p > .02) wbox(p, q, y0, y1, d, MAT.paint, c, .03); };   // over an opening, but not through a large duct
    if (o && face && narrow && type === ARCH && lo >= INSET) beam(lo, hi, o[3], o[3] + .16, .12, T.trim); // between two corridors only its upper edge shows
    else if (o && face) { // frame
      const f = .16, d = .12, y0 = o[2] > .25 ? o[2] - f : .25, next = type === WIN ? null : roomAt(i - (ax ? 0 : s), j - (ax ? s : 0)), F = next ? coat(next).trim : T.trim;   // in the colour of what is behind it
      wbox(o[0] - f, o[0], y0, o[3] + f, d, MAT.paint, F, .03); wbox(o[1], o[1] + f, y0, o[3] + f, d, MAT.paint, F, .03);
      beam(o[0], o[1], o[3], o[3] + f, d, F);
      if (type === WIN) wbox(o[0] - .25, o[1] + .25, y0, o[2], .3, MAT.paint, T.trim, .03);
    }
  };
  // What shows behind a missing panel: pipes and cables that run on inside the wall, some torn.
  const recess = (map, n, ax, s, a0, a1, y0, y1, high) => {
    const d = -.45, P = MAT.paint, side = (p, q, r, t, m) => poly([p, q, r, t], m, P, [.1, .1, .105], .75), along = v => ax === 0 ? [0, 0, v] : [v, 0, 0];
    side(map(a0, y0, d), map(a1, y0, d), map(a1, y1, d), map(a0, y1, d), n); side(map(a0, y0, 0), map(a1, y0, 0), map(a1, y0, d), map(a0, y0, d), [0, 1, 0]); side(map(a0, y1, 0), map(a1, y1, 0), map(a1, y1, d), map(a0, y1, d), [0, -1, 0]); side(map(a0, y0, 0), map(a0, y1, 0), map(a0, y1, d), map(a0, y0, d), along(1)); side(map(a1, y0, 0), map(a1, y1, 0), map(a1, y1, d), map(a1, y0, d), along(-1));
    const lo = map(a0, y0, d), hi = map(a1, y1, 0); carve(lo.map((v, k) => Math.min(v, hi[k])), lo.map((v, k) => Math.max(v, hi[k])));
    for (let k = 0; k < 3; k++) { const y = y0 + .16 + k * .27, r = .035 + .03 * rnd(), z = -.3 + .05 * rnd(); tube([map(a0, y, z), map(a1, y, z)], r, 9, k & 1 ? MAT.rust : P, k & 1 ? [.8, .8, .8] : paintC()); const e = a0 + (a1 - a0) * (.3 + .4 * rnd()); tube([map(e - .035, y, z), map(e + .035, y, z)], r + .014, 9, P, [.36, .37, .38]); }
    const up = a0 + .12 + (a1 - a0 - .24) * rnd(); tube([map(up, y0, -.15), map(up, y1, -.15)], .024, 7, P, [.4, .4, .42]);
    into(3, () => as(SURF.plastic, () => { for (let k = 0; k < 6; k++) { const c = pick([[.5, .07, .04], [.07, .07, .07], [.06, .16, .34], [.5, .4, .06], [.08, .26, .1]]), y = y1 - .06 - .05 * k, z = -.1 - .03 * (k & 1), q = [], sag = .05 + .16 * rnd(), torn = rnd() < .35, m = torn ? .35 + .3 * rnd() : 1; for (let t = 0; t <= 8; t++) { const u = t / 8 * m; q.push(torn && t > 5 ? map(a0 + (a1 - a0) * u, y - sag - (t - 5) * .07, z + (t - 5) * .05) : map(a0 + (a1 - a0) * u, y - sag * 4 * u * (1 - u), z)); } tube(q, .009, 5, P, c); if (torn) { const e = q[8]; tube([e, [e[0], e[1] - .025, e[2]]], .004, 4, P, [.75, .4, .16]); } } }));
    for (const k of [0, 1]) { const x = k ? a1 - .02 : a0, t = map(x, y0, .0), u = map(x + .02, y1, .02); box(t.map((v, e) => Math.min(v, u[e])), t.map((v, e) => Math.max(v, u[e])), P, T.trim.map(x => x * .4 + .2), 0); }
    const c = map((a0 + a1) / 2, (y0 + y1) / 2, 0); spots.push({ p: [i * RS + c[0], c[1], j * RS + c[2]], n, w: (a1 - a0) / 2, h: (y1 - y0) / 2 });
    if (rnd() < .6) { const f = map(a0 + .05, .25, .12), g = map(a1 - .12, .29, .12 + .85); if (!inWall(g[0], g[2]) && !inWall(f[0], f[2])) { const lo = f.map((v, k) => Math.min(v, g[k])), hi = f.map((v, k) => Math.max(v, g[k])); if (!busy.some(([a, b]) => lo[0] < b[0] && hi[0] > a[0] && lo[2] < b[2] && hi[2] > a[2])) { box(lo, hi, T.wall, T.wc, .012, { skip: 'y-' }); flats.push([i * RS + lo[0], j * RS + lo[2], i * RS + hi[0], j * RS + hi[2], .04]); } } }   // the panel, on the floor
  };
  const ways = [];                                                    // corridor walls: the way through each, as in OPEN
  if (!narrow) {
    if (types.x0 !== GAP) wall(0, .25, 1, types.x0, z0, zEnd, true, true, holeAt(0, false));
    if (types.x1 !== GAP) wall(0, xEnd, -1, types.x1, z0, zEnd, lastX, true, holeAt(1, false));
    if (types.z0 !== GAP) wall(2, .25, 1, types.z0, x0, xEnd, true, true, holeAt(2, false), !!lift);
    if (types.z1 !== GAP) wall(2, zEnd, -1, types.z1, x0, xEnd, lastZ, true, holeAt(3, false));
  } else { // a corridor: thick walls along it, solid corners where it crosses another
    const I = INSET, J = 6 - I, W4 = [[0, .25, I, 1, types.x0, true], [0, xEnd, J, -1, types.x1, lastX], [2, .25, I, 1, types.z0, true], [2, zEnd, J, -1, types.z1, lastZ]];
    W4.forEach(([ax, pl, pn, s, type, own], k) => {
      const [a, b] = ax ? [0, 1] : [2, 3], lo = ax ? [x0, xEnd] : [z0, zEnd]; if (type === GAP) return; if (!deep[k]) { wall(ax, pl, s, type, I, J, own, true); return; }
      const o = OPEN[type], in0 = deep[a] || mouths[a] || has(bits, LINK, k * 2) || has(bits, LINK, a * 2 + (k & 1)), in1 = deep[b] || mouths[b] || has(bits, LINK, k * 2 + 1) || has(bits, LINK, b * 2 + (k & 1)), w = o && [in0 ? Math.max(I, o[0]) : o[0], in1 ? Math.min(J, o[1]) : o[1], o[2], o[3]], span = (a0, a1, y0, y1) => { const p = [0, 0, 0], q = [0, 0, 0], e = Math.min(pl, pn), f = Math.max(pl, pn); p[ax] = e; q[ax] = f; p[2 - ax] = a0; q[2 - ax] = a1; p[1] = y0; q[1] = y1; stamp(p, q, T.wc); };
      for (const v of o ? [[0, w[0], .25, 3.75], [w[1], 6, .25, 3.75], [w[0], w[1], o[3], 3.75], [w[0], w[1], .25, o[2]]] : [[0, 6, .25, 3.75]]) if (v[1] > v[0] && v[3] > v[2]) span(...v);
      if (own) wall(ax, pl, s, type, 0, 6, true, false, holeAt(k, false)); wall(ax, pn, s, type, in0 ? I : lo[0], in1 ? J : lo[1], false, true, holeAt(k, true), has(bits, SPOT, k) || plates.some(s => s.k === k && (s.kind === 'guide' || s.kind === 'directory')));
      if (in0 && !deep[a]) wall(ax, pn, s, SOLID, lo[0], I, false, true, mouth(a), true); if (in1 && !deep[b]) wall(ax, pn, s, SOLID, J, lo[1], false, true, mouth(b), true);   // the ends of the wall
      if (o) { const at = (u, y, d) => ax ? [u, y, d] : [d, y, u], q = (a0, y0, a1, y1, m) => poly([at(a0, y0, pl), at(a1, y1, pl), at(a1, y1, pn), at(a0, y0, pn)], ax ? m : [m[2], m[1], m[0]], T.wall, T.wc.map(x => x * .62), .85); ways[k] = w; const run = has(bits, RUN, k) && LANE[k & 1], deepAt = (u, m) => { // one side of the doorway, round the hole a crawlway leaves in it
          const part = (d0, d1, y0, y1) => poly([at(u, y0, d0), at(u, y1, d0), at(u, y1, d1), at(u, y0, d1)], ax ? m : [m[2], m[1], m[0]], T.wall, T.wc.map(x => x * .62), .85), lo = Math.min(pl, pn), hi = Math.max(pl, pn); if (!run) { part(lo, hi, w[2], w[3]); return; } part(lo, hi, LID, w[3]); part(lo, run[0], w[2], LID); part(run[1], hi, w[2], LID); };
        deepAt(w[0], [1, 0, 0]); deepAt(w[1], [-1, 0, 0]); q(w[0], w[3], w[1], w[3], [0, -1, 0]); if (o[2] > .25) q(w[0], w[2], w[1], w[2], [0, 1, 0]);
        // An opening wider than the corridor behind it: the ends of the walls along the corridor show, so they get a panel and an edge.
        for (const [u, v, edge] of [[o[0], w[0], w[0]], [w[1], o[1], w[1]]]) if (v - u > .05) { const m = [0, 0, 0]; m[ax] = -s; poly([at(u, o[2], pl), at(v, o[2], pl), at(v, o[3], pl), at(u, o[3], pl)], m, T.wall, T.wc.map(x => x * .85)); const p = at(edge - .04, o[2], pl - .03), r = at(edge + .04, o[3], pl + .03); box(p.map((x, k) => Math.min(x, r[k])), p.map((x, k) => Math.max(x, r[k])), MAT.paint, T.trim.map(x => x * .55), .015); }
        for (const u of [w[0], w[1]]) { const e = u === w[0] ? 1 : -1, m = (pl + pn) / 2, p = at(u, run ? LID + .06 : .25, m - .06), r = at(u + e * .05, o[3], m + .06); box(p.map((v, k) => Math.min(v, r[k])), p.map((v, k) => Math.max(v, r[k])), MAT.paint, T.trim.map(x => x * .55), .012); } }   // the sides of the deep doorway
    });
    for (const cx of [0, 1]) for (const cz of [0, 1]) if (!deep[cx] && !deep[2 + cz]) { const lx = cx ? [J, xEnd] : [x0, I], lz = cz ? [J, zEnd] : [z0, I]; stamp([cx ? J : 0, .25, cz ? J : 0], [cx ? 6 : I, 3.75, cz ? 6 : I], T.wc); wall(0, cx ? J : I, cx ? -1 : 1, SOLID, ...lz, false, true, mouth(2 + cz)); wall(2, cz ? J : I, cz ? -1 : 1, SOLID, ...lx, false, true, mouth(cx)); }
  }

  const own0 = size();
  if (narrow && bits || air) { // ---- the crawlways and the large ducts: cut out of the walls, then every face between empty and solid gets a panel
    const I = INSET, grey = [.4, .42, .4], P = MAT.paint, hot = [.75, .56, .08];
    // where a run is open floor instead of a tunnel: across a doorway, or where the corridor goes on
    const open = k => mouths[k] ? [I, 6 - I] : ways[k] || null;
    const tunnels = narrow && bits ? crawlBoxes(bits, hatches) : [], inAir = ductBoxes(air); for (const [a, b] of ductBoxes(air & 15)) stamp(a.map((v, e) => e === 1 ? v - .25 : Math.max(0, v - .25)), b.map((v, e) => e === 1 ? v : Math.min(6, v + .25)), [.4, .42, .41]);
    if (air >> GRILLE & 1) carve([DUCT[0], DUCT_FLOOR - .25, DUCT[0]], [DUCT[1], DUCT_FLOOR, DUCT[1]]);   // cut, but not lined: the grille lies in it
    const cut = [...tunnels, ...inAir], bare = [0, 1, 2, 3].flatMap(k => { const o = narrow && has(bits, RUN, k) && open(k); return o ? [k < 2 ? [k * 5, o[0], k * 5 + 1.5, o[1]] : [o[0], (k - 2) * 5, o[1], (k - 2) * 5 + 1.5]] : []; }).map(([a, b, c, d]) => [a > 4.9 ? 4.5 : a, b > 4.9 ? 4.5 : b, c > 6 ? 6 : c, d > 6 ? 6 : d].map(v => Math.round(v * 4))), G = new Uint8Array(VR * VY * VR), g = v => Math.round(v * 4); for (const [a, b] of cut) { carve(a, b); for (let z = g(a[2]); z < g(b[2]); z++) for (let y = g(a[1]); y < g(b[1]); y++) for (let x = g(a[0]); x < g(b[0]); x++) if (y > 4 || !bare.some(([p, q, r, t]) => x >= p && x < r && z >= q && z < t)) G[x + VR * (y + VY * z)] = 1; }
    use(0); const size3 = [VR, VY, VR], at = (p, q = [0, 0, 0]) => (p[0] + q[0]) + VR * (p[1] + q[1] + VY * (p[2] + q[2]));
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) { const u = (ax + 1) % 3, v = (ax + 2) % 3, step = [0, 0, 0]; step[ax] = s; const n = step.map(x => -x), U = size3[u], V = size3[v];
      for (let l = 0; l < size3[ax]; l++) { const need = new Uint8Array(U * V); let any = false; const p = [0, 0, 0]; p[ax] = l; if (l + s < 0 || l + s >= size3[ax] || ax === 1 && s < 0 && l === 1) continue;   // the floor of the cell lies there already
       
        for (p[v] = 0; p[v] < V; p[v]++) for (p[u] = 0; p[u] < U; p[u]++) if (G[at(p)] && !G[at(p, step)] && vox[at(p, step) * 4 + 3] > 127) { need[p[u] + U * p[v]] = 1; any = true; } if (!any) continue;
        for (let b = 0; b < V; b++) for (let a = 0; a < U; a++) { if (!need[a + U * b]) continue; let wd = 1, hg = 1; while (a + wd < U && need[a + wd + U * b]) wd++; grow: while (b + hg < V) { for (let e = 0; e < wd; e++) if (!need[a + e + U * (b + hg)]) break grow; hg++; } for (let e = 0; e < wd; e++) for (let f = 0; f < hg; f++) need[a + e + U * (b + f)] = 0;
          const c = (a, b) => { const q = [0, 0, 0]; q[ax] = (l + (s > 0 ? 1 : 0)) / 4; q[u] = a / 4; q[v] = b / 4; return q; }; poly([c(a, b), c(a + wd, b), c(a + wd, b + hg), c(a, b + hg)], n, ax === 1 && s < 0 ? MAT.tread : P, ax === 1 && s < 0 ? [.42, .43, .42] : grey, .85); } } }
    for (let k = 0; k < 4; k++) { const m = k & 1 ? 1 : -1, wallAt = k & 1 ? 5.75 : .25, inn = k & 1 ? 4.75 : 1.25, f = (d, y, a) => k < 2 ? [d, y, a] : [a, y, d], bx = (a, b, ...o) => box(a.map((v, e) => Math.min(v, b[e])), a.map((v, e) => Math.max(v, b[e])), ...o);
      if (!narrow || !has(bits, RUN, k)) continue; const o = open(k), sides = o ? [[.25, o[0]], [o[1], 5.75]] : [[.25, 5.75]];
      for (const [u, v] of sides) { // pipes under the roof, ribs, and a yellow edge where it comes out of the wall
        if (v - u < .3) continue; for (const [y, r, d] of [[1.17, .03, .06], [1.09, .018, .04]]) tube([f(wallAt - m * d, y, u), f(wallAt - m * d, y, v)], r, 6, d > .05 ? MAT.rust : P, d > .05 ? [.75, .75, .75] : [.3, .34, .5]);
        for (const a of [.3, 1.85, 4.1, 5.64]) if (a > u && a + .06 < v) { bx(f(wallAt, FLOOR, a), f(wallAt - m * .03, LID, a + .06), P, T.trim.map(x => x * .5), .006); bx(f(inn, FLOOR, a), f(inn + m * .03, LID, a + .06), P, T.trim.map(x => x * .5), .006); } }
      if (o) for (const [a, e] of [[o[0], 1], [o[1], -1]]) { const lo = Math.min(wallAt, inn), hi = Math.max(wallAt, inn), at = (d0, d1, y0, y1) => bx(f(d0, y0, a - e * .01), f(d1, y1, a + e * .07), P, hot, .006); at(lo - .06, hi + .06, LID, LID + .06); at(lo - .06, lo, FLOOR, LID); at(hi, hi + .06, FLOOR, LID); }
      if (has(bits, SPOT, k)) { for (const a of [2.42, 3.5]) bx(f(k & 1 ? 4.75 : .25, FLOOR, a), f(k & 1 ? 5.75 : 1.25, FLOOR + .012, a + .08), P, hot, 0);
        if (q0.live) { // a light panel in the roof at every hatch, and what it gives off as glowing voxels
          const c = [1, .66, .34], d = k & 1 ? 5.25 : .75; bx(f(d - .2, LID - .03, 2.6), f(d + .2, LID + .002, 3.4), P, [.16, .16, .16], .006); bx(f(d - .13, LID - .038, 2.68), f(d + .13, LID - .028, 3.32), MAT.glow, c, 0); const u = f(d - .25, LID, 2.5), v = f(d + .25, LID + .25, 3.5); stamp(u, v, c, 1); } } }
  }

  const behind = [own0, size()];

  // ---- ceiling: ribs, pipes, a sagging cable
  const gaps = [...holes, ...ductBoxes(air & 15).map(([a, b]) => ({ up: true, x0: a[0], x1: b[0], z0: a[2], z1: b[2] }))];   // no beams or tiles where the ceiling is open, or a large duct lies against it
  const across = lengthwise(q0, i, j), spans = (a, b, lo, hi) => { let out = [[lo, hi]]; for (const h of gaps) if (h.up) { const [p, q, r, s] = across ? [h.x0, h.x1, h.z0, h.z1] : [h.z0, h.z1, h.x0, h.x1]; if (p < b + .07 && q > a - .07) out = out.flatMap(([u, v]) => [[u, Math.min(v, r - .07)], [Math.max(u, s + .07), v]].filter(([u, v]) => v - u > .1)); } return out; };   // what is left of a beam where the ceiling is open
  for (const a of [1, 2.35, 3.85, 5.2]) if (a > (across ? nx0 : nz0) - .1 && a + .16 < (across ? nx1 : nz1) + .1) { const end = narrow && (a < INSET || a > 6 - INSET), lo = end ? INSET : across ? nz0 : nx0, hi = end ? 6 - INSET : across ? nz1 : nx1; for (const [u, v] of spans(a, a + .16, lo, hi)) box(across ? [a, 3.57, u] : [u, 3.57, a], across ? [a + .16, 3.75, v] : [v, 3.75, a + .16], MAT.paint, T.trim.map(x => x * .5 + .08), .025, { skip: 'y+' }); }
  for (const q of airAt(i, j)) if (q.kind === 'fan') { // rungs up to it, and the box with its button
    const hi = q.k & 1, w = hi ? 6 : types[q.k ? 'z0' : 'x0'] === GAP ? 0 : .25, m = hi ? -1 : 1, f = (d, y, a) => q.k < 2 ? [w + m * d, y, a] : [a, y, w + m * d], P = MAT.paint, iron = [.5, .46, .28], bx = (a, b, ...o) => box(a.map((v, e) => Math.min(v, b[e])), a.map((v, e) => Math.max(v, b[e])), ...o);
    for (let y = .5; y < 3.15; y += .28) tube([f(.1, y, 3.86), f(.1, y, 4.2)], .016, 6, P, iron); for (const a of [3.86, 4.2]) { tube([f(.1, .3, a), f(.1, 3.2, a)], .018, 6, P, iron); for (const y of [.4, 1.8, 3.1]) tube([f(0, y, a), f(.1, y, a)], .014, 5, P, iron); }
    bx(f(0, 1.3, 4.45), f(.1, 1.62, 4.68), P, [.62, .5, .1], .012); bx(f(.1, 1.36, 4.52), f(.125, 1.44, 4.61), P, [.55, .08, .05], .008); bx(f(.1, 1.5, 4.53), f(.112, 1.55, 4.6), q0.live && !q.broken ? MAT.glow : P, q0.live && !q.broken ? [.1, .6, .2] : [.1, .1, .1], 0); tube([f(.05, 1.62, 4.56), f(.05, 3.2, 4.56)], .014, 5, P, [.1, .1, .1]); }
  drawDuct(air, narrow ? [X0, X1, Z0, Z1] : [types.x0 === GAP ? 0 : .25, types.x1 === GAP ? 6 : xEnd, types.z0 === GAP ? 0 : .25, types.z1 === GAP ? 6 : zEnd], { box, into });
  const lines = lineSet, drawn = lines ? drawLines(lines, narrow ? [X0, X1, Z0, Z1] : [types.x0 === GAP ? 0 : .25, types.x1 === GAP ? 6 : xEnd, types.z0 === GAP ? 0 : .25, types.z1 === GAP ? 6 : zEnd], { box, tube, into, rnd, shaft: !!shaftAt(i, j), open: !!hall?.up, leak: lines.leak, duct: air }) : [];
  if (!hall?.up && !(air & 15) && !railsAt(i, j).length) for (let k = 0; k < 2; k++) { const rx = () => narrow ? INSET + .3 + rnd() * (5.4 - 2 * INSET) : .6 + rnd() * 4.8, a = [rx(), 3.6, nz0 + .05 + rnd() * .3], b = [rx(), 3.6, nz1 - .4], q = [], sag = .25 + .5 * rnd(); for (let t = 0; t <= 10; t++) q.push([a[0] + (b[0] - a[0]) * t / 10, 3.6 - sag * 4 * (t / 10) * (1 - t / 10), a[2] + (b[2] - a[2]) * t / 10]); into(3, () => as(SURF.plastic, () => tube(q, .014, 5, MAT.paint, [.07, .07, .07], .35))); }

  const fallen = [];   // where a ceiling tile is missing
  { // tiles between the ribs
    const low = across ? X0 : Z0, side = across ? nz0 : nx0, end = across ? X1 : Z1, wide = across ? nz1 : nx1, bays = [low, 1.08, 2.43, 3.93, 5.28, end].map(v => Math.min(end, Math.max(low, v))), span = wide;
    into(3, () => { for (let b = 0; b < 5; b++) if (bays[b + 1] - bays[b] > .2) for (let k = 0; k < 4; k++) { const l = (span - side) / 4, p0 = bays[b] + (b ? .1 : .02), p1 = bays[b + 1] - .02, q0 = side + k * l + .02, q1 = q0 + l - .04, y = 3.72 - .012 * rnd(); const gone = rnd() < .12; if (gone) fallen.push(across ? [(p0 + p1) / 2, (q0 + q1) / 2] : [(q0 + q1) / 2, (p0 + p1) / 2]); if (gone || gaps.some(h => { const [a, b, c, d] = across ? [h.x0, h.x1, h.z0, h.z1] : [h.z0, h.z1, h.x0, h.x1]; return h.up && a < p1 + .07 && b > p0 - .07 && c < q1 + .07 && d > q0 - .07; })) continue; const c = ceil.map(x => x * (.85 + .25 * rnd())); box(across ? [p0, y, q0] : [q0, y, p0], across ? [p1, 3.75, q1] : [q1, 3.75, p1], MAT.conc, c, 0, { skip: 'y+' }); } });
  }
  const strips = trailsAt(i, j); if (strips) TRAILS.forEach(({ paint }, k) => { // painted lines to follow
    const s = sidesOf(strips, k), c = laneAt(k), h = LANE_W / 2, y = .2535 + k * .0006, quad = (a, b, p, q) => poly([[a, y, p], [b, y, p], [b, y, q], [a, y, q]], [0, 1, 0], MAT.paint, paint), end = e => thick(i, j, e) ? .13 : 0;
    if (s & 3) quad(s & 1 ? end(0) : c - h, s & 2 ? 6 - end(1) : c + h, c - h, c + h); if (s & 12) quad(c - h, c + h, s & 4 ? end(2) : c - h, s & 8 ? 6 - end(3) : c + h); });
  if (q0.type === 'tram' || q0.type === 'station') { // the track: two rails on sleepers, and a worn yellow line where the car's side passes
    for (const z of [2.3, 3.7]) { box([0, .25, z - .07], [6, .275, z + .07], MAT.paint, metal, .005, { skip: 'y-x-x+' }); box([0, .27, z - .025], [6, .33, z + .025], MAT.rust, [.85, .85, .85], .006, { skip: 'y-x-x+' }); }
    into(3, () => { for (let k = 0; k < 8; k++) box([.3 + k * .75, .25, 2.05], [.5 + k * .75, .268, 3.95], MAT.tread, metal, .004, { skip: 'y-' }); for (const z of [1.6, 4.4]) for (let k = 0; k < 6; k++) if (rnd() < .8) box([k + .04, .25, z - .04], [k + .96 - .3 * rnd(), .2535, z + .04], MAT.paint, [.6, .45, .05], 0, { skip: 'y-' }); });
  } else if (rnd() < .5) { const x = pick(narrow ? [1.8, 3.5] : [1.7, 4]), z = lift ? 4 : pick(narrow ? [1.8, 3.5] : [1.7, 4]); if (!hall?.down) { box([x, .24, z], [x + .6, .262, z + .6], MAT.paint, metal, .006, { skip: 'y-' }); box([x + .04, .25, z + .04], [x + .56, .2625, z + .56], MAT.paint, [.03, .03, .03], 0, { skip: 'y-' }); for (let k = 0; k < 9; k++) box([x + .04, .25, z + .055 + k * .057], [x + .56, .268, z + .08 + k * .057], MAT.paint, metal, 0, { skip: 'y-' }); } } // floor grate
  into(3, () => { // litter: scraps, flakes and small parts where it is dirty
    for (let k = 0; k < (size() > 19000 ? 0 : 40); k++) { const x = .45 + rnd() * 5.1, z = .45 + rnd() * (zEnd - .9), d = decay(i * RS + x, j * RS + z), a = rnd() * 6.28, s = .02 + .07 * rnd() * rnd(), kind = rnd(); if (d[3] < .3 + .3 * rnd() || inWall(x, z)) continue;
      const c = kind < .5 ? T.wc.map(v => v * (.5 + .4 * rnd())) : kind < .75 ? [.62, .6, .52] : [.35, .2, .12], u = [Math.cos(a) * s, 0, S(a) * s], v = [-S(a) * s * .7, 0, Math.cos(a) * s * .7], y = .254 + .004 * rnd();
      poly([[x - u[0] - v[0], y, z - u[2] - v[2]], [x + u[0] - v[0], y + .006, z + u[2] - v[2]], [x + u[0] + v[0], y + .012, z + u[2] + v[2]], [x - u[0] + v[0], y, z - u[2] + v[2]]], [0, 1, 0], kind < .5 ? T.wall : MAT.paint, c); }
  });

  if (size() < 17000 && q0.type !== 'tram' && !hall?.down) into(3, () => { let n = 0; litter(q0, { poly, tube, as, SURF, fallen, wood: rot, r: () => H(i + D0 * 131, j, 23, n++), dirt: (x, z) => decay(i * RS + x, j * RS + z)[3],   // dice of its own, so the rest of the room stays as it was
    free: (x, z, w) => { for (const [a, b] of [[0, 0], [w, 0], [-w, 0], [0, w], [0, -w]]) { const u = x + a, v = z + b; if (u < nx0 + .03 || v < nz0 + .03 || u > nx1 - .03 || v > nz1 - .03 || inWall(u, v) || vox[(Math.floor(u * 4) + VR * (1 + VY * Math.floor(v * 4))) * 4 + 3] || busy.some(([p, q]) => q[1] > .3 && p[1] < .5 && u > p[0] && u < q[0] && v > p[2] && v < q[2])) return false; } return !objs.some(o => o.y < .6 && Math.hypot(o.x - i * RS - x, o.z - j * RS - z) < w + Math.max(o.hx ?? KINDS[o.k].hx ?? .3, o.hz ?? KINDS[o.k].hz ?? .3)); } }); });

  // ---- signs: door plates, directions, wall markings
  use(0); const words = hang(boards, i, j, { box: (...a) => as(SURF.metal, () => box(...a)), rod: (a, b) => into(3, () => tube([a, [b[0], underAir(b[0], b[2]) ? DUCT_FLOOR - .05 : b[1], b[2]]], .008, 5, MAT.paint, [.1, .1, .1])) });

  // ---- lamp
  const L = lampOf(i, j), lx = L.x - i * RS, lz = L.z - j * RS, on = L.r > 0;
  if (!L.none) { box([lx - L.hx - .05, 3.52, lz - L.hz - .05], [lx + L.hx + .05, 3.62, lz + L.hz + .05], MAT.paint, [.16, .16, .16], .015);
  const lm = Math.max(L.r, L.g, L.b) || 1;
  poly([[lx - L.hx, 3.515, lz - L.hz], [lx + L.hx, 3.515, lz - L.hz], [lx + L.hx, 3.515, lz + L.hz], [lx - L.hx, 3.515, lz + L.hz]], [0, -1, 0], on ? MAT.glow : MAT.paint, on ? [L.r / lm, L.g / lm, L.b / lm] : [.3, .3, .3]);
  for (const s of [-1, 1]) into(3, () => tube([[lx + s * L.hx * .7, 3.6, lz + s * L.hz * .7], [lx + s * L.hx * .7, 3.76, lz + s * L.hz * .7]], .015, 5, MAT.paint, [.1, .1, .1])); }

  // ---- plants, straight from the decay map
  for (let k = 0; k < 46; k++) {
    const x = .4 + rnd() * 5.4, z = .4 + rnd() * (zEnd - .8), e = Math.min(types.x0 === GAP ? 9 : x - nx0, types.x1 === GAP ? 9 : nx1 - x, types.z0 === GAP ? 9 : z - nz0, types.z1 === GAP ? 9 : nz1 - z, 1.5), d = decay(i * RS + x, j * RS + z);
    if (d[1] * (1.15 - e * .55) < .5 + rnd() * .35) continue;
    const vx = Math.floor(x * 4), vz = Math.floor(z * 4); if (vox[(vx + VR * (1 + VY * vz)) * 4 + 3] || openAt(x, z, false, .1) || narrow && [0, 1, 2, 3].some(k => deep[k] && [x < INSET, x > 6 - INSET, z < INSET, z > 6 - INSET][k]) || busy.some(([a, b]) => x > a[0] - .1 && x < b[0] + .1 && z > a[2] - .1 && z < b[2] + .1)) continue;
    fern([x, .24, z], .16 + .34 * rnd() * d[1]);
  }
  use(3);
  for (let k = 0; k < 9; k++) { // hanging vines
    const x = narrow ? INSET + .2 + rnd() * (5.6 - 2 * INSET) : .5 + rnd() * 5, low = rnd() < .5, z = low ? nz0 + .17 : nz1 - .2, d = decay(i * RS + x, j * RS + z); if (size() > 19000 || d[1] < .45 || (low ? types.z0 : types.z1) === GAP || openAt(x, z, true, .1) || underAir(x, z, .2)) continue;
    const l = .4 + rnd() * 1.1, q = []; for (let t = 0; t <= 6; t++) q.push([x + Math.sin(t * 1.3 + k) * .04, 3.72 - l * t / 6, z + Math.cos(t + k) * .03]);
    tube(q, .007, 3, MAT.leaf, [.2, .26, .08]);
    for (let t = 1; t <= 6; t++) for (let e = 0; e < 3; e++) blade(q[t], rnd() * 6.28, .1 + .07 * rnd(), .024, .02, green(), .07);
  }

  // ---- mushrooms on rotten wood, in clusters. A stem leaves the wood straight out and then bends until its cap looks up.
  const shroom = (p, n, s, c) => {
    const h = s * (1.5 + 1.1 * rnd()), lean = [rnd() * .5 - .25, 0, rnd() * .5 - .25], q = []; for (let t = 0; t <= 5; t++) { const u = t / 5, out = h * (n[1] > .5 ? 0 : .62) * Math.sin(u * 1.45), up = h * (n[1] > .5 ? u : u * u); q.push([p[0] + n[0] * out + lean[0] * h * u, p[1] + up, p[2] + n[2] * out + lean[2] * h * u]); }
    tube(q, s * .16, 5, MAT.paint, [.72, .66, .54]); const e = q[5], W = 8, ring = (r, y) => Array.from({ length: W }, (_, k) => { const a = k / W * 6.2832; return [e[0] + Math.cos(a) * r, e[1] + y, e[2] + S(a) * r]; }), R = [ring(s, -s * .12), ring(s * .8, s * .3), ring(s * .36, s * .52)], top = [e[0], e[1] + s * .58, e[2]];
    for (let k = 0; k < W; k++) { const m = (k + 1) % W, a = (k + .5) / W * 6.2832, f = (y, l) => { const g = Math.hypot(1, y); return [Math.cos(a) / g, y / g, S(a) / g]; }; poly([R[0][k], R[0][m], R[1][m], R[1][k]], f(.45), MAT.paint, c); poly([R[1][k], R[1][m], R[2][m], R[2][k]], f(1.8), MAT.paint, c.map(x => Math.min(1, x * 1.15))); poly([R[2][k], R[2][m], top], f(6), MAT.paint, c.map(x => Math.min(1, x * 1.25))); } poly(R[0], [0, -1, 0], MAT.paint, [.6, .5, .38]);
  };
  if (rot > .1) as(SURF.plant, () => into(0, () => { const kinds = [[.5, .3, .15], [.62, .5, .33], [.58, .2, .08], [.4, .34, .28]], own = kinds[Math.floor(H(q0.id, 61) * 4)];
    for (let k = 0; k < 5 + rot * 16 && size() < 18000; k++) { const m = Math.floor(rnd() * 5), a = .6 + rnd() * 4.8, y = .5 + 2 * rnd() * rnd(), t = [types.x0, types.x1, types.z0, types.z1][m], c = rnd() < .75 ? own : pick(kinds); let p, n; if (m === 4) { const e = rnd() < .5; p = e ? [a, .25, rnd() < .5 ? z0 + .25 : zEnd - .25] : [rnd() < .5 ? x0 + .25 : xEnd - .25, .25, a]; n = [0, 1, 0]; } else { if (t !== SOLID && !(t === DOOR && Math.abs(a - 3) > 1.2)) continue; [p, n] = [[[.29, y, a], [1, 0, 0]], [[xEnd - .04, y, a], [-1, 0, 0]], [[a, y, .29], [0, 0, 1]], [[a, y, zEnd - .04], [0, 0, -1]]][m]; }
      if (busy.some(([u, v]) => p[0] > u[0] - .15 && p[0] < v[0] + .15 && p[2] > u[2] - .15 && p[2] < v[2] + .15)) continue; fungi.push([i * RS + p[0] + n[0] * .02, p[1], j * RS + p[2] + n[2] * .02]); for (let e = 4 + Math.floor(rnd() * 7); e--;) { const u = (rnd() - .5) * .42, v = (rnd() - .5) * .34; shroom(n[1] ? [p[0] + u, .25, p[2] + v] : [p[0] + n[2] * u, p[1] + v, p[2] + n[0] * u], n, .026 + .05 * rnd() * rnd() + .02 * rot, c.map(x => x * (.8 + .4 * rnd()))); } } }));

  // The voxels as they are without movable objects, kept so the room can be rebuilt when one moves.
  const base = vox.slice(); for (const o of objs) stampProp(vox, o, i, j); distances(vox);

  // ---- pack
  const field = new Uint8Array(FR * FR * 4);
  for (let z = 0; z < FR; z++) for (let x = 0; x < FR; x++) decay(i * RS + (x + .5) * RS / FR, j * RS + (z + .5) * RS / FR).forEach((v, e) => field[(x + z * FR) * 4 + e] = v * 255);
  // Dirt gathers where nobody walks: along walls and around whatever stands on the floor, as the blocks of the light say, thinning out over a metre.
  const stands = (a, b) => a < 0 || b < 0 || a >= VR || b >= VR ? 0 : vox[(a + VR * (1 + VY * b)) * 4 + 3];
  for (let z = 0; z < FR; z++) for (let x = 0; x < FR; x++) { const u = (x + .5) * VR / FR, v = (z + .5) * VR / FR, a0 = Math.floor(u), b0 = Math.floor(v); let near = 16; if (!stands(a0, b0)) for (let b = b0 - 4; b <= b0 + 4; b++) for (let a = a0 - 4; a <= a0 + 4; a++) if (stands(a, b)) near = Math.min(near, Math.max(a - u, u - a - 1, 0) ** 2 + Math.max(b - v, v - b - 1, 0) ** 2);
    const o = (x + z * FR) * 4 + 3; field[o] = Math.min(255, field[o] * .72 + 150 * Math.max(0, 1 - Math.sqrt(near) / 4) ** 1.7); }
  let wet = 0; for (let k = 0; k < field.length; k += 4) wet = Math.max(wet, field[k] / 255);
  return { i, j, d: D0, high, wet: wet > .27, gloss: T.floor === MAT.tile, ...pack(`room ${i},${j}`), vox: vox.buffer, base: base.buffer, objs, spots, flats, fungi, hung, field: field.buffer, lamp: L, behind, drawn, lacks: must, ...words };
}

const doorColour = T => T.trim.map(x => x * .5 + .16);
// Everything drawn as instances shares one buffer: both halves of a sliding door, for both wall directions, in every
// theme's colours, then the objects.
export function instancedMeshes() {
  const M = mesher(null), { box, count } = M, doors = [];
  for (const T of THEMES) if (T.door === undefined) for (const ax of [0, 2]) for (const side of [0, 1]) {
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

// ---- the far corridor table: 5 texels per cell of the deck, enough to draw a room as a plain lit box. Alpha of the first: 0 = outside the ship
export const FARW = LIMITS.length[1] + 1, FARH = (LIMITS.width[1] + 1) * 5;
export function farTable() {
  const t = new Uint8Array(FARW * FARH * 4), avg = { 0: .44, 2: .22, 3: .5, 4: .2, 5: .36, 7: .4, 8: .6, 9: .25 }, coats = new Map();
  for (let j = 0; j <= deck.W; j++) for (let i = 0; i <= deck.L; i++) {
    const put = (k, a) => a.forEach((v, e) => t[(i + (j * 5 + k) * FARW) * 4 + e] = Math.max(0, Math.min(255, v))), edge = ax => doorAt(ax, i, j) ? SHUT : ax ? edgeZ(i, j) : edgeX(i, j), q = roomAt(i, j);
    if (!q) { put(0, [edge(0), edge(2), 0, 0]); continue; } let T = coats.get(q.id); if (!T) coats.set(q.id, T = coat(q)); const L = lampOf(i, j);
    let moss = 0, water = 0; for (const a of [1.5, 4.5]) for (const b of [1.5, 4.5]) { const d = decay(i * RS + a, j * RS + b); moss += d[1] / 4; water += d[0] / 4; }
    const tint = (c, m, dirt) => c.map(v => Math.sqrt(v * v * 1.7 * avg[m] * dirt) * 255), fl = tint(T.fc, T.floor, .8 - .3 * water), mo = [.085, .125, .02].map(v => Math.sqrt(v) * 255), mk = smooth(.3, .7, moss);
    put(0, [edge(0), edge(2), (L.hx > .5 ? 1 : 0) + [0, 1, 2, 3].reduce((m, k) => m + (thick(i, j, k) ? 2 << k : 0), 0), 255]); const hall = hallAt(i, j); put(1, [L.r * 8, L.g * 8, L.b * 8, hall ? q.d + q.tall - 1 - deck.d + 4 * (deck.d - q.d) : 0]); put(2, [...tint(T.wc, T.wall, .75), 255]); put(3, [...fl.map((v, e) => v + (mo[e] - v) * mk), 255]); put(4, [...tint(T.trim, MAT.paint, .7), 255]);
  }
  return t;
}

// Worker entry. It plans the ship, sends the plan back, and then builds cells of whichever deck is asked for.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = ({ data: m }) => { if (m.ship) { const S = m.ship.rooms ? m.ship : plan(m.ship); useShip(S); useDeck(0); if (S !== m.ship) self.postMessage({ ship: S, v: m.v }); return; } if (m.mend !== undefined) { mend(deck.S, m.mend); return; } if (deck.d !== m.d) useDeck(m.d); const r = genRoom(m.i, m.j); r.v = m.v; r.e = m.e; self.postMessage(r, [r.text, r.vb, r.ib, r.sf.buffer, r.box.buffer, r.vox, r.base, r.field]); };

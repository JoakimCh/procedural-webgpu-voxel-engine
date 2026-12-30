// Movable and openable objects: pushing, falling, sliding, opening, and keeping the voxels in step with them.
// An object belongs to the room it stands in. Once touched it is remembered, so it is still there when you come back.
import { body, bodyBox, height } from './body.js';
import * as W from './world.js';
import { KINDS, sizeOf, cellsOf, stampProp, eachSolid } from './props.js';
import { mod, clamp } from './maths.js';
import { cam, orbs, pages, slotOf, here, G, grid, st, SLOTS } from './state.js';
import { doors, openCell } from './doors.js';
import { vis, inSun } from './rooms.js';
import { deck } from './deck.js';

const { RS, VR, VY, NX, NZ } = W, EPS = .004, REACH = 2.4;
export const sunny = z => z > deck.hull[1] - 7.6;                 // sunlight never reaches the floor further in than this
const inSight = o => vis.some(v => inSun(v.s.j) && Math.abs(v.s.i * RS + 3 - o.x) < 5);
export const MAXPARTS = 2000, live = [], others = [];   // live: objects in the loaded rooms of this deck; others: at rest, on the decks above and below
const saved = new Map();                   // id -> object, for everything that was ever moved or opened
export const objects = { version: 0, near: null, count: 0 };
const roomI = o => Math.floor(o.x / RS), roomJ = o => Math.floor(o.z / RS);

// ============================================================ rooms come and go
export function dropRoom(i, j) { for (let k = live.length; k--;) if (roomI(live[k]) === i && roomJ(live[k]) === j) { live[k].alive = false; live.splice(k, 1); } objects.version++; }
export function dropAll() { for (const o of live) o.alive = false; live.length = others.length = 0; objects.near = null; objects.version++; }
// Somebody pocketed it: gone from here for good.
export function take(o) { o.alive = false; o.d = -1; saved.set(o.id, o); const k = live.indexOf(o); if (k >= 0) live.splice(k, 1); objects.version++; }
export const forget = () => saved.clear();   // another ship
// A room on the deck above or below: its things are drawn where they were left, but nothing moves there.
export function showRoom(s) { const put = o => others.push({ ...o, d: s.d, home: o.home || [o.x, o.z], t: o.open || 0, open: o.open || 0 }); for (const o of s.list) if (!saved.has(o.id)) put(o); for (const o of saved.values()) if (o.d === s.d && roomI(o) === s.i && roomJ(o) === s.j) put(o); if (s.list.some(o => saved.has(o.id))) markDirty(s); objects.version++; }
export function hideRoom(s) { for (let k = others.length; k--;) if (others[k].d === s.d && roomI(others[k]) === s.i && roomJ(others[k]) === s.j) others.splice(k, 1); objects.version++; }
export function loadRoom(s, list) { // returns true when the voxels from the worker no longer match
  let changed = false; const put = o => { o.alive = true; o.cells = null; live.push(o); };
  for (const o of list) { if (saved.has(o.id)) { changed = true; continue; } put({ ...o, home: o.home || [o.x, o.z], t: o.open || 0, open: o.open || 0, vx: 0, vz: 0, vy: 0 }); }
  for (const o of saved.values()) if (!o.alive && o.d === deck.d && roomI(o) === s.i && roomJ(o) === s.j) { changed = true; put(o); }
  for (const o of live) { if (o.cells === null) { o.cells = keyOf(o); o.on = slotsOf(o); } else if (o.on.includes(s) && o.cells) changed = true; } // the last case: a neighbour's object reaches in here
  objects.version++; return changed;
}

// ============================================================ voxels
const keyOf = o => { const K = KINDS[o.k]; if (K.solids) return o.moving ? '' : [Math.round(o.x * 4), Math.round(o.y * 4), Math.round(o.z * 4), o.t > .75, !!o.lit].join(); if (K.cells === false || (K.open && o.t > .25)) return ''; const s = sizeOf(o); return [o.x - s.hx, o.x + s.hx, o.y, o.y + s.h, o.z - s.hz, o.z + s.hz].map(v => Math.ceil(v * 4 - .5)).join(); };
const dirty = new Set();
export const markDirty = s => dirty.add(s);
const deckOf = o => o.d ?? deck.d, touching = (o, s) => { const z = sizeOf(o); return deckOf(o) === s.d && o.x + z.hx > s.i * RS && o.x - z.hx < s.i * RS + RS && o.z + z.hz > s.j * RS && o.z - z.hz < s.j * RS + RS; };
const slotsOf = o => pages.filter(s => !s.out && touching(o, s));
export function rebuildRooms() { // the still world, plus whatever stands in it now
  for (const s of dirty) {
    dirty.delete(s); if (!s.ready || s.out) continue; const v = s.vox; v.set(s.base); for (const l of [live, others]) for (const o of l) if (touching(o, s)) stampProp(v, o, s.i, s.j);
    // Distances treat every door as shut; afterwards the open part of each doorway is cleared, unless something stands in it.
    W.distances(v); const { id } = s;
    for (const d of [doors[id * 2], doors[id * 2 + 1]]) if (d.has && d.cols) for (let y = 1; y < 11; y++) for (let c = 9; c < 15; c++) if (openCell(d, c)) {
      const x = d.ax ? c : 0, z = d.ax ? 0 : c; if (!live.some(o => { const q = touching(o, s) && cellsOf(o, s.i, s.j); return q && x >= q[0] && x < q[1] && y >= q[2] && y < q[3] && z >= q[4] && z < q[5]; })) v[(x + VR * (y + VY * z)) * 4 + 3] = 1;
    }
    G.dev.queue.writeTexture({ texture: G.vox, origin: [mod(s.i, NX) * VR, mod(s.d, 3) * VY, mod(s.j, NZ) * VR] }, v, { bytesPerRow: VR * 4, rowsPerImage: VY }, [VR, VY, VR]);
    s.age = s.age.map(a => Math.min(a, 3)); // light changed here: trust its history less
  }
}

// Solid without movable objects: what walks and slides collides with this, and with the objects' own boxes.
export function solidStill(x, y, z) {
  const vx = Math.floor(x * 4), up = Math.floor(y / 4), vy = Math.floor(y * 4) - up * VY, vz = Math.floor(z * 4);
  const i = Math.floor(vx / VR), j = Math.floor(vz / VR), s = slotOf(i, j, up); if (!here(s, i, j)) return true;
  const a = vx - i * VR, c = vz - j * VR; if (s.base[(a + VR * (vy + VY * c)) * 4 + 3] <= 127) return false; if (a && c || vy > 10) return true;
  const { id } = s; return !(a === 0 && openCell(doors[id * 2], c) || c === 0 && openCell(doors[id * 2 + 1], a));
}

// ============================================================ movement
export const boxOf = o => { const s = sizeOf(o); return [o.x - s.hx, o.y, o.z - s.hz, o.x + s.hx, o.y + s.h, o.z + s.hz]; };
// Could a and b touch if one moved by up to m? Cheap and without garbage, so it goes before any box is made.
const close = (a, b, m) => { const s = sizeOf(a), t = sizeOf(b); return Math.abs(a.x - b.x) < s.hx + t.hx + m && Math.abs(a.z - b.z) < s.hz + t.hz + m; };
const hit = (a, b) => a[0] < b[3] - EPS && a[3] > b[0] + EPS && a[1] < b[4] - EPS && a[4] > b[1] + EPS && a[2] < b[5] - EPS && a[5] > b[2] + EPS;
// Does anything of q stand in box b that was not already in box old? A hollow thing is asked box by box.
function bars(b, old, q) { if (!KINDS[q.k].solids) { const c = boxOf(q); return hit(b, c) && !hit(old, c); } let yes = false; eachSolid(q, (...c) => { yes ||= hit(b, c) && !hit(old, c); }); return yes; }
const inside = (b, x, y, z) => x > b[0] && x < b[3] && y > b[1] && y < b[4] && z > b[2] && z < b[5];
function wallHit(b, old) { // only walls entered by this step count, so something wedged can always back out
  const f = v => Math.floor(v * 4), E = .012; for (let x = f(b[0] + E); x <= f(b[3] - E); x++) for (let y = f(b[1] + E); y <= f(b[4] - E); y++) for (let z = f(b[2] + E); z <= f(b[5] - E); z++) {
    if (x >= f(old[0] + E) && x <= f(old[3] - E) && y >= f(old[1] + E) && y <= f(old[4] - E) && z >= f(old[2] + E) && z <= f(old[5] - E)) continue;
    if (solidStill((x + .5) / 4, (y + .5) / 4, (z + .5) / 4)) return true; } return false;
}
export const wake = o => { if (!KINDS[o.k].bot) saved.set(o.id, o);   // robots are not remembered
  o.awake = .5; objects.version++; };
export function addLive(o) { o.alive = true; o.cells = ''; o.on = []; o.awake = .5; live.push(o); objects.version++; }
export function removeLive(o) { const k = live.indexOf(o); if (k >= 0) live.splice(k, 1); o.alive = false; for (const s of o.on || []) if (s.ready) dirty.add(s); objects.version++; }
export function shove(o, ax, d, depth = 0) {
  const K = KINDS[o.k]; if (!K.push || !d) return false; const old = boxOf(o), b = [...old]; b[ax] += d; b[ax + 3] += d; if (wallHit(b, old)) return false;
  const riders = []; for (const q of live) { if (q === o || !close(q, o, Math.abs(d) + .01)) continue; const c = boxOf(q); if (bars(b, old, q) && (depth > 2 || !shove(q, ax, d, depth + 1))) return false; if (Math.abs(c[1] - old[4]) < .03 && old[0] < c[3] && old[3] > c[0] && old[2] < c[5] && old[5] > c[2]) riders.push(q); }
  if (ax) o.z += d; else o.x += d; wake(o); if (depth < 3) for (const q of riders) shove(q, ax, d, depth + 1); return true;
}
// The player moves along one axis. Returns how far they got.
const R = .24, HEIGHTS = [.15, .65, 1.15, 1.6];
export function walk(ax, d, dt, ghost) {
  if (!d) return 0; const x = cam.x + (ax ? 0 : d), z = cam.z + (ax ? d : 0); if (!ghost) for (const [a, b] of [[R, R], [R, -R], [-R, R], [-R, -R]]) if (HEIGHTS.some(h => h < height() && solidStill(x + a, body.y + h, z + b) && !solidStill(cam.x + a, body.y + h, cam.z + b))) return 0;
  const now = bodyBox(cam.x, cam.z), next = bodyBox(x, z), far = R + Math.abs(d) + .01, hits = live.filter(o => { const s = sizeOf(o); if (Math.abs(o.x - cam.x) > s.hx + far || Math.abs(o.z - cam.z) > s.hz + far) return false; return bars(next, now, o); }); if (!hits.length) return d;
  const go = ghost ? d : d * Math.min(...hits.map(o => KINDS[o.k].push)); let ok = true; for (const o of hits) { if (shove(o, ax, go)) o[ax ? 'vz' : 'vx'] = go / dt * .5; else ok = false; } return ghost ? d : ok ? go : 0;
}
// An orb flew into something: nudge it.
export function knock(p, v) { for (const o of live) if (KINDS[o.k].push && inside(boxOf(o), ...p)) { o.vx += v[0] * .16; o.vz += v[2] * .16; wake(o); return; } }

export function moveObjects(dt) {
  for (const o of live) {
    const K = KINDS[o.k]; if (o.t === o.open && !(o.awake > 0)) continue;
    if (sunny(o.z) && (!K.bot || inSight(o))) grid.sunDirty = true;
    if (o.t !== o.open) { const was = o.t; o.t = clamp(o.t + Math.sign(o.open - o.t) * dt * 1.6, Math.min(o.t, o.open), Math.max(o.t, o.open)); if (Math.abs(o.t - was) < 1e-6) o.t = o.open; objects.version++; }
    if (o.awake > 0 && K.push) {
      o.awake -= dt; const s = Math.exp(-dt * 9); for (const [ax, v] of [[0, 'vx'], [2, 'vz']]) { if (Math.abs(o[v]) > .03) { if (!shove(o, ax, o[v] * dt)) o[v] = 0; } else o[v] = 0; o[v] *= s; }
      // Fall until something holds it.
      const low = o.base ?? .25;      // what it stands on at the least: the deck, or the floor of a lift
      if (o.y > low) { o.vy -= 9 * dt; let d = o.vy * dt; const old = boxOf(o); for (let n = 0; n < 6; n++) { const b = [...old]; b[1] += d; b[4] += d; if (!wallHit(b, old) && !live.some(q => { if (q === o || !close(q, o, .01)) return false; return bars(b, old, q); })) break; d /= 2; if (n === 5 || d > -.0005) { d = 0; o.vy = 0; } }
      const y = Math.max(low, o.y + d); if (y !== o.y) { o.y = y; o.awake = .5; objects.version++; } else o.vy = 0; } else o.vy = 0;
    }
    const k = keyOf(o); if (k === o.cells) continue;
    const on = slotsOf(o); for (const s of new Set([...on, ...o.on])) if (s.ready) dirty.add(s); o.on = on; o.cells = k;
  }
  objects.near = nearest();
}

// ============================================================ opening
function nearest() { // what the player faces, within reach
  if (cam.inside) return null; let best = null, bd = REACH; const fx = Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  for (const o of live) { const K = KINDS[o.k]; if (!K.open) continue; const e = K.enter ? K.hz : 0, dx = o.x + Math.sin(o.yaw) * e - cam.x, dz = o.z + Math.cos(o.yaw) * e - cam.z, d = Math.hypot(dx, dz); if (d < bd && (dx * fx + dz * fz) / d > .72 && (dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw) < 0 || K.enter || cam.tunnel && o.k === 'hatch')) { bd = d; best = o; } } return best;
}
objects.keep = o => saved.set(o.id, o);
export function toggle(o) { if (!o || o.jam) return false; o.open = o.open ? 0 : 1; saved.set(o.id, o); return true; }
export function tapped(e, d) { // the openable object a ray from the eye meets first
  let best = null, bt = REACH + .4; for (const o of live) { if (KINDS[o.k].solids && !KINDS[o.k].open) continue; const b = boxOf(o); let t0 = 0, t1 = bt; for (let a = 0; a < 3; a++) { const i = 1 / (d[a] || 1e-6), p = (b[a] - e[a]) * i, q = (b[a + 3] - e[a]) * i; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); } if (t0 < t1 && t0 < bt) { bt = t0; best = o; } }
  return best && KINDS[best.k].open ? best : null;
}

// ============================================================ drawing: one instance per part, rewritten only when something moved
const ORIGIN = [0, 0, 0]; let written = -1; const F = new Float32Array(MAXPARTS * W.INST), B = new Uint32Array(F.buffer);
export function placeObjects() {
  if (written === objects.version) return; written = objects.version; let n = 0;
  for (const l of [live, others]) for (const o of l) {
    o.first = n; const c = Math.cos(o.yaw), s = Math.sin(o.yaw), tint = o.tint8 ??= o.tint.reduce((a, v, e) => a | clamp(Math.round(v * 127), 0, 255) << e * 8, 0);
    for (const p of KINDS[o.k].parts) {
      if (n >= MAXPARTS) return; const D = p.delay || 0, k = clamp((o.t * (1 + D) - D), 0, 1), e = k * k * (3 - 2 * k), at = p.at || ORIGIN, lz = at[2] + (p.slide || 0) * e, a = o.yaw + (p.turn || 0) * e + (p.spin ? o[p.spin] : 0);
      const w = n * W.INST; F[w] = o.x + c * at[0] + s * lz; F[w + 1] = o.y + at[1] + (p.rise || 0) * e + (deckOf(o) - deck.d) * 4; F[w + 2] = o.z - s * at[0] + c * lz; F[w + 3] = 1; F[w + 4] = Math.cos(a); F[w + 5] = Math.sin(a); F[w + 6] = o.home[0] - o.x; F[w + 7] = o.home[1] - o.z; B[w + 8] = p.inside ? 0x7f9f9f9f : tint; n++;
    }
  }
  objects.count = n; if (n) G.dev.queue.writeBuffer(G.rooms, SLOTS * 5 * W.INST * 4, F, 0, n * W.INST);
}
// One part's place, straight from the row the GPU draws it with.
export function partRow(o, k, out) { const w = (o.first + k) * W.INST; out[0] = F[w]; out[1] = F[w + 1]; out[2] = F[w + 2]; out[3] = F[w + 4]; out[4] = F[w + 5]; return out; }
export const partMoves = o => o.t > 0;
export function push(o, v) { if (KINDS[o.k].push) { o.vx += v[0]; o.vz += v[2]; wake(o); } }
export function objectsSeen(vis) { const seen = new Set(vis.map(v => v.s)), see = o => { if (!KINDS[o.k].parts.length) return false;  for (const s of seen) if (touching(o, s)) return true; return false; }; return others.length ? [...live.filter(see), ...others.filter(see)] : live.filter(see); }
export function drawObject(p, o) { let t = 0; KINDS[o.k].parts.forEach((q, k) => { if (q.inside && !o.t || q.lit !== undefined && q.lit !== !!o.lit) return; const [first, n] = G.meshes.props[q.mesh]; p.drawIndexed(n, 1, SLOTS * W.MAXI + first, SLOTS * W.MAXV, SLOTS * 5 + o.first + k); t += n / 3; }); return t; }

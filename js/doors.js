// Sliding doors: two halves that part in the middle when somebody comes near.
// A door lives in the voxels as well as in the mesh, so light, orbs and the player all treat it as solid. Each half is
// exactly 3 voxels wide and 1 thick. The rooms' distance field counts every door as shut, so rays never leap past one.
import * as W from './world.js';
import { mod, clamp } from './maths.js';
import { cam, orbs, slots, G, grid, SLOTS } from './state.js';

const { RS, VR, VY, NX, NZ } = W, TRAVEL = .72, SPEED = 1.5;
// Two per room: ax 0 = the wall on its low x side, ax 2 = low z side. s = how far each half has slid, metres.
export const doors = Array.from({ length: SLOTS * 2 }, (_, k) => ({ k, id: k >> 1, ax: k & 1 ? 2 : 0, i: 0, j: 0, has: false, t: 0, s: 0, cols: 0, hold: 0 }));
const idOf = (i, j) => mod(i, NX) + j * NX;

export function resetDoors(id, i, j) { for (const ax of [0, 2]) Object.assign(doors[id * 2 + ax / 2], { i, j, has: W.doorAt(ax, i, j), t: 0, s: 0, cols: 0, hold: 0 }); }

// How far the opening between two rooms is clear on each side of its middle, or null if there is no door in it.
export const doorGap = (ax, i, j) => { const d = doors[idOf(i, j) * 2 + ax / 2]; return i >= grid.i0 && i < grid.i0 + NX && j < NZ && d.has && d.i === i ? d.s : null; };

function writeVoxels(d) { // open columns become empty, with "no leap" as their distance
  const v = slots[d.id].vox, box = new Uint8Array(6 * 10 * 4), a = d.ax === 0;
  for (let y = 0; y < 10; y++) for (let c = 0; c < 6; c++) {
    const o = ((a ? 0 : 9 + c) + VR * (1 + y + VY * (a ? 9 + c : 0))) * 4, k = c < 3 ? 2 - c : c - 3; v[o + 3] = k < d.cols ? 1 : 128;
    box.set(v.subarray(o, o + 4), (a ? y + 10 * c : c + 6 * y) * 4);
  }
  const at = [mod(d.i, NX) * VR + (a ? 0 : 9), 1, d.j * VR + (a ? 9 : 0)];
  G.dev.queue.writeTexture({ texture: G.vox, origin: at }, box, a ? { bytesPerRow: 4, rowsPerImage: 10 } : { bytesPerRow: 24, rowsPerImage: 10 }, a ? [1, 10, 6] : [6, 10, 1]);
}

export function moveDoors(dt) {
  for (const d of doors) {
    if (!d.has || !slots[d.id].ready) continue;
    const x = d.i * RS + (d.ax ? 3 : .125), z = d.j * RS + (d.ax ? .125 : 3), near = (p, deep, wide) => Math.abs((d.ax ? p.z : p.x) - (d.ax ? z : x)) < deep && Math.abs((d.ax ? p.x : p.z) - (d.ax ? x : z)) < wide;
    if (near(cam, 2, 1.6) || orbs.some(o => o.on && near({ x: o.p[0], z: o.p[2] }, .3, .8))) d.hold = .8; else d.hold -= dt;
    const t = clamp(d.t + (d.hold > 0 ? dt : -dt) * SPEED, 0, 1); if (t === d.t) continue;
    d.t = t; d.s = TRAVEL * t * t * (3 - 2 * t);
    if (d.j === NZ - 1) grid.sunDirty = true; // only the window row's doors ever stand in the sun
    const cols = [.125, .375, .625].filter(m => d.s > m).length; if (cols === d.cols) continue;
    d.cols = cols; writeVoxels(d);
    for (const [i, j, n] of [[d.i, d.j, 3], [d.i - (d.ax ? 0 : 1), d.j - (d.ax ? 1 : 0), 3]]) if (i >= grid.i0) { const s = slots[idOf(i, j)]; s.age = s.age.map(a => Math.min(a, n)); }
  }
}

// Doors with a visible room on either side.
export function doorsSeen(vis) { const ids = new Set(vis.map(v => v.id)); return doors.filter(d => d.has && slots[d.id].ready && (ids.has(d.id) || (d.ax ? ids.has(idOf(d.i, d.j - 1)) : d.i > grid.i0 && ids.has(idOf(d.i - 1, d.j))))); }

// One instance per half, after the rooms' instances. The mesh follows the last room in the shared buffers.
export function placeDoors(out) { for (const d of doors) if (d.has) for (const h of [0, 1]) { const m = (h ? 1 : -1) * d.s; out.set([d.i * RS + (d.ax ? m : 0), 0, d.j * RS + (d.ax ? 0 : m), 1], (SLOTS + d.k * 2 + h) * 4); } }
export function uploadDoorMesh() { const m = W.doorMeshes(); G.doorPart = m.part; G.dev.queue.writeBuffer(G.vb, SLOTS * W.MAXV * W.STRIDE, m.vb); G.dev.queue.writeBuffer(G.ib, SLOTS * W.MAXI * 2, m.ib); }
export function drawDoor(p, d) { let t = 0; for (const h of [0, 1]) { const [first, n] = G.doorPart[(W.themeOf(d.i, d.j) * 2 + d.ax / 2) * 2 + h]; p.drawIndexed(n, 1, SLOTS * W.MAXI + first, SLOTS * W.MAXV, SLOTS + d.k * 2 + h); t += n / 3; } return t; }

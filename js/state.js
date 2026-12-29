// State shared by every module. Nothing here does any work.
import { NX, NZ, VR, VY } from './world.js';
import { mod } from './maths.js';
import { roomId } from './deck.js';
import { EYE } from './config.js';

// RING: the loaded window on the deck you are on. SIDE: how many cells of other decks can be there as well: a great hall, and what opens to it.
export const RING = NX * NZ, SIDE = 36, SLOTS = RING + SIDE, $ = id => document.getElementById(id);
export const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { } } };
export const G = {};                          // GPU objects, plus dev, canvas, ctx, fmt, qn (quality name), Qs (its settings), hasTime
export const grid = { i0: 1e9, j0: 1e9, sunDirty: true, sunRooms: true, low: 0, inbox: [], pending: new Map(), queue: [] };   // the window: first cell along and across. low: the lowest of the three decks that can be loaded, see rooms.js. queue: cells to build, pending: with the worker, inbox: built
export const info = { gpu: {}, tris: 0, draws: 0 };

export const cam = { x: 0, y: EYE, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0 }, input = { mx: 0, mz: 0 }, keys = {};
export const st = { flash: false, lamps: 1, lampT: 1, view: 0, tour: true, scale: 1, t: 0, frame: 0, bench: null, run: false, cap: true, robots: true, animals: true, mini: true, bot: false, lens: [1, 1] };
export const orbs = [0, 1, 2, 3].map(() => ({ on: 0, p: [0, 0, 0], v: [0, 0, 0], c: [0, 0, 0] }));
// A slot holds one built cell and keeps its place in the GPU's buffers (id) for good. slots: this deck's, by place in the ring; sides: those on
// other decks, by how far up that deck is, same order, null where there is none. When you cross to another deck they only change lists.
export const pages = Array.from({ length: SLOTS }, (_, id) => ({ id, d: 0, i: 1e9, j: 1e9, ready: false, out: false, need: 9, ni: 0, vox: null, lamp: null, age: [0, 0, 0, 0], turn: [0, 0, 0, 0] }));

export const slots = pages.slice(0, RING), spare = pages.slice(RING), sides = Object.fromEntries([-2, -1, 1, 2].map(up => [up, Array(RING).fill(null)])), UPS = [-2, -1, 1, 2];
export const ringOf = (i, j) => mod(i, NX) + mod(j, NZ) * NX, listOf = up => up ? sides[up] : slots, slotOf = (i, j, up = 0) => listOf(up)?.[ringOf(i, j)];
export const here = (s, i, j) => !!s && s.i === i && s.j === j && s.ready && !s.out;   // is this cell of the ship loaded there?
export const loaded = (i, j, m = 0) => i >= grid.i0 + m && i < grid.i0 + NX - m && j >= grid.j0 + m && j < grid.j0 + NZ - m && roomId(i, j) >= 0;
export function solid(x, y, z) {
  const vx = Math.floor(x * 4), vy = Math.floor(y * 4), vz = Math.floor(z * 4), i = Math.floor(vx / VR), j = Math.floor(vz / VR), up = Math.floor(vy / VY), s = slotOf(i, j, up); return !here(s, i, j) || s.vox[((vx - i * VR) + VR * (vy - up * VY + VY * (vz - j * VR))) * 4 + 3] > 127;
}
// Cells that something needs though you cannot see them, such as the way of a robot: want(who, [[i, j], ...]), and want(who) when it is done.
export const wanted = { by: new Map(), v: 0 };
export function want(who, cells = null) { if (!cells && !wanted.by.has(who)) return; if (cells) wanted.by.set(who, cells); else wanted.by.delete(who); wanted.v++; }

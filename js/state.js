// State shared by every module. Nothing here does any work.
import { NX, NZ, VR, VY } from './world.js';
import { mod } from './maths.js';
import { EYE } from './config.js';

export const SLOTS = NX * NZ, $ = id => document.getElementById(id);
export const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { } } };
export const G = {};                          // GPU objects, plus dev, canvas, ctx, fmt, qn (quality name), Qs (its settings), hasTime
export const grid = { i0: 1e9, sunDirty: true, sunRooms: true, inbox: [], pending: new Set() };   // the loaded window: first room, and rooms on their way
export const info = { gpu: {}, tris: 0, draws: 0 };

export const cam = { x: 0, y: EYE, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0 }, input = { mx: 0, mz: 0 }, keys = {};
export const st = { flash: false, lamps: 1, lampT: 1, view: 0, tour: true, scale: 1, t: 0, frame: 0, bench: null, run: false, cap: true, robots: true, bot: false, lens: [1, 1] };
export const orbs = [0, 1, 2, 3].map(() => ({ on: 0, p: [0, 0, 0], v: [0, 0, 0], c: [0, 0, 0] }));
export const slots = Array.from({ length: SLOTS }, () => ({ i: 1e9, j: 0, ready: false, ni: 0, vox: null, lamp: null, age: [0, 0, 0, 0] }));

export const slotOf = (i, j) => slots[mod(i, NX) + j * NX];
export function solid(x, y, z) {
  const vx = Math.floor(x * 4), vy = Math.floor(y * 4), vz = Math.floor(z * 4); if (vz < 0 || vz >= NZ * VR || vy < 0 || vy >= VY) return true;
  const i = Math.floor(vx / VR), j = Math.floor(vz / VR), s = slotOf(i, j); return s.i !== i || !s.ready || s.vox[((vx - i * VR) + VR * (vy + VY * (vz - j * VR))) * 4 + 3] > 127;
}

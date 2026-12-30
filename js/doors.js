// Sliding doors: two halves that part in the middle when somebody comes near.
// A door lives in the voxels as well as in the mesh, so light, orbs and the player all treat it as solid. Each half is
// exactly 3 voxels wide and 1 thick. The rooms' distance field counts every door as shut, so rays never leap past one.
import * as W from './world.js';
import { clamp } from './maths.js';
import { cam, orbs, pages, slotOf, G, grid, SLOTS } from './state.js';
import { live, markDirty } from './objects.js';
import { deck, planned, onDeck } from './deck.js';
import { inSun } from './rooms.js';
import { locked } from './keys.js';
import { LEVELS } from './locks.js';

const { RS, VR, VY, NX, NZ } = W, TRAVEL = .72, SPEED = 1.5;
// Two per room: ax 0 = the wall on its low x side, ax 2 = low z side. s = how far each half has slid, metres.
export const doors = Array.from({ length: SLOTS * 2 }, (_, k) => ({ k, id: k >> 1, ax: k & 1 ? 2 : 0, i: 0, j: 0, d: 0, theme: 0, has: false, t: 0, s: 0, cols: 0, hold: 0 }));
const beyond = d => slotOf(d.i - (d.ax ? 0 : 1), d.j - (d.ax ? 1 : 0), d.d - deck.d);   // the slot on the other side

export function resetDoors({ id, i, j, d }) { onDeck(d, () => { for (const ax of [0, 2]) { const has = W.doorAt(ax, i, j); Object.assign(doors[id * 2 + ax / 2], { i, j, d, has, theme: has ? W.themeOf(i, j) : 0, plan: planned(ax >> 1, i, j), t: 0, s: 0, cols: 0, hold: 0 }); } }); }

// How far the opening between two rooms is clear on each side of its middle, or null if there is no door in it.
export const doorGap = (ax, i, j, up = 0) => { const s = slotOf(i, j, up), d = s && doors[s.id * 2 + ax / 2]; return d && d.has && d.i === i && d.j === j ? d.s : null; };

// Is voxel column c of the doorway (9..14 along the wall) clear?
export const openCell = (d, c) => d.has && c > 8 && c < 15 && (c < 12 ? 11 - c : c - 12) < d.cols;

const edge = v => { const m = v - RS * Math.floor(v / RS); return m < 1.4 || m > RS - 1.3; }, beside = [];
export function moveDoors(dt) {
  beside.length = 0; for (const o of live) if (o.k !== 'block' && o.y < 2 && (edge(o.x) || edge(o.z))) beside.push(o);   // only these can stand near a door
  for (const d of doors) {
    if (!d.has || !pages[d.id].ready || d.d !== deck.d) continue;
    const x = d.i * RS + (d.ax ? 3 : .125), z = d.j * RS + (d.ax ? .125 : 3), near = (p, deep, wide) => Math.abs((d.ax ? p.z : p.x) - (d.ax ? z : x)) < deep && Math.abs((d.ax ? p.x : p.z) - (d.ax ? x : z)) < wide;
    if (!cam.inside && !cam.tunnel && near(cam, 2, 1.6) || orbs.some(o => o.on && near({ x: o.p[0], z: o.p[2] }, .3, .8)) || beside.some(o => near(o, o.k === 'robot' || o.k === 'gardener' ? 1.25 : .55, 1))) d.hold = locked(d) && !beside.some(o => (o.k === 'robot' || o.k === 'gardener') && near(o, 1.25, 1)) ? 0 : .8; else d.hold -= dt;
    const t = clamp(d.t + (d.hold > 0 ? dt : -dt) * SPEED, 0, 1); if (t === d.t) continue;
    d.t = t; d.s = TRAVEL * t * t * (3 - 2 * t);
    if (inSun(d.j)) grid.sunDirty = true; // only the window row's doors ever stand in the sun
    const cols = [.125, .375, .625].filter(m => d.s > m).length; if (cols === d.cols) continue;
    d.cols = cols; markDirty(pages[d.id]); for (const s of [pages[d.id], beyond(d)]) s.age = s.age.map(a => Math.min(a, 3));
  }
}

// Doors with a visible room on either side.
export function doorsSeen(vis) { const ids = new Set(vis.map(v => v.id)); return doors.filter(d => d.has && pages[d.id].ready && (ids.has(d.id) || (d.ax ? d.j > grid.j0 : d.i > grid.i0) && ids.has(beyond(d)?.id))); }

// One instance per half, after the rooms' instances. The meshes follow the last room in the shared buffers.
const tone = d => { const c = d.plan?.lock && LEVELS[d.plan.lock].colour; return c ? c.reduce((a, v, e) => a | Math.round(Math.min(255, 60 + v * 260)) << e * 8, 0) : 0x7f7f7f; };   // a door with a lock wears the colour of its card
export function placeDoors(out, tints) { for (const d of doors) if (d.has) for (const h of [0, 1]) { const m = (h ? 1 : -1) * d.s, x = d.ax ? m : 0, z = d.ax ? 0 : m; const w = (SLOTS + d.k * 2 + h) * W.INST; tints[w + 8] = tone(d); out[w] = d.i * RS + x; out[w + 1] = (d.d - deck.d) * 4; out[w + 2] = d.j * RS + z; out[w + 3] = out[w + 4] = 1; out[w + 5] = 0; out[w + 6] = -x; out[w + 7] = -z; } }
export function drawDoor(p, d) { let t = 0; for (const h of [0, 1]) { const [first, n] = G.meshes.doors[(d.theme * 2 + d.ax / 2) * 2 + h]; p.drawIndexed(n, 1, SLOTS * W.MAXI + first, SLOTS * W.MAXV, SLOTS + d.k * 2 + h); t += n / 3; } return t; }

// Where robots go on purpose. The cleaner is built low enough for the crawlways: it opens a hatch, drives in,
// follows the tunnel, over the open floor where that crosses a doorway or a corridor, and comes out of another hatch. Both kinds drive back to a bot bay when their battery is low and reverse into a free dock.
// An errand is a list of legs, one after the other, along places the plan says are open. It always has a real position and never skips a metre.
import { clamp, mod } from './maths.js';
import { cam, loaded, want } from './state.js';
import { deck, crawlAt, hatchesAt, railsAt } from './deck.js';
import { NEXT, tunnel } from './crawl.js';
import { live, objects } from './objects.js';
import { body } from './body.js';
import { sizeOf } from './props.js';

const RS = 6, PACE = .75, BODY = .5, MID = [[.75, 3], [5.25, 3], [3, .75], [3, 5.25]], LOW = .25, CLEAR = .72;   // CLEAR: how far in front of a hatch or dock it lines up
const wrap = a => mod(a + Math.PI, Math.PI * 2) - Math.PI, cell = p => [Math.floor(p[0] / RS), Math.floor(p[1] / RS)];
export const LIFE = 420;                         // seconds a battery lasts
export const hatchOf = h => live.find(o => o.k === 'hatch' && o.hatch === h.name);
// The outside of a hatch: the middle of its face and the way out into the room.
const face = h => { const s = NEXT[h.k], [x, z] = MID[h.k], e = h.inner ? -.75 : .75; return { x: h.i * RS + x + s[0] * e, z: h.j * RS + z + s[1] * e, n: h.inner ? [-s[0], -s[1]] : s }; };
const before = h => { const f = face(h); return [f.x + f.n[0] * CLEAR, f.z + f.n[1] * CLEAR]; }, within = h => [h.i * RS + MID[h.k][0], h.j * RS + MID[h.k][1]];
const usable = h => { const o = hatchOf(h), [i, j] = cell(before(h)); return o && !o.jam && loaded(i, j, 1) && loaded(h.i, h.j, 1); };
const bitsAt = (i, j) => loaded(i, j) ? crawlAt(i, j) : 0;

// ============================================================ planning
// From the hatches in the robot's own cell to another one that good() likes. Returns where to line up and the errand, or null.
export function throughWalls(o, good = () => true) {
  const mine = hatchesAt(o.i, o.j).map(q => q.h).filter(h => usable(h) && cell(before(h)).join() === o.i + ',' + o.j); if (!mine.length) return null;
  const all = deck.S.crawl.hatches.filter(h => h.d === deck.d && !mine.includes(h) && usable(h) && good(h)); for (const a of mine) for (let k = 0; k < 4 && all.length; k++) { const b = all.splice(Math.floor(Math.random() * all.length), 1)[0], way = tunnel(bitsAt, a, b); if (way) return { start: before(a), legs: legs(a, b, way), to: b }; } return null;
}
function legs(a, b, way) {
  const s = within(a), q = before(b);
  return [{ hatch: a, open: 1 }, { to: [s[0], LOW, s[1]] }, { hatch: a, open: 0 }, ...way.map(([x, z]) => ({ to: [x, LOW, z] })), { hatch: b, open: 1 }, { to: [q[0], LOW, q[1]] }, { hatch: b, open: 0 }];
}
// A free dock in the bay this cell belongs to, and the errand of reversing into it.
export function dockHere(o) {
  const r = railsAt(o.i, o.j).find(r => r.docks.length); if (!r || !deck.S.rooms[r.room].live) return null; const free = r.docks.filter(q => !live.some(p => p !== o && Math.hypot(p.x - q.x, p.z - q.z) < .6)); if (!free.length) return null;
  const q = free[Math.floor(Math.random() * free.length)], n = [[0, 1], [1, 0], [0, -1], [-1, 0]][q.q], yaw = Math.atan2(n[0], n[1]), at = d => [q.x + n[0] * d, LOW, q.z + n[1] * d]; const front = at(1.2);
  return { cell: cell([q.x, q.z]), start: [front[0], front[2]], legs: [{ to: at(.4), yaw }, { charge: 1 }, { to: at(1.25), yaw }] };
}
export const bayNear = (i, j) => loaded(i, j, 1) && railsAt(i, j).some(r => r.docks.length && r.docks.some(q => cell([q.x, q.z]).join() === i + ',' + j));   // the cell with the docks
// The bays in the loaded window, as cells: a robot on its way there needs them built.
export const baysNear = () => deck.S.fittings.rails.filter(r => r.d === deck.d && r.docks.length).flatMap(r => { const q = deck.S.rooms[r.room]; return Array.from({ length: q.w * q.h }, (_, k) => [q.x + k % q.w, q.z + Math.floor(k / q.w)]); }).filter(([i, j]) => loaded(i, j, 1));
export const inBay = h => deck.S.fittings.rails.some(r => r.room === h.room && r.docks.length);

// ============================================================ carrying it out: true while it is busy with it
export function errand(o, dt) {
  const e = o.errand, leg = e?.legs[e.at]; if (!leg) { if (e) finish(o); return false; } o.vx = o.vz = o.vy = 0; const next = () => { e.at++; e.held = 0; };
  if (leg.hatch) { const h = hatchOf(leg.hatch); if (!h) { next(); return true; } if (h.open !== leg.open) { h.jam = false; h.open = leg.open; objects.version++; } if (Math.abs(h.t - leg.open) < .1) next(); return true; }
  if (leg.charge) { o.charge = Math.min(1, o.charge + dt / 30); if (o.charge >= 1) next(); return true; }
  const [x, y, z] = leg.to, dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz);
  if (d > .02) { const want = leg.yaw ?? Math.atan2(dx, dz), off = wrap(want - o.yaw); o.yaw += clamp(off, -dt * 2.6, dt * 2.6); if (Math.abs(off) > .12) return true; }
  const m = Math.min(d, PACE * dt), nx = d > .02 ? o.x + dx / d * m : x, nz = d > .02 ? o.z + dz / d * m : z;
  const nearer = (px, pz) => Math.hypot(nx - px, nz - pz) <= Math.hypot(o.x - px, o.z - pz) + 1e-6, you = Math.abs(nx - cam.x) < BODY && Math.abs(nz - cam.z) < BODY && body.y < y + .75 && nearer(cam.x, cam.z);
  const thing = !you && e.from && live.some(q => { if (q === o || q.k === 'hatch' || q.d !== undefined && q.d !== o.d || q.y > y + .7 || Math.abs(q.x - nx) > 1.5 || Math.abs(q.z - nz) > 1.5) return false; const s = sizeOf(q); return s.h > .1 && Math.abs(q.x - nx) < s.hx + .3 && Math.abs(q.z - nz) < s.hz + .3 && nearer(q.x, q.z); }), blocked = you || thing;   // something was pushed in its way
  if (blocked) { if ((e.held += dt) > 2.5 && e.from) back(o); return true; }                                   // you are in the way: it waits, and then backs off if it is on its way through the walls
  e.held = 0; o.x = nx; o.z = nz; o.y = o.base = y; o.awake = .5; objects.version++; if (d <= .02) next(); return true;
}
function back(o) { // the same way back: every place it has been, in reverse, to the hatch it came in by
  const e = o.errand; if (e.turned) { e.turned = false; e.held = 0; return; } const a = e.from, been = e.legs.slice(0, e.at).filter(l => l.to).map(l => ({ to: l.to })).reverse(); e.legs = [...been, { hatch: a, open: 1 }, { to: [before(a)[0], LOW, before(a)[1]] }, { hatch: a, open: 0 }]; e.at = 0; e.held = 0; e.turned = true;
}
export function begin(o, plan) { const over = [...new Set([...plan.legs.filter(l => l.to).map(l => cell([l.to[0], l.to[2]]).join()), ...(plan.to ? [cell(before(plan.to)).join()] : [])])]; want(o.id, over.map(c => c.split(',').map(Number))); o.errand = { legs: plan.legs, at: 0, held: 0, from: plan.legs[0].hatch }; }
function finish(o) { want(o.id); o.errand = null; o.base = undefined; o.y = LOW; [o.i, o.j] = cell([o.x, o.z]); o.pi = o.pj = 1e9; o.q = [[o.i * RS + 3, o.j * RS + 3]]; }
export function drop(o) { want(o.id); if (o.errand) for (const l of o.errand.legs) if (l.hatch) { const h = hatchOf(l.hatch); if (h && l.open === 0 && o.errand.legs.indexOf(l) > o.errand.at) h.open = 0; } o.errand = o.plan = null; o.base = undefined; }   // it was left behind

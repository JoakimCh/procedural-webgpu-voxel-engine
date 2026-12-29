// Repairing the power in the ship. The plan (power.js) says what feeds what and what is broken. You mend a part where it hangs: junction boxes and
// district boards on the corridor walls, main switchboards in their rooms. The fuses of the rooms are in the junction box that feeds them.
// After a repair the whole grid is worked out again, and only the cells it changes are built anew: lamps, lifts, docks and arms follow from that.
import { cam } from './state.js';
import { deck, deckName, fitsAt } from './deck.js';
import { mend, KINDS } from './power.js';
import { codeAt } from './signs.js';
import { rebuild } from './rooms.js';
import { basis } from './maths.js';
import { piece, flush, KIND } from './debris.js';
import { playOwn } from './sound.js';

const OUT = [[0, 1], [1, 0], [0, -1], [-1, 0]], TIME = { fuse: 1.5, box: 4, board: 6, main: 9 }, REACH = 1.45, HEIGHT = { box: 1.75, board: 1.6, main: 1.5 };   // TIME: seconds of work
const nodes = () => deck.S.power.nodes, name = n => `${KINDS[n.kind]} ${n.name}`, big = t => t[0].toUpperCase() + t.slice(1);
export const job = { node: null, at: null, t: 0, need: 1, from: [0, 0] };
// The part in front of you, or null.
function facing() {
  if (cam.inside) return null; const [f0, , f2] = basis(cam.yaw, 0).f; let best = null, bd = REACH;
  for (const f of fitsAt(Math.floor(cam.x / 6), Math.floor(cam.z / 6))) { if (f.node === undefined) continue; const dx = f.x - cam.x, dz = f.z - cam.z, d = Math.hypot(dx, dz), [u, v] = OUT[f.q]; if (d < bd && -(dx * u + dz * v) > 0 && dx * f0 + dz * f2 > d * .6) { bd = d; best = f; } } return best;
}
const blown = n => n.kind === 'box' ? nodes().filter(k => k.kind === 'fuse' && k.parent === n.id && k.fault) : [];
const roomName = n => { const r = deck.S.rooms[n.room]; return `${r.kind || r.name} ${r.code}`; };
const start = (f, n) => { Object.assign(job, { node: n, at: f, t: 0, need: TIME[n.kind], from: [cam.x, cam.z] }); playOwn('swing', .3); };
export function repairWays() {
  const f = !job.node && facing(); if (!f) return []; const n = nodes()[f.node]; if (n.fault) return [[`Repair ${name(n)}`, () => start(f, n)]];
  return blown(n).slice(0, 4).map(k => [`Change fuse ${k.name}, ${roomName(k)}`, () => start(f, k)]);
}
// Where a part hangs, for whoever has to find it. A fuse is in its junction box.
export function whereIs(S, n) { const p = n.kind === 'fuse' ? S.power.nodes[n.parent] : n, a = p.a; return codeAt(S, a % S.L, Math.floor(a / S.L) % S.W, Math.floor(a / S.L / S.W)); }
export function repairTip() {
  if (job.node) return `${big(name(job.node))}: ${Math.min(99, Math.floor(job.t / job.need * 100))}%`; const f = facing(); if (!f) return ''; const n = nodes()[f.node], c = nodes()[n.cause];
  return n.fault ? `${big(name(n))}: ${n.fault}` : n.live ? `${big(name(n))}: has power${blown(n).length ? ', a fuse is gone' : ''}` : `${big(name(n))}: no power. ${big(name(c))} is ${c.fault}, ${whereIs(deck.S, c)}`;
}
export function repair(n) { const r = mend(deck.S, n.id), cells = new Set(r.cells); rebuild({ mend: n.id }, (i, j, d) => { const { S } = deck; return cells.has(i + S.L * (j + S.W * d)); }); return r; }
export function moveRepair(dt) {
  if (!job.node) return; if (Math.hypot(cam.x - job.from[0], cam.z - job.from[1]) > .5 || cam.inside) { job.node = null; return; }   // you walked off
  const was = Math.floor(job.t * 2.5); job.t += dt; const n = job.node, f = job.at, [u, v] = OUT[f.q];
  if (n.kind !== 'fuse' && Math.floor(job.t * 2.5) !== was && Math.random() < .6) { const p = [f.x + u * .24 + (Math.random() - .5) * .2, HEIGHT[n.kind] + (Math.random() - .5) * .3, f.z + v * .24 + (Math.random() - .5) * .2]; piece(KIND.flash, p, [0, 0, 0], [.7, .85, 1], .03, .07); flush(); playOwn('swing', .15, p); }
  if (job.t < job.need) return; job.node = null; repair(n); playOwn('chime', .5, [f.x, 1.6, f.z]);
}

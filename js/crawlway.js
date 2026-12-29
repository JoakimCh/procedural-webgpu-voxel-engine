// Moving about behind the walls: in through a hatch, up or down a shaft, along the crawlway on hands and knees, out through another hatch.
// The plan is in crawl.js; world.js builds it from crawlBoxes() below, so what you crawl through is exactly what was planned.
import { cam, st } from './state.js';
import { EYE } from './config.js';
import { deck, deckName, crawlAt, hatchesAt, roomAt } from './deck.js';
import { has, RUN, LINK, SHAFT, UP, DOWN } from './crawl.js';
import { live, objects, solidStill } from './objects.js';
import { travel } from './travel.js';
import { playOwn } from './sound.js';

const LOW = 3.45, SQUEEZE = .85, SPEED = 1.6, PACE = 1.35, BODY = .24;   // LOW: eye height in the crawlway, SQUEEZE: in a hatch
const MID = [[.75, 3], [5.25, 3], [3, .75], [3, 5.25]], OUT = [[-1, 0], [1, 0], [0, -1], [0, 1]];
let on = null, push = 0, seen = -1, rest = false;                            // on: { path } while being carried through a hatch or shaft, { path: null } when crawling freely
export const crawling = () => !!on;
export function leave() { on = null; cam.inside = false; push = 0; }

// ---- hatches as things in the world
const thing = h => live.find(o => o.hatch === h.name && o.k === 'hatch');
const face = h => { const s = OUT[h.k], [x, z] = MID[h.k], e = h.inner ? -.75 : .75; return { x: h.i * 6 + x + s[0] * e, z: h.j * 6 + z + s[1] * e, n: h.inner ? [-s[0], -s[1]] : s }; };   // the middle of its outside, and the way out
const shaft = (i, j, k) => [i * 6 + MID[k][0], j * 6 + MID[k][1]];
const place = h => { const r = deck.S.rooms[h.room], n = r.kind || r.name; return h.inner ? 'the corridor' : n; };
function carry(path, then) { const len = [0]; for (let k = 1; k < path.length; k++) len.push(len[k - 1] + Math.max(.01, Math.hypot(...path[k].map((v, e) => v - path[k - 1][e])))); on = { path, len, s: 0, then }; cam.inside = true; cam.vx = cam.vz = 0; }
const free = () => { on = { path: null }; cam.y = LOW; };
function enter(h) { const f = face(h), [x, z] = shaft(h.i, h.j, h.k); carry([[cam.x, cam.y, cam.z], [f.x + f.n[0] * .7, 1.3, f.z + f.n[1] * .7], [f.x + f.n[0] * .3, SQUEEZE, f.z + f.n[1] * .3], [x, SQUEEZE, z], [x, LOW, z]], free); }
function exit(h) {
  const o = thing(h), f = face(h), [x, z] = shaft(h.i, h.j, h.k); if (o && !o.open) { if (o.jam) playOwn('bell', .4, [f.x, .7, f.z]); o.jam = false; o.open = 1; objects.keep(o); }   // from inside there is room to kick it open
  carry([[cam.x, cam.y, cam.z], [x, LOW, z], [x, SQUEEZE, z], [f.x + f.n[0] * .3, SQUEEZE, f.z + f.n[1] * .3], [f.x + f.n[0] * .75, EYE, f.z + f.n[1] * .75]], () => { leave(); cam.y = EYE; rest = true; });
}
function change(i, j, k, up) { // the shaft goes on through the deck
  const [x, z] = shaft(i, j, k), { yaw, pitch } = cam; carry(up ? [[cam.x, cam.y, cam.z], [x, LOW, z], [x, 3.9, z]] : [[cam.x, cam.y, cam.z], [x, LOW, z], [x, SQUEEZE, z]], () => { on = { path: null, wait: true }; travel.go(deck.d + (up ? 1 : -1), () => { Object.assign(cam, { x, z, y: up ? SQUEEZE : 3.6, yaw, pitch, vx: 0, vz: 0 }); carry([[x, cam.y, z], [x, LOW, z]], free); }); });
}
const here = () => { const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), bits = crawlAt(i, j); for (let k = 0; k < 4; k++) if (has(bits, SHAFT, k)) { const [x, z] = shaft(i, j, k); if (Math.hypot(cam.x - x, cam.z - z) < .85) return { i, j, k, bits }; } return null; };
const near = () => { let best = null, bd = 1.7; const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6); for (const { h } of hatchesAt(i, j)) { const f = face(h), dx = f.x - cam.x, dz = f.z - cam.z, d = Math.hypot(dx, dz); if (d < bd && dx * f.n[0] + dz * f.n[1] < 0) { bd = d; best = { h, f, d }; } } return best; };

// ---- what the label and its buttons say (travel.js)
export function crawlWays() {
  if (on) { if (on.path || on.wait) return []; const s = here(); if (!s) return []; const out = hatchesAt(s.i, s.j).filter(q => q.k === s.k).map(({ h }) => [`Out to ${place(h)}`, () => exit(h)]); if (has(s.bits, UP, s.k)) out.push([`Up to deck ${deckName(deck.d + 1)}`, () => change(s.i, s.j, s.k, true)]); if (has(s.bits, DOWN, s.k)) out.push([`Down to deck ${deckName(deck.d - 1)}`, () => change(s.i, s.j, s.k, false)]); return out; }
  const n = near(), o = n && thing(n.h); return o && o.t > .75 ? [['Crawl in', () => { if (!on) enter(n.h); }]] : [];
}
export function crawlTip() {
  if (on) return on.path ? 'Climbing in the wall' : here() ? 'Crawlway, at a shaft' : `Crawlway, deck ${deckName(deck.d)}`; const n = near(), o = n && thing(n.h); if (!o) return ''; const what = `Hatch ${n.h.name}`; return o.jam ? `${what}: jammed. Hit it with the crowbar` : o.t > .75 ? `${what}: open` : `${what}: shut`;
}
export function freed(e) { const o = e.at?.o; if (o?.k === 'hatch' && o.jam && e.damage === 'blunt') { o.jam = false; o.open = 1; objects.keep(o); } }   // a blow with the crowbar opens a jammed one

// ---- movement. Returns true while it moves the player
const clear = (x, z) => ![[BODY, BODY], [BODY, -BODY], [-BODY, BODY], [-BODY, -BODY]].some(([a, b]) => solidStill(x + a, 3.1, z + b) || solidStill(x + a, 3.6, z + b));
export function moveCrawl(dt, v) {
  if (seen !== objects.version) { seen = objects.version; deck.ajar.clear(); for (const o of live) if (o.k === 'hatch' && o.t > 0) deck.ajar.add(o.hatch); }   // which hatches can be seen through
  if (st.tour) { if (on) { leave(); cam.y = EYE; } return false; } if (on?.wait || travel.busy) return !!on;
  const sp = Math.hypot(...v); if (!on) { // walk into an open hatch
    if (sp < .3) rest = false; const n = !rest && sp > .5 ? near() : null, o = n && n.d < .62 && thing(n.h); push = o && o.t > .75 && -(v[0] * n.f.n[0] + v[1] * n.f.n[1]) / sp > .7 ? push + dt : 0; if (push < .2) return false; push = 0; enter(n.h); return true;
  }
  if (on.path) { const { path, len } = on; on.s += SPEED * dt; if (on.s >= len.at(-1)) { const e = path.at(-1), f = on.then; Object.assign(cam, { x: e[0], y: e[1], z: e[2] }); on.path = null; f(); return true; }
    let k = 1; while (on.s > len[k]) k++; const t = (on.s - len[k - 1]) / (len[k] - len[k - 1]), p = path[k].map((q, e) => path[k - 1][e] + (q - path[k - 1][e]) * t), g = Math.min(1, dt * 12); cam.x += (p[0] - cam.x) * g; cam.y += (p[1] - cam.y) * g; cam.z += (p[2] - cam.z) * g; cam.bob = Math.sin(on.s * 6) * .015; return true; }
  const g = 1 - Math.exp(-dt * 9), slow = PACE / Math.max(PACE, sp); cam.vx += (v[0] * slow - cam.vx) * g; cam.vz += (v[1] * slow - cam.vz) * g; cam.y = LOW;
  if (clear(cam.x + cam.vx * dt, cam.z)) cam.x += cam.vx * dt; else cam.vx = 0; if (clear(cam.x, cam.z + cam.vz * dt)) cam.z += cam.vz * dt; else cam.vz = 0;
  const go = Math.hypot(cam.vx, cam.vz); cam.walk = (cam.walk || 0) + go * dt; cam.bob = Math.sin(cam.walk * 5) * .022 * Math.min(1, go); cam.sway = Math.sin(cam.walk * 2.5) * .03 * Math.min(1, go); return true;
}

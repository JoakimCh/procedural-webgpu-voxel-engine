// Moving about behind the walls: in through a hatch, up or down a shaft, along the crawlway on hands and knees, out through another hatch.
// The large air ducts are part of it: lying down through them, past dampers, out by a grille in their floor, or through the fan of an air plant.
// The plan is in crawl.js; world.js builds it from crawlBoxes() below, so what you crawl through is exactly what was planned.
import { cam, st } from './state.js';
import { EYE } from './config.js';
import { deck, deckName, crawlAt, hatchesAt, roomAt, ductAt } from './deck.js';
import { has, RUN, LINK, SHAFT, UP, DOWN, crawlBoxes, ductBoxes, DUCT, DUCT_FLOOR } from './crawl.js';
import { fall } from './body.js';
import { eachSolid } from './props.js';
import { hand } from './tools.js';
import { BOX, part } from './bodies.js';
import { live, objects, solidStill } from './objects.js';
import { travel } from './travel.js';
import { playOwn } from './sound.js';

const LOW = 3.45, FLAT = 3.53, MD = (DUCT[0] + DUCT[1]) / 2, SQUEEZE = .85, SPEED = 1.6, PACE = 1.35, BODY = .24;   // LOW: eye height in the crawlway, FLAT: lying in a duct, MD: the middle of a duct, SQUEEZE: in a hatch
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
export function crawlTo(x, y, z) { Object.assign(cam, { x, y, z, vx: 0, vz: 0 }); cam.inside = true; on = { path: null }; }   // straight there, for the checks
const free = () => { on = { path: null }; cam.y = LOW; };
function enter(h) { const f = face(h), [x, z] = shaft(h.i, h.j, h.k); carry([[cam.x, cam.y, cam.z], [f.x + f.n[0] * .7, 1.3, f.z + f.n[1] * .7], [f.x + f.n[0] * .3, SQUEEZE, f.z + f.n[1] * .3], [x, SQUEEZE, z], [x, LOW, z]], free); }
function exit(h) {
  const o = thing(h), f = face(h), [x, z] = shaft(h.i, h.j, h.k); if (o && !o.open) { if (o.jam) playOwn('bell', .4, [f.x, .7, f.z]); o.jam = false; o.open = 1; objects.keep(o); }   // from inside there is room to kick it open
  carry([[cam.x, cam.y, cam.z], [x, LOW, z], [x, SQUEEZE, z], [f.x + f.n[0] * .3, SQUEEZE, f.z + f.n[1] * .3], [f.x + f.n[0] * .75, EYE, f.z + f.n[1] * .75]], () => { leave(); cam.y = EYE; rest = true; });
}
function change(i, j, k, up) { // the shaft goes on through the deck
  const [x, z] = shaft(i, j, k), way = up ? 4 : -4; carry([[cam.x, cam.y, cam.z], [x, LOW, z], [x, LOW + way, z]], free);
}
const here = () => { const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), bits = crawlAt(i, j); for (let k = 0; k < 4; k++) if (has(bits, SHAFT, k)) { const [x, z] = shaft(i, j, k); if (Math.hypot(cam.x - x, cam.z - z) < .85) return { i, j, k, bits }; } return null; };
const near = () => { let best = null, bd = 1.7; const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6); for (const { h } of hatchesAt(i, j)) { const f = face(h), dx = f.x - cam.x, dz = f.z - cam.z, d = Math.hypot(dx, dz); if (d < bd && dx * f.n[0] + dz * f.n[1] < 0) { bd = d; best = { h, f, d }; } } return best; };

// ---- the air ducts
const within = (boxes, x, z) => boxes.some(([a, b]) => a[1] > .5 && x > a[0] && x < b[0] && z > a[2] && z < b[2]);
const inDuct = (x = cam.x, z = cam.z) => { const i = Math.floor(x / 6), j = Math.floor(z / 6); return within(ductBoxes(ductAt(i, j)), x - i * 6, z - j * 6); }, inTunnel = (x, z) => { const i = Math.floor(x / 6), j = Math.floor(z / 6); return within(crawlBoxes(crawlAt(i, j), []), x - i * 6, z - j * 6); };
const GATES = new Set(['damper', 'fan']), gate = (x, z) => { for (const o of live) if (GATES.has(o.k) && Math.abs(o.x - x) < 1 && Math.abs(o.z - z) < 1) { let hit = false; eachSolid(o, (a, b, c, d, e, f) => { hit ||= x + BODY > a && x - BODY < d && z + BODY > c && z - BODY < f; }); if (hit) return o; } return null; };
const powered = o => !o.broken && deck.S.rooms[o.room].live, turning = o => powered(o) && !o.open, set = (o, open) => { o.jam = false; o.open = open; objects.keep(o); };
const reach = (k, d) => { let best = null, bd = d; for (const o of live) if (o.k === k) { const e = Math.hypot(o.x - cam.x, o.z - cam.z); if (e < bd) { bd = e; best = o; } } return best; };
const out = o => [Math.round(Math.sin(o.yaw)), Math.round(Math.cos(o.yaw))];     // from a fan into its room
function fanWays(o) { const go = () => set(o, o.open ? 0 : 1); return [[powered(o) ? o.open ? 'Swing the fan back' : 'Stop the fan and swing it aside' : o.open ? 'Crank the fan back' : 'Crank the fan aside', go]]; }
const fanNear = n => reach('fan', Math.min(1.6, n?.d ?? 9));                     // seen from the room, unless a hatch is nearer
function up(o) { const n = out(o); carry([[cam.x, cam.y, cam.z], [o.x + n[0] * .45, 1.6, o.z + n[1] * .45], [o.x + n[0] * .4, FLAT, o.z + n[1] * .4], [o.x - n[0] * .7, FLAT, o.z - n[1] * .7]], free); }
function drop(g) { // out through the floor of the duct: the grille goes first
  if (g && g.y > 3) { g.jam = false; g.awake = 1; g.vy = -.5; objects.keep(g); playOwn('bell', .35, [g.x, g.y, g.z]); }
  const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), x = i * 6 + MD, z = j * 6 + MD; carry([[cam.x, cam.y, cam.z], [x, FLAT, z], [x, 2.9, z]], () => { leave(); rest = true; fall(); });
}
const grille = () => { const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6); return ductAt(i, j) >> 8 & 1 && Math.hypot(cam.x - i * 6 - MD, cam.z - j * 6 - MD) < .7 ? live.find(o => o.k === 'grille' && o.y > 3 && Math.floor(o.x / 6) === i && Math.floor(o.z / 6) === j) || true : null; };   // the grille here, or true for the hole it left
function ductWays() {
  const g = grille(), out = []; if (g === true) out.push(['Drop out of the duct', () => drop(null)]); else if (g && (!g.jam || hand.tool === 'crowbar')) out.push([g.jam ? 'Pry the grille loose and drop out' : 'Kick the grille out and drop', () => drop(g)]);
  const f = reach('fan', 1.5); if (f) out.push(...fanWays(f)); const d = reach('damper', 1.3); if (d) out.push([d.jam ? 'Force the damper open' : d.open ? 'Shut the damper' : 'Open the damper', () => { if (!d.open || d.jam || !gateFree(d)) set(d, d.open && !d.jam ? 0 : 1); }]); return out;
}
const gateFree = o => Math.hypot(o.x - cam.x, o.z - cam.z) < .4;                 // somebody lies in it
const ductTip = () => { const g = grille(), f = reach('fan', 1.5), d = reach('damper', 1.3); return f ? fanTip(f) : g && g !== true ? `Grille ${g.grille}${g.jam ? ': screwed shut. A crowbar would do it' : ''}` : d ? `Fire damper ${d.damper}: ${d.jam ? 'stuck half open' : d.open ? 'open' : 'shut'}` : `Air duct, deck ${deckName(deck.d)}`; };
const fanTip = o => `Fan ${o.fan}: ${o.open ? 'swung aside' : turning(o) ? 'running' : o.broken ? 'motor broken' : 'no power'}`;
export function showFans() { // the blades: they turn about the duct, and swing aside with the ring
  for (const o of live) { if (o.k !== 'fan') continue; const e = o.t * o.t * (3 - 2 * o.t), a = o.yaw - 1.7 * e, c = Math.cos(a), s = Math.sin(a), hc = Math.cos(o.yaw), hs = Math.sin(o.yaw), hx = o.x - .36 * hc + .03 * hs, hz = o.z + .36 * hs + .03 * hc; o.angle = (o.angle || 0) + (o.rate = (o.rate || 0) + ((turning(o) ? 11 : 0) - (o.rate || 0)) * .03) / 60;
    const mx = hx + .36 * c, mz = hz - .36 * s, y = o.y + .29; for (let k = 0; k < 5; k++) { const b = o.angle + k * 1.2566, ca = Math.cos(b), sa = Math.sin(b), h = b / 2, qz = [0, 0, Math.sin(h), Math.cos(h)], qy = [0, Math.sin(a / 2), 0, Math.cos(a / 2)], tilt = [Math.sin(.28), 0, 0, Math.cos(.28)], q = mul(mul(qy, qz), tilt); part(BOX, [mx + c * ca * .13, y + sa * .13, mz - s * ca * .13], q, .09, .042, .004, [.5, .5, .48]); } }
}
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

// ---- what the label and its buttons say (travel.js)
export function crawlWays() {
  if (on) { if (on.path) return []; if (inDuct()) return ductWays(); const s = here(); if (!s) return []; const out = hatchesAt(s.i, s.j).filter(q => q.k === s.k).map(({ h }) => [`Out to ${place(h)}`, () => exit(h)]); if (has(s.bits, UP, s.k)) out.push([`Up to deck ${deckName(deck.d + 1)}`, () => change(s.i, s.j, s.k, true)]); if (has(s.bits, DOWN, s.k)) out.push([`Down to deck ${deckName(deck.d - 1)}`, () => change(s.i, s.j, s.k, false)]); return out; }
  const n = near(), f = fanNear(n), o = !f && n && thing(n.h); if (o) return o.t > .75 ? [['Crawl in', () => { if (!on) enter(n.h); }]] : [];
  return !f ? [] : f.t > .75 ? [['Climb into the duct', () => { if (!on) up(f); }], ...fanWays(f)] : fanWays(f);
}
export function crawlTip() {
  if (on) return on.path ? 'Climbing in the wall' : inDuct() ? ductTip() : here() ? 'Crawlway, at a shaft' : `Crawlway, deck ${deckName(deck.d)}`; const n = near(), f = fanNear(n), o = !f && n && thing(n.h); if (!o) return f ? fanTip(f) : ''; const what = `Hatch ${n.h.name}`; return o.jam ? `${what}: jammed. Hit it with the crowbar` : o.t > .75 ? `${what}: open` : `${what}: shut`;
}
export function freed(e) { const o = e.at?.o; if (o?.k === 'hatch' && o.jam && e.damage === 'blunt') { o.jam = false; o.open = 1; objects.keep(o); } }   // a blow with the crowbar opens a jammed one

// ---- movement. Returns true while it moves the player
const clear = (x, z) => ![[BODY, BODY], [BODY, -BODY], [-BODY, BODY], [-BODY, -BODY]].some(([a, b]) => solidStill(x + a, 3.35, z + b) || solidStill(x + a, 3.6, z + b)) && (!gate(x, z) || gate(x, z) === gate(cam.x, cam.z)) && !live.some(o => o.errand && o.y > 2.5 && Math.hypot(o.x - x, o.z - z) < .46 && Math.hypot(o.x - x, o.z - z) < Math.hypot(o.x - cam.x, o.z - cam.z));   // nor through a robot
export function moveCrawl(dt, v) {
  if (seen !== objects.version) { seen = objects.version; deck.ajar.clear(); for (const o of live) if (o.k === 'hatch' && o.t > 0) deck.ajar.add(o.hatch); }   // which hatches can be seen through
  if (st.tour) { if (on) { leave(); cam.y = EYE; } return false; } if (travel.busy) return !!on;
  const sp = Math.hypot(...v); if (!on) { // walk into an open hatch
    if (sp < .3) rest = false; const n = !rest && sp > .5 ? near() : null, o = n && n.d < .62 && thing(n.h); push = o && o.t > .75 && -(v[0] * n.f.n[0] + v[1] * n.f.n[1]) / sp > .7 ? push + dt : 0; if (push < .2) return false; push = 0; enter(n.h); return true;
  }
  if (on.path) { const { path, len } = on; on.s += SPEED * dt; if (on.s >= len.at(-1)) { const e = path.at(-1), f = on.then; Object.assign(cam, { x: e[0], y: e[1], z: e[2] }); on.path = null; f(); return true; }
    let k = 1; while (on.s > len[k]) k++; const t = (on.s - len[k - 1]) / (len[k] - len[k - 1]), p = path[k].map((q, e) => path[k - 1][e] + (q - path[k - 1][e]) * t), g = Math.min(1, dt * 12); cam.x += (p[0] - cam.x) * g; cam.y += (p[1] - cam.y) * g; const up = cam.y > 4 ? 1 : cam.y < 0 ? -1 : 0; if (up) { if (travel.cross(up)) for (const q of path) q[1] -= up * 4; else { cam.y = up > 0 ? 4 : 0; on.s -= SPEED * dt; } } cam.z += (p[2] - cam.z) * g; cam.bob = Math.sin(on.s * 6) * .015; return true; }
  const g = 1 - Math.exp(-dt * 9), slow = PACE / Math.max(PACE, sp); cam.vx += (v[0] * slow - cam.vx) * g; cam.vz += (v[1] * slow - cam.vz) * g; const flat = inDuct(), level = flat ? FLAT : LOW; if (!flat && !inTunnel(cam.x, cam.z)) { leave(); rest = true; fall(); return true; } cam.y += (level - cam.y) * Math.min(1, dt * 8);   // out of the end of a duct: nothing to lie on
  if (clear(cam.x + cam.vx * dt, cam.z)) cam.x += cam.vx * dt; else cam.vx = 0; if (clear(cam.x, cam.z + cam.vz * dt)) cam.z += cam.vz * dt; else cam.vz = 0;
  const go = Math.hypot(cam.vx, cam.vz); cam.walk = (cam.walk || 0) + go * dt; cam.bob = Math.sin(cam.walk * 5) * .022 * Math.min(1, go); cam.sway = Math.sin(cam.walk * 2.5) * .03 * Math.min(1, go); return true;
}

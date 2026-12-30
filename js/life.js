// What still moves on the ship by itself: animals, and the welding robot that climbs. SPECIES says what each one is and where it
// lives. There are three ways to get about (walk on the floor, crawl on any surface, fly) and two ways to use legs (a swinging
// cycle for small ones, feet that find their own footing for big ones). A new kind of animal is a row in the table and a look.
import * as W from './world.js';
import { clamp } from './maths.js';
import { cam, st, orbs, slots, here, loaded, slotOf } from './state.js';
import { deck, roomAt, roomId, dampAt, edge } from './deck.js';
import { live, solidStill } from './objects.js';
import { KINDS, sizeOf } from './props.js';
import { raycast, extra } from './raycast.js';
import { vis, onFlat } from './rooms.js';
import { piece, flush, KIND } from './debris.js';
import { onImpact } from './impact.js';
import { SURF } from './surfaces.js';
import { showFans } from './crawlway.js';
import { showArms } from './railarm.js';
import { BALL, BOX, WING, SHADE, part, limb, quat, clearBodies, sendBodies } from './bodies.js';

const { RS } = W, MANY = 46, FAR = 15, FLOOR = .25;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
let feeling = false; const ray = (o, d, far) => { feeling = true; const h = raycast(o, d, far); feeling = false; return h; };   // their own probing, which must not find the welder's body
const flat = (f, n) => { const v = add(f, n, -dot(f, n)); return dot(v, v) > 1e-6 ? unit(v) : unit(cross(n, Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0])); }, // a heading along the surface; any will do when f points straight out of it
  mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], rnd = (a = 1, b = 0) => b + (a - b) * Math.random(), wrap = a => a - Math.round(a / 6.2832) * 6.2832;

// ============================================================ who lives where
// home(r, damp): how likely one cell of room r has some, and how many at most. size: smallest and largest.
const FOOD = new Set(['kitchen', 'pantry', 'mess', 'waste', 'cabins', 'cabin']), DARK = new Set(['vent', 'service', 'cargo', 'store', 'loading', 'heating', 'parts', 'machinery', 'lift', 'pump']);
export const SPECIES = {
  roach:  { how: 'crawl', size: [.012, .022], speed: .5, legs: 6, shy: 1.5, home: (r, w) => FOOD.has(r.type) ? [.65, 5] : w > .4 ? [.3, 3] : [.05, 1] },
  spider: { how: 'crawl', size: [.006, .016], speed: .12, legs: 8, shy: .7, high: true, home: r => [DARK.has(r.type) ? .45 : .2, 2] },
  bigSpider: { how: 'crawl', size: [.05, .085], speed: .4, legs: 8, shy: 1.2, feet: true, home: r => [DARK.has(r.type) ? .12 : .015, 1] },
  snail:  { how: 'crawl', size: [.012, .02], speed: .006, legs: 0, shy: 0, home: (r, w) => w > .55 || r.growth > .5 || r.rot > .3 ? [.45, 3] : [0, 0] },
  moth:   { how: 'fly', size: [.012, .02], home: r => r.lamps === 'on' ? [.25 + .4 * r.growth, 4] : [0, 0] },
  rat:    { how: 'walk', size: [.85, 1.2], speed: 1.7, wide: .06, shy: 2.6, home: r => [FOOD.has(r.type) || DARK.has(r.type) ? .3 : r.type === 'corridor' ? .1 : .06, 2] },
  cat:    { how: 'walk', size: [.9, 1.1], speed: 2.6, wide: .11, shy: 0, most: 2, home: r => [r.zone === 'living' || r.type === 'garden' ? .1 : .02, 1] },
  welder: { how: 'crawl', size: [1, 1], speed: .3, legs: 6, shy: 0, feet: true, robot: true, most: 1, home: r => [r.type === 'corridor' || r.zone === 'engineering' ? .3 : .04, 1] },
};
export const life = [], filled = new Set(); let first = true;
export function resetLife() { life.length = 0; filled.clear(); first = true; }

function settle(i, j) { // a cell came into view of the simulation: who is here? The same animals every time.
  const r = roomAt(i, j); if (!r) return; const wet = dampAt(i * RS + 3, j * RS + 3); let row = 0;
  for (const [kind, K] of Object.entries(SPECIES)) {
    row += 7; const [p, max] = K.home(r, wet); if (W.H(i, j, 400 + row, deck.d + deck.S.seed * 11) >= p || K.robot && !st.robots || !K.robot && !st.animals) continue; if (K.most && life.filter(c => c.kind === kind).length >= K.most) continue;
    for (let k = Math.ceil(W.H(i, j, 401 + row, deck.d) * max); k > 0 && life.length < MANY; k--) birth(kind, i, j, k);
  }
}
export function birth(kind, i, j, k = 0, at = null) {
  const K = SPECIES[kind], c = { kind, K, k: Math.random() * 100, s: K.size[0] + (K.size[1] - K.size[0]) * W.H(i, j, k, 410), n: [0, 1, 0], f: [Math.sin(k * 2.4), 0, Math.cos(k * 2.4)], p: null, v: 0, wait: rnd(3), t: 0, gone: 0, look: 0 };
  if (K.how === 'crawl') for (let e = 0; e < 8 && !c.p; e++) { const g = kind === 'snail' && !at && slotOf(i, j).fungi, u = rnd(6.28), up = K.robot || K.high ? rnd(.7, -.1) : rnd(.1, -.7), o = at || [i * RS + rnd(4, 2), 1.9, j * RS + rnd(4, 2)], h = ray(o, g?.length && e < 4 ? unit(add(sub(g[Math.floor(rnd(g.length))], o), [rnd(.4, -.4), rnd(.3, -.3), rnd(.4, -.4)])) : unit([Math.cos(u), up, Math.sin(u)]), 9); if (h && !h.at && !h.at?.pane && inShip(h.p)) { c.p = h.p; c.n = h.n; } }
  else if (K.how === 'walk') for (let e = 0; e < 8 && !c.p; e++) { const x = at ? at[0] : i * RS + rnd(5, 1), z = at ? at[2] : j * RS + rnd(5, 1); if (free(x, z, K.wide * 1.4)) c.p = [x, FLOOR, z]; }
  else { const l = slotOf(i, j).lamp; if (l) c.p = [l.x + rnd(.5, -.5), l.y - .4, l.z + rnd(.5, -.5)]; }
  if (!c.p) return null; c.f = flat(c.f, c.n); c.yaw = rnd(6.28); c.body = [...c.p]; c.up = [...c.n]; c.dir = [...c.f]; c.goal = null; if (kind === 'moth') c.vel = [0, 0, 0]; if (K.feet) stance(c); life.push(c); return c;
}
const inShip = p => p[1] > .1 && p[1] < 4.2 && loaded(Math.floor(p[0] / RS), Math.floor(p[2] / RS));

// ============================================================ what they notice
const away = c => Math.hypot(c.p[0] - cam.x, c.p[1] - cam.y + 1, c.p[2] - cam.z), eye = () => [cam.x, cam.y, cam.z];
function inBeam(c) { if (!st.flash) return false; const d = sub(c.p, eye()), l = Math.hypot(...d); if (l > 7) return false; const k = Math.cos(cam.pitch); return (d[0] * Math.sin(cam.yaw) * k + d[1] * Math.sin(cam.pitch) - d[2] * Math.cos(cam.yaw) * k) / l > .93; }
let noise = null; onImpact(e => { noise = { p: e.p, t: st.t }; });            // a shot or a blow scares everything near it
const heard = c => noise && st.t - noise.t < .6 && Math.hypot(...sub(c.p, noise.p)) < 6;

// ============================================================ crawling: on any surface, round corners, over pipes
// Three rays at most: is something ahead, what is underfoot after the step, and if nothing is, what is round the edge.
function creep(c, d, h) {
  if (!c.K.robot) return step(c, d, h); const { p, n, f } = c; if (!step(c, d, h)) return false;
  const tight = !!ray(add(c.p, c.n, .02), c.n, .3); if (tight && !c.tight) { c.p = p; c.n = n; c.f = f; return false; } c.tight = tight; return true;   // no room for its body, such as behind a locker
}
function step(c, d, h) {
  const { p, n, f } = c, o = add(p, n, h), a = ray(o, f, d + h * 1.2); if (a?.at?.pane) return false;
  if (a && dot(a.n, n) < .75) { const k = -dot(f, a.n); c.p = a.p; c.f = flat(add(add(f, a.n, k), n, k), a.n); c.n = a.n; return inShip(c.p); }
  const q = add(o, f, d), b = ray(q, [-n[0], -n[1], -n[2]], h * 2.4); if (b && c.K.robot && b.t > h + .16 && dot(b.n, n) > .5) return false;   // it does not climb into holes
  if (b) { if (b.at?.pane) return false; c.p = b.p; c.n = b.n; c.f = flat(f, b.n); return inShip(c.p); }
  const e = ray(add(add(p, f, d + h), n, -h * .7), [-f[0], -f[1], -f[2]], d + h * 2.5); if (!e || e.at?.pane || !inShip(e.p)) return false; c.p = e.p; c.n = e.n; c.f = flat([-n[0], -n[1], -n[2]], e.n); return true;
}
const turn = (c, a) => { const s = cross(c.n, c.f), k = Math.cos(a), m = Math.sin(a); c.f = flat([c.f[0] * k + s[0] * m, c.f[1] * k + s[1] * m, c.f[2] * k + s[2] * m], c.n); };
// Blocked: take the smallest turn that is free, and keep to the same side of the obstacle until past it.
function around(c, d, h) {
  const f = c.f; if (!(c.balk > st.t - 2)) c.hand = Math.random() < .5 ? 1 : -1;
  for (const s of [c.hand, -c.hand]) for (const a of [.45, .9, 1.35, 1.8]) { c.f = f; turn(c, a * s); if (creep(c, d, h)) { c.hand = s; c.bend = 0; return true; } } c.f = f; return false;
}
function crawl(c, dt) {
  const { K } = c, near = away(c), scared = K.shy && (near < K.shy || heard(c) || c.kind === 'roach' && inBeam(c)); let v = 0;
  if (scared && !c.fear) { const a = flat(sub(c.p, [cam.x, c.p[1], cam.z]), c.n); if (dot(a, a) > .5) c.f = a; turn(c, rnd(.7, -.7)); c.fear = rnd(2.5, 1); c.wait = 0; } if (c.fear) c.fear = Math.max(0, c.fear - dt);
  if (c.weld) { weld(c, dt); }
  else if (c.wait > 0) c.wait -= dt;
  else { v = K.speed * (c.fear ? 1 : K.robot ? 1 : .45); c.go = (c.go ?? rnd(2)) - dt; if (c.go < 0) { c.go = rnd(3.5, .5); if (!c.fear) c.wait = c.kind === 'snail' ? rnd(3) : c.kind === 'roach' ? rnd(4, .3) : K.robot ? 0 : rnd(16, 3); c.bend = rnd(1, -1); if (K.robot && !c.job && Math.random() < .12) c.weld = rnd(6, 3); } if (K.robot && !c.weld) seek(c, dt); turn(c, (c.bend || 0) * dt * (c.fear ? 1.5 : .6)); }
  // Little steps for little legs: rays are only sent once the way since the last one is worth it.
  c.owe = (c.owe || 0) + v * dt; const h = K.robot ? .42 : c.s * (K.feet ? 2.2 : 1.6), step = Math.max(.004, h * .3); if (c.owe > step) { c.owe -= step; if (!creep(c, step, h)) { if (!K.robot || !around(c, step, h)) turn(c, rnd(2.2, 1) * (c.k % 2 < 1 ? 1 : -1)); c.balk = st.t + 1; } }
  c.v = v; const s = Math.min(1, dt * (K.robot ? 3.2 : 14)); c.t += v * dt; const at = add(c.p, c.f, K.feet ? 0 : c.owe); if (c.n[1] > .9 && at[1] < FLOOR + .1) at[1] += onFlat(at[0], at[2]); c.body = mix(c.body, at, s); c.up = unit(mix(c.up, c.n, s)); c.dir = flat(mix(c.dir, c.f, s), c.up); if (K.feet) walkLegs(c, dt);
}
// Open wall panels are what it is here for. The room generator says where they are; it heads for the nearest one it has not seen to lately.
function seek(c, dt) {
  if (!c.job && (c.think = (c.think || 0) - dt) < 0) { c.think = 1; let bd = 14; for (const s of slots) if (s.ready && s.spots) for (const q of s.spots) { const d = Math.hypot(...sub(q.p, c.p)); if (d < bd && !(q.done > st.t)) { bd = d; c.job = q; c.end = 0; } } c.patience = 60; }
  const q = c.job; if (!q) return; if ((c.patience -= dt) < 0) { q.done = st.t + 60; c.job = null; return; }
  const side = [q.n[2], 0, -q.n[0]], u = sub(c.p, q.p), along = dot(u, side), over = dot(c.n, q.n) > .8 && dot(u, q.n) > .2 && Math.abs(along) < q.w + .1;
  if (over && !c.end) c.end = Math.sign(dot(c.f, side)) || 1;                    // something stands in front of the opening, and it is on top of that: go on to the end
  const near = add(add(q.p, side, c.end ? c.end * q.w : clamp(along, -q.w, q.w)), [0, 1, 0], clamp(u[1], -q.h, q.h)), v = sub(near, c.p), far = Math.hypot(...v);   // near: the closest point of the opening
  if (far < .34 && dot(c.n, q.n) > .8) { const t = add(v, c.n, -dot(v, c.n)); if (Math.hypot(...t) > .03) c.f = unit(t); if (dot(c.dir, c.f) > .9) { c.weld = rnd(16, 9); c.at = add(add(near, c.f, .2), q.n, -.14); q.done = st.t + 90; c.job = null; } else c.owe = 0; return; }
  // Where the goal is behind the surface it stands on (the side of a locker, the side of a deep doorway) the way is outwards, over the edge.
  const deep = dot(v, c.n), w = deep < -.05 && Math.abs(dot(c.n, q.n)) < .5 ? q.n : add(v, c.n, -deep), l = Math.hypot(...w); if (l > .4 && !(c.balk > st.t)) { const g = dot(cross(c.n, c.f), unit(w)), a = dot(c.f, unit(w)); turn(c, clamp(a < 0 ? Math.sign(g || 1) : g, -1, 1) * dt * 2.2); }
}
function weld(c, dt) { // it bends its arm to the seam: inside an open panel, or under its nose
  c.weld -= dt; c.heat = c.weld > .4 && Math.sin(c.weld * 2.1) > -.6; if (c.weld <= 0) { c.weld = 0; c.at = null; c.heat = false; c.wait = .4; return; } if (!c.heat) return;
  const q = c.tip; if (!q || Math.random() > dt * 45 || away(c) > 12) return; const n = c.n; piece(KIND.spark, add(q, n, .01), [n[0] * rnd(2.4, .6) + rnd(1.6, -1.6), n[1] * rnd(2.4, .6) + rnd(1.4, -.8), n[2] * rnd(2.4, .6) + rnd(1.6, -1.6)], [1, .74, .42], rnd(.0026, .0013), rnd(.75, .2)); if (Math.random() < .3) piece(KIND.flash, add(q, n, .03), [0, 0, 0], [.55, .75, 1], rnd(.34, .12), .07); flush();
}

// ============================================================ feet that find their own footing
// Each leg has a place it wants to stand. Half the feet hold while the others step, so it can cross a pipe or a corner.
const REST = { welder: [.44, .2], bigSpider: [3.6, .9] };              // how far out the feet stand and how high the body rides, in body sizes
function legPlace(c, k) { const N = c.K.legs / 2, side = k < N ? 1 : -1, m = k % N, a = (N === 3 ? [.75, 1.57, 2.4] : [.5, 1.2, 1.9, 2.6])[m], r = REST[c.kind][0] * c.s * (N === 4 && (m === 1 || m === 2) ? .85 : 1), X = cross(c.up, c.dir); return add(add(c.body, X, Math.sin(a) * r * side), c.dir, Math.cos(a) * r + c.v * .16); }
function footing(c, q) { // reach out: a wall in the way will do, otherwise the ground below that point, otherwise round the edge
  const rise = REST[c.kind][1] * c.s, o = add(c.body, c.up, rise * .55), d = sub(add(q, c.up, rise * .55), o), l = Math.hypot(...d), dir = unit(d), a = ray(o, dir, l); if (a) return a.p;
  const b = ray(add(q, c.up, rise * 1.8), [-c.up[0], -c.up[1], -c.up[2]], rise * 3.6); if (b) return b.p; const e = ray(add(q, c.up, -rise * .6), [-dir[0], -dir[1], -dir[2]], l); return e ? e.p : null;
}
function stance(c) { c.feet = Array.from({ length: c.K.legs }, (_, k) => { const q = legPlace(c, k), p = footing(c, q) || q; return { p, a: p, b: p, t: 1 }; }); }
function walkLegs(c, dt) {
  const N = c.K.legs / 2, set = k => (k % N + (k < N ? 0 : 1)) % 2, reach = REST[c.kind][0] * c.s, busy = [0, 0]; c.feet.forEach((f, k) => { if (f.t < 1) busy[set(k)]++; });
  const off = c.feet.map((f, k) => Math.hypot(...sub(f.p, legPlace(c, k)))), pull = [0, 0]; off.forEach((d, k) => { pull[set(k)] = Math.max(pull[set(k)], d); });
  c.feet.forEach((f, k) => {
    const g = set(k); if (f.t >= 1 && !busy[1 - g] && off[k] > reach * .3 && (pull[g] >= pull[1 - g] || busy[g])) { const q = legPlace(c, k), to = footing(c, q); f.a = f.p; f.b = to || add(q, c.up, -.02); f.t = 0; busy[g]++; }
    if (f.t < 1) { f.t = Math.min(1, f.t + dt * (c.K.robot ? 3.6 : 8)); const e = f.t * f.t * (3 - 2 * f.t); f.p = add(mix(f.a, f.b, e), c.up, Math.sin(f.t * 3.1416) * reach * .24); }
  });
}

// ============================================================ walking on the floor
function free(x, z, r) {
  for (const [a, b] of [[r, r], [r, -r], [-r, r], [-r, -r]]) if (solidStill(x + a, .4, z + b)) return false;
  for (const o of live) { const s = sizeOf(o); if (o.y < .5 && Math.abs(o.x - x) < s.hx + r && Math.abs(o.z - z) < s.hz + r) return false; } return true;
}
function steer(c, want, dt, v) { // the free way closest to where it wants to go
  const r = c.K.wide * c.s, look = .12 + v * .22; let best = null, bs = -9; for (const o of [0, .5, -.5, 1, -1, 1.6, -1.6, 2.4, -2.4, 3.1]) { const a = want + o, sx = Math.sin(a), sz = Math.cos(a); if (!free(c.p[0] + sx * look, c.p[2] + sz * look, r)) continue; const s = Math.cos(o) + .35 * Math.cos(wrap(a - c.yaw)); if (s > bs) { bs = s; best = a; } }
  if (best === null) { c.v = 0; c.goal = null; c.wait = .5; return; } const d = wrap(best - c.yaw); c.yaw += clamp(d, -dt * 9, dt * 9); c.v += (v * Math.max(.15, Math.cos(d)) - c.v) * Math.min(1, dt * 7);
  const x = c.p[0] + Math.sin(c.yaw) * c.v * dt, z = c.p[2] + Math.cos(c.yaw) * c.v * dt; if (free(x, z, r)) { c.p[0] = x; c.p[2] = z; } else if (free(x, c.p[2], r)) c.p[0] = x; else if (free(c.p[0], z, r)) c.p[2] = z; else c.v *= .5; c.t += c.v * dt; c.p[1] += (FLOOR + onFlat(c.p[0], c.p[2]) - c.p[1]) * Math.min(1, dt * 16);
}
const toward = (c, x, z) => Math.atan2(x - c.p[0], z - c.p[2]);
function place(c, far) { const x = c.p[0] + rnd(far, -far), z = c.p[2] + rnd(far, -far); return free(x, z, c.K.wide * 1.5) ? [x, z] : null; }
function rat(c, dt) { // runs along walls, stops to sniff, flees
  const cat = life.find(o => o.kind === 'cat' && Math.hypot(o.p[0] - c.p[0], o.p[2] - c.p[2]) < 3.5), d = away(c), danger = cat ? cat.p : d < c.K.shy || heard(c) ? [cam.x, 0, cam.z] : null;
  if (danger) { c.fear = 1.6; c.from = danger; } if (c.fear > 0) { c.fear -= dt; c.wait = 0; c.goal = null; steer(c, toward(c, c.from[0], c.from[2]) + Math.PI + .5 * Math.sin(c.k + st.t), dt, c.K.speed); return; }
  if (c.wait > 0) { c.wait -= dt; c.v *= 1 - Math.min(1, dt * 9); c.look = Math.sin(st.t * 2.2 + c.k) * .5; if (Math.random() < dt * .4) c.yaw += rnd(.8, -.8); return; }
  if (!c.goal && !(c.goal = place(c, 3))) { c.wait = .2; return; } if (Math.hypot(c.goal[0] - c.p[0], c.goal[1] - c.p[2]) < .15 || (c.give = (c.give || 5) - dt) < 0) { c.goal = null; c.give = 5; c.wait = rnd(5, .5); return; } c.look = 0;
  const w = toward(c, ...c.goal), L = free(c.p[0] + Math.cos(c.yaw) * .3, c.p[2] - Math.sin(c.yaw) * .3, .04), R = free(c.p[0] - Math.cos(c.yaw) * .3, c.p[2] + Math.sin(c.yaw) * .3, .04); steer(c, w + (L && R ? .5 * Math.sin(c.k + st.t * .3) : 0), dt, .7);
}
function cat(c, dt) { // sits, washes, wanders, hunts rats, and comes closer to someone who stands still
  c.sit = clamp((c.sit || 0) + dt * (c.wait > 0 && c.v < .05 ? 1.6 : -3), 0, 1); const d = away(c), me = Math.hypot(cam.vx, cam.vz), prey = life.find(o => o.kind === 'rat' && Math.hypot(o.p[0] - c.p[0], o.p[2] - c.p[2]) < 4.5);
  c.look = d < 5 ? clamp(wrap(toward(c, cam.x, cam.z) - c.yaw), -1.1, 1.1) : .4 * Math.sin(st.t * .5 + c.k); if (heard(c) || me > 3.5 && d < 2) c.fear = 1.5;
  if (c.fear > 0) { c.fear -= dt; c.wait = 0; steer(c, toward(c, cam.x, cam.z) + Math.PI, dt, c.K.speed); return; }
  if (prey && !(c.bored > 0)) { c.wait = 0; c.hunt = (c.hunt || 0) + dt; if (c.hunt > 6) { c.bored = 25; c.hunt = 0; } const near = Math.hypot(prey.p[0] - c.p[0], prey.p[2] - c.p[2]); if (near > .35) steer(c, toward(c, prey.p[0], prey.p[2]), dt, near > 2.5 ? .5 : 2.1); return; } c.bored = Math.max(0, (c.bored || 0) - dt);
  if (c.wait > 0) { c.wait -= dt; c.v *= 1 - Math.min(1, dt * 6); return; }
  if (!c.goal) { c.goal = d < 5 && me < .3 && d > 1.4 && Math.random() < .5 ? [cam.x + rnd(.9, -.9), cam.z + rnd(.9, -.9)] : place(c, 4.5); if (!c.goal) { c.wait = .3; return; } c.give = 9; }
  if (Math.hypot(c.goal[0] - c.p[0], c.goal[1] - c.p[2]) < .25 || (c.give -= dt) < 0) { c.goal = null; c.wait = rnd(14, 3); return; } steer(c, toward(c, ...c.goal), dt, .55);
}

// ============================================================ flying towards light
function moth(c, dt) { // the brightest thing near it: the lamp of the room, an orb, or your flashlight
  const i = Math.floor(c.p[0] / RS), j = Math.floor(c.p[2] / RS), s = slotOf(i, j); let q = null; const l = here(s, i, j) && s.lamp; if (l && st.lamps > .3 && l.r + l.g + l.b > .5) q = [l.x, l.y - .12, l.z];
  for (const o of orbs) if (o.on && Math.hypot(...sub(o.p, c.p)) < 4) q = o.p; if (st.flash && away(c) < 4.5) { const k = Math.cos(cam.pitch); q = [cam.x + Math.sin(cam.yaw) * k * 1.3, cam.y + Math.sin(cam.pitch) * 1.3, cam.z - Math.cos(cam.yaw) * k * 1.3]; }
  const t = st.t * 1.7 + c.k, d = q ? sub(q, c.p) : [0, 0, 0], r = Math.hypot(...d), pull = q ? (r > .5 ? 3.2 : -2.2) : 0, v = c.vel, e = r > 1e-3 ? 1 / r : 0; // circles it, too shy to touch
  v[0] += (d[0] * e * pull - d[2] * e * 2.4 + Math.sin(t * 3.1) * 3 + rnd(5, -5)) * dt; v[1] += (d[1] * e * pull + Math.sin(t * 4.3 + 1) * 3 + rnd(4, -4)) * dt; v[2] += (d[2] * e * pull + d[0] * e * 2.4 + Math.cos(t * 2.7) * 3 + rnd(5, -5)) * dt; const m = Math.hypot(...v), cap = 1.1; if (m > cap) for (let a = 0; a < 3; a++) v[a] *= cap / m;
  for (let a = 0; a < 3; a++) { const p = [...c.p]; p[a] += v[a] * dt; if (solidStill(p[0], p[1], p[2])) v[a] *= -.6; else c.p = p; } c.body = c.p; c.dir = unit([v[0], 0, v[2]]);
}

// ============================================================ how they look. Local axes: X to the right, Y up from the surface, Z ahead
const Qa = [0, 0, 0, 1], Qb = [0, 0, 0, 1], EYE = [.02, .02, .02], shade = (p, q, r, l, k) => part(SHADE, p, q, r, 1, l, [0, 0, 0], k);
const frame = c => { const Y = c.up, Z = c.dir, X = cross(Y, Z); return { X, Y, Z, q: quat(X, Y, Z, Qa), at: (x, y, z) => [c.body[0] + X[0] * x + Y[0] * y + Z[0] * z, c.body[1] + X[1] * x + Y[1] * y + Z[1] * z, c.body[2] + X[2] * x + Y[2] * y + Z[2] * z] }; };
function knee(a, b, up, l1, l2) { const d = sub(b, a), l = Math.min(Math.hypot(...d), (l1 + l2) * .999), e = unit(d), k = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)); return add(add(a, e, k), flat(up, e), h); }
const LOOK = {
  roach(c, far) { const s = c.s, F = frame(c), dark = [.13, .06, .03]; part(BALL, F.at(0, s * .42, -s * .15), F.q, s * .52, s * .26, s, dark); part(BALL, F.at(0, s * .42, s * .72), F.q, s * .42, s * .2, s * .34, [.2, .1, .05]); if (far > 5) return;
    for (let k = 0; k < 6; k++) { const e = k < 3 ? 1 : -1, m = k % 3, a = Math.sin(c.t / s * 1.6 + (m + (k < 3 ? 0 : 1)) * Math.PI) * .3; limb(F.at(e * s * .35, s * .3, s * (.45 - m * .4)), F.at(e * s * 1.15, 0, s * (.8 - m * .85 + a)), s * .05, dark, .5); }
    if (far < 3) for (const e of [-1, 1]) limb(F.at(e * s * .12, s * .45, s), F.at(e * s * (.7 + .2 * Math.sin(st.t * 6 + c.k + e)), s * .8, s * 2.1), s * .025, dark, .4); },
  spider(c, far) { const s = c.s, F = frame(c), col = c.k % 3 < 1 ? [.2, .15, .1] : [.07, .06, .06]; part(BALL, F.at(0, s * .9, -s * .8), F.q, s * .8, s * .65, s, col); part(BALL, F.at(0, s * .8, s * .3), F.q, s * .5, s * .4, s * .55, col); if (far > 4) return;
    for (let k = 0; k < 8; k++) { const e = k < 4 ? 1 : -1, m = k % 4, a = [.55, 1.15, 1.95, 2.65][m] + .16 * Math.sin(c.t / s * .9 + (m + (k < 4 ? 0 : 1)) * Math.PI), x = Math.sin(a) * e, z = Math.cos(a), q = F.at(x * s * 1.7, s * 2, z * s * 1.7 + s * .3); limb(F.at(x * s * .4, s * .8, z * s * .4 + s * .3), q, s * .07, col, .8); limb(q, F.at(x * s * 3.4, 0, z * s * 3.4 + s * .3), s * .055, col, .5); } },
  bigSpider(c) { const s = c.s, F = frame(c), up = REST.bigSpider[1] * s, b = .06 * s * Math.sin(st.t * 1.4 + c.k), col = [.1, .075, .055], band = [.3, .2, .11]; part(BALL, F.at(0, up + s * .15 + b, -s * .95), F.q, s * .78, s * .66, s, col); part(BALL, F.at(0, up + s * .6 + b, -s * .95), F.q, s * .3, s * .28, s * .62, band); part(BALL, F.at(0, up + b, s * .25), F.q, s * .52, s * .4, s * .6, [.15, .11, .08]); for (const e of [-1, 1]) { limb(F.at(e * s * .16, up + b, s * .75), F.at(e * s * .12, up - s * .45, s * .95), s * .11, col, .3); for (const y of [.18, .34]) part(BALL, F.at(e * s * (.13 + y * .3), up + b + s * y, s * (.78 - y * .3)), F.q, s * .06, s * .06, s * .06, EYE); }
    c.feet.forEach((f, k) => { const a = add(F.at(0, up * .95 + b, s * .2), unit(sub(f.p, c.body)), s * .42), q = knee(a, f.p, c.up, s * 2.2, s * 2.7); limb(a, q, s * .12, col, .75); limb(q, mix(q, f.p, .5), s * .09, band, .8); limb(mix(q, f.p, .5), f.p, s * .072, col, .35); }); shade(add(c.p, c.n, .004), F.q, s * 2.1, s * 2.3, .5); },
  snail(c, far) { const s = c.s, F = frame(c), skin = [.42, .33, .24]; part(BALL, F.at(0, s * .22, 0), F.q, s * .36, s * .25, s * 1.25 * (1 + .05 * Math.sin(st.t * 1.3 + c.k)), skin); part(BALL, F.at(0, s * .8, -s * .25), F.q, s * .4, s * .66, s * .7, [.36, .2, .09]); part(BALL, F.at(s * .06, s * .86, -s * .2), F.q, s * .42, s * .36, s * .38, [.52, .34, .17]); if (far < 4) for (const e of [-1, 1]) { const q = F.at(e * s * .3, s * .85, s * 1.45); limb(F.at(e * s * .12, s * .32, s * 1.05), q, s * .05, skin, .7); part(BALL, q, F.q, s * .08, s * .08, s * .08, EYE); } },
  moth(c, far) { const s = c.s, Y = [0, 1, 0], Z = c.dir, X = cross(Y, Z), F = frame({ body: c.p, up: Y, dir: Z }), a = Math.sin(st.t * 46 + c.k * 9) * 1.05, col = [.62, .54, .42]; part(BALL, c.p, F.q, s * .2, s * .2, s * .62, [.5, .42, .32]); for (const e of [-1, 1]) { const x = add([X[0] * e * Math.cos(a), 0, X[2] * e * Math.cos(a)], Y, Math.sin(a)), z = [Z[0] * e, 0, Z[2] * e]; part(WING, c.p, quat(x, unit(cross(z, x)), z, Qb), s * 1.3, 1, s * .95, col); } },
  rat(c, far) { const s = c.s * .1, y = Math.sin(c.yaw), x = Math.cos(c.yaw), run = Math.min(1, c.v), hop = Math.sin(c.t * 34) * .09 * run, F = frame({ body: c.p, up: [0, 1, 0], dir: [y, 0, x] }), fur = c.k % 4 < 1 ? [.09, .08, .075] : [.24, .19, .15], pink = [.5, .3, .27], up = .42 + hop;
    part(BALL, F.at(0, s * (up + .02), -s * .35), F.q, s * .4, s * .4, s * .68, fur); part(BALL, F.at(0, s * (up - .02), s * .35), F.q, s * .31, s * .32, s * .52, fur); const h = c.look * .4, H = (a, b, d) => F.at(s * (a + h * d), s * (b + up - .4), s * d); part(BALL, H(0, .5, 1), F.q, s * .2, s * .2, s * .34, fur); limb(H(0, .47, 1.15), H(0, .42 + .02 * Math.sin(st.t * 19), 1.48), s * .12, fur, .35); shade([c.p[0], c.p[1] + .006, c.p[2]], F.q, s * .75, s * 1.35, .6);
    for (const e of [-1, 1]) { part(BALL, H(e * .17, .7, .88), F.q, s * .13, s * .14, s * .04, pink); if (far < 5) part(BALL, H(e * .13, .57, 1.16), F.q, s * .04, s * .04, s * .04, EYE); }
    let q = F.at(0, s * up, -s * .95); for (let k = 1; k < 6; k++) { const w = Math.sin(st.t * 3 + c.k - k * .8 + c.t * 14) * .12 * k, m = F.at(s * w, s * Math.max(.07, up - k * .13), -s * (.95 + k * .3)); limb(q, m, s * .06 * (1 - k * .13), pink, .85); q = m; }
    if (far < 8) for (const [e, z, o] of [[1, .55, 0], [-1, .55, 1.4], [1, -.6, 3.1], [-1, -.6, 4.5]]) { const a = Math.sin(c.t * 34 + o) * .3 * run, lift = Math.max(0, Math.cos(c.t * 34 + o)) * .12 * run; limb(F.at(e * s * .24, s * .32, s * z), F.at(e * s * .27, s * (.04 + lift), s * (z + a + .08)), s * .075, pink, .7); } },
  cat(c, far) { const s = c.s * .2, y = Math.sin(c.yaw), x = Math.cos(c.yaw), u = c.sit || 0, run = Math.min(1, c.v / 1.2), g = c.t * (c.v > 1.2 ? 9 : 14), F = frame({ body: c.p, up: [0, 1, 0], dir: [y, 0, x] }), fur = [[.05, .045, .045], [.46, .25, .1], [.3, .28, .26]][Math.floor(c.k) % 3], pale = [Math.min(1, fur[0] * 1.6 + .08), Math.min(1, fur[1] * 1.6 + .08), Math.min(1, fur[2] * 1.6 + .08)], bob = .03 * Math.sin(g * 2) * run;
    const hip = F.at(0, s * (1.12 - .72 * u + bob), -s * (.62 - .1 * u)), chest = F.at(0, s * (1.15 + .02 * u - bob), s * (.5 - .28 * u)); part(BALL, hip, F.q, s * (.32 + .1 * u), s * (.34 + .08 * u), s * .46, fur); part(BALL, chest, F.q, s * .3, s * .38, s * .42, fur); limb(hip, chest, s * .31, fur); shade([c.p[0], c.p[1] + .006, c.p[2]], F.q, s * .8, s * 1.4, .6);
    const a = c.look, H = F.at(s * .22 * Math.sin(a), s * (1.62 + .16 * u), s * (1.02 - .42 * u)), hz = [F.Z[0] * Math.cos(a) + F.X[0] * Math.sin(a), 0, F.Z[2] * Math.cos(a) + F.X[2] * Math.sin(a)], G = frame({ body: H, up: [0, 1, 0], dir: hz }), q = [...G.q]; limb(chest, H, s * .2, fur, .85); part(BALL, H, q, s * .27, s * .24, s * .26, fur); part(BALL, G.at(0, -s * .07, s * .2), q, s * .13, s * .1, s * .12, pale);
    for (const e of [-1, 1]) { limb(G.at(e * s * .16, s * .14, 0), G.at(e * s * .2, s * .42, -s * .02), s * .11, fur, .12); if (far < 9) part(BALL, G.at(e * s * .11, s * .05, s * .215), q, s * .052, s * .05, s * .035, [.5, .62, .12], st.flash ? .3 : .03); }
    for (const [e, z, o] of [[1, .55, 0], [-1, .55, 3.14], [1, -.62, 3.5], [-1, -.62, .4]]) { const back = z < 0, w = Math.sin(g + o) * .34 * run, lift = Math.max(0, Math.cos(g + o)) * .22 * run, top = add(back ? hip : chest, F.X, e * s * .19), foot = F.at(e * s * (.19 + (back ? .16 * u : -.04 * u)), s * (.09 + lift), s * (z + w + (back ? .38 : -.12) * u)); const m = knee(top, foot, back ? [-F.Z[0], .2, -F.Z[2]] : [F.Z[0] * .4, 0, F.Z[2] * .4], s * .55, s * .58); limb(top, m, s * (back ? .17 : .12), fur, .7); limb(m, foot, s * .09, fur, .8); part(BALL, add(foot, F.Z, s * .05), F.q, s * .1, s * .08, s * .15, pale); }
    let t = add(hip, F.Z, -s * .4); for (let k = 1; k < 6; k++) { const w = Math.sin(st.t * 1.6 + c.k - k * .6) * .09 * k, m = F.at(s * (w + .5 * u * Math.sin(k * .5)), s * Math.max(.09, u > .5 ? .5 - k * .12 : 1.15 + k * .17 - (k > 3 ? .05 : 0)), -s * (1 + k * (.23 - .14 * u))); limb(t, m, s * .085, fur, .92); t = m; } },
  welder(c, far) {
    const F = frame(c), y = REST.welder[1] + .008 * Math.sin(st.t * 2.4), paint = [.74, .5, .07], dark = [.07, .07, .075], steel = [.42, .43, .44], hot = c.heat ? .6 + .4 * Math.random() : 0;
    part(BOX, F.at(0, y, -.02), F.q, .13, .05, .19, paint); part(BOX, F.at(0, y - .045, -.02), F.q, .11, .02, .17, dark); part(BOX, F.at(0, y + .06, -.07), F.q, .085, .03, .1, dark); for (const e of [-1, 1]) { limb(F.at(e * .055, y + .085, -.15), F.at(e * .055, y + .085, .02), .03, e < 0 ? [.45, .12, .06] : [.1, .25, .4]); part(BOX, F.at(e * .1, y + .052, .06), F.q, .012, .006, .06, dark); }
    part(BOX, F.at(0, y + .012, .2), F.q, .075, .04, .05, dark); part(BALL, F.at(-.035, y + .02, .25), F.q, .02, .02, .012, [1, .8, .45], .55); part(BALL, F.at(.035, y + .02, .25), F.q, .014, .014, .01, [.9, .12, .05], .4); part(BALL, F.at(0, y + .1, -.13), F.q, .014, .014, .014, [1, .45, .05], Math.sin(st.t * 5) > .3 ? .8 : .05);
    const bend = c.bent = (c.bent || 0) + ((c.weld ? 1 : 0) - (c.bent || 0)) * .08, base = F.at(0, y + .06, .1), rest = F.at(.05 * Math.sin(st.t * .8) * bend, .012 + (1 - bend) * (y + .03), .36 - .1 * (1 - bend)), aim = c.at ? add(c.at, F.X, .05 * Math.sin(st.t * .8)) : rest, tip = c.tip = c.at ? mix(rest, aim, bend) : rest, m = knee(base, tip, c.up, .27, .3); limb(base, m, .02, paint, .85); limb(m, tip, .014, steel, .5); part(BALL, m, F.q, .025, .025, .025, dark);
    if (hot) { part(BALL, tip, F.q, .016 + .012 * hot, .016 + .012 * hot, .016 + .012 * hot, [.75, .9, 1], 1); }
    c.feet.forEach((f, k) => { const e = k < 3 ? 1 : -1, z = [.13, -.02, -.17][k % 3], a = F.at(e * .125, y, z), b = F.at(e * .185, y + .035, z * 1.25), g = add(f.p, c.up, .03), n = knee(b, g, add(c.up, F.X, e * .35), .22, .27); limb(a, b, .03, dark); part(BALL, b, F.q, .032, .032, .032, steel); limb(b, n, .023, paint, .8); part(BALL, n, F.q, .026, .026, .026, dark); limb(n, g, .018, steel, .6); limb(add(f.p, c.up, .004), g, .034, dark, .4); }); shade(add(c.p, c.n, .006), F.q, .3, .36, .55); },
};

// ============================================================ each frame
export function moveLife(dt) {
  if (!st.robots && !st.animals) { if (life.length) resetLife(); return; }
  for (const s of slots) if (s.ready && !s.out) { const k = s.i + ',' + s.j; if (!filled.has(k)) { filled.add(k); settle(s.i, s.j); } } for (const k of filled) { const [i, j] = k.split(','); if (!loaded(+i, +j)) filled.delete(k); }
  for (let k = life.length; k--;) {
    const c = life[k]; c.far = Math.hypot(c.p[0] - cam.x, c.p[2] - cam.z); if (!inShip(c.p) || (c.K.robot ? !st.robots : !st.animals)) { life.splice(k, 1); continue; } if (!here(slotOf(Math.floor(c.p[0] / RS), Math.floor(c.p[2] / RS)), Math.floor(c.p[0] / RS), Math.floor(c.p[2] / RS))) continue;
    c.dt = (c.dt || 0) + dt; if (c.far > 7 && (st.frame + k) % 3) continue; const h = Math.min(.1, c.dt); c.dt = 0; if (c.far > FAR) continue;   // the far ones think less often, the farthest stand still
    if (c.K.how === 'crawl') crawl(c, h); else if (c.kind === 'moth') moth(c, h); else (c.kind === 'rat' ? rat : cat)(c, h);
  }
}
export function showLife() { clearBodies(); showFans(); showArms();
  for (const o of live) { const s = KINDS[o.k].shade; if (s && Math.hypot(o.x - cam.x, o.z - cam.z) < FAR + 4) { const y = Math.sin(o.yaw || 0), x = Math.cos(o.yaw || 0); shade([o.x, o.y + .007, o.z], quat([x, 0, -y], [0, 1, 0], [y, 0, x], Qa), s[0], s[1], s[2]); } }   // things that are not in the light's grid
  for (const c of life) { if (c.far > FAR + 4 || c.s < .03 && c.far > 9) continue; const i = Math.floor(c.p[0] / RS), j = Math.floor(c.p[2] / RS); if (vis.some(v => v.s.i === i && v.s.j === j)) LOOK[c.kind](c, c.far); } sendBodies(); }
export const welding = () => life.find(c => c.heat && c.far < 12) || null;    // its arc lights the room, see headlamp() in bots.js

// The welder stops a bullet like any other machine.
extra.push((o, d, best) => { if (!feeling) for (const c of life) if (c.K.robot) { const v = sub(add(c.body, c.up, .2), o), t = dot(v, d), m = dot(v, v) - t * t; if (t > 0 && t < best && m < .022) { const p = add(o, d, t - .1); return { t: t - .1, p, n: unit(sub(p, add(c.body, c.up, .2))), local: [0, 1, 0], surface: SURF.metal, colour: [.7, .5, .1], at: { creature: c }, shape: null, room: null }; } } return null; });

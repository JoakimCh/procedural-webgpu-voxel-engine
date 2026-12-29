// Robots on wheels: the cleaner scrubs floors, the gardener looks for growth and waters it. Both roam the loaded rooms, open doors,
// push things aside and step out of your way. Where they go on purpose, to charge or through the walls, is in errands.js. The welder climbs, so it lives in life.js.
// A robot is an object like a crate (js/objects.js), so drawing, voxels, shadows and collisions come for free.
import * as W from './world.js';
import { clamp, mod } from './maths.js';
import { cam, grid, slotOf, here, loaded, st, want } from './state.js';
import { live, shove, addLive, removeLive } from './objects.js';
import { vis, onFlat } from './rooms.js';
import { roomAt, upper, route } from './deck.js';
import { welding } from './life.js';
import { armLamp } from './railarm.js';
import { errand, throughWalls, dockHere, bayNear, baysNear, inBay, begin, drop, LIFE } from './errands.js';
import { tramLamp } from './tram.js';
import { liftLamp } from './lift.js';
import { piece, flush, landing, KIND } from './debris.js';

const { RS, NX, NZ } = W, TEAM = ['robot', 'gardener'], COUNT = TEAM.length, PACE = .75, BODY = .5;   // BODY: how close its middle may come to the player's
const wrap = a => mod(a + Math.PI, Math.PI * 2) - Math.PI, turnTo = (a, b, k) => a + clamp(wrap(b - a), -k, k);
export const bots = [];
let spawned = 0;
export function resetBots() { for (const o of bots) if (o.alive) { drop(o); removeLive(o); } bots.length = 0; spawned = 0; }

const rails = (i, j) => upper(i, j) || /^(tram|station|lift)$/.test(roomAt(i, j)?.type);        // robots keep off the tram's track and the walkways, and out of the lifts
const exits = (i, j) => [[1, 0, 0, i + 1, j], [-1, 0, 0, i, j], [0, 1, 2, i, j + 1], [0, -1, 2, i, j]].filter(([a, b, ax, ei, ej]) => { // open ways on, staying where the world is loaded
  const t = ax ? W.edgeZ(ei, ej) : W.edgeX(ei, ej); return W.OPENS(t) && loaded(i + a, j + b, 1) && !rails(i + a, j + b); });

function spawn(o) { // the first one starts next door to the player, later ones out of sight
  const ci = Math.floor(cam.x / RS), cj = Math.floor(cam.z / RS), first = spawned === 0, places = [];
  if (first) for (const [a, b] of exits(ci, cj)) places.push([ci + a, cj + b]);
  else for (let i = grid.i0 + 1; i < grid.i0 + NX - 1; i++) for (let j = grid.j0 + 1; j < grid.j0 + NZ - 1; j++) if (loaded(i, j) && !rails(i, j) && (i !== ci || j !== cj) && !vis.some(v => v.s.i === i && v.s.j === j)) places.push([i, j]);
  const free = places.filter(([i, j]) => here(slotOf(i, j), i, j) && !live.some(q => Math.abs(q.x - i * RS - 3) < .8 && Math.abs(q.z - j * RS - 3) < .8)); if (!free.length) return;
  const [i, j] = free[Math.floor(W.H(spawned, 7, 5) * free.length)]; spawned++;
  let home = [i * RS + 3, j * RS + 3], least = 9; for (let a = .5; a < 6; a++) for (let b = .5; b < 6; b++) { const d = W.decay(i * RS + a, j * RS + b), w = d[1] + d[2]; if (w < least) { least = w; home = [i * RS + a, j * RS + b]; } } // keep its paint readable
  Object.assign(o, { x: i * RS + 3, y: .25, z: j * RS + 3, yaw: 0, head: 0, brush: 0, arm: 0, home, i, j, pi: i, pj: j, q: [], wait: 0, stuck: 0, fails: 0, vx: 0, vz: 0, vy: 0, t: 0, open: 0, errand: null, plan: null, way: [], base: undefined, charge: o.charge ?? .35 + .6 * W.H(spawned, 9, 5) }); addLive(o);
}

function step(o, ax, d) { // one axis; never into the player
  if (!d) return true; const x = o.x + (ax ? 0 : d), z = o.z + (ax ? d : 0), dx = Math.abs(x - cam.x), dz = Math.abs(z - cam.z); if (dx < BODY && dz < BODY && (ax ? dz < Math.abs(o.z - cam.z) : dx < Math.abs(o.x - cam.x))) return false; return shove(o, ax, d);
}

// It swings its arm over the plants around it and sprays: drops that fall like any others (js/debris.js).
function water(o, dt) {
  const busy = o.wait > 0; o.arm += (busy ? 1.1 * Math.sin(st.t * .8) - o.arm : -o.arm) * Math.min(1, dt * 3); if (!busy || Math.random() > dt * 26 || Math.hypot(o.x - cam.x, o.z - cam.z) > 10) return;
  const a = o.yaw + o.arm, s = Math.sin(a), c = Math.cos(a), p = [o.x + s * .5, o.y + .82, o.z + c * .5], v = [s * 1.1 + Math.random() * .7 - .35, .3 * Math.random(), c * 1.1 + Math.random() * .7 - .35]; piece(KIND.drop, p, v, [.5, .62, .66], .003 + .003 * Math.random(), 1, landing(p, v, 1)); flush();
}

// Has it something to do from here? A low battery sends it to the docks of a bay nearby, by the corridors or through the walls. Otherwise the
// cleaner takes a hatch now and then. Returns true if it is lining up for an errand.
function purpose(o) {
  if (o.way.length) return false; const line = p => { o.plan = p; o.q = [p.start]; return true; }, low = o.charge < .25;
  if (low) { const d = bayNear(o.i, o.j) && dockHere(o); if (d) return line(d); if (!bayNear(o.i, o.j)) { const bays = baysNear(); if (!bays.length) return false; const walls = o.k === 'robot' && throughWalls(o, inBay); if (walls) return line(walls); const w = route([o.i, o.j], bayNear, (i, j) => loaded(i, j, 1) && !rails(i, j)); if (w) { o.way = w.slice(1); want(o.id, [...w, ...bays]); } else want(o.id, bays); } return false; }
  if (o.k !== 'robot' || (o.trips = (o.trips || 0) + 1) % 3) return false; const p = throughWalls(o); return p ? line(p) : false;
}
// Two that meet: whoever has the less pressing business goes back to the middle of its cell and on by another door; the other one waits until
// the way is clear, and drives round it where there is room. Returns true if o stands still for now.
const rank = o => (o.errand ? 4 : 0) + (o.plan || o.way.length ? 2 : 0) - o.n * .1;
function giveWay(o, vx, vz, dt) {
  o.shy = Math.max(0, (o.shy || 0) - dt); for (const b of bots) if (b !== o && b.alive) {
    const x = b.x - o.x, z = b.z - o.z, d = Math.hypot(x, z); if (d > 1.3 || (x * vx + z * vz) < d * .5 || o.shy) continue;
    const lead = rank(o) > rank(b); if (lead && (o.held = (o.held || 0) + dt) < 5) { if (b.shy && d < 1.15) return true; continue; }   // after a while it is the one to turn round: the other may have nowhere to go
    o.held = 0; o.shy = 6; o.plan = null; o.way = []; want(o.id); o.i = Math.floor(o.x / RS); o.j = Math.floor(o.z / RS); o.pi = Math.floor(b.x / RS); o.pj = Math.floor(b.z / RS); o.q = lead ? [] : [[o.i * RS + 3, o.j * RS + 3]]; return true;
  } o.held = Math.max(0, (o.held || 0) - dt * .3); return false;
}
function move(o, dt) {
  o.brush = (o.brush + dt * 7) % (Math.PI * 2); o.awake = .5; if (o.k === 'gardener') water(o, dt);
  const px = cam.x - o.x, pz = cam.z - o.z, pd = Math.hypot(px, pz), seen = pd < 3.2;
  const look = seen ? clamp(wrap(Math.atan2(px, pz) - o.yaw), -1.9, 1.9) : .55 * Math.sin(st.t * .9 + o.n * 2); o.head += (look - o.head) * Math.min(1, dt * 4);
  o.charge = Math.max(0, o.charge - dt / LIFE); if (!o.errand && (o.base === undefined || o.base === o.bed)) { const f = onFlat(o.x, o.z), up = f ? .25 + f : .25; o.base = o.bed = Math.min(up, Math.max(.25, o.y) + dt * .3); }   // over a panel that fell off the wall; in a lift its floor counts (js/lift.js)
  if (o.errand) { errand(o, dt); return; }
  if (o.wait > 0) { o.wait -= dt; if (o.k === 'robot') o.yaw += dt * .9 * Math.sin(st.t * .7); return; }        // busy with one spot
  if (!o.q.length) {
    const soon = o.way[0]; if (soon && loaded(...soon) && !here(slotOf(...soon), ...soon)) { o.wait = .5; return; }   // still being built
    if (o.plan) { begin(o, o.plan); o.plan = null; return; } if (purpose(o)) return;
    const all = exits(o.i, o.j); let ways = all.filter(e => o.i + e[0] !== o.pi || o.j + e[1] !== o.pj); if (!ways.length) ways = all; if (!ways.length) { o.wait = 2; return; }
    const green = o.k === 'gardener' && ways.filter(e => (roomAt(o.i + e[0], o.j + e[1])?.growth || 0) > (roomAt(o.i, o.j)?.growth || 0) + .05); if (green && green.length) ways = green; const n = o.way.shift(), led = n && all.find(e => o.i + e[0] === n[0] && o.j + e[1] === n[1]); if (n && !led) o.way = []; const e = led || ways[Math.floor(W.H(o.i, o.j, 60 + o.n, o.turns = (o.turns || 0) + 1) * ways.length)]; o.pi = o.i; o.pj = o.j; o.i += e[0]; o.j += e[1];
    const dx = e[3] * RS + (e[2] ? 3 : .125), dz = e[4] * RS + (e[2] ? .125 : 3); o.q = [[dx - e[0] * .7, dz - e[1] * .7], [dx + e[0] * .7, dz + e[1] * .7], [o.i * RS + 3 + W.H(o.i, o.turns, 61) * .8 - .4, o.j * RS + 3 + W.H(o.j, o.turns, 62) * .8 - .4]];
  }
  const [tx, tz] = o.q[0], ex = tx - o.x, ez = tz - o.z, d = Math.hypot(ex, ez);
  if (d < .12) { o.q.shift(); o.stuck = 0; o.fails = 0; if (!o.q.length && W.H(o.i, o.j, 63, o.turns) < (o.k === 'gardener' ? .2 + .7 * (roomAt(o.i, o.j)?.growth || 0) : .45)) o.wait = o.k === 'gardener' ? 7 : 3; return; }
  let vx = ex / d, vz = ez / d; if (pd < 1.3 && vx * px + vz * pz > 0) { const s = vx * pz - vz * px > 0 ? 1 : -1, k = (1.3 - pd) * 1.6; vx += vz * s * k; vz -= ex / d * s * k; const l = Math.hypot(vx, vz); vx /= l; vz /= l; } // step aside for the player
  if (giveWay(o, vx, vz, dt)) return;
  const aim = Math.atan2(vx, vz); o.yaw = turnTo(o.yaw, aim, dt * 2.6); const go = Math.min(PACE * dt, d) * Math.max(0, Math.cos(wrap(aim - o.yaw))) ** 2, x = o.x, z = o.z;
  step(o, 0, vx * go); step(o, 2, vz * go);
  if (go > PACE * dt * .5 && Math.hypot(o.x - x, o.z - z) < go * .3) { // blocked: wait a moment, then go somewhere else
    if ((o.stuck += dt) > 2) { o.stuck = 0; o.fails++; o.plan = null; o.way = []; want(o.id); o.i = Math.floor(o.x / RS); o.j = Math.floor(o.z / RS); o.q = [[o.i * RS + 3, o.j * RS + 3]]; o.pi = o.pj = 1e9; if (o.fails > 3 && !vis.some(v => v.s === slotOf(o.i, o.j))) removeLive(o); }
  } else o.stuck = Math.max(0, o.stuck - dt);
}

export function moveBots(dt) {
  if (!st.robots) { if (bots.length) resetBots(); return; }
  while (bots.length < COUNT) bots.push({ id: `bot${bots.length}`, n: bots.length, k: TEAM[bots.length], tint: [1, 1, 1], alive: false });
  for (const o of bots) {
    if (o.alive && !loaded(Math.floor(o.x / RS), Math.floor(o.z / RS))) { drop(o); removeLive(o); }                   // left behind: a new one turns up ahead
    if (!o.alive) spawn(o); else if (slotOf(Math.floor(o.x / RS), Math.floor(o.z / RS)).ready) move(o, dt);
  }
}

// The nearest robot's headlamp, the tram's or a welding arc, as [position, on, direction, 0, colour, 0], for the probes.
export function headlamp(out, at) {
  const m = armLamp(out, at); if (m) return m; const w = welding(); if (w?.tip) { const p = w.tip, n = w.up, k = Math.min(1, (12 - w.far) / 3) * (.55 + .45 * Math.random()); out.set([p[0] + n[0] * .12, p[1] + n[1] * .12, p[2] + n[2] * .12, 1, n[0], n[1], n[2], 0, 13 * k, 19 * k, 28 * k, 0], at); return { x: p[0], z: p[2], yaw: Math.atan2(n[0], n[2]), head: 0 }; }   // the arc outshines everything
  const t = tramLamp(out, at) || liftLamp(out, at); if (t) return t;
  let b = null, bd = 16; for (const o of bots) if (o.alive && o.k === 'robot') { const d = Math.hypot(o.x - cam.x, o.z - cam.z); if (d < bd) { bd = d; b = o; } }
  if (!b) { out.fill(0, at, at + 12); return null; } const a = b.yaw + b.head, s = Math.sin(a), c = Math.cos(a), k = Math.min(1, (16 - bd) / 3); // fades with distance instead of popping
  out.set([b.x + s * .42, b.y + .62, b.z + c * .42, 1, s * .97, -.24, c * .97, 0, 9 * k, 7.4 * k, 4.8 * k, 0], at); return b;
}

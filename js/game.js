// Everything that moves: the player, the guided tour, light orbs.
import { moveRepair } from './repair.js';
import { moveSounds } from './ambience.js';
import * as W from './world.js';
import { add, basis, mod } from './maths.js';
import { EYE } from './config.js';
import { deck, hallAt, edge, passable, roomId, route, start, STEPS } from './deck.js';
import { cam, input, keys, st, orbs, solid } from './state.js';
import { stir } from './light.js';
import { moveDoors } from './doors.js';
import { moveObjects, walk, knock, live, toggle } from './objects.js';
import { KINDS } from './props.js';
import { moveBots } from './bots.js';
import { moveLife } from './life.js';
import { moveArms } from './railarm.js';
import { moveClimb, letGo } from './climb.js';
import { moveCrawl, leave } from './crawlway.js';
import { moveBody, body, aside } from './body.js';
import { moveTram } from './tram.js';
import { moveLift } from './lift.js';
import { moveWater } from './water.js';
import { moveTools } from './tools.js';

const { RS } = W;
let orbN = 0;

// The guided tour: it picks a room worth seeing on this deck, walks there, looks around, and picks the next.
const tour = { at: [0, 0], q: [], n: 0, wait: 0, look: 0 }, SIGHTS = { garden: 6, atrium: 4, lounge: 4, observation: 5, mess: 3, bridge: 5, engines: 4, reactor: 5, cryo: 5, hangar: 3, specimens: 4, library: 3, server: 3, airplant: 2, treatment: 2, algae: 3, lab: 2, corridor: 0, lift: 0, stairs: 0 };
export const cellOf = p => [Math.floor(p.x / RS), Math.floor(p.z / RS)];
export function tourStart(seed = 0) { if (st.tour) { letGo(); cam.y = EYE; } tour.at = cellOf(cam); tour.n = seed; tour.wait = 0; tour.q = [{ x: tour.at[0] * RS + 3.1, z: tour.at[1] * RS + 3.1 }]; }
export const viewFrom = (i, j) => [[0, i, j, -Math.PI / 2], [0, i + 1, j, Math.PI / 2], [1, i, j, 0], [1, i, j + 1, Math.PI]].find(([ax, a, b]) => edge(ax, a, b) === W.WIN)?.[3] ?? null;   // which way to face to look out
function tourPlan() {
  const [i, j] = tour.at, rnd = () => W.H(i, j, 90, tour.n++), sights = deck.S.rooms.filter(r => r.d === deck.d && (SIGHTS[r.type] ?? 1) && Math.abs(r.x - i) + Math.abs(r.z - j) < 16 && roomId(i, j) !== r.id); let way = null;
  for (let k = 0; k < 6 && !way && sights.length; k++) { let best = null, bs = -1; for (let e = 0; e < 3; e++) { const r = sights[Math.floor(rnd() * sights.length)], s = (SIGHTS[r.type] ?? 1) * rnd(); if (s > bs) { bs = s; best = r; } } const g = [best.x + Math.floor(rnd() * best.w), best.z + Math.floor(rnd() * best.h)]; way = route(tour.at, (a, b) => a === g[0] && b === g[1]); if (way && way.length > 22) way = null; }
  if (!way) { const o = STEPS.filter(([a, b]) => passable(i, j, a, b)); if (!o.length) { tour.wait = 6; return; } const [a, b] = o[Math.floor(rnd() * o.length)]; way = [tour.at, [i + a, j + b]]; }
  for (let k = 1; k < way.length; k++) { const [a, b] = way[k - 1], [c, e] = way[k]; if (edge(c === a ? 1 : 0, Math.max(a, c), Math.max(b, e)) !== W.GAP) tour.q.push({ x: c === a ? a * RS + 3 : Math.max(a, c) * RS + .12, z: c === a ? Math.max(b, e) * RS + .12 : b * RS + 3 }); tour.q.push({ x: c * RS + 3.1, z: e * RS + 3.1 }); }
  tour.at = way.at(-1); tour.q.at(-1).look = viewFrom(...tour.at) ?? rnd() * 6.28;
}
function tourStep(dt) {
  if (!tour.q.length) { if (tour.wait > 0) { tour.wait -= dt; return [0, 0]; } tourPlan(); if (!tour.q.length) return [0, 0]; }
  const t = tour.q[0], dx = t.x - cam.x, dz = t.z - cam.z, d = Math.hypot(dx, dz); let yaw, sp = 1.3;
  if (tour.wait > 0) { tour.wait -= dt; yaw = tour.look + .45 * Math.sin(st.t * .4); sp = 0; if (tour.wait <= 0) tour.q.shift(); }
  else {
    if (d < .15) { if (t.look != null) { const o = live.find(o => KINDS[o.k].open && Math.hypot(o.x - cam.x, o.z - cam.z) < 4); if (o && !o.open) toggle(o); tour.wait = 5; tour.look = t.look; } else tour.q.shift(); }
    const a = tour.q[1] && d < 1.6 ? tour.q[1] : t; yaw = d < .4 && a === t ? cam.yaw : Math.atan2(a.x - cam.x, -(a.z - cam.z)) + .25 * Math.sin(st.t * .5);
  }
  const dy = mod(yaw - cam.yaw + Math.PI, Math.PI * 2) - Math.PI; cam.yaw += dy * Math.min(1, dt * 1.6); cam.pitch += (-.07 + .06 * Math.sin(st.t * .31) - cam.pitch) * Math.min(1, dt); const v = sp * Math.max(.25, Math.cos(Math.min(1.5, Math.abs(dy)))); return d > .01 ? [dx / d * v, dz / d * v] : [0, 0];
}
export function simulate(dt) {
  moveDoors(dt); moveBots(dt); moveLife(dt); moveArms(dt); moveTram(dt); moveLift(dt); moveObjects(dt); moveTools(dt); moveWater(dt); moveRepair(dt);
  let v; if (st.tour) v = tourStep(dt); else {
    let x = input.mx + (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), z = input.mz + (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0); const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; } const s = keys.ShiftLeft ? 4.6 : 2.6, c = Math.cos(cam.yaw), n = Math.sin(cam.yaw); v = [(c * x + n * z) * s, (n * x - c * z) * s];
  }
  if (!moveCrawl(dt, v) && !moveClimb(dt, v, st.tour ? 0 : Math.max(-1, Math.min(1, input.mz + (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0))))) stroll(dt, v);
  moveOrbs(dt); moveSounds(dt);
}
function stroll(dt, v) {
  const B = moveBody(dt, st.tour); if (B.down && !B.air) { const l = Math.hypot(...v), m = 1.3 / Math.max(1.3, l); v = [v[0] * m, v[1] * m]; }
  const off = aside(), k = off ? 1 : 1 - Math.exp(-dt * (B.air ? 1.5 : 9)); if (off) v = off; cam.vx += (v[0] - cam.vx) * k; cam.vz += (v[1] - cam.vz) * k;
  const mx = walk(0, cam.vx * dt, dt, st.tour), mz = (cam.x += mx, walk(2, cam.vz * dt, dt, st.tour)); cam.z += mz; if (!st.tour) { if (!mx) cam.vx = 0; if (!mz) cam.vz = 0; }
  const sp = Math.hypot(cam.vx, cam.vz); cam.walk = (cam.walk || 0) + (B.air ? 0 : sp * dt); cam.bob = Math.sin(cam.walk * 4.2) * .018 * Math.min(1, sp); cam.sway = Math.sin(cam.walk * 2.1) * .02 * Math.min(1, sp);
}
function moveOrbs(dt) {
  for (const o of orbs) if (o.on) {
    const steps = Math.ceil(Math.hypot(...o.v) * dt / .08) || 1, h = dt / steps; o.v[1] -= 7 * dt;
    for (let s = 0; s < steps; s++) for (let a = 0; a < 3; a++) { const p = [...o.p]; p[a] += o.v[a] * h; const e = [...p]; e[a] += Math.sign(o.v[a]) * .11; if (solid(...e)) { knock(e, o.v.map((v, b) => b === a ? v : 0)); o.v[a] *= -.55; for (let b = 0; b < 3; b++) if (b !== a) o.v[b] *= .9; if (Math.abs(o.v[a]) < .25) o.v[a] = 0; } else o.p = p; }
  }
}
export function throwOrb() {
  const c = [[9, 2.2, .7], [.8, 4.2, 8.5], [6.5, 1.1, 6], [1.6, 8, 2.6]][orbN % 4], o = orbs[orbN++ % 4], B = basis(cam.yaw, cam.pitch), p = add([cam.x, cam.y - .15, cam.z], B.f, .3); o.on = 1; o.p = solid(...p) ? [cam.x, cam.y - .15, cam.z] : p; o.v = add([cam.vx, 1.4, cam.vz], B.f, 5.5); o.c = c; stir(5);
}
// Stand in a cell. Facing its window, if it has one.
export function stand(i, j, yaw = viewFrom(i, j) ?? 0) { letGo(); leave(); const h = hallAt(i, j), on = (a, b) => h?.down ? a ? 1.1 : b < 6 ? 4.9 : 3.1 : 3.1;   // on the walkway in the upper part of a tall room
  Object.assign(cam, { x: i * RS + on(h?.x0, h?.x1), z: j * RS + on(h?.z0, h?.z1), y: EYE, yaw, pitch: -.06, vx: 0, vz: 0 }); }
export function home() { const s = start(); if (s.d === deck.d) stand(s.i, s.j); else stand(...cellOf(cam)); }   // where a visit starts, on the deck that is loaded

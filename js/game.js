// Everything that moves: the player, the guided tour, light orbs.
import * as W from './world.js';
import { add, basis, mod, clamp } from './maths.js';
import { EYE, HOME } from './config.js';
import { cam, input, keys, st, orbs, solid } from './state.js';
import { stir } from './light.js';
import { moveDoors } from './doors.js';
import { moveObjects, walk, knock, live, toggle } from './objects.js';
import { KINDS } from './props.js';
import { moveBots } from './bots.js';
import { moveWater } from './water.js';
import { moveTools } from './tools.js';

const { RS } = W;
let orbN = 0;

const tour = { i: 0, j: 0, pi: 0, pj: 0, q: [], n: 0, wait: 0 };
export function tourStart(seed = 0) { tour.i = tour.pi = Math.floor(cam.x / RS); tour.j = tour.pj = clamp(Math.floor(cam.z / RS), 0, 3); tour.n = seed; tour.wait = 0; tour.q = [{ x: tour.i * RS + 3.1, z: tour.j * RS + 3.1 }]; }
function tourStep(dt) {
  if (!tour.q.length) {
    const { i, j } = tour, o = [[1, 0, W.edgeX(i + 1, j), (i + 1) * RS + .12, j * RS + 3], [-1, 0, W.edgeX(i, j), i * RS + .12, j * RS + 3], [0, 1, W.edgeZ(i, j + 1), i * RS + 3, (j + 1) * RS + .12], [0, -1, W.edgeZ(i, j), i * RS + 3, j * RS + .12]].filter(e => e[2] === W.DOOR || e[2] === W.ARCH);
    let f = o.filter(e => i + e[0] !== tour.pi || j + e[1] !== tour.pj); if (!f.length) f = o; const c = f[Math.floor(W.H(i, j, 90, tour.n++) * f.length)]; tour.pi = i; tour.pj = j; tour.i += c[0]; tour.j += c[1];
    tour.q = [{ x: c[3], z: c[4] }, { x: tour.i * RS + 3.1, z: tour.j * RS + 3.1, look: tour.j === 0 ? 0 : tour.j === 3 ? Math.PI : null }];
  }
  const t = tour.q[0], dx = t.x - cam.x, dz = t.z - cam.z, d = Math.hypot(dx, dz); let yaw, sp = 1.15;
  if (tour.wait > 0) { tour.wait -= dt; yaw = tour.look + .45 * Math.sin(st.t * .4); sp = 0; if (tour.wait <= 0) tour.q.shift(); }
  else { if (d < .15) { if (t.look != null || tour.q.length === 1) { const o = live.filter(o => KINDS[o.k].open && Math.floor(o.x / RS) === tour.i && Math.floor(o.z / RS) === tour.j)[0]; if (o && !o.open) toggle(o); } if (t.look != null) { tour.wait = 6; tour.look = t.look; } else tour.q.shift(); } const a = tour.q[1] && d < 1.6 ? tour.q[1] : t; yaw = d < .4 && a === t ? cam.yaw : Math.atan2(a.x - cam.x, -(a.z - cam.z)) + .25 * Math.sin(st.t * .5); }
  const dy = mod(yaw - cam.yaw + Math.PI, Math.PI * 2) - Math.PI; cam.yaw += dy * Math.min(1, dt * 1.6); cam.pitch += (-.07 + .06 * Math.sin(st.t * .31) - cam.pitch) * Math.min(1, dt); const v = sp * Math.max(.25, Math.cos(Math.min(1.5, Math.abs(dy)))); return d > .01 ? [dx / d * v, dz / d * v] : [0, 0];
}
export function simulate(dt) {
  moveDoors(dt); moveBots(dt); moveObjects(dt); moveTools(dt); moveWater(dt);
  let v; if (st.tour) v = tourStep(dt); else {
    let x = input.mx + (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), z = input.mz + (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0); const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; } const s = keys.ShiftLeft ? 4.6 : 2.6, c = Math.cos(cam.yaw), n = Math.sin(cam.yaw); v = [(c * x + n * z) * s, (n * x - c * z) * s];
  }
  const k = 1 - Math.exp(-dt * 9); cam.vx += (v[0] - cam.vx) * k; cam.vz += (v[1] - cam.vz) * k;
  const mx = walk(0, cam.vx * dt, dt, st.tour), mz = (cam.x += mx, walk(2, cam.vz * dt, dt, st.tour)); cam.z += mz; if (!st.tour) { if (!mx) cam.vx = 0; if (!mz) cam.vz = 0; }
  const sp = Math.hypot(cam.vx, cam.vz); cam.walk = (cam.walk || 0) + sp * dt; cam.bob = Math.sin(cam.walk * 4.2) * .018 * Math.min(1, sp); cam.sway = Math.sin(cam.walk * 2.1) * .02 * Math.min(1, sp);
  for (const o of orbs) if (o.on) {
    const steps = Math.ceil(Math.hypot(...o.v) * dt / .08) || 1, h = dt / steps; o.v[1] -= 7 * dt;
    for (let s = 0; s < steps; s++) for (let a = 0; a < 3; a++) { const p = [...o.p]; p[a] += o.v[a] * h; const e = [...p]; e[a] += Math.sign(o.v[a]) * .11; if (solid(...e)) { knock(e, o.v.map((v, b) => b === a ? v : 0)); o.v[a] *= -.55; for (let b = 0; b < 3; b++) if (b !== a) o.v[b] *= .9; if (Math.abs(o.v[a]) < .25) o.v[a] = 0; } else o.p = p; }
  }
}
export function throwOrb() {
  const c = [[9, 2.2, .7], [.8, 4.2, 8.5], [6.5, 1.1, 6], [1.6, 8, 2.6]][orbN % 4], o = orbs[orbN++ % 4], B = basis(cam.yaw, cam.pitch), p = add([cam.x, cam.y - .15, cam.z], B.f, .3); o.on = 1; o.p = solid(...p) ? [cam.x, cam.y - .15, cam.z] : p; o.v = add([cam.vx, 1.4, cam.vz], B.f, 5.5); o.c = c; stir(5);
}
export function home() { Object.assign(cam, { x: HOME[0] * RS + 2, z: HOME[1] * RS + 2, y: EYE, yaw: HOME[2], pitch: -.06, vx: 0, vz: 0 }); }

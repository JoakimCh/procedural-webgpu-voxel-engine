// The arms that hang from a rail under the ceiling (js/fittings.js plans them, js/world.js builds the rail). One carriage, one mast that can
// be let down and one jointed arm for all; what differs is the hand and the work: repairing robots, or operating on nobody.
// An arm works through a list of steps: where along the rail, where its tip goes, for how long, and what it does there.
import { cam, st, loaded } from './state.js';
import { deck } from './deck.js';
import { add, clamp, knee, norm } from './maths.js';
import { BALL, BOX, LIMB, part, limb, quat } from './bodies.js';
import { RAIL } from './fittings.js';
import { live } from './objects.js';
import { vis } from './rooms.js';
import { piece, flush, KIND } from './debris.js';
import { extra } from './raycast.js';
import { SURF } from './surfaces.js';

const RS = 6, L1 = .72, L2 = .68, HIGH = 2.62, YELLOW = [.72, .52, .09], DARK = [.07, .07, .075], STEEL = [.42, .43, .44], WHITE = [.66, .68, .66], ORANGE = [.74, .4, .1];
export const arms = new Map(); let of = null;       // by room
const rnd = (a = 1, b = 0) => b + (a - b) * Math.random(), pick = a => a[Math.floor(Math.random() * a.length)];
// u along the rail and v towards the back wall, to the ship's metres
const at = (r, u, y, v) => { const w = r.at + r.side * v; return r.ax ? [w, y, u] : [u, y, w]; };

// ============================================================ what it does next
const WORK = {
  repair(a) { const r = a.r, plan = [], step = (u, y, v, time, act) => plan.push({ u, y, v, time, act }), b = r.bench;
    if (r.shelves.length) { const s = pick(r.shelves); step(s, rnd(1.85, 1.35), .72, 1.4, 'grab'); } step(b + rnd(.1, -.1), r.top + .52, 0, 2.6, 'fit'); for (let k = 0; k < 3; k++) step(b + rnd(.2, -.2), r.top + rnd(.46, .3), rnd(.2, -.2), rnd(5, 2.5), 'weld');
    const parked = r.docks.filter(q => live.some(o => o.k.startsWith('parked') && Math.hypot(o.x - q.x, o.z - q.z) < .8)); if (parked.length) { const q = pick(parked), u = r.ax ? q.z : q.x; step(u, 1.35, .62, rnd(3, 2), 'look'); if (Math.random() < .5) step(u + rnd(.08, -.08), 1.08, .62, 2.4, 'turn'); } return plan; },
  surgical(a) { const r = a.r, plan = [], b = r.bench + rnd(.35, -.55); plan.push({ u: b, y: r.top + .55, v: 0, time: 2.5, act: 'look' }); for (let k = 0; k < 5; k++) plan.push({ u: b + rnd(.16, -.16), y: r.top + rnd(.16, .1), v: rnd(.12, -.12), time: rnd(2.6, 1.2), act: pick(['cut', 'cut', 'sew']) }); plan.push({ u: b, y: r.top + .5, v: .1, time: 4, act: 'look' }); return plan; },
};
function create(r) { const mid = (r.a + r.b) / 2; return { r, room: deck.S.rooms[r.room], u: r.stuck ? r.a + (r.b - r.a) * .37 : mid, low: HIGH, tip: at(r, mid, HIGH - .9, 0), plan: [], wait: 1, carry: false, heat: false, eye: 0, act: null }; }

// ============================================================ moving
function move(a, dt) {
  const { r } = a, on = a.on = a.room.live && !r.stuck; a.heat = false; a.held = false;
  if (!on) { a.act = null; const p = at(r, a.u, HIGH - (a.room.live ? .95 : 1.32), .06 * Math.sin(st.t * .7) * (a.room.live ? 0 : .3)); for (let e = 0; e < 3; e++) a.tip[e] += (p[e] - a.tip[e]) * Math.min(1, dt * 3); return; }   // without power it hangs down
  if (!a.plan.length) a.plan = WORK[r.kind](a); const s = a.plan[0], near = Math.hypot(a.tip[0] - cam.x, a.tip[2] - cam.z), c = at(r, a.u, 0, 0), close = cam.y < 3 && (near < .75 || Math.hypot(c[0] - cam.x, c[2] - cam.z) < .7);
  a.eye += ((near < 2.6 ? 1 : 0) - a.eye) * Math.min(1, dt * 4); a.held = close && s.act !== 'weld'; if (close) { a.act = null; return; }     // somebody within reach: it stops and looks
  const du = clamp(s.u, r.a + .1, r.b - .1) - a.u, there = Math.abs(du) < .02, low = there ? clamp(s.y + .95, 1.9, HIGH) : HIGH;
  if (a.low > HIGH - .12 || there) a.u += clamp(du, -.62 * dt, .62 * dt);                                                // it only drives with the arm drawn in
  a.low += clamp(low - a.low, -.45 * dt, .45 * dt);
  const reach = there && Math.abs(a.low - low) < .15, fine = a.act && reach, w = st.t, wob = fine ? s.act === 'weld' ? [.05 * Math.sin(w * .9), 0, .03 * Math.sin(w * 1.7)] : s.act === 'cut' ? [.07 * Math.sin(w * 1.3), -.012, .012 * Math.sin(w * 7)] : s.act === 'sew' ? [.03 * Math.sin(w * .8), .035 * Math.sin(w * 6), .03 * Math.cos(w * 6)] : [0, 0, 0] : [0, 0, 0];
  const want = reach ? at(r, s.u + wob[0], s.y + wob[1], s.v + wob[2]) : at(r, a.u + .12, a.low - .62, .3), d = add(want, a.tip, -1), l = Math.hypot(...d), k = Math.min(1, (reach ? .75 : 1.3) * dt / (l || 1)); a.tip = add(a.tip, d, k);
  if (!a.act) { if (reach && l < .04) { a.act = s.act; a.left = s.time; } return; }
  a.left -= dt; if (s.act === 'grab' && a.left < .5) a.carry = true; if (s.act === 'fit' && a.left < .4) a.carry = false; a.heat = s.act === 'weld' && a.left > .3 && Math.sin(a.left * 2.3) > -.55;
  if (a.heat && Math.random() < dt * 45 && a.far < 12) { piece(KIND.spark, a.tip, [rnd(1.6, -1.6), rnd(2.2, .3), rnd(1.6, -1.6)], [1, .74, .42], rnd(.0026, .0013), rnd(.75, .2)); if (Math.random() < .3) piece(KIND.flash, add(a.tip, [0, 1, 0], .03), [0, 0, 0], [.55, .75, 1], rnd(.34, .12), .07); flush(); }
  if (a.left <= 0) { a.act = null; a.plan.shift(); }
}
export function moveArms(dt) {
  if (of !== deck.S || arms.d !== deck.d) { arms.clear(); of = deck.S; arms.d = deck.d; }
  for (const r of deck.S.fittings.rails) if (r.d === deck.d) { const p = at(r, r.bench, 0, 0), a = arms.get(r.room); if (!loaded(Math.floor(p[0] / RS), Math.floor(p[2] / RS))) { if (a) arms.delete(r.room); continue; }
    const b = a || create(r); if (!a) arms.set(r.room, b); b.far = Math.hypot(p[0] - cam.x, p[2] - cam.z); if (st.robots) move(b, dt); }
}

// ============================================================ how it looks
const Q = [0, 0, 0, 1], UP = [0, 1, 0];
export function showArms() {
  for (const a of arms.values()) {
    const { r } = a, c = at(r, a.u, RAIL.y0, 0), i = Math.floor(c[0] / RS), j = Math.floor(c[2] / RS); if (a.far > 24 || !vis.some(v => v.s.i === i && v.s.j === j)) continue;
    const med = r.kind === 'surgical', coat = med ? WHITE : YELLOW, X = r.ax ? [0, 0, 1] : [1, 0, 0], Z = r.ax ? [-1, 0, 0] : [0, 0, 1]; quat(X, UP, Z, Q);
    const down = (y, v = 0, u = 0) => add(add([c[0], y, c[2]], X, u), Z, v);
    part(BOX, down(RAIL.y0 - .04), Q, .17, .045, .11, coat); for (const s of [-1, 1]) for (const e of [-1, 1]) part(BOX, down(RAIL.y0 + .045, s * .085, e * .11), Q, .03, .035, .012, DARK); part(BOX, down(RAIL.y0 - .11), Q, .1, .04, .085, DARK); part(BALL, down(RAIL.y0 - .08, .115, .1), Q, .018, .018, .018, a.on ? [.2, .9, .4] : [.12, .12, .12], a.on ? .7 : 0);
    const top = RAIL.y0 - .12, h = top - a.low, S = down(a.low); [[.062, top, top - h * .5, coat], [.046, top - h * .3, top - h * .8, STEEL], [.034, top - h * .7, a.low, STEEL]].forEach(([w, y0, y1, k]) => part(BOX, down((y0 + y1) / 2), Q, w, (y0 - y1) / 2, w, k));
    part(BALL, S, Q, .062, .062, .062, DARK); const out = norm(add([a.tip[0] - S[0], .55, a.tip[2] - S[2]], Z, .15 * r.side)), wrist = add(a.tip, UP, med ? .2 : .16), K = knee(S, wrist, out, L1, L2); limb(S, K, .04, coat, .82); part(BALL, K, Q, .046, .046, .046, DARK); limb(K, wrist, .031, med ? WHITE : STEEL, .8); part(BALL, wrist, Q, .036, .036, .036, DARK);
    const cable = add(add(K, out, .05), UP, .04); limb(add(S, out, .06), cable, .008, DARK); limb(cable, add(wrist, UP, .03), .008, DARK);
    if (med) { // a fan of fine instruments, and a lamp round the wrist
      for (let k = 0; k < 3; k++) { const g = k * 2.094 + a.tip[0] * 3 + (a.act === 'sew' ? st.t : 0), o = [Math.cos(g) * .055, 0, Math.sin(g) * .055], m = add(add(wrist, o), UP, -.07); limb(wrist, m, .011, STEEL); limb(m, k ? add(add(a.tip, o, .8), UP, .05) : a.tip, .006, k ? STEEL : [.8, .82, .82], .35); }
      part(LIMB, add(wrist, UP, .03), [0, 0, 0, 1], .1, .014, .1, WHITE); for (let k = 0; k < 4; k++) { const g = k * 1.571 + .4; part(BALL, add(wrist, [Math.cos(g) * .07, .014, Math.sin(g) * .07]), Q, .018, .01, .018, a.on ? [.9, .97, 1] : [.2, .2, .2], a.on ? 1 : 0); }
    } else { // a welding torch between two fingers, an eye that turns to whoever comes near, and sometimes a spare part
      limb(wrist, add(a.tip, UP, .05), .017, DARK, .8); limb(add(a.tip, UP, .06), a.tip, .009, [.7, .5, .25], .6); const g = a.carry ? .05 : .075; for (const s of [-1, 1]) { const m = add(add(wrist, X, s * g), UP, -.05); limb(wrist, m, .012, STEEL); limb(m, add(add(a.tip, X, s * (a.carry ? .07 : .035)), UP, .015), .01, STEEL, .6); }
      if (a.carry) { part(BOX, add(a.tip, UP, -.055), Q, .085, .06, .075, ORANGE); part(BALL, add(add(a.tip, UP, -.055), Z, .07), Q, .03, .03, .02, DARK); }
      if (a.heat) { const k = .014 + .012 * Math.random(); part(BALL, a.tip, Q, k, k, k, [.75, .9, 1], 1); }
    }
    const head = add(add(wrist, out, .06), UP, .07), to = a.eye > .5 ? norm([cam.x - head[0], cam.y - head[1], cam.z - head[2]]) : norm(add(a.tip, head, -1)); part(BALL, head, Q, .042, .042, .042, DARK); part(BALL, add(head, to, .028), Q, .024, .024, .024, a.on ? a.eye > .5 ? [1, .45, .12] : [.35, .8, 1] : [.1, .1, .1], a.on ? .8 : 0);
  }
}
// Its arc, or the lamp over the table, is the one moving light of the room: see headlamp() in bots.js.
export function armLamp(out, o) {
  let a = null; for (const b of arms.values()) if (b.on && b.far < 11 && (b.heat || b.r.kind === 'surgical') && (!a || b.far < a.far)) a = b; if (!a) return null; const p = a.tip, k = Math.min(1, (11 - a.far) / 3), arc = a.heat, f = arc ? .55 + .45 * Math.random() : 1;
  out.set(arc ? [p[0], p[1] + .12, p[2], 1, 0, 1, 0, 0, 13 * k * f, 19 * k * f, 28 * k * f, 0] : [p[0], p[1] + .3, p[2], 1, 0, -1, 0, 0, 7 * k, 7.6 * k, 8 * k, 0], o); return { x: p[0], z: p[2], yaw: 0, head: 0 };
}
// A bullet hits it like any other machine.
extra.push((o, d, best) => { for (const a of arms.values()) { const c = at(a.r, a.u, a.low, 0), S = add(a.tip, [0, .16, 0]); for (const m of [c, S]) { const v = add(m, o, -1), t = v[0] * d[0] + v[1] * d[1] + v[2] * d[2], w = v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - t * t; if (t > 0 && t < best && w < .006) { const p = add(o, d, t - .06); return { t: t - .06, p, n: norm(add(p, m, -1)), local: [0, 1, 0], surface: SURF.metal, colour: [.6, .5, .3], at: { creature: a }, shape: null, room: null }; } } } return null; });

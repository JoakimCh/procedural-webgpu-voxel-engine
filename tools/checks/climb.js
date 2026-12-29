// Ladders and stairs, up and down again, through the hole between two decks: you must arrive, without a jump in where you are and without a loading pause.
import { E, cam, keys, deck, st, S, calm, put, visit, settle } from './kit.js';
import { climbsAt, holesAt, PATHS, local } from '../../js/deck.js';
async function climb(kind, list, count) {
  calm(); const bad = []; let n = 0; for (let e = 0; e < count; e++) { const [d, i, j] = list[Math.floor(e * list.length / count)]; await visit(d, i, j); for (const up of [true, false]) {
    const c = climbsAt(i, j).find(c => c.up === up && c.kind === kind); n++; if (!c) { bad.push([d, i, j, 'nothing to climb']); continue; } const P = PATHS[kind], A = c.at, f = local(A, ...(up ? P[0] : P.at(-1))), g = local(A, ...(up ? P[1] : P.at(-2))), abs = () => [cam.x, deck.d * 4 + cam.y, cam.z], fx = g[0] - f[0], fz = g[1] - f[1], l = Math.hypot(fx, fz), from = deck.d;
    put(i * 6 + f[0] - fx / l * .5, j * 6 + f[1] - fz / l * .5, Math.atan2(fx, -fz)); keys.KeyW = 1; let last = abs(), jump = 0, wait = 0; for (let k = 0; k < 900 && (k < 20 || E.climbing() || deck.d === from); k++) { E.simulate(1 / 60); st.frame++; const now = abs(); jump = Math.max(jump, Math.hypot(...now.map((v, q) => v - last[q]))); last = now; if (E.travel.busy) wait++; while (E.travel.busy) await new Promise(r => setTimeout(r, 30)); } keys.KeyW = 0; for (let k = 0; k < 20; k++) E.simulate(1 / 60);
    if (deck.d !== from + (up ? 1 : -1) || E.solid(cam.x, 1, cam.z)) bad.push([d, i, j, up ? 'up' : 'down', deck.d, +cam.y.toFixed(2)]); if (jump > .2 || wait) bad.push([d, i, j, up ? 'up' : 'down', 'jump', +jump.toFixed(2), 'wait', wait]); await settle();  } } return { ok: n > 0 && !bad.length, climbs: n, bad };
}
// Stand by an opening and look through it: the room on the other deck has to be loaded and drawn, and its light must reach here. Leaves the picture.
async function look(kind, up) {
  calm(); const list = kind === 'stairs' ? S().shafts.filter(q => q.type === 'stairs' && q.to > q.from && !q.blocked.includes(q.from) && !q.blocked.includes(q.to - 1)).map(q => [up ? q.from : q.to, q.x, q.z]) : S().ladders.map(l => [up ? l.d : l.d + 1, l.x, l.z]);
  const [d, i, j] = list[0]; await visit(d, i, j); const c = climbsAt(i, j).find(c => c.up === up), h = holesAt(i, j).find(h => h.up === up && !h.inner), mx = (h.x0 + h.x1) / 2, mz = (h.z0 + h.z1) / 2, dx = 3 - mx, dz = 3 - mz, l = Math.hypot(dx, dz), far = up ? 1.5 : 1.3, x = mx + dx / l * far, z = mz + dz / l * far;
  put(i * 6 + x, j * 6 + z, Math.atan2(mx - x, z - mz), up ? .9 : -.85); await settle(); return { ok: !!c && E.vis.some(v => v.s.d === d + (up ? 1 : -1)), at: [d, i, j], drawn: E.vis.length, beyond: E.vis.filter(v => v.s.d !== d).length };
}
export const checks = {
  stairsup: () => look('stairs', true), stairsdown: () => look('stairs', false), ladderup: () => look('ladder', true), ladderdown: () => look('ladder', false),
  ladders: () => climb('ladder', S().ladders.map(l => [l.d, l.x, l.z]), 4),
  stairs: () => climb('stairs', S().shafts.filter(q => q.type === 'stairs').flatMap(q => Array.from({ length: q.to - q.from }, (_, k) => k + q.from).filter(d => !q.blocked.includes(d)).map(d => [d, q.x, q.z])), 4),
};

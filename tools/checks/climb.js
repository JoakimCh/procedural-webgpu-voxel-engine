// Ladders and stairs, up and down again, through the deck change in the middle.
import { E, cam, keys, deck, st, S, calm, put, visit } from './kit.js';
import { climbsAt, PATHS, local, anchor } from '../../js/deck.js';
async function climb(kind, list, count) {
  calm(); const bad = []; let n = 0; for (let e = 0; e < count; e++) { const [d, i, j] = list[Math.floor(e * list.length / count)]; await visit(d, i, j); for (const up of [true, false]) {
    const c = climbsAt(i, j).find(c => c.up === up && c.kind === kind); n++; if (!c) { bad.push([d, i, j, 'nothing to climb']); continue; } const P = PATHS[kind], A = anchor(i, j, c.wall), f = local(A, ...(up ? P[0] : P.at(-1))), g = local(A, ...(up ? P[1] : P.at(-2))), fx = g[0] - f[0], fz = g[1] - f[1], l = Math.hypot(fx, fz), from = deck.d;
    put(i * 6 + f[0] - fx / l * .5, j * 6 + f[1] - fz / l * .5, Math.atan2(fx, -fz)); keys.KeyW = 1; for (let k = 0; k < 900 && (k < 20 || E.climbing() || deck.d === from); k++) { E.simulate(1 / 60); st.frame++; while (E.travel.busy) await new Promise(r => setTimeout(r, 30)); } keys.KeyW = 0; for (let k = 0; k < 20; k++) E.simulate(1 / 60);
    if (deck.d !== from + (up ? 1 : -1) || E.solid(cam.x, 1, cam.z)) bad.push([d, i, j, up ? 'up' : 'down', deck.d]); } } return { ok: n > 0 && !bad.length, climbs: n, bad };
}
export const checks = {
  ladders: () => climb('ladder', S().ladders.map(l => [l.d, l.x, l.z]), 4),
  stairs: () => climb('stairs', S().shafts.filter(q => q.type === 'stairs').flatMap(q => Array.from({ length: q.to - q.from }, (_, k) => k + q.from).filter(d => !q.blocked.includes(d)).map(d => [d, q.x, q.z])), 4),
};

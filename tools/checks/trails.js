// The strips on the floor, followed from a lift to the room they promise, and pictures of them, their boards and the section colours.
import { S, calm, put, visit, settle } from './kit.js';
import { deck, trailsAt, roomAt } from '../../js/deck.js';
import { TRAILS, sidesOf } from '../../js/trails.js';
const STEP = [[-1, 0], [1, 0], [0, -1], [0, 1]], face = (u, v) => Math.atan2(u, -v);
async function where() { // the first landing where a strip starts: its cell, and the wall the lift is behind
  calm(); for (let d = 0; d < S().D; d++) { const s0 = S().shafts.find(s => d >= s.from && d <= s.to); await visit(d, s0.x, s0.z); for (const s of S().shafts) if (d >= s.from && d <= s.to) for (let e = 0; e < 4; e++) { const i = s.x + STEP[e][0], j = s.z + STEP[e][1]; if (TRAILS.some((_, k) => sidesOf(trailsAt(i, j), k) >> (e ^ 1) & 1)) return { i, j, from: e ^ 1 }; } }
}
export const checks = {
  async follow() {
    const q = await where(); if (!q) return { ok: false, why: 'no strips on this ship' }; const out = [];
    TRAILS.forEach(({ type }, k) => { if (!(sidesOf(trailsAt(q.i, q.j), k) >> q.from & 1)) return; let end = null; const had = new Set([q.i + ',' + q.j]), Q = [[q.i, q.j, 0]]; for (const [a, b, m] of Q) for (let e = 0; e < 4; e++) if (sidesOf(trailsAt(a, b), k) >> e & 1) { const u = a + STEP[e][0], v = b + STEP[e][1], r = roomAt(u, v); if (r?.type === type) end ??= m + 1; else if (r?.type === 'corridor' && !had.has(u + ',' + v)) { had.add(u + ',' + v); Q.push([u, v, m + 1]); } } out.push({ type, metres: end && end * 6 }); });
    return { ok: out.length > 0 && out.every(o => o.metres), deck: deck.d, out };
  },
  async look() { const q = await where(), s = trailsAt(q.i, q.j), e = [0, 1, 2, 3].find(e => e !== q.from && TRAILS.some((_, k) => sidesOf(s, k) >> e & 1)) ?? 1, [u, v] = STEP[e]; await visit(deck.d, q.i, q.j); put(q.i * 6 + 3 - u, q.j * 6 + 3 - v, face(u, v), -.28); await settle(24); return { ok: true, at: [q.i, q.j, deck.d] }; },
  async board() { const s = S().signs.find(s => s.kind === 'follow'), [u, v] = STEP[s.k]; calm(); await visit(s.d, s.x, s.z); put(s.x * 6 + 3 - u * .6, s.z * 6 + 3 - v * .6, face(u, v), .08); await settle(24); return { ok: true, at: [s.x, s.z, s.d] }; },
  async door() { const d = S().signs.find(s => s.kind === 'follow').d, s = S().signs.find(s => s.kind === 'door' && s.section === 'medical' && s.d === d && s.rows[0].t !== 'CORRIDOR'), [u, v] = STEP[s.k]; calm(); await visit(s.d, s.x, s.z); put(s.x * 6 + 3 - u * 1.2, s.z * 6 + 3 - v * 1.2, face(u, v), 0); await settle(24); return { ok: true, at: [s.x, s.z, s.d] }; },
};

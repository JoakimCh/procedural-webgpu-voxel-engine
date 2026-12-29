// What hangs on the corridor walls by plan (js/wallgear.js), and the names at the tram stops: a picture of each, to be read from where one stands.
import { cam, st, S, pass, calm, put, visit, settle } from './kit.js';
const OUT = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const piece = (kind, ok = () => true, lit = true) => async () => { calm(); st.flash = !lit; const f = S().fittings.items.find(f => f.piece === kind && (!lit || S().rooms[f.room].lamps === 'on') && ok(f)); if (!f) return { ok: false, why: 'none' }; const [u, v] = OUT[f.q]; await visit(f.d, f.i, f.j); put(f.x + u * 1.9 + v * .5, f.z + v * 1.9 + u * .5, Math.atan2(-u, v), -.06); await settle(4); return { ok: true, at: [f.i, f.j, f.d], live: f.live, whole: f.whole, lamp: st.lamps }; };
export const checks = {
  junction: piece('junction', f => f.whole), board: piece('board', f => f.whole), broken: piece('junction', f => !f.whole, false), emergency: piece('emergency'),
  async warning() { calm(); const s = S().signs.find(s => s.kind === 'danger' && /VOLTAGE/.test(s.rows[1].t)), n = [[-1, 0], [1, 0], [0, -1], [0, 1]][s.k]; await visit(s.d, s.x, s.z); st.flash = true; put(s.x * 6 + 3 - n[0] * .8, s.z * 6 + 3 - n[1] * .8, Math.atan2(n[0], -n[1]), 0); await settle(4); return { ok: true }; },
  async stop() { calm(); const s = S().signs.filter(s => s.kind === 'tram')[2], n = s.k & 1 ? 1 : -1; await visit(s.d, s.x, s.z); st.flash = true; put(s.x * 6 + 3, s.z * 6 + 3 - n * 1.2, n > 0 ? Math.PI : 0, .22); await settle(4); return { ok: true, rows: s.rows.map(r => r.t) }; },
};

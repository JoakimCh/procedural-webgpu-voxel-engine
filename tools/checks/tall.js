// Tall rooms: what you see from a walkway and from the floor, the way down by ladder, and a fall over the railing. And that no cell of the room
// is missing in sight: every cell in the window, on every deck of the room, has to be loaded.
import { E, cam, keys, deck, st, S, calm, put, visit, settle, pass } from './kit.js';
import { body } from '../../js/body.js';
import { ringOf, listOf } from '../../js/state.js';
const halls = () => S().rooms.filter(r => r.tall > 1);
// Every deck of the room, seen from each of them. Leaves a picture from the highest walkway.
async function see(type) {
  calm(); const r = halls().find(r => r.type === type), bad = [], most = []; if (!r) return { ok: false, none: type };
  for (let d = r.d; d < r.d + r.tall; d++) { await visit(d, r.x + 1, r.z); put((r.x + 1) * 6 + 3, r.z * 6 + .85, 2.4, d === r.d ? .4 : -.4); await settle(); const { i0, j0 } = E.grid; let n = 0;
    for (let e = r.d; e < r.d + r.tall; e++) for (let i = Math.max(r.x, i0); i < Math.min(r.x + r.w, i0 + 7); i++) for (let j = Math.max(r.z, j0); j < Math.min(r.z + r.h, j0 + 5); j++) { const s = listOf(e - deck.d)?.[ringOf(i, j)]; n++; if (!s || s.i !== i || s.j !== j || s.d !== e || !s.ready) bad.push([d, 'misses', e, i, j]); }
    const other = E.vis.filter(v => v.s.d !== d).length; if (!other) bad.push([d, 'sees one deck only']); most.push([n, E.vis.length, other]); }
  return { ok: !bad.length, cells_drawn_other: most, bad: bad.slice(0, 9) };
}
// Walk against the railing: it holds. Then jump over it: you land on the floor below, alive and not stuck.
async function fall() {
  calm(); const bad = []; let n = 0; for (const r of halls().filter((_, k) => k % 5 === 0)) { const d = r.d + 1, i = r.x + 1, j = r.z; await visit(d, i, j); put(i * 6 + 3, j * 6 + .85, Math.PI); keys.KeyW = 1; await pass(1.5); keys.KeyW = 0; n++; if (deck.d !== d || body.y < .2) { bad.push([r.type, 'the railing let you through']); continue; }
    put(i * 6 + 3, j * 6 + 3); body.air = true; const t = await pass(4, () => deck.d === r.d && !body.air); if (deck.d !== r.d || E.solid(cam.x, 1, cam.z) || t > 3) bad.push([r.type, d, 'landed on', deck.d, +body.y.toFixed(2), t]); }
  return { ok: n > 0 && !bad.length, falls: n, bad };
}
export const checks = { hall: () => see('atrium'), reactor: () => see('reactor'), garden: () => see('garden'), hangar: () => see('hangar'), fall };

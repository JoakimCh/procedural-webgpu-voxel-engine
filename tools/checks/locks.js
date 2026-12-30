// Locked doors, on a ship that has them: start with --ship='{"extra":["locks"]}' (device.mjs) or that as the last argument (check.js).
import { E, cam, S, pass, calm, put, visit, label, press } from './kit.js';
const planned = level => S().doors.filter(q => q.lock && !q.free && (!level || q.lock === level));
// In front of a locked door, in the corridor before it; and the door itself.
async function before(skip = 0) {
  for (const q of planned().slice(skip)) { const A = [q.x, q.z], B = [q.x + 1 - q.ax, q.z + q.ax], own = ([x, z]) => S().rooms[S().room[x + S().L * (z + S().W * q.d)]], [a, b] = [own(A), own(B)], in0 = a?.type === 'corridor'; if (!in0 && b?.type !== 'corridor' || !(in0 ? b : a)?.live) continue;
    await visit(q.d, ...(in0 ? A : B)); await pass(.3); const d = E.doors.find(d => d.has && d.plan === q); if (!d || !E.locked(d)) continue; const x = q.ax ? q.x * 6 + 3 : q.x * 6 + 6.125, z = q.ax ? q.z * 6 + 6.125 : q.z * 6 + 3, s = in0 ? -1 : 1; put(q.ax ? x : x + s * 1.1, q.ax ? z + s * 1.1 : z, q.ax ? (s > 0 ? 0 : Math.PI) : s > 0 ? -Math.PI / 2 : Math.PI / 2); await pass(.3); return { d, q, room: (in0 ? b : a).code }; }
  return null;
}
export const checks = {
  async shut() { calm(); E.cards.clear(); const f = await before(); if (!f) return { ok: false, why: 'no locked door' }; await pass(2); const said = label(); return { ok: f.d.t === 0 && /Locked/.test(said) && !/Unlock/.test(said), said }; },
  async card() { calm(); E.cards.clear(); const f = await before(), c = S().cards.find(c => c.level === f.q.lock); await visit(c.d, c.i, c.j); put(c.x + .6, c.z); await pass(.3); const took = press('Take the'); await pass(.2); const gone = !E.live.some(o => o.k === 'card' && o.level === c.level && Math.hypot(o.x - c.x, o.z - c.z) < 1);
    await visit(c.d, c.i, c.j); await pass(.3); const still = !E.live.some(o => o.k === 'card' && Math.hypot(o.x - c.x, o.z - c.z) < 1); const g = await before(), p = press('Unlock'); await pass(2); return { ok: !!took && gone && still && !!p && g.d.t > .9, took, gone, still, p, open: g.d.t }; },
  async force() { calm(); E.cards.clear(); const f = await before(1); let n = 0; for (; n < 12 && !f.q.free; n++) { E.shoot([cam.x, 1.5, cam.z], f.q.ax ? [.1, 0, Math.sign(f.q.z * 6 + 6.125 - cam.z)] : [Math.sign(f.q.x * 6 + 6.125 - cam.x), 0, .1], { damage: 'blunt', power: .8, far: 1.75 }); await pass(.45); } await pass(2); return { ok: !!f.q.free && f.d.t > .9 && n > 2, blows: n, open: f.d.t, said: label() }; },
  async lost() { calm(); const c = S().cards[0]; await visit(c.d, c.i, c.j); put(c.x + .7, c.z + .3, Math.atan2(-.7, .3), -1); return { ok: true, level: c.level }; },
  async view() { calm(); const f = await before(2); put(cam.x + (f.q.ax ? 0 : (cam.x > f.q.x * 6 + 6 ? 1 : -1)), cam.z + (f.q.ax ? (cam.z > f.q.z * 6 + 6 ? 1 : -1) : 0)); return { ok: true, lock: f.q.lock, room: f.room }; },
};

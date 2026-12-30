// The sounds of the ship: beds that follow the place, chance sounds where there is a reason, and a step per stride. It listens to numbers.
import { E, pause, rooms, visit, pass, hold, calm } from './kit.js';
const beds = () => Object.fromEntries(Object.entries(E.heard.beds).map(([k, v]) => [k, +v.toFixed(3)]));
async function at(r) { await visit(r.d, r.x, r.z); await pass(1); return beds(); }
export const checks = {
  async start() { calm(); E.soundOn(); for (let k = 0; k < 100 && E.soundInfo.made < 20; k++) await pause(100); await pause(1500); return { ok: E.soundInfo.state === 'running' && E.soundInfo.made > 30, state: E.soundInfo.state, made: E.soundInfo.made }; },
  async beds() { const L = E.deck.S.rooms, live = rooms('engines').find(r => r.live) || rooms('reactor').find(r => r.live), far = L.find(r => r.live && r.type === 'cabin'), dead = L.find(r => !r.live && r.w * r.h === 1); const a = live && await at(live), b = await at(far), c = dead && await at(dead); return { ok: (!a || a.deep > b.deep) && b.air > 0 && (!c || c.air === 0 && c.hum === 0), engines: JSON.stringify(a), cabin: JSON.stringify(b), dead: JSON.stringify(c) }; },
  async drip() { const S = E.deck.S, a = S.leaks[0]; if (a === undefined) return { ok: true, why: 'nothing leaks' }; await visit(Math.floor(a / S.L / S.W), a % S.L, Math.floor(a / S.L) % S.W); const n = E.heard.count.drip || 0; await pass(12); const m = (E.heard.count.drip || 0) - n; return { ok: m > 3 && m < 40, drips: m }; },
  async steps() { const r = rooms('corridor').find(r => r.lamps === 'on' && E.passable?.(r.x, r.z, 1, 0) !== false); await visit(r.d, r.x, r.z, Math.PI / 2); const n = E.heard.steps, x = E.cam.x, z = E.cam.z; await hold('KeyW', 2); const m = Math.hypot(E.cam.x - x, E.cam.z - z), k = E.heard.steps - n; return { ok: m < .8 || Math.abs(k - m / .75) < 2.5, metres: +m.toFixed(1), steps: k }; },
};

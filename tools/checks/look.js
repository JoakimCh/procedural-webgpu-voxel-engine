// Close looks at what tends to look wrong, for judging by eye: corners, ducts and pipes at the ceiling, furniture against a wall, rust and moss.
//   node tools/device.mjs pc look high --pictures      then see shots/
import { E, cam, st, S, rooms, calm, visit, put, settle } from './kit.js';
const { live } = E, lit = t => rooms(t).filter(r => r.lamps === 'on' && r.w * r.h < 3), H = (x, z) => E.W.decay(x, z);
async function room(t, n = 0) { calm(); st.flash = false; const l = lit(t), r = l[n % l.length]; await visit(r.d, r.x, r.z); for (const s of E.slots) if (s.lamp) s.lamp.flicker = 0; return r; }
const aim = (p, from, h) => { put(from[0], from[1], Math.atan2(p[0] - from[0], from[1] - p[2]), Math.atan2(p[1] - (h ?? 1.65), Math.hypot(p[0] - from[0], p[2] - from[1]))); };
const done = async o => { await settle(60); return { ok: true, ...o }; };
export const checks = {
  async ceiling() { const r = await room('corridor', 37); aim([r.x * 6 + 2, 3.6, r.z * 6 + 1.6], [r.x * 6 + 3.6, r.z * 6 + 4]); return done(); },
  async corner() { const r = await room('cabin', 5); aim([r.x * 6 + .3, 3.4, r.z * 6 + .3], [r.x * 6 + 2.6, r.z * 6 + 2.6]); return done(); },
  async locker() { for (let n = 0; n < 12; n++) { await room('corridor', n * 17); const o = live.find(o => o.k === 'locker' && Math.hypot(o.x - cam.x, o.z - cam.z) < 5); if (!o) continue; const f = [Math.sin(o.yaw), Math.cos(o.yaw)], s = [f[1], -f[0]], p = [o.x + f[0] * 1.1 + s[0] * 1.2, o.z + f[1] * 1.1 + s[1] * 1.2]; if (E.solid(p[0], 1, p[1])) continue; aim([o.x + s[0] * .3, 1, o.z + s[1] * .3], p); return done(); } return { ok: false }; },
  async rust() { return patch(2); }, async moss() { return patch(1); },
};
// the place on a wall or floor with most of it: decay is [water, moss, rust, stain]
async function patch(k) { let best = null; for (let n = 0; n < 8; n++) { const r = await room('corridor', n * 23); for (let x = 1.6; x < 4.4; x += .3) for (let z = 1.6; z < 4.4; z += .3) { const v = H(r.x * 6 + x, r.z * 6 + z)[k]; if (!best || v > best.v) best = { v, r, x: r.x * 6 + x, z: r.z * 6 + z }; } } const { r } = best; await visit(r.d, r.x, r.z); const w = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => E.raycast([best.x, .8, best.z], [a, 0, b], 3)).filter(Boolean).sort((a, b) => a.t - b.t)[0], n = w.n; aim([w.p[0], .5, w.p[2]], [w.p[0] + n[0] * .7 + n[2] * .3, w.p[2] + n[2] * .7 + n[0] * .3], 1.65); cam.y = .9; await settle(60); return { ok: true, much: +best.v.toFixed(2) }; }

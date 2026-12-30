// The shadow under things that are not in the light's grid (shade in js/props.js). Look at the pictures: node tools/device.mjs all shade --pictures
//   the shadow has to lie under the robot after it has driven for a while, and be part of the floor: no edge, no gap, no flicker
import { E, st, S, visit, put, pass } from './kit.js';
async function under(kind) {
  st.tour = st.animals = false; st.robots = true; st.scale = 1; st.flash = false; let o = null, tries = 0;
  for (const r of S().rooms.filter(r => r.type === 'corridor' && r.lamps === 'on')) { if (o || ++tries > 12) break; await visit(r.d, r.x, r.z); await pass(5, () => o = E.bots.find(b => b.k === kind && b.alive && Math.hypot(b.x - E.cam.x, b.z - E.cam.z) < 12)); }
  if (!o) return { ok: false, why: 'no ' + kind + ' came' };
  const from = [o.x, o.z], run = st.run; st.run = true; await pass(8, () => Math.hypot(o.x - from[0], o.z - from[1]) > 1.5); const went = Math.hypot(o.x - from[0], o.z - from[1]); let at = null;
  for (let k = 0; k < 16 && !at; k++) { const a = o.yaw + 1.2 + k * .39, x = o.x + Math.sin(a) * 1.7, z = o.z + Math.cos(a) * 1.7; if ([.5, 1, 1.6].every(y => !E.solid(x, o.y - .25 + y, z)) && !E.solid((x + o.x) / 2, o.y + 1, (z + o.z) / 2)) at = [x, z]; }
  if (at) { put(at[0], at[1], Math.atan2(o.x - at[0], at[1] - o.z), -.6); for (let k = 0; k < 20; k++) { E.frame(1 / 60); await E.G.qd(); } } st.run = run;
  return { ok: !!at && went > .5, went: +went.toFixed(1), beside: at?.map(v => +v.toFixed(1)) };
}
export const checks = { robot: () => under('robot'), gardener: () => under('gardener') };

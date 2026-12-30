// Washrooms: a stall and a shower can be opened, entered, shut from inside and left again. seen: views for pictures.
import { E, cam, st, S, calm, visit, put, pass, hold, settle, rooms } from './kit.js';
import { act, showAction } from '../../js/action.js';
const label = () => { showAction(); return document.getElementById('hint').hidden ? null : document.getElementById('hintT').textContent; }, press = want => { const l = label(); if (l?.startsWith(want)) act(); return l; };
const { live } = E, facing = o => [Math.sin(o.yaw), Math.cos(o.yaw)];
async function use(k, types) {
  calm(); const out = [];
  for (const r of types.flatMap(rooms).slice(0, 14)) {
    await visit(r.d, r.x, r.z); const o = live.find(o => o.k === k && Math.floor(o.x / 6) === r.x && Math.floor(o.z / 6) === r.z); if (!o) continue; const [u, v] = facing(o), at = d => [o.x + u * d, o.z + v * d], deep = () => (cam.x - o.x) * u + (cam.z - o.z) * v;
    if (E.solid(at(1.35)[0], 1, at(1.35)[1])) continue; o.open = o.t = 0; await pass(.2); const turn = Math.atan2(-u, v); put(...at(1.35), turn); await pass(.3); const said = label(), did = press('Open'); await pass(1.2);
    await hold('KeyW', 2.5, () => deep() < .3); const inside = +deep().toFixed(2); cam.yaw = turn + Math.PI; await pass(.3); press('Close'); await pass(1.2); await hold('KeyW', 1.2); const held = +deep().toFixed(2); press('Open'); await pass(1.2); await hold('KeyW', 2.5, () => deep() > 1.2); const left = +deep().toFixed(2);
    out.push({ room: r.name, said, did, inside, held, left }); if (out.length > 2) break;
  }
  return { ok: out.length > 0 && out.every(q => q.inside < .45 && q.held < .6 && q.left > 1), out };
}
async function view(type, n) { // from the corner where the most of the room is in sight
  calm(); st.flash = false; const l = rooms(type).filter(r => r.lamps === 'on'), r = l[n % l.length]; if (!r) return { ok: false, why: 'none with light' }; await visit(r.d, r.x, r.z); let best = null;
  for (let a = 0; a < 16; a++) for (const s of [1.6, 2.1]) { const x = r.x * 6 + 3 + Math.cos(a * .3927) * s, z = r.z * 6 + 3 + Math.sin(a * .3927) * s; if (E.solid(x, 1.6, z) || E.solid(x, .8, z)) continue; const yaw = Math.atan2(r.x * 6 + 3 - x, z - r.z * 6 - 3); let far = 0; for (const e of [-.6, -.3, 0, .3, .6]) far += Math.min(5, E.raycast([x, 1.7, z], [Math.sin(yaw + e), 0, -Math.cos(yaw + e)], 6)?.t ?? 5); for (const o of live) if (['stall', 'shower', 'toilet'].includes(o.k)) { const [u, v] = facing(o), d = Math.hypot(o.x - x, o.z - z); far += 6 * Math.max(0, ((x - o.x) * u + (z - o.z) * v) / d) * (d > 1.7 ? 1 : 0) * Math.max(0, ((o.x - x) * Math.sin(yaw) - (o.z - z) * Math.cos(yaw)) / d); } if (!best || far > best.far) best = { far, x, z, yaw }; }
  for (const o of live) if (o.k === 'stall' || o.k === 'shower') o.open = o.t = o.id.length & 1; put(best.x, best.z, best.yaw, -.22); await pass(.3); await settle(40); const c = {}; for (const o of live) if (Math.floor(o.x / 6) === r.x && Math.floor(o.z / 6) === r.z) c[o.k] = (c[o.k] || 0) + 1; return { ok: true, room: r.code, c };
}
export const checks = { stall: () => use('stall', ['wc', 'washroom']), shower: () => use('shower', ['washroom', 'changing']), wc: () => view('wc', 3), wc2: () => view('wc', 9), washroom: () => view('washroom', 2), changing: () => view('changing', 0), bath: () => view('bath', 0), senior: () => view('senior', 1) };

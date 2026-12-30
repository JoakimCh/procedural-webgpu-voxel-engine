// Close looks at what tends to look wrong, for judging by eye: corners, things at the ceiling, furniture against a wall, rust and moss.
//   node tools/device.mjs pc look high --pictures      then see shots/. Compare two versions with --dir=OLD
import { E, cam, st, rooms, calm, visit, put, settle } from './kit.js';
const { live } = E, hide = document.createElement('style'); hide.textContent = 'body>*:not(#view){visibility:hidden}';
const lamp = r => E.slots.find(s => s.i === r.x + (r.w >> 1) && s.j === r.z + (r.h >> 1))?.lamp, bright = l => l ? l.r + l.g + l.b : 0;
async function room(t, n) { calm(); st.flash = false; document.head.append(hide); const all = rooms(t).filter(r => r.lamps === 'on'), few = all.filter(r => r.w * r.h < 3), l = few.length && t !== 'garden' ? few : all, r = l[n % l.length]; await visit(r.d, r.x + (r.w >> 1), r.z + (r.h >> 1)); for (const s of E.slots) if (s.lamp) s.lamp.flicker = 0; return { r, x: r.x * 6, z: r.z * 6, l: bright(lamp(r)) }; }
const aim = (p, x, z, y = 1.65) => { put(x, z, Math.atan2(p[0] - x, z - p[2]), Math.atan2(p[1] - y, Math.hypot(p[0] - x, p[2] - z))); };
const done = async o => { await settle(60); return { ok: true, ...o }; };
// Try many rooms, look where find() says, and keep the best lit place: find returns [score, target, camera x, z] or nothing.
async function best(type, step, find) { let b = null; for (let n = 0; n < 14; n++) { const q = await room(type, n * step), f = find(q); if (f) for (const c of f) { const v = c[0] * Math.min(q.l, 6); if (!(b?.v > v) && !E.solid(c[2], 1.65, c[3]) && !E.solid(c[2], .3, c[3])) b = { v, n: n * step, c }; } } if (!b) return { ok: false, why: 'no such place' }; const q = await room(type, b.n); aim(b.c[1], b.c[2], b.c[3], b.c[4]); if (b.c[4]) cam.y = b.c[4]; return done({ score: +b.v.toFixed(2), room: q.r.id }); }
const walls = q => { const L = []; for (let x = 1.7; x < 4.4; x += .4) for (let z = 1.7; z < 4.4; z += .4) for (const d of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const a = [q.x + x, 1.2, q.z + z], h = E.raycast(a, [d[0], 0, d[1]], 2); if (h && h.t > .5 && h.t < 1.3) L.push({ a, h, d }); } return L; };
const upClose = (t, n) => best(t, n, q => walls(q).map(({ h, d }) => [1 - .5 * E.W.decay(h.p[0], h.p[2])[2], [h.p[0] + d[1] * .15, 1.5, h.p[2] + d[0] * .15], h.p[0] - d[0] * .55, h.p[2] - d[1] * .55]));
async function across(t) { calm(); st.flash = false; document.head.append(hide); const r = rooms(t).filter(r => r.lamps === 'on').sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!r) return { ok: false, why: 'none is lit' }; await visit(r.d, r.x, r.z); let b = null; for (let x = 1.2; x < 5; x += .6) for (let z = 1.2; z < 5; z += .6) { const p = [r.x * 6 + x, r.z * 6 + z]; if (!E.solid(p[0], 1.65, p[1]) && !E.solid(p[0], .4, p[1]) && !(b && b[2] < x + z)) b = [...p, x + z]; } aim([(r.x + r.w) * 6 - 1, .8, (r.z + r.h) * 6 - 1], b[0], b[1]); return done({ room: r.id, size: [r.w, r.h] }); }
const patch = k => best('corridor', 23, q => walls(q).map(({ a, h, d }) => [E.W.decay(h.p[0], h.p[2])[k], [h.p[0] + d[1] * .4, .55, h.p[2] + d[0] * .4], a[0], a[2]]));
// Rotten rooms: across the room, and close to the floor or wall where it is worst.
async function rotten(n, near) {
  calm(); st.flash = false; document.head.append(hide); const l = E.deck.S.rooms.filter(r => r.state === 'rotten' && r.lamps === 'on' && ['mess', 'library', 'lounge', 'office', 'briefing', 'school', 'chapel', 'cabins', 'officer', 'senior', 'pantry'].includes(r.type)), r = l[n % l.length]; if (!r) return { ok: false, why: 'none is lit' };
  await visit(r.d, r.x, r.z); let b = null; const X = r.x * 6, Z = r.z * 6; for (let x = 1; x < 5.2; x += .4) for (let z = 1; z < 5.2; z += .4) { if (E.solid(X + x, 1.65, Z + z) || E.solid(X + x, .4, Z + z)) continue; const v = near ? 0 : Math.hypot(x - 3, z - 3); for (const [a, c] of [[0, .9], [.9, 0], [0, -.9], [-.9, 0]]) { if (near && E.solid(X + x + a, .4, Z + z + c)) continue; const w = near ? E.W.decay(X + x + a, Z + z + c)[2] : v; if (!(b?.w >= w)) b = { w, x: X + x, z: Z + z, p: near ? [X + x + a, .25, Z + z + c] : [X + 3, 1, Z + 3] }; } }
  aim(b.p, b.x, b.z); return done({ room: r.code, type: r.type, rot: +r.rot.toFixed(2), rooms: l.length });
}
// A corridor of one part of the ship, down its longest free view; lane: a side corridor.
async function hall(section, lane = false) { calm(); st.flash = false; document.head.append(hide); const all = E.deck.S.rooms.filter(r => r.type === 'corridor' && r.section === section && !!r.lane === lane && r.lamps === 'on' && r.state !== 'burnt'); let b = null; if (!all.length) return { ok: false, why: 'none' };
  for (let n = 0; n < 7; n++) { const r = all[Math.floor(n * all.length / 7)]; await visit(r.d, r.x, r.z); const p = [r.x * 6 + 3, 1.6, r.z * 6 + 3]; for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const h = E.raycast(p, [a, 0, c], 30), t = Math.min(h ? h.t : 30, 22); if (!(b?.t >= t)) b = { t, r, a, c }; } }
  await visit(b.r.d, b.r.x, b.r.z); const x = b.r.x * 6 + 3 - b.a * .8, z = b.r.z * 6 + 3 - b.c * .8; aim([x + b.a * 9, 1.2, z + b.c * 9], x, z); return done({ room: b.r.id, code: b.r.code, metres: +b.t.toFixed(1) }); }
const tops = q => { const out = []; for (let x = .8; x < 5.4; x += .5) for (let z = .8; z < 5.4; z += .5) { const h = E.raycast([q.x + x, 1.3, q.z + z], [0, -1, 0], 2); if (h && h.p[1] > .9 && h.p[1] < 1.15) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out.push([1, h.p, h.p[0] + a * 1.3, h.p[2] + b * 1.3]); } return out; };
// A rack, found as a block of its height, from in front; and a table or counter from close by.
const racks = q => live.filter(o => o.k === 'block' && Math.abs(o.h - 1.85) < .02 && Math.abs(o.x - q.x - 3) < 3 && Math.abs(o.z - q.z - 3) < 3).flatMap(o => { const wide = o.hx > o.hz, s = wide ? Math.sign(q.z + 3 - o.z) : Math.sign(q.x + 3 - o.x); return [[1, [o.x, 1.25, o.z], o.x + (wide ? 0 : s * 1.35), o.z + (wide ? s * 1.35 : 0)]]; });
const close = q => tops(q).map(([v, p, x, z]) => [v, p, p[0] + (x - p[0]) * .75, p[2] + (z - p[2]) * .75]);
// The nth piece with a fixed place of one kind, seen from its front, or up close; what: only those that sell this.
async function piece(name, n = 0, far = 3.4, side = 1.1) { calm(); st.flash = false; document.head.append(hide); const all = E.deck.S.fittings.items.filter(f => f.piece === name && f.live !== false), f = all[n % all.length]; if (!f) return { ok: false, why: 'none' };
  await visit(f.d, f.i, f.j); const [u, v] = [[0, 1], [1, 0], [0, -1], [-1, 0]][f.q], p = [f.x + u * .7, 1.35, f.z + v * .7]; aim(p, f.x + u * far + v * side, f.z + v * far - u * side); return done({ sells: f.sells, at: [f.i, f.j, f.d].join() }); }
export const checks = {
  kiosk: () => piece('kiosk'), kiosk2: () => piece('kiosk', 1), kiosk3: () => piece('kiosk', 4, 2.2, .5), vending: () => piece('vending', 0, 2.2, .7), shop: () => best('shop', 1, racks), shop2: () => best('shop', 3, close),
  ...Object.fromEntries(['engineering', 'cargo', 'living', 'medical', 'life', 'command'].map(k => ['way' + k, () => hall(k)])), side: () => hall('living', true), sidework: () => hall('engineering', true),
  // Small things on shelves and tables (js/things.js), by room.
  kitchen: () => best('kitchen', 1, close), lab: () => best('lab', 1, close), workshop: () => best('workshop', 1, close), office: () => best('officer', 1, close), pharmacy: () => best('pharmacy', 1, racks), store: () => best('storage', 3, racks), parts: () => best('parts', 1, racks),
  rot: () => rotten(0), rot2: () => rotten(3), rot3: () => rotten(7), rotnear: () => rotten(0, true), rotnear2: () => rotten(3, true),
  ceiling: () => best('corridor', 37, q => [[1, [q.x + 1.7, 3.8, q.z + 1.7], q.x + 3.4, q.z + 3.8]]),
  corner: () => best('cabin', 5, q => [[1, [q.x + .3, 3.4, q.z + .3], q.x + 2.6, q.z + 2.6]]),
  locker: () => best('cabin', 7, q => live.filter(o => o.k === 'locker' && o.x > q.x && o.x < q.x + 6 && o.z > q.z && o.z < q.z + 6).flatMap(o => [1, -1].map(e => { const f = [Math.sin(o.yaw), Math.cos(o.yaw)], s = [f[1] * e, -f[0] * e]; return [1, [o.x + s[0] * .35, .9, o.z + s[1] * .35], o.x + f[0] * 1.3 + s[0] * 1.2, o.z + f[1] * 1.3 + s[1] * 1.2]; }))),
  // Under a bench, found as a block of its height; and where a crawlway crosses a corridor, a doorway, and runs on behind the wall.
  bench: () => best('garden', 1, q => live.filter(o => o.k === 'block' && Math.abs(o.h - .46) < .02 && Math.abs(o.x - q.x - q.r.w * 3) < q.r.w * 3 && Math.abs(o.z - q.z - q.r.h * 3) < q.r.h * 3).flatMap(o => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [1, [o.x, .4, o.z], o.x + a * 1.9 + b * .5, o.z + b * 1.9 + a * .5]))),
  crossing: () => best('corridor', 11, q => { const D = E.deck.S, b = D.crawl.cells[q.r.x + D.L * (q.r.z + D.W * q.r.d)] || 0, out = []; for (let k = 0; k < 4; k++) if (b >> k & 1 && E.edgeOpen(q.r.x, q.r.z, k)) { const m = k & 1 ? 5.25 : .75; for (const e of [1, 5]) out.push([1, k < 2 ? [q.x + m, .6, q.z + e] : [q.x + e, .6, q.z + m], ...(k < 2 ? [q.x + 3, q.z + 6 - e * .4 - 1.4] : [q.x + 6 - e * .4 - 1.4, q.z + 3])]); } return out; }),
  // Every material from half a metre away: walls, the plate floor, a blanket.
  paint: () => upClose('corridor', 23), wood: () => upClose('mess', 5), tiles: () => upClose('washroom', 3), concrete: () => upClose('storage', 3),
  steel: () => best('corridor', 23, q => [[Math.min(1, 1.2 - E.W.decay(q.x + 3, q.z + 2.4)[2]), [q.x + 3, .25, q.z + 2.4], q.x + 3, q.z + 3.4, .9]]),
  cloth: () => best('cabin', 5, q => { const out = []; for (let x = .8; x < 5.4; x += .5) for (let z = .8; z < 5.4; z += .5) { const h = E.raycast([q.x + x, 1.3, q.z + z], [0, -1, 0], 2); if (h && h.p[1] > .62 && h.p[1] < .82) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out.push([1, h.p, h.p[0] + a * .8, h.p[2] + b * .8, 1.4]); } return out; }),
  // Furniture: a desk or a table in the officers' rooms and the mess, from standing height.
  desk: () => best('officer', 1, tops), tabletop: () => best('mess', 1, tops), porcelain: () => best('washroom', 3, tops),
  // Large walls and floors from afar, where a pattern that repeats shows: a room of that type, from one corner to the other.
  hangar: () => across('hangar'), farmess: () => across('mess'), fargarden: () => across('garden'), farstore: () => across('storage'), engines: () => across('engines'),
  hallway: () => best('corridor', 31, q => [[0, 1], [1, 0]].map(([a, b]) => { const h = E.raycast([q.x + 3, 1.6, q.z + 3], [a, 0, b], 40); return [Math.min(h ? h.t : 40, 30), [q.x + 3 + a * 9, 1.1, q.z + 3 + b * 9], q.x + 3, q.z + 3]; })),
  rust: () => patch(2), moss: () => patch(1),
};

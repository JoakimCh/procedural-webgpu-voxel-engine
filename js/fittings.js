// WHAT STANDS WHERE BY PLAN: rooms where things work together have fixed places instead of loose furniture. In a bot bay the charging docks,
// the repair stand and the shelves of parts are within reach of an arm on a rail under the ceiling; in a surgery it is the operating table.
// js/world.js builds the pieces, js/railarm.js moves the arm, js/bots.js looks for a free dock.
import { NEXT } from './crawl.js';
export const RAIL = { y0: 3.03, y1: 3.15, wide: .07, v: 4.62 }, STAND = { u: 4.9, top: 1.05, deep: .7 }, TABLE = { v: 4.1, top: 1.15, deep: .7 }, BACK = 5.63;   // metres: v from the front wall, u along it; top: height of what is worked on. The rail hangs below all ducts and pipes
const DOCKS = [7, 7.95, 8.9, 9.85, 10.8], SHELVES = [1, 2.2];
export function fittings(P, rnd) {
  const items = [], rails = [], own = (x, z, d) => P.own(x, z, d), doors = new Set(P.doors.map(q => [q.d, q.x, q.z, q.ax].join())), doorAt = (x, z, d, k) => doors.has([d, x - (k === 0), z - (k === 2), k >> 1].join());
  const ways = (r, k) => { let n = 0; for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) if (own(x, z, r.d) === own(r.x, r.z, r.d) && P.rooms[own(x + NEXT[k][0], z + NEXT[k][1], r.d)]?.type === 'corridor') n++; return n; };
  const works = kind => rails.some(q => q.kind === kind && !q.stuck && P.rooms[q.room].live);       // the first of each kind is one that still moves
  // u, v to metres on the deck. k: the front wall, as the room sees it. flip: u counts from the other end.
  const place = (r, k, flip) => { const along = k < 2 ? 2 : 0, len = 6 * (along ? r.h : r.w); return { along, len, u: a => (along ? r.z : r.x) * 6 + (flip ? len - a : a), v: b => (along ? r.x : r.z) * 6 + (k & 1 ? 6 - b : b), q: [3, 1, 2, 0][k] }; };   // q: quarter turns of a piece that faces the front wall
  const spot = (F, a, b) => F.along ? [F.v(b), F.u(a)] : [F.u(a), F.v(b)], put = (r, F, piece, a, b, more = {}) => { const [x, z] = spot(F, a, b); items.push({ d: r.d, i: Math.floor(x / 6), j: Math.floor(z / 6), x, z, q: F.q, piece, room: r.id, ...more }); return [x, z]; };
  for (const r of P.rooms) {
    if (r.type === 'bots' && r.w * r.h === 2) {
      const sides = r.w === 2 ? [2, 3] : [0, 1], h = P.crawl.hatches.find(h => h.room === r.id), k = h ? h.k ^ 1 : sides.sort((a, b) => ways(r, b) - ways(r, a))[0], cells = [0, 1].map(e => r.w === 2 ? [r.x + e, r.z] : [r.x, r.z + e]);
      const at = h ? cells.findIndex(([x, z]) => x === h.i - NEXT[k][0] && z === h.j - NEXT[k][1]) : 1, F = place(r, k, at === 0), back = e => { const [x, z] = cells[at === 0 ? 1 - e : e]; return doorAt(x, z, r.d, k ^ 1); };      // the hatch leads to the docks
      const shelves = SHELVES.filter(u => !back(0) || Math.abs(u - 3) > 1.6).map(u => put(r, F, 'spares', u, BACK)), docks = DOCKS.filter(u => !back(1) || Math.abs(u - 9) > 1.2).map((u, n, all) => { const free = n === all.length >> 1 || rnd() < .3, bot = free ? null : rnd() < .65 ? 'robot' : 'gardener'; const [x, z] = put(r, F, 'dock', u, BACK, { bot, whole: rnd() < .6 }); return { x, z, q: F.q, bot }; });
      put(r, F, 'stand', STAND.u, RAIL.v + STAND.deep / 2, { bot: 'robot' }); rails.push({ d: r.d, room: r.id, kind: 'repair', ax: F.along, a: Math.min(F.u(.8), F.u(F.len - .8)), b: Math.max(F.u(.8), F.u(F.len - .8)), at: F.v(RAIL.v), side: k & 1 ? -1 : 1, bench: F.u(STAND.u), top: STAND.top, docks, shelves: shelves.map(([x, z]) => F.along ? z : x), back: F.v(BACK), stuck: rnd() < .15 && works('repair') });
    } else if (r.type === 'surgery' && r.w * r.h === 1) {
      const door = [0, 1, 2, 3].filter(k => doorAt(r.x, r.z, r.d, k)), k = door.find(k => !doorAt(r.x, r.z, r.d, k ^ 1)) ?? [0, 1, 2, 3].find(k => !doorAt(r.x, r.z, r.d, k ^ 1)), F = place(r, k, false), robot = r.live && !works('surgical') || rnd() < .6;
      put(r, F, 'optable', 3, TABLE.v + TABLE.deep / 2, { lamp: !robot }); if (robot) rails.push({ d: r.d, room: r.id, kind: 'surgical', ax: F.along, a: F.u(.9), b: F.u(5.1), at: F.v(TABLE.v), side: k & 1 ? -1 : 1, bench: F.u(3), top: TABLE.top, docks: [], shelves: [], back: F.v(BACK), stuck: rnd() < .15 && works('surgical') });
    }
  }
  // Kiosks stand in the great halls with their back to the middle line, so people pass on both sides. One that would stand on a ladder's opening
  // moves to the nearest free place. At a tram stop there is only space for a machine; those in corridors find theirs in wallgear.js.
  const laddered = (x, z, d) => P.ladders.some(l => l.x === x && l.z === z && (l.d === d || l.d === d - 1)), stands = [];
  for (const k of P.kiosks) { const r = P.rooms[k.room], more = { sells: k.sells, live: r.live };
    if (r.type === 'atrium') { const cells = []; for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) for (const s of [1, -1]) if (own(x, z + s, r.d) === r.id && !laddered(x, z, r.d) && !stands.some(q => q.d === r.d && Math.abs(q.x - x) < 2)) cells.push({ x, z, s, far: Math.hypot(x - k.x, z - k.z) }); const c = cells.sort((a, b) => a.far - b.far)[0]; k.kind = c ? 'stand' : 'none'; if (!c) continue;
      k.x = c.x; k.z = c.z; stands.push({ x: c.x, z: c.z, d: r.d }); items.push({ d: r.d, i: c.x, j: c.z, x: c.x * 6 + 1.5, z: c.z * 6 + (c.s > 0 ? 5.7 : .3), q: c.s > 0 ? 2 : 0, piece: 'kiosk', room: r.id, ...more }); }
    else if (r.type === 'station') { const u = [0, 1, 2, 3].find(k => { const n = P.rooms[own(r.x + NEXT[k][0], r.z + NEXT[k][1], r.d)]; return n?.type !== 'tram' && n?.type !== 'station'; }) ?? 0; k.kind = 'machine'; put(r, place(r, u ^ 1, false), 'vending', .95, BACK, more); }
    else k.kind = 'machine'; }
  return { items, rails };
}

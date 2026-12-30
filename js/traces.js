// WHAT THE PEOPLE LEFT BEHIND. Nobody knows what happened to them, but the ship remembers a little: who lived where, that some of them
// made for the escape pods and dropped things on the way, and that others stayed on in a few rooms and counted the days. It is part of the plan, so
// a note that names a place is always right, and it leads there. It gives:
//   P.traces   things lost on the way: { d, i, j, x, z, yaw, what }, what is one of THINGS (things.js) or 'case', an object
//   r.names    the family name and first names of whoever had a cabin        r.camp   its number, for a room people stayed on in; r.vigil: the last of them
//   labels     for signs.js: name plates, paper notes and what was painted on the walls
import { NEXT } from './crawl.js';
import { DOOR } from './ship.js';
import { codeAt, routes } from './signs.js';

const FAMILY = 'Okoro Lindqvist Tanaka Moreau Vargas Haddad Novak Byrne Castellano Mwangi Petrov Sandoval Iyer Kowalska Nakamura Adeyemi Falk Rahimi Santos Whitlock Berg Chukwu Delacroix Ferreira Ghosh Hartmann Ibrahim Jansen Kaur Larsen Mensah Oliveira Park Quist Rossi Sato Thorne Ueda Voss Weiss Yilmaz Zhang'.split(' ');
const FIRST = 'Ama Kofi Liv Jonas Yuki Ren Elise Marc Rosa Diego Leila Omar Petra Ivan Nora Sean Gia Luca Wanjiru Tom Vera Oleg Ines Pilar Anil Maya Ewa Jan Hana Kenji Tola Femi Astrid Nils Dara Cyrus Bea Rui Alice Hugh'.split(' ');
const HOMES = { cabin: 2, cabins: 4, officer: 1, senior: 1, captain: 1 }, CAMPS = ['shelter', 'chapel', 'garden', 'school', 'hangar', 'cinema', 'gym'], LOST = ['case', 'case', 'case', 'shoes', 'toy', 'papers', 'towels', 'books', 'mug', 'radio', 'lantern', 'bottles', 'photo'];
const up = t => t.toUpperCase();

export function traces(P, rnd) {
  const { L, W, rooms, at, own } = P, lost = [], pick = a => a[Math.floor(rnd() * a.length)], label = (kind, x, z, d, k, y, u, rows, what, more) => P.labels.push({ kind, x, z, d, k, rows, what, more: { y, u, big: .06, room3: .56, ...more } });
  const name = r => up(r.kind || P.types[r.type].name), code = r => r.code || codeAt(P, r.x, r.z, r.d), split = a => [a % L, Math.floor(a / L) % W, Math.floor(a / L / W)];
  // the doors between a corridor and room r: the corridor cell and its wall
  const doors = new Map(); for (const q of P.doors) if (q.t === DOOR) { const A = [q.x, q.z], B = [q.x + 1 - q.ax, q.z + q.ax]; for (const [me, it, k] of [[A, B, q.ax ? 3 : 1], [B, A, q.ax ? 2 : 0]]) if (rooms[own(...me, q.d)]?.type === 'corridor') { const r = own(...it, q.d); (doors.get(r) || doors.set(r, []).get(r)).push({ x: me[0], z: me[1], d: q.d, k }); } }

  // Those who stayed: a few rooms with beds on the floor, and on the wall the day they had counted to.
  const camps = []; for (const t of CAMPS) { const r = rooms.find(r => r.type === t && doors.has(r.id) && r.state !== 'flooded' && r.state !== 'burnt'); if (!r || camps.length > 3) continue; r.camp = camps.push(r); }
  if (camps.length) camps.at(-1).vigil = true;   // there a lantern still burns
  const SAID = [['STILL NO SIGNAL'], ['WE HEAR THEM IN THE DUCTS'], ['THE LIGHTS ANSWER US'], ['TOMORROW WE TRY THE BRIDGE']]; let day = 20;
  for (const r of camps) { day += 9 + Math.floor(rnd() * 40); r.days = day; let done = false; for (let x = r.x; x < r.x + r.w && !done; x++) for (let z = r.z; z < r.z + r.h && !done; z++) for (let k = 0; k < 4 && !done; k++) { const [u, v] = NEXT[k], o = own(x + u, z + v, r.d); if (o < 0 || o === r.id || P.ladders.some(l => l.x === x && l.z === z && l.wall === k && (l.d === r.d || l.d === r.d - 1)) || P.doors.some(q => q.d === r.d && q.ax === k >> 1 && q.x === x - (k === 0) && q.z === z - (k === 2))) continue; done = true; label('scrawl', x, z, r.d, k, 2.35, 3, [{ t: `DAY ${day}`, s: 1.6 }, ...SAID[r.camp - 1].map(t => ({ t }))].map(q => ({ ...q, ...(['shelter', 'garden', 'hangar'].includes(r.type) ? {} : { ink: 'dark' }) })), 'On the wall: ', { big: .13, room3: 3 }); } }

  // Who lived where, on a plate beside the door; and what they told each other.
  for (const r of rooms) { const n = HOMES[r.type]; if (!n) continue; const F = pick(FAMILY), who = []; for (let k = 0; k < n; k++) { const a = pick(FIRST); if (!who.includes(a)) who.push(a); } r.names = [F, ...who]; const q = doors.get(r.id)?.[0]; if (!q) continue;
    label('name', q.x, q.z, q.d, q.k, 1.65, 4.2, [{ t: up(F) }, { t: up(who.join(', ')), s: .62 }], 'Name plate: ', { min: .34 }); if (rnd() > .3) continue;
    const c = camps.length && pick(camps), me = up(who[0]), you = up(who[1] || pick(FIRST)), pod = rooms.find(q => q.type === 'pods' && q.d === r.d) || rooms.find(q => q.type === 'pods');
    const N = [[`BACK SOON. ${me}`], ['PLEASE WATER', 'THE PLANTS', me], [`${you}, DO NOT`, 'DRINK THE WATER', me], ['IT KNOCKED AGAIN', 'LAST NIGHT']]; if (c) N.push([`${you}, WE ARE AT`, name(c), code(c), me], [`${you}, WE ARE AT`, name(c), code(c), me], ['MOVED TO', name(c), code(c)]); if (pod) N.push([`${you}, RUN TO`, 'THE PODS', code(pod), me], ['THE PODS WERE FULL', me]);
    label('note', q.x, q.z, q.d, q.k, 1.55, 1.8, pick(N).map(t => ({ t })), 'Note: ', { big: .04, room3: .4 }); }

  // Lifts and stairs that go nowhere, with the nearest ladder.
  const ladder = (x, z, d, to) => { let b = null, bl = 1e9; for (const l of P.ladders) if (l.d === Math.min(d, to)) { const m = Math.abs(l.x - x) + Math.abs(l.z - z); if (m < bl) { bl = m; b = l; } } return b && codeAt(P, b.x, b.z, d); };
  for (const s of P.shafts) for (let d = s.from; d <= s.to; d++) { const q = doors.get(own(s.x, s.z, d))?.find(q => q.d === d); if (!q) continue; const no = s.type === 'lift' ? s.stuck && ['LIFT IS DEAD', d < s.to ? d + 1 : d - 1] : s.blocked?.includes(d) ? ['NO WAY UP', d + 1] : s.blocked?.includes(d - 1) ? ['NO WAY DOWN', d - 1] : null; if (!no) continue;
    const l = ladder(s.x, s.z, d, no[1]); label('scrawl', q.x, q.z, d, q.k, 1.72, 1.66, [{ t: no[0] }, ...(l ? [{ t: 'LADDER', s: .8 }, { t: l, s: .8 }] : [])], 'On the wall: ', { big: .14, room3: .92 }); }

  // Those who ran: from some homes to the pods, losing things. Nothing lies in the middle, where people and robots walk.
  if (rooms.some(r => r.type === 'pods')) { const to = routes(P, 'pods'), homes = rooms.filter(r => HOMES[r.type] && doors.has(r.id)), used = new Set(); for (let n = Math.min(homes.length, Math.round(homes.length * .35) + 3); n > 0; n--) { const q = doors.get(pick(homes).id)[0]; let a = at(q.x, q.z, q.d);
    for (let k = 0; k < 60 && to.next[a] >= 0; k++, a = to.next[a]) { const [x, z, d] = split(a); if (rooms[P.cell[a]]?.type !== 'corridor' || used.has(a) || rnd() > .4) continue; used.add(a); for (let e = rnd() < .3 ? 2 : 1, c = Math.floor(rnd() * 4); e > 0; e--, c = (c + 1 + Math.floor(rnd() * 3)) % 4) lost.push({ d, i: x, j: z, x: x * 6 + (c & 1 ? 4 : 2) + .3 * (rnd() - .5), z: z * 6 + (c >> 1 ? 4 : 2) + .3 * (rnd() - .5), yaw: Math.floor(rnd() * 4), what: pick(LOST) }); } } }
  P.traces = lost; P.camps = camps.map(r => ({ room: r.id, day: r.days }));
}

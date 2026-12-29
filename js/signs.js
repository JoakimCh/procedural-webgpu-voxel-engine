import { deckLetter } from './ship.js';
// FINDING YOUR WAY: a location code for every spot, and the signs a crew would have put up.
// Code: deck, frame (6 m steps from the bow), side and lane from the middle. D 14 P2 = deck D, frame 14, port side, second lane.
export const codeAt = (P, x, z, d) => `${deckLetter(d, P.D)} ${P.L - x} ${z < P.W / 2 ? 'P' + (P.W / 2 - z) : 'S' + (z - P.W / 2 + 1)}`;
export const codeOf = (P, r) => { const x = r.x + r.w - 1; return r.z < P.W / 2 && r.z + r.h > P.W / 2 ? codeAt(P, x, P.W / 2, r.d).replace(/S1$/, 'C') : codeAt(P, x, r.z < P.W / 2 ? r.z + r.h - 1 : r.z, r.d); };
export const PLACES = [['Bridge', 'bridge'], ['Sickbay', 'sickbay'], ['Mess hall', 'mess'], ['Lift', 'lift'], ['Escape pods', 'pods'], ['Tram', 'station'], ['Hangar', 'hangar'], ['Engines', 'engines'], ['Garden', 'garden'], ['Atrium', 'atrium'], ['School', 'school'], ['Cryo hall', 'cryo'], ['Storm shelter', 'shelter']];

// The way on foot from every cell to the nearest of some rooms: next cell and metres left. Never through hatches or the tram tunnel if there is any other way.
export function routes(P, type) {
  const { L, W, D, rooms, cell, at } = P, N = cell.length, dist = new Float64Array(N).fill(1e9), next = new Int32Array(N).fill(-1), cells = new Int32Array(N), Q = [], open = P.walls ||= new Set(P.doors.filter(d => d.t !== 'hatch' && d.t !== 'gallery').map(d => at(d.x, d.z, d.d) * 2 + d.ax));
  const cost = rooms.map(r => ({ corridor: 1, atrium: 1, station: 1, tram: 60, lift: 2, stairs: 2 })[r.type] || 6); for (const r of rooms) if (r.type === type) for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) { const a = at(x, z, r.d); dist[a] = 0; (Q[0] ||= []).push(a); }
  for (let c = 0; c < Q.length; c++) for (const a of Q[c] || []) { if (dist[a] !== c) continue; const me = cell[a], w = cost[me], x = a % L, z = Math.floor(a / L) % W, d = Math.floor(a / L / W), go = (b, wall) => { const o = cell[b]; if (o < 0 || o !== me && !open.has(wall) || c + w >= dist[b]) return; dist[b] = c + w; next[b] = a; cells[b] = cells[a] + 1; (Q[c + w] ||= []).push(b); };
    if (x + 1 < L) go(a + 1, a * 2); if (x) go(a - 1, (a - 1) * 2); if (z + 1 < W) go(a + L, a * 2 + 1); if (z) go(a - L, (a - L) * 2 + 1); const s = rooms[me].shaft; if (s !== undefined) for (const e of [-1, 1]) if (d + e >= 0 && d + e < D) { const b = a + e * L * W, o = cell[b]; if (o >= 0 && rooms[o].shaft === s && c + 3 < dist[b]) { dist[b] = c + 3; next[b] = a; cells[b] = cells[a] + 1; (Q[c + 3] ||= []).push(b); } } }
  return { next, cells };
}

export function signs(P) {
  const { L, W, D, rooms, cell, at, get } = P, out = [], ways = PLACES.filter(([, t]) => rooms.some(r => r.type === t)).map(([name, type]) => ({ name, type, ...routes(P, type) })), side = (a, b) => b - a === 1 ? 'bow' : b - a === -1 ? 'stern' : b - a === L ? 'starboard' : b - a === -L ? 'port' : b > a ? 'up' : 'down', letter = d => deckLetter(d, D);
  const put = (kind, x, z, d, lines, more) => out.push({ kind, x, z, d, code: codeAt(P, x, z, d), lines, ...more }), zone = (x, d) => P.districts.find(q => q.d === d && x >= q.x0 && x <= q.x1)?.zone;
  for (const r of rooms) if (r.type === 'corridor') { const a = at(r.x, r.z, r.d), arms = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([u, v]) => { const c = get(r.x + u, r.z + v, r.d); return c >= 0 && ['corridor', 'station', 'atrium'].includes(rooms[c].type); }).length;
    if (arms > 2) { const by = {}; for (const w of ways) { if (w.next[a] < 0) continue; let e = a; while (w.next[e] >= 0) e = w.next[e]; const k = side(a, w.next[a]), to = Math.floor(e / L / W); (by[k] ||= []).push({ m: w.cells[a] * 6, type: w.type, text: `${w.name}${to === r.d ? '' : ', deck ' + letter(to)}, ${w.cells[a] * 6} m` }); } const rows = Object.entries(by).map(([k, v]) => ({ to: k, places: v.sort((p, q) => p.m - q.m).map(p => p.text) })); put('direction', r.x, r.z, r.d, rows.map(q => `To ${q.to}: ${q.places.join('; ')}`), { rows }); }
    if ((L - r.x) % 5 === 2) put('emergency', r.x, r.z, r.d, ['Emergency point: extinguisher, first aid, intercom']);
    if ((L - r.x) % 5 === 0) { const w = ways.find(w => w.type === 'pods'); put('frame', r.x, r.z, r.d, [`Wall marking: ${codeAt(P, r.x, r.z, r.d)}`]); if (w && w.next[a] >= 0) put('escape', r.x, r.z, r.d, [`Escape pods to ${side(a, w.next[a])}, ${w.cells[a] * 6} m`], { to: side(a, w.next[a]) }); } }
  for (const q of P.doors) { const ids = [P.own(q.x, q.z, q.d), P.own(q.x + (q.ax ? 0 : 1), q.z + (q.ax ? 1 : 0), q.d)], [a, b] = ids.map(i => rooms[i]); if (q.t === 'bulkhead') { put('bulkhead', q.x, q.z, q.d, [`Bulkhead door: ${zone(q.x + 1, q.d)} towards the bow, ${zone(q.x, q.d)} towards the stern`], { ax: q.ax }); continue; } if (a.type === 'corridor' && b.type === 'corridor') continue; const r = a.type === 'corridor' ? b : b.type === 'corridor' ? a : a.parent === b.id ? a : b, there = r === a; put(q.t === 'hatch' ? 'hatch' : 'door', q.x + (there && !q.ax ? 1 : 0), q.z + (there && q.ax ? 1 : 0), q.d, [`${q.t === 'hatch' ? 'Hatch' : q.t === 'gallery' ? 'Gallery door' : 'Door plate'}: ${r.kind || P.types[r.type].name}, ${r.code}`], { room: r.id, ax: q.ax }); }
  for (const s of P.shafts) for (let d = s.from; d <= s.to; d++) put('directory', s.x, s.z, d, Array.from({ length: s.to - s.from + 1 }, (_, k) => s.to - k).map(e => `Deck ${letter(e)}: ${zone(s.x, e)}${e === d ? ' (you are here)' : ''}`));
  if (P.tram) P.tram.stops.forEach((s, k) => put('tram', s.x, P.tram.z, P.tram.d, [`Tram stop ${s.name}. Line: ${P.tram.stops.map(q => q.name).join(', ')}`]));
  for (const n of P.power.nodes) if (n.kind !== 'fuse' && n.kind !== 'reactor') put('electrical', n.a % L, Math.floor(n.a / L) % W, Math.floor(n.a / L / W), [`Danger label: ${n.name}`], { node: n.id });
  for (const h of P.crawl.hatches) { const r = rooms[h.room], x = Math.min(Math.max(h.x, r.x), r.x + r.w - 1), z = Math.min(Math.max(h.z, r.z), r.z + r.h - 1); put('crawl', x, z, h.d, [`${h.kind === 'bot' ? 'Bot hatch' : 'Crawlway hatch'} ${h.name}`], { ax: h.ax, hatch: h }); }
  for (const g of P.ducts.grilles) put('grille', g.x, g.z, g.d, [`Air grille ${g.name}`], { grille: g });
  return out;
}

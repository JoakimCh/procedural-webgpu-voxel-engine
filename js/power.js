// ELECTRICITY, as a chain: reactor -> main switchboards -> a board per district -> junction boxes along the corridors -> a fuse per room.
// Every part has a place, a label and a parent, so whatever breaks takes exactly what hangs below it.
export const KINDS = { reactor: 'reactor', main: 'main switchboard', board: 'district board', box: 'junction box', fuse: 'fuse' };

export function wire(P, spread) { // spread: see ship.js. Returns the nodes and the cables between them
  const { rooms, L, W, at, get, districts, roomFor } = P, nodes = [], edges = [], middle = r => at(r.x + (r.w >> 1), r.z + (r.h >> 1), r.d), way = (x, z, d) => { const c = get(x, z, d); return c >= 0 && rooms[c].type === 'corridor'; };
  const node = (kind, a, name, room) => { const n = { id: nodes.length, kind, a, name, room, parent: -1, kids: 0 }; nodes.push(n); return n; };
  const hang = (parents, kids, level) => { // each part hangs under the nearest one a level up
    const { dist, up } = spread(parents.map(p => p.a)), load = new Map(), feeder = new Map(), from = new Map(parents.map(p => [p.a, p])); for (const k of kids) { let b = k.a; if (dist[b] > 1e8) continue; while (up[b] >= 0) { load.set(b, (load.get(b) || 0) + 1); b = up[b]; } const p = from.get(b); for (let c = k.a; up[c] >= 0; c = up[c]) feeder.set(c, p.id); k.parent = p.id; k.no = ++p.kids; } for (const [a, n] of load) edges.push({ a, b: up[a], n, level, from: feeder.get(a) }); };
  const source = [node('reactor', middle(rooms.find(r => r.type === 'reactor')), 'Reactor')], mains = rooms.filter(r => r.type === 'switchgear').map((r, k) => node('main', middle(r), 'MS' + (k + 1), r.id)); if (mains.length) hang(source, mains, 0);
  const boards = [], boxes = []; for (const q of districts) { let best = null, near = 1e9; const mx = (q.x0 + q.x1) / 2, own = []; for (let x = q.x0; x <= q.x1; x++) for (let z = 0; z < W; z++) if (way(x, z, q.d) && roomFor(x, z, q.d)) { own.push([x, z]); const s = Math.abs(x - mx) + (z < W / 2 ? 0 : .5); if (s < near) { near = s; best = [x, z]; } } if (!best) continue; boards.push(node('board', at(...best, q.d), 'DB' + (boards.length + 1))); const c = own.filter(([x, z]) => x % 4 === 1 && !way(x, z - 1, q.d) | !way(x, z + 1, q.d) && x % 4 === 1); for (const [x, z] of c.length ? c : [best]) boxes.push(node('box', at(x, z, q.d), '')); }
  // Each board has a second feed from another switchboard, by its own way, so one burnt switchboard does not end the ship
  const second = boards.map(() => ({ far: 1e9 })), feeds = mains.length ? mains : source; hang(feeds, boards, 1); const reach = mains.length > 1 ? mains.map(m => ({ m, ...spread([m.a]) })) : [];
  boards.forEach((b, k) => { for (const s of reach) if (s.m.id !== b.parent && s.dist[b.a] < second[k].far) second[k] = { far: s.dist[b.a], s }; }); for (const s of reach) { const load = new Map(); boards.forEach((b, k) => { if (second[k].s !== s) return; b.spare = s.m.id; let a = b.a; while (s.up[a] >= 0) { load.set(a, (load.get(a) || 0) + 1); a = s.up[a]; } }); for (const [a, n] of load) edges.push({ a, b: s.up[a], n, level: 1, from: s.m.id, spare: true }); }
  hang(boards, boxes, 2); for (const b of boxes) b.name = `JB${boards.find(p => p.id === b.parent)?.name.slice(2)}-${b.no}`;
  const { dist } = P.boxes = spread(boxes.map(b => b.a)), fuses = []; for (const r of rooms) { let a = -1; for (let x = r.x; x < r.x + r.w; x++) for (let z = r.z; z < r.z + r.h; z++) { const b = at(x, z, r.d); if (a < 0 || dist[b] < dist[a]) a = b; } const f = node('fuse', a, '', r.id); f.light = r.type === 'corridor'; fuses.push(f); r.fuse = f.id; }
  hang(boxes, fuses.filter(f => !f.light), 3); const boxAt = new Map(boxes.map(b => [b.a, b])), up = P.boxes.up; for (const f of fuses.filter(f => f.light)) { let b = f.a; while (up[b] >= 0) b = up[b]; const p = boxAt.get(b); f.parent = p.id; f.no = ++p.kids; } for (const f of fuses) f.name = 'F' + f.no; delete P.boxes;
  const batteries = boards.map((b, k) => ({ id: k, a: b.a, name: 'EB' + (k + 1), board: b.id })), rank = Object.keys(KINDS); return { nodes, edges, batteries, order: [...nodes].sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind)) };   // order: always the feeder before what it feeds
}

export function wear(P, rnd) { // what years of damp, fire and age did to it, and which rooms still have power
  const { nodes } = P.power, mains = nodes.filter(n => n.kind === 'main'), age = { box: .05, board: .03, fuse: .06 }; for (const n of nodes) { const r = P.rooms[n.room], old = rnd(); n.fault = n.kind === 'reactor' ? null : r?.state === 'burnt' ? 'burnt' : P.damp[n.a] > .72 ? 'flooded' : old < (n.light ? .02 : age[n.kind] || 0) ? n.kind === 'fuse' ? 'blown' : 'worn out' : null; }
  for (const b of P.power.batteries) b.fault = P.damp[b.a] > .72 ? 'flooded' : rnd() < .3 ? 'flat' : null;
  if (mains.length && mains.every(n => n.fault)) mains[0].fault = null; settle(P);
}
export function settle(P) { // call again after anything was broken or repaired
  for (const n of P.power.order) { const p = P.power.nodes[n.parent]; const q = P.power.nodes[n.spare]; n.onSpare = !!(p && !p.live && q?.live); n.live = !n.fault && (!p || p.live || n.onSpare); n.cause = n.fault ? n.id : n.live ? -1 : p.cause; } const N = P.power.nodes, spare = new Map(P.power.batteries.map(b => [b.board, b]));
  // lamps: on, emergency (dim red, from the district's battery, only where people had to find their way out), or off
  for (const r of P.rooms) { r.live = N[r.fuse].live; let n = N[r.fuse]; while (n && n.kind !== 'board') n = N[n.parent]; const b = spare.get(n?.id); r.battery = b?.id; r.lamps = r.live ? 'on' : b && !b.fault && !['burnt', 'flooded'].includes(r.state) && (['corridor', 'station', 'tram', 'lift', 'stairs', 'pods'].includes(r.type) || r.w * r.h * r.tall >= 4) ? 'emergency' : 'off'; }
}
// Mends one part of a packed plan (deck.js). Returns the rooms and the cells that look different afterwards. The page and the worker both do this, so they agree.
export function mend(S, id) {
  const { L, W, rooms, power, fittings } = S, look = r => r.lamps + r.live, was = rooms.map(look); power.nodes[id].fault = null; settle(S); const cells = new Set(), changed = rooms.filter((r, k) => look(r) !== was[k]);
  for (const r of changed) for (let d = r.d; d < r.d + r.tall; d++) for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) cells.add(x + L * (z + W * d));
  for (const f of fittings.items) { const n = power.nodes[f.node], live = n ? n.live : f.piece === 'emergency' ? rooms[f.room].lamps !== 'off' : f.live, whole = n ? !n.fault : f.whole; if (live !== f.live || whole !== f.whole) { f.live = live; f.whole = whole; cells.add(f.i + L * (f.j + W * f.d)); } }
  return { rooms: changed, cells: [...cells] };
}

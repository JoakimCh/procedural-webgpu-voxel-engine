// FLOOR STRIPS: painted lines to follow, as in a hospital. Each leads from every lift and stairway near it to one kind of room, along the
// shortest way on foot. Planned here, so the strips in the ship and on the maps are the same and always end where they say.
import { routes } from './signs.js';

// Rooms that are entered from a corridor; pharmacy and quarantine lie behind sickbay. One lane each, always at the same place in a corridor. ink: the colour of its name on the boards (plates.js).
export const TRAILS = [
  { type: 'surgery', ink: 'red', paint: [.74, .16, .12] }, { type: 'sickbay', ink: 'blue', paint: [.2, .48, .74] }, { type: 'lab', ink: 'green', paint: [.24, .62, .34] }, { type: 'morgue', ink: 'yellow', paint: [.84, .66, .14] },
];
export const LANE_W = .09, laneAt = k => 3 + (k - (TRAILS.length - 1) / 2) * .14, FAR = 18;       // metres within the cell; FAR: cells, the longest way worth a line
// The sides of the cell that strip k runs to: bit 0 low x, 1 high x, 2 low z, 3 high z.
export const sidesOf = (bits, k) => bits >> k * 4 & 15;

export function trails(P) {
  const { L, W, D, rooms, cell, at } = P, bits = new Uint16Array(cell.length), from = [], side = d => d === 1 ? 1 : d === -1 ? 0 : d === L ? 3 : 2, hall = a => rooms[cell[a]]?.type === 'corridor';
  TRAILS.forEach(({ type }, k) => { if (!rooms.some(r => r.type === type)) return; const { next } = routes(P, type);
    for (const s of P.shafts) for (let d = s.from; d <= s.to; d++) { const way = [at(s.x, s.z, d)]; let ok = false; while (way.length <= FAR) { const a = way.at(-1), b = next[a]; if (b < 0 || Math.abs(b - a) >= L * W) break; way.push(b); if (rooms[cell[b]].type === type) { ok = true; break; } if (!hall(b)) break; }
      if (!ok || way.length < 3) continue; from.push({ k, way });
      for (let e = 0; e + 1 < way.length; e++) { const [a, b] = [way[e], way[e + 1]], q = side(b - a); if (hall(a)) bits[a] |= 1 << k * 4 + q; if (hall(b)) bits[b] |= 1 << k * 4 + (q ^ 1); } } });
  return { bits, from };
}

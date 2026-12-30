// WHAT EVERY MAP IS PAINTED WITH: the small one under the place label, the big one you open from it, and the ship map page (map.html).
// Units are metres. All of it comes from the functions of deck.js and crawl.js that world.js builds the ship from, so a map cannot
// show another ship than the one you walk through. D: a deck, see newDeck() there.
import { ZONE_COLOURS, INSET, ARCH, GALLERY, BULKHEAD, HATCH } from './ship.js';
import { SOLID, DOOR, WIN, GAP } from './deck.js';
import { SHAFT as WELL, SHAFT_CAR } from './ship.js';
import { LEVELS } from './locks.js';
import { TRAILS, sidesOf } from './trails.js';
import { crawlBoxes, ductBoxes, has, RUN, LANE, DUCT } from './crawl.js';

export const WAYS = new Set(['corridor', 'atrium', 'station', 'tram']);
export const INK = { way: '#5b6f69', wall: '#17120e', window: '#8fd3ea', door: '#f3ede2', bulkhead: '#f08347', hatch: '#e86aa6', gallery: '#7fe0f5', climb: '#f3ede2', broken: '#ff5a3c', crawl: '#e0803f', box: 'rgba(224,128,63,.5)', crew: '#ffffff', bot: '#4fb3e0', duct: '#c9d2ce', grille: '#f2c53d', damper: '#b58cf0', fan: '#5fe3c0' };
export const shade = (D, i, j, r) => WAYS.has(r.type) ? INK.way : ZONE_COLOURS[r.zone];
const N4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
function each(D, [i0, j0, i1, j1], f) { for (let j = Math.max(0, j0); j < Math.min(D.deck.W, j1); j++) for (let i = Math.max(0, i0); i < Math.min(D.deck.L, i1); i++) { const r = D.roomAt(i, j); if (r) f(i, j, r); } }

// Rooms, walls as thick as they are, windows and doors, for the cells from [i0, j0] up to [i1, j1]. fill(D, i, j, room): a room's colour.
export function paintDeck(p, D, area, fill = shade) {
  const box = (x, z, w, h, c) => { p.fillStyle = c; p.fillRect(x, z, w, h); }, I = INSET, W = INK.wall;
  each(D, area, (i, j, r) => { const X = i * 6, Z = j * 6; box(X, Z, 6.05, 6.05, fill(D, i, j, r)); const h = D.hallAt(i, j); if (h?.down) box(X + h.x0, Z + h.z0, h.x1 - h.x0 + (h.x1 === 6 ? .05 : 0), h.z1 - h.z0 + (h.z1 === 6 ? .05 : 0), 'rgba(12,16,15,.6)');   // open to the deck below, inside its walkway
    if (r.type !== 'corridor') return; for (const a of [0, 6 - I]) for (const b of [0, 6 - I]) box(X + a, Z + b, I, I, W);
    for (let k = 0; k < 4; k++) if (D.thick(i, j, k)) { const t = D.edge(k >> 1, i + (k === 1), j + (k === 3)), hole = t === DOOR ? 1.5 : t === SOLID || t === WIN ? 0 : 3, e = (3 - hole) / 2; for (const a of [I, 6 - I - e]) if (e) k < 2 ? box(X + (k ? 6 - I : 0), Z + a, I, e, W) : box(X + a, Z + (k === 3 ? 6 - I : 0), e, I, W); } });
  each(D, area, (i, j) => { for (let k = 0; k < 4; k++) {
    const t = D.edge(k >> 1, i + (k === 1), j + (k === 3)); if (t === GAP) continue; const X = i * 6 + (k === 1 ? 6 : 0), Z = j * 6 + (k === 3 ? 6 : 0), line = (a, b, w, c) => k < 2 ? box(X - w / 2, Z + a, w, b - a, c) : box(X + a, Z - w / 2, b - a, w, c);
    line(-.3, 6.3, .6, W); if (t === WIN) line(.4, 5.6, .6, INK.window); if (t === SOLID || t === WIN) continue; const q = D.planned(k >> 1, i + (k === 1), j + (k === 3)), lock = q?.lock, plan = q?.t;
    if (t === DOOR) line(2.25, 3.75, .9, lock ? `rgb(${LEVELS[lock].colour.map(v => Math.round(80 + v * 230))})` : plan === BULKHEAD ? INK.bulkhead : plan === HATCH ? INK.hatch : INK.door); else { const n = [[i, j], [i + N4[k][0], j + N4[k][1]]].some(c => D.roomAt(...c)?.type === 'corridor'); line(n ? 1.5 : 1, n ? 4.5 : 5, .7, plan === GALLERY ? INK.gallery : INK.way); } } });
  paintTrails(p, D, area);
}
// The strips on the floor, a little wider than they are.
function paintTrails(p, D, area) {
  each(D, area, (i, j) => { const bits = D.trailsAt(i, j); if (bits) TRAILS.forEach(({ paint }, k) => { const s = sidesOf(bits, k), c = 3 + (k - 1.5) * .55, X = i * 6, Z = j * 6, h = .22; if (!s) return; p.fillStyle = `rgb(${paint.map(v => Math.min(255, v * 330)).join()})`;
    if (s & 3) { const a = s & 1 ? 0 : c - h, b = s & 2 ? 6 : c + h; p.fillRect(X + a, Z + c - h, b - a, 2 * h); } if (s & 12) { const a = s & 4 ? 0 : c - h, b = s & 8 ? 6 : c + h; p.fillRect(X + c - h, Z + a, 2 * h, b - a); } }); });
}
// Lifts, stairs and ladders, where they stand; what is stuck or blocked has a red cross.
export function paintClimbs(p, D, area) {
  const box = (x, z, w, h, c) => { p.fillStyle = c; p.fillRect(x, z, w, h); }, cross = (x, z) => { p.strokeStyle = INK.broken; p.lineWidth = .7; p.beginPath(); p.moveTo(x - 1.2, z - 1.2); p.lineTo(x + 1.2, z + 1.2); p.moveTo(x + 1.2, z - 1.2); p.lineTo(x - 1.2, z + 1.2); p.stroke(); };
  each(D, area, (i, j) => { const s = D.shaftAt(i, j), X = i * 6, Z = j * 6;
    if (s?.type === 'lift') { p.fillStyle = INK.wall; p.fillRect(X + WELL.x0 - .25, Z + WELL.z0, WELL.x1 - WELL.x0 + .5, WELL.wall - WELL.z0); const car = Math.abs(s.at - D.deck.d) < .5; if (car) { p.fillStyle = s.stuck ? INK.broken : INK.door; p.fillRect(X + SHAFT_CAR.x - SHAFT_CAR.hx, Z + SHAFT_CAR.z - SHAFT_CAR.hz, 2 * SHAFT_CAR.hx, 2 * SHAFT_CAR.hz); }   // the shaft, and the car if it is at this deck
      p.fillStyle = INK.climb; for (const d of [-1, 1]) { p.beginPath(); p.moveTo(X + 2.1, Z + 4 + d * .3); p.lineTo(X + 3.9, Z + 4 + d * .3); p.lineTo(X + 3, Z + 4 + d * 1.4); p.fill(); } if (s.stuck) cross(X + 3, Z + 4); return; }
    for (const c of D.climbsAt(i, j)) { const [x, z] = c.at, side = c.wall < 2, long = c.kind === 'stairs' ? 3.4 : 1.4, out = c.wall & 1 ? -1.1 : 0; for (let e = 0; e <= 4; e++) { const o = -long / 2 + long * e / 4 - .12; side ? box(X + x + out, Z + z + o, 1.1, .24, INK.climb) : box(X + x + o, Z + z + out, .24, 1.1, INK.climb); } if (c.blocked) cross(X + x + (side ? out + .5 : 0), Z + z + (side ? 0 : out + .5)); } });
}
// The crawlways: the very boxes that are cut out of the walls. Paler where they cross the open floor of a doorway or a corridor. ajar: hatches that stand open.
export function paintCrawl(p, D, area, full = true) {
  each(D, area, (i, j) => { const bits = D.crawlAt(i, j), X = i * 6, Z = j * 6; if (!bits) return;
    crawlBoxes(bits, []).forEach(([a, b]) => { p.fillStyle = INK.crawl; p.fillRect(X + a[0], Z + a[2], b[0] - a[0], b[2] - a[2]); });
    for (let k = 0; k < 4; k++) if (has(bits, RUN, k)) { const [u, v] = [[-1, 0], [1, 0], [0, -1], [0, 1]][k], way = !D.thick(i, j, k) ? [INSET, 6 - INSET] : D.passable(i, j, u, v) ? [2.25, 3.75] : null; if (!way) continue; const [a, b] = LANE[k & 1], [x, z, w, h] = k < 2 ? [a, way[0], b - a, way[1] - way[0]] : [way[0], a, way[1] - way[0], b - a]; p.fillStyle = INK.way; p.fillRect(X + x, Z + z, w, h); p.fillStyle = INK.box; p.fillRect(X + x, Z + z, w, h); } });
  if (full) each(D, area, (i, j, r) => { for (const { h, k, inner } of D.hatchesAt(i, j)) { if (!inner && r.type === 'corridor') continue; const e = inner ? k & 1 ? 4.55 : 1.45 : k & 1 ? 5.75 : .25, [x, z] = k < 2 ? [e, 3] : [3, e], s = h.kind === 'crew' ? .75 : .55; p.fillStyle = INK.wall; p.fillRect(i * 6 + x - s - .2, j * 6 + z - s - .2, 2 * s + .4, 2 * s + .4); p.fillStyle = h.state === 'jammed' && !D.deck.ajar.has(h.name) ? INK.broken : INK[h.kind]; p.fillRect(i * 6 + x - s, j * 6 + z - s, 2 * s, 2 * s); } });
}
// The air ducts large enough to crawl in, with their grilles, dampers and fans.
export function paintDucts(p, D, area, full = true) {
  const M = (DUCT[0] + DUCT[1]) / 2; each(D, area, (i, j) => { p.fillStyle = INK.duct; for (const [a, b] of ductBoxes(D.ductAt(i, j))) p.fillRect(i * 6 + a[0], j * 6 + a[2], b[0] - a[0], b[2] - a[2]); });
  if (full) each(D, area, (i, j) => { for (const q of D.airAt(i, j)) { const [x, z] = q.kind === 'grille' ? [M, M] : q.kind === 'damper' ? q.ax ? [M, 6] : [6, M] : q.k < 2 ? [q.k & 1 ? 6 : 0, M] : [M, q.k & 1 ? 6 : 0], s = q.kind === 'fan' ? .8 : q.kind === 'damper' ? .5 : .28; p.fillStyle = INK[q.kind]; p.fillRect(i * 6 + x - s, j * 6 + z - s, 2 * s, 2 * s); } });
}
export const paintTram = (p, c) => { p.fillStyle = c.power ? INK.door : INK.broken; p.fillRect(c.x - 2.3, c.z - 1.2, 4.6, 2.4); };

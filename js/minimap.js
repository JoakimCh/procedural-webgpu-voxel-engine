// The small map under the place label: the same plan the walls are built from. The rooms around you are painted once per cell you enter;
// while you walk or turn only that picture is moved and the arrow drawn again, and nothing at all while you stand still.
import { cam, st, store } from './state.js';
import { ZONE_COLOURS, INSET } from './ship.js';
import { tram } from './tram.js';
import { deck, edge, roomAt, thick, climbsAt, anchor, shaftAt, SOLID, DOOR, WIN, GAP } from './deck.js';

const SIZE = 124, CELL = 20, N = 9, HALF = N >> 1, WAYS = new Set(['corridor', 'atrium', 'station', 'tram']);   // SIZE, CELL: pixels on screen; N: cells painted, more than fit
let view = null, page = null, g = null, p = null, dpr = 1, at = '', shown = '', ship = null;

export function showMini(on) { st.mini = on; store.set('deck-mini', on ? '1' : '0'); document.getElementById('mini').hidden = !on; shown = ''; }
export function startMini() {
  view = document.getElementById('mini'); dpr = Math.min(2, devicePixelRatio || 1); view.width = view.height = SIZE * dpr; view.style.width = view.style.height = SIZE + 'px'; g = view.getContext('2d', { willReadFrequently: true });
  // willReadFrequently: painted by the CPU, so it takes nothing from the GPU and survives losing it
  page = document.createElement('canvas'); for (const c of [view, page]) c.addEventListener('contextrestored', () => { ship = null; }); page.width = page.height = N * CELL * dpr; p = page.getContext('2d', { willReadFrequently: true }); at = shown = ''; showMini(store.get('deck-mini') !== '0');
}
function paint(ci, cj) { // the cells around ci, cj; one unit is a metre
  const u = CELL * dpr / 6, box = (x, z, w, h, c) => { p.fillStyle = c; p.fillRect(x, z, w, h); }, x0 = (ci - HALF) * 6, z0 = (cj - HALF) * 6; p.setTransform(1, 0, 0, 1, 0, 0); p.clearRect(0, 0, page.width, page.height); p.setTransform(u, 0, 0, u, -x0 * u, -z0 * u);
  const cells = []; for (let j = cj - HALF; j <= cj + HALF; j++) for (let i = ci - HALF; i <= ci + HALF; i++) { const r = roomAt(i, j); if (r) cells.push([i, j, r]); }
  for (const [i, j, r] of cells) { const X = i * 6, Z = j * 6, way = WAYS.has(r.type); box(X, Z, 6.05, 6.05, way ? '#5b6f69' : ZONE_COLOURS[r.zone]);
    if (r.type !== 'corridor') continue; const I = INSET, W = '#17120e'; for (const a of [0, 6 - I]) for (const b of [0, 6 - I]) box(X + a, Z + b, I, I, W);
    for (let k = 0; k < 4; k++) if (thick(i, j, k)) { const t = edge(k >> 1, i + (k === 1), j + (k === 3)), hole = t === DOOR ? 1.5 : t === SOLID || t === WIN ? 0 : 3, e = (3 - hole) / 2; for (const a of [I, 6 - I - e]) if (e) k < 2 ? box(X + (k ? 6 - I : 0), Z + a, I, e, W) : box(X + a, Z + (k === 3 ? 6 - I : 0), e, I, W); } }
  for (const [i, j] of cells) for (let k = 0; k < 4; k++) { // walls, and the doors in them
    const t = edge(k >> 1, i + (k === 1), j + (k === 3)), X = i * 6 + (k === 1 ? 6 : 0), Z = j * 6 + (k === 3 ? 6 : 0); if (t === GAP) continue; const line = (a, b, w, c) => k < 2 ? box(X - w / 2, Z + a, w, b - a, c) : box(X + a, Z - w / 2, b - a, w, c);
    line(0, 6, .6, t === WIN ? '#8fd3ea' : '#17120e'); if (t === DOOR) line(2.25, 3.75, .9, '#f3ede2'); else if (t !== SOLID && t !== WIN) { const n = [[i, j], [i + [-1, 1, 0, 0][k], j + [0, 0, -1, 1][k]]].some(c => roomAt(...c)?.type === 'corridor'); line(n ? 1.5 : 1, n ? 4.5 : 5, .7, '#5b6f69'); } }
  for (const [i, j] of cells) { const s = shaftAt(i, j), X = i * 6, Z = j * 6, cross = (x, z) => { p.strokeStyle = '#ff5a3c'; p.lineWidth = .7; p.beginPath(); p.moveTo(x - 1.2, z - 1.2); p.lineTo(x + 1.2, z + 1.2); p.moveTo(x + 1.2, z - 1.2); p.lineTo(x - 1.2, z + 1.2); p.stroke(); };
    if (s?.type === 'lift') { p.fillStyle = '#f3ede2'; for (const d of [-1, 1]) { p.beginPath(); p.moveTo(X + 1.8, Z + 3 + d * .5); p.lineTo(X + 4.2, Z + 3 + d * .5); p.lineTo(X + 3, Z + 3 + d * 2.2); p.fill(); } if (s.stuck) cross(X + 3, Z + 3); continue; }
    for (const c of climbsAt(i, j)) { const [x, z] = anchor(i, j, c.wall), side = c.wall < 2, long = c.kind === 'stairs' ? 3.4 : 1.4, out = c.wall & 1 ? -1.1 : 0; for (let e = 0; e <= 4; e++) { const o = -long / 2 + long * e / 4 - .12; side ? box(X + x + out, Z + z + o, 1.1, .24, '#f3ede2') : box(X + x + o, Z + z + out, .24, 1.1, '#f3ede2'); } if (c.blocked) cross(X + x + (side ? out + .5 : 0), Z + z + (side ? 0 : out + .5)); } }
}
export function drawMini() {
  if (!g || !st.mini || !deck.S) return; const c = deck.S.tram?.d === deck.d && Math.abs((tram.car?.x ?? 1e9) - cam.x) < 24 ? tram.car : null, key = `${(cam.x * 8) | 0},${(cam.z * 8) | 0},${(cam.yaw * 24) | 0},${deck.d},${c ? (c.x * 4) | 0 : ''}`; if (key === shown && ship === deck.S) return; shown = key;
  const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), k = `${deck.d},${i},${j}`; if (k !== at || ship !== deck.S) { at = k; ship = deck.S; paint(i, j); }
  const u = CELL * dpr / 6, m = SIZE * dpr / 2; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, view.width, view.height); g.drawImage(page, Math.round(m - (cam.x - (i - HALF) * 6) * u), Math.round(m - (cam.z - (j - HALF) * 6) * u));
  if (c) { g.fillStyle = c.power ? '#f3ede2' : '#ff5a3c'; g.fillRect(m + (c.x - 2.3 - cam.x) * u, m + (c.z - 1.2 - cam.z) * u, 4.6 * u, 2.4 * u); }
  g.translate(m, m); g.rotate(cam.yaw); g.scale(dpr, dpr); g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath(); g.lineWidth = 3; g.strokeStyle = '#17120e'; g.stroke(); g.fillStyle = '#ff7a45'; g.fill();   // up on the map is towards low z, which is where yaw 0 looks
}

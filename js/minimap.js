// The small map under the place label: the same plan the walls are built from. The rooms around you are painted once per cell you enter;
// while you walk or turn only that picture is moved and the arrow drawn again, and nothing at all while you stand still.
import { cam, st, store } from './state.js';
import { tram } from './tram.js';
import * as own from './deck.js';
import { paintDeck, paintCrawl, paintDucts, paintClimbs } from './shipmap.js';
const { deck } = own;

const SIZE = 124, CELL = 20, N = 9, HALF = N >> 1;   // SIZE, CELL: pixels on screen; N: cells painted, more than fit
let view = null, page = null, g = null, p = null, dpr = 1, at = '', shown = '', ship = null;

export function showMini(on) { st.mini = on; store.set('deck-mini', on ? '1' : '0'); document.getElementById('bMap').hidden = !on; shown = ''; }
export function startMini() {
  view = document.getElementById('mini'); dpr = Math.min(2, devicePixelRatio || 1); view.width = view.height = SIZE * dpr; view.style.width = view.style.height = SIZE + 'px'; g = view.getContext('2d', { willReadFrequently: true });
  // willReadFrequently: painted by the CPU, so it takes nothing from the GPU and survives losing it
  page = document.createElement('canvas'); for (const c of [view, page]) c.addEventListener('contextrestored', () => { ship = null; }); page.width = page.height = N * CELL * dpr; p = page.getContext('2d', { willReadFrequently: true }); at = shown = ''; showMini(store.get('deck-mini') !== '0');
}
function paint(ci, cj) { // the cells around ci, cj; one unit is a metre
  const u = CELL * dpr / 6, x0 = (ci - HALF) * 6, z0 = (cj - HALF) * 6, area = [ci - HALF, cj - HALF, ci + HALF + 1, cj + HALF + 1]; p.setTransform(1, 0, 0, 1, 0, 0); p.clearRect(0, 0, page.width, page.height); p.setTransform(u, 0, 0, u, -x0 * u, -z0 * u);
  paintDeck(p, own, area); paintCrawl(p, own, area, cam.inside || cam.tunnel); if (cam.inside) paintDucts(p, own, area); paintClimbs(p, own, area);
}
export function drawMini() {
  if (!g || !st.mini || !deck.S) return; const c = deck.S.tram?.d === deck.d && Math.abs((tram.car?.x ?? 1e9) - cam.x) < 24 ? tram.car : null, key = `${(cam.x * 8) | 0},${(cam.z * 8) | 0},${(cam.yaw * 24) | 0},${deck.d},${c ? (c.x * 4) | 0 : ''}`; if (key === shown && ship === deck.S) return; shown = key;
  const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), k = `${deck.d},${i},${j},${!!cam.inside}${!!cam.tunnel}`; if (k !== at || ship !== deck.S) { at = k; ship = deck.S; paint(i, j); }
  const u = CELL * dpr / 6, m = SIZE * dpr / 2; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, view.width, view.height); g.drawImage(page, Math.round(m - (cam.x - (i - HALF) * 6) * u), Math.round(m - (cam.z - (j - HALF) * 6) * u));
  if (c) { g.fillStyle = c.power ? '#f3ede2' : '#ff5a3c'; g.fillRect(m + (c.x - 2.3 - cam.x) * u, m + (c.z - 1.2 - cam.z) * u, 4.6 * u, 2.4 * u); }
  g.translate(m, m); g.rotate(cam.yaw); g.scale(dpr, dpr); g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath(); g.lineWidth = 3; g.strokeStyle = '#17120e'; g.stroke(); g.fillStyle = '#ff7a45'; g.fill();   // up on the map is towards low z, which is where yaw 0 looks
}

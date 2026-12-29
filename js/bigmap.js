// The big map: opens from the small one (or with M). Drag to move, pinch or wheel to zoom, tap a room to read about it, and leaf through
// the decks. The ship waits while it is open. Painted by shipmap.js, so it shows what is built, and drawn only when something changes.
import { cam, st, $ } from './state.js';
import { clamp } from './maths.js';
import { deck, deckName, newDeck } from './deck.js';
import { paintDeck, paintClimbs, paintCrawl, paintTram, INK, shade, WAYS } from './shipmap.js';
import { tram } from './tram.js';
import { ZONE_COLOURS } from './ship.js';

const D = newDeck(); let view = null, g = null, W = 0, H = 0, dpr = 1, at = { x: 0, z: 0, u: 6 }, walls = false, chosen = null, due = 0;   // at: the middle of the screen in metres, u: pixels per metre
const ask = () => { due ||= requestAnimationFrame(() => { due = 0; draw(); }); }, fit = () => Math.min(W / (deck.L * 6 + 12), H / (deck.W * 6 + 12)), title = r => { const n = r.kind || r.name; return n[0].toUpperCase() + n.slice(1); };
const DARK = '#22302c', quiet = (D, i, j, r) => WAYS.has(r.type) ? INK.way : `color-mix(in srgb, ${ZONE_COLOURS[r.zone]} 32%, ${DARK})`;
export function openMap() {
  if ($('map').open || st.bench || !deck.S) return; D.useShip(deck.S); D.useDeck(deck.d); for (const h of deck.ajar) D.deck.ajar.add(h); chosen = null; walls = !!cam.inside; st.paused = true; $('map').showModal(); size(); at = { x: cam.x, z: cam.z, u: Math.max(7, fit()) }; say(); ask();
}
function size() { const r = view.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1); view.width = Math.round(W * dpr); view.height = Math.round(H * dpr); }
function turn(d) { d = clamp(d, 0, deck.S.D - 1); if (d === D.deck.d) return; D.useDeck(d); if (d === deck.d) for (const h of deck.ajar) D.deck.ajar.add(h); if (chosen && !(chosen.d <= d && chosen.d + (chosen.tall || 1) > d)) chosen = null; say(); ask(); }
function move(x, z, u) { const L = deck.L * 6, M = deck.W * 6; at.u = clamp(u, Math.min(fit(), 6), 60); at.x = clamp(x, 0, L); at.z = clamp(z, 0, M); ask(); }
const zoom = (k, sx = W / 2, sy = H / 2) => { const x = at.x + (sx - W / 2) / at.u, z = at.z + (sy - H / 2) / at.u, u = clamp(at.u * k, Math.min(fit(), 6), 60); move(x - (sx - W / 2) / u, z - (sy - H / 2) / u, u); };   // what is under the finger stays there
function draw() {
  if (!$('map').open) return; const u = at.u * dpr, x0 = at.x - W / 2 / at.u, z0 = at.z - H / 2 / at.u, area = [Math.floor(x0 / 6) - 1, Math.floor(z0 / 6) - 1, Math.ceil((x0 + W / at.u) / 6) + 1, Math.ceil((z0 + H / at.u) / 6) + 1];
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, view.width, view.height); g.setTransform(u, 0, 0, u, -x0 * u, -z0 * u); paintDeck(g, D, area, walls ? quiet : shade); if (walls) paintCrawl(g, D, area); paintClimbs(g, D, area);
  const c = tram.car; if (c && deck.S.tram?.d === D.deck.d) paintTram(g, c);
  if (chosen) { g.strokeStyle = '#fff'; g.lineWidth = 3 / at.u; g.strokeRect(chosen.x * 6, chosen.z * 6, chosen.w * 6, chosen.h * 6); }
  // names, where they fit
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.font = '600 14px Barlow,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const X = x => (x - x0) * at.u, Z = z => (z - z0) * at.u;
  for (const r of deck.S.rooms) { if (r.type === 'corridor' || r.type === 'lift' || r.type === 'stairs' || !(r.d <= D.deck.d && r.d + (r.tall || 1) > D.deck.d)) continue; const w = r.w * 6 * at.u, h = r.h * 6 * at.u, a = X(r.x * 6), b = Z(r.z * 6); if (a > W || b > H || a + w < 0 || b + h < 0 || w < 34) continue; const n = [...title(r).split(' '), ...(r.d < D.deck.d ? ['below'] : [])]; if (n.length * 16 > h - 8 || Math.max(...n.map(t => g.measureText(t).width)) > w - 10) continue;
    g.fillStyle = walls || WAYS.has(r.type) || r.d < D.deck.d ? INK.door : '#17120e'; n.forEach((t, k) => g.fillText(t, a + w / 2, b + h / 2 + (k - (n.length - 1) / 2) * 16)); }
  if (D.deck.d === deck.d) { g.translate(X(cam.x), Z(cam.z)); g.rotate(cam.yaw); g.scale(1.5, 1.5); g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath(); g.lineWidth = 3; g.strokeStyle = '#17120e'; g.stroke(); g.fillStyle = '#ff7a45'; g.fill(); }
}
function say() {
  const d = D.deck.d, r = chosen; $('mapT').textContent = `Deck ${deckName(d)}, ${deck.S.D - d} of ${deck.S.D} from the top`; $('mapUp').disabled = d >= deck.S.D - 1; $('mapDown').disabled = d <= 0; $('mapWalls').setAttribute('aria-pressed', walls);
  const near = r && deck.S.crawl.hatches.filter(h => h.room === r.id); $('mapS').textContent = r ? `${title(r)}, ${r.code}. ${r.state[0].toUpperCase() + r.state.slice(1)}, ${r.lamps === 'on' ? 'lit' : r.lamps === 'off' ? 'dark' : 'emergency light'}${near.length ? `. Into the walls: ${near.map(h => `hatch ${h.name}${h.state === 'jammed' ? ' (jammed)' : ''}`).join(', ')}` : ''}.` : walls ? 'Orange: crawlways in the walls, paler where they cross over a corridor. White: crew hatch, blue: bot hatch, red: jammed, green: shaft to another deck.' : d === deck.d ? 'The arrow is you. Tap a room to read about it.' : `You are on deck ${deckName(deck.d)}. Tap a room to read about it.`;
}
export function startMap() {
  view = $('mapV'); g = view.getContext('2d'); const M = $('map'), P = new Map(); let moved = 0;
  $('mini').parentElement.onclick = openMap; $('mapClose').onclick = () => M.close(); M.addEventListener('close', () => { st.paused = false; P.clear(); }); addEventListener('resize', () => { if (M.open) { size(); ask(); } });
  $('mapUp').onclick = () => turn(D.deck.d + 1); $('mapDown').onclick = () => turn(D.deck.d - 1); $('mapIn').onclick = () => zoom(1.5); $('mapOut').onclick = () => zoom(1 / 1.5); $('mapMe').onclick = () => { turn(deck.d); move(cam.x, cam.z, Math.max(at.u, 7)); }; $('mapWalls').onclick = () => { walls = !walls; say(); ask(); };
  view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015), e.offsetX, e.offsetY); }, { passive: false });
  view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); if (!P.size) moved = 0; P.set(e.pointerId, [e.offsetX, e.offsetY]); });
  view.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const q = [e.offsetX, e.offsetY], o = [...P.entries()].find(([k]) => k !== e.pointerId)?.[1]; moved += Math.hypot(q[0] - p[0], q[1] - p[1]); P.set(e.pointerId, q);
    if (o) { const a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(q[0] - o[0], q[1] - o[1]); if (a > 8) zoom(b / a, (q[0] + o[0]) / 2, (q[1] + o[1]) / 2); } move(at.x - (q[0] - p[0]) / at.u / (o ? 2 : 1), at.z - (q[1] - p[1]) / at.u / (o ? 2 : 1), at.u); });
  const end = e => { if (!P.delete(e.pointerId) || e.type !== 'pointerup' || P.size || moved > 9) return; const i = Math.floor((at.x + (e.offsetX - W / 2) / at.u) / 6), j = Math.floor((at.z + (e.offsetY - H / 2) / at.u) / 6), r = D.roomAt(i, j); chosen = r && r !== chosen ? r : null; say(); ask(); }; for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, end);
  M.addEventListener('keydown', e => { const s = 60 / at.u, k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (k) { e.preventDefault(); move(at.x + k[0], at.z + k[1], at.u); } else if (e.key === '+' || e.key === '=') zoom(1.3); else if (e.key === '-') zoom(1 / 1.3); else if (e.key === 'PageUp') turn(D.deck.d + 1); else if (e.key === 'PageDown') turn(D.deck.d - 1); else if (e.code === 'KeyM' && !e.repeat) { e.stopPropagation(); M.close(); } });
  addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]')) { e.preventDefault(); e.stopImmediatePropagation(); openMap(); } });
}

// Touch, mouse, keyboard and buttons.
import { clamp } from './maths.js';
import { VIEWS } from './config.js';
import { cam, input, keys, st, G, $, store } from './state.js';
import { stir } from './light.js';
import { throwOrb, tourStart } from './game.js';
import { basis } from './maths.js';
import { objects, toggle, tapped } from './objects.js';
import { hud, benchStart, costTest, wake } from './measure.js';

export async function setView(v) { st.view = v; sync(); if (v && !G.debug) { const d = G.dev, P = await G.build(4, 0, 'debug'); if (d === G.dev) G.debug = P; } } // the debug code is only compiled when asked for
export function sync() { $('bBots').setAttribute('aria-pressed', st.robots); $('bCap').setAttribute('aria-pressed', st.cap); $('bFlash').setAttribute('aria-pressed', st.flash); $('bLamps').setAttribute('aria-pressed', st.lampT > .5); $('bTour').setAttribute('aria-pressed', st.tour); document.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', b.dataset.q === G.qn)); document.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === st.view)); }
export function takeOver() { if (st.tour && !st.bench) { st.tour = false; $('note').hidden = true; sync(); } }
export function controls(restart) {
  const P = new Map(), stick = $('stick'), knob = $('knob');
  G.canvas.addEventListener('pointerdown', e => { if (st.bench) return; e.preventDefault(); G.canvas.setPointerCapture(e.pointerId); const left = e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && ![...P.values()].some(p => p.move); P.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, move: left }); if (left) { stick.hidden = false; stick.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; knob.style.transform = ''; } });
  G.canvas.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) takeOver(); p.x = e.clientX; p.y = e.clientY; if (st.tour) return; if (p.move) { let x = (e.clientX - p.sx) / 52, y = (e.clientY - p.sy) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } input.mx = x; input.mz = -y; knob.style.transform = `translate(${x * 40}px,${y * 40}px)`; } else { const k = e.pointerType === 'mouse' ? .0032 : .0055; cam.yaw += dx * k; cam.pitch = clamp(cam.pitch - dy * k, -1.35, 1.35); } });
  // A short tap on something that opens, opens it.
  const tap = e => { const r = G.canvas.getBoundingClientRect(), B = basis(cam.yaw, cam.pitch), x = (e.clientX - r.left) / r.width * 2 - 1, y = 1 - (e.clientY - r.top) / r.height * 2; toggle(tapped([cam.x, cam.y, cam.z], [0, 1, 2].map(k => B.f[k] + B.r[k] * x * st.lens[0] + B.u[k] * y * st.lens[1]))); };
  const end = e => { const p = P.get(e.pointerId); if (p && e.type === 'pointerup' && e.timeStamp - p.t < 350 && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 9) tap(e); if (p?.move) { input.mx = input.mz = 0; stick.hidden = true; } P.delete(e.pointerId); }; G.canvas.addEventListener('pointerup', end); G.canvas.addEventListener('pointercancel', end);
  const flash = () => { st.flash = !st.flash; sync(); }, lamps = () => { st.lampT = st.lampT > .5 ? 0 : 1; stir(4); setTimeout(() => stir(4), 350); sync(); }, toggleTour = () => { if (st.bench) return; st.tour = !st.tour; if (st.tour) tourStart(st.frame); sync(); };
  const use = () => toggle(objects.near); $('bUse').onclick = use; $('bCap').onclick = () => { st.cap = !st.cap; store.set('deck-cap', st.cap ? '1' : '0'); sync(); }; $('bBots').onclick = () => { st.robots = !st.robots; sync(); }; $('bFlash').onclick = flash; $('bOrb').onclick = throwOrb; $('bLamps').onclick = lamps; $('bTour').onclick = toggleTour; $('open').onclick = () => { $('cost').hidden = !G.hasTime; $('panel').showModal(); hud(); }; $('close').onclick = () => $('panel').close(); $('bench').onclick = benchStart; $('cost').onclick = () => costTest(); $('cost').hidden = !G.hasTime; $('panel').addEventListener('click', e => { if (e.target === $('panel')) $('panel').close(); });
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('result').value); $('copy').textContent = 'Copied'; } catch { $('result').select(); $('copy').textContent = 'Press and hold to copy'; } setTimeout(() => $('copy').textContent = 'Copy result', 1800); };
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { if (b.dataset.q !== G.qn) { store.set('deck-quality', b.dataset.q); $('panel').close(); restart(b.dataset.q); } }); document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { setView(+b.dataset.v); });
  addEventListener('keydown', e => { if ($('panel').open || e.repeat || e.metaKey || e.ctrlKey) return; keys[e.code] = 1; if (/^(Key[WASD]|Arrow)/.test(e.code)) { takeOver(); e.preventDefault(); } ({ KeyF: flash, KeyR: use, KeyE: throwOrb, KeyL: lamps, KeyT: toggleTour, KeyV: () => { setView((st.view + 1) % VIEWS.length); } })[e.code]?.(); }); addEventListener('keyup', e => keys[e.code] = 0); addEventListener('blur', () => { for (const k in keys) keys[k] = 0; });
  document.addEventListener('visibilitychange', wake);
}

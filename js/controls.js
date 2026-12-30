// Touch, mouse, keyboard and buttons.
import { showEffects } from './effects.js';
import { tab, closeMenu } from './menu.js';
import { showMini } from './minimap.js';
import { clamp } from './maths.js';
import { VIEWS } from './config.js';
import { cam, input, keys, st, G, $, store } from './state.js';
import { stir } from './light.js';
import { throwOrb, tourStart } from './game.js';
import { basis } from './maths.js';
import { hand, hold, useTool, TOOLS } from './tools.js';
import { soundOn } from './sound.js';
import { act } from './action.js';
import { toggle, tapped } from './objects.js';
import { crouch, jump, body } from './body.js';
import { redraw, hud, benchStart, costTest, wake } from './measure.js';

export async function setView(v) { st.view = v; sync(); if (v && !G.debug) { const d = G.dev, P = await G.build(4, 0, 'debug'); if (d === G.dev) G.debug = P; } } // the debug code is only compiled when asked for
export function sync() { redraw(); $('bTool').textContent = hand.tool ? { pistol: 'Pistol', crowbar: 'Crowbar' }[hand.tool] : 'Hands'; $('bTool').setAttribute('aria-pressed', !!hand.tool); $('bFire').hidden = $('dot').hidden = !hand.tool; $('bFire').textContent = TOOLS[hand.tool]?.damage === 'bullet' ? 'Fire' : 'Swing'; showEffects(); $('bBots').setAttribute('aria-pressed', st.robots); $('bLife').setAttribute('aria-pressed', st.animals); $('bCap').setAttribute('aria-pressed', st.cap); $('bMini').setAttribute('aria-pressed', st.mini); $('bFlash').setAttribute('aria-pressed', st.flash); $('bLamps').setAttribute('aria-pressed', st.lampT > .5); $('bTour').setAttribute('aria-pressed', st.tour); document.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === st.view)); }
export function takeOver() { if (st.tour && !st.bench) { st.tour = false; $('note').hidden = true; sync(); } }
export function controls() {
  const P = new Map(), stick = $('stick'), knob = $('knob');
  // On a computer a click in the picture takes hold of the mouse: moving it looks around, Esc or the menu lets go. Where the browser says no, dragging still works.
  let refused = !G.canvas.requestPointerLock; const held = () => document.pointerLockElement === G.canvas, grab = () => { if (!refused) G.canvas.requestPointerLock()?.catch?.(e => { if (e.name !== 'SecurityError' && e.name !== 'AbortError') refused = true; }); };   // those two: asked again too soon after Esc
  document.addEventListener('pointerlockchange', () => { document.body.classList.toggle('held', held()); if (held()) { document.body.classList.add('seized'); P.clear(); takeOver(); } else fire(false); });
  document.addEventListener('pointerlockerror', () => { refused = !document.hasFocus() ? refused : refused || !document.body.classList.contains('seized'); });
  document.addEventListener('mousemove', e => { if (!held() || st.tour || st.bench || Math.abs(e.movementX) + Math.abs(e.movementY) > 500) return; cam.yaw += e.movementX * .0023; cam.pitch = clamp(cam.pitch - e.movementY * .0023, -1.35, 1.35); });   // a jump that large is the browser's mistake
  G.canvas.addEventListener('pointerdown', e => { if (st.bench) return; e.preventDefault(); if (held()) { if (e.button === 0) { if (hand.tool) fire(true); else toggle(tapped([cam.x, cam.y, cam.z], basis(cam.yaw, cam.pitch).f)); } return; } if (e.pointerType === 'mouse' && e.button === 0) grab(); G.canvas.setPointerCapture(e.pointerId); const left = e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && ![...P.values()].some(p => p.move); P.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, move: left }); if (left) { stick.hidden = false; stick.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; knob.style.transform = ''; } });
  G.canvas.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) takeOver(); p.x = e.clientX; p.y = e.clientY; if (st.tour) return; if (p.move) { let x = (e.clientX - p.sx) / 52, y = (e.clientY - p.sy) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } input.mx = x; input.mz = -y; knob.style.transform = `translate(${x * 40}px,${y * 40}px)`; } else { const k = e.pointerType === 'mouse' ? .0032 : .0055; cam.yaw += dx * k; cam.pitch = clamp(cam.pitch - dy * k, -1.35, 1.35); } });
  // A short tap on something that opens, opens it.
  const tap = e => { const r = G.canvas.getBoundingClientRect(), B = basis(cam.yaw, cam.pitch), x = (e.clientX - r.left) / r.width * 2 - 1, y = 1 - (e.clientY - r.top) / r.height * 2; const d = [0, 1, 2].map(k => B.f[k] + B.r[k] * x * st.lens[0] + B.u[k] * y * st.lens[1]), l = Math.hypot(...d); if (hand.tool) { takeOver(); useTool(d.map(v => v / l)); } else toggle(tapped([cam.x, cam.y, cam.z], d)); };
  const end = e => { if (held()) { fire(false); return; } const p = P.get(e.pointerId); if (p && e.type === 'pointerup' && e.timeStamp - p.t < 350 && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 9 && (e.pointerType !== 'mouse' || refused)) tap(e); if (p?.move) { input.mx = input.mz = 0; stick.hidden = true; } P.delete(e.pointerId); }; G.canvas.addEventListener('pointerup', end); G.canvas.addEventListener('pointercancel', end);
  const flash = () => { st.flash = !st.flash; sync(); }, lamps = () => { st.lampT = st.lampT > .5 ? 0 : 1; stir(4); setTimeout(() => stir(4), 350); sync(); }, toggleTour = () => { if (st.bench) return; st.tour = !st.tour; if (st.tour) tourStart(st.frame); sync(); };
  // Hands, pistol, crowbar. A tap aims where you tap, the button and the space bar at the dot in the middle.
  const take = name => { if (st.bench) return; hold(name); sync(); }, names = [null, ...Object.keys(TOOLS)], fire = on => { if (on && hand.tool) takeOver(); hand.fire = on && !!hand.tool; if (on) useTool(); };
  $('bTool').onclick = () => take(names[(names.indexOf(hand.tool) + 1) % names.length]); $('bFire').addEventListener('pointerdown', e => { e.preventDefault(); $('bFire').setPointerCapture(e.pointerId); fire(true); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) $('bFire').addEventListener(n, () => fire(false)); $('bFire').addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('pointerup', soundOn); addEventListener('keydown', soundOn);
  const hop = () => { takeOver(); jump(); }, duck = () => { takeOver(); crouch(); $('bDuck').setAttribute('aria-pressed', body.want); }; $('bJump').addEventListener('pointerdown', e => { e.preventDefault(); hop(); }); $('bDuck').onclick = duck; let since = 0; $('bAct').addEventListener('pointerdown', e => { e.preventDefault(); takeOver(); act(); }); $('bCap').onclick = () => { st.cap = !st.cap; store.set('deck-cap', st.cap ? '1' : '0'); sync(); }; $('bBots').onclick = () => { st.robots = !st.robots; sync(); }; $('bLife').onclick = () => { st.animals = !st.animals; store.set('deck-animals', st.animals ? '1' : '0'); sync(); }; $('bMini').onclick = () => { showMini(!st.mini); sync(); }; $('bFlash').onclick = flash; $('bOrb').onclick = throwOrb; $('bLamps').onclick = lamps; $('bTour').onclick = toggleTour; tab('tests', { show: () => { $('cost').hidden = !G.hasTime; hud(); } }); $('bench').onclick = benchStart; $('cost').onclick = () => costTest(); $('cost').hidden = !G.hasTime;
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('result').value); $('copy').textContent = 'Copied'; } catch { $('result').select(); $('copy').textContent = 'Press and hold to copy'; } setTimeout(() => $('copy').textContent = 'Copy result', 1800); };
  document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { setView(+b.dataset.v); });
  addEventListener('keydown', e => { if (document.querySelector('dialog[open]') || e.repeat || e.metaKey || e.ctrlKey) return; keys[e.code] = 1; if (/^(Key[WASD]|Arrow)/.test(e.code)) { takeOver(); e.preventDefault(); } ({ KeyF: flash, KeyE: act, KeyG: throwOrb, KeyC: () => { since = performance.now(); duck(); }, KeyL: lamps, KeyT: toggleTour, Digit1: () => take(null), Digit2: () => take('pistol'), Digit3: () => take('crowbar'), Space: () => { e.preventDefault(); hop(); }, KeyQ: () => fire(true), KeyV: () => { setView((st.view + 1) % VIEWS.length); } })[e.code]?.(); }); addEventListener('keyup', e => { keys[e.code] = 0; if (e.code === 'KeyQ') fire(false); if (e.code === 'KeyC' && performance.now() - since > 350 && body.want) duck();   // held: only while held, tapped: until the next tap
  }); addEventListener('blur', () => { fire(false); for (const k in keys) keys[k] = 0; });
  document.addEventListener('visibilitychange', wake);
}

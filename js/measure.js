// The frame loop, adaptive resolution, statistics, benchmark and cost test.
import { showAction } from './action.js';
import { menu, openMenu, closeMenu } from './menu.js';
import { body } from './body.js';
import { RS } from './world.js';
import { clamp } from './maths.js';
import { BUILD } from './config.js';
import { cam, st, orbs, info, G, $, RING } from './state.js';
import { vis } from './rooms.js';
import { frame } from './frame.js';
import { resetBots } from './bots.js';
import { resetLife } from './life.js';
import { simulate, tourStart, home, stand } from './game.js';
import { deck } from './deck.js';
import { describe } from './effects.js';
import { showPlace } from './travel.js';
import { drawMini } from './minimap.js';
import { sync } from './controls.js';

let last = 0, ema = 16.7, hudT = 0, hist = [];
// THE RESOLUTION follows from frames that came late because the GPU was behind, and from nothing else. GPU timers mislead: a phone or tablet
// slows its clock when there is little to do, so a picture that costs half as much can take as long. Nor does a frame count that was late
// because the page itself was busy, with a room to build for instance: fewer pixels would not help there.
// So it tries a step up whenever all is well, and a step that failed is tried again later, after twice as long each time.
const STEP = .08, LOOK = 150, FEW = .02, MANY = .08, res = { n: 0, late: 0, wait: 8, again: 0, up: false, held: false };
export const resetRes = () => Object.assign(res, { n: 0, late: 0, wait: 8, again: 0, up: false, held: false });
export function govern(ms, goal) { // goal: the time between frames that is aimed for
  G.pace = clamp(ms > 18.5 ? G.pace * .85 : G.pace + .02, .35, 1); ema += (ms - ema) * .08; const late = ms > goal * 1.25 && res.held; res.held = false; if (st.bench) return;
  res.n++; if (late) res.late++; const share = res.late / res.n, bad = res.n >= 30 && share > .25;
  if (!bad && res.n < LOOK) return; const now = last / 1000, s = st.scale; res.n = res.late = 0;
  if (bad || share > MANY) { if (res.up) res.wait = Math.min(res.wait * 2, 120); res.up = false; res.again = now + res.wait; st.scale = Math.max(G.Qs.minScale, s - (bad ? 2 : 1) * STEP); }
  else if (share <= FEW) { if (res.up) { res.up = false; res.wait = 8; } if (s < 1 && now > res.again) { res.up = true; st.scale = Math.min(1, s + STEP); } }
}
let redraws = 0; export const redraw = () => { redraws = 2; };             // the menu is open, but the picture behind it is out of date
addEventListener('resize', redraw);
export function loop(now) { // never more than 3 frames queued: low input lag, honest frame times
  if (!st.run) return; requestAnimationFrame(loop); if (st.paused) { last = tick = now; if (redraws > 0 && G.queued < 2) { redraws--; frame(0); } return; } const step = now - tick; tick = now; if (step > 3 && step < 60) { steps.push(step); if (steps.length > 90) steps.shift(); }
  // Cap: show every 2nd refresh on a 120 Hz screen, and so on. Even waits look smoother than uneven faster ones.
  if (now === last) return; if (G.queued > 2) { res.held = true; return; } const every = refresh(); if (st.cap && !st.bench && every.skip > 1 && now - last < (every.skip - .5) * every.ms) return; const ms = now - last; last = now; const dt = Math.min(.05, ms / 1000);
  simulate(dt); frame(dt); drawMini(); const d = G.dev; G.queued++; d.queue.onSubmittedWorkDone().then(() => { if (d === G.dev) G.queued--; }, () => { });
  if (ms < 1500) { govern(ms, Math.max(1000 / 60, every.ms * every.skip)); if (st.bench) benchStep(ms); }
  if (now - hudT > 250) { hudT = now; hud(); }
}
let tick = 0; const steps = [];
// The screen's refresh time: a low percentile, because a busy GPU only ever makes steps longer.
const refresh = () => { if (steps.length < 30) return { ms: 1000 / 60, skip: 1 }; const ms = [...steps].sort((a, b) => a - b)[steps.length >> 3]; return { ms, skip: Math.max(1, Math.floor(1000 / ms / 60 + .1)) }; };
export function hud() {
  $('bDuck').setAttribute('aria-pressed', body.want); showAction();
  showPlace(); $('fps').textContent = Math.round(1000 / ema); if (menu.tab !== 'tests') return;
  const g = Object.entries(info.gpu), tot = g.reduce((a, b) => a + b[1], 0), row = (a, b, w) => { const r = document.createElement('div'), x = document.createElement('span'), y = document.createElement('b'); x.textContent = a; y.textContent = b; r.append(x, y); if (w != null) { const i = document.createElement('i'); i.style.width = clamp(w * 100, 1, 100) + '%'; r.append(i); } return r; };
  $('stats').replaceChildren(row('Resolution', `${G.w} × ${G.h}`), row('Rooms drawn', `${vis.length} of ${RING}`), row('Triangles', Math.round(info.tris / 100) / 10 + 'k'), row('Scene draw calls', String(info.draws)), row('Probes updated per frame', (info.units * 2304).toLocaleString('en')));
  $('gpu').replaceChildren(...(G.hasTime && g.length ? [...g.map(([k, v]) => row(k, v.toFixed(2) + ' ms', v / Math.max(tot, 1))), row('GPU total', tot.toFixed(2) + ' ms')] : [row('GPU timers', 'not offered by this browser')]));
}
export function benchStart() {
  closeMenu(); home(); resetBots(); resetLife(); orbs.forEach(o => o.on = 0); st.flash = false; st.lampT = 1; st.view = 0; st.tour = true; tourStart(7); st.scale = 1; st.bench = { t: -1500, ms: [], gpu: {}, n: 0 }; sync(); $('note').textContent = 'Benchmark running, 20 seconds'; $('note').hidden = false;
}
// Cost test: replay the same frames with one thing changed at a time. The baseline repeats to show the noise.
// off: bits from the scene shader; n: samples; k: resolution scale; plain: no anisotropic filtering; pre: depth first
export const COSTS = [{ name: 'Everything on' }, { name: 'Without window view', off: 128 }, { name: 'Half the pixels', k: .707 }, { name: 'Flat colour, no shading', off: 64 }, { name: 'Flat colour, no antialiasing', off: 64, n: 1 }, { name: 'Everything on, 2nd run' }, { name: 'Without anisotropic filtering', plain: true }, { name: 'Without fog lookup', off: 32 }, { name: 'Without rust and moss layer', off: 1 }, { name: 'Without flashlight', off: 16 }, { name: 'Without sun and flashlight', off: 272 }, { name: 'Depth drawn first', pre: true }, { name: 'Without all optional features', off: 319, plain: true }, { name: 'Everything on, 3rd run' }, { name: 'Everything on, from an inner room', inner: true }, { name: 'Inner room, without window view', inner: true, off: 128 }];
export async function costTest(frames = 80) {
  closeMenu(); st.run = false; st.bench = {}; const keep = st.scale, out = [], med = a => a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN, d = G.dev; st.flash = true; st.lampT = 1; st.view = 0; st.scale = 1; orbs.forEach(o => o.on = 0); $('note').hidden = false;
  try {
    // Two frames stay queued: an idle phone GPU lowers its clock and every result would look slow.
    const base = []; for (const { name, off = 0, n = 4, k: res = 1, plain = false, pre = false, inner = false } of COSTS) {
      $('note').textContent = `Cost test ${out.length + 1} of ${COSTS.length}: ${name.toLowerCase()}`; G.P = { ...(off || n !== 4 ? await G.build(n, off) : G.full), plain, depth: pre ? await G.buildDepth() : null }; st.scale = res; let wait = []; home(); if (inner) { const r = deck.S.rooms.filter(r => r.d === deck.d && r.type === 'corridor').sort((a, b) => Math.abs(a.x * RS - cam.x) - Math.abs(b.x * RS - cam.x))[0]; stand(r.x, r.z); } resetBots(); tourStart(7); st.tour = true; st.t = 0; st.cost = { rooms: [] }; const c = st.cost;
      for (let k = 0; k < frames; k++) { if (k === Math.min(12, frames >> 1)) c.rooms.length = 0; simulate(1 / 20); frame(1 / 20); wait.push(d.queue.onSubmittedWorkDone()); if (wait.length > 2) await wait.shift(); await new Promise(r => requestAnimationFrame(r)); if (d !== G.dev) return; }
      await Promise.all(wait); await new Promise(r => setTimeout(r, 60)); const v = med(c.rooms); if (!off && res === 1 && n === 4 && !plain && !pre && !inner) base.push(v); out.push([name, v]);
    }
    showResult([`Cost test, quality ${describe()}, ${G.w}x${G.h}, GPU ${gpuName()}, ${G.half ? 16 : 32}-bit`, 'Rooms plus floor mirror, median ms, and change from the average baseline', ...out.map(([a, v]) => { const b = base.reduce((x, y) => x + y, 0) / base.length; return `${a}: ${v.toFixed(2)} (${v < b ? '' : '+'}${(v - b).toFixed(2)})`; })]);
  } catch (e) { showResult(['Cost test failed', e.message]); }
  st.cost = null; st.bench = null; G.P = G.full; st.scale = keep; st.flash = false; $('note').hidden = true; sync(); G.queued = 0; st.run = true; last = performance.now(); requestAnimationFrame(loop);
}
export const gpuName = () => { const a = G.adapter || {}; return [a.vendor, a.architecture, a.description].filter(Boolean).join(' ') || 'not reported'; };
export function showResult(lines) { $('result').value = [`Build ${BUILD}`, ...lines].join('\n'); $('resultBox').hidden = false; openMenu('tests'); $('resultBox').scrollIntoView(); }
export function benchStep(ms) {
  const b = st.bench; b.t += ms; if (b.t > 0) b.ms.push(ms); if (b.t < 20000) return; st.bench = null; $('note').hidden = true; const s = b.ms.sort((x, y) => x - y), avg = s.reduce((x, y) => x + y, 0) / s.length;
  ema = avg; showResult([`Average ${(1000 / avg).toFixed(1)} fps (${avg.toFixed(2)} ms), slowest 1% ${s[Math.floor(s.length * .99)].toFixed(1)} ms`, `Quality ${describe()}, ${G.w}x${G.h}, canvas ${G.canvas.width}x${G.canvas.height}`, `GPU ${gpuName()}, screen ${Math.round(1000 / refresh().ms)} Hz, benchmark runs uncapped, robots ${st.robots ? 'on' : 'off'}, animals ${st.animals ? 'on' : 'off'}, ${G.half ? 16 : 32}-bit, ship ${deck.S.seed}, ${deck.L}x${deck.W}x${deck.S.D}`, ...Object.entries(b.gpu).map(([k, v]) => `${k}: ${(v / b.n).toFixed(2)} ms`), `GPU total: ${(Object.values(b.gpu).reduce((x, y) => x + y, 0) / b.n).toFixed(2)} ms, averaged over the whole run`, `Frames at 60 fps: ${Math.round(s.filter(x => x < 18).length / s.length * 100)}%`, navigator.userAgent]);
}
export const resetClock = () => { ema = 16.7; resetRes(); }, wake = () => { last = performance.now(); };

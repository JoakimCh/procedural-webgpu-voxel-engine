// Start-up. The other modules, in the order a frame uses them:
//   config (tuning), state, world (generator), rooms (streaming, culling), props (object catalogue), objects, bots, game (movement),
//   doors, light (what to refresh), frame (GPU passes), gpu (set-up), shaders (WGSL), measure (loop, tests), controls.
import * as W from './world.js';
import { clamp } from './maths.js';
import { QUALITY } from './config.js';
import { cam, st, orbs, slots, info, G, grid, $, store, SLOTS } from './state.js';
import { startWorker, restartWorker, vis } from './rooms.js';
import { pano, panoInit, stir } from './light.js';
import { setup } from './gpu.js';
import { doors } from './doors.js';
import { live, objects, dropAll, toggle, push } from './objects.js';
import { onImpact, impact, impacts, shoot } from './impact.js';
import { raycast } from './raycast.js';
import { addMark, clearMarks, marksInfo } from './marks.js';
import { addDebris, clearDebris, debrisInfo } from './debris.js';
import { breakGlass, clearPanes, glassInfo } from './glass.js';
import { hitWater, waterInfo } from './water.js';
import { playHit, soundInfo } from './sound.js';
import { hand, hold, useTool } from './tools.js';
import { defineSurface, SURFACES } from './surfaces.js';
import { bots, resetBots } from './bots.js';
import { frame } from './frame.js';
import { simulate, throwOrb, tourStart, home } from './game.js';
import { loop, costTest, resetClock, wake } from './measure.js';
import { controls, setView, sync } from './controls.js';

// Who answers a hit. A game adds its own listeners the same way.
onImpact(breakGlass); onImpact(hitWater); onImpact(addMark); onImpact(addDebris); onImpact(playHit); onImpact(e => { if (e.at?.o) push(e.at.o, e.d.map(x => x * e.power * 1.1)); });

const progress = x => $('bar').style.width = Math.round(x * 100) + '%';
function fail(title, text) { st.run = false; $('boot').hidden = false; $('boot').classList.add('bad'); $('bootT').textContent = title; $('bootS').textContent = text; }
async function start(q) {
  G.qn = q; if (!navigator.gpu) return fail('This browser has no WebGPU', 'Try Chrome on Android 12 or later, Safari on iOS or iPadOS 26, or a current desktop Chrome, Edge or Safari.');
  const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return fail('No GPU adapter available', 'WebGPU exists here, but the browser would not hand out a GPU. It may be blocked for this device.');
  G.hasTime = ad.features.has('timestamp-query'); const f16 = ad.features.has('shader-f16'); G.f16 = f16; G.half = f16 ? clamp(+(store.get('deck-half') ?? 2), 0, 2) : 0; G.dev = await ad.requestDevice({ requiredFeatures: [G.hasTime && 'timestamp-query', f16 && 'shader-f16'].filter(Boolean) }); G.adapter = ad.info; const d = G.dev;
  d.addEventListener('uncapturederror', e => { console.error(e.error.message); if (!G.err) { G.err = e.error.message; $('note').textContent = 'GPU error: ' + G.err.slice(0, 240); $('note').hidden = false; } }); d.lost.then(i => { if (i.reason !== 'destroyed' && G.dev === d) fail('The GPU connection was lost', 'Reload the page to continue. ' + i.message); });
  G.qd = () => d.queue.onSubmittedWorkDone(); G.fmt = navigator.gpu.getPreferredCanvasFormat(); G.ctx = G.canvas.getContext('webgpu'); G.ctx.configure({ device: G.dev, format: G.fmt, alphaMode: 'opaque' });
  G.w = 0; G.targets = null; G.queued = 0; G.pace = 1; info.gpu = {}; G.lastFlash = ''; for (const s of slots) { s.i = 1e9; s.ready = false; } resetBots(); dropAll(); clearMarks(); clearDebris(); clearPanes(); grid.i0 = 1e9; st.scale = 1; resetClock(); await setup(progress); panoInit(); sync();
  await new Promise((ok, no) => { const tick = () => { try { frame(1 / 60, true); } catch (e) { return no(e); } const r = slots.filter(s => s.ready).length / SLOTS, p = pano.ready ? 1 : pano.done / pano.order.length; progress(.6 + .2 * r + .2 * p); d.queue.onSubmittedWorkDone().then(() => r < 1 || p < 1 || grid.sunDirty || grid.sunRooms ? requestAnimationFrame(tick) : ok()); }; tick(); });
  for (let k = 0; k < 160 / G.Qs.units; k++) frame(1 / 60, true); await d.queue.onSubmittedWorkDone(); // light settles before the first picture
  $('boot').hidden = true; st.run = true; wake(); requestAnimationFrame(loop);
}
// A GPU may offer 16-bit floats and still refuse a shader that uses them. Then start again in 32 bit, and remember it.
async function begin(q) {
  try { await start(q); } catch (e) { if (!G.half) throw e; console.error('16-bit shaders failed, using 32-bit:', e.message); store.set('deck-half', '0'); const d = G.dev; G.dev = null; d?.destroy(); G.err = null; $('note').hidden = true; restartWorker(); await start(q); }
}
async function restart(q) { st.run = false; $('boot').hidden = false; progress(0); const d = G.dev; G.dev = null; d.destroy(); restartWorker(); try { await begin(q); } catch (e) { fail('The engine could not start', e.message); } }
export async function boot(keep = {}) {
  G.canvas = $('view'); home(); if (keep.x != null) { Object.assign(cam, { x: keep.x, z: clamp(keep.z, .6, 23.4), yaw: keep.yaw, pitch: keep.pitch }); st.tour = !!keep.tour; } tourStart(); controls(restart); startWorker(); st.cap = store.get('deck-cap') !== '0';
  const phone = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/.test(navigator.userAgent), q = store.get('deck-quality'); try { await begin(QUALITY[q] ? q : phone ? 'low' : 'medium'); } catch (e) { console.error(e); fail('The engine could not start', e.message); }
}
globalThis.engine = { cam, st, orbs, slots, info, G, grid, pano, setView, frame, costTest, simulate, throwOrb, stir, vis, doors, live, objects, toggle, bots, W, boot, onImpact, impact, impacts, shoot, raycast, marksInfo, debrisInfo, glassInfo, waterInfo, soundInfo, hand, hold, useTool, defineSurface, SURFACES };

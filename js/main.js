// Start-up. The other modules, in the order a frame uses them:
//   config (tuning), state, world (generator), rooms (streaming, culling), props (object catalogue), objects, bots, game (movement),
//   doors, light (what to refresh), frame (GPU passes), gpu (set-up), shaders (WGSL), measure (loop, tests), controls.
import { startMenu } from './menu.js';
import * as W from './world.js';
import { clamp } from './maths.js';
import { PRESETS } from './config.js';
import { startEffects } from './effects.js';
import { cam, st, orbs, slots, info, G, grid, keys, solid, $, store } from './state.js';
import { deck, roomId, thick, start as startOf } from './deck.js';
import { startMini } from './minimap.js';
import { startMap } from './bigmap.js';
import { travel, shipPanel, savedShip } from './travel.js';
import { startWorker, loadShip, goDeck, turnDeck, crossDeck, readyAt, settled, vis } from './rooms.js';
import { pano, panoInit, stir } from './light.js';
import { setup } from './gpu.js';
import { doors } from './doors.js';
import { live, objects, solidStill, dropAll, forget, toggle, push } from './objects.js';
import { onImpact, impact, impacts, shoot } from './impact.js';
import { raycast } from './raycast.js';
import { addMark, clearMarks, shiftMarks, marksInfo } from './marks.js';
import { addDebris, clearDebris, debrisInfo } from './debris.js';
import { breakGlass, clearPanes, mendAll, glassInfo } from './glass.js';
import { hitWater, dryAll, waterInfo } from './water.js';
import { playHit, soundInfo, soundOn } from './sound.js';
import { heard } from './ambience.js';
import { hand, hold, useTool } from './tools.js';
import { defineSurface, SURFACES } from './surfaces.js';
import { bots, resetBots } from './bots.js';
import * as errands from './errands.js';
import { repair, job } from './repair.js';
import { life, moveLife, birth, resetLife, SPECIES } from './life.js';
import { bodiesInfo } from './bodies.js';
import { arms } from './railarm.js';
import { crawling, crawlTo, freed } from './crawlway.js';
import { body, carry, jump, crouch } from './body.js';
import { climbing } from './climb.js';
import { lifts, send, inLift, liftTip } from './lift.js';
import { tram, go as driveTo, tramWays, tramTip, aboard } from './tram.js';
import { frame } from './frame.js';
import { forceDoor, dropKeys, keys as cards, locked } from './keys.js';
import { simulate, throwOrb, tourStart, home, stand } from './game.js';
import { loop, costTest, resetClock, wake } from './measure.js';
import { controls, setView, sync } from './controls.js';

// Who answers a hit. A game adds its own listeners the same way.
onImpact(breakGlass); onImpact(hitWater); onImpact(addMark); onImpact(addDebris); onImpact(playHit); onImpact(freed); onImpact(forceDoor); onImpact(e => { if (e.at?.o) push(e.at.o, e.d.map(x => x * e.power * 1.1)); });

const progress = x => $('bar').style.width = Math.round(x * 100) + '%';
function fail(title, text) { st.run = false; $('boot').hidden = false; $('boot').classList.add('bad'); $('bootT').textContent = title; $('bootS').textContent = text; }
const empty = () => { resetBots(); resetLife(); dropAll(); clearMarks(); clearDebris(); clearPanes(); };
// Everything around the player is built and lit before it is shown.
async function arrive(tell = () => { }) {
  const d = G.dev; await new Promise((ok, no) => { const tick = () => { try { frame(1 / 60, true); } catch (e) { return no(e); } const seen = slots.filter(s => !s.need), r = seen.filter(s => s.ready).length / seen.length, p = pano.ready ? 1 : pano.done / pano.order.length; tell((r + p) / 2); d.queue.onSubmittedWorkDone().then(() => !settled() || p < 1 || grid.sunDirty || grid.sunRooms ? requestAnimationFrame(tick) : ok()); }; tick(); });
  for (let k = 0; k < 160 / G.Qs.units; k++) frame(1 / 60, true); await d.queue.onSubmittedWorkDone();   // light settles before the first picture
}
// By lift, stairs or tram: another place on the ship, perhaps another deck. place: () => sets the camera once the deck is there
travel.go = async (d, place) => {
  if (travel.busy || !st.run) return; travel.busy = true; $('fade').className = 'on'; await new Promise(r => setTimeout(r, 220)); st.run = false; const dev = G.dev;
  try { empty(); goDeck(d); place(); tourStart(st.frame); await arrive(); } catch (e) { travel.busy = false; if (dev === G.dev) fail('The deck could not be loaded', e.message); return; }
  travel.busy = false; $('fade').className = ''; st.run = true; wake(); requestAnimationFrame(loop);
};
// On foot from one deck to the next, up (1) or down (-1), while you look: only what heights are counted from changes. False when the other side is not there yet.
travel.cross = up => {
  if (!readyAt(Math.floor(cam.x / 6), Math.floor(cam.z / 6), up)) return false; resetBots(); resetLife(); clearDebris(); clearPanes(); crossDeck(up);
  const y = -up * 4; cam.y += y; for (const o of orbs) o.p[1] += y; shiftMarks(y); carry(y); return true;
};
travel.load = async options => { if (travel.busy || !st.run) return; $('fade').className = 'on'; await loadShip(options); forget(); dropKeys(); mendAll(); dryAll(); const s = startOf(); await travel.go(s.d, home); };
async function start(q) {
  G.qn = q; if (!navigator.gpu) return fail('This browser has no WebGPU', 'Try Chrome on Android 12 or later, Safari on iOS or iPadOS 26, or a current desktop Chrome, Edge or Safari.');
  const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return fail('No GPU adapter available', 'WebGPU exists here, but the browser would not hand out a GPU. It may be blocked for this device.');
  G.hasTime = ad.features.has('timestamp-query'); const f16 = ad.features.has('shader-f16'); G.f16 = f16; G.half = f16 ? clamp(+(store.get('deck-half') ?? 2), 0, 2) : 0; G.dev = await ad.requestDevice({ requiredFeatures: [G.hasTime && 'timestamp-query', f16 && 'shader-f16'].filter(Boolean) }); G.adapter = ad.info; const d = G.dev;
  d.addEventListener('uncapturederror', e => { console.error(e.error.message); if (!G.err) { G.err = e.error.message; $('note').textContent = 'GPU error: ' + G.err.slice(0, 240); $('note').hidden = false; } }); d.lost.then(i => { if (i.reason !== 'destroyed' && G.dev === d) fail('The GPU connection was lost', 'Reload the page to continue. ' + i.message); });
  G.qd = () => d.queue.onSubmittedWorkDone(); G.fmt = navigator.gpu.getPreferredCanvasFormat(); G.ctx = G.canvas.getContext('webgpu'); G.ctx.configure({ device: G.dev, format: G.fmt, alphaMode: 'opaque' });
  G.w = 0; G.targets = null; G.queued = 0; G.pace = 1; info.gpu = {}; G.lastFlash = ''; empty(); st.scale = 1; resetClock(); await setup(progress); turnDeck(); panoInit(); sync();
  await arrive(x => progress(.6 + .4 * x));
  $('boot').hidden = true; st.run = true; wake(); requestAnimationFrame(loop);
}
// A GPU may offer 16-bit floats and still refuse a shader that uses them. Then start again in 32 bit, and remember it.
async function begin(q) {
  try { await start(q); } catch (e) { if (!G.half) throw e; console.error('16-bit shaders failed, using 32-bit:', e.message); store.set('deck-half', '0'); const d = G.dev; G.dev = null; d?.destroy(); G.err = null; $('note').hidden = true; startWorker(); await start(q); }
}
async function restart(q) { st.run = false; $('boot').hidden = false; progress(0); const d = G.dev; G.dev = null; d.destroy(); startWorker(); try { await begin(q); } catch (e) { fail('The engine could not start', e.message); } }
export async function boot(keep = {}) {
  G.canvas = $('view'); startWorker(); await loadShip(keep.ship ?? savedShip()); goDeck(clamp(keep.d ?? startOf().d, 0, deck.S.D - 1)); home(); if (keep.x != null && roomId(Math.floor(keep.x / 6), Math.floor(keep.z / 6)) >= 0) { Object.assign(cam, { x: keep.x, z: keep.z, yaw: keep.yaw, pitch: keep.pitch }); st.tour = !!keep.tour; } tourStart(); controls(); startEffects(restart); shipPanel(); startMenu(); st.cap = store.get('deck-cap') !== '0'; st.animals = store.get('deck-animals') !== '0'; startMini(); startMap();
  const phone = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/.test(navigator.userAgent), q = store.get('deck-quality'); try { await begin(PRESETS.includes(q) ? q : phone ? 'low' : 'medium'); } catch (e) { console.error(e); fail('The engine could not start', e.message); }
}
globalThis.engine = { cards, locked, edgeOpen: (i, j, k) => !thick(i, j, k), solidStill, repair, job, errands, arms, lifts, send, inLift, liftTip, body, jump, crouch, crawling, crawlTo, tram, driveTo, tramWays, tramTip, aboard, life, moveLife, birth, SPECIES, bodiesInfo, deck, travel, keys, climbing, solid, goDeck, home, stand, cam, st, orbs, slots, info, G, grid, pano, setView, frame, costTest, simulate, throwOrb, stir, vis, doors, live, objects, toggle, bots, W, boot, onImpact, impact, impacts, shoot, raycast, marksInfo, debrisInfo, glassInfo, waterInfo, soundInfo, soundOn, heard, hand, hold, useTool, defineSurface, SURFACES };

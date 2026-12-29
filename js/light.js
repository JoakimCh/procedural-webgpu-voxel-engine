// Bookkeeping for light and the map of space: what to refresh this frame.
import { norm } from './maths.js';
import { SUN_DIR } from './config.js';
import { G, st, slots } from './state.js';
import { vis } from './rooms.js';

export const SUN = norm(SUN_DIR);
// Space is far enough away to look the same from every window, so its map is drawn once, some tiles at a time.
export const pano = { done: 0, order: [], ready: false };
export function panoInit() { const [w, h] = G.Qs.pano; pano.order = []; for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) pano.order.push([x, y]); pano.done = 0; pano.ready = false; }
export function panoStep(enc, n) {
  if (pano.ready) return; const list = pano.order.slice(pano.done, pano.done + Math.min(n, 64)), d = new Float32Array(4 + list.length * 4); d.set(SUN); list.forEach((q, i) => d.set(q, 4 + i * 4)); G.dev.queue.writeBuffer(G.panoU, 0, d);
  const p = enc.beginComputePass(); p.setPipeline(G.pPano); p.setBindGroup(0, G.bgPano); p.dispatchWorkgroups(8, 8, list.length); p.end(); pano.done += list.length; pano.ready = pano.done >= pano.order.length;
}

export const stir = n => { for (const s of slots) s.age = s.age.map(a => Math.min(a, n)); }; // light changed: trust history less
let rrV = 0, rrA = 0, rrB = 0;
export function probeUnits(budget) { // three quarters to rooms on screen, the rest to rooms that feed them
  const v = vis.flatMap(({ s }) => [0, 1, 2, 3].map(q => [s, q])), a = slots.filter(s => s.ready && !s.out).flatMap(s => [0, 1, 2, 3].map(q => [s, q])), out = [], had = new Set();
  const take = u => { const k = (u[0].i * 64 + u[0].j) * 4 + u[1]; if (had.has(k) || out.length >= budget) return; had.add(k); out.push(u); };
  const b = v.filter(([s]) => s.bot > st.frame || s.lamp.flicker), few = Math.ceil(G.Qs.units / 10); // rooms whose light never settles: a flickering lamp, a robot's headlamp or the trace of one
  if (st.run && !v.some(([s, q]) => s.age[q] < 60)) budget = Math.ceil(budget / 4) + (b.length ? few : 0); // the light has settled: rest the GPU
  // They get a small steady share. Their history must not be reset: that would wake every probe in view.
  for (let k = 0; k < Math.min(b.length, few); k++) take(b[rrB++ % b.length]);
  v.filter(([s, q]) => s.age[q] < 3).forEach(take); // rooms that just arrived go first
  const nv = Math.min(v.length, Math.ceil(budget * .75)); for (let k = 0; k < nv; k++) take(v[rrV++ % v.length]); for (let k = 0; k < a.length && out.length < budget; k++) take(a[rrA++ % a.length]); return out;
}

// Bookkeeping for light and far view: what to refresh this frame.
import { NZ } from './world.js';
import { norm, clamp } from './maths.js';
import { SUN_DIR } from './config.js';
import { cam, G, st, slots } from './state.js';
import { vis } from './rooms.js';

export const SUN = norm(SUN_DIR);
export const pano = { a: [0, 0], cur: 0, next: -1, done: 0, k: 0, order: [], ready: false };
export function panoInit() { const [w, h] = G.Qs.pano; pano.order = []; for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) pano.order.push([x, y]); const steep = ([x, y]) => { const u = ((x + 32) / (w / 2)) % 1 * 2 - 1, v = (y + 32) / h * 2 - 1; return Math.abs(v) / Math.hypot(u, v, 1 - Math.max(Math.abs(u), Math.abs(v))); }; pano.order.sort((a, b) => steep(a) - steep(b)); Object.assign(pano, { end: pano.order.length, cur: 0, next: 0, done: 0, k: 0, ready: false, a: [cam.x, cam.x] }); }
export function panoStep(enc, n, tw) { // tw: called only when there is work, or an old time would be counted again
  // Re-centre after 4 m, or 9 m while no room with windows is in sight.
  if (pano.next < 0) { const win = vis.some(({ s }) => s.j === 0 || s.j === NZ - 1); if (!pano.ready || Math.abs(cam.x - pano.a[pano.cur]) < (win ? 4 : 9)) return; pano.next = 1 - pano.cur; pano.done = 0; pano.end = Math.round(pano.order.length * .75); pano.a[pano.next] = cam.x + clamp(cam.vx, -1.5, 1.5) * 2; }
  if (pano.done < pano.end) { // after the first fill, tiles looking almost straight up or down are left as they were
    const list = pano.order.slice(pano.done, Math.min(pano.end, pano.done + Math.min(n, 64))), d = new Float32Array(8 + list.length * 4); d.set([pano.a[pano.next], 0, 0, 0, ...SUN, 0]); list.forEach((q, i) => d.set(q, 8 + i * 4)); G.dev.queue.writeBuffer(G.panoU, 0, d);
    const p = enc.beginComputePass({ timestampWrites: tw() }); p.setPipeline(G.pPano); p.setBindGroup(0, G.bgPano[pano.next]); p.dispatchWorkgroups(8, 8, list.length); p.end(); pano.done += list.length; return;
  }
  if (!pano.ready) { pano.ready = true; pano.next = -1; } // first fill; afterwards cross-fade to the new one
}
export function panoFade(dt) { if (pano.ready && pano.next >= 0 && pano.done >= pano.end) { pano.k += dt / .5; if (pano.k >= 1) { pano.cur = pano.next; pano.next = -1; pano.k = 0; } } return pano.cur === 0 ? pano.k : 1 - pano.k; }

export const stir = n => { for (const s of slots) s.age = s.age.map(a => Math.min(a, n)); }; // light changed: trust history less
let rrV = 0, rrA = 0, rrB = 0;
export function probeUnits(budget) { // three quarters to rooms on screen, the rest to rooms that feed them
  const v = vis.flatMap(({ s }) => [0, 1, 2, 3].map(q => [s, q])), a = slots.filter(s => s.ready).flatMap(s => [0, 1, 2, 3].map(q => [s, q])), out = [], had = new Set();
  const take = u => { const k = u[0].i * 64 + u[0].j * 8 + u[1]; if (had.has(k) || out.length >= budget) return; had.add(k); out.push(u); };
  const b = v.filter(([s]) => s.bot > st.frame || s.lamp.flicker), few = Math.ceil(G.Qs.units / 10); // rooms whose light never settles: a flickering lamp, a robot's headlamp or the trace of one
  if (st.run && !v.some(([s, q]) => s.age[q] < 60)) budget = Math.ceil(budget / 4) + (b.length ? few : 0); // the light has settled: rest the GPU
  // They get a small steady share. Their history must not be reset: that would wake every probe in view.
  for (let k = 0; k < Math.min(b.length, few); k++) take(b[rrB++ % b.length]);
  v.filter(([s, q]) => s.age[q] < 3).forEach(take); // rooms that just arrived go first
  const nv = Math.min(v.length, Math.ceil(budget * .75)); for (let k = 0; k < nv; k++) take(v[rrV++ % v.length]); for (let k = 0; k < a.length && out.length < budget; k++) take(a[rrA++ % a.length]); return out;
}

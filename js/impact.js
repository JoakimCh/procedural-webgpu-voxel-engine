// The one door every hit goes through. Tools, robots, falling things or a game call impact(); marks, debris, sound and
// pushing are listeners like any other, so a game adds its own (score, damage, breaking glass) without touching the engine.
//
// An impact: { p, n, d, damage: 'bullet' | 'blunt' | ..., power: 0..1+, surface, colour, at, shape, i, j, answer }
//   p point, n surface normal, d direction it came in, at: the moving part that was hit (see raycast.js), or null.
import { decay } from './world.js';
import { FX } from './config.js';
import { SURF, SURFACES, answer } from './surfaces.js';
import { raycast } from './raycast.js';

const queue = [], listeners = [];
export const onImpact = f => { listeners.push(f); return () => listeners.splice(listeners.indexOf(f), 1); };
export function impact(e) { if (queue.length < 64) queue.push(e); }
export const impacts = { total: 0, ms: 0 };
// A few per frame at most, so a burst spreads over frames instead of making one of them late.
export function runImpacts() {
  for (let k = 0; k < FX.perFrame && queue.length; k++) { const e = queue.shift(), t = performance.now(); e.shot = e.surface;   // the mesh's own surface: a puddle may answer in its place
    if (e.n[1] > .9 && e.p[1] < .27 && !e.at && decay(e.p[0], e.p[2])[0] * 1.25 > .55) e.surface = SURF.water; e.answer = answer(e.surface, e.damage) || {}; for (const f of listeners) f(e); impacts.total++; impacts.ms += (performance.now() - t - impacts.ms) * .1; }
}
// Follow a ray to what it hits, and through what it can pass.
export function shoot(o, d, { damage = 'bullet', power = 1, far = 60 } = {}) {
  let first = null; for (let k = 0, from = o, left = far; k < 4 && power > .05; k++) { const h = raycast(from, d, left); if (!h) break; const e = Object.assign(h, { d, damage, power }); first ??= e; impact(e); const pass = SURFACES[e.surface].pass; if (pass == null) break; power *= 1 - pass; left -= h.t + .01; from = h.p.map((x, a) => x + d[a] * .01); }
  return first;
}

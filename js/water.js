// Aquariums: water that leaks, sloshes and ends up on the floor.
// The inside of a tank is not geometry. It is worked out per pixel behind the front glass (fsTank in shaders.js): refraction,
// surface, gravel, weeds, fish. All the CPU keeps is one number per tank, the water level, and the holes shot in the glass.
import { RS, FR, NX, NZ } from './world.js';
import { FX } from './config.js';
import { mod, clamp } from './maths.js';
import { KINDS } from './props.js';
import { cam, st, slots, slotOf, G } from './state.js';
import { live } from './objects.js';
import { deck } from './deck.js';
import { piece, flush, landing, KIND } from './debris.js';
import { playOwn } from './sound.js';

export const waterOf = id => known.get(id);   // for a game: level (0 to 1), holes, fish
const MAX = 6, FL = 12, data = new Float32Array(MAX * FL), fish = new Float32Array(MAX * 32), known = new Map(), MOUTH = .002;   // MOUTH: square metres a hole lets through (a lot, or it would take minutes)
export const waterInfo = { tanks: 0, spilled: 0, leaking: 0 };
const spills = new Map();   // tank id -> { x, z, n: which way it runs, litres }
const rnd = (a, b) => a + (b - a) * Math.random(), stateOf = o => { let w = known.get(o.id); if (!w) known.set(o.id, w = { level: 1, slosh: 0, holes: [], owed: 0, gone: false, heard: 0, fish: Array.from({ length: 7 }, (_, k) => ({ x: rnd(-.5, .5), y: rnd(.1, .45), to: rnd(.1, .45), d: k % 2 ? 1 : -1, s: 1, v: rnd(.05, .13), l: rnd(.05, .075), ph: k, fear: 0 })) }); return w; };

export function hitWater(e) { // listens to impacts, after the glass has cracked
  const p = e.at?.pane, T = p && KINDS[p.o.k].tank; if (!T) return; const w = stateOf(p.o), d = [e.p[0] - p.f.c[0], e.p[1] - p.f.c[1], e.p[2] - p.f.c[2]], u = d[0] * p.f.r[0] + d[2] * p.f.r[2];
  for (const f of w.fish) { f.fear = 1; f.d = f.x > u ? 1 : -1; f.to = rnd(.05, .5); }
  w.slosh = Math.min(1, w.slosh + .35 * e.power); if (p.gone) w.gone = true; else if (e.damage === 'bullet' && w.holes.length < 6) w.holes.push([u, (e.p[1] - p.o.y - T.y) / T.h]);
}
// Fish wander, turn at the ends, flee from a hit, keep under the surface and end up on the gravel when the water is gone.
function swim(w, T, dt) {
  const end = T.w / 2 - .09, top = w.level * T.h * .94 - .045, dry = top < .06; for (const f of w.fish) { f.fear *= Math.exp(-dt * .8); if (f.x > end) f.d = -1; else if (f.x < -end) f.d = 1; else if (Math.random() < dt * .12) f.d = -f.d; if (Math.random() < dt * .25) f.to = rnd(.06, .5);
    f.s += (f.d - f.s) * Math.min(1, dt * (dry ? 0 : 5 + 8 * f.fear)); if (!dry) f.x = clamp(f.x + f.s * f.v * (1 + 6 * f.fear) * dt, -end - .03, end + .03); f.y += ((dry ? .028 : clamp(f.to, .05, top)) - f.y) * Math.min(1, dt * (dry ? 6 : .5 + 3 * f.fear)); if (!dry) f.y = Math.min(f.y, top); f.ph += dt * (dry ? 16 * (Math.sin(st.t * 1.7 + f.v * 90) > .6) : 7 + 60 * f.v * (1 + 2 * f.fear)); }
}
const lowest = w => w.gone ? .03 : Math.min(1, ...w.holes.map(h => h[1]));
export function moveWater(dt) {
  if (known.size > 16) for (const [id, w] of known) if (w.level === 1 && !live.some(o => o.id === id)) known.delete(id);   // only what was done to a tank is worth remembering
  waterInfo.leaking = 0; for (const o of live) { const T = KINDS[o.k].tank, w = T && known.get(o.id); if (!w) continue; swim(w, T, dt); w.slosh *= Math.exp(-dt * 1.1); const end = Math.max(.03, lowest(w)); if (w.level <= end + .001) continue;
    waterInfo.leaking++; const f = [Math.sin(o.yaw), Math.cos(o.yaw)], r = [f[1], -f[0]], area = T.w * T.d, was = w.level; let flow = 0; w.slosh = Math.max(w.slosh, .12);
    const jets = w.gone ? Array.from({ length: 5 }, () => [rnd(-.45, .45) * T.w, rnd(.05, .9) * w.level]) : w.holes; for (const [u, v] of jets) { const head = (w.level - v) * T.h; if (head <= 0) continue; const speed = w.gone ? rnd(.5, 1.9) : Math.sqrt(19.6 * head) * .75; flow += w.gone ? .012 : MOUTH * speed;
      w.owed += dt * (w.gone ? 26 : 42) * share(); while (w.owed >= 1) { w.owed--; const at = [o.x + r[0] * u + f[0] * (T.z + .02), o.y + T.y + v * T.h, o.z + r[1] * u + f[1] * (T.z + .02)], k = w.gone ? .35 : .05, V = [f[0] * speed + rnd(-k, k), rnd(-k, k), f[1] * speed + rnd(-k, k)]; const e = Math.random() * dt; at.forEach((x, a) => at[a] = x + V[a] * e); at[1] -= 4.9 * e * e; V[1] -= 9.8 * e;   // as if it left some time during this frame, or a jet would come in bunches
        piece(KIND.drop, at, V, [.62, .74, .76], w.gone ? rnd(.012, .03) : rnd(.005, .008), 1.1, landing(at, V, 1.1)); } } flush();
    w.level = Math.max(end, w.level - flow * dt / area / T.h); const s = spill(o, T, f); s.litres += (was - w.level) * area * T.h * 1000; waterInfo.spilled += (was - w.level) * area * T.h * 1000; w.heard -= dt; if (w.heard < 0) { w.heard = w.gone ? .3 : .55; playOwn('pour', w.gone ? .8 : .28, [o.x, .3, o.z]); }
    if (s.litres > s.drawn * 1.06 + .3) { s.drawn = s.litres; for (const q of slots) if (q.ready && Math.abs(q.i * RS + 3 - s.x) < 5 && Math.abs(q.j * RS + 3 - s.z) < 5) wet(q, s); } }
}
const share = () => FX.share[G.Qs.Q];
function spill(o, T, f) { let s = spills.get(o.id); if (!s) spills.set(o.id, s = { x: o.x + f[0] * (T.z + .55), z: o.z + f[1] * (T.z + .55), i: Math.floor(o.x / RS), j: Math.floor(o.z / RS), d: deck.d, litres: 0, drawn: 0 }); return s; }
// A puddle is written into the decay map the floors already read, so it reflects, darkens and soaks like every other one.
function wet(q, s) {
  if (q.i !== s.i || q.j !== s.j || s.d !== q.d || !q.field) return; const r = Math.min(1.75, .2 * Math.sqrt(s.litres)), F = q.field; for (let z = 0; z < FR; z++) for (let x = 0; x < FR; x++) { const dx = q.i * RS + (x + .5) / 8 - s.x, dz = q.j * RS + (z + .5) / 8 - s.z, d = Math.hypot(dx, dz) + .22 * Math.sin(dx * 4.1 + 1) * Math.sin(dz * 3.7) * r, k = clamp((r - d) / .35, 0, 1), o = (x + z * FR) * 4; if (k > 0) F[o] = Math.max(F[o], 215 * k); }
  q.wet = true; G.dev.queue.writeTexture({ texture: G.field, origin: [mod(q.i, NX) * FR, mod(q.j, NZ) * FR, mod(q.d, 3)] }, F, { bytesPerRow: FR * 4 }, [FR, FR]);
}
export const dryAll = () => { spills.clear(); known.clear(); };   // another ship
export function wetRoom(q) { for (const s of spills.values()) if (s.drawn) wet(q, s); }   // a room came back: so do its puddles
export const wetAt = (x, z) => { const q = slotOf(Math.floor(x / RS), Math.floor(z / RS)); return q.field && q.i === Math.floor(x / RS) && q.j === Math.floor(z / RS) ? q.field[(Math.floor((x - q.i * RS) * 8) + Math.floor((z - q.j * RS) * 8) * FR) * 4] / 255 : 0; };

export function drawTanks(p, vis) {
  if (!G.pTank) return; let n = 0; for (const o of live) { const T = KINDS[o.k].tank; if (!T || n >= MAX || !vis.some(v => v.s.i === Math.floor(o.x / RS) && v.s.j === Math.floor(o.z / RS))) continue; const f = [Math.sin(o.yaw), Math.cos(o.yaw)]; if ((cam.x - o.x) * f[0] + (cam.z - o.z) * f[1] < T.z) continue;
    const w = stateOf(o); w.fish.forEach((f, m) => { const a = (n * 8 + m) * 4; fish[a] = f.x; fish[a + 1] = f.y; fish[a + 2] = f.l * (Math.abs(f.s) < .15 ? .15 * (Math.sign(f.s) || 1) : f.s); fish[a + 3] = f.ph % 6.2832; }); const k = n++ * FL; data[k] = o.x; data[k + 1] = o.y + T.y; data[k + 2] = o.z; data[k + 3] = w.level; data[k + 4] = f[1]; data[k + 5] = f[0]; data[k + 6] = w.slosh; data[k + 7] = (o.x * 7.3 + o.z * 3.1) % 1; data[k + 8] = T.w; data[k + 9] = T.h; data[k + 10] = T.d; data[k + 11] = T.z; }
  waterInfo.tanks = n; if (!n) return; G.dev.queue.writeBuffer(G.tanks, 0, data, 0, n * FL); G.dev.queue.writeBuffer(G.fish, 0, fish, 0, n * 32); p.setPipeline(G.pTank); p.setBindGroup(1, G.bgTank); p.setVertexBuffer(0, G.tanks); p.draw(4, n);
}

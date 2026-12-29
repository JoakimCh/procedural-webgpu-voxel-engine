// Flying pieces: chips, dust, sparks, drops. Each is written to the GPU once, when it is born. From then on the vertex shader
// works out where it is from its age, so a piece in the air costs the CPU nothing and there is no per-frame upload.
import { FX } from './config.js';
import { SURFACES } from './surfaces.js';
import { G, st, solid } from './state.js';

const N = FX.bits, FL = 12, GRAV = 9.8, one = new Float32Array(FL * 64), bytes = new Uint8Array(one.buffer), ends = new Float32Array(N);
export const KIND = { chip: 0, dust: 1, spark: 2, drop: 3, flash: 4 };
let head = 0, live = 0; export const debrisInfo = { get live() { return live; } };
const rnd = (a = 1, b = 0) => b + (a - b) * Math.random();

// When does it land? Walked once along its path, in the voxels. Against a wall it loses its sideways speed and drops down along it.
export function landing(p, v, life) {
  for (let go = 0; go < 3; go++) { let free = false, t = 0; for (; t < life; t += .03) { const x = p[0] + v[0] * t, y = p[1] + v[1] * t - GRAV / 2 * t * t, z = p[2] + v[2] * t;
      if (y < .26) return t; const s = solid(x, y, z); if (!s) { free = true; continue; } if (!free) continue;
      if (v[1] - GRAV * t < 0 && !solid(x, Math.floor(y * 4) / 4 + .26, z)) return t;             // came down on top of something
      v[0] *= .25; v[2] *= .25; break; } if (t >= life) return life; }
  return life;
}
const put = []; // pieces of this impact, written together
export function piece(kind, p, v, c, size, life, land = life) { if (put.length < 64) put.push([kind, p, v, c, size, life, land]); }
export function flush() {
  if (!put.length) return; if (!G.bits) { put.length = 0; return; } let from = head, k = 0; const send = n => { if (n) G.dev.queue.writeBuffer(G.bits, from * FL * 4, one, 0, n * FL); };
  for (const [kind, p, v, c, size, life, land] of put) { const o = k * FL; one[o] = p[0]; one[o + 1] = p[1]; one[o + 2] = p[2]; one[o + 3] = st.t % 1e4; one[o + 4] = v[0]; one[o + 5] = v[1]; one[o + 6] = v[2]; one[o + 7] = land; for (let e = 0; e < 3; e++) bytes[(o + 8) * 4 + e] = Math.max(0, Math.min(255, c[e] * 255)); bytes[(o + 8) * 4 + 3] = kind; one[o + 9] = size; one[o + 10] = life; one[o + 11] = Math.random();
    ends[head] = st.t + life; k++; head = (head + 1) % N; live = Math.min(N, live + 1); if (!head) { send(k); from = 0; k = 0; } }
  send(k); put.length = 0;
}
export function addDebris(e) {
  const a = e.answer, S = SURFACES[e.surface], c = S.debris ?? e.colour.map(x => x * x * .9), n = e.n, pw = Math.min(1.4, .5 + .5 * e.power), many = x => Math.round((x || 0) * FX.share[G.Qs.Q] * pw), p0 = e.p.map((x, k) => x + n[k] * .012);
  const dn = e.d[0] * n[0] + e.d[1] * n[1] + e.d[2] * n[2], out = e.d.map((x, k) => (x - 2 * dn * n[k]) * .45 + n[k] * .75);      // halfway between straight out and bouncing off
  const fly = (s, w) => out.map((x, k) => (x + (Math.random() - .5) * w) * s);
  for (let k = many(a.chips); k--;) { const v = fly(rnd(1.2, 3.4) * (.5 + S.hard), 1.3), size = rnd(.004, .013) * (Math.random() < .2 ? 1.7 : 1), f = rnd(.6, 1.05), life = rnd(2.5, 5); v[1] += .6; piece(KIND.chip, p0, v, c.map(x => x * f), size, life, landing(p0, v, life)); }
  for (let k = many(a.sparks); k--;) { const v = fly(rnd(2.5, 7), 1.5); piece(KIND.spark, p0, v, [1, .72, .36], rnd(.0012, .0022), rnd(.12, .45)); }
  for (let k = many(a.drops); k--;) { const v = [rnd(1.1, -1.1), rnd(1.4, 3.4), rnd(1.1, -1.1)], life = 1.2; piece(KIND.drop, p0, v, c, rnd(.004, .01), landing(p0, v, life)); }
  for (let k = a.dust ? Math.max(1, many(a.dust)) : 0; k--;) piece(KIND.dust, p0, n.map(x => x * rnd(.4, 1.1) + (Math.random() - .5) * .4), c.map(x => x * .9), rnd(.05, .11), rnd(.7, 1.5));
  flush();
}
export function clearDebris() { live = 0; head = 0; }
export function drawDebris(p) {
  while (live && ends[(head - live + N) % N] < st.t) live--; if (!live || !G.pBits) return;
  const from = (head - live + N) % N, a = Math.min(live, N - from); p.setPipeline(G.pBits); p.setVertexBuffer(0, G.bits); p.draw(4, a, 0, from); if (live > a) p.draw(4, live - a, 0, 0);
}

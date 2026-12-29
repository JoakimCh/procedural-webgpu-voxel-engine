// Panes that crack and shatter: mirrors, and any other flat glass on an object (KINDS[k].pane).
// A pane is a set of flat pieces. Whole, it is one piece. A hit cuts it into pieces around that very point; they stay in
// place, each tilted a little. When it breaks, each piece is given a speed and a landing time and the GPU does the rest, as in
// debris.js. Pieces near the edge may stay in the frame.
import { RS } from './world.js';
import { FX } from './config.js';
import { SURF, SURFACES } from './surfaces.js';
import { KINDS } from './props.js';
import { cam, st, G } from './state.js';
import { live } from './objects.js';
import { landing, piece, flush, KIND } from './debris.js';
import { playOwn } from './sound.js';
import { extra } from './raycast.js';

const N = FX.panes, V = FX.paneVerts, FL = 16, REST = 1e8, data = new Float32Array(V * FL), slots = new Array(N).fill(null), known = new Map();   // known: id -> what was done to it
export const glassInfo = { panes: 0, drawn: 0, broken: 0, mirror: null };
const rnd = (a, b) => a + (b - a) * Math.random();

// Pane space: u to the right, v up, from the middle. The pane's object gives place and turn.
const frameOf = o => { const P = KINDS[o.k].pane, s = Math.sin(o.yaw), c = Math.cos(o.yaw), n = [s, 0, c]; return { P, n, r: [c, 0, -s], c: [o.x + s * P.z, o.y + P.y, o.z + c * P.z] }; };
const place = (f, u, v) => [f.c[0] + f.r[0] * u, f.c[1] + v, f.c[2] + f.r[2] * u];

// Pieces around a hit: uneven rays and rings, cut to the pane's outline.
function shatter(P, hu, hv, seed) {
  let q = seed | 1; const R = () => (q = Math.imul(q, 48271) & 0x7fffffff) / 0x7fffffff, W = P.w / 2, H = P.h / 2, rays = 11 + Math.floor(R() * 4), far = Math.hypot(P.w, P.h), rings = [0, .055 + .02 * R(), .16 + .05 * R(), .38 + .1 * R(), far], out = [];
  const an = Array.from({ length: rays }, (_, k) => (k + .75 * R()) / rays * 6.2832), at = rings.map((r, k) => an.map(() => r * (k && k < 4 ? .75 + .5 * R() : 1))), pt = (k, m) => { const a = an[m % rays] + (k > 1 ? .05 * Math.sin(k * 3 + m) : 0), r = at[k][m % rays]; return [hu + Math.cos(a) * r, hv + Math.sin(a) * r]; };
  const cut = (S, ax, s, lim) => { const o = []; S.forEach((a, k) => { const b = S[(k + 1) % S.length], da = lim - s * a[ax], db = lim - s * b[ax]; if (da >= 0) o.push(a); if (da * db < 0) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }); return o; };
  for (let k = 1; k < rings.length; k++) for (let m = 0; m < rays; m++) { let S = k === 1 ? [[hu, hv], pt(1, m), pt(1, m + 1)] : [pt(k - 1, m), pt(k, m), pt(k, m + 1), pt(k - 1, m + 1)]; for (const [ax, s, l] of [[0, 1, W], [0, -1, W], [1, 1, H], [1, -1, H]]) S = cut(S, ax, s, l); if (S.length > 2) out.push({ S, ring: k, edge: S.some(p => Math.abs(p[0]) > W - .002 || Math.abs(p[1]) > H - .002) }); }
  return out;
}
const whole = P => [{ S: [[-P.w / 2, -P.h / 2], [P.w / 2, -P.h / 2], [P.w / 2, P.h / 2], [-P.w / 2, P.h / 2]], ring: 0, edge: true }];

function write(id, s) { // vertices of every piece: a fan around its middle. Four vec4: offset + rim (0 at the edge), middle + seed, speed + birth, normal + landing time
  let w = 0; const f = s.f, put = (a, x, y, z, d) => { data[a] = x; data[a + 1] = y; data[a + 2] = z; data[a + 3] = d; };
  for (const p of s.bits) { if (w + p.S.length * 3 > V) break; const m = [0, 1].map(e => p.S.reduce((a, q) => a + q[e], 0) / p.S.length), c = place(f, ...m), t = s.cracks ? p.tilt : [0, 0], n = [0, 1, 2].map(e => f.n[e] + f.r[e] * t[0] + (e === 1 ? t[1] : 0)), kind = f.P.mirror ? 1 : 0;
    for (let k = 0; k < p.S.length; k++) for (const [q, rim] of [[m, 1], [p.S[k], 0], [p.S[(k + 1) % p.S.length], 0]]) { const o = w++ * FL, du = q[0] - m[0], dv = q[1] - m[1]; put(o, f.r[0] * du, dv, f.r[2] * du, rim); put(o + 4, ...c, p.seed); put(o + 8, ...(p.v || [0, 0, 0]), p.v ? p.born : REST); put(o + 12, ...n, (p.v ? p.land : 0) + kind * 100); } }
  s.n = w; if (G.panes && w) G.dev.queue.writeBuffer(G.panes, id * V * FL * 4, data, 0, w * FL);
}
const dress = s => s.bits.forEach(p => { p.seed = Math.random(); p.tilt = [rnd(-.035, .035), rnd(-.035, .035)]; });

function release(s, e, all) { // let go: nearest the hit first
  const f = s.f, t0 = st.t % 1e4; let left = 0; s.bits.forEach(p => { if (p.v) return; const m = [0, 1].map(k => p.S.reduce((a, q) => a + q[k], 0) / p.S.length), d = Math.hypot(m[0] - s.hit[0], m[1] - s.hit[1]); if (!all && p.ring > 2 || p.edge && p.ring > 2 && Math.random() < (all ? .22 : 1)) { left++; return; }
    const c = place(f, ...m), push = rnd(.3, 1.1) * (e.power + .3) / (1 + d * 3), side = [m[0] - s.hit[0], m[1] - s.hit[1]].map(x => x * rnd(.6, 1.6)); p.v = [0, 1, 2].map(k => f.n[k] * push + f.r[k] * side[0] + (k === 1 ? side[1] * .5 : 0)); p.born = t0 + d * rnd(.1, .35); p.land = landing(c, p.v, 3); });
  const c = place(f, ...s.hit); for (let k = 0; k < 26 * FX.share[G.Qs.Q]; k++) { const v = [0, 1, 2].map(a => f.n[a] * rnd(.4, 2.2) + rnd(-1, 1) * .9), at = place(f, s.hit[0] + rnd(-.2, .2), Math.max(-f.P.h / 2, s.hit[1] + rnd(-.3, .2))).map((x, a) => x + f.n[a] * .02); const life = rnd(3, 6); piece(KIND.chip, at, v, SURFACES[SURF.glass].debris, rnd(.004, .01), life, landing(at, v, life)); } flush(); playOwn('shatter', all ? 1 : .6, c); return left;
}
export function breakGlass(e) { // listens to impacts
  const s = e.at?.pane; if (!s || !s.o.alive) return; const d = e.p.map((x, k) => x - s.f.c[k]), hu = d[0] * s.f.r[0] + d[2] * s.f.r[2], hv = d[1];
  s.cracks++; if (s.cracks === 1) { s.hit = [hu, hv]; s.bits = shatter(s.f.P, hu, hv, Math.random() * 1e9); dress(s); if (e.damage === 'bullet') s.bits.forEach(p => { if (p.ring === 1) { p.v = p.S[0].map(() => 0); p.v = s.f.n.map(x => x * rnd(.6, 1.6) + rnd(-.4, .4)); p.born = st.t % 1e4; p.land = landing(e.p.map((x, k) => x + s.f.n[k] * .02), p.v, 3); } }); }
  if (s.cracks >= (e.damage === 'bullet' ? s.f.P.tough ?? 3 : 1)) { if (!s.gone) glassInfo.broken++; s.gone = true; s.hit = [hu, hv]; release(s, e, true); }
  known.set(s.o.id, s); write(s.id, s);
}
const spots = o => KINDS[o.k].pane && Math.hypot(o.x - cam.x, o.z - cam.z);
let seenVersion = -1;
export function movePanes(version) { // give the nearest panes a slot
  if (version === seenVersion || !G.panes) return; seenVersion = version; const near = live.filter(o => KINDS[o.k].pane).sort((a, b) => spots(a) - spots(b)).slice(0, N), ids = new Set(near.map(o => o.id));
  slots.forEach((s, k) => { if (s && !ids.has(s.o.id)) slots[k] = null; });
  for (const o of near) { let s = slots.find(s => s?.o.id === o.id); if (s && s.o === o) continue; const id = s ? s.id : slots.indexOf(null); s = known.get(o.id) || { cracks: 0, gone: false, bits: whole(KINDS[o.k].pane), hit: [0, 0] }; if (!s.cracks) dress(s); for (const p of s.bits) if (p.v) p.born = Math.min(p.born, st.t % 1e4 - 9) ; Object.assign(s, { o, id, f: frameOf(o) }); slots[id] = s; write(id, s); }
  glassInfo.panes = slots.filter(Boolean).length;
}
export const mendAll = () => known.clear();   // another ship
export function clearPanes() { slots.fill(null); seenVersion = -1; }

// Rays meet the pieces that are still in place.
extra.push((o, d, best) => { let hit = null; for (const s of slots) { if (!s) continue; const { n, c, r } = s.f, dn = d[0] * n[0] + d[2] * n[2]; if (dn > -1e-3) continue; const t = ((c[0] - o[0]) * n[0] + (c[2] - o[2]) * n[2]) / dn; if (t < .02 || t >= best) continue; const p = o.map((x, k) => x + d[k] * t), u = (p[0] - c[0]) * r[0] + (p[2] - c[2]) * r[2], v = p[1] - c[1];
  const inside = S => { let g = true; for (let k = 0; k < S.length; k++) { const a = S[k], b = S[(k + 1) % S.length]; if ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]) < -1e-7) { g = false; break; } } return g; }; if (!s.bits.some(q => !q.v && inside(q.S))) continue;
  best = t; hit = { t, p, n, local: n, surface: SURF.glass, colour: [.8, .85, .85], at: { pane: s }, shape: null }; } return hit; });

// ---------------------------------------------------------------- drawing
const inView = (s, vis) => vis.some(v => v.s.i === Math.floor(s.o.x / RS) && v.s.j === Math.floor(s.o.z / RS));
// The mirror worth a true reflection this frame: the nearest one that faces the eye and is on the screen.
export function pickMirror(vp, vis) {
  let best = null, bd = 9; for (const s of slots) { if (!s || !s.f.P.mirror || s.gone || !inView(s, vis)) continue; const { c, n, P } = s.f, e = [cam.x - c[0], cam.y - c[1], cam.z - c[2]], dn = e[0] * n[0] + e[2] * n[2], d = Math.hypot(...e); if (dn < .03 || d > bd) continue;
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9, behind = 0; for (const u of [-.5, .5]) for (const v of [-.5, .5]) { const p = place(s.f, u * P.w, v * P.h), w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; if (w < .05) { behind++; continue; } const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (behind === 4 || !behind && (x0 > 1 || x1 < -1 || y0 > 1 || y1 < -1)) continue; bd = d; const m = s.cracks ? .09 : .01; best = { s, rect: behind ? [-1, -1, 1, 1] : [Math.max(-1, x0 - m), Math.max(-1, y0 - m), Math.min(1, x1 + m), Math.min(1, y1 + m)] }; }
  glassInfo.mirror = best?.s.o.id ?? null; return best;
}
export function drawPanes(p, vis, mirror) {
  if (!G.pPane) return; let bound = false; glassInfo.drawn = 0;
  for (const s of slots) if (s && inView(s, vis)) { if (!bound) { bound = true; p.setPipeline(G.pPane); p.setBindGroup(1, G.bgPane); p.setVertexBuffer(0, G.panes); } p.draw(s.n, 1, s.id * V, mirror?.s === s ? 1 : 0); glassInfo.drawn++; }   // instance 1: has its own reflection
}

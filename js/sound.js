// Sound, also made from maths: a hit is a handful of fading notes plus a crunch of filtered noise, both listed in surfaces.js.
// Every surface and kind of damage is worked out once, in small steps after the first touch, then only played back.
import { FX } from './config.js';
import { SURFACES, SURF } from './surfaces.js';
import { KINDS } from './props.js';
import { cam, st } from './state.js';

// What the striking thing changes: pitch of the notes, their loudness and length, and how much crunch.
export const STRIKES = { bullet: { pitch: 1.12, notes: .75, ring: .6, noise: 1.35 }, blunt: { pitch: 1, notes: 1.15, ring: 1.5, noise: .7, own: [[1290, .1, .3], [3420, .07, .22]] } };   // own: the crowbar rings too
const TAKES = 2; let ctx = null, out = null, room = null, voices = 0; const made = new Map(), todo = [];
export const soundInfo = { get state() { return ctx?.state ?? 'off'; }, get made() { return made.size; }, get voices() { return voices; }, ms: 0 };

export function synth(rate, S, how, seed) { // pure maths: returns the samples
  const len = Math.floor(rate * Math.min(1.1, .12 + 5 * Math.max(.02, S.noise[1], ...S.modes.map(m => m[2] * how.ring)))), a = new Float32Array(len); let q = seed * 7919 + 1; const rnd = () => (q = Math.imul(q, 48271) & 0x7fffffff) / 0x7fffffff * 2 - 1;
  for (const [f, g, d] of [...S.modes.map(m => [m[0] * how.pitch, m[1] * how.notes, m[2] * how.ring]), ...(how.own || [])]) { const w = 2 * Math.PI * f * (1 + rnd() * .025) / rate; if (w > 2.8) continue; const r = Math.exp(-1 / (d * .35 * rate)), k = 2 * r * Math.cos(w), rr = r * r; let y1 = Math.sin(w) * g * (1 + rnd() * .3), y2 = 0; for (let n = 1; n < len; n++) { a[n] += y1; const y = k * y1 - rr * y2; y2 = y1; y1 = y; } }
  const [g, d, lo, hi] = S.noise, kl = 1 - Math.exp(-2 * Math.PI * hi / rate), kh = 1 - Math.exp(-2 * Math.PI * lo / rate), fade = Math.exp(-1 / (d * rate)); let l = 0, h = 0, e = g * how.noise; for (let n = 0; n < len; n++) { l += (rnd() - l) * kl; h += (l - h) * kh; a[n] += (l - h) * e; e *= fade; }
  let top = 0; for (const x of a) top = Math.max(top, Math.abs(x)); const tail = rate * .02; for (let n = 0; n < len; n++) a[n] *= .8 / (top || 1) * Math.min(1, (len - n) / tail); return a;
}
const OWN = { // sounds that belong to a tool, not to a surface
  shot: { modes: [[92, 1, .09], [168, .7, .06]], noise: [1.5, .07, 60, 5200] }, swing: { modes: [], noise: [.5, .09, 300, 1500] }, click: { modes: [[2100, .5, .02], [3300, .4, .015]], noise: [.4, .008, 1500, 9000] } }, PLAIN = { pitch: 1, notes: 1, ring: 1, noise: 1 };
const buffer = (key, S, how) => { if (made.has(key)) return made.get(key); const t = performance.now(), list = Array.from({ length: TAKES }, (_, k) => { const a = synth(ctx.sampleRate, S, how, k + 1), b = ctx.createBuffer(1, a.length, ctx.sampleRate); b.copyToChannel(a, 0); return b; }); made.set(key, list); soundInfo.ms = Math.max(soundInfo.ms, performance.now() - t); return list; };

export function soundOn() { // browsers only allow sound after a touch or a key
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; } const A = globalThis.AudioContext || globalThis.webkitAudioContext; if (!A) return; try { ctx = new A({ latencyHint: 'interactive' }); } catch { return; }
  out = ctx.createDynamicsCompressor(); const g = ctx.createGain(); g.gain.value = .7; out.connect(g).connect(ctx.destination);
  const n = Math.floor(ctx.sampleRate * .7), ir = ctx.createBuffer(2, n, ctx.sampleRate); for (const c of [0, 1]) { const a = ir.getChannelData(c); let l = 0; for (let k = 0; k < n; k++) { l += (Math.random() * 2 - 1 - l) * .35; a[k] = l * Math.exp(-k / n * 6); } } room = ctx.createConvolver(); room.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .5; room.connect(wet).connect(out);
  for (const k in OWN) todo.push(() => buffer(k, OWN[k], PLAIN)); for (const S of SURFACES) for (const d in STRIKES) todo.push(() => buffer(S.name + d, S.sound, STRIKES[d]));
  const step = () => { todo.shift()?.(); if (todo.length) setTimeout(step, 40); }; setTimeout(step, 60);
}
function play(list, p, gain, pitch = 1) {
  if (!ctx || ctx.state !== 'running' || voices >= FX.voices) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = list[Math.random() * list.length | 0]; s.playbackRate.value = pitch * (.95 + .1 * Math.random());
  let last = s; if (p) { const x = p[0] - cam.x, y = p[1] - cam.y, z = p[2] - cam.z, d = Math.hypot(x, y, z), pan = ctx.createStereoPanner(), far = ctx.createBiquadFilter(); gain /= 1 + d * .35; pan.pan.value = (x * Math.cos(cam.yaw) + z * Math.sin(cam.yaw)) / (d + 1) * .8; far.type = 'lowpass'; far.frequency.value = 16000 / (1 + d * .12); s.connect(far).connect(pan); last = pan; }
  g.gain.value = gain; last.connect(g); g.connect(out); g.connect(room); voices++; s.onended = () => { voices--; g.disconnect(); }; s.start();
}
export const playOwn = (name, gain = 1, p = null) => { if (ctx) play(buffer(name, OWN[name], PLAIN), p, gain); };
export function playHit(e) { if (!ctx) return; const S = SURFACES[e.surface], how = STRIKES[e.damage] || PLAIN; if (S.sound) play(buffer(S.name + e.damage, S.sound, how), e.p, .35 + .65 * Math.min(1, e.power), KINDS[e.at?.o?.k]?.tone ?? 1); }

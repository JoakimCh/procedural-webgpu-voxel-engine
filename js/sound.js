// Sound, also made from maths: a hit is a handful of fading notes plus a crunch of filtered noise, both listed in surfaces.js.
// Every surface and kind of damage is worked out once, after the first touch (synth.js), then only played back.
import { FX } from './config.js';
import { SURFACES } from './surfaces.js';
import { takes } from './synth.js';
import { KINDS } from './props.js';
import { st, cam, store } from './state.js';

// What the striking thing changes: pitch of the notes, their loudness and length, and how much crunch.
export const STRIKES = { bullet: { pitch: 1.12, notes: .75, ring: .6, noise: 1.35 }, blunt: { pitch: 1, notes: 1.15, ring: 1.5, noise: .7, own: [[1290, .1, .3], [3420, .07, .22]] }, step: { pitch: .8, notes: .3, ring: .25, noise: 1.1 } };   // own: the crowbar rings too. step: a shoe
const TAKES = 2; let ctx = null, loud = null, out = null, room = null, voices = 0; const made = new Map();
export const soundInfo = { get state() { return ctx?.state ?? 'off'; }, get made() { return made.size; }, get voices() { return voices; } };

const OWN = { // sounds that belong to a tool, not to a surface
  shatter: { modes: [[2900, .25, .3], [4170, .35, .42], [5600, .35, .5], [7300, .3, .36], [9100, .2, .3]], noise: [1.2, .16, 2200, 15000] },
  pour: { modes: [[380, .35, .12], [620, .35, .16], [890, .3, .12], [1340, .2, .08]], noise: [.8, .16, 350, 4200] },
  chime: { modes: [[660, .5, .5], [880, .4, .7], [1320, .12, .5]], noise: [0, .02, 800, 3000] }, bell: { modes: [[1180, .8, .5], [2790, .4, .3], [4310, .2, .2]], noise: [.2, .01, 2000, 9000] }, rail: { modes: [[140, .5, .07], [430, .25, .05]], noise: [.7, .05, 120, 2600] },
  shot: { modes: [[92, 1, .09], [168, .7, .06]], noise: [1.5, .07, 60, 5200] }, swing: { modes: [], noise: [.5, .09, 300, 1500] }, click: { modes: [[2100, .5, .02], [3300, .4, .015]], noise: [.4, .008, 1500, 9000] },
  // the ship itself, see ambience.js. Those with loop never end
  deep: { loop: 8, hums: [[41, 1], [62, .6], [83, .45], [124, .28], [187, .1]], noise: [.5, 25, 150], sway: [.25, .3] }, air: { loop: 7, hums: [], noise: [1, 110, 750], sway: [.29, .18] }, hum: { loop: 4, hums: [[100, 1], [200, .55], [300, .4], [500, .16], [700, .08]], noise: [.04, 1500, 6000], sway: [.5, .08] },
  drip: { modes: [[1150, .8, .05], [1720, .5, .035], [2600, .2, .02]], noise: [.08, .01, 1500, 6000] }, strain: { modes: [[73, 1, .45], [117, .7, .4], [188, .4, .3], [251, .25, .22]], noise: [.35, .2, 50, 420] }, tick: { modes: [[2200, .5, .03], [3700, .4, .02]], noise: [.3, .005, 1500, 8000] },
  knock: { modes: [[210, 1, .08], [460, .6, .06], [980, .3, .04]], noise: [.3, .01, 200, 2000] }, crackle: { modes: [[100, .3, .03]], noise: [1, .03, 2500, 14000] } }, PLAIN = { pitch: 1, notes: 1, ring: 1, noise: 1 };
const keep = (key, takes) => made.set(key, takes.map(a => { const b = ctx.createBuffer(1, a.length, ctx.sampleRate); b.copyToChannel(a, 0); return b; }));
function makeAll(list) { // [key, sound, strike]: in a worker of its own, which ends when it is done
  const here = () => { const [key, S, how] = list.shift() ?? []; if (!key) return; keep(key, takes(ctx.sampleRate, S, how, TAKES)); setTimeout(here, 60); };
  try { const w = new Worker(new URL('./synth.js', import.meta.url), { type: 'module' }); w.onmessage = e => { if (e.data) keep(...e.data); else w.terminate(); }; w.onerror = () => { w.terminate(); list = list.filter(l => !made.has(l[0])); here(); }; w.postMessage({ rate: ctx.sampleRate, n: TAKES, list }); } catch { here(); }
}

export const hush = on => { if (on) ctx?.suspend(); else if (ctx?.state === 'suspended') ctx.resume(); };   // the game stands still
export function soundOn() { // browsers only allow sound after a touch or a key
  if (st.paused) return; if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; } const A = globalThis.AudioContext || globalThis.webkitAudioContext; if (!A) return; try { ctx = new A({ latencyHint: 'interactive' }); } catch { return; }
  out = ctx.createDynamicsCompressor(); loud = ctx.createGain(); loud.gain.value = volume.all ? .7 : 0; out.connect(loud).connect(ctx.destination);
  const n = Math.floor(ctx.sampleRate * .7), ir = ctx.createBuffer(2, n, ctx.sampleRate); for (const c of [0, 1]) { const a = ir.getChannelData(c); let l = 0; for (let k = 0; k < n; k++) { l += (Math.random() * 2 - 1 - l) * .35; a[k] = l * Math.exp(-k / n * 6); } } room = ctx.createConvolver(); room.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .5; room.connect(wet).connect(out);
  makeAll([...Object.entries(OWN).map(([k, S]) => [k, S, PLAIN]), ...SURFACES.flatMap(S => S.sound ? Object.entries(STRIKES).map(([d, how]) => [S.name + d, S.sound, how]) : [])]);
}
function play(list, p, gain, pitch = 1) {
  if (!list || !ctx || ctx.state !== 'running' || voices >= FX.voices) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = list[Math.random() * list.length | 0]; s.playbackRate.value = pitch * (.95 + .1 * Math.random());
  let last = s; if (p) { const x = p[0] - cam.x, y = p[1] - cam.y, z = p[2] - cam.z, d = Math.hypot(x, y, z), pan = ctx.createStereoPanner(), far = ctx.createBiquadFilter(); gain /= 1 + d * .35; pan.pan.value = (x * Math.cos(cam.yaw) + z * Math.sin(cam.yaw)) / (d + 1) * .8; far.type = 'lowpass'; far.frequency.value = 16000 / (1 + d * .12); s.connect(far).connect(pan); last = pan; }
  g.gain.value = gain; last.connect(g); g.connect(out); g.connect(room); voices++; s.onended = () => { voices--; g.disconnect(); }; s.start();
}
export const playOwn = (name, gain = 1, p = null, pitch = 1) => { if (ctx) play(made.get(name), p, gain, pitch); };
export const playStep = (surface, gain, foot) => { if (ctx) play(made.get(SURFACES[surface].name + 'step'), null, gain * .16, foot ? 1.04 : .96); };
// A sound that goes on for ever and only gets louder and softer. One that is silent costs nothing: it is stopped.
const beds = {}; export function setBed(name, gain) {
  const list = made.get(name); if (!list || !ctx || ctx.state !== 'running') return; let b = beds[name]; const t = ctx.currentTime;
  if (!b) { if (gain < .002) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = list[0]; s.loop = true; g.gain.value = 0; s.connect(g).connect(out); s.start(0, Math.random() * s.buffer.duration); b = beds[name] = { s, g, off: 0 }; }
  b.g.gain.setTargetAtTime(gain, t, .7); if (gain >= .002) b.off = 0; else if (!b.off) b.off = t + 5; else if (t > b.off) { b.s.stop(); b.g.disconnect(); delete beds[name]; }
}
export const volume = { all: store.get('deck-sound') !== '0', ship: store.get('deck-sound-ship') !== '0', steps: store.get('deck-sound-steps') !== '0' };
export function setVolume(k, on) { volume[k] = on; store.set(k === 'all' ? 'deck-sound' : 'deck-sound-' + k, on ? '1' : '0'); if (k === 'all' && ctx) loud.gain.value = on ? .7 : 0; }
export function playHit(e) { if (!ctx) return; const n = SURFACES[e.surface].name; play(made.get(n + e.damage) ?? made.get(n + 'blunt'), e.p, .35 + .65 * Math.min(1, e.power), KINDS[e.at?.o?.k]?.tone ?? 1); }

// Speed as the player gets it: the page's own loop, in real time. For real devices (tools/device.mjs); a software GPU says nothing.
import { E, st, cam, keys, S, visit, pause, label } from './kit.js';
import { tram, go } from '../../js/tram.js';
// Only pictures that were really drawn count: with the GPU behind, the screen still asks for one on time, but the page lets it pass (loop()).
// Times are the screen's, not when the page got round to it.
async function frames(ms) { const a = [], s = []; let run = true, l = 0, drawn = st.frame, t0 = 0, asked = 0; requestAnimationFrame(function f(n) { t0 ||= n; asked++; if (st.frame !== drawn) { drawn = st.frame; if (l) a.push(n - l); l = n; s.push(st.scale); } if (run) requestAnimationFrame(f); }); await pause(ms); run = false; const mean = a.reduce((x, y) => x + y, 0) / a.length, o = [...a].sort((x, y) => x - y), gpu = Object.values(E.info.gpu).reduce((x, y) => x + y, 0);
  return { ok: a.length > 10, fps: +(1000 / mean).toFixed(1), 'at 60': Math.round(100 * a.filter(x => x < 20).length / a.length) + '%', 'slowest 1%': Math.round(o[Math.floor(o.length * .99)]) + ' ms', resolution: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(2), 'gpu ms': +gpu.toFixed(1), asked: +(asked / (l - t0) * 1000).toFixed(1) }; }
export const live = true;   // needs the page's own loop
export const checks = {
  async tour() { st.tour = true; await pause(2000); return frames(25000); },
  async tram() { const T = S().tram; if (!T) return { ok: true, note: 'no tram on this ship' }; st.tour = false; const q = T.stops[0]; await visit(T.d, q.x, T.z); await pause(500); const c = tram.car; c.power = true; c.x = q.x * 6 + 3; c.to = null; Object.assign(cam, { x: c.x, z: c.z, yaw: Math.PI / 2, pitch: -.03 }); await pause(300); go(T.stops.at(-1)); await pause(2500); const halts = []; let v = c.v; const eye = setInterval(() => { if (v > 1 && Math.abs(c.v) < v - .5 && c.to) halts.push(`${(c.x / 6).toFixed(1)}: ${tram.why() || 'braking'}`); v = Math.abs(c.v); }, 250), r = await frames(20000); clearInterval(eye); return { halts: halts.slice(0, 6), ...r, said: label() }; },
  // The most that can be in sight: along the second deck of a great hall, looking down into it.
  async hall() { const r = S().rooms.find(r => r.type === 'atrium' && r.tall > 1); if (!r) return { ok: true, note: 'no great hall on this ship' }; st.tour = false; await visit(r.d + 1, r.x + 1, r.z, Math.PI / 2); Object.assign(cam, { z: r.z * 6 + 1.6, yaw: Math.PI / 2 + .12, pitch: -.15 }); const from = cam.x; keys.KeyW = 1; const turn = setInterval(() => { cam.yaw = Math.PI / 2 + .12; }, 16); await pause(800); const o = await frames(14000); clearInterval(turn); keys.KeyW = 0; return { ...o, metres: Math.round(cam.x - from), drawn: E.vis.length }; },
  // A rotten mess hall from its corner, looking down a little: wood all over, and most of it decayed.
  async rot() { const r = S().rooms.filter(r => r.type === 'mess' && r.state === 'rotten').sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!r) return { ok: true, note: 'no rotten mess hall' }; st.tour = false; await visit(r.d, r.x, r.z); let b = null; for (let x = 1.2; x < 5; x += .5) for (let z = 1.2; z < 5; z += .5) { const p = [r.x * 6 + x, r.z * 6 + z]; if (!E.solid(p[0], 1.65, p[1]) && !E.solid(p[0], .4, p[1]) && !(b && b[2] <= x + z)) b = [...p, x + z]; } Object.assign(cam, { x: b[0], z: b[1], yaw: Math.PI * .75, pitch: -.35 }); await pause(3000); return { ...await frames(10000), room: r.code }; },
  // What makes a frame late? The screen's own clock, the time the page's code takes, the times it was handed over late, and which of its
  // jobs ran in the slow ones. Once as played, and once with a small picture, which takes the GPU's share away.
  async late() {
    const { G } = E, raf = window.requestAnimationFrame, out = {}, stamps = [], code = [], wait = []; let jobs = []; st.tour = true;
    window.requestAnimationFrame = f => raf.call(window, t => { const a = performance.now(); f(t); const b = performance.now(); if (t !== stamps.at(-1)?.t) stamps.push({ t, late: a - t, code: 0, q: G.queued, tick: E.info.draws }); stamps.at(-1).code += b - a; });
    const see = new PerformanceObserver(l => jobs.push(...l.getEntries().map(e => [Math.round(e.startTime), Math.round(e.duration)]))); see.observe({ entryTypes: ['longtask'] });
    const sum = () => { const q = stamps.splice(0), d = q.slice(1).map((s, k) => s.t - q[k].t), o = (a, p) => +[...a].sort((x, y) => x - y)[Math.floor(a.length * p)].toFixed(1), slow = q.slice(1).filter((s, k) => d[k] > 25), gpu = Object.fromEntries(Object.entries(E.info.gpu).map(([k, v]) => [k, +v.toFixed(1)])); const r = { frames: d.length, 'on time': Math.round(100 * d.filter(x => x < 20).length / d.length) + '%', 'gap 50/90/99%': [o(d, .5), o(d, .9), o(d, .99)], 'code 50/90/99%': [o(q.map(s => s.code), .5), o(q.map(s => s.code), .9), o(q.map(s => s.code), .99)], 'handed over late 50/90%': [o(q.map(s => s.late), .5), o(q.map(s => s.late), .9)], 'slow frames': slow.length, 'of those with 3 waiting': slow.filter(s => s.q > 2).length, 'long jobs': jobs.length, 'longest': Math.max(0, ...jobs.map(j => j[1])), scale: st.scale, gpu }; jobs = []; return r; };
    try { await pause(3000); stamps.length = 0; jobs = []; await pause(12000); out.played = sum(); const low = G.Qs.minScale; G.Qs.minScale = .2; const hold = setInterval(() => { st.scale = .25; }, 5); await pause(2500); stamps.length = 0; jobs = []; await pause(12000); out.small = sum(); clearInterval(hold); G.Qs.minScale = low; } finally { window.requestAnimationFrame = raf; see.disconnect(); }
    return { ok: true, ...out };
  },
  // The same walk at fixed resolutions, to see where frames really start to come late. Compare with what the game picks for itself.
  async steps() {
    const { G } = E, out = {}; let want = 1; const { tourStart } = await import('../../js/game.js'), low = G.Qs.minScale, hold = setInterval(() => { st.scale = want; }, 4); G.Qs.minScale = .2; st.tour = true;
    try { for (want of [1, .9, .8, .7, .6, .5]) { tourStart(7); await pause(2500); const r = await frames(7000); out[want] = [r.fps, r['at 60'], r['slowest 1%'], r['gpu ms']]; } } finally { clearInterval(hold); G.Qs.minScale = low; } return { ok: true, 'by resolution, fps drawn, on time, slowest 1%, gpu ms': out };
  },
  // The cost of one setting without the luck of a walk: the same few places, pictures sent off without waiting, the time until the last is done.
  // Compare runs with --effects='{"shade":0}' and '{"shade":1}', by turns.
  async still() {
    const out = { ok: true, bits: E.G.half ? '16bit' : '32bit' }, frame = () => { E.simulate(1 / 60); st.scale = E.G.qn === 'low' ? .5 : .8; E.frame(1 / 60); }, raf = window.requestAnimationFrame; st.tour = st.robots = st.animals = false;
    window.requestAnimationFrame = f => raf.call(window, t => { if (f.name !== 'loop') f(t); else later = f; }); let later = null; await pause(200);
    try { for (const [t, n] of [['corridor', 3], ['mess', 0], ['cabin', 2], ['garden', 0]]) { const r = S().rooms.filter(r => r.type === t && r.lamps === 'on')[n]; if (!r) continue; await visit(r.d, r.x, r.z, Math.PI * .75); for (let k = 0; k < 120; k++) { frame(); if (k & 1) await E.G.qd(); } const a = []; for (let k = 0; k < 7; k++) { await E.G.qd(); const s = performance.now(); for (let q = 0; q < 12; q++) { frame(); if (q % 3 === 2) await pause(0); } await E.G.qd(); a.push((performance.now() - s) / 12); } out[t] = +a.sort((x, y) => x - y)[3].toFixed(2); } }
    finally { window.requestAnimationFrame = raf; if (later) raf.call(window, later); } return out;
  },
  // Which part of each pass follows the pixels, and which does not: the same four places at two resolutions. ms = fixed + perPixel * pixels.
  async parts() {
    const out = { ok: true, tris: 0, draws: 0 }, sum = {}, frame = k => { E.simulate(1 / 60); st.scale = k; E.frame(1 / 60); }, raf = window.requestAnimationFrame; st.tour = st.robots = st.animals = false;
    window.requestAnimationFrame = f => raf.call(window, t => { if (f.name !== 'loop') f(t); else later = f; }); let later = null, places = 0; await pause(200);
    try { for (const [t, n] of [['corridor', 3], ['mess', 0], ['cabin', 2], ['garden', 0]]) { const r = S().rooms.filter(r => r.type === t && r.lamps === 'on')[n]; if (!r) continue; places++; await visit(r.d, r.x, r.z, Math.PI * .75); for (let k = 0; k < 90; k++) { frame(.5); if (k & 1) await E.G.qd(); }
      for (const k of [.5, .8]) { const got = {}; for (let q = 0; q < 45; q++) { frame(k); await E.G.qd(); await pause(0); } for (const [name, v] of Object.entries(E.info.gpu)) got[name] = v; for (const name in got) ((sum[name] ??= {})[k] ??= []).push(got[name]); } out.tris += E.info.tris; out.draws += E.info.draws; } }
    finally { window.requestAnimationFrame = raf; if (later) raf.call(window, later); }
    const mean = a => a ? a.reduce((x, y) => x + y, 0) / places : 0; for (const name in sum) { const a = mean(sum[name][.5]), b = mean(sum[name][.8]), px = (b - a) / (.64 - .25); if (b > .15) out[name] = { fixed: +(a - px * .25).toFixed(1), full: +px.toFixed(1) }; } out.tris = Math.round(out.tris / places); out.draws = Math.round(out.draws / places); return out;
  },
  async decks() { st.tour = false; const o = { ok: true }; for (const type of ['garden', 'cryo', 'bridge']) { const c = S().rooms.find(r => r.type === type); if (!c) continue; const t = performance.now(); await visit(c.d, c.x, c.z); o[type] = Math.round(performance.now() - t) + ' ms'; await pause(800); } return o; },
};

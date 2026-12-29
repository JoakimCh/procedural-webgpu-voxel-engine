// Speed as the player gets it: the page's own loop, in real time. For real devices (tools/device.mjs); a software GPU says nothing.
import { E, st, cam, S, visit, pause, label } from './kit.js';
import { tram, go } from '../../js/tram.js';
async function frames(ms) { const a = [], s = []; let run = true, l = performance.now(); requestAnimationFrame(function f() { const n = performance.now(); a.push(n - l); s.push(st.scale); l = n; if (run) requestAnimationFrame(f); }); await pause(ms); run = false; a.shift(); const mean = a.reduce((x, y) => x + y, 0) / a.length, o = [...a].sort((x, y) => x - y), gpu = Object.values(E.info.gpu).reduce((x, y) => x + y, 0);
  return { ok: a.length > 10, fps: +(1000 / mean).toFixed(1), 'at 60': Math.round(100 * a.filter(x => x < 20).length / a.length) + '%', 'slowest 1%': Math.round(o[Math.floor(o.length * .99)]) + ' ms', resolution: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(2), 'gpu ms': +gpu.toFixed(1) }; }
export const live = true;   // needs the page's own loop
export const checks = {
  async tour() { st.tour = true; await pause(2000); return frames(25000); },
  async tram() { const T = S().tram; if (!T) return { ok: true, note: 'no tram on this ship' }; st.tour = false; const q = T.stops[0]; await visit(T.d, q.x, T.z); await pause(500); const c = tram.car; c.power = true; c.x = q.x * 6 + 3; c.to = null; Object.assign(cam, { x: c.x, z: c.z, yaw: Math.PI / 2, pitch: -.03 }); await pause(300); go(T.stops.at(-1)); await pause(2500); const halts = []; let v = c.v; const eye = setInterval(() => { if (v > 1 && Math.abs(c.v) < v - .5 && c.to) halts.push(`${(c.x / 6).toFixed(1)}: ${tram.why() || 'braking'}`); v = Math.abs(c.v); }, 250), r = await frames(20000); clearInterval(eye); return { halts: halts.slice(0, 6), ...r, said: label() }; },
  async decks() { st.tour = false; const o = { ok: true }; for (const type of ['garden', 'cryo', 'bridge']) { const c = S().rooms.find(r => r.type === type); if (!c) continue; const t = performance.now(); await visit(c.d, c.x, c.z); o[type] = Math.round(performance.now() - t) + ' ms'; await pause(800); } return o; },
};

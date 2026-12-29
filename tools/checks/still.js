// Does the light rest where nothing moves? Takes many pairs of pictures half a second apart, in real time as in play, and averages
//   swim: how much patches of light change (0..255, fine detail blurred away). Best run on real hardware: node tools/device.mjs all still
import { E, st, S, calm, visit, put, settle } from './kit.js';
const SIZE = [64, 40];
function grab() { E.frame(1 / 60); const g = (grab.g ||= Object.assign(document.createElement('canvas'), { width: SIZE[0], height: SIZE[1] }).getContext('2d', { willReadFrequently: true })); g.imageSmoothingQuality = 'high'; g.drawImage(E.G.canvas, 0, 0, ...SIZE); return g.getImageData(0, 0, ...SIZE).data; }   // small, so what is left is patches
async function rest(n, yaw, warm) {
  calm(); st.flash = false; const l = S().rooms.filter(r => r.type === 'corridor' && r.lamps === 'on'), r = l[n * 37 % l.length]; await visit(r.d, r.x, r.z); put(r.x * 6 + 3, r.z * 6 + 3, yaw); await settle(30); for (const s of E.slots) if (s.lamp) s.lamp.flicker = 0; const run = st.run; st.run = true;   // the light rests as in play
  const go = async f => { for (let k = 0; k < f; k++) { E.frame(1 / 60); await E.G.qd(); } }; await go(warm * 60); let swim = 0, most = 0; const N = 10; for (let k = 0; k < N; k++) { const a = grab(); await E.G.qd(); await go(30); const b = grab(); let q = 0; for (let e = 0; e < a.length; e += 4) { const d = (b[e] + b[e + 1] + b[e + 2] - a[e] - a[e + 1] - a[e + 2]) / 3; q += d * d; most = Math.max(most, Math.abs(d)); } swim += Math.sqrt(q / a.length * 4) / N; await E.G.qd(); } st.run = run; return { swim: +swim.toFixed(2), most: +most.toFixed(1) };
}
export const checks = {
  async fresh() { const out = []; for (const [n, yaw] of [[1, .8], [5, .8], [9, 2.3], [14, 0]]) out.push(await rest(n, yaw, 1)); return { ok: out.every(q => q.swim < 2), out }; },      // just arrived
  async settled() { const out = []; for (const [n, yaw] of [[1, .8], [5, .8], [9, 2.3], [14, 0]]) out.push(await rest(n, yaw, 15)); return { ok: out.every(q => q.swim < 1), out }; },
};

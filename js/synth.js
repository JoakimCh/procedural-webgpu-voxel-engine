// Hit sounds as numbers: fading notes plus filtered noise. Pure maths; runs in its own short-lived worker (see bottom).
export function synth(rate, S, how, seed) { // pure maths: returns the samples
  const len = Math.floor(rate * Math.min(1.1, .12 + 5 * Math.max(.02, S.noise[1], ...S.modes.map(m => m[2] * how.ring)))), a = new Float32Array(len); let q = seed * 7919 + 1; const rnd = () => (q = Math.imul(q, 48271) & 0x7fffffff) / 0x7fffffff * 2 - 1;
  for (const [f, g, d] of [...S.modes.map(m => [m[0] * how.pitch, m[1] * how.notes, m[2] * how.ring]), ...(how.own || [])]) { const w = 2 * Math.PI * f * (1 + rnd() * .025) / rate; if (w > 2.8) continue; const r = Math.exp(-1 / (d * .35 * rate)), k = 2 * r * Math.cos(w), rr = r * r; let y1 = Math.sin(w) * g * (1 + rnd() * .3), y2 = 0; for (let n = 1; n < len; n++) { a[n] += y1; const y = k * y1 - rr * y2; y2 = y1; y1 = y; } }
  const [g, d, lo, hi] = S.noise, kl = 1 - Math.exp(-2 * Math.PI * hi / rate), kh = 1 - Math.exp(-2 * Math.PI * lo / rate), fade = Math.exp(-1 / (d * rate)); let l = 0, h = 0, e = g * how.noise; for (let n = 0; n < len; n++) { l += (rnd() - l) * kl; h += (l - h) * kh; a[n] += (l - h) * e; e *= fade; }
  let top = 0; for (const x of a) top = Math.max(top, Math.abs(x)); const tail = rate * .02; for (let n = 0; n < len; n++) a[n] *= .8 / (top || 1) * Math.min(1, (len - n) / tail); return a;
}
// A sound without an end: S.loop seconds long, and its end runs into its beginning. hums: [Hz, loudness]; noise: [loudness, low cut, high cut]; sway: [Hz, how much] it comes and goes.
export function endless(rate, S) {
  const len = Math.round(rate * S.loop), over = Math.round(rate * .5), a = new Float32Array(len), whole = f => Math.max(1, Math.round(f * S.loop)) / S.loop; let q = 7919; const rnd = () => (q = Math.imul(q, 48271) & 0x7fffffff) / 0x7fffffff * 2 - 1;
  const [g, lo, hi] = S.noise, kl = 1 - Math.exp(-2 * Math.PI * hi / rate), kh = 1 - Math.exp(-2 * Math.PI * lo / rate), x = new Float32Array(len + over); let l = 0, m = 0, h = 0, e = 0; for (let n = -over; n < len + over; n++) { l += (rnd() - l) * kl; m += (l - m) * kl; h += (m - h) * kh; if (n >= 0) { x[n] = m - h; e += (m - h) ** 2; } }
  e = g / Math.sqrt(e / x.length || 1); for (let n = 0; n < len; n++) { const t = Math.min(1, n / over) * Math.PI / 2; a[n] = (x[n] * Math.sin(t) + (n < over ? x[len + n] * Math.cos(t) : 0)) * e; }
  for (const [f, v] of S.hums) { const w = 2 * Math.PI * whole(f) / rate, k = 2 * Math.cos(w); let y1 = Math.sin(f), y2 = Math.sin(f - w); for (let n = 0; n < len; n++) { a[n] += y1 * v; const y = k * y1 - y2; y2 = y1; y1 = y; } }
  const s = 2 * Math.PI * whole(S.sway[0]) / rate; let top = 0; for (let n = 0; n < len; n++) { a[n] *= 1 - S.sway[1] * (.5 + .5 * Math.cos(s * n)); top = Math.max(top, Math.abs(a[n])); } for (let n = 0; n < len; n++) a[n] *= .8 / (top || 1); return a;
}
export const takes = (rate, S, how, n) => S.loop ? [endless(rate, S)] : Array.from({ length: n }, (_, k) => synth(rate, S, how, k + 1));

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = e => { const { rate, n, list } = e.data; for (const [key, S, how] of list) { const a = takes(rate, S, how, n); self.postMessage([key, a], a.map(x => x.buffer)); } self.postMessage(null); };

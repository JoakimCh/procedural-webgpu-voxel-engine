// Hit sounds as numbers: fading notes plus filtered noise. Pure maths; runs in its own short-lived worker (see bottom).
export function synth(rate, S, how, seed) { // pure maths: returns the samples
  const len = Math.floor(rate * Math.min(1.1, .12 + 5 * Math.max(.02, S.noise[1], ...S.modes.map(m => m[2] * how.ring)))), a = new Float32Array(len); let q = seed * 7919 + 1; const rnd = () => (q = Math.imul(q, 48271) & 0x7fffffff) / 0x7fffffff * 2 - 1;
  for (const [f, g, d] of [...S.modes.map(m => [m[0] * how.pitch, m[1] * how.notes, m[2] * how.ring]), ...(how.own || [])]) { const w = 2 * Math.PI * f * (1 + rnd() * .025) / rate; if (w > 2.8) continue; const r = Math.exp(-1 / (d * .35 * rate)), k = 2 * r * Math.cos(w), rr = r * r; let y1 = Math.sin(w) * g * (1 + rnd() * .3), y2 = 0; for (let n = 1; n < len; n++) { a[n] += y1; const y = k * y1 - rr * y2; y2 = y1; y1 = y; } }
  const [g, d, lo, hi] = S.noise, kl = 1 - Math.exp(-2 * Math.PI * hi / rate), kh = 1 - Math.exp(-2 * Math.PI * lo / rate), fade = Math.exp(-1 / (d * rate)); let l = 0, h = 0, e = g * how.noise; for (let n = 0; n < len; n++) { l += (rnd() - l) * kl; h += (l - h) * kh; a[n] += (l - h) * e; e *= fade; }
  let top = 0; for (const x of a) top = Math.max(top, Math.abs(x)); const tail = rate * .02; for (let n = 0; n < len; n++) a[n] *= .8 / (top || 1) * Math.min(1, (len - n) / tail); return a;
}
export const takes = (rate, S, how, n) => Array.from({ length: n }, (_, k) => synth(rate, S, how, k + 1));

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = e => { const { rate, n, list } = e.data; for (const [key, S, how] of list) { const a = takes(rate, S, how, n); self.postMessage([key, a], a.map(x => x.buffer)); } self.postMessage(null); };

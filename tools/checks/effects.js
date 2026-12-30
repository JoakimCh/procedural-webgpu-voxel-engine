// The graphics settings: a choice in the menu starts one reload when it closes, sticks, and every level of every effect gives a working engine.
//   node tools/device.mjs all effects        (or only effects:one, which is quick)
import { E, st, pause } from './kit.js';
import { openMenu, closeMenu, sub } from '../../js/menu.js';
import { EFFECTS } from '../../js/config.js';
import { describe } from '../../js/effects.js';
export const live = true;   // needs the page's own loop
const $ = id => document.getElementById(id), pick = (k, v) => { const s = $('fx-' + k); s.value = v; s.onchange(); };
async function apply(f) { // change things in the menu, close it, wait for the engine
  const dev = E.G.dev, t = performance.now(); openMenu('settings'); f(); const told = !$('fxNew').hidden; closeMenu(); if (told) for (let k = 0; k < 400 && (!st.run || !E.G.dev || E.G.dev === dev); k++) await pause(50);
  const n = st.frame; await pause(700); return { told, again: E.G.dev !== dev, frames: st.frame - n, seconds: +((performance.now() - t) / 1000).toFixed(1), err: E.G.err || undefined };
}
const reset = () => apply(() => $('fxBack').onclick());
export const checks = {
  async one() {
    const q = E.G.qn, e = EFFECTS.find(e => e.key === 'res'), o = (e.at[['low', 'medium', 'high'].indexOf(q)] + 1) % 3, a = await apply(() => { pick('fine', 0); pick('fine', 1); pick('res', o); }), now = describe(), px = E.G.Qs.pixels;
    const b = await apply(() => { pick('res', (o + 1) % 3); pick('res', o); }), c = await reset(); return { ok: a.told && a.again && a.frames > 5 && px === e.levels[o][1].pixels && !b.again && c.again && describe() === q && !a.err && !c.err, a, now, b, c };
  },
  async shown() { openMenu('settings'); pick('shine', 0); sub('settings', 'graphics'); await pause(300); const over = [...document.querySelectorAll('#fx label')].filter(l => l.scrollWidth > l.clientWidth).length; return { ok: !over, over }; },   // for its picture
  async all() { const bad = [], n = Math.max(...EFFECTS.map(e => e.levels.length)); for (let v = 0; v < n; v++) { const r = await apply(() => { for (const e of EFFECTS) pick(e.key, Math.min(v, e.levels.length - 1)); }); if (r.err || r.frames < 5) bad.push([v, r]); } await reset(); return { ok: !bad.length, bad, sets: n }; },
};

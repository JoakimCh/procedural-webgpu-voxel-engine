// The graphics settings: which level each effect in EFFECTS (config.js) is on. A preset names one for all, your own choices go on top.
// Most of it decides how textures and shaders are made, so the engine starts again when it changes: once, when the menu closes.
import { EFFECTS, PRESETS } from './config.js';
import { G, $, store } from './state.js';
import { onShut, closeMenu } from './menu.js';

const read = () => { try { const o = JSON.parse(store.get('deck-effects')) || {}; return Object.fromEntries(EFFECTS.filter(e => e.levels[o[e.key]]).map(e => [e.key, o[e.key]])); } catch { return {}; } };
const base = (e, q) => e.at[PRESETS.indexOf(q)];
export const levelOf = (e, q, own) => own[e.key] ?? base(e, q);
export const settings = q => Object.assign({}, ...EFFECTS.map(e => e.levels[levelOf(e, q, read())][1]));   // what the rest of the engine reads as G.Qs
export const describe = () => [G.qn, ...Object.entries(read()).map(([k, v]) => { const e = EFFECTS.find(e => e.key === k); return `${e.name.toLowerCase()} ${e.levels[v][0].toLowerCase()}`; })].join(', ');   // for results people paste

let want = null; const now = () => ({ q: G.qn, own: read(), half: !!G.half }), key = w => JSON.stringify([w.half, ...EFFECTS.map(e => levelOf(e, w.q, w.own))]);
const change = f => { want ??= now(); f(want); for (const e of EFFECTS) if (want.own[e.key] === base(e, want.q)) delete want.own[e.key]; showEffects(); };
export function showEffects() {
  if (!$('fx').children.length) return; const w = want || now(), own = Object.keys(w.own).length; document.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', b.dataset.q === w.q));
  $('bHalf').setAttribute('aria-pressed', w.half); $('bHalf').disabled = !G.f16; for (const e of EFFECTS) { const s = $('fx-' + e.key); s.value = levelOf(e, w.q, w.own); s.classList.toggle('own', e.key in w.own); }
  $('fxBack').hidden = !own; $('fxBack').textContent = `Set all to ${w.q}`; $('fxNew').hidden = !want || key(want) === key(now());
}
export function startEffects(restart) {
  $('fx').append(...EFFECTS.map(e => { const l = document.createElement('label'), s = document.createElement('select'), t = document.createElement('span'), i = document.createElement('small'); t.textContent = e.name; i.textContent = e.about; t.append(i); s.id = 'fx-' + e.key; s.append(...e.levels.map(([n], k) => new Option(n, k))); s.onchange = () => change(w => { w.own[e.key] = +s.value; }); l.append(t, s); return l; }));
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => change(w => { w.q = b.dataset.q; w.own = {}; })); $('fxBack').onclick = () => change(w => { w.own = {}; }); $('bHalf').onclick = () => change(w => { w.half = !w.half; }); $('fxGo').onclick = closeMenu;
  onShut(() => { const w = want; want = null; if (!w) return; const same = key(w) === key(now()); store.set('deck-quality', w.q); store.set('deck-effects', JSON.stringify(w.own)); if (w.half !== !!G.half) store.set('deck-half', w.half ? '2' : '0'); if (same) G.qn = w.q; else restart(w.q); showEffects(); });
  showEffects();
}

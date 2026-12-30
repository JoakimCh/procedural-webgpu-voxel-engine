// The one action: what E, or the Use button on a touch screen, does right now. Told as a quiet line of text, like a subtitle.
// With several things to choose from (a tram's stops) they show as buttons, and the action goes to the first.
import { $ } from './state.js';
import { objects, toggle } from './objects.js';
import { travel } from './travel.js';

const NAMES = { locker: 'locker', cabinet: 'cabinet', drawers: 'drawers', hatch: 'hatch', stall: 'stall', shower: 'shower' };
function now() { // { label, run }, or null
  const n = objects.near, w = travel.ways; if (n && !n.jam && !(n.k === 'hatch' && n.t > .75 && w.length)) return { label: `${n.open ? 'Close' : 'Open'} ${NAMES[n.k]}`, run: () => toggle(n) };
  if (w.length === 1) return { label: w[0][0], run: w[0][1], way: true };
  return w.length ? { label: 'Choose', run: () => { const b = $('ways').children, at = [...b].find(e => e === document.activeElement); if (at) { at.click(); at.blur(); } else b[0]?.focus(); }, many: true } : null;
}
export function act() { now()?.run(); showAction(); }
let shown = null;
export function showAction() {
  const a = now(), key = a ? a.label + !!a.way : ''; $('ways').hidden = !travel.ways.length || !!a?.way; if (key === shown) return; shown = key;
  $('hint').hidden = !a || !!a.many; $('hintT').textContent = a?.label ?? ''; $('bAct').classList.toggle('idle', !a); $('bAct').setAttribute('aria-label', a ? a.label : 'Use, nothing in reach');
}

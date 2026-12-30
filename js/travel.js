// Getting about the ship: the label that says where you are, lifts, stairs and trams, and the panel for loading another ship.
import { cam, st, $, store } from './state.js';
import { deck, deckName, roomAt, shaftAt } from './deck.js';
import { climbTip, climbWays, climbing } from './climb.js';
import { crawlWays, crawlTip } from './crawlway.js';
import { repairWays, repairTip } from './repair.js';
import { keyWays, keyTip } from './keys.js';
import { tramWays, tramTip } from './tram.js';
import { liftWays, liftTip, inLift } from './lift.js';
import { DEFAULTS, LIMITS, FEATURES } from './ship.js';
import { tab, closeMenu } from './menu.js';
import { stand, cellOf } from './game.js';

export const travel = { busy: false, go: null, cross: null, load: null, ways: [] };   // go(deck, place), cross(up) and load(options) are filled in by main.js
const title = r => { const n = r.kind || r.name; return n[0].toUpperCase() + n.slice(1); };

// What a button can do from here, as [label, action]: call a lift, choose a deck or a stop. Stairs are just walked into, see climb.js.
function ways() {
  if (cam.inside) return crawlWays(); if (climbing()) return climbWays();
  const l = liftWays(); if (l.length) return l;
  const t = tramWays(); if (t.length) return t; const r = repairWays(); if (r.length) return r; const y = keyWays(); if (y.length) return y; const c = climbWays(); return c.length ? c : crawlWays();
}
let shown = '';
export function showPlace() {
  const r = roomAt(...cellOf(cam)); if (!r) return; const w = st.bench || travel.busy ? [] : ways(), tip = repairTip() || keyTip() || crawlTip() || (climbing() ? climbTip() : inLift() ? liftTip() : [liftTip(), climbTip()].filter(Boolean).join('. ')) || tramTip(), key = r.id + '|' + deck.d + '|' + tip + '|' + w.map(x => x[0]); if (key === shown) return; shown = key;
  const [a, b] = $('where').children; a.textContent = cam.inside || cam.tunnel ? 'Behind the walls' : title(r); const s = shaftAt(...cellOf(cam)); b.textContent = tip || `${r.code}, deck ${deckName(deck.d)}, ${r.state}${s?.stuck ? ', out of order' : ''}${r.lamps === 'on' ? '' : r.lamps === 'off' ? ', no power' : ', emergency light'}`;
  travel.ways = w; $('ways').replaceChildren(...w.map(([label, f]) => { const e = document.createElement('button'); e.textContent = label; e.onclick = f; return e; }));
}

const make = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };
export function savedShip() { try { return { ...DEFAULTS, ...JSON.parse(store.get('deck-ship') || '{}') }; } catch { return DEFAULTS; } }
export function shipPanel() {
  const F = $('shipForm'), field = {}, size = { length: ['Length', v => `${v * 6} m`], width: ['Width', v => `${v * 6} m`], decks: ['Decks', v => v] };
  const seed = make('input', { type: 'number', min: 1, max: 999999, id: 'sSeed', inputMode: 'numeric' }), dice = make('button', { type: 'button', textContent: 'Random', onclick: () => seed.value = 1 + Math.floor(Math.random() * 99999) }); F.append(make('div', { className: 'range' }, make('label', { htmlFor: 'sSeed', textContent: 'Seed' }), seed, dice));
  for (const k in size) { const out = make('output'), e = make('input', { type: 'range', id: 's' + k, min: LIMITS[k][0], max: LIMITS[k][1], step: k === 'width' ? 2 : 1 }); e.oninput = () => out.textContent = size[k][1](+e.value); field[k] = e; F.append(make('div', { className: 'range' }, make('label', { htmlFor: 's' + k, textContent: size[k][0] }), e, out)); }
  F.append(make('h3', { textContent: 'With' })); const tick = {}; for (const k in FEATURES) { tick[k] = make('input', { type: 'checkbox' }); F.append(make('label', { className: 'tick' }, tick[k], FEATURES[k].name)); }
  const fill = o => { seed.value = o.seed; for (const k in size) { field[k].value = o[k]; field[k].oninput(); } for (const k in tick) tick[k].checked = FEATURES[k].extra ? o.extra.includes(k) : !o.without.includes(k); };
  F.append(make('button', { type: 'button', className: 'wide', textContent: 'Back to the default ship', onclick: () => fill(DEFAULTS) }));
  tab('ship', { show: () => { const S = deck.S, p = { ...DEFAULTS, ...S.options }; fill(p); $('shipNow').textContent = `You are aboard ship ${S.seed}: ${S.rooms.length.toLocaleString('en')} rooms on ${S.D} decks, beds for ${S.people}${S.sleepers ? `, ${S.sleepers} asleep in cryo` : ''}.`; } });
  $('shipLoad').onclick = () => { const o = { seed: Math.max(1, Math.min(999999, Math.round(+seed.value) || 1)), without: Object.keys(tick).filter(k => !FEATURES[k].extra && !tick[k].checked), extra: Object.keys(tick).filter(k => FEATURES[k].extra && tick[k].checked) }; for (const k in size) o[k] = +field[k].value; store.set('deck-ship', JSON.stringify(o)); closeMenu(); travel.load(o); };
}

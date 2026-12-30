// The menu: one dialog with tabs. A tab is a button [data-tab=name] and a <section id=name> in index.html; whoever fills it says what
// should happen when it comes and goes: tab('ship', { show, hide }). A game adds a tab the same way.
// Every tab but the map is a sheet at the side; the map takes the whole screen. While the menu is open the game, the renderer and the
// sound stand still, and a picture is only drawn when something changed (redraw). On the tests tab they run, or it would show old numbers.
import { $, store, st } from './state.js';
import { hush } from './sound.js';
import { BUILD } from './config.js';

const tabs = {}, all = () => [...document.querySelectorAll('[data-tab]')];
export const menu = { tab: null };                                           // the tab on screen, null while the menu is shut
export const tab = (name, on) => { tabs[name] = on; };
const pause = on => { if (on && document.pointerLockElement) document.exitPointerLock(); st.paused = on; hush(on); };
const after = []; export const onShut = f => after.push(f);                   // when the menu has closed, whichever way
const shut = () => { leave(); pause(false); for (const f of after) f(); };
const leave = () => { const t = menu.tab; menu.tab = null; if (t) tabs[t]?.hide?.(); };
export function openMenu(name = store.get('deck-tab') || 'settings') {
  if (st.bench || menu.tab === name) return; if (!$(name)?.closest('#menu')) name = 'settings'; leave(); menu.tab = name; store.set('deck-tab', name);
  for (const b of all()) { const on = b.dataset.tab === name; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $(b.dataset.tab).hidden = !on; }
  pause(name !== 'tests'); $('menu').dataset.on = name; if (!$('menu').open) $('menu').showModal(); $(name).scrollTop = 0; tabs[name]?.show?.();
}
export function closeMenu() { const was = menu.tab; if (was) shut(); if ($('menu').open) $('menu').close(); }

const full = () => document.fullscreenElement || document.webkitFullscreenElement;
export function toggleFull() { const d = document, r = d.documentElement; try { Promise.resolve(full() ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (r.requestFullscreen || r.webkitRequestFullscreen).call(r, { navigationUI: 'hide' })).catch(showFull); } catch { showFull(); } }
function showFull() { const can = document.fullscreenEnabled || document.webkitFullscreenEnabled, b = $('bFull'); b.setAttribute('aria-pressed', !!full()); b.disabled = !can; $('fullNo').hidden = !!can; }

document.querySelectorAll('.build').forEach(e => { e.textContent = `Build ${BUILD}`; });   // at once, so it is there while the ship is being built

// Sub tabs, for a tab that has grown long: buttons [data-sub=name] in a .subs, and parts [data-part=name] beside it. The last one used is remembered.
export function sub(section, name) {
  const B = [...$(section).querySelectorAll('[data-sub]')]; if (!B.some(b => b.dataset.sub === name)) name = B[0].dataset.sub; store.set('deck-sub-' + section, name);
  for (const b of B) { const on = b.dataset.sub === name; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; } for (const p of $(section).querySelectorAll('[data-part]')) p.hidden = p.dataset.part !== name; $(section).scrollTop = 0;
}
const arrows = (list, go) => e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k) return; e.preventDefault(); const B = list(), b = B[(B.findIndex(b => b.getAttribute('aria-selected') === 'true') + k + B.length) % B.length]; go(b); b.focus(); };

export function startMenu() {
  const M = $('menu'); for (const b of all()) b.onclick = () => openMenu(b.dataset.tab);
  $('tabs').addEventListener('keydown', arrows(all, b => openMenu(b.dataset.tab)));
  for (const q of document.querySelectorAll('.subs')) { const id = q.closest('section').id, go = b => sub(id, b.dataset.sub); for (const b of q.children) b.onclick = () => go(b); q.addEventListener('keydown', arrows(() => [...q.children], go)); sub(id, store.get('deck-sub-' + id)); }
  $('open').onclick = () => openMenu(); $('close').onclick = closeMenu; M.addEventListener('close', () => { if (!M.open && menu.tab) shut(); }); M.addEventListener('click', e => { if (e.target === M) closeMenu(); });
  // The browser puts a page that goes fullscreen on top of an open dialog, so the dialog has to be shown again.
  $('bFull').onclick = toggleFull; for (const n of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(n, () => { showFull(); if (M.open) { M.close(); M.showModal(); $('bFull').focus(); } }); showFull();
}

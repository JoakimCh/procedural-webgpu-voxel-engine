// The menu: one dialog with tabs. A tab is a button [data-tab=name] and a <section id=name> in index.html; whoever fills it says what
// should happen when it comes and goes: tab('ship', { show, hide }). A game adds a tab the same way.
// Every tab but the map is a sheet at the side, so you see at once what a setting does. The map takes the whole screen.
import { $, store, st } from './state.js';
import { BUILD } from './config.js';

const tabs = {}, all = () => [...document.querySelectorAll('[data-tab]')];
export const menu = { tab: null };                                           // the tab on screen, null while the menu is shut
export const tab = (name, on) => { tabs[name] = on; };
const leave = () => { const t = menu.tab; menu.tab = null; if (t) tabs[t]?.hide?.(); };
export function openMenu(name = store.get('deck-tab') || 'settings') {
  if (st.bench || menu.tab === name) return; if (!$(name)?.closest('#menu')) name = 'settings'; leave(); menu.tab = name; store.set('deck-tab', name);
  for (const b of all()) { const on = b.dataset.tab === name; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $(b.dataset.tab).hidden = !on; }
  $('menu').dataset.on = name; if (!$('menu').open) $('menu').showModal(); $(name).scrollTop = 0; tabs[name]?.show?.();
}
export function closeMenu() { leave(); if ($('menu').open) $('menu').close(); }

const full = () => document.fullscreenElement || document.webkitFullscreenElement;
export function toggleFull() { const d = document, r = d.documentElement; try { Promise.resolve(full() ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (r.requestFullscreen || r.webkitRequestFullscreen).call(r, { navigationUI: 'hide' })).catch(showFull); } catch { showFull(); } }
function showFull() { const can = document.fullscreenEnabled || document.webkitFullscreenEnabled, b = $('bFull'); b.setAttribute('aria-pressed', !!full()); b.disabled = !can; $('fullNo').hidden = !!can; }

document.querySelectorAll('.build').forEach(e => { e.textContent = `Build ${BUILD}`; });   // at once, so it is there while the ship is being built

export function startMenu() {
  const M = $('menu'); for (const b of all()) b.onclick = () => openMenu(b.dataset.tab);
  $('tabs').addEventListener('keydown', e => { const B = all(), k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k) return; e.preventDefault(); const b = B[(B.findIndex(b => b.dataset.tab === menu.tab) + k + B.length) % B.length]; openMenu(b.dataset.tab); b.focus(); });
  $('open').onclick = () => openMenu(); $('close').onclick = closeMenu; M.addEventListener('close', () => { if (!M.open) leave(); }); M.addEventListener('click', e => { if (e.target === M) closeMenu(); });
  // The browser puts a page that goes fullscreen on top of an open dialog, so the dialog has to be shown again.
  $('bFull').onclick = toggleFull; for (const n of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(n, () => { showFull(); if (M.open) { M.close(); M.showModal(); $('bFull').focus(); } }); showFull();
}

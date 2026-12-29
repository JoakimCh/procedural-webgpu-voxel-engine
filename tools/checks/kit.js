// Helpers for the checks in this folder. They run inside the page, on the real engine, and are started by tools/check.js (here, headless)
// or tools/device.mjs (phone, tablet, PC). A check is a function in an exported object; what it returns is printed, `ok` says how it went.
import { showPlace } from '../../js/travel.js';
import { wanted, loaded, here, slotOf } from '../../js/state.js';
export const E = globalThis.engine, { cam, st, deck, keys, W } = E;
export const pause = ms => new Promise(r => setTimeout(r, ms));
export const S = () => deck.S, rooms = type => deck.S.rooms.filter(r => r.type === type);
// Lets game time pass as fast as the machine can: until() ends it early, each() is called every step. Returns the seconds that passed.
// It runs faster than rooms are built, so it stands still while something waits for one.
const unbuilt = () => [...wanted.by.values()].some(l => l.some(([i, j]) => loaded(i, j) && !here(slotOf(i, j), i, j)));
export async function pass(max, until = () => false, each = null) { let t = 0, k = 0; while (t < max && !until()) { E.simulate(1 / 60); st.frame++; each?.(); t += 1 / 60; if (++k % 24 === 0) { E.frame(1 / 60); await E.G.qd(); for (let w = 0; w < 200 && unbuilt(); w++) { E.frame(0); await E.G.qd(); await pause(8); } } } return +t.toFixed(1); }
export async function hold(key, max, until) { keys[key] = 1; const t = await pass(max, until); keys[key] = 0; return t; }
export function calm() { st.tour = st.robots = st.animals = false; st.scale = 1; }      // nobody else about, and full resolution
export const put = (x, z, yaw = cam.yaw, pitch = 0) => Object.assign(cam, { x, z, yaw, pitch, vx: 0, vz: 0 });
export const visit = (d, i, j, yaw = 0) => E.travel.go(d, () => E.stand(i, j, yaw));
const buttons = () => [...document.querySelectorAll('#ways button')];
export function label() { showPlace(); return [...document.getElementById('where').children].map(e => e.textContent).join(', ') + ' [' + buttons().map(b => b.textContent).join(', ') + ']'; }
export function press(text) { showPlace(); const b = buttons().find(b => b.textContent.includes(text)); b?.click(); return b?.textContent ?? null; }
export async function settle(n = 10) { for (let k = 0; k < n; k++) { E.frame(1 / 60, true); await E.G.qd(); } E.frame(1 / 60); await E.G.qd(); }   // light at rest, for a picture

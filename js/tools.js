// What the player holds. A tool is data: how it reaches, how hard, how often, and which damage it does. What happens then is up to the surface.
import { basis, add } from './maths.js';
import { cam, st, G, $ } from './state.js';
import { shoot } from './impact.js';
import { piece, flush, KIND } from './debris.js';
import { playOwn } from './sound.js';
import { decay, RS } from './world.js';

// far: reach, wait: seconds between uses, delay: from the press to the blow, at: resting place [right, up, ahead], muzzle: where the flash is, kick: how it recoils
export const TOOLS = {
  pistol: { mesh: 'pistol', damage: 'bullet', power: 1, far: 60, wait: .16, delay: 0, spread: .006, sound: 'shot', at: [.13, -.145, -.36], yaw: .03, muzzle: [.125, -.095, .62] },
  crowbar: { mesh: 'crowbar', damage: 'blunt', power: .8, far: 1.75, wait: .5, delay: .13, spread: 0, sound: 'swing', at: [.2, -.27, -.42], yaw: -.35 },
};
export const hand = { tool: null, t: 9, due: -1, aim: null, fire: false, home: [0, 0], stress: 0, owed: 0 };
export function hold(name) { hand.tool = TOOLS[name] ? name : null; hand.t = 9; hand.due = -1; hand.fire = false; let least = 9; for (let k = 0; k < 40; k++) { const x = Math.floor(cam.x / RS) * RS + (k % 8) * .75, z = 1 + (k >> 3) * 5, d = decay(x, z); if (d[1] + d[2] < least) { least = d[1] + d[2]; hand.home = [x, z]; } } } // its paint wears like the cleanest place nearby
export function useTool(aim = null) { const T = TOOLS[hand.tool]; if (!T || hand.t < T.wait || st.bench) return false; hand.t = 0; hand.aim = aim; hand.due = T.delay; playOwn(T.sound, T.damage === 'bullet' ? .9 : .5); return true; }
function strike(T, d) {
  const B = basis(cam.yaw, cam.pitch), e = [cam.x, cam.y + (cam.bob || 0), cam.z], dir = (d ?? B.f).map(x => x + (Math.random() - .5) * 2 * T.spread), l = Math.hypot(...dir), h = shoot(e, dir.map(x => x / l), T);
  if (T.muzzle) { const m = add(add(add(e, B.r, T.muzzle[0]), B.u, T.muzzle[1]), B.f, T.muzzle[2]); for (const s of [.07, .035]) piece(KIND.flash, m, [cam.vx, 0, cam.vz], [1, .8, .5], s, .05); flush(); } return h;
}
export function moveTools(dt) {
  hand.t += dt; const T = TOOLS[hand.tool]; if (hand.fire) useTool(); if (T && hand.due >= 0) { hand.due -= dt; if (hand.due < 0) strike(T, hand.aim); }
  // Stress test for the benchmark: shots in every direction, whatever is held.
  if (hand.stress) for (hand.owed += dt * hand.stress; hand.owed >= 1; hand.owed--) { const a = cam.yaw + (Math.random() - .5) * 1.1, y = (Math.random() - .5) * .9, l = Math.hypot(1, y); shoot([cam.x, cam.y, cam.z], [Math.sin(a) / l, y / l, -Math.cos(a) / l], TOOLS.pistol); }
}
// The held tool's row for the GPU: place in view space, then tilt and turn. See vsHeld.
export function heldRow(out, w) {
  const T = TOOLS[hand.tool], s = hand.t; let [x, y, z] = T.at, tilt = 0, yaw = T.yaw; const walk = Math.min(1, Math.hypot(cam.vx, cam.vz) / 2.6), f = (cam.walk || 0) * 2.1; x += Math.sin(f) * .006 * walk; y -= Math.abs(Math.cos(f)) * .006 * walk;
  if (T.damage === 'bullet') { const k = Math.exp(-s * 16) * Math.min(1, s * 90); tilt = k * .22; z += k * .05; }
  else if (s < T.wait) { const k = s / T.wait, hit = k < .3 ? k / .3 : 1 - (k - .3) / .7, e = hit * hit * (3 - 2 * hit); tilt = -1.15 * e + .5 * Math.sin(Math.min(1, k * 6) * Math.PI) * (k < .17 ? 1 : 0); x -= .12 * e; y += .1 * e; z -= .16 * e; yaw += .35 * e; }
  out[w] = x; out[w + 1] = y; out[w + 2] = z; out[w + 3] = yaw; out[w + 4] = Math.cos(tilt); out[w + 5] = Math.sin(tilt); out[w + 6] = hand.home[0]; out[w + 7] = hand.home[1];
}

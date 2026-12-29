// Climbing ladders and stairs by hand: walk into one, and forward carries you along it. Back turns round.
// Only one deck is loaded, so the next one is built while your head is in the dark of the hatch.
import { cam, st } from './state.js';
import { EYE } from './config.js';
import { deck, deckName, climbsAt, anchor, local, PATHS } from './deck.js';
import { travel } from './travel.js';

const SPEED = { ladder: 1.25, stairs: 1.5 }, HATCH = 1.75;      // HATCH: how high the feet are when the head goes through the ceiling
let on = null, push = 0, rest = false;                                        // on: { c, pts, len, s, way } while climbing; s: metres along the path. rest: just stepped off, so let go of forward first
export const climbing = () => !!on;
export const letGo = () => { on = null; push = 0; };
// The path in the world, always from the lower deck to the upper. Heights count from this deck's floor.
function line(i, j, c) { const a = anchor(i, j, c.wall), pts = PATHS[c.kind].map(([x, z, y]) => { const p = local(a, x, z); return [i * 6 + p[0], y - (c.up ? 0 : 4), j * 6 + p[1]]; }), len = [0]; for (let k = 1; k < pts.length; k++) len.push(len[k - 1] + Math.hypot(...pts[k].map((v, e) => v - pts[k - 1][e]))); return { c, i, j, pts, len, end: len.at(-1) }; }
const along = (L, s) => { let k = 1; while (k < L.len.length - 1 && s > L.len[k]) k++; const t = (s - L.len[k - 1]) / (L.len[k] - L.len[k - 1]); return L.pts[k].map((v, e) => L.pts[k - 1][e] + (v - L.pts[k - 1][e]) * t); };
const near = () => { const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6); let best = null, bd = 2.2; for (const c of climbsAt(i, j)) { const L = line(i, j, c), foot = c.up ? L.pts[0] : L.pts.at(-1), d = Math.hypot(foot[0] - cam.x, foot[2] - cam.z); if (d < bd) { bd = d; best = { L, d, foot, into: c.up ? L.pts[1] : L.pts.at(-2) }; } } return best; };
export function climbTip() { if (on) return `On the ${on.c.kind === 'stairs' ? 'stairs' : 'ladder'}, deck ${deckName(deck.d)}`; const n = near(); if (!n) return ''; const { c } = n.L, what = c.kind === 'stairs' ? 'Stairs' : 'Ladder', to = `${c.up ? 'up' : 'down'} to deck ${deckName(deck.d + (c.up ? 1 : -1))}`; return c.blocked ? `${what} ${to}: blocked` : `${what} ${to}: walk into it`; }
export function moveClimb(dt, v, ahead) { // v: the walking speed asked for, ahead: forward (1) to back (-1). Returns true while it moves the player
  if (st.tour || travel.busy) { on = null; return false; }
  if (!on) {
    const n = near(), sp = Math.hypot(...v); let dir = null; if (sp < .3) rest = false; if (n && !rest && !n.L.c.blocked && n.d < .75 && sp > .5) { dir = [n.into[0] - cam.x, n.into[2] - cam.z]; const l = Math.hypot(...dir) || 1; if ((dir[0] * v[0] + dir[1] * v[1]) / l / sp < .6) dir = null; }
    push = dir ? push + dt : 0; if (push < .18) return false; push = 0; const { L } = n; on = { ...L, s: L.c.up ? 0 : L.end, way: L.c.up ? 1 : -1 }; cam.vx = cam.vz = 0;
  }
  const was = on.s; on.s += on.way * ahead * SPEED[on.c.kind] * dt; if (on.s <= 0 && on.c.up || on.s >= on.end && !on.c.up) { const p = along(on, on.c.up ? 0 : on.end); cam.x = p[0]; cam.z = p[2]; cam.y = EYE; letGo(); rest = true; return true; }   // back on this deck's floor
  const p = along(on, on.s), k = Math.min(1, dt * 10); cam.x += (p[0] - cam.x) * k; cam.z += (p[2] - cam.z) * k; cam.y += (p[1] + EYE - cam.y) * k; cam.walk = (cam.walk || 0) + Math.abs(on.s - was); cam.bob = Math.sin(cam.walk * 7) * .02;
  if (on.c.up ? p[1] > HATCH : p[1] < HATCH - 4 + .3) pass(); return true;
}
// Through the hatch: the same path goes on, seen from the other deck.
function pass() { const { c, i, j, s, way } = on, up = c.up, yaw = cam.yaw, pitch = cam.pitch, L = line(i, j, { ...c, up: !up }); travel.go(deck.d + (up ? 1 : -1), () => { let q = up ? s : s; while (up ? along(L, q)[1] < -1.35 : along(L, q)[1] > HATCH - .1) q += up ? .05 : -.05; const p = along(L, q); Object.assign(cam, { x: p[0], z: p[2], y: p[1] + EYE, yaw, pitch, vx: 0, vz: 0 }); on = { ...L, s: q, way }; }); }

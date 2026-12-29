// Climbing ladders and stairs by hand: walk into one, and forward carries you along it. Back turns round, and a jump lets go of a ladder: you drop, through the hole too.
// The cell above or below is already there (rooms.js), so you climb through a real hole into a room you could see all along.
import { cam, st, input } from './state.js';
import { EYE } from './config.js';
import { deck, deckName, climbsAt, local, PATHS } from './deck.js';
import { travel } from './travel.js';
import { body, fall } from './body.js';

const SPEED = { ladder: 1.25, stairs: 1.5 };
let on = null, push = 0, rest = false;                                        // on: { c, pts, len, s, way } while climbing; s: metres along the path. rest: just stepped off, so let go of forward first
export const climbing = () => !!on;
export const letGo = () => { on = null; push = 0; };
// The path in the world, always from the lower deck to the upper. Heights count from this deck's floor.
function line(i, j, c) { const a = c.at, pts = PATHS[c.kind].map(([x, z, y]) => { const p = local(a, x, z); return [i * 6 + p[0], y - (c.up ? 0 : 4), j * 6 + p[1]]; }), len = [0]; for (let k = 1; k < pts.length; k++) len.push(len[k - 1] + Math.hypot(...pts[k].map((v, e) => v - pts[k - 1][e]))); return { c, i, j, pts, len, end: len.at(-1) }; }
const along = (L, s) => { let k = 1; while (k < L.len.length - 1 && s > L.len[k]) k++; const t = (s - L.len[k - 1]) / (L.len[k] - L.len[k - 1]); return L.pts[k].map((v, e) => L.pts[k - 1][e] + (v - L.pts[k - 1][e]) * t); };
const near = () => { const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6); let best = null, bd = 2.2; for (const c of climbsAt(i, j)) { const L = line(i, j, c), foot = c.up ? L.pts[0] : L.pts.at(-1), d = Math.hypot(foot[0] - cam.x, foot[2] - cam.z); if (d < bd) { bd = d; best = { L, d, foot, into: c.up ? L.pts[1] : L.pts.at(-2) }; } } return best; };
export function climbTip() { if (on) return on.c.kind === 'stairs' ? `On the stairs, deck ${deckName(deck.d)}` : `On the ladder, deck ${deckName(deck.d)}: jump to let go`; const n = near(); if (!n) return ''; const { c } = n.L, what = c.kind === 'stairs' ? 'Stairs' : 'Ladder', to = `${c.up ? 'up' : 'down'} to deck ${deckName(deck.d + (c.up ? 1 : -1))}`; return c.blocked ? `${what} ${to}: blocked` : `${what} ${to}: walk into it`; }
export function moveClimb(dt, v, ahead) { // v: the walking speed asked for, ahead: forward (1) to back (-1). Returns true while it moves the player
  if (st.tour || travel.busy) { on = null; return false; }
  if (on?.c.kind === 'ladder' && input.jump > 0) { letGo(); rest = true; fall(); return false; }
  if (!on) {
    if (body.air) return false; const n = near(), sp = Math.hypot(...v); let dir = null; if (sp < .3) rest = false; if (n && !rest && !n.L.c.blocked && n.d < .75 && sp > .5) { dir = [n.into[0] - cam.x, n.into[2] - cam.z]; const l = Math.hypot(...dir) || 1; if ((dir[0] * v[0] + dir[1] * v[1]) / l / sp < .6) dir = null; }
    push = dir ? push + dt : 0; if (push < .18) return false; push = 0; const { L } = n; on = { ...L, s: L.c.up ? 0 : L.end, way: L.c.up ? 1 : -1 }; cam.vx = cam.vz = 0;
  }
  const was = on.s; on.s += on.way * ahead * SPEED[on.c.kind] * dt; if (on.s <= 0 && on.c.up || on.s >= on.end && !on.c.up) { const p = along(on, on.c.up ? 0 : on.end); cam.x = p[0]; cam.z = p[2]; cam.y = EYE; letGo(); rest = true; return true; }   // back on this deck's floor
  let p = along(on, on.s); const k = Math.min(1, dt * 10), y = cam.y + (p[1] + EYE - cam.y) * k, up = y > 4 ? 1 : y < 0 ? -1 : 0;
  if (up) { if (!travel.cross(up)) { on.s = was; return true; } const { c, i, j, s, way } = on; on = { ...line(i, j, { ...c, up: !c.up }), s, way }; p = along(on, on.s); }   // your eyes are on the other deck now
  cam.x += (p[0] - cam.x) * k; cam.z += (p[2] - cam.z) * k; cam.y += (p[1] + EYE - cam.y) * k; cam.walk = (cam.walk || 0) + Math.abs(on.s - was); cam.bob = Math.sin(cam.walk * 7) * .02;
  return true;
}

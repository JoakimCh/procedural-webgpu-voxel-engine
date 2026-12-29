// The player's body when on foot: how tall it is, what it stands on, jumping, falling and crouching. objects.js asks bodyBox() what it
// collides with, so a crouched body fits under things and a jumping one gets over them. Ladders and crawlways move the player themselves.
import { cam, input } from './state.js';
import { EYE } from './config.js';
import { live, solidStill, boxOf } from './objects.js';
import { KINDS, eachSolid } from './props.js';
import { travel } from './travel.js';

const DECK = .25, TALL = 1.7, LOW = .95, LOOK = EYE - DECK, PEER = .8, R = .24, UP = 3.9, G = 9.8;   // LOOK, PEER: eyes above the feet, standing and crouched. UP: jumps .78 m high
export const body = { y: DECK, vy: 0, duck: 0, down: false, want: false, air: false, dip: 0, aside: null };      // y: the feet. want: asked to crouch, down: crouched, duck: how far down, 0 to 1
let mine = EYE;
export const carry = dy => { body.y += dy; mine += dy; };                   // whoever moves the player up or down with their feet where they are: a deck change
export function fall(aside = null) { Object.assign(body, { aside, y: cam.y - LOOK, vy: 0, duck: 0, dip: 0, down: false, want: false, air: true }); mine = cam.y; input.jump = 0; }   // let go in mid-air. aside: [x, z], the place to come down at
// Falling beside a ladder: the way to go this moment, once clear of the opening above and before the one below. Null when there is none.
export function aside() { const a = body.aside; if (!a) return null; if (!body.air) { body.aside = null; return null; } if (body.y < .2 || body.y + TALL > 3.75) return [0, 0]; const x = a[0] - cam.x, z = a[1] - cam.z, l = Math.hypot(x, z); return l < .05 ? [0, 0] : [x / l * 2.8, z / l * 2.8]; }
export const height = () => body.down ? LOW : TALL;
export const bodyBox = (x, z) => [x - R, body.y + .05, z - R, x + R, body.y + height(), z + R];
export function crouch(on = !body.want) { body.want = on; }
export const jump = () => { input.jump = .12; };                              // remembered for a moment, so a press just before landing counts
const CORNERS = [[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(p => p.map(v => v * .85));
// Everything beside the body at (x, z): f(box) for each solid of each object there. A block keeps you out of an opening's railing, so inside it there is nothing.
function around(f) { for (const o of live) { if (Math.abs(o.x - cam.x) > 3 || Math.abs(o.z - cam.z) > 3) continue; const rail = o.k === 'block', g = c => { if (rail && cam.x > c[0] && cam.x < c[3] && cam.z > c[2] && cam.z < c[5]) return; if (c[0] < cam.x + R && c[3] > cam.x - R && c[2] < cam.z + R && c[5] > cam.z - R) f(c); }; if (KINDS[o.k].solids) eachSolid(o, (...c) => g(c)); else g(boxOf(o)); } }
function ground() { // the highest thing under the feet, as far down as they could fall in one step; an opening in the deck has no floor
  let top = -9; const from = Math.floor((body.y + .06) * 4) - 1; for (const [a, b] of CORNERS) for (let v = from; v > from - 5; v--) if (solidStill(cam.x + a, (v + .5) / 4, cam.z + b)) { top = Math.max(top, (v + 1) / 4); break; }
  around(c => { if (c[4] <= body.y + .06 && c[4] > top) top = c[4]; }); return top;
}
function roof(h) { // is there anything between the feet and this height?
  const from = Math.floor((body.y + .3) * 4), to = Math.floor((body.y + h) * 4); for (const [a, b] of CORNERS) for (let v = from; v <= to; v++) if (solidStill(cam.x + a, (v + .5) / 4, cam.z + b)) return true;
  let yes = false; around(c => { if (c[1] < body.y + h && c[4] > body.y + .3) yes = true; }); return yes;
}
export function moveBody(dt, ghost) {
  const B = body; if (cam.y !== mine || ghost) { B.y = DECK; B.vy = B.duck = B.dip = 0; B.down = B.want = B.air = false; }   // something else has placed the player
  if (!ghost) {
    if (B.want) B.down = true; else if (B.down && !roof(TALL)) B.down = false; B.duck += ((B.down ? 1 : 0) - B.duck) * Math.min(1, dt * 11);
    const floor = ground(); if (input.jump > 0) { input.jump -= dt; if (B.y - floor < .02 && B.vy <= 0 && !(B.down && roof(TALL))) { B.want = false; B.vy = UP; input.jump = 0; } }
    if (B.vy > 0 || B.y > floor + .001) { B.vy -= G * dt; const d = B.vy * dt; if (d > 0 && roof(height() + d)) B.vy = 0; else if (B.y + d <= floor && d <= 0) { B.dip = Math.min(.12, -B.vy * .022); B.y = floor; B.vy = 0; } else B.y += d; B.air = B.y > floor + .02; } else { B.y = floor; B.vy = 0; B.air = false; }
    B.dip *= Math.exp(-dt * 8);
  }
  input.jump = Math.max(0, input.jump || 0); mine = cam.y = B.y + LOOK + (PEER - LOOK) * B.duck - B.dip; if (cam.y < 0) travel.cross(-1); return B;
}

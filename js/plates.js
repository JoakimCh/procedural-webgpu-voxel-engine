// Hangs up the signs of one cell: a plate or board in the room's mesh, and its letters as a list the GPU draws (letters.js).
// What a sign says and which wall it is on was decided by the planner, in signs.js; here is only what it looks like.
import { MAT } from './mesh.js';
import { INSET, ZONE_COLOURS } from './ship.js';
import { measure, lay } from './font.js';

export const GLYPH = 20, MAXG = 800;                                         // bytes per letter: place, height of a grid unit, number + facing + colour. MAXG: letters per cell
export const INK = { dark: 0, white: 1, yellow: 2, green: 3, blue: 4, red: 5 };
const LOOK = { // plate colour, text, and the metres and codes beside it
  danger: [[.78, .58, .04], INK.dark, INK.dark], emergency: [[.03, .3, .13], INK.white, INK.white], tram: [[.05, .09, .09], INK.white, INK.yellow],
  reverse: [[.05, .09, .09], INK.white, INK.yellow], poster: [[.72, .7, .62], INK.dark, INK.dark],
  name: [[.8, .78, .7], INK.dark, INK.dark], note: [[.95, .92, .8], INK.blue, INK.blue], scrawl: [null, INK.white, INK.white],   // no plate: straight on the wall, by hand
  door: [[.72, .7, .62], INK.dark, INK.dark], bulkhead: [[.75, .32, .08], INK.dark, INK.dark], hatch: [[.75, .56, .08], INK.dark, INK.dark], direction: [[.05, .09, .09], INK.white, INK.yellow], guide: [[.05, .09, .09], INK.white, INK.yellow], directory: [[.05, .09, .09], INK.white, INK.yellow], follow: [[.72, .7, .62], INK.dark, INK.dark], crawl: [[.75, .56, .08], INK.dark, INK.dark],
};
export const SECTION = Object.fromEntries(Object.entries(ZONE_COLOURS).map(([k, c]) => [k, [1, 3, 5].map(e => parseInt(c.slice(e, e + 2), 16) / 255 * .88)]));   // as paint
const cutOf = (s, r) => s.kind === 'scrawl' || !r.a && (r.s ?? 1) * (s.big ?? .12) >= .1 ? 1 : 0;      // large text is set in the display cut, see font.js
const N = [[-1, 0], [1, 0], [0, -1], [0, 1]];
// Where the plates of a cell go and how big they get. plane(k): how far wall k stands into the cell, in metres.
// a, b: the corners of the plate, so that nothing else is put there. at: the middle of its face, n: the way it faces.
export function place(signs, { plane }) {
  const all = signs.map(s => {
    const [paint, ink, side] = LOOK[s.kind], k = s.k, rear = s.kind === 'reverse', out = rear || s.kind === 'direction' || s.kind === 'tram', n = s.kind === 'direction' ? N[k] : N[k].map(v => -v), right = [n[1], -n[0]], ax = k < 2 ? 0 : 2;   // out: it hangs from the ceiling in front of an opening. n: the way it faces, right: for whoever reads it
    const big = s.big ?? .12, gap = big * .55, rows = s.rows, tw = rows.map(r => (r.a ? big * 1.35 : 0) + measure(r.t, cutOf(s, r)) * (r.s ?? 1) * big + (r.m ? big * .7 + measure(r.m) * (r.s ?? 1) * big * .8 : 0)), h = rows.reduce((q, r) => q + (r.s ?? 1) * big + gap, gap), room = s.room3 ?? 2.8, full = Math.max(...tw) + 2 * gap, fit = Math.min(1, room / full), w = Math.max(s.min ?? 0, full * fit), H = h * fit;
    // the middle of the plate on the wall, and how far out it is
    const d = out ? .35 : plane(k) + (paint ? .045 : .022), y0 = out ? 3.12 - H : s.y - H / 2, u = s.u ?? 3, sgn = k & 1 ? -1 : 1, base = k & 1 ? 6 : 0, D = base + sgn * d, T = .03, face = s.kind === 'direction' ? D - sgn * T : D + sgn * T;
    const at = (a, y, e) => ax ? [a, y, e] : [e, y, a];
    const p = at(u - w / 2, y0, Math.min(D, face)), q = at(u + w / 2, y0 + H, Math.max(D, face)); return { s, a: p, b: q, at: at(u, y0 + H / 2, face), n, ax, w, H, u, y0, D, face, fit, big, gap, hangs: out && !rear, right, paint, ink, side };
  });
  // the two sides of a board are the same size
  for (const p of all) if (p.s.kind === 'reverse') { const q = all.find(q => q.s.kind === 'direction' && q.s.k === p.s.k); if (!q) continue; const w = Math.max(p.w, q.w), top = Math.max(p.y0 + p.H, q.y0 + q.H), low = Math.min(p.y0, q.y0); for (const e of [p, q]) { const c = e.ax ? 0 : 2; e.pad = (top - low - e.H) / 2; e.w = w; e.y0 = low; e.H = top - low; e.a[1] = low; e.b[1] = top; e.a[c] = e.u - w / 2; e.b[c] = e.u + w / 2; e.at[1] = (low + top) / 2; } }
  return all;
}
// box, rod: the room's mesh.
export function hang(plates, i, j, { box, rod }) {
  const list = [];
  for (const { s, a, b, n, ax, w, H, u, y0, D, face, fit, big, gap, hangs, right, paint, ink, side, pad = 0 } of plates) {
    const at = (a, y, e) => ax ? [a, y, e] : [e, y, a]; if (paint) box(a, b, MAT.conc, paint, .006); if (s.section) box(at(u - w / 2, y0, Math.min(D, face) - .004), at(u + w / 2, y0 + H * .13, Math.max(D, face) + .004), MAT.conc, SECTION[s.section], 0);   // a stripe in the colour of the section behind the door. Not metal to the shader, so rust never hides the text
    if (hangs) for (const e of [-1, 1]) rod(at(u + e * w * .4, y0 + H, (D + face) / 2), at(u + e * w * .4, 3.76, (D + face) / 2));
    let y = y0 + H - gap * fit - pad; const hand = s.kind === 'note' || s.kind === 'scrawl', z = face + Math.sign(face - D) * .002, dir = ax ? right[0] : right[1];
    const write = (t, x, y, size, ink, cut = 0) => { let c = t.length; for (const [g, o] of lay(t, cut)) { c = c * 7 + 3 & 1023; const h = hand ? c / 1023 - .5 : 0; list.push([at(u + dir * (x + o * size), y + h * size * .16, z), size / 6 * (1 + h * .12), g, n, ink]); } };
    for (const r of s.rows) { const size = (r.s ?? 1) * big * fit, x0 = -w / 2 + gap * fit; y -= size; if (r.a) write(r.a, x0, y, size, INK.yellow); write(r.t, x0 + (r.a ? big * 1.35 * fit : 0), y, size, r.ink ? INK[r.ink] : ink, cutOf(s, r)); if (r.m) { const q = size * .8; write(r.m, w / 2 - gap * fit - measure(r.m) * q, y, q, side); } y -= gap * fit; }
  }
  const buf = new ArrayBuffer(list.length * GLYPH), f = new Float32Array(buf), U = new Uint32Array(buf); list.forEach(([p, u, g, n, ink], q) => { const o = q * GLYPH / 4; f[o] = i * 6 + p[0]; f[o + 1] = p[1]; f[o + 2] = j * 6 + p[2]; f[o + 3] = u; U[o + 4] = g | N.findIndex(v => v[0] === n[0] && v[1] === n[1]) << 8 | ink << 16; });
  return { text: buf, glyphs: list.length, plates: plates.map(({ s, at, n, w, H }) => ({ kind: s.kind, k: s.k, at, n, w, h: H })) };
}

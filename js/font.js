// The ship's lettering: every letter is a few straight lines on a grid 4 wide and 6 high, with cut corners. The lines are drawn in two cuts:
//   plain   for small text: even strokes with square ends, nothing that clogs up at a few pixels
//   display for what is large: the same shapes, a little wider and bolder
// fontAtlas() turns them into distances to the edge, one byte per texel, so letters stay sharp however close you get.
const LINES = {
  A: '00 05 16 36 45 40,03 43', B: '00 06 36 45 44 33 03,33 42 41 30 00', C: '45 36 16 05 01 10 30 41', D: '00 06 36 45 41 30 00', E: '46 06 00 40,03 33', F: '46 06 00,03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '00 06,40 46,03 43', I: '00 06', J: '46 41 30 10 01', K: '00 06,46 03 40', L: '06 00 40', M: '00 06 23 46 40', N: '00 06 40 46', O: '10 30 41 45 36 16 05 01 10', P: '00 06 36 45 44 33 03', Q: '10 30 41 45 36 16 05 01 10,22 40', R: '00 06 36 45 44 33 03,23 40', S: '45 36 16 05 04 13 33 42 41 30 10 01', T: '06 46,26 20', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 23 30 46', X: '00 46,06 40', Y: '06 23 46,23 20', Z: '06 46 00 40',
  0: '10 30 41 45 36 16 05 01 10,12 34', 1: '04 26 20', 2: '05 16 36 45 44 00 40', 3: '05 16 36 45 44 33 42 41 30 10 01,13 33', 4: '30 36 02 42', 5: '46 06 03 33 42 41 30 10 01', 6: '36 16 05 01 10 30 41 42 33 03', 7: '06 46 10', 8: '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', 9: '10 30 41 45 36 16 05 04 13 43',
  ',': '11 00', '.': '00 01', "'": '06 05', '-': '03 33', '/': '00 46', '<': '03 53,25 03 21', '>': '03 53,35 53 31', '^': '20 26,04 26 44',
};
const LETTERS = Object.keys(LINES), N = LETTERS.length, WIDE = 1.1;               // WIDE: how much wider the display cut is
export const COLS = 10, CW = 9, CH = 8, PX = 6, ATLAS = [COLS * CW * PX, Math.ceil(2 * N / COLS) * CH * PX];   // a cell is CW x CH grid units, PX texels each, with one unit of margin. First all plain letters, then all display ones
const segs = LETTERS.map(c => LINES[c].split(',').flatMap(l => { const p = l.split(' ').map(q => [+q[0], +q[1]]); return p.slice(1).map((q, k) => [...p[k], ...q]); })), wide = segs.map(s => Math.max(...s.map(q => Math.max(q[0], q[2])))), WIDTH = Object.fromEntries(LETTERS.map((c, k) => [c, wide[k]]));
const CUTS = [{ x: 1, step: 1.75, half: .5 }, { x: WIDE, step: 2.05, half: .6 }], SPACE = 2.4, HALF = .5, SOFT = 1;   // half: half the width of a line. SOFT: how far the distance reaches, in grid units
export const known = t => [...t].every(c => c === ' ' || c in WIDTH);
// How wide a text is, for letters of height 1, and where its letters go: [[letter number, x]]. cut: 0 plain, 1 display.
export const measure = (t, cut = 0) => { const { x: w, step } = CUTS[cut]; return Math.max(0, [...t].reduce((x, c) => x + (c === ' ' ? SPACE : (WIDTH[c] ?? 0) * w + step), 0) - step + 2 * HALF) / 6; };
export function lay(t, cut = 0) { const out = [], { x: w, step } = CUTS[cut]; let x = HALF; for (const c of t) { if (c === ' ') { x += SPACE; continue; } if (!(c in WIDTH)) continue; out.push([LETTERS.indexOf(c) + cut * N, x / 6]); x += WIDTH[c] * w + step; } return out; }
const bar = (px, py, ax, ay, bx, by, h, ea, eb) => { const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, u = ((px - ax) * dx + (py - ay) * dy) / l, v = Math.abs((px - ax) * dy - (py - ay) * dx) / l, a = Math.max(-u - ea, u - l - eb), b = v - h; return Math.max(a, b) < 0 ? Math.max(a, b) : Math.hypot(Math.max(a, 0), Math.max(b, 0)); };   // to a line with square ends: below 0 inside
// How far a line must reach past the point p for a clean corner with the lines that meet it there: square where it ends alone.
const reach = (S, L, px, py) => { const to = q => q[0] === px && q[1] === py ? [q[2] - px, q[3] - py] : q[2] === px && q[3] === py ? [q[0] - px, q[1] - py] : null, a = to(L); let e = 9; for (const q of S) { const b = q !== L && to(q); if (!b) continue; const c = -(a[0] * b[0] + a[1] * b[1]) / Math.hypot(...a) / Math.hypot(...b); e = Math.min(e, Math.sqrt(Math.max(0, 1 - c) / Math.max(1 + c, 1e-6))); } return e === 9 ? 1 : Math.min(e, 1); };
export function fontAtlas() {
  const [W, H] = ATLAS, a = new Uint8Array(W * H); CUTS.forEach(({ x: w, half: h }, cut) => segs.forEach((S, e) => { const n = e + cut * N, ox = n % COLS * CW * PX, oy = Math.floor(n / COLS) * CH * PX, T = S.map(([a, b, c, d]) => [a * w, b, c * w, d]), R = T.map(q => [...q, h * reach(T, q, q[0], q[1]), h * reach(T, q, q[2], q[3])]);
    for (let y = 0; y < CH * PX; y++) for (let x = 0; x < CW * PX; x++) { const px = (x + .5) / PX - 1, py = CH - 1 - (y + .5) / PX; let m = 9;
      for (const [ax, ay, bx, by, ea, eb] of R) m = Math.min(m, bar(px, py, ax, ay, bx, by, h, ea, eb));
      m = Math.max(m, -h - py, py - 6 - h, -h - px, px - wide[e] * w - h);   // sharp corners do not stick out of the letter
      a[ox + x + W * (oy + y)] = Math.max(0, Math.min(255, (.5 - m / SOFT / 2) * 255)); } })); return a;
}

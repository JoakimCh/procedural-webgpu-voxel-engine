// The ship's lettering: every letter is a few straight lines on a grid 4 wide and 6 high, with cut corners, like a stencil.
// fontAtlas() turns them into distances to the nearest line, one byte per texel, so letters stay sharp however close you get.
const LINES = {
  A: '00 05 16 36 45 40,03 43', B: '00 06 36 45 44 33 03,33 42 41 30 00', C: '45 36 16 05 01 10 30 41', D: '00 06 36 45 41 30 00', E: '46 06 00 40,03 33', F: '46 06 00,03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '00 06,40 46,03 43', I: '00 06', J: '46 41 30 10 01', K: '00 06,46 03 40', L: '06 00 40', M: '00 06 23 46 40', N: '00 06 40 46', O: '10 30 41 45 36 16 05 01 10', P: '00 06 36 45 44 33 03', Q: '10 30 41 45 36 16 05 01 10,22 40', R: '00 06 36 45 44 33 03,23 40', S: '45 36 16 05 04 13 33 42 41 30 10 01', T: '06 46,26 20', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 23 30 46', X: '00 46,06 40', Y: '06 23 46,23 20', Z: '06 46 00 40',
  0: '10 30 41 45 36 16 05 01 10,12 34', 1: '04 26 20', 2: '05 16 36 45 44 00 40', 3: '05 16 36 45 44 33 42 41 30 10 01,13 33', 4: '30 36 02 42', 5: '46 06 03 33 42 41 30 10 01', 6: '36 16 05 01 10 30 41 42 33 03', 7: '06 46 10', 8: '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', 9: '10 30 41 45 36 16 05 04 13 43',
  ',': '11 00', '.': '00 01', "'": '06 05', '-': '03 33', '/': '00 46', '<': '03 53,25 03 21', '>': '03 53,35 53 31', '^': '20 26,04 26 44',
};
export const CHARS = Object.keys(LINES), COLS = 8, CW = 8, CH = 8, PX = 5, ATLAS = [COLS * CW * PX, Math.ceil(CHARS.length / COLS) * CH * PX];   // a cell is CW x CH grid units, PX texels each, with one unit of margin
const segs = CHARS.map(c => LINES[c].split(',').flatMap(l => { const p = l.split(' ').map(q => [+q[0], +q[1]]); return p.slice(1).map((q, k) => [...p[k], ...q]); })), wide = segs.map(s => Math.max(...s.map(q => Math.max(q[0], q[2])))), WIDTH = Object.fromEntries(CHARS.map((c, k) => [c, wide[k]]));
const STEP = 1.7, SPACE = 2.2, HALF = .5, SOFT = 1;                          // HALF: half the width of a line, SOFT: how far the distance reaches, in grid units
export const known = t => [...t].every(c => c === ' ' || c in WIDTH);
// How wide a text is, for letters of height 1, and where its letters go: [[letter number, x]].
export const measure = t => Math.max(0, [...t].reduce((x, c) => x + (c === ' ' ? SPACE : (WIDTH[c] ?? 0) + STEP), 0) - STEP + 2 * HALF) / 6;
export function lay(t) { const out = []; let x = HALF; for (const c of t) { if (c === ' ') { x += SPACE; continue; } if (!(c in WIDTH)) continue; out.push([CHARS.indexOf(c), x / 6]); x += WIDTH[c] + STEP; } return out; }
export function fontAtlas() {
  const [W, H] = ATLAS, a = new Uint8Array(W * H); segs.forEach((S, n) => { const ox = n % COLS * CW * PX, oy = Math.floor(n / COLS) * CH * PX; for (let y = 0; y < CH * PX; y++) for (let x = 0; x < CW * PX; x++) {
    const px = (x + .5) / PX - 1, py = CH - 1 - (y + .5) / PX; let m = 9; for (const [ax, ay, bx, by] of S) { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(px - ax - dx * t, py - ay - dy * t)); } a[ox + x + W * (oy + y)] = Math.max(0, Math.min(255, (.5 + (HALF - m) / SOFT / 2) * 255)); } }); return a;
}

// The signs in the ship: pictures of each kind, and can they be read, with nothing standing in front?
import { E, W, cam, st, deck, S, pass, pause, calm, put, visit } from './kit.js';
import { signsAt } from '../../js/deck.js';
import { raycast } from '../../js/raycast.js';
const N = [[-1, 0], [1, 0], [0, -1], [0, 1]], r1 = v => +v.toFixed(1);
const words = s => s.rows.map(r => [r.a, r.t, r.m].filter(Boolean).join(' ')).join(' | ');
// Where to stand to read a sign, and which way to look. Direction boards face out of the crossing, all others into their cell.
function before(s, far) { const n = N[s.k], out = s.kind === 'direction', w = { x: s.x * 6 + 3 + n[0] * (out ? 2.6 : 1.5), z: s.z * 6 + 3 + n[1] * (out ? 2.6 : 1.5) }, u = (s.u ?? 3) - 3; if (n[0]) w.z += u; else w.x += u; const e = out ? 1 : -1, yaw = Math.atan2(-n[0] * e, n[1] * e); return { x: w.x + n[0] * e * far, z: w.z + n[1] * e * far, yaw, at: w }; }
async function show(kind, far, pitch, ok = () => true) { calm(); const live = s => S().rooms.find(r => r.d === s.d && r.type === 'corridor' && r.x === s.x && r.z === s.z)?.lamps === 'on'; const s = S().signs.find(s => s.kind === kind && s.d === 1 && live(s) && ok(s)); if (!s) return { ok: false, why: 'none' }; const b = before(s, far); await visit(1, s.x, s.z); put(b.x, b.z, b.yaw, pitch); await pass(.3); return { ok: true, says: words(s), at: [s.x, s.z, s.k] }; }
export const checks = {
  direction: () => show('direction', 2.6, .2, s => s.rows.length > 3), guide: () => show('guide', 1.5, .1), door: () => show('door', 2.4, .12), directory: () => show('directory', .9, -.05), bulkhead: () => show('bulkhead', 3, .1), crawl: () => show('crawl', 1.2, -.4),
  // What it is like to walk towards a crossing.
  async walk() { calm(); const s = S().signs.find(s => s.kind === 'direction' && s.d === 3 && s.rows.length > 3), b = before(s, 6); await visit(3, s.x, s.z); put(b.x, b.z, b.yaw, .05); await pass(.3); return { ok: true, says: words(s) }; },
  // From where a reader stands, along straight lines to the middle and the four corners of every plate, as the ship is really built: one of three
  // distances must give a clear view.
  async readable(d = deck.d) { if (d !== deck.d) await visit(d, ...(s => [s.x, s.z])(S().signs.find(s => s.d === d)));
    calm(); const by = {}, bad = [], here = S().signs.filter(s => s.d === deck.d && s.k !== undefined), all = [...new Set(here.map(s => s.x + ',' + s.z))], cells = [...new Set([...here.filter(s => s.kind === 'direction').map(s => s.x + ',' + s.z), ...all.filter((c, k) => k % Math.ceil(all.length / 25) === 0)])], few = cells.length; let n = 0;   // every overhead board, and some of the rest let n = 0;
    for (let c = 0; c < few; c++) { const [i, j] = cells[Math.floor(c * cells.length / few)].split(',').map(Number); E.stand(i, j); for (let w = 0; w < 200 && ![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => E.slots.some(s => s.i === i + a && s.j === j + b && s.ready)); w++) { E.frame(1 / 60, true); await E.G.qd(); await pause(5); } const built = W.genRoom(i, j).plates; if (built.length !== signsAt(i, j).length) bad.push(['missing', i, j]);
      for (const p of built) { n++; by[p.kind] = (by[p.kind] || 0) + 1; const right = [p.n[1], -p.n[0]];
        const from = far => { const eye = [i * 6 + p.at[0] + p.n[0] * far, 1.9, j * 6 + p.at[2] + p.n[1] * far]; for (const [e, f] of [[0, 0], [-.42, .36], [.42, .36], [-.42, -.36], [.42, -.36]]) { const to = [i * 6 + p.at[0] + right[0] * e * p.w, p.at[1] + f * p.h, j * 6 + p.at[2] + right[1] * e * p.w], v = to.map((x, k) => x - eye[k]), l = Math.hypot(...v), h = raycast(eye, v.map(x => x / l), l + 1); if (!h || h.t < l - .04) return [far, e, f, h && h.p.map((x, k) => r1(x - [i * 6, 0, j * 6][k])), h?.at?.o?.k]; } return null; };
        const no = [.8, 1.5, 2.2].map(from); if (no.every(x => x)) bad.push([p.kind, i, j, p.k, ...no]); } }
    return { ok: n > 20 && !bad.length, tried: by, of: n, hidden: bad.length, bad: bad.slice(0, 8) };
  },
  lower: () => checks.readable(0), upper: () => checks.readable(3), third: () => checks.readable(2), top: () => checks.readable(4),
};

// A plan of the deck on the wall, drawn from the same ship plan as the map and the ship itself, so it cannot show anything else. It is made of
// flat coloured areas in the room's mesh: no texture, sharp from any distance, and left out far away like all small detail.
import { MAT } from './mesh.js';
import { SECTION } from './plates.js';
import { POSTER } from './wallgear.js';
const PAPER = [.8, .77, .68], WAY = [.96, .94, .88], DARK = [.1, .12, .12], RED = [.85, .08, .04], SPECIAL = { lift: [.05, .32, .6], stairs: [.05, .32, .6], pods: [.03, .45, .16], tram: [.35, .37, .37], station: [.96, .94, .88], atrium: [.62, .82, .5] };
// F: the frame it hangs in, see world.js. S: the ship, d, i, j: where it hangs.
export function drawPoster(F, S, d, i, j, poly) {
  const { w, y0, y1 } = POSTER, o = F.m([0, 0, 0]), n = F.m([0, 0, 1]).map((v, k) => v - o[k]); F.box([-w / 2, y0, .045], [w / 2, y1, .07], MAT.paint, DARK, .008);
  const flat = (a, b, u, v, e, c) => poly([[a, u, e], [b, u, e], [b, v, e], [a, v, e]].map(p => F.m(p)), n, MAT.conc, c); flat(-w / 2 + .02, w / 2 - .02, y0 + .02, y1 - .02, .0715, PAPER);
  const q = Math.min((w - .12) / S.L, (y1 - y0 - .12) / S.W), X = x => (x - S.L / 2) * q, Y = z => (y0 + y1) / 2 + (S.W / 2 - z) * q, on = S.rooms.filter(r => r.d <= d && r.d + r.tall > d), m = q * .07;
  // corridors as long strips, one behind the other, then every room
  const way = new Set(on.filter(r => r.type === 'corridor').map(r => r.x + ',' + r.z)), run = (x, z, u, v) => { let k = 1; while (way.has(x + u * k + ',' + (z + v * k))) k++; return k; };
  for (const r of on) if (r.type === 'corridor') for (const [u, v] of [[1, 0], [0, 1]]) { if (way.has(r.x - u + ',' + (r.z - v))) continue; const k = run(r.x, r.z, u, v); if (k > 1 || !v && !way.has(r.x + ',' + (r.z + 1)) && !way.has(r.x + ',' + (r.z - 1))) flat(X(r.x), X(r.x + (u ? k : 1)), Y(r.z + (v ? k : 1)), Y(r.z), .073 + v * .0006, WAY); }
  for (const r of on) if (r.type !== 'corridor') flat(X(r.x) + m, X(r.x + r.w) - m, Y(r.z + r.h) + m, Y(r.z) - m, .0745, SPECIAL[r.type] || SECTION[r.section]?.map(v => v * .9 + .05) || PAPER);
  const a = X(i + .5), b = Y(j + .5); for (const [s, e, c] of [[1.3, .076, PAPER], [1.05, .0775, DARK], [.8, .079, RED]]) flat(a - q * s, a + q * s, b - q * s, b + q * s, e, c);   // you are here
}

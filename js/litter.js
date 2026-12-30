// What lies on the floors of a ship nobody has swept for years: modelled, flat enough to step over, and never in the way of anything.
// Built into the room's own mesh by the worker, as fine detail that distant rooms are drawn without.
// A thing is [reach, draw(g, r)]: reach is how much room it needs around its middle, r the dice, and g draws in the thing's own space, which is
// turned any way round: slab (a board: middle, half sizes, height, tilt), sheet (one flat face), rod and can (standing or lying).
// To add one: draw it in LYING, then name it in the SETS it belongs to. A name that is there twice turns up twice as often.
import { MAT } from './mesh.js';
const P = MAT.paint, C = MAT.cloth, B = MAT.board, steel = [.5, .51, .52], dark = [.09, .09, .1], paper = [.62, .59, .5], COVERS = [[.5, .14, .08], [.14, .28, .42], [.55, .45, .16], [.24, .36, .24], [.45, .43, .4]];
const of = (r, a) => a[Math.floor(r() * a.length)], shade = (c, k) => c.map(v => v * k);

export const LYING = {
  can: [.09, (g, r) => g.can([0, 0], .11, .033, P, of(r, COVERS), steel)],
  tin: [.1, (g, r) => { g.can([0, 0], .1, .042, P, of(r, COVERS), dark); if (r() < .5) g.sheet([.09, .004, .02], .04, .038, P, steel); }],
  bottle: [.16, (g, r) => { const c = of(r, [[.1, .2, .1], [.22, .1, .04], [.3, .36, .36]]); g.glass(() => { g.rod([[-.1, .034, 0], [.05, .034, 0]], .033, 7, P, c); g.rod([[.05, .034, 0], [.09, .034, 0], [.14, .034, 0]], .013, 6, P, c); g.disc([-.1, .034, 0], .033, -1, P, shade(c, .7)); }); }],
  shards: [.24, (g, r) => g.glass(() => { for (let k = 0; k < 9; k++) g.scrap([(r() - .5) * .4, .004 + .002 * k, (r() - .5) * .4], .015 + .04 * r(), P, [.3, .37, .36], r); })],
  sheets: [.3, (g, r) => g.soft(() => { for (let k = 0; k < 5; k++) g.sheet([(r() - .5) * .4, .003 + k * .0025, (r() - .5) * .4], .105, .074, C, shade(paper, .7 + .35 * r()), r() * 3, .006 * r()); })],
  crumpled: [.08, (g, r) => g.soft(() => g.lump([0, 0], .035 + .02 * r(), C, shade(paper, .8 + .2 * r()), r))],
  book: [.18, (g, r) => { const c = of(r, COVERS); if (r() < .5) { g.slab([0, 0], [.075, .11], 0, .028, C, c); g.sheet([0, .0285, 0], .05, .07, C, shade(c, 1.4)); } else for (const s of [-1, 1]) { g.slab([s * .078, 0], [.076, .11], 0, .006, C, c); g.slab([s * .074, 0], [.07, .104], .006, .014 + .012 * r(), C, paper); } }],
  mug: [.08, (g, r) => g.can([0, 0], .095, .036, MAT.china, of(r, [[.7, .71, .68], [.16, .3, .46], [.55, .1, .06]]), dark)],
  shardsOfChina: [.2, (g, r) => { for (let k = 0; k < 7; k++) g.scrap([(r() - .5) * .3, .006 + .003 * k, (r() - .5) * .3], .025 + .035 * r(), MAT.china, [.68, .69, .66], r, .02); }],
  cloth: [.3, (g, r) => { const c = of(r, [[.42, .4, .34], [.2, .26, .32], [.38, .16, .1], [.26, .3, .2]]); g.soft(() => g.fold([0, 0], .24, .18, .045, MAT.cloth, c, r)); }],
  shoe: [.17, (g, r) => { const c = of(r, [dark, [.3, .17, .09], [.16, .2, .28]]); g.soft(() => { g.slab([0, 0], [.13, .045], 0, .025, P, dark); g.slab([-.065, 0], [.06, .04], .025, .07, P, c); g.slab([.06, 0], [.065, .04], .025, .035, P, c); }); }],
  carton: [.34, (g, r) => { const c = shade([.5, .39, .26], .75 + .3 * r()); g.slab([0, 0], [.22, .15], 0, .012, MAT.board, c); g.flap([.22, .012, 0], .1, .15, .07, MAT.board, shade(c, .9)); g.flap([-.22, .012, 0], -.09, .15, .03, MAT.board, shade(c, .85)); g.sheet([0, .0125, 0], .22, .02, C, [.6, .52, .36]); }],
  bolts: [.2, (g, r) => { for (let k = 0; k < 7; k++) { const x = (r() - .5) * .34, z = (r() - .5) * .34; if (k & 1) g.can([x, z], .035, .008, P, steel, steel, 6); else g.slab([x, z], [.013, .013], 0, .01, P, r() < .5 ? [.4, .3, .15] : steel); } }],
  wire: [.34, (g, r) => { const c = of(r, [dark, [.5, .13, .05], [.15, .26, .42], [.55, .42, .08]]), q = []; let a = r() * 6, x = -.24, z = 0; for (let k = 0; k < 9; k++) { q.push([x, .009 + (k % 3 === 1 ? .012 * r() : 0), z]); a += (r() - .5) * 1.7; x += .06; z += .05 * Math.sin(a); } g.plastic(() => g.rod(q, .008, 5, P, c)); g.rod([q[8], [q[8][0] + .025, .009, q[8][2]]], .004, 4, P, [.6, .35, .15]); }],
  pipe: [.4, (g, r) => { const l = .2 + .17 * r(), w = .022 + .014 * r(); g.rod([[-l, w, 0], [l, w, 0]], w, 8, MAT.rust, [.8, .8, .8]); g.disc([-l, w, 0], w * .8, -1, P, dark); g.disc([l, w, 0], w * .8, 1, P, dark); g.rod([[l - .06, w, 0], [l - .02, w, 0]], w * 1.25, 8, MAT.rust, [.65, .65, .65]); }],
  plate: [.34, (g, r) => { g.slab([0, 0], [.2 + .08 * r(), .13 + .06 * r()], 0, .008, MAT.rust, [.75, .75, .75], .035); }],
  tool: [.18, (g, r) => { if (r() < .5) { g.slab([0, 0], [.1, .011], 0, .012, P, steel); for (const s of [-1, 1]) g.slab([s * .11, 0], [.02, .024], 0, .014, P, steel); } else { g.rod([[-.12, .016, 0], [-.02, .016, 0]], .016, 7, P, of(r, [[.55, .1, .05], [.6, .45, .08]])); g.rod([[-.02, .016, 0], [.12, .012, 0]], .005, 5, P, steel); } }],
  planks: [.42, (g, r) => { for (let k = 0; k < 3; k++) { const l = .12 + .22 * r(); g.turn(r() * 1.4 - .7, () => g.slab([(r() - .5) * .16, (k - 1) * .13], [l, .035 + .02 * r()], k * .002, .018, MAT.board, shade([.42, .3, .18], .6 + .5 * r()), k === 1 ? .03 : 0)); } }],
  leaves: [.32, (g, r) => { for (let k = 0; k < 12; k++) g.scrap([(r() - .5) * .56, .003 + .001 * k, (r() - .5) * .56], .025 + .025 * r(), C, of(r, [[.3, .2, .07], [.24, .24, .08], [.36, .16, .06]]), r, .012); }],
  soil: [.3, (g, r) => { for (let k = 0; k < 6; k++) g.lump([(r() - .5) * .4, (r() - .5) * .4], .018 + .035 * r(), P, [.1, .07, .045], r); }],
  blister: [.13, (g, r) => { for (let k = 0; k < 2; k++) { const x = (k - .5) * .11, z = .05 * r(); g.slab([x, z], [.045, .025], 0, .003, P, steel); for (let n = 0; n < 6; n++) if (r() < .6) g.slab([x - .03 + (n % 3) * .03, z - .011 + (n > 2) * .022], [.007, .007], .003, .004, P, [.7, .7, .66]); } }],
  bandage: [.2, (g, r) => g.soft(() => { g.can([-.1, 0], .06, .026, MAT.cloth, [.66, .64, .58], [.6, .58, .52], 9); g.sheet([.05, .004, .01], .13, .028, MAT.cloth, [.62, .6, .54], .1, .008); })],
  tile: [.55, (g, r) => { const c = [.42, .42, .4], a = .16 + .12 * r(); g.slab([-.24, 0], [.2, .27], 0, .016, P, c, .05); g.turn(a, () => g.slab([.2, .03], [.18, .25], 0, .016, P, shade(c, .92), .02)); for (let k = 0; k < 7; k++) g.lump([(r() - .5) * .8, (r() - .5) * .7], .012 + .02 * r(), P, shade(c, .85), r); }],
};
const ANY = ['sheets', 'crumpled', 'can', 'bolts', 'carton'], HOME = ['book', 'sheets', 'cloth', 'shoe', 'mug', 'bottle', 'can', 'crumpled'], FOOD = ['can', 'tin', 'tin', 'bottle', 'shardsOfChina', 'mug', 'crumpled'], WORK = ['bolts', 'bolts', 'wire', 'wire', 'pipe', 'tool', 'plate', 'can'], CARE = ['blister', 'blister', 'bandage', 'bandage', 'sheets', 'shards'], DESK = ['sheets', 'sheets', 'crumpled', 'mug', 'book', 'wire'], GROWING = ['leaves', 'leaves', 'soil', 'soil', 'tool', 'can'], STORE = ['carton', 'carton', 'bolts', 'plate', 'sheets', 'tin'], WASH = ['cloth', 'bottle', 'shards', 'crumpled'];
// By the room's type, else by its part of the ship. Corridors go by their part too, and find less.
const SETS = { command: DESK, living: HOME, medical: CARE, life: GROWING, engineering: WORK, cargo: STORE, transit: STORE, service: WORK, mess: FOOD, kitchen: FOOD, pantry: FOOD, library: ['book', 'book', 'sheets'], school: ['book', 'sheets', 'crumpled'], washroom: WASH, wc: WASH, changing: WASH, laundry: ['cloth'], bath: WASH, lab: ['shards', 'shards', 'sheets', 'blister'], tram: ['bolts', 'wire', 'plate', 'can'], shop: ['carton', 'carton', 'sheets', 'bottle'], atrium: ['leaves', 'sheets', 'can', 'bottle', 'crumpled'] };

// draws: poly, tube and as of the mesh; free(x, z, reach): may something lie there; dirt(x, z): 0 to 1; r: dice of its own; fallen: places right under
// missing ceiling tiles.
export function litter(q, { poly, tube, as, SURF, free, dirt, r, fallen, wood }) {
  const taken = [], y0 = .2525, set = SETS[q.type] || SETS[q.section] || ANY, put = (what, x, z) => { const [reach, draw] = LYING[what]; if (!free(x, z, reach) || taken.some(t => Math.hypot(t[0] - x, t[1] - z) < t[2] + reach)) return false; taken.push([x, z, reach]); draw(kit(x, z, r() * 6.2832), r); return true; };
  const kit = (X, Z, yaw) => {
    let c = Math.cos(yaw), s = Math.sin(yaw); const at = p => [X + p[0] * c - p[2] * s, y0 + p[1], Z + p[0] * s + p[2] * c], dir = n => [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c], face = (ps, n, m, k) => poly(ps.map(at), dir(n), m, k);
    const g = {
      turn: (a, f) => { const o = [c, s]; [c, s] = [c * Math.cos(a) - s * Math.sin(a), s * Math.cos(a) + c * Math.sin(a)]; f(); [c, s] = o; }, soft: f => as(SURF.soft, f), glass: f => as(SURF.glass, f), plastic: f => as(SURF.plastic, f),
      rod: (ps, ...o) => tube(ps.map(at), ...o),
      // up: how much higher its far end lies than its near one
      slab: ([x, z], [a, b], y, h, m, k, up = 0) => { const v = (e, f, t) => [x + e * a, y + (e > 0 ? up : 0) + t * h, z + f * b]; face([v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)], [0, 1, 0], m, k); for (const [e, f] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = e ? [e, -1] : [-1, f], q = e ? [e, 1] : [1, f]; face([v(...p, 0), v(...q, 0), v(...q, 1), v(...p, 1)], [e, 0, f], m, shade(k, .8)); } },
      sheet: ([x, y, z], a, b, m, k, turn = 0, curl = 0) => g.turn(0, () => { const u = Math.cos(turn), w = Math.sin(turn), v = (e, f, l) => [x + e * a * u - f * b * w, y + l, z + e * a * w + f * b * u]; face([v(-1, -1, curl), v(1, -1, 0), v(1, 1, 0), v(-1, 1, 0)], [0, 1, 0], m, k); }),
      flap: ([x, y, z], a, b, h, m, k) => { const p = [[x, y, z - b], [x + a, y + h, z - b * .9], [x + a, y + h, z + b * .9], [x, y, z + b]], l = Math.hypot(a, h), n = [-h * Math.sign(a) / l, Math.abs(a) / l, 0]; face(p, n, m, k); face(p, n.map(v => -v), m, shade(k, .6)); },
      disc: ([x, y, z], w, side, m, k, n = 7) => face(Array.from({ length: n }, (_, e) => [x, y + w * Math.sin(e / n * 6.2832), z + w * Math.cos(e / n * 6.2832)]), [side, 0, 0], m, k),
      can: ([x, z], l, w, m, k, end, n = 8) => { g.rod([[x - l / 2, w, z], [x + l / 2, w, z]], w, n, m, k); g.disc([x - l / 2, w, z], w, -1, P, end, n); g.disc([x + l / 2, w, z], w, 1, P, end, n); },
      scrap: ([x, y, z], w, m, k, r, up = 0) => { const a = r() * 6.28, v = [0, 1.7 + r(), 3.6 + r()].map((e, n) => [x + w * Math.cos(a + e), y + (n ? 0 : up), z + w * Math.sin(a + e)]); face(v, [0, 1, 0], m, k); },
      lump: ([x, z], w, m, k, r) => { const ring = [0, 1, 2, 3, 4].map(e => { const a = e / 5 * 6.2832 + .5 * r(), l = w * (.8 + .4 * r()); return [x + l * Math.cos(a), 0, z + l * Math.sin(a)]; }), top = [x, w * (1 + .4 * r()), z]; for (let e = 0; e < 5; e++) { const p = ring[e], q = ring[(e + 1) % 5], n = [(p[0] + q[0]) / 2 - x, w * .7, (p[2] + q[2]) / 2 - z], l = Math.hypot(...n); face([p, q, top], n.map(v => v / l), m, shade(k, .85 + .3 * r())); } },
      // cloth as it fell: a small landscape that ends flat on the floor
      fold: ([x, z], a, b, h, m, k, r) => { const N = 4, H = Array.from({ length: 25 }, (_, e) => { const i = e % 5, j = Math.floor(e / 5), rim = i % 4 === 0 || j % 4 === 0; return [x + (i / 2 - 1) * a * (rim ? .8 + .3 * r() : 1), rim ? .003 : h * (.35 + .65 * r()), z + (j / 2 - 1) * b * (rim ? .8 + .3 * r() : 1)]; }); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = H[i + j * 5], q = H[i + 1 + j * 5], u = H[i + 1 + j * 5 + 5], v = H[i + j * 5 + 5]; for (const t of [[p, q, u], [p, u, v]]) { const [A, B, C] = t, e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], f = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) * Math.sign(n[1] || 1) || 1; face(t, n.map(v => v / l), m, k); } } },
    }; return g; };
  for (const [x, z] of fallen) if (r() < .5) put('tile', x, z);
  if (wood > .45) for (let k = 0; k < 2; k++) if (r() < wood) put('planks', .8 + 4.4 * r(), .8 + 4.4 * r());
  // More where it is dirty, and that is along walls and around furniture. A handful per cell: this is a place people left, not a dump.
  const most = q.type === 'corridor' ? 4 : 9; let n = 0; for (let k = 0; k < 40 && n < most; k++) { const x = .45 + 5.1 * r(), z = .45 + 5.1 * r(); if (dirt(x, z) > .16 + .5 * r() && put(r() < .12 ? of(r, ANY) : of(r, set), x, z)) n++; }
  return taken.length;
}

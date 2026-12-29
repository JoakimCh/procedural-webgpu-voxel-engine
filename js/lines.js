// THE LINES UNDER THE CEILING: air, water, coolant and power, drawn from the ship's plan and from nothing else. Every stretch leads from
// its plant to a room that needs it, as thick as the number of rooms behind it asks for, so you can follow a pipe to where it comes from.
// Each system has its own lane, colour and height, on every deck the same. The heights differ, so lines cross without touching, and a
// stretch is drawn the same way from both of its cells. Pure maths, used by the room generator (world.js).
import { MAT } from './mesh.js';
import { DUCT as INNER, DUCT_FLOOR, MOUTH, GRILLE } from './crawl.js';

export const SYSTEMS = ['air', 'water', 'coolant', 'power'];
export const COLOURS = { air: [.52, .55, .53], water: [.12, .36, .5], coolant: [.55, .17, .34], power: [.6, .45, .09] };   // as on the map (LC in map.html), a little worn
const Y = { water: 3.512, coolant: 3.432, power: 3.362, air: 3.215 }, DUCT = .14, OUT = 4.4;                            // OUT: the duct's outer side. All of it hangs below the ribs (3.57) and above the plates over the doors (3.19)
export const width = n => n >= 90 ? .85 : n >= 14 ? .55 : n >= 4 ? .36 : .24, radius = n => Math.min(.046, .02 + .0032 * Math.sqrt(n));
const LANES = { water: 1.7, back: 1.84, coolant: 1.99, power: 2.24 };

// lines: what deck.js linesAt() says. to: for each side of the cell, how far a line can go (the wall's face, or the cell's edge).
// duct: the bits of a duct one can crawl in. drawDuct() draws that; the flat ones end at its sides, and pipes and cables that cross it dip under it.
// open: a tall room, with no ceiling in the middle: a line that ends here stops under the walkway. shaft: a lift or stairs, where lines go up and down beside the door. k: { box, tube, into, rnd }. Returns the stretches drawn, as 'air0'.
export function drawLines(lines, to, { box, tube, into, rnd, shaft = false, open = false, leak = false, duct = 0 }) {
  const drawn = [], P = MAT.paint, dark = [.12, .12, .12], steel = [.4, .41, .42];
  const big = k => duct >> k & 1 || duct >> MOUTH + k & 1, UNDER = 3.12, dips = k => (k & 1) === 1 && (duct >> (k < 2 ? 2 : 0) & 1) === 1, course = (k, lo, hi, y, u = UNDER) => dips(k) ? [[lo, y], [A0 - .16, y], [A0 - .1, u], [A1 + .1, u], [Math.min(hi - .01, A1 + .16), y], [hi, y]] : [[lo, y], [hi, y]], over = u => u > A0 - .2 && u < A1 + .2;
  for (const sys of SYSTEMS) {
    const q = lines[sys]; if (!q) continue; const c = COLOURS[sys], most = Math.max(...q.side), ways = q.side.filter(Boolean).length; if (!ways) continue;
    const first = q.side.findIndex(Boolean);
    q.side.forEach((n, k) => { if (n && !(shaft && k !== first)) drawn.push(sys + k); });
    const stub = open && ways === 1 ? first & 1 ? to[first] - 1 : to[first] + 1 : null, node = a => stub === null ? [a, a] : first < 2 ? [stub, a] : [a, stub];   // where the lane ends or turns
    // along a stretch: from the wall or the cell's edge to where the lane turns. f(u, y, a): u along, a across
    const each = (at, f) => q.side.forEach((n, k) => { if (!n || shaft && k !== first) return; const end = to[k]; if (stub !== null) at = stub; const lo = k & 1 ? at : end, hi = k & 1 ? end : at, stop = shaft ? k & 1 ? end - .45 : end + .45 : at; f(n, k, shaft ? Math.min(end, stop) : lo, shaft ? Math.max(end, stop) : hi, k < 2 ? (u, y, a) => [u, y, a] : (u, y, a) => [a, y, u], end); });
    const slab = (g, u0, u1, y0, y1, a0, a1, ...rest) => box(g(u0, y0, a0), g(u1, y1, a1), ...rest), collar = (g, end, k, y0, y1, a0, a1) => { if (end > 0 && end < 6) slab(g, k & 1 ? end - .035 : end, k & 1 ? end : end + .035, y0, y1, a0, a1, P, steel, .006); };
    if (sys === 'air') {
      const mid = OUT - width(most) / 2, seam = c.map(v => v * .72);
      each(mid, (n, k, lo, hi, g, end) => { if (big(k)) return; const w = width(n), a = OUT - w, U = duct & 15 ? k & 1 ? [A1, hi] : [lo, A0] : k & 1 ? [shaft ? lo : stub ?? mid, hi] : [lo, shaft ? hi : stub ?? mid]; slab(g, ...U, Y.air, Y.air + DUCT, a, OUT, P, c, .012); collar(g, end, k, Y.air - .03, Y.air + DUCT + .03, a - .03, OUT + .03);
        into(3, () => { for (let u = Math.ceil((U[0] + .1) / 1.2) * 1.2; u < U[1] - .06; u += 1.2) { slab(g, u, u + .035, Y.air - .01, Y.air + DUCT + .006, a - .014, OUT + .014, P, seam, .004); for (const e of [a + .02, OUT - .03]) slab(g, u + .01, u + .02, Y.air + DUCT, 3.6, e, e + .01, P, dark, 0, { skip: 'y-y+' }); } });
        if (shaft && (q.up || q.down)) { const u = k & 1 ? end - .5 : end + .2; slab(g, u, u + .3, q.down ? .25 : Y.air, q.up ? 3.75 : Y.air + DUCT, OUT - .34, OUT, P, c, .012); } });
      if (shaft || duct & 15 || q.side.every((n, k) => !n || big(k))) continue; const w = width(most), a = OUT - w; const h = w / 2 + .01, [nx, nz] = node(mid); box([nx - h, Y.air - .008, nz - h], [nx + h, Y.air + DUCT + .005, nz + h], P, c.map(v => v * .92), .01);   // where it turns or branches
      if (ways === 1) { const s = Math.min(w, .42) / 2, y = Y.air - .012; box([nx - s, y - .05, nz - s], [nx + s, y, nz + s], P, c.map(v => v * .8), .01); into(3, () => { for (let e = 0; e < 5; e++) box([nx - s + .03, y - .053, nz - s + .035 + e * s * .37], [nx + s - .03, y - .049, nz - s + .035 + e * s * .37 + s * .18], P, [.03, .03, .03], 0, { skip: 'y+' }); }); }   // where the air comes out
    } else if (sys === 'power') {
      const m = LANES.power, h = .13, y = Y.power; each(m, (n, k, lo, hi, g, end) => { const line = course(k, lo, hi, y), floor = u => dips(k) && u > A0 - .13 && u < A1 + .13 ? UNDER : y; for (const a of [m - h, m + h - .02]) for (let e = 1; e < line.length; e++) if (line[e][1] === line[e - 1][1]) slab(g, line[e - 1][0], line[e][0], line[e][1], line[e][1] + .035, a, a + .02, P, c, 0); else tube([g(line[e - 1][0], line[e - 1][1] + .017, a + .01), g(line[e][0], line[e][1] + .017, a + .01)], .016, 5, P, c); collar(g, end, k, y - .03, y + .075, m - h - .03, m + h + .03);
        into(3, () => { for (let u = Math.ceil((lo + .02) / .3) * .3; u < hi - .03; u += .3) slab(g, u, u + .03, floor(u), floor(u) + .012, m - h, m + h, P, dark, 0); for (let u = Math.ceil((lo + .1) / 1.5) * 1.5; u < hi; u += 1.5) if (!dips(k) || !over(u)) for (const a of [m - h, m + h - .01]) slab(g, u, u + .012, y + .04, 3.6, a, a + .01, P, dark, 0, { skip: 'y-y+' }); });
        const many = Math.min(6, 2 + Math.floor(Math.log2(n))); for (let e = 0; e < many; e++) { const a = m - h + .045 + e * (2 * h - .09) / 5; tube(dips(k) ? line.map(([u, v]) => g(u, v + .022, a)) : [g(lo, y + .022, a), g((lo + hi) / 2, y + .025, a + .01 * rnd() - .005), g(hi, y + .022, a)], .01, 5, P, [[.07, .07, .07], [.4, .1, .05], [.09, .13, .26], [.07, .07, .07], [.38, .32, .08], [.07, .07, .07]][e]); }
        if (shaft && (q.up || q.down)) { const u = k & 1 ? end - .45 : end + .4; slab(g, u, u + .05, q.down ? .25 : y, q.up ? 3.75 : y + .05, m - h, m + h, P, dark, .004); } });
      const [nx, nz] = node(m); if (!shaft) box([nx - h - .02, y - .006, nz - h - .02], [nx + h + .02, y + .04, nz + h + .02], P, c.map(v => v * .8), .008); if (ways === 1 && !shaft) { box([nx - .12, y - .15, nz - .12], [nx + .12, y - .006, nz + .12], P, steel, .012); tube([[nx, y + .05, nz], [nx, 3.75, nz]], .02, 6, P, dark); }   // a junction box, and up into the ceiling
    } else {
      const y = Y[sys], pipe = (at, k0, colour) => { const r = Math.max(.018, Math.min(sys === 'water' ? 1 : .03, radius(most) * k0));
        each(at, (n, k, lo, hi, g, end) => { const s = Math.max(.018, Math.min(sys === 'water' ? 1 : .03, radius(n) * k0)), torn = leak && !dips(k) && sys === 'water' && k0 === 1 && n === most, u = (lo + hi) / 2; if (hi - lo < .02) return;
          if (torn && hi - lo > .9) { tube([g(lo, y, at), g(u - .16, y, at)], s, 8, P, colour); tube([g(u + .16, y - .02, at + .01), g(hi, y, at)], s, 8, P, colour); for (const e of [-.18, .15]) tube([g(u + e, y - (e > 0 ? .02 : 0), at), g(u + e + .03, y - (e > 0 ? .02 : 0), at)], s + .012, 8, MAT.rust, [.75, .7, .66]); } else tube(course(k, lo, hi, y, UNDER + .02).map(([u, v]) => g(u, v, at)), s, 8, P, colour);
          collar(g, end, k, y - s - .03, y + s + .03, at - s - .03, at + s + .03);
          into(3, () => { for (let v = Math.ceil((lo + .08) / 1.5) * 1.5; v < hi - .04; v += 1.5) if (!dips(k) || !over(v)) slab(g, v, v + .03, y - s - .008, 3.6, at - s - .008, at + s + .008, P, dark, 0, { skip: 'y+' }); });
          if (shaft && (q.up || q.down)) { const v = shaft && (k & 1) ? end - .45 : end + .45; tube([g(v, q.down ? .25 : y, at), g(v, q.up ? 3.75 : y, at)], s, 8, P, colour); } });
        if (shaft) return; const [nx, nz] = node(at); tube([[nx - r - .02, y, nz], [nx + r + .02, y, nz]], r + .014, 8, P, colour.map(v => v * .7)); tube([[nx, y, nz - r - .02], [nx, y, nz + r + .02]], r + .014, 8, P, colour.map(v => v * .7));
        if (ways === 1) { tube([[nx, y, nz], [nx, 3.75, nz]], r, 8, P, colour); if (k0 === 1) { tube([[nx, y - .02, nz], [nx, y - .11, nz]], .012, 6, P, steel); tube([[nx, y - .1, nz], [nx, y - .12, nz]], .055, 9, P, [.5, .06, .04]); } } };   // a valve, and up to where it is used
      pipe(LANES[sys], 1, c); if (sys === 'water' && most >= 6) pipe(LANES.back, .75, c.map(v => v * .55 + .1));
    }
  }
  return drawn;
}

// A duct with room for a person, from outside: thin sheet round the space of ductBoxes(), without the parts that open into each other. What
// you see from inside are the faces of the voxels (world.js). to: as above.
export const A0 = INNER[0] - .03, A1 = INNER[1] + .03;
export function drawDuct(bits, to, { box, into }) {
  const P = MAT.paint, c = COLOURS.air.map(v => v * .95), seam = c.map(v => v * .68), y0 = DUCT_FLOOR - .05, y1 = 3.75, on = k => bits >> k & 1; if (!(bits & 15)) return;
  const hole = bits >> GRILLE & 1, skip = [0, 1, 2, 3].filter(on).map(k => ['x-', 'x+', 'z-', 'z+'][k]).join(''); box([A0, y0, A0], [A1, y1, A1], P, c, 0, { skip: 'y+' + skip + (hole ? 'y-' : '') });
  if (hole) for (const [a, b] of [[[A0, A0], [A1, INNER[0]]], [[A0, INNER[1]], [A1, A1]], [[A0, INNER[0]], [INNER[0], INNER[1]]], [[INNER[1], INNER[0]], [A1, INNER[1]]]]) box([a[0], y0, a[1]], [b[0], y0 + .05, b[1]], P, seam, 0);
  for (let k = 0; k < 4; k++) { if (!on(k)) continue; const end = to[k], lo = k & 1 ? A1 : end, hi = k & 1 ? end : A0, f = (u, y, a) => k < 2 ? [u, y, a] : [a, y, u], bar = (u, w, t, col) => { box(f(u, y0 - t, A0 - t), f(u + w, y0, A1 + t), P, col, .004); for (const [a, b] of [[A0 - t, A0], [A1, A1 + t]]) box(f(u, y0, a), f(u + w, y1, b), P, col, 0, { skip: 'y+y-' }); };
    if (hi - lo > .02) box(f(lo, y0, A0), f(hi, y1, A1), P, c, 0, { skip: (k < 2 ? 'x-x+' : 'z-z+') + 'y+' }); if (end > 0 && end < 6) bar(k & 1 ? end - .05 : end, .05, .035, seam);
    into(3, () => { for (let u = Math.ceil((lo + .1) / 1.5) * 1.5; u < hi - .1; u += 1.5) bar(u, .04, .012, seam); }); }
}

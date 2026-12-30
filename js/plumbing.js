// What washrooms are made of. Stalls and shower cabins are objects (KINDS in props.js): hollow, with a door, so you can walk in and shut it behind
// you. The toilet in a stall and the one that stands free in a cabin are the same drawing.
import { MAT } from './mesh.js';
import { SURF } from './surfaces.js';

export const CUBICLE = { hx: .46, hz: .74, h: 2.05 };                       // a row of them stands side by side
const { hx, hz, h } = CUBICLE, T = .03, GAP = .13, IN = .32, china = [.7, .71, .69], steel = [.5, .52, .53], dark = [.07, .07, .075];
// The boxes that stop you and the light: two sides that end above the floor, the strips beside the door, the door. Whatever else stands inside is added.
export const cubicle = (...more) => [...[-1, 1].flatMap(s => [{ a: [s < 0 ? -hx : hx - T, GAP, -hz], b: [s < 0 ? -hx + T : hx, h, hz] }, { a: [s < 0 ? -hx : IN, GAP, hz - .04], b: [s < 0 ? -IN : hx, h, hz], still: true }]), { a: [-IN, GAP, hz - .04], b: [IN, h - .1, hz], door: true }, ...more];

// back: the wall behind it, y: the floor. Drawn with whatever box() and tube() are given, so in a piece's frame as well as in an object's space.
export function toilet({ box, tube }, y = 0, back = 0) {
  const P = MAT.paint, z = back + .43, ring = (r, d, k) => Array.from({ length: 15 }, (_, e) => [Math.sin(e / 7 * Math.PI) * r, y + k, z + Math.cos(e / 7 * Math.PI) * r * d]);
  box([-.1, y, back + .1], [.1, y + .3, back + .52], MAT.china, china, .03); tube([[0, y + .24, z], [0, y + .4, z]], .185, 16, MAT.china, china); box([-.17, y + .24, back + .14], [.17, y + .4, back + .4], MAT.china, china, .02);
  box([-.13, y + .395, z - .13], [.13, y + .402, z + .13], P, dark, 0, { skip: 'y-' }); tube(ring(.165, 1.12, .415), .03, 7, P, [.2, .19, .17]);                                  // the bowl, and a dark seat
  box([-.18, y + .43, back + .19], [.18, y + .84, back + .215], P, [.2, .19, .17], .008); box([-.21, y + .4, back], [.21, y + .8, back + .17], MAT.china, china, .02);                   // lid, cistern
  tube([[0, y + .8, back + .085], [0, y + .815, back + .085]], .03, 8, P, steel); tube([[.17, y + .5, back + .03], [.26, y + .5, back + .03], [.26, y + .12, back + .03], [.26, y + .12, back]], .011, 5, P, steel);
}
export function urinals({ box, tube }, y, n = 2) {
  const P = MAT.paint; for (let k = 0; k < n; k++) { const x = (k - (n - 1) / 2) * .66;
    box([x - .19, y + .42, 0], [x + .19, y + 1.12, .1], MAT.china, china, .03); box([x - .19, y + .38, .02], [x + .19, y + .62, .33], MAT.china, china, .05); box([x - .13, y + .615, .11], [x + .13, y + .622, .28], P, dark, 0, { skip: 'y-' }); box([x - .11, y + .66, .1], [x + .11, y + 1.04, .104], P, [.55, .56, .55], 0);
    tube([[x, y + 1.12, .05], [x, y + 1.5, .05], [x, y + 1.5, 0]], .014, 6, P, steel); tube([[x, y + 1.26, .05], [x, y + 1.26, .1]], .03, 8, P, steel); tube([[x, y + .4, .12], [x, y + .22, .12], [x, y + .18, .06], [x, y + .18, 0]], .022, 6, P, steel); }
  for (let k = 1; k < n; k++) { const x = (k - n / 2) * .66; box([x - .012, y + .5, 0], [x + .012, y + 1.35, .42], P, [.42, .46, .46], .005); }
}

export function plumbingMeshes({ make, box, tube, as }) {
  const P = MAT.paint, base = [.5, .5, .5], q = { box, tube };
  const walls = () => { for (const s of [-1, 1]) { box([s < 0 ? -hx : hx - T, GAP, -hz], [s < 0 ? -hx + T : hx, h, hz], P, base, .006); box([s < 0 ? -hx : IN, GAP, hz - .04], [s < 0 ? -IN : hx, h, hz], P, base, .006); tube([[s * (hx - .05), 0, hz - .02], [s * (hx - .05), GAP + .01, hz - .02]], .018, 7, P, steel); }
    box([-hx, h, hz - .05], [hx, h + .05, hz + .01], P, steel, .008); };
  const lock = () => { box([.5, .92, .03], [.56, 1.02, .045], P, steel, .004); tube([[.53, .97, .045], [.53, .97, .07]], .018, 8, P, steel); box([.5, .92, -.015], [.56, 1.02, 0], P, steel, .004); for (const y of [.35, 1.55]) box([-.01, y, .0], [.05, y + .09, .036], P, steel, .003); };
  make('stall', () => { walls(); toilet(q, 0, -hz); box([hx - .13, .62, -.12], [hx - T, .74, .02], P, steel, .015); tube([[hx - .11, .66, -.05], [hx - .04, .66, -.05]], .052, 10, P, [.75, .74, .7]); });   // and a roll of paper
  make('stallDoor', () => { box([0, GAP + .01, 0], [IN * 2 - .01, h - .1, .03], P, base, .006); lock(); });
  // a tray with an edge, a drain, a mixer with its pipe and head, a shelf with a bar of soap
  make('shower', () => { walls(); box([-hx + T, 0, -hz], [hx - T, .05, hz], MAT.china, china, .012); box([-hx + T, 0, hz - .09], [hx - T, GAP - .02, hz - .02], MAT.china, china, .02); box([-.07, .05, -.12], [.07, .055, .02], P, dark, 0, { skip: 'y-' }); box([-hx + T, GAP, -hz], [hx - T, h, -hz + .02], MAT.tile, china, 0);
    tube([[0, 1.0, -hz + .06], [0, 1.95, -hz + .06], [0, 2.02, -hz + .12], [0, 2.0, -hz + .34]], .013, 7, P, steel); tube([[0, 2.0, -hz + .34], [0, 1.965, -hz + .34]], .09, 14, P, steel); box([-.085, 1.955, -hz + .255], [.085, 1.966, -hz + .425], P, dark, 0); box([-.13, .98, -hz + .02], [.13, 1.05, -hz + .1], P, steel, .015); for (const s of [-1, 1]) tube([[s * .13, 1.015, -hz + .06], [s * .18, 1.015, -hz + .06]], .03, 8, P, s < 0 ? [.5, .08, .06] : [.08, .2, .5]);
    box([.2, 1.2, -hz + .02], [hx - T, 1.22, -hz + .14], P, steel, .004); box([.26, 1.22, -hz + .04], [.35, 1.25, -hz + .1], P, [.55, .62, .4], .012); });
  make('showerDoor', () => { for (const [a, b] of [[[0, GAP, 0], [.04, h - .1, .03]], [[IN * 2 - .05, GAP, 0], [IN * 2 - .01, h - .1, .03]], [[.04, GAP, 0], [IN * 2 - .05, GAP + .05, .03]], [[.04, h - .15, 0], [IN * 2 - .05, h - .1, .03]]]) box(a, b, P, steel, .004); as(SURF.plastic, () => box([.04, GAP + .05, .01], [IN * 2 - .05, h - .15, .02], P, [.5, .57, .57], 0)); lock(); });
}

// Objects that can move or open: their sizes, meshes and voxels. Pure maths, shared by the worker and the engine.
// Local space: origin at the middle of the base, y up, the front faces +z.
import { MAT } from './mesh.js';
import { SURF } from './surfaces.js';
import { CUBICLE, cubicle, plumbingMeshes } from './plumbing.js';

// hx, hz: half size; h: height; push: how easily it slides (0 = fixed); parts: what is drawn, and how each part opens.
// tank: the space behind the pane, filled with water, see water.js. glow: light it gives off.
// pane: a sheet of glass, w x h around (0, y, z), see glass.js. tone: pitch of the sound when hit, lower for big hollow things.
// solids: a hollow thing's own boxes, instead of one: { a, b: corners in local space; door: gone while it is open; lit: a lamp }. Parts and boxes
// with `lit` count only while the object is lit. While it is `moving` such a thing is left out of the voxels, for they are slow to rebuild.
// A part turns about a hinge ({ at, turn }) or slides out ({ slide }) or up ({ rise }). `spin` names the object's own angle for a part. `delay` staggers parts. `inside`: drawn only once open, untinted. col: its colour in the voxels.
export const KINDS = {
  crateW: { hx: .35, hz: .35, h: .7, push: .6, col: [.5, .36, .22], parts: [{ mesh: 'crateW' }] },
  crateM: { hx: .35, hz: .35, h: .66, push: .5, col: [.36, .4, .38], parts: [{ mesh: 'crateM' }] },
  crateS: { hx: .23, hz: .23, h: .4, push: .85, col: [.42, .38, .3], parts: [{ mesh: 'crateS' }] },
  drum: { hx: .3, hz: .3, h: .88, push: .7, tone: .62, col: [.5, .5, .5], parts: [{ mesh: 'drum' }] },
  case: { hx: .31, hz: .1, h: .46, push: .95, tone: 1.2, col: [.3, .24, .2], cells: false, shade: [.38, .17, .7], parts: [{ mesh: 'case' }] },
  card: { hx: .05, hz: .034, h: .012, push: 0, tone: 1.6, col: [.3, .3, .3], cells: false, parts: [{ mesh: 'card' }] },
  stool: { hx: .19, hz: .19, h: .5, push: .95, col: [.3, .3, .3], cells: false, shade: [.27, .27, .6], parts: [{ mesh: 'stool' }] },
  locker: { hx: .32, hz: .28, h: 2.1, tone: .8, push: 0, col: [.4, .4, .4], open: 'locker', parts: [{ mesh: 'locker' }, { mesh: 'lockerDoor', at: [-.315, 0, .255], turn: -1.55 }, { mesh: 'lockerIn', inside: true }] },
  cabinet: { hx: .52, hz: .26, h: .98, push: 0, col: [.4, .4, .4], open: 'cabinet', parts: [{ mesh: 'cabinet' }, { mesh: 'cabinetL', at: [-.505, 0, .235], turn: -1.52 }, { mesh: 'cabinetR', at: [.505, 0, .235], turn: 1.52, delay: .2 }, { mesh: 'cabinetIn', inside: true }] },
  drawers: { hx: .31, hz: .27, h: 1.02, push: 0, col: [.4, .4, .4], open: 'drawers', parts: [{ mesh: 'chest' }, { mesh: 'drawer', at: [0, .06, 0], slide: .36 }, { mesh: 'drawer', at: [0, .37, 0], slide: .3, delay: .15 }, { mesh: 'drawer', at: [0, .68, 0], slide: .22, delay: .3 }] },
  // cells: false = not in the 25 cm grid of the light, for what is thin or always on the move: there its shadow would jump from block to block and
  // the light would lag behind. Such a thing has a soft shadow drawn under it instead: shade = [half its width, half its depth, strength].
  robot: { hx: .24, hz: .24, h: .73, push: .4, bot: true, cells: false, shade: [.42, .46, .85], col: [.5, .3, .12], parts: [{ mesh: 'botBody' }, { mesh: 'botBrush', at: [0, .02, .27], spin: 'brush' }, { mesh: 'botHead', at: [0, .47, -.02], spin: 'head' }] },
  gardener: { hx: .24, hz: .24, h: .95, push: .4, bot: true, cells: false, shade: [.42, .42, .85], col: [.2, .4, .2], parts: [{ mesh: 'gardenBody' }, { mesh: 'gardenArm', at: [0, .5, .04], spin: 'arm' }] },
  // robots that stand still in a bot bay, in a dock or taken apart on the stand
  parkedRobot: { hx: .24, hz: .24, h: .76, push: .3, col: [.5, .3, .12], parts: [{ mesh: 'botBody' }, { mesh: 'botBrush', at: [0, .02, .27] }, { mesh: 'botHead', at: [0, .47, -.02] }] },
  parkedGardener: { hx: .24, hz: .24, h: .95, push: .3, col: [.2, .4, .2], parts: [{ mesh: 'gardenBody' }, { mesh: 'gardenArm', at: [0, .5, .04] }] },
  openRobot: { hx: .24, hz: .24, h: .45, push: 0, col: [.5, .3, .12], parts: [{ mesh: 'botBody' }] },
  mirror: { hx: .4, hz: .03, h: 1.2, push: 0, cells: false, col: [.3, .3, .3], pane: { w: .7, h: 1.1, y: .6, z: .012, mirror: true }, parts: [{ mesh: 'mirror' }] }, // origin at the middle of its lower edge, back to the wall
  tank: { hx: .62, hz: .27, h: 1.42, push: 0, col: [.3, .3, .3], glow: [.05, .3, .34], pane: { w: 1.16, h: .56, y: 1.06, z: .245, tough: 4 }, tank: { w: 1.16, h: .56, d: .44, y: .78, z: .235 }, parts: [{ mesh: 'tank' }] },
  tram: { hx: 1.2, hz: 2.3, h: 2.6, push: 0, tone: .55, col: [.34, .2, .1], solids: [ // see tram.js
    { a: [-1.2, 0, -2.3], b: [1.2, .05, 2.3], still: true }, { a: [-1.2, 2.5, -2.3], b: [1.2, 2.6, 2.3] }, { a: [-.12, 2.3, -1.6], b: [.12, 2.4, 1.6], lit: [1, .84, .6] },
    ...[-1, 1].flatMap(s => [{ a: [s < 0 ? -1.2 : 1.1, 0, s > 0 ? .7 : -2.3], b: [s < 0 ? -1.1 : 1.2, .95, s > 0 ? 2.3 : -.7] }, { a: [s < 0 ? 1.1 : -1.2, 0, s > 0 ? .7 : -2.3], b: [s < 0 ? 1.2 : -1.1, .95, s > 0 ? 2.3 : -.7] },
      { a: [s < 0 ? -1.2 : 1.12, 0, -.7], b: [s < 0 ? -1.12 : 1.2, 2.2, .7], door: true }, { a: [-1.2, 0, s < 0 ? -2.3 : 2.2], b: [1.2, 1.05, s < 0 ? -2.2 : 2.3] }, { a: [-.34, 0, s < 0 ? -2.2 : 1.96], b: [.34, 1, s < 0 ? -1.96 : 2.2] },
      { a: [s < 0 ? -1.1 : .68, 0, -2.0], b: [s < 0 ? -.68 : 1.1, .48, -.78] }, { a: [s < 0 ? -1.1 : .68, 0, .78], b: [s < 0 ? -.68 : 1.1, .48, 2.0] }])],
    parts: [{ mesh: 'tram' }, ...[-1, 1].flatMap(s => [-1, 1].map(e => ({ mesh: s < 0 ? 'tramDoorL' : 'tramDoorR', at: [s * 1.215, 0, e * .35], slide: e * .66 }))), { mesh: 'tramLamps', lit: true }, { mesh: 'tramDark', lit: false }] },
  lift: { hx: .95, hz: 1.35, h: 2.5, push: 0, tone: .5, col: [.3, .3, .28], solids: [ // see lift.js. Its front is at -x; it hangs turned by a quarter, so that is the side of the landing
    { a: [-.95, -.15, -1.35], b: [.95, 0, 1.35] }, { a: [-.95, 2.4, -1.35], b: [.95, 2.5, 1.35] }, { a: [-.12, 2.3, -.7], b: [.12, 2.4, .7], lit: [1, .9, .72] }, { a: [.87, 0, -1.35], b: [.95, 1, 1.35] }, { a: [.87, 1, -1.35], b: [.95, 2.4, 1.35], still: true },
    ...[-1, 1].flatMap(s => [{ a: [-.95, 0, s < 0 ? -1.35 : 1.27], b: [.95, 1, s < 0 ? -1.27 : 1.35] }, { a: [-.95, 1, s < 0 ? -1.35 : 1.27], b: [.95, 2.4, s < 0 ? -1.27 : 1.35], still: true }, { a: [-.95, 0, s < 0 ? -1.35 : .75], b: [-.87, 2.4, s < 0 ? -.75 : 1.35], still: true }]), { a: [-.95, 0, -.75], b: [-.9, 2.2, .75], door: true, still: true }],
    parts: [{ mesh: 'lift' }, ...[-1, 1].map(s => ({ mesh: 'liftGate', at: [-.9, 0, s * .37], slide: s * .6 })), { mesh: 'liftLamp', lit: true }, { mesh: 'liftDark', lit: false }] },
  liftdoor: { hx: .05, hz: .75, h: 2.25, push: 0, tone: .7, col: [.36, .37, .36], solids: [{ a: [-.05, 0, -.75], b: [.05, 2.25, .75], door: true }], parts: [-1, 1].map(s => ({ mesh: 'liftLeaf', at: [0, 0, s * .375], slide: s * .72 })) },   // at every landing
  hatch: { hx: .5, hz: .05, h: 1, push: 0, tone: .8, col: [.4, .3, .15], open: 'hatch', solids: [{ a: [-.5, 0, -.2], b: [.5, 1, .03], door: true }], parts: [{ mesh: 'hatch', at: [-.48, 0, -.115], rise: .96 }] }, // into the crawlways, see crawlway.js. It slides up inside the wall and leaves its lower edge in sight
  // in the air ducts (crawl.js): a grille in the floor that can be kicked out, a fire damper, and the fan in the air plant's wall; its blades are drawn by crawlway.js
  // `enter`: you can stand in it, so its door opens from both sides
  stall: { ...CUBICLE, push: 0, tone: .7, col: [.4, .42, .4], open: 'stall', enter: true, solids: cubicle({ a: [-.2, 0, -.74], b: [.2, .42, -.1] }), parts: [{ mesh: 'stall' }, { mesh: 'stallDoor', at: [-.315, 0, .705], turn: -1.5 }] },
  shower: { ...CUBICLE, push: 0, tone: 1.1, col: [.6, .62, .6], open: 'shower', enter: true, solids: cubicle(), parts: [{ mesh: 'shower' }, { mesh: 'showerDoor', at: [-.315, 0, .705], turn: -1.5 }] },
  grille: { hx: .36, hz: .36, h: .05, cells: false, push: .5, tone: 1.3, col: [.3, .3, .3], parts: [{ mesh: 'grille' }] },
  damper: { hx: .375, hz: .04, h: .5, push: 0, tone: .9, col: [.45, .2, .12], solids: [{ a: [-.375, 0, -.04], b: [.375, .5, .04], door: true }], parts: [{ mesh: 'damper', at: [-.36, 0, 0], turn: -1.5 }] },
  fan: { hx: .42, hz: .08, h: .56, push: 0, tone: .7, col: [.3, .3, .3], solids: [{ a: [-.375, .04, -.06], b: [.375, .54, .04], door: true }], parts: [{ mesh: 'fanFrame' }, { mesh: 'fanRing', at: [-.36, 0, .03], turn: -1.7 }] },
  block: { push: 0, cells: false, parts: [] }, // stands in for static furniture the player must not walk through
};
for (const K of Object.values(KINDS)) K.turned = { hx: K.hz, hz: K.hx, h: K.h };
// Called thousands of times a second, so it hands out shared objects instead of making new ones: never write to the result.
export const sizeOf = o => { const K = KINDS[o.k]; return o.k === 'block' ? o : K.hx !== K.hz && Math.abs(Math.sin(o.yaw)) > .9 ? K.turned : K; };

// The voxels an object fills in room (i, j), as [x0, x1, y0, y1, z0, z1) in room voxels, or null.
export function cellsOf(o, i, j) {
  const K = KINDS[o.k]; if (K.cells === false || (K.open && o.t > .25)) return null; // open furniture lets the light in
  const s = sizeOf(o), f = (v, n) => Math.min(n, Math.max(0, Math.ceil(v * 4 - .5))), x = o.x - i * 6, z = o.z - j * 6;
  const c = [f(x - s.hx, 24), f(x + s.hx, 24), f(o.y, 16), f(o.y + s.h, 16), f(z - s.hz, 24), f(z + s.hz, 24)]; return c[0] < c[1] && c[2] < c[3] && c[4] < c[5] ? c : null;
}
// The boxes of a hollow object that count right now, in world space: f(x0, y0, z0, x1, y1, z1, box). Objects stand at right angles.
export function eachSolid(o, f) {
  const c = Math.round(Math.cos(o.yaw)), s = Math.round(Math.sin(o.yaw)); for (const q of KINDS[o.k].solids) { if (q.door && o.t > .75 || q.lit && !o.lit) continue; const { a, b } = q, u = c * a[0] + s * a[2], v = c * b[0] + s * b[2], w = c * a[2] - s * a[0], e = c * b[2] - s * b[0]; f(o.x + Math.min(u, v), o.y + a[1], o.z + Math.min(w, e), o.x + Math.max(u, v), o.y + b[1], o.z + Math.max(w, e), q); }
}
function stampHollow(vox, o, i, j) { // thin sheets still fill one voxel
  if (o.moving) return; const K = KINDS[o.k]; eachSolid(o, (x0, y0, z0, x1, y1, z1, q) => { if (q.still) return; const r = (a, b, n) => { const l = Math.round(a * 4); return [Math.max(0, l), Math.min(n, Math.max(l + 1, Math.round(b * 4)))]; }, X = r(x0 - i * 6, x1 - i * 6, 24), Y = r(y0, y1, 16), Z = r(z0 - j * 6, z1 - j * 6, 24), c = q.lit || K.col;
    for (let z = Z[0]; z < Z[1]; z++) for (let y = Y[0]; y < Y[1]; y++) for (let x = X[0]; x < X[1]; x++) { const p = (x + 24 * (y + 16 * z)) * 4; for (let e = 0; e < 3; e++) vox[p + e] = c[e] * 255; vox[p + 3] = q.lit ? 255 : 128; } });
}
export function stampProp(vox, o, i, j) {
  if (KINDS[o.k].solids) return stampHollow(vox, o, i, j);
  const c = cellsOf(o, i, j); if (!c) return; const col = KINDS[o.k].col.map((v, e) => Math.min(255, v * o.tint[e] * 255));
  for (let z = c[4]; z < c[5]; z++) for (let y = c[2]; y < c[3]; y++) for (let x = c[0]; x < c[1]; x++) { const p = (x + 24 * (y + 16 * z)) * 4; vox[p] = col[0]; vox[p + 1] = col[1]; vox[p + 2] = col[2]; vox[p + 3] = 128; if (KINDS[o.k].glow && y >= c[3] - 3) { KINDS[o.k].glow.forEach((v, e) => vox[p + e] = v * 255); vox[p + 3] = 255; } }
}

export function propMeshes({ box, tube, poly, count, as }) {
  const out = {}, make = (name, f) => { const a = count(); f(); out[name] = [a, count() - a]; }, P = MAT.paint, dark = [.12, .12, .12], grey = [.42, .42, .42], base = [.5, .5, .5];
  const ring = (r, y, t, m, c, seg = 16) => { const q = []; for (let k = 0; k <= seg; k++) q.push([Math.cos(k / seg * 2 * Math.PI) * r, y, Math.sin(k / seg * 2 * Math.PI) * r]); tube(q, t, 5, m, c); };
  const disc = (r, y, m, c, n = 1, seg = 16) => { const q = []; for (let k = 0; k < seg; k++) q.push([Math.cos(k / seg * 2 * Math.PI) * r, y, Math.sin(k / seg * 2 * Math.PI) * r]); poly(q, [0, n, 0], m, c); };
  const wheel = (x, y, z, r, w, c, hub) => { // standing, axle along x: w half as wide as it is, closed on both sides
    tube([[x - w, y, z], [x + w, y, z]], r, 14, P, c); for (const s of [-1, 1]) for (const [f, e, q] of [[1, 0, c], [.45, .004, hub]]) poly(Array.from({ length: 14 }, (_, k) => [x + s * (w + e), y + Math.cos(k / 7 * Math.PI) * r * f, z + Math.sin(k / 7 * Math.PI) * r * f]), [s, 0, 0], P, q); };
  plumbingMeshes({ make, box, tube, as });
  const crate = (s, h, m, c, beam, bm, bc) => { // inset faces inside a frame of twelve beams
    box([-s + .02, .02, -s + .02], [s - .02, h - .02, s - .02], m, c, 0);
    for (const y of [0, h - beam]) { for (const z of [-s, s - beam]) box([-s + beam, y, z], [s - beam, y + beam, z + beam], bm, bc, .008, { skip: 'x-x+' }); for (const x of [-s, s - beam]) box([x, y, -s + beam], [x + beam, y + beam, s - beam], bm, bc, .008, { skip: 'z-z+' }); }
    for (const x of [-s, s - beam]) for (const z of [-s, s - beam]) box([x, 0, z], [x + beam, h, z + beam], bm, bc, .012);
  };
  make('crateW', () => { crate(.35, .7, MAT.wood, [.6, .46, .3], .075, MAT.wood, [.7, .54, .36]);
    for (const s of [-1, 1]) { box(s < 0 ? [-.345, .31, -.27] : [.31, .31, -.27], s < 0 ? [-.31, .39, .27] : [.345, .39, .27], MAT.wood, [.66, .5, .33], .006); box(s < 0 ? [-.27, .31, -.345] : [-.27, .31, .31], s < 0 ? [.27, .39, -.31] : [.27, .39, .345], MAT.wood, [.66, .5, .33], .006);
      for (const x of [-.31, .31]) for (const y of [.04, .66]) box([x - .012, y - .012, s < 0 ? -.355 : .35], [x + .012, y + .012, s < 0 ? -.35 : .355], P, dark, 0); }
    box([-.27, .665, -.04], [.27, .695, .04], MAT.wood, [.66, .5, .33], .006); });
  make('crateM', () => { crate(.35, .66, MAT.tread, [.48, .54, .5], .05, P, [.36, .4, .38]);
    for (const s of [-1, 1]) { const z = s < 0 ? [-.345, -.32] : [.32, .345]; box([-.13, .42, z[0]], [.13, .46, z[1]], P, dark, .006); for (const x of [-.2, .16]) box([x, .56, z[0] - .004], [x + .04, .65, z[1] + .004], P, dark, .005); box([-.2, .12, z[0] + (s < 0 ? .012 : 0)], [.06, .27, z[1] - (s < 0 ? 0 : .012)], P, [.7, .62, .4], 0); }
    for (const x of [-.36, .31]) for (const y of [-.0, .61]) for (const z of [-.36, .31]) box([x, y, z], [x + .05, y + .05, z + .05], P, dark, .006); });
  make('crateS', () => { crate(.23, .4, P, [.48, .44, .36], .04, P, [.38, .34, .28]); box([-.09, .24, .215], [.09, .275, .236], P, dark, .005); box([-.09, .24, -.236], [.09, .275, -.215], P, dark, .005); box([-.03, .385, -.23], [.03, .405, .23], P, [.62, .56, .44], .004); });
  make('drum', () => { const c = [.62, .62, .62], r = .285; tube([[0, 0, 0], [0, .28, 0], [0, .3, 0], [0, .57, 0], [0, .59, 0], [0, .86, 0]], r, 20, P, c); disc(r - .005, .845, MAT.rust, [.8, .8, .8]); for (const y of [.015, .29, .58, .862]) ring(r + .002, y, .015, P, c, 20); disc(.045, .862, P, dark, 1, 10); ring(.045, .855, .008, P, grey, 10); tube([[.16, .845, .05], [.16, .87, .05]], .025, 8, P, grey); disc(.025, .87, P, dark, 1, 8); });
  make('card', () => { box([-.05, .002, -.034], [.05, .008, .034], MAT.china, [.5, .5, .5], .002); box([-.04, .008, .006], [.0, .0085, .024], P, [.7, .56, .2], 0); box([-.05, .008, -.026], [.05, .0085, -.014], MAT.glow, [.35, .35, .35], 0); });
  make('case', () => { const c = [.42, .42, .42]; box([-.3, .02, -.095], [.3, .44, .095], MAT.cloth, c, .025); for (const x of [-.2, .16]) box([x, .015, -.1], [x + .04, .446, .1], P, [.22, .2, .18], .006); for (const x of [-.302, .242]) for (const y of [.018, .382]) box([x, y, -.098], [x + .06, y + .06, .098], P, dark, .012); tube([[-.09, .44, 0], [-.08, .475, 0], [.08, .475, 0], [.09, .44, 0]], .011, 6, P, dark); for (const x of [-.12, .09]) box([x, .33, .092], [x + .03, .37, .106], P, [.6, .52, .3], .003); });
  make('stool', () => { tube([[0, .455, 0], [0, .495, 0]], .185, 16, P, [.5, .2, .1]); disc(.185, .495, P, [.5, .2, .1]); disc(.185, .455, P, dark, -1); tube([[0, .03, 0], [0, .455, 0]], .025, 8, P, grey); ring(.15, .02, .018, P, dark, 14); for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) tube([[0, .06, 0], [x * .15, .02, z * .15]], .012, 5, P, dark); ring(.11, .2, .009, P, grey, 12); for (const x of [-1, 1]) tube([[0, .2, 0], [x * .11, .2, 0]], .008, 4, P, grey); });

  // Furniture shells are hollow, so there is something to find inside.
  const shell = (w, d, h, t) => { box([-w, .04, -d], [w, h, -d + t], P, base, .004); for (const s of [-1, 1]) box([s < 0 ? -w : w - t, .04, -d + t], [s < 0 ? -w + t : w, h, d], P, base, .006); box([-w + t, h - t, -d + t], [w - t, h, d], P, base, .006); box([-w + t, .04, -d + t], [w - t, .04 + t, d], P, base, .006); box([-w + .02, 0, -d + .02], [w - .02, .05, d - .04], P, dark, 0); };
  const cap = (x, y, z, w, c, n) => { const q = []; for (let k = 0; k < n; k++) q.push([x + Math.cos(k / n * 6.2832) * w, y, z + Math.sin(k / n * 6.2832) * w]); poly(q, [0, 1, 0], P, c); };
  const things = (x0, x1, y, z, seed) => { let x = x0; for (let k = 0; x < x1 - .1; k++) { const a = (seed * 37 + k * 61) % 100 / 100, w = .07 + .08 * a, c = [[.85, .32, .15], [.3, .52, .7], [.88, .74, .24], [.75, .74, .68], [.4, .62, .42]][(seed + k * 2) % 5]; if (k % 3 === 1) { as(SURF.glass, () => { tube([[x + .04, y, z], [x + .04, y + .15, z]], .032, 9, P, c); cap(x + .04, y + .15, z, .032, c.map(v => v * .8), 9); tube([[x + .04, y + .15, z], [x + .04, y + .2, z]], .013, 7, P, c); cap(x + .04, y + .2, z, .013, dark, 7); }); x += .1; } else { as(k % 2 ? SURF.soft : SURF.wood, () => box([x, y, z - .08], [x + w, y + .09 + .12 * a, z + .06], k % 2 ? P : MAT.wood, c, .006)); x += w + .03; } } };
  make('locker', () => { shell(.32, .25, 2.1, .02); for (const y of [.5, 1.0, 1.5]) box([-.3, y, -.23], [.3, y + .015, .2], P, base, .003); });
  make('lockerIn', () => { for (const [y, k] of [[.515, 1], [1.015, 2], [1.515, 4]]) things(-.27, .24, y, 0, k); box([-.27, .06, -.1], [.0, .24, .14], P, [.9, .5, .2], .012); for (const y of [.44, .94, 1.44, 2.02]) box([-.28, y, -.229], [.28, y + .02, -.222], MAT.glow, [.8, .62, .38], 0); });
  make('lockerDoor', () => { box([0, .055, 0], [.63, 2.085, .025], P, base, .006); box([.05, .2, .025], [.58, 1.35, .033], P, base.map(x => x * .92), .004); for (let k = 0; k < 6; k++) { box([.12, 1.62 + k * .055, .025], [.51, 1.65 + k * .055, .042], P, base.map(x => x * .75), .004); } box([.53, .98, .025], [.565, 1.2, .06], P, dark, .006); box([.16, 1.42, .025], [.38, 1.52, .032], P, [.7, .66, .5], 0); box([.45, 1.45, .025], [.48, 1.48, .035], MAT.glow, [.1, .5, .42], 0); for (const y of [.25, 1.85]) tube([[0, y, .02], [0, y + .1, .02]], .012, 6, P, dark); });
  make('cabinet', () => { shell(.51, .235, .94, .02); box([-.52, .94, -.26], [.52, .98, .26], MAT.tread, [.52, .5, .46], .01); box([-.49, .5, -.21], [.49, .515, .18], P, base, .003); things(-.42, -.05, .98, -.06, 9); });
  make('cabinetIn', () => { things(-.46, .44, .06, 0, 3); things(-.46, .4, .515, 0, 7); for (const y of [.44, .87]) box([-.47, y, -.214], [.47, y + .02, -.207], MAT.glow, [.8, .62, .38], 0); });
  for (const [n, s] of [['cabinetL', 1], ['cabinetR', -1]]) make(n, () => { const b = (a, c, m, col, bev) => box([Math.min(a[0] * s, c[0] * s), a[1], a[2]], [Math.max(a[0] * s, c[0] * s), c[1], c[2]], m, col, bev); b([0, .055, 0], [.502, .93, .022], P, base, .006); b([.05, .12, .022], [.45, .86, .03], P, base.map(x => x * .9), .004); b([.455, .5, .022], [.48, .7, .05], P, dark, .006); });
  make('chest', () => { shell(.3, .24, 1.02, .02); for (const y of [.355, .665]) box([-.28, y, -.22], [.28, y + .012, .23], P, base, .002); });
  make('drawer', () => { box([-.275, .01, -.2], [.275, .02, .235], P, base, 0); for (const x of [-.275, .265]) box([x, .02, -.2], [x + .01, .2, .235], P, base, 0); box([-.265, .02, -.2], [.265, .2, -.19], P, base, 0); box([-.29, 0, .235], [.29, .304, .262], P, base.map(x => x * 1.1), .008); box([-.09, .17, .262], [.09, .195, .285], P, dark, .006); box([-.07, .075, .262], [.07, .13, .266], P, [.7, .66, .5], 0); things(-.25, .22, .02, .1, 5); });
  make('mirror', () => { box([-.36, .04, -.03], [.36, 1.16, -.012], MAT.board, [.3, .24, .18], 0); for (const x of [-.4, .35]) box([x, 0, -.03], [x + .05, 1.2, .03], P, [.46, .43, .38], .01); for (const y of [0, 1.15]) box([-.35, y, -.03], [.35, y + .05, .03], P, [.46, .43, .38], .01, { skip: 'x-x+' }); });
  make('tank', () => { const c = [.36, .38, .4]; box([-.6, .05, -.25], [.6, .74, .25], P, c, .012); box([-.57, 0, -.22], [.57, .05, .22], P, dark, 0); for (const s of [-1, 1]) { box(s < 0 ? [-.56, .1, .25] : [.02, .1, .25], s < 0 ? [-.02, .69, .262] : [.56, .69, .262], P, c.map(x => x * 1.15), .006); box([s < 0 ? -.07 : .04, .36, .262], [s < 0 ? -.04 : .07, .46, .28], P, dark, .004); }
    box([-.62, .74, -.27], [.62, .78, .27], P, dark, .008); box([-.62, 1.34, -.27], [.62, 1.42, .27], P, dark, .012); for (const s of [-1, 1]) box([s < 0 ? -.62 : .58, .78, -.27], [s < 0 ? -.58 : .62, 1.34, .27], P, dark, .006); box([-.58, .78, -.27], [.58, 1.34, -.22], P, [.1, .16, .18], 0); box([.42, 1.365, .27], [.5, 1.39, .274], MAT.glow, [.1, .5, .42], 0); });
  // Tools in the hand. The grip is near the origin, the business end points to -z.
  make('pistol', () => { const steel = [.3, .31, .33], black = [.13, .13, .14];
    box([-.013, .018, -.2], [.013, .05, .012], P, steel, .005); box([-.011, .0, -.185], [.011, .02, .0], P, black, .003); tube([[0, .034, -.19], [0, .034, -.207]], .0085, 10, P, black); box([-.0135, .03, -.05], [.0135, .044, -.02], P, black, 0);
    as(SURF.plastic, () => { box([-.0125, -.05, -.036], [.0125, .008, .008], P, black, .005); box([-.0125, -.1, -.026], [.0125, -.048, .02], P, black, .005); }); for (let k = 0; k < 5; k++) box([-.0142, .024, -.012 + k * .005], [.0142, .046, -.0095 + k * .005], P, black, 0);
    tube([[0, .0, -.04], [0, -.024, -.048], [0, -.03, -.068], [0, -.02, -.085], [0, .0, -.088]], .003, 6, P, black); box([-.002, -.02, -.06], [.002, .0, -.055], P, steel, 0); box([-.002, .05, -.194], [.002, .057, -.186], P, [.9, .85, .7], 0); for (const x of [-.007, .003]) box([x, .05, -.002], [x + .004, .057, .004], P, black, 0); });
  make('crowbar', () => { const red = [.6, .13, .07], bare = [.55, .55, .56], r = .0115; tube([[0, -.16, .1], [0, -.05, .03], [0, .28, -.18], [0, .33, -.215]], r, 8, P, red); tube([[0, .33, -.215], [0, .362, -.25], [0, .366, -.29], [0, .345, -.32], [0, .315, -.332]], r * .95, 8, P, bare); for (const s of [-1, 1]) box([s < 0 ? -.014 : .003, .285, -.345], [s < 0 ? -.003 : .014, .325, -.325], P, bare, .002); tube([[0, -.16, .1], [0, -.18, .118], [0, -.2, .128]], r * .9, 8, P, bare); });
  // The maintenance robot: tracks, a painted body, a floor brush and a head with one eye.
  const orange = [.78, .42, .1], face = (r, z, m, c, seg = 14) => { const q = []; for (let k = 0; k < seg; k++) q.push([Math.cos(k / seg * 6.2832) * r, .085 + Math.sin(k / seg * 6.2832) * r, z]); poly(q, [0, 0, 1], m, c); };
  make('botBody', () => {
    for (const s of [-1, 1]) { const x0 = s < 0 ? -.24 : .15, x1 = x0 + .09; as(SURF.soft, () => box([x0, .03, -.2], [x1, .17, .2], P, [.09, .09, .09], .04)); for (let k = 0; k < 7; k++) { const z = -.17 + k * .053; box([x0 - .004, .165, z], [x1 + .004, .18, z + .025], P, dark, 0); box([x0 - .004, .018, z], [x1 + .004, .035, z + .025], P, dark, 0); }
      for (const z of [-.13, 0, .13]) { const x = s < 0 ? -.247 : .24; box([x, .06, z - .035], [x + .007, .13, z + .035], P, grey, .003); } }
    box([-.15, .08, -.2], [.15, .4, .18], P, orange, .035); box([-.12, .4, -.16], [.12, .425, .13], P, dark, .01); box([-.17, .19, -.16], [.17, .23, .14], P, dark, .008);
    box([-.1, .27, .175], [.1, .36, .187], P, dark, .005); for (let k = 0; k < 4; k++) box([-.08 + k * .042, .295, .185], [-.055 + k * .042, .335, .192], k === 3 ? MAT.glow : P, k === 3 ? [.1, .5, .42] : [.7, .62, .4], 0);
    for (let k = 0; k < 5; k++) box([-.09, .15 + k * .04, -.212], [.09, .17 + k * .04, -.195], P, dark, .003); box([-.13, .24, -.27], [.13, .37, -.2], P, [.3, .34, .36], .02); for (const x of [-.08, .08]) tube([[x, .36, -.235], [x, .45, -.225]], .016, 7, P, grey);
    for (const s of [-1, 1]) { tube([[s * .16, .33, .02], [s * .2, .3, .1], [s * .17, .25, .2], [s * .1, .2, .25]], .013, 6, P, grey); }
    tube([[0, .42, -.02], [0, .48, -.02]], .045, 10, P, grey); });
  make('grille', () => { const c = [.42, .43, .42]; for (const s of [-1, 1]) { box([s < 0 ? -.36 : .3, 0, -.36], [s < 0 ? -.3 : .36, .045, .36], P, c, .006); box([-.3, 0, s < 0 ? -.36 : .3], [.3, .045, s < 0 ? -.3 : .36], P, c, .006); } for (let k = 0; k < 9; k++) box([-.3, .008, -.27 + k * .064], [.3, .03, -.245 + k * .064], P, grey, 0); });
  make('damper', () => { const c = [.62, .22, .1]; box([0, .01, -.012], [.72, .49, .012], P, c, .006); for (const y of [.1, .37]) box([.02, y, .012], [.7, y + .03, .03], P, c.map(v => v * .7), .004); box([.56, .2, -.05], [.62, .3, .05], P, dark, .006); });
  make('fanFrame', () => { const c = [.36, .37, .36]; for (const s of [-1, 1]) { box([s < 0 ? -.44 : .375, -.02, -.05], [s < 0 ? -.375 : .44, .58, .05], P, c, .008); box([-.375, s < 0 ? -.02 : .54, -.05], [.375, s < 0 ? .04 : .58, .05], P, c, .008); } });
  make('fanRing', () => { const at = (a, r) => [.36 + Math.cos(a) * r, .29 + Math.sin(a) * r, 0], q = []; for (let k = 0; k <= 18; k++) q.push(at(k / 9 * Math.PI, .235)); tube(q, .016, 6, P, grey); for (let k = 0; k < 3; k++) tube([[...at(k * 2.0944 + .5, .235).slice(0, 2), -.03], [.36, .29, -.045]], .009, 5, P, dark); tube([[.36, .29, -.05], [.36, .29, .02]], .05, 10, P, [.5, .18, .06]); box([0, .1, -.012], [.13, .14, .012], P, dark, 0); box([0, .44, -.012], [.13, .48, .012], P, dark, 0); });
  make('hatch', () => { const c = [.62, .5, .2]; box([.0, .02, -.03], [.96, .98, .012], P, c, .012); for (const [x0, x1, y0, y1] of [[.03, .93, .05, .12], [.03, .93, .88, .95], [.03, .1, .12, .88], [.86, .93, .12, .88]]) box([x0, y0, .01], [x1, y1, .03], P, c.map(v => v * .8), .006); for (let k = 0; k < 5; k++) box([.24, .56 + k * .05, .008], [.72, .585 + k * .05, .022], P, dark, .003);
    box([.74, .4, .01], [.84, .52, .045], P, grey, .008); tube([[.79, .46, .045], [.79, .46, .07]], .016, 8, P, dark); tube([[.73, .46, .07], [.86, .46, .07]], .013, 7, P, [.6, .12, .06]); for (const y of [.18, .78]) tube([[0, y, .01], [0, y + .1, .01]], .018, 8, P, dark); });
  // The tram: x across, z along the track. No glass is left in it.
  const coat = [.62, .3, .1], cream = [.66, .62, .5], both = f => { for (const s of [-1, 1]) f(s); }, span = (a, b) => a < b ? [a, b] : [b, a], X = (s, a, b, y0, y1, z0, z1, m, c, bev = .008) => { const [u, v] = span(s * a, s * b), [p, q] = span(z0, z1); box([u, y0, p], [v, y1, q], m, c, bev); };
  make('tram', () => {
    box([-1.17, .02, -2.27], [1.17, .1, 2.27], MAT.tread, [.34, .35, .36], .01); box([-1.2, 2.5, -2.3], [1.2, 2.6, 2.3], P, cream, .03); box([-1.02, 2.6, -1.9], [1.02, 2.66, 1.9], P, dark, .02);
    both(s => { both(e => { // four sides, each a lower panel, a rail under the window and posts
        X(s, 1.12, 1.2, .04, .9, e * .7, e * 2.3, P, coat); X(s, 1.1, 1.215, .9, .96, e * .7, e * 2.3, P, dark); X(s, 1.12, 1.2, 2.14, 2.5, e * .7, e * 2.3, P, cream); X(s, 1.195, 1.206, .5, .62, e * .74, e * 2.26, P, cream, 0);
        X(s, 1.12, 1.2, .96, 2.14, e * .7, e * .78, P, coat); X(s, 1.12, 1.2, .96, 2.14, e * 1.5, e * 1.55, P, coat); X(s, 1.1, 1.2, .96, 2.14, e * 2.2, e * 2.3, P, coat);
        as(SURF.soft, () => { X(s, .7, 1.1, .4, .48, e * .82, e * 1.98, P, [.24, .12, .08], .02); X(s, 1.05, 1.11, .52, .86, e * .82, e * 1.98, P, [.24, .12, .08], .02); }); X(s, .74, 1.08, .1, .4, e * .9, e * 1.0, P, grey); X(s, .74, 1.08, .1, .4, e * 1.8, e * 1.9, P, grey);
        tube([[s * .62, .1, e * .78], [s * .62, 2.5, e * .78]], .018, 8, P, [.7, .55, .15]); tube([[s * .62, 2.05, e * .78], [s * .62, 2.05, e * 2.0], [s * .62, 2.5, e * 2.05]], .014, 7, P, [.7, .55, .15]);
        for (let k = 0; k < 3; k++) { const z = e * (1.02 + k * .36), sway = .01 * ((k * 7 + s + e) % 3); tube([[s * .62, 2.04, z], [s * (.62 + sway), 1.86, z]], .007, 4, P, dark); as(SURF.plastic, () => tube([[s * .62, 1.86, z], [s * .62 - .05, 1.8, z], [s * .62, 1.74, z], [s * .62 + .05, 1.8, z], [s * .62, 1.86, z]], .009, 5, P, dark)); } });
      X(s, 1.12, 1.2, 2.2, 2.5, -.7, .7, P, cream); X(s, 1.17, 1.3, 2.2, 2.27, -1.42, 1.42, P, dark); X(s, 1.17, 1.22, .02, .06, -1.4, 1.4, P, dark, .004); });
    both(e => { const F = (x0, x1, y0, y1, z0, z1, m, c, bev = .01) => { const [p, q] = span(e * z0, e * z1); box([x0, y0, p], [x1, y1, q], m, c, bev); };   // the two ends are alike: it drives both ways
      F(-1.2, 1.2, .04, 1.0, 2.2, 2.3, P, coat); F(-1.2, 1.2, 1.0, 1.06, 2.18, 2.32, P, dark); F(-1.2, 1.2, 2.14, 2.5, 2.2, 2.3, P, cream); F(-.03, .03, 1.06, 2.14, 2.22, 2.28, P, coat); F(-1.0, 1.0, .06, .26, 2.3, 2.38, P, dark, .02); F(-1.1, 1.1, .5, .62, 2.29, 2.306, P, cream, 0);
      for (let k = 0; k < 7; k++) F(-.96 + k * .29, -.82 + k * .29, .09, .23, 2.37, 2.386, P, k & 1 ? dark : [.75, .56, .08], 0);
      F(-.34, .34, .1, .82, 1.98, 2.2, P, [.3, .33, .32], .02); F(-.34, .34, .82, .9, 1.94, 2.2, P, dark, .01); for (let k = 0; k < 4; k++) F(-.24 + k * .13, -.17 + k * .13, .9, .915, 2.0, 2.06, P, [[.6, .12, .06], [.7, .55, .1], [.15, .4, .2], [.5, .5, .46]][k], .004); tube([[.2, .9, e * 2.12], [.2, 1.02, e * 2.08]], .014, 6, P, grey); tube([[.2, 1.0, e * 2.08], [.2, 1.05, e * 2.07]], .028, 7, P, dark);
      for (const x of [-.85, .85]) { tube([[x, .8, e * 2.3], [x, .8, e * 2.35]], .11, 14, P, dark); F(x - .5, x + .5, 2.26, 2.4, 2.3, 2.305, P, dark, 0); }
      for (const x of [-.7, .7]) as(SURF.soft, () => tube([[x - .05, .0, e * 1.5], [x + .05, .0, e * 1.5]], .1, 12, P, dark)); }); });
  const leaf = s => { X(s, 0, .035, .05, .92, -.345, .345, P, coat, .006); X(s, 0, .035, 2.06, 2.2, -.345, .345, P, coat, .006); for (const z of [-.345, .285]) X(s, 0, .035, .92, 2.06, z, z + .06, P, coat, .006); as(SURF.soft, () => both(e => X(s, .005, .03, .06, 2.19, e * .345, e * .352, P, dark, 0))); X(s, .035, .05, .5, .62, -.3, .3, P, cream, 0); X(s, .035, .055, 1.0, 1.3, -.02, .02, P, grey, .004); };
  make('tramDoorL', () => leaf(-1)); make('tramDoorR', () => leaf(1));
  const lamps = (m, a, b, c) => { box([-.1, 2.46, -1.7], [.1, 2.5, 1.7], P, dark, .004); box([-.07, 2.44, -1.64], [.07, 2.465, 1.64], m, a, 0); both(e => { for (const x of [-.85, .85]) { const q = []; for (let k = 0; k < 12; k++) q.push([x + Math.cos(k / 12 * 6.2832) * .09, .8 + Math.sin(k / 12 * 6.2832) * .09, e * 2.352]); poly(q, [0, 0, e], m, b); } for (let k = 0; k < 5; k++) { const [p, q] = span(e * 2.305, e * 2.309); box([-.3 + k * .13, 2.29, p], [-.22 + k * .13, 2.37, q], m, c, 0); } }); };
  make('tramLamps', () => lamps(MAT.glow, [1, .84, .6], [1, .9, .7], [.9, .5, .12])); make('tramDark', () => lamps(P, [.3, .3, .27], [.22, .22, .2], [.08, .06, .04]));
  // The lift: a cage with panels to the waist and bars above, so the lamps in the shaft shine in as it passes them. Front at -x.
  make('lift', () => { const c = [.5, .5, .46], bar = (a, b) => tube([a, b], .011, 5, P, dark), yellow = [.7, .52, .1];
    box([-.95, -.13, -1.35], [.95, 0, 1.35], MAT.tread, [.4, .41, .41], .008); box([-.95, 2.4, -1.35], [.95, 2.5, 1.35], P, c, .012); box([-.952, -.06, -1.33], [-.94, -.02, 1.33], P, yellow, 0);
    box([.88, 0, -1.35], [.95, 1, 1.35], P, c, .01); box([.86, 1, -1.35], [.95, 1.05, 1.35], P, dark, .006); both(s => { const Z = (x0, x1, y0, y1, z0, z1, m, q, b = .008) => { const [u, v] = span(s * z0, s * z1); box([x0, y0, u], [x1, y1, v], m, q, b); };
      Z(-.95, .95, 0, 1, 1.28, 1.35, P, c, .01); Z(-.95, .95, 1, 1.05, 1.26, 1.35, P, dark, .006); Z(-.95, -.88, 0, 2.4, .75, 1.35, P, c, .01); Z(-.955, -.945, 1.0, 1.14, .78, 1.32, P, yellow, 0); for (const x of [-.95, .89]) Z(x, x + .06, 1, 2.4, 1.29, 1.35, P, c, .006);
      for (let k = 1; k < 13; k++) bar([-.95 + k * .145, 1.05, s * 1.32], [-.95 + k * .145, 2.4, s * 1.32]); for (const y of [1.5, 1.95]) bar([-.9, y, s * 1.32], [.9, y, s * 1.32]); tube([[-.6, .92, s * 1.28], [-.6, .92, s * 1.22], [.7, .92, s * 1.22], [.7, .92, s * 1.28]], .016, 7, P, yellow); });
    for (let k = 1; k < 19; k++) bar([.92, 1.05, -1.35 + k * .142], [.92, 2.4, -1.35 + k * .142]); for (const y of [1.5, 1.95]) bar([.92, y, -1.3], [.92, y, 1.3]);
    box([-.88, 1.1, .95], [-.85, 1.62, 1.2], P, dark, .006); for (let k = 0; k < 5; k++) box([-.852, 1.17 + k * .085, 1.04], [-.842, 1.215 + k * .085, 1.11], MAT.glow, k === 2 ? [.9, .5, .12] : [.45, .5, .42], 0); });
  make('liftGate', () => { for (const y of [.03, 1.1, 2.17]) box([-.012, y, -.37], [.012, y + .03, .37], P, [.5, .4, .12], .003); for (let k = 0; k < 5; k++) { const z = -.35 + k * .175; tube([[0, .04, z], [0, 2.18, z]], .009, 5, P, dark); } for (let k = 0; k < 4; k++) for (const y of [.1, 1.17]) { const z = -.35 + k * .175; tube([[0, y, z], [0, y + .95, z + .175]], .005, 4, P, dark); } });
  const liftLamp = (m, c) => { box([-.16, 2.36, -.74], [.16, 2.4, .74], P, dark, .004); box([-.12, 2.345, -.7], [.12, 2.365, .7], m, c, 0); }; make('liftLamp', () => liftLamp(MAT.glow, [1, .9, .72])); make('liftDark', () => liftLamp(P, [.3, .3, .27]));
  make('liftLeaf', () => { const c = [.5, .52, .5]; box([-.03, .01, -.372], [.03, 1.25, .372], P, c, .006); box([-.03, 1.75, -.372], [.03, 2.25, .372], P, c, .006); for (const [a, b] of [[-.372, -.1], [.1, .372]]) box([-.03, 1.25, a], [.03, 1.75, b], P, c, .004);   // a narrow window
    for (const x of [-.034, .03]) { box([x, .16, -.32], [x + .004, .3, .32], P, [.7, .52, .1], 0); for (const y of [.62, .72]) box([x, y, -.32], [x + .004, y + .03, .32], P, dark, 0); } });
  // The plant-care robot: three soft wheels, a see-through water tank, a tray of seedlings and an arm with a spray head.
  make('gardenBody', () => { const green = [.2, .42, .2], cream = [.72, .7, .58]; for (const [x, z] of [[-.17, .1], [.17, .1], [0, -.17]]) as(SURF.soft, () => wheel(x, .1, z, .1, .035, [.08, .08, .08], cream));
    box([-.17, .13, -.2], [.17, .24, .19], P, green, .035); tube([[0, .24, -.07], [0, .5, -.07]], .115, 14, P, [.2, .5, .62]); cap(0, .5, -.07, .115, cream, 14); for (const y of [.27, .37, .47]) tube([[0, y, -.07], [0, y + .015, -.07]], .121, 14, P, cream); tube([[0, .24, .04], [0, .5, .04]], .035, 8, P, grey);
    box([-.15, .24, .07], [.15, .3, .18], P, [.45, .26, .15], .006); for (let k = 0; k < 6; k++) { const x = -.12 + k * .048; tube([[x, .29, .125], [x + .008, .35 + k % 3 * .02, .125]], .004, 4, P, [.2, .45, .12]); for (const s of [-1, 1]) poly([[x, .34 + k % 3 * .02, .125], [x + s * .035, .37 + k % 3 * .02, .14], [x + s * .03, .36 + k % 3 * .02, .1]], [0, .97, .2], P, [.25, .55, .15]); }
    box([-.09, .16, .185], [.09, .215, .2], P, dark, .004); for (const s of [-1, 1]) box([s * .05 - .018, .175, .195], [s * .05 + .018, .203, .204], MAT.glow, [.3, .9, .35], 0); });
  make('gardenArm', () => { const green = [.2, .42, .2]; tube([[0, 0, 0], [0, .05, 0]], .05, 10, P, dark); tube([[0, .04, 0], [0, .3, -.03], [0, .4, .12], [0, .37, .34]], .017, 7, P, green); tube([[0, .37, .34], [0, .33, .4]], .03, 10, P, grey); tube([[0, .33, .4], [0, .318, .415]], .045, 10, P, dark); tube([[.02, .04, .0], [.05, .25, .0], [.04, .36, .2], [0, .36, .34]], .008, 5, P, [.15, .4, .55]); box([-.03, .4, .08], [.03, .45, .15], P, [.7, .7, .6], .008); box([-.018, .412, .148], [.018, .438, .154], MAT.glow, [.3, .9, .35], 0); });
  make('botBrush', () => { tube([[0, .02, 0], [0, .07, 0]], .125, 14, P, [.14, .16, .2]); cap(0, .07, 0, .125, [.55, .5, .42], 14); cap(0, .085, 0, .04, dark, 8); for (let k = 0; k < 14; k++) { const a = k / 14 * 6.2832, c = Math.cos(a), s = Math.sin(a); poly([[c * .11, .045, s * .11], [c * .155 - s * .02, .003, s * .155 + c * .02], [c * .155 + s * .02, .003, s * .155 - c * .02]], [c * .5, .86, s * .5], P, [.7, .6, .35]); } });
  make('botHead', () => { box([-.125, 0, -.1], [.125, .17, .11], P, orange, .035); box([-.095, .025, .1], [.095, .145, .122], P, [.06, .06, .06], .008); face(.05, .1225, P, grey); face(.04, .1235, MAT.glow, [1, .82, .55]); for (const s of [-1, 1]) { box([s < 0 ? -.145 : .12, .05, -.04], [s < 0 ? -.12 : .145, .12, .04], P, grey, .01); }
    tube([[.07, .16, -.06], [.07, .235, -.07]], .005, 5, P, dark); box([.06, .23, -.08], [.08, .25, -.06], MAT.glow, [.8, .15, .05], 0); });
  return out;
}

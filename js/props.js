// Objects that can move or open: their sizes, meshes and voxels. Pure maths, shared by the worker and the engine.
// Local space: origin at the middle of the base, y up, the front faces +z.
import { MAT } from './mesh.js';
import { SURF } from './surfaces.js';

// hx, hz: half size; h: height; push: how easily it slides (0 = fixed); parts: what is drawn, and how each part opens.
// tank: the space behind the pane, filled with water, see water.js. glow: light it gives off.
// pane: a sheet of glass, w x h around (0, y, z), see glass.js. tone: pitch of the sound when hit, lower for big hollow things.
// A part turns about a hinge ({ at, turn }) or slides out ({ slide }). `spin` names the object's own angle for a part. `delay` staggers parts. `inside`: drawn only once open, untinted. col: its colour in the voxels.
export const KINDS = {
  crateW: { hx: .35, hz: .35, h: .7, push: .6, col: [.5, .36, .22], parts: [{ mesh: 'crateW' }] },
  crateM: { hx: .35, hz: .35, h: .66, push: .5, col: [.36, .4, .38], parts: [{ mesh: 'crateM' }] },
  crateS: { hx: .23, hz: .23, h: .4, push: .85, col: [.42, .38, .3], parts: [{ mesh: 'crateS' }] },
  drum: { hx: .3, hz: .3, h: .88, push: .7, tone: .62, col: [.5, .5, .5], parts: [{ mesh: 'drum' }] },
  stool: { hx: .19, hz: .19, h: .5, push: .95, col: [.3, .3, .3], cells: false, parts: [{ mesh: 'stool' }] },
  locker: { hx: .32, hz: .28, h: 2.1, tone: .8, push: 0, col: [.4, .4, .4], open: 'locker', parts: [{ mesh: 'locker' }, { mesh: 'lockerDoor', at: [-.315, 0, .255], turn: -1.55 }, { mesh: 'lockerIn', inside: true }] },
  cabinet: { hx: .52, hz: .26, h: .98, push: 0, col: [.4, .4, .4], open: 'cabinet', parts: [{ mesh: 'cabinet' }, { mesh: 'cabinetL', at: [-.505, 0, .235], turn: -1.52 }, { mesh: 'cabinetR', at: [.505, 0, .235], turn: 1.52, delay: .2 }, { mesh: 'cabinetIn', inside: true }] },
  drawers: { hx: .31, hz: .27, h: 1.02, push: 0, col: [.4, .4, .4], open: 'drawers', parts: [{ mesh: 'chest' }, { mesh: 'drawer', at: [0, .06, 0], slide: .36 }, { mesh: 'drawer', at: [0, .37, 0], slide: .3, delay: .15 }, { mesh: 'drawer', at: [0, .68, 0], slide: .22, delay: .3 }] },
  robot: { hx: .24, hz: .24, h: .76, push: .4, bot: true, col: [.5, .3, .12], parts: [{ mesh: 'botBody' }, { mesh: 'botBrush', at: [0, .02, .27], spin: 'brush' }, { mesh: 'botHead', at: [0, .47, -.02], spin: 'head' }] },
  gardener: { hx: .24, hz: .24, h: .95, push: .4, bot: true, col: [.2, .4, .2], parts: [{ mesh: 'gardenBody' }, { mesh: 'gardenArm', at: [0, .5, .04], spin: 'arm' }] },
  mirror: { hx: .4, hz: .03, h: 1.2, push: 0, cells: false, col: [.3, .3, .3], pane: { w: .7, h: 1.1, y: .6, z: .012, mirror: true }, parts: [{ mesh: 'mirror' }] }, // origin at the middle of its lower edge, back to the wall
  tank: { hx: .62, hz: .27, h: 1.42, push: 0, col: [.3, .3, .3], glow: [.05, .3, .34], pane: { w: 1.16, h: .56, y: 1.06, z: .245, tough: 4 }, tank: { w: 1.16, h: .56, d: .44, y: .78, z: .235 }, parts: [{ mesh: 'tank' }] },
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
export function stampProp(vox, o, i, j) {
  const c = cellsOf(o, i, j); if (!c) return; const col = KINDS[o.k].col.map((v, e) => Math.min(255, v * o.tint[e] * 255));
  for (let z = c[4]; z < c[5]; z++) for (let y = c[2]; y < c[3]; y++) for (let x = c[0]; x < c[1]; x++) { const p = (x + 24 * (y + 16 * z)) * 4; vox[p] = col[0]; vox[p + 1] = col[1]; vox[p + 2] = col[2]; vox[p + 3] = 128; if (KINDS[o.k].glow && y >= c[3] - 3) { KINDS[o.k].glow.forEach((v, e) => vox[p + e] = v * 255); vox[p + 3] = 255; } }
}

export function propMeshes({ box, tube, poly, count, as }) {
  const out = {}, make = (name, f) => { const a = count(); f(); out[name] = [a, count() - a]; }, P = MAT.paint, dark = [.12, .12, .12], grey = [.42, .42, .42], base = [.5, .5, .5];
  const ring = (r, y, t, m, c, seg = 16) => { const q = []; for (let k = 0; k <= seg; k++) q.push([Math.cos(k / seg * 2 * Math.PI) * r, y, Math.sin(k / seg * 2 * Math.PI) * r]); tube(q, t, 5, m, c); };
  const disc = (r, y, m, c, n = 1, seg = 16) => { const q = []; for (let k = 0; k < seg; k++) q.push([Math.cos(k / seg * 2 * Math.PI) * r, y, Math.sin(k / seg * 2 * Math.PI) * r]); poly(q, [0, n, 0], m, c); };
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
  make('mirror', () => { box([-.36, .04, -.03], [.36, 1.16, -.012], MAT.wood, [.3, .24, .18], 0); for (const x of [-.4, .35]) box([x, 0, -.03], [x + .05, 1.2, .03], P, [.46, .43, .38], .01); for (const y of [0, 1.15]) box([-.35, y, -.03], [.35, y + .05, .03], P, [.46, .43, .38], .01, { skip: 'x-x+' }); });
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
  // The plant-care robot: three soft wheels, a see-through water tank, a tray of seedlings and an arm with a spray head.
  make('gardenBody', () => { const green = [.2, .42, .2], cream = [.72, .7, .58]; for (const [x, z] of [[-.17, .1], [.17, .1], [0, -.17]]) as(SURF.soft, () => { tube([[x - .035, .1, z], [x + .035, .1, z]], .1, 12, P, [.08, .08, .08]); tube([[x - .04, .1, z], [x + .04, .1, z]], .045, 8, P, cream); });
    box([-.17, .13, -.2], [.17, .24, .19], P, green, .035); tube([[0, .24, -.07], [0, .5, -.07]], .115, 14, P, [.2, .5, .62]); cap(0, .5, -.07, .115, cream, 14); for (const y of [.27, .37, .47]) tube([[0, y, -.07], [0, y + .015, -.07]], .121, 14, P, cream); tube([[0, .24, .04], [0, .5, .04]], .035, 8, P, grey);
    box([-.15, .24, .07], [.15, .3, .18], P, [.45, .26, .15], .006); for (let k = 0; k < 6; k++) { const x = -.12 + k * .048; tube([[x, .29, .125], [x + .008, .35 + k % 3 * .02, .125]], .004, 4, P, [.2, .45, .12]); for (const s of [-1, 1]) poly([[x, .34 + k % 3 * .02, .125], [x + s * .035, .37 + k % 3 * .02, .14], [x + s * .03, .36 + k % 3 * .02, .1]], [0, .97, .2], P, [.25, .55, .15]); }
    box([-.09, .16, .185], [.09, .215, .2], P, dark, .004); for (const s of [-1, 1]) box([s * .05 - .018, .175, .195], [s * .05 + .018, .203, .204], MAT.glow, [.3, .9, .35], 0); });
  make('gardenArm', () => { const green = [.2, .42, .2]; tube([[0, 0, 0], [0, .05, 0]], .05, 10, P, dark); tube([[0, .04, 0], [0, .3, -.03], [0, .4, .12], [0, .37, .34]], .017, 7, P, green); tube([[0, .37, .34], [0, .33, .4]], .03, 10, P, grey); tube([[0, .33, .4], [0, .318, .415]], .045, 10, P, dark); tube([[.02, .04, .0], [.05, .25, .0], [.04, .36, .2], [0, .36, .34]], .008, 5, P, [.15, .4, .55]); box([-.03, .4, .08], [.03, .45, .15], P, [.7, .7, .6], .008); box([-.018, .412, .148], [.018, .438, .154], MAT.glow, [.3, .9, .35], 0); });
  make('botBrush', () => { tube([[0, .02, 0], [0, .07, 0]], .125, 14, P, [.14, .16, .2]); cap(0, .07, 0, .125, [.55, .5, .42], 14); cap(0, .085, 0, .04, dark, 8); for (let k = 0; k < 14; k++) { const a = k / 14 * 6.2832, c = Math.cos(a), s = Math.sin(a); poly([[c * .11, .045, s * .11], [c * .155 - s * .02, .003, s * .155 + c * .02], [c * .155 + s * .02, .003, s * .155 - c * .02]], [c * .5, .86, s * .5], P, [.7, .6, .35]); } });
  make('botHead', () => { box([-.125, 0, -.1], [.125, .17, .11], P, orange, .035); box([-.095, .025, .1], [.095, .145, .122], P, [.06, .06, .06], .008); face(.05, .1225, P, grey); face(.04, .1235, MAT.glow, [1, .82, .55]); for (const s of [-1, 1]) { box([s < 0 ? -.145 : .12, .05, -.04], [s < 0 ? -.12 : .145, .12, .04], P, grey, .01); }
    tube([[.07, .16, -.06], [.07, .3, -.07]], .005, 5, P, dark); box([.06, .295, -.08], [.08, .315, -.06], MAT.glow, [.8, .15, .05], 0); });
  return out;
}

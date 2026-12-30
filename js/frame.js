// One frame: uniforms, then every GPU pass in order.
import * as W from './world.js';
import { drawBodies, drawBodiesFlat, bodiesNear } from './bodies.js';
import { showLife } from './life.js';
import { add, basis, viewProj, mod, clamp } from './maths.js';
import { cam, st, orbs, slots, slotOf, listOf, pages, solid, info, G, grid, RING, SLOTS } from './state.js';
import { stream, settled, cull, vis, inSun } from './rooms.js';
import { deck } from './deck.js';
import { resize, reflTarget } from './gpu.js';
import { drawTanks } from './water.js';
import { movePanes, pickMirror, drawPanes } from './glass.js';
import { SUN, panoStep, stir, probeUnits } from './light.js';
import { doors, doorsSeen, placeDoors, drawDoor } from './doors.js';
import { live, objects, sunny, objectsSeen, placeObjects, drawObject, rebuildRooms } from './objects.js';
import { headlamp } from './bots.js';
import { drawLampShades, shadeOf } from './lampshade.js';
import { runImpacts } from './impact.js';
import { drawLetters } from './letters.js';
import { moveMarks, drawMarks } from './marks.js';
import { drawDebris } from './debris.js';
import { hand, TOOLS, heldRow } from './tools.js';
import { MAXPARTS } from './objects.js';

const { RS, VR, VY, NX, NZ } = W, reflList = [];

const HERE = [0];
const BOT = 116 + RING * 36, U = new Float32Array(BOT + 12), UM = new Float32Array(BOT + 12), UR = new Float32Array(BOT + 12), rooms = new Float32Array(SLOTS * 5 * W.INST), HELD = SLOTS * 5 + MAXPARTS, heldF = new Float32Array(W.INST), tints = new Uint32Array(rooms.buffer)   /* rooms, then door halves */, unitsF = new Float32Array(256);
new Uint32Array(heldF.buffer)[8] = 0x7f7f7f7f; for (let k = 8; k < tints.length; k += W.INST) tints[k] = 0x7f7f7f7f;
export function frame(dt, boot = false) {
  st.frame++; st.t += dt; st.lamps += (st.lampT - st.lamps) * Math.min(1, dt * 8); stream(boot ? 8 : 1); rebuildRooms(); placeObjects(); if (!boot) runImpacts(); moveMarks(); movePanes(objects.version); resize();
  const B = basis(cam.yaw, cam.pitch), e = [cam.x, cam.y + (cam.bob || 0), cam.z], asp = G.canvas.width / G.canvas.height, ty = Math.tan(asp < 1 ? .62 : .54) * (asp < 1 ? 1.12 : 1), tx = ty * asp; st.lens = [tx, ty]; const vp = viewProj(B, e, tx, ty, .05, 90); cull(vp); if (!boot) showLife(); const near = doorsSeen(vis), things = objectsSeen(vis);
  const FB = basis(cam.yaw + (cam.sway || 0), cam.pitch - .02), fp = add(add(add(e, B.r, .24), B.u, -.2), B.f, .05), fvp = viewProj(FB, fp, .76, .76, .08, 26);
  let bp = [0, 0, 0], bc = [0, 0, 0];
  if (st.flash) { let t = .1; for (; t < 14 && !solid(...add(fp, FB.f, t)); t += .12); bp = add(fp, FB.f, Math.max(t - .35, 0)); const q = add(fp, FB.f, t), i = Math.floor(q[0] / RS), j = Math.floor(q[2] / RS), s = slotOf(i, j), vy = Math.floor(q[1] * 4); let a = [.5, .5, .5]; if (s.vox && s.i === i && s.j === j && vy >= 0 && vy < VY) { const o = ((Math.floor(q[0] * 4) - i * VR) + VR * (vy + VY * (Math.floor(q[2] * 4) - j * VR))) * 4; if (o >= 0 && s.vox[o + 3] > 127) a = [0, 1, 2].map(k => s.vox[o + k] / 255); } const pw = 3.2 * Math.min(1, 3 * t * t / (t * t + 6) / 2); bc = [a[0] * pw, a[1] * .94 * pw, a[2] * .84 * pw]; }
  U.set(vp, 0); U.set(fvp, 16); U.set([...e, st.t % 1e4, ...B.r, tx, ...B.u, ty, ...B.f, grid.low - deck.d, ...fp, st.flash ? 1 : 0, ...FB.f, 0, ...bp, 0, ...bc, 0, ...SUN, 0, 3.6, 3.05, 2.4, mod(deck.d, 3)], 32);
  U.set([grid.i0 * RS, grid.j0 * RS, st.frame % 65536, st.view, ...deck.hull, Math.floor(grid.i0 / NX) * NX * VR, Math.floor(grid.j0 / NZ) * NZ * VR, G.w, G.h, G.Qs.refl, st.lamps], 72);
  orbs.forEach((o, k) => { U.set([...o.p, o.on], 84 + k * 4); U.set([...o.c, 0], 100 + k * 4); });
  for (let n = 0; n < 3; n++) { const up = n + grid.low - deck.d; listOf(up).forEach((s, k) => { const o = 116 + (k + n * RING) * 12; if (!s || !s.lamp || !s.ready) { U.fill(0, o, o + 12); return; } const l = s.lamp, f = l.flicker ? (Math.sin(st.t * 9 + k) + Math.sin(st.t * 23.7) > .9 ? .35 : 1) : 1; U.set([l.x, l.y + up * 4, l.z, 1, l.r * f, l.g * f, l.b * f, up ? 0 : shadeOf(s, k), l.hx, l.hz, s.holes?.some(h => h.up) ? 1 : 0, s.holes?.some(h => !h.up) ? 1 : 0], o); rooms.set([s.i * RS, up * 4, s.j * RS, f, 1, 0, 0, 0], s.id * W.INST); }); }
  const bot = headlamp(U, BOT), q = G.dev.queue; q.writeBuffer(G.ub, 0, U);
  st.bot = false; if (bot) { const a = bot.yaw + bot.head; for (const up of bot.up || HERE) for (const r of [0, 3, 6]) { const s = slotOf(Math.floor((bot.x + Math.sin(a) * r) / RS), Math.floor((bot.z + Math.cos(a) * r) / RS), up); if (s) s.bot = st.frame + 120; } }
  for (const v of vis) if (v.s.bot > st.frame) st.bot = true;   // see probeUnits
  const mirror = !(G.P.off & 4) && G.Qs.shine >= 0 && vis.some(({ s }) => s.wet || (G.Qs.shine > 0 && s.gloss));
  // The mirror pass uses the same camera, reflected in the floor plane y = 0.25.
  const level = v => v.s.d === deck.d, flat = mirror ? [vis.filter(level), near.filter(d => d.d === deck.d), things.filter(o => (o.d ?? deck.d) === deck.d)] : null;   // a floor mirrors only its own deck
  if (mirror) { UM.set(U); for (let r = 0; r < 4; r++) { UM[12 + r] = vp[12 + r] + vp[4 + r] * .5; UM[4 + r] = -vp[4 + r]; } UM[33] = .5 - e[1]; for (const k of [37, 41, 45]) UM[k] = -U[k]; UM[75] = 5; q.writeBuffer(G.ubM, 0, UM); }
  // A mirror on a wall: the camera reflected in its plane. Only rooms on its own side are drawn, or the wall behind it would be in the way.
  const glass = !boot && G.pPane ? pickMirror(vp, vis) : null; reflTarget(!!glass); let reflRooms = null, reflDoors, reflThings; if (glass) {
    const { n, c } = glass.s.f, k = n[0] * c[0] + n[2] * c[2], flip = (a, o) => { const d = 2 * (a[o] * n[0] + a[o + 2] * n[2]); a[o] -= d * n[0]; a[o + 2] -= d * n[2]; };
    UR.set(U); for (let r = 0; r < 4; r++) { const x = vp[r], z = vp[8 + r], d = 2 * (x * n[0] + z * n[2]); UR[r] = x - d * n[0]; UR[8 + r] = z - d * n[2]; UR[12 + r] = vp[12 + r] + d * k; } const e2 = 2 * (e[0] * n[0] + e[2] * n[2] - k); UR[32] = e[0] - e2 * n[0]; UR[34] = e[2] - e2 * n[2]; for (const o of [36, 40, 44]) flip(UR, o); UR[75] = 5; q.writeBuffer(G.ubR, 0, UR);
    const mi = Math.floor(glass.s.o.x / RS), mj = Math.floor(glass.s.o.z / RS), side = (x, z) => x * n[0] + z * n[2] - k; reflRooms = cull(UR, reflList, [mi, mj], glass.rect).filter(v => side(v.s.i * RS + 3, v.s.j * RS + 3) > 0);
    const seen = reflRooms; reflDoors = doorsSeen(seen).filter(d => side(d.i * RS + (d.ax ? 3 : 0), d.j * RS + (d.ax ? 0 : 3)) > .5); reflThings = objectsSeen(seen).filter(o => o !== glass.s.o); }
  placeDoors(rooms, tints); q.writeBuffer(G.rooms, 0, rooms); q.writeBuffer(G.postU, 0, new Float32Array([st.t % 10, st.scale < .95 ? .7 : G.Qs.sharpen, .3, st.view]));

  const held = !boot && G.pHeld && TOOLS[hand.tool]; if (held) { heldRow(heldF, 0); q.writeBuffer(G.rooms, HELD * W.INST * 4, heldF); }

  const enc = G.dev.createCommandEncoder(), used = [], tw = (n, name) => { if (!G.hasTime) return; used.push([n, name]); return { querySet: G.qs, beginningOfPassWriteIndex: n * 2, endOfPassWriteIndex: n * 2 + 1 }; };
  const drawRooms = (p, list, ds, os, lod = 9, pipes = null) => { let cur = null; const pick = j => { const want = pipes && pipes[(st.flash ? 0 : 1) + (j ? 0 : 2)]; if (want && want !== cur) p.setPipeline(cur = want); }; p.setVertexBuffer(0, G.vb); p.setVertexBuffer(1, G.rooms); p.setIndexBuffer(G.ib, 'uint16'); let t = 0; for (const { id, s, d } of list) { const n = d > lod ? s.nFar : s.ni; if (!n) continue; pick(inSun(s.j)); p.drawIndexed(n, 1, id * W.MAXI, id * W.MAXV, id); t += n / 3; } for (const d of ds) { pick(inSun(d.j) || inSun(d.j - 1)); t += drawDoor(p, d); } for (const o of os) { pick(o.z > deck.hull[1] - 12.4); t += drawObject(p, o); } return t; };
  const depthPass = (view, pipe, list, ds, os, w, depthLoadOp = 'clear', more = null) => { const p = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: view.createView(), depthClearValue: 1, depthLoadOp, depthStoreOp: 'store' }, timestampWrites: w }); p.setPipeline(pipe); p.setBindGroup(0, G.bgDepth); drawRooms(p, list, ds, os); more?.(p); p.end(); };

  // Sun shadow in two layers. Everything at rest is drawn once and kept; while something moves, that picture is copied and only the moving things are drawn on top.
  if ((grid.sunDirty || grid.sunRooms) && settled() && (boot || st.frame & 1)) {
    const D = doors.filter(d => d.has && inSun(d.j)), O = live.filter(o => sunny(o.z + 1)), swings = d => d.t > 0 && d.t < 1, moves = o => o.k === 'robot' || o.k === 'gardener' || o.awake > 0 || o.t !== o.open;
    const key = D.filter(swings).map(d => d.k) + '|' + O.filter(o => moves(o) && o.k !== 'robot' && o.k !== 'gardener').map(o => o.id), full = grid.sunRooms || key !== G.sunKey, w = tw(7, 'Sun shadow'); grid.sunDirty = grid.sunRooms = false; G.sunKey = key;
    if (full) depthPass(G.sunBase, G.pSun, slots.map(s => ({ s, id: s.id })).filter(x => x.s.ready && !x.s.out && inSun(x.s.j)), D.filter(d => !swings(d)), O.filter(o => !moves(o)), w && { querySet: G.qs, beginningOfPassWriteIndex: 14 });
    enc.copyTextureToTexture({ texture: G.sunBase }, { texture: G.sun }, [2048, 256]);
    depthPass(G.sun, G.pSun, [], D.filter(swings), O.filter(moves), w && (full ? { querySet: G.qs, endOfPassWriteIndex: 15 } : w), 'load');
  }
  if (st.flash) { const k = fvp.join() + vis.map(v => v.id + ':' + v.s.i) + near.map(d => d.k + ':' + d.s) + things.map(o => [o.id, o.x.toFixed(3), o.y.toFixed(3), o.z.toFixed(3), o.t, (o.head || 0).toFixed(2)]) + bodiesNear(fp, FB.f); if (k !== G.lastFlash) { G.lastFlash = k; depthPass(G.flash, G.pFlash, vis, near, things, tw(0, 'Flashlight shadow'), 'clear', drawBodiesFlat); } }

  drawLampShades(enc);
  if (orbs.some(o => o.on && Math.hypot(...o.v) > .15)) stir(3); // moving light: keep history short
  // Background work shares one budget: it eases off when a frame ran late.
  const pace = boot || st.cost ? 1 : G.pace;
  const units = probeUnits(Math.max(4, Math.round(G.Qs.units * pace))); info.units = units.length; if (units.length) {
    units.forEach(([s, y], k) => unitsF.set([s.i * VR, y * 4 + (s.d - deck.d) * VY, s.j * VR, (s.turn[y] = (s.turn[y] + 1) % 4096) + Math.min(.999, Math.max(1 / (s.age[y]++ + 1), s.lamp.flicker || s.bot > st.frame ? .14 : .012))], k * 4)); q.writeBuffer(G.units, 0, unitsF, 0, units.length * 4);
    const p = enc.beginComputePass({ timestampWrites: tw(1, 'Light probes') }); p.setPipeline(st.bot && G.pProbeBot || G.pProbe); p.setBindGroup(0, G.bgCompute); p.setBindGroup(1, G.bgProbe); p.dispatchWorkgroups(VR / 4, units.length, VR / 4); p.end();
    units.forEach(([s, y], k) => { for (const [a, b] of [[G.sA, G.pA], [G.sB, G.pB]]) enc.copyTextureToTexture({ texture: a, origin: [0, k * 4, 0] }, { texture: b, origin: [mod(s.i, NX) * VR, mod(s.d, 3) * VY + y * 4, mod(s.j, NZ) * VR] }, [VR, 4, VR]); });
  }
  if (boot) panoStep(enc, G.Qs.tiles);
  { const p = enc.beginComputePass({ timestampWrites: tw(3, 'Fog') }); p.setPipeline(G.pFog); p.setBindGroup(0, G.bgCompute); p.setBindGroup(1, G.bgFog); p.dispatchWorkgroups(Math.ceil(G.Qs.fog[0] / 8), Math.ceil(G.Qs.fog[1] / 8)); p.end(); }
  if (!boot) {
    const scene = (P, group, color, z, w, lod, list = vis, ds = near, os = things, rect = null) => {
      const p = enc.beginRenderPass({ colorAttachments: [{ clearValue: [0, 0, 0, 1], loadOp: 'clear', ...color }], depthStencilAttachment: { view: z, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' }, timestampWrites: w }); p.setBindGroup(0, group); if (rect) { const a = Math.floor((rect[0] * .5 + .5) * rect[4]), b = Math.floor((.5 - rect[3] * .5) * rect[5]); p.setScissorRect(a, b, Math.max(1, Math.ceil((rect[2] * .5 + .5) * rect[4]) - a), Math.max(1, Math.ceil((.5 - rect[1] * .5) * rect[5]) - b)); } const main = z === G.vZ && P.count === 4;
      if (main && held) { p.setPipeline(G.pHeld); p.setVertexBuffer(0, G.vb); p.setVertexBuffer(1, G.rooms); p.setIndexBuffer(G.ib, 'uint16'); const [a, n] = G.meshes.props[held.mesh]; p.drawIndexed(n, 1, SLOTS * W.MAXI + a, SLOTS * W.MAXV, HELD); }   // nearest, so first
      if (P.depth) { p.setPipeline(P.depth); drawRooms(p, vis, near, things, lod); } const t = drawRooms(p, list, ds, os, lod, P.main);
      if (main) { drawBodies(p); drawLetters(p, vis); drawMarks(p, vis); drawTanks(p, vis); drawPanes(p, vis, glass); }
      orbs.forEach((o, k) => { if (o.on) { p.setPipeline(P.orb); p.draw(4, 1, 0, k); } }); if (!cam.inside) { p.setPipeline(P.sky); p.draw(3); } if (main) drawDebris(p); p.end(); return t;
    };
    if (mirror) scene(G.pMirror, G.bgMirror, { view: G.vMir, storeOp: 'store' }, G.vMz, tw(6, 'Floor mirror'), 5, ...flat);
    if (glass) scene(G.pMirror, G.bgRefl, { view: G.vRefl, storeOp: 'store' }, G.vReflZ, tw(8, 'Mirror'), .5, reflRooms, reflDoors, reflThings, [...glass.rect, G.reflT[0].width, G.reflT[0].height]);
    info.tris = scene(st.view && G.debug || G.P, G.bgScene, G.sc > 1 ? { view: G.vMS, resolveTarget: G.vCol, storeOp: 'discard' } : { view: G.vCol, storeOp: 'store' }, G.vZ, tw(4, 'Rooms')); info.draws = vis.length + near.length * 2 + things.length + 1 + orbs.filter(o => o.on).length;
    const full = (pipe, group, view, o = {}) => { const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: o.load || 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }], timestampWrites: o.tw }); p.setPipeline(pipe); p.setBindGroup(0, group); p.draw(3); p.end(); };
    const pw = (b, i) => G.hasTime ? { querySet: G.qs, [b]: i } : undefined; if (G.hasTime) used.push([5, 'Bloom and output']);
    full(G.pFirst, G.bFirst, G.vBl[0], { tw: pw('beginningOfPassWriteIndex', 10) }); for (let i = 0; i < 3; i++) full(G.pDown, G.bDown[i], G.vBl[i + 1]); for (let i = 0; i < 3; i++) full(G.pUp, G.bUp[i], G.vBl[2 - i], { load: 'load' });
    full(G.pFinal, G.bFinal, G.ctx.getCurrentTexture().createView(), { tw: pw('endOfPassWriteIndex', 11) });
  }
  const m = G.hasTime && G.qm.find(x => !x.busy); if (m) { enc.resolveQuerySet(G.qs, 0, 18, G.qr, 0); enc.copyBufferToBuffer(G.qr, 0, m.b, 0, 144); }
  q.submit([enc.finish()]);
  if (m) { m.busy = true; m.b.mapAsync(GPUMapMode.READ).then(() => { const T = new BigUint64Array(m.b.getMappedRange()); for (const k in info.gpu) info.gpu[k] *= .92; let sum = 0, rm = 0; if (st.bench?.gpu && st.bench.t > 0) st.bench.n++; for (const [n, name] of used) { const v = Number(T[n * 2 + 1] - T[n * 2]) / 1e6; if (v >= 0 && v < 500) sum += v; if (st.cost && (name === 'Rooms' || name === 'Floor mirror')) rm += v; if (st.bench?.gpu && st.bench.t > 0 && v >= 0 && v < 500) st.bench.gpu[name] = (st.bench.gpu[name] || 0) + v; if (v >= 0 && v < 500) info.gpu[name] = (info.gpu[name] ?? v) + v * .08; } if (st.cost) st.cost.rooms.push(rm); m.b.unmap(); m.busy = false; }, () => { }); }
}

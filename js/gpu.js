// GPU set-up: textures, pipelines, screen-sized targets.
import { makeLetters } from './letters.js';
import * as W from './world.js';
import * as S from './shaders.js';
import { settings } from './effects.js';
import { G, SLOTS, st } from './state.js';
import { MAXPARTS } from './objects.js';
import { makeBodies, LAYOUT as BODY } from './bodies.js';
import { MARKS } from './surfaces.js';
import { FX } from './config.js';
import { makeLampShades } from './lampshade.js';
const shaderSettings = () => ({ RELIEF: G.Qs.relief, FINE: +(G.Qs.fine > 0), SHINE: G.Qs.shine, SOFT: G.Qs.soft, SHADE: G.Qs.shade && G.Qs.shadeTaps });   // compiled in, so what is off costs nothing
const forCorners = vs => vs === 'vs' ? { SHADE: shaderSettings().SHADE } : {};   // the vertex stage takes its settings separately

const { VR, VY, NX, NZ, FR } = W;

// ============================================================ GPU set-up
const TU = globalThis.GPUTextureUsage, BU = globalThis.GPUBufferUsage;
const tex = (size, format, usage, o = {}) => G.dev.createTexture({ size, format, usage, ...o });
const buf = (size, usage) => G.dev.createBuffer({ size, usage });
const shader = async (label, code) => { const m = G.dev.createShaderModule({ label, code }), i = await m.getCompilationInfo?.(), e = i?.messages.filter(x => x.type === 'error'); if (e?.length) throw Error(`${label}: ${e.map(x => `${x.lineNum}: ${x.message}`).join('; ')}`); return m; };

export async function setup(progress) {
  G.Qs = settings(G.qn); const TB = TU.TEXTURE_BINDING, SB = TU.STORAGE_BINDING, CD = TU.COPY_DST, RA = TU.RENDER_ATTACHMENT, D3 = { dimension: '3d' };
  G.ub = buf(5600, BU.UNIFORM | BU.COPY_DST); G.ubM = buf(5600, BU.UNIFORM | BU.COPY_DST); G.units = buf(1024, BU.UNIFORM | BU.COPY_DST); G.panoU = buf(1056, BU.UNIFORM | BU.COPY_DST); G.postU = buf(16, BU.UNIFORM | BU.COPY_DST);
  G.meshes = W.instancedMeshes(); G.vb = buf(SLOTS * W.MAXV * W.STRIDE + G.meshes.vb.byteLength, BU.VERTEX | BU.COPY_DST); G.ib = buf(SLOTS * W.MAXI * 2 + G.meshes.ib.byteLength, BU.INDEX | BU.COPY_DST); G.rooms = buf((SLOTS * 5 + MAXPARTS + 1) * W.INST * 4, BU.VERTEX | BU.COPY_DST); 
  G.dev.queue.writeBuffer(G.vb, SLOTS * W.MAXV * W.STRIDE, G.meshes.vb); G.dev.queue.writeBuffer(G.ib, SLOTS * W.MAXI * 2, G.meshes.ib);
  const g3 = [NX * VR, VY * 3, NZ * VR];      // three decks: yours, the one above and the one below
  G.vox = tex(g3, 'rgba8unorm', TB | CD, D3); G.pA = tex(g3, 'rgba16float', TB | CD, D3); G.pB = tex(g3, 'rgba16float', TB | CD, D3);
  G.sA = tex([VR, G.Qs.units * 4, VR], 'rgba16float', SB | TU.COPY_SRC, D3); G.sB = tex([VR, G.Qs.units * 4, VR], 'rgba16float', SB | TU.COPY_SRC, D3);
  G.field = tex([NX * FR, NZ * FR, 3], 'rgba8unorm', TB | CD); G.fog = tex(G.Qs.fog, 'rgba8unorm', TB | SB, D3); G.fog0 = tex([1, 1, 1], 'rgba16float', TB, D3); G.far = tex([W.FARW, W.FARH], 'rgba8unorm', TB | CD); G.mir0 = tex([1, 1], 'rgb10a2unorm', TB);
  G.sun = tex([2048, 256], 'depth16unorm', TB | RA | CD); G.sunBase = tex([2048, 256], 'depth16unorm', RA | TU.COPY_SRC); G.flash = tex([G.Qs.flash, G.Qs.flash], 'depth16unorm', TB | RA);
  G.pano = tex(G.Qs.pano, 'rgba16float', TB | SB);
  const mips = Math.log2(G.Qs.mat) + 1; G.mA = tex([G.Qs.mat, G.Qs.mat, 10], 'rgba8unorm', TB | SB, { mipLevelCount: mips }); G.mN = tex([G.Qs.mat, G.Qs.mat, 9], 'rgba8unorm', TB | SB, { mipLevelCount: mips });
  const FN = G.Qs.fine || 1, fMips = Math.log2(FN) + 1; G.mF = tex([FN, FN, G.Qs.fine ? 8 : 1], 'rgba8unorm', TB | SB, { mipLevelCount: fMips });

  const vtx = [{ arrayStride: W.STRIDE, attributes: [{ shaderLocation: 0, offset: 0, format: 'snorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm8x4' }, { shaderLocation: 2, offset: 12, format: 'unorm8x4' }, { shaderLocation: 3, offset: 16, format: 'snorm16x2' }] }, { arrayStride: W.INST * 4, stepMode: 'instance', attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }, { shaderLocation: 5, offset: 16, format: 'float32x4' }, { shaderLocation: 6, offset: 32, format: 'unorm8x4' }] }];
  makeLampShades(vtx);

  // One bind group with everything a scene shader can read.
  const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE, fc = F | C;
  const t = (viewDimension = '2d', sampleType = 'float') => ({ texture: { viewDimension, sampleType } }), smp = type => ({ sampler: { type } });
  const defs = [{ buffer: {} }, smp('filtering'), smp('filtering'), smp('filtering'), smp('comparison'), t('3d'), t('3d'), t('3d'), t('2d-array'), t('2d-array'), t('2d-array'), t('2d', 'depth'), t('2d', 'depth'), t('3d'), t(), t(), t(), smp('filtering'), t('2d-array'), t('2d-array', 'depth')];
  // Vertex shaders may read the uniforms only. With textures here too, all geometry waits for the light update: +0.7 ms on a Mali-G52, even unused.
  const sceneL = G.dev.createBindGroupLayout({ entries: defs.map((d, binding) => ({ binding, visibility: binding ? fc : V | fc, ...d })) });
  const depthL = G.dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: V, buffer: {} }] });
  const L = 'linear';
  const matS = maxAnisotropy => G.dev.createSampler({ magFilter: L, minFilter: L, mipmapFilter: L, addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy }), sMat = matS(G.Qs.aniso), sMat1 = matS(1), sGrid = G.dev.createSampler({ magFilter: L, minFilter: L, addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
  G.sLin = G.dev.createSampler({ magFilter: L, minFilter: L }); const sLinW = G.dev.createSampler({ magFilter: L, minFilter: L, mipmapFilter: L, addressModeU: 'repeat', addressModeV: 'repeat' }); const sCmp = G.dev.createSampler({ magFilter: L, minFilter: L, compare: 'less-equal' });
  const scene = (fog, ub = G.ub, mirror = G.mir0.createView(), mat = sMat) => G.dev.createBindGroup({ layout: sceneL, entries: [{ buffer: ub }, mat, sGrid, G.sLin, sCmp, G.vox.createView(), G.pA.createView(), G.pB.createView(), G.mA.createView(), G.mN.createView(), G.field.createView({ dimension: '2d-array' }), G.sun.createView(), G.flash.createView(), fog.createView(), G.pano.createView(), mirror, G.far.createView(), sLinW, G.mF.createView({ dimension: '2d-array' }), G.lampS.createView({ dimension: '2d-array' })].map((resource, binding) => ({ binding, resource })) });
  G.makeScene = (v, plain) => scene(G.fog, G.ub, v, plain ? sMat1 : sMat); G.bgMirror = scene(G.fog0, G.ubM); G.makeRefl = ub => scene(G.fog0, ub); G.bgCompute = scene(G.fog0); G.bgDepth = G.dev.createBindGroup({ layout: depthL, entries: [{ binding: 0, resource: { buffer: G.ub } }] });

  const [mScene, mDepth, mProbe, mFog, mPano, mMat, mMip, mPost] = await Promise.all([['scene', S.half(G.half) + S.SCENE], ['depth', S.DEPTH], ['probes', S.PROBES], ['fog', S.FOG], ['pano', S.PANO], ['materials', S.MATERIALS], ['mips', S.MIPS], ['post', S.half(G.half ? 1 : 0) + S.POST]].map(a => shader(...a)));
  progress(.15); let done = 0; const step = p => p.then(x => (progress(.15 + .45 * ++done / 13), x));
  const pl = (...bindGroupLayouts) => G.dev.createPipelineLayout({ bindGroupLayouts }), HDR = 'rgb10a2unorm', sl = pl(sceneL), dl = pl(depthL);
  const draw = (vs, fs, buffers, depthWriteEnabled, depthCompare, cullMode, count, OFF = 0) => G.dev.createRenderPipelineAsync({ layout: sl, vertex: { module: mScene, entryPoint: vs, buffers, constants: forCorners(vs) }, fragment: { module: mScene, entryPoint: fs, targets: [{ format: HDR }], constants: fs === 'fs' ? { ...shaderSettings(), OFF } : fs === 'fsSky' ? { OFF } : {} }, primitive: { topology: fs === 'fsOrb' ? 'triangle-strip' : 'triangle-list', cullMode }, depthStencil: { format: 'depth24plus', depthWriteEnabled, depthCompare }, multisample: { count } });
  // One room shader per need: index 1 = no flashlight, 2 = no sun, 3 = neither. Identical variants are shared.
  const cache = new Map(), once = (k, f) => cache.get(k) ?? cache.set(k, f()).get(k);
  G.build = async (count, off, kind = '') => {
    const mirror = kind === 'mirror', base = kind === 'debug' ? off : off | 512, room = o => once(`room${count},${o},${mirror}`, () => draw('vs', mirror ? 'fsMirror' : 'fs', vtx, true, 'less-equal', mirror ? 'front' : 'back', count, o));
    const [a, b, c, d, sky, orb] = await Promise.all([room(base), ...[16, 256, 272].map(o => room(mirror ? base : base | o)), once(`sky${count},${off & 128}`, () => draw('vsSky', 'fsSky', [], false, 'less-equal', 'none', count, off & 128)), once(`orb${count}`, () => draw('vsOrb', 'fsOrb', [], true, 'less', 'none', count))]); return { main: [a, b, c, d], sky, orb, count, off };
  };
  G.buildDepth = () => G.dev.createRenderPipelineAsync({ layout: sl, vertex: { module: mScene, entryPoint: 'vs', buffers: vtx }, fragment: { module: mScene, entryPoint: 'fsNone', targets: [{ format: HDR, writeMask: 0 }] }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: 4 } });
  const shadow = (entryPoint, cullMode, depthBias) => step(G.dev.createRenderPipelineAsync({ layout: dl, vertex: { module: mDepth, entryPoint, buffers: vtx }, primitive: { cullMode }, depthStencil: { format: 'depth16unorm', depthWriteEnabled: true, depthCompare: 'less', depthBias, depthBiasSlopeScale: 2 } }));
  G.pBodyFlash = null; { const dev = G.dev; dev.createRenderPipelineAsync({ layout: dl, vertex: { module: mDepth, entryPoint: 'vsFlashBody', buffers: BODY }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth16unorm', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 } }).then(p => { if (G.dev === dev) G.pBodyFlash = p; }, e => console.error(e.message)); }
  const comp = (module, layout = 'auto', constants = {}, entryPoint = 'main') => step(G.dev.createComputePipelineAsync({ layout, compute: { module, entryPoint, constants } }));
  const post = (entryPoint, format, blend) => step(G.dev.createRenderPipelineAsync({ layout: 'auto', vertex: { module: mPost, entryPoint: 'vs' }, fragment: { module: mPost, entryPoint, targets: [{ format, blend }] } }));
  const st3 = (n, extra = [], format = 'rgba16float') => G.dev.createBindGroupLayout({ entries: [...Array(n).keys()].map(binding => ({ binding, visibility: C, storageTexture: { format, viewDimension: '3d' } })).concat(extra) });
  const probeL = st3(2, [{ binding: 2, visibility: C, buffer: {} }]), fogL = st3(1, [], 'rgba8unorm'), one = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  let pHigh, pClose; [G.full, G.pMirror, G.pFlash, G.pSun, G.pProbe, G.pFog, G.pPano, pHigh, G.pMat, G.pMip, G.pFirst, G.pDown, G.pUp, G.pFinal] = await Promise.all([
    step(G.build(4, 0)), step(G.build(1, 0, 'mirror')),
    shadow('vsFlash', 'none', 2), shadow('vsSun', 'none', 2), comp(mProbe, pl(sceneL, probeL), { RAYS: G.Qs.rays }), comp(mFog, pl(sceneL, fogL)), comp(mPano), comp(mMat, 'auto', {}, 'heights'), comp(mMat), comp(mMip),
    post('first', 'rgba16float'), post('down', 'rgba16float'), post('upp', 'rgba16float', { color: one, alpha: one }), post('outp', G.fmt)]); G.P = G.full; G.debug = null; G.pProbeBot = null;
  if (G.Qs.fine) pClose = await Promise.all(['closeHeights', 'closeUp'].map(e => G.dev.createComputePipelineAsync({ layout: 'auto', compute: { module: mMat, entryPoint: e } })));
  G.pText = null; { const d = G.dev; makeLetters(sceneL, mScene).then(p => { if (d === G.dev) G.pText = p; }, e => console.error(e.message)); }
  G.pMark = G.pBits = G.pHeld = G.pPane = G.pTank = G.pBody = G.pShade = null; hits(mScene, vtx, sl, sceneL).catch(e => console.error(e.message));
  { const dev = G.dev; dev.createComputePipelineAsync({ layout: pl(sceneL, probeL), compute: { module: mProbe, entryPoint: 'main', constants: { RAYS: G.Qs.rays, BOTS: 1 } } }).then(p => { if (G.dev === dev) G.pProbeBot = p; }).catch(e => console.error(e.message)); } // start-up does not wait for it
  const bg = (p, i, ...r) => G.dev.createBindGroup({ layout: p.getBindGroupLayout ? p.getBindGroupLayout(i) : p, entries: r.map((resource, binding) => ({ binding, resource })) }); G.bg = bg;
  G.bgProbe = bg(probeL, 0, G.sA.createView(), G.sB.createView(), { buffer: G.units }); G.bgFog = bg(fogL, 0, G.fog.createView()); G.bgPano = bg(G.pPano, 0, { buffer: G.panoU }, G.pano.createView());

  // Materials: written once by compute, then thrown nowhere: no image is ever downloaded.
  const enc = G.dev.createCommandEncoder(), p = enc.beginComputePass(), m1 = (x, l) => x.createView({ dimension: '2d-array', baseMipLevel: l, mipLevelCount: 1 });
  const n8 = G.Qs.mat / 8, high = tex([G.Qs.mat, G.Qs.mat, 10], 'r32float', TB | SB), set = (p, o) => G.dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: Object.entries(o).map(([k, resource]) => ({ binding: +k, resource })) });
  p.setPipeline(pHigh); p.setBindGroup(0, set(pHigh, { 3: high.createView() })); p.dispatchWorkgroups(n8, n8, 10); p.setPipeline(G.pMat); p.setBindGroup(0, set(G.pMat, { 0: m1(G.mA, 0), 1: m1(G.mN, 0), 2: high.createView() })); p.dispatchWorkgroups(n8, n8, 10); p.setPipeline(G.pMip);
  for (const x of [G.mA, G.mN]) for (let l = 1; l < mips; l++) { const n = Math.ceil((G.Qs.mat >> l) / 8); p.setBindGroup(0, bg(G.pMip, 0, m1(x, l - 1), m1(x, l))); p.dispatchWorkgroups(n, n, x.depthOrArrayLayers); }
  if (G.Qs.fine) { // the close-up pictures. The scene never waits for them
    const n = FN / 8, tall = tex([FN, FN, 8], 'r32float', TB | SB); p.setPipeline(pClose[0]); p.setBindGroup(0, set(pClose[0], { 3: tall.createView() })); p.dispatchWorkgroups(n, n, 8); p.setPipeline(pClose[1]); p.setBindGroup(0, set(pClose[1], { 0: m1(G.mF, 0), 2: tall.createView() })); p.dispatchWorkgroups(n, n, 8);
    p.setPipeline(G.pMip); for (let l = 1; l < fMips; l++) { const k = Math.ceil((FN >> l) / 8); p.setBindGroup(0, bg(G.pMip, 0, m1(G.mF, l - 1), m1(G.mF, l))); p.dispatchWorkgroups(k, k, 8); } }
  p.end(); G.dev.queue.submit([enc.finish()]); high.destroy();

  if (G.hasTime) { G.qs = G.dev.createQuerySet({ type: 'timestamp', count: 18 }); G.qr = buf(256, BU.QUERY_RESOLVE | BU.COPY_SRC); G.qm = [0, 1, 2].map(() => ({ b: buf(144, BU.COPY_DST | BU.MAP_READ), busy: false })); }
}

// Everything hits need. Start-up does not wait for it, and a scene without marks, pieces or a tool never touches it.
async function hits(module, vtx, layout, sceneL) {
  const dev = G.dev, F = GPUShaderStage.FRAGMENT, N = 128, mips = 8, add = 'add', depth = { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' }, multisample = { count: 4 };
  G.tanks = buf(6 * 48, BU.VERTEX | BU.COPY_DST); G.panes = buf(FX.panes * FX.paneVerts * 64, BU.VERTEX | BU.COPY_DST); const paneL = G.paneL = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, texture: {} }, { binding: 1, visibility: F, sampler: {} }] });
  G.ubR = buf(5600, BU.UNIFORM | BU.COPY_DST); G.bgRefl = G.makeRefl(G.ubR); G.reflKey = ''; G.bgPane = dev.createBindGroup({ layout: paneL, entries: [{ binding: 0, resource: G.mir0.createView() }, { binding: 1, resource: G.sLin }] });
  G.fish = buf(768, BU.UNIFORM | BU.COPY_DST); const tankT = tex([256, 256, 4], 'rgba8unorm', TU.TEXTURE_BINDING | TU.STORAGE_BINDING, { mipLevelCount: 7 }), tankL = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, texture: { viewDimension: '2d-array' } }, { binding: 1, visibility: F, sampler: {} }, { binding: 2, visibility: F, buffer: {} }] });
  G.bgTank = dev.createBindGroup({ layout: tankL, entries: [{ binding: 0, resource: tankT.createView({ dimension: '2d-array' }) }, { binding: 1, resource: dev.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) }, { binding: 2, resource: { buffer: G.fish } }] });
  G.markV = buf(FX.marks * FX.verts * 36, BU.VERTEX | BU.COPY_DST); G.bits = buf(FX.bits * 48, BU.VERTEX | BU.COPY_DST);
  const t = tex([N, N, MARKS.length], 'rgba8unorm', TU.TEXTURE_BINDING | TU.STORAGE_BINDING, { mipLevelCount: mips }), view = (l, x = t) => x.createView({ dimension: '2d-array', baseMipLevel: l, mipLevelCount: 1 }), markL = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, texture: { viewDimension: '2d-array' } }, { binding: 1, visibility: F, sampler: {} }] });
  G.bgMark = dev.createBindGroup({ layout: markL, entries: [{ binding: 0, resource: t.createView({ dimension: '2d-array' }) }, { binding: 1, resource: G.sLinM = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }) }] });
  const f32 = (stepMode, arrayStride, ...a) => { let offset = 0; return [{ arrayStride, stepMode, attributes: a.map((format, shaderLocation) => { const r = { shaderLocation, offset, format }; offset += format === 'unorm8x4' ? 4 : +format.slice(-1) * 4; return r; }) }]; };
  const pipe = (vs, fs, l, buffers, blend, o = {}) => dev.createRenderPipelineAsync({ layout: l, vertex: { module, entryPoint: vs, buffers, constants: forCorners(vs) }, fragment: { module, entryPoint: fs, targets: [{ format: 'rgb10a2unorm', blend: blend ? { color: { operation: add, ...blend }, alpha: { operation: add, srcFactor: 'zero', dstFactor: 'one' } } : undefined }], constants: fs === 'fs' ? { ...shaderSettings(), OFF: 512 } : fs === 'fsTank' ? { Q: G.Qs.Q } : {} }, primitive: { topology: vs === 'vsBit' || vs === 'vsTank' ? 'triangle-strip' : 'triangle-list', cullMode: o.cull || 'none' }, depthStencil: { ...depth, ...o.depth }, multisample });
  const paint = await Promise.all([['marks', S.MARKART, t, N, MARKS.length, mips], ['tanks', S.TANKART, tankT, 256, 4, 7]].map(async ([name, code, ...r]) => [await dev.createComputePipelineAsync({ layout: 'auto', compute: { module: await shader(name, code), entryPoint: 'main' } }), ...r])); if (dev !== G.dev) return;
  const enc = dev.createCommandEncoder(), p = enc.beginComputePass(), group = (q, ...r) => dev.createBindGroup({ layout: q.getBindGroupLayout(0), entries: r.map((resource, binding) => ({ binding, resource })) });
  for (const [pipe, x, size, layers, levels] of paint) { p.setPipeline(pipe); p.setBindGroup(0, group(pipe, view(0, x))); p.dispatchWorkgroups(size / 8, size / 8, layers); p.setPipeline(G.pMip); for (let l = 1; l < levels; l++) { p.setBindGroup(0, group(G.pMip, view(l - 1, x), view(l, x))); const n = Math.ceil((size >> l) / 8); p.dispatchWorkgroups(n, n, layers); } } p.end(); dev.queue.submit([enc.finish()]);
  makeBodies(buf, BU);
  const [a, b, c, e, f, g, h] = await Promise.all([
    pipe('vsMark', 'fsMark', dev.createPipelineLayout({ bindGroupLayouts: [sceneL, markL] }), f32('vertex', 36, 'float32x3', 'float32x3', 'float32x3'), { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, { depth: { depthBias: -2, depthBiasSlopeScale: -1 } }),
    pipe('vsBit', 'fsBit', layout, f32('instance', 48, 'float32x4', 'float32x4', 'unorm8x4', 'float32x3'), { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }),
    pipe('vsHeld', 'fs', layout, vtx, null, { cull: 'back', depth: { depthWriteEnabled: true } }),
    pipe('vsPane', 'fsPane', dev.createPipelineLayout({ bindGroupLayouts: [sceneL, paneL] }), f32('vertex', 64, 'float32x4', 'float32x4', 'float32x4', 'float32x4'), { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, { depth: { depthWriteEnabled: true } }),
    pipe('vsTank', 'fsTank', dev.createPipelineLayout({ bindGroupLayouts: [sceneL, tankL] }), f32('instance', 48, 'float32x4', 'float32x4', 'float32x4'), null, { depth: { depthWriteEnabled: true } }),
    pipe('vsBody', 'fsBody', layout, BODY, null, { cull: 'back', depth: { depthWriteEnabled: true } }),
    pipe('vsBody', 'fsShade', layout, BODY, { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' }, { depth: { depthBias: -2, depthBiasSlopeScale: -1 } })]);
  if (dev === G.dev) { G.pMark = a; G.pBits = b; G.pHeld = c; G.pPane = e; G.pTank = f; G.pBody = g; G.pShade = h; }
}

// The picture a mirror shows. Made when a mirror first comes into view, let go when none has been for a while.
export function reflTarget(on) {
  const w = Math.ceil(G.w * G.Qs.glass), h = Math.ceil(G.h * G.Qs.glass), key = on ? w + 'x' + h : ''; if (on) G.reflUsed = st.frame; else if (!G.reflKey || st.frame - G.reflUsed < 600) return; if (key === G.reflKey) return; G.reflKey = key; for (const t of G.reflT || []) t.destroy(); G.reflT = null; let v = G.mir0.createView();
  if (on) { G.reflT = [tex([w, h], 'rgb10a2unorm', TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING), tex([w, h], 'depth24plus', TU.RENDER_ATTACHMENT | (TU.TRANSIENT_ATTACHMENT || 0))]; v = G.vRefl = G.reflT[0].createView(); G.vReflZ = G.reflT[1].createView(); }
  G.bgPane = G.dev.createBindGroup({ layout: G.paneL, entries: [{ binding: 0, resource: v }, { binding: 1, resource: G.sLin }] });
}

// Screen-sized targets. MSAA colour and depth never leave tile memory where the browser supports it.
export function resize() {
  const r = G.canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2.5), cw = Math.max(16, Math.round(r.width * dpr)), ch = Math.max(16, Math.round(r.height * dpr));
  if (G.canvas.width !== cw || G.canvas.height !== ch) { G.canvas.width = cw; G.canvas.height = ch; }
  const k = Math.min(1, Math.sqrt(G.Qs.pixels / (cw * ch))) * st.scale, w = Math.max(16, Math.round(cw * k / 8) * 8), h = Math.max(16, Math.round(ch * k / 8) * 8); if (G.w === w && G.h === h && G.sc === G.P.count && G.plain === !!G.P.plain) return; G.plain = !!G.P.plain; G.sc = G.P.count;
  for (const x of G.targets || []) x.destroy(); G.w = w; G.h = h; const T = TU.TRANSIENT_ATTACHMENT || 0, RA = TU.RENDER_ATTACHMENT, TB = TU.TEXTURE_BINDING;
  const n = G.sc, mw = Math.ceil(w * G.Qs.mirror), mh = Math.ceil(h * G.Qs.mirror), ms = tex([w, h], 'rgb10a2unorm', RA | T, { sampleCount: n }), z = tex([w, h], 'depth24plus', RA | T, { sampleCount: n }), mir = tex([mw, mh], 'rgb10a2unorm', RA | TB), mz = tex([mw, mh], 'depth24plus', RA | T), col = tex([w, h], 'rgb10a2unorm', RA | TB), bl = [4, 8, 16, 32].map(d => tex([Math.ceil(w / d), Math.ceil(h / d)], 'rgba16float', RA | TB));
  G.targets = [ms, z, col, mir, mz, ...bl]; G.vMir = mir.createView(); G.vMz = mz.createView(); G.bgScene = G.makeScene(G.vMir, G.plain); G.vMS = ms.createView(); G.vZ = z.createView(); G.vCol = col.createView(); G.vBl = bl.map(b => b.createView());
  const s = G.sLin, half = (p, v) => G.dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: s }, { binding: 1, resource: v }] });
  G.bFirst = half(G.pFirst, G.vCol); G.bDown = [0, 1, 2].map(i => half(G.pDown, G.vBl[i])); G.bUp = [3, 2, 1].map(i => half(G.pUp, G.vBl[i])); G.bFinal = G.bg(G.pFinal, 0, s, G.vCol, G.vBl[0], { buffer: G.postU });
}

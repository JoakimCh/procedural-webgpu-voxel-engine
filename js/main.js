import * as W from './world.js';
import * as S from './shaders.js';

// ============================================================ tuning: everything worth optimising is here
const BUILD = 5; // raise with every published version, so pasted results say what they measured
const QUALITY = {
  //      pixels = render cap; mirror = floor reflection scale; units = probe blocks/frame (2304 probes each); rays = bounce rays/probe; tiles = far-view tiles/frame
  low:    { Q: 0, pixels: .75e6, minScale: .5, mat: 512,  aniso: 2, units: 6,  rays: 4, fog: [40, 24, 24], refl: 16, mirror: .34, flash: 512,  pano: [2048, 1024], tiles: 3 },
  medium: { Q: 1, pixels: 1.5e6, minScale: .55, mat: 512, aniso: 2, units: 14, rays: 5, fog: [56, 32, 32], refl: 20, mirror: .4,  flash: 1024, pano: [2048, 1024], tiles: 4 },
  high:   { Q: 2, pixels: 3.2e6, minScale: .6, mat: 1024, aniso: 4, units: 28, rays: 6, fog: [80, 48, 40], refl: 28, mirror: .5,  flash: 1024, pano: [3072, 1536], tiles: 8 },
};
const { RS, VR, VY, NX, NZ, FR } = W, SLOTS = NX * NZ, EYE = 1.9, VIEWS = ['Final', 'Light', 'Normals', 'Colour', 'Voxels'];
const $ = id => document.getElementById(id), mod = (a, n) => ((a % n) + n) % n, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { } } };

// ============================================================ maths
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
function basis(yaw, pitch) { const c = Math.cos(pitch), f = [Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c], r = [Math.cos(yaw), 0, Math.sin(yaw)]; return { f, r, u: cross(r, f) }; }
function viewProj({ f, r, u }, e, tx, ty, n, z) { // column-major, depth 0..1
  const A = z / (n - z), B = n * z / (n - z), v = [r, u, f.map(x => -x)], m = new Float32Array(16);
  for (let c = 0; c < 4; c++) { const g = v.map(a => c < 3 ? a[c] : -dot(a, e)); m[c * 4] = g[0] / tx; m[c * 4 + 1] = g[1] / ty; m[c * 4 + 2] = g[2] * A + (c === 3 ? B : 0); m[c * 4 + 3] = -g[2]; }
  return m;
}

// ============================================================ engine state
let dev, canvas, ctx, fmt, qn, Qs, hasTime = false;
const cam = { x: 0, y: EYE, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0 }, input = { mx: 0, mz: 0 }, keys = {};
const st = { flash: false, lamps: 1, lampT: 1, view: 0, tour: true, scale: 1, t: 0, frame: 0, bench: null, run: false };
const orbs = [0, 1, 2, 3].map(() => ({ on: 0, p: [0, 0, 0], v: [0, 0, 0], c: [0, 0, 0] })); let orbN = 0;
const slots = Array.from({ length: SLOTS }, () => ({ i: 1e9, j: 0, ready: false, ni: 0, vox: null, lamp: null, age: [0, 0, 0, 0] }));
let i0 = 1e9, sunDirty = true;
const G = {}; // GPU objects

const slotOf = (i, j) => slots[mod(i, NX) + j * NX];
function solid(x, y, z) {
  const vx = Math.floor(x * 4), vy = Math.floor(y * 4), vz = Math.floor(z * 4); if (vz < 0 || vz >= NZ * VR || vy < 0 || vy >= VY) return true;
  const i = Math.floor(vx / VR), j = Math.floor(vz / VR), s = slotOf(i, j); return s.i !== i || !s.ready || s.vox[((vx - i * VR) + VR * (vy + VY * (vz - j * VR))) * 4 + 3] > 127;
}

// ============================================================ streaming rooms
let worker = null, inbox = []; const pending = new Set();
function startWorker() {
  try {
    worker = new Worker(new URL('./world.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => inbox.push(e.data);
    worker.onerror = () => { worker = null; const p = [...pending]; pending.clear(); p.forEach(k => request(...k.split(',').map(Number))); };
  } catch { worker = null; }
}
function request(i, j) {
  const k = i + ',' + j; if (pending.has(k)) return; pending.add(k);
  if (worker) worker.postMessage({ i, j }); else setTimeout(() => inbox.push(W.genRoom(i, j)), 0);
}
function stream(max) {
  const n = Math.floor(cam.x / RS) - 3;
  if (n !== i0) { i0 = n; sunDirty = true; dev.queue.writeTexture({ texture: G.far }, W.farTable(n), { bytesPerRow: W.FARN * 4 }, [W.FARN, NZ * 5]); for (let i = n; i < n + NX; i++) for (let j = 0; j < NZ; j++) { const s = slotOf(i, j); if (s.i !== i) { s.i = i; s.j = j; s.ready = false; request(i, j); } } }
  while (max-- > 0 && inbox.length) {
    const r = inbox.shift(), id = mod(r.i, NX) + r.j * NX, s = slots[id], q = dev.queue; pending.delete(r.i + ',' + r.j); if (s.i !== r.i) continue;
    q.writeBuffer(G.vb, id * W.MAXV * W.STRIDE, r.vb); q.writeBuffer(G.ib, id * W.MAXI * 2, r.ib);
    q.writeTexture({ texture: G.vox, origin: [mod(r.i, NX) * VR, 0, r.j * VR] }, r.vox, { bytesPerRow: VR * 4, rowsPerImage: VY }, [VR, VY, VR]);
    q.writeTexture({ texture: G.field, origin: [mod(r.i, NX) * FR, r.j * FR] }, r.field, { bytesPerRow: FR * 4 }, [FR, FR]);
    s.ready = true; s.ni = r.ni; s.nFar = r.nFar; s.wet = r.wet; s.gloss = r.gloss; s.vox = new Uint8Array(r.vox); s.lamp = r.lamp; s.age = [0, 0, 0, 0]; if (r.j > 1) sunDirty = true;
  }
}

// ============================================================ portal culling: only rooms seen through a chain of open doorways
const vis = [];
function cull(vp) {
  vis.length = 0; const ci = Math.floor(cam.x / RS), cj = clamp(Math.floor(cam.z / RS), 0, NZ - 1), seen = new Set(), path = [];
  const rectOf = (ax, pl, a, b, y0, y1) => { // clip the doorway to the near plane, then take its screen rectangle
    let P = [[a, y0], [b, y0], [b, y1], [a, y1]].map(([s, y]) => { const x = ax ? s : pl, z = ax ? pl : s; return [vp[0] * x + vp[4] * y + vp[8] * z + vp[12], vp[1] * x + vp[5] * y + vp[9] * z + vp[13], vp[3] * x + vp[7] * y + vp[11] * z + vp[15]]; });
    const o = []; P.forEach((p, k) => { const q = P[(k + 1) % 4], pi = p[2] > .05, qi = q[2] > .05; if (pi) o.push(p); if (pi !== qi) { const t = (.05 - p[2]) / (q[2] - p[2]); o.push(p.map((v, e) => v + (q[e] - v) * t)); } });
    if (!o.length) return null; const r = [9, 9, -9, -9]; for (const [x, y, w] of o) { r[0] = Math.min(r[0], x / w); r[1] = Math.min(r[1], y / w); r[2] = Math.max(r[2], x / w); r[3] = Math.max(r[3], y / w); } return r;
  };
  const go = (i, j, r, depth) => {
    const k = i + j * 1e5; if (i < i0 || i >= i0 + NX || j < 0 || j >= NZ || path.includes(k)) return;
    if (!seen.has(k)) { seen.add(k); if (slotOf(i, j).ready) vis.push({ id: mod(i, NX) + j * NX, s: slotOf(i, j) }); } if (depth > 7) return;
    path.push(k);
    for (const [ax, di, type, pl] of [[0, -1, W.edgeX(i, j), i * RS], [0, 1, W.edgeX(i + 1, j), i * RS + RS], [1, -1, W.edgeZ(i, j), j * RS], [1, 1, W.edgeZ(i, j + 1), j * RS + RS]]) {
      if (type !== W.DOOR && type !== W.ARCH) continue; const o = W.OPEN[type], base = (ax ? i : j) * RS, inside = Math.abs((ax ? cam.z : cam.x) - pl - .12) < .45 && depth === 0;
      const q = inside ? r : rectOf(ax, pl, base + o[0], base + o[1], o[2], o[3]); if (!q) continue;
      const c = [Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]; if (c[0] < c[2] && c[1] < c[3]) go(ax ? i : i + di, ax ? j + di : j, c, depth + 1);
    }
    path.pop();
  };
  go(ci, cj, [-1, -1, 1, 1], 0);
  for (const v of vis) { const x = v.s.i * RS + 3, z = v.s.j * RS + 3; v.d = Math.hypot(Math.max(Math.abs(cam.x - x) - 3, 0), Math.max(Math.abs(cam.z - z) - 3, 0)); }
  vis.sort((a, b) => a.d - b.d); // nearest first, so walls hide what is behind them before it is shaded
}

// ============================================================ GPU set-up
const TU = globalThis.GPUTextureUsage, BU = globalThis.GPUBufferUsage;
const tex = (size, format, usage, o = {}) => dev.createTexture({ size, format, usage, ...o });
const buf = (size, usage) => dev.createBuffer({ size, usage });
const shader = async (label, code) => { const m = dev.createShaderModule({ label, code }), i = await m.getCompilationInfo?.(), e = i?.messages.filter(x => x.type === 'error'); if (e?.length) throw Error(`${label}: ${e.map(x => `${x.lineNum}: ${x.message}`).join('; ')}`); return m; };

async function setup(progress) {
  Qs = QUALITY[qn]; const TB = TU.TEXTURE_BINDING, SB = TU.STORAGE_BINDING, CD = TU.COPY_DST, RA = TU.RENDER_ATTACHMENT, D3 = { dimension: '3d' };
  G.ub = buf(2400, BU.UNIFORM | BU.COPY_DST); G.ubM = buf(2400, BU.UNIFORM | BU.COPY_DST); G.units = buf(1024, BU.UNIFORM | BU.COPY_DST); G.panoU = buf(1056, BU.UNIFORM | BU.COPY_DST); G.postU = buf(16, BU.UNIFORM | BU.COPY_DST);
  G.vb = buf(SLOTS * W.MAXV * W.STRIDE, BU.VERTEX | BU.COPY_DST); G.ib = buf(SLOTS * W.MAXI * 2, BU.INDEX | BU.COPY_DST); G.rooms = buf(SLOTS * 16, BU.VERTEX | BU.COPY_DST);
  const g3 = [NX * VR, VY, NZ * VR];
  G.vox = tex(g3, 'rgba8unorm', TB | CD, D3); G.pA = tex(g3, 'rgba16float', TB | CD, D3); G.pB = tex(g3, 'rgba16float', TB | CD, D3);
  G.sA = tex([VR, Qs.units * 4, VR], 'rgba16float', SB | TU.COPY_SRC, D3); G.sB = tex([VR, Qs.units * 4, VR], 'rgba16float', SB | TU.COPY_SRC, D3);
  G.field = tex([NX * FR, NZ * FR], 'rgba8unorm', TB | CD); G.fog = tex(Qs.fog, 'rgba8unorm', TB | SB, D3); G.fog0 = tex([1, 1, 1], 'rgba16float', TB, D3); G.far = tex([W.FARN, NZ * 5], 'rgba8unorm', TB | CD); G.mir0 = tex([1, 1], 'rgb10a2unorm', TB);
  G.sun = tex([2048, 256], 'depth16unorm', TB | RA); G.flash = tex([Qs.flash, Qs.flash], 'depth16unorm', TB | RA);
  G.pano = [0, 1].map(() => tex(Qs.pano, 'rgba16float', TB | SB));
  const mips = Math.log2(Qs.mat) + 1; G.mA = tex([Qs.mat, Qs.mat, 7], 'rgba8unorm', TB | SB, { mipLevelCount: mips }); G.mN = tex([Qs.mat, Qs.mat, 6], 'rgba8unorm', TB | SB, { mipLevelCount: mips });

  // One bind group with everything a scene shader can read.
  const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, C = GPUShaderStage.COMPUTE, fc = F | C;
  const t = (viewDimension = '2d', sampleType = 'float') => ({ texture: { viewDimension, sampleType } }), smp = type => ({ sampler: { type } });
  const defs = [{ buffer: {} }, smp('filtering'), smp('filtering'), smp('filtering'), smp('comparison'), t('3d'), t('3d'), t('3d'), t('2d-array'), t('2d-array'), t(), t('2d', 'depth'), t('2d', 'depth'), t('3d'), t(), t(), t(), t(), smp('filtering')];
  const sceneL = dev.createBindGroupLayout({ entries: defs.map((d, binding) => ({ binding, visibility: binding ? fc : V | fc, ...d })) });
  const depthL = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: V, buffer: {} }] });
  const L = 'linear', cl = 'clamp-to-edge';
  const matS = maxAnisotropy => dev.createSampler({ magFilter: L, minFilter: L, mipmapFilter: L, addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy }), sMat = matS(Qs.aniso), sMat1 = matS(1), sGrid = dev.createSampler({ magFilter: L, minFilter: L, addressModeU: 'repeat', addressModeV: cl, addressModeW: cl });
  G.sLin = dev.createSampler({ magFilter: L, minFilter: L }); const sLinW = dev.createSampler({ magFilter: L, minFilter: L, mipmapFilter: L, addressModeU: 'repeat', addressModeV: 'repeat' }); const sCmp = dev.createSampler({ magFilter: L, minFilter: L, compare: 'less-equal' });
  const scene = (fog, ub = G.ub, mirror = G.mir0.createView(), mat = sMat) => dev.createBindGroup({ layout: sceneL, entries: [{ buffer: ub }, mat, sGrid, G.sLin, sCmp, G.vox.createView(), G.pA.createView(), G.pB.createView(), G.mA.createView(), G.mN.createView(), G.field.createView(), G.sun.createView(), G.flash.createView(), fog.createView(), G.pano[0].createView(), G.pano[1].createView(), mirror, G.far.createView(), sLinW].map((resource, binding) => ({ binding, resource })) });
  G.makeScene = (v, plain) => scene(G.fog, G.ub, v, plain ? sMat1 : sMat); G.bgMirror = scene(G.fog0, G.ubM); G.bgCompute = scene(G.fog0); G.bgDepth = dev.createBindGroup({ layout: depthL, entries: [{ binding: 0, resource: { buffer: G.ub } }] });

  const [mScene, mDepth, mProbe, mFog, mPano, mMat, mMip, mPost] = await Promise.all([['scene', S.SCENE], ['depth', S.DEPTH], ['probes', S.PROBES], ['fog', S.FOG], ['pano', S.PANO], ['materials', S.MATERIALS], ['mips', S.MIPS], ['post', S.POST]].map(a => shader(...a)));
  progress(.15); let done = 0; const step = p => p.then(x => (progress(.15 + .45 * ++done / 13), x));
  const vtx = [{ arrayStride: W.STRIDE, attributes: [{ shaderLocation: 0, offset: 0, format: 'snorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm8x4' }, { shaderLocation: 2, offset: 12, format: 'unorm8x4' }, { shaderLocation: 3, offset: 16, format: 'snorm16x2' }] }, { arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 4, offset: 0, format: 'float32x4' }] }];
  const pl = (...bindGroupLayouts) => dev.createPipelineLayout({ bindGroupLayouts }), HDR = 'rgb10a2unorm', sl = pl(sceneL), dl = pl(depthL);
  const draw = (vs, fs, buffers, depthWriteEnabled, depthCompare, cullMode, count, OFF = 0) => dev.createRenderPipelineAsync({ layout: sl, vertex: { module: mScene, entryPoint: vs, buffers }, fragment: { module: mScene, entryPoint: fs, targets: [{ format: HDR }], constants: fs === 'fs' ? { Q: Qs.Q, OFF } : fs === 'fsSky' ? { OFF } : {} }, primitive: { topology: fs === 'fsOrb' ? 'triangle-strip' : 'triangle-list', cullMode }, depthStencil: { format: 'depth24plus', depthWriteEnabled, depthCompare }, multisample: { count } });
  // One room shader per need: index 1 = no flashlight, 2 = no sun, 3 = neither. Identical variants are shared.
  const cache = new Map(), once = (k, f) => cache.get(k) ?? cache.set(k, f()).get(k);
  G.build = async (count, off, kind = '') => {
    const mirror = kind === 'mirror', base = kind === 'debug' ? off : off | 512, room = o => once(`room${count},${o},${mirror}`, () => draw('vs', mirror ? 'fsMirror' : 'fs', vtx, true, 'less-equal', mirror ? 'front' : 'back', count, o));
    const [a, b, c, d, sky, orb] = await Promise.all([room(base), ...[16, 256, 272].map(o => room(mirror ? base : base | o)), once(`sky${count},${off & 128}`, () => draw('vsSky', 'fsSky', [], false, 'less-equal', 'none', count, off & 128)), once(`orb${count}`, () => draw('vsOrb', 'fsOrb', [], true, 'less', 'none', count))]); return { main: [a, b, c, d], sky, orb, count, off };
  };
  G.buildDepth = () => dev.createRenderPipelineAsync({ layout: sl, vertex: { module: mScene, entryPoint: 'vs', buffers: vtx }, fragment: { module: mScene, entryPoint: 'fsNone', targets: [{ format: HDR, writeMask: 0 }] }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: 4 } });
  const shadow = (entryPoint, cullMode, depthBias) => step(dev.createRenderPipelineAsync({ layout: dl, vertex: { module: mDepth, entryPoint, buffers: vtx }, primitive: { cullMode }, depthStencil: { format: 'depth16unorm', depthWriteEnabled: true, depthCompare: 'less', depthBias, depthBiasSlopeScale: 2 } }));
  const comp = (module, layout = 'auto', constants = {}) => step(dev.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'main', constants } }));
  const post = (entryPoint, format, blend) => step(dev.createRenderPipelineAsync({ layout: 'auto', vertex: { module: mPost, entryPoint: 'vs' }, fragment: { module: mPost, entryPoint, targets: [{ format, blend }] } }));
  const st3 = (n, extra = [], format = 'rgba16float') => dev.createBindGroupLayout({ entries: [...Array(n).keys()].map(binding => ({ binding, visibility: C, storageTexture: { format, viewDimension: '3d' } })).concat(extra) });
  const probeL = st3(2, [{ binding: 2, visibility: C, buffer: {} }]), fogL = st3(1, [], 'rgba8unorm'), one = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  [G.full, G.pMirror, G.pFlash, G.pSun, G.pProbe, G.pFog, G.pPano, G.pMat, G.pMip, G.pFirst, G.pDown, G.pUp, G.pFinal] = await Promise.all([
    step(G.build(4, 0)), step(G.build(1, 0, 'mirror')),
    shadow('vsFlash', 'none', 2), shadow('vsSun', 'none', 2), comp(mProbe, pl(sceneL, probeL), { RAYS: Qs.rays }), comp(mFog, pl(sceneL, fogL)), comp(mPano), comp(mMat), comp(mMip),
    post('first', 'rgba16float'), post('down', 'rgba16float'), post('upp', 'rgba16float', { color: one, alpha: one }), post('outp', fmt)]); G.P = G.full; G.debug = null;
  const bg = (p, i, ...r) => dev.createBindGroup({ layout: p.getBindGroupLayout ? p.getBindGroupLayout(i) : p, entries: r.map((resource, binding) => ({ binding, resource })) }); G.bg = bg;
  G.bgProbe = bg(probeL, 0, G.sA.createView(), G.sB.createView(), { buffer: G.units }); G.bgFog = bg(fogL, 0, G.fog.createView()); G.bgPano = G.pano.map(p => bg(G.pPano, 0, { buffer: G.panoU }, p.createView()));

  // Materials: written once by compute, then thrown nowhere: no image is ever downloaded.
  const enc = dev.createCommandEncoder(), p = enc.beginComputePass(), m1 = (x, l) => x.createView({ dimension: '2d-array', baseMipLevel: l, mipLevelCount: 1 });
  p.setPipeline(G.pMat); p.setBindGroup(0, bg(G.pMat, 0, m1(G.mA, 0), m1(G.mN, 0))); p.dispatchWorkgroups(Qs.mat / 8, Qs.mat / 8, 6); p.setPipeline(G.pMip);
  for (const x of [G.mA, G.mN]) for (let l = 1; l < mips; l++) { const n = Math.ceil((Qs.mat >> l) / 8); p.setBindGroup(0, bg(G.pMip, 0, m1(x, l - 1), m1(x, l))); p.dispatchWorkgroups(n, n, x.depthOrArrayLayers); }
  p.end(); dev.queue.submit([enc.finish()]);

  if (hasTime) { G.qs = dev.createQuerySet({ type: 'timestamp', count: 14 }); G.qr = buf(256, BU.QUERY_RESOLVE | BU.COPY_SRC); G.qm = [0, 1, 2].map(() => ({ b: buf(112, BU.COPY_DST | BU.MAP_READ), busy: false })); }
}

// Screen-sized targets. MSAA colour and depth never leave tile memory where the browser supports it.
function resize() {
  const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2.5), cw = Math.max(16, Math.round(r.width * dpr)), ch = Math.max(16, Math.round(r.height * dpr));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const k = Math.min(1, Math.sqrt(Qs.pixels / (cw * ch))) * st.scale, w = Math.max(16, Math.round(cw * k / 8) * 8), h = Math.max(16, Math.round(ch * k / 8) * 8); if (G.w === w && G.h === h && G.sc === G.P.count && G.plain === !!G.P.plain) return; G.plain = !!G.P.plain; G.sc = G.P.count;
  for (const x of G.targets || []) x.destroy(); G.w = w; G.h = h; const T = TU.TRANSIENT_ATTACHMENT || 0, RA = TU.RENDER_ATTACHMENT, TB = TU.TEXTURE_BINDING;
  const n = G.sc, mw = Math.ceil(w * Qs.mirror), mh = Math.ceil(h * Qs.mirror), ms = tex([w, h], 'rgb10a2unorm', RA | T, { sampleCount: n }), z = tex([w, h], 'depth24plus', RA | T, { sampleCount: n }), mir = tex([mw, mh], 'rgb10a2unorm', RA | TB), mz = tex([mw, mh], 'depth24plus', RA | T), col = tex([w, h], 'rgb10a2unorm', RA | TB), bl = [4, 8, 16, 32].map(d => tex([Math.ceil(w / d), Math.ceil(h / d)], 'rgba16float', RA | TB));
  G.targets = [ms, z, col, mir, mz, ...bl]; G.vMir = mir.createView(); G.vMz = mz.createView(); G.bgScene = G.makeScene(G.vMir, G.plain); G.vMS = ms.createView(); G.vZ = z.createView(); G.vCol = col.createView(); G.vBl = bl.map(b => b.createView());
  const s = G.sLin, half = (p, v) => dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: s }, { binding: 1, resource: v }] });
  G.bFirst = half(G.pFirst, G.vCol); G.bDown = [0, 1, 2].map(i => half(G.pDown, G.vBl[i])); G.bUp = [3, 2, 1].map(i => half(G.pUp, G.vBl[i])); G.bFinal = G.bg(G.pFinal, 0, s, G.vCol, G.vBl[0], { buffer: G.postU });
}

// ============================================================ lights and far view bookkeeping
const SUN = norm([.42, .4, 1]);
const pano = { a: [0, 0], cur: 0, next: -1, done: 0, k: 0, order: [], ready: false };
function panoInit() { const [w, h] = Qs.pano; pano.order = []; for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) pano.order.push([x, y]); const steep = ([x, y]) => { const u = ((x + 32) / (w / 2)) % 1 * 2 - 1, v = (y + 32) / h * 2 - 1; return Math.abs(v) / Math.hypot(u, v, 1 - Math.max(Math.abs(u), Math.abs(v))); }; pano.order.sort((a, b) => steep(a) - steep(b)); Object.assign(pano, { end: pano.order.length, cur: 0, next: 0, done: 0, k: 0, ready: false, a: [cam.x, cam.x] }); }
function panoStep(enc, n, tw) {
  // Re-centre after 4 m, or 9 m while no room with windows is in sight.
  if (pano.next < 0) { const win = vis.some(({ s }) => s.j === 0 || s.j === NZ - 1); if (!pano.ready || Math.abs(cam.x - pano.a[pano.cur]) < (win ? 4 : 9)) return; pano.next = 1 - pano.cur; pano.done = 0; pano.end = Math.round(pano.order.length * .75); pano.a[pano.next] = cam.x + clamp(cam.vx, -1.5, 1.5) * 2; }
  if (pano.done < pano.end) { // after the first fill, tiles looking almost straight up or down are left as they were
    const list = pano.order.slice(pano.done, Math.min(pano.end, pano.done + Math.min(n, 64))), d = new Float32Array(8 + list.length * 4); d.set([pano.a[pano.next], 0, 0, 0, ...SUN, 0]); list.forEach((q, i) => d.set(q, 8 + i * 4)); dev.queue.writeBuffer(G.panoU, 0, d);
    const p = enc.beginComputePass({ timestampWrites: tw }); p.setPipeline(G.pPano); p.setBindGroup(0, G.bgPano[pano.next]); p.dispatchWorkgroups(8, 8, list.length); p.end(); pano.done += list.length; return;
  }
  if (!pano.ready) { pano.ready = true; pano.next = -1; } // first fill; afterwards cross-fade to the new one
}
function panoFade(dt) { if (pano.ready && pano.next >= 0 && pano.done >= pano.end) { pano.k += dt / .5; if (pano.k >= 1) { pano.cur = pano.next; pano.next = -1; pano.k = 0; } } return pano.cur === 0 ? pano.k : 1 - pano.k; }

const stir = n => { for (const s of slots) s.age = s.age.map(a => Math.min(a, n)); }; // light changed: trust history less
let rrV = 0, rrA = 0;
function probeUnits(budget) { // three quarters to rooms on screen, the rest to rooms that feed them
  const v = vis.flatMap(({ s }) => [0, 1, 2, 3].map(q => [s, q])), a = slots.filter(s => s.ready).flatMap(s => [0, 1, 2, 3].map(q => [s, q])), out = [], had = new Set();
  const take = u => { const k = u[0].i * 64 + u[0].j * 8 + u[1]; if (had.has(k) || out.length >= budget) return; had.add(k); out.push(u); };
  if (st.run && !v.some(([s, q]) => s.age[q] < 60 || s.lamp.flicker)) budget = Math.ceil(budget / 4); // the light has settled: rest the GPU
  v.filter(([s, q]) => s.age[q] < 3).forEach(take); // rooms that just arrived go first
  const nv = Math.min(v.length, Math.ceil(budget * .75)); for (let k = 0; k < nv; k++) take(v[rrV++ % v.length]); for (let k = 0; k < a.length && out.length < budget; k++) take(a[rrA++ % a.length]); return out;
}

// ============================================================ one frame
const U = new Float32Array(600), UM = new Float32Array(600), rooms = new Float32Array(SLOTS * 4), unitsF = new Float32Array(256), info = { gpu: {}, tris: 0, draws: 0 }; let lastFlash = '';
function frame(dt, boot = false) {
  st.frame++; st.t += dt; st.lamps += (st.lampT - st.lamps) * Math.min(1, dt * 8); stream(boot ? 8 : 1); resize();
  const B = basis(cam.yaw, cam.pitch), e = [cam.x, cam.y + (cam.bob || 0), cam.z], asp = canvas.width / canvas.height, ty = Math.tan(asp < 1 ? .62 : .54) * (asp < 1 ? 1.12 : 1), tx = ty * asp, vp = viewProj(B, e, tx, ty, .05, 90); cull(vp);
  const FB = basis(cam.yaw + (cam.sway || 0), cam.pitch - .02), fp = add(add(add(e, B.r, .24), B.u, -.2), B.f, .05), fvp = viewProj(FB, fp, .76, .76, .08, 26);
  let bp = [0, 0, 0], bc = [0, 0, 0];
  if (st.flash) { let t = .1; for (; t < 14 && !solid(...add(fp, FB.f, t)); t += .12); bp = add(fp, FB.f, Math.max(t - .35, 0)); const q = add(fp, FB.f, t), i = Math.floor(q[0] / RS), j = clamp(Math.floor(q[2] / RS), 0, 3), s = slotOf(i, j), vy = Math.floor(q[1] * 4); let a = [.5, .5, .5]; if (s.vox && s.i === i && vy >= 0 && vy < VY) { const o = ((Math.floor(q[0] * 4) - i * VR) + VR * (vy + VY * (Math.floor(q[2] * 4) - j * VR))) * 4; if (o >= 0 && s.vox[o + 3] > 127) a = [0, 1, 2].map(k => s.vox[o + k] / 255); } const pw = 3.2 * Math.min(1, 3 * t * t / (t * t + 6) / 2); bc = [a[0] * pw, a[1] * .94 * pw, a[2] * .84 * pw]; }
  U.set(vp, 0); U.set(fvp, 16); U.set([...e, st.t % 1e4, ...B.r, tx, ...B.u, ty, ...B.f, 0, ...fp, st.flash ? 1 : 0, ...FB.f, 0, ...bp, 0, ...bc, 0, ...SUN, 0, 3.6, 3.05, 2.4, 0], 32);
  const fade = panoFade(dt); U.set([i0 * RS, NX * RS, st.frame % 65536, st.view, pano.a[0], pano.a[1], fade, 1, G.w, G.h, Qs.refl, st.lamps], 72);
  orbs.forEach((o, k) => { U.set([...o.p, o.on], 84 + k * 4); U.set([...o.c, 0], 100 + k * 4); });
  slots.forEach((s, k) => { if (!s.lamp || !s.ready) { U.fill(0, 116 + k * 12, 128 + k * 12); return; } const l = s.lamp, f = l.flicker ? (Math.sin(st.t * 9 + k) + Math.sin(st.t * 23.7) > .9 ? .35 : 1) : 1; U.set([l.x, l.y, l.z, 0, l.r * f, l.g * f, l.b * f, 0, l.hx, l.hz, 0, 0], 116 + k * 12); rooms.set([s.i * RS, 0, s.j * RS, f], k * 4); });
  const q = dev.queue; q.writeBuffer(G.ub, 0, U);
  const mirror = !(G.P.off & 4) && vis.some(({ s }) => s.wet || (Qs.Q > 0 && s.gloss));
  // The mirror pass uses the same camera, reflected in the floor plane y = 0.25.
  if (mirror) { UM.set(U); for (let r = 0; r < 4; r++) { UM[12 + r] = vp[12 + r] + vp[4 + r] * .5; UM[4 + r] = -vp[4 + r]; } UM[33] = .5 - e[1]; for (const k of [37, 41, 45]) UM[k] = -U[k]; UM[75] = 5; q.writeBuffer(G.ubM, 0, UM); }
  q.writeBuffer(G.rooms, 0, rooms); q.writeBuffer(G.postU, 0, new Float32Array([st.t % 10, st.scale < .95 || Qs.Q === 0 ? .7 : .4, .3, st.view]));

  const enc = dev.createCommandEncoder(), used = [], tw = (n, name) => { if (!hasTime) return; used.push([n, name]); return { querySet: G.qs, beginningOfPassWriteIndex: n * 2, endOfPassWriteIndex: n * 2 + 1 }; };
  const drawRooms = (p, list, lod = 11, pipes = null) => { let cur = null; p.setVertexBuffer(0, G.vb); p.setVertexBuffer(1, G.rooms); p.setIndexBuffer(G.ib, 'uint16'); let t = 0; for (const { id, s, d } of list) { const n = d > lod ? s.nFar : s.ni, want = pipes && pipes[(st.flash ? 0 : 1) + (s.j > 1 ? 0 : 2)]; if (want && want !== cur) p.setPipeline(cur = want); p.drawIndexed(n, 1, id * W.MAXI, id * W.MAXV, id); t += n / 3; } return t; };
  const depthPass = (view, pipe, list, w) => { const p = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: view.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, timestampWrites: w }); p.setPipeline(pipe); p.setBindGroup(0, G.bgDepth); drawRooms(p, list); p.end(); };

  if (sunDirty && !pending.size && !inbox.length) { sunDirty = false; depthPass(G.sun, G.pSun, slots.map((s, id) => ({ s, id })).filter(x => x.s.ready && x.s.j > 1)); } // only when rooms stream in
  if (st.flash) { const k = fvp.join() + vis.map(v => v.id + ':' + v.s.i); if (k !== lastFlash) { lastFlash = k; depthPass(G.flash, G.pFlash, vis, tw(0, 'Flashlight shadow')); } }

  if (orbs.some(o => o.on && Math.hypot(...o.v) > .15)) stir(3); // moving light: keep history short
  // Background work shares one budget: it eases off when a frame ran late, and light and far view take turns.
  const pace = boot || st.cost ? 1 : G.pace, redraw = !boot && pano.next >= 0 && pano.done < pano.end;
  const units = probeUnits(Math.max(4, Math.round(Qs.units * pace * (redraw ? .6 : 1)))); info.units = units.length; if (units.length) {
    units.forEach(([s, y], k) => unitsF.set([s.i * VR, y * 4, s.j * VR, Math.max(1 / (s.age[y]++ + 1), s.lamp.flicker ? .14 : .03)], k * 4)); q.writeBuffer(G.units, 0, unitsF, 0, units.length * 4);
    const p = enc.beginComputePass({ timestampWrites: tw(1, 'Light probes') }); p.setPipeline(G.pProbe); p.setBindGroup(0, G.bgCompute); p.setBindGroup(1, G.bgProbe); p.dispatchWorkgroups(VR / 4, units.length, VR / 4); p.end();
    units.forEach(([s, y], k) => { for (const [a, b] of [[G.sA, G.pA], [G.sB, G.pB]]) enc.copyTextureToTexture({ texture: a, origin: [0, k * 4, 0] }, { texture: b, origin: [mod(s.i, NX) * VR, y * 4, s.j * VR] }, [VR, 4, VR]); });
  }
  panoStep(enc, boot ? Qs.tiles * 6 : Math.max(1, Math.round(Qs.tiles * pace)), tw(2, 'Far view')); 
  { const p = enc.beginComputePass({ timestampWrites: tw(3, 'Fog') }); p.setPipeline(G.pFog); p.setBindGroup(0, G.bgCompute); p.setBindGroup(1, G.bgFog); p.dispatchWorkgroups(Math.ceil(Qs.fog[0] / 8), Math.ceil(Qs.fog[1] / 8)); p.end(); }
  if (!boot) {
    const scene = (P, group, color, z, w, lod) => {
      const p = enc.beginRenderPass({ colorAttachments: [{ clearValue: [0, 0, 0, 1], loadOp: 'clear', ...color }], depthStencilAttachment: { view: z, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' }, timestampWrites: w }); p.setBindGroup(0, group); if (P.depth) { p.setPipeline(P.depth); drawRooms(p, vis, lod); } const t = drawRooms(p, vis, lod, P.main);
      orbs.forEach((o, k) => { if (o.on) { p.setPipeline(P.orb); p.draw(4, 1, 0, k); } }); p.setPipeline(P.sky); p.draw(3); p.end(); return t;
    };
    if (mirror) scene(G.pMirror, G.bgMirror, { view: G.vMir, storeOp: 'store' }, G.vMz, tw(6, 'Floor mirror'), 5);
    info.tris = scene(st.view && G.debug || G.P, G.bgScene, G.sc > 1 ? { view: G.vMS, resolveTarget: G.vCol, storeOp: 'discard' } : { view: G.vCol, storeOp: 'store' }, G.vZ, tw(4, 'Rooms')); info.draws = vis.length + 1 + orbs.filter(o => o.on).length;
    const full = (pipe, group, view, o = {}) => { const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: o.load || 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }], timestampWrites: o.tw }); p.setPipeline(pipe); p.setBindGroup(0, group); p.draw(3); p.end(); };
    const pw = (b, i) => hasTime ? { querySet: G.qs, [b]: i } : undefined; if (hasTime) used.push([5, 'Bloom and output']);
    full(G.pFirst, G.bFirst, G.vBl[0], { tw: pw('beginningOfPassWriteIndex', 10) }); for (let i = 0; i < 3; i++) full(G.pDown, G.bDown[i], G.vBl[i + 1]); for (let i = 0; i < 3; i++) full(G.pUp, G.bUp[i], G.vBl[2 - i], { load: 'load' });
    full(G.pFinal, G.bFinal, ctx.getCurrentTexture().createView(), { tw: pw('endOfPassWriteIndex', 11) });
  }
  const m = hasTime && G.qm.find(x => !x.busy); if (m) { enc.resolveQuerySet(G.qs, 0, 14, G.qr, 0); enc.copyBufferToBuffer(G.qr, 0, m.b, 0, 112); }
  q.submit([enc.finish()]);
  if (m) { m.busy = true; m.b.mapAsync(GPUMapMode.READ).then(() => { const T = new BigUint64Array(m.b.getMappedRange()); for (const k in info.gpu) info.gpu[k] *= .92; let sum = 0, rm = 0; if (st.bench?.gpu && st.bench.t > 0) st.bench.n++; for (const [n, name] of used) { const v = Number(T[n * 2 + 1] - T[n * 2]) / 1e6; if (v >= 0 && v < 500) sum += v; if (st.cost && (name === 'Rooms' || name === 'Floor mirror')) rm += v; if (st.bench?.gpu && st.bench.t > 0 && v >= 0 && v < 500) st.bench.gpu[name] = (st.bench.gpu[name] || 0) + v; if (v >= 0 && v < 500) info.gpu[name] = (info.gpu[name] ?? v) + v * .08; } if (st.cost) st.cost.rooms.push(rm); m.b.unmap(); m.busy = false; }, () => { }); }
}

// ============================================================ simulation
const tour = { i: 0, j: 0, pi: 0, pj: 0, q: [], n: 0, wait: 0 };
function tourStart(seed = 0) { tour.i = tour.pi = Math.floor(cam.x / RS); tour.j = tour.pj = clamp(Math.floor(cam.z / RS), 0, 3); tour.n = seed; tour.wait = 0; tour.q = [{ x: tour.i * RS + 3.1, z: tour.j * RS + 3.1 }]; }
function tourStep(dt) {
  if (!tour.q.length) {
    const { i, j } = tour, o = [[1, 0, W.edgeX(i + 1, j), (i + 1) * RS + .12, j * RS + 3], [-1, 0, W.edgeX(i, j), i * RS + .12, j * RS + 3], [0, 1, W.edgeZ(i, j + 1), i * RS + 3, (j + 1) * RS + .12], [0, -1, W.edgeZ(i, j), i * RS + 3, j * RS + .12]].filter(e => e[2] === W.DOOR || e[2] === W.ARCH);
    let f = o.filter(e => i + e[0] !== tour.pi || j + e[1] !== tour.pj); if (!f.length) f = o; const c = f[Math.floor(W.H(i, j, 90, tour.n++) * f.length)]; tour.pi = i; tour.pj = j; tour.i += c[0]; tour.j += c[1];
    tour.q = [{ x: c[3], z: c[4] }, { x: tour.i * RS + 3.1, z: tour.j * RS + 3.1, look: tour.j === 0 ? 0 : tour.j === 3 ? Math.PI : null }];
  }
  const t = tour.q[0], dx = t.x - cam.x, dz = t.z - cam.z, d = Math.hypot(dx, dz); let yaw, sp = 1.15;
  if (tour.wait > 0) { tour.wait -= dt; yaw = tour.look + .45 * Math.sin(st.t * .4); sp = 0; if (tour.wait <= 0) tour.q.shift(); }
  else { if (d < .15) { if (t.look != null) { tour.wait = 6; tour.look = t.look; } else tour.q.shift(); } const a = tour.q[1] && d < 1.6 ? tour.q[1] : t; yaw = d < .4 && a === t ? cam.yaw : Math.atan2(a.x - cam.x, -(a.z - cam.z)) + .25 * Math.sin(st.t * .5); }
  const dy = mod(yaw - cam.yaw + Math.PI, Math.PI * 2) - Math.PI; cam.yaw += dy * Math.min(1, dt * 1.6); cam.pitch += (-.07 + .06 * Math.sin(st.t * .31) - cam.pitch) * Math.min(1, dt); const v = sp * Math.max(.25, Math.cos(Math.min(1.5, Math.abs(dy)))); return d > .01 ? [dx / d * v, dz / d * v] : [0, 0];
}
function simulate(dt) {
  let v; if (st.tour) v = tourStep(dt); else {
    let x = input.mx + (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), z = input.mz + (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0); const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; } const s = keys.ShiftLeft ? 4.6 : 2.6, c = Math.cos(cam.yaw), n = Math.sin(cam.yaw); v = [(c * x + n * z) * s, (n * x - c * z) * s];
  }
  const k = 1 - Math.exp(-dt * 9); cam.vx += (v[0] - cam.vx) * k; cam.vz += (v[1] - cam.vz) * k;
  const R = .24, free = (x, z) => ![[R, R], [R, -R], [-R, R], [-R, -R]].some(([a, b]) => solid(x + a, .4, z + b) || solid(x + a, 1.4, z + b));
  const nx = cam.x + cam.vx * dt, nz = cam.z + cam.vz * dt; if (st.tour || free(nx, cam.z)) cam.x = nx; else cam.vx = 0; if (st.tour || free(cam.x, nz)) cam.z = nz; else cam.vz = 0;
  const sp = Math.hypot(cam.vx, cam.vz); cam.walk = (cam.walk || 0) + sp * dt; cam.bob = Math.sin(cam.walk * 4.2) * .018 * Math.min(1, sp); cam.sway = Math.sin(cam.walk * 2.1) * .02 * Math.min(1, sp);
  for (const o of orbs) if (o.on) {
    const steps = Math.ceil(Math.hypot(...o.v) * dt / .08) || 1, h = dt / steps; o.v[1] -= 7 * dt;
    for (let s = 0; s < steps; s++) for (let a = 0; a < 3; a++) { const p = [...o.p]; p[a] += o.v[a] * h; const e = [...p]; e[a] += Math.sign(o.v[a]) * .11; if (solid(...e)) { o.v[a] *= -.55; for (let b = 0; b < 3; b++) if (b !== a) o.v[b] *= .9; if (Math.abs(o.v[a]) < .25) o.v[a] = 0; } else o.p = p; }
  }
}
function throwOrb() {
  const c = [[9, 2.2, .7], [.8, 4.2, 8.5], [6.5, 1.1, 6], [1.6, 8, 2.6]][orbN % 4], o = orbs[orbN++ % 4], B = basis(cam.yaw, cam.pitch), p = add([cam.x, cam.y - .15, cam.z], B.f, .3); o.on = 1; o.p = solid(...p) ? [cam.x, cam.y - .15, cam.z] : p; o.v = add([cam.vx, 1.4, cam.vz], B.f, 5.5); o.c = c; stir(5);
}

// ============================================================ frame loop: adaptive resolution, stats, benchmark
let last = 0, ema = 16.7, slow = 0, fast = 0, hudT = 0, ceilScale = 1, hist = [];
function govern(ms) {
  G.pace = clamp(ms > 18.5 ? G.pace * .85 : G.pace + .02, .35, 1);
  if (st.bench) return; const target = 1000 / 60; ema += (ms - ema) * .08; const g = Object.values(info.gpu).reduce((a, b) => a + b, 0) ; slow = ema > target * 1.15 ? slow + 1 : 0; fast = ema < target * 1.06 && (!hasTime || g < target * .7) ? fast + 1 : 0;
  if (slow > 20 && st.scale > Qs.minScale) { ceilScale = st.scale; st.scale = Math.max(Qs.minScale, st.scale - (ema > 28 ? .16 : .08)); slow = -30; fast = 0; } else if (fast > (st.scale + .08 >= ceilScale ? 900 : 150) && st.scale < 1) { st.scale = Math.min(1, st.scale + .08); fast = 0; }
}
function loop(now) { // never more than 3 frames queued: low input lag, honest frame times
  if (!st.run) return; requestAnimationFrame(loop); if (now === last || G.queued > 2) return; const ms = now - last; last = now; const dt = Math.min(.05, ms / 1000);
  simulate(dt); frame(dt); const d = dev; G.queued++; d.queue.onSubmittedWorkDone().then(() => { if (d === dev) G.queued--; }, () => { });
  if (ms < 1500) { govern(ms); if (st.bench) benchStep(ms); }
  if (now - hudT > 400) { hudT = now; hud(); }
}
function hud() {
  $('fps').textContent = Math.round(1000 / ema); $('ms').textContent = ema.toFixed(1) + ' ms'; if (!$('panel').open) return;
  const g = Object.entries(info.gpu), tot = g.reduce((a, b) => a + b[1], 0), row = (a, b, w) => { const r = document.createElement('div'), x = document.createElement('span'), y = document.createElement('b'); x.textContent = a; y.textContent = b; r.append(x, y); if (w != null) { const i = document.createElement('i'); i.style.width = clamp(w * 100, 1, 100) + '%'; r.append(i); } return r; };
  $('stats').replaceChildren(row('Resolution', `${G.w} × ${G.h}`), row('Rooms drawn', `${vis.length} of ${SLOTS}`), row('Triangles', Math.round(info.tris / 100) / 10 + 'k'), row('Scene draw calls', String(info.draws)), row('Probes updated per frame', (info.units * 2304).toLocaleString('en')));
  $('gpu').replaceChildren(...(hasTime && g.length ? [...g.map(([k, v]) => row(k, v.toFixed(2) + ' ms', v / Math.max(tot, 1))), row('GPU total', tot.toFixed(2) + ' ms')] : [row('GPU timers', 'not offered by this browser')]));
}
function benchStart() {
  $('panel').close(); home(); orbs.forEach(o => o.on = 0); st.flash = false; st.lampT = 1; st.view = 0; st.tour = true; tourStart(7); st.scale = 1; st.bench = { t: -1500, ms: [], gpu: {}, n: 0 }; sync(); $('note').textContent = 'Benchmark running, 20 seconds'; $('note').hidden = false;
}
// Cost test: replay the same frames with one thing changed at a time. The baseline repeats to show the noise.
// off: bits from the scene shader; n: samples; k: resolution scale; plain: no anisotropic filtering; pre: depth first
const COSTS = [{ name: 'Everything on' }, { name: 'Without window view', off: 128 }, { name: 'Half the pixels', k: .707 }, { name: 'Flat colour, no shading', off: 64 }, { name: 'Flat colour, no antialiasing', off: 64, n: 1 }, { name: 'Everything on, 2nd run' }, { name: 'Without anisotropic filtering', plain: true }, { name: 'Without fog lookup', off: 32 }, { name: 'Without rust and moss layer', off: 1 }, { name: 'Without flashlight', off: 16 }, { name: 'Without sun and flashlight', off: 272 }, { name: 'Depth drawn first', pre: true }, { name: 'Without all optional features', off: 319, plain: true }, { name: 'Everything on, 3rd run' }, { name: 'Everything on, from an inner room', inner: true }, { name: 'Inner room, without window view', inner: true, off: 128 }];
async function costTest(frames = 80) {
  $('panel').close(); st.run = false; st.bench = {}; const keep = st.scale, out = [], med = a => a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN, d = dev; st.flash = true; st.lampT = 1; st.view = 0; st.scale = 1; orbs.forEach(o => o.on = 0); $('note').hidden = false;
  try {
    // Two frames stay queued: an idle phone GPU lowers its clock and every result would look slow.
    const base = []; for (const { name, off = 0, n = 4, k: res = 1, plain = false, pre = false, inner = false } of COSTS) {
      $('note').textContent = `Cost test ${out.length + 1} of ${COSTS.length}: ${name.toLowerCase()}`; G.P = { ...(off || n !== 4 ? await G.build(n, off) : G.full), plain, depth: pre ? await G.buildDepth() : null }; st.scale = res; let wait = []; home(); if (inner) cam.z = RS + 3.1; tourStart(7); st.tour = true; st.t = 0; st.cost = { rooms: [] }; const c = st.cost;
      for (let k = 0; k < frames; k++) { if (k === Math.min(12, frames >> 1)) c.rooms.length = 0; simulate(1 / 20); frame(1 / 20); wait.push(d.queue.onSubmittedWorkDone()); if (wait.length > 2) await wait.shift(); await new Promise(r => requestAnimationFrame(r)); if (d !== dev) return; }
      await Promise.all(wait); await new Promise(r => setTimeout(r, 60)); const v = med(c.rooms); if (!off && res === 1 && n === 4 && !plain && !pre && !inner) base.push(v); out.push([name, v]);
    }
    showResult([`Cost test, quality ${qn}, ${G.w}x${G.h}, GPU ${gpuName()}`, 'Rooms plus floor mirror, median ms, and change from the average baseline', ...out.map(([a, v]) => { const b = base.reduce((x, y) => x + y, 0) / base.length; return `${a}: ${v.toFixed(2)} (${v < b ? '' : '+'}${(v - b).toFixed(2)})`; })]);
  } catch (e) { showResult(['Cost test failed', e.message]); }
  st.cost = null; st.bench = null; G.P = G.full; st.scale = keep; st.flash = false; $('note').hidden = true; sync(); G.queued = 0; st.run = true; last = performance.now(); requestAnimationFrame(loop);
}
const gpuName = () => { const a = G.adapter || {}; return [a.vendor, a.architecture, a.description].filter(Boolean).join(' ') || 'not reported'; };
function showResult(lines) { $('result').value = [`Build ${BUILD}`, ...lines].join('\n'); $('resultBox').hidden = false; $('panel').showModal(); hud(); $('resultBox').scrollIntoView(); }
function benchStep(ms) {
  const b = st.bench; b.t += ms; if (b.t > 0) b.ms.push(ms); if (b.t < 20000) return; st.bench = null; $('note').hidden = true; const s = b.ms.sort((x, y) => x - y), avg = s.reduce((x, y) => x + y, 0) / s.length;
  ema = avg; showResult([`Average ${(1000 / avg).toFixed(1)} fps (${avg.toFixed(2)} ms), slowest 1% ${s[Math.floor(s.length * .99)].toFixed(1)} ms`, `Quality ${qn}, ${G.w}x${G.h}, canvas ${canvas.width}x${canvas.height}`, `GPU ${gpuName()}`, ...Object.entries(b.gpu).map(([k, v]) => `${k}: ${(v / b.n).toFixed(2)} ms`), `GPU total: ${(Object.values(b.gpu).reduce((x, y) => x + y, 0) / b.n).toFixed(2)} ms, averaged over the whole run`, `Frames at 60 fps: ${Math.round(s.filter(x => x < 18).length / s.length * 100)}%`, navigator.userAgent]);
}

// ============================================================ controls
function home() { Object.assign(cam, { x: HOME[0] * RS + 2, z: HOME[1] * RS + 2, y: EYE, yaw: HOME[2], pitch: -.06, vx: 0, vz: 0 }); }
const HOME = [-17, 3, 2.4];
async function setView(v) { st.view = v; sync(); if (v && !G.debug) { const d = dev, P = await G.build(4, 0, 'debug'); if (d === dev) G.debug = P; } } // the debug code is only compiled when asked for
function sync() { $('bFlash').setAttribute('aria-pressed', st.flash); $('bLamps').setAttribute('aria-pressed', st.lampT > .5); $('bTour').setAttribute('aria-pressed', st.tour); document.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', b.dataset.q === qn)); document.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === st.view)); }
function takeOver() { if (st.tour && !st.bench) { st.tour = false; $('note').hidden = true; sync(); } }
function controls() {
  const P = new Map(), stick = $('stick'), knob = $('knob');
  canvas.addEventListener('pointerdown', e => { if (st.bench) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); const left = e.pointerType !== 'mouse' && e.clientX < innerWidth * .45 && ![...P.values()].some(p => p.move); P.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, move: left }); if (left) { stick.hidden = false; stick.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; knob.style.transform = ''; } });
  canvas.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 5) takeOver(); p.x = e.clientX; p.y = e.clientY; if (st.tour) return; if (p.move) { let x = (e.clientX - p.sx) / 52, y = (e.clientY - p.sy) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } input.mx = x; input.mz = -y; knob.style.transform = `translate(${x * 40}px,${y * 40}px)`; } else { const k = e.pointerType === 'mouse' ? .0032 : .0055; cam.yaw += dx * k; cam.pitch = clamp(cam.pitch - dy * k, -1.35, 1.35); } });
  const end = e => { const p = P.get(e.pointerId); if (p?.move) { input.mx = input.mz = 0; stick.hidden = true; } P.delete(e.pointerId); }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  const flash = () => { st.flash = !st.flash; sync(); }, lamps = () => { st.lampT = st.lampT > .5 ? 0 : 1; stir(4); setTimeout(() => stir(4), 350); sync(); }, toggleTour = () => { if (st.bench) return; st.tour = !st.tour; if (st.tour) tourStart(st.frame); sync(); };
  $('bFlash').onclick = flash; $('bOrb').onclick = throwOrb; $('bLamps').onclick = lamps; $('bTour').onclick = toggleTour; $('open').onclick = () => { $('cost').hidden = !hasTime; $('panel').showModal(); hud(); }; $('close').onclick = () => $('panel').close(); $('bench').onclick = benchStart; $('cost').onclick = () => costTest(); $('cost').hidden = !hasTime; $('panel').addEventListener('click', e => { if (e.target === $('panel')) $('panel').close(); });
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('result').value); $('copy').textContent = 'Copied'; } catch { $('result').select(); $('copy').textContent = 'Press and hold to copy'; } setTimeout(() => $('copy').textContent = 'Copy result', 1800); };
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { if (b.dataset.q !== qn) { store.set('deck-quality', b.dataset.q); $('panel').close(); restart(b.dataset.q); } }); document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { setView(+b.dataset.v); });
  addEventListener('keydown', e => { if ($('panel').open || e.repeat || e.metaKey || e.ctrlKey) return; keys[e.code] = 1; if (/^(Key[WASD]|Arrow)/.test(e.code)) { takeOver(); e.preventDefault(); } ({ KeyF: flash, KeyE: throwOrb, KeyL: lamps, KeyT: toggleTour, KeyV: () => { setView((st.view + 1) % VIEWS.length); } })[e.code]?.(); }); addEventListener('keyup', e => keys[e.code] = 0); addEventListener('blur', () => { for (const k in keys) keys[k] = 0; });
  document.addEventListener('visibilitychange', () => last = performance.now());
}

// ============================================================ start
const progress = x => $('bar').style.width = Math.round(x * 100) + '%';
function fail(title, text) { st.run = false; $('boot').hidden = false; $('boot').classList.add('bad'); $('bootT').textContent = title; $('bootS').textContent = text; }
async function start(q) {
  qn = q; if (!navigator.gpu) return fail('This browser has no WebGPU', 'Try Chrome on Android 12 or later, Safari on iOS or iPadOS 26, or a current desktop Chrome, Edge or Safari.');
  const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return fail('No GPU adapter available', 'WebGPU exists here, but the browser would not hand out a GPU. It may be blocked for this device.');
  hasTime = ad.features.has('timestamp-query'); dev = await ad.requestDevice({ requiredFeatures: hasTime ? ['timestamp-query'] : [] }); G.adapter = ad.info; const d = dev;
  d.addEventListener('uncapturederror', e => { console.error(e.error.message); if (!G.err) { G.err = e.error.message; $('note').textContent = 'GPU error: ' + G.err.slice(0, 240); $('note').hidden = false; } }); d.lost.then(i => { if (i.reason !== 'destroyed' && dev === d) fail('The GPU connection was lost', 'Reload the page to continue. ' + i.message); });
  G.qd = () => d.queue.onSubmittedWorkDone(); fmt = navigator.gpu.getPreferredCanvasFormat(); ctx = canvas.getContext('webgpu'); ctx.configure({ device: dev, format: fmt, alphaMode: 'opaque' });
  G.w = 0; G.targets = null; G.queued = 0; G.pace = 1; info.gpu = {}; lastFlash = ''; for (const s of slots) { s.i = 1e9; s.ready = false; } i0 = 1e9; st.scale = ceilScale = 1; ema = 16.7; await setup(progress); panoInit(); sync();
  await new Promise((ok, no) => { const tick = () => { try { frame(1 / 60, true); } catch (e) { return no(e); } const r = slots.filter(s => s.ready).length / SLOTS, p = pano.ready ? 1 : pano.done / pano.order.length; progress(.6 + .2 * r + .2 * p); d.queue.onSubmittedWorkDone().then(() => r < 1 || p < 1 || sunDirty ? requestAnimationFrame(tick) : ok()); }; tick(); });
  for (let k = 0; k < 160 / Qs.units; k++) frame(1 / 60, true); await d.queue.onSubmittedWorkDone(); // light settles before the first picture
  $('boot').hidden = true; st.run = true; last = performance.now(); requestAnimationFrame(loop);
}
async function restart(q) { st.run = false; $('boot').hidden = false; progress(0); const d = dev; dev = null; d.destroy(); pending.clear(); inbox = []; worker?.terminate(); startWorker(); try { await start(q); } catch (e) { fail('The engine could not start', e.message); } }
export async function boot(keep = {}) {
  canvas = $('view'); home(); if (keep.x != null) { Object.assign(cam, { x: keep.x, z: clamp(keep.z, .6, 23.4), yaw: keep.yaw, pitch: keep.pitch }); st.tour = !!keep.tour; } tourStart(); controls(); startWorker();
  const phone = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/.test(navigator.userAgent), q = store.get('deck-quality'); try { await start(QUALITY[q] ? q : phone ? 'low' : 'medium'); } catch (e) { console.error(e); fail('The engine could not start', e.message); }
}
globalThis.engine = { cam, st, orbs, info, G, pano, setView, frame, costTest, simulate, throwOrb, stir, vis, W, boot };

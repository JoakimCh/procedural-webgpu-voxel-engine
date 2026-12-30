// How much more could this device draw? Run inside the started game, with its own loop held still, so memory counts on top of the game's.
//   node tools/device.mjs all headroom
// reads: what one more texture read costs, for every pixel of a picture of a million pixels, by the kind of read. Times are GPU time under full load.
// memory: 16 MB textures are added, filled and drawn until one fails or CAP is reached. The cap is there because phones and tablets share this
// memory with everything else that runs: past it, Android ends other apps.
import { E } from './kit.js';
const CAP = 768, SIDE = 1024, dev = () => E.G.dev, U = GPUTextureUsage, median = a => a.sort((x, y) => x - y)[a.length >> 1];
const made = []; const tex = (size, layers, mips = 1) => { const t = dev().createTexture({ size: [size, size, layers], format: 'rgba8unorm', mipLevelCount: mips, usage: U.TEXTURE_BINDING | U.RENDER_ATTACHMENT }); made.push(t); return t; };
const clean = () => { for (const t of made.splice(0)) t.destroy(); };
const FULL = `@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4. - 1., f32(i >> 1u) * 4. - 1., 0., 1.); }\n`;
async function pipe(code) { const m = dev().createShaderModule({ code: FULL + code }); return dev().createRenderPipelineAsync({ layout: 'auto', vertex: { module: m }, fragment: { module: m, targets: [{ format: 'rgba8unorm' }] }, primitive: { topology: 'triangle-list' } }); }
const NOISE = `fn n(p: vec2u) -> vec4f { var q = (p.x * 1597334677u) ^ (p.y * 3812015801u); q = (q ^ (q >> 15u)) * 2654435769u; return vec4f(vec4u(q, q >> 8u, q >> 16u, q >> 24u) & vec4u(255u)) / 255.; }\n`;
async function fill(ts) { // noise, so that the driver cannot pack a flat picture into nothing
  const p = await pipe(NOISE + '@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f { return n(vec2u(p.xy)); }'), e = dev().createCommandEncoder();
  for (const t of ts) for (let l = 0; l < t.depthOrArrayLayers; l++) for (let m = 0; m < t.mipLevelCount; m++) { const r = e.beginRenderPass({ colorAttachments: [{ view: t.createView({ dimension: '2d', baseArrayLayer: l, arrayLayerCount: 1, baseMipLevel: m, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(p); r.draw(3); r.end(); } dev().queue.submit([e.finish()]); await dev().queue.onSubmittedWorkDone(); }
// Milliseconds for one picture. As many as fill a fifth of a second, so that the clock is up and waiting for the answer hardly counts.
async function time(p, groups, target) { const go = async n => { const t = performance.now(); for (let k = 0; k < n; k += 4) { const e = dev().createCommandEncoder(); for (let q = 0; q < 4; q++) { const r = e.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(p); groups.forEach(g => { r.setBindGroup(0, g); r.draw(3); }); r.end(); } dev().queue.submit([e.finish()]); } await dev().queue.onSubmittedWorkDone(); return performance.now() - t; };
  let n = 4; while (await go(n) < 200 && n < 4096) n *= 2; const a = []; for (let k = 0; k < 5; k++) a.push(await go(n) / n); return median(a); }
const bind = (p, ...r) => dev().createBindGroup({ layout: p.getBindGroupLayout(0), entries: r.map((resource, binding) => ({ binding, resource })) });
export const checks = {
  async reads() {
    try { const mips = 11, T = tex(1024, 16, mips); await fill([T]); const target = tex(SIDE, 1).createView(), out = {}, all = T.createView({ dimension: '2d-array' });
      const lin = (o = {}) => dev().createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', ...o });
      // Read i goes to layer i: a picture of its own, as different materials would be. The same layer again would come out of the cache.
      const code = (n, uv, grad, level) => `@group(0) @binding(0) var t: texture_2d_array<f32>; @group(0) @binding(1) var s: sampler; @fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f { let q = p.xy / ${SIDE}.; var c = vec4f(q, 0., 0.);\n${Array.from({ length: n }, (_, i) => level === undefined ? `c += textureSampleGrad(t, s, ${uv} + ${(i * .137).toFixed(3)}, ${i}, ${grad});` : `c += textureSampleLevel(t, s, ${uv} + ${(i * .137).toFixed(3)}, ${i}, ${level});`).join('\n')}\nreturn c * .06; }`;
      const flat = 'vec2f(1. / 1024., 0.), vec2f(0., 1. / 1024.)', kinds = { plain: ['q', flat, lin()], 'between two sizes': ['q * 1.5', 'vec2f(1.5 / 1024., 0.), vec2f(0., 1.5 / 1024.)', lin()],
        // The same place and scale, read at one size only: by the sampler, by a level without a fraction, and with a level that needs both
        'nearest size': ['q * 1.5', 'vec2f(1.5 / 1024., 0.), vec2f(0., 1.5 / 1024.)', lin({ mipmapFilter: 'nearest' })], 'level 1.0': ['q * 1.5', '', lin(), 'floor(1. + p.x * 1e-9)'], 'level 0.5': ['q * 1.5', '', lin(), '.5 + p.x * 1e-9'], 'level 1.5': ['q * 1.5', '', lin(), '1.5 + p.x * 1e-9'], 'level 1.0, scale 2': ['q * 2.', '', lin(), '1. + 0. * p.x'], 'level 1.5, scale 2.8': ['q * 2.8', '', lin(), '1.5 + p.x * 1e-9'],
        'slanted, sharp (4x)': ['q * vec2f(1., 4.)', 'vec2f(1. / 1024., 0.), vec2f(0., 4. / 1024.)', lin({ maxAnisotropy: 4 })], scattered: ['fract(q * 97.31 + q.yx * 61.7)', flat, lin()] };
      for (const [name, [uv, grad, s, level]] of Object.entries(kinds)) { const ms = []; for (const n of [4, 16]) { const p = await pipe(code(n, uv, grad, level)); ms.push(await time(p, [bind(p, all, s)], target)); } out[name] = +((ms[1] - ms[0]) / 12).toFixed(3); }
      const p = await pipe(code(1, 'q', flat)); return { ok: true, 'ms per read': out, 'ms for an empty picture with one': +(await time(p, [bind(p, all, lin())], target)).toFixed(2), 'reads in 1 ms': +(1 / out.plain).toFixed(1), packed: [...(await navigator.gpu.requestAdapter()).features].filter(f => f.startsWith('texture-compression')) };
    } finally { clean(); }
  },
  async memory() {
    const target = tex(SIDE, 1).createView(), p = await pipe('@group(0) @binding(0) var t: texture_2d<f32>; @fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f { return textureLoad(t, vec2u(p.xy) * 2u, 0); }'), steps = [], ts = []; let why = `stopped at the cap of ${CAP} MB`;
    try { while (ts.length * 16 < CAP) { dev().pushErrorScope('out-of-memory'); const more = Array.from({ length: 4 }, () => tex(2048, 1)); if (await dev().popErrorScope()) { why = 'out of memory'; break; } await fill(more); ts.push(...more); if (ts.length % 16 === 0) steps.push([ts.length * 16, +(await time(p, ts.map(t => bind(p, t.createView())), target) / ts.length).toFixed(2)]); }
      return { ok: true, MB: ts.length * 16, why, 'ms to draw each, by MB': steps }; } finally { clean(); }
  },
};

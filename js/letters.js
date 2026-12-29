// Draws the letters of all signs in view: one instance per letter, a distance-field font made by font.js, lit like the marks on walls.
import { G, SLOTS } from './state.js';
import { GLYPH, MAXG } from './plates.js';
import { fontAtlas, ATLAS } from './font.js';

export function makeLetters(sceneL, module) {
  const dev = G.dev, V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT, [w, h] = ATLAS, t = dev.createTexture({ size: [w, h], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  dev.queue.writeTexture({ texture: t }, fontAtlas(), { bytesPerRow: w }, [w, h]); G.text = dev.createBuffer({ size: SLOTS * MAXG * GLYPH, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const L = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | F, texture: {} }, { binding: 1, visibility: F, sampler: {} }] }); G.bgText = dev.createBindGroup({ layout: L, entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: G.sLin }] });
  const one = { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  return dev.createRenderPipelineAsync({ layout: dev.createPipelineLayout({ bindGroupLayouts: [sceneL, L] }), vertex: { module, entryPoint: 'vsText', buffers: [{ arrayStride: GLYPH, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'uint32' }] }] }, fragment: { module, entryPoint: 'fsText', targets: [{ format: 'rgb10a2unorm', blend: { color: one, alpha: { operation: 'add', srcFactor: 'zero', dstFactor: 'one' } } }] }, primitive: { topology: 'triangle-strip' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal', depthBias: -2, depthBiasSlopeScale: -1 }, multisample: { count: 4 } });
}
export function sendLetters(s, up) { // up: its deck, seen from yours
  if (!s.glyphs) return; const n = s.glyphs * GLYPH, buf = up ? s.text.slice(0, n) : s.text; if (up) { const f = new Float32Array(buf); for (let k = 1; k < f.length; k += GLYPH / 4) f[k] += up * 4; } G.dev.queue.writeBuffer(G.text, s.id * MAXG * GLYPH, buf, 0, n); }
export function drawLetters(p, vis) {
  if (!G.pText) return; let on = false; for (const { id, s, d } of vis) { if (!s.glyphs || d > 20) continue; if (!on) { on = true; p.setPipeline(G.pText); p.setBindGroup(1, G.bgText); p.setVertexBuffer(0, G.text); } p.draw(4, s.glyphs, 0, id * MAXG); }
}

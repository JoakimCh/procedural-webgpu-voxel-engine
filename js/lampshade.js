// Shadows of the ceiling lamps, remembered. A lamp hangs still, and so does nearly everything under it, so each one gets a picture of what it
// sees, drawn from the real shapes once and kept until something in its cell has moved. One picture per cell of the window, in the same ring.
//
// The probes already hold every lamp's light, softened over 25 cm. So that nothing is counted twice they also remember how much of their own
// cell's lamp they saw, and a pixel only swaps that share for what the picture says: see lampLight() in shaders.js. Without a picture nothing changes.
// A lamp lights other cells too. There its shadows stay as soft as the probes make them, and towards an open side the sharp ones fade out.
import * as W from './world.js';
import { G, slots, RING, SLOTS } from './state.js';
import { edge } from './deck.js';
import { doors, drawDoor } from './doors.js';
import { live, drawObject } from './objects.js';
import { bots } from './bots.js';
import { LAMPVIEW } from './shaders.js';

const { RS } = W, OPENING = 2, GAP = 4;
const CODE = LAMPVIEW + /* wgsl */`
@group(0) @binding(0) var<uniform> lamp: vec4f;
@vertex fn vs(@location(0) p: vec4f, @location(4) room: vec4f, @location(5) turn: vec4f) -> @builtin(position) vec4f {
  let l = p.xyz * 8.; let q = vec3f(turn.x * l.x + turn.y * l.z, l.y, turn.x * l.z - turn.y * l.x) + room.xyz - lamp.xyz; let d = -q.y;
  return vec4f(q.x / WIDE, -q.z / WIDE, (LNEAR * d - 1.) * LDEEP, d);
}`;
const kept = Array.from({ length: RING }, () => ({ i: 1e9, j: 0, d: 0, key: '', open: 0 })); let next = 0, own = null;
export const lampInfo = { drawn: 0 };
// The texture is always there, since the scene's bind group names it. Turned off it is one pixel.
export function makeLampShades(vertex) {
  const n = G.Qs.shade, dev = G.dev, F = GPUTextureUsage; for (const k of kept) k.i = 1e9; own = null;
  G.lampS = dev.createTexture({ size: [n || 1, n || 1, n ? RING : 1], format: 'depth16unorm', usage: F.TEXTURE_BINDING | F.RENDER_ATTACHMENT }); if (!n) return;
  const module = dev.createShaderModule({ label: 'lamp shadows', code: CODE }), at = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), views = kept.map((_, k) => G.lampS.createView({ dimension: '2d', baseArrayLayer: k, arrayLayerCount: 1 }));
  dev.createRenderPipelineAsync({ layout: 'auto', vertex: { module, buffers: vertex }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth16unorm', depthWriteEnabled: true, depthCompare: 'less', depthBias: 6, depthBiasSlopeScale: 2 } })
    .then(pipe => { if (dev === G.dev) own = { pipe, at, views, bg: dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: at } }] }) }; }, e => console.error(e.message));
}
// For the shader: 0 while this cell has no picture, else 1 + which of its sides are open (x-, x+, z-, z+)
export const shadeOf = (s, k) => { const q = kept[k]; return own && q.i === s.i && q.j === s.j && q.d === s.d ? 1 + q.open : 0; };
const things = s => live.filter(o => Math.floor(o.x / RS) === s.i && Math.floor(o.z / RS) === s.j && !bots.includes(o));
const doorsOf = s => doors.filter(d => d.has && d.d === s.d && (d.ax ? d.i === s.i && (d.j === s.j || d.j === s.j + 1) : d.j === s.j && (d.i === s.i || d.i === s.i + 1)));
// At most one picture a frame: first the cells that have none, then one after the other is asked if anything moved. What is still moving waits.
export function drawLampShades(enc, timestampWrites) {
  if (!own) return; let k = kept.findIndex((q, n) => { const s = slots[n]; return s.ready && !s.out && s.lamp?.r > 0 && !(q.i === s.i && q.j === s.j && q.d === s.d); }); if (k < 0) k = next = (next + 1) % RING;
  const s = slots[k], q = kept[k]; if (!s.ready || s.out || !(s.lamp?.r > 0)) return; const same = q.i === s.i && q.j === s.j && q.d === s.d, T = things(s), D = doorsOf(s);
  if (same && (T.some(o => o.t !== o.open || o.awake > 0) || D.some(d => d.t > 0 && d.t < 1))) return;
  const key = s.built + '|' + T.map(o => `${o.id},${o.x.toFixed(2)},${o.y.toFixed(2)},${o.z.toFixed(2)},${o.yaw.toFixed(2)},${o.t}`).join() + '|' + D.map(d => d.k + ':' + d.t).join(); if (same && key === q.key) return;
  const side = [edge(0, s.i, s.j), edge(0, s.i + 1, s.j), edge(1, s.i, s.j), edge(1, s.i, s.j + 1)]; Object.assign(q, { i: s.i, j: s.j, d: s.d, key, open: side.reduce((a, t, n) => a | (t === OPENING || t === GAP) << n, 0) });
  G.dev.queue.writeBuffer(own.at, 0, new Float32Array([s.lamp.x, s.lamp.y, s.lamp.z, 0]));
  const p = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: own.views[k], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, timestampWrites });
  p.setPipeline(own.pipe); p.setBindGroup(0, own.bg); p.setVertexBuffer(0, G.vb); p.setVertexBuffer(1, G.rooms); p.setIndexBuffer(G.ib, 'uint16'); if (s.ni) p.drawIndexed(s.ni, 1, s.id * W.MAXI, s.id * W.MAXV, s.id); for (const d of D) drawDoor(p, d); for (const o of T) drawObject(p, o); p.end(); lampInfo.drawn++;
}

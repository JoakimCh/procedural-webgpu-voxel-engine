// ALL WGSL. Nothing here is loaded from disk or network at run time except this file.

import { RS, VR, VY, NX, NZ, OPEN, DOOR, ARCH, WIN, SHUT } from './world.js';

// The world's layout, written into the shaders from world.js so it is defined once.
const f = x => x.toFixed(4), shape = t => `vec4f(${OPEN[t].map(f).join(', ')})`;
const LAYOUT = `
const RS = ${f(RS)}; const NX = ${NX}; const NZ = ${NZ};    // room size (m), loaded rooms
const VOX = vec3i(${NX * VR}, ${VY}, ${NZ * VR});           // voxel window
const GRID = vec3f(${f(NX * RS)}, ${f(VY / 4)}, ${f(NZ * RS)});   // the same in metres
const ZW = ${f(NZ * RS)};                                   // plane of the outer windows
const SUNR = ${f(2 * RS)};                                  // how far in the sun can reach
`;

// One source, two precisions: H is a 16-bit float where the GPU has them, otherwise 32-bit. half() writes the lines that go in front.
// H, H2, H3, H4: colours and masks. L, L3: directions. Positions and texture coordinates stay f32.
// The largest 16-bit value is 65504 and the smallest step near 1 is 0.001, so squares of bright colours and 1 - dot(n, h)^2 need care.
// Mode 0: all 32 bit, 1: colours in 16, 2: directions and highlights too (the default).
export const half = mode => (mode ? 'enable f16;\n' : '') + `const LEAN = ${mode === 2};\n` + [['H', mode > 0], ['L', mode === 2]].map(([a, on]) => ['', '2', '3', '4'].map(n => `alias ${a}${n} = ${n ? `vec${n}<${on ? 'f16' : 'f32'}>` : on ? 'f16' : 'f32'};\n`).join('')).join('');

// ---------------------------------------------------------------- shared by every scene pass
export const COMMON = LAYOUT + /* wgsl */`
struct Lamp { p: vec4f, c: vec4f, h: vec4f };          // p.xyz centre, c.rgb power, h.xy half size
struct U {
  vp: mat4x4f, flashVP: mat4x4f,
  cam: vec4f,        // xyz, time
  right: vec4f, up: vec4f, fwd: vec4f,                  // right.w / up.w = tan(fov/2)
  flashP: vec4f, flashD: vec4f,                         // flashP.w = on
  bounceP: vec4f, bounceC: vec4f,                       // the flashlight's one bounce light
  sunD: vec4f, sunC: vec4f,
  grid: vec4f,       // loaded window: min x (m), width (m), frame number, view mode
  pano: vec4f,       // anchor x of pano 0, of pano 1, blend 0..1, brightness
  res: vec4f,        // render size, reflection steps, lamp scale
  orbP: array<vec4f,4>, orbC: array<vec4f,4>,
  lamps: array<Lamp,${NX * NZ}>,
  botP: vec4f, botD: vec4f, botC: vec4f,                // robot headlamp: position (w = on), direction, colour
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var sMat: sampler;
@group(0) @binding(2) var sGrid: sampler;               // wraps in x: the voxel window is a ring buffer
@group(0) @binding(3) var sLin: sampler;
@group(0) @binding(4) var sCmp: sampler_comparison;
@group(0) @binding(5) var tVox: texture_3d<f32>;
@group(0) @binding(6) var tPA: texture_3d<f32>;         // probe: mean radiance * valid, valid
@group(0) @binding(7) var tPB: texture_3d<f32>;         // probe: dominant light direction * strength
@group(0) @binding(8) var tMA: texture_2d_array<f32>;   // sqrt(albedo), roughness
@group(0) @binding(9) var tMN: texture_2d_array<f32>;   // normal.xy, height, cavity
@group(0) @binding(10) var tField: texture_2d<f32>;     // decay: water, moss, rust, dirt
@group(0) @binding(11) var tSun: texture_depth_2d;
@group(0) @binding(12) var tFlash: texture_depth_2d;
@group(0) @binding(13) var tFog: texture_3d<f32>;
@group(0) @binding(14) var tPano0: texture_2d<f32>;
@group(0) @binding(15) var tPano1: texture_2d<f32>;
@group(0) @binding(18) var sLinW: sampler;              // trilinear, wraps
@group(0) @binding(16) var tMirror: texture_2d<f32>;    // the rooms, mirrored in the floor plane
@group(0) @binding(17) var tRooms: texture_2d<f32>;     // far corridor table, 5 texels per room

const PI = 3.14159265;
const FOGR = 26.;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(.2126, .7152, .0722)); }
fn hash3(p: vec3u) -> vec3f { var v = p * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3f(v) * (1. / 4294967296.); }
fn slotOf(room: vec2i) -> i32 { return ((room.x % NX) + NX) % NX + clamp(room.y, 0, NZ - 1) * NX; }

// ---- probes: irradiance / PI for a normal
struct Pr { c: vec3f, d: vec3f, v: f32 };
fn probe(p: vec3f) -> Pr {
  let q = p / GRID; let a = textureSampleLevel(tPA, sGrid, q, 0.); let b = textureSampleLevel(tPB, sGrid, q, 0.);
  let k = 1. / max(a.a, .02);                           // divide by validity: solid neighbours don't darken or leak
  return Pr(a.rgb * k, b.xyz * k, a.a);
}
fn irr(s: Pr, n: vec3f) -> vec3f {                      // non-linear L1 reconstruction: never negative
  let l = length(s.d); let r = clamp(l, 0., .95); let q = max(.5 + .5 * dot(n, s.d) / max(l, 1e-4), 0.);
  let a = (1. - r) / (1. + r); return s.c * (a + (1. - a) * (2. + 2. * r) * pow(q, 1. + 2. * r));
}

// ---- voxel ray march (exact grid traversal)
struct Hit { t: f32, n: vec3f, alb: vec3f, a: f32, z: f32 };  // a: 0 miss, .5 solid, 1 glowing; z: which side a miss left by
fn vox(c: vec3i) -> vec4f { return textureLoad(tVox, vec3i(((c.x % VOX.x) + VOX.x) % VOX.x, c.y, c.z), 0); }
fn leap(a: f32) -> i32 { return select(0, max(i32(a * 255. + .5) - 1, 0), a < .1); }   // empty voxels know how far away the nearest solid is
fn trace(o: vec3f, d: vec3f, maxT: f32, steps: i32) -> Hit {
  let p = o * 4.; var c = vec3i(floor(p)); let fw = d >= vec3f(0.); let sg = select(vec3i(-1), vec3i(1), fw);
  let inv = 1. / select(min(d, vec3f(-1e-5)), max(d, vec3f(1e-5)), fw); let x0 = i32(round(u.grid.x * 4.)); let lim = maxT * 4.; var r = leap(vox(c).a);
  for (var i = 0; i < steps; i++) {                     // each step crosses the whole empty cube around c
    let tm = (select(vec3f(c - r), vec3f(c + 1 + r), fw) - p) * inv; let t = min(tm.x, min(tm.y, tm.z)); if (t > lim) { break; }
    let e = c + sg * (r + 1); let q = clamp(vec3i(floor(p + d * t)), c - r, c + r); var m = vec3f(0.);
    if (tm.x <= t) { c = vec3i(e.x, q.y, q.z); m.x = 1.; } else if (tm.y <= t) { c = vec3i(q.x, e.y, q.z); m.y = 1.; } else { c = vec3i(q.x, q.y, e.z); m.z = 1.; }
    let n = -m * vec3f(sg);
    if (c.z < 0 || c.z >= VOX.z) { return Hit(t * .25, n, vec3f(0.), 0., f32(sg.z)); }
    if (c.y < 0 || c.y >= VOX.y || c.x < x0 || c.x >= x0 + VOX.x) { break; }
    let v = vox(c); if (v.a > .1) { return Hit(t * .25, n, v.rgb, v.a, 0.); } r = leap(v.a);
  }
  return Hit(maxT, vec3f(0.), vec3f(0.), 0., 0.);
}
fn blocked(o: vec3f, q: vec3f) -> bool { let e = q - o; let l = length(e); return trace(o, e / l, l - .05, 48).a > .1; }

// ---- sun: every ray must pass the outer window wall, so the shadow map IS that wall (2048x256 for 42 m)
fn sunVis(p: vec3f) -> f32 {
  let t = (ZW - p.z) / u.sunD.z; let q = p.xy + u.sunD.xy * t; let uv = vec2f((q.x - u.grid.x) / GRID.x, q.y * .25);
  let s = textureSampleCompareLevel(tSun, sCmp, clamp(uv, vec2f(0.), vec2f(1.)), (ZW - p.z) / SUNR);
  return select(0., s, uv.x > 0. && uv.x < 1. && q.y > .74 && q.y < 3.26 && p.z > ZW - SUNR);   // only between sill and lintel
}
// ---- flashlight cone + shadow map
fn flash(p: vec3f, soft: bool) -> vec4f {               // rgb light, a = visibility
  let e = u.flashP.xyz - p; let r2 = dot(e, e); let l = e / sqrt(r2); let ca = dot(-l, u.flashD.xyz);
  if (u.flashP.w < .5 || ca < .80) { return vec4f(0.); }
  let h = u.flashVP * vec4f(p, 1.); let s = h.xyz / h.w; let uv = vec2f(s.x * .5 + .5, .5 - s.y * .5);
  var v = 0.; let px = 1.3 / f32(textureDimensions(tFlash).x);
  if (soft) { v = .5 * (textureSampleCompareLevel(tFlash, sCmp, uv + vec2f(px, px * .5), s.z - .0006) + textureSampleCompareLevel(tFlash, sCmp, uv - vec2f(px, px * .5), s.z - .0006)); }
  else { v = textureSampleCompareLevel(tFlash, sCmp, uv, s.z - .0006); }
  let spot = smoothstep(.80, .96, ca) * (.55 + .45 * smoothstep(.965, .99, ca));
  return vec4f(vec3f(1., .94, .84) * 26. * spot * v / (r2 + 3.), v);
}
// ---- far view: colour + distance panorama, corrected for where the eye really is
// Each half of the map is a hemisphere flattened to a square: no trigonometry, sharpest straight out of the
// window, and walls and floors outside stay aligned with the texels.
fn panoUV(d: vec3f) -> vec2f {
  let q = clamp(vec2f(d.x, -d.y) / (abs(d.z) + max(abs(d.x), abs(d.y))) * .5 + .5, vec2f(.001), vec2f(.999));
  return vec2f(q.x * .5 + select(0., .5, d.z > 0.), q.y);
}
fn pano1(t: texture_2d<f32>, ax: f32, o: vec3f, d: vec3f, n: i32) -> vec3f {
  let a = vec3f(ax, 2., select(0., ZW, d.z > 0.)); let e = o - a; var q = d; var s = 60.;
  for (var i = 0; i < n; i++) {                         // fixed-point search for the distance that agrees with the map
    let w = e + d * s; let l = length(w); q = w / l; if (q.z * d.z <= 0.) { q = d; break; }
    s = max(s + min(textureSampleLevel(t, sLin, panoUV(q), 0.).a, 6000.) - l, 1.);
  }
  let w = normalize(e + d * s); return textureSampleLevel(t, sLin, panoUV(select(d, w, w.z * d.z > 0.)), 0.).rgb;
}
fn sky(o: vec3f, d: vec3f, n: i32) -> vec3f {
  var c = vec3f(0.); let k = u.pano.z;
  if (k < 1.) { c += pano1(tPano0, u.pano.x, o, d, n) * (1. - k); }
  if (k > 0.) { c += pano1(tPano1, u.pano.y, o, d, n) * k; }
  return c * u.pano.w;
}
fn decode(c: vec3f) -> vec3f { let q = c * c; return q / max(1. - max(q.r, max(q.g, q.b)), .004); }
fn encode(c: vec3f) -> vec4f { return vec4f(sqrt(c / (1. + max(c.r, max(c.g, c.b)))), 1.); }   // HDR into 10 bits; resolves cleanly
`;

// ---------------------------------------------------------------- near: geometry
const VERTEX = /* wgsl */`
struct VI { @location(0) p: vec4f, @location(1) n: vec4f, @location(2) c: vec4f, @location(3) uv: vec2f, @location(4) room: vec4f, @location(5) turn: vec4f, @location(6) tint: vec4f };   // per instance: place, turn (cos, sin) and decay offset, tint
fn spin(p: vec3f, t: vec4f) -> vec3f { return vec3f(t.x * p.x + t.y * p.z, p.y, t.x * p.z - t.y * p.x); }
fn place(v: VI) -> vec3f {
  var w = spin(v.p.xyz * 8., v.turn) + v.room.xyz;
  let s = v.p.w * .035; w.x += s * sin(u.cam.w * 1.3 + w.z * 3. + w.y * 2.); w.z += s * cos(u.cam.w * 1.1 + w.x * 3.);
  return w;
}`;
export const DEPTH = COMMON + VERTEX + /* wgsl */`
@vertex fn vsFlash(v: VI) -> @builtin(position) vec4f { return u.flashVP * vec4f(place(v), 1.); }
@vertex fn vsSun(v: VI) -> @builtin(position) vec4f {
  let p = place(v); let t = (ZW - p.z) / u.sunD.z; let q = p.xy + u.sunD.xy * t;
  return vec4f((q.x - u.grid.x) / GRID.x * 2. - 1., 1. - q.y * .5, (ZW - p.z) / SUNR, 1.);
}`;

export const SCENE = COMMON + VERTEX + /* wgsl */`
override Q: i32 = 0;                                    // 0 low, 1 medium, 2 high
override OFF: i32 = 0;                                  // cost test: 1 rust+moss layer, 2 parallax+micro, 4 mirror, 8 probe light, 16 flashlight, 32 fog, 64 all shading, 128 window view, 256 sun, 512 debug views.
// Rooms are drawn with the variant that lacks what they cannot need: unused code still costs registers on a phone GPU.
fn on(b: i32) -> bool { return (OFF & b) == 0; }
struct VO { @builtin(position) @invariant pos: vec4f, @location(0) @interpolate(perspective, centroid) w: vec3f, @location(1) n: vec3f, @location(2) c: vec4f, @location(3) uv: vec2f, @location(4) @interpolate(flat, either) m: u32, @location(5) @interpolate(flat, either) glow: f32, @location(6) @interpolate(flat, either) home: vec2f };   // home: moved objects keep the rust they started with
@vertex fn vs(v: VI) -> VO {
  let w = place(v); return VO(u.vp * vec4f(w, 1.), w, spin(v.n.xyz, v.turn), vec4f(v.c.rgb * v.tint.rgb * 2.008, v.c.a), v.uv * 8., u32(round(v.n.w * 127.)), v.room.w, v.turn.zw);
}
fn p5(x: f32) -> f32 { let y = x * x; return y * y * x; }
fn ggx(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: f32) -> f32 {
  let h = normalize(v + l); let a = max(rough * rough, .003); let nh = max(dot(n, h), 0.); let lh = max(dot(l, h), .1);
  let k = nh * nh * (a * a - 1.) + 1.; return a * a / (4. * k * k * max(lh * lh, .1) * (rough + .5)) * (f0 + (1. - f0) * p5(1. - lh));
}
// The same helpers as above, in half precision, for the shaders that run per pixel.
struct Ph { c: H3, d: L3, v: H };
fn probeH(p: vec3f) -> Ph {
  let q = p / GRID; let a = H4(textureSampleLevel(tPA, sGrid, q, 0.)); let b = textureSampleLevel(tPB, sGrid, q, 0.);
  let k = 1. / max(a.a, .02); return Ph(a.rgb * k, L3(b.xyz) * L(k), a.a);
}
fn irrH(s: Ph, n: H3) -> H3 {
  let d = H3(s.d); let l = length(d); let r = clamp(l, 0., .95); let q = max(.5 + .5 * dot(n, d) / max(l, 1e-4), 0.);
  let a = (1. - r) / (1. + r); return s.c * (a + (1. - a) * (2. + 2. * r) * pow(q, 1. + 2. * r));
}
fn decodeH(c: H3) -> H3 { let q = c * c; return q / max(1. - max(q.r, max(q.g, q.b)), .004); }
fn encodeH(c: H3) -> H3 { return sqrt(c / (1. + max(c.r, max(c.g, c.b)))); }
fn p5H(x: H) -> H { let y = x * x; return y * y * x; }
fn ggxH(n: L3, v: L3, l: L3, rough: H, f0: H) -> H {
  if (!LEAN) { return H(min(ggx(vec3f(n), vec3f(v), vec3f(l), f32(rough), f32(f0)), 2000.)); }   // the peak would overflow
  // 1 - dot(n, h)^2 loses everything in 16 bits near a highlight; the cross product keeps it. Roughness has a floor for the same reason.
  let h = normalize(v + l); let a = H(max(rough * rough, .01)); let nh = H(max(dot(n, h), 0.)); let lh = H(max(dot(l, h), .1)); let x = H3(cross(n, h));
  let k = a / (nh * nh * a * a + dot(x, x)); return min(k * k / (4. * max(lh * lh, .1) * (rough + .5)) * (f0 + (1. - f0) * p5H(1. - lh)), 2000.);
}
fn fogH(c: H3, w: vec3f, px: vec2f) -> H3 {
  let k = sqrt(min(distance(w, u.cam.xyz) / FOGR, 1.)); let n = f32(textureDimensions(tFog).z);
  let f = H4(textureSampleLevel(tFog, sLin, vec3f(px / u.res.xy, k - .5 / n), 0.)); return c * f.a + f.rgb * f.rgb * 4.;
}
fn fog(c: vec3f, w: vec3f, px: vec2f) -> vec3f {
  let k = sqrt(min(distance(w, u.cam.xyz) / FOGR, 1.)); let n = f32(textureDimensions(tFog).z);
  let f = textureSampleLevel(tFog, sLin, vec3f(px / u.res.xy, k - .5 / n), 0.); return c * f.a + f.rgb * f.rgb * 4.;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  if (!on(64)) { return vec4f(i.c.rgb * abs(i.n.y * .5 + .5), 1.); }
  let ray = i.w - u.cam.xyz; let dist = length(ray); let V = L3(-ray / dist); let N0 = L3(normalize(i.n)); let px = i.pos.xy;
  let dith = fract(52.9829189 * fract(dot(px, vec2f(.06711056, .00583715)))) - .5;
  let leaf = i.m == 6u; let glow = i.m == 15u; let layer = select(min(i.m, 5u), 5u, leaf);
  let T = select(normalize(cross(L3(0., 1., 0.), N0) + L3(1e-5, 0., 0.)), L3(1., 0., 0.), abs(N0.y) > .9); let B = cross(N0, T);
  var uv = i.uv; let near = clamp(1.6 - dist * .3, 0., 1.);

  let gx = dpdx(i.uv); let gy = dpdy(i.uv); let F = H4(textureSample(tField, sGrid, (i.w.xz + i.home) / GRID.xz)); let vc = H4(i.c);
  let lod = max(.5 * log2(max(dot(gx, gx), dot(gy, gy))) + f32(textureNumLevels(tMA) - 1u), 0.);
  // Parallax: slide the texture along the view by its own height. Off on low.
  if (Q > 0 && on(2) && near > 0. && !leaf) {
    let vt = vec2f(f32(dot(V, T)), f32(dot(V, B))) / max(f32(dot(V, N0)), .25) * .011 * near;
    // Read the height as blurred as the shift is long. Otherwise neighbouring pixels land in or jump over a groove, which draws dashes.
    let hl = max(lod, log2(length(vt) * f32(textureDimensions(tMN).x) + 1.) + .5);
    for (var k = 0; k < 1 + Q; k++) { let h = textureSampleLevel(tMN, sLinW, uv, layer, hl).b; uv = mix(uv, i.uv + vt * (h - 1.), .75); }
  }
  let ma = H4(textureSample(tMA, sMat, uv, layer)); let mn = H4(textureSample(tMN, sLinW, uv, layer)); let up = H(N0.y); let h = mn.b;
  // Rust and moss share one packed layer: colour ramp, normal, height. Skip it where decay and height rule both out.
  let edge = H(max(0., .25 - abs(i.w.y - .5) * .2)); let low = select(H(smoothstep(1.7, .2, i.w.y) * .8), 1., up > .6);
  let rs = F.b * 1.05 - .42 - h * .5 + edge; let ms = F.g * low * 1.25 - .32 - h * .42; var rn = H4(.5);
  if (on(1) && max(rs, ms) > -.3 && !leaf && !glow) { rn = H4(textureSampleLevel(tMA, sLinW, uv * .73 + .31, 6, max(lod - .45, 0.))); }
  var micro = H2(0.); if (Q > 0 && on(2) && near > 0.) { micro = H2((textureSampleLevel(tMN, sLinW, uv * 5.3, 5, lod + 2.4).xy - .5) * near); }

  // Decay, blended along the height map so it settles into gaps and creeps over edges.
  var alb = ma.rgb * ma.rgb * vc.rgb * vc.rgb * 1.7; var rough = ma.a; var nt = mn.xy * 2. - 1.; var cav = mn.a;
  let stain = F.a * .925; alb *= 1. - .45 * stain * (1. - .5 * h);
  let metal = i.m < 3u;
  let rk = select(0., smoothstep(.0, .22, rs + (rn.b - .5) * .7), metal);
  alb = mix(alb, mix(H3(.055, .032, .022), H3(.27, .125, .06), rn.a), rk); rough = mix(rough, .85, rk); nt = mix(nt, rn.xy * 2. - 1., rk);
  let mk = select(smoothstep(.0, .3, ms + (rn.b - .5) * .8), 0., leaf || glow || up < -.5);
  let mg = mix(H3(.045, .075, .012), H3(.13, .17, .03), rn.b); alb = mix(alb, mg, mk); rough = mix(rough, .95, mk); nt = mix(nt, (rn.xy * 2. - 1.) * 1.7, mk);
  var wet = H(0.); if (up > .9 && i.w.y < .27) { wet = smoothstep(.0, .2, F.r * 1.25 - .34 - h * .22) * (1. - mk * .7); }
  let damp = clamp(F.r * 1.6, 0., 1.) * H(select(.25, 1., up > .6)); alb *= 1. - .45 * max(damp * .7, wet); rough = mix(rough, rough * .55, damp * (1. - mk));
  rough = mix(rough, .03, wet); nt += micro * 1.2; nt *= 1. - smoothstep(.0, .55, wet); cav = mix(cav, 1., wet);
  if (wet > .01) { let q = i.w.xz; let t = u.cam.w; nt += wet * .012 * H2(vec2f(sin(q.x * 9. + t * 1.3 + sin(q.y * 5. + t)), sin(q.y * 11. - t * 1.1 + sin(q.x * 6. - t * .7))) * clamp(3. / dist, 0., 1.)); }
  if (leaf) { alb = vc.rgb * vc.rgb * 1.6; rough = .5; nt = H2(0.); cav = 1.; }
  let N = normalize(T * L(nt.x) + B * L(nt.y) + N0 * L(sqrt(max(1. - dot(nt, nt), .08)))); let Nh = H3(N); let ao = vc.a * mix(.45, 1., cav);

  // Indirect + lamps + orbs: one probe lookup.
  var P = Ph(H3(.4), N0 * .3, 1.); let n0 = vec3f(N0); if (on(8)) { P = probeH(i.w + n0 * select(.135, .03, leaf));
    // In gaps narrower than a voxel every probe nearby is inside something solid, and the surface would turn black.
    // Towards the eye there is always open space, so borrow the light from there, dimmed as a gap would be.
    // Colour only, no direction: a second full probe lookup would cost every pixel registers.
    if (P.v < .2) { let g = H4(textureSampleLevel(tPA, sGrid, (i.w + n0 * .1 + vec3f(V) * .4) / GRID, 0.)); let k = smoothstep(.02, .2, P.v); P.c = mix(g.rgb * (.5 / max(g.a, .1)), P.c, k); P.d *= L(k); } } var E = irrH(P, Nh); if (leaf) { E = max(E, irrH(P, -Nh) * .7); }
  let nv = H(max(dot(N, V), 0.)); let R = H3(reflect(-V, N)); let f0 = mix(.05, H(select(.05, .3, i.m == 2u)) * (1. - rk), step(wet, .2)); let fr = f0 + (1. - f0) * p5H(1. - nv) * (1. - rough * .75);
  let dl = length(P.d); let Ld = P.d / max(dl, 1e-4);
  var dif = E * ao; var spec = P.c * H(clamp(dl, 0., 1.) * 4.) * ggxH(N, V, Ld, max(rough, .16), f0) * H(max(dot(N, Ld), 0.));
  // Every floor is the same plane, so one small mirrored picture serves every puddle and glossy tile.
  let rl = H(select(.33, .5, Q > 1)); let shine = select(0., smoothstep(rl, rl * .6, rough), Q > 0);
  if (up > .9 && i.w.y < .27) {
    let k = max(shine, smoothstep(.25, .75, wet)); var m = irrH(P, R) * ao;
    if (k > 0. && on(4)) { m = mix(m, decodeH(H3(textureSampleLevel(tMirror, sLin, px / u.res.xy + vec2f(nt) * vec2f(1., -1.) * .09 * clamp(4. / dist, .2, 1.), 0.).rgb)), k); }
    spec = mix(spec, H3(0.), wet) + m * fr;
  }
  else { spec += irrH(P, R) * fr * ao; }

  // Direct lights with their own shadow maps.
  let S = L3(u.sunD.xyz); let nsun = f32(dot(N, S)); if (on(256) && i.w.z > ZW - SUNR && nsun > 0.) { let s = H3(sunVis(i.w + n0 * .02) * nsun * u.sunC.rgb); dif += s; spec += s * ggxH(N, V, S, max(rough, .08), f0); }
  if (on(16) && u.flashP.w > .5) {
    let fl = flash(i.w + n0 * .012, Q > 1); let D = L3(normalize(u.flashP.xyz - i.w)); let nl = select(max(dot(N, D), 0.), abs(dot(N, D)), leaf); let fc = H3(fl.rgb) * H(nl); dif += fc; spec += fc * ggxH(N, V, D, max(rough, .08), f0);
    let b = u.bounceP.xyz - i.w; let r2 = dot(b, b); dif += H3(u.bounceC.rgb * max(dot(vec3f(N), b) / sqrt(r2) * .8 + .2, 0.) / (r2 + 1.)); }

  spec = min(spec, H3(5.)); var c = alb * dif + spec; if (glow) { c = vc.rgb * H(select(5. * u.res.w * i.glow, 1.6, i.w.y < 3.)); }
  if (on(512)) {
  let mode = i32(u.grid.w);
  if (mode == 1) { c = dif * .5 + spec; } else if (mode == 2) { let q = vec3f(N) * .5 + .5; return vec4f(q * .9, 1.); } else if (mode == 3) { return vec4f(vec3f(encodeH(alb * 1.5)), 1.); }
  else if (mode == 4) {                                 // the scene as the light sees it
    let q = i.w - n0 * .1; let a = vox(vec3i(floor(q * 4.))); let g = abs(fract(q * 4.) - .5); let e = 1. - .5 * step(.46, max(max(g.x * (1. - abs(n0.x)), g.y * (1. - abs(n0.y))), g.z * (1. - abs(n0.z)))); c = H3(select(vec3f(.02), a.rgb, a.a > .1) * e * 1.2) * irrH(P, H3(N0)); }
  }
  else if (on(32)) { c = fogH(c, i.w, px); }
  return vec4f(vec3f(encodeH(max(c, H3(0.)))) + dith / 380., 1.);
}

// The tool in the player's hand: placed in view space, lit like everything else, drawn in front (its depth is squeezed).
@vertex fn vsHeld(v: VI) -> VO {
  let t = v.turn.xy; let y = vec4f(cos(v.room.w), sin(v.room.w), 0., 0.); var p = v.p.xyz * 8.; var n = v.n.xyz;
  p = vec3f(p.x, t.x * p.y - t.y * p.z, t.y * p.y + t.x * p.z); n = vec3f(n.x, t.x * n.y - t.y * n.z, t.y * n.y + t.x * n.z); p = spin(p, y) + v.room.xyz; n = spin(n, y);
  let w = u.cam.xyz + u.right.xyz * p.x + u.up.xyz * p.y - u.fwd.xyz * p.z; let wn = u.right.xyz * n.x + u.up.xyz * n.y - u.fwd.xyz * n.z;
  var q = u.vp * vec4f(w, 1.); q.z *= .1; return VO(q, w, wn, v.c, v.uv * 8., u32(round(v.n.w * 127.)), 1., v.turn.zw - w.xz);
}

// Marks: thin patches with their own colour.
@group(1) @binding(0) var tMark: texture_2d_array<f32>;
@group(1) @binding(1) var sMark: sampler;
struct MO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat, either) l: u32, @location(2) w: vec3f, @location(3) @interpolate(flat, either) n: vec3f, @location(4) k: f32 };
@vertex fn vsMark(@location(0) p: vec3f, @location(1) t: vec3f, @location(2) n: vec3f) -> MO {
  let d = distance(p, u.cam.xyz); return MO(select(vec4f(0., 0., 2., 1.), u.vp * vec4f(p, 1.), d < 24.), t.xy, u32(t.z), p, n, exp(-d * .06) * smoothstep(24., 14., d));
}
fn small(p: vec3f, n: vec3f, wrap: f32) -> vec3f {      // light for marks and pieces: they cover few pixels, so no tricks
  let l = max(vec2f(dot(n, u.sunD.xyz), dot(n, normalize(u.flashP.xyz - p))), vec2f(0.)); let k = mix(l, vec2f(.45), wrap); return irr(probe(p + n * .1), n) + u.sunC.rgb * sunVis(p + n * .02) * k.x + flash(p + n * .02, false).rgb * k.y;
}
@fragment fn fsMark(i: MO) -> @location(0) vec4f { let m = textureSample(tMark, sMark, i.uv, i.l) * i.k; if (m.a < .004) { discard; } return vec4f(encode(m.rgb / m.a * small(i.w, i.n, 0.)).rgb * m.a, m.a); }

// Flying pieces. The vertex shader moves them.
struct BI { @location(0) p: vec4f, @location(1) v: vec4f, @location(2) c: vec4f, @location(3) s: vec3f };   // place + birth, speed + landing time, colour + kind, size + life + luck
struct BO { @builtin(position) pos: vec4f, @location(0) c: vec4f, @location(1) q: vec3f, @location(2) @interpolate(flat, either) kind: u32, @location(3) @interpolate(flat, either) w: vec3f };
fn fall(p: vec3f, v: vec3f, t: f32) -> vec3f { return p + v * t - vec3f(0., 4.9 * t * t, 0.); }
@vertex fn vsBit(@builtin(vertex_index) id: u32, i: BI) -> BO {
  let t = u.cam.w - i.p.w; let life = i.s.y; let kind = u32(round(i.c.a * 255.)); if (t < 0. || t >= life) { return BO(vec4f(0., 0., 2., 1.), vec4f(0.), vec3f(0.), 0u, vec3f(0.)); }
  let q = vec2f(f32(id & 1u), f32(id >> 1u)) * 2. - 1.; let r = u.right.xyz; let up = u.up.xyz; let age = t / life; let land = i.v.w; var p = i.p.xyz; var w = p; var c = i.c.rgb; var a = 1.;
  if (kind == 1u) {                                      // dust: slows down, spreads, thins out
    p += i.v.xyz * (1. - exp(-3. * t)) / 3.; let s = i.s.x * (1. + 2.6 * sqrt(age)); w = p + (r * q.x + up * q.y) * s; a = .34 * (1. - age) * (1. - age) * smoothstep(.15, .5, distance(p, u.cam.xyz));
  } else if (kind == 4u) { let s = i.s.x * (1. - age * .5); let k = i.s.z * 6.; w = p + (r * (q.x * cos(k) - q.y * sin(k)) + up * (q.x * sin(k) + q.y * cos(k))) * s; }
  else if (kind == 2u) {                                 // spark: a streak along its path
    p = fall(p, i.v.xyz, t); let v = i.v.xyz - vec3f(0., 9.8 * t, 0.); let e = u.cam.xyz - p; w = p + normalize(cross(v, e)) * q.x * i.s.x * max(1., length(e) * .35) + v * .005 * (q.y - 1.); c *= (1. - age) * 2.5;
  } else if (kind == 3u && t < land) {                   // a drop in the air is a short streak, so a jet looks like one
    p = fall(p, i.v.xyz, t); let v = i.v.xyz - vec3f(0., 9.8 * t, 0.); w = p + normalize(cross(v, u.cam.xyz - p)) * q.x * i.s.x + v * .026 * q.y;
  } else {                                               // chip or drop: flies, hops once, lies still, shrinks away
    p = fall(p, i.v.xyz, min(t, land)); var turn = i.s.z * 40. + min(t, land) * (8. + 30. * i.s.z); if (t > land) { let vy = (9.8 * land - i.v.y) * .28; let h = clamp(t - land, 0., vy * .204); p += vec3f(i.v.x * .3 * h, vy * h - 4.9 * h * h + .004, i.v.z * .3 * h); turn += h * 14.; }
    let s = i.s.x * smoothstep(1., .85, age); let ax = normalize(vec3f(sin(turn), .4 + cos(turn), sin(i.s.z * 50.))); let x = normalize(cross(ax, vec3f(.31, .2, .93))); let y = cross(ax, x);
    if (kind == 3u) { w = p + (r * q.x * .5 + up * q.y) * s; } else { w = p + (x * q.x * (.6 + .4 * i.s.z) + y * q.y) * s + ax * q.x * q.y * s * .45; }
  }
  let o = u.vp * vec4f(w, 1.); if (kind == 2u || kind == 4u) { return BO(o, vec4f(encode(c * 3.).rgb * select(1., .8 - .6 * age, kind == 4u), 0.), vec3f(q, select(0., 1., kind == 4u)), kind, p); }
  return BO(o, vec4f(c * select(1., 1.6, kind == 3u), a), vec3f(q, select(0., 1., kind == 1u || kind == 3u)), kind, p);
}
@fragment fn fsBit(i: BO) -> @location(0) vec4f {
  let r = 1. - dot(i.q.xy, i.q.xy) * i.q.z; if (r <= 0.) { discard; } let k = r * r; if (i.kind == 2u || i.kind == 4u) { return i.c * k; }
  let e = small(i.w, normalize(vec3f(0., 1., 0.) + normalize(u.cam.xyz - i.w)), 1.); if (i.kind == 3u) { let g = smoothstep(.35, 0., length(i.q.xy - vec2f(-.35, .3))); let a = smoothstep(0., .25, r) * (.22 + .4 * i.q.x * i.q.x + .5 * g); return vec4f(encode(fog(i.c.rgb * e * (.8 + 1.8 * g), i.w, i.pos.xy)).rgb * a, a); }   // water: clear in the middle, a glint on one side
  let a = i.c.a * k; return vec4f(encode(fog(i.c.rgb * e, i.w, i.pos.xy)).rgb * a, a);
}

// Glass and mirrors: pieces that hang in place, fall, or lie where they landed.
@group(1) @binding(0) var tRefl: texture_2d<f32>;       // the rooms as the nearest mirror sees them
@group(1) @binding(1) var sRefl: sampler;
struct PaneIn { @location(0) a: vec4f, @location(1) m: vec4f, @location(2) v: vec4f, @location(3) n: vec4f };
struct PO { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f, @location(2) rim: f32, @location(3) @interpolate(flat, either) k: vec3f };   // k: mirror, seed, has a reflection
fn turn(p: vec3f, ax: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return p * c + cross(ax, p) * s + ax * dot(ax, p) * (1. - c); }
@vertex fn vsPane(i: PaneIn, @builtin(instance_index) id: u32) -> PO {
  let mir = step(99., i.n.w); let land = i.n.w - mir * 100.; let t = u.cam.w - i.v.w; var n = i.n.xyz; var o = i.a.xyz; var c = i.m.xyz; var refl = f32(id);
  if (t > 0. && i.v.w < 1e7) { refl = 0.;
    let f = min(t, land); c = fall(c, i.v.xyz, f); let k = smoothstep(0., .12, t - land + .06); let s = i.m.w;   // tumbles, then lies flat
    let ax = normalize(vec3f(s - .5, .3 - fract(s * 7.), fract(s * 13.) - .5)); let a = f * (3. + 9. * fract(s * 31.)); let o1 = turn(o, ax, a); let n1 = turn(n, ax, a);
    let u1 = normalize(cross(vec3f(0., 1., 0.), n) + vec3f(1e-4, 0., 0.)); let flat1 = u1 * dot(o, u1) + cross(u1, vec3f(0., 1., 0.)) * o.y; o = mix(o1, turn(flat1, vec3f(0., 1., 0.), s * 6.28), k); n = normalize(mix(n1, vec3f((s - .5) * .1, 1., (fract(s * 9.) - .5) * .1), k)); c.y += k * (.003 + s * .006);
  }
  let w = c + o; return PO(u.vp * vec4f(w, 1.), w, n, i.a.w, vec3f(mir, i.m.w, refl));
}
@fragment fn fsPane(i: PO) -> @location(0) vec4f {
  let V = normalize(u.cam.xyz - i.w); var N = normalize(i.n); if (dot(N, V) < 0.) { N = -N; } let nv = max(dot(N, V), 0.); let R = reflect(-V, N); let P = probe(i.w + N * .135); let line = 1. - smoothstep(0., .5 + 1.1 * fract(i.k.y * 23.), i.rim / max(fwidth(i.rim), 1e-5));
  let fr = .06 + .94 * p5(1. - nv); let e = irr(P, N); var c = irr(P, R); let s = dot(R, u.sunD.xyz); if (s > .99) { c += u.sunC.rgb * sunVis(i.w + N * .02) * smoothstep(.995, .9995, s) * 12.; }
  let fl = normalize(u.flashP.xyz - i.w); c += flash(i.w + N * .02, false).rgb * pow(max(dot(R, fl), 0.), 300.) * 6.; let cracked = step(.001, abs(i.n.y) + abs(1. - length(i.n))); let edge = line * cracked;
  if (i.k.x > .5) {
    if (i.k.z > .5) { let q = i.pos.xy / u.res.xy + vec2f(i.k.y - .5, fract(i.k.y * 17.) - .5) * .07 * cracked; c = decode(textureSampleLevel(tRefl, sRefl, clamp(q, vec2f(.002), vec2f(.998)), 0.).rgb); }
    else {                                              // loose pieces, and mirrors too far away for a picture of their own: one ray through the voxels
      let h = trace(i.w + N * .3, R, 9., 24); if (h.a > .9) { c = h.alb * 2.; } else if (h.a > .1) { c = h.alb * h.alb * 1.3 * irr(probe(i.w + N * .3 + R * h.t + h.n * .126), h.n); } }
    c = c * vec3f(.86, .9, .89) + e * .015; c = mix(c, e * .8, edge * .75); return vec4f(encode(fog(c, i.w, i.pos.xy)).rgb, 1.);
  }
  let a = max(fr, max(.05, edge * .7)); return vec4f(encode(fog(mix(c, e * vec3f(.75, .9, .86), edge), i.w, i.pos.xy)).rgb * a, a);
}

// An aquarium. One quad behind the front glass; what is inside is worked out along the ray, in tank space: x right, y up from the gravel, z towards the glass.
// Patterns come from TANKART, painted once at the start, and the fish from water.js, so a pixel costs a few texture reads.
@group(1) @binding(0) var tTank: texture_2d_array<f32>;  // 0: caustics, fine noise, coarse noise. 1: weeds. 2, 3: fish
@group(1) @binding(1) var sTank: sampler;
@group(1) @binding(2) var<uniform> fish: array<vec4f, 48>;   // 8 per tank: x, y, half length (minus: faces left, smaller while turning), phase of the tail
struct TO { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) w: vec3f, @location(2) @interpolate(flat, either) a: vec4f, @location(3) @interpolate(flat, either) t: vec4f, @location(4) @interpolate(flat, either) s: vec4f };
@vertex fn vsTank(@builtin(vertex_index) id: u32, @builtin(instance_index) k: u32, @location(0) a: vec4f, @location(1) t: vec4f, @location(2) s: vec4f) -> TO {
  let q = vec2f(f32(id & 1u) - .5, f32(id >> 1u)); let p = vec3f(q.x * s.x, q.y * s.y, s.w); let w = a.xyz + spin(p, vec4f(t.xy, 0., 0.)); return TO(u.vp * vec4f(w, 1.), vec3f(p.xy, 0.), w, a, t, vec4f(s.xyz, f32(k)));
}
fn art(p: vec2f, k: i32, lod: f32) -> vec4f { return textureSampleLevel(tTank, sTank, p, k, lod); }
fn caustic(p: vec2f, lod: f32) -> f32 { let t = u.cam.w * .03; return min(art(p * 1.9 + vec2f(t, t * .7), 0, lod).r, art(p * 2.3 + vec2f(.4 - t * .8, t * .5), 0, lod).r) * 5.; }
@fragment fn fsTank(i: TO) -> @location(0) vec4f {
  let lod = log2(max(length(fwidth(i.p.xy)) * 400., 1.));                                            // 256 texels cover about half a metre
  let size = i.s.xyz; let W = size.x * .5; let D = size.z; let time = u.cam.w; let seed = i.t.w; let lamp = u.res.w * .6 + .4; let me = i32(i.s.w) * 8;
  let ray = normalize(i.w - u.cam.xyz); var d = vec3f(i.t.x * ray.x - i.t.y * ray.z, ray.y, i.t.y * ray.x + i.t.x * ray.z); var o = vec3f(i.p.xy, 0.);   // z from 0 at the glass to -D at the back
  let level = i.a.w * size.y * .94; let sl = i.t.z; let wave = sl * .02 * sin(o.x * 9. - time * 7.) + (.0015 + sl * .006) * sin(o.x * 31. + time * 3.1);
  var inWater = o.y < level + wave; var tr = vec3f(1.); var c = vec3f(0.); if (inWater) { d = normalize(refract(d, vec3f(0., 0., 1.), .752)); }
  if (abs(o.y - level - wave) < .003 && i.a.w > .04) { c += vec3f(.35, .5, .5) * .5; tr *= .5; }                   // the bright line where water meets glass
  let fishes = 3 + Q * 2; let weeds = 2 + Q; let planes = fishes + weeds; let step1 = D / (f32(planes) + .6); let shine = smoothstep(.04, .2, level); let tall = min(size.y, level * 1.05 + .03 + .06 * (1. - shine));
  for (var k = 0; k < 3; k++) {
    let tz = select((-D - o.z) / d.z, -o.z / d.z, d.z > 0.); let tx = select(-W - o.x, W - o.x, d.x > 0.) / d.x; let ty = select(-o.y, size.y - o.y, d.y > 0.) / d.y;
    let ts = select(1e3, (level - o.y) / d.y, (level - o.y) * d.y > 1e-5); let tm = min(min(tx, ty), min(tz, ts)); let q = o + d * tm; let soak = select(vec3f(0.), vec3f(2.2, .7, .5), inWater);
    // Flat things on planes at fixed depths, nearest first.
    for (var f = 0; f < planes; f++) {
      let g = select(planes - 1 - f, f, d.z < 0.); let t = (-step1 * (f32(g) + .7) - o.z) / d.z; if (t <= 0. || t >= tm) { continue; } let p = o + d * t; var x = vec4f(0.);
      if ((g & 1) == 1 && g / 2 < weeds) {
        if (p.y < tall) { let y = p.y / tall; let sway = sin(p.y * 7. + time * .9 + f32(g)) * .11 * p.y; x = art(vec2f((p.x + sway) * 1.4 + f32(g) * .37 + seed, 1. - y), 1, lod) * vec4f(vec3f(.5 + 1.6 * y), 1.); }
      } else {
        let n = g - min((g + 1) / 2, weeds); let F = fish[me + n]; let ln = abs(F.z); var e = (p.xy - F.xy) / vec2f(F.z, .07);
        if (abs(e.x) < 1.6 && abs(e.y) < .8) { e.y += sin(e.x * 1.5 - F.w) * .12 * smoothstep(.4, -1.4, e.x); x = art(vec2f(e.x + 1.6, .8 - e.y) / vec2f(3.2, 1.6), 2 + (n & 1), lod - 1.) * vec4f(vec3f(2.6), 1.); }
      }
      if (x.a > .02) { c += tr * exp(-t * soak) * x.rgb * lamp; tr *= 1. - x.a; if (x.a > .97) { return tankOut(c, i); } }
    }
    if (inWater) {
      let ab = exp(-tm * soak); c += tr * (1. - ab) * vec3f(.01, .085, .1) * (.6 + o.y / size.y) * lamp;
      if (Q > 0) { c += tr * art(vec2f((o.x + d.x * tm * .4 + o.y * .25) * .8 + time * .02, time * .013), 0, 4.).r * vec3f(.05, .13, .13) * smoothstep(0., size.y, o.y) * shine * lamp; }   // shafts of light
      tr *= ab;
    }
    if (ts <= min(tx, min(ty, tz))) {                    // the surface, from above or below
      let n = normalize(vec3f((.02 + sl * .22) * cos(q.x * 26. - time * 6.) + .02 * sin(q.z * 40. + time * 2.), 1., (.03 + sl * .15) * sin(q.z * 33. + time * 4. + q.x * 12.))); let nn = select(n, -n, d.y > 0.);
      let fr = .02 + .98 * p5(1. - abs(dot(d, n))); let thru = refract(d, nn, select(.752, 1.33, d.y > 0.));
      if (d.y > 0. && dot(thru, thru) < .5) { d = reflect(d, nn); o = q - vec3f(0., .001, 0.); if (d.y > -.02) { d.y = -.02; } } else if (d.y > 0.) { c += tr * vec3f(.7, .95, .9) * lamp * (.6 + fr); break; } else { c += tr * fr * vec3f(.5, .7, .7) * lamp; tr *= 1. - fr; d = normalize(thru); o = q - vec3f(0., .001, 0.); inWater = true; }
      continue;
    }
    var col = vec3f(0.); let fall = .35 + .65 * q.y / size.y; let floor0 = ty <= min(tx, tz); var ca = 0.; if (inWater && (Q > 0 || (floor0 && d.y < 0.))) { ca = caustic(select(vec2f(q.x + q.z, q.y), q.xz, floor0), lod) * shine; }
    if (floor0) { if (d.y > 0.) { col = vec3f(.9, 1.2, 1.1) * smoothstep(D * .5, D * .2, abs(q.z + D * .5)) + .05; } else { let g = art(q.xz * 2., 0, lod); col = mix(vec3f(.16, .13, .1), vec3f(.5, .45, .36), g.g * g.g) * (.55 + .7 * ca) * (.6 + .6 * g.b); } }
    else if (tz < tx) { if (d.z > 0.) { col = vec3f(.03, .06, .065); } else { col = mix(vec3f(.03, .1, .12), vec3f(.06, .2, .22), art(q.xy * vec2f(1.1, .8), 0, lod).b) * fall * 1.5 + vec3f(.05, .09, .08) * ca * fall; } }
    else { col = vec3f(.05, .1, .11) * fall * (1. + ca); }
    c += tr * col * lamp; break;
  }
  if (Q > 0 && inWater && i.a.w > .3) { for (var k = 0; k < 2; k++) { let h = fract(seed * 7.31 + f32(k) * .43); let bx = i.p.x - (h - .5) * size.x * .8; if (abs(bx) < .016) { let y = fract(time * .35 + h) * level; let cell = length(vec2f(bx - sin(y * 40. + time * 3.) * .006, (fract((i.p.y - y) * 14.) - .5) / 14.)); if (cell < .005 + .003 * h && i.p.y < level) { c += vec3f(.25, .4, .4) * smoothstep(.002, .006, cell) * lamp; } } } }
  return tankOut(c, i);
}
fn tankOut(c: vec3f, i: TO) -> vec4f { return vec4f(encode(fog(c * 1.25 + flash(i.w, false).rgb * vec3f(.03, .05, .05), i.w, i.pos.xy)).rgb, 1.); }

@fragment fn fsNone() -> @location(0) vec4f { return vec4f(0.); }   // depth-first test

// The same rooms for the floor mirror: one texture read, plain light. Drawn small.
@fragment fn fsMirror(i: VO) -> @location(0) vec4f {
  let m = H3(textureSample(tMA, sLinW, i.uv, min(i.m, 5u)).rgb); let vc = H4(i.c); let N = normalize(i.n); if (i.m == 15u) { return encode(i.c.rgb * select(5. * u.res.w * i.glow, 1.6, i.w.y < 3.)); }
  var alb = vc.rgb * vc.rgb * 1.6; if (i.m != 6u) { alb *= m * m; }
  let F = textureSampleLevel(tField, sGrid, (i.w.xz + i.home) / GRID.xz, 0.); if (i.m < 3u) { alb = mix(alb, H3(.13, .07, .04), H(smoothstep(.25, .75, F.b))); }
  var E = irrH(probeH(i.w + N * .135), H3(N)) * vc.a; let ns = dot(N, u.sunD.xyz); if (i.w.z > ZW - SUNR && ns > 0.) { E += H3(u.sunC.rgb * sunVis(i.w + N * .02) * ns); }
  let l = u.flashP.xyz - i.w; E += H3(flash(i.w + N * .02, false).rgb * max(dot(N, normalize(l)), 0.)); return vec4f(vec3f(encodeH(alb * E)), 1.);
}

// Rooms past the loaded ones. No geometry: the ray walks from room to room through a small table,
// asking only "wall, floor or open doorway?" at each one. Cost depends on how many pixels see that far.
fn room(i: i32, j: i32, k: i32) -> vec4f { return textureLoad(tRooms, vec2i(((i % 64) + 64) % 64, j * 5 + k), 0); }
fn hole(ty: i32, q: vec2f) -> f32 {                     // signed distance to the opening's edge, > 0 inside
  if (ty == 0) { return -9.; } var a = ${shape(DOOR)}; if (ty == ${ARCH}) { a = ${shape(ARCH)}; } if (ty == ${WIN}) { a = ${shape(WIN)}; }
  return min(min(q.x - a.x, a.y - q.x), min(q.y - a.z, a.w - q.y));
}
fn mullion(x: f32) -> bool { return min(abs(x - 2.25), abs(x - 3.75)) < .05; }
fn corridor(o: vec3f, d: vec3f, t0: f32) -> vec3f {
  let s = vec2i(select(-1, 1, d.x > 0.), select(-1, 1, d.z > 0.)); let i0 = i32(round(u.grid.x / RS)); var i = select(i0 - 1, i0 + NX - 1, d.x > 0.); var j = clamp(i32(floor((o.z + d.z * t0) / RS)), 0, NZ - 1);
  let inv = 1. / select(min(d, vec3f(-1e-5)), max(d, vec3f(1e-5)), d >= vec3f(0.)); var last = max(t0, FOGR); var acc = vec3f(0.); var tr = 1.;
  for (var k = 0; k < 16; k++) {
    let b = vec2f(f32(i), f32(j)) * RS; let e = vec3f(b.x + select(.12, RS + .12, d.x > 0.), select(.25, 3.75, d.y > 0.), b.y + select(.12, RS + .12, d.z > 0.)); let tm = (e - o) * inv; let t = min(tm.x, min(tm.y, tm.z)); let p = o + d * t;
    let I = room(i, j, 1).rgb * 31.875 * u.res.w; let amb = I * .011 + .004;
    if (t > last) { let a = exp(-(t - last) * .028); acc += amb * 1.3 * tr * (1. - a); tr *= a; last = t; if (tr < .03) { break; } }
    let info = vec4i(room(i, j, 0) * 255. + .5); let l2 = p.xz - b; var n = vec3f(0.); var alb = vec3f(0.); var open = -9.;
    if (tm.y <= t) {
      n.y = -sign(d.y); alb = select(vec3f(.15), room(i, j, 3).rgb, d.y < 0.); alb = select(alb, alb * alb, d.y < 0.);
      let h = select(vec2f(.16, 1.1), vec2f(1.1, .16), info.z == 1); if (d.y > 0. && all(abs(l2 - 3.1) < h) && I.r > 0.) { return acc + tr * I / max(I.r, max(I.g, I.b)) * 5. * u.res.w; }
    } else {
      let ax = tm.x <= t; var ty = 0; var q = vec2f(l2.x, p.y);
      if (ax) { q.x = l2.y; ty = select(info.x, i32(room(i + 1, j, 0).x * 255. + .5), d.x > 0.); n.x = -f32(s.x); }
      else { n.z = -f32(s.y); if (d.z < 0.) { ty = info.y; } else if (j == NZ - 1) { ty = 3; } else { ty = i32(room(i, j + 1, 0).y * 255. + .5); } }
      let shut = ty == ${SHUT}; if (shut) { ty = ${DOOR}; } open = hole(ty, q);
      if (open > 0. && !shut && !(ty == 3 && mullion(q.x))) { if (ax) { i += s.x; } else if (ty == 3) { return acc + tr * sky(o, d, 2); } else { j += s.y; } continue; }
      let w = room(i, j, select(2, 4, open > -.16)).rgb; alb = w * w * select(1., .3, shut && open > 0.) * select(1., .4, p.y < 1.4 && open < -.16) * select(1., .25, abs(p.y - 1.4) < .03 && open < -.16);
    }
    let v = vec3f(b.x + 3.1, 3.5, b.y + 3.1) - p; let r2 = dot(v, v); let l = v / sqrt(r2);
    var E = amb + I * (max(l.y, 0.) + .06) * max(dot(n, l), 0.) * .318 / (r2 + .4);
    let ns = dot(n, u.sunD.xyz); if (j == NZ - 1 && ns > 0.) { let g = p.xy + u.sunD.xy * (ZW - p.z) / u.sunD.z; let x = g.x - b.x; if (hole(3, vec2f(x, g.y)) > 0. && !mullion(x)) { E += u.sunC.rgb * ns; } }
    if (u.flashP.w > .5) { let f = p - u.flashP.xyz; let f2 = dot(f, f); let g = f / sqrt(f2); E += vec3f(1., .94, .84) * 26. * smoothstep(.8, .96, dot(g, u.flashD.xyz)) * max(-dot(n, g), 0.) / f2; }
    return acc + tr * alb * E;
  }
  return acc;
}

// Far view: one triangle at the far plane, so it only shades pixels no wall has covered.
struct FO { @builtin(position) pos: vec4f, @location(0) d: vec3f };
@vertex fn vsSky(@builtin(vertex_index) k: u32) -> FO {
  let q = vec2f(f32((k << 1u) & 2u), f32(k & 2u)) * 2. - 1.; return FO(vec4f(q, 1., 1.), u.fwd.xyz + u.right.xyz * q.x * u.right.w + u.up.xyz * q.y * u.up.w);
}
@fragment fn fsSky(i: FO) -> @location(0) vec4f {
  let o = u.cam.xyz; let d = normalize(i.d); let tz = select(-o.z, ZW - o.z, d.z > 0.) / d.z; let tx = select(u.grid.x - o.x, u.grid.x + GRID.x - o.x, d.x > 0.) / d.x; var w = o + d * tz; var c = vec3f(0.);
  if (tx < tz) { w = o + d * FOGR; let y = o.y + d.y * tx; if (y > 0. && y < 4.) { c = corridor(o, d, tx); } }      // past the loaded rooms
  else if (w.y > .3 && w.y < 3.7 && on(128)) {       // while two panoramas cross-fade, each pixel picks one: never twice the cost
    let k = fract(52.9829189 * fract(dot(i.pos.xy, vec2f(.06711056, .00583715)))) < u.pano.z;
    if (k) { c = pano1(tPano1, u.pano.y, o, d, 3); } else { c = pano1(tPano0, u.pano.x, o, d, 3); }
  }
  if (u.grid.w == 0.) { c = fog(c, w, i.pos.xy); } return encode(c);
}

// Orbs: camera-facing discs.
struct OO { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) c: vec3f, @location(2) w: vec3f };
@vertex fn vsOrb(@builtin(vertex_index) k: u32, @builtin(instance_index) n: u32) -> OO {
  let q = vec2f(f32(k & 1u), f32(k >> 1u)) * 2. - 1.; let o = u.orbP[n]; let w = o.xyz + (u.right.xyz * q.x + u.up.xyz * q.y) * .11 * o.w; return OO(u.vp * vec4f(w, 1.), q, u.orbC[n].rgb, w);
}
@fragment fn fsOrb(i: OO) -> @location(0) vec4f { let r = dot(i.q, i.q); if (r > 1.) { discard; } let c = i.c * (.25 + .9 * sqrt(1. - r)); if (u.grid.w == 5.) { return encode(c); } return encode(fog(c, i.w, i.pos.xy)); }
`;

// ---------------------------------------------------------------- light: path-traced probes, a few blocks per frame
export const PROBES = COMMON + /* wgsl */`
override RAYS: i32 = 4;
override BOTS: i32 = 0;                                 // 1: also a robot's headlamp. A variant of its own, so views without one pay nothing
@group(1) @binding(0) var oA: texture_storage_3d<rgba16float, write>;
@group(1) @binding(1) var oB: texture_storage_3d<rgba16float, write>;
@group(1) @binding(2) var<uniform> units: array<vec4f, 64>;   // voxel origin of each 24x4x24 block, blend weight
var<private> c0: vec3f; var<private> d1: vec3f;
fn add(e: vec3f, l: vec3f) { c0 += e; d1 += l * lum(e); }
fn light(p: vec3f, q: vec3f, col: vec3f, face: f32, near: f32) {
  let v = q - p; let r2 = dot(v, v); let l = v / sqrt(r2); let e = col * mix(1., max(l.y, 0.) + .06, face) / (12.566 * (r2 + near));
  if (max(e.r, max(e.g, e.b)) < .0008) { return; } if (!blocked(p, q)) { add(e, l); }
}
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let un = units[id.y / 4u]; let c = vec3i(un.xyz) + vec3i(id * vec3u(1u, 0u, 1u)) + vec3i(0, i32(id.y % 4u), 0);
  if (vox(c).a > .1) { textureStore(oA, id, vec4f(0.)); textureStore(oB, id, vec4f(0.)); return; }
  let fr = u32(u.grid.z); let s = vec3u(c + vec3i(100000)) + vec3u(0u, fr * 17u, fr * 131u);
  let p = (vec3f(c) + .5 + (hash3(s) - .5) * .8) * .25; let room = vec2i(floor(p.xz / RS));

  // Lamps in this room and through the doors: one shadow ray each to a random point on the lamp.
  for (var k = 0; k < 5; k++) {
    let r = room + vec2i(select(0, 3 - 2 * k, k == 1 || k == 2), select(0, 7 - 2 * k, k > 2)); if (r.y < 0 || r.y >= NZ) { continue; }
    let L = u.lamps[slotOf(r)]; let j = hash3(s + u32(k + 1) * 7919u) * 2. - 1.;
    light(p, L.p.xyz + vec3f(j.x * L.h.x, -.02, j.y * L.h.y), L.c.rgb * u.res.w, 1., .15);
  }
  // Orbs, then a robot's headlamp. They share a loop because every call to light() is another copy of the ray march, and a phone GPU's instruction cache is small.
  for (var k = 0; k < 4 + BOTS; k++) {
    var q = u.orbP[min(k, 3)]; var col = u.orbC[min(k, 3)].rgb; if (BOTS > 0 && k == 4) { q = u.botP; col = u.botC.rgb; } if (q.w <= 0.) { continue; }
    if (BOTS > 0 && k == 4) { // no ray unless the headlamp points this way, or is close enough for its glow to show
      let e = p - q.xyz; let l2 = dot(e, e); let c = smoothstep(.55, .95, dot(e, u.botD.xyz) / sqrt(l2)) + select(0., .03, l2 < 5.); if (c <= 0. || l2 > 100.) { continue; } col *= c;
    }
    light(p, q.xyz + (hash3(s + u32(k + 20) * 7919u) * 2. - 1.) * .07, col, 0., .06);
  }

  // Bounce: rays that read the grid's own light where they land. That feeds back, giving endless bounces.
  let j = hash3(s + 31337u); let w = 1. / f32(RAYS);
  for (var k = 0; k < RAYS; k++) {
    let y = 1. - 2. * (f32(k) + j.x) * w; let a = 6.2831853 * (f32(k) * .618034 + j.y); let r = sqrt(max(1. - y * y, 0.)); let d = vec3f(r * cos(a), y, r * sin(a));
    let h = trace(p, d, 22., 64);
    if (h.a > .9) { add(h.alb * w, d); }
    else if (h.a > .1) { let q = p + d * h.t + h.n * .126; add(h.alb * h.alb * 1.3 * w * (irr(probe(q), h.n) + u.sunC.rgb * sunVis(q) * max(dot(h.n, u.sunD.xyz), 0.)), d); }
    else if (h.z != 0.) { add(min(sky(p, d, 1), vec3f(3.)) * w, d); }
  }
  let m = vec3i(((c.x % VOX.x) + VOX.x) % VOX.x, c.y, c.z); var na = c0; var nb = d1 / max(lum(c0), 1e-5);
  let oa = textureLoad(tPA, m, 0); let ob = textureLoad(tPB, m, 0).xyz;
  if (un.w < 1. && oa.a > .5) { let mx = max(lum(oa.rgb), .02) * 6.; na *= min(1., mx / max(lum(na), 1e-5)); let ol = lum(oa.rgb); let nl = lum(na); na = mix(oa.rgb, na, un.w); nb = mix(ob * ol, nb * nl, un.w) / max(mix(ol, nl, un.w), 1e-5); }
  textureStore(oA, id, vec4f(na, 1.)); textureStore(oB, id, vec4f(nb, 0.));
}`;

// ---------------------------------------------------------------- light: fog volume, one march per screen column
export const FOG = COMMON + /* wgsl */`
@group(1) @binding(0) var o: texture_storage_3d<rgba8unorm, write>;   // sqrt(light / 4), so 8 bits are enough
@compute @workgroup_size(8, 8, 1) fn main(@builtin(global_invocation_id) id: vec3u) {
  let S = vec3f(textureDimensions(o)); let q = (vec2f(id.xy) + .5) / S.xy * vec2f(2., -2.) + vec2f(-1., 1.);
  let d = normalize(u.fwd.xyz + u.right.xyz * q.x * u.right.w + u.up.xyz * q.y * u.up.w); var acc = vec3f(0.); var tr = 1.; var last = 0.; var hold = vec3f(0.);
  let ps = .55 + .45 * pow(max(dot(d, u.sunD.xyz), 0.), 4.) * 4.; 
  for (var k = 0; k < i32(S.z); k++) {
    let e = (f32(k) + 1.) / S.z; let t1 = e * e * FOGR; let p = u.cam.xyz + d * (last + t1) * .5; let dt = t1 - last; last = t1;
    if (p.z > 0. && p.z < ZW && p.y > 0. && p.y < 4.) {
      let s = probe(p); if (s.v > .3) { hold = s.c; }
      let den = .016 + .05 * exp(-(p.y - .25) * 2.2); let a = exp(-den * dt);
      let L = hold * .9 + u.sunC.rgb * sunVis(p) * ps * .09 + flash(p, false).rgb * .16;
      acc += L * tr * (1. - a); tr *= a;
    }
    textureStore(o, vec3u(id.xy, u32(k)), vec4f(sqrt(acc * .25), tr));
  }
}`;

// ---------------------------------------------------------------- far: ray-marched vistas into the panorama
export const PANO = /* wgsl */`
struct T { org: vec4f, sun: vec4f, tiles: array<vec4f, 64> };  // org.x anchor
@group(0) @binding(0) var<uniform> t: T;
@group(0) @binding(1) var o: texture_storage_2d<rgba16float, write>;
const PI = 3.14159265;
fn h2(p: vec2f) -> f32 { var q = vec2u(vec2i(p) + 32768); q = q * vec2u(1597334677u, 3812015801u); let n = (q.x ^ q.y) * 1597334677u; return f32(n ^ (n >> 15u)) / 4294967296.; }
fn vn(p: vec2f) -> f32 { let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2f(1., 0.)), f.x), mix(h2(i + vec2f(0., 1.)), h2(i + 1.), f.x), f.y); }
fn fb(p: vec2f) -> f32 { return vn(p) * .5 + vn(p * 2.03 + 7.) * .27 + vn(p * 4.1 + 3.) * .15 + vn(p * 8.3) * .08; }
fn bx(p: vec3f, b: vec3f) -> f32 { let q = abs(p) - b; return length(max(q, vec3f(0.))) + min(max(q.x, max(q.y, q.z)), 0.); }
fn b2(p: vec2f, b: vec2f) -> f32 { let q = abs(p) - b; return length(max(q, vec2f(0.))) + min(max(q.x, q.y), 0.); }
fn rep(x: f32, s: f32) -> f32 { return x - s * round(x / s); }
fn mn(a: vec2f, b: vec2f) -> vec2f { return select(a, b, b.x < a.x); }

// The giant hall: a park between two cliffs of decks. x = distance, y = material.
const LAMPY = 38.; const LAMPZ = -72.;
fn hall(p: vec3f) -> vec2f {
  let gy = -34. + 5. * vn(p.xz * .035) - 4. * smoothstep(10., 0., abs(p.z + 66. + 9. * sin(p.x * .03))); var r = vec2f((p.y - gy) * .8, 1.);
  if (p.y < -16.) { for (var k = 0; k < 2; k++) { let g = 9.5; let o = f32(k) * 4.7; let c = round((p.xz + o) / g); let a = h2(c + f32(k) * 31.); if (a > .3) { let q = p - vec3f(c.x * g - o + (a - .5) * 2., gy + 2. + 4. * a, c.y * g - o); let d = (length(q * vec3f(1., .85, 1.)) - (2. + 2.3 * a)) * .7 - .35 * sin(p.x * 2.1) * sin(p.y * 2.3) * sin(p.z * 1.9); r = mn(r, vec2f(max(d, 0.) + step(d, 0.) * d, 2.)); } } }
  let wz = p.z + 142.; let fl = rep(p.y, 7.); let sx = h2(vec2f(floor(p.x / 21.), floor(p.y / 7. + .5)));
  r = mn(r, vec2f(wz, 3.)); r = mn(r, vec2f(b2(vec2f(fl, wz - 1.), vec2f(.45, 3. + 4. * floor(sx * 2.))) * .8, 4.)); r = mn(r, vec2f(b2(vec2f(rep(p.x, 21.), wz - 1.), vec2f(1.1, 6.)), 4.));
  let cx = rep(p.x, 42.); r = mn(r, vec2f(b2(vec2f(cx, p.z + 38.), vec2f(1.7, 1.7)) - .4 + .25 * step(3.1, abs(rep(p.y, 7.))), 4.)); r = mn(r, vec2f(b2(vec2f(cx, p.z + 106.), vec2f(1.7, 1.7)) - .4, 4.));
  let bxr = rep(p.x - 21., 84.); r = mn(r, vec2f(b2(vec2f(bxr, p.y + 12.), vec2f(2.6, .5)), 4.)); r = mn(r, vec2f(b2(vec2f(abs(bxr) - 2.5, p.y + 11.), vec2f(.08, 1.1)), 4.));
  let bx2 = rep(p.x + 17., 126.); r = mn(r, vec2f(b2(vec2f(bx2, p.y - 13.), vec2f(3.4, .7)), 4.));
  r = mn(r, vec2f(52. - p.y, 3.)); r = mn(r, vec2f(b2(vec2f(rep(p.x, 14.), p.y - 50.), vec2f(.7, 3.)), 4.));
  r = mn(r, vec2f(length(p.yz - vec2f(LAMPY, LAMPZ)) - 1.3, 9.)); return r;
}
// Outside: our own hull falling away, and the ship's far wing.
fn hull(p: vec3f) -> vec2f {
  let z = p.z - 24.; let c = floor(p.xz / 9.); let a = h2(c); let b = h2(floor(p.xz / 3.) + 99.);
  var y = -9. - z * .16 + 1.6 * floor(a * 3.) + .5 * floor(b * 3.); y -= 60. * smoothstep(70., 74., z); var r = vec2f((p.y - y) * .45, 5.);
  let tx = rep(p.x + 20., 97.); r = mn(r, vec2f(bx(vec3f(tx, p.y + 9., z - 42.), vec3f(3., 9., 5.)) - .2, 5.)); r = mn(r, vec2f(length(vec2f(tx, z - 42.)) - .35 + step(24., p.y) * 9., 5.));
  let w = z - 210.; let q = vec2f(floor(p.x / 13.), floor(p.y / 11.)); let f = 5. * h2(q) + 2. * h2(floor(p.xy / 4.));
  r = mn(r, vec2f(max(b2(vec2f(p.y + 14., w), vec2f(26., 24.)) - f, -999.) * .55, 6.)); r = mn(r, vec2f(b2(vec2f(p.y - 22. - 5. * h2(vec2f(q.x, 4.)), w), vec2f(8., 9.)) * .6, 6.));
  let ax = rep(p.x - 40., 170.); r = mn(r, vec2f(max(b2(vec2f(ax, p.y + 22. - z * .02), vec2f(5., 3.)), -z + 60.), 5.)); return r;
}
fn map(p: vec3f, s: f32) -> vec2f { if (s < 0.) { return hall(p); } return hull(p); }
fn nor(p: vec3f, s: f32, e: f32) -> vec3f { let k = vec2f(1., -1.); return normalize(k.xyy * map(p + k.xyy * e, s).x + k.yyx * map(p + k.yyx * e, s).x + k.yxy * map(p + k.yxy * e, s).x + k.xxx * map(p + k.xxx * e, s).x); }
fn shade(p: vec3f, l: vec3f, far: f32, s: f32) -> f32 { var v = 1.; var x = .6; for (var i = 0; i < 22; i++) { let d = map(p + l * x, s).x; v = min(v, 9. * d / x); x += clamp(d, .5, 9.); if (v < .02 || x > far) { break; } } return clamp(v, 0., 1.); }
fn space(d: vec3f) -> vec3f {
  let S = t.sun.xyz; var c = vec3f(0.); let g = floor(d * 190.); let k = h2(g.xy + g.z * 57.); let f = length(fract(d * 190.) - .5); if (k > .985) { c += vec3f(.8, .9, 1.) * smoothstep(.45, .0, f) * (k - .985) * 130.; }
  c += vec3f(.03, .035, .07) * pow(fb(d.xy * 3. + d.z), 3.) * 2.;
  let P = normalize(vec3f(-.62, .16, 1.)); let co = dot(d, P); let R = .88; 
  if (co > R) {                                         // planet with cloud bands, lit by the same sun
    let x = (d - P * co) / sqrt(1. - R * R); let n = normalize(x - P * sqrt(max(1. - dot(x, x), 0.))); let L = normalize(S * vec3f(1., 1.3, -.42)); let li = max(dot(n, L) + .12, 0.);
    let q = vec2f(n.x * 2. + n.y, n.y * 5.); let cl = fb(q * 1.6 + fb(q * 3.) * 1.4); let land = smoothstep(.48, .56, fb(q.yx * 1.1 + 5.)); c = mix(mix(vec3f(.03, .1, .2), vec3f(.24, .17, .09), land), vec3f(.85, .86, .9), smoothstep(.45, .75, cl)) * li * 1.5;
    c += vec3f(.2, .45, .9) * pow(1. - max(dot(n, -P), 0.), 3.) * li * 1.6;
  } else { c += vec3f(.12, .3, .7) * exp((co - R) * 90.) * max(dot(normalize(d - P * co), S) + .35, 0.) * .9; }
  let sd = dot(d, S); return c + vec3f(1., .9, .75) * (smoothstep(.9993, .9997, sd) * 60. + pow(max(sd, 0.), 900.) * 3. + pow(max(sd, 0.), 40.) * .12);
}
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) li: vec3u) {
  let k = wg.z; let px = vec2u(t.tiles[k].xy) + wg.xy * 8u + li.xy; let sz = vec2f(textureDimensions(o)); let uv = (vec2f(px) + .5) / sz;
  let s = select(-1., 1., uv.x > .5); let q = vec2f(fract(uv.x * 2.), uv.y) * 2. - 1.; let d = normalize(vec3f(q.x, -q.y, (1. - max(abs(q.x), abs(q.y))) * s));
  let org = vec3f(t.org.x, 2., select(0., 24., s > 0.)); var x = .3; var m = 0.; let far = select(420., 900., s > 0.); var gl = 0.;
  for (var i = 0; i < 130; i++) { let r = map(org + d * x, s); if (r.x < .0009 * x + .004) { m = r.y; break; } x += r.x; if (x > far) { break; } }
  let p = org + d * x; var c = vec3f(0.); var dist = x;
  if (m == 0.) { dist = 6000.; if (s > 0.) { c = space(d); } }
  else if (m == 9.) { c = vec3f(9., 7.2, 5.); }
  else {
    let n = nor(p, s, .02 + x * .0008);
    var ao = 0.; for (var i = 1; i < 5; i++) { let q = f32(i) * .8; ao += clamp(map(p + n * q, s).x / q, 0., 1.) * .25; }
    if (s < 0.) {                                       // hall: lit by one long tube of artificial daylight
      let v = vec2f(LAMPY, LAMPZ) - p.yz; let r = length(v); let l = vec3f(0., v / r); let sh = shade(p + n * .1, l, r - 2., s); var alb = vec3f(.3, .29, .27) * (.6 + .6 * fb(p.xy * .5 + p.z * .5));
      if (m == 1.) { let ri = smoothstep(5., 3.6, abs(p.z + 66. + 9. * sin(p.x * .03))); alb = mix(mix(vec3f(.09, .15, .035), vec3f(.2, .19, .08), fb(p.xz * .12)), vec3f(.02, .05, .05), ri); }
      if (m == 2.) { alb = mix(vec3f(.045, .11, .02), vec3f(.16, .19, .035), h2(round(p.xz / 9.5)) * .7 + .3 * vn(p.xz * 1.5)); }
      c = alb * (vec3f(1., .82, .58) * 95. / (r + 8.) * max(dot(n, l), 0.) * sh + (vec3f(.2, .26, .27) * (.6 + .4 * n.y) + vec3f(.08, .1, .04) * max(-n.y, 0.)) * ao * 1.3);
      if (m == 3. && n.z > .5) { let g = vec2f(p.x / 3., (p.y + 3.5) / 7.); let f = fract(g); let on = h2(floor(g) + 400.); if (f.x > .2 && f.x < .8 && f.y > .22 && f.y < .72) { c = mix(vec3f(.02, .03, .035), mix(vec3f(1.6, .95, .42), vec3f(.55, .85, 1.), step(.8, fract(on * 7.))) * (.5 + on), step(.5, on)); } }
    } else {
      let S = t.sun.xyz; let sh = shade(p + n * .2, S, 160., s); let pn = floor(p.xz / 1.5) + floor(p.y / 1.5) * 13.; let alb = vec3f(.22, .225, .24) * (.55 + .5 * h2(pn)) * (.7 + .5 * fb(p.xz * .3 + p.y * .3));
      c = alb * (vec3f(1., .92, .8) * 1.9 * max(dot(n, S), 0.) * sh + vec3f(.09, .14, .24) * ao * (.7 + .3 * n.y));
      if (abs(n.y) < .5) { let g = vec2f((p.x + p.z) / 1.3, p.y / 2.2); let f = fract(g); let on = h2(floor(g) + 77.); if (on > .92 && f.x > .25 && f.x < .75 && f.y > .3 && f.y < .6) { c = vec3f(1.9, 1.25, .62) * (on - .5) * 2.4; } }
    }
  }
  if (s < 0.) {                                         // haze with a halo round the tube
    let f = 1. - exp(-min(dist, 420.) * 0.0040); let q = max(dot(normalize(vec2f(d.y, d.z)), normalize(vec2f(LAMPY - 2., LAMPZ))), 0.); c = mix(c, vec3f(.26, .3, .27) + vec3f(.75, .5, .25) * pow(q, 24.) * (1. - abs(d.x) * .6), f);
  }
  textureStore(o, px, vec4f(min(c, vec3f(60.)), dist));
}`;

// ---------------------------------------------------------------- materials: heights first, normals from the heights
export const MATERIALS = /* wgsl */`
@group(0) @binding(0) var oA: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(1) var oN: texture_storage_2d_array<rgba8unorm, write>;
fn h2(p: vec2i, s: u32) -> f32 { var q = vec2u(p) * vec2u(1597334677u, 3812015801u) + s * 2654435769u; let n = (q.x ^ q.y) * 1597334677u; return f32((n ^ (n >> 15u)) & 0xffffffu) / 16777216.; }
fn vn(p: vec2f, per: i32, s: u32) -> f32 { let i = vec2i(floor(p)); var f = fract(p); f = f * f * (3. - 2. * f); let a = (i % per + per) % per; let b = (a + 1) % per; return mix(mix(h2(a, s), h2(vec2i(b.x, a.y), s), f.x), mix(h2(vec2i(a.x, b.y), s), h2(b, s), f.x), f.y); }
fn fb(p: vec2f, per: i32, s: u32) -> f32 { var v = 0.; var a = .5; var q = p * f32(per); var k = per; for (var i = 0; i < 5; i++) { v += a * vn(q, k, s + u32(i)); a *= .5; q *= 2.; k *= 2; } return v / .97; }
fn rivet(p: vec2f, r: f32) -> f32 { let d = length(p) / r; return sqrt(max(1. - d * d, 0.)); }
fn flake(p: vec2f) -> f32 { return smoothstep(.60, .63, fb(p, 6, 3u) + .12 * (fb(p, 24, 9u) - .5)); }
fn height(m: u32, p: vec2f) -> f32 {                    // p in 0..1 = 2 metres, tiles
  switch m {
    case 0u: { let q = abs(fract(p * 2.) - .5); let e = .5 - max(q.x, q.y); let g = smoothstep(.0, .012, e); let r = abs(fract(p * 16.) - .5) ; let k = select(0., rivet((fract(p * 16.) - .5) / 16., .008), e > .035 && e < .062);
      return .62 * g + .22 * k + .035 * fb(p, 32, 1u) - .16 * smoothstep(.62, .8, fb(p, 5, 20u)) - .12 * flake(p); }
    case 1u: { return .35 + .4 * fb(p, 8, 5u) + .25 * fb(p, 48, 6u) - .2 * smoothstep(.55, .7, fb(p, 20, 8u)); }
    case 2u: { let q = p * 32.; let c = floor(q); let f = fract(q) - .5; let s = select(-1., 1., (i32(c.x + c.y) & 1) == 0); let r = vec2f(f.x + s * f.y, f.y - s * f.x) * .7071; let d = length(r * vec2f(1., 3.6)); let e = abs(fract(p) - .5); return .3 + .42 * smoothstep(.5, .3, d) + .08 * fb(p, 40, 2u) - .3 * smoothstep(.494, .498, max(e.x, e.y)); }
    case 3u: { let q = p * 8.; let f = abs(fract(q) - .5); let e = .5 - max(f.x, f.y); let id = vec2i(floor(q)); let k = h2(id, 7u); let cr = smoothstep(.02, .0, abs(fb(p, 6, 12u) - .5)) * step(.7, k); return smoothstep(.015, .06, e) * (.72 + .12 * k) - .12 * cr + .02 * fb(p, 30, 1u) + .08 * fb(p, 64, 4u) * step(e, .03); }
    case 4u: { let q = vec2f(p.x * 10., p.y); let id = i32(floor(q.x)); let f = abs(fract(q.x) - .5); let o = h2(vec2i(id, 3), 5u); let cut = abs(fract(p.y + o) - .5); let e = min((.5 - f) * .2, .5 - cut); let gr = vn(vec2f(p.x * 160., p.y * 6. + o * 6.), 480, 4u) * .5 + vn(vec2f(p.x * 80., p.y * 3.), 240, 14u) * .5; return smoothstep(.0, .008, e) * (.68 + .1 * o) + .16 * gr; }
    default: { let e = abs(fract(p) - .5); let holes = smoothstep(.7, .8, vn(p * 64., 64, 3u)) * smoothstep(.45, .6, fb(p, 6, 8u)); return .55 + .22 * fb(p, 8, 6u) + .12 * fb(p, 64, 7u) - .3 * holes - .35 * smoothstep(.493, .498, max(e.x, e.y)); }
  }
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = f32(textureDimensions(oA).x); let p = (vec2f(id.xy) + .5) / n; let m = id.z; let e = 1. / n; let h = height(m, p);
  let g = vec2f(height(m, p + vec2f(e, 0.)) - height(m, p - vec2f(e, 0.)), height(m, p + vec2f(0., e)) - height(m, p - vec2f(0., e))) * n * .5;
  let amp = array<f32, 6>(.012, .012, .013, .008, .008, .010)[m]; let nn = normalize(vec3f(-g * amp, 1.));
  var c = vec3f(.7); var r = .6; let f1 = fb(p, 8, 31u); let f2 = fb(p, 40, 33u);
  switch m {
    case 0u: { let k = flake(p); c = mix(vec3f(.72) * (.85 + .25 * f1), mix(vec3f(.2, .11, .06), vec3f(.32, .3, .28), f2), k); r = mix(.42 + .2 * f1, .75, k); }
    case 1u: { c = mix(vec3f(.055, .032, .022), vec3f(.27, .125, .06), smoothstep(.3, .75, f2)); c = mix(c, vec3f(.13, .1, .085), smoothstep(.42, .62, f1)); r = .85; }
    case 2u: { let w = smoothstep(.45, .7, h); c = mix(vec3f(.3) * (.7 + .6 * f1), vec3f(.72), w); r = mix(.62, .33, w); }
    case 3u: { let w = smoothstep(.2, .6, h); let k = h2(vec2i(floor(p * 8.)), 7u); c = mix(vec3f(.16, .15, .13), vec3f(.78) * (.8 + .25 * k), w); r = mix(.9, .22 + .15 * f1, w); }
    case 4u: { let o = h2(vec2i(i32(floor(p.x * 10.)), 3), 5u); c = vec3f(.72, .66, .6) * (.55 + .4 * o) * (.55 + .7 * smoothstep(.3, .9, h)); r = .5 + .2 * f1; }
    default: { c = vec3f(.68) * (.65 + .5 * f1) * (.8 + .3 * f2); r = .85; }
  }
  let cav = clamp(.5 + (h - (height(m, p + vec2f(6. * e, 0.)) + height(m, p - vec2f(6. * e, 0.)) + height(m, p + vec2f(0., 6. * e)) + height(m, p - vec2f(0., 6. * e))) * .25) * 3. + .4, 0., 1.);
  if (m == 1u) { textureStore(oA, id.xy, 6, vec4f(nn.xy * .5 + .5, clamp(h, 0., 1.), smoothstep(.3, .75, f2) * (1. - .5 * smoothstep(.42, .62, f1)))); }   // packed: normal, height, colour ramp
  textureStore(oA, id.xy, id.z, vec4f(sqrt(c), r)); textureStore(oN, id.xy, id.z, vec4f(nn.xy * .5 + .5, clamp(h, 0., 1.), cav));
}`;
// ---------------------------------------------------------------- marks left by hits, one layer each, in the order of MARKS in surfaces.js
// Colour times cover, and cover. Painted as if lit from above (+y is up): dark under the upper edge, pale on the lower one.
export const MARKART = /* wgsl */`
@group(0) @binding(0) var o: texture_storage_2d_array<rgba8unorm, write>;
fn h1(x: f32) -> f32 { return fract(sin(x * 127.1 + 11.7) * 43758.5453); }
fn h2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f) -> f32 { let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2f(1., 0.)), f.x), mix(h2(i + vec2f(0., 1.)), h2(i + 1.), f.x), f.y); }
fn fb(p: vec2f) -> f32 { return vn(p) * .55 + vn(p * 2.1 + 5.) * .3 + vn(p * 4.3 + 9.) * .15; }
fn ring(a: f32, n: f32, s: f32) -> f32 { let x = (a / 6.2831853 + .5) * n; let i = floor(x); let f = fract(x); return mix(h1(i + s), h1((i + 1.) % n + s), f); }   // value around a circle, straight between corners
fn cracks(p: vec2f, n: f32, s: f32, r1: f32) -> f32 {   // radial, uneven, thinning outwards
  let r = length(p); let a = atan2(p.y, p.x) + (vn(p * 5. + s) - .5) * .35; let x = (a / 6.2831853 + .5) * n; let i = floor(x); let c = (i + .2 + .6 * h1(i + s)) / n; let end = r1 * (.45 + .55 * h1(i + s + 40.));
  let d = abs(a / 6.2831853 + .5 - c) * 6.2831853 * r; return smoothstep(.03, .0, d) * smoothstep(end, end * .6, r); }
var<private> c: vec4f;
fn lay(col: vec3f, k: f32) { let a = clamp(k, 0., 1.); c = c * (1. - a) + vec4f(max(col, vec3f(0.)) * a, a); }
fn shape(x: f32, k: f32) { lay(select(vec3f(.5), vec3f(.02), x < 0.), min(abs(x), 1.) * k); }   // shading only: x < 0 darker, > 0 lighter
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = ((vec2f(id.xy) + .5) / vec2f(textureDimensions(o)) * 2. - 1.) * vec2f(1., -1.); let r = length(p); let a = atan2(p.y, p.x); let up = p.y / max(r, .001); let m = id.z; let n = fb(p * 6. + f32(m) * 7.);
  if (m == 0u) {                                         // metal: paint flaked to bare steel, a turned-up rim, a hole
    let e = r + (ring(a, 11., 2.) - .5) * .22; lay(vec3f(.03), smoothstep(.95, .3, r) * .5 * n); lay(vec3f(.34, .35, .36) * (.7 + .6 * vn(p * 18.)), smoothstep(.6, .55, e)); shape(-up, smoothstep(.46, .4, r) * .7); lay(vec3f(.004), smoothstep(.27, .22, r + (ring(a, 7., 5.) - .5) * .07));
  } else if (m == 1u || m == 9u) {                       // tile: glaze broken away in flat pieces, cracks running out
    let b = select(0., .12, m == 9u); let e = r + (ring(a, 9., 3. + b * 90.) - .5) * .3; lay(vec3f(.03), max(cracks(p, 9., 3. + b * 50., .98), cracks(p, 5., 31., .9) * .7) * .9);
    lay(vec3f(.42, .36, .29) * (.75 + .5 * n), smoothstep(.42 + b, .39 + b, e)); shape(-up, smoothstep(.06, .0, abs(e - .4 - b)) * .6); lay(vec3f(.24, .2, .17) * (.6 + .7 * n), smoothstep(.26, .2, e + .05)); if (m == 1u) { lay(vec3f(.008), smoothstep(.13, .09, r)); }
  } else if (m == 2u) {                                  // wood: a dark hole, pale splinters along the grain
    let f = vn(vec2f(p.x * 22., p.y * 2.5)); let e = length(vec2f(p.x * 3., p.y * .8)) + (f - .5) * .9; lay(vec3f(.03, .02, .012), smoothstep(1.5, .8, e) * .5); lay(vec3f(.5, .36, .2) * (.5 + .9 * f), smoothstep(1., .8, e)); lay(vec3f(.006), smoothstep(.24, .18, length(p * vec2f(1.15, .85)) + (f - .5) * .08));
  } else if (m == 3u || m == 8u) {                       // stone: a crater, dark under its upper edge, light below
    let b = select(1., .82, m == 8u); let e = r * b + (ring(a, 13., 8. + b) - .5) * .16 + (n - .5) * .25; lay(vec3f(.42, .4, .36), smoothstep(1., .45, r) * .5 * n); lay(vec3f(.36, .34, .3) * (.6 + .8 * vn(p * 14.)), smoothstep(.52, .46, e)); shape(-up * smoothstep(.0, .5, r), smoothstep(.52, .46, e) * .65); if (m == 3u) { lay(vec3f(.015), smoothstep(.17, .1, r + (n - .5) * .1)); }
  } else if (m == 4u) {                                  // glass: white cracks, rings between them
    let w = r + (ring(a, 11., 6.) - .5) * .1; let k = max(cracks(p, 13., 6., 1.), max(smoothstep(.025, .0, abs(w - .34)), smoothstep(.02, .0, abs(w - .62)) * .7) * step(.35, h1(floor((a / 6.2831853 + .5) * 11.) + 3.))); lay(vec3f(.06), smoothstep(.45, .2, r) * .5); lay(vec3f(.8, .9, .9), k * .8); lay(vec3f(.005), smoothstep(.13, .09, r));
  } else if (m == 5u) { lay(vec3f(.03), smoothstep(.8, .3, r + (n - .5) * .3) * .5); lay(vec3f(.005), smoothstep(.36, .28, r + (ring(a, 9., 4.) - .5) * .14));
  } else if (m == 6u) {                                  // dent: a smooth hollow, and the bright scrape that made it
    let q = p * vec2f(1., 1.5); let l = length(q); shape(-q.y / max(l, .01) * smoothstep(0., .4, l), smoothstep(.85, .4, l) * .55); let k = abs(p.y - p.x * .25 + (vn(vec2f(p.x * 4., 1.)) - .5) * .06); lay(vec3f(.42) * (.6 + .8 * vn(vec2f(p.x * 5., p.y * 40.))), smoothstep(.1, .06, k + max(abs(p.x) - .42, 0.) * .5));
  } else if (m == 7u) { let q = p * vec2f(1.1, 2.1); let f = vn(vec2f(p.x * 20., p.y * 3.)); let k = smoothstep(.82, .7, length(q) + (f - .5) * .5); lay(vec3f(.4, .28, .16) * (.6 + .8 * f), k); shape(clamp(-p.y * 2.4, -1., 1.), k * .7); lay(vec3f(.02), smoothstep(.3, .2, length(p * vec2f(1., 3.))) * .8); }
  textureStore(o, id.xy, id.z, clamp(c * smoothstep(1., .93, max(abs(p.x), abs(p.y))), vec4f(0.), vec4f(1.)));
}`;
// Patterns for the aquariums: see tTank.
export const TANKART = /* wgsl */`
@group(0) @binding(0) var o: texture_storage_2d_array<rgba8unorm, write>;
fn h1(x: f32) -> f32 { return fract(sin(x * 127.1 + 11.7) * 43758.5453); }
fn h2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f, n: f32) -> f32 { let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f); let a = i % n; let b = (i + 1.) % n; return mix(mix(h2(a), h2(vec2f(b.x, a.y)), f.x), mix(h2(vec2f(a.x, b.y)), h2(b), f.x), f.y); }   // repeats after n
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec2f(id.xy) + .5) / vec2f(textureDimensions(o)); var c = vec4f(0.);
  if (id.z == 0u) {
    let q = p * 6.2831853 - 250.; var v = q; var a = 1.; for (var n = 0; n < 5; n++) { let t = 3.1 * (1. - 3.5 / f32(n + 1)); v = q + vec2f(cos(t - v.x) + sin(t + v.y), sin(t - v.y) + cos(t + v.x)); a += 1. / length(vec2f(q.x / (sin(v.x + t) / .005), q.y / (cos(v.y + t) / .005))); }
    a = pow(abs(1.17 - pow(a / 5., 1.4)), 8.); c = vec4f(min(a * .8, 1.), vn(p * 48., 48.), vn(p * 8., 8.) * .6 + vn(p * 16., 16.) * .4, 1.);
  } else if (id.z == 1u) {                               // eight strands side by side, repeating to the right
    let y = 1. - p.y; for (var n = -1; n < 2; n++) { let s = (floor(p.x * 8.) + f32(n) + 8.) % 8.; let r = h1(s); if (r < .25) { continue; } let top = .3 + .65 * h1(s + 20.); let x = fract(p.x * 8.) - f32(n) - .5 - (h1(s + 40.) - .5) * .5 - sin(y * 5. + r * 9.) * .12;
      let w = .2 * (1. - y / top) * (1. + .45 * sin(y * 34. + r * 9.)) + .02; let k = smoothstep(.03, -.03, abs(x) - w) * step(y, top); c = mix(c, vec4f(mix(vec3f(.02, .07, .02), vec3f(.1, .32, .05), y) * (.75 + .5 * smoothstep(-w, w, x)), 1.), k); }
  } else {                                               // a robot fish: body, tail, plates and one light, facing right
    let e = vec2f(p.x * 3.2 - 1.6, .8 - p.y * 1.6); let b = length(e * vec2f(1., 2.1)) - 1.; let tail = max(abs(e.y) + (e.x + .75) * .8, max(-(e.x + 1.5), e.x + .7)); let k = smoothstep(.03, -.02, min(b, tail));
    var a = mix(vec3f(.75, .28, .05), vec3f(.12, .3, .45), f32(id.z - 2u)) * (.35 + .75 * clamp(e.y * 2.1 + .4, 0., 1.)); a = mix(a, vec3f(.5, .5, .48), smoothstep(.12, .06, abs(fract(e.x * 2.5) - .5)) * .8 * step(b, 0.)); if (b > tail) { a *= .6; }
    let y = length(e - vec2f(.55, .1)); a = mix(a, vec3f(.02), smoothstep(.2, .17, y)); a = mix(a, vec3f(.3, 2.6, 2.2), smoothstep(.13, .1, y)); c = vec4f(a / 2.6 * k, k);
  }
  textureStore(o, id.xy, id.z, clamp(c, vec4f(0.), vec4f(1.)));
}`;
export const MIPS = /* wgsl */`
@group(0) @binding(0) var a: texture_2d_array<f32>;
@group(0) @binding(1) var o: texture_storage_2d_array<rgba8unorm, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let s = textureDimensions(o); if (id.x >= s.x || id.y >= s.y) { return; } let p = id.xy * 2u;
  textureStore(o, id.xy, id.z, (textureLoad(a, p, id.z, 0) + textureLoad(a, p + vec2u(1u, 0u), id.z, 0) + textureLoad(a, p + vec2u(0u, 1u), id.z, 0) + textureLoad(a, p + 1u, id.z, 0)) * .25);
}`;

// ---------------------------------------------------------------- post: bloom chain, then tone map + sharpen + upscale in one pass
export const POST = /* wgsl */`
struct PU { k: vec4f };                                 // time, sharpen, bloom, mode
@group(0) @binding(0) var s: sampler;
@group(0) @binding(1) var a: texture_2d<f32>;
@group(0) @binding(2) var b: texture_2d<f32>;
@group(0) @binding(3) var<uniform> pu: PU;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) k: u32) -> V { let q = vec2f(f32((k << 1u) & 2u), f32(k & 2u)); return V(vec4f(q * 2. - 1., 0., 1.), vec2f(q.x, 1. - q.y)); }
fn dec(c: H3) -> H3 { let q = c * c; return q / max(1. - max(q.r, max(q.g, q.b)), .004); }
@fragment fn first(i: V) -> @location(0) vec4f {        // quarter size, only what is brighter than white
  let d = 1. / vec2f(textureDimensions(a)); var c = H3(0.);
  for (var k = 0; k < 4; k++) { let q = dec(H3(textureSampleLevel(a, s, i.uv + vec2f(f32(k & 1) * 2. - 1., f32(k >> 1) * 2. - 1.) * d, 0.).rgb)); let m = max(q.r, max(q.g, q.b)); c += min(q, H3(5.)) * smoothstep(.7, 2.2, m) * .25; }
  return vec4f(vec3f(c), 1.);
}
fn tap(p: vec2f) -> H3 { return H3(textureSampleLevel(a, s, p, 0.).rgb); }
fn box(p: vec2f, d: vec2f) -> H3 { return (tap(p + d) + tap(p - d) + tap(p + d * vec2f(1., -1.)) + tap(p - d * vec2f(1., -1.))) * .25; }
@fragment fn down(i: V) -> @location(0) vec4f { let d = 1. / vec2f(textureDimensions(a)); return vec4f(vec3f(box(i.uv, d)), 1.); }
@fragment fn upp(i: V) -> @location(0) vec4f { let d = 1. / vec2f(textureDimensions(a)); return vec4f(vec3f(box(i.uv, d)), 1.); }
fn tone(x: H3) -> H3 { let c = min(x * 1.05, H3(30.)); return clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), H3(0.), H3(1.)); }   // white long before 30; squares must fit in 16 bits
@fragment fn outp(i: V) -> @location(0) vec4f {
  let d = 1. / vec2f(textureDimensions(a)); let c = tap(i.uv);
  let n = tap(i.uv + vec2f(0., d.y)); let e = tap(i.uv + vec2f(d.x, 0.)); let w = tap(i.uv - vec2f(d.x, 0.)); let h = tap(i.uv - vec2f(0., d.y));
  let lo = min(c, min(min(n, e), min(w, h))); let hi = max(c, max(max(n, e), max(w, h))); let sh = clamp(c + (c - (n + e + w + h) * .25) * H(pu.k.y), lo, hi);   // sharpen without halos
  if (pu.k.w == 2.) { return vec4f(vec3f(sh), 1.); }
  var x = dec(sh) + H3(textureSampleLevel(b, s, i.uv, 0.).rgb) * H(pu.k.z); let q = H2(i.uv - .5); x *= 1. - dot(q, q) * .55;
  x = tone(x); let s1 = sqrt(x); x = s1 * 1.0082 + sqrt(s1) * .0697 - x * .0798;   // x to the power 1 / 2.2, within half a step of 255
  let g = fract(52.9829 * fract(dot(i.p.xy + floor(pu.k.x * 60.) * 5.588, vec2f(.06711, .00584)))) - .5; return vec4f(vec3f(x) + g * .012, 1.);
}`;

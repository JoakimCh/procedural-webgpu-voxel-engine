// ALL WGSL. Nothing here is loaded from disk or network at run time except this file.

import { RS, VR, VY, NX, NZ, OPEN, DOOR, ARCH, WIN, GAP, SHUT } from './world.js';
import { INSET } from './deck.js';
import { WALK } from './ship.js';
import { RING } from './state.js';
import { COLS, CW, CH, PX } from './font.js';

// The world's layout, written into the shaders from world.js so it is defined once.
// What a ceiling lamp's shadow picture shows: WIDE metres to the side per metre down, from LNEAR's inverse (.2 m) to 4.4 m below it.
export const LAMPVIEW = `const WIDE = 2.4; const LNEAR = 5.; const LDEEP = ${1 / (5 - 1 / 4.4)};\n`;
const f = x => x.toFixed(4), shape = t => `vec4f(${OPEN[t].map(f).join(', ')})`;
const LAYOUT = `
const RS = ${f(RS)}; const WALK = ${f(WALK)}; const INSET = ${f(INSET)}; const NX = ${NX}; const NZ = ${NZ};    // room size (m), loaded rooms
const VY = ${VY};
const VOX = vec3i(${NX * VR}, ${VY * 3}, ${NZ * VR});           // voxel window, three decks high: the lowest is u.fwd.w
const GRID = vec3f(${f(NX * RS)}, ${f(VY * 3 / 4)}, ${f(NZ * RS)});   // the same in metres
const SUNR = ${f(2 * RS)};                                  // how far in the sun can reach
`;

// One source, two precisions: H is a 16-bit float where the GPU has them, otherwise 32-bit. half() writes the lines that go in front.
// H, H2, H3, H4: colours and masks. L, L3: directions. Positions and texture coordinates stay f32.
// The largest 16-bit value is 65504 and the smallest step near 1 is 0.001, so squares of bright colours and 1 - dot(n, h)^2 need care.
// Mode 0: all 32 bit, 1: colours in 16, 2: directions and highlights too (the default).
export const half = mode => (mode ? 'enable f16;\n' : '') + `const LEAN = ${mode === 2};\n` + [['H', mode > 0], ['L', mode === 2]].map(([a, on]) => ['', '2', '3', '4'].map(n => `alias ${a}${n} = ${n ? `vec${n}<${on ? 'f16' : 'f32'}>` : on ? 'f16' : 'f32'};\n`).join('')).join('');

// ---------------------------------------------------------------- shared by every scene pass
export const COMMON = LAYOUT + LAMPVIEW + /* wgsl */`
struct Lamp { p: vec4f, c: vec4f, h: vec4f };          // p.xyz centre, p.w = 1 once its cell is built, c.rgb power, c.w = 0 without a shadow picture, see lampshade.js, h.xy half size, h.zw = 1 where the ceiling / floor is open
struct U {
  vp: mat4x4f, flashVP: mat4x4f,
  cam: vec4f,        // xyz, time
  right: vec4f, up: vec4f, fwd: vec4f,                  // fwd.w = the lowest of the three loaded decks, counted from yours; right.w / up.w = tan(fov/2)
  flashP: vec4f, flashD: vec4f,                         // flashP.w = on
  bounceP: vec4f, bounceC: vec4f,                       // the flashlight's one bounce light
  sunD: vec4f, sunC: vec4f,                             // sunC.w = which layer of the grid this deck has
  grid: vec4f,       // loaded window: min x (m), min z (m), frame number, view mode
  hull: vec4f,       // z of the ship's two outer sides on this deck, then the voxel where the ring buffer's copy starts (x, z)
  res: vec4f,        // render size, reflection steps, lamp scale
  orbP: array<vec4f,4>, orbC: array<vec4f,4>,
  lamps: array<Lamp,${RING * 3}>,                     // of the three loaded decks, the lowest first
  botP: vec4f, botD: vec4f, botC: vec4f,                // robot headlamp: position (w = on), direction, colour
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var sMat: sampler;
@group(0) @binding(2) var sGrid: sampler;               // wraps in x and z: the voxel window is a ring buffer
@group(0) @binding(3) var sLin: sampler;
@group(0) @binding(4) var sCmp: sampler_comparison;
@group(0) @binding(5) var tVox: texture_3d<f32>;
@group(0) @binding(6) var tPA: texture_3d<f32>;         // probe: mean radiance * valid, valid
@group(0) @binding(7) var tPB: texture_3d<f32>;         // probe: dominant light direction * strength, how much of its own cell's lamp it sees
@group(0) @binding(8) var tMA: texture_2d_array<f32>;   // sqrt(albedo), roughness
@group(0) @binding(9) var tMN: texture_2d_array<f32>;   // normal.xy, height, cavity
@group(0) @binding(10) var tField: texture_2d_array<f32>; // decay: water, moss, rust, dirt. One layer per deck
@group(0) @binding(11) var tSun: texture_depth_2d;
@group(0) @binding(12) var tFlash: texture_depth_2d;
@group(0) @binding(13) var tFog: texture_3d<f32>;
@group(0) @binding(14) var tPano: texture_2d<f32>;      // space, all round
@group(0) @binding(17) var sLinW: sampler;              // trilinear, wraps
@group(0) @binding(19) var tLampS: texture_depth_2d_array;   // what each cell's lamp sees
@group(0) @binding(18) var tMF: texture_2d_array<f32>;   // close up: normal.xy, how light, roughness, all .5 where nothing changes
@group(0) @binding(15) var tMirror: texture_2d<f32>;    // the rooms, mirrored in the floor plane
@group(0) @binding(16) var tRooms: texture_2d<f32>;     // far corridor table of the whole deck, 5 texels per cell

const PI = 3.14159265;
const FOGR = 26.;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(.2126, .7152, .0722)); }
fn hash3(p: vec3u) -> vec3f { var v = p * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3f(v) * (1. / 4294967296.); }
fn wrapY(p: vec3f) -> vec3f { return p / GRID + vec3f(0., u.sunC.w / 3., 0.); }   // where the light grid keeps a point
fn up(y: f32) -> f32 { return y - 4. * floor(y * .25); }   // height above the floor of whichever deck it is on
fn deckLayer(y: f32) -> i32 { return (i32(u.sunC.w) + i32(floor(y * .25)) + 3) % 3; }
fn slotOf(room: vec2i) -> i32 { return ((room.x % NX) + NX) % NX + ((room.y % NZ) + NZ) % NZ * NX; }

// ---- probes: irradiance / PI for a normal
struct Pr { c: vec3f, d: vec3f, v: f32 };
fn probe(p: vec3f) -> Pr {
  let q = wrapY(p); let a = textureSampleLevel(tPA, sGrid, q, 0.); let b = textureSampleLevel(tPB, sGrid, q, 0.);
  let k = 1. / max(a.a, .02);                           // divide by validity: solid neighbours don't darken or leak
  return Pr(a.rgb * k, b.xyz * k, a.a);
}
fn irr(s: Pr, n: vec3f) -> vec3f {                      // non-linear L1 reconstruction: never negative
  let l = length(s.d); let r = clamp(l, 0., .95); let q = max(.5 + .5 * dot(n, s.d) / max(l, 1e-4), 0.);
  let a = (1. - r) / (1. + r); return s.c * (a + (1. - a) * (2. + 2. * r) * pow(q, 1. + 2. * r));
}

// ---- voxel ray march (exact grid traversal)
struct Hit { t: f32, n: vec3f, alb: vec3f, a: f32, z: f32 };  // a: 0 miss, .5 solid, 1 glowing; z: 1 where it left the ship
// Where a voxel lives in the ring buffer. No division: this runs in every step of every ray.
fn ring(c: vec3i) -> vec3i { let m = vec3i(c.x - i32(u.hull.z), c.y + i32(u.sunC.w) * VY, c.z - i32(u.hull.w)); let k = m - select(vec3i(0), VOX, m >= VOX); return vec3i(k.x + select(0, VOX.x, k.x < 0), k.y + select(0, VOX.y, k.y < 0), k.z + select(0, VOX.z, k.z < 0)); }
fn vox(c: vec3i) -> vec4f { return textureLoad(tVox, ring(c), 0); }
fn leap(a: f32) -> i32 { return select(0, max(i32(a * 255. + .5) - 1, 0), a < .1); }   // empty voxels know how far away the nearest solid is
fn trace(o: vec3f, d: vec3f, maxT: f32, steps: i32) -> Hit {
  let p = o * 4.; var c = vec3i(floor(p)); let fw = d >= vec3f(0.); let sg = select(vec3i(-1), vec3i(1), fw);
  let inv = 1. / select(min(d, vec3f(-1e-5)), max(d, vec3f(1e-5)), fw); let x0 = vec2i(round(u.grid.xy * 4.)); let lim = maxT * 4.; let low = i32(u.fwd.w) * VY; var r = leap(vox(c).a);
  for (var i = 0; i < steps; i++) {                     // each step crosses the whole empty cube around c
    let tm = (select(vec3f(c - r), vec3f(c + 1 + r), fw) - p) * inv; let t = min(tm.x, min(tm.y, tm.z)); if (t > lim) { break; }
    let e = c + sg * (r + 1); let q = clamp(vec3i(floor(p + d * t)), c - r, c + r); var m = vec3f(0.);
    if (tm.x <= t) { c = vec3i(e.x, q.y, q.z); m.x = 1.; } else if (tm.y <= t) { c = vec3i(q.x, e.y, q.z); m.y = 1.; } else { c = vec3i(q.x, q.y, e.z); m.z = 1.; }
    let n = -m * vec3f(sg);
    if (c.y < low || c.y >= low + 3 * VY || any(c.xz < x0) || any(c.xz >= x0 + VOX.xz)) { break; }
    let v = vox(c); if (v.a > .1 && v.a < .3) { return Hit(t * .25, n, vec3f(0.), 0., 1.); } if (v.a > .1) { return Hit(t * .25, n, v.rgb, v.a, 0.); } r = leap(v.a);
  }
  return Hit(maxT, vec3f(0.), vec3f(0.), 0., 0.);
}
fn blocked(o: vec3f, q: vec3f) -> bool { let e = q - o; let l = length(e); let h = trace(o, e / l, l - .05, 48); return h.a > .1 || h.z > 0.; }

// ---- sun: every ray must pass the outer window wall (the widest part of the hull), so the shadow map IS that wall (2048x256 for 42 m)
fn sunVis(p: vec3f) -> f32 {
  let t = (u.hull.y - p.z) / u.sunD.z; let q = p.xy + u.sunD.xy * t; let uv = vec2f((q.x - u.grid.x) / GRID.x, q.y * .25);
  let s = textureSampleCompareLevel(tSun, sCmp, clamp(uv, vec2f(0.), vec2f(1.)), (u.hull.y - p.z) / SUNR);
  return select(0., s, uv.x > 0. && uv.x < 1. && q.y > .74 && q.y < 3.26 && p.y > 0. && p.y < 4. && p.z > u.hull.y - SUNR && p.z < u.hull.y);   // only between sill and lintel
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
// ---- space, drawn once into a map. Each half of the map is a hemisphere flattened to a square: no trigonometry, sharpest straight out of the window.
fn panoUV(d: vec3f) -> vec2f {
  let q = clamp(vec2f(d.x, -d.y) / (abs(d.z) + max(abs(d.x), abs(d.y))) * .5 + .5, vec2f(.001), vec2f(.999));
  return vec2f(q.x * .5 + select(0., .5, d.z > 0.), q.y);
}
fn sky(d: vec3f) -> vec3f { return textureSampleLevel(tPano, sLin, panoUV(d), 0.).rgb; }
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
// A part of a creature, see bodies.js. The same turn as in vsBody.
struct BP { @location(0) p: vec3f, @location(2) a: vec4f, @location(3) q: vec4f, @location(4) s: vec3f };
@vertex fn vsFlashBody(i: BP) -> @builtin(position) vec4f { let k = mix(1., i.a.w, i.p.y * .5 + .5); let l = i.p * i.s * vec3f(k, 1., k); return u.flashVP * vec4f(i.a.xyz + l + 2. * cross(i.q.xyz, cross(i.q.xyz, l) + i.q.w * l), 1.); }
@vertex fn vsSun(v: VI) -> @builtin(position) vec4f {
  let p = place(v); let t = (u.hull.y - p.z) / u.sunD.z; let q = p.xy + u.sunD.xy * t;
  return vec4f((q.x - u.grid.x) / GRID.x * 2. - 1., 1. - q.y * .5, (u.hull.y - p.z) / SUNR, 1.);
}`;

export const SCENE = COMMON + VERTEX + /* wgsl */`
override Q: i32 = 0;                                    // 0 low, 1 medium, 2 high
override RELIEF: i32 = 0; override FINE: i32 = 0; override SHINE: i32 = 0; override SOFT: i32 = 0; override SHADE: i32 = 0;   // the graphics settings, see EFFECTS in config.js
override OFF: i32 = 0;                                  // cost test: 1 rust+moss layer, 2 parallax+micro, 4 mirror, 8 probe light, 16 flashlight, 32 fog, 64 all shading, 128 window view, 256 sun, 512 debug views.
// Rooms are drawn with the variant that lacks what they cannot need: unused code still costs registers on a phone GPU.
fn on(b: i32) -> bool { return (OFF & b) == 0; }
struct VO { @builtin(position) @invariant pos: vec4f, @location(0) @interpolate(perspective, centroid) w: vec3f, @location(1) n: H3, @location(2) c: H4, @location(3) uv: vec2f, @location(4) @interpolate(flat, either) mg: u32, @location(5) @interpolate(flat, either) home: vec2f };   // what goes from corners to pixels is dear on phones, so it is packed. mg: material, and how strongly it glows as a half in the upper bits
fn mg(m: f32, glow: f32) -> u32 { return u32(round(m * 127.)) | (pack2x16float(vec2f(glow, 0.)) << 16u); }
fn glowOf(k: u32) -> f32 { return unpack2x16float(k >> 16u).x; }   // home: moved objects keep the rust they started with
@vertex fn vs(v: VI) -> VO {
  let w = place(v); return VO(u.vp * vec4f(w, 1.), w, H3(spin(v.n.xyz, v.turn)), H4(vec4f(v.c.rgb * v.tint.rgb * 2.008, v.c.a)), v.uv * 8., mg(v.n.w, v.room.w), v.turn.zw);
}
fn p5(x: f32) -> f32 { let y = x * x; return y * y * x; }
fn ggx(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: f32) -> f32 {
  let h = normalize(v + l); let a = max(rough * rough, .003); let nh = max(dot(n, h), 0.); let lh = max(dot(l, h), .1);
  let k = nh * nh * (a * a - 1.) + 1.; return a * a / (4. * k * k * max(lh * lh, .1) * (rough + .5)) * (f0 + (1. - f0) * p5(1. - lh));
}
// The same helpers as above, in half precision, for the shaders that run per pixel.
struct Ph { c: H3, d: L3, v: H, s: H };
fn probeH(p: vec3f) -> Ph {
  let q = wrapY(p); let a = H4(textureSampleLevel(tPA, sGrid, q, 0.)); let b = textureSampleLevel(tPB, sGrid, q, 0.);
  let k = 1. / max(a.a, .02); return Ph(a.rgb * k, L3(b.xyz) * L(k), a.a, H(b.w) * k);
}
fn irrH(s: Ph, n: H3) -> H3 {
  let d = H3(s.d); let l = length(d); let r = clamp(l, 0., .95); let q = max(.5 + .5 * dot(n, d) / max(l, .01), 0.);
  let a = (1. - r) / (1. + r); return s.c * (a + (1. - a) * (2. + 2. * r) * pow(q, 1. + 2. * r));
}
// Light the lamp of this cell adds or takes away here: what its picture says, less the share of it the probes already gave (seen).
fn lampLight(w: vec3f, n0: vec3f, n: L3, seen: H) -> H3 {
  let q = w + n0 * .045; let cell = floor(q.xz / RS); let at = cell - floor(cell / vec2f(f32(NX), f32(NZ))) * vec2f(f32(NX), f32(NZ)); let slot = i32(at.x + at.y * f32(NX) + .5); let k = slot - i32(u.fwd.w) * NX * NZ; let c = u.lamps[k].c;   // not slotOf(): whole-number remainders are slow
  if (c.w < .5) { return H3(0.); } let e = u.lamps[k].p.xyz - q; if (q.y < 0. || e.y < .3) { return H3(0.); }
  let s = vec2f(-e.x, e.z) / (e.y * WIDE); let m = q.xz - cell * RS; let open = fract((c.w - 1.) * vec4f(.5, .25, .125, .0625) + .001) >= vec4f(.5);   // sides without a wall
  let far = select(vec4f(9.), vec4f(m.x, RS - m.x, m.y, RS - m.y), open); let fade = smoothstep(1., .85, max(abs(s.x), abs(s.y))) * smoothstep(.05, .7, min(min(far.x, far.y), min(far.z, far.w)));
  let uv = vec2f(s.x, -s.y) * .5 + .5; let r2 = dot(e, e); let l = e / sqrt(r2); let lean = dot(n0, l); var v = 0.;
  let z = (LNEAR - 1. / (e.y - .025 - .014 * e.y / max(lean, .2))) * LDEEP;      // a shadow thinner than a pixel of the picture would show as teeth: leave it out
  let skim = smoothstep(.12, .4, lean);              // along a wall one pixel of the picture is stretched over many here: leave it to the probes
  if (SHADE > 1) { let r = 1.4 / f32(textureDimensions(tLampS).x); for (var j = 0; j < 4; j++) { v += .25 * textureSampleCompareLevel(tLampS, sCmp, uv + (vec2f(f32(j & 1), f32(j >> 1)) * 2. - 1.) * r, slot, z); } }
  else { v = textureSampleCompareLevel(tLampS, sCmp, uv, slot, z); }
  return H3(c.rgb * u.res.w * (l.y * max(dot(vec3f(n), l), 0.) / (PI * (r2 + .15)) * fade * skim * (v - f32(seen))));
}
fn decodeH(c: H3) -> H3 { let q = c * c; return q / max(1. - max(q.r, max(q.g, q.b)), .004); }
fn encodeH(c: H3) -> H3 { return sqrt(c / (1. + max(c.r, max(c.g, c.b)))); }
fn p5H(x: H) -> H { let y = x * x; return y * y * x; }
fn ggxH(n: L3, v: L3, l: L3, rough: H, f0: H) -> H {
  if (!LEAN) { return H(min(ggx(vec3f(n), vec3f(v), vec3f(l), f32(rough), f32(f0)), 2000.)); }   // the peak would overflow
  // 1 - dot(n, h)^2 loses everything in 16 bits near a highlight; the cross product keeps it. Roughness has a floor for the same reason.
  // Nothing here may divide by a length that rounds to zero: light from right behind what you look at has no half-way vector.
  let s = v + l; let h = s / max(length(s), .01); let a = H(max(rough * rough, .01)); let nh = H(max(dot(n, h), 0.)); let lh = H(max(dot(l, h), .1)); let x = H3(cross(n, h));
  let k = a / max(nh * nh * a * a + dot(x, x), a * a); return min(k * k / (4. * max(lh * lh, .1) * (rough + .5)) * (f0 + (1. - f0) * p5H(1. - lh)), 2000.);
}
fn fogH(c: H3, w: vec3f, px: vec2f) -> H3 {
  let k = sqrt(min(distance(w, u.cam.xyz) / FOGR, 1.)); let n = f32(textureDimensions(tFog).z);
  let f = H4(textureSampleLevel(tFog, sLin, vec3f(px / u.res.xy, k - .5 / n), 0.)); return c * f.a + f.rgb * f.rgb * 4.;
}
fn fog(c: vec3f, w: vec3f, px: vec2f) -> vec3f {
  let k = sqrt(min(distance(w, u.cam.xyz) / FOGR, 1.)); let n = f32(textureDimensions(tFog).z);
  let f = textureSampleLevel(tFog, sLin, vec3f(px / u.res.xy, k - .5 / n), 0.); return c * f.a + f.rgb * f.rgb * 4.;
}
fn matUv(m: u32, uv: vec2f) -> vec2f { return select(uv, vec2f(.0625), m == 8u); }   // china is the glaze from the middle of one tile, without a joint
fn matLayer(m: u32) -> u32 { return array<u32, 16>(0, 1, 2, 3, 4, 5, 5, 7, 3, 8, 5, 5, 5, 5, 5, 5)[m & 15u]; }   // layer 6 is the packed rust and moss, leaves and lights have none
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let m = i.mg & 0xffffu; if (!on(64)) { return vec4f(vec3f(i.c.rgb) * abs(f32(i.n.y) * .5 + .5), 1.); }
  let ray = i.w - u.cam.xyz; let dist = length(ray); let V = L3(-ray / dist); let N0 = L3(normalize(i.n)); let px = i.pos.xy;
  let dith = fract(52.9829189 * fract(dot(px, vec2f(.06711056, .00583715)))) - .5;
  let leaf = m == 6u; let glow = m == 15u; let layer = matLayer(m);
  let T = select(normalize(cross(L3(0., 1., 0.), N0) + L3(1e-5, 0., 0.)), L3(1., 0., 0.), abs(N0.y) > .9); let B = cross(N0, T);
  let uv0 = matUv(m, i.uv); var uv = uv0; let near = clamp(1.6 - dist * .3, 0., 1.);

  let gx = dpdx(i.uv); let gy = dpdy(i.uv); let F = H4(textureSample(tField, sLinW, (i.w.xz + i.home) / GRID.xz, deckLayer(i.w.y))); let vc = H4(i.c);
  let span = .5 * log2(max(dot(gx, gx), dot(gy, gy))); let lod = max(span + f32(textureNumLevels(tMA) - 1u), 0.);
  // Parallax: slide the texture along the view by its own height. Off on low.
  if (RELIEF > 0 && on(2) && near > 0. && !leaf) {
    let vt = vec2f(f32(dot(V, T)), f32(dot(V, B))) / max(f32(dot(V, N0)), .25) * .011 * near;
    // Read the height as blurred as the shift is long. Otherwise neighbouring pixels land in or jump over a groove, which draws dashes.
    let hl = max(lod, log2(length(vt) * f32(textureDimensions(tMN).x) + 1.) + .5);
    for (var k = 0; k < RELIEF; k++) { let h = textureSampleLevel(tMN, sLinW, uv, layer, hl).b; uv = mix(uv, uv0 + vt * (h - 1.), .75); }
  }
  let maF = textureSample(tMA, sMat, uv, layer); var ma = H4(maF); let mn = H4(textureSample(tMN, sLinW, uv, layer)); let top = H(N0.y); let h = mn.b;
  // Rust and moss share one packed layer: colour ramp, normal, height. Skip it where decay and height rule both out.
  let wy = up(i.w.y); let edge = H(max(0., .25 - abs(wy - .5) * .2)); let low = select(H(smoothstep(1.7, .2, wy) * .8), 1., top > .6);
  let rs = F.b * 1.05 - .42 - h * .5 + edge; let ms = F.g * low * 1.25 - .32 - h * .42; var rn = H4(.5); var mo = H4(.5);
  // Where things are worn. The pictures repeat every 2 m, so what catches the eye is not in them: it comes from slow noise laid across the ship at
  // an angle, over 5 m, and shares its edges with the height of the surface. One read for all materials.
  let at = i.w + vec3f(i.home.x, 0., i.home.y); let pw = vec2f(dot(at, vec3f(T)), dot(at, vec3f(B))) * .5; let slowF = textureSampleLevel(tMA, sLinW, vec2f(pw.x * .31 + pw.y * .2, pw.y * .31 - pw.x * .2) + f32(layer) * .37, 0, max(span - 1.44 + f32(textureNumLevels(tMA) - 1u), 0.)).gb * .5 - .25; let slow = H2(slowF);
  let worn2 = smoothstep(-.02, .14, slow.y + (h - .55) * .22 + F.a * .08 - .02); var chip = H(0.); var lift = H2(0.);
  // In 32 bits: with 16 the steps between neighbouring pixels are too coarse, and the edges turn to fur.
  let v = maF.g * .5 - .25 + slowF.x * 1.1 + f32(F.a * .12 + F.r * .05) - .225; let dx = dpdx(v); let dy = dpdy(v);
  if (m == 0u) { // paint comes off in flakes: a patch belongs to this panel, but how large it is, and if there is one, to the place
    let w = max(abs(dx) + abs(dy), .012); chip = H(smoothstep(-w, w, v)); let rim = 4. * chip * (1. - chip) * H(clamp(.04 / w, 0., 1.));
    let det = gx.x * gy.y - gx.y * gy.x; let g = vec2f(dx * gy.y - dy * gx.y, dy * gx.x - dx * gy.x) * sign(det); lift = H2(g / (length(g) + abs(det) * .8 + 1e-12)) * rim * .5; ma = H4(ma.rrr, ma.a);
  }
  // Each has a second, finer look at the same picture that fades in where you stand close.
  let worn = on(1) && !leaf && !glow; let fine = near > 0. && on(2); let cl = max(lod - .45, 0.); let ruv = uv * .73 + .31;
  let wood = m == 4u || m == 9u; let bad = select(6u, 9u, wood);   // what the map calls rust is rot in wood
  if (worn && rs > -.36 && (m < 3u || wood)) { rn = H4(textureSampleLevel(tMA, sLinW, ruv, bad, cl)); if (fine) { rn += (H4(textureSampleLevel(tMA, sLinW, ruv * 3.7, bad, cl + 1.9)) - .5) * H4(.8, .8, .4, .7) * H(near); } }
  if (worn && ms > -.45) { mo = H4(textureSampleLevel(tMN, sLinW, ruv, 6, cl)); if (fine) { mo += (H4(textureSampleLevel(tMN, sLinW, ruv * 3.1, 6, cl + 1.6)) - .5) * H4(.8, .8, .4, .2) * H(near); } }
  // Decay, blended along the height map so it settles into gaps and creeps over edges.
  var alb = ma.rgb * ma.rgb * vc.rgb * vc.rgb * 1.7; var rough = ma.a; var nt = mn.xy * 2. - 1. + lift; var cav = mn.a;
  if (!leaf && !glow) { // paint fades and chalks, steel is walked bright, tiles and concrete get grimy, wood loses its varnish
    let c = array<vec4f, 9>(vec4f(1.16, 1.15, 1.12, .14), vec4f(1.), vec4f(1.3, 1.28, 1.24, -.12), vec4f(.74, .68, .54, .3), vec4f(1.22, 1.24, 1.26, .22), vec4f(.72, .7, .66, -.12), vec4f(1.), vec4f(.8, .76, .7, 0.), vec4f(1.16, 1.18, 1.2, .2))[layer];
    alb *= mix(H3(1.), H3(c.rgb), worn2) * (1. + .5 * slow.x); rough = clamp(rough + H(c.a) * worn2, .08, 1.);
    if (m == 0u) { let bare = mix(H3(.1, .042, .018), mix(H3(.075, .062, .052), H3(.17, .165, .155), smoothstep(-.1, .12, slow.y)), H(clamp(v * 13., 0., 1.))); alb = mix(alb, bare * (.45 + .9 * ma.r), chip); rough = mix(rough, .62, chip); } }   // rusty where the paint ends, primer and dull steel further in
  let stain = F.a * 1.1; alb *= 1. - .45 * stain * (1. - .5 * h);
  if (top > .9 && wy < .27 && !leaf) { let k = smoothstep(.0, .26, F.a - .5 + H(slowF.x + slowF.y) * 1.3 - (h - .5) * .35) * .85; alb = mix(alb, H3(.07, .057, .042) * (.7 + .6 * ma.g), k); rough = mix(rough, .95, k); }   // dust and dirt on the floor: in the gaps first
  let metal = m < 3u;
  let rk = select(0., smoothstep(.0, .1, rs + (rn.a - .5) * .55), metal);
  // Rust: near black where it is deep, brown, then orange and pale dust. Its rim is where paint lifts: darker, with an edge.
  let rc = mix(mix(H3(.03, .018, .013), H3(.17, .062, .026), smoothstep(.1, .5, rn.a)), H3(.36, .17, .07), smoothstep(.5, .95, rn.a)) * (.55 + .8 * clamp(rn.b, 0., 1.));
  alb = mix(alb, rc, rk); alb *= 1. - 1.2 * rk * (1. - rk); rough = mix(rough, .88, rk); nt = mix(nt, rn.xy * 2. - 1., rk); cav = mix(cav, .45 + .55 * clamp(rn.b, 0., 1.), rk);
  // Rot: starts in the seams and splits, then goes soft and dark brown, grey where it dried. The planks still show through.
  let ok = select(0., smoothstep(.0, .22, rs + (.5 - rn.b) * .45), wood && worn); if (ok > 0.) { let b = clamp(rn.b, 0., 1.); let sick = mix(mix(H3(.012, .008, .005), H3(.07, .037, .02), smoothstep(.08, .4, b)), mix(H3(.12, .068, .038), H3(.2, .165, .125), smoothstep(.3, .8, rn.a)), smoothstep(.35, .8, b)) * (.35 + .65 * smoothstep(.15, .6, h));
    alb = mix(alb * (1. - .5 * ok), sick, ok * .85); rough = mix(rough, .93, ok); nt = mix(nt, nt * .7 + (rn.xy * 2. - 1.), ok); cav = mix(cav, cav * (.45 + .55 * smoothstep(.05, .45, b)), ok); }
  // Moss: dark between the tufts, light at the tips. Tall tufts reach furthest, so its edge is ragged.
  let mk = select(smoothstep(.0, .16, ms + (mo.b - .5) * .75), 0., leaf || glow || top < -.5); let tip = clamp(mo.b, 0., 1.);
  let mg = mix(mix(H3(.018, .03, .007), H3(.075, .115, .018), smoothstep(.1, .55, tip)), mix(H3(.12, .17, .025), H3(.2, .2, .05), mo.a), smoothstep(.5, .95, tip)); alb = mix(alb, mg, mk); rough = mix(rough, .95, mk); nt = mix(nt, (mo.xy * 2. - 1.) * 1.25, mk); cav = mix(cav, .3 + .7 * tip, mk);
  // Close up: scratches, brush strokes, fibres, threads, grains. A picture of its own per material, 38 cm wide, that fades in within a few metres.
  var micro = H2(0.); if (FINE > 0 && on(2) && near > 0. && !leaf && !glow) { let l = select(select(select(layer, 4u, layer == 8u), 1u, max(rk, ok) > .5), 6u, mk > .5); let k = H(near); let d = H4(textureSampleLevel(tMF, sLinW, uv * 5.3, l, max(span + 1.95 + f32(textureNumLevels(tMF) - 1u), 0.))) - .5;
    micro = d.xy * 2. * k; alb *= 1. + 1.5 * d.z * k; rough = clamp(rough + d.a * .8 * k, .05, 1.); }
  var wet = H(0.); if (top > .9 && wy < .27) { wet = smoothstep(.0, .2, F.r * 1.25 - .34 - h * .22) * (1. - mk * .7); }
  let damp = clamp(F.r * 1.6, 0., 1.) * H(select(.25, 1., top > .6)); alb *= 1. - .45 * max(damp * .7, wet); rough = mix(rough, rough * .55, damp * (1. - mk));
  rough = mix(rough, .03, wet); nt += micro; nt *= 1. - smoothstep(.0, .55, wet); cav = mix(cav, 1., wet);
  if (wet > .01) { let q = i.w.xz; let t = u.cam.w; nt += wet * .012 * H2(vec2f(sin(q.x * 9. + t * 1.3 + sin(q.y * 5. + t)), sin(q.y * 11. - t * 1.1 + sin(q.x * 6. - t * .7))) * clamp(3. / dist, 0., 1.)); }
  if (leaf) { alb = vc.rgb * vc.rgb * 1.6; rough = .5; nt = H2(0.); cav = 1.; }
  let N = normalize(T * L(nt.x) + B * L(nt.y) + N0 * L(sqrt(max(1. - dot(nt, nt), .08)))); let Nh = H3(N); let ao = vc.a * mix(.45, 1., cav);

  // Indirect + lamps + orbs: one probe lookup.
  var P = Ph(H3(.4), N0 * .3, 1., 0.); let n0 = vec3f(N0); if (on(8)) { P = probeH(i.w + n0 * select(.135, .03, leaf));
    // In gaps narrower than a voxel every probe nearby is inside something solid, and the surface would turn black.
    // Towards the eye there is always open space, so borrow the light from there, dimmed as a gap would be.
    // Colour only, no direction: a second full probe lookup would cost every pixel registers.
    if (P.v < .2) { let g = H4(textureSampleLevel(tPA, sGrid, wrapY(i.w + n0 * .1 + vec3f(V) * .4), 0.)); let k = smoothstep(.02, .2, P.v); P.c = mix(g.rgb * (.5 / max(g.a, .1)), P.c, k); P.d *= L(k); } } var E = irrH(P, Nh); if (leaf) { E = max(E, irrH(P, -Nh) * .7); }
  let nv = H(max(dot(N, V), 0.)); let R = H3(reflect(-V, N)); let f0 = mix(.05, H(select(.05, .3, m == 2u)) * (1. - rk), step(wet, .2)); let fr = f0 + (1. - f0) * p5H(1. - nv) * (1. - rough * .75);
  // In 16 bits the squares of anything below .008 are zero, so a faint direction has no length. Dividing by less than that made it 70 long, and the highlight not a number: white dots in gaps.
  let dl = length(P.d); let Ld = P.d / max(dl, .01);
  var lit = H(1.); if (SHADE > 0 && on(8) && !leaf && !glow) { let was = E; E = max(E + lampLight(i.w, n0, N, P.s), E * .22); lit = min(E.g / max(was.g, .0001), 1.); }
  var dif = E * ao; var spec = lit * P.c * H(clamp(dl, 0., 1.) * 4.) * ggxH(N, V, Ld, max(rough, .16), f0) * H(max(dot(N, Ld), 0.));
  // Every floor is the same plane, so one small mirrored picture serves every puddle and glossy tile.
  let rl = H(select(.33, .5, SHINE > 1)); let shine = select(0., smoothstep(rl, rl * .6, rough), SHINE > 0);
  if (top > .9 && wy < .27) {
    let k = max(shine, smoothstep(.25, .75, wet)); var m = irrH(P, R) * ao;
    if (k > 0. && SHINE >= 0 && on(4) && i.w.y > 0. && i.w.y < 4.) { m = mix(m, decodeH(H3(textureSampleLevel(tMirror, sLin, px / u.res.xy + vec2f(nt) * vec2f(1., -1.) * .09 * clamp(4. / dist, .2, 1.), 0.).rgb)), k); }
    spec = mix(spec, H3(0.), wet) + m * fr;
  }
  else { spec += irrH(P, R) * fr * ao; }

  // Direct lights with their own shadow maps.
  let S = L3(u.sunD.xyz); let nsun = f32(dot(N, S)); if (on(256) && i.w.z > u.hull.y - SUNR && nsun > 0.) { let s = H3(sunVis(i.w + n0 * .02) * nsun * u.sunC.rgb); dif += s; spec += s * ggxH(N, V, S, max(rough, .08), f0); }
  if (on(16) && u.flashP.w > .5) {
    let fl = flash(i.w + n0 * .012, SOFT > 0); let D = L3(normalize(u.flashP.xyz - i.w)); let nl = select(max(dot(N, D), 0.), abs(dot(N, D)), leaf); let fc = H3(fl.rgb) * H(nl); dif += fc; spec += fc * ggxH(N, V, D, max(rough, .08), f0);
    let b = u.bounceP.xyz - i.w; let r2 = dot(b, b); dif += H3(u.bounceC.rgb * max(dot(vec3f(N), b) / sqrt(r2) * .8 + .2, 0.) / (r2 + 1.)); }

  spec = min(spec, H3(5.)); var c = alb * dif + spec; if (glow) { c = vc.rgb * H(select(5. * u.res.w * glowOf(i.mg), 1.6, up(i.w.y) < 3.)); }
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
  var q = u.vp * vec4f(w, 1.); q.z *= .1; return VO(q, w, H3(wn), H4(v.c), v.uv * 8., mg(v.n.w, 1.), v.turn.zw - w.xz);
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

// Letters on signs, see letters.js. Every one is a rectangle cut out by its distance to the strokes.
@group(1) @binding(0) var tFont: texture_2d<f32>;
@group(1) @binding(1) var sFont: sampler;
struct TextOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) w: vec3f, @location(2) @interpolate(flat, either) n: vec3f, @location(3) @interpolate(flat, either) ink: u32 };
@vertex fn vsText(@builtin(vertex_index) k: u32, @location(0) at: vec4f, @location(1) m: u32) -> TextOut {
  let q = vec2f(f32(k & 1u), f32(k >> 1u)); let g = m & 255u; let f = (m >> 8u) & 3u; let s = select(-1., 1., (f & 1u) == 1u); let n = select(vec3f(0., 0., s), vec3f(s, 0., 0.), f < 2u);
  let w = at.xyz + (vec3f(n.z, 0., -n.x) * (q.x * ${CW}. - 1.) + vec3f(0., q.y * ${CH}. - 1., 0.)) * at.w; return TextOut(u.vp * vec4f(w, 1.), (vec2f(f32(g % ${COLS}u), f32(g / ${COLS}u)) + vec2f(q.x, 1. - q.y)) * vec2f(${CW * PX}., ${CH * PX}.) / vec2f(textureDimensions(tFont)), w, n, m >> 16u);
}
@fragment fn fsText(i: TextOut) -> @location(0) vec4f {
  var inks = array<vec3f, 6>(vec3f(.018), vec3f(.75, .73, .66), vec3f(.8, .5, .06), vec3f(.14, .6, .22), vec3f(.1, .4, .7), vec3f(.7, .08, .04));
  let d = textureSample(tFont, sFont, i.uv).r; let e = max(fwidth(i.uv.x) * f32(textureDimensions(tFont).x) * ${(.5 / PX).toFixed(4)}, .02); let a = smoothstep(.5 - e, .5 + e, d); if (a < .01) { discard; }
  return vec4f(encode(fog(inks[i.ink] * small(i.w, i.n, 0.), i.w, i.pos.xy)).rgb * a, a);
}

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

// Animals and climbing robots: simple shapes at any angle, see bodies.js.
struct CI { @location(0) p: vec3f, @location(1) n: vec3f, @location(2) a: vec4f, @location(3) q: vec4f, @location(4) s: vec3f, @location(5) c: vec4f };   // shape; place + taper, turn, half size, colour + glow
struct CO { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f, @location(2) c: vec4f, @location(3) l: vec3f };
fn rotate(v: vec3f, q: vec4f) -> vec3f { let t = 2. * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
@vertex fn vsBody(i: CI) -> CO { let k = mix(1., i.a.w, i.p.y * .5 + .5); let l = i.p * i.s * vec3f(k, 1., k); let w = i.a.xyz + rotate(l, i.q); return CO(u.vp * vec4f(w, 1.), w, rotate(normalize(i.n / i.s), i.q), i.c, i.p); }
@fragment fn fsBody(i: CO) -> @location(0) vec4f {
  let n = normalize(i.n); let v = normalize(u.cam.xyz - i.w); let e = small(i.w, n, .12); let rim = 1. - max(dot(n, v), 0.); let c = i.c.rgb * (e * (.82 + .18 * n.y) + e * rim * rim * .5) + i.c.rgb * i.c.a * i.c.a * 14.;
  return vec4f(encode(fog(c, i.w, i.pos.xy)).rgb, 1.);
}
@fragment fn fsShade(i: CO) -> @location(0) vec4f { let r = max(1. - dot(i.l.xz, i.l.xz), 0.); return vec4f(0., 0., 0., i.c.a * r * r); }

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
  let mat = i.mg & 0xffffu;
  var m = H3(textureSample(tMA, sLinW, matUv(mat, i.uv), matLayer(mat)).rgb); if (mat == 0u) { m = m.rrr; } let vc = H4(i.c); let N = normalize(vec3f(i.n)); if (mat == 15u) { return encode(vec3f(i.c.rgb) * select(5. * u.res.w * glowOf(i.mg), 1.6, up(i.w.y) < 3.)); }
  var alb = vc.rgb * vc.rgb * 1.6; if (mat != 6u) { alb *= m * m; }
  let F = textureSampleLevel(tField, sLinW, (i.w.xz + i.home) / GRID.xz, deckLayer(i.w.y), 0.); if (mat < 3u) { alb = mix(alb, H3(.13, .07, .04), H(smoothstep(.25, .75, F.b))); } if (mat == 4u || mat == 9u) { alb = mix(alb, H3(.075, .045, .028), H(smoothstep(.35, .75, F.b))); }
  var E = irrH(probeH(i.w + N * .135), H3(N)) * vc.a; let ns = dot(N, u.sunD.xyz); if (i.w.z > u.hull.y - SUNR && ns > 0.) { E += H3(u.sunC.rgb * sunVis(i.w + N * .02) * ns); }
  let l = u.flashP.xyz - i.w; E += H3(flash(i.w + N * .02, false).rgb * max(dot(N, normalize(l)), 0.)); return vec4f(vec3f(encodeH(alb * E)), 1.);
}

// Rooms past the loaded ones. No geometry: the ray walks from room to room through a small table,
// asking only "wall, floor or open doorway?" at each one. Cost depends on how many pixels see that far.
fn room(i: i32, j: i32, k: i32) -> vec4f { return textureLoad(tRooms, vec2i(i, j * 5 + k), 0); }
fn hole(ty: i32, q: vec2f) -> f32 {                     // signed distance to the opening's edge, > 0 inside
  if (ty == 0) { return -9.; } var a = ${shape(DOOR)}; if (ty == ${ARCH}) { a = ${shape(ARCH)}; } if (ty == ${WIN}) { a = ${shape(WIN)}; } if (ty == ${GAP}) { return 9.; }
  return min(min(q.x - a.x, a.y - q.x), min(q.y - a.z, a.w - q.y));
}
// How many decks a tall room goes on above and below this one: heights from x to y belong to it.
fn span(i: i32, j: i32) -> vec2f { let a = i32(room(i, j, 1).a * 255. + .5); return vec2f(f32(a >> 2u) * -4., f32(a & 3) * 4. + 4.); }
fn mullion(x: f32) -> bool { return min(abs(x - 2.25), abs(x - 3.75)) < .05; }
fn corridor(o: vec3f, d: vec3f, t0: f32, cell: vec2i) -> vec3f {
  let s = vec2i(select(-1, 1, d.x > 0.), select(-1, 1, d.z > 0.)); var i = cell.x; var j = cell.y;
  let inv = 1. / select(min(d, vec3f(-1e-5)), max(d, vec3f(1e-5)), d >= vec3f(0.)); var last = max(t0, FOGR); var acc = vec3f(0.); var tr = 1.; var tin = t0;
  for (var k = 0; k < 20; k++) {
    if (i < 0 || j < 0) { return acc; } let b = vec2f(f32(i), f32(j)) * RS; let hx = room(i + 1, j, 0).a > 0.; let hz = room(i, j + 1, 0).a > 0.; let info = vec4i(room(i, j, 0) * 255. + .5);
    let ix = (info.z & select(2, 4, d.x > 0.)) != 0; let iz = (info.z & select(8, 16, d.z > 0.)) != 0;   // a corridor's thick walls
    let H = span(i, j); let tall = H.y - H.x > 5.;
    let e = vec3f(b.x + select(select(.12, INSET, ix), RS - select(select(.12, -.12, hx), INSET, ix), d.x > 0.), select(H.x + .25, H.y - .25, d.y > 0.), b.y + select(select(.12, INSET, iz), RS - select(select(.12, -.12, hz), INSET, iz), d.z > 0.)); let tm = (e - o) * inv; var t = min(tm.x, min(tm.y, tm.z)); var deckN = vec3f(0.);
    if (tall) { // its walkways: a ledge along every wall, on every deck above the lowest
      let on = vec4<bool>(info.x != ${GAP}, i32(room(i + 1, j, 0).x * 255. + .5) != ${GAP}, info.y != ${GAP}, i32(room(i, j + 1, 0).y * 255. + .5) != ${GAP});
      let lo = b + select(vec2f(-1.), vec2f(WALK), on.xz); let hi = b + select(vec2f(RS + 1.), vec2f(RS - WALK), on.yw); let ts = (select(lo, hi, d.xz > vec2f(0.)) - o.xz) * inv.xz;
      for (var y = H.x + 4.; y < H.y - 1.; y += 4.) {
        let ty = (y - sign(d.y) * .25 - o.y) * inv.y; if (ty > tin && ty < t) { let q = o.xz + d.xz * ty; if (any(q < lo) || any(q > hi)) { t = ty; deckN = vec3f(0., -sign(d.y), 0.); } }
        for (var a = 0; a < 2; a++) { if (ts[a] > tin && ts[a] < t && abs(o.y + d.y * ts[a] - y) < .25) { t = ts[a]; deckN = select(vec3f(0., 0., -f32(s.y)), vec3f(-f32(s.x), 0., 0.), a == 0); } }
      }
    }
    let ledge = any(deckN != vec3f(0.)); let p = o + d * t;
    let I = room(i, j, 1).rgb * 31.875 * u.res.w; let amb = I * .011 + .004;
    if (t > last) { let a = exp(-(t - last) * .028); acc += amb * 1.3 * tr * (1. - a); tr *= a; last = t; if (tr < .03) { break; } }
    let l2 = p.xz - b; var n = vec3f(0.); var alb = vec3f(0.); var open = -9.;
    if (ledge) { n = deckN; alb = select(room(i, j, 4).rgb * .5, vec3f(.36), n.y != 0.); alb *= alb;
    } else if (tm.y <= t) {
      n.y = -sign(d.y); alb = select(vec3f(.15), room(i, j, 3).rgb, d.y < 0.); alb = select(alb, alb * alb, d.y < 0.);
      let h = select(vec2f(.16, 1.1), vec2f(1.1, .16), (info.z & 1) == 1); if (d.y > 0. && all(abs(l2 - 3.1) < h) && I.r > 0.) { return acc + tr * I / max(I.r, max(I.g, I.b)) * 5. * u.res.w; }
    } else {
      let ax = tm.x <= t; var ty = 0; var q = vec2f(l2.x, p.y);
      if (ax) { q.x = l2.y; ty = select(info.x, i32(room(i + 1, j, 0).x * 255. + .5), d.x > 0.); n.x = -f32(s.x); }
      else { n.z = -f32(s.y); ty = select(info.y, i32(room(i, j + 1, 0).y * 255. + .5), d.z > 0.); }
      let shut = ty == ${SHUT}; if (shut) { ty = ${DOOR}; } if (ty != ${GAP} && (p.y < 0. || p.y > 4.)) { ty = 0; } open = hole(ty, q);
      if (open > 0. && !shut && !(ty == 3 && mullion(q.x))) { if (ty == 3) { return acc + tr * sky(d); } if (ax) { i += s.x; } else { j += s.y; } tin = t; continue; }
      let nb = select(vec2i(i, j + s.y), vec2i(i + s.x, j), ax); let fr = open > -.16; let wc = select(vec2i(i, j), nb, fr && room(nb.x, nb.y, 0).a > 0.); let w = room(wc.x, wc.y, select(2, 4, fr)).rgb; alb = w * w * select(1., .3, shut && open > 0.) * select(1., .4, up(p.y) < 1.4 && open < -.16) * select(1., .25, abs(up(p.y) - 1.4) < .03 && open < -.16);
    }
    let v = vec3f(b.x + 3.1, 3.5 + 4. * floor(p.y * .25), b.y + 3.1) - p; let r2 = dot(v, v); let l = v / sqrt(r2);
    var E = amb + I * (max(l.y, 0.) + .06) * max(dot(n, l), 0.) * .318 / (r2 + .4);
    let ns = dot(n, u.sunD.xyz); if ((f32(j) + 1.) * RS > u.hull.y - .1 && ns > 0.) { let g = p.xy + u.sunD.xy * (u.hull.y - p.z) / u.sunD.z; let x = g.x - b.x; if (hole(3, vec2f(x, g.y)) > 0. && !mullion(x)) { E += u.sunC.rgb * ns; } }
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
  let o = u.cam.xyz; let d = normalize(i.d); let inv = 1. / select(min(d.xz, vec2f(-1e-5)), max(d.xz, vec2f(1e-5)), d.xz >= vec2f(0.)); let sg = select(vec2i(-1), vec2i(1), d.xz >= vec2f(0.));
  let lo = vec2i(round(u.grid.xy / RS)); var c2 = vec2i(floor(o.xz / RS)); var w = o + d * FOGR; var c = vec3f(0.); var H = vec2f(0., 4.);
  for (var k = 0; k < NX + NZ; k++) {                   // from cell to cell: does the view leave the ship, or only the loaded cells?
    let tm = (vec2f(c2 + max(sg, vec2i(0))) * RS - o.xz) * inv; let ax = tm.x < tm.y; let t = min(tm.x, tm.y); H = span(c2.x, c2.y); if (ax) { c2.x += sg.x; } else { c2.y += sg.y; }
    if (any(c2 < vec2i(0)) || room(c2.x, c2.y, 0).a == 0.) {
      w = o + d * t; if (w.y > H.x + .3 && w.y < H.y - .3 && on(128)) { c = sky(d); } break;
    }
    if (any(c2 < lo) || any(c2 >= lo + vec2i(NX, NZ)) || u.lamps[-i32(u.fwd.w) * NX * NZ + slotOf(c2)].p.w == 0.) { // not loaded, or not yet
      let y = o.y + d.y * t; if (y > H.x && y < H.y) { c = corridor(o, d, t, c2); } break; }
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
override RAYS: i32 = 4; override CORNER: f32 = 1.;
override BOTS: i32 = 0;                                 // 1: also a robot's headlamp. A variant of its own, so views without one pay nothing
@group(1) @binding(0) var oA: texture_storage_3d<rgba16float, write>;
@group(1) @binding(1) var oB: texture_storage_3d<rgba16float, write>;
@group(1) @binding(2) var<uniform> units: array<vec4f, 64>;   // voxel origin of each 24x4x24 block, its turn + blend weight
var<private> c0: vec3f; var<private> d1: vec3f;
fn add(e: vec3f, l: vec3f) { c0 += e; d1 += l * lum(e); }
fn light(p: vec3f, q: vec3f, col: vec3f, face: f32, near: f32) -> bool {
  let v = q - p; let r2 = dot(v, v); let l = v / sqrt(r2); let e = col * mix(1., max(l.y, 0.), face) / (12.566 * (r2 + near));                                     // face 1: a flat lamp, which shines down only
  if (max(e.r, max(e.g, e.b)) < .0008 || blocked(p, q)) { return false; } add(e, l); return true;
}
// Random numbers in turn: every place has its own start, and each update takes the next step of a sequence that fills the range evenly.
// Pure chance would leave lumps that the average over the last updates cannot remove: light would drift over still walls.
var<private> s0: vec3u; var<private> turn: f32;
fn pick(salt: u32) -> vec3f { return fract(hash3(s0 + salt) + turn * vec3f(.8191725, .6710436, .5497005)); }
// How open a place is. A block of light is 25 cm wide and its rays start in its middle, so what touches a wall there gets more light than it should.
// Count the solid blocks around it: 9 of 26 beside a flat wall, 15 along an edge, 18 between two walls, 19 in a corner.
// The light is stored that much weaker, so corners, gaps and what stands against a wall get soft shadows, and no pixel pays for it.
fn open(c: vec3i) -> f32 {
  var n = 0.; for (var k = 0; k < 27; k++) { if (k != 13) { n += step(.1, vox(c + vec3i(k % 3, (k / 3) % 3, k / 9) - 1).a); } }
  return max(1. - max(n - 9., 0.) * .095 * CORNER, .12);
}
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let un = units[id.y / 4u]; turn = floor(un.w); let blend = select(fract(un.w), 1., fract(un.w) > .998); let c = vec3i(un.xyz) + vec3i(id * vec3u(1u, 0u, 1u)) + vec3i(0, i32(id.y % 4u), 0);
  if (vox(c).a > .1) { textureStore(oA, id, vec4f(0.)); textureStore(oB, id, vec4f(0.)); return; }
  s0 = vec3u(c + vec3i(100000));
  let p = (vec3f(c) + .5 + (pick(0u) - .5) * .8) * .25; let room = vec2i(floor(p.xz / RS)); let deck = (i32(floor(p.y * .25)) - i32(u.fwd.w)) * NX * NZ;

  var seen = 0.;                                        // of this cell's own lamp, for lampLight()
  // Lamps in this room and through the doors: one shadow ray each to a random point on the lamp.
  for (var k = 0; k < 7; k++) {                         // 5, 6: the same cell on the deck above and below, where there is a hole
    var o = deck; if (k > 4) { let own = u.lamps[deck + slotOf(room)].h; if (select(own.w, own.z, k == 5) == 0.) { continue; } o += select(-1, 1, k == 5) * NX * NZ; if (o < 0 || o > 2 * NX * NZ) { continue; } }
    let r = room + vec2i(select(0, 3 - 2 * k, k == 1 || k == 2), select(0, 7 - 2 * k, k == 3 || k == 4)); if (any(r < vec2i(round(u.grid.xy / RS))) || any(r >= vec2i(round(u.grid.xy / RS)) + vec2i(NX, NZ))) { continue; }
    let L = u.lamps[o + slotOf(r)]; let j = pick(u32(k + 1) * 7919u) * 2. - 1.;
    if (light(p, L.p.xyz + vec3f(j.x * L.h.x, -.02, j.y * L.h.y), L.c.rgb * u.res.w, 1., .15) && k == 0) { seen = 1.; }
  }
  // Orbs, then a robot's headlamp. They share a loop because every call to light() is another copy of the ray march, and a phone GPU's instruction cache is small.
  for (var k = 0; k < 4 + BOTS; k++) {
    var q = u.orbP[min(k, 3)]; var col = u.orbC[min(k, 3)].rgb; if (BOTS > 0 && k == 4) { q = u.botP; col = u.botC.rgb; } if (q.w <= 0.) { continue; }
    if (BOTS > 0 && k == 4) { // no ray unless the headlamp points this way, or is close enough for its glow to show
      let e = p - q.xyz; let l2 = dot(e, e); let c = smoothstep(.55, .95, dot(e, u.botD.xyz) / sqrt(l2)) + select(0., .03, l2 < 5.); if (c <= 0. || l2 > 100.) { continue; } col *= c;
    }
    _ = light(p, q.xyz + (pick(u32(k + 20) * 7919u) * 2. - 1.) * .07, col, 0., .06);
  }

  // Bounce: rays that read the grid's own light where they land. That feeds back, giving endless bounces.
  let j = pick(31337u); let w = 1. / f32(RAYS);
  for (var k = 0; k < RAYS; k++) {
    let y = 1. - 2. * (f32(k) + j.x) * w; let a = 6.2831853 * (f32(k) * .618034 + j.y); let r = sqrt(max(1. - y * y, 0.)); let d = vec3f(r * cos(a), y, r * sin(a));
    let h = trace(p, d, 22., 64);
    if (h.a > .9) { add(h.alb * w, d); }
    else if (h.a > .1) { let q = p + d * h.t + h.n * .126; add(h.alb * h.alb * 1.3 * w * (irr(probe(q), h.n) + u.sunC.rgb * sunVis(q) * max(dot(h.n, u.sunD.xyz), 0.)), d); }
    else if (h.z != 0.) { add(min(sky(d), vec3f(3.)) * w, d); }
  }
  let m = ring(c); var na = c0 * open(c); var nb = d1 / max(lum(c0), 1e-5);
  let oa = textureLoad(tPA, m, 0); let old = textureLoad(tPB, m, 0); let ob = old.xyz;
  if (blend < 1. && oa.a > .5) { let mx = max(lum(oa.rgb), .02) * 6.; na *= min(1., mx / max(lum(na), 1e-5)); let ol = lum(oa.rgb); let nl = lum(na); na = mix(oa.rgb, na, blend); nb = mix(ob * ol, nb * nl, blend) / max(mix(ol, nl, blend), 1e-5); }
  if (blend < 1. && oa.a > .5) { seen = mix(old.w, seen, blend); }
  textureStore(oA, id, vec4f(na, 1.)); textureStore(oB, id, vec4f(nb, seen));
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
    if (p.z > u.hull.x && p.z < u.hull.y && p.y > -4. && p.y < 8.) {
      if (all(p.xz > u.grid.xy) && all(p.xz < u.grid.xy + GRID.xz)) { let s = probe(p); if (s.v > .3) { hold = s.c; } }
      let den = .016 + .05 * exp(-(up(p.y) - .25) * 2.2); let a = exp(-den * dt);
      let L = hold * .9 + u.sunC.rgb * sunVis(p) * ps * .09 + flash(p, false).rgb * .16;
      acc += L * tr * (1. - a); tr *= a;
    }
    textureStore(o, vec3u(id.xy, u32(k)), vec4f(sqrt(acc * .25), tr));
  }
}`;

// ---------------------------------------------------------------- far: space, drawn once when the engine starts
export const PANO = /* wgsl */`
struct T { sun: vec4f, tiles: array<vec4f, 64> };
@group(0) @binding(0) var<uniform> t: T;
@group(0) @binding(1) var o: texture_storage_2d<rgba16float, write>;
fn h3(p: vec3f) -> f32 { var q = vec3u(vec3i(floor(p)) + 32768) * vec3u(1597334677u, 3812015801u, 2798796415u); let n = (q.x ^ q.y ^ q.z) * 1597334677u; return f32(n ^ (n >> 15u)) / 4294967296.; }
fn vn(p: vec3f) -> f32 { let i = floor(p); var f = p - i; f = f * f * (3. - 2. * f); let e = vec2f(0., 1.); return mix(mix(mix(h3(i), h3(i + e.yxx), f.x), mix(h3(i + e.xyx), h3(i + e.yyx), f.x), f.y), mix(mix(h3(i + e.xxy), h3(i + e.yxy), f.x), mix(h3(i + e.xyy), h3(i + 1.), f.x), f.y), f.z); }
fn fb(p: vec3f) -> f32 { return vn(p) * .5 + vn(p * 2.03 + 7.) * .27 + vn(p * 4.1 + 3.) * .15 + vn(p * 8.3) * .08; }
fn stars(d: vec3f, n: f32, few: f32, size: f32) -> vec3f { let g = d * n; let k = h3(g); if (k < few) { return vec3f(0.); } let c = h3(floor(g) + 91.); let f = length(fract(g) - .5); return mix(vec3f(1., .72, .5), vec3f(.65, .8, 1.), c) * smoothstep(size, 0., f) * (.25 + 1.6 * pow((k - few) / (1. - few), 6.)); }
struct Ball { hit: bool, n: vec3f, x: vec3f, co: f32 };
fn ball(d: vec3f, P: vec3f, R: f32) -> Ball { let co = dot(d, P); if (co <= R) { return Ball(false, d, d, co); } let x = (d - P * co) / sqrt(1. - R * R); return Ball(true, normalize(x - P * sqrt(max(1. - dot(x, x), 0.))), x, co); }
fn space(d: vec3f) -> vec3f {
  let S = t.sun.xyz; let axis = normalize(vec3f(.35, .86, .36)); let h = dot(d, axis); let warp = fb(d * 2.5 + 4.) - .5; let band = exp(-pow((h + warp * .28) * 3.4, 2.)); let dust = smoothstep(.42, .66, fb(d * 5. + 11.)) * exp(-pow(h * 6., 2.));
  var c = stars(d, 190., .985, .45) + stars(d, 420., .97 - .05 * band, .5) * .6;
  c += (vec3f(.10, .105, .14) * band * (.35 + 1.1 * fb(d * 7.)) + vec3f(.16, .05, .09) * pow(fb(d * 1.8 + 20.), 4.) * 3. * band + vec3f(.02, .05, .09) * pow(fb(d * 2.2 - 6.), 3.) * 2.) * (1. - .85 * dust);
  let P = normalize(vec3f(-.62, .16, 1.)); let R = .88; let b = ball(d, P, R);
  if (b.hit) {                                          // the planet, with cloud bands, lit by the same sun
    let L = normalize(S * vec3f(1., 1.3, -.42)); let li = max(dot(b.n, L) + .12, 0.); let q = vec3f(b.n.x * 2. + b.n.y, b.n.y * 5., b.n.z * 2.);
    let cl = fb(q * 1.6 + fb(q * 3.) * 1.4); let land = smoothstep(.48, .56, fb(q.yxz * 1.1 + 5.)); c = mix(mix(vec3f(.03, .1, .2), vec3f(.24, .17, .09), land), vec3f(.85, .86, .9), smoothstep(.45, .75, cl)) * li * 1.5;
    c += vec3f(.2, .45, .9) * pow(1. - max(dot(b.n, -P), 0.), 3.) * li * 1.6;
  } else { c += vec3f(.12, .3, .7) * exp((b.co - R) * 90.) * max(dot(normalize(d - P * b.co), S) + .35, 0.) * .9; }
  let m = ball(d, normalize(vec3f(.5, .12, -1.)), .9925);   // its moon, seen from the other side of the ship
  if (m.hit) { let L = normalize(vec3f(-.75, .35, .55)); let r = fb(m.n * 7.); c = vec3f(.52, .5, .47) * (.35 + .75 * r) * smoothstep(.0, .25, dot(m.n, L) + .12 * (fb(m.n * 16.) - .5)) * 1.3 + vec3f(.004, .005, .008); }
  let sd = dot(d, S); return c + vec3f(1., .9, .75) * (smoothstep(.9993, .9997, sd) * 60. + pow(max(sd, 0.), 900.) * 3. + pow(max(sd, 0.), 40.) * .12);
}
@compute @workgroup_size(8, 8) fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) li: vec3u) {
  let px = vec2u(t.tiles[wg.z].xy) + wg.xy * 8u + li.xy; let uv = (vec2f(px) + .5) / vec2f(textureDimensions(o)); let q = vec2f(fract(uv.x * 2.), uv.y) * 2. - 1.;
  textureStore(o, px, vec4f(min(space(normalize(vec3f(q.x, -q.y, (1. - max(abs(q.x), abs(q.y))) * select(-1., 1., uv.x > .5)))), vec3f(60.)), 1.));
}`;

// ---------------------------------------------------------------- materials: heights first, normals from the heights
export const MATERIALS = /* wgsl */`
@group(0) @binding(0) var oA: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(1) var oN: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(2) var tH: texture_2d_array<f32>;
@group(0) @binding(3) var oH: texture_storage_2d_array<r32float, write>;
fn h2(p: vec2i, s: u32) -> f32 { var q = vec2u(p) * vec2u(1597334677u, 3812015801u) + s * 2654435769u; let n = (q.x ^ q.y) * 1597334677u; return f32((n ^ (n >> 15u)) & 0xffffffu) / 16777216.; }
fn vn(p: vec2f, per: i32, s: u32) -> f32 { let i = vec2i(floor(p)); var f = fract(p); f = f * f * (3. - 2. * f); let a = (i % per + per) % per; let b = (a + 1) % per; return mix(mix(h2(a, s), h2(vec2i(b.x, a.y), s), f.x), mix(h2(vec2i(a.x, b.y), s), h2(b, s), f.x), f.y); }
fn fb(p: vec2f, per: i32, s: u32) -> f32 { var v = 0.; var a = .5; var q = p * f32(per); var k = per; for (var i = 0; i < 5; i++) { v += a * vn(q, k, s + u32(i)); a *= .5; q *= 2.; k *= 2; } return v / .97; }
fn rivet(p: vec2f, r: f32) -> f32 { let d = length(p) / r; return sqrt(max(1. - d * d, 0.)); }
// Distance to the nearest of a set of scattered points, and that point's own number. per points across, tiles.
fn cell(p: vec2f, per: i32, s: u32) -> vec2f {
  let q = p * f32(per); let c = vec2i(floor(q)); var b = vec2f(9., 0.);
  for (var k = 0; k < 9; k++) { let o = c + vec2i(k % 3, k / 3) - 1; let w = (o % per + per) % per; let d = distance(q, vec2f(o) + .15 + .7 * vec2f(h2(w, s), h2(w, s + 1u))); if (d < b.x) { b = vec2f(d, h2(w, s + 2u)); } } return b;
}
fn rust(p: vec2f) -> f32 {                              // scales: layers that lifted and broke off at sharp edges, with pits eaten into them
  let t = fb(p, 7, 5u) * 7. + (fb(p, 56, 6u) - .5) * 1.1; let f = fract(t); let pit = cell(p, 46, 40u);
  return clamp((floor(t) + smoothstep(.0, .16, f)) / 7. + .07 * (fb(p, 90, 7u) - .5) - .2 * smoothstep(.34, .12, pit.x) * step(.62, pit.y), 0., 1.);
}
fn moss(p: vec2f) -> f32 {                              // cushions made of tufts
  let q = p + (vec2f(vn(p * 24., 24, 50u), vn(p * 24., 24, 51u)) - .5) * .03; let a = cell(q, 26, 52u); let b = cell(q, 88, 55u); let big = sqrt(max(1. - a.x * a.x * 1.3, 0.)) * (.55 + .45 * a.y);
  return clamp(.1 + .5 * big + .34 * (1. - b.x) * (.6 + .4 * b.y) + .16 * (vn(p * 256., 256, 58u) - .5), 0., 1.);
}
fn rot(p: vec2f) -> f32 {                               // soft wood: split along the grain (y) into long splinters, and hollows where it fell out
  let w = p + .02 * (vec2f(fb(p, 7, 80u), fb(p, 7, 81u)) - .5); let a = vn2(vec2f(w.x * 44., w.y * 5.), vec2i(44, 5), 82u); let c = vn2(vec2f(w.x * 97., w.y * 9.), vec2i(97, 9), 83u);
  let split = smoothstep(.0, .10, abs(a - .5)) * mix(1., smoothstep(.0, .13, abs(c - .5)), .6); let fall = smoothstep(.55, .72, fb(p, 9, 86u) + .1 * (a - .5));
  let strands = vn2(vec2f(p.x * 230., p.y * 9.), vec2i(230, 9), 87u); return clamp((.42 + .34 * fb(p, 12, 88u) + .34 * (strands - .4)) * mix(.3, 1., split) * (1. - .55 * fall), 0., 1.);
}
fn board(p: vec2f) -> vec3f {                           // furniture: wide boards glued edge to edge and planed flat, so no gaps. Height, figure, and the board's own tone
  let id = i32(floor(p.x * 9.)); let o = h2(vec2i(id, 5), 90u); let bow = vn2(vec2f(p.x * 9., p.y * 3.), vec2i(9, 3), 91u) * 5. + o * 7.; let ring = abs(fract(vn2(vec2f(p.x * 27., p.y * 2.), vec2i(27, 2), 92u) * 3. + bow * .6) - .5) * 2.;
  let gr = vn2(vec2f(p.x * 240., p.y * 7.), vec2i(240, 7), 93u); return vec3f(.62 + .05 * smoothstep(.1, .6, ring) + .1 * gr, smoothstep(.05, .7, ring) * .6 + .4 * gr, o);
}
fn height(m: u32, p: vec2f) -> f32 {                    // p in 0..1 = 2 metres, tiles
  switch m {
    case 8u: { return board(p).x; }
    case 9u: { return rot(p); }
    case 0u: { let q = abs(fract(p * 2.) - .5); let e = .5 - max(q.x, q.y); let g = smoothstep(.0, .012, e); let r = abs(fract(p * 16.) - .5) ; let mid = abs(fract((floor(p * 16.) + .5) / 8.) - .5); let k = select(0., rivet((fract(p * 16.) - .5) / 16., .008), .5 - max(mid.x, mid.y) < .1);
      return .62 * g + .22 * k + .035 * fb(p, 32, 1u) - .16 * smoothstep(.62, .8, fb(p, 5, 20u)); }
    case 1u: { return rust(p); }
    case 7u: { return moss(p); }
    case 2u: { let q = p * 32.; let c = floor(q); let f = fract(q) - .5; let s = select(-1., 1., (i32(c.x + c.y) & 1) == 0); let r = vec2f(f.x + s * f.y, f.y - s * f.x) * .7071; let d = length(r * vec2f(1., 3.6)); let e = abs(fract(p) - .5); return .3 + .42 * smoothstep(.5, .3, d) + .08 * fb(p, 40, 2u) - .3 * smoothstep(.494, .498, max(e.x, e.y)); }
    case 3u: { let q = p * 8.; let f = abs(fract(q) - .5); let e = .5 - max(f.x, f.y); let id = vec2i(floor(q)); let k = h2(id, 7u); let cr = smoothstep(.02, .0, abs(fb(p, 6, 12u) - .5)) * step(.7, k); return smoothstep(.015, .06, e) * (.72 + .12 * k) - .12 * cr + .02 * fb(p, 30, 1u) + .08 * fb(p, 64, 4u) * step(e, .03); }
    case 4u: { let q = vec2f(p.x * 10., p.y); let id = i32(floor(q.x)); let f = abs(fract(q.x) - .5); let o = h2(vec2i(id, 3), 5u); let cut = abs(fract(p.y + o) - .5); let e = min((.5 - f) * .2, .5 - cut); let gr = vn(vec2f(p.x * 160., p.y * 6. + o * 6.), 480, 4u) * .5 + vn(vec2f(p.x * 80., p.y * 3.), 240, 14u) * .5; return smoothstep(.0, .008, e) * (.68 + .1 * o) + .16 * gr; }
    case 6u: { let q = p * 256.; let c = vec2i(floor(q)); let f = fract(q) - .5; let over = ((c.x + c.y) & 1) == 0; let a = select(f.yx, f.xy, over); return .5 + .2 * (1. - 4. * a.y * a.y) * (1. - 1.6 * a.x * a.x) + .06 * h2(select(vec2i(c.x, 1), vec2i(2, c.y), over), 9u) + .45 * (fb(p, 5, 21u) - .3); }   // cloth: threads over and under, and soft creases
    default: { let e = abs(fract(p) - .5); let holes = smoothstep(.7, .8, vn(p * 64., 64, 3u)) * smoothstep(.45, .6, fb(p, 6, 8u)); return .55 + .22 * fb(p, 8, 6u) + .12 * fb(p, 64, 7u) - .3 * holes - .35 * smoothstep(.493, .498, max(e.x, e.y)); }
  }
}
// Heights go into a texture first. Slope and hollows need eight neighbours each, and working those out again took ten times as long to compile.
// The close-up pictures: p in 0..1 = 38 cm, tiles. Ordered as the layers of the others, with rust in 1 and moss in 6.
fn vn2(p: vec2f, per: vec2i, s: u32) -> f32 { let i = vec2i(floor(p)); var f = fract(p); f = f * f * (3. - 2. * f); let a = (i % per + per) % per; let b = (a + 1) % per; return mix(mix(h2(a, s), h2(vec2i(b.x, a.y), s), f.x), mix(h2(vec2i(a.x, b.y), s), h2(b, s), f.x), f.y); }
fn scratch(p: vec2f, per: i32, s: u32, w: f32, share: f32) -> f32 { // thin lines at any angle, deepest in the middle. w: half their width, in parts of p
  let q = p * f32(per); let c = vec2i(floor(q)); var v = 0.;
  for (var k = 0; k < 9; k++) { let o = c + vec2i(k % 3, k / 3) - 1; let i = (o % per + per) % per; if (h2(i, s + 3u) > share) { continue; }
    let a = h2(i, s) * 6.2832; let d = q - vec2f(o) - vec2f(h2(i, s + 1u), h2(i, s + 2u)); let e = vec2f(cos(a), sin(a)); let l = .25 + .7 * h2(i, s + 4u); let t = clamp(dot(d, e) / l, -1., 1.);
    let side = dot(d, vec2f(-e.y, e.x)) + .05 * t * t * (h2(i, s + 5u) - .5) * 4.; v = max(v, smoothstep(1., .35, abs(side) / (w * f32(per))) * (1. - t * t) * (.4 + .6 * h2(i, s + 6u))); } return v; }
fn close(m: u32, p: vec2f) -> f32 {
  switch m {
    case 0u: { return .6 + .10 * (vn(p * 150., 150, 1u) - .5) + .05 * (vn(p * 330., 330, 2u) - .5) - .42 * scratch(p, 4, 10u, .0011, .75) - .26 * scratch(p, 11, 20u, .0008, .55); }
    case 1u: { let c = cell(p, 74, 5u); return .35 + .4 * fb(p, 30, 1u) + .3 * (1. - c.x) * c.y; }
    case 2u: { return .5 + .22 * (vn2(vec2f(p.x * 6., p.y * 360.), vec2i(6, 360), 1u) - .5) + .16 * (vn2(vec2f(p.x * 17., p.y * 190.), vec2i(17, 190), 2u) - .5) - .36 * scratch(p, 6, 10u, .001, .7) - .2 * scratch(p, 14, 20u, .0008, .6); }
    case 3u: { let w = p + .012 * vec2f(vn(p * 14., 14, 1u), vn(p * 14., 14, 2u)); let cr = smoothstep(.012, .0, abs(vn(w * 9., 9, 3u) - .5) ) * .16; return .6 - cr - .3 * scratch(p, 5, 10u, .0007, .4) - .3 * smoothstep(.16, .08, cell(p, 30, 5u).x + .2 * (vn(p * 260., 260, 8u) - .5)) * step(.94, cell(p, 30, 5u).y); }
    case 4u: { let x = p.x + .006 * vn(p * 5., 5, 9u); let f = vn2(vec2f(x * 330., p.y * 7.), vec2i(330, 7), 1u); let g = vn2(vec2f(x * 120., p.y * 4.), vec2i(120, 4), 2u); let pore = smoothstep(.74, .95, vn2(vec2f(x * 250., p.y * 9.), vec2i(250, 9), 3u)); return .5 + .32 * (f - .5) + .34 * (g - .5) - .26 * pore; }
    case 5u: { let c = cell(p, 96, 5u); let b = cell(p, 27, 8u); return .5 + .3 * (1. - c.x) * c.y + .16 * (fb(p, 40, 1u) - .5) - .55 * smoothstep(.34, .14, b.x) * step(.72, b.y); }
    case 6u: { let q = p + .01 * vec2f(vn(p * 40., 40, 1u), vn(p * 40., 40, 2u)); let a = cell(q, 60, 3u); return .2 + .6 * sqrt(max(1. - a.x * a.x * 1.4, 0.)) * (.6 + .4 * a.y) + .25 * (vn(p * 300., 300, 4u) - .5); }
    default: { let q = p * 190.; let c = vec2i(floor(q)); let f = fract(q) - .5; let over = ((c.x + c.y) & 1) == 0; let a = select(f.yx, f.xy, over); return .25 + .5 * (1. - 3.6 * a.y * a.y) * (1. - 1.2 * a.x * a.x) + .14 * sin((a.x + a.y * .5) * 19.) * .5 + .2 * h2(select(vec2i(c.x, 1), vec2i(2, c.y), over), 9u) - .1 + .16 * (vn(p * 60., 60, 3u) - .5); }
  }
}
@compute @workgroup_size(8, 8) fn closeHeights(@builtin(global_invocation_id) id: vec3u) { textureStore(oH, id.xy, id.z, vec4f(close(id.z, (vec2f(id.xy) + .5) / f32(textureDimensions(oH).x)))); }
@compute @workgroup_size(8, 8) fn closeUp(@builtin(global_invocation_id) id: vec3u) {
  let n = f32(textureDimensions(oA).x); let m = id.z; let h = near(id, 0, 0); let g = vec2f(near(id, 1, 0) - near(id, -1, 0), near(id, 0, 1) - near(id, 0, -1)) * n * .5;
  let deep = array<f32, 8>(.0030, .0034, .0022, .0026, .0022, .0036, .0060, .0040)[m]; let light = array<f32, 8>(-.55, .5, .35, .4, .7, .6, .8, .6)[m]; let dull = array<f32, 8>(-.7, 0., -.6, -.7, -.3, 0., 0., 0.)[m];   // height of 1 in tiles; do hollows look dark (> 0) or pale; how much duller they are
  let mean = array<f32, 8>(.58, .62, .5, .59, .46, .6, .6, .55)[m]; let nn = normalize(vec3f(-g * deep, 1.)); textureStore(oA, id.xy, m, clamp(vec4f(nn.xy * .5 + .5, .5 + (h - mean) * light, .5 + (h - mean) * dull), vec4f(0.), vec4f(1.)));
}
@compute @workgroup_size(8, 8) fn heights(@builtin(global_invocation_id) id: vec3u) { textureStore(oH, id.xy, id.z, vec4f(height(id.z, (vec2f(id.xy) + .5) / f32(textureDimensions(oH).x)))); }
fn near(id: vec3u, x: i32, y: i32) -> f32 { let n = i32(textureDimensions(tH).x); return textureLoad(tH, (vec2i(id.xy) + vec2i(x, y) + n) % n, id.z, 0).r; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = f32(textureDimensions(oA).x); let p = (vec2f(id.xy) + .5) / n; let m = id.z; let layer = select(m, 7u, m == 6u); let h = near(id, 0, 0);
  let g = vec2f(near(id, 1, 0) - near(id, -1, 0), near(id, 0, 1) - near(id, 0, -1)) * n * .5;
  let amp = array<f32, 10>(.012, .010, .013, .008, .008, .010, .005, .014, .006, .006)[m]; let nn = normalize(vec3f(-g * amp, 1.));
  if (m == 9u) { textureStore(oA, id.xy, 9, vec4f(nn.xy * .5 + .5, h, clamp(1.6 * fb(p, 7, 88u) - .3, 0., 1.))); return; }   // rot, packed like rust: normal, height, how dry
  // Moss is only ever a cover, so it needs no layer with colour: normal, height, and how fresh it is.
  if (m == 7u) { textureStore(oN, id.xy, 6, vec4f(nn.xy * .5 + .5, h, clamp(fb(p, 9, 60u) * 1.5 - .25 + .25 * (cell(p, 88, 55u).y - .5), 0., 1.))); return; }
  var c = vec3f(.7); var r = .6; let f1 = fb(p, 8, 31u); let f2 = fb(p, 40, 33u);
  switch m {
    // Paint is grey, which leaves two channels: how ready it is to come off here, and where things are worn. fs() reads both a second time, slowly, for the whole ship.
    case 0u: { let k = fb(p, 6, 3u) + .12 * (fb(p, 24, 9u) - .5); let w = fb(p, 5, 70u); let g = clamp(vec2f(k, w) * 2. - .5, vec2f(0.), vec2f(1.)); c = vec3f(.72 * (.85 + .25 * f1), g * g);   // stretched, so that 8 bits are fine enough for a smooth edge
       r = .42 + .2 * f1; }
    case 1u: { c = mix(vec3f(.055, .032, .022), vec3f(.27, .125, .06), smoothstep(.3, .75, f2)); c = mix(c, vec3f(.13, .1, .085), smoothstep(.42, .62, f1)); r = .85; }
    case 2u: { let w = smoothstep(.45, .7, h); c = mix(vec3f(.3) * (.7 + .6 * f1), vec3f(.72), w); r = mix(.62, .33, w); }
    case 3u: { let w = smoothstep(.2, .6, h); let k = h2(vec2i(floor(p * 8.)), 7u); c = mix(vec3f(.16, .15, .13), vec3f(.78) * (.8 + .25 * k), w); r = mix(.9, .22 + .15 * f1, w); }
    case 4u: { let o = h2(vec2i(i32(floor(p.x * 10.)), 3), 5u); c = vec3f(.72, .66, .6) * (.55 + .4 * o) * (.55 + .7 * smoothstep(.3, .9, h)); r = .5 + .2 * f1; }
    case 8u: { let b = board(p); c = vec3f(.72, .65, .58) * (.72 + .16 * b.z) * (.74 + .34 * b.y); r = .4 + .16 * f1; }
    case 6u: { c = vec3f(.74) * (.55 + .55 * smoothstep(.2, .95, h)) * (.78 + .3 * f1); r = .93; }
    default: { c = vec3f(.68) * (.65 + .5 * f1) * (.8 + .3 * f2); r = .85; }
  }
  let cav = clamp(.5 + (h - (near(id, 6, 0) + near(id, -6, 0) + near(id, 0, 6) + near(id, 0, -6)) * .25) * 3. + .4, 0., 1.);
  if (m == 1u) { textureStore(oA, id.xy, 6, vec4f(nn.xy * .5 + .5, clamp(h, 0., 1.), clamp(.15 + 1.15 * (fb(p, 13, 34u) - .28) + .5 * (f2 - .5) + .35 * (h - .5), 0., 1.))); }   // packed: normal, height, colour ramp
  textureStore(oA, id.xy, layer, vec4f(sqrt(c), r)); textureStore(oN, id.xy, layer, vec4f(nn.xy * .5 + .5, clamp(h, 0., 1.), cav));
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

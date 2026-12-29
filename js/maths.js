// Small maths helpers.

export const mod = (a, n) => ((a % n) + n) % n, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
export const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
// a joint between a and b, for two limbs of length l1 and l2, bent towards up
export function knee(a, b, up, l1, l2) { const d = add(b, a, -1), l = Math.min(Math.hypot(...d), (l1 + l2) * .999) || 1e-6, e = norm(d), k = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), v = add(up, e, -dot(up, e)), n = Math.hypot(...v); return add(add(a, e, k), n > 1e-3 ? v : [1, 0, 0], n > 1e-3 ? h / n : h); }
export function basis(yaw, pitch) { const c = Math.cos(pitch), f = [Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c], r = [Math.cos(yaw), 0, Math.sin(yaw)]; return { f, r, u: cross(r, f) }; }
export function viewProj({ f, r, u }, e, tx, ty, n, z) { // column-major, depth 0..1
  const A = z / (n - z), B = n * z / (n - z), v = [r, u, f.map(x => -x)], m = new Float32Array(16);
  for (let c = 0; c < 4; c++) { const g = v.map(a => c < 3 ? a[c] : -dot(a, e)); m[c * 4] = g[0] / tx; m[c * 4 + 1] = g[1] / ty; m[c * 4 + 2] = g[2] * A + (c === 3 ? B : 0); m[c * 4 + 3] = -g[2]; }
  return m;
}

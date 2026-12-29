// Lone white pixels: what a shader leaves when a number overflows. Looks around in many cells of every deck. Needs a real GPU, since a
// software one has no 16-bit shading. A few in one view are small lamps far away; a fault leaves dozens: node tools/device.mjs all dots
import { E, cam, st, S, calm, visit } from './kit.js';
import { WAYS } from '../../js/shipmap.js';
let light = 0;   // the mean brightness seen, for a blank picture has no dots either
const look = document.createElement('canvas'), W = look.width = 640, H = look.height = 360, g = look.getContext('2d', { willReadFrequently: true });
function dots() { // bright, with only dark around it two pixels away
  const c = E.G.canvas; E.frame(1 / 60); g.drawImage(c, (c.width - W) >> 1, (c.height - H) >> 1, W, H, 0, 0, W, H); const p = g.getImageData(0, 0, W, H).data, at = (x, y) => { const o = (x + y * W) * 4; return (p[o] + p[o + 1] + p[o + 2]) / 3; }, out = [];
  for (let y = 4; y < H; y += 24) for (let x = 4; x < W; x += 24) light += at(x, y) / (15 * 27);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (at(x, y) > 200 && at(x - 2, y) < 70 && at(x + 2, y) < 70 && at(x, y - 2) < 70 && at(x, y + 2) < 70) out.push([x, y]); return out;
}
async function around(d, cells) {
  calm(); E.life.length = 0; light = 0; let views = 0, sum = 0, most = 0; const bad = []; for (const [i, j] of cells) { await visit(d, i, j); for (let k = 0; k < 6; k++) { await E.G.qd(); E.frame(1 / 60, true); }
    for (const pitch of [-.5, -.05]) for (let k = 0; k < 4; k++) { cam.yaw = k * Math.PI / 2 + .3; cam.pitch = pitch; E.frame(1 / 60, true); await E.G.qd(); const n = dots(); await E.G.qd(); views++; sum += n.length; most = Math.max(most, n.length); if (n.length && bad.length < 6) bad.push({ at: [i, j, d], yaw: +cam.yaw.toFixed(2), pitch, dots: n.length, first: n[0] }); } }
  return { ok: most < 5 && light / views > 3, brightness: +(light / views).toFixed(1), half: E.G.half, views, dots: sum, bad };
}
const pick = (a, n) => a.filter((_, k) => k % Math.ceil(a.length / n) === 0);
export const checks = {
  async shafts() { const a = S().shafts.flatMap(s => [[s.x, s.z]]); return around(1, pick(a, 8)); },
  async rooms() { return around(1, pick(S().rooms.filter(r => r.d === 1 && !WAYS.has(r.type)), 10).map(r => [r.x, r.z])); },
  async halls() { const a = S().rooms.filter(r => r.tall > 1 && r.d + 1 === 2); return around(2, pick(a, 10).map(r => [r.x, r.z])); },
  async corridors() { return around(2, pick(S().rooms.filter(r => r.d === 2 && r.type === 'corridor'), 10).map(r => [r.x, r.z])); },
};

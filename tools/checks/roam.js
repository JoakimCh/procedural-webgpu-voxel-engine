// The guided tour jumps about the ship while rays from the eye look for rooms that should have been drawn and were not.
import { E, cam, st, deck, S, visit } from './kit.js';
import { roomId } from '../../js/deck.js';
export const checks = { async culling() {
  st.scale = 1; let seed = 12345; const rnd = () => (seed = Math.imul(seed, 48271) & 0x7fffffff) / 0x7fffffff, end = performance.now() + 25000, miss = {}, cells = new Set(); let rays = 0, out = 0, robots = 0;
  while (performance.now() < end) { const R = S().rooms[Math.floor(rnd() * S().rooms.length)]; await visit(R.d, R.x, R.z, rnd() * 6.28); st.tour = true;
    for (let k = 0; k < 220 && performance.now() < end; k++) { E.simulate(1 / 20); if (k % 22) continue; E.frame(1 / 60, true); await E.G.qd(); const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6), at = `${deck.d}:${i},${j}`, V = new Set(E.vis.map(v => v.s.i + ',' + v.s.j)); cells.add(at); if (roomId(i, j) < 0) out++;
      const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch); for (let q = 0; q < 500; q++) { const a = (rnd() * 2 - 1) * st.lens[0], b = (rnd() * 2 - 1) * st.lens[1]; let d = [s * cp + c * a - s * sp * b, sp + cp * b, -c * cp + s * a + c * sp * b]; const l = Math.hypot(...d); d = d.map(v => v / l); let r = '', was = '';
        for (let t = .05; t < 30; t += .06) { const x = cam.x + d[0] * t, y = cam.y + (cam.bob || 0) + d[1] * t, z = cam.z + d[2] * t, ci = Math.floor(x / 6), cj = Math.floor(z / 6), slot = E.slots.find(o => o.i === ci && o.j === cj); if (!slot || slot.out) break; was = r; r = ci + ',' + cj; if (E.solid(x, y, z)) { r = was || r; rays++; if (!V.has(r)) miss[at + '>' + r] = (miss[at + '>' + r] || 0) + 1; break; } } } }
    robots += E.bots.filter(b => b.alive).length; }
  return { ok: rays > 1000 && !out && !Object.keys(miss).length, rooms: cells.size, rays, missed: miss, 'times outside': out, robots }; } };

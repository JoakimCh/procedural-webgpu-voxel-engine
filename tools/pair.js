// Two pictures with a small change between them, and what changed: for light that swims, shadows that lag, edges that crawl.
//   node tools/pair.js '{"name":"wall","d":2,"i":20,"j":3,"yaw":1.5,"t":1}' low|medium|high 640x360 [ship options]
// Where: "room": "corridor:3" for the third of the lit rooms of that type on any deck, or d, i, j, x, z, yaw, pitch, flash, lamps as in shot.js, and "robot": 2 to put the cleaning robot there and stand so many metres from it.
// First everything comes to rest, then `warm` seconds pass as in play (2). The change, any mix of:
//   t: seconds that pass, frame by frame, as in play. by: {x, z, yaw, pitch}: how far the camera moves in that time. still: 1 stops robots, animals and flickering lamps.
//   times: 8 takes that many pairs after each other and gives the average, for light that changes at random; the picture is of the last
// Leaves shots/NAME.png: before, after, and the difference 8 times as strong (grey: the same, brighter or darker: so did the picture).
// Prints, in steps of 0..255: change (mean), worst (1 of 100 pixels), swim (what is left when fine detail is blurred away: patches of light that move).
const fs = require('fs'), path = require('path'), open = require('./page.js');
(async () => {
  const list = [].concat(JSON.parse(process.argv[2])), { page, out, close } = await open(process.argv[3] || 'low', process.argv[4] || '640x360', process.argv[5]);
  for (const s of list) {
    const r = await page.evaluate(async s => {
      const E = engine, { cam, st } = E, by = s.by || {}, K = await import('/tools/checks/kit.js'); st.tour = false; st.scale = 1; st.flash = !!s.flash; st.lampT = st.lamps = s.lamps ?? 1; if (s.still) st.robots = st.animals = false; await E.setView(s.view || 0);
      if (s.room) { const [t, k] = s.room.split(':'), l = K.S().rooms.filter(r => r.type === t && r.lamps === 'on' && r.w * r.h < 3), r = l[(k || 0) * 37 % l.length]; Object.assign(s, { d: r.d, i: r.x, j: r.z }); }
      if (s.i != null) { await E.travel.go(s.d ?? E.deck.d, () => E.stand(s.i, s.j)); K.put(s.i * 6 + (s.x ?? 3.1), s.j * 6 + (s.z ?? 3.1), s.yaw ?? 0, s.pitch ?? -.06); } await K.settle(s.n || 40);
      let bot = null; if (s.robot) { st.robots = true; await K.pass(6, () => E.bots.some(o => o.k === 'robot' && o.alive)); bot = E.bots.find(o => o.k === 'robot' && o.alive); if (!bot) throw Error('no robot came'); E.errands.drop(bot); const i = Math.floor(cam.x / 6), j = Math.floor(cam.z / 6); Object.assign(bot, { x: i * 6 + 3, y: .25, z: j * 6 + 3, i, j, pi: 1e9, pj: 1e9, q: [], way: [], wait: 0, charge: 1, trips: 0 }); }
      const aim = () => { const a = Math.atan2(bot.x - cam.x, cam.z - bot.z); cam.yaw = a; cam.pitch = -.45; }, beside = () => { for (let k = 0; k < 16; k++) { const a = bot.yaw + 1.2 + k * .39, x = bot.x + Math.sin(a) * s.robot, z = bot.z - Math.cos(a) * s.robot; if (!E.solid(x, cam.y, z) && !E.solid(x, .6, z) && !E.solid((x + bot.x) / 2, .6, (z + bot.z) / 2)) { K.put(x, z); break; } } aim(); };
      const run = async (t, by) => { const n = Math.round(t * 60); st.run = true; for (let k = 0; k < Math.max(n, 1); k++) { if (n) E.simulate(1 / 60); for (const a in by) cam[a] += by[a] / Math.max(n, 1); E.frame(n ? 1 / 60 : 0); await E.G.qd(); } };   // st.run: the light rests as it does in play; page.js holds the page's own loop
      if (bot) beside(); if (s.still) for (const q of E.slots) if (q.lamp) q.lamp.flicker = 0; await run(s.warm ?? 2, {}); if (bot) beside(); await run(s.warm ? .5 : 0, {}); const load = async u => { const m = new Image(); m.src = u; await m.decode(); return m; };
      const two = async () => { const a = await load(await __read()); await run(s.t || 0, by); const b = await load(await __read());       return { a, b }; }; let sums = [0, 0, 0], c, from; const times = s.times || 1; for (let e = 0; e < times; e++) { from = bot && [bot.x, bot.z]; const { a, b } = await two(), w = a.width, h = a.height; c = Object.assign(document.createElement('canvas'), { width: w * 3, height: h }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(a, 0, 0); g.drawImage(b, w, 0); const A = g.getImageData(0, 0, w, h).data, B = g.getImageData(w, 0, w, h).data, D = g.createImageData(w, h), L = new Float32Array(w * h), all = [];
      for (let k = 0; k < w * h; k++) { let m = 0; for (let e = 0; e < 3; e++) { const d = B[k * 4 + e] - A[k * 4 + e]; m += d / 3; D.data[k * 4 + e] = 128 + d * 8; } D.data[k * 4 + 3] = 255; L[k] = m; all.push(Math.abs(m)); } g.putImageData(D, w * 2, 0);
      const q = Math.max(4, h / 45 | 0); let swim = 0, n = 0; for (let y = 0; y + q <= h; y += q) for (let x = 0; x + q <= w; x += q) { let m = 0; for (let v = 0; v < q; v++) for (let u = 0; u < q; u++) m += L[x + u + w * (y + v)]; swim += (m / q / q) ** 2; n++; }
      all.sort((x, y) => x - y); [all.reduce((x, y) => x + y, 0) / all.length, all[all.length * .99 | 0], Math.sqrt(swim / n)].forEach((v, k) => sums[k] += v / times); }
      st.run = false; return { png: c.toDataURL(), change: +sums[0].toFixed(2), worst: +sums[1].toFixed(1), swim: +sums[2].toFixed(2), at: s.room && [s.d, s.i, s.j], flicker: E.vis.some(v => v.s.lamp?.flicker) || undefined, robot: bot ? 'went ' + Math.hypot(bot.x - from[0], bot.z - from[1]).toFixed(2) + ' m' : undefined, gpu: E.G.err || undefined };
    }, s);
    const { png, ...rest } = r; fs.writeFileSync(path.join(out, (s.name || 'pair') + '.png'), Buffer.from(png.split(',')[1], 'base64')); console.log(s.name || 'pair', JSON.stringify(rest));
  }
  await close();
})();

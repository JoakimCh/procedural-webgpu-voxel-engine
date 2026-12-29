// Runs checks from tools/checks headless, on this machine (needs Playwright). Each is a file with an exported `checks`.
//   node tools/check.js tram                       all checks in tools/checks/tram.js
//   node tools/check.js tram:ride,walls low 480x300 '{"seed":1}'      some of them; quality, size and ship options are optional
// Prints one line per check and leaves a picture of where each ended in shots/. Ends with an error if one failed.
const fs = require('fs'), path = require('path'), open = require('./page.js');
(async () => {
  const [what, quality = 'low', size = '240x150', ship] = process.argv.slice(2); if (!what) { console.log('which? ' + fs.readdirSync(path.join(__dirname, 'checks')).filter(f => f !== 'kit.js').join(' ')); return; }
  const [file, some] = what.split(':'), { page, out, close } = await open(quality, size, ship); let bad = 0;
  const names = await page.evaluate(async f => { globalThis.CHECKS = (await import(`/tools/checks/${f}.js`)).checks; return Object.keys(CHECKS); }, file);
  for (const n of some ? some.split(',') : names) { const t = Date.now(), r = await page.evaluate(async n => { let o; const K = await import('/tools/checks/kit.js'); try { o = await CHECKS[n](); } catch (e) { o = { ok: false, threw: e.stack.slice(0, 300) }; } await K.settle(); return { ...o, gpu: engine.G.err || undefined, png: await __read() }; }, n);
    fs.writeFileSync(path.join(out, `${file}-${n}.png`), Buffer.from(r.png.split(',')[1], 'base64')); const { png, ok, ...rest } = r; if (!ok || r.gpu) bad++; console.log(ok && !r.gpu ? 'ok  ' : 'FAIL', n, ((Date.now() - t) / 1000).toFixed(0) + 's', JSON.stringify(rest)); }
  await close(); process.exit(bad ? 1 : 0);
})();

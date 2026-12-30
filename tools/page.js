// Opens the engine in headless Chromium and waits until it runs. Shared by shot.js and check.js.
// Canvas output is redirected to a texture, because software GPUs can crash when presenting. The page's own loop is held still.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'shots'), KIND = { '.js': 'text/javascript', '.html': 'text/html' };
module.exports = async (quality, size, ship) => {
  fs.mkdirSync(out, { recursive: true }); const [width, height] = size.split('x').map(Number);
  const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': KIND[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f)); }).listen(0, '127.0.0.1');
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu'] }), page = await b.newPage({ viewport: { width, height }, ...(width < 600 ? { hasTouch: true, isMobile: true } : {}) })   /* a narrow window is a phone: touch, and its buttons */;
  page.on('console', m => { if (!/favicon|ERR_|404/.test(m.text())) console.log('>', m.text().slice(0, 900)); }); page.on('pageerror', e => { console.log('ERR', e.message); process.exit(1); });
  await page.addInitScript(([q, ship]) => {
    localStorage.setItem('deck-quality', q); localStorage.removeItem('deck-effects'); if (ship) localStorage.setItem('deck-ship', ship);
    let tx, dev, cfg; const P = GPUCanvasContext.prototype; P.configure = function (c) { cfg = c; dev = c.device; tx = null; };
    P.getCurrentTexture = function () { const c = this.canvas; if (!tx || tx.width !== c.width || tx.height !== c.height) tx = dev.createTexture({ size: [c.width, c.height], format: cfg.format, usage: 17 }); return tx; };
    window.__read = async () => { const w = tx.width, h = tx.height, B = Math.ceil(w * 4 / 256) * 256, bf = dev.createBuffer({ size: B * h, usage: 9 }), e = dev.createCommandEncoder(); e.copyTextureToBuffer({ texture: tx }, { buffer: bf, bytesPerRow: B }, [w, h]); dev.queue.submit([e.finish()]); await bf.mapAsync(1); const s = new Uint8Array(bf.getMappedRange());
      const im = new ImageData(w, h), bgr = cfg.format[0] === 'b'; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = y * B + x * 4, o = (y * w + x) * 4; im.data[o] = s[a + (bgr ? 2 : 0)]; im.data[o + 1] = s[a + 1]; im.data[o + 2] = s[a + (bgr ? 0 : 2)]; im.data[o + 3] = 255; }
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(im, 0, 0); return c.toDataURL(); };
    const raf = requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(t => { if (window.engine?.st.run) return; f(t); });
  }, [quality, ship]);
  const t = Date.now(); await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.engine && (engine.st.run || document.getElementById('boot').className === 'bad'), null, { timeout: 80000, polling: 200 });
  const failed = await page.evaluate(() => document.getElementById('boot').className && document.getElementById('bootS').textContent.slice(0, 900)); console.log('started in', ((Date.now() - t) / 1000).toFixed(0) + 's', failed || ''); if (failed) process.exit(1);
  return { page, out, close: async () => { await b.close(); srv.close(); } };
};

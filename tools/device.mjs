#!/usr/bin/env node
// Runs checks or the benchmark on real devices, all of them at the same time, each with this engine in its only open tab.
//   node tools/device.mjs                          which devices are there
//   node tools/device.mjs all bench                the benchmark on everything
//   node tools/device.mjs phone,tablet bench:tram medium
//   node tools/device.mjs pc tram:ride,call        checks from tools/checks, see tools/check.js
// Phones and tablets: Chrome, over adb (USB or Wi-Fi debugging). The PC: headless Chrome with a throw-away profile, so yours is left alone.
// Options: --close-tabs  close other Chrome tabs on the phone or tablet. Without it the run stops there and says how many are open.
//          --dir=PATH    test another copy of the engine      --ship='{"seed":3}'      --pictures   save one after each check in shots/
//          --effects='{"res":2}'   graphics settings of their own on top of the quality, see EFFECTS in js/config.js
//          CHROME=path   another Chrome for the PC
import { execFile, spawn } from 'node:child_process';
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=') || true]; })), [who, what = 'bench', wish] = args.filter(a => !a.startsWith('--'));
const here = path.join(path.dirname(new URL(import.meta.url).pathname), '..'), root = path.resolve(opt.dir || here), wait = ms => new Promise(r => setTimeout(r, ms));
const run = (cmd, ...a) => new Promise((ok, no) => execFile(cmd, a, { timeout: 20000 }, (e, out) => e ? no(new Error(`${cmd} ${a.join(' ')}: ${e.message}`)) : ok(out.trim())));

// ---- which devices are there
async function devices() {
  const list = [{ kind: 'pc', name: 'this computer' }]; let out = ''; try { out = await run('adb', 'devices'); } catch { }
  for (const l of out.split('\n').slice(1)) { const [serial, state] = l.split('\t'); if (!serial) continue; if (state !== 'device') { list.push({ kind: '?', serial, name: `${serial} is ${state}` }); continue; } const sh = (...a) => run('adb', '-s', serial, 'shell', ...a), chars = await sh('getprop', 'ro.build.characteristics'), name = await sh('getprop', 'ro.product.model'); list.push({ kind: /tablet/.test(chars) ? 'tablet' : 'phone', serial, name }); } return list;
}
const all = await devices(); if (!who) { for (const d of all) console.log(d.kind.padEnd(8), d.name); process.exit(0); }
const wanted = who === 'all' ? all.filter(d => d.kind !== '?') : who.split(',').flatMap(w => { const m = all.filter(d => d.kind === w || d.serial === w); if (!m.length) { console.log(`no ${w} connected`); process.exit(1); } return m; });

// ---- the engine, served to this machine only; phones reach it through adb. The checks always come from here, also for another copy
const KIND = { '.js': 'text/javascript', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), base = u.startsWith('/tools/') ? here : root, f = path.join(base, u === '/' ? 'index.html' : u); if (!f.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': KIND[path.extname(f)] || 'text/plain', 'cache-control': 'no-store' }); r.end(fs.readFileSync(f)); });
await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port, url = `http://localhost:${port}/index.html`, undo = [];
async function finish(code) { for (const f of undo.reverse()) try { await f(); } catch { } srv.close(); process.exit(code); } process.on('SIGINT', () => finish(1)); process.on('SIGTERM', () => finish(1));

// ---- one page on one device
async function connect(ws, page = true) { const s = new WebSocket(ws); await new Promise((ok, no) => { s.onopen = ok; s.onerror = () => no(new Error('no answer from the browser')); }); let id = 0; const open = new Map(), errors = [];
  s.onmessage = e => { const m = JSON.parse(e.data); open.get(m.id)?.(m); open.delete(m.id); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 200)); }; s.onclose = () => { for (const f of open.values()) f({ error: { message: 'the browser closed the page' } }); };
  const send = (method, params = {}) => new Promise((ok, no) => { open.set(++id, m => m.error ? no(new Error(m.error.message)) : ok(m.result)); s.send(JSON.stringify({ id, method, params })); }); if (page) await send('Runtime.enable');
  return { errors, send, close: () => s.close(), ev: async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.slice(0, 300) || r.exceptionDetails.text); return r.result.value; } }; }
async function pages(p) { return (await (await fetch(`http://127.0.0.1:${p}/json/list`)).json()).filter(t => t.type === 'page'); }
async function tab(d) { // the only tab, empty
  let p; if (d.kind === 'pc') {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-chrome-')), exe = process.env.CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
    const flags = process.platform === 'linux' ? ['--enable-features=Vulkan', '--use-angle=vulkan'] : [], c = spawn(exe, ['--headless=new', '--mute-audio', '--autoplay-policy=no-user-gesture-required', ...flags, `--user-data-dir=${profile}`, '--no-first-run', '--remote-debugging-port=0', '--window-size=1280,800', ...(process.env.CHROME_FLAGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: 'ignore' });
    let gone = null; c.on('error', e => gone = e); c.on('exit', () => gone ??= new Error('Chrome ended by itself')); undo.push(async () => { if (c.exitCode === null && c.pid) { c.kill(); await Promise.race([new Promise(r => c.on('exit', r)), wait(4000)]); } fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
    const f = path.join(profile, 'DevToolsActivePort'); for (let k = 0; k < 100 && !fs.existsSync(f); k++) { if (gone) throw gone; await wait(100); } p = +fs.readFileSync(f, 'utf8').split('\n')[0];
  } else {
    const adb = (...a) => run('adb', '-s', d.serial, ...a); await adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); await adb('shell', 'wm', 'dismiss-keyguard'); await adb('reverse', `tcp:${port}`, `tcp:${port}`); undo.push(() => adb('reverse', '--remove', `tcp:${port}`));
    await adb('shell', 'am', 'start', '-n', 'com.android.chrome/com.google.android.apps.chrome.Main'); p = +await adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote'); undo.push(() => adb('forward', '--remove', `tcp:${p}`)); await wait(1500);
  }
  let old; for (let k = 0; ; k++) try { old = await pages(p); break; } catch (e) { if (k > 20) throw new Error('Chrome does not answer: is it open, with USB debugging allowed?'); await wait(300); }
  if (d.kind !== 'pc' && !opt['close-tabs'] && old.some(t => !/^(about:blank|chrome:|chrome-native:|http:\/\/localhost)/.test(t.url))) throw new Error(`${old.length} tabs are open in Chrome. Close them, or add --close-tabs`);
  // Asked over the browser's own WebSocket, because Chrome on Android answers /json/new with "Could not create new page"
  const b = await connect((await (await fetch(`http://127.0.0.1:${p}/json/version`)).json()).webSocketDebuggerUrl, false), { targetId } = await b.send('Target.createTarget', { url: 'about:blank' }); b.close(); let t; for (let k = 0; k < 40 && !t; k++) { t = (await pages(p)).find(t => t.id === targetId); if (!t) await wait(100); } if (!t) throw new Error('Chrome did not open a tab');
  for (const o of await pages(p)) if (o.id !== t.id) await fetch(`http://127.0.0.1:${p}/json/close/${o.id}`); let n; for (let k = 0; k < 20 && (n = (await pages(p)).length) !== 1; k++) await wait(150); if (n !== 1) throw new Error(`${n} tabs are open, should be one`); await fetch(`http://127.0.0.1:${p}/json/activate/${t.id}`); return t.webSocketDebuggerUrl;
}
async function test(d) {
  const rows = [], [file, some] = what.split(':'), say = (n, r) => { rows.push([n, r]); const { ok, ...rest } = r; console.log(`${d.kind.padEnd(7)} ${ok ? 'ok  ' : 'FAIL'} ${n}  ${Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ')}`); };
  try {
    const { ev, send, errors } = await connect(await tab(d)), q = wish || (d.kind === 'tablet' ? 'low' : d.kind === 'phone' ? 'high' : 'medium'), open = async () => { await send('Page.navigate', { url }); for (let k = 0; k < 300; k++) { await wait(200); try { const s = await ev(`window.engine?.st.run && engine.G.pBits ? 'on' : document.getElementById('boot')?.className === 'bad' ? document.getElementById('bootS').textContent : ''`); if (s === 'on') return; if (s) throw Object.assign(new Error(s), { stop: true }); } catch (e) { if (e.stop) throw e; } } throw new Error('the engine did not start within a minute'); };
    await send('Page.navigate', { url: `http://localhost:${port}/README.md` }); await wait(500); await ev(`localStorage.setItem('deck-quality', ${JSON.stringify(q)}); localStorage.setItem('deck-effects', ${JSON.stringify(opt.effects || '{}')}); ${opt.ship ? `localStorage.setItem('deck-ship', ${JSON.stringify(opt.ship)})` : `localStorage.removeItem('deck-ship')`}`); const t = Date.now(); await open(); say(`start, ${q}`, { ok: true, seconds: ((Date.now() - t) / 1000).toFixed(1), gpu: await ev('[engine.G.adapter.vendor, engine.G.adapter.architecture].join(" ")') });
    // Checks move time themselves, so the page's own loop stands still, as in page.js. Files that measure that loop say `live`.
    const names = await ev(`(async () => { const m = await import('/tools/checks/${file}.js'); if (!m.live) { const raf = requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(t => { if (!engine.st.run) f(t); }); } globalThis.CHECKS = m.checks; return Object.keys(CHECKS); })()`);
    for (const n of some ? some.split(',') : names) { const r = await ev(`(async () => { try { return { ...await CHECKS[${JSON.stringify(n)}](), gpuError: engine.G.err || undefined }; } catch (e) { return { ok: false, threw: e.stack.slice(0, 300) }; } })()`); if (r.gpuError) r.ok = false; say(n, r); if (opt.pictures) { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.join(here, 'shots'), { recursive: true }); fs.writeFileSync(path.join(here, 'shots', `${d.kind}-${file}-${n}.png`), Buffer.from(s.data, 'base64')); } }
    if (errors.length) say('page errors', { ok: false, first: errors[0], count: errors.length }); await send('Page.navigate', { url: 'about:blank' });   // leave it idle
  } catch (e) { say('could not finish', { ok: false, why: e.message }); } return rows;
}
const R = await Promise.all(wanted.map(test)), ok = R.flat().every(([, r]) => r.ok);
if (what.startsWith('bench')) { console.log(''); console.log(['', 'fps', 'at 60', 'slowest 1%', 'resolution', 'gpu ms'].map(s => s.padEnd(16)).join('')); wanted.forEach((d, k) => { for (const [n, r] of R[k]) if (r.fps) console.log([`${d.kind} ${n}`, r.fps, r['at 60'], r['slowest 1%'], r.resolution, r['gpu ms']].map(s => String(s).padEnd(16)).join('')); }); }
await finish(ok ? 0 : 1);

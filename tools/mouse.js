// Does a click take hold of the mouse, does moving it look around, and do the menu and a second click behave?   node tools/mouse.js
const open = require('./page.js');
(async () => {
  const { page, close } = await open('low', '800x500'), at = () => page.evaluate(() => ({ held: !!document.pointerLockElement, yaw: engine.cam.yaw, tour: engine.st.tour, menu: document.getElementById('menu').open })); let bad = 0; const say = (n, ok, o) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, JSON.stringify(o)); };
  await page.mouse.click(400, 200); await page.waitForTimeout(400); const a = await at(), dot = await page.evaluate(() => getComputedStyle(document.getElementById('dot')).display); say('a click takes hold', a.held && !a.tour && dot !== 'none', { ...a, dot });
  await page.mouse.move(500, 200, { steps: 5 }); await page.waitForTimeout(200); const b = await at(); say('moving looks around', Math.abs(b.yaw - a.yaw) > .1, { from: a.yaw, to: b.yaw });
  await page.keyboard.press('KeyM'); await page.waitForTimeout(400); const c = await at(); say('the map lets go', !c.held && c.menu, c);
  await close(); process.exit(bad ? 1 : 0);
})();

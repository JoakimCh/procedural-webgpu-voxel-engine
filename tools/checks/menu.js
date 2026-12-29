// Does the menu really stop the game and the renderer? Counts frames in the real loop, so run it on a device: node tools/device.mjs all menu
import { E, cam, st, pause } from './kit.js';
import { openMenu, closeMenu } from '../../js/menu.js';
const count = async ms => { const f = st.frame, t = st.t; await pause(ms); return { frames: st.frame - f, seconds: +(st.t - t).toFixed(2) }; };
export const live = true;   // needs the page's own loop
export const checks = {
  async stops() {
    const before = await count(600); openMenu('settings'); await pause(300); const shut = await count(600); dispatchEvent(new Event('resize')); const again = await count(400); openMenu('map'); await pause(200); const map = await count(400); openMenu('tests'); await pause(200); const tests = await count(600); closeMenu(); await pause(200); const after = await count(600);
    return { ok: before.frames > 10 && !shut.frames && !shut.seconds && again.frames === 2 && !again.seconds && !map.frames && tests.frames > 10 && after.frames > 10, before, shut, again, map, tests, after };
  },
};

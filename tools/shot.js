// Renders fixed views headless (needs Playwright) and saves them to shots/.
// d: the deck (0 is the lowest), i, j: the cell, x, z: metres within it, n: frames for the light to settle.
// node tools/shot.js '[{"name":"a","i":-17,"j":3,"yaw":2.4,"n":40}]' low|medium|high 960x540
const fs = require('fs'), path = require('path'), open = require('./page.js');
(async () => {
  const shots = JSON.parse(process.argv[2]), { page: p, out, close } = await open(process.argv[3] || 'low', process.argv[4] || '640x360', process.argv[5]);
  for (const s of shots) { const t = Date.now(), r = await p.evaluate(async s => {
    const E=engine;if(s.d!=null&&s.d!==E.deck.d)await E.travel.go(s.d,()=>E.stand(s.i,s.j));await E.setView(s.view||0);E.st.flash=!!s.flash;E.st.lampT=E.st.lamps=s.lamps??1;E.st.tour=false;E.st.scale=1;
 if(s.i!=null){E.cam.x=s.i*6+(s.x??3.1);E.cam.z=s.j*6+(s.z??3.1);E.cam.vx=E.cam.vz=0}E.cam.yaw=s.yaw??E.cam.yaw;E.cam.pitch=s.pitch??-.06;
 if(s.open!=null)for(const o of E.live)o.open=s.open;if(s.orbs)for(let k=0;k<s.orbs;k++){E.cam.yaw+=.5;E.throwOrb();}if(s.orbs)E.cam.yaw-=.5*s.orbs;
 for(let k=0;k<(s.n||20);k++){if(s.orbs||s.sim)E.simulate(1/20);E.frame(1/60,true);await E.G.qd()}
 E.frame(1/60);await E.G.qd();E.frame(1/60);const png=await __read();
 const g={};for(const k in E.info.gpu)g[k]=+E.info.gpu[k].toFixed(1);return {png,vis:E.vis.length,tris:Math.round(E.info.tris),gpu:g,res:E.G.w+'x'+E.G.h}
  }, s);
    fs.writeFileSync(path.join(out, s.name + '.png'), Buffer.from(r.png.split(',')[1], 'base64')); delete r.png; console.log(s.name, Date.now() - t, JSON.stringify(r)); }
  await close();
})();

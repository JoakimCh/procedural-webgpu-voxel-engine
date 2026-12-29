// Renders fixed views in headless Chromium (needs Playwright) and saves them to shots/.
// Canvas output is redirected to a texture, because software GPUs can crash when presenting.
// node tools/shot.js '[{"name":"a","i":-17,"j":3,"yaw":2.4,"n":40}]' low|medium|high 960x540
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),zlib=require('zlib');
const root=path.join(__dirname,'..'),out=path.join(root,'shots')+'/';fs.mkdirSync(out,{recursive:true});
const srv=http.createServer((q,r)=>{const f=path.join(root,q.url==='/'?'index.html':q.url);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':'text/html'});r.end(fs.readFileSync(f))}).listen(0);
(async()=>{const shots=JSON.parse(process.argv[2]),q=process.argv[3]||'low',[w,h]=(process.argv[4]||'640x360').split('x').map(Number);
const b=await chromium.launch({args:['--enable-unsafe-webgpu']});const p=await b.newPage({viewport:{width:w,height:h}});
p.on('console',m=>{if(!/favicon|ERR_|404/.test(m.text()))console.log('>',m.text().slice(0,900))});p.on('pageerror',e=>{console.log('ERR',e.message);process.exit(1)});
await p.addInitScript(q=>{localStorage.setItem('deck-quality',q);
 let tx,dev,cfg;const P=GPUCanvasContext.prototype;P.configure=function(c){cfg=c;dev=c.device;tx=null};
 P.getCurrentTexture=function(){const c=this.canvas;if(!tx||tx.width!==c.width||tx.height!==c.height)tx=dev.createTexture({size:[c.width,c.height],format:cfg.format,usage:17});return tx};
 window.__read=async()=>{const w=tx.width,h=tx.height,B=Math.ceil(w*4/256)*256,bf=dev.createBuffer({size:B*h,usage:9});const e=dev.createCommandEncoder();e.copyTextureToBuffer({texture:tx},{buffer:bf,bytesPerRow:B},[w,h]);dev.queue.submit([e.finish()]);await bf.mapAsync(1);const s=new Uint8Array(bf.getMappedRange());
  const im=new ImageData(w,h),bgr=cfg.format[0]==='b';for(let y=0;y<h;y++)for(let x=0;x<w;x++){const a=y*B+x*4,o=(y*w+x)*4;im.data[o]=s[a+(bgr?2:0)];im.data[o+1]=s[a+1];im.data[o+2]=s[a+(bgr?0:2)];im.data[o+3]=255}
  const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').putImageData(im,0,0);return c.toDataURL()};
 const raf=requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>raf(t=>{if(window.engine?.st.run)return;f(t)});},q);
let t=Date.now();await p.goto(`http://localhost:${srv.address().port}/`);
await p.waitForFunction(()=>window.engine&&(engine.st.run||document.getElementById('boot').className==='bad'),null,{timeout:80000,polling:200}).catch(e=>console.log('timeout'));
console.log('boot',Date.now()-t,await p.evaluate(()=>document.getElementById('boot').className&&document.getElementById('bootS').textContent.slice(0,900)));
for(const s of shots){t=Date.now();const r=await p.evaluate(async s=>{const E=engine;await E.setView(s.view||0);E.st.flash=!!s.flash;E.st.lampT=E.st.lamps=s.lamps??1;E.st.tour=false;E.st.scale=1;
 if(s.i!=null){E.cam.x=s.i*6+(s.x??3.1);E.cam.z=s.j*6+(s.z??3.1);E.cam.vx=E.cam.vz=0}E.cam.yaw=s.yaw??E.cam.yaw;E.cam.pitch=s.pitch??-.06;
 if(s.open!=null)for(const o of E.live)o.open=s.open;if(s.orbs)for(let k=0;k<s.orbs;k++){E.cam.yaw+=.5;E.throwOrb();}if(s.orbs)E.cam.yaw-=.5*s.orbs;
 for(let k=0;k<(s.n||20);k++){if(s.orbs||s.sim)E.simulate(1/20);E.frame(1/60,true);await E.G.qd()}
 E.frame(1/60);await E.G.qd();E.frame(1/60);const png=await __read();
 const g={};for(const k in E.info.gpu)g[k]=+E.info.gpu[k].toFixed(1);return {png,vis:E.vis.length,tris:Math.round(E.info.tris),gpu:g,res:E.G.w+'x'+E.G.h}},s);
 fs.writeFileSync(out+s.name+'.png',Buffer.from(r.png.split(',')[1],'base64'));delete r.png;console.log(s.name,Date.now()-t,JSON.stringify(r))}
await b.close();srv.close()})();

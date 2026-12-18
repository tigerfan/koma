import { chromium } from 'playwright';
const exe = '/Users/tigerfan/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const b = await chromium.launch({ headless: true, executablePath: exe, args: ['--use-angle=metal','--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport:{width:1440,height:900} });
const logs=[]; let gl=0;
p.on('console', m=>{const t=m.text(); if(t.includes('GL_INVALID')) {gl++;return;} if(t.includes('[vite]')) return; logs.push(m.type()+': '+t.slice(0,250));});
p.on('pageerror', e=>logs.push('ERR '+String(e).slice(0,400)));
const sleep=ms=>p.waitForTimeout(ms);
const snap=()=>p.evaluate(()=>window.__KOMA.snapshot());
const shot=async(name)=>{ await p.screenshot({path:`screenshots/${name}.png`}); console.log('shot', name); };
await p.goto('http://127.0.0.1:4174/?qa=1', {waitUntil:'domcontentloaded'});
await p.waitForFunction(()=>window.__KOMA?.snapshot().state==='title',{timeout:20000});
await sleep(2400); await shot('title');
// start intro and capture line
await p.locator('[data-action="start"]').click(); await sleep(3900); await shot('intro');
await p.keyboard.press('Space'); await p.waitForFunction(()=>window.__KOMA.snapshot().state==='playing',{timeout:5000});
await p.evaluate(()=>window.__KOMA.setGod(true));
await sleep(1500);
// ADS screenshot in exploration
await p.evaluate(()=>window.__KOMA.lookAt(0,5.4,-30)); await sleep(300);
await p.mouse.move(720,450); await sleep(120); await p.evaluate(()=>window.__KOMA.lookAt(0,5.4,-30));
await p.mouse.down({button:'right'}); await sleep(900); await shot('ads'); await p.mouse.up({button:'right'}); await sleep(500);
// pause/controls/settings
await p.keyboard.press('Escape'); await sleep(650); await shot('pause');
await p.locator('#layer-pause [data-action="controls"]').click(); await sleep(500); await shot('controls');
await p.keyboard.press('Escape'); await sleep(350);
await p.locator('#layer-pause [data-action="settings"]').click(); await sleep(500); await shot('settings');
await p.keyboard.press('Escape'); await sleep(350);
await p.keyboard.press('Escape'); await sleep(900);
// combat at anchor A
await p.evaluate(()=>{window.__KOMA.teleport(-14.8,12.0); window.__KOMA.lookAt(-18.5,2.4,8.5);}); await sleep(500); await p.keyboard.press('e'); await sleep(900);
await p.evaluate(()=>window.__KOMA.startAnchor && window.__KOMA.raw.phase==='explore' && window.__KOMA.startAnchor()); await sleep(400);
await p.waitForFunction(()=>{const es=window.__KOMA.enemyState(); if(!es||!es.list) return false; const g=window.__KOMA.raw; return es.list.some(e=>e.alive&&e.targetable&&Math.hypot(e.x-g.player.pos.x,e.z-g.player.pos.z)<13);},{timeout:15000}).catch(()=>{});
await sleep(250);
// choose visible enemy not hidden behind anchor: angle away from anchor direction
const pickInfo = await p.evaluate(()=>{const g=window.__KOMA.raw; const es=window.__KOMA.enemyState(); if(!es) return null; const ax=-18.5-g.player.pos.x, az=8.5-g.player.pos.z; const al=Math.hypot(ax,az)||1; const list=es.list.filter(e=>e.alive&&e.targetable); let best=null,bd=1e9; for(const e of list){ const dx=e.x-g.player.pos.x,dz=e.z-g.player.pos.z,d=Math.hypot(dx,dz); if(d>18) continue; const dot=(dx*ax+dz*az)/(d*al); const score=d + (dot>0.82?25:0); if(score<bd){bd=score;best=e;} } if(!best&&list.length) best=list[0]; if(!best) return null; const t=best.head||best.body||{x:best.x,y:1.8,z:best.z}; window.__KOMA.lookAt(t.x,t.y,t.z); return {kind:best.kind,d:+Math.hypot(best.x-g.player.pos.x,best.z-g.player.pos.z).toFixed(1)};});
console.log('combat target', JSON.stringify(pickInfo));
await sleep(350); await shot('combat');
// fire burst and capture
const aimNow=async()=>{const s=await p.evaluate(()=>{const g=window.__KOMA.raw; const es=window.__KOMA.enemyState(); const list=(es?.list||[]).filter(e=>e.alive&&e.targetable&&!e.isBoss); if(!list.length) return null; list.sort((a,b)=>Math.hypot(a.x-g.player.pos.x,a.z-g.player.pos.z)-Math.hypot(b.x-g.player.pos.x,b.z-g.player.pos.z)); const e=list[0]; const t=e.head||e.body; window.__KOMA.lookAt(t.x,t.y,t.z); return {kind:e.kind};}); return s;};
await p.mouse.move(720,451); await sleep(100);
await p.evaluate(()=>{const g=window.__KOMA.raw; const es=window.__KOMA.enemyState(); const list=(es?.list||[]).filter(e=>e.alive&&e.targetable); if(list.length){ const e=list[0]; const t=e.head||e.body; window.__KOMA.lookAt(t.x,t.y,t.z);} });
await p.mouse.down(); await sleep(140); await shot('combat-fire'); await p.mouse.up(); await sleep(200);
// clear wave, go anchor B; wait for warden
await p.evaluate(()=>window.__KOMA.clearWave()); await p.waitForFunction(()=>window.__KOMA.snapshot().anchorsSynced>=1,{timeout:6000}); await sleep(700);
await p.evaluate(()=>{window.__KOMA.teleport(15.7,6.6); window.__KOMA.lookAt(19.5,2.4,3.5);}); await sleep(500); await p.keyboard.press('e'); await sleep(500);
await p.evaluate(()=>window.__KOMA.raw.phase==='explore' && window.__KOMA.startAnchor());
await p.waitForFunction(()=>{const es=window.__KOMA.enemyState(); if(!es||!es.list) return false; const g=window.__KOMA.raw; return es.list.some(e=>e.kind==='warden'&&e.alive&&e.targetable&&Math.hypot(e.x-g.player.pos.x,e.z-g.player.pos.z)<22);},{timeout:16000}).catch(()=>{});
await sleep(350);
await p.evaluate(()=>{const g=window.__KOMA.raw; const es=window.__KOMA.enemyState(); const ws=(es?.list||[]).filter(e=>e.kind==='warden'&&e.alive&&e.targetable); if(ws.length){const e=ws.sort((a,b)=>Math.hypot(a.x-g.player.pos.x,a.z-g.player.pos.z)-Math.hypot(b.x-g.player.pos.x,b.z-g.player.pos.z))[0]; const t=e.head||e.body; window.__KOMA.lookAt(t.x,t.y,t.z);} });
await sleep(300); await shot('combat-warden');
await p.evaluate(()=>window.__KOMA.clearWave()); await p.waitForFunction(()=>window.__KOMA.snapshot().anchorsSynced>=2,{timeout:6000}); await sleep(700);
// anchor C
await p.evaluate(()=>{window.__KOMA.teleport(0,-9.0); window.__KOMA.lookAt(0,2.4,-13.5);}); await sleep(500); await p.keyboard.press('e'); await sleep(500);
await p.evaluate(()=>window.__KOMA.raw.phase==='explore' && window.__KOMA.startAnchor());
await p.waitForFunction(()=>window.__KOMA.snapshot().phase==='hold',{timeout:4000}).catch(()=>{});
await sleep(700); await p.evaluate(()=>window.__KOMA.clearWave());
await p.waitForFunction(()=>window.__KOMA.snapshot().anchorsSynced>=3,{timeout:7000});
await p.waitForFunction(()=>window.__KOMA.snapshot().bossSpawned,{timeout:12000});
await sleep(2100); await shot('boss-reveal');
await sleep(2300);
await p.mouse.move(720,451); await sleep(100); await p.evaluate(()=>window.__KOMA.lookAt(0,8.25,-24.85)); await sleep(500); await shot('boss');
// hold fire on boss to capture combat, then phases
await p.mouse.down(); await sleep(180); await p.evaluate(()=>window.__KOMA.lookAt(0,8.25,-24.85)); await sleep(1000); await p.evaluate(()=>window.__KOMA.lookAt(0,8.25,-24.85)); await sleep(600); await shot('boss-fight'); await p.mouse.up(); await sleep(300);
// phase 2
await p.evaluate(()=>{const g=window.__KOMA.raw; const v=g.camera.position.clone(); v.set(0,8.2,-27); g.enemies.areaDamage(v,200,620);}); await sleep(2600);
await p.evaluate(()=>window.__KOMA.lookAt(0,8.25,-24.85)); await sleep(500); await shot('boss-phase2');
// phase 3
await p.evaluate(()=>{const g=window.__KOMA.raw; const v=g.camera.position.clone(); v.set(0,8.2,-27); g.enemies.areaDamage(v,200,620);}); await sleep(2400);
await p.evaluate(()=>window.__KOMA.lookAt(0,8.25,-24.85)); await sleep(500); await shot('boss-phase3');
// kill and victory
await p.evaluate(()=>{const g=window.__KOMA.raw; const v=g.camera.position.clone(); v.set(0,8.2,-27); g.enemies.areaDamage(v,200,700);});
await p.waitForFunction(()=>window.__KOMA.snapshot().state==='victory',{timeout:12000}); await sleep(1600); await shot('victory');
console.log('LOGS', JSON.stringify(logs.slice(0,8)), 'GL', gl);
await b.close();

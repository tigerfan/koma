import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('qa/artifacts', { recursive: true });
const URL = process.env.KOMA_URL || 'http://127.0.0.1:4173/?qa=1';
const exe = process.env.KOMA_CHROME || '/Users/tigerfan/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const b = await chromium.launch({ headless: true, executablePath: exe, args: ['--use-angle=metal','--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport:{width:1440,height:900} });
const logs=[]; let gl=0; const pageErrors=[];
p.on('console', m=>{const t=m.text(); if(t.includes('GL_INVALID')) {gl++;return;} if(t.includes('[vite]')) return; logs.push(m.type()+': '+t.slice(0,300));});
p.on('pageerror', e=>pageErrors.push(String(e).slice(0,500)));
const sleep=ms=>p.waitForTimeout(ms);
const snap=()=>p.evaluate(()=>window.__KOMA.snapshot());
const est=()=>p.evaluate(()=>window.__KOMA.enemyState());
const fps=[]; let deaths=0, reloads=0, abilities=0, shotsAtStart=0, victory=false, bossShots=0;
let firing=false;
async function fire(on) {
  if (firing===on) return;
  firing=on;
  if (on) await p.mouse.down(); else await p.mouse.up();
  await sleep(40);
}
async function startFire() {
  await p.mouse.move(720,451);
  await sleep(80);
  await fire(true);
}
async function stopFire() { await fire(false); }

await p.goto(URL, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__KOMA?.snapshot().state === 'title', {timeout:20000});
await sleep(900);
await p.locator('[data-action="start"]').click();
await sleep(500);
await p.keyboard.press('Space');
await p.waitForFunction(() => window.__KOMA?.snapshot().state === 'playing', {timeout:10000});
await sleep(900);
await p.evaluate(()=>window.__KOMA.lookAt(0,2,-20));
const anchors = await p.evaluate(()=>window.__KOMA.anchors());
const stages = [{px:-15.2,pz:11.5},{px:15.7,pz:6.6},{px:0,pz:-9.0}];
const t0=Date.now();
let lastLog=0;
let worldShots=[];
const shootStarted = await snap();

function log(...a){ console.log(((Date.now()-t0)/1000).toFixed(1)+'s', ...a); }

let phaseLast='';
let exploring = false;
let bossPhaseShot = new Set();
let anchorShot = new Set();
let lastAnchor = -1;
let targetKinds = new Set();

while (Date.now()-t0 < 270000) {
  const s = await snap();
  if (s.fps) fps.push(s.fps);
  if (s.state === 'victory') { victory = true; break; }
  if (s.state === 'dead') {
    await fire(false).catch(()=>{});
    await sleep(1500);
    const ui = await p.evaluate(()=>window.__KOMA.raw.ui.getState());
    if (ui.screen !== 'death') { await sleep(500); }
    deaths++;
    log('DIED; deaths=',deaths,'anchors=',s.anchorsSynced,'phase=',s.phase,'clicking restart');
    await p.screenshot({path:`qa/artifacts/autoplay-death-${deaths}.png`});
    const btn = p.locator('#layer-death [data-action="restart"]');
    if (await btn.count()) await btn.click();
    await p.waitForFunction(()=>window.__KOMA.snapshot().state==='playing',{timeout:6000}).catch(()=>{});
    await sleep(1100);
    continue;
  }
  if (s.state !== 'playing') { await sleep(200); continue; }

  if (s.phase === 'explore' && s.anchorsSynced < 3) {
    await fire(false).catch(()=>{});
    if (!exploring) {
      exploring = true;
      const i=s.anchorsSynced; lastAnchor=i;
      const a=anchors[i], st=stages[i];
      await p.evaluate(({px,pz,x,z})=>{window.__KOMA.teleport(px,pz); window.__KOMA.lookAt(x,2.4,z);}, {px:st.px,pz:st.pz,x:a.x,z:a.z});
      await sleep(450);
      await p.keyboard.press('e');
      await sleep(350);
      const s2=await snap();
      if (s2.phase !== 'hold') { await p.evaluate(()=>window.__KOMA.startAnchor()); }
      log('anchor',i,'started; enemies incoming');
      await sleep(1600);
      await startFire();
      exploring = false;
    }
    await sleep(150);
    continue;
  }
  if (s.phase === 'hold' || s.phase === 'boss' || s.phase === 'bossIntro') {
    if (!firing) await startFire();
    const es = await est();
    if (!es) { await sleep(120); continue; }
    let target = null;
    if (s.phase === 'hold') {
      const list = (es.list||[]).filter(e=>e.alive&&e.targetable);
      if (list.length) {
        list.sort((a,b)=>Math.hypot(a.x-s.player.x,a.z-s.player.z)-Math.hypot(b.x-s.player.x,b.z-s.player.z));
        const near = list[0];
        target = near.head || near.body || {x:near.x,y:1.7,z:near.z};
        targetKinds.add(near.kind);
        const dist = Math.hypot(near.x-s.player.x, near.z-s.player.z);
        // Q when ready and something is close
        if (s.abilityCd < 0.35 && dist < 8.2) { await p.keyboard.press('q'); abilities++; log('Q ability, enemies close'); }
        // screenshots: when at least 2 enemies and near enough
        if (list.length >= 2 && !anchorShot.has(lastAnchor) && dist < 15) {
          anchorShot.add(lastAnchor);
          await sleep(120);
          await p.screenshot({path:`qa/artifacts/autoplay-combat-${lastAnchor}.png`});
          log('combat screenshot anchor',lastAnchor);
        }
      }
    } else if (s.phase === 'boss' && es.boss) {
      const nearAdds = (es.list||[]).filter(e=>e.alive&&e.targetable&&!e.isBoss);
      nearAdds.sort((a,b)=>Math.hypot(a.x-s.player.x,a.z-s.player.z)-Math.hypot(b.x-s.player.x,b.z-s.player.z));
      let nearDist = nearAdds.length ? Math.hypot(nearAdds[0].x-s.player.x, nearAdds[0].z-s.player.z) : 999;
      if (nearAdds.length && nearDist < 7.5) {
        const add = nearAdds[0]; target = add.head || add.body || {x:add.x,y:1.7,z:add.z};
      } else if (es.boss.alive) {
        target = es.boss.head || {x:0,y:8.25,z:-24.85};
      } else {
        target = es.boss.head || null;
      }
      if (s.abilityCd < 0.35 && nearDist < 8.2) { await p.keyboard.press('q'); abilities++; }
      if (es.boss?.alive) {
        const ph = es.boss.phase || 1;
        if (!bossPhaseShot.has(ph)) {
          bossPhaseShot.add(ph);
          await sleep(200);
          await p.screenshot({path:`qa/artifacts/autoplay-boss-phase${ph}.png`});
          log('boss screenshot phase',ph,'hp=',es.boss.health);
        }
      }
    }
    if (target) {
      await p.evaluate(({x,y,z})=>window.__KOMA.lookAt(x,y,z), target);
    }
    await sleep(90);
    continue;
  }
  await sleep(150);
}

await fire(false).catch(()=>{});
const endSnap = await snap();
await sleep(1200);
if (victory) {
  await sleep(800);
  await p.screenshot({path:'qa/artifacts/autoplay-victory.png'});
}
let esFinal=await est();
const summary = { victory, deaths, abilities, timeSec: +endSnap.time.toFixed(1), kills: endSnap.kills, score: endSnap.score, accuracy: endSnap.accuracy, shots: endSnap.shots, hits: endSnap.hits, headshots: endSnap.headshots, state: endSnap.state, bossDefeated: endSnap.bossDefeated, anchors: endSnap.anchorsSynced, fpsAvg: +(fps.reduce((a,b)=>a+b,0)/(fps.length||1)).toFixed(1), fpsMin: +Math.min(...fps).toFixed(1), logs, pageErrors, gl, targetKinds:[...targetKinds], phaseLast };
console.log('SUMMARY', JSON.stringify(summary,null,1));
writeFileSync('qa/autoplay-results.json', JSON.stringify(summary,null,1));
if (!victory || logs.length || pageErrors.length || gl) { process.exitCode = 1; console.error('AUTOPLAY QA FAILED'); } else { console.log('AUTOPLAY QA PASSED'); }
await b.close();

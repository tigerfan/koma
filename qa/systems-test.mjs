/**
 * KOMA — systems suite: movement, look, ADS, burst fire, reload, Phase Pulse,
 * pause / controls / settings, enemy melee damage, death, checkpoint respawn.
 * Run after a preview server is up (or via `npm run qa:systems`).
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
mkdirSync('qa/artifacts', { recursive: true });
const URL = process.env.KOMA_URL || 'http://127.0.0.1:4173/?qa=1';
const exe = process.env.KOMA_CHROME || '/Users/tigerfan/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const b = await chromium.launch({ headless: true, executablePath: exe, args: ['--use-angle=metal','--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport:{width:1440,height:900} });
const logs=[]; let gl=0; const errs=[];
p.on('console', m => { const t=m.text(); if(t.includes('GL_INVALID')) {gl++;return;} if(t.includes('[vite]')) return; logs.push(m.type()+': '+t.slice(0,300)); });
p.on('pageerror', e => errs.push(String(e).slice(0,500)));
const snap=()=>p.evaluate(()=>window.__KOMA.snapshot());
const sleep=ms=>p.waitForTimeout(ms);
let fails=0; const checks=[];
const check=(name,cond,detail='')=>{ if(!cond) fails++; checks.push({name,pass:!!cond,detail}); console.log(cond?'PASS':'FAIL', name, detail); };

await p.goto(URL, { waitUntil:'domcontentloaded' });
await p.waitForFunction(() => window.__KOMA?.snapshot().state === 'title', {timeout:20000});
await sleep(900); await p.locator('[data-action="start"]').click(); await sleep(600); await p.keyboard.press('Space');
await p.waitForFunction(() => window.__KOMA?.snapshot().state === 'playing', {timeout:10000});
await sleep(900);

// ── movement ──────────────────────────────────────────────────────────────
const s0=await snap();
await p.keyboard.down('w'); await sleep(750); await p.keyboard.up('w'); await sleep(150);
const s1=await snap();
check('W moves forward (−Z)', s1.player.z < s0.player.z - 1.5, `z ${s0.player.z} → ${s1.player.z}`);
await p.keyboard.down('Shift'); await p.keyboard.down('w'); await sleep(700); await p.keyboard.up('w'); await p.keyboard.up('Shift'); await sleep(120);
const s2=await snap();
check('Shift sprint covers more ground', s1.player.z - s2.player.z > 3.2, `Δz ${(s1.player.z-s2.player.z).toFixed(1)}m`);
await p.keyboard.press('Space'); await sleep(180);
const sj=await snap(); check('Space jump lifts player', sj.player.y > 0.4, `y=${sj.player.y}`);
await sleep(750);
const sl=await snap(); check('Gravity lands player', Math.abs(sl.player.y) < 0.05, `y=${sl.player.y}`);
const y0=(await snap()).player.yaw;
await p.mouse.move(700,450); await sleep(80); await p.mouse.move(820,450,{steps:6}); await sleep(180);
check('Mouse movement turns view', Math.abs((await snap()).player.yaw - y0) > 0.05, `Δyaw=${((await snap()).player.yaw-y0).toFixed(3)}`);

// ── ADS / fire / reload ──────────────────────────────────────────────────
await p.mouse.move(720,450); await sleep(100);
await p.evaluate(()=>window.__KOMA.lookAt(0,2.2,-20));
await p.mouse.down({button:'right'}); await sleep(650);
const sa=await snap(); check('Right mouse ADS lowers FOV to 46', sa.aiming && sa.camera.fov < 52, `fov=${sa.camera.fov}`);
await p.screenshot({path:'qa/artifacts/systems-ads.png'});
await p.mouse.up({button:'right'}); await sleep(450);
check('ADS releases', !(await snap()).aiming);
await p.evaluate(()=>window.__KOMA.lookAt(0,2.2,-20)); await sleep(120);
await p.mouse.down(); await sleep(650); await p.mouse.up(); await sleep(180);
const sf=await snap(); check('Holding LMB auto-fires', sf.shots >= 2 && sf.ammo < 32, `shots=${sf.shots} ammo=${sf.ammo}`);
await p.keyboard.press('r'); await sleep(220);
const sr=await snap(); check('R starts reload', sr.reloading, `progress=${sr.reloadProgress}`);
await p.screenshot({path:'qa/artifacts/systems-reload.png'});
await sleep(1900);
const sr2=await snap(); check('Reload refills 32-round magazine', !sr2.reloading && sr2.ammo===32, `ammo=${sr2.ammo}`);

// ── pause / controls / settings / Esc resume ─────────────────────────────
await p.keyboard.press('Escape'); await sleep(450);
let ui=await p.evaluate(()=>window.__KOMA.raw.ui.getState());
check('Esc pauses + shows pause layer', (await snap()).state==='paused' && ui.screen==='pause');
await p.screenshot({path:'qa/artifacts/systems-pause.png'});
await p.locator('#layer-pause [data-action="controls"]').click(); await sleep(450);
ui=await p.evaluate(()=>window.__KOMA.raw.ui.getState()); check('Controls modal opens', ui.modal==='controls');
await p.keyboard.press('Escape'); await sleep(350);
ui=await p.evaluate(()=>window.__KOMA.raw.ui.getState());
check('Esc closes modal only (stays paused)', ui.modal===null && ui.screen==='pause' && (await snap()).state==='paused');
await p.locator('#layer-pause [data-action="settings"]').click(); await sleep(400);
await p.evaluate(()=>{ const el=document.getElementById('set-volume')||document.querySelector('input[type="range"]'); if(el){ el.value='0.55'; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }});
await p.locator('[data-quality="balanced"]').click(); await sleep(450);
const cfg=await p.evaluate(()=>({game:window.__KOMA.getSettings(), stored:JSON.parse(localStorage.getItem('koma-settings')||'null')}));
check('Settings reach game + localStorage', Math.abs(cfg.game.volume-0.55)<0.01 && cfg.game.quality==='balanced' && cfg.stored?.quality==='balanced', JSON.stringify(cfg.game));
await p.keyboard.press('Escape'); await sleep(350); await p.keyboard.press('Escape'); await sleep(900);
check('Esc resumes game', (await snap()).state==='playing' && (await p.evaluate(()=>window.__KOMA.raw.ui.getState().screen))==='hud');
await p.screenshot({path:'qa/artifacts/systems-resumed.png'});

// ── anchor A sync, Phase Pulse, melee, death → checkpoint ────────────────
await p.evaluate(()=>{ window.__KOMA.teleport(-15.2,11.5); window.__KOMA.lookAt(-18.5,2.4,8.5); });
await sleep(550);
check('Anchor prompt appears in range', (await p.evaluate(()=>window.__KOMA.raw.promptSig)).startsWith('同步记忆锚点'), await p.evaluate(()=>window.__KOMA.raw.promptSig));
await p.keyboard.press('e'); await sleep(750);
check('E starts anchor hold wave', (await snap()).phase==='hold', JSON.stringify((await snap()).wave));
await p.screenshot({path:'qa/artifacts/systems-anchor.png'});
await p.evaluate(()=>window.__KOMA.clearWave());
await p.waitForFunction(()=>window.__KOMA.snapshot().anchorsSynced>=1,{timeout:5000}); await sleep(800);
check('Cleared wave syncs anchor I', (await snap()).anchorsSynced===1 && (await snap()).objective.index===1);
// spawn a near stalker for Phase Pulse
await p.evaluate(()=>window.__KOMA.spawnEnemy('stalker', -15.2, 7.4));
await sleep(1100);
const targetBefore = await p.evaluate(()=>{ const es=window.__KOMA.enemyState(); const g=window.__KOMA.raw; const l=(es?.list||[]).filter(e=>e.kind==='stalker'&&e.alive); l.sort((a,b)=>Math.hypot(a.x-g.player.pos.x,a.z-g.player.pos.z)-Math.hypot(b.x-g.player.pos.x,b.z-g.player.pos.z)); return l[0]?.id ?? null; });
await p.keyboard.press('q'); await sleep(280);
await p.screenshot({path:'qa/artifacts/systems-ability.png'});
const afterQ=await snap(); const esAfterQ=await p.evaluate(()=>window.__KOMA.enemyState());
const tgtAfter=(esAfterQ?.list||[]).find(e=>e.id===targetBefore);
check('Q fires Phase Pulse + starts cooldown', afterQ.abilityCd > 0 && afterQ.abilityCd < 10, `remaining=${afterQ.abilityCd}s`);
check('Phase Pulse damages nearby Cleanser', !!tgtAfter && (tgtAfter.dying || tgtAfter.health < 78), tgtAfter ? `hp ${tgtAfter.health}` : 'target removed');
// spawn another stalker close so it melees; wait for health loss
await p.evaluate(()=>window.__KOMA.spawnEnemy('stalker', -15.2, 9.0));
let hurt=false; let hurtAt=0;
for(let i=0;i<20;i++){ await sleep(450); const ss=await snap(); if(ss.health<100){hurt=true; hurtAt=ss.health; break;} }
check('Stalker melee damages the player', hurt, `health=${hurtAt}`);
await p.screenshot({path:'qa/artifacts/systems-hurt.png'});
await p.evaluate(()=>window.__KOMA.damage(200)); await sleep(350);
const sd=await snap(); check('Lethal damage enters dead state', sd.state==='dead');
await p.screenshot({path:'qa/artifacts/systems-dying.png'});
await sleep(1500);
check('Death overlay shown', (await p.evaluate(()=>window.__KOMA.raw.ui.getState().screen))==='death');
await p.screenshot({path:'qa/artifacts/systems-death.png'});
await p.locator('#layer-death [data-action="restart"]').click();
await p.waitForFunction(()=>window.__KOMA.snapshot().state==='playing',{timeout:6000}); await sleep(1100);
const sr3=await snap();
check('Death restart resumes at checkpoint', sr3.state==='playing' && sr3.health===100 && sr3.anchorsSynced===1, JSON.stringify({state:sr3.state,hp:sr3.health,anchors:sr3.anchorsSynced}));
check('Checkpoint preserves synced anchor + respawns near it', sr3.anchorsSynced===1 && Math.hypot(sr3.player.x+18.5,sr3.player.z-8.5)<10, `pos=${sr3.player.x},${sr3.player.z}`);
check('Checkpoint objective advances to anchor II', sr3.objective.index===1 && sr3.phase==='explore');
await p.screenshot({path:'qa/artifacts/systems-checkpoint.png'});

// restore default quality for any later user session in this browser profile? (localStorage persists only in this QA context)
const fps = sr3.fps || 0;
check('No console warnings/errors', logs.length===0 && errs.length===0 && gl===0, `logs=${logs.length} errs=${errs.length} gl=${gl}`);
console.log('FPS_AT_END', fps);
console.log('SYS_SUMMARY', JSON.stringify({checks:checks.length, pass:checks.filter(c=>c.pass).length, fail:fails, logs, errs, fps}));
if (fails) { process.exitCode=1; console.error('SYSTEMS QA FAILED'); } else console.log('SYSTEMS QA PASSED');
await b.close();

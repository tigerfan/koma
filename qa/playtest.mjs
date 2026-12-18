#!/usr/bin/env node
/**
 * KOMA — one-command QA:
 *   1. builds the game,
 *   2. reuses a running preview at 127.0.0.1:4173 (or starts a temporary one on 4180),
 *   3. runs the full no-god-mode autoplay (real aim/fire through all 3 anchors and the boss),
 *   4. runs the checkpoint / chapter-restart, systems and boss-checkpoint suites.
 *
 * Usage: npm run qa        (requires: npm install + Playwright's Chromium on this machine)
 */
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';

const LOCAL = 'http://127.0.0.1:4173/';
const TEMP_PORT = 4180;
const TEMP = `http://127.0.0.1:${TEMP_PORT}/`;

function reachable(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(900, () => { req.destroy(); resolve(false); });
  });
}
async function waitUp(url, ms = 12000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await reachable(url)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

console.log('── KOMA QA ─ build ─────────────────────────────────');
const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit' });
if (build.status !== 0) { console.error('Build failed.'); process.exit(1); }

let base = LOCAL;
let tempServer = null;
if (!(await reachable(LOCAL))) {
  console.log('No preview on 4173 — starting a temporary preview on', TEMP_PORT);
  tempServer = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(TEMP_PORT)], {
    stdio: 'ignore', detached: true,
  });
  base = TEMP;
  if (!(await waitUp(base, 15000))) { console.error('Could not start preview server.'); process.exit(1); }
}

const env = { ...process.env, KOMA_URL: `${base}?qa=1` };
let failed = 0;
for (const script of ['qa/autoplay.mjs', 'qa/checkpoint-test.mjs', 'qa/systems-test.mjs', 'qa/boss-checkpoint-test.mjs']) {
  console.log(`\n── ${script} ────────────────────────────────────────`);
  const r = spawnSync(process.execPath, [script], { env, stdio: 'inherit' });
  if (r.status !== 0) failed++;
}

if (tempServer) {
  try { process.kill(-tempServer.pid, 'SIGTERM'); } catch (_) { try { tempServer.kill(); } catch (__) {} }
}
console.log('\n────────────────────────────────────────────────────');
if (failed) { console.error(`QA FAILED (${failed} suite${failed > 1 ? 's' : ''})`); process.exit(1); }
console.log('QA PASSED — full autoplay + checkpoint + systems + boss-checkpoint suites');

/**
 * KOMA — 异界：逆位记忆
 * Boot / assembly. The gameplay controller lives in game.js; this file wires
 * renderer, UI, world, weapon, enemies, audio and post together.
 */
import * as THREE from 'three';
import { createUI } from './ui.js';
import { createAudioEngine } from './audio.js';
import { createWorld } from './world.js';
import { createWeapon } from './weapon.js';
import { createEnemyManager } from './enemies.js';
import { createPost, dprFor } from './post.js';
import { createGame } from './game.js';

const DEFAULT_SETTINGS = { sensitivity: 1, volume: 0.8, quality: 'cinematic' };

function readSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem('koma-settings') || 'null');
    if (raw && typeof raw === 'object') {
      return {
        sensitivity: Math.max(0.4, Math.min(2.5, Number(raw.sensitivity) || 1)),
        volume: Math.max(0, Math.min(1, Number.isFinite(Number(raw.volume)) ? Number(raw.volume) : 0.8)),
        quality: ['cinematic', 'balanced', 'performance'].includes(raw.quality) ? raw.quality : 'cinematic',
      };
    }
  } catch (_) { /* ignore corrupt storage */ }
  return { ...DEFAULT_SETTINGS };
}

function fatal(message) {
  const root = document.getElementById('ui-root') || document.body;
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#05090c;color:#efe6d2;font:16px/1.7 "PingFang SC",sans-serif;text-align:center;padding:32px;';
  box.innerHTML = `<div style="font-family:'Songti SC',serif;font-size:42px;letter-spacing:.12em">记忆连接中断</div><div style="max-width:560px;color:#b7b1a4">${message}</div><div style="font-size:12px;letter-spacing:.18em;color:#ff7a45">KOMA // SIGNAL LOST</div>`;
  root.appendChild(box);
}

async function boot() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) throw new Error('Canvas #game-canvas is missing from index.html');

  let game = null;
  const settings = readSettings();

  // --- UI (also loads CSS + fonts through ui.js) ---
  const ui = createUI({
    onStart: () => game?.start(),
    onResume: () => game?.resume(),
    onRestart: () => game?.onRestart(),
    onReturnToTitle: () => game?.onReturnToTitle(),
    onIntroFinished: () => game?.onIntroFinished(),
    onSound: (name) => game?.uiSound(name),
    onSettingsChange: (next) => game?.applySettings(next),
  });
  ui.showLoading?.('正在重建第 17 层记忆…');

  // --- WebGL renderer / scene / camera ---
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(dprFor(settings.quality));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x04080b, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.05, 900);
  camera.rotation.order = 'YXZ';
  camera.position.set(5.6, 4.1, 31.5);
  camera.lookAt(-1, 8.8, -22);
  scene.add(camera);

  // --- Postprocessing (must exist before first render) ---
  const post = createPost({ renderer, scene, camera, quality: settings.quality });

  // --- World, audio, weapon, enemies ---
  const world = createWorld({ scene, camera, renderer });
  const audio = createAudioEngine();
  const weapon = createWeapon({ camera, scene });
  weapon.setVisible?.(false);

  const enemies = createEnemyManager({
    scene,
    camera,
    world,
    audio,
    onEvent: (event) => game?.onEnemyEvent(event),
    renderer,
  });

  // --- Gameplay controller ---
  game = createGame({
    canvas,
    renderer,
    scene,
    camera,
    post,
    world,
    weapon,
    enemies,
    audio,
    ui,
    settings,
    qa: new URLSearchParams(location.search).has('qa'),
  });

  // Expose the audio init first-gesture listener even if the start button is bypassed.
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && game?.state === 'title') {
      // Let the UI's focused element handle Enter; don't double-start.
    }
  });

  // Context-loss safety.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    ui.showHint?.('图形上下文暂时丢失，请刷新页面重新连接记忆。', 10000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    // Three normally restores resources; nothing else required for this scope.
  });

  window.addEventListener('beforeunload', () => {
    try { audio.dispose?.(); } catch (_) { /* ignore */ }
  });
}

boot().catch((err) => {
  console.error('[KOMA] boot failed:', err);
  fatal('图形环境未能启动。请使用支持 WebGL 2 的桌面浏览器（推荐 Chrome / Edge），然后刷新页面。');
});

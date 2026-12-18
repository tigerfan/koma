/**
 * KOMA — 异界：逆位记忆 · gameplay controller
 * First-person movement, pulse rifle, Phase Pulse, three anchor waves, the boss
 * encounter, pickups, tracers/sparks, checkpoints, camera choreography and the
 * full state machine (loading → title → intro → playing ↔ paused → dead → victory).
 */
import * as THREE from 'three';
import { dprFor } from './post.js';

// ─────────────────────────────────────────────────────────────────────────────
// Tuning
// ─────────────────────────────────────────────────────────────────────────────
const ROMAN = ['I', 'II', 'III'];
const ANCHOR_FALLBACK = [
  new THREE.Vector3(-18.5, 0, 8.5),
  new THREE.Vector3(19.5, 0, 3.5),
  new THREE.Vector3(0, 0, -13.5),
];
const ENEMY_SPAWN_FALLBACK = [
  new THREE.Vector3(-26, 0, -12), new THREE.Vector3(26, 0, -14),
  new THREE.Vector3(-27, 0, 16), new THREE.Vector3(27, 0, 18),
  new THREE.Vector3(-8, 0, -25), new THREE.Vector3(9, 0, -26),
  new THREE.Vector3(-28, 0, 1), new THREE.Vector3(29, 0, 1),
];

const WAVES = [
  {
    types: ['stalker', 'stalker', 'stalker', 'stalker', 'stalker'],
    interval: 0.64,
    delay: 1.05,
  },
  {
    types: ['stalker', 'stalker', 'warden', 'stalker', 'stalker', 'warden', 'stalker'],
    interval: 0.62,
    delay: 1.05,
  },
  {
    types: ['warden', 'stalker', 'stalker', 'warden', 'stalker', 'warden', 'stalker', 'stalker'],
    interval: 0.58,
    delay: 1.05,
  },
];

const ENEMY_INFO = {
  stalker: { name: '追猎者', title: '清除者 · 追猎者', score: 100 },
  warden: { name: '凝视者', title: '清除者 · 凝视者', score: 160 },
  boss: { name: '遗忘之核', title: '遗忘之核 · THE ERASER', score: 1500 },
};

const BASE_FOV = 72;
const ADS_FOV = 46;
const SPRINT_FOV = 76.5;
const TITLE_FOV = 59;
const EYE_HEIGHT = 1.72;
const PLAYER_RADIUS = 0.55;
const WALK_SPEED = 5.0;
const SPRINT_SPEED = 8.1;
const ADS_SPEED = 3.05;
const GRAVITY = 17.5;
const JUMP_VELOCITY = 5.45;

const MAG_SIZE = 32;
const RELOAD_TIME = 1.8;
const FIRE_INTERVAL = 0.108;
const BODY_DAMAGE = 26;
const SHOT_SPREAD_HIP = 0.0072;
const SHOT_SPREAD_ADS = 0.0018;
const ABILITY_COOLDOWN = 10;
const ABILITY_RADIUS = 11;
const ABILITY_DAMAGE = 82;
const ANCHOR_HEAL = 30;
const ANCHOR_BONUS = 300;
const PICKUP_HEAL = 20;

const BOSS_SPAWN_POS = new THREE.Vector3(0, 7.5, -27);
const BOSS_CORE_TARGET = new THREE.Vector3(0, 8.7, -25.2);
const BOSS_STAGE_POS = new THREE.Vector3(4.8, 0, 2.0);
const BOSS_STAGE_YAW = 0.175;
const BOSS_STAGE_PITCH = 0.195;
const TITLE_CAM_POS = new THREE.Vector3(5.6, 4.15, 31.5);
const TITLE_CAM_TARGET = new THREE.Vector3(-1.0, 9.0, -22);

// ─────────────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────────────
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,245,225,0.95)');
  g.addColorStop(0.42, 'rgba(255,190,120,0.42)');
  g.addColorStop(0.72, 'rgba(255,120,50,0.10)');
  g.addColorStop(1.0, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Pooled additive ember/spark points. */
class SparkField {
  constructor(scene, glowTex, max = 360) {
    this.max = max;
    this.cursor = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.PointsMaterial({
      size: 0.105,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
    scene.add(this.points);
    this.scene = scene;
  }

  burst(position, color = [2.6, 1.2, 0.42], count = 10, speed = 3.6, life = 0.5, spread = 0.28, up = 0.55, gravity = 6.5, drag = 2.4) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const dx = Math.sin(phi) * Math.cos(theta);
      const dy = Math.abs(Math.cos(phi)) * 0.85 + up * 0.4;
      const dz = Math.sin(phi) * Math.sin(theta);
      const sp = speed * (0.25 + Math.random() * 0.85);
      this.pos[i3] = position.x + (Math.random() - 0.5) * spread;
      this.pos[i3 + 1] = position.y + (Math.random() - 0.5) * spread * 0.7;
      this.pos[i3 + 2] = position.z + (Math.random() - 0.5) * spread;
      this.vel[i3] = dx * sp;
      this.vel[i3 + 1] = dy * sp + up;
      this.vel[i3 + 2] = dz * sp;
      const b = 0.65 + Math.random() * 0.55;
      this.base[i3] = color[0] * b;
      this.base[i3 + 1] = color[1] * b;
      this.base[i3 + 2] = color[2] * b;
      this.col[i3] = this.base[i3];
      this.col[i3 + 1] = this.base[i3 + 1];
      this.col[i3 + 2] = this.base[i3 + 2];
      this.maxLife[i] = life * (0.55 + Math.random() * 0.8);
      this.life[i] = this.maxLife[i];
      this.gravity[i] = gravity;
      this.drag[i] = drag;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) {
        this.pos[i3 + 1] = -999;
        this.col[i3] = this.col[i3 + 1] = this.col[i3 + 2] = 0;
        continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= d;
      this.vel[i3 + 2] *= d;
      this.vel[i3 + 1] = this.vel[i3 + 1] * d - this.gravity[i] * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.03) {
        this.pos[i3 + 1] = 0.03;
        this.vel[i3 + 1] *= -0.25;
      }
      const k = clamp(this.life[i] / this.maxLife[i], 0, 1);
      const fade = k * k;
      this.col[i3] = this.base[i3] * fade;
      this.col[i3 + 1] = this.base[i3 + 1] * fade;
      this.col[i3 + 2] = this.base[i3 + 2] * fade;
    }
    if (any) {
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < this.max; i++) {
      this.life[i] = 0;
      this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0;
      this.pos[i * 3 + 1] = -999;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Game
// ─────────────────────────────────────────────────────────────────────────────
export function createGame(deps) {
  const {
    canvas, renderer, scene, camera, post, world, weapon, enemies, audio, ui,
  } = deps;

  const settings = {
    sensitivity: 1,
    volume: 0.8,
    quality: 'cinematic',
    ...(deps.settings || {}),
  };

  const game = {
    // identity / state
    state: 'loading',
    phase: 'explore',
    elapsed: 0,
    qa: !!deps.qa,
    godMode: false,
    audioReady: false,
    pointerLocked: false,
    fallbackLook: false,
    width: window.innerWidth,
    height: window.innerHeight,

    // config / settings
    settings,
    _appliedQuality: settings.quality,
    _running: true,

    // player
    player: {
      pos: new THREE.Vector3(0, 0, 26.5),
      vel: new THREE.Vector3(),
      vy: 0,
      yaw: 0,
      pitch: 0,
      radius: PLAYER_RADIUS,
      onGround: true,
    },
    input: { fire: false, aim: false, keys: new Set() },
    health: 100,
    maxHealth: 100,
    ammo: MAG_SIZE,
    magSize: MAG_SIZE,
    reloading: false,
    reloadTimer: 0,
    reloadTotal: RELOAD_TIME,
    autoReloadDelay: 0,
    fireCooldown: 0,
    spreadHeat: 0,
    aiming: false,
    aimBlend: 0,
    _prevAiming: false,
    sprinting: false,
    movingNorm: 0,
    strafeInput: 0,
    fov: BASE_FOV,
    recoilPitch: 0,
    recoilYaw: 0,
    shake: 0,
    landOffset: 0,
    bobPhase: 0,
    bobAmp: 0,
    stepTimer: 0,
    lookDX: 0,
    lookDY: 0,
    abilityCd: 0,
    iFrames: 0,
    damagePulse: 0,

    // run state
    anchors: [],
    colliders: [],
    spawnPoints: [],
    boundRadius: 35.5,
    spawnPos: new THREE.Vector3(0, 0, 26.5),
    anchorsSynced: 0,
    objective: null,
    wave: null,
    pendingBossSpawn: 0,
    bossSpawned: false,
    bossActive: false,
    bossCounted: false,
    bossPos: BOSS_CORE_TARGET.clone(),
    bossDefeated: false,
    victoryPending: 0,
    combatLevel: 0.1,

    // locks / timing
    introStart: 0,
    deathT: 0,
    deathShown: false,
    deathStats: null,
    victoryT: 0,
    victoryCamPos: new THREE.Vector3(0, 3.0, 20),
    victoryCamTarget: new THREE.Vector3(0, 12, -38),
    stats: { time: 0, kills: 0, headshots: 0, shots: 0, hits: 0, score: 0, anchors: 0 },
    timers: [],
    dialogues: [],
    lastSpawnIdx: -1,
    promptSig: 'hidden',
    _bossShown: false,
    _firstGestureSeen: false,
    _hudSync: 0,

    // transient visuals
    pickups: [],
    shockwaves: [],
    tracers: [],
    tracerCursor: 0,
    effects: [],

    // bound handler refs
    _handlers: null,
  };

  // Modules exposed for handlers & QA.
  Object.assign(game, { camera, scene, renderer, world, enemies, weapon, audio, ui, post, canvas });

  // expose the bound methods on the instance
  Object.assign(game, {
    ensureAudio, start, resetRun, finishIntro, onIntroFinished, skipIntro, requestLock,
    pause, resume, onRestart, onReturnToTitle, restartChapter, uiSound, applySettings, resize,
    onEnemyEvent, takeDamage, die, restartFromCheckpoint, enterVictory,
    updatePlaying, updatePlayerAndCamera, updateWeaponLogic, updateAbility,
    updateIntroCamera, updateTitleCamera, updateDead, updateVictoryCamera,
    updateEffects, updatePickups, updateWave, updateBossIntro, updateInteractionPrompt,
    startAnchor, completeAnchor, beginBossSequence, spawnBossNow,
    startReload, useAbility, tryInteract, tryJump, shoot,
    syncHUD, updateWaypointAndCompass, updateBossBar, setPrompt,
    after, scheduleDialogue, clearTimers, updateTimers,
    spawnPickup, clearPickups, removePickup, maybeDropPickup,
    spawnTracer, addShockwave, clearTransientEffects,
    onKeyDown, onKeyUp, onMouseDown, onMouseUp, onMouseMove, onPointerLockChange,
    onFirstGesture, frame, enterTitle, spawnWaveEnemy, pickSpawnPoint, resolveCircle,
    handleEnemyKilled, handleBossKilled, snapCameraToPlayer,
    initQA,
  });

  // ── world layout normalization ────────────────────────────────────────────
  {
    const rawAnchors = Array.isArray(world.anchors) ? world.anchors : [];
    for (let i = 0; i < 3; i++) {
      const raw = rawAnchors[i];
      let p;
      if (raw && raw.position && raw.position.isVector3) p = raw.position.clone();
      else if (raw && raw.isVector3) p = raw.clone();
      else p = ANCHOR_FALLBACK[i].clone();
      p.y = 0;
      game.anchors.push({ position: p, label: ROMAN[i] });
    }
    const baseCols = Array.isArray(world.colliders) ? world.colliders : [];
    game.colliders = baseCols
      .filter((c) => c && Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.r))
      .map((c) => ({ x: c.x, z: c.z, r: c.r }));
    for (const a of game.anchors) {
      const has = game.colliders.some((c) => Math.hypot(c.x - a.position.x, c.z - a.position.z) < 0.8);
      if (!has) game.colliders.push({ x: a.position.x, z: a.position.z, r: 1.35 });
    }
    const rawSpawns = Array.isArray(world.enemySpawns) && world.enemySpawns.length ? world.enemySpawns : ENEMY_SPAWN_FALLBACK;
    game.spawnPoints = rawSpawns.map((p, i) => {
      if (p && p.isVector3) return new THREE.Vector3(p.x, 0, p.z);
      if (p && Number.isFinite(p.x)) return new THREE.Vector3(p.x, 0, p.z || 0);
      return ENEMY_SPAWN_FALLBACK[i % ENEMY_SPAWN_FALLBACK.length].clone();
    });
    game.boundRadius = Number.isFinite(world.boundsRadius) ? world.boundsRadius : 35.5;
    if (world.spawn && world.spawn.isVector3) {
      game.spawnPos.set(world.spawn.x, 0, world.spawn.z);
    }
  }

  // ── shared transient resources ────────────────────────────────────────────
  const glowTex = makeGlowTexture();
  const sparks = new SparkField(scene, glowTex, 360);
  game.sparks = sparks;

  // tracer pool
  {
    const geo = new THREE.BoxGeometry(0.021, 0.021, 1);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.86, 2.4, 3.15),
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: true,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 10;
      scene.add(mesh);
      game.tracers.push({ mesh, life: 0, maxLife: 0.06 });
    }
  }

  // pickup resources
  const pickupGeo = new THREE.OctahedronGeometry(0.16, 0);
  const pickupMat = new THREE.MeshStandardMaterial({
    color: 0xffe9c2,
    emissive: new THREE.Color(1.9, 0.92, 0.38),
    emissiveIntensity: 2.8,
    roughness: 0.16,
    metalness: 0.35,
  });
  const pickupGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color(1.5, 0.95, 0.52),
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // ── audio / gesture ────────────────────────────────────────────────────────
  function ensureAudio() {
    if (game.audioReady) return;
    try {
      audio.init?.();
      audio.setVolume?.(settings.volume);
      game.audioReady = true;
    } catch (err) {
      game.audioReady = false;
    }
  }

  function onFirstGesture() {
    if (game._firstGestureSeen) return;
    game._firstGestureSeen = true;
    ensureAudio();
    if (game.state === 'title' || game.state === 'loading') audio.setMusic?.('title');
  }

  function uiSound(name) {
    if (!game.audioReady) return;
    const map = { hover: 'uiHover', click: 'uiClick', back: 'uiBack', open: 'uiOpen', slider: 'uiClick' };
    audio.sfx?.(map[name] || 'uiClick');
  }

  // ── layout helpers ────────────────────────────────────────────────────────
  function resolveCircle(pos, radius) {
    const maxR = Math.max(1, game.boundRadius - radius);
    const d0 = Math.hypot(pos.x, pos.z);
    if (d0 > maxR) {
      pos.x *= maxR / d0;
      pos.z *= maxR / d0;
    }
    for (let iter = 0; iter < 2; iter++) {
      for (const c of game.colliders) {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const min = c.r + radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min) {
          let d = Math.sqrt(d2);
          let nx = dx, nz = dz;
          if (d < 1e-4) { nx = 1; nz = 0; d = 1; }
          const push = min - d + 0.003;
          pos.x += (nx / d) * push;
          pos.z += (nz / d) * push;
        }
      }
      const d1 = Math.hypot(pos.x, pos.z);
      if (d1 > maxR) {
        pos.x *= maxR / d1;
        pos.z *= maxR / d1;
      }
    }
    return pos;
  }

  function makeExploreObjective(index) {
    const details = [
      '跟随信标，接近第一座记忆锚点',
      '第二座锚点位于广场东侧，靠近倾斜的钟楼',
      '最后一座锚点在城市心口 — 那条裂隙的正前方',
    ];
    return {
      index,
      total: 3,
      title: '稳定记忆锚点',
      detail: details[index] || details[0],
      count: null,
      countTotal: null,
    };
  }

  function makeBossObjective() {
    return {
      index: 3,
      total: 3,
      title: '击败遗忘之核',
      detail: '瞄准暴露的灼热核心，避开地面的清除裂隙',
      count: null,
      countTotal: null,
    };
  }

  // ── timers & dialogue ─────────────────────────────────────────────────────
  function after(delay, fn) {
    game.timers.push({ at: game.stats.time + Math.max(0, delay), fn, cleaned: false });
  }
  function updateTimers() {
    if (!game.timers.length) return;
    const now = game.stats.time;
    const due = [];
    for (const t of game.timers) if (t.at <= now) due.push(t);
    if (due.length) {
      game.timers = game.timers.filter((t) => t.at > now);
      for (const t of due) {
        if (t.cleaned) continue;
        try { t.fn(); } catch (err) { /* timers must never break the loop */ }
      }
    }
  }
  function clearTimers() {
    for (const t of game.timers) t.cleaned = true;
    game.timers.length = 0;
    game.dialogues.length = 0;
  }
  function scheduleDialogue(delay, speaker, text, duration = 4300) {
    after(delay, () => {
      if (game.state !== 'playing') return;
      ui.subtitle?.({ speaker, text, duration });
    });
  }

  // ── run reset / title ─────────────────────────────────────────────────────
  function resetRun() {
    clearTimers();
    enemies.clear?.();
    clearPickups();
    clearTransientEffects();
    game.sparks.clear();
    game.anchorsSynced = 0;
    game.phase = 'explore';
    game.wave = null;
    game.health = game.maxHealth;
    game.ammo = game.magSize;
    game.reloading = false;
    game.reloadTimer = 0;
    game.autoReloadDelay = 0;
    game.fireCooldown = 0;
    game.spreadHeat = 0;
    game.abilityCd = 0;
    game.iFrames = 0;
    game.damagePulse = 0;
    game.shake = 0;
    game.recoilPitch = 0;
    game.recoilYaw = 0;
    game.aiming = false;
    game.aimBlend = 0;
    game._prevAiming = false;
    game.sprinting = false;
    game.movingNorm = 0;
    game.lookDX = 0;
    game.lookDY = 0;
    game.landOffset = 0;
    game.bobPhase = 0;
    game.bobAmp = 0;
    game.stepTimer = 0;
    game.fov = BASE_FOV;
    game.pendingBossSpawn = 0;
    game.bossSpawned = false;
    game.bossActive = false;
    game.bossCounted = false;
    game.bossDefeated = false;
    game.victoryPending = 0;
    game.combatLevel = 0.12;
    game.deathT = 0;
    game.deathShown = false;
    game.deathStats = null;
    game.victoryT = 0;
    game.stats = { time: 0, kills: 0, headshots: 0, shots: 0, hits: 0, score: 0, anchors: 0 };
    game.objective = makeExploreObjective(0);
    game.promptSig = 'hidden';
    game._bossShown = false;
    game.lastSpawnIdx = -1;
    game.input.fire = false;
    game.input.aim = false;
    game.input.keys.clear();
    game.player.pos.copy(game.spawnPos);
    game.player.vel.set(0, 0, 0);
    game.player.vy = 0;
    game.player.yaw = 0;
    game.player.pitch = 0.006;
    game.player.onGround = true;
    for (let i = 0; i < 3; i++) world.setAnchorState?.(i, 'dormant');
    world.setBossActive?.(false);
    weapon.cancelReload?.();
    weapon.setVisible?.(false);
  }

  function enterTitle() {
    if (game.state !== 'loading') return;
    game.state = 'title';
    game.resetRun();
    game.camera.rotation.order = 'YXZ';
    game.camera.fov = TITLE_FOV;
    game.camera.updateProjectionMatrix();
    game.camera.position.copy(TITLE_CAM_POS);
    game.camera.lookAt(TITLE_CAM_TARGET);
    ui.showTitle?.();
    if (game.audioReady) audio.setMusic?.('title');
  }

  function start() {
    if (game.state !== 'title' && game.state !== 'loading') return;
    ensureAudio();
    audio.setMusic?.('intro');
    resetRun();
    game.state = 'intro';
    game.introStart = game.elapsed;
    game.fallbackLook = true;
    game.weapon.setVisible?.(false);
    ui.showIntro?.();
  }

  function finishIntro() {
    if (game.state !== 'intro') return;
    game.state = 'playing';
    game.stats.time = 0;
    game.player.pos.copy(game.spawnPos);
    game.player.yaw = 0;
    game.player.pitch = 0.006;
    game.player.onGround = true;
    game.camera.fov = BASE_FOV;
    game.camera.updateProjectionMatrix();
    game.fov = BASE_FOV;
    game.weapon.setVisible?.(true);
    document.activeElement?.blur?.();
    ui.showHUD?.();
    ui.crosshair?.({ visible: true, spread: 0.18, aim: false });
    audio.setMusic?.('explore');
    audio.setIntensity?.(0.16);
    game.fallbackLook = true;
    game.requestLock();
    // Opening briefing
    after(0.55, () => {
      if (game.state !== 'playing') return;
      ui.announce?.({
        kicker: '第 17 记忆层 · 逆位之城',
        title: '找回被遗忘的出口',
        subtitle: '稳定三座记忆锚点，让崩塌的逆位空间重新对齐。',
        duration: 4400,
      });
    });
    scheduleDialogue(1.3, '灯塔 / LIGHTHOUSE', '建筑师，听得到吗？你在第 17 层记忆的夹缝里。', 4500);
    after(6.1, () => {
      if (game.state === 'playing' && game.phase === 'explore' && game.anchorsSynced === 0) {
        ui.subtitle?.({
          speaker: '灯塔 / LIGHTHOUSE',
          text: '找到最近的记忆锚点。它能把正在崩塌的空间钉住。',
          duration: 4500,
        });
      }
    });
    after(0.7, () => {
      if (game.state === 'playing' && !game.pointerLocked) {
        ui.showHint?.('移动鼠标环视 · 点击画面锁定视角 · ESC 暂停', 3800);
      }
    });
    game.snapCameraToPlayer();
  }

  function skipIntro() {
    if (game.state !== 'intro') return;
    try { ui.skipIntro?.(); } catch (_) { /* ignore */ }
    finishIntro();
  }
  function onIntroFinished() {
    finishIntro();
  }

  // ── input & pointer lock ──────────────────────────────────────────────────
  function requestLock() {
    game.fallbackLook = true;
    if (!canvas.requestPointerLock) return;
    try {
      const res = canvas.requestPointerLock();
      if (res && typeof res.catch === 'function') {
        res.catch(() => { game.fallbackLook = true; });
      }
    } catch (_) {
      game.fallbackLook = true;
    }
  }

  function onPointerLockChange() {
    const locked = document.pointerLockElement === canvas;
    game.pointerLocked = locked;
    if (locked) {
      game.fallbackLook = false;
    } else if (game.state === 'playing') {
      game.fallbackLook = true;
      game.pause();
    }
  }

  function pause() {
    if (game.state !== 'playing') return;
    game.state = 'paused';
    game.input.fire = false;
    game.input.aim = false;
    game.input.keys.clear();
    game.firing = false;
    if (document.pointerLockElement === canvas) {
      try { document.exitPointerLock(); } catch (_) { /* ignore */ }
    }
    audio.setPaused?.(true);
    if (document.pointerLockElement !== canvas) game.fallbackLook = true;
    ui.crosshair?.({ visible: false });
    ui.prompt?.({ visible: false });
    game.promptSig = 'hidden';
    ui.waypoint?.({ visible: false });
    ui.showPause?.();
  }

  function resume() {
    if (game.state !== 'paused') return;
    game.state = 'playing';
    game.iFrames = Math.max(game.iFrames, 0.6);
    audio.setPaused?.(false);
    ui.hidePause?.();
    ui.crosshair?.({ visible: true, spread: 0.18, aim: false });
    game.fallbackLook = true;
    document.activeElement?.blur?.();
    game.requestLock();
    after(0.55, () => {
      if (game.state === 'playing' && !game.pointerLocked) {
        ui.showHint?.('点击画面锁定视角 · ESC 暂停', 3200);
      }
    });
  }

  function onRestart() {
    if (game.state === 'victory') {
      window.location.reload();
      return;
    }
    if (game.state === 'paused') {
      restartChapter();
      return;
    }
    if (game.state === 'dead') {
      restartFromCheckpoint();
    }
  }

  function restartChapter() {
    if (game.state !== 'paused' && game.state !== 'dead') return;
    ui.hidePause?.();
    game.state = 'playing';
    resetRun();
    game.health = game.maxHealth;
    game.ammo = game.magSize;
    game.iFrames = 1.2;
    game.weapon.setVisible?.(true);
    game.player.pos.copy(game.spawnPos);
    game.player.yaw = 0;
    game.player.pitch = 0.006;
    game.player.vel.set(0, 0, 0);
    game.player.vy = 0;
    game.player.onGround = true;
    game.fov = BASE_FOV;
    camera.fov = BASE_FOV;
    camera.updateProjectionMatrix();
    post.setDeath(0);
    post.setDamage(0);
    post.setLowHealth(0);
    post.flash(0.14);
    ui.setVignette?.(0);
    ui.setBoss?.({ active: false });
    ui.showHUD?.();
    ui.crosshair?.({ visible: true, spread: 0.18, aim: false });
    ui.prompt?.({ visible: false });
    ui.waypoint?.({ visible: false });
    game.promptSig = 'hidden';
    audio.setPaused?.(false);
    audio.setMusic?.('explore');
    audio.setIntensity?.(0.16);
    game.snapCameraToPlayer();
    game.fallbackLook = true;
    document.activeElement?.blur?.();
    game.requestLock();
    after(0.5, () => {
      if (game.state !== 'playing') return;
      ui.announce?.({
        kicker: '记忆重置 · MEMORY RESET',
        title: '重新进入逆位之城',
        subtitle: '三座锚点回到沉睡。让它们再次对齐。',
        duration: 2800,
      });
    });
    scheduleDialogue(1.4, '灯塔 / LIGHTHOUSE', '记忆被翻回了第一页。别担心——你走过的路，我都记得。', 4200);
    game.syncHUD();
    game.updateBossBar();
  }

  function onReturnToTitle() {
    window.location.reload();
  }

  function applySettings(next) {
    if (!next || typeof next !== 'object') return;
    if (Number.isFinite(Number(next.sensitivity))) {
      game.settings.sensitivity = clamp(Number(next.sensitivity), 0.4, 2.5);
    }
    if (Number.isFinite(Number(next.volume))) {
      game.settings.volume = clamp(Number(next.volume), 0, 1);
      if (game.audioReady) audio.setVolume?.(game.settings.volume);
    }
    if (['cinematic', 'balanced', 'performance'].includes(next.quality)) {
      game.settings.quality = next.quality;
      if (game.settings.quality !== game._appliedQuality) {
        game._appliedQuality = game.settings.quality;
        try { world.setQuality?.(game.settings.quality); } catch (_) { /* optional */ }
        game.resize();
      }
    }
  }

  function resize() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    game.width = w;
    game.height = h;
    const dpr = dprFor(game.settings.quality);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.resize(w, h, dpr);
    world.resize?.(w, h);
  }

  // ── camera helpers ────────────────────────────────────────────────────────
  function snapCameraToPlayer() {
    const p = game.player.pos;
    const yaw = game.player.yaw;
    camera.rotation.order = 'YXZ';
    camera.position.set(p.x, p.y + EYE_HEIGHT, p.z);
    camera.rotation.set(game.player.pitch, yaw, 0, 'YXZ');
    camera.fov = BASE_FOV;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    game.fov = BASE_FOV;
  }

  function updateIntroCamera() {
    const t = clamp((game.elapsed - game.introStart) / 8.2, 0, 1);
    const e = t * t * (3 - 2 * t);
    const sx = 6.2, sy = 5.8, sz = 36.0;
    const ex = game.player.pos.x, ey = game.player.pos.y + EYE_HEIGHT, ez = game.player.pos.z;
    camera.position.set(
      sx + (ex - sx) * e,
      sy + (ey - sy) * e,
      sz + (ez - sz) * e,
    );
    const t1 = new THREE.Vector3(0, 8.8, -29);
    const t2 = new THREE.Vector3(0, 2.05, -22);
    const look = t1.lerp(t2, e);
    camera.lookAt(look);
    camera.fov = 56 + (BASE_FOV - 56) * e;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  function updateTitleCamera() {
    const t = game.elapsed;
    camera.position.set(
      5.6 + Math.sin(t * 0.072) * 0.72,
      4.15 + Math.sin(t * 0.11) * 0.22,
      31.5 + Math.sin(t * 0.061) * 0.52,
    );
    camera.lookAt(-1.0 + Math.sin(t * 0.047) * 0.55, 9.0 + Math.sin(t * 0.083) * 0.32, -22);
    if (Math.abs(camera.fov - TITLE_FOV) > 0.01) {
      camera.fov = TITLE_FOV;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
  }

  // ── damage / death ────────────────────────────────────────────────────────
  function takeDamage(amount, source, kind = 'hit') {
    if (game.state !== 'playing' || game.godMode) return;
    if (game.iFrames > 0) return;
    const dmg = Math.max(0, Number(amount) || 0);
    if (!dmg) return;
    game.iFrames = 0.27;
    game.health = Math.max(0, game.health - dmg);
    game.damagePulse = Math.min(1, game.damagePulse + dmg / 34);
    game.shake = Math.min(1.4, game.shake + 0.48 + dmg * 0.018);
    let angle = 0;
    if (source && Number.isFinite(source.x)) {
      const dx = source.x - game.player.pos.x;
      const dz = source.z - game.player.pos.z;
      const fx = -Math.sin(game.player.yaw);
      const fz = -Math.cos(game.player.yaw);
      const rx = Math.cos(game.player.yaw);
      const rz = -Math.sin(game.player.yaw);
      angle = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
    }
    ui.damage?.({ angle, intensity: clamp(dmg / 20, 0.35, 1) });
    audio.sfx?.('playerHurt', { heavy: dmg >= 18 });
    game.syncHUD();
    if (game.health <= 0) game.die(kind);
  }

  function die() {
    if (game.state !== 'playing') return;
    game.health = 0;
    game.state = 'dead';
    game.deathT = 0;
    game.deathShown = false;
    game.input.fire = false;
    game.input.aim = false;
    game.input.keys.clear();
    game.firing = false;
    game.reloading = false;
    game.aiming = false;
    game.sprinting = false;
    game.combatLevel = 0.2;
    game.deathStats = {
      time: game.stats.time,
      kills: game.stats.kills,
      accuracy: game.stats.shots > 0 ? Math.round((game.stats.hits / game.stats.shots) * 100) : 0,
      anchors: game.anchorsSynced,
      score: game.stats.score,
      health: 0,
    };
    clearTimers();
    if (document.pointerLockElement === canvas) {
      try { document.exitPointerLock(); } catch (_) { /* ignore */ }
    }
    audio.setPaused?.(false);
    audio.setMusic?.('death');
    audio.sfx?.('playerDeath');
    post.setDeath(1);
    post.setLowHealth(0);
    post.setDamage(1);
    game.damagePulse = 1;
    ui.crosshair?.({ visible: false });
    ui.prompt?.({ visible: false });
    game.promptSig = 'hidden';
    ui.waypoint?.({ visible: false });
    ui.setVignette?.(0.35);
    ui.hideHUD?.();
    game.weapon.cancelReload?.();
  }

  function updateDeathCamera(dt) {
    game.deathT += dt;
    const k = clamp(game.deathT / 1.05, 0, 1);
    const e = k * k * (3 - 2 * k);
    const p = game.player.pos;
    camera.rotation.order = 'YXZ';
    camera.position.set(
      p.x + Math.sin(game.deathT * 13) * 0.03 * (1 - e),
      p.y + EYE_HEIGHT - e * 1.28,
      p.z - e * 0.2,
    );
    camera.rotation.set(game.player.pitch - e * 0.32, game.player.yaw + e * 0.12, e * 0.52, 'YXZ');
    camera.updateMatrixWorld(true);
  }

  function restartFromCheckpoint() {
    const wasPaused = game.state === 'paused';
    ui.hidePause?.();
    ui.hideDeath?.();
    enemies.clear?.();
    clearPickups();
    clearTransientEffects();
    game.sparks.clear();
    clearTimers();
    game.input.fire = false;
    game.input.aim = false;
    game.input.keys.clear();
    game.reloading = false;
    game.reloadTimer = 0;
    game.autoReloadDelay = 0;
    game.fireCooldown = 0;
    game.spreadHeat = 0;
    game.abilityCd = 0;
    game.health = game.maxHealth;
    game.ammo = game.magSize;
    game.iFrames = 1.3;
    game.damagePulse = 0;
    game.shake = 0;
    game.recoilPitch = 0;
    game.recoilYaw = 0;
    game.aiming = false;
    game.aimBlend = 0;
    game.sprinting = false;
    game.movingNorm = 0;
    game.lookDX = 0;
    game.lookDY = 0;
    game.landOffset = 0;
    game.bobAmp = 0;
    game.stepTimer = 0;
    game.deathT = 0;
    game.deathShown = false;
    game.deathStats = null;
    game.victoryPending = 0;
    game.bossDefeated = false;
    game.bossCounted = false;
    game.bossSpawned = false;
    game.wave = null;
    game.promptSig = 'hidden';
    game.weapon.cancelReload?.();
    game.weapon.setVisible?.(true);
    game.fov = BASE_FOV;
    camera.fov = BASE_FOV;
    camera.updateProjectionMatrix();
    post.setDeath(0);
    post.setDamage(0);
    post.setLowHealth(0);
    post.flash(0.16);
    ui.setVignette?.(0);
    audio.setPaused?.(false);

    if (game.anchorsSynced >= 3) {
      for (let i = 0; i < 3; i++) world.setAnchorState?.(i, 'synced');
      world.setBossActive?.(true);
      game.phase = 'bossIntro';
      game.pendingBossSpawn = 1.9;
      game.bossActive = true;
      game.bossPos.copy(BOSS_CORE_TARGET);
      game.player.pos.copy(BOSS_STAGE_POS);
      game.resolveCircle(game.player.pos, PLAYER_RADIUS);
      game.player.yaw = BOSS_STAGE_YAW;
      game.player.pitch = BOSS_STAGE_PITCH;
      game.objective = {
        index: 3,
        total: 3,
        title: '再次面对遗忘之核',
        detail: '它正在重新凝聚 — 准备迎战',
        count: null,
        countTotal: null,
      };
      ui.setBoss?.({ active: false });
      game._bossShown = false;
      audio.setMusic?.('boss');
      audio.setIntensity?.(0.75);
      after(0.4, () => {
        if (game.state === 'playing') {
          ui.announce?.({
            kicker: '记忆重连 · RECONNECTED',
            title: '它仍在等待',
            subtitle: '三座锚点仍在共振。击碎遗忘之核，完成重写。',
            duration: 2900,
          });
        }
      });
      scheduleDialogue(1.1, '灯塔 / LIGHTHOUSE', '撑住，建筑师。核心还没有消失——它在重新凝聚。', 4200);
    } else {
      for (let i = 0; i < 3; i++) world.setAnchorState?.(i, i < game.anchorsSynced ? 'synced' : 'dormant');
      world.setBossActive?.(false);
      game.phase = 'explore';
      game.bossActive = false;
      game.pendingBossSpawn = 0;
      game.objective = makeExploreObjective(game.anchorsSynced);
      let px = game.spawnPos.x;
      let pz = game.spawnPos.z;
      let tx = game.anchors[game.anchorsSynced].position.x;
      let tz = game.anchors[game.anchorsSynced].position.z;
      if (game.anchorsSynced > 0) {
        const a = game.anchors[game.anchorsSynced - 1].position;
        const len = Math.hypot(a.x, a.z) || 1;
        px = a.x - (a.x / len) * 4.2;
        pz = a.z - (a.z / len) * 4.2;
      }
      const dx = tx - px;
      const dz = tz - pz;
      game.player.pos.set(px, 0, pz);
      game.resolveCircle(game.player.pos, PLAYER_RADIUS);
      game.player.yaw = Math.atan2(-dx, -dz);
      game.player.pitch = 0.01;
      ui.setBoss?.({ active: false });
      game._bossShown = false;
      audio.setMusic?.('explore');
      audio.setIntensity?.(0.16);
      after(0.4, () => {
        if (game.state === 'playing') {
          ui.announce?.({
            kicker: '记忆重连 · RECONNECTED',
            title: game.anchorsSynced === 0 ? '重新苏醒' : '从锚点归来',
            subtitle: game.anchorsSynced === 0 ? '空间尚未稳定。再次寻找记忆锚点。' : '锚点仍在共鸣。继续完成同步。',
            duration: 2700,
          });
        }
      });
      scheduleDialogue(1.0, '灯塔 / LIGHTHOUSE', '记忆把你送回来了。别浪费这一次。', 3800);
    }
    game.player.vel.set(0, 0, 0);
    game.player.vy = 0;
    game.player.onGround = true;
    game.state = 'playing';
    game.damagePulse = 0;
    game.combatLevel = game.phase === 'bossIntro' ? 0.6 : 0.16;
    game.snapCameraToPlayer();
    camera.fov = BASE_FOV;
    camera.updateProjectionMatrix();
    ui.showHUD?.();
    ui.crosshair?.({ visible: true, spread: 0.18, aim: false });
    ui.prompt?.({ visible: false });
    ui.waypoint?.({ visible: false });
    game.fallbackLook = true;
    document.activeElement?.blur?.();
    game.requestLock();
    after(0.55, () => {
      if (game.state === 'playing' && !game.pointerLocked) {
        ui.showHint?.('点击画面锁定视角 · ESC 暂停', 3200);
      }
    });
    if (wasPaused) audio.setPaused?.(false);
    game.syncHUD();
    game.updateBossBar();
  }

  function enterVictory() {
    if (game.state === 'victory') return;
    game.state = 'victory';
    game.victoryT = 0;
    game.phase = 'victory';
    game.bossDefeated = true;
    game.combatLevel = 0;
    game.input.fire = false;
    game.input.aim = false;
    game.input.keys.clear();
    game.firing = false;
    game.reloading = false;
    game.aiming = false;
    game.sprinting = false;
    clearTimers();
    if (document.pointerLockElement === canvas) {
      try { document.exitPointerLock(); } catch (_) { /* ignore */ }
    }
    enemies.clear?.();
    clearPickups();
    clearTransientEffects();
    weapon.setVisible?.(false);
    post.setVictory(1);
    post.setLowHealth(0);
    post.setDamage(0);
    post.flash(0.5);
    ui.crosshair?.({ visible: false });
    ui.prompt?.({ visible: false });
    game.promptSig = 'hidden';
    ui.waypoint?.({ visible: false });
    ui.setBoss?.({ active: false });
    game._bossShown = false;
    ui.setVignette?.(0);
    ui.hideHUD?.();
    audio.setPaused?.(false);
    audio.setMusic?.('victory');
    audio.sfx?.('victory');
    world.setVictory?.();
    game.victoryCamPos.copy(camera.position);
    const stats = {
      time: game.stats.time,
      kills: game.stats.kills,
      accuracy: game.stats.shots > 0 ? Math.round((game.stats.hits / game.stats.shots) * 100) : 0,
      headshots: game.stats.headshots,
      anchors: 3,
      score: game.stats.score,
    };
    game.victoryStats = stats;
    ui.showVictory?.(stats);
  }

  // ── anchor / wave logic ───────────────────────────────────────────────────
  function pickSpawnPoint(kind) {
    const candidates = game.spawnPoints;
    if (!candidates.length) return game.spawnPos.clone().add(new THREE.Vector3(rand(-5, 5), 0, -8));
    const px = game.player.pos.x;
    const pz = game.player.pos.z;
    const scored = candidates.map((p, i) => ({ i, p, d: Math.hypot(p.x - px, p.z - pz) }));
    const minD = kind === 'warden' ? 12 : 9;
    let pool = scored.filter((s) => s.d >= minD && s.i !== game.lastSpawnIdx);
    if (!pool.length) pool = scored.filter((s) => s.i !== game.lastSpawnIdx);
    if (!pool.length) pool = scored;
    // Prefer spawn gates close enough that the fight comes to the player,
    // while keeping some randomness so the wave can flank from two sides.
    const near = pool.filter((s) => s.d <= 30);
    if (near.length) pool = near;
    pool.sort((a, b) => a.d - b.d);
    const top = pool.slice(0, Math.min(4, pool.length));
    const chosen = pick(top);
    game.lastSpawnIdx = chosen.i;
    const out = chosen.p.clone();
    out.x += rand(-1.4, 1.4);
    out.z += rand(-1.4, 1.4);
    out.y = 0;
    resolveCircle(out, 0.9);
    return out;
  }

  function spawnWaveEnemy(kind, w) {
    const p = pickSpawnPoint(kind);
    enemies.spawn?.(kind, p);
  }

  function updateWave(dt) {
    if (!game.wave) return;
    if (game.phase !== 'hold') return;
    const w = game.wave;
    if (w.toSpawn.length) {
      w.spawnTimer -= dt;
      if (w.spawnTimer <= 0) {
        const kind = w.toSpawn.shift();
        spawnWaveEnemy(kind, w);
        w.spawnTimer = w.interval * rand(0.82, 1.18);
      }
    }
    const alive = enemies.getAliveCount?.() ?? 0;
    const remaining = w.toSpawn.length + alive;
    if (game.objective && game.objective.count != null) {
      game.objective.count = remaining;
    }
    if (w.toSpawn.length === 0 && alive === 0) {
      game.completeAnchor(w.index);
    }
  }

  function startAnchor(index) {
    if (game.state !== 'playing' || game.phase !== 'explore') return false;
    if (index !== game.anchorsSynced || index >= 3) return false;
    const a = game.anchors[index];
    const d = Math.hypot(game.player.pos.x - a.position.x, game.player.pos.z - a.position.z);
    if (d > 6.5) return false;
    const def = WAVES[index];
    game.wave = {
      index,
      total: def.types.length,
      toSpawn: def.types.slice(),
      spawnTimer: def.delay,
      interval: def.interval,
    };
    game.phase = 'hold';
    game.objective = {
      index,
      total: 3,
      title: '守住记忆锚点',
      detail: '清除所有被信标引来的清除者',
      count: def.types.length,
      countTotal: def.types.length,
    };
    world.setAnchorState?.(index, 'active');
    world.pulseAnchor?.(index);
    audio.sfx?.('anchorStart');
    audio.setMusic?.('combat');
    audio.setIntensity?.(0.7);
    post.pulse?.(0.45);
    post.flash?.(0.16);
    game.shake = Math.max(game.shake, 0.35);
    game.setPrompt(false);
    ui.announce?.({
      kicker: `记忆锚点 ${ROMAN[index]} · 校准开始`,
      title: '守住信标',
      subtitle: '清除者正被锚点的光吸引而来。别让它们靠近。',
      duration: 3000,
    });
    scheduleDialogue(0.35, '灯塔 / LIGHTHOUSE', '它们来了。守住锚点，建筑师。', 3300);
    game.syncHUD();
    return true;
  }

  function completeAnchor(index) {
    if (game.phase !== 'hold' || !game.wave) return;
    const w = game.wave;
    game.wave = null;
    game.phase = 'explore';
    game.anchorsSynced = Math.max(game.anchorsSynced, index + 1);
    world.setAnchorState?.(index, 'synced');
    world.pulseAnchor?.(index);
    game.health = Math.min(game.maxHealth, game.health + ANCHOR_HEAL);
    game.stats.score += ANCHOR_BONUS;
    game.stats.anchors = game.anchorsSynced;
    audio.sfx?.('waveClear');
    audio.sfx?.('anchorSynced');
    audio.setIntensity?.(0.16);
    audio.setMusic?.(game.anchorsSynced >= 3 ? 'boss' : 'explore');
    post.pulse?.(0.8);
    post.flash?.(0.34);
    game.shake = Math.max(game.shake, 0.32);
    ui.prompt?.({ visible: false });
    game.promptSig = 'hidden';
    if (game.anchorsSynced >= 3) {
      ui.announce?.({
        kicker: '三座记忆锚点 · 已对齐',
        title: '倒悬的城市，正在归位',
        subtitle: '但是——城市的心口，裂开了。',
        duration: 3300,
      });
      scheduleDialogue(1.1, '灯塔 / LIGHTHOUSE', '三座锚点已对齐……等等。核心在动。它醒了。', 4300);
      game.beginBossSequence();
    } else {
      game.objective = makeExploreObjective(game.anchorsSynced);
      ui.announce?.({
        kicker: `记忆锚点 ${ROMAN[index]} · 已稳定`,
        title: '逆位空间正在归位',
        subtitle: game.anchorsSynced === 1 ? '下一座锚点在广场东侧。跟随信标。' : '最后一座锚点在城市的正前方——心口处。',
        duration: 3100,
      });
      scheduleDialogue(
        1.0,
        '灯塔 / LIGHTHOUSE',
        game.anchorsSynced === 1 ? '干得漂亮。第二座锚点在你右侧，钟楼残影下。' : '记忆正在回流……只剩最后一座了。它就在城市的心口。',
        4200,
      );
    }
    game.syncHUD();
    game.updateBossBar();
  }

  function beginBossSequence() {
    game.phase = 'bossIntro';
    game.wave = null;
    // The alignment shock hurls the Architect clear of anchor III, opening a
    // clean line of sight to the thing tearing its way out of the monolith.
    game.player.pos.copy(BOSS_STAGE_POS);
    game.resolveCircle(game.player.pos, PLAYER_RADIUS);
    game.player.vel.set(0, 0, 0);
    game.player.vy = 0;
    game.player.onGround = true;
    game.player.yaw = BOSS_STAGE_YAW;
    game.player.pitch = BOSS_STAGE_PITCH;
    game.recoilPitch = 0;
    game.recoilYaw = 0;
    game.bobAmp = 0;
    game.landOffset = 0;
    game.snapCameraToPlayer();
    game.camera.fov = BASE_FOV;
    game.camera.updateProjectionMatrix();
    game.pendingBossSpawn = 2.6;
    game.bossSpawned = false;
    game.bossCounted = false;
    game.bossActive = true;
    game.bossDefeated = false;
    game.objective = {
      index: 3,
      total: 3,
      title: '终焉将至',
      detail: '有什么东西正在从城市的心口醒来',
      count: null,
      countTotal: null,
    };
    world.setBossActive?.(true);
    audio.setMusic?.('boss');
    audio.setIntensity?.(0.72);
    post.flash?.(0.62);
    game.shake = Math.max(game.shake, 0.8);
    ui.setBoss?.({ active: false });
    game._bossShown = false;
    ui.announce?.({
      kicker: '记忆临界 · CRITICAL',
      title: '终焉将至',
      subtitle: '三座锚点已对齐。城市的心口，裂开了。',
      duration: 3100,
    });
    scheduleDialogue(0.8, '灯塔 / LIGHTHOUSE', '别停！它正在从裂隙里出来——准备迎战。', 3800);
    game.syncHUD();
  }

  function spawnBossNow() {
    if (game.bossSpawned) return;
    game.bossSpawned = true;
    game.pendingBossSpawn = 0;
    game.phase = 'boss';
    game.bossActive = true;
    game.bossCounted = false;
    game.bossDefeated = false;
    game.objective = makeBossObjective();
    try {
      enemies.spawnBoss?.(BOSS_SPAWN_POS.clone());
    } catch (err) { /* enemy module must never break loop */ }
    game.bossPos.copy(BOSS_CORE_TARGET);
    game._bossShown = true;
    ui.setBoss?.({
      active: true,
      name: '遗忘之核',
      subtitle: 'THE ERASER · 记忆清除协议',
      health: 1,
      phase: 1,
    });
    audio.setMusic?.('boss');
    audio.setIntensity?.(1);
    post.flash?.(0.5);
    game.shake = Math.max(game.shake, 0.7);
    ui.announce?.({
      kicker: '清除协议 · 零',
      title: '遗忘之核',
      subtitle: 'THE ERASER — 击碎暴露的灼热核心',
      duration: 3800,
    });
    scheduleDialogue(0.9, '灯塔 / LIGHTHOUSE', '那是「遗忘之核」。它没有实体，只有执念——瞄准它胸膛里的光。', 5000);
    scheduleDialogue(7.4, '灯塔 / LIGHTHOUSE', '它会召唤清除者，也会撕裂地面。看准红圈，别停在原地！', 4800);
    game.syncHUD();
  }

  function updateBossIntro(dt) {
    if (game.pendingBossSpawn > 0) {
      game.pendingBossSpawn -= dt;
      if (game.pendingBossSpawn <= 0) {
        game.pendingBossSpawn = 0;
        spawnBossNow();
      }
    }
  }

  // ── enemy events ──────────────────────────────────────────────────────────
  function handleEnemyKilled(e) {
    if (!e || game.state === 'victory') return;
    if (e.kind === 'boss') {
      if (game.bossCounted) return;
      game.bossCounted = true;
      game.stats.kills++;
      if (e.headshot) game.stats.headshots++;
      const pts = ENEMY_INFO.boss.score + (e.headshot ? 50 : 0);
      game.stats.score += pts;
      return;
    }
    const info = ENEMY_INFO[e.kind] || ENEMY_INFO.stalker;
    game.stats.kills++;
    if (e.headshot) game.stats.headshots++;
    const pts = info.score + (e.headshot ? 25 : 0);
    game.stats.score += pts;
    const pos = e.position && e.position.isVector3 ? e.position : null;
    game.maybeDropPickup(pos, e.kind);
    if (game.state === 'playing') {
      ui.notify?.({
        title: info.title,
        subtitle: e.headshot ? '精准抹除' : '已抹除',
        points: pts,
        kind: e.headshot ? 'headshot' : 'kill',
      });
      audio.sfx?.('kill', { headshot: !!e.headshot });
    }
    game.syncHUD();
  }

  function handleBossKilled(e) {
    if (game.bossCounted) return;
    game.bossCounted = true;
    game.bossDefeated = true;
    game.stats.kills++;
    if (e && e.headshot) game.stats.headshots++;
    const pts = ENEMY_INFO.boss.score + 50;
    game.stats.score += pts;
    game.phase = 'bossDeath';
    game._bossShown = false;
    ui.setBoss?.({ active: false });
    ui.notify?.({
      title: ENEMY_INFO.boss.title,
      subtitle: '已抹除 · 记忆正在重写',
      points: pts,
      kind: 'kill',
    });
    ui.waypoint?.({ visible: false });
    audio.sfx?.('kill', { heavy: true });
    post.flash?.(0.7);
    post.pulse?.(1);
    game.shake = Math.max(game.shake, 0.9);
    game.victoryPending = 0.95;
    game.syncHUD();
  }

  function onEnemyEvent(e) {
    if (!e || !e.type) return;
    switch (e.type) {
      case 'playerDamage':
        game.takeDamage(e.amount, e.source, e.kind);
        break;
      case 'enemyKilled':
        game.handleEnemyKilled(e);
        break;
      case 'bossSpawned':
        game.bossActive = true;
        break;
      case 'bossPhase': {
        const phase = e.phase || 2;
        post.flash?.(0.3);
        game.shake = Math.max(game.shake, 0.55);
        scheduleDialogue(
          0.05,
          '灯塔 / LIGHTHOUSE',
          phase === 2 ? '它在剥离记忆的边界——离开地上的红圈！' : '核心正在失控！别停下，建筑师！',
          3800,
        );
        ui.notify?.({
          title: `遗忘之核 · 阶段 ${phase === 2 ? 'II' : 'III'}`,
          subtitle: phase === 2 ? '记忆剥离' : '终末紊乱',
          kind: 'info',
        });
        break;
      }
      case 'bossKilled':
        game.handleBossKilled(e);
        break;
      default:
        break;
    }
  }

  // ── pickups ───────────────────────────────────────────────────────────────
  function maybeDropPickup(pos, kind) {
    if (!pos) return;
    if (kind === 'boss') return;
    if (game.pickups.length >= 7) return;
    const chance = game.health < 55 ? 0.62 : 0.32;
    if (Math.random() > chance) return;
    game.spawnPickup(pos);
  }

  function spawnPickup(pos) {
    const p = new THREE.Vector3(pos.x + rand(-0.5, 0.5), 0, pos.z + rand(-0.5, 0.5));
    resolveCircle(p, 0.6);
    const group = new THREE.Group();
    const crystal = new THREE.Mesh(pickupGeo, pickupMat);
    crystal.scale.set(1, 1.45, 1);
    group.add(crystal);
    const glow = new THREE.Sprite(pickupGlowMat);
    glow.scale.set(1.7, 1.7, 1);
    group.add(glow);
    group.position.set(p.x, 1.0, p.z);
    scene.add(group);
    game.pickups.push({ group, crystal, age: 0, x: p.x, z: p.z, phase: rand(0, Math.PI * 2) });
  }

  function removePickup(index) {
    const it = game.pickups[index];
    if (!it) return;
    scene.remove(it.group);
    game.pickups.splice(index, 1);
  }

  function clearPickups() {
    for (const it of game.pickups) scene.remove(it.group);
    game.pickups.length = 0;
  }

  function updatePickups(dt) {
    for (let i = game.pickups.length - 1; i >= 0; i--) {
      const it = game.pickups[i];
      it.age += dt;
      it.crystal.rotation.y += dt * 1.7;
      it.crystal.rotation.x = Math.sin(it.age * 1.3 + it.phase) * 0.35;
      it.group.position.y = 1.0 + Math.sin(it.age * 2.3 + it.phase) * 0.17;
      const d = Math.hypot(it.x - game.player.pos.x, it.z - game.player.pos.z);
      if (d < 2.25 && it.age > 0.35 && game.health < game.maxHealth) {
        game.health = Math.min(game.maxHealth, game.health + PICKUP_HEAL);
        audio.sfx?.('pickup');
        ui.notify?.({ title: '记忆碎片', subtitle: `稳定度 +${PICKUP_HEAL}`, kind: 'info' });
        post.flash?.(0.1);
        game.removePickup(i);
        game.syncHUD();
        continue;
      }
      if (it.age > 28) game.removePickup(i);
    }
  }

  // ── interactions / abilities / weapon ───────────────────────────────────
  function setPrompt(visible, text = '', progress = null) {
    const sig = visible ? `${text}|${progress}` : 'hidden';
    if (sig === game.promptSig) return;
    game.promptSig = sig;
    if (visible) ui.prompt?.({ visible: true, key: 'E', text, progress });
    else ui.prompt?.({ visible: false });
  }

  function updateInteractionPrompt() {
    if (game.phase === 'explore' && game.anchorsSynced < 3) {
      const a = game.anchors[game.anchorsSynced].position;
      const d = Math.hypot(game.player.pos.x - a.x, game.player.pos.z - a.z);
      if (d <= 5.8) {
        game.setPrompt(true, '同步记忆锚点', null);
        return;
      }
    }
    game.setPrompt(false);
  }

  function tryInteract() {
    if (game.state !== 'playing' || game.phase !== 'explore') return;
    if (game.anchorsSynced >= 3) return;
    const a = game.anchors[game.anchorsSynced].position;
    const d = Math.hypot(game.player.pos.x - a.x, game.player.pos.z - a.z);
    if (d <= 6.5) game.startAnchor(game.anchorsSynced);
  }

  function tryJump() {
    if (game.state !== 'playing') return;
    if (!game.player.onGround || game.player.vy > 0.1) return;
    game.player.vy = JUMP_VELOCITY;
    game.player.onGround = false;
    audio.sfx?.('jump');
  }

  function useAbility() {
    if (game.state !== 'playing' || game.abilityCd > 0) return false;
    game.abilityCd = ABILITY_COOLDOWN;
    audio.sfx?.('ability');
    post.pulse?.(1);
    post.flash?.(0.12);
    game.shake = Math.max(game.shake, 0.62);
    game.recoilPitch += 0.018;
    const center = new THREE.Vector3(game.player.pos.x, 1.15, game.player.pos.z);
    try { enemies.areaDamage?.(center, ABILITY_RADIUS, ABILITY_DAMAGE); } catch (_) { /* ignore */ }
    game.addShockwave(center);
    game.sparks.burst(center.clone().setY(1.0), [0.7, 2.4, 3.2], 34, 8.5, 0.7, 0.6, 0.8, 1.8, 2.2);
    game.syncHUD();
    return true;
  }

  function startReload() {
    if (game.state !== 'playing' || game.reloading || game.ammo >= game.magSize) return;
    game.reloading = true;
    game.reloadTotal = RELOAD_TIME;
    game.reloadTimer = RELOAD_TIME;
    game.autoReloadDelay = 0;
    game.aiming = false;
    game.weapon.startReload?.(RELOAD_TIME);
    audio.sfx?.('reloadStart');
    game.syncHUD();
  }

  function shoot() {
    game.ammo = Math.max(0, game.ammo - 1);
    game.stats.shots++;
    game.firing = true;
    game.spreadHeat = Math.min(1, game.spreadHeat + 0.15);
    const ads = game.aimBlend > 0.55;
    game.recoilPitch = Math.min(0.12, game.recoilPitch + (ads ? 0.0072 : 0.0118));
    game.recoilYaw = clamp(game.recoilYaw + rand(-0.0048, 0.0048), -0.035, 0.035);
    game.shake = Math.min(1.2, game.shake + 0.05);

    audio.sfx?.('rifleFire');
    audio.sfx?.('rifleTail');
    let muzzle = null;
    try {
      const res = game.weapon.fire?.();
      if (res && res.isVector3) muzzle = res;
      else if (res && res.muzzle && res.muzzle.isVector3) muzzle = res.muzzle;
    } catch (_) { /* ignore */ }
    const origin = new THREE.Vector3().copy(camera.position);
    if (!muzzle) {
      muzzle = origin.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 0.7);
    }
    camera.updateMatrixWorld(true);

    const dir = camera.getWorldDirection(new THREE.Vector3());
    const spread = (ads ? SHOT_SPREAD_ADS : SHOT_SPREAD_HIP) + game.movingNorm * 0.0055 + game.spreadHeat * 0.0042 + (game.player.onGround ? 0 : 0.006);
    const theta = Math.random() * Math.PI * 2;
    const rad = Math.sqrt(Math.random()) * spread;
    const rightV = new THREE.Vector3(Math.cos(game.player.yaw), 0, -Math.sin(game.player.yaw));
    dir.addScaledVector(rightV, Math.cos(theta) * rad);
    dir.y += Math.sin(theta) * rad * 0.8;
    dir.normalize();

    let hit = null;
    try { hit = enemies.hitscan?.(origin, dir, BODY_DAMAGE); } catch (_) { hit = null; }

    let endPoint = null;
    if (hit && hit.hit && hit.point && hit.point.isVector3) {
      endPoint = hit.point.clone();
      game.stats.hits++;
      const kind = hit.killed ? 'kill' : (hit.headshot ? 'head' : 'hit');
      ui.hitmarker?.(kind);
      audio.sfx?.(hit.headshot ? 'headshot' : 'hit');
      if (hit.killed) audio.sfx?.('kill', { headshot: !!hit.headshot });
      game.sparks.burst(endPoint, [2.8, 1.05, 0.36], hit.killed ? 14 : 7, 3.2, 0.38, 0.12, 0.4, 5.0, 2.8);
      if (hit.killed) {
        game.sparks.burst(endPoint, [2.4, 0.8, 0.25], 10, 4.8, 0.62, 0.3, 0.6, 4.0, 1.8);
      }
    } else {
      let wh = null;
      try { wh = world.raycast?.(origin, dir); } catch (_) { wh = null; }
      if (wh && wh.point && wh.point.isVector3) {
        endPoint = wh.point.clone();
        const dd = endPoint.distanceTo(origin);
        if (dd > 130) endPoint = origin.clone().addScaledVector(dir, 130);
      } else if (dir.y < -0.015) {
        const t = -origin.y / dir.y;
        if (t > 0 && t < 130) endPoint = origin.clone().addScaledVector(dir, t);
      }
      if (!endPoint) endPoint = origin.clone().addScaledVector(dir, 90);
      game.sparks.burst(endPoint, [2.2, 0.82, 0.3], 6, 3.0, 0.36, 0.1, 0.35, 6.0, 2.5);
    }
    game.spawnTracer(muzzle, endPoint);

    if (game.ammo === 0) game.autoReloadDelay = 0.36;
    game.syncHUD();
  }

  function updateWeaponLogic(dt) {
    game.fireCooldown = Math.max(0, game.fireCooldown - dt);
    game.spreadHeat = damp(game.spreadHeat, 0, 5.8, dt);
    if (game.reloading) {
      game.reloadTimer -= dt;
      if (game.reloadTimer <= 0) {
        game.reloading = false;
        game.reloadTimer = 0;
        game.ammo = game.magSize;
        audio.sfx?.('reloadEnd');
        game.syncHUD();
      }
    }
    if (game.autoReloadDelay > 0) {
      game.autoReloadDelay -= dt;
      if (game.autoReloadDelay <= 0 && game.ammo === 0 && !game.reloading) {
        game.autoReloadDelay = 0;
        game.startReload();
      }
    }
    if (game.input.fire && !game.reloading && game.fireCooldown <= 0) {
      if (game.ammo <= 0) {
        if (game.autoReloadDelay <= 0) {
          audio.sfx?.('dryFire');
          game.autoReloadDelay = 0.28;
          game.fireCooldown = 0.22;
        }
      } else if (game.autoReloadDelay <= 0) {
        game.fireCooldown = FIRE_INTERVAL;
        game.shoot();
      }
    }
    if (!game.input.fire) game.firing = false;
  }

  function updateAbility(dt) {
    if (game.abilityCd > 0) {
      const before = game.abilityCd;
      game.abilityCd = Math.max(0, game.abilityCd - dt);
      if (before > 0 && game.abilityCd === 0) {
        audio.sfx?.('abilityReady');
      }
    }
  }

  // ── transient FX ──────────────────────────────────────────────────────────
  function spawnTracer(from, to) {
    if (!from || !to) return;
    const a = game.tracers[game.tracerCursor];
    game.tracerCursor = (game.tracerCursor + 1) % game.tracers.length;
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.15) return;
    dir.divideScalar(len);
    a.mesh.position.copy(from).addScaledVector(dir, len * 0.5);
    a.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    a.mesh.scale.set(1, 1, len);
    a.mesh.material.opacity = 0.86;
    a.mesh.visible = true;
    a.life = a.maxLife = 0.06;
  }

  function addShockwave(center) {
    const geo = new THREE.RingGeometry(0.86, 1.0, 72, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.72, 2.8, 3.7),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(center.x, 0.07, center.z);
    mesh.renderOrder = 8;
    scene.add(mesh);
    game.shockwaves.push({ mesh, age: 0, dur: 0.66 });
  }

  function clearTransientEffects() {
    for (const t of game.tracers) { t.life = 0; t.mesh.visible = false; }
    for (const s of game.shockwaves) {
      scene.remove(s.mesh);
      s.mesh.geometry?.dispose?.();
      s.mesh.material?.dispose?.();
    }
    game.shockwaves.length = 0;
  }

  function updateEffects(dt) {
    // tracers
    for (const t of game.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) { t.mesh.visible = false; continue; }
      t.mesh.material.opacity = 0.86 * clamp(t.life / t.maxLife, 0, 1);
    }
    // shockwaves
    for (let i = game.shockwaves.length - 1; i >= 0; i--) {
      const s = game.shockwaves[i];
      s.age += dt;
      const k = clamp(s.age / s.dur, 0, 1);
      const scale = 0.7 + k * 11.6;
      s.mesh.scale.setScalar(scale);
      s.mesh.material.opacity = Math.pow(1 - k, 1.35) * 0.92;
      if (k >= 1) {
        scene.remove(s.mesh);
        s.mesh.geometry?.dispose?.();
        s.mesh.material?.dispose?.();
        game.shockwaves.splice(i, 1);
      }
    }
    game.sparks.update(dt);
  }

  // ── per-frame player / camera ─────────────────────────────────────────────
  function updatePlayerAndCamera(dt) {
    const p = game.player;
    const keys = game.input.keys;
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const rawLen = Math.hypot(f, r);
    const movingRaw = rawLen > 0.01;
    const wantsAim = game.input.aim && !game.reloading;
    const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
    game.sprinting = shift && movingRaw && !wantsAim && !game.input.fire && !game.reloading;
    game.aiming = wantsAim;
    const yaw = p.yaw;

    let fn = 0, rn = 0;
    if (movingRaw) { fn = f / rawLen; rn = r / rawLen; game.strafeInput = damp(game.strafeInput, rn, 10, dt); }
    else game.strafeInput = damp(game.strafeInput, 0, 10, dt);

    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const wishX = fx * fn + rx * rn;
    const wishZ = fz * fn + rz * rn;
    const speed = game.sprinting ? SPRINT_SPEED : game.aiming ? ADS_SPEED : WALK_SPEED;
    const targetVx = wishX * speed;
    const targetVz = wishZ * speed;
    const accel = p.onGround ? (movingRaw ? 13 : 16) : 3.6;
    p.vel.x = damp(p.vel.x, targetVx, accel, dt);
    p.vel.z = damp(p.vel.z, targetVz, accel, dt);

    // Horizontal integrate + circle collision.
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    resolveCircle(p.pos, PLAYER_RADIUS);

    // Vertical.
    if (!p.onGround || p.pos.y > 0.0001) {
      p.vy -= GRAVITY * dt;
      p.pos.y += p.vy * dt;
      if (p.pos.y <= 0) {
        const impact = Math.abs(p.vy);
        p.pos.y = 0;
        p.vy = 0;
        if (!p.onGround) {
          audio.sfx?.('land');
          game.landOffset = Math.min(0.2, game.landOffset + clamp(impact * 0.021, 0.04, 0.17));
        }
        p.onGround = true;
      }
    }

    const horizSpeed = Math.hypot(p.vel.x, p.vel.z);
    game.movingNorm = damp(game.movingNorm, clamp(horizSpeed / WALK_SPEED, 0, 1.3), 10, dt);

    // Bob & footsteps.
    if (p.onGround && horizSpeed > 0.35) {
      game.bobPhase += dt * (game.sprinting ? 12.1 : 8.4) * (0.55 + 0.45 * clamp(horizSpeed / WALK_SPEED, 0, 1.3));
      game.stepTimer -= dt * (game.sprinting ? 1.28 : 0.94);
      if (game.stepTimer <= 0) {
        audio.sfx?.('footstep', { sprint: game.sprinting, surface: 'concrete' });
        game.stepTimer = game.sprinting ? 0.31 : 0.43;
      }
    } else if (p.onGround) {
      game.stepTimer = Math.min(game.stepTimer, 0.16);
    }
    const bobTarget = p.onGround ? clamp(horizSpeed / WALK_SPEED, 0, 1) * (game.sprinting ? 1.22 : 1) * (game.aiming ? 0.34 : 1) : 0;
    game.bobAmp = damp(game.bobAmp, bobTarget, 8, dt);
    game.landOffset = damp(game.landOffset, 0, 9, dt);

    // Recoil / shake decay.
    game.recoilPitch = damp(game.recoilPitch, 0, 9.5, dt);
    game.recoilYaw = damp(game.recoilYaw, 0, 10.5, dt);
    game.shake *= Math.exp(-dt * 5.0);
    if (game.shake < 0.002) game.shake = 0;
    game.aimBlend = damp(game.aimBlend, game.aiming ? 1 : 0, 12, dt);

    // FOV.
    const fovTarget = game.aiming ? ADS_FOV : BASE_FOV + (game.sprinting ? 4.5 : 0) + Math.min(1.2, game.movingNorm * 1.0);
    game.fov = damp(game.fov, fovTarget, 11, dt);
    if (Math.abs(camera.fov - game.fov) > 0.005) {
      camera.fov = game.fov;
      camera.updateProjectionMatrix();
    }

    // Camera compose.
    const bobY = Math.sin(game.bobPhase * 2) * 0.031 * game.bobAmp;
    const bobX = Math.cos(game.bobPhase) * 0.022 * game.bobAmp;
    const sh = game.shake;
    const shP = Math.sin(game.elapsed * 97.3) * 0.017 * sh + Math.sin(game.elapsed * 53.7) * 0.010 * sh;
    const shY = Math.cos(game.elapsed * 84.1) * 0.017 * sh + Math.sin(game.elapsed * 41.3) * 0.008 * sh;
    const shR = Math.sin(game.elapsed * 62.7) * 0.042 * sh;
    const strafeRoll = -game.strafeInput * 0.013 * (p.onGround ? 1 : 0.35);
    const bobRoll = Math.sin(game.bobPhase) * 0.0045 * game.bobAmp;
    camera.position.set(
      p.pos.x + rx * bobX,
      p.pos.y + EYE_HEIGHT + bobY - game.landOffset,
      p.pos.z + rz * bobX,
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.set(
      p.pitch + game.recoilPitch + shP,
      p.yaw + game.recoilYaw + shY,
      strafeRoll + bobRoll + shR,
      'YXZ',
    );
    camera.updateMatrixWorld(true);
  }

  function updatePlaying(dt) {
    game.stats.time += dt;
    game.updateTimers();

    if (game.victoryPending > 0) {
      game.victoryPending -= dt;
      if (game.victoryPending <= 0) {
        game.enterVictory();
        return;
      }
    }

    game.iFrames = Math.max(0, game.iFrames - dt);
    game.damagePulse = Math.max(0, game.damagePulse - dt * 1.05);
    post.setDamage(clamp(game.damagePulse, 0, 1));

    game.updatePlayerAndCamera(dt);
    if (game.aiming !== game._prevAiming) {
      audio.sfx?.(game.aiming ? 'aimIn' : 'aimOut');
      game._prevAiming = game.aiming;
    }

    // Viewmodel animation state (lead passes intent; weapon smooths).
    try {
      game.weapon.update?.(dt, game.elapsed, {
        moving: game.movingNorm,
        sprinting: game.sprinting,
        aiming: game.aiming,
        reloading: game.reloading,
        grounded: game.player.onGround,
        lookDX: clamp(game.lookDX, -42, 42),
        lookDY: clamp(game.lookDY, -42, 42),
      });
    } catch (_) { /* ignore */ }
    game.lookDX = 0;
    game.lookDY = 0;

    game.updateWeaponLogic(dt);
    game.updateAbility(dt);
    game.updateBossIntro(dt);
    game.updateWave(dt);
    game.updateInteractionPrompt();

    if (game.state === 'playing') {
      try {
        game.enemies.update?.(dt, game.elapsed, {
          position: game.player.pos,
          eye: camera.position,
          velocity: new THREE.Vector3(game.player.vel.x, game.player.vy, game.player.vel.z),
          radius: PLAYER_RADIUS,
          alive: true,
        });
      } catch (_) { /* ignore */ }
    }
    if (game.state !== 'playing') {
      game.updateEffects(dt);
      return;
    }

    game.updatePickups(dt);
    game.updateEffects(dt);

    const low = clamp((38 - game.health) / 26, 0, 1);
    post.setLowHealth(low * 0.8);
    ui.setVignette?.(Math.max(low * 0.55, clamp(game.damagePulse * 0.55, 0, 0.65)));

    game.syncHUD();
    const spread = clamp(
      (0.14 + game.movingNorm * 0.27 + game.spreadHeat * 0.46 + (game.sprinting ? 0.15 : 0) + (game.player.onGround ? 0 : 0.22)) * (1 - game.aimBlend * 0.34),
      0.06, 1,
    );
    ui.crosshair?.({ visible: true, spread, aim: game.aiming && game.aimBlend > 0.55 });
    game.updateWaypointAndCompass();
    game.updateBossBar();
  }

  function updateDead(dt) {
    updateDeathCamera(dt);
    game.updateEffects(dt);
    game.damagePulse = Math.max(0, game.damagePulse - dt * 0.8);
    post.setDamage(Math.max(game.damagePulse, 0.35));
    try {
      game.enemies.update?.(dt, game.elapsed, {
        position: game.player.pos,
        eye: camera.position,
        velocity: new THREE.Vector3(),
        radius: PLAYER_RADIUS,
        alive: false,
      });
    } catch (_) { /* ignore */ }
    if (!game.deathShown && game.deathT >= 1.35) {
      game.deathShown = true;
      game.weapon.setVisible?.(false);
      ui.showDeath?.(game.deathStats);
    }
  }

  function updateVictoryCamera(dt) {
    game.victoryT += dt;
    game.victoryCamPos.lerp(new THREE.Vector3(0, 3.1, 20.5), 1 - Math.exp(-dt * 0.85));
    camera.position.copy(game.victoryCamPos);
    camera.lookAt(game.victoryCamTarget);
    const f = damp(camera.fov, 63, 2.2, dt);
    if (Math.abs(camera.fov - f) > 0.01) {
      camera.fov = f;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    game.updateEffects(dt);
  }

  // ── HUD / compass / waypoint / boss bar ───────────────────────────────────
  function syncHUD() {
    if (!ui?.updateHUD) return;
    const obj = game.objective || makeExploreObjective(0);
    const accuracy = game.stats.shots > 0 ? Math.round((game.stats.hits / game.stats.shots) * 100) : 0;
    ui.updateHUD({
      health: Math.max(0, Math.round(game.health)),
      maxHealth: game.maxHealth,
      ammo: game.ammo,
      magSize: game.magSize,
      reloading: game.reloading,
      reloadProgress: game.reloading ? clamp(1 - game.reloadTimer / game.reloadTotal, 0, 1) : 0,
      abilityCooldown: game.abilityCd <= 0 ? 1 : clamp(1 - game.abilityCd / ABILITY_COOLDOWN, 0, 1),
      abilityReady: game.abilityCd <= 0,
      time: game.stats.time,
      score: game.stats.score,
      kills: game.stats.kills,
      accuracy,
      anchorsSynced: game.anchorsSynced,
      objective: { ...obj },
      sprinting: game.sprinting,
      aiming: game.aiming,
    });
  }

  function updateWaypointAndCompass() {
    if (game.phase === 'bossDeath' || game.phase === 'victory') {
      ui.waypoint?.({ visible: false });
      const heading0 = ((-game.player.yaw * 180) / Math.PI % 360 + 360) % 360;
      ui.compass?.(heading0);
      return;
    }
    let target = null;
    let label = '';
    let show = true;
    if (game.phase === 'explore' && game.anchorsSynced < 3) {
      target = game.anchors[game.anchorsSynced].position.clone();
      target.y = 2.5;
      label = `记忆锚点 ${ROMAN[game.anchorsSynced]}`;
    } else if (game.phase === 'hold' && game.anchorsSynced < 3) {
      target = game.anchors[game.anchorsSynced].position.clone();
      target.y = 4.6;
      label = `记忆锚点 ${ROMAN[game.anchorsSynced]}`;
    } else {
      target = game.bossPos.clone();
      target.y = 8.7;
      label = '遗忘之核';
      // The boss bar + the Eraser's own halo already own the screen; keep the
      // compass bearing but don't stamp a diamond over the exposed core.
      show = false;
    }
    if (!target) return;

    const dx = target.x - game.player.pos.x;
    const dz = target.z - game.player.pos.z;
    const dy = target.y - camera.position.y;
    const distance = Math.hypot(dx, dz);
    const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const heading = ((-game.player.yaw * 180) / Math.PI % 360 + 360) % 360;

    const w = game.width;
    const h = game.height;
    const tmp = camera.position.clone();
    const camSpace = target.clone().applyMatrix4(camera.matrixWorldInverse);
    let x, y, offscreen = false;
    const behind = camSpace.z > 0;
    if (behind) {
      x = w / 2 + (camSpace.x >= 0 ? 1 : -1) * w * 0.36;
      y = h * 0.74;
      offscreen = true;
    } else {
      const ndc = target.clone().project(camera);
      x = (ndc.x * 0.5 + 0.5) * w;
      y = (-ndc.y * 0.5 + 0.5) * h;
      const mx = Math.max(76, Math.min(118, w * 0.075));
      const top = Math.max(102, h * 0.13);
      const bottom = Math.max(120, h * 0.2);
      if (x < mx || x > w - mx || y < top || y > h - bottom) {
        x = clamp(x, mx, w - mx);
        y = clamp(y, top, h - bottom);
        offscreen = true;
      }
      if (ndc.z > 1) offscreen = true;
    }
    if (game.phase === 'explore' && distance < 2.6) show = false;
    ui.waypoint?.({
      visible: show,
      x: Math.round(x),
      y: Math.round(y),
      distance: Math.round(distance),
      label,
      offscreen,
      bearing: Math.round(bearing),
    });
    ui.compass?.(heading, bearing);
  }

  function updateBossBar() {
    if (game.phase === 'boss') {
      let b = null;
      try { b = game.enemies.getBoss?.(); } catch (_) { b = null; }
      if (b && b.alive) {
        const health = clamp(b.health / Math.max(1, b.maxHealth), 0, 1);
        game.bossPos.copy(BOSS_CORE_TARGET);
        ui.setBoss?.({
          active: true,
          name: '遗忘之核',
          subtitle: b.phase >= 3 ? 'THE ERASER · 记忆剥离' : b.phase >= 2 ? 'THE ERASER · 边界撕裂' : 'THE ERASER · 清理协议',
          health,
          phase: b.phase || 1,
        });
        game._bossShown = true;
      } else if (game._bossShown) {
        ui.setBoss?.({ active: false });
        game._bossShown = false;
      }
    } else if (game._bossShown) {
      ui.setBoss?.({ active: false });
      game._bossShown = false;
    }
  }

  // ── event handlers ────────────────────────────────────────────────────────
  function onKeyDown(e) {
    if (e.defaultPrevented) return;
    const code = e.code;
    if (game.state === 'paused') {
      if (code === 'Escape' && !ui.getState?.().modal) {
        e.preventDefault();
        game.resume();
      }
      return;
    }
    if (game.state === 'intro') {
      if (code === 'Space' || code === 'Enter') {
        e.preventDefault();
        game.skipIntro();
      }
      return;
    }
    if (game.state !== 'playing') return;
    if (code === 'Escape') {
      e.preventDefault();
      game.pause();
      return;
    }
    const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE', 'KeyQ', 'KeyR'];
    if (!movement.includes(code)) return;
    e.preventDefault();
    if (code === 'ShiftLeft' || code === 'ShiftRight' || ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
      game.input.keys.add(code);
      return;
    }
    if (e.repeat) return;
    if (code === 'Space') game.tryJump();
    else if (code === 'KeyE') game.tryInteract();
    else if (code === 'KeyQ') game.useAbility();
    else if (code === 'KeyR') game.startReload();
  }

  function onKeyUp(e) {
    game.input.keys.delete(e.code);
  }

  function onMouseDown(e) {
    if (game.state !== 'playing') return;
    if (e.button !== 0 && e.button !== 2) return;
    if (!game.pointerLocked) {
      game.requestLock();
      if (!game.fallbackLook) return;
    }
    if (e.button === 0) game.input.fire = true;
    if (e.button === 2) game.input.aim = true;
  }

  function onMouseUp(e) {
    if (e.button === 0) game.input.fire = false;
    if (e.button === 2) game.input.aim = false;
    if (e.button === 0) game.firing = false;
  }

  function onMouseMove(e) {
    if (game.state !== 'playing') return;
    if (!game.pointerLocked && !game.fallbackLook) return;
    let mx = Number(e.movementX) || 0;
    let my = Number(e.movementY) || 0;
    mx = clamp(mx, -140, 140);
    my = clamp(my, -140, 140);
    // Aiming down sights tightens look sensitivity slightly for precision.
    const s = 0.00205 * game.settings.sensitivity * (1 - game.aimBlend * 0.32);
    game.player.yaw -= mx * s;
    game.player.pitch -= my * s;
    game.player.pitch = clamp(game.player.pitch, -1.38, 1.38);
    // Wrap yaw to avoid float drift.
    if (game.player.yaw > Math.PI * 2) game.player.yaw -= Math.PI * 2;
    if (game.player.yaw < -Math.PI * 2) game.player.yaw += Math.PI * 2;
    game.lookDX += mx;
    game.lookDY += my;
  }

  // ── frame loop ────────────────────────────────────────────────────────────
  let fpsEma = 60, fpsFrames = 0, fpsTime = 0, lastNow = 0;

  function frame(dt) {
    game.elapsed += dt;
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      const inst = fpsFrames / fpsTime;
      fpsEma = fpsEma * 0.6 + inst * 0.4;
      game.fps = fpsEma;
      fpsFrames = 0;
      fpsTime = 0;
    }
    switch (game.state) {
      case 'playing':
        game.updatePlaying(dt);
        break;
      case 'intro':
        game.updateIntroCamera(dt);
        break;
      case 'dead':
        game.updateDead(dt);
        break;
      case 'victory':
        game.updateVictoryCamera(dt);
        break;
      case 'paused':
        break;
      case 'title':
      case 'loading':
      default:
        game.updateTitleCamera(dt);
        break;
    }

    game.combatLevel = game.state === 'playing'
      ? (game.phase === 'boss' ? 1 : game.phase === 'bossIntro' ? 0.72 : game.phase === 'hold' ? 0.82 : 0.14)
      : game.state === 'victory' ? 0 : 0.12;
    try {
      world.update?.(dt, game.elapsed, {
        mode: game.state,
        combat: game.combatLevel,
        boss: game.bossActive || game.phase === 'boss' || game.phase === 'bossIntro',
        paused: game.state === 'paused',
      });
    } catch (_) { /* world must never break loop */ }
    post.render(dt, game.elapsed);
  }

  let rafId = 0;
  let lastFrame = performance.now();
  function tick(now) {
    if (!game._running) return;
    rafId = requestAnimationFrame(tick);
    const dt = clamp((now - lastFrame) / 1000, 0.0005, 0.05);
    lastFrame = now;
    try { frame(dt); } catch (err) {
      // Keep the frame loop alive; log once for diagnosis.
      if (!game._frameError) {
        game._frameError = err;
        console.error('[KOMA] frame error:', err);
      }
    }
  }

  // ── initialization ────────────────────────────────────────────────────────
  function initQA() {
    const g = game;
    window.__KOMA = {
      snapshot() {
        let es = null;
        try { es = g.enemies.getState?.(); } catch (_) { es = null; }
        return {
          state: g.state, phase: g.phase, health: g.health, ammo: g.ammo,
          reloading: g.reloading, reloadProgress: g.reloading ? 1 - g.reloadTimer / g.reloadTotal : 0,
          aiming: g.aiming, sprinting: g.sprinting, anchorsSynced: g.anchorsSynced,
          objective: g.objective ? { ...g.objective } : null,
          player: { x: +g.player.pos.x.toFixed(2), y: +g.player.pos.y.toFixed(2), z: +g.player.pos.z.toFixed(2), yaw: +g.player.yaw.toFixed(3), pitch: +g.player.pitch.toFixed(3) },
          camera: { x: +camera.position.x.toFixed(2), y: +camera.position.y.toFixed(2), z: +camera.position.z.toFixed(2), fov: +camera.fov.toFixed(1) },
          kills: g.stats.kills, score: g.stats.score, time: +g.stats.time.toFixed(2),
          accuracy: g.stats.shots > 0 ? Math.round((g.stats.hits / g.stats.shots) * 100) : 0,
          shots: g.stats.shots, hits: g.stats.hits, headshots: g.stats.headshots,
          abilityCd: +g.abilityCd.toFixed(2), wave: g.wave ? { toSpawn: g.wave.toSpawn.length, total: g.wave.total, index: g.wave.index } : null,
          boss: es?.boss || null, alive: es?.alive ?? null, enemies: es?.list || null,
          pointerLocked: g.pointerLocked, fallbackLook: g.fallbackLook,
          audioReady: g.audioReady, fps: +(g.fps || 0).toFixed(1),
          bossSpawned: g.bossSpawned, bossDefeated: g.bossDefeated, victoryPending: g.victoryPending,
          deathShown: g.deathShown, godMode: g.godMode,
          prompts: g.promptSig,
        };
      },
      teleport(x, z, yawDeg = null, pitchDeg = 0) {
        g.player.pos.set(x, 0, z);
        g.player.vel.set(0, 0, 0);
        g.player.vy = 0;
        g.player.onGround = true;
        if (yawDeg != null) g.player.yaw = (yawDeg * Math.PI) / 180;
        g.player.pitch = (pitchDeg * Math.PI) / 180;
        g.resolveCircle(g.player.pos, PLAYER_RADIUS);
        g.snapCameraToPlayer();
        g.player.pitch = (pitchDeg * Math.PI) / 180;
        return this.snapshot();
      },
      lookAt(x, y, z) {
        const eyeY = g.player.pos.y + EYE_HEIGHT;
        const dx = x - g.player.pos.x;
        const dz = z - g.player.pos.z;
        g.player.yaw = Math.atan2(-dx, -dz);
        g.player.pitch = Math.atan2(y - eyeY, Math.hypot(dx, dz));
        g.player.pitch = clamp(g.player.pitch, -1.38, 1.38);
        return this.snapshot();
      },
      start() { if (g.state === 'title' || g.state === 'loading') g.start(); },
      skipIntro() { g.skipIntro(); },
      finishIntro() { g.finishIntro(); },
      pause() { g.pause(); },
      resume() { g.resume(); },
      restart() { g.onRestart(); },
      startAnchor() { return g.startAnchor(g.anchorsSynced); },
      clearWave() { if (g.wave) { g.wave.toSpawn.length = 0; try { g.enemies.clear(); } catch (_) {} } },
      nuke() { try { return g.enemies.areaDamage(new THREE.Vector3(0, 2, 0), 200, 99999); } catch (_) { return null; } },
      damage(n) { g.takeDamage(n, new THREE.Vector3(g.player.pos.x, 1.2, g.player.pos.z - 2), 'test'); return this.snapshot(); },
      setGod(v) { g.godMode = v === undefined ? true : !!v; return g.godMode; },
      setHealth(n) { g.health = clamp(n, 0, 100); g.syncHUD(); return g.health; },
      spawnEnemy(kind, x, z) { try { return g.enemies.spawn(kind, new THREE.Vector3(x, 0, z)); } catch (_) { return null; } },
      anchors() { return g.anchors.map((a) => ({ x: a.position.x, z: a.position.z, label: a.label })); },
      enemyState() { try { return g.enemies.getState?.(); } catch (_) { return null; } },
      triggerBoss() { g.beginBossSequence(); },
      getSettings() { return { ...g.settings }; },
      getWorldInfo() { return { colliders: g.colliders, spawnPoints: g.spawnPoints.map((p) => ({ x: p.x, z: p.z })), bounds: g.boundRadius, spawn: { x: g.spawnPos.x, z: g.spawnPos.z } }; },
      forceVictory() { g.victoryPending = 0.01; g.bossSpawned = true; g.phase = 'bossDeath'; },
      raw: g,
    };
  }

  // Bind event handlers.
  game._handlers = {
    pointerlockchange: onPointerLockChange,
    pointerlockerror: () => { game.fallbackLook = true; },
    keydown: onKeyDown,
    keyup: onKeyUp,
    mousedown: onMouseDown,
    mouseup: onMouseUp,
    mousemove: onMouseMove,
    mousemoveWin: onMouseMove,
    firstGesture: onFirstGesture,
    resize: () => resize(),
  };
  document.addEventListener('pointerlockchange', game._handlers.pointerlockchange);
  document.addEventListener('pointerlockerror', game._handlers.pointerlockerror);
  window.addEventListener('keydown', game._handlers.keydown);
  window.addEventListener('keyup', game._handlers.keyup);
  canvas.addEventListener('mousedown', game._handlers.mousedown);
  window.addEventListener('mouseup', game._handlers.mouseup);
  window.addEventListener('mousemove', game._handlers.mousemoveWin);
  window.addEventListener('pointerdown', game._handlers.firstGesture, { capture: true });
  window.addEventListener('keydown', game._handlers.firstGesture, { capture: true });
  window.addEventListener('resize', game._handlers.resize);
  window.addEventListener('blur', () => {
    if (game.state === 'playing') game.pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'playing') game.pause();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Initial sizing + reset.
  try { world.setQuality?.(game.settings.quality); } catch (_) { /* optional */ }
  game.resize();
  resetRun();
  camera.position.copy(TITLE_CAM_POS);
  camera.fov = TITLE_FOV;
  camera.updateProjectionMatrix();
  camera.lookAt(TITLE_CAM_TARGET);
  if (game.qa) initQA();

  // Small boot ceremony so the title reveal feels intentional.
  setTimeout(() => { enterTitle(); }, 950);

  // Start loop.
  requestAnimationFrame((now) => {
    lastFrame = now;
    tick(now);
  });

  return game;
}

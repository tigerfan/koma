/**
 * KOMA — 异界：逆位记忆 · CLEANSERS / 清除者
 * ============================================================================
 * Enemy roster, AI, combat physics and boss encounter.
 *
 *   import { createEnemyManager } from './enemies.js';
 *   const enemies = createEnemyManager({ scene, camera, world, audio, onEvent });
 *
 * KINDS
 *   stalker  追猎者 — hunched obsidian huntsman. Chases, coils ≈0.38 s, scythe
 *            slash (range 2.7 m, 12–16 dmg), cooldown 1.15 s.
 *   warden   凝视者 — floating wraith. Keeps 11–19 m, hovers, telegraphs a
 *            cast ≈0.7 s then fires a slow ember orb (12 m/s, 10–13 dmg);
 *            fire cycle ≈2.2 s. Very weak in melee (staggers to Q).
 *   boss     遗忘之核 / THE ERASER — 1600 HP floating eraser-obelisk at
 *            (0, 7.5, -27). Orb volleys + telegraphed ground eruptions;
 *            phases at 66% (2 stalkers) and 33% (2 wardens); 2.4 s death
 *            dissolve. Base score 1000.
 *
 * EXACT HIT SPHERES (world space; enemies face the player via yaw)
 *   stalker  body r 0.85 @ (x, y+1.15, z)       head r 0.42 @ (x,y+1.96,z)+fwd*0.42
 *   warden   body r 1.00 @ (x, y+1.75, z)       head r 0.38 @ (x,y+2.50,z)+fwd*0.18
 *   boss     body r 3.30 @ (x, y+0.70, z)       core r 1.30 @ pos + yaw(local 0,0.75,2.15)
 *            (with the documented spawn (0,7.5,-27) and yaw 0: body centre
 *             (0,8.2,-27), exposed core centre (0,8.25,-24.85) — the core
 *             protrudes 0.15 m in front of the body sphere, so a ray at the
 *             glowing core hits it first → headshot.)
 *   Every head/core hit = 1.5× damage. hitscan picks the nearest ray-sphere hit
 *   across all targetable enemies and returns
 *     { hit, killed, headshot, point, kind, enemy }   (miss: {hit:false,...,null}).
 *   While spawning: targetable once spawnT ≥ 0.42 × spawnDur; the boss is
 *   targetable immediately after spawnBoss(). Dying enemies are not targetable.
 *
 * EVENTS (onEvent; exactly once per occurrence)
 *   {type:'playerDamage', amount, source:Vector3, kind:'melee'|'orb'|'eruption'|'bossOrb'}
 *   {type:'enemyKilled', kind, headshot, position:Vector3}
 *   {type:'bossSpawned'}   synchronously inside spawnBoss()
 *   {type:'bossPhase', phase:2|3}   when a threshold is crossed
 *   {type:'bossKilled', headshot:boolean, position:Vector3}  after the 2.4 s dissolve
 *   Boss death order: on the lethal hit the boss enters dying (getBoss().alive → false,
 *   hitscan returns killed:true, adds are dissolved silently, hazards/orbs cleared).
 *   After 2.4 s: emit 'bossKilled' THEN 'enemyKilled'{kind:'boss'}. getBoss() → null.
 *   (bossKilled also carries headshot/position for convenience.)
 *
 * OTHER CONTRACT NOTES
 *   getAliveCount(kind?) — counts spawning + active, excludes dying/removed (boss included).
 *   getBoss() → { health, maxHealth, phase, alive } | null (returned while dying with alive:false).
 *   getState() → debug/QA snapshot incl. counts, alive, projectiles, hazards, orbs[],
 *                hazardUnits[], list[] entries { kind, x, y, z, health, maxHealth,
 *                spawning, dying, alive, targetable, state, attack, attackT, attackDur,
 *                spheres[], body, head } and a `boss` object if active
 *                ({ x,y,z, health, maxHealth, phase, alive, dying, attack, attackT,
 *                attackDur, body, head/core, spheres }). `list` contains every enemy still
 *                owned by the manager (spawning, active and during its death animation);
 *                use `dying` / `targetable` to filter. QA should aim with `spheres`.
 *   areaDamage(center, radius, damage) — 3D sphere vs every living hit-sphere (sphere-sphere,
 *                XZ+Y); staggers stalkers/wardens (cancels windups, small knockback), not the
 *                boss. `center.y` defaults to 1.2 when omitted. Returns
 *                [{ kind, killed, headshot:false }]. Boss is included.
 *   spawn(kind, position, options?) — options: { isAdd, hpScale, delay }; delay>0 queues the
 *                spawn and returns null. spawnBoss(position) returns the boss handle.
 *   hitscan() tests enemy hit-spheres only (no world occlusion — gate with world.raycast on the
 *                caller side if a prop must block bullets); max range 140 m.
 *   clear() — silently removes enemies, projectiles, hazards, portals, particles; resets
 *             timers; getBoss() → null; getAliveCount() → 0. Safe at any time.
 *   spawnBoss() called again while a boss exists silently replaces the previous boss
 *             (and its adds / hazards / orbs).
 *   Audio (audio.sfx, rate-limited, guarded): portalOpen, enemyGrowl, enemySwing,
 *             enemyDeath, wardenCast, wardenOrbHit, bossRoar, bossPhase, bossHit,
 *             bossDeath, alarm (eruption warning). enemyHit/kill/headshot are the
 *             lead's; this module never calls them.
 *
 * All tunable gameplay numbers live in the constants immediately below.
 */
import * as THREE from 'three';
import {
  createSharedUniforms, createGlowTexture, createFlareTexture, createSmokeTexture,
} from './enemies/materials.js';
import {
  createStalkerModel, createWardenModel, createBossModel, disposeModelResources,
} from './enemies/models.js';
import {
  createFxPool, createPortal, createOrbPool, createHazardPool,
} from './enemies/effects.js';
import { getSharedGeometry, disposeEnemyGeometry, BOSS_RIG } from './enemies/geometry.js';
import { clamp, damp, easeOutCubic } from './enemies/rng.js';

/* ========================================================================== */
/*  TUNING — gameplay numbers (safe to tweak)                                  */
/* ========================================================================== */
export const TUNING = {
  arenaMargin: 1.5,                 // stay inside world.boundsRadius - 1.5
  headMult: 1.5,                    // head/core hit multiplier (all kinds)
  hitscanMaxRange: 140,

  stalker: {
    hp: 78,
    bodyR: 0.85, bodyY: 1.15,
    headR: 0.42, headY: 2.0, headZ: 0.55,
    radius: 0.72,                   // collision radius (xz)
    speedMin: 3.2, speedMax: 4.3,
    stopDist: 1.9,
    windup: 0.38, strikeTime: 0.16, recover: 0.24,
    range: 2.7, rangeGrace: 0.35, facingMinDot: 0.35,
    damageMin: 12, damageMax: 16,
    cooldown: 1.15,
    staggerDur: 0.46,
    spawnDur: 0.9, deathDur: 0.95,
    riseDepth: 2.9,
    score: 100,
  },

  warden: {
    hp: 124,
    bodyR: 1.0, bodyY: 1.75,
    headR: 0.38, headY: 2.5, headZ: 0.18,
    radius: 0.76,
    speed: 2.4, retreatSpeed: 3.4,
    prefMin: 11, prefMax: 19,
    maxCastRange: 30,
    castTelegraph: 0.7,
    fireInterval: 2.2,             // cast-start → next cast-start
    cooldownAfterFire: 1.5,        // = fireInterval - castTelegraph
    firstCastDelayMin: 0.9, firstCastDelayMax: 1.5,
    orbSpeed: 12,
    orbRadius: 0.36,
    orbDamageMin: 10, orbDamageMax: 13,
    orbLife: 5.5,
    staggerDur: 0.55,
    spawnDur: 0.9, deathDur: 1.05,
    riseDepth: 2.6,
    score: 150,
  },

  boss: {
    hp: 1600,
    spawnPos: [0, 7.5, -27],
    bodyR: 3.3, bodyY: 0.7,            // centre = position + (0, 0.7, 0) → y 8.2 at spawn
    coreR: 1.3, coreLocal: [0, 0.75, 2.15], // exposed core, rotates with yaw
    radius: 4.6,                        // only used for separation exclusion
    score: 1000,
    spawnDur: 2.35,                    // rise + roar intro
    deathDur: 2.4,                     // dissolve → bossKilled
    orbDamage: 15,
    orbRadius: 0.46,
    orbLife: 7.5,
    eruptionDamage: 20,
    eruptionRadiusMin: 2.8,
    eruptionRadiusMax: 3.2,
    eruptionTelegraph: 1.2,
    addDelay: 0.55,
    phase2At: 0.66,
    phase3At: 0.33,
    addSpawns: {
      phase2: [{ kind: 'stalker', x: -13, z: -16 }, { kind: 'stalker', x: 13, z: -16 }],
      phase3: [{ kind: 'warden', x: -18, z: -7 }, { kind: 'warden', x: 18, z: -7 }],
    },
  },
};

/** Per-phase boss attack script. phase index 1..3. */
export const BOSS_PHASES = {
  1: { orbEvery: 3.6, orbCount: 3, orbSpread: 0.30, orbWindup: 0.72, orbSpeed: 10.5, eruptionEvery: 5.6, eruptionCount: 1, eruptionWindup: 1.2, rage: 0 },
  2: { orbEvery: 2.7, orbCount: 5, orbSpread: 0.50, orbWindup: 0.60, orbSpeed: 11.4, eruptionEvery: 4.1, eruptionCount: 2, eruptionWindup: 1.2, rage: 0.5 },
  3: { orbEvery: 2.1, orbCount: 7, orbSpread: 0.72, orbWindup: 0.50, orbSpeed: 12.2, eruptionEvery: 3.0, eruptionCount: 3, eruptionWindup: 1.15, rage: 1 },
};

const DEFAULT_BOUNDS_RADIUS = 35.5;
const DEFAULT_PLAYER_RADIUS = 0.55;
const PLAYER_HEIGHT = 1.7;

/* scratch */
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _muzzle = new THREE.Vector3();

const TAU = Math.PI * 2;
const rand = Math.random;

/* ========================================================================== */
/*  createEnemyManager                                                         */
/* ========================================================================== */
export function createEnemyManager({ scene, camera, world, audio, onEvent } = {}) {
  /* ---------------------------------------------------------------------- */
  /*  Shared setup                                                           */
  /* ---------------------------------------------------------------------- */
  const shared = createSharedUniforms();
  const sharedGeo = getSharedGeometry();
  sharedGeo.uTime = shared.uTime; // effect material factories read shared.uTime
  const res = {
    glowTex: createGlowTexture(64),
    flareTex: createFlareTexture(128),
    smokeTex: createSmokeTexture(64),
    plane: sharedGeo.plane,
  };

  const container = new THREE.Group();
  container.name = 'cleansers';
  if (scene) scene.add(container);

  const fx = createFxPool(container, sharedGeo, res);
  const orbs = createOrbPool({ parent: container, shared: sharedGeo, fx, res });
  const hazards = createHazardPool({ parent: container, shared: sharedGeo, fx });

  const state = {
    time: 0,
    nextId: 1,
    enemies: [],
    boss: null,
    portals: [],
    pending: [],
    disposed: false,
    // player snapshot
    playerPos: new THREE.Vector3(0, 0, 26.5),
    playerEye: new THREE.Vector3(0, 1.72, 26.5),
    playerVel: new THREE.Vector3(),
    playerRadius: DEFAULT_PLAYER_RADIUS,
    playerAlive: false,
    playerKnown: false,
    scrollX: 0, scrollZ: 0,
  };

  const sfxLast = Object.create(null);
  function sfx(name, opts, gap = 0.05) {
    if (!audio || typeof audio.sfx !== 'function') return;
    const now = state.time;
    if (now - (sfxLast[name] ?? -1e9) < gap) return;
    sfxLast[name] = now;
    try { audio.sfx(name, opts); } catch (_) { /* audio must never break combat */ }
  }

  function emit(ev) {
    if (typeof onEvent !== 'function') return;
    try { onEvent(ev); } catch (_) { /* never let a listener break the sim */ }
  }

  function boundsRadius() {
    const b = world && Number.isFinite(world.boundsRadius) ? world.boundsRadius : DEFAULT_BOUNDS_RADIUS;
    return b;
  }
  function arenaLimit() {
    return Math.max(1, boundsRadius() - TUNING.arenaMargin);
  }

  /* ---------------------------------------------------------------------- */
  /*  Arena / collision helpers                                              */
  /* ---------------------------------------------------------------------- */
  function pushOutColliders(pos, radius) {
    const cols = world && world.colliders;
    if (!cols || !cols.length) return;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.z)) continue;
      const rr = (Number.isFinite(c.r) ? c.r : 1) + radius;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2);
        if (d > 1e-5) {
          const push = rr - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        } else {
          pos.x += rr; // degenerate: pick a direction
        }
      }
    }
  }

  function clampArena(pos) {
    const lim = arenaLimit();
    const d = Math.hypot(pos.x, pos.z);
    if (d > lim && d > 1e-6) {
      pos.x *= lim / d;
      pos.z *= lim / d;
    }
  }

  function resolvePosition(pos, radius) {
    pushOutColliders(pos, radius);
    clampArena(pos);
    pushOutColliders(pos, radius);
    clampArena(pos);
  }

  function moveEnemy(e, dx, dz) {
    e.position.x += dx;
    e.position.z += dz;
    pushOutColliders(e.position, e.radius);
    clampArena(e.position);
    // do not walk through the player
    if (state.playerKnown && state.playerAlive) {
      const px = state.playerPos.x - e.position.x;
      const pz = state.playerPos.z - e.position.z;
      const rr = e.radius * 0.7 + state.playerRadius + 0.08;
      const d2 = px * px + pz * pz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = rr - d;
        e.position.x -= (px / d) * push;
        e.position.z -= (pz / d) * push;
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  Hit spheres                                                            */
  /* ---------------------------------------------------------------------- */
  /**
   * Calls cb(x, y, z, r, isHead) for every hit sphere of enemy e.
   * Head/core spheres are offset along the enemy's facing (+Z local).
   */
  function forEachSphere(e, cb) {
    const p = e.position;
    if (e.kind === 'stalker') {
      const T = TUNING.stalker;
      cb(p.x, p.y + T.bodyY, p.z, T.bodyR, false);
      const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
      cb(p.x + s * T.headZ, p.y + T.headY, p.z + c * T.headZ, T.headR, true);
    } else if (e.kind === 'warden') {
      const T = TUNING.warden;
      cb(p.x, p.y + T.bodyY, p.z, T.bodyR, false);
      const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
      cb(p.x + s * T.headZ, p.y + T.headY, p.z + c * T.headZ, T.headR, true);
    } else if (e.kind === 'boss') {
      const T = TUNING.boss;
      cb(p.x, p.y + T.bodyY, p.z, T.bodyR, false);
      const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
      cb(p.x + s * T.coreLocal[2], p.y + T.coreLocal[1], p.z + c * T.coreLocal[2], T.coreR, true);
    }
  }

  function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
    const ocx = ox - cx, ocy = oy - cy, ocz = oz - cz;
    const b = ocx * dx + ocy * dy + ocz * dz;
    const c = ocx * ocx + ocy * ocy + ocz * ocz - r * r;
    const disc = b * b - c;
    if (disc < 0) return -1;
    const sq = Math.sqrt(disc);
    let t = -b - sq;
    if (t < 0) t = -b + sq;
    return t >= 0 ? t : -1;
  }

  /* ---------------------------------------------------------------------- */
  /*  Audio / FX sugar                                                       */
  /* ---------------------------------------------------------------------- */
  function clawSlashFx(e, heavy = false) {
    const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
    const fx0 = e.position.x + s * 1.35, fz0 = e.position.z + c * 1.35;
    fx.spawnEmbers(fx0, e.position.y + 1.25, fz0, heavy ? 14 : 8, { speed: 3.2, up: 0.8, life: 0.55, size: 0.065, heat: 0.9, spread: 0.55, gravity: 0.4, drag: 2.2, dir: [s, -0.15, c] });
    fx.spawnFlash(fx0, e.position.y + 1.35, fz0, heavy ? 2.2 : 1.4, [3.1, 1.25, 0.42], 0.16);
    fx.spawnSmoke(fx0, e.position.y + 1.2, fz0, 2, { size: 0.8, rise: 0.5, life: 0.9, alpha: 0.3, heat: 0.35 });
  }

  function killBurstAt(x, y, z, kind, big) {
    fx.killBurst(x, y, z, kind, big);
    if (kind === 'warden') {
      fx.spawnFlash(x, y, z, 2.6, [3.4, 1.2, 0.4], 0.3);
    }
  }

  /* ====================================================================== */
  /*  Enemy construction                                                    */
  /* ====================================================================== */
  let modelSeed = 1;

  function makeRecord(kind, position, options = {}) {
    const T = TUNING[kind];
    const pos = new THREE.Vector3(
      Number.isFinite(position.x) ? position.x : 0,
      Number.isFinite(position.y) ? position.y : 0,
      Number.isFinite(position.z) ? position.z : 0
    );
    resolvePosition(pos, T.radius);
    const groundY = pos.y;
    const yaw0 = state.playerKnown
      ? Math.atan2(state.playerPos.x - pos.x, state.playerPos.z - pos.z)
      : Math.atan2(-pos.x, -pos.z);

    let model;
    try {
      if (kind === 'stalker') model = createStalkerModel(res, shared, modelSeed++);
      else model = createWardenModel(res, shared, modelSeed++);
    } catch (err) {
      return null;
    }

    const e = {
      id: state.nextId++,
      kind,
      isBoss: false,
      isAdd: !!options.isAdd,
      position: pos,
      groundY,
      model,
      group: model.root,
      yaw: yaw0,
      maxHealth: Math.max(1, Math.round(T.hp * (options.hpScale ?? 1))),
      health: 0,
      alive: true,
      dying: false,
      dead: false,
      spawning: true,
      spawnT: 0,
      spawnDur: T.spawnDur,
      targetable: false,
      radius: T.radius,
      state: 'spawning',
      stateT: 0,
      score: T.score,
      // AI
      cooldown: 0,
      staggerT: 0,
      staggerDur: kind === 'stalker' ? TUNING.stalker.staggerDur : TUNING.warden.staggerDur,
      speed: kind === 'stalker' ? T.speedMin + rand() * (T.speedMax - T.speedMin) : T.speed,
      walkPhase: rand() * TAU,
      strafeDir: rand() < 0.5 ? -1 : 1,
      strafeTimer: 1.2 + rand() * 2.0,
      castT: 0,
      firePulse: 0,
      windupFired: false,
      hitDone: false,
      deathT: 0,
      deathDur: T.deathDur,
      deathHeadshot: false,
      remove: false,
      portal: null,
      isAddPending: false,
      spawnedAt: state.time,
      lastGrowl: -99,
      lastHitAt: -99,
      fxStage: 0,
      pose: {
        move: 0, windup: 0, strike: 0, stagger: 0, focus: 0, cast: 0, fire: 0,
        dead: 0, deadT: 0, clipY: -1e5, rise01: 0, swayX: 0, swayZ: 0, rage: 0,
      },
    };
    e.health = e.maxHealth;
    if (kind === 'stalker') e.cooldown = 0.15 + rand() * 0.35;
    else e.cooldown = T.firstCastDelayMin + rand() * (T.firstCastDelayMax - T.firstCastDelayMin);

    return e;
  }

  function addEnemyToWorld(e, portalRadius = 1.7) {
    state.enemies.push(e);
    container.add(e.model.root);
    e.model.root.position.copy(e.position);
    e.model.root.rotation.y = e.yaw;
    e.model.root.visible = true;
    // initial clip: hidden below ground until rise
    e.model.uniforms.uClipY.value = e.groundY + 0.03;
    e.model.uniforms.uDissolve.value = 0;
    e.model.uniforms.uHit.value = 0;
    if (!e.isAdd || !e.isBoss) {
      // spawn portal
      try {
        e.portal = createPortal({
          parent: container, shared: sharedGeo, fx, x: e.position.x, y: e.groundY, z: e.position.z,
          radius: portalRadius, duration: e.spawnDur,
        });
        state.portals.push(e.portal);
      } catch (_) { e.portal = null; }
    }
    sfx('portalOpen', { pitch: 0.9 + rand() * 0.25 }, 0.11);
  }

  /* ====================================================================== */
  /*  spawn / spawnBoss / pending                                           */
  /* ====================================================================== */
  function spawn(kind, position, options = {}) {
    if (state.disposed) return null;
    if (kind !== 'stalker' && kind !== 'warden') return null;
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return null;
    const delay = options && Number.isFinite(options.delay) ? Math.max(0, options.delay) : 0;
    if (delay > 0.001) {
      state.pending.push({
        delay, kind, position: { x: position.x, y: position.y ?? 0, z: position.z },
        options: { ...options, delay: 0 },
        isAdd: !!options.isAdd,
      });
      return null;
    }
    const e = makeRecord(kind, position, options);
    if (!e) return null;
    addEnemyToWorld(e, kind === 'warden' ? 1.95 : 1.7);
    return e;
  }

  function removeBossObject(e, silent = true) {
    if (e.portal) { /* handled in portals */ }
    if (e.kind === 'boss') { e.model.uniforms.uDissolve.value = 1; }
    container.remove(e.model.root);
    e.model.dispose();
    e.dead = true;
    e.remove = true;
    const idx = state.enemies.indexOf(e);
    if (idx >= 0) state.enemies.splice(idx, 1);
    if (state.boss === e) state.boss = null;
  }

  function killAddsSilently() {
    state.pending = state.pending.filter((p) => !p.isAdd);
    for (const e of state.enemies) {
      if (e.isBoss || e.kind === 'boss') continue;
      if (!e.isAdd) continue;
      if (e.dying || e.dead) continue;
      e.dying = true;
      e.alive = false;
      e.state = 'dying';
      e.deathT = 0;
      e.deathDur = Math.min(e.deathDur, 0.8);
      e.deathHeadshot = false;
      e.silentDeath = true;
      e.targetable = false;
      const cy = e.position.y + (e.kind === 'stalker' ? 1.4 : 2.0);
      fx.killBurst(e.position.x, cy, e.position.z, e.kind, false);
    }
    // also drop non-add pending regular spawns? Only adds were flagged.
  }

  function clearBossProjectiles() {
    orbs.clear();
    hazards.clear();
  }

  function spawnBoss(position) {
    if (state.disposed) return null;
    // QA may call spawnBoss repeatedly: silently reset the previous encounter.
    if (state.boss) {
      const old = state.boss;
      // remove boss portals + boss hazards/orbs + adds
      for (let i = state.portals.length - 1; i >= 0; i--) {
        const p = state.portals[i];
        if (p._bossPortal) { p.dispose(); state.portals.splice(i, 1); }
      }
      killAddsSilently();
      for (let i = state.enemies.length - 1; i >= 0; i--) {
        const e = state.enemies[i];
        if (e.kind !== 'boss') {
          // any leftovers marked dying by killAddsSilently are reaped in update; remove boss only here
          continue;
        }
        if (e !== old) { state.enemies.splice(i, 1); container.remove(e.model.root); e.model.dispose(); e.remove = true; }
      }
      clearBossProjectiles();
      removeBossObject(old, true);
    } else {
      // fresh boss spawn with stale boss hazards around: clear them too
      clearBossProjectiles();
    }

    const T = TUNING.boss;
    const pos = new THREE.Vector3(
      position && Number.isFinite(position.x) ? position.x : T.spawnPos[0],
      position && Number.isFinite(position.y) ? position.y : T.spawnPos[1],
      position && Number.isFinite(position.z) ? position.z : T.spawnPos[2]
    );

    let model;
    try { model = createBossModel(res, shared, modelSeed++); } catch (_) { return null; }

    const e = {
      id: state.nextId++,
      kind: 'boss',
      isBoss: true,
      isAdd: false,
      position: pos,
      groundY: 0,
      model,
      group: model.root,
      yaw: 0,
      maxHealth: T.hp,
      health: T.hp,
      alive: true,
      dying: false,
      dead: false,
      spawning: true,
      spawnT: 0,
      spawnDur: T.spawnDur,
      targetable: true,
      radius: T.radius,
      state: 'spawning',
      stateT: 0,
      score: T.score,
      phase: 1,
      attack: 'idle',
      attackT: 0,
      attackDur: 0,
      orbTimer: 1.1,
      eruptionTimer: 2.4,
      roarDur: 1.45,
      focusPose: 0,
      slamPose: 0,
      roarPose: 0,
      deathT: 0,
      deathDur: T.deathDur,
      deathHeadshot: false,
      remove: false,
      fxStage: 0,
      portal: null,
      lastHitAt: -99,
      pose: { focus: 0, slam: 0, roar: 0, dead: 0, deadT: 0, rise: 0, clipY: -1e5 },
    };

    state.enemies.push(e);
    state.boss = e;
    container.add(model.root);
    model.root.position.copy(pos);
    model.root.rotation.y = 0;

    // grand portal + ground charge under the monolith side
    try {
      const pt = createPortal({
        parent: container, shared: sharedGeo, fx, x: pos.x, y: 0, z: pos.z,
        radius: 6.6, duration: T.spawnDur * 0.95, boss: true,
      });
      pt._bossPortal = true;
      state.portals.push(pt);
      e.portal = pt;
    } catch (_) { /* non fatal */ }

    sfx('portalOpen', { pitch: 0.62 }, 0.0);
    sfx('bossRoar', { pitch: 0.92 }, 0.0);
    emit({ type: 'bossSpawned' });
    return e;
  }

  /* ====================================================================== */
  /*  Damage / death / stagger                                              */
  /* ====================================================================== */
  function bossCoreWorld(e, out) {
    const s = Math.sin(e.yaw), c = Math.cos(e.yaw);
    const lz = TUNING.boss.coreLocal[2];
    return out.set(e.position.x + s * lz, e.position.y + TUNING.boss.coreLocal[1], e.position.z + c * lz);
  }

  function enterBossPhase(e, phase) {
    e.phase = phase;
    const pcfg = BOSS_PHASES[phase];
    emit({ type: 'bossPhase', phase });
    sfx('bossPhase', { pitch: phase === 2 ? 0.9 : 1.08 }, 0.0);
    // roar beat (cancels the current windup; hazards already on the floor still play out)
    e.attack = 'roar';
    e.attackT = 0;
    e.roarDur = 1.45;
    e.focusPose = 0;
    e.slamPose = 0;
    e.orbTimer = 1.0;
    e.eruptionTimer = 2.0;
    // adds arrive through portals shortly after the roar begins
    const adds = TUNING.boss.addSpawns[phase === 2 ? 'phase2' : 'phase3'] || [];
    for (let i = 0; i < adds.length; i++) {
      const a = adds[i];
      state.pending.push({
        delay: TUNING.boss.addDelay + i * 0.28,
        kind: a.kind,
        position: { x: a.x, y: 0, z: a.z },
        options: { isAdd: true },
        isAdd: true,
      });
    }
    fx.spawnFlash(e.position.x, e.position.y + 0.9, e.position.z + 2.2, 7.5, [3.8, 1.7, 0.55], 0.45);
    fx.spawnEmbers(e.position.x, e.position.y + 1.0, e.position.z + 2.0, 36, { speed: 6.0, up: 3.4, life: 1.4, size: 0.09, heat: 0.95, spread: 0.9, gravity: 0.9 });
    fx.spawnSmoke(e.position.x, e.position.y, e.position.z + 1.5, 8, { size: 3.2, rise: 1.6, life: 2.2, alpha: 0.5, heat: 0.5, spread: 2.4 });
  }

  function handleBossPhases(e) {
    if (e.kind !== 'boss' || e.dying) return;
    const ratio = e.health / e.maxHealth;
    while (e.phase < 3 && ratio <= (e.phase === 1 ? TUNING.boss.phase2At : TUNING.boss.phase3At)) {
      enterBossPhase(e, e.phase + 1);
    }
  }

  function beginBossDeath(e, headshot, point) {
    if (e.dying) return;
    e.health = 0;
    e.dying = true;
    e.alive = false;
    e.targetable = false;
    e.state = 'dying';
    e.deathT = 0;
    e.deathHeadshot = !!headshot;
    e.attack = 'idle';
    e.focusPose = 0; e.slamPose = 0; e.roarPose = 0;
    e.fxStage = 0;
    state.boss = e; // stays registered while dying
    // clear the arena of boss ordnance + adds so the dissolve is readable
    clearBossProjectiles();
    killAddsSilently();
    sfx('bossDeath', { pitch: 1.0 }, 0.0);
    const cx = e.position.x, cy = e.position.y + 0.7, cz = e.position.z + 1.5;
    fx.killBurst(cx, cy, cz, 'boss', true);
    fx.spawnFlash(cx, cy, cz, 12, [4.0, 1.9, 0.7], 0.6);
    fx.spawnShockwaveHint = undefined; // no-op (kept for clarity)
  }

  function beginDeath(e, headshot, point) {
    if (e.dying) return;
    e.health = 0;
    e.dying = true;
    e.alive = false;
    e.targetable = false;
    e.state = 'dying';
    e.deathT = 0;
    e.deathHeadshot = !!headshot;
    if (e.kind === 'boss') { beginBossDeath(e, headshot, point); return; }
    const cy = e.position.y + (e.kind === 'stalker' ? 1.35 : 2.0);
    const px = point ? point.x : e.position.x;
    const py = point ? point.y : cy;
    const pz = point ? point.z : e.position.z;
    sfx('enemyDeath', { pitch: e.kind === 'warden' ? 1.12 : 0.9 + rand() * 0.15 }, 0.055);
    killBurstAt(px, py, pz, e.kind, headshot);
    emit({ type: 'enemyKilled', kind: e.kind, headshot: !!headshot, position: e.position.clone() });
  }

  /**
   * Apply damage to an enemy. Returns true if the hit killed it.
   * opts: { headshot, point: Vector3, source: 'hitscan'|'area'|'other' }
   */
  function applyDamage(e, baseDamage, opts = {}) {
    if (!e || e.dying || e.dead) return false;
    const headshot = !!opts.headshot;
    const amount = Math.max(0, Number(baseDamage) || 0) * (headshot ? TUNING.headMult : 1);
    if (amount <= 0) return false;
    e.health = Math.max(0, e.health - amount);
    e.lastHitAt = state.time;
    e.model.setHit(e.kind === 'boss' ? 0.18 : 0.42);
    const pt = opts.point;
    const hx = pt ? pt.x : e.position.x;
    const hy = pt ? pt.y : e.position.y + (e.kind === 'stalker' ? 1.4 : e.kind === 'warden' ? 2.0 : 8.2);
    const hz = pt ? pt.z : e.position.z;
    if (e.kind === 'boss') {
      sfx('bossHit', { pitch: headshot ? 1.15 : 0.95 }, 0.09);
      fx.hitBurst(hx, hy, hz, headshot);
      if (e.health > 0) handleBossPhases(e);
      else beginBossDeath(e, headshot, pt);
    } else {
      fx.hitBurst(hx, hy, hz, headshot);
      if (e.health > 0 && opts.source === 'area') {
        staggerEnemy(e, e.staggerDur, opts.center);
      } else if (e.health > 0 && headshot) {
        // a clean skull hit briefly interrupts a windup even without area stagger
        staggerEnemy(e, 0.22, null);
      }
      if (e.health <= 0) beginDeath(e, headshot, pt);
    }
    return e.health <= 0 && (e.dying || e.dead);
  }

  function staggerEnemy(e, dur, center) {
    if (!e || e.dying || e.dead || e.kind === 'boss') return;
    e.staggerT = Math.max(e.staggerT, dur || 0.4);
    if (e.state !== 'spawning' && e.state !== 'dying') {
      e.state = 'stagger';
      e.stateT = 0;
    }
    e.cooldown = Math.max(e.cooldown, 0.35);
    if (center && e.kind !== 'boss') {
      const dx = e.position.x - center.x;
      const dz = e.position.z - center.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.01) {
        const kb = e.kind === 'warden' ? 0.7 : 0.5;
        e.position.x += (dx / l) * kb;
        e.position.z += (dz / l) * kb;
        resolvePosition(e.position, e.radius);
      }
    }
  }

  /* ====================================================================== */
  /*  hitscan / areaDamage                                                  */
  /* ====================================================================== */
  function hitscan(origin, direction, damage) {
    const miss = { hit: false, killed: false, headshot: false, point: null, kind: null, enemy: null };
    if (origin == null || direction == null) return miss;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    let dx = direction.x, dy = direction.y, dz = direction.z;
    if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) return miss;
    const dl = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(dl) || dl < 1e-6) return miss;
    dx /= dl; dy /= dl; dz /= dl;
    const maxT = TUNING.hitscanMaxRange;
    let bestT = Infinity, bestE = null, bestHead = false;

    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.dying || e.dead || !e.targetable) continue;
      forEachSphere(e, (sx, sy, sz, r, head) => {
        const t = raySphere(ox, oy, oz, dx, dy, dz, sx, sy, sz, r);
        if (t >= 0 && t <= maxT && t < bestT) {
          bestT = t; bestE = e; bestHead = head;
        }
      });
    }
    if (!bestE) return miss;

    const point = new THREE.Vector3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);
    const e = bestE;
    const killed = applyDamage(e, damage, { headshot: bestHead, point, source: 'hitscan' });
    return { hit: true, killed, headshot: bestHead, point, kind: e.kind, enemy: e };
  }

  function areaDamage(center, radius, damage) {
    const out = [];
    if (!center || !(radius > 0) || !(damage > 0)) return out;
    if (!Number.isFinite(center.x) || !Number.isFinite(center.z)) return out;
    const cx = center.x, cy = Number.isFinite(center.y) ? center.y : 1.2, cz = center.z;
    const snapshot = state.enemies.slice();
    for (let i = 0; i < snapshot.length; i++) {
      const e = snapshot[i];
      if (e.dying || e.dead) continue;
      // sphere-vs-sphere against every hit sphere (XZ + Y)
      let hitX = 0, hitY = 0, hitZ = 0, hitGap = Infinity, hitR = 0.4;
      forEachSphere(e, (sx, sy, sz, r) => {
        const d = Math.hypot(sx - cx, sy - cy, sz - cz);
        const gap = d - r - radius;
        if (gap <= 0) {
          // closest surface point of the hit sphere toward the blast centre
          const inv = d > 1e-4 ? 1 / d : 0;
          const px = sx + (cx - sx) * inv * r;
          const py = sy + (cy - sy) * inv * r;
          const pz = sz + (cz - sz) * inv * r;
          if (gap < hitGap) { hitGap = gap; hitX = px; hitY = py; hitZ = pz; hitR = r; }
        }
      });
      if (hitGap === Infinity) continue;
      const point = new THREE.Vector3(hitX || e.position.x, hitY || (e.position.y + 1.2), hitZ || e.position.z);
      const killed = applyDamage(e, damage, { headshot: false, point, source: 'area', center });
      if (!killed) staggerEnemy(e, e.staggerDur, center);
      out.push({ kind: e.kind, killed: !!killed, headshot: false });
    }
    return out;
  }

  /* ====================================================================== */
  /*  Stalker AI                                                            */
  /* ====================================================================== */
  function updateStalker(e, dt, time) {
    const T = TUNING.stalker;
    const pose = e.pose;
    const px = state.playerPos.x, pz = state.playerPos.z;
    let dx = px - e.position.x, dz = pz - e.position.z;
    let dist = Math.hypot(dx, dz) || 1e-4;
    let moveAmt = 0;
    let windup = 0, strike = 0, stagger = 0;
    const playerAlive = state.playerAlive;

    // face the player
    const targetYaw = Math.atan2(dx, dz);
    const turnRate = (e.state === 'windup' || e.state === 'strike') ? 9.5 : 5.6;
    e.yaw = turnTo(e.yaw, targetYaw, turnRate, dt);

    e.staggerT = Math.max(0, e.staggerT - dt);
    e.cooldown = Math.max(0, e.cooldown - dt);
    e.stateT += dt;

    if (e.state === 'stagger') {
      stagger = clamp(1 - e.stateT / Math.max(0.05, e.staggerDur), 0, 1);
      stagger = Math.min(1, stagger * 1.6);
      if (e.stateT >= e.staggerDur || e.staggerT <= 0) { e.state = 'chase'; e.stateT = 0; stagger = 0; }
    } else if (e.state === 'windup') {
      windup = clamp(e.stateT / T.windup, 0, 1);
      // creep forward during the coil so the strike can connect
      if (playerAlive && dist > T.range * 0.8) {
        const sp = 1.1;
        moveEnemy(e, (dx / dist) * sp * dt, (dz / dist) * sp * dt);
        moveAmt = 0.25;
      }
      if (e.stateT >= T.windup) {
        // --- strike begins: resolve melee hit volume ---
        e.state = 'strike'; e.stateT = 0;
        e.cooldown = T.cooldown;
        clawSlashFx(e, true);
        if (playerAlive) {
          dx = px - e.position.x; dz = pz - e.position.z;
          dist = Math.hypot(dx, dz) || 1e-4;
          const fxw = Math.sin(e.yaw), fzw = Math.cos(e.yaw);
          const facing = (dx * fxw + dz * fzw) / dist;
          if (dist <= T.range + T.rangeGrace && facing >= T.facingMinDot) {
            const amount = Math.round(T.damageMin + rand() * (T.damageMax - T.damageMin));
            emit({
              type: 'playerDamage', amount,
              source: new THREE.Vector3(e.position.x, e.position.y + 1.25, e.position.z),
              kind: 'melee',
            });
          }
        }
      }
    } else if (e.state === 'strike') {
      strike = 1;
      // short lunge along facing
      if (e.stateT < T.strikeTime * 0.75) {
        const sp = 3.6;
        moveEnemy(e, Math.sin(e.yaw) * sp * dt, Math.cos(e.yaw) * sp * dt);
      }
      if (e.stateT >= T.strikeTime) { e.state = 'recover'; e.stateT = 0; }
    } else if (e.state === 'recover') {
      strike = clamp(1 - e.stateT / T.recover, 0, 1) * 0.7;
      if (e.stateT >= T.recover) { e.state = 'chase'; e.stateT = 0; }
    } else {
      // chase
      e.state = 'chase';
      if (playerAlive) {
        if (e.staggerT > 0) {
          e.state = 'stagger'; e.stateT = 0;
        } else if (dist <= T.range && e.cooldown <= 0) {
          e.state = 'windup'; e.stateT = 0;
          e.windupFired = false;
          sfx('enemySwing', { pitch: 0.9 + rand() * 0.25 }, 0.08);
          if (time - e.lastGrowl > 1.4 + rand() * 2.4) { e.lastGrowl = time; sfx('enemyGrowl', { pitch: 0.85 + rand() * 0.2 }, 0.75); }
        } else {
          // approach with a slight hunter's weave
          const nx = dx / dist, nz = dz / dist;
          e.strafeTimer -= dt;
          if (e.strafeTimer <= 0) { e.strafeTimer = 1.4 + rand() * 2.2; e.strafeDir = rand() < 0.5 ? -1 : 1; }
          let vx = nx, vz = nz;
          if (dist < 5.5) { vx += -nz * e.strafeDir * 0.35; vz += nx * e.strafeDir * 0.35; }
          const vl = Math.hypot(vx, vz) || 1;
          let sp = e.speed;
          if (dist <= T.stopDist) sp = 0;
          else if (dist < T.range + 0.8) sp *= 0.35;
          if (sp > 0) {
            moveEnemy(e, (vx / vl) * sp * dt, (vz / vl) * sp * dt);
            moveAmt = clamp(sp / T.speedMax, 0.35, 1);
          }
          // occasional hungry growl while hunting
          if (time - e.lastGrowl > 2.8 + rand() * 2.5) { e.lastGrowl = time; sfx('enemyGrowl', { pitch: 0.8 + rand() * 0.3 }, 0.9); }
        }
      }
    }

    pose.move = moveAmt;
    pose.windup = windup;
    pose.strike = strike;
    pose.stagger = stagger;
    pose.focus = 0;
    pose.dead = 0;
    pose.clipY = -1e5;
    pose.rise01 = 1;
    pose.rage = 0;

    e.model.root.position.set(e.position.x, e.groundY, e.position.z);
    e.model.root.rotation.y = e.yaw;
    e.model.update(dt, time, pose, e.groundY);
  }

  /* ====================================================================== */
  /*  Warden AI                                                             */
  /* ====================================================================== */
  function fireWardenOrb(e, time) {
    const T = TUNING.warden;
    e.model.getMuzzleWorld(_muzzle);
    const p = state.playerPos, v = state.playerVel;
    // aim at the player's chest, with a light lead so strafing matters
    const lead = 0.11;
    const tx = p.x + v.x * lead;
    const ty = p.y + 1.18 + v.y * lead * 0.4;
    const tz = p.z + v.z * lead;
    let dx = tx - _muzzle.x, dy = ty - _muzzle.y, dz = tz - _muzzle.z;
    // tiny aim error so volleys are dodgeable / not robotic
    const jitter = 0.035;
    dx += (rand() - 0.5) * jitter * Math.hypot(dx, dz);
    dz += (rand() - 0.5) * jitter * Math.hypot(dx, dz);
    const dl = Math.hypot(dx, dy, dz) || 1;
    const sp = T.orbSpeed;
    const origin = new THREE.Vector3(_muzzle.x, _muzzle.y, _muzzle.z);
    orbs.spawn({
      x: origin.x, y: origin.y, z: origin.z,
      vx: (dx / dl) * sp, vy: (dy / dl) * sp, vz: (dz / dl) * sp,
      radius: T.orbRadius,
      damage: Math.round(T.orbDamageMin + rand() * (T.orbDamageMax - T.orbDamageMin)),
      kind: 'orb', life: T.orbLife, origin, owner: e,
    });
    fx.spawnFlash(origin.x, origin.y, origin.z, 2.4, [3.4, 1.35, 0.45], 0.22);
    fx.spawnEmbers(origin.x, origin.y, origin.z, 10, { speed: 2.2, up: 0.6, life: 0.6, size: 0.06, heat: 0.95, spread: 0.7, dir: [dx / dl, dy / dl, dz / dl] });
    e.firePulse = 1;
  }

  function updateWarden(e, dt, time) {
    const T = TUNING.warden;
    const pose = e.pose;
    const px = state.playerPos.x, pz = state.playerPos.z;
    let dx = px - e.position.x, dz = pz - e.position.z;
    let dist = Math.hypot(dx, dz) || 1e-4;
    let moveAmt = 0, cast = 0, stagger = 0;
    const playerAlive = state.playerAlive;

    e.yaw = turnTo(e.yaw, Math.atan2(dx, dz), e.state === 'cast' ? 6.5 : 4.2, dt);
    e.staggerT = Math.max(0, e.staggerT - dt);
    e.cooldown = Math.max(0, e.cooldown - dt);
    e.firePulse = Math.max(0, e.firePulse - dt * 5.5);
    e.stateT += dt;
    e.strafeTimer -= dt;
    if (e.strafeTimer <= 0) { e.strafeTimer = 2.0 + rand() * 2.6; e.strafeDir = rand() < 0.5 ? -1 : 1; }

    if (e.state === 'stagger') {
      stagger = Math.min(1, clamp(1 - e.stateT / Math.max(0.05, e.staggerDur), 0, 1) * 1.6);
      if (e.stateT >= e.staggerDur || e.staggerT <= 0) { e.state = 'idle'; e.stateT = 0; stagger = 0; }
    } else if (e.state === 'cast') {
      e.castT += dt;
      cast = clamp(e.castT / T.castTelegraph, 0, 1);
      // drift slightly while gathering the orb
      if (playerAlive) {
        const nx = dx / dist, nz = dz / dist;
        const dir = dist < T.prefMin ? -1 : dist > T.prefMax ? 1 : 0;
        const tx = -nz * e.strafeDir, tz = nx * e.strafeDir;
        let vx = nx * dir * 0.8 + tx * 0.42, vz = nz * dir * 0.8 + tz * 0.42;
        const vl = Math.hypot(vx, vz);
        if (vl > 0.05) { moveEnemy(e, (vx / vl) * T.speed * 0.5 * dt, (vz / vl) * T.speed * 0.5 * dt); moveAmt = 0.3; }
        // embers gather at the sigil
        if (rand() < dt * 30) {
          e.model.getMuzzleWorld(_v3);
          const a = rand() * TAU, rr = 0.5 + rand() * 0.5;
          fx.spawnEmbers(_v3.x + Math.cos(a) * rr, _v3.y + (rand() - 0.5) * 0.6, _v3.z + Math.sin(a) * 0.2, 1, {
            speed: 0.2, up: 0.1, life: 0.55, size: 0.06, heat: 0.95, spread: 0.3, gravity: 0.1, drag: 1.2,
            dir: [-Math.sin(a), 0.25, -0.2],
          });
        }
      }
      if (e.castT >= T.castTelegraph) {
        if (playerAlive) fireWardenOrb(e, time);
        e.state = 'idle'; e.stateT = 0;
        e.cooldown = T.cooldownAfterFire;
        cast = 0;
      }
    } else {
      // idle / reposition
      e.state = 'idle';
      if (e.staggerT > 0) {
        e.state = 'stagger'; e.stateT = 0;
      } else if (playerAlive && dist <= T.maxCastRange && e.cooldown <= 0) {
        e.state = 'cast'; e.castT = 0; e.stateT = 0;
        sfx('wardenCast', { pitch: 0.92 + rand() * 0.18 }, 0.12);
      } else if (playerAlive) {
        const nx = dx / dist, nz = dz / dist;
        let radial = 0;
        if (dist < T.prefMin) radial = -1;
        else if (dist > T.prefMax) radial = 1;
        const tx = -nz * e.strafeDir, tz = nx * e.strafeDir;
        let vx = nx * radial + tx * 0.55;
        let vz = nz * radial + tz * 0.55;
        // hug the arena — drift toward the centre if too far out
        const dc = Math.hypot(e.position.x, e.position.z);
        if (dc > 26) { vx += (-e.position.x / dc) * 0.9; vz += (-e.position.z / dc) * 0.9; }
        const vl = Math.hypot(vx, vz);
        if (vl > 0.02) {
          const sp = dist < 8 ? T.retreatSpeed : T.speed;
          moveEnemy(e, (vx / vl) * sp * dt, (vz / vl) * sp * dt);
          moveAmt = clamp(sp / T.speed, 0, 1);
        }
      }
    }

    pose.move = moveAmt;
    pose.cast = cast;
    pose.fire = e.firePulse;
    pose.stagger = stagger;
    pose.windup = 0;
    pose.strike = 0;
    pose.focus = cast;
    pose.dead = 0;
    pose.clipY = -1e5;
    pose.rise01 = 1;
    pose.rage = 0;

    e.model.root.position.set(e.position.x, e.groundY, e.position.z);
    e.model.root.rotation.y = e.yaw;
    e.model.update(dt, time, pose, e.groundY);
  }

  /* ====================================================================== */
  /*  Boss AI                                                               */
  /* ====================================================================== */
  function pickEruptionTargets(count) {
    const T = TUNING.boss;
    const out = [];
    const p = state.playerPos;
    const lim = arenaLimit() - 1.2;
    const v = state.playerVel;
    const clampToLim = (x, z) => {
      const d = Math.hypot(x, z);
      if (d > lim) { x *= lim / d; z *= lim / d; }
      return { x, z };
    };
    const lead = 0.28;
    const c0 = clampToLim(p.x + v.x * lead, p.z + v.z * lead);
    out.push({ x: c0.x, z: c0.z, radius: T.eruptionRadiusMin + rand() * (T.eruptionRadiusMax - T.eruptionRadiusMin) });
    let guard = 0;
    while (out.length < count && guard++ < 24) {
      const a = rand() * TAU;
      const dd = 3.8 + rand() * 2.8;
      const c = clampToLim(p.x + Math.cos(a) * dd, p.z + Math.sin(a) * dd);
      let ok = true;
      for (const o of out) { if (Math.hypot(o.x - c.x, o.z - c.z) < 3.4) ok = false; }
      if (ok) out.push({ x: c.x, z: c.z, radius: T.eruptionRadiusMin + rand() * (T.eruptionRadiusMax - T.eruptionRadiusMin) });
    }
    while (out.length < count) {
      const a = rand() * TAU;
      out.push({ x: clampToLim(p.x + Math.cos(a) * 6, p.z + Math.sin(a) * 6).x, z: clampToLim(p.x + Math.cos(a) * 6, p.z + Math.sin(a) * 6).z, radius: 3.0 });
    }
    return out;
  }

  function startBossOrb(e, cfg) {
    e.attack = 'orb'; e.attackT = 0; e.attackDur = cfg.orbWindup;
  }

  function startBossEruption(e, cfg) {
    e.attack = 'erupt'; e.attackT = 0; e.attackDur = cfg.eruptionWindup;
    const targets = pickEruptionTargets(cfg.eruptionCount);
    for (const t of targets) hazards.spawn(t.x, t.z, t.radius, cfg.eruptionWindup);
    sfx('alarm', { pitch: 0.82 + rand() * 0.08 }, 0.42);
  }

  function fireBossVolley(e, cfg) {
    const T = TUNING.boss;
    e.model.getMuzzleWorld(_muzzle);
    const p = state.playerPos, v = state.playerVel;
    const lead = 0.16;
    const tx = p.x + v.x * lead;
    const ty = p.y + 1.15 + v.y * lead * 0.3;
    const tz = p.z + v.z * lead;
    let dx = tx - _muzzle.x, dy = ty - _muzzle.y, dz = tz - _muzzle.z;
    const horiz = Math.hypot(dx, dz) || 1;
    const baseYaw = Math.atan2(dx, dz);
    const basePitch = Math.atan2(dy, horiz);
    const n = cfg.orbCount;
    const origin = new THREE.Vector3(_muzzle.x, _muzzle.y, _muzzle.z);
    for (let k = 0; k < n; k++) {
      const off = n === 1 ? 0 : ((k / (n - 1)) - 0.5) * 2 * cfg.orbSpread;
      const yaw = baseYaw + off;
      const sp = cfg.orbSpeed * (0.95 + rand() * 0.1);
      const cp = Math.cos(basePitch);
      orbs.spawn({
        x: origin.x + Math.sin(yaw) * 0.4, y: origin.y, z: origin.z + Math.cos(yaw) * 0.4,
        vx: Math.sin(yaw) * cp * sp,
        vy: Math.sin(basePitch) * sp + 0.4,
        vz: Math.cos(yaw) * cp * sp,
        radius: T.orbRadius,
        damage: T.orbDamage,
        kind: 'bossOrb',
        life: T.orbLife,
        origin,
        owner: e,
      });
    }
    fx.spawnFlash(origin.x, origin.y, origin.z, 4.8, [3.8, 1.55, 0.5], 0.3);
    fx.spawnEmbers(origin.x, origin.y, origin.z, 22, { speed: 4.6, up: 1.0, life: 0.9, size: 0.085, heat: 0.95, spread: 0.8, gravity: 0.5 });
    fx.spawnSmoke(origin.x, origin.y, origin.z, 3, { size: 1.8, rise: 0.9, life: 1.4, alpha: 0.4, heat: 0.5, spread: 1.2 });
  }

  function updateBoss(e, dt, time) {
    const T = TUNING.boss;
    const pose = e.pose;

    /* ---- rise / intro ---- */
    if (e.spawning) {
      e.spawnT += dt;
      const p = clamp(e.spawnT / T.spawnDur, 0, 1);
      e.targetable = true;
      pose.rise = p;
      pose.focus = 0;
      pose.slam = 0;
      pose.roar = clamp(0.85 * Math.sin(p * Math.PI), 0, 1);
      pose.dead = 0;
      pose.deadT = 0;
      pose.clipY = -1e5;
      // face the player gently while rising
      if (state.playerKnown) {
        const ty = Math.atan2(state.playerPos.x - e.position.x, state.playerPos.z - e.position.z);
        e.yaw = turnTo(e.yaw, ty, 1.6, dt);
      }
      e.model.root.position.copy(e.position);
      e.model.root.rotation.y = e.yaw;
      e.model.update(dt, time, pose, 0);
      // core charge during rise
      if (rand() < dt * 26) {
        e.model.getCoreWorld(_v3);
        const a = rand() * TAU, rr = 2.2 + rand() * 2.6;
        fx.spawnEmbers(_v3.x + Math.cos(a) * rr, 0.2 + rand() * 0.6, _v3.z + Math.sin(a) * rr, 1, { speed: 0.4, up: 2.4, life: 1.4, size: 0.075, heat: 0.9, spread: 0.5, gravity: 0.6, dir: [-Math.cos(a) * 0.7, 1.2, -Math.sin(a) * 0.7] });
      }
      if (p >= 1) {
        e.spawning = false;
        e.state = 'active';
        e.attack = 'idle';
        e.orbTimer = 1.15;
        e.eruptionTimer = 2.5;
      }
      return;
    }

    /* ---- dying: the 2.4 s dissolve ---- */
    if (e.dying) {
      e.deathT += dt;
      const p = clamp(e.deathT / e.deathDur, 0, 1);
      pose.dead = p;
      pose.deadT = e.deathT;
      pose.rise = 1;
      pose.focus = clamp(1 - p * 1.4, 0, 1) * 0.8;
      pose.slam = 0;
      pose.roar = clamp(1 - p * 2.2, 0, 1) * 0.8;
      pose.clipY = -1e5;

      // staged bursts along the dissolve
      const stages = [0.04, 0.24, 0.44, 0.62, 0.8, 0.93];
      while (e.fxStage < stages.length && p >= stages[e.fxStage]) {
        const st = e.fxStage++;
        const a = st * 1.3 + 0.5;
        const bx = e.position.x + (st % 2 ? 1 : -1) * (0.8 + rand() * 1.4);
        const by = e.position.y - 1.2 + rand() * 3.6;
        const bz = e.position.z + 1.4 + Math.cos(a) * 1.2;
        fx.killBurst(bx, by, bz, 'boss', st === 2 || st === 4);
        if (st === 1) fx.spawnFlash(bx, by, bz, 10, [4.2, 1.9, 0.7], 0.45);
        if (st === 4) fx.spawnFlash(e.position.x, e.position.y + 1.2, e.position.z + 2.4, 15, [4.4, 2.2, 0.9], 0.5);
      }
      // continuous embers
      if (rand() < dt * 60) {
        e.model.getCoreWorld(_v3);
        fx.spawnEmbers(_v3.x + (rand() - 0.5) * 4.5, _v3.y + (rand() - 0.5) * 3.5, _v3.z + (rand() - 0.5) * 2.0, 1, { speed: 2.5 + rand() * 2.5, up: 2.4, life: 1.5, size: 0.09, heat: 0.95, spread: 0.9, gravity: 0.9 });
      }
      if (p >= 0.86 && rand() < dt * 3) {
        fx.spawnSmoke(e.position.x + (rand() - 0.5) * 6, e.position.y - 1 + rand() * 3, e.position.z + 1.5, 1, { size: 3.5, rise: 1.2, life: 2.2, alpha: 0.4, heat: 0.5, spread: 2.0 });
      }

      e.model.root.position.copy(e.position);
      e.model.root.rotation.y = e.yaw;
      e.model.update(dt, time, pose, 0);

      if (e.deathT >= e.deathDur) {
        // end of dissolve: bossKilled then enemyKilled (lead counts on bossKilled)
        const pos = e.position.clone();
        const hs = e.deathHeadshot;
        if (state.boss === e) state.boss = null;
        e.dead = true;
        e.remove = true;
        e.state = 'dead';
        e.alive = false;
        emit({ type: 'bossKilled', headshot: !!hs, position: pos.clone() });
        emit({ type: 'enemyKilled', kind: 'boss', headshot: !!hs, position: pos });
      }
      return;
    }

    /* ---- active ---- */
    const px = state.playerPos.x, pz = state.playerPos.z;
    const ty = Math.atan2(px - e.position.x, pz - e.position.z);
    e.yaw = turnTo(e.yaw, ty, 1.9, dt);
    const cfg = BOSS_PHASES[e.phase] || BOSS_PHASES[1];

    let focusPose = 0, slamPose = 0, roarPose = 0;

    if (!state.playerAlive) {
      if (e.attack === 'orb' || e.attack === 'erupt') { e.attack = 'idle'; e.attackT = 0; }
    }

    if (e.attack === 'orb') {
      e.attackT += dt;
      focusPose = clamp(e.attackT / e.attackDur, 0, 1);
      if (state.playerAlive && rand() < dt * 26) {
        e.model.getCoreWorld(_v3);
        fx.spawnEmbers(_v3.x + (rand() - 0.5) * 2.0, _v3.y + (rand() - 0.5) * 2.0, _v3.z + 0.6 + rand() * 0.8, 1, { speed: 0.8, up: 0.5, life: 0.55, size: 0.07, heat: 0.95, spread: 0.6, gravity: 0.2, dir: [0, 0.2, 0.8] });
      }
      if (e.attackT >= e.attackDur) {
        if (state.playerAlive) fireBossVolley(e, cfg);
        e.attack = 'idle'; e.attackT = 0;
        e.orbTimer = cfg.orbEvery;
        focusPose = 0;
      }
    } else if (e.attack === 'erupt') {
      e.attackT += dt;
      slamPose = clamp(e.attackT / (e.attackDur * 0.72), 0, 1);
      if (e.attackT >= e.attackDur) {
        e.attack = 'slam'; e.attackT = 0;
        e.eruptionTimer = cfg.eruptionEvery;
        // impact thump + ground dust
        fx.spawnFlash(e.position.x, 0.6, e.position.z + 3.0, 6.0, [3.4, 1.3, 0.4], 0.28);
        sfx('enemyGrowl', { pitch: 0.55 }, 0.2);
      }
    } else if (e.attack === 'slam') {
      e.attackT += dt;
      slamPose = -1 + clamp(e.attackT / 0.5, 0, 1);
      if (e.attackT >= 0.5) { e.attack = 'idle'; e.attackT = 0; slamPose = 0; }
    } else if (e.attack === 'roar') {
      e.attackT += dt;
      roarPose = clamp(e.attackT / 0.2, 0, 1) * clamp((e.roarDur - e.attackT) / 0.4, 0, 1);
      if (e.attackT >= e.roarDur) { e.attack = 'idle'; e.attackT = 0; roarPose = 0; e.orbTimer = 0.8; e.eruptionTimer = 1.8; }
      if (rand() < dt * 40) {
        e.model.getCoreWorld(_v3);
        const a = rand() * TAU, rr = 3 + rand() * 3;
        fx.spawnEmbers(_v3.x + Math.cos(a) * rr, _v3.y - 2 + rand() * 4, _v3.z + Math.sin(a) * rr * 0.5, 1, { speed: 2.5, up: 2.8, life: 1.3, size: 0.08, heat: 0.95, spread: 0.7, gravity: 0.7 });
      }
    } else {
      // idle: pick the next attack from the phase script
      e.orbTimer -= dt;
      e.eruptionTimer -= dt;
      if (e.orbTimer <= 0 && e.orbTimer <= e.eruptionTimer) {
        startBossOrb(e, cfg);
        focusPose = 0;
      } else if (e.eruptionTimer <= 0) {
        startBossEruption(e, cfg);
        slamPose = 0;
      }
    }

    e.focusPose = focusPose;
    e.slamPose = slamPose;
    e.roarPose = roarPose;

    pose.focus = focusPose;
    pose.slam = slamPose;
    pose.roar = roarPose;
    pose.dead = 0;
    pose.deadT = 0;
    pose.rise = 1;
    pose.clipY = -1e5;

    e.model.root.position.copy(e.position);
    e.model.root.rotation.y = e.yaw;
    e.model.update(dt, time, pose, 0);

    // ambient embers drifting off the body while idle/charging
    if (rand() < dt * 14) {
      e.model.getCoreWorld(_v3);
      fx.spawnEmbers(_v3.x + (rand() - 0.5) * 2.2, _v3.y - 1 + rand() * 2.0, _v3.z + 0.4 + rand() * 0.6, 1, { speed: 0.5, up: 1.1, life: 1.5, size: 0.055, heat: 0.8, spread: 0.8, gravity: 0.6 });
    }
  }

  /* ====================================================================== */
  /*  Spawn rise / death movement for regular enemies                       */
  /* ====================================================================== */
  function updateRegular(e, dt, time) {
    const pose = e.pose;

    if (e.dying) {
      e.deathT += dt;
      const p = clamp(e.deathT / e.deathDur, 0, 1);
      pose.dead = p;
      pose.deadT = e.deathT;
      pose.windup = 0; pose.strike = 0; pose.cast = 0; pose.fire = 0;
      pose.stagger = 0;
      pose.focus = 0;
      pose.clipY = -1e5;
      pose.rise01 = 1;
      pose.move = 0;
      e.model.root.position.set(e.position.x, e.groundY, e.position.z);
      e.model.root.rotation.y = e.yaw;
      e.model.update(dt, time, pose, e.groundY);
      if (e.deathT >= e.deathDur) {
        e.dead = true;
        e.remove = true;
      }
      return;
    }

    if (e.spawning) {
      e.spawnT += dt;
      const p = clamp(e.spawnT / e.spawnDur, 0, 1);
      const e2 = easeOutCubic(p);
      const riseDepth = e.kind === 'stalker' ? TUNING.stalker.riseDepth : TUNING.warden.riseDepth;
      pose.move = 0; pose.windup = 0; pose.strike = 0; pose.cast = 0; pose.fire = 0; pose.stagger = 0; pose.focus = 0;
      pose.dead = 0; pose.deadT = 0;
      pose.clipY = e.groundY + 0.03;
      pose.rise01 = p;
      // face player while emerging
      if (state.playerKnown) {
        e.yaw = turnTo(e.yaw, Math.atan2(state.playerPos.x - e.position.x, state.playerPos.z - e.position.z), 3.2, dt);
      }
      e.model.root.position.set(e.position.x, e.groundY - riseDepth * (1 - e2), e.position.z);
      e.model.root.rotation.y = e.yaw;
      e.model.update(dt, time, pose, e.groundY);
      e.targetable = p >= 0.42;
      if (rand() < dt * 20) {
        const rr = e.kind === 'warden' ? 1.4 : 1.3;
        const a = rand() * TAU;
        fx.spawnEmbers(e.position.x + Math.cos(a) * rr * rand(), e.groundY + 0.15, e.position.z + Math.sin(a) * rr * rand(), 1, { speed: 0.8, up: 2.2, life: 0.8, size: 0.06, heat: 0.9, spread: 0.5, gravity: 0.5 });
      }
      if (p >= 1) {
        e.spawning = false;
        e.state = e.staggerT > 0 ? 'stagger' : (e.kind === 'stalker' ? 'chase' : 'idle');
        e.stateT = 0;
        e.targetable = true;
        e.cooldown = e.kind === 'warden' ? TUNING.warden.firstCastDelayMin + rand() * 0.5 : 0.2;
        e.model.root.position.set(e.position.x, e.groundY, e.position.z);
        if (e.kind === 'stalker' && rand() < 0.8) sfx('enemyGrowl', { pitch: 0.82 + rand() * 0.25 }, 0.5);
      }
      return;
    }

    e.targetable = true;
    pose.clipY = -1e5;
    pose.rise01 = 1;

    if (e.kind === 'stalker') updateStalker(e, dt, time);
    else updateWarden(e, dt, time);
  }

  /* ====================================================================== */
  /*  Orbs & hazards collision / damage                                     */
  /* ====================================================================== */
  function orbHitsPlayer(u) {
    if (!state.playerKnown || !state.playerAlive) return false;
    const p = state.playerPos;
    const rr = state.playerRadius + u.radius;
    const lowY = p.y + 0.25;
    const highY = p.y + PLAYER_HEIGHT + 0.1;
    const hy = clamp(u.y, lowY, highY);
    const dx = u.x - p.x, dy = u.y - hy, dz = u.z - p.z;
    return dx * dx + dy * dy + dz * dz <= rr * rr;
  }

  function orbHitsWorld(u) {
    if (u.y <= 0.12) return true;
    const lim = boundsRadius() + 3;
    if (u.x * u.x + u.z * u.z > lim * lim) return true;
    if (u.y < 4.6 && world && Array.isArray(world.colliders)) {
      const cols = world.colliders;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        if (!c || !Number.isFinite(c.x)) continue;
        const rr = (Number.isFinite(c.r) ? c.r : 1) * 0.82;
        const dx = u.x - c.x, dz = u.z - c.z;
        if (dx * dx + dz * dz < rr * rr) return true;
      }
    }
    return false;
  }

  function impactOrb(u, onPlayer) {
    const x = u.x, y = Math.max(0.25, u.y), z = u.z;
    fx.spawnFlash(x, y, z, onPlayer ? 2.6 : 2.0, [3.6, 1.5, 0.5], 0.24);
    fx.spawnEmbers(x, y, z, onPlayer ? 18 : 12, { speed: 3.4, up: 1.2, life: 0.8, size: 0.07, heat: 0.95, spread: 0.8, gravity: 0.7 });
    fx.spawnSmoke(x, y, z, 2, { size: 1.0, rise: 0.8, life: 1.2, alpha: 0.35, heat: 0.45 });
    sfx('wardenOrbHit', { pitch: onPlayer ? 0.95 : 1.05 }, 0.06);
  }

  function updateOrbsAndHazards(dt, time) {
    /* ---- orbs ---- */
    orbs.update(dt, time);
    for (const u of orbs.units) {
      if (!u.on) continue;
      if (orbHitsPlayer(u)) {
        if (state.playerAlive) {
          const kind = u.kind === 'bossOrb' ? 'bossOrb' : 'orb';
          emit({ type: 'playerDamage', amount: u.damage, source: u.origin.clone(), kind });
        }
        impactOrb(u, true);
        orbs.release(u);
        continue;
      }
      if (orbHitsWorld(u)) {
        impactOrb(u, false);
        orbs.release(u);
      }
    }

    /* ---- hazards ---- */
    hazards.update(dt, time);
    for (const h of hazards.units) {
      if (!h.on || h.state !== 'burst' || h.damaged) continue;
      h.damaged = true;
      if (state.playerAlive && state.playerKnown) {
        const dx = state.playerPos.x - h.x;
        const dz = state.playerPos.z - h.z;
        const rr = h.radius + state.playerRadius * 0.45;
        if (dx * dx + dz * dz <= rr * rr) {
          emit({
            type: 'playerDamage', amount: TUNING.boss.eruptionDamage,
            source: new THREE.Vector3(h.x, 0.4, h.z), kind: 'eruption',
          });
        }
      }
      // low percussion thump for the burst (uses an existing SFX name)
      sfx('enemySwing', { pitch: 0.55 }, 0.12);
    }
  }

  /* ====================================================================== */
  /*  update                                                                */
  /* ====================================================================== */
  function readPlayer(player) {
    const p = player && typeof player === 'object' ? player : null;
    let hasPos = false;
    if (p) {
      if (p.position && Number.isFinite(p.position.x) && Number.isFinite(p.position.z)) {
        const py = Number.isFinite(p.position.y) ? p.position.y : 0;
        state.playerPos.set(p.position.x, py, p.position.z);
        hasPos = true;
      } else if (p.eye && Number.isFinite(p.eye.x) && Number.isFinite(p.eye.z)) {
        const ey = Number.isFinite(p.eye.y) ? p.eye.y : 1.72;
        state.playerPos.set(p.eye.x, ey - PLAYER_HEIGHT, p.eye.z);
        hasPos = true;
      }
      if (p.eye && Number.isFinite(p.eye.x)) {
        state.playerEye.set(p.eye.x, Number.isFinite(p.eye.y) ? p.eye.y : state.playerPos.y + 1.72, p.eye.z);
      } else if (hasPos) {
        state.playerEye.set(state.playerPos.x, state.playerPos.y + 1.72, state.playerPos.z);
      }
      if (p.velocity && Number.isFinite(p.velocity.x)) {
        state.playerVel.set(p.velocity.x, Number.isFinite(p.velocity.y) ? p.velocity.y : 0, p.velocity.z);
      } else {
        state.playerVel.set(0, 0, 0);
      }
      state.playerRadius = Number.isFinite(p.radius) ? clamp(p.radius, 0.1, 1.5) : DEFAULT_PLAYER_RADIUS;
      state.playerAlive = p.alive !== false;
      if (hasPos) state.playerKnown = true;
    } else {
      state.playerAlive = false;
      state.playerVel.set(0, 0, 0);
      state.playerRadius = DEFAULT_PLAYER_RADIUS;
    }
    if (!state.playerKnown) {
      // keep a sane fallback so enemies face the arena centre before the first real player state
      state.playerPos.set(0, 0, 26.5);
    }
  }

  function updatePixelScale() {
    let h = 900;
    if (typeof window !== 'undefined' && window.innerHeight) h = window.innerHeight;
    const fov = camera && Number.isFinite(camera.fov) ? camera.fov : 55;
    fx.setPixelScale((h * 0.5) / Math.tan((fov * Math.PI) / 360));
  }

  function updatePending(dt) {
    if (!state.pending.length) return;
    for (let i = state.pending.length - 1; i >= 0; i--) {
      const p = state.pending[i];
      p.delay -= dt;
      if (p.delay <= 0) {
        state.pending.splice(i, 1);
        const e = spawn(p.kind, p.position, p.options);
        if (e && p.isAdd) e.isAdd = true;
      }
    }
  }

  function update(dtIn, elapsed, player) {
    if (state.disposed) return;
    let dt = Number.isFinite(dtIn) ? dtIn : 0;
    if (dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;
    state.time += dt;
    const time = state.time;
    shared.uTime.value = time;

    readPlayer(player);
    updatePixelScale();

    updatePending(dt);

    // portals
    for (let i = state.portals.length - 1; i >= 0; i--) {
      const p = state.portals[i];
      p.update(dt, time);
      if (p.done) {
        p.dispose();
        state.portals.splice(i, 1);
      }
    }

    // enemies (iterate backwards; remove finished ones after update)
    let removedAny = false;
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (e.remove) {
        state.enemies.splice(i, 1);
        if (state.boss === e) state.boss = null;
        container.remove(e.model.root);
        e.model.dispose();
        removedAny = true;
        continue;
      }
      if (e.kind === 'boss') updateBoss(e, dt, time);
      else updateRegular(e, dt, time);
      if (e.remove) {
        state.enemies.splice(i, 1);
        if (state.boss === e) state.boss = null;
        container.remove(e.model.root);
        e.model.dispose();
        removedAny = true;
      }
    }

    // mutual separation for ground creatures (boss ignores it; adds included)
    separateEnemies();

    updateOrbsAndHazards(dt, time);

    fx.update(dt, time);
  }

  function separateEnemies() {
    const arr = state.enemies;
    const n = arr.length;
    if (n < 2) return;
    for (let i = 0; i < n; i++) {
      const a = arr[i];
      if (a.kind === 'boss' || a.dying || a.dead) continue;
      for (let j = i + 1; j < n; j++) {
        const b = arr[j];
        if (b.kind === 'boss' || b.dying || b.dead) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const rr = (a.radius + b.radius) * 0.92;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (rr - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          a.position.x -= nx * push; a.position.z -= nz * push;
          b.position.x += nx * push; b.position.z += nz * push;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const a = arr[i];
      if (a.kind === 'boss' || a.dying || a.dead) continue;
      // only regular enemies that moved need re-resolving; cheap enough to do for all
      pushOutColliders(a.position, a.radius);
      clampArena(a.position);
    }
  }

  /* ====================================================================== */
  /*  Turn helper                                                           */
  /* ====================================================================== */
  function turnTo(cur, target, rate, dt) {
    let d = target - cur;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return cur + d * (1 - Math.exp(-rate * dt));
  }

  /* ====================================================================== */
  /*  Queries                                                               */
  /* ====================================================================== */
  function getAliveCount(kind) {
    if (state.disposed) return 0;
    let n = 0;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (e.dying || e.dead) continue;
      if (kind && e.kind !== kind) continue;
      n++;
    }
    return n;
  }

  function getBoss() {
    const b = state.boss;
    if (!b || b.dead) return null;
    return { health: b.health, maxHealth: b.maxHealth, phase: b.phase, alive: !b.dying && !b.dead };
  }

  function sphereListFor(e) {
    const out = [];
    forEachSphere(e, (x, y, z, r, head) => { out.push({ x, y, z, r, head }); });
    return out;
  }

  function getState() {
    const counts = { stalker: 0, warden: 0, boss: 0, total: 0 };
    let spawning = 0, dying = 0, active = 0;
    const list = [];
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      counts[e.kind] = (counts[e.kind] || 0) + 1;
      counts.total++;
      if (e.spawning) spawning++;
      if (e.dying) dying++;
      if (!e.dying && !e.dead) active++;
      const spheres = sphereListFor(e);
      const bodyS = spheres.find((s) => !s.head) || spheres[0] || null;
      const headS = spheres.find((s) => s.head) || null;
      const entry = {
        id: e.id, kind: e.kind,
        x: e.position.x, y: e.position.y, z: e.position.z,
        health: e.health, maxHealth: e.maxHealth,
        spawning: !!e.spawning, dying: !!e.dying,
        alive: !e.dying && !e.dead,
        targetable: !!e.targetable && !e.dying && !e.dead,
        state: e.state || (e.isBoss ? e.attack : ''),
        stateT: e.stateT, yaw: e.yaw,
        isBoss: !!e.isBoss, isAdd: !!e.isAdd,
        body: bodyS, head: headS, spheres,
      };
      if (e.kind === 'boss') {
        entry.phase = e.phase;
        entry.attack = e.attack;
        entry.attackT = e.attackT;
        entry.attackDur = e.attackDur;
        entry.orbTimer = e.orbTimer;
        entry.eruptionTimer = e.eruptionTimer;
      } else if (e.kind === 'stalker') {
        entry.attack = e.state;
        entry.attackT = e.stateT;
        entry.attackDur = e.state === 'windup' ? TUNING.stalker.windup : e.state === 'strike' ? TUNING.stalker.strikeTime : e.state === 'recover' ? TUNING.stalker.recover : 0;
      } else {
        entry.attack = e.state;
        entry.attackT = e.state === 'cast' ? e.castT : e.stateT;
        entry.attackDur = e.state === 'cast' ? TUNING.warden.castTelegraph : 0;
      }
      list.push(entry);
    }
    let projectileCount = 0;
    const orbList = [];
    for (const u of orbs.units) {
      if (!u.on) continue;
      projectileCount++;
      orbList.push({ kind: u.kind, x: +u.x.toFixed(2), y: +u.y.toFixed(2), z: +u.z.toFixed(2), damage: u.damage });
    }
    let hazardCount = 0;
    const hazardList = [];
    for (const h of hazards.units) {
      if (!h.on) continue;
      hazardCount++;
      hazardList.push({ x: +h.x.toFixed(2), z: +h.z.toFixed(2), radius: h.radius, state: h.state, t: +h.t.toFixed(2), telegraph: h.telegraph });
    }

    let bossState = null;
    if (state.boss && !state.boss.dead) {
      const b = state.boss;
      const spheres = sphereListFor(b);
      bossState = {
        x: b.position.x, y: b.position.y, z: b.position.z,
        health: b.health, maxHealth: b.maxHealth, phase: b.phase,
        alive: !b.dying && !b.dead, dying: !!b.dying,
        spawning: !!b.spawning, state: b.state, attack: b.attack,
        attackT: b.attackT, attackDur: b.attackDur,
        orbTimer: b.orbTimer, eruptionTimer: b.eruptionTimer,
        body: spheres.find((s) => !s.head) || null,
        head: spheres.find((s) => s.head) || null,
        spheres,
      };
    }

    return {
      time: state.time,
      counts,
      alive: active,
      aliveCount: active,
      spawning, dying,
      projectiles: projectileCount,
      hazards: hazardCount,
      orbs: orbList,
      hazardUnits: hazardList,
      portals: state.portals.length,
      pending: state.pending.length,
      list,
      boss: bossState,
      timers: state.boss && !state.boss.dead ? {
        attack: state.boss.attack, attackT: state.boss.attackT, attackDur: state.boss.attackDur,
        orbTimer: state.boss.orbTimer, eruptionTimer: state.boss.eruptionTimer,
        phase: state.boss.phase, spawning: state.boss.spawning, dying: state.boss.dying,
      } : null,
    };
  }

  /* ====================================================================== */
  /*  clear / dispose                                                       */
  /* ====================================================================== */
  function clear() {
    // portals
    for (let i = 0; i < state.portals.length; i++) {
      try { state.portals[i].dispose(); } catch (_) {}
    }
    state.portals.length = 0;
    // enemies
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      try {
        container.remove(e.model.root);
        e.model.dispose();
      } catch (_) {}
      e.dying = true; e.alive = false; e.dead = true; e.remove = true; e.targetable = false;
    }
    state.enemies.length = 0;
    state.boss = null;
    state.pending.length = 0;
    orbs.clear();
    hazards.clear();
    fx.clear();
    for (const k in sfxLast) delete sfxLast[k];
    state.time = 0;
    state.nextId = 1;
    state.playerVel.set(0, 0, 0);
    // reset boss model seed state not needed
  }

  function dispose() {
    if (state.disposed) return;
    clear();
    state.disposed = true;
    try { orbs.dispose(); } catch (_) {}
    try { hazards.dispose(); } catch (_) {}
    try { fx.dispose(); } catch (_) {}
    disposeModelResources(res);
    disposeEnemyGeometry();
    if (container.parent) container.parent.remove(container);
    state.playerKnown = false;
  }

  return {
    spawn,
    spawnBoss,
    update,
    hitscan,
    areaDamage,
    getAliveCount,
    getBoss,
    getState,
    clear,
    dispose,
    // useful read-only handles for lab/QA (non-contract extras)
    _enemies: state,
    _fx: { fx, orbs, hazards },
    _tuning: TUNING,
  };
}

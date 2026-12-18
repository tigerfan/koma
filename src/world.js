/**
 * KOMA — 异界：逆位记忆 · World module
 * ─────────────────────────────────────────────────────────────────────────────
 * Procedural Three.js environment for the Inverted Plaza chapter. Everything you see is
 * generated at runtime (CanvasTexture + shaders + geometry) — no network assets.
 *
 *   import { createWorld } from './world.js';
 *   const world = createWorld({ scene, camera, renderer });
 *   // every frame: world.update(dt, elapsed, { mode, combat, boss, paused });
 *   // gameplay:   world.setAnchorState(i, 'dormant'|'active'|'synced'); world.pulseAnchor(i);
 *   //             world.setBossActive(true); world.setVictory(); world.raycast(o, d);
 *
 * Layout contract (metres, Y up, north = −Z):
 *   spawn (0, 1.72, 26.5) → −Z · walkable radius 35.5 · visual slab radius 42
 *   monolith (0, 0, −40) · boss (0, 7.5, −27)
 *   anchors  I (-18.5, 0, 8.5) · II (19.5, 0, 3.5) · III (0, 0, −13.5)
 *   hero cover  bus (-10.5, 2.5) r3.2 · barricades (9.5, 12) r2.4 ·
 *               car (10.5, −8.5) r2.2 · kiosk (-8.5, −10) r2.0
 *   enemy spawns: 8 points on r≈26–31 (see enemySpawns)
 *
 * Submodules live in ./world/ : textures, common, sky, ground, monolith, anchors, props,
 * particles, city. This file wires them together, owns lights, fog, rain-slick reflection
 * pass, raycast proxies and all state transitions.
 *
 * Notes for the integrator:
 *   • Set `renderer.toneMapping = ACESFilmicToneMapping`, enable shadows + bloom as planned.
 *     The world uses HDR emissives; bloom threshold ~0.8–0.9 looks best.
 *   • camera.far should be ≥ 300 (it is nudged to 400 if smaller by default); near ~0.05–0.15.
 *   • update() renders the planar plaza reflection internally (one extra half-res scene pass).
 *     Call it BEFORE your main render / composer.render(). If `state.paused` is true the
 *     simulation clock freezes, but state cross-fades still progress.
 *   • Optional extras beyond the contract: setQuality('performance'|'balanced'|'cinematic')
 *     disables the reflection pass + shadow casting for low-end machines (huge fps win).
 */

import * as THREE from 'three';
import {
  makeFacadeSet, makeConcreteTexture, makeMetalTexture, makeGroundTextures, makePaperTexture,
  makeGlowTexture, makeMistTexture, makeHaloTexture, makeSignTexture,
} from './world/textures.js';
import { createSky } from './world/sky.js';
import { createGround } from './world/ground.js';
import { createMonolith } from './world/monolith.js';
import { createAnchors, ANCHOR_DEFS, ANCHOR_RADIUS } from './world/anchors.js';
import { createProps } from './world/props.js';
import { createCity } from './world/city.js';
import { createParticles } from './world/particles.js';
import { createGlowField, createGroundPools, hdr } from './world/common.js';

const BOUNDS_RADIUS = 35.5;
const SLAB_RADIUS = 42.0;
const SPAWN = new THREE.Vector3(0, 0, 26.5);
const ENEMY_SPAWNS = [
  [-26, -12], [26, -14], [-27, 16], [27, 18], [-8, -25], [9, -26], [-28, 1], [29, 1],
];

const FOG_COL = new THREE.Color(0x07161d);
const FOG_BOSS_COL = new THREE.Color(0x130d0e);
const FOG_DAWN_COL = new THREE.Color(0x3c565c);
const HEAVEN_COL = new THREE.Color(0x3a6274);
const HEAVEN_DAWN = new THREE.Color(0x73928f);
const GROUND_BOUNCE = new THREE.Color(0x2a1710);
const GROUND_DAWN = new THREE.Color(0x383e38);
const KEY_COL = new THREE.Color(1.0, 0.54, 0.29);
const KEY_BOSS = new THREE.Color(1.0, 0.4, 0.24);
const KEY_DAWN = new THREE.Color(1.0, 0.8, 0.52);
const FILL_COL = new THREE.Color(0x6c9dc2);
const FILL_DAWN = new THREE.Color(0x7d9b99);

export function createWorld({ scene, camera, renderer } = {}) {
  if (!scene) throw new Error('createWorld: a THREE.Scene is required');
  if (!renderer) throw new Error('createWorld: a THREE.WebGLRenderer is required');

  const aniso = Math.min(8, renderer.capabilities?.getMaxAnisotropy?.() || 4);

  // Keep the hero skyline visible even if the host forgot to set a generous far plane.
  if (camera && camera.isPerspectiveCamera && camera.far < 260) {
    camera.far = 400;
    camera.updateProjectionMatrix();
  }

  // ── scene-level setup (restore on dispose) ────────────────────────────────
  const prevFog = scene.fog;
  const prevBackground = scene.background;
  const fog = new THREE.FogExp2(FOG_COL.clone(), 0.0058);
  scene.fog = fog;
  scene.background = new THREE.Color(0x03080b);

  // ── procedural texture library ────────────────────────────────────────────
  const facadeSet = makeFacadeSet(aniso);
  const concreteTex = makeConcreteTexture(aniso, 3);
  const metalTex = makeMetalTexture(aniso, 11);
  const groundTex = makeGroundTextures(aniso);
  const paperTex = makePaperTexture(aniso);
  const glowTex = makeGlowTexture();
  const haloTex = makeHaloTexture();
  const mistTextures = [makeMistTexture(1), makeMistTexture(2), makeMistTexture(3)];
  const plaqueTextures = [0, 1, 2].map((i) => makeSignTexture('anchor' + i, aniso));

  const ownedTextures = [
    ...facadeSet.flatMap((f) => [f.map, f.emissiveMap]), concreteTex, metalTex,
    groundTex.map, groundTex.emissiveMap, groundTex.maskMap, paperTex, glowTex, haloTex,
    ...mistTextures, ...plaqueTextures,
  ];

  // ── lights ────────────────────────────────────────────────────────────────
  const lightsGroup = new THREE.Group();
  lightsGroup.name = 'KomaLights';
  scene.add(lightsGroup);

  const hemi = new THREE.HemisphereLight(HEAVEN_COL.clone(), GROUND_BOUNCE.clone(), 1.15);
  hemi.name = 'KomaSkyFill';
  lightsGroup.add(hemi);

  // warm ember key light from the northern eclipse — the one shadow caster
  const key = new THREE.DirectionalLight(KEY_COL.clone(), 2.6);
  key.name = 'KomaKey';
  key.position.set(-9, 36, -50);
  key.target.position.set(0, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  key.shadow.camera.left = -40; key.shadow.camera.right = 40;
  key.shadow.camera.top = 40; key.shadow.camera.bottom = -40;
  key.shadow.camera.near = 2; key.shadow.camera.far = 140;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.045;
  key.shadow.radius = 2.5;
  lightsGroup.add(key); lightsGroup.add(key.target);

  // cool sky fill from the south (camera side) so forms read against the backlight
  const fill = new THREE.DirectionalLight(FILL_COL.clone(), 2.6);
  fill.name = 'KomaFill';
  fill.position.set(16, 26, 44);
  fill.target.position.set(0, 2, -10);
  lightsGroup.add(fill); lightsGroup.add(fill.target);

  // soft bounce from behind the camera / ground
  const bounce = new THREE.DirectionalLight(new THREE.Color(0x3d4a4d), 0.5);
  bounce.position.set(-20, 8, 30);
  bounce.target.position.set(0, 3, -18);
  lightsGroup.add(bounce); lightsGroup.add(bounce.target);

  // ── sky + ground ──────────────────────────────────────────────────────────
  const sky = createSky({ scene });
  const ground = createGround({ scene, camera, renderer, textures: groundTex, concreteTex, aniso });

  // ── world structures ──────────────────────────────────────────────────────
  const monolith = createMonolith({ scene, concreteTex });

  // pulse/burst wiring (anchors ↔ ground ripple ↔ particles) — particles created just below
  let particles = null;
  const anchors = createAnchors({
    scene, concreteTex, haloTex, plaqueTextures,
    onPulse: (x, z) => { ground.addRipple(x, z, simTime, 1.0); },
    onBurst: (pos, color, count, speed) => { particles?.burst(pos, color, count, speed); },
  });

  const props = createProps({ scene, concreteTex, metalTex, paperTex, aniso });
  const city = createCity({ scene, facadeSet, concreteTex, metalTex, aniso });
  particles = createParticles({ scene, camera, renderer, mistTextures });

  // ── glow field (all lamp halos, embers, beacon lights in one additive draw call) ──
  const glowItems = [];
  const extraGlows = {};
  {
    // monolith (dynamic colour)
    extraGlows.monoMain = glowItems.length;
    glowItems.push({ x: 0, y: 17, z: -35.6, size: 13, color: [0.58, 0.21, 0.077], flicker: 0.22, phase: 0.7, speed: 1.9 });
    extraGlows.monoLow = glowItems.length;
    glowItems.push({ x: 0, y: 7, z: -36.4, size: 8, color: [0.55, 0.2, 0.07], flicker: 0.2, phase: 2.1, speed: 1.5 });
    extraGlows.monoTop = glowItems.length;
    glowItems.push({ x: 0.6, y: 43, z: -37.5, size: 7, color: [0.5, 0.18, 0.06], flicker: 0.25, phase: 4.0, speed: 1.7 });
    // anchors (dynamic colour: ember → cyan/gold)
    extraGlows.anchors = ANCHOR_DEFS.map((a) => {
      const core = glowItems.length;
      glowItems.push({ x: a.x, y: 3.44, z: a.z, size: 4.2, color: [0.75, 0.27, 0.09], flicker: 0.28, phase: a.x * 0.3, speed: 2.1 });
      const beacon = glowItems.length;
      glowItems.push({ x: a.x, y: 6.12, z: a.z, size: 3.2, color: [0.95, 0.34, 0.12], flicker: 0.22, phase: a.z * 0.2 + 1.0, speed: 1.7 });
      return { core, beacon };
    });
    // clouds of bloom around the city / mist on the horizon
    glowItems.push({ x: -38, y: 43, z: -50, size: 18, color: [0.13, 0.1, 0.09], flicker: 0.1, phase: 1.5, speed: 0.6 });
    glowItems.push({ x: 24, y: 34, z: -46, size: 16, color: [0.12, 0.1, 0.08], flicker: 0.08, phase: 2.5, speed: 0.7 });
    extraGlows.propsBase = glowItems.length;
    for (const g of props.glowItems) glowItems.push({ ...g });
    extraGlows.cityBase = glowItems.length;
    for (const g of city.glowItems) glowItems.push({ ...g });
  }
  // global scale: glow billboards are accents, never wash the frame with bloom
  for (const g of glowItems) { g.color = g.color.map((v) => v * 0.45); g.size *= 0.72; }
  const glowField = createGlowField(glowItems);
  glowField.material.uniforms.uGlow.value = glowTex;
  glowField.mesh.renderOrder = 8;
  scene.add(glowField.mesh);

  // flat additive ground light pools
  const poolItems = [
    ...props.poolItems,
    { x: 0, y: 0.05, z: -34.5, r: 15, color: [0.34, 0.14, 0.055], sz: 0.7 },
    { x: 0, y: 0.05, z: -28.5, r: 11, color: [0.13, 0.055, 0.022], sz: 0.8 },
    { x: -18.5, y: 0.06, z: 8.5, r: 8, color: [0.14, 0.06, 0.025] },
    { x: 19.5, y: 0.06, z: 3.5, r: 8, color: [0.14, 0.06, 0.025] },
    { x: 0, y: 0.06, z: -13.5, r: 8, color: [0.14, 0.06, 0.025] },
    { x: 24.5, y: 0.05, z: -30.0, r: 10, color: [0.3, 0.25, 0.19] },
    { x: -20.0, y: 0.05, z: -28.5, r: 10, color: [0.28, 0.22, 0.17] },
  ];
  for (const p of poolItems) p.color = p.color.map((v) => v * 0.62);
  const pools = createGroundPools(poolItems, glowTex);
  pools.mesh.renderOrder = 3;
  scene.add(pools.mesh);

  // ── things that must not appear in the planar reflection pass ─────────────
  const noReflect = [
    ground.mesh, ground.reflMesh, pools.mesh,
    ...particles.noReflect,
    ...props.noReflect,
    ...anchors.anchors.map((a) => a.halo),
    ...anchors.anchors.map((a) => a.pulseRing),
  ];
  // Hide small debris / clutter from the reflection camera (invisible in puddles, saves draws)
  function cullSmallFromReflection(root, minRadius) {
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.geometry) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const rad = o.geometry.boundingSphere ? o.geometry.boundingSphere.radius : 0;
      if (rad > 0 && rad < minRadius && !(o.material && o.material.transparent)) noReflect.push(o);
    });
  }
  cullSmallFromReflection(props.group, 1.7);
  cullSmallFromReflection(city.group, 5.0);

  // ── state ─────────────────────────────────────────────────────────────────
  let simTime = 0;
  let elapsedTotal = 0;
  let bossFlag = false;
  let bossMix = 0;
  let victoryFlag = false;
  let victoryMix = 0;
  let combatMix = 0;
  let ready = true;
  let disposed = false;
  let quality = 'cinematic';
  let reflectionEnabled = true;

  // glow colour helpers
  const cAttr = glowField.mesh.geometry.attributes.aColor;
  function setGlowColor(index, r, g, b) {
    if (!cAttr) return;
    const arr = cAttr.array;
    for (let v = 0; v < 4; v++) {
      const o = (index * 4 + v) * 3;
      arr[o] = r; arr[o + 1] = g; arr[o + 2] = b;
    }
    cAttr.needsUpdate = true;
  }
  const ANCHOR_C = {
    coreDormant: [0.28, 0.1, 0.035], coreActive: [0.82, 0.28, 0.08], coreSync: [0.16, 0.5, 0.54],
    beaconDormant: [0.36, 0.13, 0.045], beaconActive: [0.9, 0.31, 0.09], beaconSync: [0.26, 0.6, 0.6],
  };
  const mix3 = (a, b, c, am, sm) => [
    (a[0] + (b[0] - a[0]) * am) * (1 - sm) + c[0] * sm,
    (a[1] + (b[1] - a[1]) * am) * (1 - sm) + c[1] * sm,
    (a[2] + (b[2] - a[2]) * am) * (1 - sm) + c[2] * sm,
  ];
  const MONO_EMBER = [0.34, 0.125, 0.045], MONO_BOSS = [0.56, 0.13, 0.04], MONO_DAWN = [0.42, 0.4, 0.3];

  // ── public API objects ────────────────────────────────────────────────────
  const anchorsPublic = ANCHOR_DEFS.map((a) => ({ position: new THREE.Vector3(a.x, 0, a.z), label: a.label }));
  const colliders = [
    ...props.colliders,
    ...ANCHOR_DEFS.map((a) => ({ x: a.x, z: a.z, r: ANCHOR_RADIUS })),
  ];
  const enemySpawns = ENEMY_SPAWNS.map(([x, z]) => new THREE.Vector3(x, 0, z));

  // raycast proxy list (cylinders + analytic ground)
  const RAY_PROXIES = [
    { kind: 'bus', x: -10.5, z: 2.5, r: 3.25, y0: 0, y1: 3.6 },
    { kind: 'barricade', x: 9.5, z: 12, r: 2.4, y0: 0, y1: 1.55 },
    { kind: 'car', x: 10.5, z: -8.5, r: 2.25, y0: 0, y1: 1.75 },
    { kind: 'kiosk', x: -8.5, z: -10, r: 2.05, y0: 0, y1: 3.1 },
    { kind: 'monolith', x: 0, z: -40, r: 6.6, y0: 0, y1: 57 },
    { kind: 'statue', x: -26.5, z: -28.6, r: 5.2, y0: 0, y1: 12 },
    { kind: 'anchor', x: ANCHOR_DEFS[0].x, z: ANCHOR_DEFS[0].z, r: 1.35, y0: 0, y1: 5.7 },
    { kind: 'anchor', x: ANCHOR_DEFS[1].x, z: ANCHOR_DEFS[1].z, r: 1.35, y0: 0, y1: 5.7 },
    { kind: 'anchor', x: ANCHOR_DEFS[2].x, z: ANCHOR_DEFS[2].z, r: 1.35, y0: 0, y1: 5.7 },
  ];
  for (const lp of [[-20.3, -26.0], [20.3, -26.0], [-32.7, -4.6], [32.7, -4.6], [-31.0, 11.5], [31.0, 11.5]]) {
    RAY_PROXIES.push({ kind: 'lamp', x: lp[0], z: lp[1], r: 0.26, y0: 0, y1: 7.2 });
  }

  const _ro = new THREE.Vector3(), _rd = new THREE.Vector3(), _hit = new THREE.Vector3();

  function raycast(origin, direction) {
    try {
      if (!origin || !direction) return null;
      _ro.set(origin.x ?? origin[0] ?? 0, origin.y ?? origin[1] ?? 0, origin.z ?? origin[2] ?? 0);
      _rd.set(direction.x ?? direction[0] ?? 0, direction.y ?? direction[1] ?? 0, direction.z ?? direction[2] ?? 0);
      const dl = _rd.length();
      if (dl < 1e-8) return null;
      _rd.multiplyScalar(1 / dl);
      let bestT = Infinity, bestKind = null;

      // ground plane y = 0 (finite slab radius 42)
      if (_rd.y < -1e-5) {
        const t = -_ro.y / _rd.y;
        if (t > 0.001 && t < bestT) {
          const px = _ro.x + _rd.x * t, pz = _ro.z + _rd.z * t;
          const rr = Math.hypot(px, pz);
          if (rr <= 42.0) { bestT = t; bestKind = 'ground'; }
        }
      }
      // outer rim lip: a low broken ring wall at radius ~42
      {
        const a = _rd.x * _rd.x + _rd.z * _rd.z;
        if (a > 1e-8) {
          const b = 2 * (_ro.x * _rd.x + _ro.z * _rd.z);
          const c = _ro.x * _ro.x + _ro.z * _ro.z - 42.0 * 42.0;
          const disc = b * b - 4 * a * c;
          if (disc > 0) {
            const sq = Math.sqrt(disc);
            for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
              if (t > 0.001 && t < bestT) {
                const py = _ro.y + _rd.y * t;
                if (py >= -0.5 && py <= 1.8) { bestT = t; bestKind = 'rim'; }
              }
            }
          }
        }
      }
      // cylindrical proxies
      for (let i = 0; i < RAY_PROXIES.length; i++) {
        const c = RAY_PROXIES[i];
        const ox = _ro.x - c.x, oz = _ro.z - c.z;
        // quick reject
        if (ox * ox + oz * oz > 9000 && bestT < 100) continue;
        const a = _rd.x * _rd.x + _rd.z * _rd.z;
        if (a < 1e-8) continue;
        const b = 2 * (ox * _rd.x + oz * _rd.z);
        const cc = ox * ox + oz * oz - c.r * c.r;
        const disc = b * b - 4 * a * cc;
        if (disc < 0) continue;
        const sq = Math.sqrt(disc);
        // nearer root (outside hit); if origin inside, use farther root
        let t = (-b - sq) / (2 * a);
        if (t < 0.001) t = (-b + sq) / (2 * a);
        if (t <= 0.001 || t >= bestT) continue;
        const py = _ro.y + _rd.y * t;
        if (py < c.y0 || py > c.y1) {
          // check top cap
          if (_rd.y < 0) {
            const tc = (c.y1 - _ro.y) / _rd.y;
            if (tc > 0.001 && tc < bestT) {
              const hx = _ro.x + _rd.x * tc - c.x, hz = _ro.z + _rd.z * tc - c.z;
              if (hx * hx + hz * hz <= c.r * c.r) { bestT = tc; bestKind = c.kind; }
            }
          }
          continue;
        }
        bestT = t; bestKind = c.kind;
      }
      if (bestKind === null || !isFinite(bestT)) return null;
      _hit.copy(_rd).multiplyScalar(bestT).add(_ro);
      return { point: _hit.clone(), distance: bestT, kind: bestKind };
    } catch (e) {
      return null;
    }
  }

  // ── state setters ─────────────────────────────────────────────────────────
  function setAnchorState(index, state) {
    if (!Number.isInteger(index) || index < 0 || index > 2) return false;
    if (!['dormant', 'active', 'synced'].includes(state)) return false;
    return anchors.setAnchorState(index, state);
  }
  function pulseAnchor(index) {
    if (!Number.isInteger(index) || index < 0 || index > 2) return false;
    return anchors.pulseAnchor(index);
  }
  function setBossActive(v) {
    bossFlag = !!v;
    monolith.setBoss(bossFlag ? 1 : 0);
    return bossFlag;
  }
  function setVictory() {
    victoryFlag = true;
    return true;
  }
  function setQuality(q) {
    quality = q || 'cinematic';
    reflectionEnabled = quality !== 'performance';
    ground.reflMesh.visible = reflectionEnabled;
    if (key) { key.castShadow = quality !== 'performance'; }
    if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
    for (const f of particles.group.children) { if (f.name && f.name.startsWith('FogSheet')) f.visible = quality !== 'performance'; }
    return quality;
  }

  // ── frame update ──────────────────────────────────────────────────────────
  const _c1 = new THREE.Color(), _c2 = new THREE.Color();

  function update(dtIn = 0.016, elapsed = 0, state = {}) {
    if (disposed) return;
    const dt = Math.min(Math.max(Number.isFinite(dtIn) ? dtIn : 0.016, 0), 0.05);
    const st = state || {};
    const paused = !!(st.paused || st.mode === 'paused');
    elapsedTotal += dt;
    if (!paused) simTime += dt; // simulation clock — freezes on pause; fades below keep moving

    // state mixes (fade even while paused)
    const bossTarget = (bossFlag || st.boss) ? 1 : 0;
    const victoryTarget = victoryFlag ? 1 : 0;
    const combatTarget = Math.max(0, Math.min(1, Number(st.combat) || 0));
    bossMix += (bossTarget - bossMix) * (1 - Math.exp(-dt * 1.5));
    victoryMix += (victoryTarget - victoryMix) * (1 - Math.exp(-dt * (victoryFlag ? 0.62 : 4.0)));
    combatMix += (combatTarget - combatMix) * (1 - Math.exp(-dt * 2.2));
    if (victoryMix > 0.5) bossMix *= Math.exp(-dt * 0.8);
    const boss = Math.min(1, bossMix);
    const vict = Math.min(1, victoryMix);
    const combat = combatMix;

    // fog / atmosphere
    const fogDensity = 0.0058 + boss * 0.0006 - vict * 0.0010 + combat * 0.0002;
    _c1.copy(FOG_COL).lerp(FOG_BOSS_COL, boss * 0.85).lerp(FOG_DAWN_COL, vict);
    fog.color.copy(_c1);
    fog.density = Math.max(0.0028, fogDensity);
    if (scene.background && scene.background.isColor) scene.background.copy(_c1).multiplyScalar(0.6);

    // lights
    _c1.copy(KEY_COL).lerp(KEY_BOSS, boss).lerp(KEY_DAWN, vict);
    key.color.copy(_c1);
    key.intensity = 2.6 * (1 + 0.04 * Math.sin(simTime * 0.8)) + boss * 0.65 + vict * 0.42;
    _c1.copy(HEAVEN_COL).lerp(HEAVEN_DAWN, vict);
    hemi.color.copy(_c1);
    _c1.copy(GROUND_BOUNCE).lerp(GROUND_DAWN, vict);
    hemi.groundColor.copy(_c1);
    hemi.intensity = 1.15 + boss * 0.08 + vict * 0.4;
    _c1.copy(FILL_COL).lerp(FILL_DAWN, vict);
    fill.color.copy(_c1);
    fill.intensity = 2.6 + boss * 0.2 + vict * 0.3;
    bounce.intensity = 0.5 + vict * 0.15;

    // sub-systems
    sky.update(dt, simTime, { boss, victory: vict, combat });
    monolith.update(dt, simTime, { boss, victory: vict, combat });
    anchors.update(dt, simTime, { paused });
    props.update(dt, simTime, { victory: vict, paused });
    city.update(dt, simTime, { boss, victory: vict, combat });
    particles.update(dt, simTime, { boss, victory: vict, combat, fog: fog.density, paused });
    glowField.uniforms.uTime.value = simTime;
    glowField.uniforms.uIntensity.value = 1.0 + combat * 0.12 + boss * 0.18 + vict * 0.05;
    glowField.uniforms.uVictory.value = vict;
    glowField.uniforms.uBoss.value = boss;
    pools.material.opacity = 1.0;

    // dynamic glow colours: monolith
    setGlowColor(extraGlows.monoMain, ...MONO_EMBER.map((v, i) => v + (MONO_BOSS[i] - v) * boss).map((v, i) => v + (MONO_DAWN[i] - v) * vict));
    setGlowColor(extraGlows.monoLow, ...MONO_EMBER.map((v, i) => v * 0.74 + (MONO_BOSS[i] * 0.74 - v * 0.74) * boss).map((v, i) => v + (MONO_DAWN[i] * 0.8 - v) * vict));
    setGlowColor(extraGlows.monoTop, ...MONO_EMBER.map((v, i) => v * 0.68 + (MONO_BOSS[i] * 0.68 - v * 0.68) * boss).map((v, i) => v + (MONO_DAWN[i] * 0.8 - v) * vict));
    // dynamic glow colours: anchors
    for (let i = 0; i < 3; i++) {
      const a = anchors.anchors[i];
      const am = a.aMix, sm = a.sMix;
      const core = mix3(ANCHOR_C.coreDormant, ANCHOR_C.coreActive, ANCHOR_C.coreSync, am, sm);
      const bc = mix3(ANCHOR_C.beaconDormant, ANCHOR_C.beaconActive, ANCHOR_C.beaconSync, am, sm);
      const pulseK = 1 + a.pulse * 1.2;
      setGlowColor(extraGlows.anchors[i].core, core[0] * pulseK, core[1] * pulseK, core[2] * pulseK);
      setGlowColor(extraGlows.anchors[i].beacon, bc[0] * pulseK, bc[1] * pulseK, bc[2] * pulseK);
    }

    // plaza update + planar reflection pass (must run after camera move, before main render)
    ground.update(dt, simTime, { fogDensity: fog.density, boss, victory: vict });
    if (reflectionEnabled && camera && !paused) {
      ground.renderReflection(scene, camera, noReflect);
    } else if (reflectionEnabled && camera && paused) {
      // keep the reflection alive while paused so the frozen frame stays correct when the camera still moves
      ground.renderReflection(scene, camera, noReflect);
    }
  }

  function resize(width, height) {
    if (disposed) return;
    const w = width || window.innerWidth, h = height || window.innerHeight;
    ground.resize(w, h);
    particles.resize(w, h);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { ground.dispose(); } catch (e) { /* noop */ }
    try { sky.dispose(); } catch (e) { /* noop */ }
    try { monolith.dispose(); } catch (e) { /* noop */ }
    try { anchors.dispose(); } catch (e) { /* noop */ }
    try { props.dispose(); } catch (e) { /* noop */ }
    try { city.dispose(); } catch (e) { /* noop */ }
    try { particles.dispose(); } catch (e) { /* noop */ }
    // glow field
    try {
      glowField.mesh.geometry.dispose(); glowField.material.dispose();
      glowField.mesh.removeFromParent();
    } catch (e) { /* noop */ }
    try { pools.mesh.geometry.dispose(); pools.material.dispose(); pools.mesh.removeFromParent(); } catch (e) { /* noop */ }
    // lights
    for (const l of [hemi, key, fill, bounce]) { l.removeFromParent(); l.dispose?.(); }
    lightsGroup.removeFromParent();
    if (props.lights) for (const l of props.lights) { l.light.removeFromParent(); l.light.dispose?.(); }
    if (anchors.anchors) for (const a of anchors.anchors) { a.light.removeFromParent(); a.light.dispose?.(); }
    if (monolith.light) { monolith.light.removeFromParent(); monolith.light.dispose?.(); }
    // textures
    for (const t of ownedTextures) { try { t.dispose(); } catch (e) { /* noop */ } }
    scene.fog = prevFog ?? null;
    scene.background = prevBackground ?? null;
  }

  return {
    // contract
    update,
    anchors: anchorsPublic,
    colliders,
    boundsRadius: BOUNDS_RADIUS,
    spawn: SPAWN.clone(),
    enemySpawns,
    setAnchorState,
    pulseAnchor,
    setBossActive,
    setVictory,
    raycast,
    resize,
    dispose,
    // optional extras
    setQuality,
    get state() { return { boss: bossFlag, victory: victoryFlag, bossMix, victoryMix, combatMix, simTime, quality }; },
    group: null,
    // debugging / integration helpers
    _debug: { sky, ground, monolith, anchors, props, city, particles, glowField, lights: { hemi, key, fill, bounce } },
  };
}

/**
 * KOMA — 清除者 · combat effects (pooled, allocation-free at runtime)
 * -------------------------------------------------------------------
 *  • FxPool       — embers (Points), smoke (Points), obsidian debris
 *                   (InstancedMesh), additive flash sprites. Fixed caps.
 *  • Portals      — ink pools that enemies climb out of.
 *  • OrbPool      — caged ember projectiles (Warden + boss volleys).
 *  • HazardPool   — telegraphed ground eruptions (ring → fang burst → fade).
 *
 * Nothing here uses real lights per projectile. All HDR values are meant
 * for the lead's ACES + UnrealBloom chain.
 */
import * as THREE from 'three';
import {
  createRingMaterial, createFlameMaterial, createPortalMaterial, createOrbMaterial,
  createGlowTexture, createFlareTexture,
} from './materials.js';
import { getSharedGeometry, makeRng } from './geometry.js';
import { clamp } from './rng.js';

const TAU = Math.PI * 2;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

const rand = Math.random;

/* ================================================================== */
/*  FX POOL                                                            */
/* ================================================================== */
export function createFxPool(parent, shared, res) {
  const group = new THREE.Group();
  group.name = 'enemy-fx';
  parent.add(group);
  const disposables = [];

  /* ---------------- embers ---------------- */
  const MAX_E = 420;
  const ePos = new Float32Array(MAX_E * 3);
  const eVel = new Float32Array(MAX_E * 3);
  const eSizeA = new Float32Array(MAX_E);
  const eHeatA = new Float32Array(MAX_E);
  const eLife = new Float32Array(MAX_E);
  const eMax = new Float32Array(MAX_E);
  const eSize0 = new Float32Array(MAX_E);
  const eHeat0 = new Float32Array(MAX_E);
  const eGrav = new Float32Array(MAX_E);
  const eDrag = new Float32Array(MAX_E);
  let eCursor = 0;
  for (let i = 0; i < MAX_E; i++) ePos[i * 3 + 1] = -9999;

  const eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3).setUsage(THREE.DynamicDrawUsage));
  eGeo.setAttribute('aSize', new THREE.BufferAttribute(eSizeA, 1).setUsage(THREE.DynamicDrawUsage));
  eGeo.setAttribute('aHeat', new THREE.BufferAttribute(eHeatA, 1).setUsage(THREE.DynamicDrawUsage));
  const eMat = new THREE.ShaderMaterial({
    name: 'KomaEmbers',
    uniforms: { uPixelScale: { value: 950 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aHeat;
      uniform float uPixelScale;
      varying float vHeat;
      void main() {
        vHeat = aHeat;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPixelScale / max(0.6, -mv.z), 1.0, 110.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vHeat;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float r = length(p) * 2.0;
        if (r > 1.0) discard;
        float a = pow(1.0 - r, 2.2);
        vec3 col = mix(vec3(1.25, 0.22, 0.035), vec3(4.4, 2.25, 0.85), clamp(vHeat, 0.0, 1.0));
        col *= a * (0.6 + 1.0 * clamp(vHeat, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(eGeo, eMat);
  const ePoints = new THREE.Points(eGeo, eMat);
  ePoints.frustumCulled = false;
  ePoints.renderOrder = 8;
  group.add(ePoints);

  /* ---------------- smoke ---------------- */
  const MAX_S = 90;
  const sPos = new Float32Array(MAX_S * 3);
  const sVel = new Float32Array(MAX_S * 3);
  const sSizeA = new Float32Array(MAX_S);
  const sAlphaA = new Float32Array(MAX_S);
  const sHeatA = new Float32Array(MAX_S);
  const sLife = new Float32Array(MAX_S);
  const sMax = new Float32Array(MAX_S);
  const sSize0 = new Float32Array(MAX_S);
  let sCursor = 0;
  for (let i = 0; i < MAX_S; i++) sPos[i * 3 + 1] = -9999;

  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSizeA, 1).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sAlphaA, 1).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('aHeat', new THREE.BufferAttribute(sHeatA, 1).setUsage(THREE.DynamicDrawUsage));
  const sMat = new THREE.ShaderMaterial({
    name: 'KomaSmoke',
    uniforms: { uPixelScale: { value: 950 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aHeat;
      uniform float uPixelScale;
      varying float vAlpha;
      varying float vHeat;
      void main() {
        vAlpha = aAlpha;
        vHeat = aHeat;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPixelScale / max(0.8, -mv.z), 2.0, 420.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      varying float vHeat;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float r = length(p) * 2.0;
        if (r > 1.0) discard;
        float a = smoothstep(1.0, 0.05, r);
        a = a * a * vAlpha;
        vec3 col = mix(vec3(0.016, 0.019, 0.024), vec3(0.11, 0.04, 0.018), vHeat);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  disposables.push(sGeo, sMat);
  const sPoints = new THREE.Points(sGeo, sMat);
  sPoints.frustumCulled = false;
  sPoints.renderOrder = 7;
  group.add(sPoints);

  /* ---------------- debris (instanced obsidian shards) ---------------- */
  const MAX_D = 72;
  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0x0c0e12, roughness: 0.3, metalness: 0.4, emissive: 0xff3a0e, emissiveIntensity: 0.035, side: THREE.DoubleSide, flatShading: true,
  });
  disposables.push(debrisMat);
  const debrisMesh = new THREE.InstancedMesh(shared.debris, debrisMat, MAX_D);
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.frustumCulled = false;
  debrisMesh.castShadow = false;
  debrisMesh.count = MAX_D;
  group.add(debrisMesh);
  const debris = [];
  for (let i = 0; i < MAX_D; i++) {
    debris.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, s: 1, life: 0, max: 1 });
    _m.makeScale(0, 0, 0);
    debrisMesh.setMatrixAt(i, _m);
  }
  debrisMesh.instanceMatrix.needsUpdate = true;
  let dCursor = 0;

  /* ---------------- flash sprites ---------------- */
  const MAX_F = 10;
  const flashes = [];
  for (let i = 0; i < MAX_F; i++) {
    const mat = new THREE.SpriteMaterial({
      map: res.flareTex, color: new THREE.Color().setRGB(3.2, 1.5, 0.55), blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true, opacity: 0, toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    sp.renderOrder = 9;
    group.add(sp);
    flashes.push({ sp, mat, life: 0, max: 1, s0: 1, s1: 2, on: false });
  }
  let fCursor = 0;

  /* ================= spawners ================= */
  function spawnEmbers(x, y, z, count = 6, o = {}) {
    const speed = o.speed ?? 2.2;
    const up = o.up ?? 1.2;
    const spread = o.spread ?? 0.35;
    const life = o.life ?? 0.9;
    const size = o.size ?? 0.055;
    const heat = o.heat ?? 0.7;
    const gravity = o.gravity ?? 0.7;
    const drag = o.drag ?? 1.6;
    const jitter = o.jitter ?? 0.12;
    const dir = o.dir || null;
    const n = Math.min(count, 60);
    for (let k = 0; k < n; k++) {
      const i = eCursor; eCursor = (eCursor + 1) % MAX_E;
      const a = rand() * TAU;
      const u = rand() * 2 - 1;
      const rr = Math.sqrt(Math.max(0, 1 - u * u));
      let dx = Math.cos(a) * rr, dy = u, dz = Math.sin(a) * rr;
      if (dir) { dx = dx * 0.55 + dir[0] * 0.8; dy = dy * 0.55 + dir[1] * 0.8; dz = dz * 0.55 + dir[2] * 0.8; }
      const sp = speed * (0.25 + rand() * 0.95);
      const i3 = i * 3;
      ePos[i3] = x + (rand() - 0.5) * jitter;
      ePos[i3 + 1] = y + (rand() - 0.5) * jitter;
      ePos[i3 + 2] = z + (rand() - 0.5) * jitter;
      eVel[i3] = dx * sp * spread * 2.2;
      eVel[i3 + 1] = dy * sp * spread + up * (0.35 + rand() * 0.9);
      eVel[i3 + 2] = dz * sp * spread * 2.2;
      const l = life * (0.5 + rand() * 0.9);
      eLife[i] = l; eMax[i] = l;
      eSize0[i] = size * (0.55 + rand() * 0.95);
      eHeat0[i] = Math.min(1, heat * (0.55 + rand() * 0.6));
      eGrav[i] = gravity; eDrag[i] = drag;
      eSizeA[i] = eSize0[i]; eHeatA[i] = eHeat0[i];
    }
  }

  function spawnSmoke(x, y, z, count = 3, o = {}) {
    const size = o.size ?? 1.1;
    const rise = o.rise ?? 0.7;
    const life = o.life ?? 1.6;
    const alpha = o.alpha ?? 0.5;
    const heat = o.heat ?? 0.25;
    const n = Math.min(count, 20);
    for (let k = 0; k < n; k++) {
      const i = sCursor; sCursor = (sCursor + 1) % MAX_S;
      const i3 = i * 3;
      sPos[i3] = x + (rand() - 0.5) * (o.spread ?? 0.5);
      sPos[i3 + 1] = y + (rand() - 0.5) * 0.3;
      sPos[i3 + 2] = z + (rand() - 0.5) * (o.spread ?? 0.5);
      sVel[i3] = (rand() - 0.5) * 0.7;
      sVel[i3 + 1] = rise * (0.5 + rand() * 0.9);
      sVel[i3 + 2] = (rand() - 0.5) * 0.7;
      const l = life * (0.65 + rand() * 0.7);
      sLife[i] = l; sMax[i] = l;
      sSize0[i] = size * (0.6 + rand() * 0.9);
      sAlphaA[i] = 0; sHeatA[i] = heat * (0.5 + rand() * 0.7);
      sSizeA[i] = sSize0[i];
      sAlphaA[i] = alpha;
    }
  }

  function spawnDebris(x, y, z, count = 10, o = {}) {
    const speed = o.speed ?? 4.2;
    const size = o.size ?? 0.55;
    const up = o.up ?? 2.6;
    const life = o.life ?? 1.5;
    const spread = o.spread ?? 1;
    const n = Math.min(count, MAX_D);
    for (let k = 0; k < n; k++) {
      let guard = 0;
      while (debris[dCursor].on && guard++ < MAX_D) dCursor = (dCursor + 1) % MAX_D;
      const d = debris[dCursor];
      dCursor = (dCursor + 1) % MAX_D;
      d.on = true;
      const a = rand() * TAU;
      const sp = speed * (0.35 + rand() * 0.9);
      d.x = x + (rand() - 0.5) * 0.4; d.y = y + (rand() - 0.5) * 0.4; d.z = z + (rand() - 0.5) * 0.4;
      d.vx = Math.cos(a) * sp * spread; d.vz = Math.sin(a) * sp * spread;
      d.vy = up * (0.4 + rand() * 1.0);
      d.rx = rand() * TAU; d.ry = rand() * TAU; d.rz = rand() * TAU;
      d.wx = (rand() - 0.5) * 11; d.wy = (rand() - 0.5) * 11; d.wz = (rand() - 0.5) * 11;
      d.s = size * (0.45 + rand() * 0.95);
      d.life = life * (0.6 + rand() * 0.7); d.max = d.life;
    }
  }

  function spawnFlash(x, y, z, size = 2.0, color = null, life = 0.24) {
    const f = flashes[fCursor]; fCursor = (fCursor + 1) % MAX_F;
    f.on = true; f.life = life; f.max = life;
    f.s0 = size * 0.55; f.s1 = size * 1.25;
    f.sp.position.set(x, y, z);
    f.sp.scale.setScalar(f.s0);
    f.mat.opacity = 0.95;
    if (color) f.mat.color.setRGB(color[0], color[1], color[2]);
    f.sp.visible = true;
  }

  /* ================= update ================= */
  function update(dt, time) {
    // embers
    let eDirty = false;
    for (let i = 0; i < MAX_E; i++) {
      if (eLife[i] <= 0) continue;
      eLife[i] -= dt;
      const i3 = i * 3;
      if (eLife[i] <= 0) { eSizeA[i] = 0; eHeatA[i] = 0; ePos[i3 + 1] = -9999; eDirty = true; continue; }
      const k = 1 - eLife[i] / eMax[i];
      const dr = Math.exp(-eDrag[i] * dt);
      eVel[i3] *= dr; eVel[i3 + 1] = eVel[i3 + 1] * dr + eGrav[i] * dt; eVel[i3 + 2] *= dr;
      ePos[i3] += eVel[i3] * dt; ePos[i3 + 1] += eVel[i3 + 1] * dt; ePos[i3 + 2] += eVel[i3 + 2] * dt;
      eSizeA[i] = eSize0[i] * (0.5 + 0.7 * Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5)) * (1 - k * k * 0.9);
      eHeatA[i] = eHeat0[i] * (1 - k * 0.95);
      eDirty = true;
    }
    if (eDirty) {
      eGeo.attributes.position.needsUpdate = true;
      eGeo.attributes.aSize.needsUpdate = true;
      eGeo.attributes.aHeat.needsUpdate = true;
    }

    // smoke
    let sDirty = false;
    for (let i = 0; i < MAX_S; i++) {
      if (sLife[i] <= 0) continue;
      sLife[i] -= dt;
      const i3 = i * 3;
      if (sLife[i] <= 0) { sAlphaA[i] = 0; sPos[i3 + 1] = -9999; sDirty = true; continue; }
      const k = 1 - sLife[i] / sMax[i];
      const dr = Math.exp(-1.1 * dt);
      sVel[i3] *= dr; sVel[i3 + 2] *= dr; sVel[i3 + 1] = sVel[i3 + 1] * dr + 0.25 * dt;
      sPos[i3] += sVel[i3] * dt; sPos[i3 + 1] += sVel[i3 + 1] * dt; sPos[i3 + 2] += sVel[i3 + 2] * dt;
      sSizeA[i] = sSize0[i] * (0.55 + 1.0 * k);
      sAlphaA[i] = Math.sin(Math.min(1, k * 2.4) * Math.PI * 0.5) * (1 - k) * 0.62;
      sHeatA[i] *= Math.exp(-dt * 1.7);
      sDirty = true;
    }
    if (sDirty) {
      sGeo.attributes.position.needsUpdate = true;
      sGeo.attributes.aSize.needsUpdate = true;
      sGeo.attributes.aAlpha.needsUpdate = true;
      sGeo.attributes.aHeat.needsUpdate = true;
    }

    // debris
    let dDirty = false;
    for (let i = 0; i < MAX_D; i++) {
      const d = debris[i];
      if (!d.on) continue;
      dDirty = true;
      d.life -= dt;
      if (d.life <= 0) {
        d.on = false;
        _m.makeScale(0, 0, 0);
        debrisMesh.setMatrixAt(i, _m);
        continue;
      }
      d.vy -= 13.5 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      if (d.y < 0.07) {
        d.y = 0.07;
        if (d.vy < 0) { d.vy = -d.vy * 0.36; d.vx *= 0.62; d.vz *= 0.62; d.wx *= 0.6; d.wy *= 0.6; d.wz *= 0.6; }
        if (Math.abs(d.vy) < 0.35) { d.vy = 0; d.vx *= 0.8; d.vz *= 0.8; d.wx *= 0.7; d.wy *= 0.7; d.wz *= 0.7; }
      }
      d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
      const k = d.life / d.max;
      const sc = d.s * Math.min(1, k / 0.3) * Math.min(1, (1 - k) / 0.06 + 0.2);
      _e.set(d.rx, d.ry, d.rz);
      _q.setFromEuler(_e);
      _v.set(d.x, d.y, d.z);
      _s.set(sc, sc, sc);
      _m.compose(_v, _q, _s);
      debrisMesh.setMatrixAt(i, _m);
    }
    if (dDirty) debrisMesh.instanceMatrix.needsUpdate = true;

    // flashes
    for (let i = 0; i < MAX_F; i++) {
      const f = flashes[i];
      if (!f.on) continue;
      f.life -= dt;
      if (f.life <= 0) { f.on = false; f.sp.visible = false; continue; }
      const k = 1 - f.life / f.max;
      const sc = f.s0 + (f.s1 - f.s0) * Math.sqrt(k);
      f.sp.scale.setScalar(sc);
      f.mat.opacity = Math.pow(1 - k, 1.8) * 0.95;
    }
  }

  function setPixelScale(v) {
    eMat.uniforms.uPixelScale.value = v;
    sMat.uniforms.uPixelScale.value = v;
  }

  function clear() {
    for (let i = 0; i < MAX_E; i++) { eLife[i] = 0; eSizeA[i] = 0; eHeatA[i] = 0; ePos[i * 3 + 1] = -9999; }
    for (let i = 0; i < MAX_S; i++) { sLife[i] = 0; sAlphaA[i] = 0; sPos[i * 3 + 1] = -9999; }
    eGeo.attributes.position.needsUpdate = true; eGeo.attributes.aSize.needsUpdate = true; eGeo.attributes.aHeat.needsUpdate = true;
    sGeo.attributes.position.needsUpdate = true; sGeo.attributes.aAlpha.needsUpdate = true;
    for (let i = 0; i < MAX_D; i++) { debris[i].on = false; _m.makeScale(0, 0, 0); debrisMesh.setMatrixAt(i, _m); }
    debrisMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < MAX_F; i++) { flashes[i].on = false; flashes[i].sp.visible = false; }
  }

  function dispose() {
    for (const d of disposables) d.dispose && d.dispose();
    for (const f of flashes) f.mat.dispose();
    if (group.parent) group.parent.remove(group);
  }

  return {
    group, spawnEmbers, spawnSmoke, spawnDebris, spawnFlash, setPixelScale, update, clear, dispose,
    hitBurst(x, y, z, big = false) {
      spawnEmbers(x, y, z, big ? 16 : 9, { speed: big ? 3.4 : 2.6, up: 1.2, life: 0.85, size: 0.065, heat: 0.85 });
      spawnFlash(x, y, z, big ? 1.6 : 0.95, [3.2, 1.45, 0.5], 0.2);
      spawnSmoke(x, y, z, 2, { size: 0.7, rise: 0.8, life: 1.1, alpha: 0.35, heat: 0.4 });
    },
    killBurst(x, y, z, kind = 'stalker', big = false) {
      const n = big ? 40 : 26;
      spawnEmbers(x, y, z, n, { speed: big ? 5.6 : 4.2, up: 2.0, life: 1.35, size: 0.07, heat: 0.9, spread: 0.75 });
      spawnEmbers(x, y + 0.2, z, n >> 1, { speed: 2.0, up: 2.6, life: 1.8, size: 0.045, heat: 0.7, spread: 0.6, gravity: 1.6 });
      spawnSmoke(x, y, z, big ? 10 : 6, { size: big ? 2.2 : 1.4, rise: 1.1, life: 1.9, alpha: 0.55, heat: 0.45, spread: 1.2 });
      spawnDebris(x, y, z, big ? 34 : 13, { speed: big ? 7.0 : 4.2, size: big ? 0.68 : 0.42, up: big ? 4.0 : 2.6, life: big ? 2.2 : 1.5, spread: 1.1 });
      spawnFlash(x, y, z, big ? 5.5 : 2.4, [3.6, 1.7, 0.65], big ? 0.4 : 0.25);
    },
  };
}

/* ================================================================== */
/*  PORTAL — an ink pool that a Cleanser climbs out of                  */
/* ================================================================== */
export function createPortal({ parent, shared, fx, x, y, z, radius = 1.7, duration = 0.9, boss = false }) {
  const seed = rand() * 10;
  const mat = createPortalMaterial(shared);
  mat.uniforms.uSeed.value = seed;
  const ringMat = createRingMaterial(shared, { mode: 0, power: boss ? 2.0 : 1.6 });
  ringMat.uniforms.uSeed.value = seed;

  const group = new THREE.Group();
  group.position.set(x, y + 0.045, z);
  parent.add(group);
  const spin = new THREE.Group();
  group.add(spin);
  const pmesh = new THREE.Mesh(shared.plane, mat);
  pmesh.rotation.x = -Math.PI / 2;
  pmesh.scale.set(radius * 2, radius * 2, 1);
  pmesh.renderOrder = 3;
  spin.add(pmesh);

  const ringSpin = new THREE.Group();
  group.add(ringSpin);
  const rmesh = new THREE.Mesh(shared.plane, ringMat);
  rmesh.rotation.x = -Math.PI / 2;
  rmesh.scale.set(radius * (boss ? 2.3 : 2.55), radius * (boss ? 2.3 : 2.55), 1);
  rmesh.position.y = 0.012;
  rmesh.renderOrder = 4;
  ringSpin.add(rmesh);

  if (boss) {
    const ringMat2 = createRingMaterial(shared, { mode: 0, power: 1.4 });
    ringMat2.uniforms.uSeed.value = seed + 3.0;
    const rmesh2 = new THREE.Mesh(shared.plane, ringMat2);
    rmesh2.rotation.x = -Math.PI / 2;
    rmesh2.scale.set(radius * 3.1, radius * 3.1, 1);
    rmesh2.position.y = 0.02;
    rmesh2.renderOrder = 3;
    ringSpin.add(rmesh2);
    group.userData.ringMat2 = ringMat2;
  }

  let t = 0;
  let done = false;
  const total = duration + 0.55;

  function update(dt, time) {
    t += dt;
    const p = Math.min(1, t / duration);
    const fade = t <= duration ? 1 : Math.max(0, 1 - (t - duration) / 0.55);
    mat.uniforms.uProgress.value = p;
    mat.uniforms.uPower.value = (0.4 + 0.55 * Math.sin(p * Math.PI * 0.5)) * fade;
    ringMat.uniforms.uProgress.value = boss ? p : p * 0.35;
    ringMat.uniforms.uAlpha.value = clamp(1.0 - p * 0.55, 0, 1) * fade;
    ringMat.uniforms.uPower.value = (boss ? 2.0 : 1.6) * (0.65 + 0.5 * Math.sin(p * Math.PI));
    const rm2 = group.userData.ringMat2;
    if (rm2) {
      rm2.uniforms.uProgress.value = p * 0.15;
      rm2.uniforms.uAlpha.value = clamp(1.0 - p * 0.8, 0, 1) * fade;
      rm2.uniforms.uPower.value = 1.4 * (0.6 + 0.4 * Math.sin(p * Math.PI));
    }
    spin.rotation.y = time * 0.9 + seed;
    ringSpin.rotation.y = -time * 0.55 + seed;
    if (t >= total) done = true;
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    mat.dispose(); ringMat.dispose();
    if (group.userData.ringMat2) group.userData.ringMat2.dispose();
  }

  function disposeSafe() {
    if (done) dispose();
  }

  return {
    group, update, dispose, disposeSafe,
    get done() { return done; },
    get progress() { return Math.min(1, t / duration); },
    ease: () => (t >= total ? 1 : t / total),
  };
}

/* ================================================================== */
/*  ORB POOL — caged ember projectiles                                  */
/* ================================================================== */
export function createOrbPool({ parent, shared, fx, res, camera }) {
  const MAX_O = 30;
  const group = new THREE.Group();
  group.name = 'enemy-orbs';
  parent.add(group);

  const coreMat = createOrbMaterial(shared);
  const cageMat = new THREE.MeshStandardMaterial({ color: 0x0c0d11, roughness: 0.3, metalness: 0.75, emissive: 0xff3c0a, emissiveIntensity: 0.85, side: THREE.DoubleSide });
  const glowMatRef = new THREE.SpriteMaterial({ map: res.glowTex, color: new THREE.Color().setRGB(1.35, 0.48, 0.15), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.65, toneMapped: false });

  const units = [];
  for (let i = 0; i < MAX_O; i++) {
    const g = new THREE.Group();
    g.visible = false;
    const core = new THREE.Mesh(shared.sphere, coreMat);
    core.scale.setScalar(0.2);
    g.add(core);
    const cage = new THREE.Mesh(shared.orbCage, cageMat);
    cage.scale.setScalar(0.72);
    g.add(cage);
    group.add(g);
    units.push({
      i, on: false, group: g, core, cage, glow: null, light: null,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radius: 0.34, damage: 11, kind: 'orb',
      life: 0, age: 0, trailAcc: 0, spin: rand() * TAU, fromBoss: false, owner: null,
      origin: new THREE.Vector3(),
    });
  }
  let cursor = 0;
  for (const u of units) {
    const sp = new THREE.Sprite(glowMatRef);
    sp.scale.setScalar(1.75);
    u.group.add(sp);
    u.glow = sp;
  }

  function spawn(cfg) {
    // find a free slot (or steal the oldest)
    let u = null;
    for (let k = 0; k < MAX_O; k++) {
      const cand = units[(cursor + k) % MAX_O];
      if (!cand.on) { u = cand; cursor = (cursor + k + 1) % MAX_O; break; }
    }
    if (!u) { u = units[cursor]; cursor = (cursor + 1) % MAX_O; }
    u.on = true;
    u.x = cfg.x; u.y = cfg.y; u.z = cfg.z;
    u.vx = cfg.vx; u.vy = cfg.vy; u.vz = cfg.vz;
    u.radius = cfg.radius ?? 0.36;
    u.damage = cfg.damage ?? 11;
    u.kind = cfg.kind || 'orb';
    u.life = cfg.life ?? 5.5;
    u.age = 0; u.trailAcc = 0; u.fromBoss = u.kind === 'bossOrb';
    u.owner = cfg.owner || null;
    if (cfg.origin) u.origin.copy(cfg.origin); else u.origin.set(cfg.x, cfg.y, cfg.z);
    u.group.position.set(u.x, u.y, u.z);
    u.group.scale.setScalar(u.fromBoss ? 1.32 : 1.0);
    u.group.visible = true;
    u.spin = rand() * TAU;
    return u;
  }

  function release(u) {
    if (!u || !u.on) return;
    u.on = false;
    u.group.visible = false;
  }

  function update(dt, time) {
    for (const u of units) {
      if (!u.on) continue;
      u.age += dt;
      u.life -= dt;
      if (u.life <= 0) { release(u); continue; }
      u.x += u.vx * dt; u.y += u.vy * dt; u.z += u.vz * dt;
      u.group.position.set(u.x, u.y, u.z);
      u.spin += dt * (u.fromBoss ? 5.0 : 7.0);
      u.cage.rotation.set(u.spin * 0.5, u.spin, Math.sin(u.spin * 0.7) * 0.4);
      u.cage.scale.setScalar((u.fromBoss ? 0.88 : 0.72) * (0.92 + 0.1 * Math.sin(time * 11 + u.i)));
      u.core.scale.setScalar((u.fromBoss ? 0.25 : 0.2) * (0.9 + 0.14 * Math.sin(time * 14 + u.i * 2)));
      // trail embers
      u.trailAcc += dt;
      if (u.trailAcc > 0.032) {
        u.trailAcc = 0;
        fx.spawnEmbers(u.x, u.y, u.z, 1, {
          speed: 0.5, up: 0.15, life: u.fromBoss ? 0.62 : 0.5, size: u.fromBoss ? 0.075 : 0.06,
          heat: 0.92, spread: 0.5, gravity: 0.25, drag: 2.4, jitter: 0.16,
        });
        if (rand() < 0.35) fx.spawnSmoke(u.x, u.y, u.z, 1, { size: 0.55, rise: 0.2, life: 0.9, alpha: 0.22, heat: 0.5, spread: 0.2 });
      }
    }
  }

  function clear() {
    for (const u of units) release(u);
  }

  function dispose() {
    coreMat.dispose(); cageMat.dispose();
    if (glowMatRef) glowMatRef.dispose();
    if (group.parent) group.parent.remove(group);
  }

  return { group, units, spawn, release, update, clear, dispose };
}

/* ================================================================== */
/*  HAZARD POOL — telegraphed ground eruptions                          */
/* ================================================================== */
export function createHazardPool({ parent, shared, fx, camera }) {
  const MAX_H = 12;
  const group = new THREE.Group();
  group.name = 'enemy-hazards';
  parent.add(group);

  const spikeMat = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.38, metalness: 0.55, emissive: 0xff3a10, emissiveIntensity: 0.16, side: THREE.DoubleSide });
  const units = [];
  for (let i = 0; i < MAX_H; i++) {
    const g = new THREE.Group();
    g.visible = false;
    const teleMat = createRingMaterial(shared, { mode: 0, power: 1.8 });
    const burstMat = createRingMaterial(shared, { mode: 1, power: 1.6 });
    const flameMat = createFlameMaterial(shared);
    flameMat.uniforms.uPower.value = 0.72;
    const tele = new THREE.Mesh(shared.plane, teleMat);
    tele.rotation.x = -Math.PI / 2;
    tele.renderOrder = 4;
    g.add(tele);
    const burst = new THREE.Mesh(shared.plane, burstMat);
    burst.rotation.x = -Math.PI / 2;
    burst.position.y = 0.02;
    burst.renderOrder = 4;
    g.add(burst);
    const flame = new THREE.Mesh(shared.flame, flameMat);
    flame.renderOrder = 5;
    flame.frustumCulled = false;
    g.add(flame);
    const spikes = new THREE.Mesh(shared.spikes, spikeMat);
    spikes.frustumCulled = false;
    g.add(spikes);
    group.add(g);
    units.push({
      i, on: false, group: g, tele, burst, flame, spikes, teleMat, burstMat, flameMat,
      state: 'idle', t: 0, telegraph: 1.2, burstDur: 0.62, fadeDur: 0.42,
      x: 0, z: 0, radius: 3, damaged: false, seed: 0, burstFx: false,
      onBurst: null, kind: 'eruption',
    });
  }
  let cursor = 0;

  function spawn(x, z, radius = 3.0, telegraph = 1.2) {
    let u = null;
    for (let k = 0; k < MAX_H; k++) {
      const cand = units[(cursor + k) % MAX_H];
      if (!cand.on) { u = cand; cursor = (cursor + k + 1) % MAX_H; break; }
    }
    if (!u) { u = units[cursor]; cursor = (cursor + 1) % MAX_H; }
    u.on = true; u.state = 'telegraph'; u.t = 0;
    u.x = x; u.z = z; u.radius = radius; u.telegraph = telegraph;
    u.damaged = false; u.burstFx = false;
    u.seed = rand() * 10;
    u.group.position.set(x, 0.075, z);
    u.group.visible = true;
    u.tele.visible = true; u.burst.visible = false; u.flame.visible = false; u.spikes.visible = false;
    u.tele.scale.set(radius * 2.12, radius * 2.12, 1);
    u.burst.scale.set(radius * 2.8, radius * 2.8, 1);
    u.flame.scale.set(radius * 0.46, 3.5 + radius * 0.5, radius * 0.46);
    u.flame.position.y = 0.02;
    u.spikes.scale.set(radius * 0.42, radius * 0.56, radius * 0.42);
    u.spikes.position.y = 0.02;
    u.teleMat.uniforms.uSeed.value = u.seed;
    u.burstMat.uniforms.uSeed.value = u.seed;
    u.flameMat.uniforms.uSeed.value = u.seed;
    u.teleMat.uniforms.uProgress.value = 0;
    u.teleMat.uniforms.uAlpha.value = 0;
    return u;
  }

  function update(dt, time) {
    for (const u of units) {
      if (!u.on) continue;
      u.t += dt;
      if (u.state === 'telegraph') {
        const p = Math.min(1, u.t / u.telegraph);
        u.teleMat.uniforms.uProgress.value = p;
        u.teleMat.uniforms.uAlpha.value = Math.min(1, p * 6) * (0.82 + 0.18 * Math.sin(time * 9 + u.seed));
        u.teleMat.uniforms.uPower.value = 1.8 * (0.75 + 0.55 * p);
        // rising warning sparks
        if (rand() < dt * 22) {
          const a = rand() * TAU, rr = Math.sqrt(rand()) * u.radius * 0.85;
          fx.spawnEmbers(u.x + Math.cos(a) * rr, 0.15, u.z + Math.sin(a) * rr, 1, { speed: 0.3, up: 2.0 + p * 2.2, life: 0.8, size: 0.055, heat: 0.8, spread: 0.4, gravity: 0.4 });
        }
        if (rand() < dt * 5) fx.spawnSmoke(u.x + (rand() - 0.5) * u.radius, 0.2, u.z + (rand() - 0.5) * u.radius, 1, { size: 0.9, rise: 1.1, life: 1.2, alpha: 0.28, heat: 0.45 });
        if (p >= 1) {
          u.state = 'burst'; u.t = 0;
          u.tele.visible = false;
          u.burst.visible = true; u.flame.visible = true; u.spikes.visible = true;
          // burst FX
          u.burstMat.uniforms.uProgress.value = 0;
          u.burstMat.uniforms.uAlpha.value = 1;
          u.flameMat.uniforms.uProgress.value = 0;
          fx.spawnEmbers(u.x, 0.4, u.z, 18, { speed: 5.2, up: 4.8, life: 1.15, size: 0.075, heat: 0.8, spread: 0.7, gravity: 1.0 });
          fx.spawnDebris(u.x, 0.4, u.z, 8, { speed: 5.8, size: 0.52, up: 5.2, life: 1.6, spread: 1.0 });
          fx.spawnSmoke(u.x, 1.0, u.z, 6, { size: 2.4, rise: 2.0, life: 2.0, alpha: 0.5, heat: 0.5, spread: 1.6 });
          fx.spawnFlash(u.x, 1.2, u.z, 2.2 + u.radius * 0.5, [1.8, 0.75, 0.22], 0.26);
        }
      } else if (u.state === 'burst') {
        const p = Math.min(1, u.t / u.burstDur);
        u.burstMat.uniforms.uProgress.value = p;
        u.burstMat.uniforms.uAlpha.value = 1 - p * 0.75;
        u.flameMat.uniforms.uProgress.value = p;
        // fangs thrust up fast, then sink and shrink
        const up = p < 0.16 ? p / 0.16 : 1;
        const sink = p > 0.72 ? (p - 0.72) / 0.28 : 0;
        const baseX = u.radius * 0.42, baseY = u.radius * 0.56;
        u.spikes.scale.set(baseX * (1 - sink * 0.35), baseY * (0.15 + 0.85 * up) * (1 - sink * 0.8), baseX * (1 - sink * 0.35));
        u.spikes.rotation.y = u.seed * 1.3 + p * 0.25;
        if (!u.burstFx) {
          u.burstFx = true;
          fx.spawnEmbers(u.x, 0.2, u.z, 12, { speed: 3.8, up: 4.0, life: 1.0, size: 0.065, heat: 0.8, spread: 0.7, gravity: 0.8, jitter: u.radius * 0.9 });
        }
        if (p >= 1) {
          u.state = 'fade'; u.t = 0;
          u.spikes.visible = false; u.flame.visible = false;
        }
      } else if (u.state === 'fade') {
        const p = Math.min(1, u.t / u.fadeDur);
        u.burstMat.uniforms.uProgress.value = 1;
        u.burstMat.uniforms.uAlpha.value = (1 - p) * 0.35;
        u.burst.visible = p < 1;
        if (p >= 1) { u.on = false; u.state = 'idle'; u.group.visible = false; }
      }
    }
  }

  function clear() {
    for (const u of units) {
      u.on = false; u.state = 'idle'; u.damaged = true; u.group.visible = false;
    }
  }

  function dispose() {
    for (const u of units) { u.teleMat.dispose(); u.burstMat.dispose(); u.flameMat.dispose(); }
    spikeMat.dispose();
    if (group.parent) group.parent.remove(group);
  }

  return { group, units, spawn, update, clear, dispose };
}

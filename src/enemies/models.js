/**
 * KOMA — 清除者 · creature rigs + procedural animation
 * ----------------------------------------------------
 * Each factory builds a hierarchy of pivots around the cached sculpted
 * geometry, creates its own small set of shader materials (sharing one
 * per-creature uniform block so hit / dissolve / heat / clip apply to the
 * whole body at once), and returns a model object with:
 *   root, uniforms, shadow, setHit(v), update(dt, time, pose, groundY),
 *   getCoreWorld(out), getMuzzleWorld(out), dispose()
 *
 * All motion is procedural & allocation-free: breathing, walk cycles,
 * coiling windups, claw strikes, hovering & casting, colossal arm sweeps,
 * phase roars, stagger recoil and death slumps.
 */
import * as THREE from 'three';
import {
  createObsidianMaterial, createEmberMaterial, createCoreMaterial, createEyeMaterial,
  createSigilMaterial, createRuneMaterial, createPortalMaterial, makeShadowMaterial,
  createCreatureUniforms,
} from './materials.js';
import {
  getStalkerGeometry, getWardenGeometry, getBossGeometry, getSharedGeometry,
  STALKER_RIG, WARDEN_RIG, BOSS_RIG,
} from './geometry.js';
import { clamp, damp, easeOutCubic, makeRng } from './rng.js';

const TAU = Math.PI * 2;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

/* shared basic geometries (owned here; live for the page lifetime) */
const SPHERE_HI = new THREE.IcosahedronGeometry(1, 3);
const SPHERE_MID = new THREE.IcosahedronGeometry(1, 2);
const EYE_PLANE = new THREE.PlaneGeometry(1, 1);

function symColors(c) { return new THREE.Color().setRGB(c[0], c[1], c[2]); }

function makeSprite(res, tex, color, scale) {
  const mat = new THREE.SpriteMaterial({
    map: tex, color: symColors(color), blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: true, transparent: true, opacity: 1, toneMapped: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.setScalar(scale);
  return sp;
}

function addShadow(root, res, shared, w, l) {
  const mat = makeShadowMaterial(shared);
  const mesh = new THREE.Mesh(res.plane, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.set(w, l, 1);
  mesh.renderOrder = 1;
  mesh.position.set(0, 0.035, 0.12);
  root.add(mesh);
  return mesh;
}

function disposeMats(list) {
  for (const m of list) { if (m && m.dispose) m.dispose(); }
}

/* ================================================================== */
/*  STALKER                                                           */
/* ================================================================== */
export function createStalkerModel(res, shared, seed = 1) {
  const G = getStalkerGeometry();
  const R = STALKER_RIG;
  const rnd = makeRng((seed * 9973 + 17) | 0);
  const u = createCreatureUniforms(0.7 + rnd() * 3.7);
  const mats = [];

  const obs = createObsidianMaterial(shared, u, { crackAmt: 0.44, crackScale: 1.85, crackGain: 38, spec: 0.85, specPow: 62, rimAmt: 1.15 });
  const obsHead = createObsidianMaterial(shared, u, { crackAmt: 0.6, crackScale: 2.3, crackGain: 36, spec: 0.95, specPow: 68, rimAmt: 1.3 });
  const ink = createObsidianMaterial(shared, u, { crackAmt: 0.2, crackScale: 1.9, crackGain: 40, spec: 0.35, specPow: 26, rimAmt: 0.95, smooth: true, sway: 0.17, swayY: [0.55, 2.35], base: [0.009, 0.011, 0.015] });
  const ember = createEmberMaterial(shared, u, { power: 0.68, flicker: 0.85 });
  const haloMat = createObsidianMaterial(shared, u, { crackAmt: 0.35, crackScale: 1.4, crackGain: 40, spec: 0.95, specPow: 72, rimAmt: 1.45 });
  mats.push(obs, obsHead, ink, ember, haloMat);

  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const torso = new THREE.Group();
  torso.position.set(R.torsoPivot[0], R.torsoPivot[1], R.torsoPivot[2]);
  rig.add(torso);
  torso.add(new THREE.Mesh(G.torso, obs));

  // small hot ember core behind the rib seam
  const coreMesh = new THREE.Mesh(SPHERE_MID, ember);
  coreMesh.position.set(R.core[0], R.core[1], R.core[2]);
  coreMesh.scale.setScalar(0.09);
  torso.add(coreMesh);
  const coreSpriteMat = new THREE.SpriteMaterial({ map: res.glowTex, color: symColors([1.25, 0.4, 0.12]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.36, toneMapped: false });
  const coreSprite = new THREE.Sprite(coreSpriteMat);
  coreSprite.position.set(R.core[0], R.core[1], R.core[2] + 0.14);
  coreSprite.scale.setScalar(0.6);
  torso.add(coreSprite);

  // head: antlered skull, burning eye slits + gullet
  const headPivot = new THREE.Group();
  headPivot.position.set(R.neck[0], R.neck[1], R.neck[2]);
  torso.add(headPivot);
  headPivot.add(new THREE.Mesh(G.head, obsHead));
  const headGlowMesh = new THREE.Mesh(G.headGlow, ember);
  headGlowMesh.renderOrder = 2;
  headPivot.add(headGlowMesh);

  // arms
  const makeArm = (side) => {
    const sg = new THREE.Group();
    sg.position.set(side * R.shoulder[0], R.shoulder[1], R.shoulder[2]);
    torso.add(sg);
    sg.add(new THREE.Mesh(side < 0 ? G.armL.upper : G.armR.upper, obs));
    const eg = new THREE.Group();
    eg.position.set(R.elbow[0], R.elbow[1], R.elbow[2]);
    sg.add(eg);
    eg.add(new THREE.Mesh(side < 0 ? G.armL.fore : G.armR.fore, obs));
    return { sg, eg };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // legs (rig-level so the torso can hunch without swinging the feet)
  const makeLeg = (side) => {
    const hg = new THREE.Group();
    hg.position.set(side * R.hip[0], R.torsoPivot[1] + R.hip[1], R.torsoPivot[2] + R.hip[2]);
    rig.add(hg);
    hg.add(new THREE.Mesh(side < 0 ? G.legL.thigh : G.legR.thigh, obs));
    const kg = new THREE.Group();
    kg.position.set(R.knee[0], R.knee[1], R.knee[2]);
    hg.add(kg);
    kg.add(new THREE.Mesh(side < 0 ? G.legL.shin : G.legR.shin, obs));
    return { hg, kg };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // ink tendrils (creature-space mesh under rig)
  rig.add(new THREE.Mesh(G.ink, ink));

  // orbiting shard halo behind the shoulders
  const haloPivot = new THREE.Group();
  haloPivot.position.set(R.halo[0], R.halo[1], R.halo[2]);
  haloPivot.rotation.x = 0.3;
  rig.add(haloPivot);
  const haloMesh = new THREE.Mesh(G.halo, haloMat);
  haloPivot.add(haloMesh);

  // ground shadow (root-level, stays on the ground during rise)
  const shadow = addShadow(root, res, shared, 2.15, 3.0);
  const shadowMatRef = shadow.material;

  const st = { move: 0, wind: 0, str: 0, stag: 0, walk: rnd() * TAU, dead: 0, seed: rnd() * 10 };
  let groundY = 0;

  function setHit(v) { u.uHit.value = Math.max(u.uHit.value, v); }

  function update(dt, t, pose, gY) {
    groundY = gY === undefined ? groundY : gY;
    const p = pose || {};
    st.move = damp(st.move, clamp(p.move ?? 0, 0, 1), 7, dt);
    st.wind = damp(st.wind, clamp(p.windup ?? 0, 0, 1), 18, dt);
    st.str = damp(st.str, clamp(p.strike ?? 0, 0, 1), 26, dt);
    st.stag = damp(st.stag, clamp(p.stagger ?? 0, 0, 1), 12, dt);
    const dead = clamp(p.dead ?? 0, 0, 1);
    st.dead = dead;
    st.walk += dt * (2.2 + 8.8 * st.move);
    u.uHit.value *= Math.exp(-dt * 9.0);
    u.uClipY.value = p.clipY ?? -1e5;
    u.uDissolve.value = dead;

    const ph = st.walk;
    const idle = 1 - st.move * 0.65;
    const breathe = Math.sin(t * 1.55 + st.seed);
    const hit = u.uHit.value;
    const dProg = dead;

    // ---- body carrier ----
    const bob = Math.abs(Math.sin(ph)) * 0.06 * st.move + breathe * 0.035 * idle;
    rig.position.y = bob - 0.34 * dProg - 0.05 * st.stag;
    rig.position.z = 0.32 * st.str - 0.12 * st.wind - 0.24 * st.stag;
    rig.rotation.z = Math.sin(ph) * 0.045 * st.move + 0.1 * st.stag + Math.sin(t * 61) * 0.035 * hit;
    rig.rotation.x = -0.16 * st.stag - 0.42 * dProg;

    // ---- hunched, twisted torso ----
    torso.rotation.x = 0.24 + 0.1 * st.move - 0.36 * st.wind + 0.5 * st.str + 0.16 * st.stag + breathe * 0.018;
    torso.rotation.y = -0.14 - Math.sin(ph) * 0.1 * st.move + 0.12 * st.wind + 0.18 * st.str;
    torso.rotation.z = 0.06 + Math.sin(ph) * 0.03 * st.move - 0.1 * st.stag + Math.sin(t * 0.9 + st.seed) * 0.02 * idle;

    // head: tracks prey, tilts with the hunch
    headPivot.rotation.x = -0.18 + 0.24 * st.wind - 0.34 * st.str + 0.34 * st.stag + Math.sin(t * 2.1 + st.seed) * 0.03;
    headPivot.rotation.y = 0.13 + Math.sin(t * 1.1 + st.seed * 2) * 0.07 * (1 - st.wind) + 0.12 * st.str - 0.1 * st.wind;
    headPivot.rotation.z = -0.07 - 0.1 * st.wind + 0.08 * st.str;

    // ---- arms: asymmetric predation pose ----
    const swingL = Math.sin(ph + Math.PI) * 0.32 * st.move;
    const swingR = Math.sin(ph) * 0.36 * st.move;
    for (const [arm, side, swing] of [[armL, -1, swingL], [armR, 1, swingR]]) {
      const isR = side > 0;
      const restX = isR ? -0.26 : -0.62;
      const restZ = isR ? 0.42 : -0.18;
      const restY = isR ? 0.22 : -0.06;
      const restE = isR ? -0.92 : -0.42;
      const windX = isR ? -2.3 : -1.96;
      const windZ = isR ? 0.34 : -0.2;
      const windY = isR ? 0.1 : 0.1;
      const windE = isR ? -0.72 : -0.96;
      const strX = isR ? -0.28 : -0.56;
      const strZ = isR ? 0.06 : -0.08;
      const strY = isR ? -0.1 : 0.06;
      const strE = isR ? -0.08 : -0.16;
      const wx = clamp(st.wind, 0, 1);
      const rs = st.str;
      arm.sg.rotation.x = restX + swing + (windX - restX) * wx + (strX - restX) * rs + 0.55 * st.stag + 0.4 * dProg;
      arm.sg.rotation.z = restZ + (windZ - restZ) * wx + (strZ - restZ) * rs + side * 0.18 * dProg;
      arm.sg.rotation.y = restY + (windY - restY) * wx + (strY - restY) * rs;
      arm.eg.rotation.x = restE + swing * 0.4 + (windE - restE) * wx + (strE - restE) * rs + 0.3 * dProg;
      arm.eg.rotation.z = side * (0.06 - 0.18 * rs);
    }

    // ---- digitigrade legs ----
    const stepL = Math.sin(ph), stepR = Math.sin(ph + Math.PI);
    legL.hg.rotation.x = -0.45 + stepL * 0.62 * st.move + 0.24 * st.wind - 0.26 * st.str + 0.3 * dProg;
    legR.hg.rotation.x = -0.45 + stepR * 0.62 * st.move + 0.24 * st.wind - 0.36 * st.str + 0.3 * dProg;
    legL.hg.rotation.z = -0.07 - 0.04 * st.move;
    legR.hg.rotation.z = 0.07 + 0.04 * st.move;
    legL.kg.rotation.x = 0.5 + Math.max(0, -Math.sin(ph - 0.55)) * 0.95 * st.move + 0.28 * st.wind - 0.12 * st.str;
    legR.kg.rotation.x = 0.5 + Math.max(0, -Math.sin(ph + Math.PI - 0.55)) * 0.95 * st.move + 0.28 * st.wind - 0.12 * st.str;

    // ---- halo orbit ----
    haloMesh.rotation.y = -t * 0.42 + st.seed;
    haloPivot.rotation.z = Math.sin(t * 0.6 + st.seed) * 0.08;
    haloPivot.scale.setScalar(1 + 0.35 * dProg + 0.06 * Math.sin(t * 1.7 + st.seed));
    haloMesh.visible = dead < 0.65;

    // ---- glow ----
    const pulse = 0.85 + 0.15 * Math.sin(t * 4.2 + st.seed) + 0.42 * st.wind + 0.32 * st.str;
    u.uHeat.value = 0.78 + 0.5 * st.wind + 0.5 * st.str + 0.22 * st.move + 0.25 * dead;
    u.uCoreInt.value = 0.45 + 0.55 * st.wind + 0.42 * st.str + (p.focus ?? 0) * 0.3;
    u.uRage.value = p.rage ?? 0;
    coreMesh.scale.setScalar(0.09 * (0.9 + 0.24 * st.wind + 0.24 * st.str + 0.5 * dead));
    coreSprite.scale.setScalar(0.6 * (0.85 + 0.22 * pulse) * (1 + 0.7 * dProg));
    coreSpriteMat.opacity = clamp(0.32 * (0.5 + 0.55 * pulse) * (1 - 0.75 * dProg), 0, 1);
    ember.uniforms.uPower.value = 0.68 * (0.8 + 0.22 * pulse);

    // ---- shadow ----
    const shScale = (1 - 0.7 * dProg) * (0.55 + 0.45 * (p.rise01 ?? 1));
    shadow.scale.set(2.15 * shScale, 3.0 * shScale, 1);
    shadow.position.y = groundY + 0.035 - root.position.y;
    shadow.position.z = 0.14 + 0.3 * st.str * (1 - dProg);
    shadowMatRef.uniforms.uOpacity.value = 0.62 * (1 - dProg * 0.8);

    // ---- ember point-light ----
    const yaw = root.rotation.y;
    u.uCorePos.value.set(
      root.position.x + Math.sin(yaw) * 0.44,
      root.position.y + 1.66 + rig.position.y,
      root.position.z + Math.cos(yaw) * 0.44
    );
  }

  function getCoreWorld(out) {
    const yaw = root.rotation.y;
    return out.set(root.position.x + Math.sin(yaw) * 0.4, root.position.y + 1.66, root.position.z + Math.cos(yaw) * 0.4);
  }
  function getMuzzleWorld(out) {
    const yaw = root.rotation.y;
    return out.set(root.position.x + Math.sin(yaw) * 0.7, root.position.y + 1.4, root.position.z + Math.cos(yaw) * 0.7);
  }

  function dispose() {
    disposeMats(mats);
    coreSpriteMat.dispose();
    shadowMatRef.dispose();
  }

  return {
    kind: 'stalker', root, uniforms: u, shadow, materials: mats,
    setHit, update, getCoreWorld, getMuzzleWorld, dispose,
    state: st,
  };
}

/* ================================================================== */
/*  WARDEN                                                            */
/* ================================================================== */
export function createWardenModel(res, shared, seed = 1) {
  const G = getWardenGeometry();
  const R = WARDEN_RIG;
  const rnd = makeRng((seed * 7919 + 41) | 0);
  const u = createCreatureUniforms(1.3 + rnd() * 3.7);
  const mats = [];

  const obs = createObsidianMaterial(shared, u, { crackAmt: 0.42, crackScale: 2.15, crackGain: 40, spec: 0.85, specPow: 64, rimAmt: 1.25 });
  const obsHead = createObsidianMaterial(shared, u, { crackAmt: 0.56, crackScale: 2.8, crackGain: 38, spec: 0.95, specPow: 70, rimAmt: 1.4 });
  const ink = createObsidianMaterial(shared, u, { crackAmt: 0.2, crackScale: 2.0, crackGain: 40, spec: 0.35, specPow: 26, rimAmt: 0.9, smooth: true, sway: 0.26, swayY: [0.4, 1.95], base: [0.009, 0.011, 0.015] });
  const ember = createEmberMaterial(shared, u, { power: 0.62, flicker: 0.8 });
  const eye = createEyeMaterial(shared, u);
  const haloMat = createObsidianMaterial(shared, u, { crackAmt: 0.35, crackScale: 1.5, crackGain: 40, spec: 0.95, specPow: 74, rimAmt: 1.5 });
  const haloEmber = createEmberMaterial(shared, u, { power: 0.52, flicker: 0.6, color: [1.0, 0.36, 0.09], colorHot: [1.0, 0.8, 0.46] });
  const sigilMat = createSigilMaterial(shared, u, { power: 1.3 });
  mats.push(obs, obsHead, ink, ember, eye, haloMat, haloEmber, sigilMat);

  const root = new THREE.Group();
  const lean = new THREE.Group();
  lean.position.set(R.center[0], R.center[1], R.center[2]);
  root.add(lean);

  lean.add(new THREE.Mesh(G.body, obs));

  const coreGlow = new THREE.Mesh(G.coreGlow, ember);
  coreGlow.renderOrder = 2;
  lean.add(coreGlow);

  const coreSpriteMat = new THREE.SpriteMaterial({ map: res.glowTex, color: symColors([1.3, 0.42, 0.13]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.3, toneMapped: false });
  const coreSprite = new THREE.Sprite(coreSpriteMat);
  coreSprite.position.set(0, R.core[1] - R.center[1], R.core[2] - R.center[2] + 0.1);
  coreSprite.scale.setScalar(0.42);
  lean.add(coreSprite);

  // head — the mask and its single Gaze
  const headGroup = new THREE.Group();
  headGroup.position.set(R.neck[0] - R.center[0], R.neck[1] - R.center[1], R.neck[2] - R.center[2]);
  lean.add(headGroup);
  headGroup.add(new THREE.Mesh(G.head, obsHead));

  const eyeMesh = new THREE.Mesh(EYE_PLANE, eye);
  eyeMesh.scale.set(0.56, 0.9, 1);
  eyeMesh.position.set(0, 2.56 - R.neck[1], 0.378 - R.neck[2]);
  eyeMesh.renderOrder = 3;
  headGroup.add(eyeMesh);

  const eyeSpriteMat = new THREE.SpriteMaterial({ map: res.glowTex, color: symColors([1.3, 0.35, 0.1]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.24, toneMapped: false });
  const eyeSprite = new THREE.Sprite(eyeSpriteMat);
  eyeSprite.position.set(0, 2.56 - R.neck[1], 0.46 - R.neck[2]);
  eyeSprite.scale.setScalar(0.85);
  headGroup.add(eyeSprite);

  // halo ring behind the head
  const haloGroup = new THREE.Group();
  haloGroup.position.set(R.haloCenter[0] - R.center[0], R.haloCenter[1] - R.center[1], R.haloCenter[2] - R.center[2]);
  lean.add(haloGroup);
  haloGroup.add(new THREE.Mesh(G.halo, haloMat));
  const haloTorus = new THREE.Mesh(getSharedGeometry().torus, haloEmber);
  haloTorus.scale.setScalar(0.94);
  haloGroup.add(haloTorus);

  // orbit shard ring around the body
  const orbitMesh = new THREE.Mesh(G.orbit, haloMat);
  lean.add(orbitMesh);

  // long puppet arms
  const makeArm = (side) => {
    const sg = new THREE.Group();
    sg.position.set(side * R.shoulder[0] - R.center[0], R.shoulder[1] - R.center[1], R.shoulder[2] - R.center[2]);
    lean.add(sg);
    sg.add(new THREE.Mesh(side < 0 ? G.armL.upper : G.armR.upper, obs));
    const eg = new THREE.Group();
    eg.position.set(R.elbow[0], R.elbow[1], R.elbow[2]);
    sg.add(eg);
    eg.add(new THREE.Mesh(side < 0 ? G.armL.fore : G.armR.fore, obs));
    return { sg, eg };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // ink tendrils + trailing ribbons
  lean.add(new THREE.Mesh(G.ink, ink));

  // cast sigil between the raised hands
  const sigilMesh = new THREE.Mesh(EYE_PLANE, sigilMat);
  sigilMesh.scale.setScalar(1.2);
  sigilMesh.position.set(0, 2.02 - R.center[1], 1.62);
  sigilMesh.visible = false;
  sigilMesh.renderOrder = 4;
  lean.add(sigilMesh);

  const shadow = addShadow(root, res, shared, 1.8, 1.8);
  const shadowMatRef = shadow.material;

  const st = { move: 0, cast: 0, fire: 0, stag: 0, dead: 0, seed: rnd() * 10, bobY: 0 };
  let groundY = 0;

  function setHit(v) { u.uHit.value = Math.max(u.uHit.value, v); }

  function update(dt, t, pose, gY) {
    groundY = gY === undefined ? groundY : gY;
    const p = pose || {};
    st.move = damp(st.move, clamp(p.move ?? 0, 0, 1), 5, dt);
    st.cast = damp(st.cast, clamp(p.cast ?? 0, 0, 1), 16, dt);
    st.fire = damp(st.fire, 0, 9, dt);
    if (p.fire) st.fire = Math.max(st.fire, p.fire);
    st.stag = damp(st.stag, clamp(p.stagger ?? 0, 0, 1), 12, dt);
    const dead = clamp(p.dead ?? 0, 0, 1);
    st.dead = dead;
    u.uHit.value *= Math.exp(-dt * 9.0);
    u.uClipY.value = p.clipY ?? -1e5;
    u.uDissolve.value = dead;

    const hover = Math.sin(t * 1.18 + st.seed) * 0.095 + Math.sin(t * 0.61 + st.seed * 2.0) * 0.05;
    st.bobY = hover + 0.1 * st.cast - 0.16 * st.stag - 0.85 * dead;
    lean.position.y = R.center[1] + st.bobY;
    lean.position.x = Math.sin(t * 0.73 + st.seed) * 0.035 + (p.swayX ?? 0);
    lean.position.z = Math.sin(t * 0.57 + st.seed * 1.7) * 0.04 + (p.swayZ ?? 0);
    lean.rotation.x = 0.09 * st.move + 0.1 * st.cast - 0.08 * st.fire - 0.32 * st.stag + 0.55 * dead + Math.sin(t * 0.9 + st.seed) * 0.025;
    lean.rotation.z = Math.sin(t * 0.82 + st.seed * 1.3) * 0.048 - 0.14 * st.stag + 0.22 * dead + Math.sin(t * 64) * 0.03 * u.uHit.value;
    lean.rotation.y = Math.sin(t * 0.67 + st.seed) * 0.06 + 0.1 * st.cast;

    // head: slight tilt, bows while gathering the Gaze
    headGroup.rotation.x = -0.04 - 0.1 * st.cast + 0.08 * st.fire + 0.16 * st.stag + 0.4 * dead + Math.sin(t * 1.1 + st.seed) * 0.025;
    headGroup.rotation.z = Math.sin(t * 0.8 + st.seed * 2.1) * 0.045 + 0.18 * st.stag;
    headGroup.rotation.y = Math.sin(t * 0.5 + st.seed) * 0.06;

    // arms: rest -> raised, open-palmed cast -> small thrust
    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      arm.sg.rotation.x = -0.28 - 1.16 * st.cast + 0.16 * st.fire + Math.sin(t * 1.0 + st.seed + side) * 0.06 - 0.5 * st.stag;
      arm.sg.rotation.z = side * (0.16 - 0.05 * st.cast + 0.13 * st.stag + 0.5 * dead + Math.sin(t * 0.7 + side) * 0.035);
      arm.sg.rotation.y = side * (-0.08 + 0.22 * st.cast);
      arm.eg.rotation.x = -0.75 + 0.52 * st.cast + 0.1 * st.fire - 0.25 * st.stag + 0.4 * dead;
      arm.eg.rotation.z = side * 0.12 * (1 - st.cast);
    }

    // halo + orbit
    haloGroup.rotation.z = t * 0.28 + st.seed;
    haloGroup.rotation.x = 0.1 + Math.sin(t * 0.7 + st.seed) * 0.08 + 0.3 * dead;
    haloGroup.rotation.y = Math.sin(t * 0.6 + st.seed) * 0.18;
    haloGroup.scale.setScalar(1 + 0.3 * dead + 0.06 * Math.sin(t * 1.9 + st.seed));
    orbitMesh.rotation.y = t * 0.42 + st.seed;
    orbitMesh.rotation.x = Math.sin(t * 0.46 + st.seed) * 0.1;
    orbitMesh.scale.setScalar(1 + 0.22 * dead + 0.05 * Math.sin(t * 1.6 + st.seed));

    // the eye: narrow idle slit, opens wide on cast; slow blink
    const blinkPhase = ((t + st.seed * 1.7) % 4.3);
    const blink = blinkPhase < 0.16 ? Math.sin((blinkPhase / 0.16) * Math.PI) : 0;
    const eyeOpen = clamp(0.24 + 0.76 * st.cast + 0.12 * st.fire + 0.2 * st.stag, 0, 1) * (1 - 0.82 * blink);
    u.uEye.value = eyeOpen * (1 - 0.88 * dead);
    u.uFocus.value = clamp(st.cast + 0.35 * st.fire + 0.25 * dead, 0, 1.4);
    u.uHeat.value = 0.8 + 0.45 * st.cast + 0.4 * st.fire + 0.3 * dead;
    u.uCoreInt.value = 0.4 + 0.75 * st.cast + 0.5 * st.fire;

    const pulse = 0.85 + 0.15 * Math.sin(t * 3.6 + st.seed) + 0.45 * st.cast + 0.25 * st.fire;
    coreSprite.scale.setScalar(0.42 * (0.82 + 0.28 * pulse) * (1 + 0.45 * dead));
    coreSpriteMat.opacity = clamp(0.28 * (0.55 + 0.6 * pulse) * (1 - 0.7 * dead), 0, 1);
    eyeSprite.scale.setScalar(0.85 * (0.8 + 0.35 * eyeOpen + 0.4 * st.cast));
    eyeSpriteMat.opacity = clamp((0.1 + 0.28 * st.cast + 0.28 * eyeOpen) * (1 - 0.8 * dead), 0, 1);
    ember.uniforms.uPower.value = 0.62 * (0.85 + 0.2 * pulse);
    haloEmber.uniforms.uPower.value = 0.52 * (0.8 + 0.3 * pulse);

    // sigil
    const showSigil = st.cast > 0.03 && dead < 0.4;
    sigilMesh.visible = showSigil;
    if (showSigil) {
      sigilMat.uniforms.uProgress.value = clamp(st.cast, 0, 1);
      sigilMat.uniforms.uPower.value = 0.25 + 0.85 * st.cast;
      const sc = 0.42 + 0.86 * (0.4 + 0.6 * st.cast);
      sigilMesh.scale.setScalar(sc * (1 + 0.22 * st.fire));
      sigilMesh.rotation.z = t * 0.8 + st.seed;
    }

    // shadow
    const shScale = (1 - 0.7 * dead) * (0.6 + 0.4 * (p.rise01 ?? 1));
    shadow.scale.set(1.8 * shScale, 1.8 * shScale, 1);
    shadow.position.y = groundY + 0.035 - root.position.y;
    shadowMatRef.uniforms.uOpacity.value = 0.55 * (1 - 0.85 * dead);

    // ember point-light position (small chest core)
    const yaw = root.rotation.y;
    u.uCorePos.value.set(
      root.position.x + Math.sin(yaw) * 0.47,
      root.position.y + 1.86 + st.bobY,
      root.position.z + Math.cos(yaw) * 0.47
    );
  }

  function getCoreWorld(out) {
    const yaw = root.rotation.y;
    return out.set(root.position.x + Math.sin(yaw) * 0.36, root.position.y + 1.86 + st.bobY, root.position.z + Math.cos(yaw) * 0.36);
  }
  function getMuzzleWorld(out) {
    const yaw = root.rotation.y;
    const lz = 1.28;
    return out.set(root.position.x + Math.sin(yaw) * lz, root.position.y + 2.06 + st.bobY, root.position.z + Math.cos(yaw) * lz);
  }

  function dispose() {
    disposeMats(mats);
    coreSpriteMat.dispose(); eyeSpriteMat.dispose(); shadowMatRef.dispose();
  }

  return {
    kind: 'warden', root, uniforms: u, shadow, materials: mats,
    setHit, update, getCoreWorld, getMuzzleWorld, dispose, state: st,
  };
}

/* ================================================================== */
/*  BOSS — 遗忘之核 / THE ERASER                                        */
/* ================================================================== */
export function createBossModel(res, shared, seed = 1) {
  const G = getBossGeometry();
  const R = BOSS_RIG;
  const rnd = makeRng((seed * 104729 + 3) | 0);
  const u = createCreatureUniforms(2.4 + rnd() * 2.2);
  const mats = [];

  const obs = createObsidianMaterial(shared, u, { crackAmt: 0.56, crackScale: 0.95, crackGain: 34, spec: 0.85, specPow: 58, rimAmt: 1.25, base: [0.012, 0.014, 0.018] });
  const ink = createObsidianMaterial(shared, u, { crackAmt: 0.26, crackScale: 0.9, crackGain: 36, spec: 0.35, specPow: 26, rimAmt: 0.95, smooth: true, sway: 0.55, swayY: [-7.4, -1.4], base: [0.01, 0.012, 0.016] });
  const ember = createEmberMaterial(shared, u, { power: 1.0, flicker: 0.75 });
  const coreMat = createCoreMaterial(shared, u);
  const haloMat = createObsidianMaterial(shared, u, { crackAmt: 0.42, crackScale: 1.0, crackGain: 38, spec: 0.95, specPow: 68, rimAmt: 1.4 });
  const haloEmber = createEmberMaterial(shared, u, { power: 0.6, flicker: 0.5, color: [1.0, 0.34, 0.08], colorHot: [1.0, 0.8, 0.46] });
  const runeMat = createRuneMaterial(shared);
  const poolMat = createPortalMaterial(shared);
  mats.push(obs, ink, ember, coreMat, haloMat, haloEmber, runeMat, poolMat);

  const root = new THREE.Group();

  /* ---- ground decals (root space; offset to world floor) ---- */
  const groundGroup = new THREE.Group();
  root.add(groundGroup);
  const runeSpin = new THREE.Group();
  const runeMesh = new THREE.Mesh(res.plane, runeMat);
  runeMesh.rotation.x = -Math.PI / 2;
  runeMesh.scale.set(13.6, 13.6, 1);
  runeSpin.add(runeMesh);
  groundGroup.add(runeSpin);
  const poolSpin = new THREE.Group();
  const poolMesh = new THREE.Mesh(res.plane, poolMat);
  poolMesh.rotation.x = -Math.PI / 2;
  poolMesh.scale.set(10.6, 10.6, 1);
  poolMesh.position.y = 0.012;
  poolSpin.add(poolMesh);
  groundGroup.add(poolSpin);
  poolMat.uniforms.uSeed.value = 4.2;
  poolMat.uniforms.uProgress.value = 0.9;

  /* ---- body group (bobs, rises, roars) ---- */
  const bob = new THREE.Group();
  root.add(bob);

  const bodyMesh = new THREE.Mesh(G.body, obs);
  bob.add(bodyMesh);
  const bodyGlow = new THREE.Mesh(G.bodyGlow, ember);
  bodyGlow.renderOrder = 2;
  bob.add(bodyGlow);

  // ink roots
  const inkMesh = new THREE.Mesh(G.ink, ink);
  bob.add(inkMesh);

  // arms
  const makeArm = (side) => {
    const sg = new THREE.Group();
    sg.position.set(side * R.shoulder[0], R.shoulder[1], R.shoulder[2]);
    bob.add(sg);
    sg.add(new THREE.Mesh(side < 0 ? G.armL.upper : G.armR.upper, obs));
    const eg = new THREE.Group();
    eg.position.set(R.elbow[0], R.elbow[1], R.elbow[2]);
    sg.add(eg);
    eg.add(new THREE.Mesh(side < 0 ? G.armL.fore : G.armR.fore, obs));
    return { sg, eg };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // outer halo
  const haloGroup = new THREE.Group();
  haloGroup.position.set(R.haloCenter[0], R.haloCenter[1], R.haloCenter[2]);
  haloGroup.rotation.set(0.2, 0.32, 0);
  bob.add(haloGroup);
  haloGroup.add(new THREE.Mesh(G.halo, haloMat));
  const haloTorus = new THREE.Mesh(getSharedGeometry().torus, haloEmber);
  haloTorus.scale.setScalar(R.haloR);
  haloGroup.add(haloTorus);

  // inner halo
  const haloGroup2 = new THREE.Group();
  haloGroup2.position.set(0, 1.15, 1.0);
  haloGroup2.rotation.set(-0.14, -0.24, 0.3);
  bob.add(haloGroup2);
  haloGroup2.add(new THREE.Mesh(G.halo2, haloMat));
  const haloTorus2 = new THREE.Mesh(getSharedGeometry().torus, haloEmber);
  haloTorus2.scale.setScalar(2.85);
  haloGroup2.add(halo2TorusFix(haloTorus2));

  // core group
  const coreGroup = new THREE.Group();
  coreGroup.position.set(R.core[0], R.core[1], R.core[2]);
  bob.add(coreGroup);
  const coreMesh = new THREE.Mesh(SPHERE_HI, coreMat);
  coreMesh.scale.setScalar(0.62);
  coreGroup.add(coreMesh);
  const coreRing1 = new THREE.Mesh(getSharedGeometry().torus, ember);
  coreRing1.scale.setScalar(0.9);
  coreRing1.rotation.x = 0.9;
  coreGroup.add(coreRing1);
  const coreRing2 = new THREE.Mesh(getSharedGeometry().torus, ember);
  coreRing2.scale.setScalar(1.22);
  coreRing2.rotation.x = -0.65;
  coreRing2.rotation.y = 0.8;
  coreGroup.add(coreRing2);

  const coreFlareMat = new THREE.SpriteMaterial({ map: res.flareTex, color: symColors([1.0, 0.42, 0.13]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.34, toneMapped: false });
  const coreFlare = new THREE.Sprite(coreFlareMat);
  coreFlare.position.set(0, 0, 0.35);
  coreFlare.scale.setScalar(2.2);
  coreGroup.add(coreFlare);
  const coreGlowMat = new THREE.SpriteMaterial({ map: res.glowTex, color: symColors([0.9, 0.28, 0.085]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.34, toneMapped: false });
  const coreGlow = new THREE.Sprite(coreGlowMat);
  coreGlow.position.set(0, 0, 0.25);
  coreGlow.scale.setScalar(1.5);
  coreGroup.add(coreGlow);

  const st = {
    focus: 0, slam: 0, roar: 0, dead: 0, rage: 0, rise: 1, seed: rnd() * 10, bobY: 0,
    deadT: 0, lastDead: 0,
  };
  let groundY = 0;
  let coreWorldY = 8.25;

  function halo2TorusFix(m) { return m; }

  function setHit(v) { u.uHit.value = Math.max(u.uHit.value, v); }

  function update(dt, t, pose, gY) {
    groundY = gY === undefined ? groundY : gY;
    const p = pose || {};
    st.focus = damp(st.focus, clamp(p.focus ?? 0, 0, 1), 13, dt);
    const targetSlam = clamp(p.slam ?? 0, -1, 1);
    st.slam = damp(st.slam, targetSlam, targetSlam < 0 ? 22 : 12, dt);
    st.roar = damp(st.roar, clamp(p.roar ?? 0, 0, 1), 7, dt);
    st.rage = damp(st.rage, clamp(p.rage ?? 0, 0, 1), 3, dt);
    const dead = clamp(p.dead ?? 0, 0, 1);
    st.dead = dead;
    st.deadT = p.deadT ?? 0;
    const rise = clamp(p.rise ?? 1, 0, 1);
    st.rise = rise;
    const riseE = easeOutCubic(rise);
    u.uHit.value *= Math.exp(-dt * 8.0);
    u.uClipY.value = p.clipY ?? -1e5;
    u.uDissolve.value = dead;
    u.uRage.value = st.rage;

    const slamUp = Math.max(0, st.slam);
    const slamDn = Math.max(0, -st.slam);
    const idleT = t;

    // ------- body float / rise / death -------
    const hoverBob = Math.sin(idleT * 0.62 + st.seed) * 0.2 + Math.sin(idleT * 1.08 + st.seed * 2) * 0.08;
    const die = dead;
    st.bobY = hoverBob + 0.75 * st.roar + 0.35 * st.focus + 0.55 * slamUp + riseOff(riseE);
    bob.position.y = st.bobY - 0.9 * die + Math.sin(idleT * 37) * 0.1 * die;
    bob.position.x = Math.sin(idleT * 0.43 + st.seed) * 0.16 + Math.sin(idleT * 45) * 0.08 * die;
    bob.position.z = Math.sin(idleT * 0.37 + st.seed * 2) * 0.14;
    bob.rotation.x = 0.035 * st.focus + 0.08 * slamUp - 0.06 * slamDn + 0.2 * die;
    bob.rotation.z = Math.sin(idleT * 0.5 + st.seed) * 0.02 + Math.sin(idleT * 41) * 0.02 * die;
    bob.rotation.y = Math.sin(idleT * 0.33 + st.seed) * 0.025;

    // ------- arms -------
    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      const sway = Math.sin(idleT * 0.55 + side * 0.7 + st.seed) * 0.06;
      arm.sg.rotation.x = -0.32 + sway - 1.25 * st.focus - 2.15 * slamUp + 0.95 * slamDn - 1.05 * st.roar + 0.9 * die;
      arm.sg.rotation.z = side * (0.36 + 0.55 * st.focus + 0.32 * slamUp - 0.12 * slamDn + 0.92 * st.roar - 0.16 * die);
      arm.sg.rotation.y = side * (-0.08 - 0.22 * st.focus - 0.15 * slamUp + 0.2 * die);
      arm.eg.rotation.x = -0.45 + 0.2 * st.focus - 0.22 * slamUp + 0.36 * slamDn + 0.5 * st.roar + 0.3 * die;
      arm.eg.rotation.z = side * (-0.1 * st.focus + 0.12 * die);
    }

    // ------- halos -------
    haloGroup.rotation.z = idleT * 0.14 + st.seed + 1.8 * die;
    haloGroup.rotation.x = 0.2 + Math.sin(idleT * 0.4 + st.seed) * 0.07 - 0.35 * die;
    haloGroup.scale.setScalar(1 + 0.22 * st.roar + 0.55 * die + Math.sin(idleT * 1.1 + st.seed) * 0.015);
    haloGroup2.rotation.z = -idleT * 0.22 + st.seed - 1.4 * die;
    haloGroup2.rotation.x = -0.14 + Math.sin(idleT * 0.5 + st.seed * 2) * 0.08 + 0.3 * die;
    haloGroup2.scale.setScalar(1 + 0.16 * st.roar + 0.4 * die);
    haloMeshVisible(dead);

    // ------- core -------
    const corePulse = 0.86 + 0.14 * Math.sin(idleT * 2.6 + st.seed);
    const coreScale = (0.62 + 0.08 * corePulse) * (1 + 0.22 * st.focus + 0.18 * slamUp + 0.36 * st.roar + 0.95 * die);
    coreMesh.scale.setScalar(coreScale);
    coreGroup.rotation.y = idleT * 0.3;
    coreRing1.rotation.z = idleT * 0.9;
    coreRing1.rotation.x = 0.9 + Math.sin(idleT * 0.8) * 0.25 + 1.4 * die;
    coreRing2.rotation.z = -idleT * 1.3;
    coreRing2.rotation.y = 0.8 + idleT * 0.5;
    coreRing1.scale.setScalar(0.9 + 0.3 * st.focus + 0.26 * st.roar + 1.1 * die);
    coreRing2.scale.setScalar(1.22 + 0.36 * st.focus + 0.3 * st.roar + 1.5 * die);
    coreFlare.scale.setScalar(2.2 * (0.82 + 0.26 * corePulse + 0.38 * st.focus + 0.3 * st.roar + 0.4 * slamUp + 0.8 * die));
    coreFlareMat.opacity = clamp(0.28 + 0.14 * corePulse + 0.18 * st.focus, 0, 1);
    coreGlow.scale.setScalar(1.5 * (0.85 + 0.22 * corePulse + 0.32 * st.focus + 0.3 * st.roar + 1.0 * die));
    coreGlowMat.opacity = clamp(0.3 * (0.6 + 0.5 * corePulse + 0.4 * st.focus) * (1 - 0.2 * die), 0, 1);

    u.uFocus.value = clamp(st.focus + 0.45 * slamUp + 0.5 * st.roar + 0.9 * die, 0, 1.6);
    u.uHeat.value = 0.95 + 0.55 * st.rage + 0.4 * st.focus + 0.45 * st.roar + 0.65 * die;
    u.uCoreInt.value = 0.7 + 0.7 * st.focus + 0.5 * st.roar + 0.5 * slamUp;
    ember.uniforms.uPower.value = 1.0 * (0.85 + 0.25 * corePulse + 0.35 * st.focus + 0.5 * die);
    haloEmber.uniforms.uPower.value = 0.6 * (0.8 + 0.25 * corePulse + 0.3 * st.roar + 0.9 * die);

    // ------- ground decals -------
    groundGroup.position.y = groundY + 0.04 - root.position.y;
    runeSpin.rotation.y = idleT * 0.035;
    poolSpin.rotation.y = -idleT * 0.06;
    runeMat.uniforms.uProgress.value = clamp(rise * 0.9 + 0.12 + 0.25 * st.rage + 0.4 * st.roar, 0, 1.4);
    runeMat.uniforms.uPower.value = 0.62 * (0.45 + 0.65 * rise + 0.25 * st.rage) * (1 - 0.75 * die);
    runeMat.uniforms.uAlpha.value = clamp(rise * 1.1, 0, 1) * (1 - 0.8 * die);
    poolMat.uniforms.uProgress.value = 0.6 + 0.4 * rise;
    poolMat.uniforms.uPower.value = 0.38 + 0.28 * st.rage;
    poolMat.uniforms.uAlphaOverride = 0; // (unused)
    poolMesh.visible = dead < 0.98;
    runeMesh.visible = dead < 0.98;

    // ------- core world position (ember point light) -------
    const yaw = root.rotation.y;
    coreWorldY = root.position.y + bob.position.y + R.core[1];
    u.uCorePos.value.set(
      root.position.x + Math.sin(yaw) * R.core[2],
      coreWorldY,
      root.position.z + Math.cos(yaw) * R.core[2]
    );
  }

  function haloMeshVisible(dead) {
    // halos dissolve with the body; hide near the end of the death burst
    haloGroup.visible = dead < 0.9;
    haloGroup2.visible = dead < 0.82;
  }

  function riseOff(e) {
    // during spawn the whole body climbs out of the ground
    return -(1 - e) * 11.2;
  }

  function getCoreWorld(out) {
    const yaw = root.rotation.y;
    return out.set(root.position.x + Math.sin(yaw) * R.core[2], root.position.y + bob.position.y + 0.75, root.position.z + Math.cos(yaw) * R.core[2]);
  }
  function getMuzzleWorld(out) {
    const yaw = root.rotation.y;
    return out.set(root.position.x + Math.sin(yaw) * 2.95, root.position.y + bob.position.y + 0.8, root.position.z + Math.cos(yaw) * 2.95);
  }

  function dispose() {
    disposeMats(mats);
    coreFlareMat.dispose(); coreGlowMat.dispose();
  }

  return {
    kind: 'boss', root, uniforms: u, materials: mats,
    setHit, update, getCoreWorld, getMuzzleWorld, dispose, state: st,
    groundGroup, coreGroup, haloGroup, haloGroup2,
  };
}

export function disposeModelResources(res) {
  if (!res) return;
  if (res.glowTex && res.glowTex.dispose) res.glowTex.dispose();
  if (res.flareTex && res.flareTex.dispose) res.flareTex.dispose();
  if (res.smokeTex && res.smokeTex.dispose) res.smokeTex.dispose();
}

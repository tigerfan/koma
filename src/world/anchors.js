// KOMA — world/anchors.js
// Three "memory tuning fork / gyroscope" monuments at the fixed anchor coordinates.
// Dormant (dim ember) → active (pulsing ember, strong beam) → synced (cyan-gold, stable halo).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mulberry32, TAU, xf, mergeParts, shardGeometry, tubeAlong, hdr,
} from './common.js';

export const ANCHOR_DEFS = [
  { x: -18.5, z: 8.5, label: 'I' },
  { x: 19.5, z: 3.5, label: 'II' },
  { x: 0, z: -13.5, label: 'III' },
];
export const ANCHOR_RADIUS = 1.35;

const CRYSTAL_VERT = /* glsl */`
  varying vec3 vN; varying vec3 vW; varying vec3 vLocal;
  void main() {
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const CRYSTAL_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime, uActive, uSynced, uPulse;
  uniform vec3 uDormant, uEmber, uSync;
  varying vec3 vN; varying vec3 vW; varying vec3 vLocal;
  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(cameraPosition - vW);
    float fres = pow(1.0 - abs(dot(n, v)), 2.1);
    float facet = abs(dot(n, normalize(vec3(0.35, 0.82, 0.45))));
    vec3 col = mix(uDormant, uEmber, uActive);
    col = mix(col, uSync, uSynced);
    float beat = 0.82 + 0.18 * sin(uTime * (2.0 + uActive * 2.0) + vLocal.y * 5.0) + uPulse * 0.7;
    vec3 hot = mix(vec3(1.0, 0.72, 0.36), vec3(0.85, 1.0, 0.94), uSynced);
    vec3 outc = col * (0.52 + 0.75 * facet + 0.85 * fres) * beat;
    outc += hot * pow(fres, 2.4) * (1.0 + uActive * 0.6 + uSynced * 0.4);
    outc += col * pow(facet, 5.0) * 0.9;
    gl_FragColor = vec4(outc, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const BEAM_VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const BEAM_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime, uOpacity, uPulse, uMode;
  uniform vec3 uColor, uColor2;
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  float hash21(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0)); return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
  void main() {
    vec3 v = normalize(cameraPosition - vW);
    float facing = 1.0 - abs(dot(normalize(vN), v));
    float edge = pow(clamp(facing, 0.0, 1.0), 1.7);
    float n = vnoise(vec2(vUv.x * 9.0, vUv.y * 26.0 - uTime * 1.5));
    float bands = pow(0.5 + 0.5 * sin(vUv.y * 46.0 - uTime * (2.6 + uMode * 2.0) + n * 2.0), 7.0);
    float fade = (1.0 - smoothstep(0.25, 1.0, vUv.y)) * smoothstep(0.0, 0.012, vUv.y);
    float a = edge * fade * (0.5 + 0.5 * n) + bands * edge * fade * 0.7;
    vec3 col = mix(uColor, uColor2, vnoise(vec2(vUv.x * 3.0, vUv.y * 8.0 - uTime * 0.8)));
    col *= a * uOpacity * (1.0 + uPulse * 2.4) * (1.0 + uMode * 0.35);
    gl_FragColor = vec4(max(col, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const RING_ADD_FRAG = /* glsl */`
  precision highp float;
  uniform float uOpacity, uPulse;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float a = smoothstep(0.72, 0.9, r) * (1.0 - smoothstep(0.94, 1.0, r));
    float inner = smoothstep(0.0, 0.5, r) * 0.12;
    gl_FragColor = vec4(uColor * (a + inner) * (uOpacity + uPulse * 1.5), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createAnchors({ scene, concreteTex, haloTex, plaqueTextures, onPulse, onBurst }) {
  const group = new THREE.Group();
  group.name = 'KomaAnchors';
  scene.add(group);

  const stoneMat = new THREE.MeshStandardMaterial({ name: 'AnchorStone', map: concreteTex, color: 0xffffff, roughness: 0.48, metalness: 0.22, vertexColors: true });
  const bronzeMat = new THREE.MeshStandardMaterial({ name: 'AnchorBronze', color: 0x6f5a38, roughness: 0.32, metalness: 0.88 });
  const ironMat = new THREE.MeshStandardMaterial({ name: 'AnchorIron', color: 0x212224, roughness: 0.36, metalness: 0.86 });
  const darkMat = new THREE.MeshStandardMaterial({ name: 'AnchorDark', color: 0x151719, roughness: 0.28, metalness: 0.55 });
  const beamGeo = (() => {
    const a = new THREE.CylinderGeometry(0.055, 0.17, 84, 12, 1, true).toNonIndexed(); a.translate(0, 42, 0);
    const b = new THREE.CylinderGeometry(0.14, 0.45, 84, 12, 1, true).toNonIndexed(); b.translate(0, 42, 0);
    const m = mergeGeometries([a, b], false); a.dispose(); b.dispose();
    return m;
  })();
  const haloGeo = new THREE.PlaneGeometry(5.4, 5.4);
  haloGeo.rotateX(-Math.PI / 2);

  const crystalGeo = (() => {
    const up = shardGeometry({ radius: 0.24, height: 0.68, sides: 5, rings: 2, seed: 301, jag: 0.24, taperPow: 0.65, twist: 0.7 });
    const dn = shardGeometry({ radius: 0.24, height: 0.58, sides: 5, rings: 2, seed: 302, jag: 0.24, taperPow: 0.65, twist: -0.5 });
    dn.rotateX(Math.PI);
    const parts = [up, dn];
    // two tiny satellite splinters
    const s1 = shardGeometry({ radius: 0.085, height: 0.3, sides: 4, rings: 1, seed: 303, jag: 0.3 });
    s1.rotateZ(0.7); s1.translate(0.32, 0.1, 0.08);
    const s2 = shardGeometry({ radius: 0.07, height: 0.24, sides: 4, rings: 1, seed: 304, jag: 0.3 });
    s2.rotateZ(-0.8); s2.translate(-0.3, -0.12, 0.06);
    const g = mergeParts([{ geo: up, color: 0xffffff }, { geo: dn, color: 0xffffff }, { geo: s1, color: 0xffffff }, { geo: s2, color: 0xffffff }]);
    parts.forEach((p) => p.dispose()); s1.dispose(); s2.dispose();
    return g;
  })();

  const anchors = [];

  ANCHOR_DEFS.forEach((def, idx) => {
    const g = new THREE.Group();
    g.name = 'Anchor-' + def.label;
    g.position.set(def.x, 0, def.z);
    // front (+Z local) faces the arena centre
    g.rotation.y = Math.atan2(-def.x, -def.z);

    // ── shared per-anchor materials ─────────────────────────────────────
    const glowMat = new THREE.MeshBasicMaterial({ color: hdr(0.34, 0.12, 0.04), toneMapped: true });
    const crystalUniforms = {
      uTime: { value: 0 }, uActive: { value: 0 }, uSynced: { value: 0 }, uPulse: { value: 0 },
      uDormant: { value: hdr(0.31, 0.108, 0.039) }, uEmber: { value: hdr(1.0, 0.33, 0.095) }, uSync: { value: hdr(0.21, 0.63, 0.66) },
    };
    const crystalMat = new THREE.ShaderMaterial({
      name: 'AnchorCrystal', uniforms: crystalUniforms, vertexShader: CRYSTAL_VERT, fragmentShader: CRYSTAL_FRAG, fog: false,
    });
    const beamUniforms = {
      uTime: { value: 0 }, uOpacity: { value: 0.08 }, uPulse: { value: 0 }, uMode: { value: 0 },
      uColor: { value: hdr(0.38, 0.135, 0.045) }, uColor2: { value: hdr(0.8, 0.32, 0.115) },
    };
    const beamMat = new THREE.ShaderMaterial({
      name: 'AnchorBeam', uniforms: beamUniforms, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const haloUniforms = { uOpacity: { value: 0.15 }, uPulse: { value: 0 }, uColor: { value: hdr(0.35, 0.14, 0.05) } };
    const haloMat = new THREE.ShaderMaterial({
      name: 'AnchorHalo', uniforms: haloUniforms, vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: RING_ADD_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });

    // ── plinth ──────────────────────────────────────────────────────────
    const stoneParts = [];
    const stepCols = [0x8f9498, 0x9aa0a4, 0xa6aaac];
    const steps = [[1.5, 1.06, 0.22, 0.11], [1.22, 0.9, 0.18, 0.31], [0.95, 0.72, 0.16, 0.48]];
    steps.forEach(([rb, rt, h, y], i) => {
      const c = new THREE.CylinderGeometry(rt, rb, h, 8, 1, false).toNonIndexed();
      xf(c, 0, y, 0, 0, Math.PI / 8, 0);
      stoneParts.push({ geo: c, color: stepCols[i] });
    });
    // 3 buttress claws
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + Math.PI / 2;
      const b = new THREE.BoxGeometry(0.5, 0.36, 0.82).toNonIndexed();
      xf(b, Math.sin(a) * 1.32, 0.2, Math.cos(a) * 1.32, 0.12, a, 0);
      stoneParts.push({ geo: b, color: 0x7d8388 });
    }
    // pedestal cap / gimbal mount
    const cap = new THREE.CylinderGeometry(0.46, 0.68, 0.34, 8, 1, false).toNonIndexed();
    cap.translate(0, 0.72, 0);
    stoneParts.push({ geo: cap, color: 0xb09a6a });
    // engraved plinth ring (glow)
    const plinthRing = new THREE.TorusGeometry(0.985, 0.022, 4, 64).toNonIndexed();
    plinthRing.rotateX(Math.PI / 2); plinthRing.translate(0, 0.575, 0);
    const plinthMesh = new THREE.Mesh(mergeParts(stoneParts), stoneMat);
    plinthMesh.castShadow = true; plinthMesh.receiveShadow = true;
    g.add(plinthMesh);
    stoneParts.forEach((p) => p.geo.dispose());
    g.add(new THREE.Mesh(plinthRing, glowMat));

    // ── tripod / tuning-fork tines ──────────────────────────────────────
    const metalParts = [], glowParts = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + Math.PI / 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // leg: base r=0.95 y=0.5 → knee r=0.78 y=1.7 → collar r=0.36 y=2.68
      const pts = [
        [sa * 0.95, 0.5, ca * 0.95],
        [sa * 0.9, 1.05, ca * 0.9],
        [sa * 0.68, 1.85, ca * 0.68],
        [sa * 0.36, 2.6, ca * 0.36],
      ];
      metalParts.push({ geo: tubeAlong(pts, 0.075, 7, { radiusEnd: 0.052 }), color: 0x8b7650 });
      // glowing inlay line slightly outboard
      const gp = pts.map(([x, y, z]) => [x * 1.085, y, z * 1.085]);
      glowParts.push(tubeAlong(gp, 0.016, 4, { radiusEnd: 0.013 }));
      // foot shoe
      const shoe = new THREE.CylinderGeometry(0.11, 0.16, 0.14, 8).toNonIndexed();
      xf(shoe, sa * 0.95, 0.58, ca * 0.95);
      metalParts.push({ geo: shoe, color: 0x3a352c });
    }
    // tuning-fork tines outside the gimbal
    const forkPts = (side) => [
      [side * 0.52, 2.72, 0], [side * 0.78, 3.1, 0], [side * 0.9, 3.9, 0], [side * 0.9, 4.75, 0], [side * 0.84, 5.32, 0],
    ];
    for (const side of [-1, 1]) {
      metalParts.push({ geo: tubeAlong(forkPts(side), 0.082, 7, { radiusEnd: 0.05 }), color: 0x8b7650 });
      const gp = forkPts(side).map(([x, y, z]) => [x + side * 0.075, y, z]);
      glowParts.push(tubeAlong(gp, 0.014, 4, { radiusEnd: 0.011 }));
      // fork tip orb
      const orb = new THREE.SphereGeometry(0.085, 10, 8).toNonIndexed();
      orb.translate(side * 0.84, 5.36, 0);
      glowParts.push(orb);
    }
    // collar
    const collar = new THREE.CylinderGeometry(0.43, 0.48, 0.25, 8, 1, false).toNonIndexed();
    collar.translate(0, 2.72, 0);
    metalParts.push({ geo: collar, color: 0x8b7650 });
    const collarRing = new THREE.TorusGeometry(0.47, 0.045, 6, 24).toNonIndexed();
    collarRing.rotateX(Math.PI / 2); collarRing.translate(0, 2.85, 0);
    metalParts.push({ geo: collarRing, color: 0x322c22 });
    // central needle spire
    const needle = new THREE.CylinderGeometry(0.014, 0.055, 3.2, 6, 1, false).toNonIndexed();
    needle.translate(0, 4.42, 0);
    metalParts.push({ geo: needle, color: 0x4a4030 });
    const beaconOrb = new THREE.SphereGeometry(0.075, 10, 8).toNonIndexed();
    beaconOrb.translate(0, 6.05, 0);
    glowParts.push(beaconOrb);

    {
      const arcA = new THREE.TorusGeometry(0.98, 0.014, 4, 36, 1.3).toNonIndexed();
      arcA.rotateX(0.8); arcA.translate(0, 3.42, 0);
      metalParts.push({ geo: arcA, color: 0x999999 });
    }
    const metalMesh = new THREE.Mesh(mergeParts(metalParts), bronzeMat);
    metalMesh.castShadow = true; metalMesh.receiveShadow = true;
    g.add(metalMesh);
    metalParts.forEach((p) => p.geo.dispose());
    const glowMesh = new THREE.Mesh(mergeParts(glowParts.map((geo) => ({ geo, color: 0xffffff }))), glowMat);
    g.add(glowMesh);
    glowParts.forEach((p) => p.dispose());

    // conduits creeping from the base
    const conduitMat = darkMat;
    const conduitParts = [];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + 0.5;
      const len = 1.9 + (k % 2) * 0.55;
      const pts = [
        [Math.sin(a) * 0.9, 0.16, Math.cos(a) * 0.9],
        [Math.sin(a + 0.18) * 1.45, 0.09, Math.cos(a + 0.18) * 1.45],
        [Math.sin(a + 0.32) * 1.95, 0.06, Math.cos(a + 0.32) * 1.95],
        [Math.sin(a + 0.5) * (len + 0.55), 0.035, Math.cos(a + 0.5) * (len + 0.55)],
      ];
      conduitParts.push(tubeAlong(pts, 0.055, 5, { radiusEnd: 0.018 }));
    }
    const conduitMesh = new THREE.Mesh(mergeParts(conduitParts.map((geo) => ({ geo, color: 0xffffff }))), conduitMat);
    conduitParts.forEach((p) => p.dispose());
    g.add(conduitMesh);

    // ── gimbal gyroscope ────────────────────────────────────────────────
    const gyro = new THREE.Group();
    gyro.position.set(0, 3.42, 0);
    g.add(gyro);
    const mkRing = (R, tube, mat, nodeN, nodeR) => {
      const partsM = [];
      const ringG = new THREE.TorusGeometry(R, tube, 8, 60).toNonIndexed();
      partsM.push({ geo: ringG, color: 0xffffff });
      for (let i = 0; i < nodeN; i++) {
        const a = (i / nodeN) * TAU;
        const s = new THREE.SphereGeometry(nodeR, 8, 6).toNonIndexed();
        s.translate(Math.cos(a) * R, Math.sin(a) * R, 0);
        partsM.push({ geo: s, color: 0xd9c08a });
      }
      // little counterweight blocks at 2 spots
      for (let i = 0; i < 2; i++) {
        const a = (i / 2) * TAU + 0.6;
        const b = new THREE.BoxGeometry(0.14, 0.1, 0.16).toNonIndexed();
        b.rotateZ(a + Math.PI / 2); b.translate(Math.cos(a) * R, Math.sin(a) * R, 0);
        partsM.push({ geo: b, color: 0x999999 });
      }
      const m = new THREE.Mesh(mergeParts(partsM), mat);
      m.castShadow = false;
      return m;
    };
    const ringOuterPivot = new THREE.Group();
    const ringOuter = mkRing(1.12, 0.05, ironMat, 4, 0.06);
    ringOuter.rotation.x = 0.28; ringOuterPivot.add(ringOuter);
    const ringMidPivot = new THREE.Group();
    const ringMid = mkRing(0.86, 0.042, bronzeMat, 4, 0.05);
    ringMid.rotation.x = 1.1; ringMidPivot.add(ringMid);
    const ringInnerPivot = new THREE.Group();
    const ringInner = mkRing(0.62, 0.036, ironMat, 2, 0.045);
    ringInner.rotation.x = 0.35; ringInnerPivot.add(ringInner);
    gyro.add(ringOuterPivot, ringMidPivot, ringInnerPivot);

    // crystal core (bobs & turns)
    const crystal = new THREE.Mesh(crystalGeo, crystalMat);
    crystal.position.set(0, 3.42, 0);
    g.add(crystal);

    // ── beacon beams ────────────────────────────────────────────────────
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(0, 6.05, 0);
    beam.frustumCulled = false;
    beam.renderOrder = 6;
    g.add(beam);

    // ground halo (rotating rune disc) + soft additive halo plane
    const halo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({
      map: haloTex, color: hdr(0.62, 0.24, 0.085), transparent: true, opacity: 0.14,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: true,
    }));
    halo.position.y = 0.065;
    halo.renderOrder = 4;
    g.add(halo);

    // pulse ring (reused)
    const pulseRing = new THREE.Mesh(haloGeo, haloMat);
    pulseRing.position.y = 0.09;
    pulseRing.scale.setScalar(0.4);
    pulseRing.visible = false;
    pulseRing.renderOrder = 5;
    g.add(pulseRing);

    // plaque
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.34), new THREE.MeshStandardMaterial({
      map: plaqueTextures[idx], roughness: 0.42, metalness: 0.55, emissive: new THREE.Color(0x5a4a30), emissiveIntensity: 0.35, emissiveMap: plaqueTextures[idx],
    }));
    plaque.position.set(0, 0.42, 1.18);
    plaque.rotation.x = -0.32;
    g.add(plaque);

    // ── point light ─────────────────────────────────────────────────────
    const light = new THREE.PointLight(new THREE.Color(1.0, 0.45, 0.18), 18, 22, 2);
    light.position.set(0, 3.4, 0);
    g.add(light);

    group.add(g);

    anchors.push({
      index: idx, def, label: def.label, group: g, light,
      glowMat, crystal, crystalUniforms, beamUniforms, halo, haloMat, pulseRing, haloUniforms, beamMat,
      gyro, ringOuterPivot, ringMidPivot, ringInnerPivot, ringOuter, ringMid, ringInner,
      pulse: 0, pulseAge: 99,
      state: 'dormant', aMix: 0, sMix: 0, aTarget: 0, sTarget: 0,
    });
  });

  // ── palette ──────────────────────────────────────────────────────────────
  const C = {
    dormantGlow: hdr(0.31, 0.108, 0.039),
    activeGlow: hdr(1.02, 0.33, 0.09),
    syncGlow: hdr(0.22, 0.64, 0.67),
    dormantLight: new THREE.Color(1.0, 0.42, 0.16),
    activeLight: new THREE.Color(1.0, 0.5, 0.18),
    syncLight: new THREE.Color(0.5, 0.9, 0.9),
    dormantBeam: hdr(0.38, 0.135, 0.045),
    activeBeam: hdr(0.98, 0.34, 0.11),
    syncBeam: hdr(0.23, 0.55, 0.55),
    dormantBeam2: hdr(0.8, 0.32, 0.115),
    activeBeam2: hdr(1.35, 0.58, 0.2),
    syncBeam2: hdr(0.52, 0.56, 0.4),
  };
  const _c1 = new THREE.Color(), _c2 = new THREE.Color();

  function setAnchorState(index, state) {
    const a = anchors[index];
    if (!a) return false;
    if (!['dormant', 'active', 'synced'].includes(state)) return false;
    a.state = state;
    a.aTarget = state === 'dormant' ? 0 : 1;
    a.sTarget = state === 'synced' ? 1 : 0;
    return true;
  }

  function pulseAnchor(index) {
    const a = anchors[index];
    if (!a) return false;
    a.pulse = 1;
    a.pulseAge = 0;
    a.pulseRing.visible = true;
    a.pulseRing.scale.setScalar(0.5);
    if (onPulse) onPulse(a.def.x, a.def.z, a.group.position.x, a.group.position.z);
    if (onBurst) {
      const pos = new THREE.Vector3(a.def.x, 3.5, a.def.z);
      const sync = a.state === 'synced' || a.sTarget > 0.5;
      onBurst(pos, sync ? [0.35, 0.95, 0.9] : [1.15, 0.42, 0.14], 46, 6.5);
    }
    return true;
  }

  let simTime = 0;

  function update(dt, time, { paused = false } = {}) {
    simTime = time;
    for (const a of anchors) {
      // exponential state blends — still progress while paused ("fades not frozen")
      const k = 1 - Math.exp(-Math.max(0, dt) * 3.4);
      a.aMix += (a.aTarget - a.aMix) * k;
      a.sMix += (a.sTarget - a.sMix) * k;
      const am = a.aMix, sm = a.sMix;

      // colours
      _c1.copy(C.dormantGlow).lerp(C.activeGlow, am).lerp(C.syncGlow, sm);
      a.glowMat.color.copy(_c1);
      a.haloMat.uniforms.uColor.value.copy(_c1).multiplyScalar(0.56);
      a.crystalUniforms.uActive.value = am;
      a.crystalUniforms.uSynced.value = sm;
      a.crystalUniforms.uTime.value = time;
      a.beamUniforms.uTime.value = time;
      a.beamUniforms.uMode.value = am * 0.5 + sm * 0.6;
      _c2.copy(C.dormantBeam).lerp(C.activeBeam, am).lerp(C.syncBeam, sm);
      a.beamUniforms.uColor.value.copy(_c2);
      _c2.copy(C.dormantBeam2).lerp(C.activeBeam2, am).lerp(C.syncBeam2, sm);
      a.beamUniforms.uColor2.value.copy(_c2);
      const beat = 0.86 + 0.14 * Math.sin(time * (1.2 + am * 2.2) + a.index * 1.7);
      a.beamUniforms.uOpacity.value = (0.07 + am * 0.17 + sm * 0.15) * beat;
      a.haloUniforms.uOpacity.value = 0.13 + am * 0.16 + sm * 0.14;
      const haloColorA = hdr(0.62, 0.235, 0.085), haloColorB = hdr(1.05, 0.43, 0.13), haloColorC = hdr(0.24, 0.66, 0.68);
      a.halo.material.color.copy(haloColorA).lerp(haloColorB, am).lerp(haloColorC, sm);
      a.halo.material.opacity = (0.11 + am * 0.13 + sm * 0.115) * beat;

      // light
      _c1.copy(C.dormantLight).lerp(C.activeLight, am).lerp(C.syncLight, sm);
      a.light.color.copy(_c1);
      a.light.intensity = (16 + am * 82 + sm * 44) * beat;

      // pulse decay
      if (a.pulse > 0.001) {
        a.pulse = Math.max(0, a.pulse - dt * 2.6);
        a.pulseAge += dt;
        a.crystalUniforms.uPulse.value = a.pulse;
        a.beamUniforms.uPulse.value = a.pulse;
        a.haloUniforms.uPulse.value = a.pulse;
        const age = a.pulseAge;
        const sc = 0.5 + age * 9.0;
        a.pulseRing.scale.setScalar(sc);
        a.pulseRing.material.uniforms.uOpacity.value = Math.max(0, 1 - age / 1.15) * 0.9;
        if (age > 1.15) { a.pulseRing.visible = false; a.pulseRing.material.uniforms.uOpacity.value = 0; }
      } else if (a.pulseRing.visible) {
        a.pulseRing.visible = false;
        a.crystalUniforms.uPulse.value = 0;
        a.beamUniforms.uPulse.value = 0;
        a.haloUniforms.uPulse.value = 0;
      }

      // gyro motion: slow, almost still when dormant; faster when active/synced
      const spin = 0.28 + am * 0.9 + sm * 0.45;
      a.ringOuterPivot.rotation.y = time * 0.32 * spin + a.index * 1.2;
      a.ringOuterPivot.rotation.z = 0.22 * Math.sin(time * 0.25 * spin + a.index);
      a.ringOuter.rotation.x = 0.28 + 0.12 * Math.sin(time * 0.3);
      a.ringMidPivot.rotation.z = time * 0.24 * spin + 0.8;
      a.ringMidPivot.rotation.y = 0.22 * Math.sin(time * 0.22 * spin);
      a.ringMid.rotation.x = 1.1 + time * 0.5 * spin;
      a.ringInnerPivot.rotation.x = time * 0.42 * spin;
      a.ringInnerPivot.rotation.y = time * 0.28 * spin + 1.4;
      a.ringInner.rotation.x = 0.35 + time * 0.7 * spin;

      // crystal: slow float, spins, slight scale pulse
      const bob = Math.sin(time * (0.9 + am * 0.8) + a.index * 2.1) * 0.07;
      a.crystal.position.y = 3.42 + bob + a.pulse * 0.15;
      a.crystal.rotation.y = time * (0.28 + am * 0.55 + sm * 0.25);
      const sc = 1 + a.pulse * 0.28 + 0.04 * Math.sin(time * (2 + am * 2));
      a.crystal.scale.setScalar(sc);
      a.halo.rotation.y = time * (0.08 + am * 0.25 + sm * 0.12);
      // beacon flicker in the beam's own light is handled in shader
    }
  }

  return {
    group, anchors, setAnchorState, pulseAnchor, update,
    getAnchorPosition(i) { return anchors[i] ? new THREE.Vector3(anchors[i].def.x, 0, anchors[i].def.z) : null; },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.uniforms) for (const k of Object.keys(o.material.uniforms)) { const v = o.material.uniforms[k]?.value; if (v?.isTexture) v.dispose(); }
          o.material.dispose();
        }
      });
      scene.remove(group);
    },
  };
}

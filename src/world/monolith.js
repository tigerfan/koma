// KOMA — world/monolith.js
// The Rift Monolith: a 57 m shattered basalt spire at (0, 0, -40) with a vertical ember wound,
// orbiting broken rings, drifting shards, creeping mold roots and (on victory) a luminous gate.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mulberry32, TAU, xf, tint, mergeParts, shardGeometry, tubeAlong, strut, createShardMaterial, hdr,
} from './common.js';

const WOUND_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const WOUND_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime, uBoss, uVictory, uCombat;
  varying vec2 vUv;
  float sq(float x) { return x * x; }
  float hash21(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(5.1, 9.3); a *= 0.5; }
    return s / 0.9375;
  }
  void main() {
    float x = (vUv.x - 0.5) * 2.0;
    float y = vUv.y;
    float t = uTime;
    float open = 0.78 + uBoss * 0.70 + uVictory * 1.15;
    float cx = 0.085 * sin(y * 9.0 + t * 0.38) + 0.055 * sin(y * 23.0 - t * 0.7) + 0.025 * sin(y * 51.0 + t * 1.1);
    float w = (0.115 + 0.10 * smoothstep(0.04, 0.52, y) + 0.05 * sin(y * 17.0 + 1.0) + 0.03 * sin(y * 41.0)) * open;
    float n = fbm(vec2(x * 4.0 + 3.0, y * 10.0 - t * 0.72));
    float n2 = fbm(vec2(x * 11.0 - 2.0, y * 27.0 - t * 1.85));
    float ragged = abs(x - cx) + (n - 0.5) * 0.115 + (n2 - 0.5) * 0.04;
    float core = smoothstep(w, w * 0.16, ragged);
    float halo = exp(-ragged * 6.5 / max(0.6, open)) * 0.9;
    float vertFade = smoothstep(0.0, 0.05, y) * (1.0 - smoothstep(0.92, 1.0, y));
    float flick = 0.84 + 0.16 * sin(t * 2.1 + y * 8.0 + n * 4.0) + uBoss * (0.42 + 0.2 * sin(t * 6.3)) + uVictory * 0.22;

    vec3 eOuter = vec3(0.2, 0.05, 0.013);
    vec3 eMid = vec3(0.48, 0.15, 0.04);
    vec3 eHot = vec3(1.12, 0.44, 0.13);
    vec3 gOuter = vec3(0.075, 0.23, 0.28);
    vec3 gMid = vec3(0.36, 0.48, 0.42);
    vec3 gHot = vec3(0.95, 0.86, 0.6);
    vec3 cOuter = mix(eOuter, gOuter, uVictory);
    vec3 cMid = mix(eMid, gMid, uVictory);
    vec3 cHot = mix(eHot, gHot, uVictory);

    // serpentine lightning tendrils inside the wound
    float boltx = cx + 0.26 * (vnoise(vec2(y * 6.0 - t * 0.5, 3.0)) - 0.5) * open;
    float bolt = exp(-sq((x - boltx) * 20.0)) * (0.5 + 0.5 * vnoise(vec2(y * 18.0 - t * 2.4, 1.0)));
    float bolt2 = exp(-sq((x - cx + 0.30 * (fbm(vec2(y * 9.0 + t * 0.2, 7.0)) - 0.5) * open) * 26.0)) * pow(vnoise(vec2(y * 32.0 + t * 1.6, 5.0)), 3.0);

    vec3 col = cOuter * halo * 0.65;
    col += cMid * core * 0.95;
    col += cHot * pow(core, 3.4) * 1.15;
    col += cHot * bolt * (0.85 + uBoss * 0.7) * 0.9;
    col += cMid * bolt2 * 1.1;
    col += cHot * exp(-sq((x - cx) * 70.0)) * 0.8 * (0.7 + 0.3 * sin(y * 40.0 - t * 5.0));
    col *= flick * vertFade;
    col *= 1.0 + uCombat * 0.15;
    gl_FragColor = vec4(max(col, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const GATE_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime, uVictory;
  varying vec2 vUv;
  float sq(float x) { return x * x; }
  float hash21(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.1 + 3.7; a *= 0.5; } return s / 0.875; }
  void main() {
    float t = uTime;
    float x = (vUv.x - 0.5) * 2.0;
    float y = vUv.y;
    float u = clamp(uVictory, 0.0, 1.0);
    // pointed gothic/constructivist arch
    float halfW = 0.56 * (1.0 - 0.93 * pow(smoothstep(0.62, 1.0, y), 1.5)) - 0.04;
    float arch = halfW + 0.012 * sin(y * 32.0);
    float inside = smoothstep(arch + 0.035, arch - 0.035, abs(x));
    float bottom = smoothstep(0.0, 0.035, y);
    float topFade = 1.0 - smoothstep(0.955, 1.0, y);
    float mask = inside * bottom * topFade;
    float core = exp(-sq(x * 2.3));
    float n = fbm(vec2(x * 3.2 + 2.0, y * 7.0 - t * 0.22));
    float n2 = fbm(vec2(x * 9.0, y * 20.0 - t * 0.55));
    vec3 col = mix(vec3(0.06, 0.2, 0.24), vec3(0.62, 0.54, 0.33), core);
    col = mix(col, vec3(0.95, 0.86, 0.6), core * core * 0.9);
    col *= 0.72 + 0.36 * n + 0.22 * n2;
    float rib = pow(0.5 + 0.5 * sin(x * 19.0 + y * 8.0 - t * 1.0 + n * 3.0), 7.0);
    col += vec3(0.42, 0.45, 0.32) * rib * core * 0.75;
    col += vec3(0.45, 0.38, 0.25) * exp(-y * 11.0) * inside * 1.4;
    // luminous door frame
    col += vec3(0.68, 0.6, 0.4) * exp(-sq((abs(x) - arch) * 20.0)) * bottom * topFade * 0.9;
    float breathe = 0.9 + 0.1 * sin(t * 0.9);
    col *= mask * u * breathe * 0.74;
    gl_FragColor = vec4(max(col, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const SHAFT_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime, uBoss, uVictory, uOpacity;
  varying vec2 vUv;
  float sq(float x) { return x * x; }
  float hash21(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0)); return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
  void main() {
    float x = (vUv.x - 0.5) * 2.0; float y = vUv.y;
    float n = vnoise(vec2(x * 2.2 + 1.0, y * 7.0 - uTime * 0.35));
    float mask = exp(-sq(x * 2.2)) * smoothstep(0.0, 0.2, y) * (1.0 - smoothstep(0.55, 1.0, y));
    vec3 ember = mix(vec3(0.52, 0.18, 0.06), vec3(1.05, 0.26, 0.09), uBoss);
    vec3 gate = vec3(0.23, 0.3, 0.27);
    vec3 col = mix(ember, gate, uVictory) * (0.55 + 0.6 * n) * mask * uOpacity * (1.0 + uBoss * 0.6);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createMonolith({ scene, concreteTex }) {
  const group = new THREE.Group();
  group.name = 'KomaMonolith';
  group.position.set(0, 0, -40);
  scene.add(group);

  const rng = mulberry32(1717);
  const rockMat = new THREE.MeshStandardMaterial({
    name: 'MonolithBasalt', map: concreteTex, color: 0xffffff, roughness: 0.46, metalness: 0.28,
    vertexColors: true, emissive: new THREE.Color(0x1a0703), emissiveIntensity: 0.35,
  });

  // ── 1. Spire cluster ─────────────────────────────────────────────────────
  const rockParts = [];
  const rockCols = [0x7c8188, 0x696e76, 0x8d9196, 0x5a5f67, 0x73787e, 0x8a857c];
  const addShard = (opts, col) => {
    const g = shardGeometry(opts);
    if (opts.rx || opts.ry || opts.rz || opts.x || opts.y || opts.z) xf(g, opts.x || 0, opts.y || 0, opts.z || 0, opts.rx || 0, opts.ry || 0, opts.rz || 0);
    rockParts.push({ geo: g, color: rockCols[col % rockCols.length] });
    return g;
  };
  // back mass + central column
  addShard({ radius: 4.6, height: 48, sides: 7, rings: 5, seed: 11, jag: 0.30, tipOffset: [1.2, -0.6], x: -0.8, z: -2.2, ry: 0.4 }, 1);
  addShard({ radius: 3.4, height: 56, sides: 6, rings: 5, seed: 12, jag: 0.34, tipOffset: [0.8, 0.5], x: -0.4, z: -1.4, ry: 0.2 }, 0);
  // front-left and front-right buttresses framing the wound
  addShard({ radius: 2.9, height: 39, sides: 6, rings: 5, seed: 13, jag: 0.30, tipOffset: [-2.8, 0.6], x: -2.7, z: 1.0, rz: 0.085, ry: 0.25 }, 2);
  addShard({ radius: 2.7, height: 45, sides: 6, rings: 5, seed: 14, jag: 0.32, tipOffset: [2.4, -0.5], x: 2.7, z: 1.1, rz: -0.10, ry: -0.3 }, 1);
  // side fins & buttresses
  addShard({ radius: 2.4, height: 30, sides: 5, rings: 4, seed: 15, jag: 0.38, tipOffset: [-3.6, 0.8], x: -3.8, z: -0.8, rz: 0.19, ry: 0.5 }, 3);
  addShard({ radius: 2.2, height: 26, sides: 5, rings: 4, seed: 16, jag: 0.38, tipOffset: [3.8, -0.8], x: 3.9, z: -0.6, rz: -0.20, ry: -0.5 }, 4);
  addShard({ radius: 2.0, height: 22, sides: 5, rings: 3, seed: 17, jag: 0.4, tipOffset: [-2.0, -1.0], x: -1.2, z: 2.3, rz: 0.05, ry: 0.1 }, 4);
  addShard({ radius: 1.9, height: 19, sides: 5, rings: 3, seed: 18, jag: 0.4, tipOffset: [2.2, -1.6], x: 1.6, z: 2.5, rz: -0.07, ry: -0.2 }, 2);
  // shattered crown teeth
  addShard({ radius: 1.55, height: 34, sides: 5, rings: 4, seed: 19, jag: 0.42, tipOffset: [-1.8, 0.4], x: -1.3, y: 22, z: -0.8, rz: 0.12, ry: 0.4 }, 5);
  addShard({ radius: 1.35, height: 31, sides: 5, rings: 4, seed: 20, jag: 0.44, tipOffset: [2.0, 0.2], x: 1.5, y: 19, z: -1.2, rz: -0.15, ry: -0.3 }, 0);
  addShard({ radius: 1.05, height: 27, sides: 5, rings: 4, seed: 21, jag: 0.46, tipOffset: [-0.8, -0.8], x: -2.8, y: 13, z: 0.4, rz: 0.3, ry: 0.6 }, 2);
  addShard({ radius: 0.9, height: 22, sides: 4, rings: 3, seed: 22, jag: 0.5, tipOffset: [1.5, 0.3], x: 2.9, y: 12, z: 0.2, rz: -0.34, ry: -0.4 }, 3);
  addShard({ radius: 0.75, height: 17, sides: 4, rings: 3, seed: 23, jag: 0.52, tipOffset: [0.4, 0.2], x: 0.2, y: 40, z: -1.0, rz: 0.1 }, 5);
  // base masonry ring + broken walls
  const baseRing = new THREE.CylinderGeometry(8.4, 10.4, 1.8, 14, 1, false);
  xf(baseRing, 0, 0.1, -0.6, 0, 0.2, 0, 1, 1, 0.86);
  rockParts.push({ geo: baseRing, color: 0x4c525a });
  const baseRing2 = new THREE.CylinderGeometry(6.4, 8.0, 1.4, 12, 1, false);
  xf(baseRing2, 0, 1.35, -0.4, 0, 0.35, 0, 1, 1, 0.86);
  rockParts.push({ geo: baseRing2, color: 0x585e66 });
  const under = new THREE.CylinderGeometry(9.5, 4.5, 12, 9, 1, false);
  xf(under, 0, -6.4, -0.3, 0, 0.3, 0, 1, 1, 0.9);
  rockParts.push({ geo: under, color: 0x2e343c });
  // flanking broken monoliths / gate leaves
  const leafL = shardGeometry({ radius: 1.5, height: 12, sides: 5, rings: 3, seed: 31, jag: 0.34, tipOffset: [-1.0, 0.4] });
  xf(leafL, -6.8, 0.2, 2.6, 0.15, 0.6, 0.32);
  rockParts.push({ geo: leafL, color: 0x5a6068 });
  const leafR = shardGeometry({ radius: 1.3, height: 9.5, sides: 5, rings: 3, seed: 32, jag: 0.36, tipOffset: [0.8, 0.5] });
  xf(leafR, 6.9, 0.1, 2.2, -0.1, -0.5, -0.4);
  rockParts.push({ geo: leafR, color: 0x4c525a });
  // scattered boulders
  const boulderGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 22; i++) {
    const a = rng() * TAU;
    const rr = 5.2 + rng() * 5.4;
    const s = 0.5 + rng() * 1.7;
    const g = boulderGeo.clone();
    xf(g, Math.sin(a) * rr, 0.1 + rng() * 0.4, Math.cos(a) * rr * 0.8 + 0.6, rng() * 2, rng() * 3, rng() * 2, s, s * (0.5 + rng() * 0.6), s);
    rockParts.push({ geo: g, color: rockCols[Math.floor(rng() * rockCols.length)] });
  }
  boulderGeo.dispose();

  const spireMesh = new THREE.Mesh(mergeParts(rockParts), rockMat);
  spireMesh.castShadow = true; spireMesh.receiveShadow = true;
  spireMesh.name = 'MonolithSpire';
  group.add(spireMesh);
  rockParts.forEach((p) => p.geo.dispose());

  // ── 2. Mold roots / tendrils ─────────────────────────────────────────────
  const rootMat = new THREE.MeshStandardMaterial({ name: 'MoldRoot', color: 0x07090b, roughness: 0.24, metalness: 0.15, emissive: new THREE.Color(0x5a1608), emissiveIntensity: 0.42 });
  const rootParts = [];
  const rootPaths = [
    [[-4.2, 0.5, 2.5], [-7.5, 0.22, 3.4], [-10.5, 0.12, 1.6], [-14.0, 0.1, -0.4], [-17.5, 0.08, -1.4]],
    [[4.0, 0.5, 2.6], [7.2, 0.2, 3.9], [10.6, 0.12, 3.0], [13.5, 0.1, 1.0], [16.0, 0.07, 1.6]],
    [[-2.0, 0.4, -1.5], [-4.8, 0.25, -4.0], [-8.5, 0.12, -4.8], [-11.5, 0.08, -6.5]],
    [[2.2, 0.4, -1.5], [5.0, 0.2, -4.4], [8.0, 0.12, -3.6], [11.5, 0.08, -5.2]],
    [[-1.4, 2.5, 1.9], [-2.6, 5.5, 2.5], [-2.0, 8.5, 2.7], [-3.1, 11.5, 2.2]],
    [[1.2, 3.0, 2.0], [2.5, 6.2, 2.6], [1.4, 9.5, 2.8], [2.4, 13.0, 2.3]],
  ];
  for (const pts of rootPaths) {
    const g = tubeAlong(pts, 0.34, 6, { radiusEnd: 0.05 });
    rootParts.push(g);
  }
  const rootGeo = mergeParts(rootParts.map((g) => ({ geo: g, color: 0xffffff })));
  rootParts.forEach((g) => g.dispose());
  const rootsMesh = new THREE.Mesh(rootGeo, rootMat);
  rootsMesh.castShadow = true;
  rootsMesh.name = 'MonolithRoots';
  group.add(rootsMesh);

  // ember nodes on roots
  const nodeGeo = new THREE.SphereGeometry(0.11, 6, 5);
  const nodeMat = new THREE.MeshBasicMaterial({ color: hdr(1.4, 0.55, 0.18) });
  const nodePos = [[-7.5, 0.35, 3.4], [-11.5, 0.25, 0.6], [8.6, 0.35, 3.5], [13.2, 0.25, 1.3], [-2.5, 6.2, 2.5], [2.2, 7.4, 2.6], [-2.0, 9.0, 2.7], [1.6, 10.4, 2.7]];
  const nodeMesh = new THREE.InstancedMesh(nodeGeo, nodeMat, nodePos.length);
  {
    const m = new THREE.Matrix4();
    nodePos.forEach((p, i) => { m.identity(); m.setPosition(p[0], p[1], p[2]); nodeMesh.setMatrixAt(i, m); });
    nodeMesh.instanceMatrix.needsUpdate = true;
  }
  group.add(nodeMesh);

  // ── 3. Wound + gate additive planes ──────────────────────────────────────
  const woundUniforms = { uTime: { value: 0 }, uBoss: { value: 0 }, uVictory: { value: 0 }, uCombat: { value: 0 } };
  const woundMat = new THREE.ShaderMaterial({
    name: 'KomaRiftWound', uniforms: woundUniforms, vertexShader: WOUND_VERT, fragmentShader: WOUND_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const woundMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 47, 1, 1), woundMat);
  woundMesh.position.set(0, 25.6, 4.3);
  woundMesh.renderOrder = 5;
  woundMesh.name = 'RiftWound';
  group.add(woundMesh);

  const gateUniforms = { uTime: { value: 0 }, uVictory: { value: 0 } };
  const gateMat = new THREE.ShaderMaterial({
    name: 'KomaRiftGate', uniforms: gateUniforms, vertexShader: WOUND_VERT, fragmentShader: GATE_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const gateMesh = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 27, 1, 1), gateMat);
  gateMesh.position.set(0, 16.8, 4.55);
  gateMesh.renderOrder = 6;
  gateMesh.name = 'RiftGate';
  group.add(gateMesh);

  // vertical light shafts / aurora plumes rising from the wound
  const shaftUniforms = { uTime: { value: 0 }, uBoss: { value: 0 }, uVictory: { value: 0 }, uOpacity: { value: 0.026 } };
  const shaftMat = new THREE.ShaderMaterial({
    name: 'KomaRiftShaft', uniforms: shaftUniforms, vertexShader: WOUND_VERT, fragmentShader: SHAFT_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  {
    const g1 = new THREE.PlaneGeometry(7.5, 66, 1, 1).toNonIndexed(); g1.translate(0, 36, 2.5);
    const g2 = new THREE.PlaneGeometry(7.5, 66, 1, 1).toNonIndexed(); g2.scale(0.7, 0.9, 1); g2.rotateY(Math.PI / 2); g2.translate(0, 34, -4);
    const sg = mergeGeometries([g1, g2], false); g1.dispose(); g2.dispose();
    const shaftA = new THREE.Mesh(sg, shaftMat);
    shaftA.renderOrder = 4; shaftA.frustumCulled = false;
    group.add(shaftA);
  }
  // diagonal red light blades near the base
  const bladeGeo = new THREE.PlaneGeometry(3.2, 20, 1, 1);
  const bladeMat = shaftMat.clone();
  bladeMat.uniforms = THREE.UniformsUtils.clone(shaftUniforms);
  bladeMat.uniforms.uTime = shaftUniforms.uTime; bladeMat.uniforms.uBoss = shaftUniforms.uBoss; bladeMat.uniforms.uVictory = shaftUniforms.uVictory;
  bladeMat.uniforms.uOpacity.value = 0.018;
  {
    const bgs = [];
    for (const [bx, rot, sc] of [[-4.5, 0.55, 0.7], [5.0, -0.65, 0.6], [-1.2, 0.15, 0.45]]) {
      const bg = bladeGeo.clone().toNonIndexed();
      bg.scale(sc * 0.8, 0.62, 1); bg.rotateZ(rot); bg.rotateY(0.15); bg.translate(bx * 0.8, 12, 3.4);
      bgs.push(bg);
    }
    const bgm = mergeGeometries(bgs, false); bgs.forEach((g) => g.dispose());
    const bladesMesh = new THREE.Mesh(bgm, bladeMat); bladesMesh.renderOrder = 3; bladesMesh.frustumCulled = false;
    group.add(bladesMesh);
  }

  // ── 4. Orbiting broken rings (stone + ember thread) ──────────────────────
  const lineMat = new THREE.MeshBasicMaterial({ color: hdr(1.3, 0.42, 0.13), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ringStoneParts = [];
  const ringThreadParts = [];
  const rings = [];
  const ringDefs = [
    { R: 13.8, tube: 0.32, arc: 4.7, y: 27.5, rot: [1.05, 0.2, 0.25], spin: [0.0, 0.0, 0.075], phase: 0.3 },
    { R: 18.2, tube: 0.25, arc: 3.6, y: 39.0, rot: [-0.55, 0.9, 0.55], spin: [0.05, 0.02, -0.045], phase: 2.1 },
    { R: 8.8, tube: 0.20, arc: 5.3, y: 17.0, rot: [1.42, 0.3, 0.75], spin: [0.0, 0.09, 0.0], phase: 4.2 },
    { R: 22.5, tube: 0.20, arc: 2.2, y: 33.0, rot: [0.35, 1.5, -0.3], spin: [0.03, 0.0, 0.05], phase: 1.2 },
  ];
  for (const rd of ringDefs) {
    const holder = new THREE.Group();
    holder.position.set(0, rd.y, 0);
    holder.rotation.set(rd.rot[0], rd.rot[1], rd.rot[2]);
    const stone = new THREE.Mesh(new THREE.TorusGeometry(rd.R, rd.tube, 6, 72, rd.arc), rockMat);
    stone.castShadow = false;
    // vertex colours are missing on torus → give it white
    const g = stone.geometry.toNonIndexed();
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.55), 3));
    stone.geometry.dispose(); stone.geometry = g;
    const t1 = new THREE.TorusGeometry(rd.R + 0.16, 0.055, 4, 72, rd.arc * 0.92).toNonIndexed();
    const t2 = new THREE.TorusGeometry(rd.R - 0.16, 0.035, 4, 72, rd.arc * 0.7).toNonIndexed();
    t2.rotateZ(0.4);
    const tg = mergeGeometries([t1, t2], false); t1.dispose(); t2.dispose();
    const thread = new THREE.Mesh(tg, lineMat);
    holder.add(stone, thread);
    group.add(holder);
    rings.push({ holder, rd, baseY: rd.y, spinMul: 1 });
  }

  // ── 5. Floating shards orbiting the spire ────────────────────────────────
  const shardMat = createShardMaterial({ tintColor: [1.0, 0.42, 0.17], intensity: 1.35 });
  const shardGeo = shardGeometry({ radius: 0.34, height: 1.15, sides: 4, rings: 2, seed: 77, jag: 0.45, taperPow: 0.55 })
  const SHARD_N = 30;
  const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat.material, SHARD_N);
  shardMesh.frustumCulled = false;
  shardMesh.name = 'MonolithShards';
  const shardData = [];
  {
    const r2 = mulberry32(5151);
    const cols = [[1.0, 0.5, 0.22], [1.2, 0.72, 0.4], [0.9, 0.32, 0.12], [0.6, 0.62, 0.7]];
    for (let i = 0; i < SHARD_N; i++) {
      shardData.push({
        orbitR: 6 + r2() * 13, angle: r2() * TAU, speed: (0.06 + r2() * 0.12) * (r2() > 0.5 ? 1 : -1),
        y: 5 + r2() * 46, bob: 1.2 + r2() * 3.2, bobSpeed: 0.25 + r2() * 0.5, phase: r2() * TAU,
        scale: 0.45 + r2() * 1.5, sx: 0.7 + r2() * 0.7, tilt: r2() * TAU, tiltSpeed: 0.2 + r2() * 0.5,
        rotX: r2() * TAU, rotY: r2() * TAU, rotZ: r2() * TAU,
      });
      const c = cols[Math.floor(r2() * cols.length)];
      shardMesh.setColorAt(i, new THREE.Color().setRGB(c[0], c[1], c[2]));
    }
    shardMesh.instanceColor.needsUpdate = true;
  }
  group.add(shardMesh);
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _qq = new THREE.Quaternion(), _ee = new THREE.Euler(), _ss = new THREE.Vector3();

  // ── 6. Light ─────────────────────────────────────────────────────────────
  const light = new THREE.PointLight(new THREE.Color(1.0, 0.47, 0.2), 700, 70, 2);
  light.position.set(0, 17, 7.5); // local → world (0, 17, -32.5)
  group.add(light);

  const emberCol = new THREE.Color(1.0, 0.46, 0.19);
  const bossCol = new THREE.Color(1.0, 0.25, 0.1);
  const dawnCol = new THREE.Color(0.85, 0.74, 0.55);
  const emberLine = hdr(1.3, 0.42, 0.13);
  const bossLine = hdr(1.9, 0.4, 0.12);
  const dawnLine = hdr(0.75, 0.9, 0.7);

  let boss = 0, victory = 0, combat = 0;
  let simTime = 0;

  return {
    group,
    mesh: spireMesh,
    light,
    setBoss(b) { boss = b; },
    setVictory(v) { victory = v; },
    setCombat(c) { combat = c; },
    update(dt, time, { boss: b, victory: v, combat: c } = {}) {
      boss = b ?? boss; victory = v ?? victory; combat = c ?? combat;
      simTime = time;
      woundUniforms.uTime.value = time; woundUniforms.uBoss.value = boss; woundUniforms.uVictory.value = victory; woundUniforms.uCombat.value = combat;
      gateUniforms.uTime.value = time; gateUniforms.uVictory.value = victory;
      shaftUniforms.uTime.value = time; shaftUniforms.uBoss.value = boss; shaftUniforms.uVictory.value = victory;
      shaftUniforms.uOpacity.value = 0.026 + boss * 0.06 + victory * 0.01;
      bladeMat.uniforms.uTime.value = time; bladeMat.uniforms.uBoss.value = boss; bladeMat.uniforms.uVictory.value = victory;
      shardMat.uniforms.uTime.value = time; shardMat.uniforms.uVictory.value = victory; shardMat.uniforms.uBoss.value = boss;
      shardMat.uniforms.uIntensity.value = 0.7 + boss * 0.28 + victory * 0.26;

      // rings: slow precession; boss accelerates
      const spinMul = 1 + boss * 1.8 + victory * 0.35;
      for (const r of rings) {
        r.holder.rotation.z += r.rd.spin[2] * dt * spinMul;
        r.holder.rotation.x += r.rd.spin[0] * dt * spinMul;
        r.holder.rotation.y += r.rd.spin[1] * dt * spinMul;
        r.holder.position.y = r.baseY + Math.sin(time * 0.33 + r.rd.phase) * 0.7;
      }
      // shards orbit
      const speedMul = 1 + boss * 0.9 + victory * 0.3;
      for (let i = 0; i < SHARD_N; i++) {
        const s = shardData[i];
        const a = s.angle + time * s.speed * speedMul;
        const rr = s.orbitR * (1 + 0.12 * Math.sin(time * 0.4 + s.phase));
        _p.set(Math.sin(a) * rr, s.y + Math.sin(time * s.bobSpeed + s.phase) * s.bob + boss * Math.sin(time * 0.7 + i) * 0.8, Math.cos(a) * rr * 0.82 - 1.0);
        _ee.set(s.rotX + time * s.tiltSpeed * speedMul, s.rotY + time * s.tiltSpeed * 0.7, s.rotZ + Math.sin(time * 0.3 + s.phase) * 0.4);
        _qq.setFromEuler(_ee);
        _ss.set(s.scale * s.sx, s.scale * (1.6 + 0.4 * Math.sin(time * 0.5 + s.phase)), s.scale * s.sx);
        _m.compose(_p, _qq, _ss);
        shardMesh.setMatrixAt(i, _m);
      }
      shardMesh.instanceMatrix.needsUpdate = true;

      // light + emissive colour transitions
      const c1 = light.color.copy(emberCol).lerp(bossCol, boss).lerp(dawnCol, victory);
      light.intensity = 700 * (0.9 + 0.1 * Math.sin(time * 2.2)) * (1 + boss * 0.95 + victory * 0.35);
      const lc = lineMat.color.copy(emberLine).lerp(bossLine, boss).lerp(dawnLine, victory);
      lineMat.opacity = 0.82 + boss * 0.18 + victory * 0.15;
      nodeMat.color.copy(hdr(1.4, 0.55, 0.18)).lerp(hdr(1.1, 1.25, 0.95), victory);
      rockMat.emissiveIntensity = 0.3 + boss * 0.45 + victory * 0.2;
      rootMat.emissiveIntensity = 0.3 + boss * 0.5 + victory * 0.2;
      group.position.y = 0;
    },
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

// KOMA — world/ground.js
// Wet cracked plaza: a standard PBR ground for albedo/shadows/emissive fissures plus a
// custom additive planar-reflection layer (real mirrored scene render, puddle-masked,
// rippled and blurred). Also builds the broken slab rim chunks around r≈41–44.5.

import * as THREE from 'three';
import { mulberry32, TAU, mergeParts, tint, xf, tiledBox } from './common.js';

const GROUND_R = 42.05;

export function createGround({ scene, camera, renderer, textures, concreteTex, aniso }) {
  const group = new THREE.Group();
  group.name = 'KomaGround';
  scene.add(group);

  const { map, emissiveMap, maskMap } = textures;
  map.anisotropy = aniso; emissiveMap.anisotropy = aniso; maskMap.anisotropy = aniso;

  // ── Base slab ────────────────────────────────────────────────────────────
  const groundGeo = new THREE.CircleGeometry(GROUND_R, 180);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    name: 'KomaPlaza',
    map, emissiveMap, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.35,
    roughness: 0.86, metalness: 0.0, color: new THREE.Color(1.5, 1.5, 1.48),
    envMapIntensity: 0.2,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'Plaza';
  group.add(groundMesh);

  // ── Planar reflection target + virtual camera ────────────────────────────
  const size = renderer.getDrawingBufferSize ? renderer.getDrawingBufferSize(new THREE.Vector2()) : new THREE.Vector2(1440, 900);
  let rtW = Math.max(384, Math.min(1280, Math.round(size.x * 0.48)));
  let rtH = Math.max(240, Math.min(800, Math.round(size.y * 0.48)));
  const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
  });
  rt.texture.colorSpace = THREE.NoColorSpace;
  rt.texture.name = 'KomaReflection';

  const reflectCam = new THREE.PerspectiveCamera();
  reflectCam.layers.set(0);
  reflectCam.matrixAutoUpdate = true;
  const textureMatrix = new THREE.Matrix4();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), pD = new THREE.Vector3();
  const rot = new THREE.Matrix4();

  // ── Reflection overlay shader ────────────────────────────────────────────
  const reflUniforms = {
    uReflection: { value: rt.texture },
    uTextureMatrix: { value: textureMatrix },
    uMask: { value: maskMap },
    uTime: { value: 0 },
    uFogDensity: { value: 0.0062 },
    uBoss: { value: 0 },
    uVictory: { value: 0 },
    uStrength: { value: 1.0 },
    uRipples: { value: [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)] },
    uRimCenter: { value: new THREE.Vector2(0, -40) },
  };
  const reflMat = new THREE.ShaderMaterial({
    name: 'KomaWetReflection',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: reflUniforms,
    vertexShader: /* glsl */`
      uniform mat4 uTextureMatrix;
      varying vec4 vRefl;
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vRefl = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform sampler2D uReflection;
      uniform sampler2D uMask;
      uniform float uTime, uFogDensity, uBoss, uVictory, uStrength;
      uniform vec4 uRipples[3];
      uniform vec2 uRimCenter;
      varying vec4 vRefl;
      varying vec3 vWorld;

      float sq(float x) { return x * x; }
      float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i), b = hash21(i + vec2(1, 0)), c = hash21(i + vec2(0, 1)), d = hash21(i + vec2(1, 1));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; }
        return s / 0.875;
      }

      void main() {
        vec2 xz = vWorld.xz;
        vec2 muv = xz / 84.0 + 0.5;
        vec4 mk = texture2D(uMask, muv);
        float noise = fbm(xz * 0.55 + 3.1);
        float puddle = smoothstep(0.26, 0.72, mk.r + (noise - 0.5) * 0.22);
        // damp asphalt everywhere, puddles mirror-like
        float damp = mix(0.22, 0.62, mk.g) + (noise - 0.5) * 0.25;
        float wet = max(puddle, clamp(damp, 0.0, 0.7));
        // big wet streaks along slab joints
        wet *= 0.82 + 0.3 * fbm(xz * 0.18 - 1.7);

        // ripple normal: slow wind + event shock rings
        float t = uTime;
        vec2 n = vec2(
          sin(xz.x * 1.35 + t * 0.45 + sin(xz.y * 0.8 + t * 0.2) * 1.6) * 0.5 + sin(xz.y * 2.6 - t * 0.6) * 0.35,
          cos(xz.y * 1.6 - t * 0.38 + sin(xz.x * 0.7) * 1.2) * 0.5 + cos(xz.x * 2.2 + t * 0.5) * 0.3
        );
        n += (vec2(vnoise(xz * 2.2 + t * 0.25), vnoise(xz * 2.2 - 7.0 - t * 0.22)) - 0.5) * 1.4;
        float ringGlow = 0.0;
        for (int i = 0; i < 3; i++) {
          vec4 rp = uRipples[i];
          float age = t - rp.z;
          if (rp.w > 0.0 && age > 0.0 && age < 2.4) {
            float d = length(xz - rp.xy);
            float ringR = age * 9.5;
            float ring = exp(-sq((d - ringR) * 0.85)) * exp(-age * 1.15) * rp.w;
            ringGlow += ring;
            n += normalize(xz - rp.xy + 1e-4) * ring * 3.0;
          }
        }

        vec2 uv = vRefl.xy / max(vRefl.w, 1e-4);
        vec2 distort = n * mix(0.0055, 0.003, puddle) * (0.55 + 0.9 * puddle);
        uv += distort;

        // roughness blur: wide on damp concrete, tight in puddles
        float blur = mix(0.0075, 0.0012, puddle);
        vec3 refl = texture2D(uReflection, uv).rgb * 0.36;
        refl += texture2D(uReflection, uv + vec2(blur, blur * 0.6)).rgb * 0.16;
        refl += texture2D(uReflection, uv + vec2(-blur, blur * 0.6)).rgb * 0.16;
        refl += texture2D(uReflection, uv + vec2(blur * 0.6, -blur)).rgb * 0.16;
        refl += texture2D(uReflection, uv + vec2(-blur * 0.6, -blur)).rgb * 0.16;

        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 3.4);
        float strength = wet * mix(0.24, 1.0, fres) * 1.05;
        // puddles get a touch of crispness & pull the scene's colours harder
        strength *= mix(0.72, 1.15, puddle);
        // subtle vertical streak smear in puddles (wet sheen)
        vec3 tint = mix(vec3(0.6, 0.74, 0.82), vec3(0.94, 0.96, 0.97), puddle);
        // shock ring glow: warm ember or cyan under victory
        vec3 ringCol = mix(vec3(1.2, 0.62, 0.26), vec3(0.7, 1.8, 1.9), uVictory);
        refl += ringCol * ringGlow * 0.55 * (0.4 + 0.6 * puddle);

        float dist = length(cameraPosition - vWorld);
        float fogF = exp(-uFogDensity * uFogDensity * dist * dist);
        vec3 col = refl * tint * strength * fogF * uStrength;
        // hotspot glint from the northern eclipse direction
        float glint = pow(max(0.0, 1.0 - abs(xz.x) * 0.035), 4.0) * puddle * 0.05;
        col += vec3(1.0, 0.55, 0.28) * glint * fogF;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const reflMesh = new THREE.Mesh(groundGeo, reflMat);
  reflMesh.name = 'PlazaWetReflection';
  reflMesh.renderOrder = 2;
  reflMesh.frustumCulled = false;
  group.add(reflMesh);

  // ── Broken rim: jagged slab chunks hanging over the abyss ────────────────
  {
    const rng = mulberry32(4242);
    const parts = [];
    const N = 46;
    const cols = [0x9aa09a, 0x848c8a, 0xa4a69e, 0x747c7a, 0x8c948f, 0x6a7272];
    for (let i = 0; i < N; i++) {
      if (rng() < 0.18) continue; // gaps where the slab has fallen away
      const a = (i / N) * TAU + (rng() - 0.5) * 0.09;
      const len = 2.2 + rng() * 3.8;
      const wid = 1.2 + rng() * 2.6;
      const thick = 0.35 + rng() * 0.65;
      const rad = 41.2 + rng() * 1.6;
      const x = Math.sin(a) * rad, z = -Math.cos(a) * rad;
      // tangent orientation
      let g = tiledBox(wid, thick, len, 6, 6);
      g = xf(g, 0, 0, 0, (rng() - 0.5) * 0.35, a, (rng() - 0.5) * 0.42);
      g = xf(g, x, -thick * 0.35 + (rng() - 0.5) * 0.35, z, 0, 0, 0);
      parts.push({ geo: g, color: cols[Math.floor(rng() * cols.length)] });
      // occasional rebar sticking out
      if (rng() < 0.35) {
        const r = new THREE.CylinderGeometry(0.035, 0.025, 1.2 + rng() * 1.6, 5).toNonIndexed();
        r.rotateZ((rng() - 0.5) * 1.6); r.rotateX((rng() - 0.5) * 0.8);
        r.translate(x + Math.sin(a + 1.57) * (rng() - 0.5) * 2, -0.15 + rng() * 0.3, z + Math.cos(a + 1.57) * (rng() - 0.5) * 2);
        parts.push({ geo: r, color: 0x2a2723 });
      }
    }
    const rimGeo = mergeParts(parts);
    const rimMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.82, metalness: 0.02, vertexColors: true, color: 0xffffff });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.name = 'RimRubble';
    rim.receiveShadow = true; rim.castShadow = true;
    group.add(rim);
    parts.forEach((p) => p.geo.dispose());
  }

  // ── Planar reflection pass ───────────────────────────────────────────────
  const savedVis = [];
  function renderReflection(scene, camera, hideList) {
    if (!camera || !camera.isPerspectiveCamera) return;
    if (camera.position.y < 0.08) return;
    camera.updateMatrixWorld();
    // Reflected virtual camera (plane y=0, normal +Y) — same construction as THREE.Reflector
    rot.extractRotation(camera.matrixWorld);
    pA.setFromMatrixPosition(camera.matrixWorld);
    pB.set(0, 0, -1).applyMatrix4(rot).add(pA); // look-at target
    pC.set(pA.x, -pA.y, pA.z);
    pD.set(pB.x, -pB.y, pB.z);
    reflectCam.position.copy(pC);
    reflectCam.up.set(0, 1, 0).applyMatrix4(rot);
    reflectCam.up.y *= -1;
    reflectCam.lookAt(pD);
    if (camera.isPerspectiveCamera) {
      reflectCam.fov = camera.fov; reflectCam.aspect = camera.aspect;
      reflectCam.near = camera.near; reflectCam.far = camera.far;
      reflectCam.zoom = camera.zoom;
    }
    reflectCam.updateMatrixWorld();
    reflectCam.projectionMatrix.copy(camera.projectionMatrix);
    if (camera.isPerspectiveCamera) {
      reflectCam.projectionMatrix.elements[8] *= -1;
      reflectCam.projectionMatrix.elements[12] *= -1;
    }
    reflectCam.projectionMatrixInverse.copy(reflectCam.projectionMatrix).invert();
    textureMatrix.copy(bias).multiply(reflectCam.projectionMatrix).multiply(reflectCam.matrixWorldInverse);

    const prevRT = renderer.getRenderTarget();
    const prevActiveCubeFace = renderer.getActiveCubeFace ? renderer.getActiveCubeFace() : undefined;
    const prevActiveMipmapLevel = renderer.getActiveMipmapLevel ? renderer.getActiveMipmapLevel() : undefined;
    const prevXr = renderer.xr ? renderer.xr.enabled : false;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevAutoClear = renderer.autoClear;
    const prevClearColor = new THREE.Color(); renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    savedVis.length = 0;
    for (let i = 0; i < hideList.length; i++) {
      const o = hideList[i];
      savedVis.push(o.visible);
      o.visible = false;
    }
    if (renderer.xr) renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setClearColor(0x03080b, 1);
    renderer.setRenderTarget(rt);
    if (renderer.state && renderer.state.buffers && renderer.state.buffers.depth) renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, reflectCam);
    renderer.setRenderTarget(prevRT, prevActiveCubeFace, prevActiveMipmapLevel);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.autoClear = prevAutoClear;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    if (renderer.xr) renderer.xr.enabled = prevXr;
    for (let i = 0; i < hideList.length; i++) hideList[i].visible = savedVis[i];
  }

  // ── API ──────────────────────────────────────────────────────────────────
  const state = { fogDensity: 0.0062, time: 0, boss: 0, victory: 0 };
  let rippleSlot = 0;

  return {
    group,
    mesh: groundMesh,
    reflMesh,
    material: groundMat,
    reflectionUniforms: reflUniforms,
    renderReflection,
    addRipple(x, z, time, strength = 1) {
      const slot = rippleSlot % 3; rippleSlot++;
      reflUniforms.uRipples.value[slot].set(x, z, time, strength);
    },
    update(dt, simTime, { fogDensity = 0.0062, boss = 0, victory = 0 } = {}) {
      state.time = simTime; state.fogDensity = fogDensity; state.boss = boss; state.victory = victory;
      reflUniforms.uTime.value = simTime;
      reflUniforms.uFogDensity.value = fogDensity;
      reflUniforms.uBoss.value = boss;
      reflUniforms.uVictory.value = victory;
      // fissures breathe: slower embers, flare with boss, calm bright in victory
      const breathe = 0.86 + 0.14 * Math.sin(simTime * 1.15) + 0.07 * Math.sin(simTime * 3.7 + 1.3);
      groundMat.emissiveIntensity = 0.85 * breathe + boss * 0.9 + victory * 0.45;
      reflUniforms.uStrength.value = 1.75 + victory * 0.1;
    },
    resize(w, h) {
      const pr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
      rtW = Math.max(384, Math.min(1280, Math.round(w * pr * 0.48)));
      rtH = Math.max(240, Math.min(800, Math.round(h * pr * 0.48)));
      rt.setSize(rtW, rtH);
    },
    dispose() {
      rt.dispose();
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material !== groundMat) o.material.dispose();
      });
      groundMat.dispose();
      scene.remove(group);
    },
  };
}

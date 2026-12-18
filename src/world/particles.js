// KOMA — world/particles.js
// Atmosphere: GPU-animated embers & ash, pooled bright burst particles, drifting glassy
// memory shards, floating debris, and soft ground-hugging fog sheets.

import * as THREE from 'three';
import { mulberry32, TAU, createShardMaterial, hdr } from './common.js';
import { makeMistTexture } from './textures.js';

export function createParticles({ scene, camera, renderer, mistTextures }) {
  const group = new THREE.Group();
  group.name = 'KomaAtmosphere';
  scene.add(group);
  const noReflect = [];
  const rng = mulberry32(8080);
  const size0 = renderer.getDrawingBufferSize ? renderer.getDrawingBufferSize(new THREE.Vector2()) : new THREE.Vector2(1440, 900);
  let viewportH = size0.y;

  const FOG_GLSL = /* glsl */`
    float komaFog(float dist, float density) { return exp(-density * density * dist * dist); }
  `;

  // ── 1. Embers (GPU animated points) ──────────────────────────────────────
  {
    const N = 760;
    const seeds = new Float32Array(N * 4), colors = new Float32Array(N * 3), sizes = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let x, z, y, kind;
      const r = rng();
      if (r < 0.46) { // monolith plume
        x = (rng() - 0.5) * 30; z = -30 - rng() * 26; y = rng() * 38; y = y * 0.3 + rng() * 6; // concentrate low
      } else if (r < 0.76) { // arena air
        const a = rng() * TAU, rr = Math.sqrt(rng()) * 36;
        x = Math.sin(a) * rr; z = Math.cos(a) * rr; y = rng() * 14;
      } else { // rim updraft
        const a = rng() * TAU, rr = 33 + rng() * 10;
        x = Math.sin(a) * rr; z = Math.cos(a) * rr; y = rng() * 20;
      }
      seeds[i * 4] = x; seeds[i * 4 + 1] = z; seeds[i * 4 + 2] = y; seeds[i * 4 + 3] = rng();
      const warm = rng();
      if (warm < 0.78) {
        const k = 0.6 + rng() * 0.9;
        colors[i * 3] = 1.55 * k; colors[i * 3 + 1] = (0.46 + rng() * 0.3) * k; colors[i * 3 + 2] = (0.12 + rng() * 0.1) * k;
      } else {
        const k = 0.6 + rng() * 0.6;
        colors[i * 3] = 0.75 * k; colors[i * 3 + 1] = 0.8 * k; colors[i * 3 + 2] = 0.86 * k;
      }
      sizes[i] = 0.055 + Math.pow(rng(), 2) * 0.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10, -28), 100);
    const mat = new THREE.ShaderMaterial({
      name: 'KomaEmbers', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uViewportH: { value: viewportH }, uBoss: { value: 0 }, uVictory: { value: 0 }, uFogDensity: { value: 0.0062 }, uWind: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec4 aSeed; attribute vec3 aColor; attribute float aSize;
        uniform float uTime, uViewportH, uBoss, uVictory, uFogDensity;
        varying vec3 vColor; varying float vTw; varying float vFade;
        float komaFog(float dist, float density) { return exp(-density * density * dist * dist); }
        void main() {
          float t = uTime;
          float sp = (0.35 + aSeed.w * 0.75) * (1.0 + uBoss * 0.75);
          float range = 34.0;
          float yy = mod(aSeed.z + t * sp, range);
          float ang = t * (0.08 + aSeed.w * 0.1) + aSeed.w * 40.0;
          vec3 p = vec3(
            aSeed.x + sin(ang + yy * 0.31) * (1.1 + yy * 0.06) + sin(yy * 0.19 + aSeed.w * 13.0) * 1.4,
            yy + 0.15,
            aSeed.y + cos(ang * 0.83 + yy * 0.27) * (1.1 + yy * 0.05)
          );
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(-mv.z, 0.5);
          gl_PointSize = clamp(aSize * projectionMatrix[1][1] * uViewportH * 0.5 / dist, 0.7, 46.0);
          float tw = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(t * (1.3 + aSeed.w * 2.8) + aSeed.w * 77.0), 2.0);
          vTw = tw;
          vec3 c = aColor;
          vec3 gold = vec3(1.0, 1.3, 1.25) * (c.r + c.g + c.b) * 0.55;
          vColor = mix(c, gold, uVictory * 0.8) * (1.0 + uBoss * 0.35);
          vFade = komaFog(dist, uFogDensity) * smoothstep(0.4, 2.2, dist);
        }`,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec3 vColor; varying float vTw; varying float vFade;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.04, d);
          a = pow(a, 1.9);
          gl_FragColor = vec4(vColor * a * vTw * vFade, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 9;
    pts.name = 'Embers';
    group.add(pts);
    noReflect.push(pts);
    group.userData.emberMat = mat;
  }

  // ── 2. Ash / soot flakes (falling, cooler, soft) ─────────────────────────
  {
    const N = 420;
    const seeds = new Float32Array(N * 4), colors = new Float32Array(N * 3), sizes = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = rng() * TAU, rr = Math.sqrt(rng()) * 44;
      seeds[i * 4] = Math.sin(a) * rr; seeds[i * 4 + 1] = Math.cos(a) * rr; seeds[i * 4 + 2] = rng() * 26; seeds[i * 4 + 3] = rng();
      const g = 0.2 + rng() * 0.25;
      colors[i * 3] = g * 0.86; colors[i * 3 + 1] = g * 0.95; colors[i * 3 + 2] = g * 1.0;
      sizes[i] = 0.07 + rng() * 0.17;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const mat = new THREE.ShaderMaterial({
      name: 'KomaAsh', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uViewportH: { value: viewportH }, uVictory: { value: 0 }, uFogDensity: { value: 0.0062 } },
      vertexShader: /* glsl */`
        attribute vec4 aSeed; attribute vec3 aColor; attribute float aSize;
        uniform float uTime, uViewportH, uVictory, uFogDensity;
        varying vec3 vColor; varying float vFade; varying float vRot;
        void main() {
          float t = uTime;
          float range = 24.0;
          float yy = range - mod(aSeed.z + t * (0.28 + aSeed.w * 0.36), range);
          float sw = sin(t * (0.3 + aSeed.w * 0.4) + aSeed.w * 30.0) * (0.8 + aSeed.w);
          vec3 p = vec3(aSeed.x + sw + sin(yy * 0.4 + aSeed.w * 8.0) * 1.2, yy + 0.2, aSeed.y + cos(t * (0.24 + aSeed.w * 0.3) + aSeed.w * 21.0) * 1.1);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(-mv.z, 0.5);
          gl_PointSize = clamp(aSize * projectionMatrix[1][1] * uViewportH * 0.5 / dist, 0.8, 26.0);
          vRot = aSeed.w * 6.0 + t * (0.3 + aSeed.w * 0.8);
          vColor = mix(aColor, vec3(1.0, 0.85, 0.62) * 1.35, uVictory * 0.7);
          vFade = exp(-uFogDensity * uFogDensity * dist * dist) * smoothstep(0.5, 2.5, dist);
        }`,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec3 vColor; varying float vFade; varying float vRot;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float s = sin(vRot), co = cos(vRot);
          c = mat2(co, -s, s, co) * c;
          c.x *= 1.9;
          float d = length(c);
          float a = smoothstep(0.5, 0.08, d) * (0.5 + 0.5 * sin(c.x * 20.0 + vRot));
          a = max(a, 0.0) * 0.6;
          gl_FragColor = vec4(vColor * a * vFade, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 8;
    pts.name = 'Ash';
    group.add(pts);
    noReflect.push(pts);
    group.userData.ashMat = mat;
  }

  // ── 3. Burst particles (pooled CPU system for anchor pulses / boss flare) ──
  const BMAX = 360;
  const bPos = new Float32Array(BMAX * 3), bCol = new Float32Array(BMAX * 3), bLife = new Float32Array(BMAX);
  const bVel = new Float32Array(BMAX * 3), bLifeMax = new Float32Array(BMAX), bBaseCol = new Float32Array(BMAX * 3);
  let bHead = 0;
  {
    for (let i = 0; i < BMAX; i++) { bPos[i * 3 + 1] = -999; bLife[i] = 0; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(bPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(bCol, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLife', new THREE.BufferAttribute(bLife, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), 120);
    const mat = new THREE.ShaderMaterial({
      name: 'KomaBurst', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uViewportH: { value: viewportH } },
      vertexShader: /* glsl */`
        attribute vec3 aColor; attribute float aLife;
        uniform float uViewportH;
        varying vec3 vColor; varying float vLife;
        void main() {
          vColor = aColor; vLife = aLife;
          vec4 mv = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(-mv.z, 0.5);
          gl_PointSize = clamp((0.10 + 0.24 * aLife) * projectionMatrix[1][1] * uViewportH * 0.5 / dist, 0.0, 44.0) * step(0.001, aLife);
          if (aLife <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec3 vColor; varying float vLife;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.03, d);
          a = pow(a, 1.7);
          gl_FragColor = vec4(vColor * a * (0.25 + vLife * 1.4), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false; pts.renderOrder = 11; pts.name = 'Bursts';
    group.add(pts);
    noReflect.push(pts);
    group.userData.burst = { geo, mat, pts };
  }
  function burst(pos, color = [2.4, 0.9, 0.3], count = 40, speed = 6, spread = 0.8) {
    for (let k = 0; k < count; k++) {
      const i = bHead; bHead = (bHead + 1) % BMAX;
      const a = rng() * TAU, el = (rng() - 0.25) * Math.PI, sp = speed * (0.25 + rng() * 0.95);
      bPos[i * 3] = pos.x + (rng() - 0.5) * spread;
      bPos[i * 3 + 1] = pos.y + (rng() - 0.5) * spread;
      bPos[i * 3 + 2] = pos.z + (rng() - 0.5) * spread;
      bVel[i * 3] = Math.sin(a) * Math.cos(el) * sp;
      bVel[i * 3 + 1] = Math.abs(Math.sin(el)) * sp * 0.9 + 0.6;
      bVel[i * 3 + 2] = Math.cos(a) * Math.cos(el) * sp;
      bLifeMax[i] = 0.55 + rng() * 0.95;
      bLife[i] = 1.0;
      const k2 = 0.6 + rng() * 0.8;
      bBaseCol[i * 3] = color[0] * k2; bBaseCol[i * 3 + 1] = color[1] * k2; bBaseCol[i * 3 + 2] = color[2] * k2;
      bCol[i * 3] = bBaseCol[i * 3]; bCol[i * 3 + 1] = bBaseCol[i * 3 + 1]; bCol[i * 3 + 2] = bBaseCol[i * 3 + 2];
    }
  }

  // ── 4. Drifting glassy memory shards (instanced, additive fresnel) ───────
  const shardMat = createShardMaterial({ tintColor: [0.95, 0.92, 0.82], intensity: 0.6, additive: true, withFog: false });
  const SH_N = 58;
  const shGeo = (() => {
    // octahedral splinter
    const g = new THREE.OctahedronGeometry(1, 0);
    g.scale(0.34, 1.0, 0.2);
    return g;
  })();
  const shMesh = new THREE.InstancedMesh(shGeo, shardMat.material, SH_N);
  shMesh.frustumCulled = false; shMesh.name = 'MemoryShards'; shMesh.renderOrder = 7;
  const shData = [];
  {
    const cols = [[0.72, 0.86, 0.9], [0.95, 0.86, 0.66], [0.85, 0.5, 0.28], [0.6, 0.9, 0.88], [1.0, 0.96, 0.86], [0.5, 0.62, 0.72]];
    for (let i = 0; i < SH_N; i++) {
      let cx, cz, cy;
      if (rng() < 0.35) { cx = (rng() - 0.5) * 20; cz = -40 + (rng() - 0.5) * 18; cy = 3 + rng() * 32; }
      else { const a = rng() * TAU, rr = 5 + Math.sqrt(rng()) * 34; cx = Math.sin(a) * rr; cz = Math.cos(a) * rr; cy = 2.2 + rng() * 13; }
      shData.push({ cx, cz, cy, orbitR: 0.6 + rng() * 2.2, orbitSpeed: (0.05 + rng() * 0.16) * (rng() > 0.5 ? 1 : -1), phase: rng() * TAU, bob: 0.4 + rng() * 1.3, bobSpeed: 0.2 + rng() * 0.45, scale: 0.14 + Math.pow(rng(), 1.6) * 0.6, rot: rng() * TAU, rotSpeed: (rng() - 0.5) * 0.7, tilt: rng() * TAU });
      const c = cols[Math.floor(rng() * cols.length)];
      shMesh.setColorAt(i, new THREE.Color().setRGB(c[0], c[1], c[2]));
    }
    shMesh.instanceColor.needsUpdate = true;
  }
  group.add(shMesh);
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();

  // ── 5. Floating debris (instanced dark rocks, slow tumble) ───────────────
  const DEB_N = 46;
  const debGeo = new THREE.DodecahedronGeometry(1, 0);
  const debMat = new THREE.MeshStandardMaterial({ color: 0x4b5052, roughness: 0.8, metalness: 0.12, map: null });
  const debMesh = new THREE.InstancedMesh(debGeo, debMat, DEB_N);
  debMesh.frustumCulled = false; debMesh.castShadow = false; debMesh.name = 'FloatingDebris';
  const debData = [];
  for (let i = 0; i < DEB_N; i++) {
    let a, rr, cy;
    if (rng() < 0.4) { a = rng() * TAU; rr = 34 + rng() * 26; cy = 3 + rng() * 26; }
    else { a = rng() * TAU; rr = 39 + rng() * 46; cy = 5 + rng() * 38; }
    debData.push({ x: Math.sin(a) * rr, y: cy, z: Math.cos(a) * rr - 8, s: 0.22 + Math.pow(rng(), 1.7) * 1.5, bob: 0.6 + rng() * 2.0, bs: 0.2 + rng() * 0.4, ph: rng() * TAU, rx: rng() * TAU, ry: rng() * TAU, rz: rng() * TAU, vx: (rng() - 0.5) * 0.35, vy: (rng() - 0.5) * 0.3, sx: 0.6 + rng() * 0.8, sy: 0.6 + rng() * 0.8 });
  }
  group.add(debMesh);

  // ── 6. Ground-hugging fog sheets ─────────────────────────────────────────
  const fogSheets = [];
  {
    const defs = [
      { x: 0, z: -27, y: 0.9, size: 40, tex: 0, op: 0.3, rot: 0.3, spin: 0.012 },
      { x: -20, z: -6, y: 0.7, size: 30, tex: 1, op: 0.26, rot: 1.2, spin: -0.014 },
      { x: 22, z: 2, y: 0.75, size: 30, tex: 2, op: 0.24, rot: 2.2, spin: 0.01 },
      { x: 0, z: 18, y: 0.6, size: 34, tex: 0, op: 0.16, rot: 0.9, spin: 0.008 },
      { x: -28, z: 18, y: 1.1, size: 28, tex: 1, op: 0.22, rot: 3.0, spin: -0.01 },
      { x: 30, z: 22, y: 1.0, size: 28, tex: 2, op: 0.2, rot: 4.2, spin: 0.012 },
      { x: 0, z: -39, y: 2.4, size: 46, tex: 0, op: 0.3, rot: 1.8, spin: 0.01 },
      { x: 0, z: -29, y: 3.4, size: 34, tex: 2, op: 0.14, rot: 0.4, spin: -0.006 },
    ];
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const mat = new THREE.MeshBasicMaterial({
        map: mistTextures[d.tex % mistTextures.length], transparent: true, opacity: d.op * 0.55, color: 0x93b0b6,
        depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide, fog: false, toneMapped: true,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.size, d.size), mat);
      mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = d.rot;
      mesh.position.set(d.x, d.y, d.z);
      mesh.renderOrder = 6;
      mesh.name = 'FogSheet' + i;
      group.add(mesh);
      noReflect.push(mesh);
      fogSheets.push({ mesh, mat, def: d });
    }
  }

  let simTime = 0;
  const fogDensity = 0.0062;

  function update(dt, time, { boss = 0, victory = 0, combat = 0, fog = 0.0062, paused = false } = {}) {
    simTime = time;
    group.userData.emberMat.uniforms.uTime.value = time;
    group.userData.emberMat.uniforms.uBoss.value = boss;
    group.userData.emberMat.uniforms.uVictory.value = victory;
    group.userData.emberMat.uniforms.uFogDensity.value = fog;
    group.userData.ashMat.uniforms.uTime.value = time;
    group.userData.ashMat.uniforms.uVictory.value = victory;
    group.userData.ashMat.uniforms.uFogDensity.value = fog;
    shardMat.uniforms.uTime.value = time;
    shardMat.uniforms.uVictory.value = victory;
    shardMat.uniforms.uBoss.value = boss;
    shardMat.uniforms.uIntensity.value = 0.6 + victory * 0.45 + boss * 0.14;

    // bursts integration
    for (let i = 0; i < BMAX; i++) {
      if (bLife[i] > 0.0001) {
        const k = 1 - Math.exp(-dt * 2.8);
        bVel[i * 3] *= (1 - k * 0.5); bVel[i * 3 + 2] *= (1 - k * 0.5);
        bVel[i * 3 + 1] -= 2.4 * dt;
        bPos[i * 3] += bVel[i * 3] * dt;
        bPos[i * 3 + 1] += bVel[i * 3 + 1] * dt;
        bPos[i * 3 + 2] += bVel[i * 3 + 2] * dt;
        bLife[i] -= dt / bLifeMax[i];
        if (bLife[i] < 0) bLife[i] = 0;
        const l = bLife[i];
        bCol[i * 3] = bBaseCol[i * 3] * (0.4 + l * 0.9);
        bCol[i * 3 + 1] = bBaseCol[i * 3 + 1] * (0.4 + l * 0.9);
        bCol[i * 3 + 2] = bBaseCol[i * 3 + 2] * (0.4 + l * 0.9);
      } else if (bPos[i * 3 + 1] > -900) {
        bPos[i * 3 + 1] = -999; bCol[i * 3] = bCol[i * 3 + 1] = bCol[i * 3 + 2] = 0;
      }
    }
    const B = group.userData.burst;
    B.geo.attributes.position.needsUpdate = true;
    B.geo.attributes.aColor.needsUpdate = true;
    B.geo.attributes.aLife.needsUpdate = true;

    // memory shards orbit
    for (let i = 0; i < SH_N; i++) {
      const s = shData[i];
      const a = s.phase + time * s.orbitSpeed;
      _p.set(s.cx + Math.sin(a) * s.orbitR, s.cy + Math.sin(time * s.bobSpeed + s.phase) * s.bob, s.cz + Math.cos(a) * s.orbitR);
      _e.set(s.tilt + time * s.rotSpeed * 0.6, s.rot + time * s.rotSpeed, s.tilt * 0.7 + time * s.rotSpeed * 0.4);
      _q.setFromEuler(_e);
      const sc = s.scale * (1 + 0.12 * Math.sin(time * 0.8 + s.phase));
      _s.set(sc, sc * 1.7, sc);
      _m.compose(_p, _q, _s);
      shMesh.setMatrixAt(i, _m);
    }
    shMesh.instanceMatrix.needsUpdate = true;

    // floating debris
    for (let i = 0; i < DEB_N; i++) {
      const d = debData[i];
      _p.set(d.x + Math.sin(time * 0.07 + d.ph) * 1.4, d.y + Math.sin(time * d.bs + d.ph) * d.bob, d.z + Math.cos(time * 0.06 + d.ph) * 1.4);
      _e.set(d.rx + time * d.vx, d.ry + time * d.vy, d.rz + time * d.vx * 0.6);
      _q.setFromEuler(_e);
      _s.set(d.s * d.sx, d.s * d.sy, d.s * d.sx);
      _m.compose(_p, _q, _s);
      debMesh.setMatrixAt(i, _m);
    }
    debMesh.instanceMatrix.needsUpdate = true;

    // fog sheets drift
    for (const f of fogSheets) {
      f.mesh.rotation.z += f.def.spin * dt * (paused ? 0 : 1);
      const drift = Math.sin(time * 0.11 + f.def.rot) * 1.6;
      f.mesh.position.x = f.def.x + drift;
      f.mesh.position.z = f.def.z + Math.cos(time * 0.09 + f.def.rot) * 1.2;
      f.mat.opacity = f.def.op * 0.55 * (0.82 + 0.18 * Math.sin(time * 0.27 + f.def.rot * 2.0)) * (1 + victory * 0.25);
    }
  }

  return {
    group,
    noReflect,
    burst,
    update,
    resize(w, h) {
      const pr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
      viewportH = Math.round(h * pr);
      group.userData.emberMat.uniforms.uViewportH.value = viewportH;
      group.userData.ashMat.uniforms.uViewportH.value = viewportH;
      group.userData.burst.mat.uniforms.uViewportH.value = viewportH;
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) {
            if (!m) continue;
            for (const k of Object.keys(m)) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
            m.dispose();
          }
        }
      });
      scene.remove(group);
    },
  };
}

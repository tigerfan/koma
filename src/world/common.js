// KOMA — world/common.js
// Geometry / material / glow helpers shared by the world builders.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export { mulberry32, lerp, clamp01, smoothstep, TAU } from './textures.js';

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

// Transform a geometry in place and return it (cheap fluent helper).
export function xf(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _m4.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
  geo.applyMatrix4(_m4);
  return geo;
}

// Give geometry a flat vertex color (creates attribute if missing) and strip anything exotic.
export function tint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  }
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  // keep only the attributes mergeGeometries needs
  for (const k of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  }
  return g;
}

// Merge [{geo, color}] or [geo] (already tinted) → single non-indexed geometry with color attr.
export function mergeParts(parts) {
  const geos = [];
  for (const p of parts) {
    if (!p) continue;
    if (p.isBufferGeometry) geos.push(tint(p, 0xffffff));
    else if (p.geo) geos.push(tint(p.geo, p.color ?? 0xffffff));
  }
  if (!geos.length) return new THREE.BufferGeometry();
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

// Box geometry with per-face world-scaled UVs (u,v in "tiles" — texture repeat handles wrapping)
export function tiledBox(w, h, d, tileW = 12, tileH = 24, { taperX = 1, taperZ = 1, skewX = 0, skewZ = 0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1).toNonIndexed();
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ty = (y + h / 2) / h; // 0 bottom → 1 top
    if (y > h / 2 - 1e-4) { // top face: taper
      pos.setXYZ(i, x * taperX + skewX * (ty - 0.5) * 2, y, z * taperZ + skewZ * (ty - 0.5) * 2);
    } else {
      pos.setXYZ(i, x + skewX * (ty - 0.5) * 2, y, z + skewZ * (ty - 0.5) * 2);
    }
  }
  // Rebuild UVs by face using normals (after taper normals are stale → recompute)
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i)), nz = Math.abs(nrm.getZ(i));
    if (ny > 0.6) {
      uv.setXY(i, x / tileW, z / tileH);
    } else if (nx > nz) {
      uv.setXY(i, z / tileW, (y + h / 2) / tileH);
    } else {
      uv.setXY(i, x / tileW, (y + h / 2) / tileH);
    }
  }
  g.attributes.uv.needsUpdate = true;
  return g;
}

// Faceted "shard" geometry: irregular tapered prism (good for basalt spires, crystals, rocks)
// base at y=0, tip at y=height. Uses flat normals.
export function shardGeometry({ radius = 1, height = 6, sides = 6, tipOffset = [0, 0], rings = 3, jag = 0.28, seed = 1, taperPow = 0.8, twist = 0.4 } = {}) {
  const rnd = (() => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const rows = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const h = height * t;
    const rad = radius * Math.pow(Math.max(0, 1 - t), taperPow) + (r === 0 ? 0.02 : 0.0);
    const row = [];
    const twistA = twist * t;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + twistA + (rng_() - 0.5) * jag * 0.7;
      const rr = rad * (1 + (rng_() - 0.5) * jag) * (r === rings ? 0.55 : 1);
      row.push([Math.sin(a) * rr + tipOffset[0] * t, h + (r > 0 && r < rings ? (rng_() - 0.5) * height * 0.07 : 0), Math.cos(a) * rr + tipOffset[1] * t]);
    }
    rows.push(row);
  }
  // deterministic rng inside
  function rng_() { return rnd(); }
  const verts = [];
  const pushTri = (a, b, c) => { verts.push(...a, ...b, ...c); };
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const a = rows[r][s], b = rows[r][(s + 1) % sides], c = rows[r + 1][s], d = rows[r + 1][(s + 1) % sides];
      pushTri(a, b, d);
      pushTri(a, d, c);
      // bottom occasionally omitted
    }
  }
  // tip fan
  const tip = [tipOffset[0], height, tipOffset[1]];
  for (let s = 0; s < sides; s++) pushTri(rows[rings - 1][s], rows[rings - 1][(s + 1) % sides], tip);
  // bottom cap
  for (let s = 1; s < sides - 1; s++) pushTri(rows[0][0], rows[0][s + 1], rows[0][s]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(verts), 3));
  g.computeVertexNormals();
  return g;
}

// Tube along a list of points (for roots, cables, branches, rebar). Simple rings, no tangents from curve.
export function tubeAlong(points, radius = 0.1, radialSeg = 5, { radiusEnd = radius, closed = false } = {}) {
  const pts = points.map((p) => (p.isVector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2])));
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', 0.5);
  const segs = Math.max(6, pts.length * 7);
  const frames = curve.computeFrenetFrames(segs, closed);
  const pos = [], uv = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = curve.getPointAt(t);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = radius + (radiusEnd - radius) * t;
    for (let j = 0; j < radialSeg; j++) {
      const a = (j / radialSeg) * Math.PI * 2;
      const nx = Math.cos(a) * N.x + Math.sin(a) * B.x;
      const ny = Math.cos(a) * N.y + Math.sin(a) * B.y;
      const nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
      pos.push(c.x + nx * r, c.y + ny * r, c.z + nz * r);
      uv.push(t * 4, j / radialSeg);
    }
  }
  const idx = [];
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radialSeg; j++) {
      const a = i * radialSeg + j, b = i * radialSeg + ((j + 1) % radialSeg);
      const c = (i + 1) * radialSeg + j, d = (i + 1) * radialSeg + ((j + 1) % radialSeg);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A cylinder between two points (rebar, struts, arms).
export function strut(p1, p2, r1, r2 = r1, seg = 6) {
  const a = p1.isVector3 ? p1 : new THREE.Vector3(...p1);
  const b = p2.isVector3 ? p2 : new THREE.Vector3(...p2);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r2, r1, len, seg, 1, false).toNonIndexed();
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(_q);
  g.translate(a.x, a.y, a.z);
  return g;
}

export function planeQuad(w, h, uv = [0, 0, 1, 1]) {
  const g = new THREE.PlaneGeometry(w, h).toNonIndexed();
  const uvAttr = g.attributes.uv;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uv[0] + uvAttr.getX(i) * (uv[2] - uv[0]), uv[1] + uvAttr.getY(i) * (uv[3] - uv[1]));
  }
  return g;
}

// ─────────────────────────────────────────────────────────────────────────────
// HDR colour shorthand: linear rgb triple → THREE.Color
// ─────────────────────────────────────────────────────────────────────────────
export function hdr(r, g, b) { return new THREE.Color().setRGB(r, g, b); }

// ─────────────────────────────────────────────────────────────────────────────
// Billboard glow field — one draw call for every point-glow in the world.
// items: [{ x,y,z, size, color:[r,g,b] (HDR linear), flicker=0, phase=0, speed=1 }]
// ─────────────────────────────────────────────────────────────────────────────
export function createGlowField(items) {
  const n = items.length;
  const base = new THREE.PlaneGeometry(1, 1).toNonIndexed();
  const p = base.attributes.position, uv = base.attributes.uv;
  const pos = new Float32Array(n * 4 * 3), uvs = new Float32Array(n * 4 * 2);
  const centers = new Float32Array(n * 4 * 3), cols = new Float32Array(n * 4 * 3);
  const params = new Float32Array(n * 4 * 4);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    for (let v = 0; v < 4; v++) {
      const o = i * 4 + v;
      pos[o * 3] = p.getX(v); pos[o * 3 + 1] = p.getY(v); pos[o * 3 + 2] = 0;
      uvs[o * 2] = uv.getX(v); uvs[o * 2 + 1] = uv.getY(v);
      centers[o * 3] = it.x; centers[o * 3 + 1] = it.y; centers[o * 3 + 2] = it.z;
      cols[o * 3] = it.color[0]; cols[o * 3 + 1] = it.color[1]; cols[o * 3 + 2] = it.color[2];
      params[o * 4] = it.size; params[o * 4 + 1] = it.flicker || 0;
      params[o * 4 + 2] = it.phase || 0; params[o * 4 + 3] = it.speed || 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
  geo.setAttribute('aParams', new THREE.BufferAttribute(params, 4));
  const idx = [];
  for (let i = 0; i < n; i++) { const b = i * 4; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    name: 'KomaGlowField',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uGlow: { value: null }, uIntensity: { value: 1 }, uVictory: { value: 0 }, uBoss: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec3 aCenter; attribute vec3 aColor; attribute vec4 aParams;
      uniform float uTime; uniform float uIntensity;
      varying vec2 vUv; varying vec3 vColor;
      void main() {
        vec4 mv = viewMatrix * vec4(aCenter, 1.0);
        mv.xy += position.xy * aParams.x;
        gl_Position = projectionMatrix * mv;
        vUv = uv;
        float ph = aParams.z;
        float fl = 1.0 - aParams.y * (0.5 + 0.5 * sin(uTime * aParams.w + ph) * sin(uTime * 0.37 + ph * 1.7));
        float slow = 0.9 + 0.1 * sin(uTime * 0.6 + ph);
        vColor = aColor * fl * slow * uIntensity;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uGlow; uniform float uVictory;
      varying vec2 vUv; varying vec3 vColor;
      void main() {
        float a = texture2D(uGlow, vUv).a;
        gl_FragColor = vec4(vColor * (1.0 + uVictory * 0.25), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.name = 'GlowField';
  return { mesh, material: mat, uniforms: mat.uniforms };
}

// Flat additive ground decals (lamp pools, headlight spill). One draw call.
// items: [{ x, z, r, color:[r,g,b], rot=0, sx=1, sz=1 }]
export function createGroundPools(items, glowTex) {
  const geos = [];
  for (const it of items) {
    const g = new THREE.PlaneGeometry(2, 2).toNonIndexed();
    g.rotateX(-Math.PI / 2);
    if (it.rot) g.rotateY(it.rot);
    g.scale(it.r * (it.sx || 1), 1, it.r * (it.sz || 1));
    g.translate(it.x, it.y ?? 0.035, it.z);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = it.color[0]; col[i * 3 + 1] = it.color[1]; col[i * 3 + 2] = it.color[2]; }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  const mat = new THREE.MeshBasicMaterial({
    map: glowTex, vertexColors: true, transparent: true, opacity: 1,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true, fog: true,
  });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.renderOrder = 3;
  mesh.name = 'GroundPools';
  return { mesh, material: mat };
}

// Glowing faceted shard material (memory shards, monolith chips, obsidian debris)
export function createShardMaterial({ tintColor = [0.9, 0.8, 0.62], intensity = 1.0, additive = false, side = THREE.FrontSide, withFog = true } = {}) {
  const uniforms = {
    uTint: { value: new THREE.Color().setRGB(tintColor[0], tintColor[1], tintColor[2]) },
    uIntensity: { value: intensity },
    uTime: { value: 0 },
    uVictory: { value: 0 },
    uBoss: { value: 0 },
    uFogColor: { value: new THREE.Color(0x06141a) },
    uFogDensity: { value: 0.0062 },
    uKeyDir: { value: new THREE.Vector3(0.16, 0.55, -0.82) },
    uKeyColor: { value: new THREE.Color(1.0, 0.55, 0.3) },
  };
  const mat = new THREE.ShaderMaterial({
    name: 'KomaShard',
    uniforms, side,
    transparent: additive, depthWrite: !additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vW; varying vec3 vCol; varying float vSeed;
      uniform float uTime;
      void main() {
        vec3 pos = position; vec3 nrm = normal;
        #ifdef USE_INSTANCING
          pos = (instanceMatrix * vec4(pos, 1.0)).xyz;
          nrm = mat3(instanceMatrix) * nrm;
          vCol = instanceColor;
          vSeed = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][1] * 0.73 + instanceMatrix[3][2] * 1.13;
        #else
          vCol = vec3(1.0);
          vSeed = 0.0;
        #endif
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vW = wp.xyz; vN = normalize(mat3(modelMatrix) * nrm);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTint; uniform float uIntensity; uniform float uTime; uniform vec3 uFogColor; uniform float uFogDensity;
      uniform vec3 uKeyDir; uniform vec3 uKeyColor; uniform float uVictory; uniform float uBoss;
      varying vec3 vN; varying vec3 vW; varying vec3 vCol; varying float vSeed;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vW);
        float fres = pow(1.0 - abs(dot(n, v)), 2.6);
        float ndl = max(dot(n, normalize(uKeyDir)), 0.0);
        float ndl2 = max(dot(n, normalize(vec3(0.25, 0.85, 0.45))), 0.0);
        float tw = 0.75 + 0.25 * sin(uTime * (0.8 + fract(vSeed * 3.7)) + vSeed * 21.0);
        vec3 base = vec3(0.012, 0.014, 0.018) + uKeyColor * ndl * 0.11 + vec3(0.03, 0.07, 0.08) * ndl2 * 0.4;
        vec3 glowCol = mix(uTint, vec3(0.55, 1.9, 2.1), uVictory * 0.8);
        vec3 col = base * (0.4 + 0.6 * vCol) + glowCol * vCol * fres * (0.75 + 0.55 * uBoss + 0.4 * uVictory) * uIntensity * tw;
        col += vCol * pow(ndl, 3.0) * 0.25 * uIntensity;
        float d = length(cameraPosition - vW);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
        col = mix(col, uFogColor, fog * ${withFog ? '0.75' : '0.0'});
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { material: mat, uniforms };
}


// Merge all static leaf meshes under a root by material — collapses hundreds of little
// parts (bolts, frames, wheels, wall fragments) into a handful of draw calls.
// Skips instanced meshes, material arrays, transparent materials and meshes flagged noBake.
export function bakeStatic(root, { castShadow = null, receiveShadow = null } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  const toRemove = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    if (o.children.length > 0) return; // keep hierarchy-bearing meshes as-is
    if (o.userData && o.userData.noBake) return;
    if (Array.isArray(o.material)) return;
    const mat = o.material;
    if (!mat || mat.transparent) return;
    const key = mat.uuid;
    let rec = groups.get(key);
    if (!rec) { rec = { material: mat, geos: [], cast: false, receive: false, order: o.renderOrder || 0 }; groups.set(key, rec); }
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (mat.vertexColors) {
      if (!g.attributes.color) {
        const n = g.attributes.position.count;
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      }
    } else if (g.attributes.color) g.deleteAttribute('color');
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (g.index) g = g.toNonIndexed();
    rec.geos.push(g);
    rec.cast = rec.cast || o.castShadow; rec.receive = rec.receive || o.receiveShadow;
    toRemove.push(o);
  });
  for (const rec of groups.values()) {
    if (!rec.geos.length) continue;
    const merged = mergeGeometries(rec.geos, false);
    for (const g of rec.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, rec.material);
    mesh.castShadow = castShadow === null ? rec.cast : castShadow;
    mesh.receiveShadow = receiveShadow === null ? rec.receive : receiveShadow;
    mesh.renderOrder = rec.order;
    mesh.name = 'baked-' + (rec.material.name || 'mat');
    root.add(mesh);
  }
  for (const o of toRemove) o.removeFromParent();
  return root;
}

export function disposeObject(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of Object.keys(m)) {
          const v = m[k];
          if (v && v.isTexture) v.dispose();
        }
        if (m.uniforms) {
          for (const k of Object.keys(m.uniforms)) {
            const v = m.uniforms[k]?.value;
            if (v && v.isTexture) v.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

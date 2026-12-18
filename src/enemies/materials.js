/**
 * KOMA — 清除者 / THE CLEANSERS · procedural materials & shaders
 * ------------------------------------------------------------------
 * Every surface of the enemy roster is generated here: faceted obsidian
 * ("crystal") lit by a warm key, cold teal fill, a rim fresnel and an
 * ember point-light at the creature's core; living magma fractures that
 * branch, pulse and brighten with rage/casts; hit flashes; a noise-driven
 * dissolve that burns at the edge; and the dark ink shroud used for
 * tendrils and cloth (with vertex-shader sway).
 *
 * Additive/emissive materials (ember, gaze eye, boss core, sigil, ground
 * rings, portals) write HDR values (> 1) directly into the linear scene
 * buffer — the lead's post pipeline (ACES + UnrealBloom) turns them into
 * fire. Nothing here assumes a specific renderer; all defaults are tuned
 * for `renderer.toneMapping = ACESFilmicToneMapping` + HDR composer.
 */
import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Noise (value noise + fbm). Compact, no textures, works on WebGL2.   */
/* ------------------------------------------------------------------ */
export const NOISE_GLSL = /* glsl */ `
float kHash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float kNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = kHash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = kHash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = kHash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = kHash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = kHash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = kHash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = kHash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = kHash13(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}
float kFbm3(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * kNoise3(p);
    p = p * 2.03 + vec3(17.3, 9.1, 13.7);
    a *= 0.5;
  }
  return s / 0.875;
}
float kFbm2(vec3 p) {
  return (0.62 * kNoise3(p) + 0.38 * kNoise3(p * 2.07 + vec3(11.0, 5.0, 7.0))) / 0.78;
}
`;

/* ------------------------------------------------------------------ */
/* Shared uniforms: one clock + a consistent dream-world light rig.     */
/* The key is a warm sodium/ember light from high front-left; the fill  */
/* is cold abyssal teal from behind/right; rim terms are additive.     */
/* ------------------------------------------------------------------ */
export function createSharedUniforms() {
  return {
    uTime: { value: 0 },
    uKeyDir: { value: new THREE.Vector3(-0.42, 0.72, 0.56).normalize() },
    uKeyColor: { value: new THREE.Color().setRGB(1.0, 0.62, 0.38) },
    uFillDir: { value: new THREE.Vector3(0.62, 0.22, -0.75).normalize() },
    uFillColor: { value: new THREE.Color().setRGB(0.1, 0.28, 0.36) },
    uRimCool: { value: new THREE.Color().setRGB(0.14, 0.42, 0.56) },
    uRimWarm: { value: new THREE.Color().setRGB(1.1, 0.34, 0.1) },
  };
}

/** Per-creature state uniforms (shared by every material of that creature). */
export function createCreatureUniforms(seed) {
  return {
    uSeed: { value: seed },
    uHit: { value: 0 },
    uDissolve: { value: 0 },
    uHeat: { value: 1 },
    uRage: { value: 0 },
    uCorePos: { value: new THREE.Vector3(0, 2, 0) },
    uCoreInt: { value: 1 },
    uClipY: { value: -1e5 },
    uFocus: { value: 0 },
    uEye: { value: 0.3 },
    uCorePower: { value: 1 },
  };
}

function pick(shared, state, extraKeys = []) {
  const u = {};
  for (const k of ['uTime', 'uKeyDir', 'uKeyColor', 'uFillDir', 'uFillColor', 'uRimCool', 'uRimWarm']) u[k] = shared[k];
  for (const k of ['uSeed', 'uHit', 'uDissolve', 'uHeat', 'uRage', 'uCorePos', 'uCoreInt', 'uClipY', 'uFocus', 'uEye', 'uCorePower']) u[k] = state[k];
  for (const k of extraKeys) u[k] = state[k];
  return u;
}

/* ------------------------------------------------------------------ */
/* OBSIDIAN — living volcanic glass.                                    */
/* Flat derivative normals = sculpted facets; veins = ridged fbm;       */
/* dissolve edge burns; clip plane lets creatures climb out of an ink   */
/* portal; hit flash whites out the whole material.                     */
/* ------------------------------------------------------------------ */
const OBSIDIAN_VERT = /* glsl */ `
uniform float uTime;
uniform float uSway;
uniform vec2 uSwayY;
uniform float uSeed;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;

void main() {
  vLocalPos = position;
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  if (uSway > 0.0) {
    float flex = 1.0 - smoothstep(uSwayY.x, uSwayY.y, position.y);
    flex *= flex;
    float t = uTime;
    wp.x += (sin(t * 1.25 + wp.y * 1.15 + uSeed * 5.0) * 0.68 + sin(t * 2.15 + wp.y * 2.6 + 1.3) * 0.32) * uSway * flex;
    wp.z += (cos(t * 1.05 + wp.y * 1.4 + uSeed * 3.0 + 0.7) * 0.68 + sin(t * 1.8 + wp.y * 2.2) * 0.32) * uSway * flex;
  }
  vWorldPos = wp;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const OBSIDIAN_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uHit, uDissolve, uHeat, uRage, uSeed, uClipY;
uniform float uCrackAmt, uCrackScale, uCrackGain, uSmooth, uSpec, uSpecPow, uRimAmt;
uniform vec3 uKeyDir, uKeyColor, uFillDir, uFillColor, uRimCool, uRimWarm, uCorePos, uBase, uTint;
uniform float uCoreInt;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;
${NOISE_GLSL}

void main() {
  // spawn: rise out of the ink — clip below the portal plane with a molten edge
  if (vWorldPos.y < uClipY) discard;
  float clipEdge = 0.0;
  if (uClipY > -500.0) clipEdge = 1.0 - smoothstep(0.0, 0.5, vWorldPos.y - uClipY);

  // dissolve (death): burn away along a noisy field
  float burn = 0.0;
  if (uDissolve > 0.0001) {
    float dn = kFbm2(vLocalPos * 1.55 + vec3(uSeed * 7.0, uSeed * 3.0, -uTime * 0.22));
    float field = dn * 0.86 + 0.07 + 0.07 * smoothstep(-2.0, 3.0, vLocalPos.y);
    float edge = field - uDissolve * 1.06;
    if (edge < 0.0) discard;
    burn = 1.0 - smoothstep(0.0, 0.11, edge);
  }

  vec3 V = normalize(cameraPosition - vWorldPos);
  // faceted normal from derivatives, flipped to the viewer
  vec3 nf = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
  if (dot(nf, V) < 0.0) nf = -nf;
  vec3 ns = normalize(vWorldNormal);
  vec3 N = normalize(mix(nf, ns, uSmooth));
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);

  vec3 albedo = uBase * uTint;
  vec3 col = vec3(0.0);

  // warm key + crisp facet glint
  float kd = max(dot(N, uKeyDir), 0.0);
  vec3 H = normalize(uKeyDir + V);
  float ks = pow(max(dot(N, H), 0.0), uSpecPow) * uSpec;
  col += albedo * uKeyColor * (0.16 + kd * 1.05);
  col += uKeyColor * ks * 0.3;

  // cold fill / abyss bounce
  float fd = max(dot(N, uFillDir), 0.0) * 0.62 + 0.38 * (0.5 + 0.5 * N.y);
  col += albedo * uFillColor * (fd * 2.6);
  col += vec3(0.009, 0.013, 0.017) * (0.45 + 0.55 * (0.5 + 0.5 * N.y));

  // rim — teal silhouette edge, ember kiss where it turns away
  col += uRimCool * fres * (0.58 * uRimAmt);
  col += uRimWarm * pow(1.0 - ndv, 5.0) * (0.16 * uRimAmt);

  // ember core acts as a local point light on surrounding obsidian
  vec3 Lc = uCorePos - vWorldPos;
  float d2 = dot(Lc, Lc);
  vec3 Lcn = Lc * inversesqrt(max(d2, 0.0001));
  float catt = uCoreInt / (1.0 + d2 * 4.2);
  float cd = max(dot(N, Lcn) * 0.72 + 0.28, 0.0);
  col += vec3(1.0, 0.28, 0.06) * catt * cd * 0.09;
  col += albedo * catt * 0.9;

  // ---- living ember fractures (world-anchored so the flow crosses every limb) ----
  vec3 q = vWorldPos * uCrackScale + vec3(uSeed * 13.7, uSeed * 5.1, uSeed * 9.3);
  float t = uTime;
  float n1 = kFbm3(q + vec3(0.0, t * 0.05, t * 0.02));
  float n2 = kFbm2(q * 2.17 + vec3(3.7, 8.1, -t * 0.06));
  float ridge1 = pow(clamp(1.0 - abs(2.0 * n1 - 1.0), 0.0, 1.0), uCrackGain);
  float ridge2 = pow(clamp(1.0 - abs(2.0 * n2 - 1.0), 0.0, 1.0), uCrackGain * 1.7);
  float maskN = kFbm2(q * 0.32 + 5.0);
  float mask = smoothstep(0.44, 0.62, maskN);
  float crack = clamp(ridge1 + ridge2 * 0.55, 0.0, 1.25) * mask * uCrackAmt;
  float pulse = 0.74 + 0.26 * sin(t * (1.5 + uRage * 2.4) + n1 * 9.0 + uSeed * 4.0);
  float heat = (0.6 + 0.4 * uHeat) * pulse;
  vec3 emberCol = mix(vec3(1.0, 0.12, 0.012), vec3(1.0, 0.64, 0.24), clamp(crack * crack * 1.4, 0.0, 1.0));
  col += emberCol * crack * (1.06 * heat + uRage * 0.72);
  col += vec3(0.5, 0.09, 0.018) * crack * 0.15 * heat;
  // sparse cooling sparks on the surface
  float embers = pow(kNoise3(q * 6.5 + vec3(0.0, -t * 0.5, 0.0)), 30.0);
  col += vec3(1.0, 0.45, 0.12) * embers * 0.75 * mask * uCrackAmt;

  // hit flash — ember-hot, cools fast; scaled so sustained fire stays readable
  col = mix(col, vec3(2.8, 2.12, 1.48), uHit * 0.62);
  col += vec3(1.45, 0.98, 0.58) * uHit * uHit * 0.7;

  // spawn cut / death burn edges
  col += vec3(2.2, 0.72, 0.18) * clipEdge * 0.7;
  col += vec3(2.5, 0.9, 0.22) * burn * 1.05 + vec3(1.3, 0.38, 0.08) * burn * burn;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export function createObsidianMaterial(shared, state, opts = {}) {
  const swayY = opts.swayY || [0.0, 1.0];
  const base = opts.base || [0.012, 0.014, 0.018];
  return new THREE.ShaderMaterial({
    name: 'KomaObsidian',
    uniforms: {
      ...pick(shared, state),
      uSway: { value: opts.sway || 0 },
      uSwayY: { value: new THREE.Vector2(swayY[0], swayY[1]) },
      uCrackAmt: { value: opts.crackAmt ?? 1.0 },
      uCrackScale: { value: opts.crackScale ?? 1.75 },
      uCrackGain: { value: opts.crackGain ?? 30.0 },
      uSmooth: { value: opts.smooth ? 1.0 : 0.0 },
      uSpec: { value: opts.spec ?? 1.0 },
      uSpecPow: { value: opts.specPow ?? 58.0 },
      uRimAmt: { value: opts.rimAmt ?? 1.0 },
      uBase: { value: new THREE.Color().setRGB(base[0], base[1], base[2]) },
      uTint: { value: new THREE.Color().setRGB(...(opts.tint || [1, 1, 1])) },
    },
    vertexShader: OBSIDIAN_VERT,
    fragmentShader: OBSIDIAN_FRAG,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* EMBER — additive HDR glow geometry (eyes, slit mouths, cores, runes) */
/* ------------------------------------------------------------------ */
const EMBER_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const EMBER_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uHeat, uRage, uHit, uDissolve, uClipY, uPower, uFlicker, uSeed;
uniform vec3 uColor;
uniform vec3 uColorHot;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;
${NOISE_GLSL}
void main() {
  if (vWorldPos.y < uClipY) discard;
  if (uDissolve > 0.001) {
    float dn = kNoise3(vLocalPos * 2.2 + vec3(uSeed * 5.0, -uTime * 0.4, uSeed * 2.0));
    if (dn < uDissolve * 0.98 - 0.06) discard;
  }
  float n = kNoise3(vLocalPos * 5.5 + vec3(0.0, -uTime * 1.7, uSeed * 3.0));
  float n2 = kNoise3(vLocalPos * 12.0 + vec3(uTime * 0.9, 0.0, 0.0));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - abs(dot(normalize(vWorldNormal), V)), 1.6);
  float flick = mix(1.0, 0.72 + 0.56 * (n * 0.65 + n2 * 0.35), uFlicker);
  float pulse = 0.8 + 0.2 * sin(uTime * 3.4 + uSeed * 7.0);
  vec3 col = mix(uColor, uColorHot, clamp(n * 1.25 + rim * 0.5, 0.0, 1.0));
  col *= uPower * flick * pulse * (0.62 + 0.66 * uHeat + uRage * 0.5);
  col += vec3(1.8, 1.25, 0.72) * uHit * 1.5;
  col *= 1.0 - uDissolve * 0.85;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;
export function createEmberMaterial(shared, state, opts = {}) {
  const c = opts.color || [1.0, 0.34, 0.07];
  const ch = opts.colorHot || [1.0, 0.82, 0.46];
  return new THREE.ShaderMaterial({
    name: 'KomaEmber',
    uniforms: {
      ...pick(shared, state),
      uPower: { value: opts.power ?? 3.4 },
      uFlicker: { value: opts.flicker ?? 1.0 },
      uColor: { value: new THREE.Color().setRGB(c[0], c[1], c[2]) },
      uColorHot: { value: new THREE.Color().setRGB(ch[0], ch[1], ch[2]) },
    },
    vertexShader: EMBER_VERT,
    fragmentShader: EMBER_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* BOSS CORE — a molten sun behind the ribs                             */
/* ------------------------------------------------------------------ */
const CORE_VERT = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vNormalW;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const CORE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uHeat, uRage, uHit, uDissolve, uClipY, uCorePower, uSeed, uFocus;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vNormalW;
${NOISE_GLSL}
void main() {
  if (vWorldPos.y < uClipY) discard;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.2);
  vec3 q = vLocal * 2.3;
  float n1 = kFbm3(q + vec3(0.0, -uTime * 0.55, uTime * 0.22) + uSeed);
  float n2 = kFbm3(q * 2.6 + vec3(uTime * 0.4, 0.0, -uTime * 0.3));
  float veins = pow(1.0 - abs(2.0 * n1 - 1.0), 6.0);
  float hot = smoothstep(0.28, 0.78, n1 * 0.7 + n2 * 0.4 + fres * 0.35);
  vec3 col = mix(vec3(0.12, 0.014, 0.003), vec3(0.42, 0.08, 0.01), smoothstep(0.0, 0.55, n1 * n2 * 2.2));
  col = mix(col, vec3(1.0, 0.36, 0.085), hot * 0.8);
  col += vec3(1.25, 0.52, 0.15) * veins * (0.7 + 0.3 * sin(uTime * 4.0 + n1 * 8.0));
  col += vec3(0.85, 0.38, 0.11) * fres;
  col *= uCorePower * (0.72 + 0.38 * uHeat + 0.75 * uFocus + 0.4 * uRage);
  col += vec3(2.2, 1.6, 1.0) * uHit * 1.0;
  // dissolving core tears open into white heat
  col = mix(col, vec3(2.2, 1.0, 0.32), clamp(uDissolve * 1.1, 0.0, 1.0) * 0.8);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;
export function createCoreMaterial(shared, state) {
  return new THREE.ShaderMaterial({
    name: 'KomaBossCore',
    uniforms: { ...pick(shared, state), uCorePower: state.uCorePower, uFocus: state.uFocus },
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG,
    side: THREE.FrontSide,
  });
}

/* ------------------------------------------------------------------ */
/* WARDEN EYE — the Gaze. Vertical iris, black slit pupil, HDR.         */
/* Normal alpha blending so the pupil stays black; bright iris blooms.  */
/* ------------------------------------------------------------------ */
const EYE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const EYE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uEye, uFocus, uHeat, uHit, uDissolve, uRage;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  p.y *= -1.0;
  float open = mix(0.52, 1.0, clamp(uEye, 0.0, 1.0));
  float halfW = (1.0 - pow(abs(p.y), 1.7)) * 0.62;
  float inY = smoothstep(1.0, 0.86, abs(p.y));
  float inX = smoothstep(0.0, 0.1, halfW - abs(p.x));
  float mask = inX * inY;
  if (mask < 0.003) discard;

  vec2 c = vec2(p.x * 0.86, (p.y + 0.02) * 1.05 / open);
  float rr = length(c);
  float ang = atan(c.y, c.x);

  // sclera: near-black glass with ember bleed at the corners
  vec3 col = mix(vec3(0.05, 0.012, 0.004), vec3(0.36, 0.07, 0.012), smoothstep(0.35, 0.85, abs(p.x) + abs(p.y) * 0.6));

  // iris — radial spokes + burning limbal ring
  float irisR = 0.52;
  float spokes = kNoise3(vec3(cos(ang) * 2.6, sin(ang) * 2.6, rr * 6.0 - uTime * 0.6 + uFocus * 2.0));
  float iris = smoothstep(irisR, irisR - 0.1, rr);
  vec3 irisCol = mix(vec3(0.42, 0.07, 0.012), vec3(1.45, 0.56, 0.13), smoothstep(irisR, 0.16, rr));
  irisCol *= 0.6 + 0.75 * spokes;
  col = mix(col, irisCol, iris);

  // vertical slit pupil + ragged burning lip
  float slitW = 0.115 + 0.04 * (1.0 - open);
  float pupil = smoothstep(slitW + 0.03, slitW - 0.02, abs(c.x)) * smoothstep(0.56, 0.38, abs(c.y));
  float lip = smoothstep(0.03, 0.0, abs(abs(c.x) - slitW)) * smoothstep(0.62, 0.3, abs(c.y));
  col = mix(col, vec3(0.006, 0.002, 0.001), pupil);
  col += vec3(1.7, 0.72, 0.2) * lip * (0.65 + 0.5 * uFocus + 0.3 * uHeat);

  // outer ember limbal ring + gaze flare
  float limbal = smoothstep(0.07, 0.0, abs(rr - 0.58));
  col += vec3(1.25, 0.33, 0.07) * limbal * (0.6 + 0.8 * uFocus + 0.35 * uEye);
  col *= 0.76 + 0.42 * uFocus + 0.22 * uHeat;
  col += vec3(4.0, 2.6, 1.4) * uHit * 1.6;
  float alpha = mask * (1.0 - uDissolve * 0.9);
  gl_FragColor = vec4(max(col, 0.0), alpha);
}
`;
export function createEyeMaterial(shared, state) {
  return new THREE.ShaderMaterial({
    name: 'KomaWardenEye',
    uniforms: pick(shared, state),
    vertexShader: EYE_VERT,
    fragmentShader: EYE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* SIGIL — a rotating ember glyph disc (Warden cast telegraph).         */
/* Additive, planar, UV 0..1.                                           */
/* ------------------------------------------------------------------ */
const SIGIL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uProgress, uPower, uSeed;
uniform vec3 uColor;
varying vec2 vUv;
${NOISE_GLSL}
float ring(float r, float r0, float w) { return smoothstep(w, 0.0, abs(r - r0)); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float spin = uTime * 0.9 + uSeed;
  float seg = 0.5 + 0.5 * sin(a * 6.0 + spin * 2.3);
  float ticks = step(0.55, fract(a / 6.2831853 * 12.0 - spin * 0.35 + 0.5));
  float outer = ring(r, 0.84, 0.028);
  float inner = ring(r, 0.6, 0.018);
  float tickRing = ticks * smoothstep(0.035, 0.0, abs(r - 0.72)) * 0.85;
  float spokes = step(0.86, seg) * smoothstep(0.5, 0.56, r) * smoothstep(0.82, 0.72, r) * 0.55;
  float core = ring(r, 0.2 + 0.16 * uProgress, 0.035) * (0.5 + 0.5 * sin(a * 3.0 - spin * 4.0));
  float n = kNoise3(vec3(p * 4.0, uTime * 0.8));
  float alpha = clamp(outer + inner * 0.8 + tickRing + spokes + core + n * 0.12 * smoothstep(0.9, 0.2, r), 0.0, 1.0);
  vec3 col = mix(uColor, vec3(1.0, 0.82, 0.5), ring(r, 0.72 + 0.16 * uProgress, 0.03) * 0.8);
  col *= uPower * (0.6 + 0.8 * uProgress) * (0.8 + 0.35 * n);
  gl_FragColor = vec4(max(col, 0.0) * alpha, alpha);
}
`;
export function createSigilMaterial(shared, state, opts = {}) {
  const c = opts.color || [1.0, 0.32, 0.07];
  return new THREE.ShaderMaterial({
    name: 'KomaSigil',
    uniforms: {
      uTime: shared.uTime,
      uSeed: state.uSeed,
      uProgress: { value: 0 },
      uPower: { value: opts.power ?? 3.0 },
      uColor: { value: new THREE.Color().setRGB(c[0], c[1], c[2]) },
    },
    vertexShader: EYE_VERT,
    fragmentShader: SIGIL_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* ORB core — a blazing caged ember                                     */
/* ------------------------------------------------------------------ */
const ORB_VERT = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vNormalW;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const ORB_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uSeed;
uniform vec3 uColor, uColorHot;
varying vec3 vLocal;
varying vec3 vWorldPos;
varying vec3 vNormalW;
${NOISE_GLSL}
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float n = kFbm3(vLocal * 3.2 + vec3(0.0, -uTime * 3.4, uSeed * 9.0));
  float n2 = kNoise3(vLocal * 7.0 + vec3(uTime * 2.5, 0.0, 0.0));
  vec3 col = mix(uColor, uColorHot, clamp(n * 1.1 + 0.2, 0.0, 1.0));
  col *= 1.0 + 0.9 * pow(1.0 - ndv, 2.0);
  col *= 0.85 + 0.45 * n2;
  gl_FragColor = vec4(col, 1.0);
}
`;
export function createOrbMaterial(shared) {
  return new THREE.ShaderMaterial({
    name: 'KomaOrb',
    uniforms: {
      uTime: shared.uTime,
      uSeed: { value: 3.7 },
      uColor: { value: new THREE.Color().setRGB(0.95, 0.22, 0.035) },
      uColorHot: { value: new THREE.Color().setRGB(2.2, 1.0, 0.32) },
    },
    vertexShader: ORB_VERT,
    fragmentShader: ORB_FRAG,
    side: THREE.FrontSide,
  });
}

/* ------------------------------------------------------------------ */
/* Ground rings: portal (dark ink + ember rim), eruption telegraph,     */
/* boss floor sigil. Planar; uv 0..1.                                   */
/* ------------------------------------------------------------------ */
const PORTAL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uProgress, uPower, uSeed;
uniform vec3 uColor;
varying vec2 vUv;
${NOISE_GLSL}
float band(float x, float c, float w) { return smoothstep(w, 0.0, abs(x - c)); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float swirl = a + r * 3.4 - uTime * 1.9;
  float n = kFbm2(vec3(cos(swirl) * r * 3.2, sin(swirl) * r * 3.2, uTime * 0.5 + uSeed));
  float ink = smoothstep(1.0, 0.42, r + (n - 0.5) * 0.28);
  float rim = band(r, 0.84, 0.055) + band(r, 0.6, 0.02) * 0.5;
  float runes = step(0.52, fract(a / 6.2831853 * 18.0 + uTime * 0.28)) * band(r, 0.72, 0.028);
  float cracks = pow(clamp(1.0 - abs(2.0 * n - 1.0), 0.0, 1.0), 7.0) * smoothstep(0.0, 0.28, r) * smoothstep(0.86, 0.55, r);
  float drawIn = smoothstep(1.0, 0.82, r);
  vec3 col = vec3(0.003, 0.004, 0.006) + uColor * (rim * 2.6 + runes * 1.8 + cracks * 2.6);
  col += vec3(1.4, 0.4, 0.1) * pow(smoothstep(0.5, 1.0, r), 2.0) * 0.6;
  float alpha = clamp(max(ink * 0.96, rim + runes * 0.7 + cracks * 0.8), 0.0, 1.0);
  alpha *= smoothstep(1.0, 0.86, r) * drawIn;
  col *= 0.55 + 0.65 * uProgress * uPower;
  gl_FragColor = vec4(max(col, 0.0), alpha);
}
`;
export function createPortalMaterial(shared) {
  return new THREE.ShaderMaterial({
    name: 'KomaPortal',
    uniforms: {
      uTime: shared.uTime,
      uProgress: { value: 0 },
      uPower: { value: 1 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Color().setRGB(1.0, 0.3, 0.06) },
    },
    vertexShader: EYE_VERT,
    fragmentShader: PORTAL_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

const RING_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uProgress, uPower, uAlpha, uSeed, uMode;
uniform vec3 uColor, uColorHot;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float aa = 0.012;

  if (uMode < 0.5) {
    // ---- eruption telegraph: outer warning ring + closing fill + swirled glow
    float outer = smoothstep(0.045 + aa, 0.0, abs(r - 0.93));
    float inner = smoothstep(0.018 + aa, 0.0, abs(r - 0.8));
    float ticks = step(0.45, fract(a / 3.14159265 * 8.0 + uTime * 0.4));
    float tickBand = ticks * smoothstep(0.03, 0.0, abs(r - 0.865));
    float fillR = clamp(uProgress, 0.0, 1.0) * 0.9;
    float fill = smoothstep(fillR + 0.03, fillR - 0.06, r) * (0.22 + 0.3 * uProgress);
    float edge = smoothstep(0.05, 0.0, abs(r - fillR)) * step(0.002, uProgress) * 0.9;
    float n = kNoise3(vec3(p * 4.0, uTime * 1.4 + uSeed));
    float swirl = (0.5 + 0.5 * sin(a * 5.0 + r * 12.0 - uTime * 5.0)) * smoothstep(0.0, 0.35, r) * smoothstep(0.86, 0.55, r);
    float alpha = clamp(outer + inner * 0.7 + tickBand * 0.8 + fill * (0.6 + 0.7 * n) + edge + swirl * 0.16, 0.0, 1.0);
    alpha *= uAlpha * smoothstep(1.0, 0.9, r);
    float grow = 0.75 + 0.25 * uProgress;
    vec3 col = mix(uColor, uColorHot, clamp(outer * 0.7 + edge, 0.0, 1.0));
    col *= uPower * grow;
    gl_FragColor = vec4(max(col, 0.0) * alpha, alpha);
  } else {
    // ---- burst shock ring (expanding, fades out via uAlpha)
    float w = mix(0.08, 0.02, uProgress);
    float ring = smoothstep(w + 0.03, 0.0, abs(r - mix(0.28, 0.94, uProgress)));
    float rays = pow(max(0.0, sin(a * 14.0 + uSeed * 3.0 + uTime * 9.0)), 6.0) * smoothstep(0.0, 0.2, r) * smoothstep(0.98, 0.4, r);
    float n = kFbm2(vec3(p * 3.0, uTime * 2.0 + uSeed));
    float alpha = clamp(ring * 1.2 + rays * 0.4 * (1.0 - uProgress) + n * 0.14 * (1.0 - uProgress), 0.0, 1.0) * uAlpha;
    vec3 col = mix(uColor, uColorHot, ring * 0.8) * uPower * (1.2 - 0.5 * uProgress);
    gl_FragColor = vec4(max(col, 0.0) * alpha, alpha);
  }
}
`;
export function createRingMaterial(shared, opts = {}) {
  return new THREE.ShaderMaterial({
    name: 'KomaGroundRing',
    uniforms: {
      uTime: shared.uTime,
      uProgress: { value: 0 },
      uPower: { value: opts.power ?? 3.0 },
      uAlpha: { value: 1 },
      uSeed: { value: 0 },
      uMode: { value: opts.mode ?? 0 },
      uColor: { value: new THREE.Color().setRGB(...(opts.color || [1.0, 0.26, 0.05])) },
      uColorHot: { value: new THREE.Color().setRGB(...(opts.colorHot || [1.0, 0.78, 0.42])) },
    },
    vertexShader: EYE_VERT,
    fragmentShader: RING_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
}

/* ------------------------------------------------------------------ */
/* BOSS FLOOR SIGIL — ancient erased rune-circle beneath the Eraser    */
/* ------------------------------------------------------------------ */
const RUNE_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uProgress, uPower, uAlpha, uSeed;
uniform vec3 uColor, uColorHot;
varying vec2 vUv;
${NOISE_GLSL}
float band(float x, float c, float w) { return smoothstep(w, 0.0, abs(x - c)); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float t = uTime;
  float n = kFbm2(vec3(p * 3.5, t * 0.25 + uSeed));
  float outer = band(r, 0.96, 0.012) + band(r, 0.88, 0.03);
  float mid = band(r, 0.62, 0.012) + band(r, 0.7, 0.02);
  // glyph blocks orbiting in the outer band
  float ga = a / 6.2831853 * 22.0 + t * 0.12;
  float cell = floor(ga);
  float seg = fract(ga);
  float glyph = step(0.35, kHash13(vec3(cell, floor(r * 40.0), 2.0)));
  float glyphY = band(r, 0.79, 0.05) * smoothstep(0.14, 0.24, seg) * smoothstep(0.86, 0.76, seg);
  float spokes = step(0.86, fract(a / 6.2831853 * 12.0 - t * 0.05 + 0.5)) * smoothstep(0.42, 0.62, r) * smoothstep(0.9, 0.82, r);
  float cracks = pow(clamp(1.0 - abs(2.0 * n - 1.0), 0.0, 1.0), 9.0) * smoothstep(0.12, 0.3, r) * smoothstep(0.97, 0.5, r);
  float inner = smoothstep(0.34, 0.0, r) * (0.2 + 0.22 * sin(a * 3.0 + r * 14.0 - t * 0.7));
  float alpha = clamp(outer + mid * 0.8 + glyph * glyphY * 0.85 + spokes * 0.6 + cracks * 0.9 + inner * 0.6, 0.0, 1.0);
  alpha *= smoothstep(1.0, 0.94, r) * uAlpha;
  vec3 col = mix(uColor, uColorHot, clamp(cracks * 0.8 + outer * 0.5, 0.0, 1.0));
  col *= uPower * (0.55 + 0.5 * uProgress) * (0.8 + 0.35 * n);
  gl_FragColor = vec4(max(col, 0.0) * alpha, alpha);
}
`;
export function createRuneMaterial(shared) {
  return new THREE.ShaderMaterial({
    name: 'KomaEraserSigil',
    uniforms: {
      uTime: shared.uTime,
      uProgress: { value: 0.4 },
      uPower: { value: 2.4 },
      uAlpha: { value: 1 },
      uSeed: { value: 0.0 },
      uColor: { value: new THREE.Color().setRGB(1.0, 0.25, 0.05) },
      uColorHot: { value: new THREE.Color().setRGB(1.0, 0.76, 0.4) },
    },
    vertexShader: EYE_VERT,
    fragmentShader: RUNE_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
}

/* ------------------------------------------------------------------ */
/* FLAME COLUMN — burst of ember light after an eruption telegraph      */
/* ------------------------------------------------------------------ */
const FLAME_VERT = /* glsl */ `
uniform float uTime, uProgress;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWN;
varying vec3 vWP;
void main() {
  vUv = uv;
  vLocal = position;
  vec3 p = position;
  float grow = smoothstep(0.0, 0.16, uProgress) * (1.0 - smoothstep(0.35, 1.0, uProgress) * 0.92);
  p.xz *= 0.5 + 0.9 * grow;
  p.y *= 0.35 + 1.15 * grow;
  p.x += sin(p.y * 2.3 + uTime * 6.0) * 0.14 * grow;
  p.z += cos(p.y * 1.9 - uTime * 5.0) * 0.14 * grow;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWP = wp.xyz;
  vWN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FLAME_FRAG = /* glsl */ `
precision highp float;
uniform float uTime, uProgress, uSeed, uPower;
uniform vec3 uColor, uColorHot;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWN;
varying vec3 vWP;
${NOISE_GLSL}
void main() {
  float h = clamp(vUv.y, 0.0, 1.0);
  vec3 Vf = normalize(cameraPosition - vWP);
  float ndv = abs(dot(normalize(vWN), Vf));
  float soft = 0.28 + 0.72 * smoothstep(0.02, 0.8, ndv);
  float n = kFbm2(vec3(vUv.x * 5.0, vUv.y * 3.0 - uTime * 2.4, uSeed));
  float n2 = kFbm3(vec3(vUv.x * 12.0, vUv.y * 7.0 - uTime * 3.6, uSeed + 3.0));
  float body = smoothstep(0.25, 0.72, n + n2 * 0.35 + (1.0 - h) * 0.28);
  float rise = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.35, h + n * 0.35);
  float fade = smoothstep(0.0, 0.1, uProgress) * (1.0 - smoothstep(0.45, 1.0, uProgress));
  float alpha = clamp(body * rise * fade * soft, 0.0, 1.0);
  vec3 col = mix(uColor, uColorHot, clamp(n2 * 1.2 + (1.0 - h) * 0.45, 0.0, 1.0));
  col *= uPower * (1.0 - 0.35 * h);
  gl_FragColor = vec4(max(col, 0.0) * alpha, alpha);
}
`;
export function createFlameMaterial(shared) {
  return new THREE.ShaderMaterial({
    name: 'KomaFlame',
    uniforms: {
      uTime: shared.uTime,
      uProgress: { value: 0 },
      uPower: { value: 0.72 },
      uSeed: { value: 0 },
      uColor: { value: new THREE.Color().setRGB(0.6, 0.13, 0.02) },
      uColorHot: { value: new THREE.Color().setRGB(1.25, 0.52, 0.15) },
    },
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ------------------------------------------------------------------ */
/* Textures (DataTexture — no canvas / DOM dependency)                  */
/* ------------------------------------------------------------------ */
export function createGlowTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c, dy = (y - c) / c;
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.pow(Math.max(0, 1 - r), 2.4);
      const core = Math.pow(Math.max(0, 1 - r * 2.4), 2.0);
      const v = Math.min(1, a * 0.72 + core * 0.7);
      const i = (y * size + x) * 4;
      data[i] = 255; data[i + 1] = Math.round(255 * (0.82 + 0.18 * core)); data[i + 2] = Math.round(255 * (0.62 + 0.38 * core));
      data[i + 3] = Math.round(255 * v);
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export function createFlareTexture(size = 128) {
  // soft star-crossed glow used for big core halos
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c, dy = (y - c) / c;
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.pow(Math.max(0, 1 - r), 2.8);
      const streak = (Math.pow(Math.max(0, 1 - Math.abs(dx) * 5.0), 2.0) * Math.pow(Math.max(0, 1 - Math.abs(dy) * 1.2), 1.5) +
        Math.pow(Math.max(0, 1 - Math.abs(dy) * 7.0), 2.0) * Math.pow(Math.max(0, 1 - Math.abs(dx) * 1.4), 1.5)) * 0.28;
      const v = Math.min(1, a * 0.7 + streak);
      const i = (y * size + x) * 4;
      data[i] = 255; data[i + 1] = 238; data[i + 2] = 208; data[i + 3] = Math.round(255 * v);
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export function createSmokeTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c, dy = (y - c) / c;
      const r = Math.sqrt(dx * dx + dy * dy);
      const ang = Math.atan2(dy, dx);
      const n = 0.62 + 0.22 * Math.sin(ang * 3 + r * 5.0) + 0.16 * Math.sin(ang * 5 - r * 8.0);
      const a = Math.pow(Math.max(0, 1 - r), 1.7) * n;
      const i = (y * size + x) * 4;
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = Math.round(255 * Math.min(1, a));
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Soft dark blob used as a grounding shadow under each creature. */
export function makeShadowMaterial(shared) {
  return new THREE.ShaderMaterial({
    name: 'KomaEnemyBlob',
    uniforms: { uOpacity: { value: 0.62 } },
    vertexShader: EYE_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p * vec2(1.0, 1.0));
        float a = pow(smoothstep(1.0, 0.1, r), 1.4) * uOpacity;
        gl_FragColor = vec4(0.0, 0.0, 0.0, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

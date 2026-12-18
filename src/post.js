/**
 * KOMA — post processing
 * Linear HDR render → UnrealBloom → ACES output → KOMA display-space grade.
 * The grade carries chromatic aberration, halation, split-tone, S-curve,
 * vignette, 24fps film grain, damage/low-health crimson, ability pulse ring,
 * hit flash and the warm victory wash.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const GradeShader = {
  name: 'KomaGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1440, 900) },
    uTime: { value: 0 },
    uDamage: { value: 0 },
    uLowHealth: { value: 0 },
    uFlash: { value: 0 },
    uPulse: { value: 0 },
    uVictory: { value: 0 },
    uDeath: { value: 0 },
    uFade: { value: 0 },
    uFadeColor: { value: new THREE.Color(0.015, 0.012, 0.01) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime, uDamage, uLowHealth, uFlash, uPulse, uVictory, uDeath, uFade;
    uniform vec3 uFadeColor;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 sampleScene(vec2 uv, float ca) {
      vec2 c = uv - 0.5;
      vec2 off = c * ca * (0.5 + 2.6 * dot(c, c));
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;
      return col;
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      float ca = 0.0016 + uPulse * 0.011 + uDamage * 0.0018 + uDeath * 0.004;
      vec2 uv = c * (1.0 + r2 * (0.016 + uPulse * 0.04)) + 0.5;
      vec3 col = sampleScene(uv, ca);

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Split-tone: cold abyssal shadows, warm paper highlights.
      vec3 shadowTint = vec3(0.93, 1.025, 1.09);
      vec3 highTint = vec3(1.065, 1.005, 0.92);
      col *= mix(shadowTint, highTint, smoothstep(0.04, 0.78, luma));
      // Saturation + filmic S-curve in display space.
      col = mix(vec3(luma), col, 1.11);
      col = clamp(col, 0.0, 1.0);
      col = col * col * (3.0 - 2.0 * col) * 0.42 + col * 0.58;

      // Anamorphic halation: warm horizontal bleed off hot highlights.
      vec3 h0 = texture2D(tDiffuse, clamp(uv + vec2(0.019, 0.0), 0.0, 1.0)).rgb;
      vec3 h1 = texture2D(tDiffuse, clamp(uv - vec2(0.019, 0.0), 0.0, 1.0)).rgb;
      vec3 halo = max(h0 - 0.52, 0.0) + max(h1 - 0.52, 0.0);
      col += halo * vec3(1.0, 0.48, 0.22) * 0.085 * (1.0 - uVictory * 0.4);

      // Soft lens vignette.
      float vig = smoothstep(0.34, 1.02, length(c * vec2(1.04, 1.16)) * 1.32);
      col *= 1.0 - vig * (0.56 - uVictory * 0.30 - uDeath * 0.22);

      // 24fps film grain.
      float gT = floor(uTime * 24.0);
      float grain = hash12(floor(vUv * uResolution * 0.82) + vec2(gT * 13.17, gT * 7.73)) - 0.5;
      col += grain * (0.036 + 0.018 * (1.0 - luma));

      // Phase Pulse: cyan shock ring rushing outwards + brief cool lift.
      if (uPulse > 0.001) {
        float rad = 0.15 + (1.0 - uPulse) * 0.42;
        float ring = smoothstep(0.045, 0.0, abs(length(c * vec2(1.0, 0.82)) - rad));
        col += vec3(0.32, 0.86, 1.0) * ring * uPulse * 0.42;
        col += vec3(0.18, 0.46, 0.58) * uPulse * 0.085;
      }

      vec2 ec = c * vec2(1.0, 0.84);
      float edge = smoothstep(0.20, 0.84, length(ec));

      // Incoming damage: crimson bleeding from the frame edges.
      col = mix(col, vec3(0.44, 0.024, 0.012) + col * 0.16, edge * clamp(uDamage * 0.68, 0.0, 0.78));

      // Low health heartbeat.
      float heart = 0.62 + 0.38 * sin(uTime * 5.8);
      col = mix(col, vec3(0.24, 0.016, 0.012), edge * uLowHealth * (0.22 + 0.23 * heart));

      // Death: drained colour, heavy crimson periphery.
      if (uDeath > 0.001) {
        float dl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, vec3(dl) * vec3(1.24, 0.62, 0.52), uDeath * 0.82);
        col = mix(col, vec3(0.16, 0.008, 0.006), edge * uDeath * 0.62);
        col *= 1.0 - uDeath * 0.12;
      }

      // Victory: warm, lifted, filmic.
      col = mix(col, col * vec3(1.06, 1.01, 0.91) + vec3(0.035, 0.026, 0.012), uVictory * 0.68);
      col += vec3(1.0, 0.82, 0.58) * uFlash * (0.12 + 0.62 * edge);

      // Transition veil.
      col = mix(col, uFadeColor, clamp(uFade, 0.0, 1.0));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export function dprFor(quality = 'cinematic', raw = (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)) {
  return Math.min(raw, quality === 'cinematic' ? 1.5 : quality === 'balanced' ? 1.15 : 0.85);
}

export function createPost({ renderer, scene, camera, quality = 'cinematic' }) {
  const state = {
    damageTarget: 0,
    damage: 0,
    lowHealth: 0,
    pulse: 0,
    flash: 0,
    victory: 0,
    death: 0,
    fade: 0,
    fadeTarget: 0,
    time: 0,
  };

  const composer = new EffectComposer(renderer);
  // NOTE: We intentionally keep the composer targets single-sampled. With a
  // multisampled HDR target, the bloom target + OutputPass + custom grade chain
  // can hand the grade pass an unresolved buffer (observed black frames in
  // Chromium/Metal). Anti-aliasing is handled by SMAA in linear space instead.

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.62, 0.72, 0.78);
  composer.addPass(bloom);

  // SMAA runs in linear space, before tone mapping / output encoding.
  let smaa = null;
  try {
    smaa = new SMAAPass();
    composer.addPass(smaa);
  } catch (_) {
    smaa = null;
  }

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const gradePass = new ShaderPass(GradeShader);
  composer.addPass(gradePass);

  const uniforms = gradePass.uniforms;
  let cssW = 1, cssH = 1, pr = 1;

  function applySize(dpr) {
    pr = dpr;
    composer.setPixelRatio(pr);
    composer.setSize(cssW, cssH);
    uniforms.uResolution.value.set(Math.max(1, Math.round(cssW * pr)), Math.max(1, Math.round(cssH * pr)));
  }

  function resize(w, h, nextPr) {
    cssW = Math.max(1, w);
    cssH = Math.max(1, h);
    const dpr = nextPr || dprFor(quality);
    applySize(dpr);
  }

  function setQuality(q) {
    quality = q;
    resize(cssW, cssH); // recompute dpr from quality
  }

  function render(dt, elapsed) {
    state.time = elapsed;
    const k = 1 - Math.exp(-Math.min(dt, 0.05) * 7.5);
    state.damage += (state.damageTarget - state.damage) * k;
    state.fade += (state.fadeTarget - state.fade) * (1 - Math.exp(-Math.min(dt, 0.05) * 5.2));
    state.pulse *= Math.exp(-Math.min(dt, 0.05) * 2.5);
    if (state.pulse < 0.001) state.pulse = 0;
    state.flash *= Math.exp(-Math.min(dt, 0.05) * 12);
    if (state.flash < 0.001) state.flash = 0;
    uniforms.uTime.value = elapsed;
    uniforms.uDamage.value = state.damage;
    uniforms.uLowHealth.value = state.lowHealth;
    uniforms.uFlash.value = state.flash;
    uniforms.uPulse.value = state.pulse;
    uniforms.uVictory.value = state.victory;
    uniforms.uDeath.value = state.death;
    uniforms.uFade.value = state.fade;
    composer.render(dt);
  }

  return {
    composer,
    bloom,
    gradePass,
    uniforms,
    state,
    render,
    resize,
    setQuality,
    /** trigger feedback pulses */
    pulse(strength = 1) { state.pulse = Math.max(state.pulse, 0.9 * strength); },
    flash(strength = 1) { state.flash = Math.max(state.flash, Math.min(1, strength)); },
    setDamage(v) { state.damageTarget = Math.max(0, Math.min(1, v)); },
    setLowHealth(v) { state.lowHealth = Math.max(0, Math.min(1, v)); },
    setVictory(v) { state.victory = Math.max(0, Math.min(1, v)); },
    setDeath(v) { state.death = Math.max(0, Math.min(1, v)); },
    setFade(v, instant = false) { state.fadeTarget = Math.max(0, Math.min(1, v)); if (instant) state.fade = state.fadeTarget; },
    setFadeColor(hex) { uniforms.uFadeColor.value.set(hex); },
    dispose() {
      bloom.dispose?.();
      smaa?.dispose?.();
      composer.dispose?.();
      gradePass.dispose?.();
    },
  };
}

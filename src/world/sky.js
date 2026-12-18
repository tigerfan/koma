// KOMA — world/sky.js
// Colossal black eclipse ringed in ember corona, bruised teal dream-sky with luminous cloud
// strata, sparse cold stars and phantom memory-arcs. One depth-at-far-plane dome shader that
// works at any camera far value, reacts to boss / combat / victory.

import * as THREE from 'three';

export const ECLIPSE_DIR = new THREE.Vector3(0.111, 0.415, -0.903).normalize();

export function createSky({ scene }) {
  const uniforms = {
    uTime: { value: 0 },
    uBoss: { value: 0 },
    uVictory: { value: 0 },
    uCombat: { value: 0 },
    uFlash: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    name: 'KomaSky',
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = viewMatrix * vec4(cameraPosition + vDir * 10.0, 1.0);
        vec4 clip = projectionMatrix * mv;
        gl_Position = clip.xyww;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uTime, uBoss, uVictory, uCombat, uFlash;
      varying vec3 vDir;

      const vec3 ECL = normalize(vec3(0.111, 0.415, -0.903));
      const float PI = 3.14159265;

      float hash21(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
      float sq(float x) { return x * x; }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm3(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.02 + vec2(11.3, 5.7); a *= 0.52; }
        return s / 0.896;
      }
      float fbm4(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.02 + vec2(11.3, 5.7); a *= 0.52; }
        return s / 0.946;
      }

      // phantom memory arcs: thin broken rings painted on the celestial sphere
      float skyArc(vec3 d, vec3 c, float rad, float wid, float seed) {
        vec3 cc = normalize(c);
        float th = acos(clamp(dot(d, cc), -1.0, 1.0));
        float ring = smoothstep(wid, 0.0, abs(th - rad));
        vec3 eR = normalize(cross(cc, vec3(0.0, 1.0, 0.0)));
        vec3 eU = cross(eR, cc);
        float phi = atan(dot(d, eU), dot(d, eR));
        float gap = smoothstep(0.28, 0.62, vnoise(vec2(phi * 1.9 + seed * 3.1, seed * 1.7)));
        float dashed = 0.5 + 0.5 * smoothstep(0.2, 0.6, vnoise(vec2(phi * 22.0 + seed, 2.3)));
        return ring * gap * dashed;
      }

      void main() {
        vec3 d = normalize(vDir);
        float t = uTime;
        float vict = clamp(uVictory, 0.0, 1.0);
        float boss = clamp(uBoss, 0.0, 1.0);

        // eclipse angular coords
        float theta = acos(clamp(dot(d, ECL), -1.0, 1.0));
        vec3 eR = normalize(cross(ECL, vec3(0.0, 1.0, 0.0)));
        vec3 eU = cross(eR, ECL);
        float phi = atan(dot(d, eU), dot(d, eR));

        // periodic eclipse flare / distant lightning pulse
        float period = 13.0;
        float tt = mod(t + 2.0, period);
        float fl = exp(-sq((tt - 5.4) * 3.6)) + 0.55 * exp(-sq((tt - 5.82) * 8.0)) + 0.3 * exp(-sq((tt - 6.15) * 11.0));
        float flash = fl * (0.55 + 0.45 * boss) + uFlash;
        float breathe = 0.92 + 0.08 * sin(t * 0.72) + 0.04 * sin(t * 1.93 + 1.0);

        // ── base gradient: deep bruised teal night ────────────────────────
        float up = clamp(d.y, 0.0, 1.0);
        float az = atan(d.x, -d.z);
        vec3 abyss = vec3(0.0028, 0.0065, 0.0095);
        vec3 hzTeal = vec3(0.026, 0.076, 0.092);
        vec3 midTeal = vec3(0.010, 0.036, 0.052);
        vec3 zenith = vec3(0.0026, 0.010, 0.020);
        vec3 sky = mix(hzTeal, midTeal, smoothstep(0.0, 0.22, up));
        sky = mix(sky, zenith, smoothstep(0.18, 0.85, up));
        sky += vec3(0.012, 0.038, 0.045) * exp(-abs(d.y) * 9.0) * (0.55 + 0.45 * cos(az * 2.0 + 0.7));
        // ember spill kept close to the eclipse
        float nearE = exp(-theta * 5.6);
        sky += vec3(0.22, 0.062, 0.019) * nearE * (0.5 + 0.4 * boss + 0.5 * flash);

        // victory: luminous pale dawn
        vec3 vHz = vec3(0.08, 0.145, 0.17);
        vec3 vMid = vec3(0.032, 0.07, 0.1);
        vec3 vZen = vec3(0.012, 0.034, 0.064);
        vec3 vSky = mix(vHz, vMid, smoothstep(0.0, 0.24, up));
        vSky = mix(vSky, vZen, smoothstep(0.18, 0.85, up));
        vSky += vec3(0.46, 0.29, 0.12) * exp(-theta * 1.9) * 0.8;
        vSky += vec3(0.12, 0.23, 0.25) * exp(-abs(d.y) * 5.0) * 0.3;
        sky = mix(sky, vSky, vict);

        // below horizon: abyssal depth with a faint lift toward the rim
        float below = smoothstep(0.0, -0.22, d.y);
        vec3 under = mix(hzTeal * 0.38, abyss, smoothstep(0.0, 0.5, below));
        under += vec3(0.06, 0.024, 0.01) * exp(-theta * 2.4) * 0.35;
        sky = mix(sky, under, smoothstep(0.02, -0.06, d.y));

        // ── stars ─────────────────────────────────────────────────────────
        vec2 suv = vec2(atan(d.x, -d.z) * 62.0, d.y * 96.0);
        vec2 scell = floor(suv); vec2 sf = fract(suv) - 0.5;
        float srnd = hash21(scell + 7.3);
        float star = step(0.978, srnd) * smoothstep(0.42, 0.02, length(sf));
        float ssize = 0.55 + 0.45 * hash21(scell + 1.7);
        float tw = 0.55 + 0.45 * sin(t * (0.7 + srnd * 2.2) + srnd * 60.0);
        star *= tw * ssize;
        star *= smoothstep(0.03, 0.24, d.y) * smoothstep(0.34, 0.6, theta);
        vec3 starCol = mix(vec3(0.55, 0.78, 1.0), vec3(1.0, 0.82, 0.62), hash21(scell + 4.4));
        sky += starCol * star * 1.55 * (1.0 - vict) * (1.0 - boss * 0.3);

        // ── cloud strata: teal-silver layers, ember-rimmed near eclipse ───
        float cband = smoothstep(0.012, 0.12, d.y) * (1.0 - smoothstep(0.42, 0.92, d.y));
        vec2 cuv = d.xz / (d.y + 0.2);
        float c1 = fbm4(cuv * 0.72 + vec2(t * 0.005, 0.0));
        float c2 = fbm3(cuv * 2.1 + vec2(-t * 0.008, 3.7));
        float c3 = fbm3(cuv * 5.4 + vec2(t * 0.012, 8.1));
        float cloudMask = smoothstep(0.5, 0.8, c1 * 0.68 + c2 * 0.32);
        float wisps = smoothstep(0.56, 0.85, c3) * 0.5;
        float cloud = clamp(cloudMask + wisps * cloudMask, 0.0, 1.0) * cband;
        vec3 cloudDark = vec3(0.009, 0.021, 0.030);
        vec3 cloudCool = vec3(0.045, 0.085, 0.098);
        float crest = smoothstep(0.52, 0.86, c2);
        vec3 cloudCol = mix(cloudDark, cloudCool, crest * 0.7 + 0.15);
        float rimE = pow(nearE, 3.0);
        cloudCol += vec3(0.46, 0.155, 0.045) * rimE * (0.35 + 0.65 * crest) * (1.0 + boss * 0.8 + flash * 0.8);
        cloudCol = mix(cloudCol, mix(vec3(0.13, 0.17, 0.175), vec3(0.46, 0.36, 0.235), clamp(pow(nearE, 1.6) + 0.2, 0.0, 1.0)), vict);
        sky = mix(sky, cloudCol, cloud * (0.58 + 0.2 * vict));
        // low horizon haze band
        float fogBand = exp(-abs(d.y) * 16.0) * (0.35 + 0.45 * fbm3(vec2(az * 2.2 + t * 0.012, 3.0)));
        sky = mix(sky, mix(vec3(0.045, 0.105, 0.12), vec3(0.28, 0.29, 0.24), vict), fogBand * 0.42);

        // ── eclipse ───────────────────────────────────────────────────────
        float discR = 0.150 + 0.004 * vnoise(vec2(phi * 5.0 + 1.3, 2.2)) + 0.002 * boss;
        float edge = smoothstep(discR + 0.003, discR - 0.003, theta);
        float outside = max(theta - discR, 0.0);
        float cTight = exp(-outside * 52.0);
        float cMid = exp(-outside * 26.0);
        float cWide = exp(-outside * 9.0);
        float str1 = fbm4(vec2(phi * 5.0 + 1.7, theta * 4.2 - t * 0.014));
        float str2 = fbm3(vec2(phi * 12.0 + 4.2, theta * 2.6 + t * 0.02));
        float streamer = smoothstep(0.34, 0.82, str1 * 0.7 + str2 * 0.36);
        float rayMask = smoothstep(discR, discR + 0.015, theta) * exp(-outside * 12.5);
        float rays = streamer * rayMask;
        float prom = pow(max(0.0, sin(phi * 3.0 + t * 0.11 + 0.7)), 14.0) * exp(-outside * 8.0);

        vec3 emberHot = vec3(1.42, 0.32, 0.065);
        vec3 emberMid = vec3(0.52, 0.105, 0.02);
        vec3 emberOuter = vec3(0.12, 0.026, 0.006);
        emberHot = mix(emberHot, vec3(3.2, 0.85, 0.26), boss * 0.7);
        emberMid = mix(emberMid, vec3(1.5, 0.23, 0.07), boss * 0.75);
        emberOuter = mix(emberOuter, vec3(0.36, 0.05, 0.016), boss * 0.7);
        vec3 godHot = vec3(1.65, 1.5, 1.0);
        vec3 godMid = vec3(0.72, 0.68, 0.43);
        vec3 godOuter = vec3(0.22, 0.27, 0.25);
        emberHot = mix(emberHot, godHot, vict);
        emberMid = mix(emberMid, godMid, vict);
        emberOuter = mix(emberOuter, godOuter, vict);

        float flare = 1.0 + flash * 0.85 + boss * 0.35;
        vec3 corona = emberHot * cTight * 0.58;
        corona += emberMid * cMid * (0.4 + 0.3 * streamer);
        corona += emberOuter * cWide * 0.4;
        corona += mix(emberMid, emberHot, 0.22) * rays * 0.34;
        corona += emberHot * prom * 0.2;
        corona *= flare * breathe * mix(1.0, 1.12, vict);

        float discShade = 0.55 + 0.45 * smoothstep(discR, 0.0, theta);
        vec3 discCol = vec3(0.0012, 0.002, 0.0035) * discShade;
        vec3 discDawn = mix(vec3(0.85, 0.75, 0.5), vec3(1.3, 1.15, 0.8), smoothstep(0.8, 0.0, theta / discR));
        discCol = mix(discCol, discDawn, vict);
        float vein = pow(vnoise(vec2(phi * 9.0, theta * 22.0 - t * 0.15)), 5.0) * boss;
        discCol += vec3(1.8, 0.35, 0.1) * vein;
        discCol += vec3(0.006, 0.0014, 0.0005) * smoothstep(discR, discR * 0.5, theta);

        sky += corona;
        sky = mix(sky, discCol, edge);
        float rim = exp(-sq((theta - discR) * 110.0));
        sky += emberHot * rim * 1.0 * flare * (1.0 - vict * 0.45);

        // ── phantom memory arcs ───────────────────────────────────────────
        float arc = 0.0;
        arc += skyArc(d, vec3(-0.52, 0.5, -0.72), 0.34, 0.008, 1.0) * 0.8;
        arc += skyArc(d, vec3(0.58, 0.42, -0.68), 0.27, 0.007, 2.0) * 0.65;
        arc += skyArc(d, vec3(0.1, 0.62, -0.76), 0.5, 0.006, 3.0) * 0.45;
        arc *= (1.0 - cloud * 0.65) * smoothstep(-0.02, 0.12, d.y);
        vec3 arcCol = mix(vec3(0.42, 0.7, 0.74), vec3(0.6, 0.53, 0.36), vict);
        sky += arcCol * arc * (0.5 + 0.25 * sin(t * 0.35 + 2.0)) * (1.0 + boss * 0.2);

        // ── finishing ─────────────────────────────────────────────────────
        sky += emberOuter * exp(-theta * 3.0) * 0.06 * flare;
        sky *= 1.0 - 0.18 * smoothstep(0.45, 1.0, up);
        sky += (hash21(gl_FragCoord.xy) - 0.5) * 0.0035;

        gl_FragColor = vec4(max(sky, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'KomaSky';
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  return {
    mesh, uniforms,
    update(dt, simTime, { boss = 0, victory = 0, combat = 0, flash = 0 } = {}) {
      uniforms.uTime.value = simTime;
      uniforms.uBoss.value = boss;
      uniforms.uVictory.value = victory;
      uniforms.uCombat.value = combat;
      uniforms.uFlash.value = flash;
    },
    dispose() {
      mesh.geometry.dispose(); mat.dispose(); scene.remove(mesh);
    },
  };
}

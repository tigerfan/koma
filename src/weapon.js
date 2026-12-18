/**
 * KOMA — 异界：逆位记忆 · ПМ-7 «ЭХО» pulse rifle — first-person viewmodel
 * ============================================================================
 * Procedural hero weapon: geometry + canvas textures fabricated entirely at runtime.
 * No external assets, no network, no gameplay logic, no tracers.
 *
 *   import { createWeapon } from './weapon.js';
 *   const weapon = createWeapon({ camera, scene });
 *   camera.add(weapon.group);        // createWeapon already parents group to camera
 *   weapon.update(dt, elapsed, { moving, sprinting, aiming, reloading, grounded, lookDX, lookDY });
 *   const muzzleWorld = weapon.fire(); // impulse; visual only; fresh Vector3
 *
 * Integration notes
 * -----------------
 * • HIP pose is art-directed for camera FOV 72°, ADS pose for FOV 46° (lead tweens FOV).
 *   In ADS the rear aperture centre and front-post tip sit exactly on camera-local
 *   (0, 0, -0.18) → screen centre at any 16:9/16:10 resolution. Camera near should be ≤ 0.05.
 * • ASSUMPTION: lead calls startReload(1.8) and keeps state.reloading=true. If only
 *   state.reloading=true is passed, the weapon auto-runs a 1.9s reload; if only
 *   startReload(d) is called it runs that duration. cancelReload() aborts cleanly.
 * • Adds 2 short-range camera-local lights (warm key + cyan bounce) and one brief
 *   muzzle PointLight; all are children of camera / weapon and removed by dispose().
 * • The viewmodel reads best when scene.environment is a PMREM environment (the world
 *   module sets one). Without it the metals fall back to local light speculars.
 * • fire() is safe to call rapidly, before the first update, and while reloading.
 *   It never throws. Muzzle world position = visible bore exit (prong tips).
 * • update() is allocation-free; fire() allocates one Vector3 (the return value).
 * • dispose() removes the group and lights from the camera and frees all GPU resources.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ------------------------------------------------------------------------- *
 *  Small math helpers
 * ------------------------------------------------------------------------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const gauss = (x, c, w) => {
  const d = (x - c) / w;
  return Math.exp(-d * d);
};

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------------- *
 *  Canvas / texture helpers
 * ------------------------------------------------------------------------- */
function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTex(canvas, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Draw spaced, optionally stencil-bridged (cut) text. Returns drawn width. */
function drawStencil(ctx, text, x, y, size, color, opts = {}) {
  const {
    spacing = 0,
    weight = 900,
    stretch = 1,
    bridge = true,
    alpha = 1,
    font = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif',
  } = opts;
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  const chars = Array.from(text);
  const ws = chars.map((c) => ctx.measureText(c).width + spacing);
  let cx = 0;
  const spans = [];
  ctx.translate(x, y);
  ctx.scale(stretch, 1);
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cx, 0);
    spans.push([cx, ws[i] - spacing]);
    cx += ws[i];
  }
  ctx.restore();
  if (bridge) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (const [px, w] of spans) {
      if (w * stretch > size * 0.4) {
        const bw = Math.max(2, size * 0.052);
        ctx.fillRect(x + (px + w * 0.52) * stretch, y - size * 0.84, bw, size * 0.98);
      }
    }
    ctx.restore();
  }
  return (cx - spacing) * stretch;
}

function drawHazard(ctx, x, y, w, h, colA, colB, step = 13) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = colA;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colB;
  for (let i = -h; i < w + h; i += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + h, y);
    ctx.lineTo(x + i + h + step, y);
    ctx.lineTo(x + i + step, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Distress a transparent decal: chipped paint + scratches + grime. */
function weatherDecal(canvas, r, opts = {}) {
  const { chips = 180, scratches = 16, grime = 9 } = opts;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < grime; i++) {
    const px = r() * W;
    const py = r() * H;
    const rad = 30 + r() * 90;
    const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
    g.addColorStop(0, `rgba(34,29,22,${0.08 + r() * 0.16})`);
    g.addColorStop(1, 'rgba(34,29,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < chips; i++) {
    const px = r() * W;
    const py = r() * H;
    ctx.globalAlpha = 0.35 + r() * 0.65;
    ctx.beginPath();
    ctx.ellipse(px, py, 0.6 + r() * 3.4, 0.5 + r() * 2.1, r() * 3, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < scratches; i++) {
    const px = r() * W;
    const py = r() * H;
    const a = -0.45 + r() * 0.9;
    const len = 18 + r() * 90;
    ctx.globalAlpha = 0.45 + r() * 0.45;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 0.6 + r() * 1.5;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len * 0.65);
    ctx.stroke();
  }
  ctx.restore();
}

/* --- raw material canvases ------------------------------------------------ */

function makeMetalCanvas(seed, base = '#bfc4c3') {
  const c = mkCanvas(512, 512);
  const x = c.getContext('2d');
  const r = rng(seed);
  x.fillStyle = base;
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 64; i++) {
    const px = r() * 512;
    const py = r() * 512;
    const rad = 30 + r() * 140;
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    const dark = r() < 0.55;
    g.addColorStop(0, dark ? 'rgba(58,64,66,0.20)' : 'rgba(246,248,245,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, rad, 0, TAU);
    x.fill();
  }
  for (let i = 0; i < 900; i++) {
    const y = r() * 512;
    const len = 20 + r() * 170;
    const x0 = r() * 512;
    x.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${0.03 + r() * 0.06})` : `rgba(16,20,22,${0.04 + r() * 0.08})`;
    x.lineWidth = 0.5 + r() * 1.2;
    x.beginPath();
    x.moveTo(x0, y);
    x.lineTo(x0 + len, y + (r() - 0.5) * 3);
    x.stroke();
  }
  for (let i = 0; i < 28; i++) {
    const px = r() * 512;
    const py = r() * 512;
    const ang = r() * TAU;
    const len = 24 + r() * 140;
    x.strokeStyle = `rgba(246,248,246,${0.16 + r() * 0.34})`;
    x.lineWidth = 0.6 + r() * 1.0;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
    x.stroke();
  }
  for (let i = 0; i < 460; i++) {
    x.fillStyle = `rgba(18,20,22,${0.1 + r() * 0.3})`;
    x.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  return c;
}

function makeRoughCanvas(seed, base = 150) {
  const c = mkCanvas(256, 256);
  const x = c.getContext('2d');
  const r = rng(seed);
  x.fillStyle = `rgb(${base},${base},${base})`;
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 54; i++) {
    const px = r() * 256;
    const py = r() * 256;
    const rad = 14 + r() * 62;
    const v = 52 + Math.floor(r() * 140);
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    g.addColorStop(0, `rgba(${v},${v},${v},0.62)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, rad, 0, TAU);
    x.fill();
  }
  for (let i = 0; i < 46; i++) {
    x.strokeStyle = `rgba(235,235,235,${0.25 + r() * 0.4})`;
    x.lineWidth = 0.6 + r() * 1.3;
    const px = r() * 256;
    const py = r() * 256;
    const a = r() * TAU;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * (18 + r() * 70), py + Math.sin(a) * (12 + r() * 44));
    x.stroke();
  }
  return c;
}

function makePaintCanvas(seed) {
  const c = mkCanvas(512, 512);
  const x = c.getContext('2d');
  const r = rng(seed);
  x.fillStyle = '#dcd7ca';
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 60; i++) {
    const px = r() * 512;
    const py = r() * 512;
    const rad = 30 + r() * 120;
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    const warm = r() < 0.5;
    g.addColorStop(0, warm ? `rgba(176,148,110,${0.06 + r() * 0.13})` : `rgba(250,248,238,${0.1 + r() * 0.12})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, rad, 0, TAU);
    x.fill();
  }
  // grime drips / streaks
  for (let i = 0; i < 28; i++) {
    const px = r() * 512;
    const py = r() * 512;
    const len = 30 + r() * 120;
    const g = x.createLinearGradient(px, py, px + (r() - 0.5) * 12, py + len);
    g.addColorStop(0, 'rgba(74,60,42,0.20)');
    g.addColorStop(1, 'rgba(74,60,42,0)');
    x.strokeStyle = g;
    x.lineWidth = 2 + r() * 7;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + (r() - 0.5) * 10, py + len);
    x.stroke();
  }
  // chipped paint spots (dark primer/metal under the enamel)
  for (let i = 0; i < 64; i++) {
    const px = r() * 512;
    const py = r() * 512;
    const rad = 0.8 + r() * 4.4;
    x.fillStyle = 'rgba(52,46,38,0.72)';
    x.beginPath();
    x.ellipse(px, py, rad, rad * (0.45 + r() * 0.6), r() * 3, 0, TAU);
    x.fill();
    x.fillStyle = 'rgba(210,198,174,0.55)';
    x.beginPath();
    x.ellipse(px - rad * 0.7, py - rad * 0.5, rad * 0.8, rad * 0.5, r() * 3, 0, TAU);
    x.fill();
  }
  for (let i = 0; i < 46; i++) {
    const px = r() * 512;
    const py = r() * 512;
    const a = -0.5 + r() * 1.0;
    const len = 14 + r() * 90;
    x.strokeStyle = `rgba(55,48,38,${0.16 + r() * 0.3})`;
    x.lineWidth = 0.6 + r() * 1.1;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len * 0.55);
    x.stroke();
  }
  for (let i = 0; i < 380; i++) {
    x.fillStyle = `rgba(60,52,40,${0.06 + r() * 0.18})`;
    x.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  return c;
}

function makeLeatherCanvases(seed) {
  const r = rng(seed);
  const map = mkCanvas(256, 256);
  const bump = mkCanvas(256, 256);
  const m = map.getContext('2d');
  const b = bump.getContext('2d');
  m.fillStyle = '#c6beb1';
  m.fillRect(0, 0, 256, 256);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, 256, 256);
  // soft mottled folds
  for (let i = 0; i < 34; i++) {
    const px = r() * 256;
    const py = r() * 256;
    const rad = 18 + r() * 56;
    const mg = m.createRadialGradient(px, py, 0, px, py, rad);
    mg.addColorStop(0, r() < 0.5 ? 'rgba(70,60,48,0.28)' : 'rgba(240,234,220,0.18)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    m.fillStyle = mg;
    m.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    const bg = b.createRadialGradient(px, py, 0, px, py, rad);
    bg.addColorStop(0, r() < 0.5 ? 'rgba(30,30,30,0.45)' : 'rgba(210,210,210,0.28)');
    bg.addColorStop(1, 'rgba(128,128,128,0)');
    b.fillStyle = bg;
    b.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  // pores
  for (let i = 0; i < 1700; i++) {
    const px = r() * 256;
    const py = r() * 256;
    const s = 0.5 + r() * 1.4;
    m.fillStyle = `rgba(42,34,26,${0.2 + r() * 0.34})`;
    m.fillRect(px, py, s, s);
    b.fillStyle = `rgba(20,20,20,${0.35 + r() * 0.4})`;
    b.fillRect(px, py, s + 0.4, s + 0.4);
  }
  // creases
  for (let i = 0; i < 24; i++) {
    const px = r() * 256;
    const py = r() * 256;
    const a = r() * TAU;
    const len = 20 + r() * 70;
    m.strokeStyle = 'rgba(36,30,24,0.45)';
    m.lineWidth = 1.2 + r() * 2.2;
    m.beginPath();
    m.moveTo(px, py);
    m.quadraticCurveTo(px + Math.cos(a) * len * 0.5 + (r() - 0.5) * 20, py + Math.sin(a) * len * 0.5, px + Math.cos(a) * len, py + Math.sin(a) * len);
    m.stroke();
    b.strokeStyle = 'rgba(28,28,28,0.7)';
    b.lineWidth = 1.6 + r() * 2.4;
    b.beginPath();
    b.moveTo(px, py);
    b.quadraticCurveTo(px + Math.cos(a) * len * 0.5 + (r() - 0.5) * 20, py + Math.sin(a) * len * 0.5, px + Math.cos(a) * len, py + Math.sin(a) * len);
    b.stroke();
  }
  return { map, bump };
}

function makeFabricCanvases(seed) {
  const r = rng(seed);
  const map = mkCanvas(256, 256);
  const bump = mkCanvas(256, 256);
  const m = map.getContext('2d');
  const b = bump.getContext('2d');
  m.fillStyle = '#b8bdb9';
  m.fillRect(0, 0, 256, 256);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, 256, 256);
  // twill weave
  for (let y = -256; y < 512; y += 4) {
    const d = ((y / 4) % 4 + 4) % 4;
    m.strokeStyle = d < 2 ? 'rgba(38,44,42,0.22)' : 'rgba(245,245,238,0.16)';
    m.lineWidth = 2;
    m.beginPath();
    m.moveTo(-20, y);
    m.lineTo(276, y + 256);
    m.stroke();
    b.strokeStyle = d < 2 ? 'rgba(35,35,35,0.75)' : 'rgba(210,210,210,0.55)';
    b.lineWidth = 2;
    b.beginPath();
    b.moveTo(-20, y);
    b.lineTo(276, y + 256);
    b.stroke();
  }
  for (let i = 0; i < 1800; i++) {
    const px = r() * 256;
    const py = r() * 256;
    m.fillStyle = r() < 0.5 ? `rgba(22,28,28,${0.08 + r() * 0.16})` : `rgba(245,246,238,${0.06 + r() * 0.12})`;
    m.fillRect(px, py, 1 + r() * 2, 1 + r() * 2);
    b.fillStyle = `rgba(${r() < 0.5 ? 30 : 215},${r() < 0.5 ? 30 : 215},${r() < 0.5 ? 30 : 215},${0.2 + r() * 0.3})`;
    b.fillRect(px, py, 1 + r() * 2, 1 + r() * 2);
  }
  // worn patches
  for (let i = 0; i < 14; i++) {
    const px = r() * 256;
    const py = r() * 256;
    const rad = 14 + r() * 44;
    const g = m.createRadialGradient(px, py, 0, px, py, rad);
    g.addColorStop(0, 'rgba(40,46,44,0.24)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    m.fillStyle = g;
    m.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  return { map, bump };
}

function makePlasmaCanvas(seed) {
  const c = mkCanvas(256, 256);
  const x = c.getContext('2d');
  const r = rng(seed);
  x.fillStyle = '#031214';
  x.fillRect(0, 0, 256, 256);
  const blob = (px, py, rad, col0, col1) => {
    for (const ox of [-256, 0, 256]) {
      const g = x.createRadialGradient(px + ox, py, 0, px + ox, py, rad);
      g.addColorStop(0, col0);
      g.addColorStop(0.45, col1);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(px + ox - rad, py - rad, rad * 2, rad * 2);
    }
  };
  for (let i = 0; i < 22; i++) {
    blob(r() * 256, r() * 256, 22 + r() * 66, 'rgba(102,238,250,0.5)', 'rgba(18,120,140,0.28)');
  }
  // tendrils of memory light
  for (let i = 0; i < 9; i++) {
    let px = 16 + r() * 224;
    x.save();
    x.strokeStyle = `rgba(214,254,255,${0.55 + r() * 0.35})`;
    x.shadowColor = '#7ff4ff';
    x.shadowBlur = 12;
    x.lineWidth = 1.2 + r() * 2.4;
    x.beginPath();
    x.moveTo(px, -8);
    for (let y = 0; y <= 268; y += 14) {
      px += (r() - 0.5) * 20;
      x.lineTo(px, y);
    }
    x.stroke();
    x.restore();
  }
  for (let i = 0; i < 16; i++) {
    blob(r() * 256, r() * 256, 5 + r() * 14, 'rgba(248,255,255,0.95)', 'rgba(160,247,255,0.5)');
  }
  return c;
}

function makeFlashCanvas() {
  const c = mkCanvas(256, 256);
  const x = c.getContext('2d');
  x.translate(128, 128);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,250,1)');
  g.addColorStop(0.22, 'rgba(222,252,255,0.95)');
  g.addColorStop(0.55, 'rgba(90,210,240,0.28)');
  g.addColorStop(1, 'rgba(20,80,120,0)');
  x.fillStyle = g;
  x.fillRect(-128, -128, 256, 256);
  const spikes = [
    [0.0, 128, 12],
    [0.38, 92, 8],
    [0.86, 112, 11],
    [1.42, 78, 8],
    [1.86, 102, 10],
    [2.42, 74, 7],
    [2.9, 112, 11],
    [3.36, 88, 8],
    [3.9, 122, 12],
    [4.42, 76, 8],
    [4.92, 104, 10],
    [5.5, 82, 8],
  ];
  for (const [a, l, w] of spikes) {
    x.save();
    x.rotate(a);
    const lg = x.createLinearGradient(0, 0, l, 0);
    lg.addColorStop(0, 'rgba(255,255,252,1)');
    lg.addColorStop(0.45, 'rgba(190,248,255,0.86)');
    lg.addColorStop(1, 'rgba(70,180,225,0)');
    x.fillStyle = lg;
    x.beginPath();
    x.moveTo(0, -w * 0.4);
    x.lineTo(l * 0.3, -w);
    x.lineTo(l, 0);
    x.lineTo(l * 0.3, w);
    x.lineTo(0, w * 0.4);
    x.closePath();
    x.fill();
    x.restore();
  }
  // thin secondary needles for a spikier starburst
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.19 + (i % 3) * 0.08;
    const l = 58 + (i % 4) * 18;
    x.save();
    x.rotate(a);
    const lg2 = x.createLinearGradient(0, 0, l, 0);
    lg2.addColorStop(0, 'rgba(255,255,250,0.95)');
    lg2.addColorStop(1, 'rgba(110,220,245,0)');
    x.strokeStyle = lg2;
    x.lineWidth = 2 + (i % 3);
    x.beginPath();
    x.moveTo(6, 0);
    x.lineTo(l, 0);
    x.stroke();
    x.restore();
  }
  // scattered hot motes
  const r = rng(9);
  for (let i = 0; i < 30; i++) {
    const a = r() * TAU;
    const d = 24 + r() * 84;
    x.fillStyle = `rgba(215,251,255,${0.3 + r() * 0.6})`;
    x.beginPath();
    x.arc(Math.cos(a) * d, Math.sin(a) * d, 0.8 + r() * 2.2, 0, TAU);
    x.fill();
  }
  return c;
}

function makeEmberCanvas() {
  const c = mkCanvas(64, 64);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,250,1)');
  g.addColorStop(0.3, 'rgba(188,248,255,0.9)');
  g.addColorStop(0.66, 'rgba(66,190,230,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return c;
}

/* --- bespoke decal / instrument canvases --------------------------------- */

function makeEchoEmblem(x, cx, cy, rad, col, ink) {
  x.save();
  x.translate(cx, cy);
  x.strokeStyle = col;
  x.lineWidth = rad * 0.14;
  x.beginPath();
  x.arc(0, 0, rad * 0.86, 0, TAU);
  x.stroke();
  x.lineWidth = rad * 0.06;
  x.beginPath();
  x.arc(0, 0, rad * 0.67, 0, TAU);
  x.stroke();
  // echo arcs on the left
  x.lineWidth = rad * 0.1;
  for (let i = 0; i < 3; i++) {
    x.beginPath();
    x.arc(-rad * 0.08, 0, rad * (0.34 + i * 0.11), Math.PI * 0.62, Math.PI * 1.38);
    x.stroke();
  }
  // bold 7 wedge inside
  x.fillStyle = ink;
  x.beginPath();
  x.moveTo(rad * 0.08, -rad * 0.26);
  x.lineTo(rad * 0.5, -rad * 0.26);
  x.lineTo(rad * 0.3, rad * 0.36);
  x.lineTo(rad * 0.1, rad * 0.36);
  x.lineTo(rad * 0.27, -rad * 0.08);
  x.lineTo(rad * 0.08, -rad * 0.08);
  x.closePath();
  x.fill();
  x.restore();
}

function makeEchoDecal() {
  const c = mkCanvas(512, 256);
  const x = c.getContext('2d');
  const r = rng(101);
  const red = '#b23f1d';
  const ink = '#2d2922';
  drawStencil(x, 'ПМ-7 · ОБР. 1986', 24, 36, 22, ink, { spacing: 2.1, stretch: 0.92, weight: 800, bridge: false });
  drawStencil(x, '№ 0717', 388, 36, 22, ink, { spacing: 1.4, stretch: 0.92, weight: 800, bridge: false });
  drawStencil(x, 'ЭХО-7', 20, 142, 124, red, { spacing: 5, stretch: 0.92, weight: 900, bridge: true });
  x.fillStyle = red;
  x.fillRect(25, 154, 318, 6);
  x.fillStyle = ink;
  x.fillRect(25, 164, 70, 2.5);
  drawStencil(x, 'ПАМЯТЬ', 25, 198, 31, ink, { spacing: 6.5, stretch: 0.94, weight: 900, bridge: false });
  drawStencil(x, 'MEMORY', 230, 197, 18, '#5d5546', { spacing: 3.6, stretch: 0.94, weight: 700, bridge: false });
  drawHazard(x, 25, 210, 268, 14, red, ink, 12);
  drawStencil(x, 'НЕ ЗАБЫВАЙ · 07', 25, 245, 13, ink, { spacing: 2.4, stretch: 0.95, weight: 700, bridge: false });
  makeEchoEmblem(x, 438, 112, 50, red, red);
  drawStencil(x, 'СЛУХ', 407, 176, 14, red, { spacing: 4, stretch: 0.95, weight: 900, bridge: false });
  weatherDecal(c, r, { chips: 200, scratches: 18, grime: 10 });
  return toTex(c);
}

function makePamyatDecal() {
  const c = mkCanvas(512, 144);
  const x = c.getContext('2d');
  const r = rng(202);
  const red = '#b23f1d';
  const ink = '#2d2922';
  drawStencil(x, 'ПАМЯТЬ', 14, 88, 82, red, { spacing: 7, stretch: 0.9, weight: 900, bridge: true });
  x.fillStyle = red;
  x.fillRect(18, 96, 96, 5);
  drawStencil(x, 'НЕ ЗАБЫВАЙ', 18, 126, 23, ink, { spacing: 4.2, stretch: 0.94, weight: 800, bridge: false });
  drawHazard(x, 332, 22, 160, 13, red, ink, 11);
  drawStencil(x, 'ЭХО-7', 334, 92, 46, ink, { spacing: 3, stretch: 0.9, weight: 900, bridge: true });
  drawStencil(x, '№ 0717', 336, 121, 17, '#5d5546', { spacing: 2, stretch: 0.94, weight: 700, bridge: false });
  weatherDecal(c, r, { chips: 140, scratches: 12, grime: 8 });
  return toTex(c);
}

function makeWarnDecal() {
  const c = mkCanvas(256, 112);
  const x = c.getContext('2d');
  const red = '#a8361a';
  const ink = '#2a2620';
  x.strokeStyle = red;
  x.lineWidth = 5;
  x.strokeRect(4, 4, 248, 104);
  drawStencil(x, 'ОСТОРОЖНО', 16, 42, 31, red, { spacing: 2.4, stretch: 0.94, weight: 900, bridge: true });
  drawStencil(x, 'ВЫСОКОЕ НАПРЯЖЕНИЕ', 16, 68, 17, ink, { spacing: 1.5, stretch: 0.93, weight: 800, bridge: false });
  drawHazard(x, 16, 80, 110, 10, red, ink, 9);
  drawStencil(x, 'НЕ ВСКРЫВАТЬ', 16, 103, 13, ink, { spacing: 1.8, stretch: 0.94, weight: 700, bridge: false });
  weatherDecal(c, rng(303), { chips: 70, scratches: 4, grime: 4 });
  return toTex(c);
}

function makeDialCanvas() {
  const c = mkCanvas(256, 256);
  const x = c.getContext('2d');
  const r = rng(404);
  x.fillStyle = '#cfc3a6';
  x.fillRect(0, 0, 256, 256);
  // aged face
  for (let i = 0; i < 24; i++) {
    const px = r() * 256;
    const py = r() * 256;
    const rad = 20 + r() * 70;
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    g.addColorStop(0, 'rgba(96,80,52,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
  }
  x.translate(128, 128);
  x.strokeStyle = '#2e2a23';
  // outer scale ring
  x.lineWidth = 3;
  x.beginPath();
  x.arc(0, 0, 104, 0, TAU);
  x.stroke();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU - Math.PI / 2;
    const big = i % 4 === 0;
    x.strokeStyle = i > 34 && i < 46 ? '#a8361a' : '#2e2a23';
    x.lineWidth = big ? 4 : 1.8;
    x.beginPath();
    x.moveTo(Math.cos(a) * 104, Math.sin(a) * 104);
    x.lineTo(Math.cos(a) * (big ? 84 : 93), Math.sin(a) * (big ? 84 : 93));
    x.stroke();
  }
  // red danger arc
  x.strokeStyle = '#a8361a';
  x.lineWidth = 7;
  x.beginPath();
  x.arc(0, 0, 72, -Math.PI * 0.12, Math.PI * 0.42);
  x.stroke();
  // needle
  x.save();
  x.rotate(0.72);
  x.fillStyle = '#a8361a';
  x.beginPath();
  x.moveTo(-8, 10);
  x.lineTo(0, -82);
  x.lineTo(8, 10);
  x.closePath();
  x.fill();
  x.restore();
  x.fillStyle = '#2e2a23';
  x.beginPath();
  x.arc(0, 0, 13, 0, TAU);
  x.fill();
  x.fillStyle = '#c8b993';
  x.beginPath();
  x.arc(0, 0, 5, 0, TAU);
  x.fill();
  drawStencil(x, 'ПАМЯТЬ', -34, -44, 19, '#2e2a23', { spacing: 1.6, stretch: 0.9, weight: 900, bridge: false });
  drawStencil(x, '07', -23, 62, 32, '#a8361a', { spacing: 1.4, stretch: 0.92, weight: 900, bridge: false });
  // glass highlight streak
  const hl = x.createLinearGradient(-100, -100, 60, 40);
  hl.addColorStop(0, 'rgba(255,255,255,0.28)');
  hl.addColorStop(0.45, 'rgba(255,255,255,0.02)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = hl;
  x.beginPath();
  x.arc(0, 0, 118, 0, TAU);
  x.fill();
  return toTex(c);
}

function makeBracerCanvas() {
  const c = mkCanvas(256, 144);
  const x = c.getContext('2d');
  const r = rng(505);
  x.fillStyle = '#041012';
  x.fillRect(0, 0, 256, 144);
  x.strokeStyle = 'rgba(104,230,240,0.55)';
  x.lineWidth = 3;
  x.strokeRect(5, 5, 246, 134);
  drawStencil(x, 'ПАМЯТЬ', 16, 38, 26, '#9cf6ff', { spacing: 3.2, stretch: 0.92, weight: 900, bridge: false });
  drawStencil(x, 'СИНХР.', 16, 62, 15, '#4fb9c6', { spacing: 2.4, stretch: 0.94, weight: 700, bridge: false });
  drawStencil(x, '07', 178, 64, 46, '#c9fbff', { spacing: 2, stretch: 0.9, weight: 900, bridge: false });
  // waveform bars
  for (let i = 0; i < 22; i++) {
    const h = 5 + Math.abs(Math.sin(i * 0.7) * 22 + Math.sin(i * 1.9) * 8);
    x.fillStyle = i > 16 ? '#ffb26e' : '#67e8f2';
    x.globalAlpha = 0.55 + 0.45 * r();
    x.fillRect(16 + i * 7, 124 - h, 4, h);
  }
  x.globalAlpha = 1;
  x.fillStyle = '#b23f1d';
  x.beginPath();
  x.arc(226, 122, 6, 0, TAU);
  x.fill();
  // scanlines
  x.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < 144; y += 4) x.fillRect(0, y, 256, 1.5);
  return toTex(c);
}

function makePatchCanvas() {
  const c = mkCanvas(128, 96);
  const x = c.getContext('2d');
  const r = rng(606);
  x.fillStyle = '#cdbf9e';
  x.fillRect(0, 0, 128, 96);
  x.strokeStyle = '#a8361a';
  x.lineWidth = 6;
  x.strokeRect(6, 6, 116, 84);
  drawStencil(x, '07', 14, 66, 56, '#a8361a', { spacing: 1, stretch: 0.92, weight: 900, bridge: true });
  drawStencil(x, 'ЭХО', 76, 46, 20, '#2d2922', { spacing: 1.4, stretch: 0.92, weight: 900, bridge: false });
  drawStencil(x, 'ПАМЯТЬ', 76, 66, 11, '#2d2922', { spacing: 1, stretch: 0.92, weight: 800, bridge: false });
  weatherDecal(c, r, { chips: 50, scratches: 4, grime: 4 });
  return toTex(c);
}

/* ------------------------------------------------------------------------- *
 *  Geometry helpers
 * ------------------------------------------------------------------------- */
function rbox(w, h, d, r = 0.004, seg = 2) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, Math.min(w, h, d) * 0.48));
}
function cylZ(rTop, rBot, len, seg = 16, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, seg, 1, open);
  g.rotateX(Math.PI / 2);
  return g;
}
function cylX(rTop, rBot, len, seg = 16, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, seg, 1, open);
  g.rotateZ(Math.PI / 2);
  return g;
}
function torusZ(R, tube, radial = 8, tubular = 24, arc = TAU) {
  return new THREE.TorusGeometry(R, tube, radial, tubular, arc);
}
function torusX(R, tube, radial = 8, tubular = 24, arc = TAU) {
  const g = new THREE.TorusGeometry(R, tube, radial, tubular, arc);
  g.rotateY(Math.PI / 2);
  return g;
}
function torusY(R, tube, radial = 8, tubular = 24, arc = TAU) {
  const g = new THREE.TorusGeometry(R, tube, radial, tubular, arc);
  g.rotateX(Math.PI / 2);
  return g;
}

/** Frame with local +Y along yAxis and local +Z as close as possible to zHint. */
function frameAt(pos, yAxis, zHint) {
  const y = new THREE.Vector3(yAxis[0], yAxis[1], yAxis[2]).normalize();
  const z = new THREE.Vector3(zHint[0], zHint[1], zHint[2]);
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  m.setPosition(pos[0], pos[1], pos[2]);
  return m;
}

function rotMat(pos, rx, ry, rz) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  m.setPosition(pos[0], pos[1], pos[2]);
  return m;
}

const _v3a = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _v3c = new THREE.Vector3();
const _v3d = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e1 = new THREE.Euler();
const _m4a = new THREE.Matrix4();
const _m4b = new THREE.Matrix4();
const _col1 = new THREE.Color();

/**
 * Collects geometry by material, bakes transforms and merges into a handful of
 * draw calls. Everything added here is static relative to its parent.
 */
class GeoBatch {
  constructor() {
    this.groups = new Map();
    this.count = 0;
    this.tris = 0;
  }
  add(geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = 1, frame = null) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    _e1.set(r[0], r[1], r[2], 'XYZ');
    _q1.setFromEuler(_e1);
    _v3a.set(p[0], p[1], p[2]);
    if (typeof s === 'number') _v3b.set(s, s, s);
    else _v3b.set(s[0], s[1], s[2]);
    _m4a.compose(_v3a, _q1, _v3b);
    if (frame) _m4a.premultiply(frame);
    g.applyMatrix4(_m4a);
    let arr = this.groups.get(mat);
    if (!arr) this.groups.set(mat, (arr = []));
    arr.push(g);
    this.count++;
    this.tris += (g.attributes.position ? g.attributes.position.count : 0) / 3;
    return g;
  }
  /** Add a geometry that is already in the target local space. */
  addRaw(geo, mat) {
    return this.add(geo, mat);
  }
  build(parent) {
    let meshes = 0;
    for (const [mat, arr] of this.groups) {
      let merged = null;
      if (arr.length === 1) merged = arr[0];
      else {
        try {
          merged = mergeGeometries(arr, false);
        } catch (err) {
          merged = null;
        }
      }
      if (merged) {
        const mesh = new THREE.Mesh(merged, mat);
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
        meshes++;
      } else {
        for (const g of arr) {
          const mesh = new THREE.Mesh(g, mat);
          mesh.frustumCulled = false;
          parent.add(mesh);
          meshes++;
        }
      }
    }
    this.groups.clear();
    return meshes;
  }
}

/* ------------------------------------------------------------------------- *
 *  Weapon constants (weapon-local metres: +X right, +Y up, −Z muzzle)
 * ------------------------------------------------------------------------- */
const BORE_Y = 0.012;
const SIGHT_Y = 0.097; // rear aperture centre & front-post tip — the optical axis
const MUZZLE = new THREE.Vector3(0, BORE_Y, -0.786);

/* The default camera pose (hip) and the ADS pose. In ADS the optical axis maps
 * to camera-local (0, 0, −0.179): rear aperture + front post at screen centre. */
const HIP_POSE = { x: 0.245, y: -0.15, z: -0.56, rx: 0.01, ry: 0.075, rz: -0.06 };
const ADS_POSE = { x: 0.0, y: -SIGHT_Y, z: -0.33, rx: 0.0, ry: 0.0, rz: 0.0 };
/** pose deltas layered on top of HIP while sprinting / servicing the cell */
const SPRINT_DELTA = { x: 0.045, y: -0.085, z: 0.035, rx: -0.15, ry: 0.34, rz: 0.5 };
const RELOAD_DELTA = { x: -0.038, y: 0.072, z: 0.014, rx: 0.07, ry: 0.5, rz: -0.44 };

/**
 * Build the first-person ПМ-7 «ЭХО» pulse rifle viewmodel.
 * @param {{ camera: THREE.Camera, scene?: THREE.Scene }} opts
 */
export function createWeapon({ camera, scene } = {}) {
  if (!camera) throw new Error('createWeapon({ camera, scene }) requires a camera');
  if (typeof document === 'undefined') throw new Error('createWeapon must run in a browser (canvas textures)');

  /* ----------------------------------------------------------------------- *
   *  Procedural textures
   * ----------------------------------------------------------------------- */
  const leatherCv = makeLeatherCanvases(17);
  const fabricCv = makeFabricCanvases(19);
  const tex = {
    metal: toTex(makeMetalCanvas(7)),
    rough: toTex(makeRoughCanvas(11), { srgb: false }),
    paint: toTex(makePaintCanvas(13)),
    leather: toTex(leatherCv.map, { repeat: true }),
    leatherBump: toTex(leatherCv.bump, { srgb: false, repeat: true }),
    fabric: toTex(fabricCv.map, { repeat: true }),
    fabricBump: toTex(fabricCv.bump, { srgb: false, repeat: true }),
    plasma: toTex(makePlasmaCanvas(23), { repeat: true }),
    flash: toTex(makeFlashCanvas()),
    ember: toTex(makeEmberCanvas()),
    echo: makeEchoDecal(),
    pamyat: makePamyatDecal(),
    warn: makeWarnDecal(),
    dial: makeDialCanvas(),
    bracer: makeBracerCanvas(),
    patch: makePatchCanvas(),
  };
  tex.leather.repeat.set(2, 2);
  tex.leatherBump.repeat.set(2, 2);
  tex.fabric.repeat.set(3, 3);
  tex.fabricBump.repeat.set(3, 3);
  tex.plasma.wrapT = THREE.RepeatWrapping;

  /* ----------------------------------------------------------------------- *
   *  Materials
   * ----------------------------------------------------------------------- */
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {
    dark: std({ map: tex.metal, roughnessMap: tex.rough, color: 0x7d8487, metalness: 0.84, roughness: 0.58, envMapIntensity: 1.0 }),
    steel: std({ map: tex.metal, roughnessMap: tex.rough, color: 0xb4babb, metalness: 0.95, roughness: 0.36, envMapIntensity: 1.1 }),
    steelLight: std({ map: tex.metal, color: 0xd9d8d2, metalness: 0.96, roughness: 0.26, envMapIntensity: 1.15 }),
    black: std({ map: tex.metal, roughnessMap: tex.rough, color: 0x454a4c, metalness: 0.62, roughness: 0.72, envMapIntensity: 0.8 }),
    void: std({ color: 0x050607, metalness: 0.2, roughness: 0.92, envMapIntensity: 0.2 }),
    cream: std({ map: tex.paint, roughnessMap: tex.rough, color: 0xe4d7b8, metalness: 0.04, roughness: 0.64, envMapIntensity: 0.4 }),
    red: std({ map: tex.paint, roughnessMap: tex.rough, color: 0xc44f26, metalness: 0.07, roughness: 0.52, envMapIntensity: 0.5 }),
    copper: std({ color: 0xc27b42, metalness: 1.0, roughness: 0.31, envMapIntensity: 1.25 }),
    brass: std({ color: 0xc7a464, metalness: 1.0, roughness: 0.3, envMapIntensity: 1.2 }),
    rubber: std({ color: 0x171716, metalness: 0.04, roughness: 0.88, envMapIntensity: 0.35 }),
    bakelite: std({ color: 0x7a3220, metalness: 0.05, roughness: 0.42, envMapIntensity: 0.55 }),
    leather: std({
      map: tex.leather,
      bumpMap: tex.leatherBump,
      bumpScale: 0.007,
      color: 0x473d31,
      metalness: 0.04,
      roughness: 0.72,
      envMapIntensity: 0.38,
    }),
    gloveArmor: std({ map: tex.metal, roughnessMap: tex.rough, color: 0x565d60, metalness: 0.82, roughness: 0.44, envMapIntensity: 0.9 }),
    fabric: std({
      map: tex.fabric,
      bumpMap: tex.fabricBump,
      bumpScale: 0.012,
      color: 0x2c3836,
      metalness: 0.02,
      roughness: 0.95,
      envMapIntensity: 0.22,
    }),
    glow: new THREE.MeshBasicMaterial({ map: tex.plasma, color: new THREE.Color().setRGB(1.45, 2.15, 2.35) }),
    cyan: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.3, 2.4, 2.6) }),
    emberDot: new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.9, 1.3, 0.48) }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xa9e6ea,
      metalness: 0.0,
      roughness: 0.05,
      transparent: true,
      opacity: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false,
      envMapIntensity: 1.8,
    }),
  };
  M.glow.toneMapped = true;
  M.cyan.toneMapped = true;
  M.emberDot.toneMapped = true;

  const decalMat = (map, extra = {}) =>
    new THREE.MeshStandardMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      metalness: 0.06,
      roughness: 0.58,
      envMapIntensity: 0.5,
      ...extra,
    });
  const decals = {
    echo: decalMat(tex.echo),
    pamyat: decalMat(tex.pamyat),
    warn: decalMat(tex.warn),
    dial: std({ map: tex.dial, metalness: 0.25, roughness: 0.42, envMapIntensity: 0.8 }),
    bracer: new THREE.MeshBasicMaterial({ map: tex.bracer, color: new THREE.Color().setRGB(1.35, 1.5, 1.55) }),
    patch: decalMat(tex.patch),
  };
  const flashMat = new THREE.MeshBasicMaterial({
    map: tex.flash,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    color: new THREE.Color().setRGB(1.25, 1.56, 1.7),
  });
  const emberMat = new THREE.MeshBasicMaterial({
    map: tex.ember,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    color: new THREE.Color().setRGB(1.6, 2.1, 2.2),
  });
  const allMaterials = [...Object.values(M), ...Object.values(decals), flashMat, emberMat];
  const allTextures = Object.values(tex);

  /* ----------------------------------------------------------------------- *
   *  Scene graph
   * ----------------------------------------------------------------------- */
  const group = new THREE.Group();
  group.name = 'PM7_Echo_Viewmodel';
  group.rotation.order = 'YXZ';
  const gun = new THREE.Group();
  gun.name = 'PM7_Echo_Gun';
  gun.rotation.order = 'YXZ';
  group.add(gun);
  camera.add(group);
  group.position.set(HIP_POSE.x, HIP_POSE.y, HIP_POSE.z);
  group.rotation.set(HIP_POSE.rx, HIP_POSE.ry, HIP_POSE.rz);
  group.matrixAutoUpdate = true;

  const B = new GeoBatch();

  /* ======================================================================= *
   *  RECEIVER
   * ======================================================================= */
  // main body, upper cover
  B.add(rbox(0.062, 0.086, 0.385, 0.008, 2), M.dark, [0, 0, -0.0975]);
  B.add(rbox(0.05, 0.024, 0.3, 0.006, 2), M.dark, [0, 0.049, -0.1]);
  // lower front handguard / forend block
  B.add(rbox(0.046, 0.02, 0.12, 0.006, 2), M.dark, [0, -0.047, -0.24]);
  // stepped side ribs on the receiver (layered industrial look)
  B.add(rbox(0.006, 0.016, 0.24, 0.0025, 1), M.black, [-0.0325, 0.031, -0.2]);
  B.add(rbox(0.006, 0.014, 0.24, 0.0025, 1), M.black, [0.0325, 0.031, -0.2]);
  // top rail + picatinny teeth
  B.add(rbox(0.026, 0.009, 0.42, 0.002, 1), M.black, [0, 0.0655, -0.115]);
  for (let i = 0; i < 19; i++) {
    B.add(rbox(0.03, 0.007, 0.0135, 0.0016, 1), M.dark, [0, 0.073, 0.08 - i * 0.0215]);
  }
  // rail end caps
  B.add(rbox(0.032, 0.012, 0.008, 0.002, 1), M.dark, [0, 0.069, 0.093]);
  B.add(rbox(0.03, 0.011, 0.008, 0.002, 1), M.dark, [0, 0.068, -0.327]);

  /* ---- rear sight: compact dark-framed aperture, thin strap, tritium dots -- */
  B.add(rbox(0.034, 0.012, 0.046, 0.003, 2), M.dark, [0, 0.079, 0.04]);
  B.add(rbox(0.0055, 0.031, 0.026, 0.0022, 2), M.dark, [-0.0134, 0.097, 0.038]);
  B.add(rbox(0.0055, 0.031, 0.026, 0.0022, 2), M.dark, [0.0134, 0.097, 0.038]);
  B.add(rbox(0.005, 0.006, 0.012, 0.0015, 1), M.steel, [-0.0105, SIGHT_Y, 0.042]);
  B.add(rbox(0.005, 0.006, 0.012, 0.0015, 1), M.steel, [0.0105, SIGHT_Y, 0.042]);
  B.add(new THREE.TorusGeometry(0.0084, 0.0023, 12, 36), M.steelLight, [0, SIGHT_Y, 0.037]);
  // thin top strap + two cold tritium dots facing the shooter
  B.add(rbox(0.028, 0.0036, 0.008, 0.0012, 1), M.dark, [0, 0.112, 0.047]);
  B.add(new THREE.SphereGeometry(0.00125, 8, 6), M.cyan, [-0.0076, 0.112, 0.0522]);
  B.add(new THREE.SphereGeometry(0.00125, 8, 6), M.cyan, [0.0076, 0.112, 0.0522]);
  // windage knob (right)
  B.add(cylX(0.0066, 0.0066, 0.012, 14), M.steel, [0.021, 0.086, 0.048]);
  B.add(torusX(0.0066, 0.0012, 6, 16), M.steelLight, [0.0265, 0.086, 0.048]);
  // elevation screw
  B.add(cylX(0.0034, 0.0034, 0.043, 8), M.steel, [0, 0.0755, 0.046]);

  /* ---- front sight: wings, glowing post --------------------------------- */
  B.add(rbox(0.034, 0.014, 0.044, 0.003, 2), M.dark, [0, 0.068, -0.505]);
  B.add(rbox(0.005, 0.042, 0.024, 0.002, 2), M.dark, [-0.0136, 0.092, -0.505]);
  B.add(rbox(0.005, 0.042, 0.024, 0.002, 2), M.dark, [0.0136, 0.092, -0.505]);
  B.add(rbox(0.016, 0.006, 0.014, 0.002, 1), M.dark, [-0.0105, 0.112, -0.505]);
  B.add(rbox(0.016, 0.006, 0.014, 0.002, 1), M.dark, [0.0105, 0.112, -0.505]);
  B.add(rbox(0.0034, 0.03, 0.006, 0.001, 1), M.steelLight, [0, 0.082, -0.505]);
  B.add(new THREE.SphereGeometry(0.0019, 10, 8), M.emberDot, [0, 0.0968, -0.5012]);

  /* ---- left flank: cream enamel panel + big stencil ---------------------- */
  B.add(rbox(0.008, 0.08, 0.16, 0.004, 2), M.black, [-0.0325, 0.006, -0.03]);
  B.add(rbox(0.008, 0.07, 0.15, 0.005, 3), M.cream, [-0.0358, 0.006, -0.03]);
  // corner rivets holding the enamel plate
  for (const zz of [-0.1, 0.04]) {
    for (const yy of [-0.026, 0.036]) {
      B.add(cylX(0.0027, 0.0027, 0.008, 8), M.steelLight, [-0.042, yy, zz]);
    }
  }

  /* ---- memory gauge + selector (rear-left dark margin) ------------------ */
  B.add(new THREE.TorusGeometry(0.0166, 0.0024, 8, 30), M.steel, [-0.0342, 0.018, 0.063], [0, Math.PI / 2, 0]);
  B.add(new THREE.TorusGeometry(0.0195, 0.0014, 6, 30), M.black, [-0.0325, 0.018, 0.063], [0, Math.PI / 2, 0]);
  // selector lever above gauge
  B.add(rbox(0.0055, 0.007, 0.038, 0.0022, 1), M.steel, [-0.0345, 0.036, 0.062], [0.22, 0, 0]);
  B.add(cylX(0.0052, 0.0052, 0.008, 12), M.steelLight, [-0.0355, 0.039, 0.08]);
  B.add(new THREE.SphereGeometry(0.0022, 8, 6), M.red, [-0.0375, 0.0365, 0.046]);

  /* ---- charging handle housing + slot (left, above panel) --------------- */
  B.add(rbox(0.01, 0.017, 0.13, 0.003, 2), M.black, [-0.0285, 0.05, -0.025]);
  B.add(rbox(0.0045, 0.011, 0.108, 0.0018, 1), M.void, [-0.034, 0.051, -0.025]);
  B.add(rbox(0.006, 0.004, 0.112, 0.0015, 1), M.steel, [-0.0345, 0.044, -0.025]);
  B.add(rbox(0.006, 0.004, 0.112, 0.0015, 1), M.steel, [-0.0345, 0.058, -0.025]);

  /* ---- right-side ejection port & bolt (largely hidden, completes model) - */
  B.add(rbox(0.004, 0.022, 0.082, 0.0018, 1), M.void, [0.032, 0.02, -0.055]);
  B.add(rbox(0.006, 0.016, 0.058, 0.002, 1), M.steel, [0.033, 0.02, -0.048]);
  B.add(rbox(0.008, 0.006, 0.02, 0.002, 1), M.steel, [0.035, 0.038, -0.06]);

  /* ---- trigger guard + grip ---------------------------------------------- */
  B.add(rbox(0.016, 0.042, 0.009, 0.003, 2), M.dark, [0, -0.062, -0.043]);
  B.add(rbox(0.016, 0.008, 0.096, 0.003, 2), M.dark, [0, -0.084, -0.002]);
  B.add(rbox(0.016, 0.024, 0.009, 0.003, 2), M.dark, [0, -0.073, 0.042]);

  B.add(rbox(0.04, 0.118, 0.054, 0.013, 3), M.rubber, [0, -0.1, 0.044], [-0.28, 0, 0]);
  // bakelite side panels on the grip
  B.add(rbox(0.006, 0.09, 0.041, 0.004, 2), M.bakelite, [-0.0208, -0.1, 0.0445], [-0.28, 0, 0]);
  B.add(rbox(0.006, 0.09, 0.041, 0.004, 2), M.bakelite, [0.0208, -0.1, 0.0445], [-0.28, 0, 0]);
  // grip grooves (rear)
  for (let i = 0; i < 4; i++) {
    B.add(rbox(0.036, 0.004, 0.006, 0.0015, 1), M.black, [0, -0.07 - i * 0.022, 0.072 + i * 0.006], [-0.28, 0, 0]);
  }
  // grip cap + lanyard ring
  B.add(rbox(0.044, 0.013, 0.058, 0.004, 2), M.dark, [0, -0.16, 0.0615], [-0.28, 0, 0]);
  B.add(torusX(0.0095, 0.0026, 6, 20), M.steel, [0, -0.172, 0.072], [0.3, 0, 0]);

  /* ---- stock -------------------------------------------------------------- */
  B.add(rbox(0.052, 0.06, 0.08, 0.009, 2), M.dark, [0, 0.02, 0.125]);
  B.add(rbox(0.04, 0.028, 0.13, 0.01, 2), M.dark, [0, 0.038, 0.19]);
  B.add(rbox(0.032, 0.013, 0.136, 0.005, 2), M.dark, [0, -0.012, 0.196]);
  B.add(rbox(0.028, 0.054, 0.015, 0.004, 2), M.dark, [0, 0.012, 0.247]);
  // padded dark leather cheek rest + slim bone enamel badge & red piping
  B.add(rbox(0.042, 0.016, 0.09, 0.007, 3), M.leather, [0, 0.051, 0.188]);
  B.add(rbox(0.022, 0.003, 0.034, 0.0016, 2), M.cream, [0, 0.0596, 0.19]);
  B.add(rbox(0.003, 0.004, 0.03, 0.0012, 1), M.red, [-0.0222, 0.05, 0.19]);
  // slim rubber butt pad
  B.add(rbox(0.048, 0.09, 0.02, 0.007, 2), M.rubber, [0, 0.008, 0.258]);
  for (let i = 0; i < 3; i++) {
    B.add(rbox(0.05, 0.007, 0.008, 0.002, 1), M.black, [0, 0.04 - i * 0.028, 0.266]);
  }
  B.add(torusX(0.011, 0.0028, 6, 20), M.steel, [-0.031, 0.022, 0.132]);
  B.add(torusX(0.0095, 0.0026, 6, 20), M.steel, [-0.04, -0.022, -0.36]);
  // stock adjustment latch
  B.add(rbox(0.012, 0.014, 0.026, 0.003, 1), M.steel, [-0.028, 0.036, 0.146]);

  /* ======================================================================= *
   *  MEMORY-CELL SOCKET (left flank, forward receiver)
   *  The cell itself is an animated group built later; the socket is static.
   * ======================================================================= */
  const CELL_POS = new THREE.Vector3(-0.058, 0.006, -0.17);
  // socket backplate, upper/lower lips, deep recess + cold strip behind the cell
  B.add(rbox(0.018, 0.09, 0.074, 0.006, 2), M.black, [-0.035, 0.006, -0.17]);
  B.add(rbox(0.026, 0.012, 0.062, 0.004, 2), M.dark, [-0.042, 0.058, -0.17]);
  B.add(rbox(0.026, 0.012, 0.062, 0.004, 2), M.dark, [-0.042, -0.046, -0.17]);
  B.add(rbox(0.008, 0.064, 0.052, 0.004, 1), M.void, [-0.046, 0.006, -0.171]);
  B.add(rbox(0.004, 0.064, 0.009, 0.0016, 1), M.cyan, [-0.0505, 0.004, -0.17]);
  // collar rings that hold the cell caps
  B.add(torusY(0.0275, 0.0032, 8, 28), M.steel, [-0.058, 0.052, -0.17]);
  B.add(torusY(0.0275, 0.0032, 8, 28), M.steel, [-0.058, -0.04, -0.17]);
  // latch blocks + power conduit stubs
  B.add(rbox(0.014, 0.01, 0.034, 0.003, 1), M.dark, [-0.058, 0.062, -0.128]);
  B.add(rbox(0.014, 0.01, 0.034, 0.003, 1), M.dark, [-0.058, -0.05, -0.128]);
  B.add(rbox(0.008, 0.01, 0.022, 0.003, 1), M.copper, [-0.046, 0.026, -0.13]);
  B.add(rbox(0.008, 0.01, 0.022, 0.003, 1), M.copper, [-0.046, -0.014, -0.13]);

  /* ======================================================================= *
   *  VENTED HEAT SHROUD + COILS
   * ======================================================================= */
  // rear collar joining receiver
  B.add(rbox(0.054, 0.064, 0.03, 0.007, 2), M.dark, [0, 0.012, -0.318]);
  B.add(torusZ(0.028, 0.0028, 8, 24), M.steel, [0, 0.012, -0.303]);
  // octagonal cooling ribs (flat-topped)
  const ribZ = [-0.368, -0.404, -0.44, -0.476, -0.512, -0.548];
  for (const zz of ribZ) {
    const g = new THREE.CylinderGeometry(0.0365, 0.0365, 0.014, 8, 1);
    g.rotateX(Math.PI / 2);
    g.rotateZ(Math.PI / 8);
    B.add(g, M.dark, [0, 0.012, zz]);
  }
  // longitudinal spines
  B.add(rbox(0.03, 0.012, 0.23, 0.004, 2), M.dark, [0, 0.048, -0.452]); // top cover
  B.add(rbox(0.008, 0.024, 0.226, 0.003, 2), M.dark, [0.035, 0.012, -0.452]); // right spine
  B.add(rbox(0.018, 0.01, 0.224, 0.003, 2), M.dark, [0, -0.024, -0.452]); // bottom spine
  B.add(rbox(0.008, 0.014, 0.024, 0.003, 2), M.dark, [-0.036, -0.012, -0.56]); // left nose block
  // memory-plasma core visible between the ribs
  B.add(cylZ(0.0168, 0.0168, 0.194, 18, true), M.glow, [0, 0.012, -0.452]);
  for (const zz of [-0.386, -0.422, -0.458, -0.494, -0.53]) {
    B.add(new THREE.TorusGeometry(0.0215, 0.0034, 8, 26), M.copper, [0, 0.012, zz]);
  }
  // guide rods flanking the core, visible in the vent gaps
  for (const yy of [0.0, 0.024]) {
    B.add(cylZ(0.0022, 0.0022, 0.2, 6), M.steel, [0.026, yy, -0.452]);
    B.add(cylZ(0.0022, 0.0022, 0.2, 6), M.steel, [-0.026, yy, -0.452]);
  }
  // left shroud enamel plate
  B.add(rbox(0.007, 0.052, 0.116, 0.004, 2), M.black, [-0.0358, 0.012, -0.49]);
  B.add(rbox(0.008, 0.044, 0.108, 0.004, 3), M.cream, [-0.0384, 0.012, -0.49]);
  // shroud plate rivets
  for (const zz of [-0.54, -0.44]) {
    B.add(cylX(0.0024, 0.0024, 0.007, 8), M.steelLight, [-0.0442, 0.012, zz]);
  }

  /* ======================================================================= *
   *  FOREGRIP
   * ======================================================================= */
  B.add(rbox(0.038, 0.026, 0.066, 0.006, 2), M.dark, [0, -0.038, -0.412]);
  B.add(rbox(0.03, 0.01, 0.074, 0.003, 2), M.steel, [0, -0.05, -0.412]);
  const fgTop = new THREE.Vector3(0, -0.052, -0.406);
  const fgBot = new THREE.Vector3(0, -0.162, -0.447);
  const fgDir = fgBot.clone().sub(fgTop);
  const fgLen = fgDir.length();
  fgDir.normalize();
  const fgCenter = fgTop.clone().add(fgBot).multiplyScalar(0.5);
  _q2.setFromUnitVectors(new THREE.Vector3(0, 1, 0), fgDir);
  const fgFrame = new THREE.Matrix4().compose(fgCenter, _q2, new THREE.Vector3(1, 1, 1));
  B.add(new THREE.CylinderGeometry(0.018, 0.0205, fgLen - 0.016, 18, 4), M.rubber, [0, 0, 0], [0, 0, 0], 1, fgFrame);
  for (let i = 0; i < 6; i++) {
    B.add(torusY(0.0193 + i * 0.0003, 0.0019, 6, 22), M.black, [0, -0.044 + i * 0.016, 0], [0, 0, 0], 1, fgFrame);
  }
  B.add(new THREE.CylinderGeometry(0.0208, 0.0208, 0.012, 18, 1, true), M.red, [0, 0.048, 0], [0, 0, 0], 1, fgFrame);
  B.add(rbox(0.044, 0.012, 0.046, 0.005, 2), M.dark, [0, -fgLen * 0.5 - 0.004, 0], [0, 0, 0], 1, fgFrame);
  B.add(torusX(0.009, 0.0025, 6, 18), M.steel, [0, -fgLen * 0.5 - 0.016, 0], [0, 0, 0], 1, fgFrame);

  /* ======================================================================= *
   *  BARREL, EXPOSED COILS, COMPENSATOR
   * ======================================================================= */
  B.add(cylZ(0.0094, 0.0094, 0.18, 16), M.steel, [0, BORE_Y, -0.648]);
  B.add(cylZ(0.0118, 0.0118, 0.072, 18, true), M.glow, [0, BORE_Y, -0.612]);
  for (const zz of [-0.584, -0.602, -0.62, -0.638]) {
    B.add(new THREE.TorusGeometry(0.0148, 0.0032, 8, 26), M.copper, [0, BORE_Y, zz]);
  }
  B.add(cylZ(0.0132, 0.0132, 0.014, 18), M.red, [0, BORE_Y, -0.662]);
  B.add(cylZ(0.0215, 0.0215, 0.02, 14), M.dark, [0, BORE_Y, -0.676]);
  B.add(torusZ(0.0215, 0.0022, 8, 24), M.steel, [0, BORE_Y, -0.666]);
  B.add(torusZ(0.0216, 0.002, 8, 24), M.steel, [0, BORE_Y, -0.686]);

  // muzzle brake body
  B.add(cylZ(0.0238, 0.0238, 0.046, 16), M.steel, [0, BORE_Y, -0.714]);
  B.add(cylZ(0.0264, 0.024, 0.016, 16), M.dark, [0, BORE_Y, -0.745]);
  B.add(cylZ(0.0228, 0.0264, 0.01, 16), M.steel, [0, BORE_Y, -0.758]);
  B.add(cylZ(0.0252, 0.0252, 0.013, 16), M.red, [0, BORE_Y, -0.696]);
  B.add(torusZ(0.0245, 0.0015, 6, 24), M.steelLight, [0, BORE_Y, -0.728]);
  B.add(torusZ(0.0245, 0.0015, 6, 24), M.steelLight, [0, BORE_Y, -0.738]);
  // dark bore + glowing ring
  B.add(cylZ(0.007, 0.007, 0.008, 14), M.void, [0, BORE_Y, -0.76]);
  B.add(new THREE.TorusGeometry(0.0078, 0.0015, 6, 22), M.cyan, [0, BORE_Y, -0.766]);
  // brake ports (sides + top)
  for (const zz of [-0.706, -0.72, -0.734]) {
    B.add(rbox(0.006, 0.0105, 0.0085, 0.0025, 1), M.void, [0.0232, BORE_Y, zz]);
    B.add(rbox(0.006, 0.0105, 0.0085, 0.0025, 1), M.void, [-0.0232, BORE_Y, zz]);
  }
  for (const zz of [-0.71, -0.726]) {
    B.add(rbox(0.011, 0.005, 0.0085, 0.0022, 1), M.void, [0, 0.0348, zz]);
  }
  // three-prong flash hider
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
    const px = Math.cos(a) * 0.0172;
    const py = BORE_Y + Math.sin(a) * 0.0172;
    B.add(rbox(0.0098, 0.0098, 0.03, 0.003, 2), M.dark, [px, py, -0.772], [0, 0, a]);
    B.add(rbox(0.0112, 0.0045, 0.008, 0.0018, 1), M.red, [px, py, -0.783], [0, 0, a]);
  }

  /* ======================================================================= *
   *  CABLES / CONDUITS (power feed from cell to shroud)
   * ======================================================================= */
  const cablePts1 = [
    new THREE.Vector3(-0.06, -0.046, -0.172),
    new THREE.Vector3(-0.074, -0.054, -0.208),
    new THREE.Vector3(-0.07, -0.05, -0.264),
    new THREE.Vector3(-0.056, -0.04, -0.314),
    new THREE.Vector3(-0.044, -0.024, -0.346),
  ];
  const curve1 = new THREE.CatmullRomCurve3(cablePts1);
  B.addRaw(new THREE.TubeGeometry(curve1, 40, 0.0046, 7, false), M.rubber);
  B.add(new THREE.SphereGeometry(0.0062, 10, 8), M.brass, [-0.06, -0.046, -0.172]);
  B.add(new THREE.SphereGeometry(0.0062, 10, 8), M.brass, [-0.044, -0.024, -0.346]);
  const cablePts2 = [
    new THREE.Vector3(-0.062, -0.052, -0.176),
    new THREE.Vector3(-0.07, -0.062, -0.214),
    new THREE.Vector3(-0.064, -0.058, -0.268),
    new THREE.Vector3(-0.05, -0.048, -0.32),
    new THREE.Vector3(-0.038, -0.03, -0.344),
  ];
  B.addRaw(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts2), 36, 0.0024, 6, false), M.steel);
  B.add(new THREE.SphereGeometry(0.004, 8, 6), M.brass, [-0.038, -0.03, -0.344]);
  // two clipped cable saddles on the receiver flank
  B.add(rbox(0.008, 0.012, 0.012, 0.003, 1), M.steel, [-0.073, -0.052, -0.26]);
  B.add(rbox(0.008, 0.012, 0.012, 0.003, 1), M.steel, [-0.057, -0.042, -0.316]);
  // machined band just ahead of the shroud
  B.add(torusZ(0.0375, 0.0017, 6, 28), M.steel, [0, 0.012, -0.566]);

  /* ======================================================================= *
   *  HEX BOLTS / PINS
   * ======================================================================= */
  const bolts = [
    [-0.0336, 0.031, 0.086, 0.003],
    [-0.0336, -0.03, 0.086, 0.003],
    [-0.0336, 0.031, 0.054, 0.0026],
    [-0.0346, 0.012, -0.368, 0.0026],
    [-0.0346, 0.012, -0.404, 0.0026],
    [-0.0245, 0.052, 0.238, 0.0026],
    [0.034, 0.012, -0.368, 0.0026],
    [0.034, 0.012, -0.404, 0.0026],
  ];
  for (const [bx, by, bz, br] of bolts) {
    B.add(cylX(br, br, 0.008, 6), M.steelLight, [bx, by, bz]);
  }

  /* ======================================================================= *
   *  DECALS (kept as individual transparent overlays)
   * ======================================================================= */
  const decalMeshes = [];
  function addDecal(geo, mat, p, r) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p[0], p[1], p[2]);
    m.rotation.set(r[0], r[1], r[2]);
    m.renderOrder = 3;
    m.frustumCulled = false;
    gun.add(m);
    decalMeshes.push(m);
    return m;
  }
  addDecal(new THREE.PlaneGeometry(0.126, 0.063), decals.echo, [-0.0404, 0.006, -0.03], [0, -Math.PI / 2, 0]);
  addDecal(new THREE.PlaneGeometry(0.102, 0.0287), decals.pamyat, [-0.0429, 0.012, -0.49], [0, -Math.PI / 2, 0]);
  addDecal(new THREE.PlaneGeometry(0.062, 0.0272), decals.warn, [0, 0.0548, -0.388], [-Math.PI / 2, 0, 0]);
  addDecal(new THREE.CircleGeometry(0.0157, 32), decals.dial, [-0.0358, 0.018, 0.063], [0, -Math.PI / 2, 0]);

  /* ======================================================================= *
   *  GLOVED HANDS & FOREARMS
   *  right hand wraps the raked pistol grip, left hand wraps the angled
   *  foregrip. Everything is sculpted from leather capsules, knuckle armour
   *  plates, cuffs and fabric sleeves.
   * ======================================================================= */
  const GRIP_CENTER = new THREE.Vector3(0, -0.1, 0.044);
  const rightFrame = rotMat([GRIP_CENTER.x, GRIP_CENTER.y, GRIP_CENTER.z], -0.28, 0, 0);
  const leftFrame = frameAt([fgCenter.x, fgCenter.y, fgCenter.z], [0, 0.935, 0.355], [0, 0.25, 1]);

  /** Wrap a capsule chain (gloved finger) in a frame. */
  function addFingerChain(pts, radii, frame, mat = M.leather) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ra = radii[i];
      const rb = radii[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz);
      const rad = (ra + rb) * 0.5;
      const g = new THREE.CapsuleGeometry(rad, Math.max(0.002, len - 2 * rad), 5, 10);
      _q2.setFromUnitVectors(_v3a.set(0, 1, 0), _v3b.set(dx / len, dy / len, dz / len));
      _m4b.compose(
        _v3c.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5),
        _q2,
        _v3d.set(1, 1, 1)
      );
      g.applyMatrix4(_m4b);
      B.add(g, mat, [0, 0, 0], [0, 0, 0], 1, frame);
      if (i < pts.length - 2) {
        B.add(new THREE.SphereGeometry(rb * 1.02, 10, 8), mat, [b[0], b[1], b[2]], [0, 0, 0], 1, frame);
      }
    }
  }

  function addDecalInFrame(geo, mat, frame, p, r = [0, 0, 0]) {
    const local = rotMat(p, r[0], r[1], r[2]);
    const world = frame.clone().multiply(local);
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false;
    m.matrix.copy(world);
    m.matrixWorldNeedsUpdate = true;
    m.renderOrder = 3;
    m.frustumCulled = false;
    gun.add(m);
    decalMeshes.push(m);
    return m;
  }

  /* ---- RIGHT HAND (pistol grip) ------------------------------------------ */
  {
    // back of hand / palm
    B.add(rbox(0.034, 0.088, 0.08, 0.014, 3), M.leather, [0.048, -0.016, 0.024], [0.04, 0.14, 0.05], 1, rightFrame);
    // back-of-hand armour plate + ochre stripe + screws
    B.add(rbox(0.012, 0.058, 0.056, 0.005, 2), M.gloveArmor, [0.066, -0.014, 0.024], [0.04, 0.14, 0.05], 1, rightFrame);
    B.add(rbox(0.004, 0.011, 0.044, 0.0016, 1), M.red, [0.073, 0.006, 0.022], [0.04, 0.14, 0.05], 1, rightFrame);
    B.add(cylX(0.003, 0.003, 0.007, 6), M.steelLight, [0.071, -0.036, 0.002], [0, 0, 0], 1, rightFrame);
    B.add(cylX(0.003, 0.003, 0.007, 6), M.steelLight, [0.071, -0.036, 0.042], [0, 0, 0], 1, rightFrame);
    // four curled fingers wrapping the front of the grip, tips on the left flank
    const rYs = [0.02, -0.004, -0.028, -0.052];
    for (let i = 0; i < rYs.length; i++) {
      const y = rYs[i];
      const w = i === 0 ? 0.004 : 0;
      addFingerChain(
        [
          [0.04, y + w, 0.022],
          [0.043, y + w - 0.003, -0.01],
          [0.03, y + w - 0.006, -0.033],
          [0.005, y + w - 0.008, -0.043],
          [-0.021, y + w - 0.008, -0.035],
          [-0.035, y + w - 0.006, -0.018],
        ],
        [0.0112, 0.0112, 0.0108, 0.0102, 0.0096, 0.0088],
        rightFrame
      );
      // knuckle guard on the finger base
      B.add(rbox(0.011, 0.022, 0.028, 0.004, 2), M.gloveArmor, [0.052, y + w, 0.003], [0, 0.18, 0.06], 1, rightFrame);
      // fingertip pad
      B.add(rbox(0.009, 0.016, 0.014, 0.003, 1), M.gloveArmor, [-0.036, y + w - 0.006, -0.022], [0.2, 0.35, 0], 1, rightFrame);
    }
    // thumb wraps along the left side of the grip (hero detail from the camera)
    addFingerChain(
      [
        [-0.026, 0.038, 0.048],
        [-0.044, 0.028, 0.026],
        [-0.045, 0.01, -0.002],
        [-0.036, -0.008, -0.026],
      ],
      [0.0146, 0.0138, 0.0122, 0.0104],
      rightFrame
    );
    B.add(rbox(0.012, 0.034, 0.024, 0.005, 2), M.gloveArmor, [-0.054, 0.016, 0.01], [0.3, 0.05, -0.16], 1, rightFrame);
    B.add(rbox(0.01, 0.022, 0.017, 0.004, 1), M.gloveArmor, [-0.048, -0.006, -0.022], [0.35, 0.1, -0.2], 1, rightFrame);
    B.add(rbox(0.004, 0.007, 0.022, 0.0015, 1), M.red, [-0.061, 0.014, 0.008], [0.3, 0.05, -0.16], 1, rightFrame);
    // glove seam at the wrist
    B.add(torusY(0.036, 0.0032, 6, 24), M.black, [0.044, -0.08, 0.046], [0, 0, 0], 1, rightFrame);
  }

  /* ---- LEFT HAND (angled foregrip) --------------------------------------- */
  {
    // back of hand / palm
    B.add(rbox(0.034, 0.09, 0.078, 0.014, 3), M.leather, [-0.058, 0.0, 0.012], [0, -0.12, 0.03], 1, leftFrame);
    // large armour plate on the back of the hand, facing the camera
    B.add(rbox(0.012, 0.066, 0.058, 0.006, 2), M.gloveArmor, [-0.077, 0.0, 0.01], [0, 0.08, 0.02], 1, leftFrame);
    B.add(rbox(0.004, 0.013, 0.046, 0.0018, 1), M.red, [-0.085, 0.022, 0.01], [0, 0.08, 0.02], 1, leftFrame);
    B.add(rbox(0.003, 0.026, 0.003, 0.001, 1), M.black, [-0.0855, 0.0, 0.01], [0, 0.08, 0.02], 1, leftFrame);
    for (const [sy, sz] of [[0.026, 0.032], [-0.026, 0.032], [0.026, -0.014], [-0.026, -0.014]]) {
      B.add(cylX(0.0032, 0.0032, 0.008, 6), M.steelLight, [-0.085, sy, sz + 0.008], [0, 0, 0], 1, leftFrame);
    }
    // four fingers curling around the front of the foregrip
    const lYs = [0.036, 0.012, -0.012, -0.036];
    for (let i = 0; i < lYs.length; i++) {
      const y = lYs[i];
      const w = i === 0 ? -0.002 : 0;
      addFingerChain(
        [
          [-0.046, y + w, 0.018],
          [-0.045, y + w - 0.002, -0.012],
          [-0.028, y + w - 0.004, -0.032],
          [-0.002, y + w - 0.005, -0.039],
          [0.024, y + w - 0.005, -0.032],
          [0.038, y + w - 0.004, -0.014],
        ],
        [0.0118, 0.0118, 0.0112, 0.0106, 0.0098, 0.0088],
        leftFrame
      );
      // knuckle guard on the front-left bend
      B.add(rbox(0.011, 0.023, 0.032, 0.004, 2), M.gloveArmor, [-0.061, y + w, -0.018], [0.1, 0.08, 0.03], 1, leftFrame);
      // fingertip pad wrapping to the far side
      B.add(rbox(0.012, 0.016, 0.015, 0.003, 1), M.gloveArmor, [0.04, y + w - 0.004, -0.014], [0.2, -0.25, 0], 1, leftFrame);
    }
    // thumb across the top-back of the grip, toward the camera
    addFingerChain(
      [
        [-0.046, 0.046, 0.03],
        [-0.04, 0.054, 0.048],
        [-0.016, 0.056, 0.046],
        [0.01, 0.052, 0.034],
        [0.026, 0.044, 0.018],
      ],
      [0.0148, 0.0142, 0.0132, 0.0118, 0.0102],
      leftFrame
    );
    B.add(rbox(0.014, 0.028, 0.03, 0.005, 2), M.gloveArmor, [-0.026, 0.065, 0.046], [0.15, 0.1, 0.1], 1, leftFrame);
    B.add(rbox(0.004, 0.026, 0.013, 0.0015, 1), M.red, [-0.026, 0.065, 0.064], [0.15, 0.1, 0.1], 1, leftFrame);
    // glove cuff seam
    B.add(torusY(0.036, 0.0034, 6, 24), M.black, [-0.056, -0.062, 0.045], [0, 0, 0], 1, leftFrame);
  }

  /* ---- FOREARMS, CUFFS, SLEEVES, BRACER ---------------------------------- */
  function buildArm(wrist, elbow, rW, rE, zHint, side) {
    const dir = elbow.clone().sub(wrist);
    const L = dir.length();
    dir.normalize();
    const F = frameAt([wrist.x, wrist.y, wrist.z], [dir.x, dir.y, dir.z], zHint);
    const radAt = (y) => lerp(rW * 1.1, rE, clamp((y - 0.06) / (L - 0.06), 0, 1));

    // gauntlet over the wrist (leather)
    B.add(new THREE.CylinderGeometry(rW * 0.93, rW * 1.12, 0.1, 18, 3), M.leather, [0, 0.04, 0], [0, 0, 0], 1, F);
    // heavy fabric sleeve
    B.add(new THREE.CylinderGeometry(rW * 1.11, rE, L - 0.05, 22, 6), M.fabric, [0, 0.05 + (L - 0.05) / 2, 0], [0, 0, 0], 1, F);
    // wide leather cuff strap + buckle + ochre tab
    B.add(new THREE.CylinderGeometry(rW * 1.17, rW * 1.19, 0.044, 22, 1, true), M.leather, [0, 0.083, 0], [0, 0, 0], 1, F);
    B.add(rbox(0.026, 0.022, 0.009, 0.003, 1), M.steel, [0.0, 0.083, rW * 1.19 + 0.003], [0, 0, 0], 1, F);
    B.add(rbox(0.007, 0.03, 0.005, 0.0015, 1), M.red, [0.03, 0.083, rW * 1.17 + 0.002], [0, 0, 0], 1, F);
    // red piping around the glove / sleeve seam
    B.add(torusY(rW * 1.13, 0.0024, 6, 26), M.red, [0, 0.058, 0], [0, 0, 0], 1, F);
    // sleeve folds (soft cloth ridges)
    for (const yy of [0.205, 0.33, 0.47]) {
      if (yy < L - 0.03) {
        B.add(torusY(radAt(yy), 0.0045, 7, 28), M.fabric, [0, yy, 0], [0, 0, 0], 1, F);
        B.add(torusY(radAt(yy) + 0.002, 0.0024, 5, 24), M.black, [0.002, yy + 0.009, 0], [0, 0, 0], 1, F);
      }
    }
    // sleeve bands: ochre-red + bone
    const bandY = 0.26;
    B.add(new THREE.CylinderGeometry(radAt(bandY) + 0.0018, radAt(bandY) + 0.0018, 0.024, 24, 1, true), M.red, [0, bandY, 0], [0, 0, 0], 1, F);
    B.add(new THREE.CylinderGeometry(radAt(bandY + 0.038) + 0.0018, radAt(bandY + 0.038) + 0.0018, 0.012, 24, 1, true), M.cream, [0, bandY + 0.038, 0], [0, 0, 0], 1, F);

    if (side === 'L') {
      // wrist bracer with a tiny cyan memory readout — hero lower-frame detail
      const by = 0.16;
      const bz = radAt(by) + 0.004;
      B.add(rbox(0.062, 0.102, 0.018, 0.006, 2), M.gloveArmor, [0, by, bz], [0, 0, 0], 1, F);
      B.add(rbox(0.046, 0.058, 0.008, 0.004, 2), M.black, [0, by + 0.004, bz + 0.011], [0, 0, 0], 1, F);
      B.add(rbox(0.044, 0.006, 0.008, 0.002, 1), M.red, [0, by + 0.043, bz + 0.008], [0, 0, 0], 1, F);
      B.add(rbox(0.044, 0.006, 0.008, 0.002, 1), M.steel, [0, by - 0.044, bz + 0.008], [0, 0, 0], 1, F);
      for (const [sx, sy] of [[-0.025, 0.042], [0.025, 0.042], [-0.025, -0.043], [0.025, -0.043]]) {
        B.add(cylX(0.0031, 0.0031, 0.008, 6), M.steelLight, [sx, by + sy, bz + 0.007], [0, 0, 0], 1, F);
      }
      // side wings hugging the arm
      B.add(rbox(0.014, 0.09, 0.046, 0.005, 2), M.gloveArmor, [-0.034, by, bz - 0.012], [0, 0.5, 0], 1, F);
      B.add(rbox(0.014, 0.09, 0.046, 0.005, 2), M.gloveArmor, [0.034, by, bz - 0.012], [0, -0.5, 0], 1, F);
      for (const sy of [-0.04, 0.043]) {
        B.add(new THREE.CylinderGeometry(radAt(by + sy) + 0.005, radAt(by + sy) + 0.005, 0.012, 22, 1, true), M.black, [0, by + sy, 0], [0, 0, 0], 1, F);
      }
      addDecalInFrame(new THREE.PlaneGeometry(0.038, 0.0214), decals.bracer, F, [0, by + 0.004, bz + 0.0149], [0, 0, 0]);
      // stitched emblem patch on the sleeve
      addDecalInFrame(new THREE.PlaneGeometry(0.046, 0.0345), decals.patch, F, [0.012, 0.355, radAt(0.355) + 0.0015], [0, 0, 0]);
    } else {
      // right forearm: small utility strap + red tab
      const by = 0.19;
      B.add(new THREE.CylinderGeometry(radAt(by) + 0.004, radAt(by) + 0.004, 0.028, 22, 1, true), M.black, [0, by, 0], [0, 0, 0], 1, F);
      B.add(rbox(0.03, 0.024, 0.01, 0.003, 1), M.gloveArmor, [0, by, radAt(by) + 0.008], [0, 0, 0], 1, F);
      B.add(rbox(0.006, 0.03, 0.005, 0.0015, 1), M.red, [-0.024, by, radAt(by) + 0.004], [0, 0, 0], 1, F);
    }
  }

  // right arm: wrist below the grip, elbow back-down-right (off-screen)
  buildArm(
    new THREE.Vector3(0.044, -0.166, 0.111),
    new THREE.Vector3(0.2, -0.43, 0.42),
    0.032,
    0.044,
    [0.25, 0.55, 0.8],
    'R'
  );
  // left arm: wrist below the foregrip, elbow reaching down-left-back
  buildArm(
    new THREE.Vector3(-0.05, -0.175, -0.41),
    new THREE.Vector3(-0.27, -0.45, 0.32),
    0.03,
    0.042,
    [-0.2, 0.5, 0.85],
    'L'
  );

  // assemble static geometry into a few merged draw calls
  const staticMeshCount = B.build(gun);

  /* ======================================================================= *
   *  MEMORY CELL (animated, removable) — cyan plasma canister on the left flank
   * ======================================================================= */
  const cellGroup = new THREE.Group();
  cellGroup.name = 'MemoryCell';
  cellGroup.position.copy(CELL_POS);
  gun.add(cellGroup);
  let cellMeshCount = 0;
  {
    const CB = new GeoBatch();
    // vertical plasma core + outer glass sleeve (the camera sees its glowing flank)
    CB.add(new THREE.CylinderGeometry(0.015, 0.015, 0.07, 20, 1, true), M.glow, [0, 0, 0]);
    CB.add(new THREE.CylinderGeometry(0.0192, 0.0192, 0.066, 22, 1, true), M.glass, [0, 0, 0]);
    // machined end caps
    CB.add(rbox(0.047, 0.022, 0.047, 0.012, 3), M.dark, [0, 0.044, 0]);
    CB.add(rbox(0.047, 0.022, 0.047, 0.012, 3), M.dark, [0, -0.044, 0]);
    CB.add(torusY(0.0228, 0.0022, 8, 28), M.steelLight, [0, 0.033, 0]);
    CB.add(torusY(0.0228, 0.0022, 8, 28), M.steelLight, [0, -0.033, 0]);
    // red band, contact dial & glow status ring on top
    CB.add(new THREE.CylinderGeometry(0.0244, 0.0244, 0.01, 20), M.red, [0, 0.053, 0]);
    CB.add(new THREE.CylinderGeometry(0.0115, 0.0115, 0.014, 16), M.steel, [0, 0.062, 0]);
    CB.add(torusY(0.0115, 0.0016, 6, 20), M.steelLight, [0, 0.069, 0]);
    CB.add(rbox(0.004, 0.005, 0.014, 0.0012, 1), M.black, [0, 0.0705, 0]);
    CB.add(torusY(0.0168, 0.0018, 6, 24), M.cyan, [0, 0.057, 0]);
    // three guard rods around the glass (camera-facing side left open) + brackets
    for (const a of [Math.PI / 3, Math.PI, (Math.PI * 5) / 3]) {
      CB.add(new THREE.CylinderGeometry(0.0024, 0.0024, 0.084, 6), M.steel, [Math.cos(a) * 0.0246, 0, Math.sin(a) * 0.0246]);
    }
    CB.add(torusY(0.0246, 0.0023, 6, 28), M.dark, [0, 0.026, 0]);
    CB.add(torusY(0.0246, 0.0023, 6, 28), M.dark, [0, -0.026, 0]);
    cellMeshCount = CB.build(cellGroup);
  }

  /* ======================================================================= *
   *  CHARGING HANDLE (animated on fire + reload)
   * ======================================================================= */
  const chargeGroup = new THREE.Group();
  chargeGroup.name = 'ChargingHandle';
  chargeGroup.position.set(0, 0.053, -0.012);
  gun.add(chargeGroup);
  {
    const CH = new GeoBatch();
    CH.add(rbox(0.014, 0.018, 0.034, 0.003, 2), M.steel, [-0.036, 0, 0.004]);
    CH.add(cylX(0.0054, 0.0054, 0.034, 12), M.steel, [-0.053, 0, 0.004]);
    CH.add(cylX(0.0112, 0.0112, 0.02, 16), M.dark, [-0.069, 0, 0.004]);
    CH.add(torusX(0.0112, 0.0015, 6, 22), M.steelLight, [-0.072, 0, 0.004]);
    CH.add(torusX(0.0112, 0.0015, 6, 22), M.steelLight, [-0.064, 0, 0.004]);
    CH.add(rbox(0.022, 0.005, 0.007, 0.0015, 1), M.red, [-0.069, 0.011, 0.004]);
    CH.add(torusX(0.0078, 0.0014, 6, 18), M.steelLight, [-0.079, 0, 0.004]);
    CH.build(chargeGroup);
  }

  /* ======================================================================= *
   *  TRIGGER (pivots on fire)
   * ======================================================================= */
  const triggerMesh = new THREE.Mesh(rbox(0.0065, 0.03, 0.0065, 0.0025, 2).translate(0, -0.015, 0), M.steel);
  triggerMesh.position.set(0, -0.048, -0.012);
  triggerMesh.rotation.x = -0.22;
  triggerMesh.frustumCulled = false;
  triggerMesh.name = 'Trigger';
  gun.add(triggerMesh);

  /* ======================================================================= *
   *  MUZZLE FLASH (additive planes + ember pool + brief point light)
   * ======================================================================= */
  const flashGroup = new THREE.Group();
  flashGroup.name = 'MuzzleFlash';
  flashGroup.position.set(MUZZLE.x, MUZZLE.y, MUZZLE.z + 0.004);
  gun.add(flashGroup);
  const flashJetMat = flashMat.clone();
  flashJetMat.color = new THREE.Color().setRGB(0.86, 1.12, 1.24);
  allMaterials.push(flashJetMat);

  const flashPlanes = [];
  const mkFlash = (w, h, x, y, z, mat, dz = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.z = dz;
    m.renderOrder = 20;
    m.frustumCulled = false;
    m.matrixAutoUpdate = true;
    flashGroup.add(m);
    flashPlanes.push(m);
    return m;
  };
  const flashMain = mkFlash(0.3, 0.3, 0, 0, 0.0, flashMat);
  const flashDiagA = mkFlash(0.25, 0.09, 0, 0, 0.002, flashJetMat, 0.7);
  const flashDiagB = mkFlash(0.25, 0.09, 0, 0, 0.002, flashJetMat, -0.7);
  const flashStreakH = mkFlash(0.56, 0.11, 0, 0.005, 0.006, flashJetMat);
  const flashStreakV = mkFlash(0.11, 0.48, 0, 0.03, 0.004, flashJetMat);
  const flashDepth = mkFlash(0.2, 0.2, 0, 0, -0.085, flashJetMat);
  flashGroup.visible = false;

  // ember pool (one instanced draw call)
  const EMBER_N = 10;
  const embers = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), emberMat, EMBER_N);
  embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  embers.frustumCulled = false;
  embers.renderOrder = 18;
  embers.name = 'MuzzleEmbers';
  gun.add(embers);
  const emberPos = new Float32Array(EMBER_N * 3);
  const emberVel = new Float32Array(EMBER_N * 3);
  const emberLife = new Float32Array(EMBER_N);
  const emberMax = new Float32Array(EMBER_N);
  const emberSize = new Float32Array(EMBER_N);
  let emberCursor = 0;
  let emberActive = 0;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < EMBER_N; i++) {
    dummy.position.set(0, 0, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    embers.setMatrixAt(i, dummy.matrix);
  }
  embers.instanceMatrix.needsUpdate = true;

  const flashLight = new THREE.PointLight(0xbdf7ff, 0, 5.0, 2);
  flashLight.position.set(MUZZLE.x, MUZZLE.y, MUZZLE.z - 0.05);
  flashLight.visible = false;
  gun.add(flashLight);

  const muzzleMarker = new THREE.Object3D();
  muzzleMarker.name = 'Muzzle';
  muzzleMarker.position.copy(MUZZLE);
  gun.add(muzzleMarker);

  /* ======================================================================= *
   *  SHORT-RANGE CAMERA-LOCAL LIGHTS
   *  Warm key from upper-left (interior / sodium spill) + cold cyan bounce
   *  off the memory cell. They only reach the viewmodel and immediate world.
   * ======================================================================= */
  const keyLight = new THREE.PointLight(0xffb27a, 3.0, 2.6, 2);
  keyLight.position.set(-0.34, 0.3, 0.02);
  keyLight.name = 'PM7_KeyLight';
  camera.add(keyLight);

  const fillLight = new THREE.PointLight(0x67e0ec, 0.72, 2.2, 2);
  fillLight.position.set(0.02, -0.32, -0.3);
  fillLight.name = 'PM7_FillLight';
  camera.add(fillLight);

  /* ======================================================================= *
   *  PROCEDURAL ANIMATION STATE
   * ======================================================================= */
  let disposed = false;
  let time = 0;
  let bobPhase = 0;
  let moveT = 0;
  let lookX = 0;
  let lookY = 0;
  let triggerPull = 0;
  let flashT = 0;
  let flashScale = 1;
  let cellFlare = 0;
  let embersLive = false;

  let lightOverride = false;
  let reloadActive = false;
  let reloadT = 0;
  let reloadDur = 1.9;
  let reloadFromState = false;
  let wasStateReloading = false;
  let stateReloadArmed = true;
  let prevReloadP = 0;

  /* S layout (value, velocity pairs):
   * 0 ads · 2 sprint · 4 reload pose · 6 airborne · 8..13 recoil pos xyz · 14..19 recoil rot xyz */
  const S = new Float64Array(24);
  const EMPTY_STATE = {};

  function springPair(arr, i, target, k, c, h) {
    const x = arr[i];
    const v = arr[i + 1];
    const nv = v + ((target - x) * k - v * c) * h;
    arr[i] = x + nv * h;
    arr[i + 1] = nv;
  }
  function num(v, def = 0) {
    return typeof v === 'number' && Number.isFinite(v) ? v : def;
  }

  function startReload(durationSec) {
    if (disposed) return;
    const d = Number(durationSec);
    reloadDur = Number.isFinite(d) && d > 0.25 ? Math.min(d, 8) : 1.9;
    reloadActive = true;
    reloadT = 0;
    prevReloadP = 0;
    reloadFromState = false;
    stateReloadArmed = false;
  }

  function cancelReload() {
    reloadActive = false;
    reloadT = 0;
    prevReloadP = 0;
    reloadFromState = false;
    stateReloadArmed = false;
  }

  function muzzleWorldPosition(outVec3) {
    const v = outVec3 || new THREE.Vector3();
    if (!disposed) muzzleMarker.getWorldPosition(v);
    return v;
  }

  function spawnEmbers() {
    for (let n = 0; n < 3; n++) {
      const i = emberCursor;
      emberCursor = (emberCursor + 1) % EMBER_N;
      const i3 = i * 3;
      emberPos[i3] = MUZZLE.x + (Math.random() - 0.5) * 0.012;
      emberPos[i3 + 1] = MUZZLE.y + (Math.random() - 0.5) * 0.012;
      emberPos[i3 + 2] = MUZZLE.z - 0.015;
      emberVel[i3] = (Math.random() - 0.5) * 1.5;
      emberVel[i3 + 1] = (Math.random() - 0.25) * 0.85;
      emberVel[i3 + 2] = -(0.7 + Math.random() * 1.9);
      emberMax[i] = 0.15 + Math.random() * 0.24;
      emberLife[i] = emberMax[i];
      emberSize[i] = 0.016 + Math.random() * 0.026;
    }
    embersLive = true;
    embers.visible = true;
  }

  /**
   * Visual-only shot impulse. Safe to call at any rate, before the first
   * update(), during reload, or after dispose(). Returns a fresh world-space
   * Vector3 at the visible muzzle tip.
   */
  function fire() {
    const out = new THREE.Vector3();
    if (disposed) return out;
    muzzleMarker.getWorldPosition(out);

    const a = clamp(S[0], 0, 1);
    const kick = 1 - 0.3 * a; // ADS keeps the sight picture tighter
    // recoil impulses: rotation pitch / yaw / roll, translation push-back / drift
    S[15] = Math.min(S[15] + (0.92 + Math.random() * 0.22) * kick, 2.6); // rrx vel
    S[17] = clamp(S[17] + (Math.random() - 0.5) * 0.6 * kick, -1.5, 1.5); // rry vel
    S[19] = clamp(S[19] + ((Math.random() - 0.5) * 0.95 - 0.2) * kick, -2.2, 2.2); // rrz vel
    S[13] = Math.min(S[13] + (0.36 + Math.random() * 0.1) * kick, 0.9); // rpz vel (push back)
    S[11] = clamp(S[11] + (Math.random() - 0.25) * 0.14 * kick, -0.4, 0.4); // rpy vel
    S[9] = clamp(S[9] + (Math.random() - 0.5) * 0.19 * kick, -0.5, 0.5); // rpx vel

    triggerPull = 1;
    flashT = 1;
    cellFlare = Math.min(2.4, cellFlare + 1.05);
    flashScale = 0.82 + Math.random() * 0.42;
    flashGroup.rotation.z = Math.random() * TAU;
    flashGroup.scale.setScalar(flashScale);
    flashMain.rotation.z = Math.random() * TAU;
    flashDiagA.rotation.z = 0.7 + (Math.random() - 0.5) * 0.5;
    flashDiagB.rotation.z = -0.7 + (Math.random() - 0.5) * 0.5;
    flashStreakH.scale.x = 0.78 + Math.random() * 0.5;
    flashStreakV.scale.y = 0.72 + Math.random() * 0.5;
    flashDepth.scale.setScalar(0.7 + Math.random() * 0.6);
    spawnEmbers();
    return out;
  }

  /**
   * Per-frame viewmodel animation. Allocation-free.
   * @param {number} dt seconds (clamped to ≤ 0.05)
   * @param {number} elapsed global time (informational; internal clock is used)
   * @param {{moving?:number, sprinting?:boolean, aiming?:boolean, reloading?:boolean,
   *          grounded?:boolean, lookDX?:number, lookDY?:number}} state
   */
  function update(dt, elapsed, state) {
    if (disposed) return;
    const s = state || EMPTY_STATE;
    dt = num(dt, 0);
    if (dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;
    time += dt;

    const moving = clamp(num(s.moving, 0), 0, 1);
    const sprinting = !!s.sprinting;
    const aiming = !!s.aiming;
    const grounded = s.grounded !== false;
    const stateReloading = !!s.reloading;

    /* ---- reload state machine ------------------------------------------- */
    if (stateReloading && !wasStateReloading && !reloadActive && stateReloadArmed) {
      reloadActive = true;
      reloadT = 0;
      reloadDur = 1.9;
      reloadFromState = true;
      stateReloadArmed = false;
      prevReloadP = 0;
    }
    if (!stateReloading) {
      if (wasStateReloading && reloadFromState && reloadActive) {
        reloadActive = false;
        reloadT = 0;
        reloadFromState = false;
      }
      stateReloadArmed = true;
    }
    wasStateReloading = stateReloading;

    if (reloadActive) {
      reloadT += dt;
      if (reloadT >= reloadDur) {
        reloadActive = false;
        reloadT = 0;
        reloadFromState = false;
        prevReloadP = 0;
        cellFlare = Math.max(cellFlare, 0.85);
      }
    }

    let rp = 0;
    let reloadTarget = 0;
    let cellDX = 0;
    let cellDY = 0;
    let cellDZ = 0;
    let cellRX = 0;
    let cellRY = 0;
    let cellRZ = 0;
    let cellVis = true;
    let chPull = 0;
    let jolt = 0;

    if (reloadActive) {
      rp = clamp(reloadT / reloadDur, 0, 1);
      reloadTarget = smoothstep(clamp(rp / 0.15, 0, 1)) * (1 - smoothstep(clamp((rp - 0.8) / 0.2, 0, 1)));
      if (prevReloadP < 0.64 && rp >= 0.64) cellFlare = Math.max(cellFlare, 1.35);
      if (prevReloadP < 0.755 && rp >= 0.755) cellFlare = Math.max(cellFlare, 0.7);
      prevReloadP = rp;

      if (rp >= 0.2 && rp < 0.37) {
        // eject: the dead cell springs out to the lower-left
        const u = (rp - 0.2) / 0.17;
        const e = u * u;
        cellDX = -0.145 * e;
        cellDY = -0.11 * e - 0.13 * e * e;
        cellDZ = 0.035 * e;
        cellRZ = -1.05 * e;
        cellRX = 0.5 * e;
        cellRY = 0.3 * e;
        if (u > 0.8) cellVis = false;
      } else if (rp >= 0.37 && rp < 0.43) {
        cellVis = false;
      } else if (rp >= 0.43 && rp < 0.64) {
        // fresh cell slides up from the lower-left into the cradle
        const v = (rp - 0.43) / 0.21;
        const e = 1 - easeOutCubic(v);
        cellDX = -0.105 * e;
        cellDY = -0.25 * e;
        cellDZ = 0.03 * e;
        cellRZ = -0.85 * e;
        cellRX = 0.4 * e;
        cellRY = 0.2 * e;
      } else if (rp >= 0.64) {
        // lock + settle ping
        const u = clamp((rp - 0.64) / 0.085, 0, 1);
        cellDY = -0.007 * Math.sin(u * Math.PI);
        cellRZ = 0.07 * Math.sin(u * Math.PI);
      }
      // charging handle: rack back, then release (bolt slams home)
      if (rp >= 0.66 && rp < 0.74) chPull = smoothstep((rp - 0.66) / 0.08) * 0.062;
      else if (rp >= 0.74 && rp < 0.815) chPull = (1 - smoothstep((rp - 0.74) / 0.075)) * 0.062;
      // weighty little jolts: cell locks (0.64), bolt release (0.78)
      jolt = gauss(rp, 0.645, 0.022) + 0.95 * gauss(rp, 0.782, 0.016);
    }

    /* ---- spring targets -------------------------------------------------- */
    const wantAds = aiming && !reloadActive && !sprinting ? 1 : 0;
    const wantSprint = sprinting && !aiming && !reloadActive ? 1 : 0;
    const wantAir = grounded ? 0 : 1;

    const nSub = dt > 0.022 ? Math.min(4, Math.ceil(dt / 0.02)) : 1;
    if (dt > 0) {
      const h = dt / nSub;
      for (let i = 0; i < nSub; i++) {
        springPair(S, 0, wantAds, 170, 24, h);
        springPair(S, 2, wantSprint, 95, 17, h);
        springPair(S, 4, reloadTarget, 70, 15, h);
        springPair(S, 6, wantAir, 120, 18, h);
        springPair(S, 8, 0, 230, 24, h); // recoil pos x
        springPair(S, 10, 0, 230, 24, h); // recoil pos y
        springPair(S, 12, 0, 230, 24, h); // recoil pos z
        springPair(S, 14, 0, 200, 22, h); // recoil rot x
        springPair(S, 16, 0, 200, 22, h); // recoil rot y
        springPair(S, 18, 0, 200, 22, h); // recoil rot z
      }
      // keep the springs sane under rapid fire
      S[8] = clamp(S[8], -0.05, 0.05);
      S[10] = clamp(S[10], -0.04, 0.04);
      S[12] = clamp(S[12], -0.02, 0.07);
      S[14] = clamp(S[14], -0.08, 0.3);
      S[16] = clamp(S[16], -0.16, 0.16);
      S[18] = clamp(S[18], -0.24, 0.24);
    }

    const adsRaw = clamp(S[0], 0, 1.18);
    const ads = clamp(adsRaw, 0, 1);
    const sprint = clamp(S[2], 0, 1.15);
    const sprintC = clamp(sprint, 0, 1);
    const reloadW = clamp(S[4], 0, 1.12);
    const air = clamp(S[6], 0, 1.15);

    /* ---- smoothed inputs ------------------------------------------------- */
    lookX += (clamp(num(s.lookDX, 0), -90, 90) - lookX) * (1 - Math.exp(-9 * dt));
    lookY += (clamp(num(s.lookDY, 0), -90, 90) - lookY) * (1 - Math.exp(-9 * dt));
    moveT += (moving - moveT) * (1 - Math.exp(-8 * dt));
    const bobRate = sprinting ? 11.4 : 8.0;
    bobPhase += dt * bobRate * clamp(0.25 + 0.75 * moving, 0, 1) * (grounded ? 1 : 0.35);

    /* ---- layered additive motion ---------------------------------------- */
    const calm = 1 - 0.82 * ads;
    const idleX = (Math.sin(time * 0.83 + 0.4) * 0.0017 + Math.sin(time * 1.61) * 0.0005) * calm;
    const idleY = Math.sin(time * 1.19) * 0.0026 * calm;
    const idleRX = Math.sin(time * 1.19 + 0.6) * 0.0034 * calm;
    const idleRY = Math.sin(time * 0.53 + 1.1) * 0.003 * calm;
    const idleRZ = Math.sin(time * 0.71 + 0.3) * 0.0065 * calm;

    const swayScale = 1 - 0.78 * ads;
    const swayX = -lookX * 0.00026 * swayScale;
    const swayY = lookY * 0.00022 * swayScale;
    const swayRY = lookX * 0.00038 * swayScale;
    const swayRX = lookY * 0.00028 * swayScale;

    const bobAmp = moveT * (1 - 0.88 * ads) * (grounded ? 1 : 0.3);
    const bobX = Math.sin(bobPhase) * 0.0078 * bobAmp;
    const bobY = Math.sin(bobPhase * 2 + 0.5) * 0.0054 * bobAmp;
    const bobRX = Math.sin(bobPhase * 2 + 0.9) * 0.0085 * bobAmp;
    const bobRZ = Math.sin(bobPhase) * 0.019 * bobAmp;

    let px = HIP_POSE.x + (ADS_POSE.x - HIP_POSE.x) * ads + SPRINT_DELTA.x * sprint + RELOAD_DELTA.x * reloadW;
    let py = HIP_POSE.y + (ADS_POSE.y - HIP_POSE.y) * ads + SPRINT_DELTA.y * sprint + RELOAD_DELTA.y * reloadW;
    let pz = HIP_POSE.z + (ADS_POSE.z - HIP_POSE.z) * ads + SPRINT_DELTA.z * sprint + RELOAD_DELTA.z * reloadW;
    let rx = HIP_POSE.rx + (ADS_POSE.rx - HIP_POSE.rx) * ads + SPRINT_DELTA.rx * sprint + RELOAD_DELTA.rx * reloadW;
    let ry = HIP_POSE.ry + (ADS_POSE.ry - HIP_POSE.ry) * ads + SPRINT_DELTA.ry * sprint + RELOAD_DELTA.ry * reloadW;
    let rz = HIP_POSE.rz + (ADS_POSE.rz - HIP_POSE.rz) * ads + SPRINT_DELTA.rz * sprint + RELOAD_DELTA.rz * reloadW;

    // recoil (spring) — pitch/yaw/roll about the grip + push-back
    px += S[8];
    py += S[10];
    pz += S[12];
    rx += S[14];
    ry += S[16];
    rz += S[18];

    // idle breathing + look inertia + walk bob
    px += idleX + swayX + bobX;
    py += idleY + swayY + bobY;
    rx += idleRX + swayRX + bobRX;
    ry += idleRY + swayRY;
    rz += idleRZ + bobRZ;

    // airborne float / sprint heave
    if (air > 0.001) {
      const airK = air * (1 - 0.8 * ads);
      py -= 0.014 * airK;
      rx += 0.026 * airK;
      rz += 0.022 * airK;
    }
    if (sprintC > 0.001) {
      px += Math.sin(time * 9.4) * 0.0035 * sprintC;
      py += Math.sin(time * 18.8) * 0.0026 * sprintC;
      rz += Math.sin(time * 9.4 + 0.4) * 0.02 * sprintC;
      rx += Math.sin(time * 18.8 + 0.7) * 0.008 * sprintC;
    }
    // reload: weighty jolts on cell lock & bolt release, plus a nervous hold
    if (reloadW > 0.001 || reloadActive) {
      rx -= 0.05 * jolt;
      py -= 0.0052 * jolt;
      rz += 0.022 * jolt;
      rx += Math.sin(time * 2.3) * 0.0024 * reloadW;
      py += Math.sin(time * 1.7 + 0.8) * 0.0018 * reloadW;
    }
    // aim breathing micro-sway — tiny so the glowing front-post dot stays on frame centre
    if (ads > 0.001) {
      ry += Math.sin(time * 0.97 + 0.3) * 0.00045 * ads;
      rx += Math.sin(time * 1.43 + 1.2) * 0.00035 * ads;
      px += Math.sin(time * 0.79) * 0.00018 * ads;
      py += Math.sin(time * 1.11 + 0.4) * 0.00022 * ads;
    }

    // local lights: pull the key down as the weapon comes close to the eye in ADS
    if (!lightOverride) {
      keyLight.intensity = 3.0 * (1 - 0.66 * ads) * (1 - 0.2 * sprintC);
      fillLight.intensity = 0.72 * (1 - 0.5 * ads);
    }

    // numeric safety, then apply
    if (!Number.isFinite(px + py + pz + rx + ry + rz)) {
      px = HIP_POSE.x; py = HIP_POSE.y; pz = HIP_POSE.z;
      rx = HIP_POSE.rx; ry = HIP_POSE.ry; rz = HIP_POSE.rz;
    }
    group.position.set(px, py, pz);
    group.rotation.set(rx, ry, rz);

    /* ---- animated parts -------------------------------------------------- */
    cellGroup.position.set(CELL_POS.x + cellDX, CELL_POS.y + cellDY, CELL_POS.z + cellDZ);
    cellGroup.rotation.set(cellRX, cellRY, cellRZ);
    cellGroup.visible = cellVis;
    chargeGroup.position.z = -0.012 + chPull + S[12] * 0.3;
    chargeGroup.position.y = 0.053 - S[14] * 0.02;
    triggerMesh.rotation.x = -0.22 + 0.34 * triggerPull;

    /* ---- decays & glow ---------------------------------------------------- */
    triggerPull *= Math.exp(-13 * dt);
    if (triggerPull < 0.004) triggerPull = 0;
    cellFlare *= Math.exp(-6.5 * dt);
    if (cellFlare < 0.004) cellFlare = 0;
    flashT *= Math.exp(-21 * dt);
    if (flashT < 0.012) flashT = 0;

    const gp = 0.86 + 0.14 * Math.sin(time * 2.3) + 0.05 * Math.sin(time * 5.1 + 1.4);
    const gb = (1 + cellFlare * 1.1 + flashT * 0.3) * gp;
    M.glow.color.setRGB(1.28 * gb, 1.9 * gb, 2.05 * gb);
    const cp = 0.9 + 0.1 * Math.sin(time * 3.2 + 0.5);
    const cb = cp * (1 + cellFlare * 0.5);
    M.cyan.color.setRGB(1.25 * cb, 2.2 * cb, 2.4 * cb);
    tex.plasma.offset.x = (time * 0.07) % 1;

    /* ---- muzzle flash ----------------------------------------------------- */
    if (flashT > 0) {
      flashGroup.visible = true;
      const fs = flashScale * (0.74 + 0.34 * flashT);
      flashGroup.scale.setScalar(fs);
      flashMat.opacity = Math.min(1, flashT * 2.0);
      flashJetMat.opacity = Math.min(1, flashT * 1.5);
      flashLight.intensity = 2.0 * flashT * flashT;
      flashLight.visible = true;
    } else {
      flashGroup.visible = false;
      flashLight.visible = false;
      flashLight.intensity = 0;
    }

    /* ---- embers ----------------------------------------------------------- */
    let anyEmber = false;
    if (embersLive) {
      for (let i = 0; i < EMBER_N; i++) {
        if (emberLife[i] > 0) {
          emberLife[i] -= dt;
          const i3 = i * 3;
          if (emberLife[i] > 0) {
            emberPos[i3] += emberVel[i3] * dt;
            emberPos[i3 + 1] += emberVel[i3 + 1] * dt;
            emberPos[i3 + 2] += emberVel[i3 + 2] * dt;
            emberVel[i3 + 1] -= 1.7 * dt;
            emberVel[i3 + 2] *= 1 - 2.2 * dt;
            const k = emberLife[i] / emberMax[i];
            const sc = emberSize[i] * (0.4 + 0.8 * k);
            dummy.position.set(emberPos[i3], emberPos[i3 + 1], emberPos[i3 + 2]);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(sc, sc, sc);
            anyEmber = true;
          } else {
            dummy.position.set(0, 0, 0);
            dummy.scale.setScalar(0);
          }
          dummy.updateMatrix();
          embers.setMatrixAt(i, dummy.matrix);
        }
      }
      embers.instanceMatrix.needsUpdate = true;
      if (!anyEmber) {
        embersLive = false;
        embers.visible = false;
      }
    }
  }

  function setVisible(v) {
    const on = !!v;
    group.visible = on;
    keyLight.visible = on;
    fillLight.visible = on;
    flashLight.visible = on && flashT > 0;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    reloadActive = false;
    group.visible = false;
    camera.remove(group);
    camera.remove(keyLight);
    camera.remove(fillLight);
    group.traverse((o) => {
      if (o.isMesh || o.isInstancedMesh) {
        if (o.geometry) o.geometry.dispose();
      }
    });
    triggerMesh.geometry?.dispose();
    for (const m of allMaterials) m.dispose?.();
    for (const t of allTextures) t.dispose?.();
    keyLight.dispose?.();
    fillLight.dispose?.();
    flashLight.dispose?.();
    allMaterials.length = 0;
    allTextures.length = 0;
  }

  // set the initial pose immediately so the first rendered frame is correct
  group.position.set(HIP_POSE.x, HIP_POSE.y, HIP_POSE.z);
  group.rotation.set(HIP_POSE.rx, HIP_POSE.ry, HIP_POSE.rz);

  // Development / QA introspection (harmless extras beyond the contract).
  const debug = {
    get reloading() {
      return reloadActive;
    },
    get reloadProgress() {
      return reloadActive ? clamp(reloadT / reloadDur, 0, 1) : 0;
    },
    get flash() {
      return flashT;
    },
    get ads() {
      return clamp(S[0], 0, 1);
    },
    get drawMeshes() {
      let n = 0;
      group.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh) n++;
      });
      return n;
    },
    staticParts: B.count,
    staticTriangles: Math.round(B.tris),
    staticMeshes: staticMeshCount,
    hipPose: HIP_POSE,
    adsPose: ADS_POSE,
    sightY: SIGHT_Y,
    muzzleLocal: MUZZLE.clone(),
    setLightOverride(v) {
      lightOverride = !!v;
    },
  };

  return {
    group,
    update,
    fire,
    startReload,
    cancelReload,
    muzzleWorldPosition,
    setVisible,
    dispose,
    // extra, non-breaking helpers
    debug,
    lights: { key: keyLight, fill: fillLight, flash: flashLight },
    _meshes: { cell: cellMeshCount, static: staticMeshCount },
  };
}

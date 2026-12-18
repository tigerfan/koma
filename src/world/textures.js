// KOMA — world/textures.js
// All surface art is drawn procedurally on 2D canvases at load time. No network, no images.
// Exports: seeded RNG + canvas helpers, facade sets, wet-plaza ground maps, sign artwork,
// clock / rune / paper / concrete / metal / glow / mist textures.

import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic RNG + math helpers
// ─────────────────────────────────────────────────────────────────────────────
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
export const TAU = Math.PI * 2;

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function texFromCanvas(canvas, { srgb = true, wrap = false, aniso = 4, repeat = null, name = '' } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.name = name;
  t.needsUpdate = true;
  return t;
}

// Smooth 2D value noise (JS) used for canvas-side organic textures
export function noise2(x, y, seed = 1) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const h = (a, b) => {
    let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
export function fbm2(x, y, seed = 1, oct = 4, gain = 0.5, lac = 2.0) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, seed + i * 17);
    n += a; x *= lac; y *= lac; a *= gain;
  }
  return s / n;
}

// Build a grayscale RGBA noise canvas (cheap, used as overlay layer on big canvases)
export function noiseCanvas(w, h, { seed = 1, scale = 6, oct = 4, contrast = 1, base = 128, amp = 70, tint = [0, 0, 0] } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = fbm2((x / w) * scale, (y / h) * scale, seed, oct);
      const v = Math.max(0, Math.min(255, base + (n - 0.5) * 2 * amp * contrast));
      const i = (y * w + x) * 4;
      d[i] = Math.max(0, Math.min(255, v + tint[0]));
      d[i + 1] = Math.max(0, Math.min(255, v + tint[1]));
      d[i + 2] = Math.max(0, Math.min(255, v + tint[2]));
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ─────────────────────────────────────────────────────────────────────────────
// Canvas paint helpers
// ─────────────────────────────────────────────────────────────────────────────
export function setFont(ctx, size, weight = 900, family = '"Arial Black", "Helvetica Neue", Arial, sans-serif', italic = false, spacing = 0) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
  try { ctx.letterSpacing = `${spacing}px`; } catch (e) { /* older canvas */ }
}
export const FONT_HEAVY = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
export const FONT_COND = '"Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
export const FONT_MONO = '"JetBrains Mono", "SF Mono", Menlo, monospace';
export const FONT_CJK_SERIF = '"Songti SC", "STSong", "Noto Serif SC", serif';
export const FONT_CJK_SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

export function drawText(ctx, text, x, y, opt = {}) {
  const { size = 64, weight = 900, family = FONT_HEAVY, color = '#111', align = 'left', baseline = 'alphabetic', spacing = 0, italic = false, alpha = 1, stroke = null, strokeWidth = 0, shadow = null } = opt;
  ctx.save();
  setFont(ctx, size, weight, family, italic, spacing);
  ctx.textAlign = align; ctx.textBaseline = baseline;
  ctx.globalAlpha *= alpha;
  if (shadow) { ctx.shadowColor = shadow.color || color; ctx.shadowBlur = shadow.blur || 18; }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y); }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function grimePass(ctx, w, h, rng, amount = 0.5) {
  ctx.save();
  // dark edge vignette / soot
  let g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, `rgba(6,10,12,${0.34 * amount})`);
  g.addColorStop(0.25, 'rgba(6,10,12,0)');
  g.addColorStop(0.8, 'rgba(6,10,12,0)');
  g.addColorStop(1, `rgba(6,10,12,${0.46 * amount})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, `rgba(6,10,12,${0.3 * amount})`); g.addColorStop(0.12, 'rgba(6,10,12,0)');
  g.addColorStop(0.88, 'rgba(6,10,12,0)'); g.addColorStop(1, `rgba(6,10,12,${0.3 * amount})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // blotches
  for (let i = 0; i < 18 * amount + 4; i++) {
    const x = rng() * w, y = rng() * h, r = (0.04 + rng() * 0.16) * w;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(8,11,11,${0.10 + rng() * 0.16})`);
    rg.addColorStop(1, 'rgba(8,11,11,0)');
    ctx.fillStyle = rg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // scratches / drips / chips
  const n = Math.floor(30 * amount);
  for (let i = 0; i < n; i++) {
    ctx.strokeStyle = rng() > 0.5 ? `rgba(8,10,10,${0.14 + rng() * 0.25})` : `rgba(232,220,196,${0.05 + rng() * 0.12})`;
    ctx.lineWidth = 1 + rng() * 2;
    const x = rng() * w, y = rng() * h;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * w * 0.25, y + (rng() - 0.3) * h * 0.2);
    ctx.stroke();
  }
  for (let i = 0; i < n * 0.5; i++) {
    const x = rng() * w, y = rng() * h, s = 2 + rng() * 8;
    ctx.fillStyle = `rgba(5,8,9,${0.3 + rng() * 0.4})`;
    ctx.beginPath(); ctx.ellipse(x, y, s, s * (0.4 + rng() * 0.6), rng() * 3, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

// drips of rust / water running down a facade or wall
export function dripPass(ctx, w, h, rng, count = 24, color = '18,14,10') {
  ctx.save();
  for (let i = 0; i < count; i++) {
    const x = rng() * w, y0 = rng() * h * 0.55, len = (0.08 + rng() * 0.32) * h;
    const ww = 2 + rng() * 10;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, `rgba(${color},${0.28 + rng() * 0.28})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x - ww / 2, y0); ctx.lineTo(x + ww / 2, y0);
    ctx.lineTo(x + ww * 0.32, y0 + len); ctx.lineTo(x - ww * 0.3, y0 + len); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// Facade sets — 4 architectural families; each is one seamless tile
// Returns [{kind, map, emissiveMap, tileW, tileH}]
// ─────────────────────────────────────────────────────────────────────────────
function drawWindow(ctx, ectx, x, y, w, h, rng, lit, hue = 'warm') {
  // recess
  ctx.fillStyle = 'rgba(8,12,14,0.9)';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  // frame
  ctx.fillStyle = rng() > 0.5 ? '#2a2f2e' : '#3a3b35';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  // glass
  const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  if (lit) {
    g.addColorStop(0, hue === 'warm' ? '#7c5a36' : '#376169');
    g.addColorStop(0.5, hue === 'warm' ? '#4d3520' : '#1f3e44');
    g.addColorStop(1, '#161b1c');
  } else {
    g.addColorStop(0, '#0d191d'); g.addColorStop(0.5, '#13272d'); g.addColorStop(1, '#081114');
  }
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  // diagonal sky glint
  if (!lit && rng() > 0.55) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = `rgba(120,170,180,${0.05 + rng() * 0.08})`;
    ctx.beginPath(); ctx.moveTo(x - 10, y + h * 0.75); ctx.lineTo(x + w * 0.55, y - 8); ctx.lineTo(x + w * 0.78, y - 8); ctx.lineTo(x + w * 0.1, y + h + 8); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // broken pane
  if (!lit && rng() > 0.86) {
    ctx.fillStyle = '#020506';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * (0.45 + rng() * 0.3), y);
    ctx.lineTo(x + w * (0.5 + rng() * 0.2), y + h * 0.55); ctx.lineTo(x + w * 0.2, y + h); ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill();
  }
  // mullions
  ctx.fillStyle = '#171d1d';
  if (w > 44) ctx.fillRect(x + w * 0.5 - 1.5, y, 3, h);
  ctx.fillRect(x, y + h * 0.42 - 1.5, w, 3);
  // curtain silhouette for unlit / blinds for lit
  if (lit) {
    ctx.fillStyle = 'rgba(20,14,10,0.45)';
    const cw = w * (0.2 + rng() * 0.25);
    if (rng() > 0.5) ctx.fillRect(x, y, cw, h);
  }
  // emissive
  if (lit && ectx) {
    ectx.save();
    ectx.shadowColor = hue === 'warm' ? '#ff9a3c' : '#5fd6e0'; ectx.shadowBlur = 22;
    const eg = ectx.createLinearGradient(x, y, x, y + h);
    if (hue === 'warm') {
      eg.addColorStop(0, '#ffd89a'); eg.addColorStop(0.55, '#ffb25c'); eg.addColorStop(1, '#c76a2a');
    } else {
      eg.addColorStop(0, '#a8f4f1'); eg.addColorStop(0.6, '#58c8d2'); eg.addColorStop(1, '#1e7f8c');
    }
    ectx.fillStyle = eg; ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
    // blinds / silhouettes
    if (rng() > 0.45) {
      ectx.fillStyle = 'rgba(24,14,8,0.55)';
      const slats = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < slats; i++) ectx.fillRect(x + 1, y + 2 + i * (h / (slats + 1)), w - 2, 2 + rng() * 3);
    }
    if (rng() > 0.6) {
      ectx.fillStyle = 'rgba(18,10,6,0.62)';
      ectx.beginPath(); ectx.ellipse(x + w * (0.3 + rng() * 0.4), y + h * 0.72, w * 0.13, h * 0.26, 0, 0, TAU); ectx.fill();
    }
    if (rng() > 0.75) { ectx.fillStyle = 'rgba(14,9,7,0.75)'; ectx.fillRect(x + w * 0.5 - 2, y, 4, h); ectx.fillRect(x, y + h * 0.42 - 2, w, 4); }
    ectx.restore();
  }
  // sill shadow
  ctx.fillStyle = 'rgba(4,7,8,0.55)'; ctx.fillRect(x - 6, y + h + 4, w + 12, 3);
  // light leak under sill
  ctx.fillStyle = 'rgba(230,220,200,0.06)'; ctx.fillRect(x - 4, y + h + 7, w + 8, 2);
}

function facadeBase(ctx, w, h, rng, baseCol = [72, 80, 80], bandCol = [40, 48, 50]) {
  ctx.fillStyle = `rgb(${baseCol[0]},${baseCol[1]},${baseCol[2]})`;
  ctx.fillRect(0, 0, w, h);
  // mottled concrete
  ctx.save();
  ctx.globalAlpha = 0.5; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed: 11 + Math.floor(rng() * 999), scale: 5, oct: 4, base: 128, amp: 80 }), 0, 0, w, h);
  ctx.restore();
  // subtle vertical water staining
  for (let i = 0; i < 16; i++) {
    const x = rng() * w, ww = 8 + rng() * 40;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, `rgba(10,14,14,${0.12 + rng() * 0.18})`);
    g.addColorStop(0.5, `rgba(10,14,14,${0.03 + rng() * 0.06})`);
    g.addColorStop(1, `rgba(10,14,14,${0.14 + rng() * 0.12})`);
    ctx.fillStyle = g; ctx.fillRect(x, 0, ww, h);
  }
}

function buildPanelFacade(aniso) {
  const W = 512, H = 1024, cols = 4, rows = 8;
  const rng = mulberry32(101);
  const c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  facadeBase(ctx, W, H, rng, [118, 122, 112], [62, 68, 66]);

  const cw = W / cols, ch = H / rows;
  // floor bands + panel piers
  for (let r = 0; r <= rows; r++) {
    ctx.fillStyle = 'rgba(20,24,24,0.55)'; ctx.fillRect(0, r * ch - 3, W, 6);
    ctx.fillStyle = 'rgba(200,190,170,0.07)'; ctx.fillRect(0, r * ch + 3, W, 2);
  }
  for (let cc = 0; cc <= cols; cc++) {
    ctx.fillStyle = 'rgba(20,24,24,0.4)'; ctx.fillRect(cc * cw - 2, 0, 4, H);
    ctx.fillStyle = 'rgba(190,180,164,0.06)'; ctx.fillRect(cc * cw + 2, 0, 2, H);
  }
  // painted horizontal band (constructivist accent) on lower floors
  ctx.fillStyle = 'rgba(128,48,32,0.85)';
  ctx.fillRect(0, H - ch * 1.6, W, ch * 0.42);
  ctx.fillStyle = 'rgba(226,214,190,0.75)';
  ctx.fillRect(0, H - ch * 1.2, W, 4);
  ctx.fillStyle = 'rgba(20,20,20,0.5)';
  for (let i = 0; i < 5; i++) ctx.fillRect(20 + i * 110, H - ch * 1.48, 60, 10);

  // lit stairwell column
  const stairCol = 2;
  for (let r = 0; r < rows; r++) {
    const sx = stairCol * cw + cw * 0.84, sy = r * ch + ch * 0.14;
    ctx.fillStyle = '#1a2224'; ctx.fillRect(sx - 4, sy - 4, 18, ch * 0.72 + 8);
    ectx.fillStyle = 'rgba(255,168,86,0.8)'; ectx.fillRect(sx, sy, 10, ch * 0.72);
    ctx.fillStyle = '#6b4a2e'; ctx.fillRect(sx, sy, 10, ch * 0.72);
    ctx.fillStyle = 'rgba(8,10,10,0.75)';
    for (let k = 0; k < 3; k++) ctx.fillRect(sx, sy + (k + 0.5) * ch * 0.22, 10, 3);
  }
  for (let r = 0; r < rows; r++) {
    for (let cc = 0; cc < cols; cc++) {
      const ww = cw * 0.56, wh = ch * 0.5;
      const x = cc * cw + (cw - ww) / 2, y = r * ch + ch * 0.2;
      const roll = rng();
      let lit = false, hue = 'warm';
      if (roll < 0.19) lit = true;
      else if (roll < 0.225) { lit = true; hue = 'cool'; }
      drawWindow(ctx, ectx, x, y, ww, wh, rng, lit, hue);
      // balconies on some floors
      if ((r === 2 || r === 5 || r === 7) && cc % 2 === (r % 2)) {
        const bx = cc * cw + cw * 0.08, by = r * ch + ch * 0.74;
        ctx.fillStyle = 'rgba(16,20,20,0.9)'; ctx.fillRect(bx, by, cw * 0.84, 7);
        ctx.fillStyle = 'rgba(118,120,110,0.65)'; ctx.fillRect(bx, by - 16, cw * 0.84, 16);
        ctx.fillStyle = 'rgba(20,24,24,0.85)';
        for (let k = 0; k < 7; k++) ctx.fillRect(bx + k * (cw * 0.84 / 6), by - 22, 2.5, 23);
        ctx.fillRect(bx, by - 24, cw * 0.84, 3);
      }
    }
  }
  // grime + drips
  dripPass(ctx, W, H, rng, 26);
  grimePass(ctx, W, H, rng, 0.55);
  // small stencil numerals on one band
  ctx.save(); ctx.translate(W * 0.1, H * 0.5); ctx.rotate(0); drawText(ctx, '17', 0, 0, { size: 64, color: 'rgba(228,216,190,0.5)', family: FONT_HEAVY }); ctx.restore();

  return {
    kind: 'panel', tileW: 12, tileH: 24,
    map: texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'facade-panel' }),
    emissiveMap: texFromCanvas(e, { srgb: true, wrap: true, aniso, name: 'facade-panel-e' }),
  };
}

function buildTowerFacade(aniso) {
  const W = 512, H = 1024, bays = 5, rows = 14;
  const rng = mulberry32(202);
  const c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  facadeBase(ctx, W, H, rng, [96, 108, 114], [50, 60, 66]);
  // vertical fins
  const bw = W / bays;
  for (let b = 0; b <= bays; b++) {
    const x = b * bw;
    ctx.fillStyle = '#8d8a79'; ctx.fillRect(x - 16, 0, 32, H);
    ctx.fillStyle = 'rgba(20,24,26,0.5)'; ctx.fillRect(x + 12, 0, 6, H);
    ctx.fillStyle = 'rgba(230,220,200,0.16)'; ctx.fillRect(x - 16, 0, 4, H);
  }
  const rh = H / rows;
  for (let r = 0; r < rows; r++) {
    // spandrel band
    ctx.fillStyle = 'rgba(18,23,26,0.92)'; ctx.fillRect(0, r * rh, W, rh * 0.22);
    ctx.fillStyle = 'rgba(160,155,140,0.12)'; ctx.fillRect(0, r * rh, W, 2);
    for (let b = 0; b < bays; b++) {
      const gx = b * bw + bw * 0.24, gw = bw * 0.52, gy = r * rh + rh * 0.26, gh = rh * 0.66;
      const roll = rng();
      let lit = false, hue = 'warm';
      if (roll < 0.13) lit = true; else if (roll < 0.16) { lit = true; hue = 'cool'; }
      // glass strip
      const gg = ctx.createLinearGradient(gx, gy, gx + gw * 0.3, gy + gh);
      gg.addColorStop(0, lit ? '#5c4a34' : '#0b1518'); gg.addColorStop(1, '#050a0c');
      ctx.fillStyle = gg; ctx.fillRect(gx, gy, gw, gh);
      ctx.fillStyle = 'rgba(140,170,175,0.08)';
      ctx.beginPath(); ctx.moveTo(gx, gy + gh); ctx.lineTo(gx + gw * 0.7, gy); ctx.lineTo(gx + gw, gy); ctx.lineTo(gx + gw * 0.25, gy + gh); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1b2224'; ctx.fillRect(gx + gw * 0.5 - 1.5, gy, 3, gh);
      if (lit) {
        ectx.save(); ectx.shadowColor = hue === 'warm' ? '#ff9a3c' : '#5fd6e0'; ectx.shadowBlur = 20;
        const eg = ectx.createLinearGradient(gx, gy, gx, gy + gh);
        if (hue === 'warm') { eg.addColorStop(0, '#ffdb9e'); eg.addColorStop(1, '#d5782e'); }
        else { eg.addColorStop(0, '#a8f4f1'); eg.addColorStop(1, '#2b8e99'); }
        ectx.fillStyle = eg; ectx.fillRect(gx + 1, gy + 1, gw - 2, gh - 2);
        if (rng() > 0.6) { ectx.fillStyle = 'rgba(14,9,6,0.6)'; ectx.fillRect(gx, gy + gh * 0.5, gw, 4); }
        ectx.restore();
      }
    }
  }
  // red constructivist stripe near top / bottom
  ctx.fillStyle = 'rgba(150,42,28,0.9)'; ctx.fillRect(0, H - rh * 1.1, W, rh * 0.5);
  ctx.fillStyle = 'rgba(228,216,190,0.8)'; ctx.fillRect(0, H - rh * 0.56, W, 5);
  dripPass(ctx, W, H, rng, 30);
  grimePass(ctx, W, H, rng, 0.55);

  return {
    kind: 'tower', tileW: 10, tileH: 32,
    map: texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'facade-tower' }),
    emissiveMap: texFromCanvas(e, { srgb: true, wrap: true, aniso, name: 'facade-tower-e' }),
  };
}

function buildDenseFacade(aniso) {
  const W = 512, H = 1024, cols = 9, rows = 22;
  const rng = mulberry32(303);
  const c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  facadeBase(ctx, W, H, rng, [82, 94, 102], [44, 52, 58]);
  const cw = W / cols, ch = H / rows;
  // dark glass mass with grid
  ctx.fillStyle = '#0c1519'; ctx.fillRect(0, 0, W, H);
  for (let r = 0; r < rows; r++) {
    for (let cc = 0; cc < cols; cc++) {
      const x = cc * cw + cw * 0.18, y = r * ch + ch * 0.2, ww = cw * 0.64, wh = ch * 0.58;
      const roll = rng();
      let lit = false, hue = 'warm';
      if (roll < 0.1) lit = true; else if (roll < 0.135) { lit = true; hue = 'cool'; }
      const g = ctx.createLinearGradient(x, y, x + ww, y + wh);
      g.addColorStop(0, lit ? '#63503a' : '#102228'); g.addColorStop(1, lit ? '#2a2017' : '#050b0e');
      ctx.fillStyle = g; ctx.fillRect(x, y, ww, wh);
      if (lit) {
        ectx.save(); ectx.shadowColor = hue === 'warm' ? '#ff9a3c' : '#5fd6e0'; ectx.shadowBlur = 14;
        ectx.fillStyle = hue === 'warm' ? (rng() > 0.5 ? '#ffc77a' : '#ffa250') : '#7fe2e4';
        ectx.fillRect(x + 1, y + 1, ww - 2, wh - 2);
        if (rng() > 0.5) { ectx.fillStyle = 'rgba(10,8,6,0.5)'; ectx.fillRect(x, y + wh * 0.5, ww, 3); }
        ectx.restore();
      }
      // glint
      if (!lit && rng() > 0.82) { ctx.fillStyle = 'rgba(140,190,200,0.10)'; ctx.fillRect(x, y, ww, 2); }
    }
  }
  // mullion grid
  ctx.fillStyle = 'rgba(70,76,74,0.85)';
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * ch - 1.5, W, 3);
  for (let cc = 0; cc <= cols; cc++) ctx.fillRect(cc * cw - 1.5, 0, 3, H);
  ctx.fillStyle = 'rgba(10,14,16,0.5)';
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * ch + 2, W, 2);
  // crown accent
  ctx.fillStyle = '#9a3a24'; ctx.fillRect(0, 0, W, ch * 0.5);
  ctx.fillStyle = 'rgba(232,220,196,0.85)'; ctx.fillRect(0, ch * 0.5, W, 4);
  dripPass(ctx, W, H, rng, 20);
  grimePass(ctx, W, H, rng, 0.5);

  return {
    kind: 'dense', tileW: 16, tileH: 40,
    map: texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'facade-dense' }),
    emissiveMap: texFromCanvas(e, { srgb: true, wrap: true, aniso, name: 'facade-dense-e' }),
  };
}

function buildIndustrialFacade(aniso) {
  const W = 512, H = 1024;
  const rng = mulberry32(404);
  const c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  facadeBase(ctx, W, H, rng, [116, 108, 92], [62, 56, 48]);
  // corrugated metal bands
  for (let x = 0; x < W; x += 10) {
    ctx.fillStyle = `rgba(16,18,18,${0.18 + 0.1 * Math.sin(x)})`;
    ctx.fillRect(x, 0, 3, H);
    ctx.fillStyle = 'rgba(205,190,160,0.05)'; ctx.fillRect(x + 4, 0, 2, H);
  }
  // big factory windows: 2 col x 3 rows
  for (let r = 0; r < 3; r++) {
    for (let cc = 0; cc < 2; cc++) {
      const x = cc * 256 + 34, ww = 188, y = r * 320 + 50, wh = 220;
      ctx.fillStyle = '#0a1114'; ctx.fillRect(x - 8, y - 8, ww + 16, wh + 16);
      ctx.fillStyle = '#2e302c'; ctx.fillRect(x - 8, y - 8, ww + 16, 8); ctx.fillRect(x - 8, y + wh, ww + 16, 8);
      const g = ctx.createLinearGradient(x, y, x + ww, y + wh);
      g.addColorStop(0, '#12262c'); g.addColorStop(0.5, '#0c1a1f'); g.addColorStop(1, '#050c0f');
      ctx.fillStyle = g; ctx.fillRect(x, y, ww, wh);
      if (rng() > 0.4) {
        const warm = rng() > 0.35;
        const strength = 0.55 + rng() * 0.45;
        // panes of the factory glazing: individually lit / dark / dirty
        for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 5; sx++) {
          const px = x + (sx + 0.08) * ww / 5, py = y + (sy + 0.08) * wh / 4;
          const pw = ww / 5 - 5, ph = wh / 4 - 5;
          const on = rng() < 0.68;
          ctx.fillStyle = warm ? `rgba(120,78,40,${on ? 0.16 + 0.2 * strength : 0.06})` : `rgba(48,86,92,${on ? 0.14 + 0.18 * strength : 0.06})`;
          ctx.fillRect(px, py, pw, ph);
          if (on) {
            ectx.save(); ectx.shadowBlur = 14; ectx.shadowColor = warm ? '#ff8a3c' : '#3a9aa6';
            ectx.fillStyle = warm
              ? `rgba(255,${128 + Math.floor(rng() * 48)},${44 + Math.floor(rng() * 30)},${0.24 + strength * 0.42})`
              : `rgba(${44 + Math.floor(rng() * 30)},${112 + Math.floor(rng() * 44)},${122 + Math.floor(rng() * 38)},${0.18 + strength * 0.3})`;
            ectx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
            ectx.restore();
            // grime gradient over the pane
            const pg = ctx.createLinearGradient(0, py, 0, py + ph);
            pg.addColorStop(0, 'rgba(8,10,10,0.42)'); pg.addColorStop(0.55, 'rgba(8,10,10,0.1)'); pg.addColorStop(1, 'rgba(8,10,10,0.38)');
            ctx.fillStyle = pg; ctx.fillRect(px, py, pw, ph);
          }
        }
      }
      // muntins
      ctx.strokeStyle = '#1b1f1e'; ctx.lineWidth = 7;
      for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.moveTo(x + (k * ww) / 5, y); ctx.lineTo(x + (k * ww) / 5, y + wh); ctx.stroke(); }
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x, y + (k * wh) / 4); ctx.lineTo(x + ww, y + (k * wh) / 4); ctx.stroke(); }
      // broken panes
      for (let k = 0; k < 7; k++) {
        if (rng() > 0.6) {
          const bx = x + rng() * ww, by = y + rng() * wh;
          ctx.fillStyle = '#020506';
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 20 + rng() * 40, by + rng() * 10); ctx.lineTo(bx + rng() * 30, by + 25 + rng() * 40); ctx.closePath(); ctx.fill();
        }
      }
      // rust drips below
      dripPass(ctx, ww, 80, rng, 6, '86,42,20');
    }
  }
  // hazard strip + rivets
  ctx.fillStyle = '#c29a3b'; ctx.fillRect(0, 980, W, 20);
  ctx.fillStyle = '#141414';
  for (let x = -20; x < W + 20; x += 40) { ctx.beginPath(); ctx.moveTo(x, 1000); ctx.lineTo(x + 20, 980); ctx.lineTo(x + 40, 1000); ctx.closePath(); ctx.fill(); }
  for (let x = 14; x < W; x += 48) for (let y = 14; y < H; y += 64) { ctx.fillStyle = 'rgba(12,14,14,0.6)'; ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill(); }
  grimePass(ctx, W, H, rng, 0.7);

  return {
    kind: 'industrial', tileW: 14, tileH: 22,
    map: texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'facade-industrial' }),
    emissiveMap: texFromCanvas(e, { srgb: true, wrap: true, aniso, name: 'facade-industrial-e' }),
  };
}

export function makeFacadeSet(aniso = 4) {
  return [buildPanelFacade(aniso), buildTowerFacade(aniso), buildDenseFacade(aniso), buildIndustrialFacade(aniso)];
}

// ─────────────────────────────────────────────────────────────────────────────
// Wet plaza ground maps
//   albedo canvas 2048² covers world [-42, 42]²  (north = up)
//   emissive canvas 1024²: ember fissures
//   mask canvas 512²: R = puddle, G = damp sheen
// ─────────────────────────────────────────────────────────────────────────────
const PUDDLES = [
  // x, z, rx, rz, rot
  [-6.5, 13.8, 4.2, 2.3, 0.2], [6.8, 8.0, 3.0, 1.9, -0.3], [-13.2, 0.2, 4.8, 2.7, 0.5],
  [12.8, -2.2, 3.6, 2.2, -0.2], [1.0, -7.4, 3.2, 1.8, 0.1], [16.8, 9.6, 3.2, 1.7, 0.7],
  [-10.0, 20.6, 3.2, 1.8, -0.4], [5.8, 21.6, 2.8, 1.5, 0.3], [22.0, -14.0, 4.0, 2.3, 0.8],
  [-22.0, 17.0, 3.8, 2.0, -0.6], [3.4, -23.0, 4.2, 2.5, 0.15], [0.5, 4.2, 2.8, 1.5, 0.2],
  [-15.0, 12.8, 2.4, 1.4, 0.4], [24.0, 6.0, 3.4, 1.7, -0.5], [0.0, 31.0, 3.8, 1.9, 0.0],
  [-27.5, -6.0, 3.3, 1.7, 0.9], [27.5, -5.0, 3.0, 1.6, -0.8], [10.0, 17.0, 2.2, 1.3, 0.5],
  [-3.5, 17.0, 2.4, 1.2, -0.2], [18.0, -21.0, 3.6, 1.8, 0.35], [-18.0, -18.0, 3.4, 1.9, -0.4],
  [29.0, 14.5, 3.0, 1.6, 0.2], [-29.0, 13.0, 2.8, 1.5, -0.2], [0.0, -30.5, 5.0, 2.4, 0.0],
  [-7.0, -20.0, 2.2, 1.2, 0.6], [7.5, -19.5, 2.3, 1.3, -0.6], [-24.0, 3.0, 2.2, 1.2, 0.2],
  [24.0, 22.0, 2.8, 1.5, -0.3], [-18.5, 8.5, 2.6, 1.5, 0.0], [19.5, 3.5, 2.6, 1.4, 0.0], [0, -13.5, 2.8, 1.5, 0.0],
];

export function makeGroundTextures(aniso = 8) {
  const W = 2048, C = W / 2, S = W / 84; // px per metre, world [-42,42] → [0,2048]
  const c = makeCanvas(W, W), ec = makeCanvas(1024, 1024), mc = makeCanvas(512, 512);
  const ctx = c.getContext('2d'), ectx = ec.getContext('2d'), mctx = mc.getContext('2d');
  const rng = mulberry32(777);
  const px = (x, z) => [C + x * S, C + z * S];
  const EW = 1024 / 84, EC = 512;

  // ── base slab ───────────────────────────────────────────────────────────
  ctx.fillStyle = '#1c262b'; ctx.fillRect(0, 0, W, W);
  mctx.fillStyle = '#000'; mctx.fillRect(0, 0, 512, 512);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, 1024, 1024);

  // slab rings & sectors (concrete plates with joints)
  const ringEdges = [0, 5.4, 11.2, 17.6, 24.2, 30.0, 35.6, 42.2];
  const sectorCounts = [1, 10, 14, 18, 22, 26, 30];
  const plateCols = ['#243035', '#28343a', '#202c31', '#2b3538', '#1e292e', '#262f33', '#2a3539', '#1f2a2e', '#2d3638'];
  for (let ri = 0; ri < ringEdges.length - 1; ri++) {
    const r0 = ringEdges[ri], r1 = ringEdges[ri + 1];
    const n = sectorCounts[ri];
    const off = ri * 0.37;
    for (let s = 0; s < n; s++) {
      const a0 = off + (s / n) * TAU, a1 = off + ((s + 1) / n) * TAU;
      ctx.beginPath();
      if (ri === 0) { ctx.arc(C, C, r1 * S, 0, TAU); }
      else {
        ctx.arc(C, C, r1 * S, a0, a1);
        ctx.arc(C, C, r0 * S, a1, a0, true);
        ctx.closePath();
      }
      const col = plateCols[Math.floor(rng() * plateCols.length)];
      ctx.fillStyle = col; ctx.fill();
      ctx.strokeStyle = 'rgba(5,9,11,0.9)'; ctx.lineWidth = 5 + (ri > 3 ? 2 : 0); ctx.stroke();
      ctx.strokeStyle = 'rgba(170,190,190,0.05)'; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  // concrete grain: overlay noise + broad stains
  ctx.save();
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.55;
  ctx.drawImage(noiseCanvas(256, 256, { seed: 5, scale: 14, oct: 5, base: 128, amp: 85 }), 0, 0, W, W);
  ctx.globalAlpha = 0.4;
  ctx.drawImage(noiseCanvas(256, 256, { seed: 33, scale: 34, oct: 3, base: 128, amp: 70 }), 0, 0, W, W);
  ctx.restore();
  // broad wet/dark stains and dried patches
  for (let i = 0; i < 60; i++) {
    const x = rng() * W, y = rng() * W, r = 40 + rng() * 220;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rng() > 0.42;
    g.addColorStop(0, dark ? `rgba(4,8,10,${0.14 + rng() * 0.2})` : `rgba(130,140,130,${0.035 + rng() * 0.06})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // ── world markings ──────────────────────────────────────────────────────
  const paint = (alpha = 1) => `rgba(214,200,170,${alpha})`;
  ctx.save();
  ctx.translate(C, C);

  // central memory compass
  ctx.strokeStyle = paint(0.55); ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(0, 0, 4.55 * S, 0, TAU); ctx.stroke();
  ctx.strokeStyle = paint(0.32); ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, 4.05 * S, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 3.3 * S, 0, TAU); ctx.stroke();
  // ticks
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU, long = i % 9 === 0, mid = i % 3 === 0;
    const rA = 4.55 * S, rB = (4.55 - (long ? 0.42 : mid ? 0.26 : 0.13)) * S;
    ctx.strokeStyle = paint(long ? 0.72 : 0.42); ctx.lineWidth = long ? 5 : 2.5;
    ctx.beginPath(); ctx.moveTo(Math.sin(a) * rA, -Math.cos(a) * rA); ctx.lineTo(Math.sin(a) * rB, -Math.cos(a) * rB); ctx.stroke();
  }
  // 8-point compass star
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    const len = i % 2 === 0 ? 3.0 : 1.9, wid = i % 2 === 0 ? 0.42 : 0.26;
    ctx.save(); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(0, -len * S); ctx.lineTo(wid * S, 0); ctx.lineTo(0, 0.18 * S); ctx.lineTo(-wid * S, 0); ctx.closePath();
    ctx.fillStyle = paint(i % 2 === 0 ? 0.5 : 0.3); ctx.fill();
    ctx.restore();
  }
  // cardinal letters
  const cards = [['С', 0, -5.55], ['В', 1, 0], ['Ю', 0, 1], ['З', -1, 0]];
  const cardPos = [[0, -5.6], [5.55, 0], [0, 5.6], [-5.55, 0]];
  ['С', 'В', 'Ю', 'З'].forEach((ch, i) => {
    drawText(ctx, ch, cardPos[i][0] * S, cardPos[i][1] * S + 0.5 * S, { size: 1.05 * S, weight: 900, family: FONT_HEAVY, color: paint(0.6), align: 'center', baseline: 'middle' });
  });
  // arc text "ПАМЯТЬ · MEMORY · 记忆" around ring r=3.65
  ctx.fillStyle = paint(0.52);
  const arcText = 'ПАМЯТЬ · MEMORY · 记忆 · ПАМЯТЬ · MEMORY · 记忆 · ';
  const chars = [...arcText];
  const arcR = 3.7 * S;
  chars.forEach((ch, i) => {
    const a = (i / chars.length) * TAU;
    ctx.save(); ctx.rotate(a); ctx.translate(0, -arcR); drawText(ctx, ch, 0, 0, { size: 0.42 * S, weight: 800, family: FONT_COND, color: paint(0.56), align: 'center', baseline: 'middle' }); ctx.restore();
  });
  // center sigil
  ctx.strokeStyle = paint(0.48); ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 1.35 * S, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -1.35 * S); ctx.lineTo(1.35 * S, 0); ctx.lineTo(0, 1.35 * S); ctx.lineTo(-1.35 * S, 0); ctx.closePath(); ctx.stroke();
  ctx.fillStyle = 'rgba(170,58,34,0.6)';
  ctx.beginPath(); ctx.moveTo(0, -0.55 * S); ctx.lineTo(0.55 * S, 0); ctx.lineTo(0, 0.55 * S); ctx.lineTo(-0.55 * S, 0); ctx.closePath(); ctx.fill();

  // concentric ceremonial rings (broken, worn)
  const ringDefs = [
    { r: 10.2, w: 5, a: 0.28, dash: [140, 26, 20, 26] },
    { r: 16.0, w: 3, a: 0.2, dash: [70, 40, 200, 60] },
    { r: 21.5, w: 7, a: 0.26, dash: [300, 70] },
    { r: 27.2, w: 3, a: 0.2, dash: [48, 32] },
    { r: 31.2, w: 4, a: 0.25, dash: [160, 40] },
  ];
  ringDefs.forEach((rd, i) => {
    ctx.save(); ctx.strokeStyle = paint(rd.a); ctx.lineWidth = rd.w; ctx.setLineDash(rd.dash); ctx.lineDashOffset = i * 130;
    ctx.beginPath(); ctx.arc(0, 0, rd.r * S, 0, TAU); ctx.stroke(); ctx.restore();
  });
  // radial spokes (every 30°) from 9m to 19m, faded
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24;
    ctx.strokeStyle = paint(0.16); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(Math.sin(a) * 9.0 * S, -Math.cos(a) * 9.0 * S);
    ctx.lineTo(Math.sin(a) * 19.5 * S, -Math.cos(a) * 19.5 * S); ctx.stroke();
    // node diamond
    ctx.save(); ctx.translate(Math.sin(a) * 19.5 * S, -Math.cos(a) * 19.5 * S); ctx.rotate(a + Math.PI / 4);
    ctx.fillStyle = paint(0.22); ctx.fillRect(-0.22 * S, -0.22 * S, 0.44 * S, 0.44 * S); ctx.restore();
  }
  // hazard chevrons ring at r 33.0–35.1
  const chevR0 = 33.1 * S, chevR1 = 35.1 * S, N = 92;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU;
    const worn = 0.2 + rng() * 0.28;
    ctx.beginPath();
    ctx.arc(0, 0, chevR1, a0, a1); ctx.arc(0, 0, chevR0, a1, a0, true); ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? `rgba(196,156,62,${worn})` : `rgba(12,14,14,${worn * 0.9})`;
    ctx.fill();
  }
  // broke-out gaps in the chevron band
  for (let i = 0; i < 16; i++) {
    const a = rng() * TAU, rr = (33 + rng() * 4) * S, s = (0.5 + rng() * 2.2) * S;
    ctx.save(); ctx.rotate(a); ctx.translate(0, -rr);
    ctx.fillStyle = 'rgba(32,42,46,0.92)';
    ctx.beginPath(); ctx.ellipse(0, 0, s * 1.8, s * 0.7, rng() * 2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // memory-map connector lines center → anchors → monolith
  const anchors = [[-18.5, 8.5], [19.5, 3.5], [0, -13.5]];
  anchors.forEach(([ax, az], i) => {
    const ang = Math.atan2(ax, -az); // from north? just line
    const d = Math.hypot(ax, az);
    const nx = Math.sin(ang), nz = -Math.cos(ang);
    // from ring 5.4 to pad
    ctx.strokeStyle = paint(0.24); ctx.lineWidth = 3.5; ctx.setLineDash([26, 18]);
    ctx.beginPath(); ctx.moveTo((ax / d) * 5.6 * S, (az / d) * 5.6 * S); ctx.lineTo(ax * S, az * S); ctx.stroke();
    ctx.setLineDash([]);
    // node
    ctx.save(); ctx.translate(ax * S, az * S); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = paint(0.4); ctx.lineWidth = 4; ctx.strokeRect(-0.55 * S, -0.55 * S, 1.1 * S, 1.1 * S); ctx.restore();
  });
  // line from C to monolith
  ctx.strokeStyle = paint(0.22); ctx.lineWidth = 4; ctx.setLineDash([40, 26]);
  ctx.beginPath(); ctx.moveTo(0, -15.6 * S); ctx.lineTo(0, -40.5 * S); ctx.stroke(); ctx.setLineDash([]);
  // arrows pointing toward the monolith
  for (let k = 0; k < 4; k++) {
    const zz = (-22 - k * 4.5) * S;
    ctx.strokeStyle = paint(0.28); ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-0.5 * S, zz + 0.5 * S); ctx.lineTo(0, zz); ctx.lineTo(0.5 * S, zz + 0.5 * S); ctx.stroke();
  }

  ctx.restore();

  // anchor pads (drawn in unrotated world coords)
  anchors.forEach(([ax, az], i) => {
    const [x, y] = px(ax, az);
    ctx.save(); ctx.translate(x, y);
    // dark inset disc
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 3.1 * S);
    g.addColorStop(0, 'rgba(8,13,16,0.86)'); g.addColorStop(0.72, 'rgba(12,18,22,0.72)'); g.addColorStop(1, 'rgba(12,18,22,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 3.1 * S, 0, TAU); ctx.fill();
    ctx.strokeStyle = paint(0.5); ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, 2.7 * S, 0, TAU); ctx.stroke();
    ctx.strokeStyle = paint(0.32); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 2.35 * S, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 1.95 * S, 0, TAU); ctx.stroke();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * TAU;
      ctx.strokeStyle = paint(k % 6 === 0 ? 0.6 : 0.32); ctx.lineWidth = k % 6 === 0 ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(Math.sin(a) * 2.35 * S, -Math.cos(a) * 2.35 * S);
      ctx.lineTo(Math.sin(a) * (k % 6 === 0 ? 2.7 : 2.5) * S, -Math.cos(a) * (k % 6 === 0 ? 2.7 : 2.5) * S); ctx.stroke();
    }
    drawText(ctx, ['I', 'II', 'III'][i], 0, 3.6 * S, { size: 0.9 * S, family: FONT_HEAVY, color: paint(0.42), align: 'center', baseline: 'middle' });
    ctx.restore();
  });

  // ── cracks & fissures ───────────────────────────────────────────────────
  function crack(startX, startZ, len, angle, width, glow, depth = 0) {
    let x = startX, z = startZ, a = angle;
    const pts = [[x, z]];
    const steps = Math.ceil(len / 1.1);
    for (let i = 0; i < steps; i++) {
      a += (rng() - 0.5) * 0.85;
      x += Math.sin(a) * 1.1; z += Math.cos(a) * 1.1;
      if (Math.hypot(x, z) > 41.6) break;
      pts.push([x, z]);
    }
    // dark fissure body
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(3,6,8,0.92)';
    for (let pass = 0; pass < 2; pass++) {
      ctx.lineWidth = (width + pass * 2.5);
      ctx.beginPath();
      pts.forEach(([px_, pz_], i) => { const [cx_, cy_] = px(px_, pz_); if (i === 0) ctx.moveTo(cx_, cy_); else ctx.lineTo(cx_, cy_); });
      ctx.stroke();
    }
    // highlight lip
    ctx.strokeStyle = 'rgba(150,170,170,0.13)'; ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach(([px_, pz_], i) => { const [cx_, cy_] = px(px_, pz_); if (i === 0) ctx.moveTo(cx_ + 2, cy_ + 2); else ctx.lineTo(cx_ + 2, cy_ + 2); });
    ctx.stroke();
    ctx.restore();
    if (glow) {
      ectx.save(); ectx.lineCap = 'round'; ectx.lineJoin = 'round';
      ectx.shadowColor = '#ff6a1e'; ectx.shadowBlur = 16;
      ectx.strokeStyle = 'rgba(255,120,40,0.85)'; ectx.lineWidth = Math.max(1, width * 0.36);
      ectx.beginPath();
      pts.forEach(([px_, pz_], i) => { const ex = EC + px_ * EW, ey = EC + pz_ * EW; if (i === 0) ectx.moveTo(ex, ey); else ectx.lineTo(ex, ey); });
      ectx.stroke();
      ectx.restore();
      // ember hot spots
      pts.forEach(([px_, pz_], i) => {
        if (rng() > 0.78) {
          const ex = EC + px_ * EW, ey = EC + pz_ * EW;
          const g2 = ectx.createRadialGradient(ex, ey, 0, ex, ey, 14);
          g2.addColorStop(0, 'rgba(255,160,70,0.9)'); g2.addColorStop(1, 'rgba(255,80,20,0)');
          ectx.fillStyle = g2; ectx.fillRect(ex - 14, ey - 14, 28, 28);
        }
      });
    }
    // branches
    if (depth < 2) {
      const n = 1 + Math.floor(rng() * 2);
      for (let b = 0; b < n; b++) {
        const idx = Math.floor(rng() * Math.max(1, pts.length - 2));
        const [bx, bz] = pts[idx] || pts[0];
        crack(bx, bz, len * (0.3 + rng() * 0.25), a + (rng() > 0.5 ? 1 : -1) * (0.6 + rng() * 0.7), width * 0.55, glow && rng() > 0.3, depth + 1);
      }
    }
  }
  // rim fissures (glowing) + inner hairline cracks
  for (let i = 0; i < 9; i++) {
    const a = [-2.7, -0.9, 0.5, 2.3, 3.4, 1.4, -1.8, 0.05, 2.9][i] + (rng() - 0.5) * 0.3;
    const rr = 40 + rng() * 1.5;
    crack(Math.sin(a) * rr, -Math.cos(a) * rr, 12 + rng() * 11, a + Math.PI + (rng() - 0.5) * 0.4, 5 + rng() * 4, true);
  }
  for (let i = 0; i < 14; i++) {
    const a = rng() * TAU, rr = 12 + rng() * 24;
    crack(Math.sin(a) * rr, -Math.cos(a) * rr, 5 + rng() * 7, rng() * TAU, 2 + rng() * 2.2, rng() > 0.72);
  }
  // long fissure from northern rim toward monolith
  crack(-2.2, -36.5, 11, Math.PI, 8, true);
  crack(3.6, -37.0, 9, Math.PI - 0.3, 6, true);

  // skid marks / tar seams
  for (let i = 0; i < 8; i++) {
    const [sx, sz] = px(-25 + rng() * 50, -25 + rng() * 50);
    ctx.save(); ctx.translate(sx, sz); ctx.rotate(rng() * TAU);
    ctx.strokeStyle = `rgba(4,6,7,${0.2 + rng() * 0.25})`; ctx.lineWidth = 6 + rng() * 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-rng() * 150, 0); ctx.quadraticCurveTo(0, (rng() - 0.5) * 60, rng() * 150, 0); ctx.stroke();
    ctx.restore();
  }
  // scuffs, debris specks, tiny leaves of ash
  for (let i = 0; i < 900; i++) {
    const [x, y] = px((rng() - 0.5) * 73, (rng() - 0.5) * 73);
    const r = 0.6 + rng() * 2.6;
    ctx.fillStyle = rng() > 0.5 ? `rgba(215,205,185,${0.04 + rng() * 0.12})` : `rgba(4,7,8,${0.16 + rng() * 0.3})`;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.4 + rng() * 0.6), rng() * 3, 0, TAU); ctx.fill();
  }
  // ragged paint erosion: dusty concrete-colored noise veil chips the markings back
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.16;
  ctx.drawImage(noiseCanvas(256, 256, { seed: 9, scale: 26, oct: 3, base: 60, amp: 160, tint: [4, 8, 6] }), 0, 0, W, W);
  ctx.restore();
  // gentle rim darkening for depth
  const fixG = ctx.createRadialGradient(C, C, 0, C, C, 1050);
  fixG.addColorStop(0, 'rgba(26,36,41,0.0)'); fixG.addColorStop(0.8, 'rgba(10,16,19,0.05)'); fixG.addColorStop(1, 'rgba(8,13,16,0.22)');
  ctx.fillStyle = fixG; ctx.fillRect(0, 0, W, W);

  // puddles in albedo (dark, glossy) + mask
  for (const [x, z, rx, rz, rot] of PUDDLES) {
    const [cx_, cy_] = px(x, z);
    ctx.save(); ctx.translate(cx_, cy_); ctx.rotate(rot);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(rx, rz) * S);
    g.addColorStop(0, 'rgba(5,10,13,0.92)'); g.addColorStop(0.62, 'rgba(6,12,15,0.82)'); g.addColorStop(0.86, 'rgba(8,14,17,0.45)'); g.addColorStop(1, 'rgba(8,14,17,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, rx * S, rz * S, 0, 0, TAU); ctx.fill();
    ctx.restore();
    // mask
    mctx.save(); mctx.translate(EC + x * EW, EC + z * EW); mctx.rotate(rot);
    const gm = mctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(rx, rz) * EW);
    gm.addColorStop(0, 'rgba(255,255,255,0.96)'); gm.addColorStop(0.55, 'rgba(255,255,255,0.85)'); gm.addColorStop(0.8, 'rgba(255,255,255,0.35)'); gm.addColorStop(1, 'rgba(255,255,255,0)');
    mctx.fillStyle = gm; mctx.beginPath(); mctx.ellipse(0, 0, rx * EW * 1.08, rz * EW * 1.08, 0, 0, TAU); mctx.fill();
    mctx.restore();
  }
  // damp sheen noise in G channel
  {
    const img = mctx.getImageData(0, 0, 512, 512), d = img.data;
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
      const i = (y * 512 + x) * 4;
      const n = fbm2(x / 512 * 9, y / 512 * 9, 42, 3);
      d[i + 1] = Math.max(0, Math.min(255, (n - 0.3) * 420));
      d[i + 2] = 0;
    }
    mctx.putImageData(img, 0, 0);
  }

  // outer abyss fade: darken the last metre and a half toward rim
  const rimG = ctx.createRadialGradient(C, C, 38.2 * S, C, C, 42.4 * S);
  rimG.addColorStop(0, 'rgba(3,6,8,0)'); rimG.addColorStop(1, 'rgba(3,6,8,0.9)');
  ctx.fillStyle = rimG; ctx.beginPath(); ctx.arc(C, C, 42.4 * S, 0, TAU); ctx.fill();

  return {
    map: texFromCanvas(c, { srgb: true, wrap: false, aniso, name: 'ground-albedo' }),
    emissiveMap: texFromCanvas(ec, { srgb: true, wrap: false, aniso, name: 'ground-emissive' }),
    maskMap: texFromCanvas(mc, { srgb: false, wrap: false, aniso, name: 'ground-mask' }),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Sign artwork — original typographic posters
// ─────────────────────────────────────────────────────────────────────────────
const CREAM = '#e6d9be', INK = '#0d1011', RED = '#b3301c', EMBER = '#f08035';

function signBase(ctx, w, h, color = '#e6d9be') {
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.globalAlpha = 0.35; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed: 71, scale: 7, oct: 3, base: 128, amp: 50 }), 0, 0, w, h);
  ctx.restore();
}

function makePamyatSign() {
  const W = 1024, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(901);
  signBase(ctx, W, H, CREAM);
  // constructivist geometry: big black diagonal, red circle, bars
  ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(360, 0); ctx.lineTo(140, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(128, 350, 96, 0, TAU); ctx.fill();
  ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(128, 350, 44, 0, TAU); ctx.fill();
  ctx.fillStyle = RED; ctx.fillRect(360, 0, W - 360, 26);
  ctx.fillStyle = INK; for (let i = 0; i < 14; i++) ctx.fillRect(360 + i * 48, 30, 24, 10);
  // headline
  drawText(ctx, 'ПАМЯТЬ', 388, 232, { size: 190, weight: 900, family: FONT_HEAVY, color: INK, spacing: -6 });
  drawText(ctx, 'ПАМЯТЬ', 388, 232, { size: 190, weight: 900, family: FONT_HEAVY, color: 'transparent', spacing: -6 });
  // red bar & subtitle
  ctx.fillStyle = RED; ctx.fillRect(392, 262, 560, 12);
  drawText(ctx, '你无法带走这里的一切', 392, 326, { size: 54, weight: 800, family: FONT_CJK_SERIF, color: INK, spacing: 4 });
  drawText(ctx, 'MEMORY IS NOT A CAGE', 394, 372, { size: 26, weight: 700, family: FONT_MONO, color: '#3a3830', spacing: 5 });
  drawText(ctx, 'СЛОЙ 17 · АРХИВ', 394, 406, { size: 22, weight: 700, family: FONT_MONO, color: RED, spacing: 4 });
  // small corner marks
  ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = INK; ctx.fillRect(880, 420, 96, 48);
  drawText(ctx, '17', 928, 456, { size: 36, weight: 900, family: FONT_HEAVY, color: CREAM, align: 'center' });
  // right chevron marks
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i === 0 ? RED : 'rgba(13,16,17,0.5)';
    ctx.beginPath(); ctx.moveTo(920 - i * 26, 316); ctx.lineTo(942 - i * 26, 334); ctx.lineTo(920 - i * 26, 352); ctx.closePath(); ctx.fill();
  }
  grimePass(ctx, W, H, rng, 0.85);
  // bullet holes / tears
  for (let i = 0; i < 5; i++) { ctx.fillStyle = 'rgba(4,6,7,0.9)'; ctx.beginPath(); ctx.arc(rng() * W, rng() * H, 5 + rng() * 7, 0, TAU); ctx.fill(); }
  return c;
}

function makeVyhodSign() {
  const W = 1024, H = 384, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(902);
  ctx.fillStyle = '#0a1a1d'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.4; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed: 41, scale: 8, oct: 3, base: 128, amp: 60 }), 0, 0, W, H);
  ctx.restore();
  // giant cream arrow pointing right/up
  ctx.fillStyle = '#6e1c14'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(300, 0); ctx.lineTo(180, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = CREAM;
  // arrow
  ctx.beginPath(); ctx.moveTo(52, 160); ctx.lineTo(160, 160); ctx.lineTo(160, 108); ctx.lineTo(252, 192); ctx.lineTo(160, 276); ctx.lineTo(160, 224); ctx.lineTo(52, 224); ctx.closePath(); ctx.fill();
  drawText(ctx, 'ВЫХОД', 312, 196, { size: 150, weight: 900, family: FONT_HEAVY, color: CREAM, spacing: 2 });
  drawText(ctx, 'ЕСТЬ', 808, 196, { size: 150, weight: 900, family: FONT_HEAVY, color: EMBER, spacing: 2 });
  ctx.fillStyle = CREAM; ctx.fillRect(316, 232, 660, 5);
  drawText(ctx, 'THERE IS AN EXIT  ·  出口是存在的', 316, 286, { size: 34, weight: 800, family: FONT_CJK_SANS, color: CREAM, spacing: 3 });
  drawText(ctx, 'НО НЕ ДЛЯ ВСЕХ', 316, 338, { size: 24, weight: 700, family: FONT_MONO, color: '#c9a47a', spacing: 6 });
  // exit pictogram
  ctx.strokeStyle = EMBER; ctx.lineWidth = 6; ctx.strokeRect(700, 292, 92, 64);
  ctx.fillStyle = EMBER; ctx.fillRect(760, 292, 32, 64);
  grimePass(ctx, W, H, rng, 0.8);
  return c;
}

function makeNezabyvaySign() {
  const W = 300, H = 1024, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(903);
  ctx.fillStyle = '#150c0b'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = RED; ctx.lineWidth = 10; ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = RED; ctx.fillRect(14, 96, W - 28, 84);
  drawText(ctx, 'НЕ', W / 2, 158, { size: 62, weight: 900, family: FONT_HEAVY, color: '#f2e6cc', align: 'center', spacing: 4 });
  const letters = ['З', 'А', 'Б', 'Ы', 'В', 'А', 'Й'];
  letters.forEach((ch, i) => {
    drawText(ctx, ch, W / 2, 262 + i * 93, { size: 84, weight: 900, family: FONT_HEAVY, color: i === 4 ? EMBER : CREAM, align: 'center', baseline: 'middle' });
  });
  ctx.fillStyle = CREAM; ctx.fillRect(60, 924, W - 120, 3);
  drawText(ctx, '不要忘记', W / 2, 972, { size: 38, weight: 800, family: FONT_CJK_SERIF, color: CREAM, align: 'center', spacing: 4 });
  drawText(ctx, 'DO NOT FORGET', W / 2, 1006, { size: 15, weight: 700, family: FONT_MONO, color: '#b9a789', align: 'center', spacing: 3 });
  grimePass(ctx, W, H, rng, 0.8);
  return c;
}

function makeOstorozhnoSign() {
  const W = 768, H = 384, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(904);
  ctx.fillStyle = '#d9a83a'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.3; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed: 23, scale: 8, oct: 3, base: 128, amp: 80 }), 0, 0, W, H); ctx.restore();
  ctx.strokeStyle = '#111'; ctx.lineWidth = 16; ctx.strokeRect(16, 16, W - 32, H - 32);
  // warning triangle
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(110, 74); ctx.lineTo(196, 232); ctx.lineTo(24, 232); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d9a83a'; ctx.beginPath(); ctx.moveTo(110, 108); ctx.lineTo(168, 210); ctx.lineTo(52, 210); ctx.closePath(); ctx.fill();
  drawText(ctx, '!', 110, 200, { size: 92, weight: 900, family: FONT_HEAVY, color: '#111', align: 'center' });
  drawText(ctx, 'ОСТОРОЖНО', 232, 128, { size: 84, weight: 900, family: FONT_HEAVY, color: '#111', spacing: -1 });
  drawText(ctx, 'СОН', 232, 234, { size: 112, weight: 900, family: FONT_HEAVY, color: '#8e1f13', spacing: 6 });
  ctx.fillStyle = '#111'; ctx.fillRect(420, 248, 300, 5);
  drawText(ctx, '小心：梦境', 232, 306, { size: 48, weight: 800, family: FONT_CJK_SERIF, color: '#111', spacing: 4 });
  drawText(ctx, 'CAUTION: DREAM', 234, 344, { size: 22, weight: 700, family: FONT_MONO, color: '#2a210e', spacing: 4 });
  grimePass(ctx, W, H, rng, 0.75);
  return c;
}

function makeJyluSign() {
  const W = 1024, H = 448, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(905);
  ctx.fillStyle = '#132a2e'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.5; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed: 55, scale: 8, oct: 4, base: 128, amp: 70 }), 0, 0, W, H); ctx.restore();
  // paint bands
  ctx.fillStyle = RED; ctx.fillRect(0, 0, W, 20);
  ctx.fillStyle = CREAM; ctx.fillRect(0, H - 24, W, 24);
  // huge Chinese slogan
  drawText(ctx, '记忆不是牢笼', 48, 236, { size: 166, weight: 900, family: FONT_CJK_SERIF, color: CREAM, spacing: 6 });
  ctx.fillStyle = RED; ctx.beginPath(); ctx.moveTo(48, 276); ctx.lineTo(860, 276); ctx.lineTo(812, 316); ctx.lineTo(48, 316); ctx.closePath(); ctx.fill();
  drawText(ctx, 'MEMORY IS NOT A CAGE', 54, 374, { size: 40, weight: 800, family: FONT_HEAVY, color: '#c9b792', spacing: 6 });
  drawText(ctx, 'ПАМЯТЬ — ЭТО НЕ КЛЕТКА', 54, 418, { size: 24, weight: 700, family: FONT_MONO, color: '#8aa6a2', spacing: 5 });
  // red corner number
  drawText(ctx, '17', 880, 150, { size: 96, weight: 900, family: FONT_HEAVY, color: RED, align: 'right' });
  grimePass(ctx, W, H, rng, 0.85);
  return c;
}

function makeLayer17Sign() {
  const W = 1024, H = 448, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(906);
  ctx.fillStyle = '#2c383a'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.7; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed: 66, scale: 8, oct: 4, base: 128, amp: 85 }), 0, 0, W, H); ctx.restore();
  // stencil paint: big "17", Chinese label
  drawText(ctx, '17', 42, 338, { size: 300, weight: 900, family: FONT_HEAVY, color: 'rgba(232,220,196,0.86)', spacing: -10 });
  ctx.fillStyle = 'rgba(176,54,32,0.9)'; ctx.fillRect(428, 54, 22, 330);
  drawText(ctx, '第', 464, 168, { size: 88, weight: 900, family: FONT_CJK_SANS, color: 'rgba(232,220,196,0.9)' });
  drawText(ctx, '17', 576, 168, { size: 86, weight: 900, family: FONT_HEAVY, color: 'rgba(232,220,196,0.9)' });
  drawText(ctx, '记忆层', 688, 168, { size: 88, weight: 900, family: FONT_CJK_SANS, color: 'rgba(232,220,196,0.9)' });
  drawText(ctx, 'СЛОЙ ПАМЯТИ 17', 470, 252, { size: 40, weight: 800, family: FONT_HEAVY, color: 'rgba(224,168,90,0.9)', spacing: 5 });
  drawText(ctx, 'MEMORY STRATUM XVII  /  NO RETURN BEYOND THIS MARK', 470, 308, { size: 21, weight: 700, family: FONT_MONO, color: 'rgba(210,202,184,0.78)', spacing: 2 });
  drawText(ctx, 'ОСТОРОЖНО — ДАЛЬШЕ НЕТ ПАМЯТИ', 470, 356, { size: 22, weight: 700, family: FONT_MONO, color: 'rgba(198,90,56,0.9)', spacing: 2 });
  // stencil breaks
  for (let i = 0; i < 240; i++) { ctx.fillStyle = `rgba(48,58,60,${0.25 + rng() * 0.35})`; ctx.fillRect(rng() * W, rng() * H, 2 + rng() * 10, 1 + rng() * 3); }
  dripPass(ctx, W, H, rng, 22, '10,14,14');
  grimePass(ctx, W, H, rng, 1.0);
  return c;
}

function makeVyNeSign() {
  const W = 768, H = 320, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(907);
  ctx.fillStyle = '#7d1f17'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = CREAM; ctx.lineWidth = 8; ctx.strokeRect(14, 14, W - 28, H - 28);
  drawText(ctx, 'ВЫ НЕ ЗДЕСЬ', W / 2, 148, { size: 104, weight: 900, family: FONT_HEAVY, color: CREAM, align: 'center', spacing: 2 });
  ctx.fillStyle = CREAM; ctx.fillRect(52, 178, W - 104, 3);
  drawText(ctx, 'YOU ARE NOT HERE', W / 2, 222, { size: 30, weight: 800, family: FONT_MONO, color: '#e8c89a', align: 'center', spacing: 6 });
  drawText(ctx, '你不在这里 · 你从未离开', W / 2, 270, { size: 36, weight: 800, family: FONT_CJK_SERIF, color: CREAM, align: 'center', spacing: 4 });
  grimePass(ctx, W, H, rng, 0.9);
  return c;
}

function makeExitRoadSign() {
  const W = 640, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(908);
  ctx.fillStyle = '#1b5a63'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = CREAM; ctx.lineWidth = 9; ctx.strokeRect(12, 12, W - 24, H - 24);
  drawText(ctx, 'ВЫХОД', 44, 112, { size: 86, weight: 900, family: FONT_HEAVY, color: CREAM, spacing: 2 });
  drawText(ctx, 'EXIT · 出口', 46, 160, { size: 26, weight: 700, family: FONT_MONO, color: '#c9d8d0', spacing: 4 });
  ctx.fillStyle = CREAM; ctx.beginPath(); ctx.moveTo(440, 84); ctx.lineTo(556, 84); ctx.lineTo(556, 50); ctx.lineTo(618, 106); ctx.lineTo(556, 162); ctx.lineTo(556, 128); ctx.lineTo(440, 128); ctx.closePath(); ctx.fill();
  drawText(ctx, '17', 46, 222, { size: 32, weight: 800, family: FONT_MONO, color: '#e8c89a', spacing: 3 });
  grimePass(ctx, W, H, rng, 0.8);
  return c;
}

function makePressaSign() {
  const W = 640, H = 224, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(909);
  ctx.fillStyle = '#102124'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = EMBER; ctx.fillRect(0, 0, W, 12); ctx.fillRect(0, H - 12, W, 12);
  drawText(ctx, 'ПРЕССА', 36, 132, { size: 112, weight: 900, family: FONT_HEAVY, color: CREAM, spacing: 6 });
  drawText(ctx, '24', 520, 108, { size: 70, weight: 900, family: FONT_HEAVY, color: EMBER, spacing: 2, align: 'right' });
  drawText(ctx, 'ГАЗЕТЫ · ЖУРНАЛЫ · 报纸', 40, 184, { size: 28, weight: 700, family: FONT_CJK_SANS, color: '#c8b795', spacing: 3 });
  grimePass(ctx, W, H, rng, 0.85);
  return c;
}

function makeAnchorPlaque(index) {
  const W = 320, H = 160, c = makeCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#1a1d1b'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#b99a5c'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, W - 16, H - 16);
  drawText(ctx, ['I', 'II', 'III'][index], 34, 100, { size: 84, weight: 900, family: FONT_HEAVY, color: '#e6d9be' });
  drawText(ctx, 'УЗЕЛ ПАМЯТИ', 140, 70, { size: 26, weight: 800, family: FONT_HEAVY, color: '#e6d9be', spacing: 2 });
  drawText(ctx, 'MEMORY NODE', 140, 100, { size: 17, weight: 700, family: FONT_MONO, color: '#b99a5c', spacing: 3 });
  drawText(ctx, '记忆锚点', 140, 134, { size: 26, weight: 800, family: FONT_CJK_SERIF, color: '#e6d9be', spacing: 4 });
  return c;
}

export function makeSignTexture(kind, aniso = 4) {
  let canvas;
  switch (kind) {
    case 'pamyat': canvas = makePamyatSign(); break;
    case 'vyhod': canvas = makeVyhodSign(); break;
    case 'nezabyvay': canvas = makeNezabyvaySign(); break;
    case 'ostorozhno': canvas = makeOstorozhnoSign(); break;
    case 'jylu': canvas = makeJyluSign(); break;
    case 'layer17': canvas = makeLayer17Sign(); break;
    case 'vyne': canvas = makeVyNeSign(); break;
    case 'exitroad': canvas = makeExitRoadSign(); break;
    case 'pressa': canvas = makePressaSign(); break;
    case 'anchor0': canvas = makeAnchorPlaque(0); break;
    case 'anchor1': canvas = makeAnchorPlaque(1); break;
    case 'anchor2': canvas = makeAnchorPlaque(2); break;
    default: canvas = makeCanvas(64, 64);
  }
  return texFromCanvas(canvas, { srgb: true, aniso, name: 'sign-' + kind });
}

// ─────────────────────────────────────────────────────────────────────────────
// Misc utility textures
// ─────────────────────────────────────────────────────────────────────────────
export function makeGlowTexture() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.36, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; // used as additive mask; values authored perceptually
  t.name = 'glow';
  return t;
}

export function makeMistTexture(seed = 1) {
  const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S - 0.5, v = y / S - 0.5;
    const r = Math.sqrt(u * u + v * v) * 2;
    const fall = Math.max(0, 1 - r);
    const n = fbm2(x / S * 4.5 + seed * 3.1, y / S * 4.5 + seed * 1.7, seed, 4);
    const a = Math.max(0, Math.min(1, (n - 0.3) * 1.9)) * fall * fall * 1.6;
    const i = (y * S + x) * 4;
    d[i] = 200; d[i + 1] = 225; d[i + 2] = 226; d[i + 3] = Math.max(0, Math.min(255, a * 255));
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.name = 'mist-' + seed;
  return t;
}

export function makeConcreteTexture(aniso = 4, seed = 3) {
  const W = 512, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(seed * 131 + 7);
  ctx.fillStyle = '#8a887c'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.6; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed, scale: 9, oct: 4, base: 128, amp: 85 }), 0, 0, W, H); ctx.restore();
  // aggregate specks
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng() > 0.5 ? `rgba(210,205,188,${0.06 + rng() * 0.16})` : `rgba(20,22,22,${0.08 + rng() * 0.22})`;
    const r = 0.7 + rng() * 2.4;
    ctx.beginPath(); ctx.arc(rng() * W, rng() * H, r, 0, TAU); ctx.fill();
  }
  // hairline cracks
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = `rgba(16,18,18,${0.35 + rng() * 0.35})`; ctx.lineWidth = 1 + rng() * 1.5;
    let x = rng() * W, y = rng() * H; ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 10; k++) { x += (rng() - 0.5) * 46; y += 14 + rng() * 26; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  dripPass(ctx, W, H, rng, 12, '24,26,24');
  const t = texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'concrete-' + seed });
  return t;
}

export function makeMetalTexture(aniso = 4, seed = 11) {
  const W = 512, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(seed * 97 + 5);
  ctx.fillStyle = '#8c8a80'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.55; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed, scale: 12, oct: 4, base: 128, amp: 70 }), 0, 0, W, H); ctx.restore();
  // scratches
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = rng() > 0.4 ? `rgba(20,22,22,${0.12 + rng() * 0.25})` : `rgba(230,225,210,${0.08 + rng() * 0.2})`;
    ctx.lineWidth = 0.8 + rng() * 1.8; ctx.beginPath();
    const x = rng() * W, y = rng() * H; ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 160, y + (rng() - 0.5) * 26); ctx.stroke();
  }
  // rust blotches
  for (let i = 0; i < 26; i++) {
    const x = rng() * W, y = rng() * H, r = 8 + rng() * 42;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(122,58,26,${0.25 + rng() * 0.35})`); g.addColorStop(1, 'rgba(122,58,26,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  dripPass(ctx, W, H, rng, 14, '76,36,16');
  return texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'metal-' + seed });
}

export function makeClockFace(aniso = 4) {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d'), rng = mulberry32(551);
  ctx.clearRect(0, 0, S, S);
  ctx.fillStyle = '#0b1215'; ctx.beginPath(); ctx.arc(S / 2, S / 2, 250, 0, TAU); ctx.fill();
  // rim rings
  ctx.strokeStyle = '#b8924e'; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(S / 2, S / 2, 236, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(230,217,190,0.5)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(S / 2, S / 2, 214, 0, TAU); ctx.stroke();
  // tick marks + roman-ish numerals
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU, long = i % 5 === 0;
    ctx.strokeStyle = long ? '#e6d9be' : 'rgba(230,217,190,0.4)'; ctx.lineWidth = long ? 7 : 2.5;
    ctx.beginPath(); ctx.moveTo(S / 2 + Math.sin(a) * 196, S / 2 - Math.cos(a) * 196); ctx.lineTo(S / 2 + Math.sin(a) * (long ? 166 : 180), S / 2 - Math.cos(a) * (long ? 166 : 180)); ctx.stroke();
  }
  const nums = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  nums.forEach((n, i) => {
    const a = (i / 12) * TAU;
    drawText(ctx, n, S / 2 + Math.sin(a) * 134, S / 2 - Math.cos(a) * 134 + 2, { size: n.length > 2 ? 40 : 52, weight: 900, family: FONT_HEAVY, color: '#e6d9be', align: 'center', baseline: 'middle' });
  });
  // hands frozen at 11:47 (time of the coma)
  ctx.save(); ctx.translate(S / 2, S / 2);
  ctx.save(); ctx.rotate((11 + 47 / 60) / 12 * TAU + 0.18); ctx.fillStyle = '#e6d9be'; ctx.shadowColor = '#ff9a4a'; ctx.shadowBlur = 18;
  ctx.beginPath(); ctx.moveTo(-12, 24); ctx.lineTo(-7, -118); ctx.lineTo(0, -132); ctx.lineTo(7, -118); ctx.lineTo(12, 24); ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.save(); ctx.rotate((47 / 60) * TAU); ctx.fillStyle = '#e6d9be'; ctx.beginPath(); ctx.moveTo(-8, 30); ctx.lineTo(-5, -190); ctx.lineTo(0, -206); ctx.lineTo(5, -190); ctx.lineTo(8, 30); ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.rotate(2.15); ctx.fillStyle = '#d24a2c'; ctx.beginPath(); ctx.moveTo(-3, 40); ctx.lineTo(-2, -170); ctx.lineTo(0, -184); ctx.lineTo(2, -170); ctx.lineTo(3, 40); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#b8924e'; ctx.beginPath(); ctx.arc(S / 2, S / 2, 13, 0, TAU); ctx.fill();
  grimePass(ctx, S, S, rng, 0.75);
  return texFromCanvas(c, { srgb: true, aniso, name: 'clock-face' });
}

// Circular rune halo drawn under each anchor (additive, rotated over time)
export function makeHaloTexture() {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d'), rng = mulberry32(313);
  ctx.clearRect(0, 0, S, S); ctx.translate(S / 2, S / 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 238, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 220, 0, TAU); ctx.stroke();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = i % 4 === 0 ? 4 : 1.5;
    ctx.beginPath(); ctx.moveTo(Math.sin(a) * 220, -Math.cos(a) * 220); ctx.lineTo(Math.sin(a) * (i % 4 === 0 ? 200 : 210), -Math.cos(a) * (i % 4 === 0 ? 200 : 210)); ctx.stroke();
  }
  // rune glyphs
  const glyphs = 'ПАМЯТЬ·УЗЕЛ·I·II·III·记忆·';
  [...glyphs].forEach((ch, i, arr) => {
    const a = (i / arr.length) * TAU;
    ctx.save(); ctx.rotate(a); ctx.translate(0, -186);
    drawText(ctx, ch, 0, 0, { size: 30, weight: 800, family: FONT_HEAVY, color: 'rgba(255,255,255,0.82)', align: 'center', baseline: 'middle' });
    ctx.restore();
  });
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, 150 + i * 16, i * 1.3, i * 1.3 + 2.1); ctx.stroke(); }
  // ticks/needles
  for (let i = 0; i < 6; i++) { ctx.save(); ctx.rotate((i / 6) * TAU); ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.moveTo(0, -150); ctx.lineTo(6, -120); ctx.lineTo(-6, -120); ctx.closePath(); ctx.fill(); ctx.restore(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace; t.name = 'halo';
  return t;
}

// Paper sheet atlas for scattered pages (newsprint columns)
export function makePaperTexture(aniso = 4) {
  const W = 256, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(88);
  ctx.fillStyle = '#c9c0a8'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1d1a16'; ctx.fillRect(14, 12, 120, 20);
  drawText(ctx, 'ПАМЯТЬ', 16, 30, { size: 20, weight: 900, family: FONT_HEAVY, color: '#c9c0a8' });
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 26; row++) {
      const ww = col === 0 ? 62 : 56;
      ctx.fillStyle = `rgba(28,25,22,${0.35 + rng() * 0.35})`;
      ctx.fillRect(14 + col * 78 + rng() * 2, 46 + row * 7.4, ww * (0.55 + rng() * 0.45), 2.2);
    }
  }
  ctx.fillStyle = '#8e2c1c'; ctx.fillRect(170, 60, 68, 78);
  grimePass(ctx, W, H, rng, 0.6);
  return texFromCanvas(c, { srgb: true, aniso, name: 'paper' });
}

// Wall badge for the clock tower / numbers on buildings: painted huge "17"
export function makeNum17Texture(aniso = 4) {
  const W = 512, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(414);
  ctx.clearRect(0, 0, W, H);
  drawText(ctx, '17', W / 2, 350, { size: 400, weight: 900, family: FONT_HEAVY, color: 'rgba(226,212,184,0.86)', align: 'center', spacing: -20 });
  ctx.fillStyle = 'rgba(170,52,30,0.9)'; ctx.fillRect(60, 420, 392, 18);
  for (let i = 0; i < 160; i++) { ctx.clearRect(rng() * W, rng() * H, 3 + rng() * 22, 2 + rng() * 8); }
  const t = texFromCanvas(c, { srgb: true, aniso, name: 'num17' });
  return t;
}

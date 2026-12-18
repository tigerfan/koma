// KOMA — world/props.js
// Hero cover props (crashed Soviet trolleybus, concrete barricades, wrecked sedan, overturned
// newsstand) plus six sodium lamp posts. All positions match the world layout contract.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  mulberry32, TAU, xf, tint, mergeParts, tubeAlong, strut, hdr, tiledBox, bakeStatic,
} from './common.js';
import {
  texFromCanvas, makeCanvas, noiseCanvas, grimePass, dripPass, drawText, roundRect,
  setFont, FONT_HEAVY, FONT_COND, FONT_MONO, FONT_CJK_SANS, FONT_CJK_SERIF, makeSignTexture,
} from './textures.js';

export const PROP_LAYOUT = {
  bus: { x: -10.5, z: 2.5, r: 3.2, yaw: -0.62 },
  barricade: { x: 9.5, z: 12.0, r: 2.4 },
  car: { x: 10.5, z: -8.5, r: 2.2, yaw: -1.85 },
  kiosk: { x: -8.5, z: -10.0, r: 2.0 },
  lamps: [
    { x: -20.3, z: -26.0, real: true, seed: 1 },
    { x: 20.3, z: -26.0, real: true, seed: 2 },
    { x: -32.7, z: -4.6, real: true, seed: 3 },
    { x: 32.7, z: -4.6, real: true, seed: 4 },
    { x: -31.0, z: 11.5, real: false, seed: 5 },
    { x: 31.0, z: 11.5, real: false, seed: 6 },
  ],
  lightR: 0.36,
};

function rotY(x, z, yaw) { return [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)]; }

// ─────────────────────────────────────────────────────────────────────────────
// Canvas artwork for props
// ─────────────────────────────────────────────────────────────────────────────
function noiseOverlay(ctx, w, h, seed, alpha = 0.4) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(128, 128, { seed, scale: 7, oct: 4, base: 128, amp: 80 }), 0, 0, w, h);
  ctx.restore();
}

function makeBusSideTextures(aniso) {
  const W = 1024, H = 336;
  const c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d'), rng = mulberry32(1111);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  // body paint
  ctx.fillStyle = '#cbbb98'; ctx.fillRect(0, 0, W, H);
  noiseOverlay(ctx, W, H, 3, 0.45);
  // lower maroon skirt & red beltline
  ctx.fillStyle = '#4a1c18'; ctx.fillRect(0, 282, W, 54);
  ctx.fillStyle = '#8f2a1c'; ctx.fillRect(0, 268, W, 18);
  ctx.fillStyle = '#e6d9be'; ctx.fillRect(0, 264, W, 4);
  ctx.fillStyle = 'rgba(24,22,20,0.55)'; ctx.fillRect(0, 0, W, 10);
  ctx.fillStyle = 'rgba(24,22,20,0.35)'; ctx.fillRect(0, 38, W, 3);
  // route strip
  drawText(ctx, 'МАРШРУТ 17  ·  ПАМЯТЬ  ·  КОЛЬЦО', 34, 32, { size: 21, weight: 800, family: FONT_COND, color: '#3a1b14', spacing: 3 });
  drawText(ctx, 'ВЫХОД ЕСТЬ', 822, 32, { size: 21, weight: 800, family: FONT_COND, color: '#8f2a1c', spacing: 2 });
  // windows
  const winW = 158, winH = 128, winY = 78;
  const xs = [30, 212, 394, 576, 758];
  xs.forEach((x, i) => {
    const g = ctx.createLinearGradient(0, winY, 0, winY + winH);
    g.addColorStop(0, '#ffcf94'); g.addColorStop(0.45, '#e89a52'); g.addColorStop(1, '#7a3c18');
    roundRect(ctx, x - 7, winY - 7, winW + 14, winH + 14, 16);
    ctx.fillStyle = '#201c18'; ctx.fill();
    roundRect(ctx, x, winY, winW, winH, 11);
    ctx.fillStyle = '#161b1d'; ctx.fill();
    const broken = i === 2;
    if (!broken) {
      roundRect(ctx, x, winY, winW, winH, 11);
      ctx.save(); ctx.clip();
      ctx.fillStyle = g; ctx.fillRect(x, winY, winW, winH);
      // interior silhouette: seat backs, rails, straps
      ctx.fillStyle = 'rgba(48,24,12,0.66)';
      for (let s = 0; s < 3; s++) roundRect(ctx, x + 12 + s * 50, winY + winH - 40, 38, 48, 9), ctx.fill();
      ctx.fillStyle = 'rgba(38,20,12,0.75)'; ctx.fillRect(x, winY + 18, winW, 4);
      for (let s = 0; s < 5; s++) { ctx.beginPath(); ctx.ellipse(x + 22 + s * 30, winY + 42, 5, 9, 0, 0, TAU); ctx.fill(); }
      // warm bulb streak
      const gl = ctx.createLinearGradient(0, winY, 0, winY + 70);
      gl.addColorStop(0, 'rgba(255,236,198,0.5)'); gl.addColorStop(1, 'rgba(255,236,198,0)');
      ctx.fillStyle = gl; ctx.fillRect(x, winY, winW, 70);
      ctx.restore();
      // emissive window
      ectx.save(); roundRect(ectx, x, winY, winW, winH, 11); ectx.clip();
      const eg = ectx.createLinearGradient(0, winY, 0, winY + winH);
      eg.addColorStop(0, '#ffe5b6'); eg.addColorStop(0.45, '#ffb469'); eg.addColorStop(1, '#a55222');
      ectx.fillStyle = eg; ectx.fillRect(x, winY, winW, winH);
      ectx.fillStyle = 'rgba(30,14,6,0.7)';
      for (let s = 0; s < 3; s++) { roundRect(ectx, x + 12 + s * 50, winY + winH - 40, 38, 48, 9); ectx.fill(); }
      ectx.fillRect(x, winY + 18, winW, 4);
      for (let s = 0; s < 5; s++) { ectx.beginPath(); ectx.ellipse(x + 22 + s * 30, winY + 42, 5, 9, 0, 0, TAU); ectx.fill(); }
      ectx.restore();
    } else {
      // shattered window
      ctx.fillStyle = '#070b0d'; ctx.fillRect(x, winY, winW, winH);
      ctx.fillStyle = 'rgba(20,26,28,0.9)'; ctx.fillRect(x + 6, winY + winH - 36, 60, 40);
      ctx.strokeStyle = 'rgba(200,225,225,0.4)'; ctx.lineWidth = 1.5;
      for (let k = 0; k < 9; k++) {
        const sx = x + 30 + rng() * (winW - 60), sy = winY + 30 + rng() * 40;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(x + rng() * winW, winY + rng() * winH); ctx.stroke();
      }
      // shard outlines
      ctx.fillStyle = 'rgba(120,150,155,0.22)';
      ctx.beginPath(); ctx.moveTo(x, winY); ctx.lineTo(x + 62, winY); ctx.lineTo(x + 24, winY + 42); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + winW, winY + winH); ctx.lineTo(x + winW - 54, winY + winH); ctx.lineTo(x + winW - 18, winY + winH - 44); ctx.closePath(); ctx.fill();
      ectx.fillStyle = 'rgba(255,150,70,0.22)'; ectx.fillRect(x + 8, winY + winH - 40, 56, 36);
    }
    // mullion
    ctx.fillStyle = '#231f1a'; ctx.fillRect(x + winW / 2 - 2, winY, 4, winH);
    ctx.fillStyle = 'rgba(255,235,200,0.25)'; ctx.fillRect(x, winY, winW, 3);
    // grime under window
    dripPass(ctx, 1, 1, rng, 0);
    const dg = ctx.createLinearGradient(0, winY + winH + 10, 0, winY + winH + 60);
    dg.addColorStop(0, 'rgba(30,22,14,0.35)'); dg.addColorStop(1, 'rgba(30,22,14,0)');
    ctx.fillStyle = dg; ctx.fillRect(x, winY + winH + 10, winW, 50);
  });
  // big route number & lettering between windows and skirt
  drawText(ctx, '17', 36, 262, { size: 66, weight: 900, family: FONT_HEAVY, color: '#8f2a1c', spacing: -2 });
  drawText(ctx, 'ПАМЯТЬ', 130, 250, { size: 46, weight: 900, family: FONT_HEAVY, color: '#211b16', spacing: 1 });
  drawText(ctx, 'ТЫ УЖЕ ЗДЕСЬ БЫЛ', 356, 246, { size: 22, weight: 800, family: FONT_COND, color: '#4a2c1c', spacing: 4 });
  // poster on rear side
  ctx.fillStyle = '#e6d9be'; ctx.fillRect(806, 214, 186, 46);
  ctx.strokeStyle = '#8f2a1c'; ctx.lineWidth = 4; ctx.strokeRect(810, 218, 178, 38);
  drawText(ctx, 'ВЫХОД ЕСТЬ →', 822, 246, { size: 23, weight: 900, family: FONT_HEAVY, color: '#8f2a1c', spacing: 1 });
  // rust, grime, damage
  for (let i = 0; i < 16; i++) {
    const x = rng() * W, y = 180 + rng() * 140, r = 8 + rng() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(92,44,20,${0.3 + rng() * 0.35})`); g.addColorStop(1, 'rgba(92,44,20,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  dripPass(ctx, W, H, rng, 22, '74,38,18');
  // bullets
  for (let i = 0; i < 5; i++) {
    const x = 60 + rng() * (W - 120), y = 60 + rng() * 200;
    ctx.fillStyle = '#07090a'; ctx.beginPath(); ctx.arc(x, y, 4 + rng() * 3, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(220,215,200,0.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 7 + rng() * 6, 0, TAU); ctx.stroke();
  }
  grimePass(ctx, W, H, rng, 0.75);
  // paint patch missing near bottom
  ctx.fillStyle = 'rgba(70,40,22,0.55)'; ctx.beginPath(); ctx.ellipse(640, 300, 42, 16, 0.2, 0, TAU); ctx.fill();

  return {
    map: texFromCanvas(c, { srgb: true, aniso, name: 'bus-side' }),
    emissiveMap: texFromCanvas(e, { srgb: true, aniso, name: 'bus-side-e' }),
  };
}

function makeBusFrontTextures(aniso) {
  const W = 512, H = 512, c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d'), rng = mulberry32(2222);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#cbbb98'; ctx.fillRect(0, 0, W, H);
  noiseOverlay(ctx, W, H, 5, 0.45);
  // red roof band
  ctx.fillStyle = '#8f2a1c'; ctx.fillRect(0, 0, W, 26);
  // destination display
  ctx.fillStyle = '#141412'; roundRect(ctx, 58, 34, 396, 70, 6); ctx.fill();
  ctx.strokeStyle = '#3c3830'; ctx.lineWidth = 5; roundRect(ctx, 58, 34, 396, 70, 6); ctx.stroke();
  ectx.fillStyle = '#ffb648'; ectx.save(); ectx.shadowColor = '#ff9a30'; ectx.shadowBlur = 16;
  drawText(ectx, '17 · ПАМЯТЬ', 256, 86, { size: 46, weight: 900, family: FONT_HEAVY, color: '#ffc35e', align: 'center', spacing: 2 });
  ectx.restore();
  drawText(ctx, '17 · ПАМЯТЬ', 256, 86, { size: 46, weight: 900, family: FONT_HEAVY, color: '#e8b055', align: 'center', spacing: 2 });
  // windshield
  ctx.fillStyle = '#191b1b'; roundRect(ctx, 36, 118, 440, 186, 16); ctx.fill();
  const wg = ctx.createLinearGradient(0, 118, 0, 304);
  wg.addColorStop(0, '#173038'); wg.addColorStop(0.5, '#0c1a1f'); wg.addColorStop(1, '#2a231c');
  roundRect(ctx, 44, 126, 424, 170, 12); ctx.fillStyle = wg; ctx.fill();
  // warm interior spill in windshield
  const ig = ctx.createRadialGradient(256, 290, 10, 256, 290, 200);
  ig.addColorStop(0, 'rgba(255,168,88,0.5)'); ig.addColorStop(1, 'rgba(255,168,88,0)');
  ctx.fillStyle = ig; ctx.fillRect(44, 126, 424, 170);
  // wipers
  ctx.strokeStyle = '#0b0d0d'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(120, 298); ctx.lineTo(220, 176); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(360, 298); ctx.lineTo(292, 184); ctx.stroke();
  // glare sweep
  ctx.save(); roundRect(ctx, 44, 126, 424, 170, 12); ctx.clip();
  ctx.fillStyle = 'rgba(150,195,205,0.13)'; ctx.beginPath(); ctx.moveTo(80, 300); ctx.lineTo(270, 126); ctx.lineTo(340, 126); ctx.lineTo(150, 300); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#2a251d'; ctx.fillRect(252, 122, 8, 180);
  // front panel
  ctx.fillStyle = '#cbbb98'; ctx.fillRect(0, 310, W, 202);
  ctx.fillStyle = '#8f2a1c'; ctx.fillRect(0, 310, W, 14);
  drawText(ctx, '17', 252, 386, { size: 64, weight: 900, family: FONT_HEAVY, color: '#2a221a', align: 'center', spacing: -2 });
  ctx.fillStyle = '#2a221a'; ctx.fillRect(180, 404, 144, 5);
  drawText(ctx, 'МАРШРУТ', 252, 432, { size: 19, weight: 800, family: FONT_COND, color: '#4a3a2a', align: 'center', spacing: 4 });
  // headlights
  for (const [hx, working] of [[90, true], [422, false]]) {
    ctx.fillStyle = '#26221c'; ctx.beginPath(); ctx.arc(hx, 388, 48, 0, TAU); ctx.fill();
    ctx.fillStyle = '#6e6a5e'; ctx.beginPath(); ctx.arc(hx, 388, 40, 0, TAU); ctx.fill();
    if (working) {
      const hg = ctx.createRadialGradient(hx, 388, 2, hx, 388, 36);
      hg.addColorStop(0, '#fff3d2'); hg.addColorStop(0.45, '#ffd084'); hg.addColorStop(1, '#b8742e');
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, 388, 35, 0, TAU); ctx.fill();
      ectx.save(); ectx.shadowColor = '#ffd27a'; ectx.shadowBlur = 34;
      const eg = ectx.createRadialGradient(hx, 388, 2, hx, 388, 36);
      eg.addColorStop(0, '#fff6dc'); eg.addColorStop(1, '#e69a44');
      ectx.fillStyle = eg; ectx.beginPath(); ectx.arc(hx, 388, 35, 0, TAU); ectx.fill(); ectx.restore();
    } else {
      ctx.fillStyle = '#101416'; ctx.beginPath(); ctx.arc(hx, 388, 33, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(190,210,210,0.4)'; ctx.lineWidth = 2;
      for (let k = 0; k < 8; k++) { const a = rng() * TAU; ctx.beginPath(); ctx.moveTo(hx, 388); ctx.lineTo(hx + Math.cos(a) * 30, 388 + Math.sin(a) * 30); ctx.stroke(); }
    }
    // glass cross
    ctx.strokeStyle = 'rgba(20,20,18,0.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hx - 34, 388); ctx.lineTo(hx + 34, 388); ctx.stroke();
  }
  // bumper
  ctx.fillStyle = '#2c2d2e'; ctx.fillRect(0, 452, W, 48);
  ctx.fillStyle = '#55564f'; ctx.fillRect(0, 452, W, 8);
  ctx.fillStyle = '#141516'; ctx.fillRect(0, 492, W, 20);
  // dent + grime
  const dg = ctx.createRadialGradient(430, 470, 2, 430, 470, 80);
  dg.addColorStop(0, 'rgba(10,10,10,0.75)'); dg.addColorStop(1, 'rgba(10,10,10,0)');
  ctx.fillStyle = dg; ctx.fillRect(340, 400, 172, 112);
  dripPass(ctx, W, H, rng, 16, '72,36,16');
  grimePass(ctx, W, H, rng, 0.75);

  return {
    map: texFromCanvas(c, { srgb: true, aniso, name: 'bus-front' }),
    emissiveMap: texFromCanvas(e, { srgb: true, aniso, name: 'bus-front-e' }),
  };
}

function makeBusRearTextures(aniso) {
  const W = 256, H = 256, c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d'), rng = mulberry32(2323);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#b8a988'; ctx.fillRect(0, 0, W, H); noiseOverlay(ctx, W, H, 9, 0.45);
  ctx.fillStyle = '#8f2a1c'; ctx.fillRect(0, 0, W, 18);
  ctx.fillStyle = '#0e1416'; roundRect(ctx, 36, 34, 184, 88, 12); ctx.fill();
  ctx.fillStyle = 'rgba(255,170,90,0.16)'; roundRect(ctx, 44, 42, 168, 72, 8); ctx.fill();
  drawText(ctx, '17', 128, 176, { size: 62, weight: 900, family: FONT_HEAVY, color: '#221c16', align: 'center' });
  drawText(ctx, 'ПАМЯТЬ', 128, 214, { size: 26, weight: 900, family: FONT_HEAVY, color: '#8f2a1c', align: 'center', spacing: 3 });
  for (const tx of [28, 196]) {
    ctx.fillStyle = '#3a1410'; ctx.beginPath(); ctx.arc(tx, 112, 22, 0, TAU); ctx.fill();
    ctx.fillStyle = '#a5281c'; ctx.beginPath(); ctx.arc(tx, 112, 16, 0, TAU); ctx.fill();
    ectx.save(); ectx.shadowColor = '#ff3a20'; ectx.shadowBlur = 20; ectx.fillStyle = '#ff5230'; ectx.beginPath(); ectx.arc(tx, 112, 14, 0, TAU); ectx.fill(); ectx.restore();
  }
  ctx.fillStyle = '#252626'; ctx.fillRect(0, 226, W, 30);
  grimePass(ctx, W, H, rng, 0.8);
  return { map: texFromCanvas(c, { srgb: true, aniso, name: 'bus-rear' }), emissiveMap: texFromCanvas(e, { srgb: true, aniso, name: 'bus-rear-e' }) };
}

function makeBusDoorTexture(aniso) {
  const W = 192, H = 384, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(2424);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#ffd08a'); g.addColorStop(0.35, '#e8964a'); g.addColorStop(0.75, '#5c2e14'); g.addColorStop(1, '#150d09');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // handrail
  ctx.fillStyle = 'rgba(30,16,8,0.85)'; ctx.fillRect(24, 0, 8, H); ctx.fillRect(160, 0, 8, H);
  ctx.fillRect(140, 20, 8, 250);
  // steps
  ctx.fillStyle = 'rgba(26,14,8,0.9)'; ctx.fillRect(0, 300, W, 18); ctx.fillRect(0, 340, W, 22);
  // hanging straps
  for (let i = 0; i < 3; i++) { ctx.strokeStyle = 'rgba(30,15,8,0.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(50 + i * 44, 20); ctx.lineTo(50 + i * 44, 70); ctx.stroke(); ctx.beginPath(); ctx.ellipse(50 + i * 44, 78, 9, 12, 0, 0, TAU); ctx.stroke(); }
  grimePass(ctx, W, H, rng, 0.4);
  return texFromCanvas(c, { srgb: true, aniso, name: 'bus-door' });
}

function makeCarGlassTexture(aniso) {
  const W = 256, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(3030);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#162a30'); g.addColorStop(0.5, '#0a1519'); g.addColorStop(1, '#1b1814');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // glare sweep
  ctx.fillStyle = 'rgba(140,185,195,0.14)'; ctx.beginPath(); ctx.moveTo(30, 256); ctx.lineTo(160, 0); ctx.lineTo(210, 0); ctx.lineTo(80, 256); ctx.closePath(); ctx.fill();
  // spiderweb crack from bullet hole
  const cx = 156, cy = 98;
  ctx.fillStyle = '#05090a'; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(205,225,225,0.6)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + rng() * 0.3, len = 26 + rng() * 62;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8);
    ctx.lineTo(cx + Math.cos(a) * len * 0.5 + (rng() - 0.5) * 12, cy + Math.sin(a) * len * 0.5 + (rng() - 0.5) * 12);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke();
  }
  for (let ring = 1; ring <= 3; ring++) {
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) { const a = (i / 12) * TAU; const r = ring * 16 + rng() * 8; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.closePath(); ctx.stroke();
  }
  // dust
  for (let i = 0; i < 120; i++) { ctx.fillStyle = `rgba(215,205,185,${0.04 + rng() * 0.12})`; ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 2, 1 + rng() * 2); }
  grimePass(ctx, W, H, rng, 0.6);
  return texFromCanvas(c, { srgb: true, aniso, name: 'car-glass' });
}

function makeKioskFrontTextures(aniso) {
  const W = 512, H = 512, c = makeCanvas(W, H), e = makeCanvas(W, H);
  const ctx = c.getContext('2d'), ectx = e.getContext('2d'), rng = mulberry32(5151);
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  // painted metal body
  ctx.fillStyle = '#1d3a38'; ctx.fillRect(0, 0, W, H);
  noiseOverlay(ctx, W, H, 13, 0.6);
  // panel seams
  ctx.strokeStyle = 'rgba(6,12,12,0.65)'; ctx.lineWidth = 5;
  for (let x = 0; x <= W; x += 128) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  // top sign band
  ctx.fillStyle = '#0f1e1e'; ctx.fillRect(0, 0, W, 92);
  ctx.fillStyle = '#d86a2e'; ctx.fillRect(0, 86, W, 8);
  drawText(ctx, 'ПРЕССА', 26, 68, { size: 62, weight: 900, family: FONT_HEAVY, color: '#e6d9be', spacing: 5 });
  drawText(ctx, '24', 474, 66, { size: 54, weight: 900, family: FONT_HEAVY, color: '#e98a45', align: 'right' });
  ectx.save(); ectx.shadowColor = '#ff9a40'; ectx.shadowBlur = 12;
  drawText(ectx, 'ПРЕССА', 26, 68, { size: 62, weight: 900, family: FONT_HEAVY, color: 'rgba(235,192,130,0.8)', spacing: 5 });
  drawText(ectx, '24', 474, 66, { size: 54, weight: 900, family: FONT_HEAVY, color: 'rgba(255,150,70,0.9)', align: 'right' });
  ectx.restore();

  // opening / window with magazine racks
  const ox = 30, oy = 106, ow = 452, oh = 262;
  ctx.fillStyle = '#0d1415'; roundRect(ctx, ox - 8, oy - 8, ow + 16, oh + 16, 10); ctx.fill();
  const ig = ctx.createRadialGradient(256, 126, 10, 256, 220, 260);
  ig.addColorStop(0, '#ffd08a'); ig.addColorStop(0.28, '#e79a52'); ig.addColorStop(0.65, '#7c4420'); ig.addColorStop(1, '#2a1a10');
  roundRect(ctx, ox, oy, ow, oh, 6); ctx.fillStyle = ig; ctx.fill();
  // hanging bulb
  ctx.strokeStyle = '#1a1410'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(256, oy); ctx.lineTo(256, oy + 22); ctx.stroke();
  ctx.fillStyle = '#fff0c8'; ctx.beginPath(); ctx.arc(256, oy + 30, 10, 0, TAU); ctx.fill();
  ectx.save(); ectx.shadowColor = '#ffcf8a'; ectx.shadowBlur = 60; ectx.fillStyle = '#ffe6b8'; ectx.beginPath(); ectx.arc(256, oy + 30, 9, 0, TAU); ectx.fill(); ectx.restore();
  // magazine covers grid
  const titles = ['ПАМЯТЬ', 'СОН', '17', 'ЗАВТРА', 'ВЫХОД', 'ТИШИНА', 'ДОМ', 'СЛОЙ', 'ПОМНИ', 'ОКНО', 'НЕ ЗАБЫВАЙ', 'ПРАВДА', 'ПУТЬ', 'СВЕТ', 'ТЬМА'];
  const covers = ['#b3301c', '#e6d9be', '#1b5a63', '#d9a83a', '#1b1c1e', '#8a3a24', '#ccb98e', '#2f5d58', '#a52a1c', '#d4c9ac', '#232524', '#c9823a'];
  let ci = 0;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 5; col++) {
      const x = ox + 16 + col * 86, y = oy + 60 + row * 100, w = 72, h = 90;
      ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate((rng() - 0.5) * 0.12); ctx.translate(-w / 2, -h / 2);
      const colr = covers[ci % covers.length];
      ctx.fillStyle = colr; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, 0, w, 18);
      drawText(ctx, titles[ci % titles.length], w / 2, 13, { size: 10, weight: 900, family: FONT_HEAVY, color: colr === '#e6d9be' || colr === '#d4c9ac' || colr === '#ccb98e' ? '#151515' : '#f0e3c8', align: 'center' });
      // abstract constructivist cover art
      ctx.fillStyle = colr === '#b3301c' ? '#e6d9be' : 'rgba(179,48,28,0.9)';
      ctx.beginPath(); ctx.arc(w * 0.5, 42, 16, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(12,14,14,0.72)'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w * 0.55, 52); ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
      drawText(ctx, '17', w - 6, h - 8, { size: 24, weight: 900, family: FONT_HEAVY, color: 'rgba(240,228,206,0.85)', align: 'right' });
      ctx.strokeStyle = 'rgba(8,10,10,0.7)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, w, h);
      ctx.restore();
      // slight emissive pop
      ectx.fillStyle = `rgba(255,190,120,${0.06 + rng() * 0.08})`; ectx.fillRect(x, y, w, h);
      // price tag
      ctx.fillStyle = 'rgba(240,230,210,0.8)'; ctx.fillRect(x + 52, y + 72, 24, 12);
      ci++;
    }
  }
  // counter ledge
  ctx.fillStyle = '#201a14'; ctx.fillRect(ox - 14, oy + oh + 2, ow + 28, 16);
  ctx.fillStyle = 'rgba(230,217,190,0.35)'; ctx.fillRect(ox - 14, oy + oh + 2, ow + 28, 3);
  // lower panel: torn posters + stencil
  ctx.fillStyle = '#16302f'; ctx.fillRect(0, 392, W, 120);
  ctx.fillStyle = '#8f2a1c'; ctx.fillRect(0, 392, W, 8);
  drawText(ctx, 'ГАЗЕТЫ · ЖУРНАЛЫ · 24', 28, 438, { size: 27, weight: 900, family: FONT_CJK_SANS, color: '#d9c9a8', spacing: 2 });
  drawText(ctx, 'ВЫ НЕ ЗДЕСЬ', 30, 476, { size: 24, weight: 900, family: FONT_HEAVY, color: '#b3301c', spacing: 3 });
  // scattered posters
  ctx.save(); ctx.translate(372, 452); ctx.rotate(-0.08);
  ctx.fillStyle = '#cfc2a4'; ctx.fillRect(-60, -34, 120, 68);
  drawText(ctx, 'ПАМЯТЬ', 0, 0, { size: 22, weight: 900, family: FONT_HEAVY, color: '#151515', align: 'center' });
  drawText(ctx, 'ВЫХОД ЕСТЬ', 0, 22, { size: 15, weight: 900, family: FONT_HEAVY, color: '#8f2a1c', align: 'center' });
  ctx.restore();
  // grime & tears
  for (let i = 0; i < 8; i++) {
    const x = rng() * W, y = rng() * H, r = 14 + rng() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(60,30,14,${0.18 + rng() * 0.24})`); g.addColorStop(1, 'rgba(60,30,14,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  dripPass(ctx, W, H, rng, 22, '12,10,8');
  grimePass(ctx, W, H, rng, 0.9);
  return {
    map: texFromCanvas(c, { srgb: true, aniso, name: 'kiosk-front' }),
    emissiveMap: texFromCanvas(e, { srgb: true, aniso, name: 'kiosk-front-e' }),
  };
}

function makeKioskSideTexture(aniso) {
  const W = 256, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(6161);
  ctx.fillStyle = '#1a3533'; ctx.fillRect(0, 0, W, H);
  noiseOverlay(ctx, W, H, 17, 0.6);
  ctx.strokeStyle = 'rgba(6,12,12,0.7)'; ctx.lineWidth = 5;
  for (let y = 0; y <= H; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.fillStyle = '#8f2a1c'; ctx.fillRect(0, 0, W, 22);
  ctx.fillStyle = '#0e1c1c'; ctx.fillRect(0, 54, W, 84);
  drawText(ctx, 'ПРЕССА', W / 2, 112, { size: 44, weight: 900, family: FONT_HEAVY, color: '#d9c9a8', align: 'center', spacing: 3 });
  // torn posters
  const posters = [['ПАМЯТЬ', '#cfc2a4', '#161616', 40], ['ВЫХОД', '#b3301c', '#f0e3c8', 200], ['17', '#d9a83a', '#151515', 360]];
  for (const [txt, bg, fg, y] of posters) {
    ctx.save(); ctx.translate(W / 2, y + 42); ctx.rotate((rng() - 0.5) * 0.16);
    ctx.fillStyle = bg; ctx.fillRect(-86, -44, 172, 88);
    drawText(ctx, txt, 0, 2, { size: txt.length > 3 ? 36 : 48, weight: 900, family: FONT_HEAVY, color: fg, align: 'center' });
    drawText(ctx, 'СЛОЙ 17', 0, 28, { size: 13, weight: 700, family: FONT_MONO, color: fg, align: 'center', spacing: 2 });
    // torn corner
    ctx.fillStyle = '#1a3533'; ctx.beginPath(); ctx.moveTo(56, 44); ctx.lineTo(86, 44); ctx.lineTo(86, 16); ctx.lineTo(70, 32); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  dripPass(ctx, W, H, rng, 16, '76,38,18');
  grimePass(ctx, W, H, rng, 0.9);
  return texFromCanvas(c, { srgb: true, aniso, name: 'kiosk-side' });
}

function makeBarricadeStripeTexture(aniso) {
  const W = 512, H = 128, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(7171);
  ctx.fillStyle = '#d2a53c'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#151514';
  for (let x = -H; x < W + H; x += 96) {
    ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + 48, H); ctx.lineTo(x + 48 + H, 0); ctx.lineTo(x + H, 0); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = 'rgba(232,220,196,0.92)'; ctx.fillRect(0, 16, W, 40);
  drawText(ctx, 'ОСТОРОЖНО · СОН', W / 2, 46, { size: 32, weight: 900, family: FONT_HEAVY, color: '#151514', align: 'center', spacing: 2 });
  grimePass(ctx, W, H, rng, 1.0);
  // chips & bullet holes
  for (let i = 0; i < 10; i++) { ctx.fillStyle = 'rgba(60,58,52,0.9)'; ctx.beginPath(); ctx.ellipse(rng() * W, rng() * H, 3 + rng() * 14, 2 + rng() * 6, rng() * 3, 0, TAU); ctx.fill(); }
  return texFromCanvas(c, { srgb: true, aniso, name: 'barricade-stripe' });
}

// ─────────────────────────────────────────────────────────────────────────────
// Builder
// ─────────────────────────────────────────────────────────────────────────────
export function createProps({ scene, concreteTex, metalTex, paperTex, aniso = 4 }) {
  const group = new THREE.Group();
  group.name = 'KomaProps';
  scene.add(group);

  const glowItems = [];
  const poolItems = [];
  const noReflect = [];
  const lights = [];
  const colliders = [];
  const animated = []; // {update(dt, time, fns)}
  const rng = mulberry32(9001);
  const sharedConcrete = new THREE.MeshStandardMaterial({ map: concreteTex, color: 0xa9aaa0, roughness: 0.82, metalness: 0.02 });
  const sharedConcreteDark = new THREE.MeshStandardMaterial({ map: concreteTex, color: 0x6f726c, roughness: 0.82, metalness: 0.02 });
  const sharedRubber = new THREE.MeshStandardMaterial({ color: 0x0d0f10, roughness: 0.92, metalness: 0.0 });
  const sharedGlassShard = new THREE.MeshStandardMaterial({ color: 0x23383c, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.65, side: THREE.DoubleSide });

  const metalMat = (color, rough = 0.4, metal = 0.8, map = null) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map });
  const paintMat = (color, rough = 0.5, metal = 0.35) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map: metalTex });

  // ═════════════════════════════════════════════════════════════════════════
  // 1. CRASHED SOVIET TROLLEYBUS — (-10.5, 2.5), yaw -0.62, r 3.2
  // ═════════════════════════════════════════════════════════════════════════
  {
    const L = PROP_LAYOUT.bus;
    const G = new THREE.Group(); G.position.set(L.x, 0, L.z); G.rotation.y = L.yaw; G.name = 'CrashedBus';
    group.add(G);
    const shell = new THREE.Group(); G.add(shell);
    const sideTex = makeBusSideTextures(aniso);
    const frontTex = makeBusFrontTextures(aniso);
    const rearTex = makeBusRearTextures(aniso);
    const doorTex = makeBusDoorTexture(aniso);
    const bodyMat = paintMat(0x9c8a66, 0.48, 0.32);
    const roofMat = paintMat(0x2c403e, 0.55, 0.4);
    const trimMat = metalMat(0x2b2b29, 0.4, 0.85);
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex.map, emissiveMap: sideTex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.35, roughness: 0.42, metalness: 0.3 });
    const frontMat = new THREE.MeshStandardMaterial({ map: frontTex.map, emissiveMap: frontTex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.42, metalness: 0.3 });
    const rearMat = new THREE.MeshStandardMaterial({ map: rearTex.map, emissiveMap: rearTex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.15, roughness: 0.5, metalness: 0.3 });

    // main shell boxes
    const body = new THREE.Mesh(new RoundedBoxGeometry(7.46, 2.46, 2.44, 3, 0.16), bodyMat);
    body.position.set(0, 1.78, 0);
    body.castShadow = true; body.receiveShadow = true;
    shell.add(body);
    const roof = new THREE.Mesh(new RoundedBoxGeometry(7.2, 0.24, 2.3, 2, 0.1), roofMat);
    roof.position.set(0, 3.07, 0); roof.castShadow = true; shell.add(roof);
    // chassis underbelly
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.42, 2.1), trimMat);
    chassis.position.set(0, 0.52, 0); chassis.castShadow = true; shell.add(chassis);

    // side livery planes
    const sideGeo = new THREE.PlaneGeometry(7.44, 2.44);
    const sideP = new THREE.Mesh(sideGeo, sideMat); sideP.position.set(0, 1.78, 1.228); shell.add(sideP);
    const sideN = new THREE.Mesh(sideGeo, sideMat); sideN.position.set(0, 1.78, -1.228); sideN.rotation.y = Math.PI; shell.add(sideN);
    // front & rear
    const front = new THREE.Mesh(new THREE.PlaneGeometry(2.42, 2.44), frontMat);
    front.position.set(3.735, 1.78, 0); front.rotation.y = Math.PI / 2; shell.add(front);
    const rear = new THREE.Mesh(new THREE.PlaneGeometry(2.42, 2.44), rearMat);
    rear.position.set(-3.735, 1.78, 0); rear.rotation.y = -Math.PI / 2; shell.add(rear);
    // front/rear rounded caps

    // bumpers
    const bumpF = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.24, 2.52, 2, 0.08), trimMat); bumpF.position.set(3.86, 0.58, 0); bumpF.castShadow = true; shell.add(bumpF);
    const bumpR = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.22, 2.46, 2, 0.08), trimMat); bumpR.position.set(-3.86, 0.58, 0); shell.add(bumpR);
    // roof rack + luggage
    const rackM = trimMat;
    for (const zz of [-0.75, 0.75]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.07, 0.07), rackM); rail.position.set(-0.9, 3.34, zz); shell.add(rail);
    }
    for (const xx of [-2.4, -1.1, 0.2]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.55), rackM); bar.position.set(xx, 3.34, 0); shell.add(bar);
    }
    const crate = new THREE.Mesh(new RoundedBoxGeometry(1.1, 0.5, 0.8, 2, 0.06), paintMat(0x4a3a28, 0.8, 0.1));
    crate.position.set(-0.8, 3.62, 0.1); crate.rotation.y = 0.15; crate.castShadow = true; shell.add(crate);
    const suitcase = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.42, 0.34, 2, 0.06), paintMat(0x5a2a20, 0.7, 0.15));
    suitcase.position.set(0.5, 3.58, -0.15); suitcase.rotation.y = -0.3; shell.add(suitcase);

    // trolley poles (bent, one snapped)
    const poleParts = [];
    poleParts.push({ geo: strut([-1.3, 3.2, 0.5], [-3.4, 5.5, 0.7], 0.055, 0.035, 6), color: 0x2c2c2a });
    poleParts.push({ geo: strut([-3.4, 5.5, 0.7], [-4.1, 5.35, 0.62], 0.035, 0.024, 6), color: 0x2c2c2a });
    poleParts.push({ geo: strut([-1.3, 3.2, -0.5], [-2.8, 4.6, -0.9], 0.055, 0.045, 6), color: 0x2c2c2a });
    poleParts.push({ geo: strut([-2.8, 4.6, -0.9], [-3.5, 4.25, -1.5], 0.045, 0.03, 6), color: 0x2c2c2a });
    const poleMesh = new THREE.Mesh(mergeParts(poleParts), metalMat(0x36342f, 0.35, 0.9)); shell.add(poleMesh);
    const poleBase = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 1.3), trimMat); poleBase.position.set(-1.3, 3.22, 0); shell.add(poleBase);

    // mirror arm (bent) + mirror
    const mirrorArm = new THREE.Mesh(strut([3.55, 2.55, 1.18], [3.9, 2.7, 1.62], 0.03, 0.025, 5), trimMat); shell.add(mirrorArm);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.2), metalMat(0x1d2325, 0.15, 0.9)); mirror.position.set(3.9, 2.62, 1.64); mirror.rotation.z = 0.4; shell.add(mirror);

    // door opening on the -Z side (faces arena center / spawn)
    const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.82), new THREE.MeshBasicMaterial({ map: doorTex, color: hdr(1.05, 0.74, 0.42), toneMapped: true }));
    doorGlow.position.set(2.44, 1.62, -1.238); doorGlow.rotation.y = Math.PI; shell.add(doorGlow);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.1, 0.08), trimMat); doorFrame.position.set(2.44, 2.58, -1.27); shell.add(doorFrame);
    const doorPanel = new THREE.Mesh(new RoundedBoxGeometry(0.86, 1.82, 0.05, 2, 0.03), bodyMat);
    doorPanel.position.set(1.62, 1.62, -1.68); doorPanel.rotation.y = 0.86; doorPanel.castShadow = true; shell.add(doorPanel);
    // interior point light spilling out of the door

    // wheels (one missing at rear +Z → tilt)
    const wheelGeo = new THREE.CylinderGeometry(0.47, 0.47, 0.34, 18); wheelGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.26, 0.36, 12); hubGeo.rotateX(Math.PI / 2);
    for (const [wx, wz, miss] of [[2.35, 1.12, false], [2.35, -1.12, false], [-2.35, -1.12, false], [-2.35, 1.12, true]]) {
      if (miss) continue;
      const wm = new THREE.Mesh(wheelGeo, sharedRubber); wm.position.set(wx, 0.47, wz); wm.castShadow = true; G.add(wm);
      const hub = new THREE.Mesh(hubGeo, metalMat(0x54503f, 0.5, 0.8)); hub.position.set(wx, 0.47, wz); G.add(hub);
    }
    // broken axle + rubble under the missing wheel
    const axle = new THREE.Mesh(strut([-2.35, 0.42, 0.6], [-2.5, 0.2, 1.7], 0.07, 0.05, 6), trimMat); G.add(axle);
    const rubbleGeo = new THREE.DodecahedronGeometry(0.28, 0);
    for (let i = 0; i < 7; i++) {
      const rb = new THREE.Mesh(rubbleGeo, sharedConcreteDark);
      rb.position.set(-3.3 + rng() * 1.6, 0.12 + rng() * 0.08, 0.9 + rng() * 1.3); rb.scale.set(0.6 + rng() * 1.4, 0.5 + rng() * 0.7, 0.6 + rng() * 1.2); rb.rotation.set(rng() * 3, rng() * 3, rng() * 3); rb.castShadow = true; G.add(rb);
    }

    // tilt the shell: rear corner sunk, front lifted on rubble
    shell.rotation.z = 0.045; shell.rotation.x = -0.034; shell.position.y = -0.06;

    // broken glass & debris on the ground
    const shardGeo = new THREE.CircleGeometry(0.22, 5);
    for (let i = 0; i < 8; i++) {
      const sh = new THREE.Mesh(shardGeo, sharedGlassShard);
      sh.position.set(-1.8 + rng() * 4.5, 0.02, 1.4 + rng() * 0.8); sh.rotation.x = -Math.PI / 2; sh.rotation.z = rng() * 3; sh.scale.setScalar(0.4 + rng() * 1.4); G.add(sh);
    }

    // world glow entries for the two headlights
    for (const [lx, lz] of [[3.78, 0.62], [3.78, -0.62]]) {
      const [wx, wz] = rotY(lx, lz, L.yaw);
      glowItems.push({ x: L.x + wx, y: 0.86, z: L.z + wz, size: 1.7, color: [2.6, 1.65, 0.75], flicker: 0.1, phase: 1.1, speed: 3.1 });
    }
    const [dxw, dzw] = rotY(2.44, -1.9, L.yaw);
    glowItems.push({ x: L.x + dxw, y: 1.6, z: L.z + dzw, size: 2.2, color: [1.5, 0.8, 0.32], flicker: 0.2, phase: 0.4, speed: 1.6 });
    const [dfx, dfz] = rotY(2.9, -3.4, L.yaw);
    poolItems.push({ x: L.x + dfx, y: 0.04, z: L.z + dfz, r: 4.0, color: [0.5, 0.28, 0.11], sx: 1.0, sz: 1.4 });
    bakeStatic(G);
    colliders.push({ x: L.x, z: L.z, r: L.r });
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 2. CONCRETE BARRICADES — (9.5, 12), r 2.4
  // ═════════════════════════════════════════════════════════════════════════
  {
    const L = PROP_LAYOUT.barricade;
    const G = new THREE.Group(); G.position.set(L.x, 0, L.z); G.name = 'Barricades';
    group.add(G);
    const stripeTex = makeBarricadeStripeTexture(aniso);
    const stripeMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.7, metalness: 0.05 });
    const concMat = sharedConcrete;

    // jersey barrier profile extruded along Z
    function barrierGeo(len) {
      const prof = [[-0.33, 0], [-0.33, 0.14], [-0.2, 0.34], [-0.13, 0.98], [-0.1, 1.06], [0.1, 1.06], [0.13, 0.98], [0.2, 0.34], [0.33, 0.14], [0.33, 0]];
      const pos = [], uvs = [];
      const tri = (a, b, c) => { pos.push(...a, ...b, ...c); uvs.push(0, 0, 1, 0, 1, 1); };
      const n = prof.length, hz = len / 2;
      for (let i = 0; i < n; i++) {
        const [x0, y0] = prof[i], [x1, y1] = prof[(i + 1) % n];
        // side quad (two tris)
        tri([x0, y0, -hz], [x1, y1, -hz], [x1, y1, hz]);
        tri([x0, y0, -hz], [x1, y1, hz], [x0, y0, hz]);
        // end caps
        tri([0, y0 + y1, -hz], [x0, y0, -hz], [x1, y1, -hz]);
        tri([0, y0 + y1, hz], [x1, y1, hz], [x0, y0, hz]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      return g;
    }
    const defs = [
      { x: -0.95, z: -0.5, yaw: 0.38, len: 2.7, tip: false },
      { x: 0.8, z: 0.65, yaw: -0.52, len: 2.6, tip: false },
      { x: 0.9, z: -0.85, yaw: 1.34, len: 2.15, tip: false },
      { x: -1.0, z: 1.0, yaw: -0.8, len: 1.7, tip: true },
    ];
    for (const d of defs) {
      const b = new THREE.Group(); b.position.set(d.x, 0, d.z); b.rotation.y = d.yaw;
      const m = new THREE.Mesh(barrierGeo(d.len), concMat); m.castShadow = true; m.receiveShadow = true;
      if (d.tip) { m.rotation.z = 1.32; m.position.y = 0.28; m.position.x = 0.35; }
      b.add(m);
      if (!d.tip) {
        // hazard stripe panel facing outward
        const sp = new THREE.Mesh(new THREE.PlaneGeometry(d.len * 0.86, 0.36), stripeMat);
        sp.position.set(0.145, 0.72, 0); sp.rotation.y = Math.PI / 2; sp.rotation.x = 0;
        // put on both long sides
        b.add(sp);
        const sp2 = sp.clone(); sp2.position.x = -0.145; sp2.rotation.y = -Math.PI / 2; b.add(sp2);
      }
      G.add(b);
    }
    // rebar / broken rods
    const rebarParts = [];
    for (let i = 0; i < 9; i++) {
      const sx = (rng() - 0.5) * 3.0, sz = (rng() - 0.5) * 2.6;
      const g = strut([sx, 0.12, sz], [sx + (rng() - 0.5) * 1.2, 0.6 + rng() * 1.0, sz + (rng() - 0.5) * 1.0], 0.022, 0.012, 5);
      rebarParts.push({ geo: g, color: 0x2a2621 });
    }
    const rebarMesh = new THREE.Mesh(mergeParts(rebarParts), metalMat(0x3a342c, 0.55, 0.8)); G.add(rebarMesh);
    // rubble chunks
    const rubGeo = new THREE.DodecahedronGeometry(0.22, 0);
    for (let i = 0; i < 14; i++) {
      const a = rng() * TAU, rr = 0.4 + rng() * 1.8;
      const rb = new THREE.Mesh(rubGeo, concMat);
      rb.position.set(Math.sin(a) * rr, 0.08 + rng() * 0.1, Math.cos(a) * rr); rb.scale.set(0.5 + rng() * 1.6, 0.4 + rng() * 0.8, 0.5 + rng() * 1.4); rb.rotation.set(rng() * 3, rng() * 3, rng() * 3); rb.castShadow = true; G.add(rb);
    }
    // caged warning beacon on the tallest barrier
    const beacon = new THREE.Group(); G.add(beacon);
    beacon.position.set(0.85, 1.48, 0.35);
    const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.42, 6), metalMat(0x2b2a28, 0.4, 0.8)); bPost.position.y = -0.22; beacon.add(bPost);
    const bDomeMat = new THREE.MeshBasicMaterial({ color: hdr(1.7, 0.8, 0.24) });
    const bDome = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8, 0, TAU, 0, Math.PI * 0.6), bDomeMat); beacon.add(bDome);
    const bCage = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.16, 8, 1, true), metalMat(0x3a3833, 0.5, 0.7)); bCage.material.wireframe = true; beacon.add(bCage);
    animated.push({ update(dt, t) { bDomeMat.color.copy(hdr(1.7, 0.8, 0.24)).multiplyScalar(0.45 + 0.55 * Math.pow(Math.max(0, Math.sin(t * 3.2)), 2)); } });
    glowItems.push({ x: 9.5 + 0.85, y: 1.63, z: 12 + 0.35, size: 1.4, color: [2.4, 1.15, 0.38], flicker: 0.85, phase: 0.2, speed: 4.2 });
    bakeStatic(G, { castShadow: null });
    colliders.push({ x: L.x, z: L.z, r: L.r });
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 3. WRECKED CAR — (10.5, -8.5), yaw -1.85, r 2.2
  // ═════════════════════════════════════════════════════════════════════════
  {
    const L = PROP_LAYOUT.car;
    const G = new THREE.Group(); G.position.set(L.x, 0, L.z); G.rotation.y = L.yaw; G.name = 'WreckedCar';
    group.add(G);
    const glassTex = makeCarGlassTexture(aniso);
    const shell = new THREE.Group(); G.add(shell);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6e2a21, roughness: 0.42, metalness: 0.55, map: metalTex });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xa3967a, roughness: 0.55, metalness: 0.4, map: metalTex });
    const chrome = metalMat(0x8a877b, 0.26, 0.95);
    const darkTrim = metalMat(0x1c1e1e, 0.5, 0.7);
    const glassMat = new THREE.MeshStandardMaterial({ map: glassTex, color: 0x9aa9aa, roughness: 0.12, metalness: 0.6, emissive: new THREE.Color(0x0a1a1c), emissiveIntensity: 0.4 });

    // lower hull
    const hull = new THREE.Mesh(new RoundedBoxGeometry(4.1, 0.62, 1.78, 3, 0.16), bodyMat); hull.position.y = 0.72; hull.castShadow = true; hull.receiveShadow = true; shell.add(hull);
    // hood + trunk (hood popped)
    const hood = new THREE.Mesh(new RoundedBoxGeometry(1.24, 0.1, 1.66, 2, 0.05), bodyMat); hood.position.set(1.36, 1.07, 0); hood.rotation.z = -0.26; hood.castShadow = true; shell.add(hood);
    const trunk = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.1, 1.64, 2, 0.05), bodyMat); trunk.position.set(-1.62, 1.03, 0); shell.add(trunk);
    // engine block visible
    for (let i = 0; i < 4; i++) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.24, 6), darkTrim); cyl.position.set(1.1 + i * 0.14, 1.05, 0.22 - (i % 2) * 0.42); cyl.rotation.z = 0.2; shell.add(cyl);
    }
    const engBlock = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.3, 0.66, 2, 0.05), darkTrim); engBlock.position.set(1.36, 1.0, 0); shell.add(engBlock);

    // cabin: glass core + roof cap
    const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.92, 0.68, 1.6, 3, 0.18), glassMat); cabin.position.set(-0.12, 1.33, 0); cabin.castShadow = true; shell.add(cabin);
    const roof = new THREE.Mesh(new RoundedBoxGeometry(1.58, 0.1, 1.42, 3, 0.08), roofMat); roof.position.set(-0.16, 1.69, 0); roof.castShadow = true; shell.add(roof);
    // pillars
    for (const [px, pz] of [[0.76, 0.74], [0.76, -0.74], [-0.98, 0.74], [-0.98, -0.74]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.62, 0.09), bodyMat); p.position.set(px, 1.35, pz); shell.add(p);
    }
    // windshield crack overlay plane
    const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.52), glassMat); ws.position.set(0.83, 1.36, 0); ws.rotation.y = Math.PI / 2; ws.rotation.x = 0; shell.add(ws);

    // bumpers, grille, plate
    const bf = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.2, 1.86, 2, 0.06), chrome); bf.position.set(2.08, 0.54, 0); bf.rotation.z = 0.08; shell.add(bf);
    const br = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.2, 1.86, 2, 0.06), chrome); br.position.set(-2.08, 0.56, 0); shell.add(br);
    const grille = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.21, 0.7, 2, 0.03), darkTrim); grille.position.set(2.055, 0.82, 0); shell.add(grille);
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.66), chrome); b.position.set(2.1, 0.75 + i * 0.045, 0); shell.add(b); }
    // license plate
    const plateC = makeCanvas(128, 48), pctx = plateC.getContext('2d');
    pctx.fillStyle = '#e6dcc4'; pctx.fillRect(0, 0, 128, 48); pctx.strokeStyle = '#1b1b1a'; pctx.lineWidth = 4; pctx.strokeRect(2, 2, 124, 44);
    drawText(pctx, '17 · КМА', 64, 34, { size: 26, weight: 900, family: FONT_HEAVY, color: '#1b1b1a', align: 'center', spacing: 1 });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.15), new THREE.MeshStandardMaterial({ map: texFromCanvas(plateC, { srgb: true }), roughness: 0.6, metalness: 0.2 }));
    plate.position.set(2.12, 0.56, 0.42); plate.rotation.y = Math.PI / 2; plate.rotation.z = 0.06; shell.add(plate);

    // headlights: one alive (warm HDR), one dead
    const hlMatOn = new THREE.MeshBasicMaterial({ color: hdr(1.55, 0.98, 0.44) });
    const hlMatOff = new THREE.MeshStandardMaterial({ color: 0x111618, roughness: 0.1, metalness: 0.6 });
    const hlGeo = new THREE.CircleGeometry(0.14, 16);
    const hlOn = new THREE.Mesh(hlGeo, hlMatOn); hlOn.position.set(2.065, 0.9, 0.6); hlOn.rotation.y = Math.PI / 2; shell.add(hlOn);
    const hlOff = new THREE.Mesh(hlGeo, hlMatOff); hlOff.position.set(2.065, 0.9, -0.6); hlOff.rotation.y = Math.PI / 2; shell.add(hlOff);
    for (const zz of [0.6, -0.6]) { const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 6, 18), chrome); rim.position.set(2.06, 0.9, zz); rim.rotation.y = Math.PI / 2; shell.add(rim); }
    // tail lights
    for (const zz of [0.62, -0.62]) { const tl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.26), new THREE.MeshBasicMaterial({ color: hdr(1.8, 0.22, 0.12) })); tl.position.set(-2.06, 0.86, zz); shell.add(tl); }

    // wheels: 3 present, front-left missing; flat-ish tilt
    const wg = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16); wg.rotateX(Math.PI / 2);
    const hubG = new THREE.CylinderGeometry(0.2, 0.2, 0.26, 10); hubG.rotateX(Math.PI / 2);
    for (const [wx, wz] of [[1.32, 0.86], [1.32, -0.86], [-1.32, 0.86]]) {
      const wm = new THREE.Mesh(wg, sharedRubber); wm.position.set(wx, 0.34, wz); wm.castShadow = true; G.add(wm);
      const hub = new THREE.Mesh(hubG, chrome); hub.position.set(wx, 0.34, wz); G.add(hub);
    }
    // cinder block + rubble holding the missing corner
    const block = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.3, 0.32, 2, 0.04), sharedConcrete); block.position.set(-1.32, 0.16, -0.86); block.rotation.y = 0.3; block.castShadow = true; G.add(block);
    // open driver door
    const door = new THREE.Mesh(new RoundedBoxGeometry(0.94, 0.72, 0.08, 2, 0.04), bodyMat); door.position.set(0.22, 1.03, -1.22); door.rotation.y = -0.72; door.castShadow = true; shell.add(door);
    // side mirror
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.07), chrome); mir.position.set(0.72, 1.24, 0.95); shell.add(mir);
    // roof rack + tied luggage
    for (const zz of [-0.5, 0.5]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 0.04), darkTrim); rail.position.set(-0.16, 1.78, zz); shell.add(rail); }
    const bag = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.24, 0.62, 2, 0.07), new THREE.MeshStandardMaterial({ color: 0x4c4634, roughness: 0.85, metalness: 0.05 })); bag.position.set(-0.2, 1.93, 0.05); bag.rotation.y = 0.2; bag.castShadow = true; shell.add(bag);

    shell.rotation.z = 0.055; shell.rotation.x = -0.05; shell.position.y = -0.03;

    // headlight point light + pool + glows (world positions via local→world)
    const [hx1, hz1] = rotY(2.5, 0.6, L.yaw);
    const [hx2, hz2] = rotY(2.5, -0.6, L.yaw);
    const hlLight = new THREE.PointLight(new THREE.Color(1.0, 0.72, 0.4), 26, 13, 2);
    hlLight.position.set(L.x + hx1, 0.95, L.z + hz1);
    scene.add(hlLight);
    lights.push({ light: hlLight, base: 26, flicker: 0.52, seed: 5.1, flickerFn: (t) => { const f = Math.sin(t * 17.0) * Math.sin(t * 3.1 + 1.0); return 0.72 + 0.28 * Math.sin(t * 8.0) * (f > -0.2 ? 1 : 0.35) + 0.08 * Math.sin(t * 31.0); } });
    glowItems.push({ x: L.x + hx1, y: 0.9, z: L.z + hz1, size: 1.45, color: [1.75, 1.15, 0.52], flicker: 0.55, phase: 0.7, speed: 5.5 });
    glowItems.push({ x: L.x + hx2, y: 0.9, z: L.z + hz2, size: 0.8, color: [0.5, 0.35, 0.2], flicker: 0, phase: 0, speed: 1 });
    const [pfx, pfz] = rotY(5.0, 0.2, L.yaw);
    poolItems.push({ x: L.x + pfx, y: 0.04, z: L.z + pfz, r: 6.0, color: [0.55, 0.36, 0.16], sx: 1.5, sz: 0.9, rot: -L.yaw });
    bakeStatic(G);
    colliders.push({ x: L.x, z: L.z, r: L.r });
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 4. OVERTURNED NEWSSTAND / KIOSK — (-8.5, -10), r 2.0
  // ═════════════════════════════════════════════════════════════════════════
  {
    const L = PROP_LAYOUT.kiosk;
    const G = new THREE.Group(); G.position.set(L.x, 0, L.z); G.name = 'Newsstand';
    group.add(G);
    // stand faces arena centre (northeast): front +Z local → rotate so +Z points toward origin
    const yaw = Math.atan2(0 - L.x, 0 - L.z) * 0.55 - 0.25;
    G.rotation.y = yaw;
    const frontTex = makeKioskFrontTextures(aniso);
    const sideTex = makeKioskSideTexture(aniso);
    const signTex = makeSignTexture('pressa', aniso);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1f3e3c, roughness: 0.55, metalness: 0.45, map: metalTex });
    const frontMat = new THREE.MeshStandardMaterial({ map: frontTex.map, emissiveMap: frontTex.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.5, metalness: 0.25 });
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.62, metalness: 0.3 });

    const stand = new THREE.Group();
    G.add(stand);
    // box body
    const box = new THREE.Mesh(new RoundedBoxGeometry(2.34, 2.42, 1.72, 2, 0.06), bodyMat); box.position.y = 1.24; box.castShadow = true; box.receiveShadow = true; stand.add(box);
    // front artwork plane
    const front = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.38), frontMat); front.position.set(0, 1.25, 0.872); stand.add(front);
    // side artwork
    const sideR = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 2.38), sideMat); sideR.position.set(1.176, 1.25, 0); sideR.rotation.y = Math.PI / 2; stand.add(sideR);
    const sideL = sideR.clone(); sideL.position.x = -1.176; sideL.rotation.y = -Math.PI / 2; stand.add(sideL);
    // top cap + sign
    const cap = new THREE.Mesh(new RoundedBoxGeometry(2.48, 0.1, 1.92, 2, 0.04), bodyMat); cap.position.y = 2.5; cap.castShadow = true; stand.add(cap);
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.5, metalness: 0.25 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 0.1), [bodyMat, bodyMat, bodyMat, bodyMat, signMat, signMat]);
    sign.position.set(0, 2.92, 0.78); sign.rotation.x = 0.08; sign.castShadow = true; stand.add(sign);
    // torn striped awning
    const awnC = makeCanvas(256, 64), actx = awnC.getContext('2d');
    actx.fillStyle = '#d8c9a6'; actx.fillRect(0, 0, 256, 64);
    actx.fillStyle = '#8f2a1c'; for (let i = 0; i < 8; i += 2) actx.fillRect(i * 32, 0, 32, 64);
    for (let i = 0; i < 24; i++) { actx.fillStyle = 'rgba(20,16,12,0.25)'; actx.fillRect(Math.random() * 256, Math.random() * 64, 12 + Math.random() * 22, 4 + Math.random() * 8); }
    const awnMat = new THREE.MeshStandardMaterial({ map: texFromCanvas(awnC, { srgb: true, aniso }), roughness: 0.8, metalness: 0.05, side: THREE.DoubleSide });
    const awning = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.95), awnMat);
    awning.position.set(0.25, 2.34, 1.28); awning.rotation.x = -0.62; awning.rotation.z = 0.12; awning.castShadow = true; stand.add(awning);
    // awning torn flap hanging
    const flap = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.8), awnMat); flap.position.set(-1.15, 1.92, 1.28); flap.rotation.z = 0.35; flap.rotation.x = -0.15; stand.add(flap);
    // counter shelf
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.4), metalMat(0x2a2a27, 0.5, 0.7)); shelf.position.set(0, 1.08, 1.02); shelf.castShadow = true; stand.add(shelf);
    // a few paper stacks & a tiny radio on the shelf
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.26), new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.9, metalness: 0 })); st.position.set(-0.85 + i * 0.42, 1.15, 1.02); st.rotation.y = (rng() - 0.5) * 0.5; stand.add(st);
    }
    // leaning newspaper rack fallen against the stand
    const rack = new THREE.Group(); rack.position.set(1.55, 0, 0.95); rack.rotation.set(0, -0.5, 0.32); G.add(rack);
    const rackBox = new THREE.Mesh(new RoundedBoxGeometry(0.7, 1.25, 0.42, 2, 0.04), bodyMat); rackBox.position.y = 0.62; rackBox.castShadow = true; rack.add(rackBox);
    const rackPosters = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.05), new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.9, metalness: 0 })); rackPosters.position.set(0, 0.66, 0.22); rack.add(rackPosters);

    // lean the whole stand (it has been knocked over / sinking on one corner)
    stand.rotation.z = 0.12; stand.rotation.x = -0.07; stand.position.y = -0.04; stand.position.x = -0.1;

    // scattered newspapers on the ground
    const paperMat = new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, color: 0xbeb598 });
    for (let i = 0; i < 16; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.38), paperMat);
      const a = rng() * TAU, rr = 0.9 + rng() * 2.6;
      p.position.set(Math.sin(a) * rr + 0.4, 0.03 + i * 0.001, Math.cos(a) * rr); p.rotation.x = -Math.PI / 2 + (rng() - 0.5) * 0.16; p.rotation.z = rng() * TAU; p.receiveShadow = true; G.add(p);
    }
    // small hanging bulb + interior light
    const bulbPos = [0.1, 2.0, 1.05];
    const bulbMat = new THREE.MeshBasicMaterial({ color: hdr(1.9, 1.3, 0.62) });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), bulbMat); bulb.position.set(-0.1, 2.02, 1.12); stand.add(bulb);
    const kLight = new THREE.PointLight(new THREE.Color(1.0, 0.72, 0.42), 34, 12, 2);
    kLight.position.set(KW(L.x, L.z, yaw, -0.1, 2.0, 1.3)[0], 2.05, KW(L.x, L.z, yaw, -0.1, 2.0, 1.3)[1]);
    scene.add(kLight);
    lights.push({ light: kLight, base: 34, flicker: 0.44, seed: 1.7, flickerFn: (t) => { const n = Math.sin(t * 23.0) * Math.sin(t * 5.3 + 0.6); return 0.75 + 0.25 * Math.sin(t * 1.3) * (n > -0.55 ? 1 : 0.25) + 0.06 * Math.sin(t * 47.0); } });
    const [kgx, kgz] = KW(L.x, L.z, yaw, -0.1, 2.05, 1.35);
    glowItems.push({ x: kgx, y: 2.05, z: kgz, size: 1.25, color: [1.55, 0.98, 0.46], flicker: 0.42, phase: 0.9, speed: 6.5 });
    const [kpx, kpz] = KW(L.x, L.z, yaw, 0.0, 0, 2.4);
    poolItems.push({ x: kpx, y: 0.04, z: kpz, r: 3.2, color: [0.36, 0.24, 0.11] });
    // flickering sign glow
    animated.push({ update(dt, t) { const f = Math.sin(t * 9.0) * Math.sin(t * 2.1 + 1.2) > -0.6 ? 1 : 0.35; signMat.emissiveIntensity = 0.95 * (0.7 + 0.3 * f) + 0.16 * Math.sin(t * 0.8); } });
    bakeStatic(G);
    colliders.push({ x: L.x, z: L.z, r: L.r });
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 5. SODIUM LAMP POSTS
  // ═════════════════════════════════════════════════════════════════════════
  {
    const poleParts = [], headParts = [];
    const poleCols = [0x272724, 0x2d2c27, 0x222321, 0x2a2925, 0x252522, 0x2b2a27];
    const coneGeos = [];
    const bulbMat = new THREE.MeshBasicMaterial({ color: hdr(2.3, 1.35, 0.6) });
    const L = PROP_LAYOUT.lamps;
    for (let i = 0; i < L.length; i++) {
      const lp = L[i];
      const dirx = -lp.x / Math.hypot(lp.x, lp.z), dirz = -lp.z / Math.hypot(lp.x, lp.z);
      // base
      const base = new THREE.CylinderGeometry(0.26, 0.36, 0.55, 10).toNonIndexed(); base.translate(lp.x, 0.27, lp.z); poleParts.push({ geo: base, color: poleCols[i] });
      const baseRing = new THREE.CylinderGeometry(0.17, 0.3, 0.32, 10).toNonIndexed(); baseRing.translate(lp.x, 0.69, lp.z); poleParts.push({ geo: baseRing, color: 0x38362f });
      // shaft
      const shaft = new THREE.CylinderGeometry(0.065, 0.11, 6.0, 8).toNonIndexed(); shaft.translate(lp.x, 3.82, lp.z); poleParts.push({ geo: shaft, color: poleCols[i] });
      // decorative collars
      for (const yy of [1.25, 5.5, 6.6]) { const ring = new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8).toNonIndexed(); ring.translate(lp.x, yy, lp.z); poleParts.push({ geo: ring, color: 0x3e3a2e }); }
      // curved arm toward arena centre
      const armPts = [
        [lp.x, 6.75, lp.z],
        [lp.x + dirx * 0.35, 7.18, lp.z + dirz * 0.35],
        [lp.x + dirx * 0.85, 7.32, lp.z + dirz * 0.85],
        [lp.x + dirx * 1.32, 7.14, lp.z + dirz * 1.32],
      ];
      poleParts.push({ geo: tubeAlong(armPts, 0.055, 7, { radiusEnd: 0.045 }), color: poleCols[i] });
      // lamp head at arm end
      const hx = lp.x + dirx * 1.36, hy = 7.02, hz = lp.z + dirz * 1.36;
      const shade = new THREE.CylinderGeometry(0.16, 0.42, 0.3, 12, 1, true).toNonIndexed(); shade.translate(hx, hy, hz); headParts.push({ geo: shade, color: 0x2b2a25 });
      const cap = new THREE.CylinderGeometry(0.06, 0.17, 0.16, 8).toNonIndexed(); cap.translate(hx, hy + 0.2, hz); headParts.push({ geo: cap, color: 0x3a382f });
      // glowing bulb inside the shade
      const bulb = new THREE.SphereGeometry(0.145, 10, 8).toNonIndexed(); bulb.scale(1, 0.8, 1); bulb.translate(hx, hy - 0.1, hz); headParts.push({ geo: bulb, color: 0xfff0c0, glow: true });
      // volumetric cone (merged separately) — opens downward
      const cone = new THREE.CylinderGeometry(0.22, 3.9, 6.1, 20, 1, true).toNonIndexed();
      cone.translate(hx, hy - 3.1, hz);
      coneGeos.push(cone);

      // light sources
      if (lp.real) {
        const pl = new THREE.PointLight(new THREE.Color(1.0, 0.62, 0.32), 95, 26, 2);
        pl.position.set(hx, hy - 0.25, hz);
        scene.add(pl);
        lights.push({ light: pl, base: 95, flicker: 0.13, seed: i * 2.3 + 1.2 });
      }
      glowItems.push({ x: hx, y: hy - 0.08, z: hz, size: 3.0, color: [2.7, 1.75, 0.85], flicker: 0.14, phase: i * 1.9, speed: 2.3 + i * 0.17 });
      poolItems.push({ x: hx, y: 0.045, z: hz, r: 6.4, color: [0.62, 0.4, 0.18] });
      colliders.push({ x: lp.x, z: lp.z, r: PROP_LAYOUT.lightR });
    }
    const polesGeo = mergeParts(poleParts);
    const poleMesh = new THREE.Mesh(polesGeo, metalMat(0x2c2b27, 0.42, 0.75, metalTex));
    poleMesh.castShadow = true; poleMesh.name = 'LampPoles';
    group.add(poleMesh);
    const headsGeo = mergeParts(headParts.filter((p) => !p.glow));
    const headMesh = new THREE.Mesh(headsGeo, metalMat(0x2f2d27, 0.48, 0.7)); group.add(headMesh);
    const bulbsGeo = mergeParts(headParts.filter((p) => p.glow));
    const bulbsMesh = new THREE.Mesh(bulbsGeo, bulbMat); group.add(bulbsMesh);

    // volumetric cones as one merged additive mesh with a soft shader
    const coneGeoAll = (() => {
      let count = 0; for (const g of coneGeos) count += g.attributes.position.count;
      const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), col = new Float32Array(count * 3);
      let o = 0;
      for (const g of coneGeos) {
        pos.set(g.attributes.position.array, o * 3);
        uv.set(g.attributes.uv.array, o * 2);
        for (let i = 0; i < g.attributes.position.count; i++) { col[(o + i) * 3] = 1.0; col[(o + i) * 3 + 1] = 0.62; col[(o + i) * 3 + 2] = 0.28; }
        o += g.attributes.position.count;
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      out.computeVertexNormals();
      return out;
    })();
    coneGeos.forEach((g) => g.dispose());
    const coneMat = new THREE.ShaderMaterial({
      name: 'LampCone', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.045 }, uVictory: { value: 0 } },
      vertexShader: `attribute vec3 color; varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vC;
        void main(){ vUv = uv; vC = color; vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `precision highp float; uniform float uTime, uOpacity, uVictory; varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vC;
        void main(){
          vec3 v = normalize(cameraPosition - vW);
          float edge = pow(1.0 - abs(dot(normalize(vN), v)), 1.4);
          float fade = pow(clamp(vUv.y, 0.0, 1.0), 2.0);
          float dust = 0.72 + 0.28 * sin(vUv.x * 31.0 + vUv.y * 12.0 + uTime * 0.35) * sin(vUv.y * 23.0 - uTime * 0.22);
          vec3 col = mix(vC, vec3(1.0, 0.86, 0.62), uVictory * 0.7) * edge * fade * dust * uOpacity * (1.0 + uVictory * 0.5);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const coneMesh = new THREE.Mesh(coneGeoAll, coneMat);
    coneMesh.frustumCulled = false; coneMesh.renderOrder = 4; coneMesh.name = 'LampCones';
    group.add(coneMesh);
    noReflect.push(coneMesh);
    animated.push({ update(dt, t, s) { coneMat.uniforms.uTime.value = t; coneMat.uniforms.uVictory.value = s.victory; } });
    group.userData.lampConeMat = coneMat;
  }

  // ── helper funcs used above (hoisted function declarations) ──────────────
  function concreteMatFor(tex, color) {
    return new THREE.MeshStandardMaterial({ map: tex, color, roughness: 0.82, metalness: 0.02, vertexColors: false });
  }
  function rubberMatCached() {
    if (!createProps._rubber) createProps._rubber = new THREE.MeshStandardMaterial({ color: 0x0d0f10, roughness: 0.92, metalness: 0.0 });
    return createProps._rubber;
  }
  function KW(bx, bz, yaw, lx, ly, lz) { const [ox, oz] = rotY(lx, lz, yaw); return [bx + ox, bz + oz]; }

  // ── animate lights ────────────────────────────────────────────────────────
  let simTime = 0;
  function update(dt, time, { victory = 0, paused = false } = {}) {
    simTime = time;
    for (const l of lights) {
      let f = 1;
      if (l.blink) f = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(time * 3.2 + 0.4), 3);
      else if (l.flickerFn) f = l.flickerFn(time);
      else f = 1 - l.flicker * (0.5 + 0.5 * Math.sin(time * 7.3 + l.seed * 3.1) * Math.sin(time * 1.7 + l.seed));
      l.light.intensity = l.base * f * (1 + victory * 0.25);
    }
    for (const a of animated) a.update(dt, time, { victory });
  }

  // ── world-space info returned to world.js ─────────────────────────────────
  return {
    group,
    glowItems, poolItems, lights, noReflect,
    colliders,
    update,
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
      for (const l of lights) { l.light.removeFromParent?.(); l.light.dispose?.(); }
      scene.remove(group);
    },
  };
}

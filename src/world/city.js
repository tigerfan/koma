// KOMA — world/city.js
// The Inverted City: leaning/upside-down/sideways Soviet-modernist slabs and constructivist
// towers, a hanging skyscraper under a floating island, a bending broken overpass, a tilted
// clock tower, a half-buried colossus, floating islets with dead trees, a lattice radio mast,
// giant phantom memory arcs, and all the typographic billboards around the plaza.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mulberry32, TAU, xf, tint, mergeParts, tiledBox, shardGeometry, tubeAlong, strut, hdr, bakeStatic,
} from './common.js';
import {
  makeCanvas, texFromCanvas, drawText, grimePass, noiseCanvas, roundRect, dripPass,
  FONT_HEAVY, FONT_COND, FONT_MONO, FONT_CJK_SANS, FONT_CJK_SERIF,
  makeSignTexture, makeClockFace, makeNum17Texture,
} from './textures.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(1, 1, 1);

// az (0 = north / −Z, +east) → x,z
function polar(az, r) { return [Math.sin(az) * r, -Math.cos(az) * r]; }

function makeRoadTexture(aniso) {
  const W = 256, H = 1024, c = makeCanvas(W, H), ctx = c.getContext('2d'), rng = mulberry32(1212);
  ctx.fillStyle = '#252a2c'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.5; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(noiseCanvas(64, 128, { seed: 6, scale: 10, oct: 4, base: 128, amp: 80 }), 0, 0, W, H); ctx.restore();
  // side edge lines
  ctx.fillStyle = 'rgba(214,200,170,0.5)'; ctx.fillRect(18, 0, 8, H); ctx.fillRect(W - 26, 0, 8, H);
  // dashed centre line
  ctx.fillStyle = 'rgba(212,168,74,0.6)';
  for (let y = 0; y < H; y += 128) ctx.fillRect(W / 2 - 6, y + 16, 12, 66);
  // cracks & repairs
  for (let i = 0; i < 12; i++) {
    ctx.strokeStyle = `rgba(4,6,7,${0.5 + rng() * 0.4})`; ctx.lineWidth = 2 + rng() * 3;
    let x = rng() * W, y = rng() * H; ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (rng() - 0.5) * 40; y += 20 + rng() * 40; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // grime streaks
  for (let i = 0; i < 16; i++) { const x = rng() * W, y = rng() * H; const g = ctx.createLinearGradient(0, y, 0, y + 90); g.addColorStop(0, 'rgba(8,10,10,0.35)'); g.addColorStop(1, 'rgba(8,10,10,0)'); ctx.fillStyle = g; ctx.fillRect(x, y, 10 + rng() * 30, 90); }
  return texFromCanvas(c, { srgb: true, wrap: true, aniso, name: 'road' });
}

export function createCity({ scene, facadeSet, concreteTex, metalTex, aniso = 4 }) {
  const group = new THREE.Group();
  group.name = 'KomaCity';
  scene.add(group);
  const rng = mulberry32(13579);
  const glowItems = [];
  const animated = [];
  const noReflect = [];

  // ── materials ─────────────────────────────────────────────────────────────
  const facadeMats = facadeSet.map((f) => new THREE.MeshStandardMaterial({
    name: 'KomaFacade-' + f.kind, map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.15,
    color: new THREE.Color(1.05, 1.05, 1.02), roughness: 0.8, metalness: 0.08, vertexColors: true,
  }));
  const roofMat = new THREE.MeshStandardMaterial({ name: 'CityRoofs', map: concreteTex, color: 0xffffff, roughness: 0.86, metalness: 0.08, vertexColors: true });
  const concreteMat = new THREE.MeshStandardMaterial({ name: 'CityConcrete', map: concreteTex, color: 0xffffff, roughness: 0.82, metalness: 0.03, vertexColors: true });
  const concreteDark = new THREE.MeshStandardMaterial({ name: 'CityConcreteDark', map: concreteTex, color: 0xffffff, roughness: 0.84, metalness: 0.05, vertexColors: true });
  const metalMat = new THREE.MeshStandardMaterial({ name: 'CityMetal', color: 0x4a4d4b, roughness: 0.44, metalness: 0.82, map: metalTex });
  const rustMat = new THREE.MeshStandardMaterial({ name: 'CityRust', color: 0x5e3a26, roughness: 0.72, metalness: 0.4 });
  const barkMat = new THREE.MeshStandardMaterial({ name: 'DeadBark', color: 0x2b2520, roughness: 0.92, metalness: 0.02 });
  const roadMat = new THREE.MeshStandardMaterial({ name: 'OverpassRoad', map: makeRoadTexture(aniso), roughness: 0.5, metalness: 0.06, color: 0xd8d8d0 });
  const rockMat = new THREE.MeshStandardMaterial({ name: 'IslandRock', map: concreteTex, color: 0xffffff, roughness: 0.86, metalness: 0.05, vertexColors: true });

  // ── building accumulator ──────────────────────────────────────────────────
  const bldgParts = facadeSets(); function facadeSets() { return [[], [], [], []]; }
  const roofParts = [];
  const tintPalette = [0xdedbcd, 0xc9d0cc, 0xe8d8bc, 0xc0cbcf, 0xd8cab0, 0xc6d0c8, 0xf0e4cc, 0xb6c0be];
  const T = (i) => tintPalette[((i % tintPalette.length) + tintPalette.length) % tintPalette.length];

  function addBuilding(spec) {
    const fi = spec.facade ?? 0;
    const f = facadeSet[fi];
    const uv = spec.uv ?? (0.82 + rng() * 0.42);
    const tw = f.tileW * uv, th = f.tileH * uv;
    const g = tiledBox(spec.w, spec.h, spec.d, tw, th, { taperX: spec.taperX ?? 1, taperZ: spec.taperZ ?? 1, skewX: spec.skewX ?? 0, skewZ: spec.skewZ ?? 0 });
    g.translate(0, spec.h / 2, 0);
    _e.set(spec.rx ?? 0, spec.yaw ?? 0, spec.rz ?? 0, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_v.set(spec.x, spec.y ?? 0, spec.z), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    bldgParts[fi].push({ geo: g, color: spec.tint ?? T(fi * 3 + Math.floor(rng() * 8)) });

    // roof cap + rooftop clutter (skip for upside-down)
    if (!spec.noRoof) {
      const upside = Math.abs(Math.abs(spec.rx ?? 0) - Math.PI) < 0.4;
      const loc = [];
      if (!upside) {
        const roof = tiledBox(spec.w + 0.5, 0.42, spec.d + 0.5, 6, 6); roof.translate(0, spec.h + 0.18, 0); loc.push({ geo: roof, color: 0xc4c6c0 });
        // parapet lip
        const par = tiledBox(spec.w * 0.72, 0.7, spec.d * 0.7, 6, 6); par.translate(spec.w * 0.06, spec.h + 0.62, -spec.d * 0.05); loc.push({ geo: par, color: 0xd2d4cc });
        if (rng() < 0.65) { // stairwell box
          const sw = spec.w * 0.24, sd = spec.d * 0.26, sh = 1.6 + rng() * 1.4;
          const s = tiledBox(sw, sh, sd, 5, 5); s.translate(-spec.w * 0.22, spec.h + 0.4 + sh / 2, spec.d * 0.14); loc.push({ geo: s, color: 0xb5b8b0 });
        }
        if (rng() < 0.4) { // water tank / vent
          const tank = new THREE.CylinderGeometry(0.8, 0.8, 1.6, 8).toNonIndexed(); tank.translate(spec.w * 0.2, spec.h + 1.25, -spec.d * 0.12); loc.push({ geo: tank, color: 0x8f9490 });
          const cap = new THREE.ConeGeometry(0.9, 0.5, 8).toNonIndexed(); cap.translate(spec.w * 0.2, spec.h + 2.3, -spec.d * 0.12); loc.push({ geo: cap, color: 0x767c78 });
        }
        if (rng() < 0.5) { // antenna
          const ant = strut([spec.w * 0.28, spec.h + 0.4, spec.d * 0.2], [spec.w * 0.28 + 0.3, spec.h + 3.8 + rng() * 2.4, spec.d * 0.2 - 0.2], 0.05, 0.02, 5); loc.push({ geo: ant, color: 0x585a58 });
        }
        for (let k = 0; k < 2; k++) { // AC boxes
          if (rng() < 0.55) { const b = new THREE.BoxGeometry(1.1, 0.7, 0.8).toNonIndexed(); b.translate((rng() - 0.5) * spec.w * 0.6, spec.h + 0.75, (rng() - 0.5) * spec.d * 0.5); loc.push({ geo: b, color: 0xa6a9a2 }); }
        }
      }
      for (const it of loc) {
        it.geo.applyMatrix4(_m);
        roofParts.push(it);
      }
    }
    return { spec, matrix: _m.clone() };
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 1. BUILDINGS — hero skyline then all-around fill
  // ═════════════════════════════════════════════════════════════════════════
  // North-west (left of monolith)
  addBuilding({ x: -33, z: -36, w: 10, d: 9, h: 21, yaw: 0.3, rz: -0.085, facade: 0, tint: 0xc8d0cc });
  addBuilding({ x: -45, z: -24, w: 8.5, d: 8, h: 31, yaw: 0.5, rz: 0.06, facade: 1, tint: 0xd4d6c8 });
  addBuilding({ x: -53, z: -5, w: 12, d: 9, h: 25, yaw: 0.1, rz: 0.1, facade: 0, tint: 0xdcd2bc });
  addBuilding({ x: -38, z: 13, w: 9.5, d: 7, h: 13, yaw: -0.2, rz: -0.13, facade: 0, tint: 0xc2c4b8 });
  addBuilding({ x: -31, z: 29, w: 12, d: 9, h: 22, yaw: 0.4, rz: 0.06, facade: 0, tint: 0xc6ceca });
  addBuilding({ x: -53, z: 27, w: 14, d: 10, h: 35, yaw: 0.8, rz: -0.05, facade: 2, tint: 0xd4d8d0 });
  addBuilding({ x: -64, z: 48, w: 12, d: 10, h: 24, yaw: 1.1, rz: 0.1, facade: 0, tint: 0xc0c8c4 });
  addBuilding({ x: -80, z: 8, w: 16, d: 13, h: 44, yaw: 0.2, rz: 0.05, facade: 2, tint: 0xb8c2c4 });
  // North (behind monolith)
  addBuilding({ x: -15, z: -64, w: 12, d: 10, h: 18, yaw: 0.15, facade: 3, tint: 0xc6c8bc });
  addBuilding({ x: 17, z: -68, w: 13, d: 10, h: 22, yaw: -0.15, facade: 0, tint: 0xd0d2c6 });
  addBuilding({ x: -27, z: -92, w: 18, d: 13, h: 42, yaw: 0.05, facade: 2, tint: 0xbcc6c8 });
  addBuilding({ x: -58, z: -64, w: 16, d: 12, h: 52, yaw: 0.4, rz: 0.05, facade: 2, tint: 0xc0c8c8 });
  addBuilding({ x: -84, z: -26, w: 16, d: 14, h: 58, yaw: 0.3, facade: 2, tint: 0xb4bec2 });
  addBuilding({ x: 44, z: -74, w: 15, d: 11, h: 44, yaw: -0.3, rz: -0.06, facade: 1, tint: 0xd2d4c6 });
  addBuilding({ x: 84, z: -22, w: 15, d: 13, h: 54, yaw: 0.2, facade: 2, tint: 0xbec8ca });
  addBuilding({ x: 70, z: -54, w: 13, d: 11, h: 38, yaw: -0.4, facade: 0, tint: 0xc8cec8 });
  // North-east / right of monolith
  addBuilding({ x: 37.5, z: -32, w: 10, d: 8, h: 25, yaw: -0.45, rz: -0.065, facade: 1, tint: 0xd6d4c2 });
  addBuilding({ x: 48, z: -40, w: 13, d: 10, h: 35, yaw: -0.3, rz: 0.04, facade: 0, tint: 0xc6ceca });
  addBuilding({ x: 34, z: -58, w: 10, d: 9, h: 20, yaw: -0.1, facade: 3, tint: 0xc4c6ba });
  addBuilding({ x: 53, z: -15, w: 12, d: 10, h: 31, yaw: 0.2, facade: 0, tint: 0xd0d0c2 });
  addBuilding({ x: 57, z: 10, w: 11, d: 9, h: 37, yaw: -0.4, rz: 0.05, facade: 1, tint: 0xd0d4c6 });
  addBuilding({ x: 43, z: 27, w: 12, d: 9, h: 21, yaw: -0.5, facade: 0, tint: 0xc8cec8 });
  addBuilding({ x: 63, z: 38, w: 13, d: 11, h: 29, yaw: -0.8, rz: -0.06, facade: 3, tint: 0xbec4bc });
  // South (behind spawn)
  addBuilding({ x: 21, z: 42, w: 12, d: 9, h: 19, yaw: 0.5, facade: 3, tint: 0xcacdc0 });
  addBuilding({ x: 0, z: 54, w: 16, d: 12, h: 27, yaw: 0.08, rz: 0.04, facade: 0, tint: 0xd4d2c2 });
  addBuilding({ x: -23, z: 42, w: 11, d: 9, h: 21, yaw: -0.55, facade: 0, tint: 0xc8ceca });
  addBuilding({ x: 42, z: 56, w: 15, d: 12, h: 33, yaw: 0.6, rz: 0.05, facade: 2, tint: 0xc0c8c8 });
  addBuilding({ x: -44, z: 54, w: 14, d: 11, h: 31, yaw: -0.7, facade: 2, tint: 0xc4ccca });
  addBuilding({ x: 12, z: 78, w: 18, d: 13, h: 42, yaw: 0.1, facade: 2, tint: 0xbac4c6 });
  addBuilding({ x: -16, z: 76, w: 14, d: 11, h: 36, yaw: -0.2, facade: 1, tint: 0xd2d4c6 });
  // Far ring for depth
  const farDefs = [
    [-72, -74, 20, 18, 40, 2], [72, -78, 18, 16, 36, 2], [98, -42, 18, 16, 48, 1], [-98, -8, 17, 15, 45, 0],
    [-72, 56, 16, 14, 30, 0], [82, 62, 16, 14, 36, 2], [22, 98, 20, 16, 34, 0], [-32, 96, 20, 16, 40, 2],
    [56, 84, 16, 14, 32, 1], [38, -100, 20, 16, 40, 2], [-6, -104, 20, 15, 34, 0], [-44, -92, 18, 16, 38, 0],
  ];
  for (const [x, z, w, d, h, fi] of farDefs) addBuilding({ x, z, w, d, h, yaw: Math.atan2(x, z) + 0.2 + (rng() - 0.5) * 0.7, facade: fi, tint: 0xaab4b8, noRoof: false });

  // Upside-down / sideways buildings
  addBuilding({ x: 46, z: 14, w: 8.4, d: 7.2, h: 16, y: 29.2, rx: Math.PI, rz: 0.1, yaw: 0.42, facade: 0, tint: 0xc8cfca });
  addBuilding({ x: -42, z: 19, w: 7.6, d: 6.4, h: 14.5, y: 25.8, rx: Math.PI, rz: -0.12, yaw: -0.5, facade: 1, tint: 0xd6d2c0 });
  addBuilding({ x: 31, z: 40, w: 7, d: 6, h: 11, y: 21.5, rx: Math.PI, rz: 0.25, yaw: 0.9, facade: 0, tint: 0xc2c4b8 });
  // sideways fallen slabs jutting from the rim
  addBuilding({ x: 47, z: -7, w: 8.6, d: 7.6, h: 21, y: 6.5, rz: -1.13, yaw: 0.25, facade: 0, tint: 0xc8cec8, noRoof: true });
  addBuilding({ x: -45, z: 6, w: 8, d: 7, h: 19, y: 7.5, rz: 1.16, yaw: -0.25, facade: 0, tint: 0xd2d0c2, noRoof: true });
  // floating broken slabs drifting above the rim
  addBuilding({ x: 26, z: -25, w: 4.2, d: 3.4, h: 8.5, y: 19.0, rx: 0.55, rz: 0.72, yaw: 0.7, facade: 0, tint: 0xd0cebe, noRoof: true });
  addBuilding({ x: -24.5, z: -11, w: 4.8, d: 3.6, h: 9.5, y: 23.0, rx: -0.4, rz: -0.55, yaw: -0.5, facade: 1, tint: 0xd2d2c2, noRoof: true });
  addBuilding({ x: -22, z: -28, w: 4.4, d: 3.6, h: 8.0, y: 26, rx: 0.3, rz: 0.3, yaw: 0.2, facade: 0, tint: 0xc8cec8, noRoof: true });
  addBuilding({ x: -8, z: 35, w: 5.2, d: 4.2, h: 9, y: 22.5, rx: 0.5, rz: 0.8, yaw: 2.6, facade: 3, tint: 0xc6c8bc, noRoof: true });

  // ── merge facade meshes ───────────────────────────────────────────────────
  const bldgMeshes = [];
  for (let i = 0; i < facadeSet.length; i++) {
    if (!bldgParts[i].length) continue;
    const geo = mergeParts(bldgParts[i]);
    const mesh = new THREE.Mesh(geo, facadeMats[i]);
    mesh.castShadow = false; mesh.receiveShadow = true;
    mesh.name = 'CityFacade-' + facadeSet[i].kind;
    group.add(mesh);
    bldgMeshes.push(mesh);
    bldgParts[i].forEach((p) => p.geo.dispose());
  }
  {
    const geo = mergeParts(roofParts);
    const mesh = new THREE.Mesh(geo, roofMat);
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.name = 'CityRoofs';
    group.add(mesh);
    roofParts.forEach((p) => p.geo.dispose());
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 2. SIGN / BILLBOARD BUILDER
  // ═════════════════════════════════════════════════════════════════════════
  const signFrameParts = [];
  function addBoard({ kind, x, y, z, w, h, yaw = 0, tilt = 0, roll = 0, bright = 1.25, legs = true, legsH = null, wall = false, glow = true, frame = true }) {
    const tex = makeSignTexture(kind, aniso);
    const G = new THREE.Group();
    G.position.set(x, y, z);
    G.rotation.set(tilt, yaw, roll, 'YXZ');
    group.add(G);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color().setRGB(bright * 1.02, bright, bright * 0.94), toneMapped: true, fog: true });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    face.position.z = 0.11;
    G.add(face);
    if (frame) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.34, h + 0.34, 0.18), metalMat);
      back.position.z = 0.0; back.castShadow = true; G.add(back);
      // thin inset border + top visor
      const visor = new THREE.Mesh(new THREE.BoxGeometry(w + 0.46, 0.12, 0.34), metalMat); visor.position.set(0, h / 2 + 0.22, 0.14); G.add(visor);
      // truss legs (world-space, not tilted — separate group so they stay grounded)
      if (legs) {
        const legTop = legsH ?? (y - h / 2 + 0.1);
        const baseY = y - legTop; // local offset: local y=0 is board center; world ground = local -y
        for (const sx of [-w * 0.34, w * 0.34]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, legTop, 0.26), metalMat);
          leg.position.set(sx, -y + legTop / 2, -0.02); leg.castShadow = true; G.add(leg);
          // concrete footing
          const foot = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.8), concreteDark);
          foot.position.set(sx, -y + 0.22, -0.02); G.add(foot);
        }
        // cross bracing
        for (let k = 0; k < 2; k++) {
          const yy0 = -y + 1.2 + k * (legTop - 2.2) / 2, yy1 = yy0 + (legTop - 2.2) / 2;
          const b1 = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(w * 0.68, yy1 - yy0), 0.08, 0.08), metalMat);
          b1.position.set(0, (yy0 + yy1) / 2, -0.06); b1.rotation.z = Math.atan2(yy1 - yy0, w * 0.68) * (k % 2 ? -1 : 1); G.add(b1);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 0.74, 0.16, 0.16), metalMat); beam.position.set(0, -y + legTop - 0.2, -0.06); G.add(beam);
      }
      // little floodlight bars
      if (!wall) for (const sx of [-w * 0.3, w * 0.3]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.22), metalMat); lamp.position.set(sx, h / 2 + 0.34, 0.36); G.add(lamp);
      }
    }
    if (glow) {
      const [gx, gz] = [x + Math.sin(yaw) * 0.5, z + Math.cos(yaw) * 0.5];
      glowItems.push({ x: gx, y, z: gz, size: Math.max(w, h) * 0.95, color: [0.16, 0.13, 0.1], flicker: 0.12, phase: x * 0.7 + z, speed: 1.3 });
    }
    return G;
  }

  // ── Billboards around the plaza ───────────────────────────────────────────
  // "ПАМЯТЬ" — right of centre, at the rim, in front of the clock tower
  addBoard({ kind: 'pamyat', x: 24.5, y: 8.9, z: -33.2, w: 7.6, h: 3.8, yaw: Math.atan2(-24.5, 59.2), bright: 1.1, legsH: 7.0 });
  // "ВЫХОД ЕСТЬ" — left of centre, above the rim
  addBoard({ kind: 'vyhod', x: -20.5, y: 10.7, z: -31.6, w: 8.4, h: 3.15, yaw: Math.atan2(20.5, 58), bright: 1.0, legsH: 9.1, tilt: 0.015, roll: -0.015 });
  // "记忆不是牢笼" — big hoarding on the right
  addBoard({ kind: 'jylu', x: 32.2, y: 9.6, z: -28.4, w: 7.8, h: 3.42, yaw: Math.atan2(-32.2, 55.0), bright: 1.0, legsH: 7.9, roll: 0.03 });
  // "ОСТОРОЖНО: СОН" — roadside warning, south-west rim
  addBoard({ kind: 'ostorozhno', x: -30.2, y: 2.55, z: 21.2, w: 3.5, h: 1.75, yaw: Math.atan2(30.2, -21.2), bright: 1.08, legsH: 1.75, tilt: -0.04, roll: 0.12 });
  // "ВЫХОД → 17" — road direction sign, south-east rim
  addBoard({ kind: 'exitroad', x: 25.5, y: 2.5, z: 28.5, w: 2.9, h: 1.16, yaw: Math.atan2(-25.5, -28.5), bright: 1.1, legsH: 1.9, roll: -0.08 });
  // "ВЫ НЕ ЗДЕСЬ" — low warning board near the monolith approach
  addBoard({ kind: 'vyne', x: 8.4, y: 2.35, z: -36.0, w: 3.7, h: 1.54, yaw: Math.atan2(-8.4, 62.5), bright: 1.0, legsH: 1.65, tilt: 0.06, roll: 0.08 });
  // "第 17 记忆层" — stencilled on a ruined blast wall to the west
  {
    const W = 9.4, H = 6.2, wallG = new THREE.Group();
    wallG.position.set(-37.2, 0, 1.4);
    wallG.rotation.y = Math.atan2(37.2, -1.4);
    group.add(wallG);
    const w = new THREE.Mesh(tiledBox(W, H, 0.6, 7, 7), concreteDark); w.position.y = H / 2 - 0.1; w.rotation.z = 0.03; w.castShadow = true; w.receiveShadow = true; wallG.add(w);
    const tex = makeSignTexture('layer17', aniso);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 3.76), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.0, 0.95, 0.85), toneMapped: true }));
    face.position.set(0, 3.85, 0.36); face.rotation.z = 0.03; wallG.add(face);
    // broken top & rubble
    const topChunk = new THREE.Mesh(tiledBox(4.2, 2.2, 0.62, 6, 6), concreteDark); topChunk.position.set(-3.0, H + 0.9, 0); topChunk.rotation.z = 0.3; wallG.add(topChunk);
    for (let i = 0; i < 8; i++) {
      const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 + rng() * 0.4, 0), concreteDark);
      r.position.set((rng() - 0.5) * 8, 0.2, 0.8 + rng() * 1.2); r.rotation.set(rng() * 3, rng() * 3, rng() * 3); r.castShadow = true; wallG.add(r);
    }
    const [nx, nz] = [0.5, 0.6];
    glowItems.push({ x: -37.2 + Math.sin(wallG.rotation.y) * 1.2, y: 3.9, z: 1.4 + Math.cos(wallG.rotation.y) * 1.2, size: 5.5, color: [0.1, 0.11, 0.1], flicker: 0.05, phase: 1.2, speed: 1.0 });
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 3. TILTED CLOCK TOWER — (24, 0, -49)
  // ═════════════════════════════════════════════════════════════════════════
  const clockParts = []; // clock second-hand? (static hands are drawn in the face)
  let clockHandMat, clockGlowMesh;
  {
    const G = new THREE.Group();
    G.position.set(24, 0, -49); G.name = 'LeaningClockTower';
    group.add(G);
    const lean = new THREE.Group(); lean.rotation.z = -0.138; lean.rotation.x = 0.05; G.add(lean);

    const stoneMatC = new THREE.MeshStandardMaterial({ map: concreteTex, color: 0x8b8d86, roughness: 0.78, metalness: 0.06, vertexColors: true });
    // base tiers
    const baseParts = [];
    for (const [w, h, d, y, c] of [[8.2, 1.6, 8.2, 0.8, 0x8d9088], [6.6, 2.4, 6.6, 2.8, 0x9a9c92], [5.8, 8.2, 5.8, 8.2, 0x8b8e88]]) {
      const b = tiledBox(w, h, d, 6, 6); b.translate(0, y, 0); baseParts.push({ geo: b, color: c });
    }
    // shaft (tower facade)
    const shaft = tiledBox(4.3, 20, 4.3, facadeSet[1].tileW * 0.72, facadeSet[1].tileH * 0.72);
    shaft.translate(0, 22.4, 0);
    const shaftMesh = new THREE.Mesh(tint(shaft, 0xe0d8c2), facadeMats[1]); shaftMesh.castShadow = true; lean.add(shaftMesh);
    // clock head
    const head = tiledBox(5.8, 5.8, 5.8, 6, 6); head.translate(0, 35.4, 0); baseParts.push({ geo: head, color: 0xa9a898 });
    // cornice
    const cornice = tiledBox(6.3, 0.5, 6.3, 5, 5); cornice.translate(0, 38.4, 0); baseParts.push({ geo: cornice, color: 0x8a8878 });
    const baseMesh = new THREE.Mesh(mergeParts(baseParts), stoneMatC); baseMesh.castShadow = true; baseMesh.receiveShadow = true; lean.add(baseMesh);
    baseParts.forEach((p) => p.geo.dispose());

    // clock faces (4 sides)
    const clockTex = makeClockFace(aniso);
    const clockMat = new THREE.MeshBasicMaterial({ map: clockTex, transparent: false, alphaTest: 0.5, color: new THREE.Color(1.15, 1.1, 0.98), toneMapped: true });
    for (const [ry, dx, dz] of [[0, 0, 2.92], [Math.PI / 2, 2.92, 0], [-Math.PI / 2, -2.92, 0], [Math.PI, 0, -2.92]]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 5.0), clockMat);
      f.position.set(dx, 35.4, dz); f.rotation.y = ry; f.renderOrder = 2; lean.add(f);
    }
    // huge "17" painted above the clock
    const numTex = makeNum17Texture(aniso);
    const numMat = new THREE.MeshBasicMaterial({ map: numTex, transparent: false, alphaTest: 0.45, color: new THREE.Color(0.8, 0.76, 0.65), toneMapped: true });
    const num = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), numMat); num.position.set(0, 28.7, 2.2); lean.add(num);

    // roof spire (patina copper)
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.5, 7.5, 4), new THREE.MeshStandardMaterial({ color: 0x2e4a45, roughness: 0.55, metalness: 0.5 }));
    roof.rotation.y = Math.PI / 4; roof.position.y = 42.4; roof.castShadow = true; lean.add(roof);
    const finial = strut([0, 46.0, 0], [0, 50.5, 0], 0.09, 0.02, 6); lean.add(new THREE.Mesh(finial, metalMat));
    const finOrb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: hdr(2.0, 0.32, 0.18) })); finOrb.position.y = 46.4; lean.add(finOrb);

    // vertical neon sign "НЕ ЗАБЫВАЙ" on the south face
    const nzTex = makeSignTexture('nezabyvay', aniso);
    const nzMat = new THREE.MeshBasicMaterial({ map: nzTex, color: new THREE.Color(1.2, 1.08, 0.9), toneMapped: true });
    const nzBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 5.7), nzMat);
    nzBoard.position.set(0, 16.8, 2.42); lean.add(nzBoard);
    const nzFrame = new THREE.Mesh(new THREE.BoxGeometry(1.95, 6.0, 0.18), metalMat); nzFrame.position.set(0, 16.8, 2.3); lean.add(nzFrame);
    for (const yy of [14.0, 19.6]) { const br = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.5), metalMat); br.position.set(0, yy, 2.3); lean.add(br); }
    glowItems.push({ x: 24, y: 16.8, z: -46.4, size: 4.5, color: [0.32, 0.19, 0.12], flicker: 0.5, phase: 2.2, speed: 3.1 });
    clockGlowMesh = nzMat;
    animated.push({ update(dt, t) { const f = Math.sin(t * 13.0) * Math.sin(t * 1.9) > -0.7 ? 1 : 0.55; nzMat.color.setRGB(1.2 * f, 1.08 * f, 0.9 * f); } });

    // glow for clock face + warm interior clock light
    glowItems.push({ x: 24, y: 35.4, z: -45.3, size: 7.5, color: [0.45, 0.36, 0.24], flicker: 0.08, phase: 0.5, speed: 0.9 });
    glowItems.push({ x: 24.2, y: 47.2, z: -49, size: 2.2, color: [2.2, 0.35, 0.2], flicker: 0.5, phase: 1.4, speed: 2.2 });
    // rubble at base
    for (let i = 0; i < 9; i++) {
      const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 + rng() * 0.5, 0), concreteDark);
      r.position.set((rng() - 0.5) * 9, 0.2, (rng() - 0.5) * 9); r.rotation.set(rng() * 3, rng() * 3, rng() * 3); r.castShadow = true; G.add(r);
    }
    // grounding cables from tower to the rim
    const cablePts = [[2.8, 8, 1.5], [6, 4.6, 2.5], [10, 2.0, 5.5], [14, 0.4, 6.5]];
    const cab = new THREE.Mesh(tubeAlong(cablePts, 0.06, 5), metalMat); G.add(cab);
  }
  void clockParts; void clockHandMat; void clockGlowMesh;

  // ═════════════════════════════════════════════════════════════════════════
  // 4. FLOATING ISLANDS + HANGING SKYSCRAPER
  // ═════════════════════════════════════════════════════════════════════════
  const islandParts = [], treeParts = [], beaconParts = [];
  const rngI = mulberry32(8642);

  function addRockGeo(center, radius, seed, { flatTop = 0.55, spikes = 5, spikeLen = [4, 9], squash = 0.42, topPeaks = 2 } = {}) {
    const r = mulberry32(seed);
    const g = new THREE.DodecahedronGeometry(1, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const n = 0.78 + 0.34 * r() + 0.2 * Math.sin(x * 5 + seed) * Math.cos(z * 4 + seed * 0.4);
      let yy = y * n * radius * squash;
      if (yy > 0) yy *= flatTop;
      pos.setXYZ(i, x * n * radius + center[0], yy + center[1], z * n * radius + center[2]);
    }
    g.computeVertexNormals();
    islandParts.push({ geo: g, color: 0xc0c2ba });
    // downward rocky spikes
    for (let k = 0; k < spikes; k++) {
      const a = r() * TAU, rr = radius * (0.15 + r() * 0.62);
      const len = spikeLen[0] + r() * (spikeLen[1] - spikeLen[0]);
      const rad = radius * (0.16 + r() * 0.2);
      const s = shardGeometry({ radius: rad, height: len, sides: 5, rings: 2, seed: seed * 13 + k, jag: 0.4, taperPow: 0.72 });
      s.rotateX(Math.PI);
      s.translate(center[0] + Math.cos(a) * rr, center[1] - radius * squash * 0.42, center[2] + Math.sin(a) * rr);
      islandParts.push({ geo: s, color: 0xa4a8a2 });
    }
    // top rocks/peaks
    for (let k = 0; k < topPeaks; k++) {
      const a = r() * TAU, rr = radius * (0.2 + r() * 0.5);
      const s = shardGeometry({ radius: radius * 0.14, height: 1.2 + r() * 1.8, sides: 5, rings: 2, seed: seed * 7 + k, jag: 0.5, taperPow: 0.9 });
      s.translate(center[0] + Math.cos(a) * rr, center[1] + radius * squash * flatTop * 0.72, center[2] + Math.sin(a) * rr);
      islandParts.push({ geo: s, color: 0xb2b5ac });
    }
  }

  function addTree(x, y, z, height = 5, seed = 1, lean = 0) {
    const r = mulberry32(seed * 97 + 3);
    const pts = [];
    const segs = 6;
    let bx = 0, by = 0, bz = 0;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      pts.push([bx + Math.sin(t * 2.2 + seed) * 0.45 * t + lean * t * height, by + t * height * 0.62, bz + Math.cos(t * 1.7 + seed) * 0.3 * t]);
    }
    const tr = tubeAlong(pts.map(([px, py, pz]) => [px + x, py + y, pz + z]), 0.16 * (height / 5), 6, { radiusEnd: 0.05 });
    treeParts.push({ geo: tr, color: 0x39332c });
    // main branches
    const nb = 5 + Math.floor(r() * 3);
    for (let b = 0; b < nb; b++) {
      const t = 0.42 + (b / nb) * 0.5;
      const idx = Math.min(segs, Math.floor(t * segs));
      const base = pts[idx];
      const a = r() * TAU, sp = 0.35 + r() * 0.5;
      const L = height * (0.26 + r() * 0.25);
      const bp = [[base[0], base[1], base[2]]];
      for (let k = 1; k <= 4; k++) {
        bp.push([base[0] + Math.cos(a) * L * (k / 4) * sp + Math.sin(k * 1.7 + seed + b) * 0.18 * k, base[1] + L * (k / 4) * 0.85 + Math.cos(k * 1.3) * 0.12, base[2] + Math.sin(a) * L * (k / 4) * sp + Math.cos(k * 1.1 + b) * 0.18 * k]);
      }
      treeParts.push({ geo: tubeAlong(bp.map(([px, py, pz]) => [px + x, py + y, pz + z]), 0.07 * (height / 5), 5, { radiusEnd: 0.014 }), color: 0x2f2a24 });
      // twigs
      for (let w = 0; w < 2; w++) {
        const p0 = bp[2 + w];
        const a2 = a + (r() - 0.5) * 2.2, L2 = L * 0.45;
        const tp = [[p0[0], p0[1], p0[2]], [p0[0] + Math.cos(a2) * L2, p0[1] + L2 * 0.55, p0[2] + Math.sin(a2) * L2]];
        treeParts.push({ geo: tubeAlong(tp.map(([px, py, pz]) => [px + x, py + y, pz + z]), 0.03 * (height / 5), 4, { radiusEnd: 0.008 }), color: 0x2c2722 });
      }
    }
  }

  function addShack(x, y, z, yaw, seed, lit = true) {
    const r = mulberry32(seed);
    const G = new THREE.Group(); G.position.set(x, y, z); G.rotation.y = yaw; group.add(G);
    const w = 2.4 + r() * 1.4, h = 2.0 + r() * 0.7, d = 2.2 + r() * 1.2;
    const body = new THREE.Mesh(tiledBox(w, h, d, 6, 6), concreteDark); body.position.y = h / 2; body.rotation.z = (r() - 0.5) * 0.1; G.add(body);
    const roof = new THREE.Mesh(tiledBox(w + 0.6, 0.2, d + 0.6, 5, 5), roofMat); roof.position.y = h + 0.12; roof.rotation.z = (r() - 0.5) * 0.16; G.add(roof);
    if (lit) {
      const wm = new THREE.MeshBasicMaterial({ color: hdr(2.6, 1.5, 0.7) });
      for (let k = 0; k < 2; k++) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.7), wm);
        win.position.set(-w * 0.2 + k * w * 0.42, h * 0.56, d / 2 + 0.03); G.add(win);
      }
      glowItems.push({ x: x + Math.sin(yaw) * (d / 2 + 0.3), y: y + h * 0.55, z: z + Math.cos(yaw) * (d / 2 + 0.3), size: 2.6, color: [1.8, 1.0, 0.42], flicker: 0.25, phase: x + z, speed: 1.8 });
    }
  }

  // — Skyscraper island (left/north) at (-41, 44, -55) —
  addRockGeo([-41, 43.5, -55], 15.5, 41, { flatTop: 0.5, spikes: 9, spikeLen: [6, 15], squash: 0.38, topPeaks: 4 });
  // main hanging skyscraper (upside-down: crown & spire at the bottom)
  addBuilding({ x: -41, z: -55, y: 16.2, w: 11, d: 11, h: 25, yaw: 0.22, facade: 1, tint: 0xdcd8c6, noRoof: true });
  addBuilding({ x: -41, z: -55, y: 6.0, w: 8.6, d: 8.6, h: 10.6, yaw: 0.22, facade: 1, tint: 0xd4d2c2, noRoof: true });
  addBuilding({ x: -41, z: -55, y: 2.2, w: 6.2, d: 6.2, h: 4.2, yaw: 0.22, facade: 0, tint: 0xe0dcc8, noRoof: true });
  {
    // inverted spire
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.3, 8.5, 4), new THREE.MeshStandardMaterial({ color: 0x2a4541, roughness: 0.55, metalness: 0.5 }));
    spire.rotation.set(Math.PI, Math.PI / 4 + 0.22, 0); spire.position.set(-41, -2.0, -55); group.add(spire);
    const tipOrb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), new THREE.MeshBasicMaterial({ color: hdr(2.1, 0.32, 0.18) })); tipOrb.position.set(-41, -6.5, -55); group.add(tipOrb);
    glowItems.push({ x: -41, y: -6.4, z: -55, size: 3.6, color: [2.2, 0.35, 0.2], flicker: 0.55, phase: 1.0, speed: 2.4 });
    // secondary hanging tower
    addBuilding({ x: -33.2, z: -49.5, y: 25, w: 4.8, d: 5.2, h: 14.5, yaw: 0.4, facade: 0, tint: 0xd8d2bc, noRoof: true });
    addBuilding({ x: -48.5, z: -49, y: 30, w: 4.0, d: 4.4, h: 11, yaw: 0.1, facade: 3, tint: 0xc8ccc0, noRoof: true });
    // rooftop (underside) shack & dead trees on the island top
    addShack(-37, 47.6, -58, 0.5, 77, true);
    addTree(-45, 47.4, -52, 5.5, 12, 0.2);
    addTree(-36.5, 46.9, -51, 4.2, 13, -0.15);
    addTree(-49, 47.2, -59, 4.6, 14, 0.1);
    // dangling cables & roots under island
    for (let k = 0; k < 7; k++) {
      const a = rngI() * TAU, rr = 4 + rngI() * 8;
      const x0 = -41 + Math.cos(a) * rr, z0 = -55 + Math.sin(a) * rr;
      const pts = [[x0, 38.5, z0], [x0 + (rngI() - 0.5) * 2, 32 - rngI() * 4, z0 + (rngI() - 0.5) * 2], [x0 + (rngI() - 0.5) * 3, 24 - rngI() * 7, z0 + (rngI() - 0.5) * 3]];
      treeParts.push({ geo: tubeAlong(pts, 0.07, 4, { radiusEnd: 0.015 }), color: 0x2e2a25 });
    }
    glowItems.push({ x: -40, y: 44, z: -48, size: 15, color: [0.12, 0.12, 0.13], flicker: 0.1, phase: 0.3, speed: 0.7 });
  }

  // — Smaller floating islets —
  const islets = [
    { c: [-26, 25.5, -28], r: 5.6, seed: 11, trees: [[-2.2, 0, 0.4, 4.6, 21], [1.4, 0, -1.2, 3.8, 22]], shack: null },
    { c: [22, 46, -36], r: 4.4, seed: 12, trees: [[1.1, 0, 0.6, 4.0, 23]], shack: { x: -1.0, z: 0.4, yaw: 0.7, seed: 31 } },
    { c: [-58, 30, 22], r: 7.4, seed: 13, trees: [[2.6, 0, 1.2, 5.8, 24], [-2.4, 0, -1.4, 4.4, 25]], shack: { x: -1.4, z: 2.2, yaw: 2.1, seed: 32 } },
    { c: [56, 35, -31], r: 6.2, seed: 14, trees: [[-1.8, 0, 0.2, 5.0, 26]], shack: null },
    { c: [49.5, 33.4, 15], r: 7.0, seed: 15, trees: [[2.0, 0, 1.4, 4.6, 27]], shack: null },
    { c: [-24, 31.5, 30], r: 6.0, seed: 16, trees: [[-1.6, 0, 0.8, 4.6, 28], [2.2, 0, -1.6, 3.6, 29]], shack: null },
    { c: [82, 38, 6], r: 9.0, seed: 17, trees: [[-3, 0, 0, 6.5, 30]], shack: null },
  ];
  for (const isl of islets) {
    addRockGeo(isl.c, isl.r, isl.seed, { flatTop: 0.5, spikes: 5, spikeLen: [4, 9], squash: 0.42, topPeaks: 2 });
    const topY = isl.c[1] + isl.r * 0.42 * 0.5;
    for (const [tx, tz, ty, th, sd] of isl.trees.map((a) => [a[0], a[2], a[1], a[3], a[4]])) addTree(isl.c[0] + tx, isl.c[1] + isl.r * 0.16, isl.c[2] + tz, th, sd, (rngI() - 0.5) * 0.25);
    if (isl.shack) addShack(isl.c[0] + isl.shack.x, topY - 0.15, isl.c[2] + isl.shack.z, isl.shack.yaw, isl.shack.seed, true);
    // dangling roots
    for (let k = 0; k < 3; k++) {
      const a = rngI() * TAU, rr = isl.r * (0.3 + rngI() * 0.4);
      const x0 = isl.c[0] + Math.cos(a) * rr, z0 = isl.c[2] + Math.sin(a) * rr, y0 = isl.c[1] - isl.r * 0.25;
      treeParts.push({ geo: tubeAlong([[x0, y0, z0], [x0 + 0.6, y0 - 2 - rngI() * 2, z0 + 0.4], [x0 - 0.3, y0 - 4.5 - rngI() * 2.5, z0 + 0.8]], 0.07, 4, { radiusEnd: 0.012 }), color: 0x2e2a25 });
    }
    // tiny lantern
    glowItems.push({ x: isl.c[0], y: isl.c[1] + 1.2, z: isl.c[2], size: 4.5, color: [0.2, 0.1, 0.05], flicker: 0.3, phase: isl.seed, speed: 1.1 });
  }

  // — Rim dead trees & standing stones outside the walkable zone —
  const rimTrees = [[-34, -12, 6.2, 51, 0.15], [35, -17, 5.5, 52, -0.2], [-22.5, 30.5, 5.0, 53, 0.1], [22, 31, 5.4, 54, -0.15], [30, 20, 4.4, 55, 0.2], [-38.5, 7.5, 5.8, 56, -0.1]];
  for (const [tx, tz, th, sd, ln] of rimTrees) {
    // ensure outside walkable radius 35.5
    const rr = Math.hypot(tx, tz);
    const k = Math.max(1, 36.3 / rr);
    addTree(tx * k, 0, tz * k, th, sd, ln);
  }
  rimTrees.forEach(([tx, tz, th, sd]) => {
    const rr = Math.hypot(tx, tz); const k = Math.max(1, 36.3 / rr);
    const gx = tx * k, gz = tz * k;
    glowItems.push({ x: gx, y: 0.6, z: gz, size: 2.6, color: [0.3, 0.17, 0.08], flicker: 0.4, phase: sd, speed: 1.3 });
  });

  // merge island / tree meshes
  {
    const islGeo = mergeParts(islandParts);
    const islMesh = new THREE.Mesh(islGeo, rockMat); islMesh.castShadow = false; islMesh.receiveShadow = true; islMesh.name = 'FloatingIslands';
    group.add(islMesh);
    islandParts.forEach((p) => p.geo.dispose());
    const trGeo = mergeParts(treeParts);
    const trMesh = new THREE.Mesh(trGeo, barkMat); trMesh.castShadow = false; trMesh.name = 'DeadTrees';
    group.add(trMesh);
    treeParts.forEach((p) => p.geo.dispose());
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 5. BENDING BROKEN OVERPASS — east / north-east, arcing over the sky
  // ═════════════════════════════════════════════════════════════════════════
  {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(51, 0.0, 15),
      new THREE.Vector3(51, 6.5, 3.5),
      new THREE.Vector3(49.5, 14.5, -6.5),
      new THREE.Vector3(45.5, 22.0, -16.5),
      new THREE.Vector3(40.0, 28.0, -26.0),
      new THREE.Vector3(33.0, 31.5, -34.5),
    ], false, 'catmullrom', 0.5);
    const N = 26;
    const deckParts = [], roadGeos = [], railParts = [], pillarParts = [];
    const up = new THREE.Vector3(0, 1, 0);
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), tan = new THREE.Vector3(), nrm = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      curve.getPointAt(t0, p0); curve.getPointAt(t1, p1);
      curve.getTangentAt((t0 + t1) / 2, tan);
      const len = p0.distanceTo(p1) + 0.12;
      nrm.crossVectors(tan, up).normalize(); // side vector
      const mid = p0.clone().add(p1).multiplyScalar(0.5);
      const yaw = Math.atan2(tan.x, tan.z);
      const bank = Math.sin(t0 * Math.PI) * 0.10;
      // build matrix: local +Z along tangent
      const m = new THREE.Matrix4();
      const zAxis = tan.clone().normalize(); // let local +Z → tangent
      const xAxis = new THREE.Vector3().crossVectors(up, zAxis).normalize();
      const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
      m.makeBasis(xAxis, yAxis, zAxis);
      m.setPosition(mid);
      // discard the rotation inside geometry: instead use a clean box oriented with Y up, Z along tangent
      const clean = tiledBox(4.6, 0.56, len, 5, 5);
      // apply banking around local Z
      clean.rotateZ(bank);
      clean.applyMatrix4(m);
      deckParts.push({ geo: clean, color: 0x9a9c94 });

      // road strip on top (needs UV: u across, v along)
      const strip = new THREE.PlaneGeometry(3.9, len, 1, 1).toNonIndexed();
      strip.rotateX(-Math.PI / 2); // lie flat, normal up
      const uvA = strip.attributes.uv;
      for (let k = 0; k < uvA.count; k++) uvA.setXY(k, uvA.getX(k), uvA.getY(k) * len / 8.0);
      strip.rotateZ(bank);
      strip.translate(0, 0.295, 0);
      strip.applyMatrix4(m);
      roadGeos.push(strip);

      // guard rails
      for (const side of [-1, 1]) {
        const rail = tiledBox(0.14, 0.72, len, 4, 4);
        rail.translate(side * 2.22, 0.64, 0);
        rail.rotateZ(side * -0.04);
        rail.applyMatrix4(m);
        railParts.push({ geo: rail, color: 0x8c8e88 });
        // posts
        if (i % 2 === 0) {
          const post = new THREE.BoxGeometry(0.16, 1.1, 0.16).toNonIndexed();
          post.translate(side * 2.22, 0.3, -len / 2 + 0.1);
          post.applyMatrix4(m);
          railParts.push({ geo: post, color: 0x4e504e });
        }
      }
      // underside girder
      if (i % 2 === 0) {
        const girder = new THREE.BoxGeometry(3.2, 0.6, len + 0.25).toNonIndexed();
        girder.translate(0, -0.55, 0); girder.applyMatrix4(m);
        pillarParts.push({ geo: girder, color: 0x777a76 });
      }
      // support pillars under low part of the arc
      if (i === 0 || i === 4 || i === 8) {
        const gx = mid.x, gz = mid.z, topY = mid.y - 0.5;
        if (topY > 0.5) {
          for (const side of [-1, 1]) {
            const col = new THREE.CylinderGeometry(0.55, 0.8, topY, 8).toNonIndexed();
            col.translate(gx + xAxis.x * side * 1.7, topY / 2, gz + xAxis.z * side * 1.7);
            pillarParts.push({ geo: col, color: 0x8a8c86 });
          }
          const cross = new THREE.BoxGeometry(4.2, 0.6, 1.0).toNonIndexed(); cross.translate(gx, topY - 0.4, gz); cross.rotateY(0); pillarParts.push({ geo: cross, color: 0x7c7f7a });
        }
      }
    }
    // broken end: rebar sticking out + jagged slab
    const endP = curve.getPointAt(1), endT = curve.getTangentAt(1).normalize();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU;
      const from = [endP.x + (rng() - 0.5) * 2.4, endP.y + 0.25 + (rng() - 0.5) * 0.4, endP.z + (rng() - 0.5) * 2.4];
      const to = [from[0] + endT.x * (1.2 + rng() * 2) + (rng() - 0.5) * 1.2, from[1] - 0.4 - rng() * 1.4, from[2] + endT.z * (1.2 + rng() * 2) + (rng() - 0.5) * 1.2];
      pillarParts.push({ geo: strut(from, to, 0.035, 0.02, 5), color: 0x2a2622 });
    }
    const chunk = tiledBox(3.4, 1.4, 3.0, 4, 4); chunk.rotateX(0.3); chunk.rotateZ(0.4); chunk.translate(endP.x + endT.x * 1.2, endP.y - 0.4, endP.z + endT.z * 1.2);
    deckParts.push({ geo: chunk, color: 0x8e9088 });
    // fallen debris below the broken end
    for (let k = 0; k < 8; k++) {
      const d = new THREE.DodecahedronGeometry(0.4 + rng() * 0.8, 0);
      d.translate(endP.x - 2 + rng() * 7, 0.4 + rng() * 3 + (k === 0 ? 4 : 0), endP.z - 3 + rng() * 7);
      d.rotateX(rng() * 3); d.rotateZ(rng() * 3);
      pillarParts.push({ geo: d, color: 0x7c7f7a });
    }
    // street lamps along the deck
    for (const t of [0.16, 0.34, 0.52, 0.68, 0.82]) {
      const p = curve.getPointAt(t); const tg = curve.getTangentAt(t);
      const side = new THREE.Vector3().crossVectors(up, tg).normalize();
      const lx = p.x + side.x * 2.35, lz = p.z + side.z * 2.35, ly = p.y + 0.5;
      pillarParts.push({ geo: strut([lx, ly, lz], [lx, ly + 3.6, lz], 0.06, 0.035, 5), color: 0x33322d });
      pillarParts.push({ geo: strut([lx, ly + 3.6, lz], [lx - side.x * 0.9, ly + 3.8, lz - side.z * 0.9], 0.04, 0.03, 5), color: 0x33322d });
      const bulb = new THREE.SphereGeometry(0.14, 8, 6).toNonIndexed(); bulb.translate(lx - side.x * 0.95, ly + 3.72, lz - side.z * 0.95);
      beaconParts.push({ geo: bulb, color: 0xffd9a0 });
      glowItems.push({ x: lx - side.x * 0.95, y: ly + 3.72, z: lz - side.z * 0.95, size: 2.8, color: [2.2, 1.35, 0.62], flicker: 0.16, phase: t * 20, speed: 2.2 });
    }
    // one abandoned car on the deck for scale
    {
      const t = 0.24, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
      const car = new THREE.Group(); car.position.copy(p).add(new THREE.Vector3(0.6, 0.6, 0));
      car.rotation.y = Math.atan2(tg.x, tg.z); group.add(car);
      const body = new THREE.Mesh(new RoundedBoxGeometryLite(3.6, 1.1, 1.7, 0.14), new THREE.MeshStandardMaterial({ color: 0x5a6d70, roughness: 0.6, metalness: 0.4, map: metalTex })); body.position.y = 0.72; body.rotation.z = 0.06; car.add(body);
      const cab = new THREE.Mesh(new RoundedBoxGeometryLite(1.9, 0.62, 1.5, 0.14), new THREE.MeshStandardMaterial({ color: 0x0d1618, roughness: 0.18, metalness: 0.6 })); cab.position.set(-0.1, 1.42, 0); cab.rotation.z = 0.06; car.add(cab);
    }
    const deckMesh = new THREE.Mesh(mergeParts(deckParts), concreteMat); deckMesh.castShadow = false; deckMesh.receiveShadow = true; deckMesh.name = 'OverpassDeck'; group.add(deckMesh);
    const roadGeoM = mergeGeometries(roadGeos, false);
    const roadMesh = new THREE.Mesh(roadGeoM, roadMat); roadMesh.name = 'OverpassRoad'; group.add(roadMesh);
    const railMesh = new THREE.Mesh(mergeParts(railParts), concreteDark); railMesh.name = 'OverpassRails'; group.add(railMesh);
    const pillarMesh = new THREE.Mesh(mergeParts(pillarParts), concreteDark); pillarMesh.castShadow = false; pillarMesh.name = 'OverpassSupports'; group.add(pillarMesh);
    const bulbs = new THREE.Mesh(mergeParts(beaconParts), new THREE.MeshBasicMaterial({ color: hdr(1.9, 1.1, 0.5) })); group.add(bulbs);
    deckParts.forEach((p) => p.geo.dispose()); railParts.forEach((p) => p.geo.dispose()); pillarParts.forEach((p) => p.geo.dispose()); beaconParts.forEach((p) => p.geo.dispose());
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 6. THE SLEEPER — half-buried colossus head, left of the monolith
  // ═════════════════════════════════════════════════════════════════════════
  {
    const G = new THREE.Group();
    G.position.set(-26.5, -1.9, -28.6);
    G.rotation.set(-0.08, Math.atan2(26.5, 49.0), 0.13, 'YXZ');
    group.add(G);
    const parts = [];
    const stoneCols = [0xc8c6b6, 0xb4b7ac, 0xd6d2be, 0xa2a7a2, 0xb8b8a8];
    const push = (geo, c) => parts.push({ geo: geo.toNonIndexed ? geo.toNonIndexed() : geo, color: c });
    // buried shoulders / neck
    push(xf(new THREE.BoxGeometry(13.5, 3.2, 8.5), 0, 0.5, -1.6, 0.06, 0, 0.04), 0x7b7f7a);
    push(xf(new THREE.BoxGeometry(8.4, 3.6, 6.8), 0, 2.4, -0.4, 0.1, 0, -0.03), 0x888b83);
    // head mass
    push(xf(new THREE.BoxGeometry(6.2, 6.8, 5.8), 0, 6.6, 0.2, 0.12, 0, -0.05), 0x9c9c8e);
    push(xf(new THREE.BoxGeometry(5.4, 2.4, 5.2), 0, 10.2, 0.0, 0.2, 0, 0.02), 0x92968b);
    // brow ridge
    push(xf(new THREE.BoxGeometry(6.6, 1.0, 1.6), 0, 8.6, 2.85, -0.12, 0, 0), 0xa6a696);
    // eye sockets (dark) + glowing slits
    for (const sx of [-1, 1]) {
      push(xf(new THREE.BoxGeometry(1.7, 0.9, 0.7), sx * 1.62, 7.62, 2.85, -0.08, sx * 0.08, 0), 0x1b1e1e);
      // cheekbone
      push(xf(new THREE.BoxGeometry(1.4, 2.2, 2.0), sx * 2.05, 5.9, 2.3, 0.06, sx * 0.2, 0), 0x96968a);
    }
    // nose wedge
    push(xf(new THREE.BoxGeometry(1.05, 2.9, 1.7), 0, 6.5, 3.35, -0.24, 0, 0.03), 0xa9a898);
    push(xf(new THREE.BoxGeometry(1.7, 0.7, 1.1), 0, 5.1, 3.82, 0.1, 0, 0), 0x9c9c8d);
    // jaw: two halves, split open
    push(xf(new THREE.BoxGeometry(2.5, 1.7, 2.2), -1.45, 3.6, 2.35, 0.1, 0.12, 0.16), 0x8c8e84);
    push(xf(new THREE.BoxGeometry(2.3, 1.5, 2.1), 1.45, 3.2, 2.2, 0.16, -0.16, -0.1), 0x83867e);
    push(xf(new THREE.BoxGeometry(3.6, 0.5, 0.5), 0, 4.25, 2.95, 0, 0, 0), 0x141717); // mouth gap
    // broken crown / halo ring behind the head
    {
      const halo = new THREE.TorusGeometry(4.9, 0.46, 7, 46, 4.4).toNonIndexed();
      halo.rotateX(0.12); halo.rotateZ(0.22); halo.translate(0, 8.1, -1.6);
      parts.push({ geo: halo, color: 0x7e817a });
      for (let k = 0; k < 7; k++) {
        const a = -1.1 + k * 0.36;
        const sp = shardGeometry({ radius: 0.36, height: 1.7 + (k % 3) * 0.5, sides: 4, rings: 1, seed: 60 + k, jag: 0.35 });
        sp.translate(Math.sin(a) * 5.0, 8.1 + Math.cos(a) * 2.0, -1.6);
        parts.push({ geo: sp, color: 0x838680 });
      }
    }
    // broken hole in forehead + rebar
    push(xf(new THREE.BoxGeometry(1.7, 1.4, 0.8), 0.9, 10.9, 2.2, 0.2, 0.1, 0.3), 0x181b1b);
    for (let k = 0; k < 5; k++) {
      const rb = strut([1.1 + k * 0.2, 10.8 + k * 0.15, 2.2], [1.4 + k * 0.35, 12.2 + rng() * 1.0, 3.0 + rng() * 0.8], 0.045, 0.02, 5);
      parts.push({ geo: rb, color: 0x3a3329 });
    }
    // cracks: thin dark grooves on face
    for (let k = 0; k < 5; k++) {
      const cr = strut([-2.2 + k * 1.1, 9.6 + (k % 2) * 0.5, 2.95], [-2.0 + k * 1.1 + (rng() - 0.5), 8.1 + rng() * 0.8, 3.02], 0.035, 0.012, 4);
      parts.push({ geo: cr, color: 0x2a2c2a });
    }
    // boulders at the base
    for (let i = 0; i < 8; i++) {
      const b = new THREE.DodecahedronGeometry(0.5 + rng() * 0.9, 0);
      xf(b, (rng() - 0.5) * 12, 0.2 + rng() * 0.3, 2 + rng() * 3, rng() * 3, rng() * 3, rng() * 3);
      parts.push({ geo: b, color: 0x7c7f78 });
    }
    const colossusMesh = new THREE.Mesh(mergeParts(parts), concreteMat);
    colossusMesh.castShadow = true; colossusMesh.receiveShadow = true; colossusMesh.name = 'SleeperColossus';
    G.add(colossusMesh);
    parts.forEach((p) => p.geo.dispose());
    // ember eye slits
    const eyeMat = new THREE.MeshBasicMaterial({ color: hdr(2.2, 0.82, 0.28) });
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.2), eyeMat);
      eye.position.set(sx * 1.62, 7.62, 3.22); eye.rotation.y = sx * 0.08; G.add(eye);
    }
    // world-space glow entries for the eyes (approx positions)
    const yawC = Math.atan2(26.5, 49.0);
    for (const sx of [-1, 1]) {
      const lx = sx * 1.62, ly = 7.62 - 1.9, lz = 3.3;
      const wx = -26.5 + lx * Math.cos(yawC) + lz * Math.sin(yawC);
      const wz = -28.6 - lx * Math.sin(yawC) + lz * Math.cos(yawC);
      glowItems.push({ x: wx, y: 5.75, z: wz, size: 1.9, color: [2.4, 0.8, 0.26], flicker: 0.7, phase: sx * 2.2 + 1.0, speed: 1.6 });
    }
    glowItems.push({ x: -24.5, y: 4.5, z: -23.5, size: 11, color: [0.16, 0.1, 0.06], flicker: 0.2, phase: 3.1, speed: 0.8 });
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 7. LATTICE RADIO MAST — far left
  // ═════════════════════════════════════════════════════════════════════════
  {
    const bx = -52, bz = -49, H = 56;
    const parts = [];
    const halfAt = (y) => 2.3 - (y / H) * 1.75;
    const corners = (y) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [bx + sx * halfAt(y), y, bz + sz * halfAt(y)]);
    // pad
    const pad = new THREE.CylinderGeometry(3.4, 4.2, 1.4, 8).toNonIndexed(); pad.translate(bx, 0.5, bz); parts.push({ geo: pad, color: 0x8d8f88 });
    const levels = 9;
    for (let l = 0; l < levels; l++) {
      const y0 = 1.2 + (l / levels) * H, y1 = 1.2 + ((l + 1) / levels) * H;
      const c0 = corners(y0), c1 = corners(y1);
      for (let k = 0; k < 4; k++) {
        // legs
        parts.push({ geo: strut(c0[k], c1[k], 0.09, 0.075, 5), color: 0x8b3d2a });
        // ring
        parts.push({ geo: strut(c1[k], c1[(k + 1) % 4], 0.05, 0.05, 4), color: 0x7d3a29 });
        // diagonal braces
        const other = (k + 1) % 4;
        parts.push({ geo: strut(c0[k], c1[other], 0.035, 0.03, 4), color: 0x6c3a2c });
        parts.push({ geo: strut(c0[other], c1[k], 0.035, 0.03, 4), color: 0x6c3a2c });
      }
    }
    // top mast + dishes
    parts.push({ geo: strut([bx, 1.2 + H, bz], [bx, 1.2 + H + 9, bz], 0.1, 0.025, 6), color: 0x3b3c3a });
    for (const [dy, ang] of [[40, 0.3], [46, 2.1]]) {
      const dish = new THREE.CylinderGeometry(1.3, 0.25, 0.5, 12, 1, true).toNonIndexed();
      dish.rotateX(Math.PI / 2); dish.rotateY(ang); dish.translate(bx + Math.sin(ang) * 2.6, dy, bz + Math.cos(ang) * 2.6);
      parts.push({ geo: dish, color: 0x9a9a90 });
    }
    const mastMesh = new THREE.Mesh(mergeParts(parts), metalMat);
    mastMesh.name = 'RadioMast'; group.add(mastMesh);
    parts.forEach((p) => p.geo.dispose());
    // red beacons
    for (const y of [1.2 + H * 0.42, 1.2 + H * 0.7, 1.2 + H, 1.2 + H + 8.5]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: hdr(2.1, 0.3, 0.17) })); b.position.set(bx, y, bz); group.add(b);
      glowItems.push({ x: bx, y, z: bz, size: 2.8, color: [2.4, 0.3, 0.16], flicker: 0.75, phase: y * 0.5, speed: 1.9 });
    }
  }

  // ═════════════════════════════════════════════════════════════════════════
  // 8. GIANT PHANTOM MEMORY ARCS (distant broken rings)
  // ═════════════════════════════════════════════════════════════════════════
  const arcGeoParts = [];
  const addSkyArc = (cx, cy, cz, R, tube, arc, rx, ry, rz, op) => {
    const g = new THREE.TorusGeometry(R, tube, 5, 90, arc).toNonIndexed();
    g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(cx, cy, cz);
    const n = g.attributes.position.count;
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) uv[i * 2] = i / n;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    arcGeoParts.push(g);
  };
  addSkyArc(0, 27, -58, 33, 0.24, 2.55, 1.12, 0.22, 0.38, 1);
  addSkyArc(-34, 36, -78, 46, 0.32, 2.15, 0.72, 0.3, 0.95, 1);
  addSkyArc(42, 31, -66, 34, 0.26, 1.9, 0.95, -0.3, -0.62, 1);
  const arcMerge = (() => {
    let count = 0; for (const g of arcGeoParts) count += g.attributes.position.count;
    const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    let o = 0;
    for (const g of arcGeoParts) { pos.set(g.attributes.position.array, o * 3); uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; g.dispose(); }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  })();
  const arcMat = new THREE.ShaderMaterial({
    name: 'KomaSkyArcs', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: hdr(0.42, 0.72, 0.8) }, uColor2: { value: hdr(0.8, 0.68, 0.45) }, uVictory: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `precision highp float; uniform float uTime, uVictory; uniform vec3 uColor, uColor2; varying vec2 vUv; varying vec3 vW;
      void main(){
        float dash = 0.55 + 0.45 * smoothstep(0.15, 0.65, sin(vUv.x * 180.0 + uTime * 0.25) * 0.5 + 0.5);
        float edge = 0.55 + 0.45 * sin(vUv.x * 3.14159);
        float pulse = 0.62 + 0.38 * sin(uTime * 0.42 + vUv.x * 14.0);
        vec3 col = mix(uColor, uColor2, uVictory) * (0.35 + 0.65 * uVictory) * dash * edge * pulse * 0.5;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const arcsMesh = new THREE.Mesh(arcMerge, arcMat); arcsMesh.frustumCulled = false; arcsMesh.renderOrder = 3; arcsMesh.name = 'PhantomArcs';
  group.add(arcsMesh);
  animated.push({ update(dt, t, s) { arcMat.uniforms.uTime.value = t; arcMat.uniforms.uVictory.value = s.victory; } });

  // ═════════════════════════════════════════════════════════════════════════
  // 9. SMALL RIM DRESSING: collapsed wall stubs, signage poles, cables
  // ═════════════════════════════════════════════════════════════════════════
  {
    const parts = [];
    const stubs = [[-32, 19, 5.5, 3.6, 0.6, 0.4], [30, 22, 4.5, 2.4, 0.5, -0.3], [-28, -12, 3.4, 4.6, 0.55, 0.2], [30, -14, 4.8, 2.8, 0.6, -0.2], [12, 36, 4.4, 2.2, 0.5, 0.6]];
    for (const [x, z, w, h, d, yaw] of stubs) {
      const g = tiledBox(w, h, d, 5, 5); g.translate(0, h / 2, 0);
      const m = new THREE.Matrix4().makeRotationY(yaw); m.setPosition(x, 0, z); g.applyMatrix4(m);
      parts.push({ geo: g, color: 0x90948e });
      // rebar
      for (let k = 0; k < 4; k++) parts.push({ geo: strut([x + (rng() - 0.5) * w, h, z + (rng() - 0.5) * d], [x + (rng() - 0.5) * w * 1.4, h + 0.8 + rng() * 1.2, z + (rng() - 0.5) * d], 0.035, 0.015, 5), color: 0x37312a });
    }
    const stubMesh = new THREE.Mesh(mergeParts(parts), concreteMat); stubMesh.castShadow = true; stubMesh.name = 'RimWalls'; group.add(stubMesh);
    parts.forEach((p) => p.geo.dispose());
  }

  // ── bake: collapse the entire static skyline into a handful of draw calls ──
  bakeStatic(group, { receiveShadow: true });

  // ── overpass helper: tiny rounded box replacement (avoid import in block) ──
  function RoundedBoxGeometryLite(w, h, d, r) {
    const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
    return g;
  }

  // ── slight window-flicker for the distant facades ─────────────────────────
  let simTime = 0;
  function update(dt, time, { boss = 0, victory = 0, combat = 0 } = {}) {
    simTime = time;
    for (const a of animated) a.update(dt, time, { victory });
    const base = 1.15 + Math.sin(time * 0.7) * 0.05 + boss * 0.15;
    for (const m of facadeMats) m.emissiveIntensity = base;
  }

  return {
    group,
    glowItems,
    noReflect,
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
      scene.remove(group);
    },
  };
}

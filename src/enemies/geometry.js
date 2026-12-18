/**
 * KOMA — 清除者 / THE CLEANSERS · procedural sculpting toolkit + models
 * ---------------------------------------------------------------------
 * No stacked primitives: every creature is a merged low-poly sculpture
 * built from faceted lofts, swept blades, jagged crystals and ink tubes.
 * The shapes are authored once (cached module-level) and shared by every
 * instance of that kind; only materials/pose are per-instance.
 *
 * Local convention: +Y up, +Z = creature forward, +X = creature's right.
 * Stalker & Warden root sits on the ground (hit spheres are absolute
 * heights relative to root.y). Boss root sits at its floating origin
 * (spawn pos (0, 7.5, -27)); its local origin is the body centre and the
 * ground decals are placed at local y = -pos.y.
 */
import * as THREE from 'three';
import { makeRng } from './rng.js';

export { makeRng };
export const TAU = Math.PI * 2;

/* ================================================================== */
/*  Small vector helpers                                               */
/* ================================================================== */
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vscale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = (a) => Math.hypot(a[0], a[1], a[2]);
const vnorm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const vlerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* ================================================================== */
/*  Builder — accumulates raw triangles, emits a BufferGeometry        */
/* ================================================================== */
class Builder {
  constructor() {
    this.p = [];
  }
  tri(a, b, c) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
  quad(a, b, c, d) {
    this.tri(a, b, c); this.tri(a, c, d);
  }
  /** add a Three geometry transformed by position / euler / scale */
  addGeo(geo, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(scale[0], scale[1], scale[2])
    );
    const arr = g.attributes.position.array;
    const v = new THREE.Vector3();
    for (let i = 0; i < arr.length; i += 3) {
      v.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(mat);
      this.p.push(v.x, v.y, v.z);
    }
    if (g !== geo) g.dispose();
    return this;
  }
  addBuilder(other, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const arr = other.p;
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(scale[0], scale[1], scale[2])
    );
    const v = new THREE.Vector3();
    for (let i = 0; i < arr.length; i += 3) {
      v.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(mat);
      this.p.push(v.x, v.y, v.z);
    }
    return this;
  }
  build(smooth = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (smooth) smoothNormals(g);
    else g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function smoothNormals(g) {
  const pos = g.attributes.position.array;
  const map = new Map();
  const n = new Float32Array(pos.length);
  const key = (i) => `${Math.round(pos[i] * 500)},${Math.round(pos[i + 1] * 500)},${Math.round(pos[i + 2] * 500)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 9) {
    a.set(pos[i], pos[i + 1], pos[i + 2]);
    b.set(pos[i + 3], pos[i + 4], pos[i + 5]);
    c.set(pos[i + 6], pos[i + 7], pos[i + 8]);
    b.sub(a); c.sub(a); b.cross(c);
    for (let j = 0; j < 3; j++) {
      const k = key(i + j * 3);
      let acc = map.get(k);
      if (!acc) { acc = [0, 0, 0]; map.set(k, acc); }
      acc[0] += b.x; acc[1] += b.y; acc[2] += b.z;
    }
  }
  for (let i = 0; i < pos.length; i += 3) {
    const acc = map.get(key(i));
    const l = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    n[i] = acc[0] / l; n[i + 1] = acc[1] / l; n[i + 2] = acc[2] / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
}

/* ================================================================== */
/*  Sculpting primitives                                               */
/* ================================================================== */

/**
 * Faceted loft along an arbitrary polyline.
 * sections: [{ p:[x,y,z], rx, rz?, rot?, ridge?, ridgeAngle? }]
 * Rings ascend along the path. Flat faces, jittered radii, optional
 * pointed caps. This is the workhorse for torsos, limbs, skulls, obelisks.
 */
function loftPath(b, secs, sides, rnd, o = {}) {
  const n = secs.length;
  const jitter = o.jitter ?? 0.1;
  const t0 = vnorm(vsub(secs[Math.min(1, n - 1)].p, secs[0].p));
  const ref = o.ref || (Math.abs(t0[1]) > 0.62 ? [0, 0, 1] : [0, 1, 0]);
  const rings = [];
  const frames = [];
  for (let i = 0; i < n; i++) {
    const s = secs[i];
    let t;
    if (i === 0) t = vsub(secs[1].p, secs[0].p);
    else if (i === n - 1) t = vsub(secs[n - 1].p, secs[n - 2].p);
    else t = vsub(secs[i + 1].p, secs[i - 1].p);
    t = vnorm(t);
    let n1 = vcross(t, ref);
    if (vlen(n1) < 1e-4) n1 = vcross(t, [1, 0, 0]);
    n1 = vnorm(n1);
    const n2 = vnorm(vcross(n1, t));
    frames.push({ t, n1, n2 });
    const rx = s.rx, rz = s.rz ?? s.rx;
    const rot = s.rot ?? 0;
    const ring = [];
    for (let k = 0; k < sides; k++) {
      const a = rot + (k / sides) * TAU;
      let m = 1 + (rnd() * 2 - 1) * (s.jitter ?? jitter);
      if (s.ridge) {
        let da = a - (s.ridgeAngle ?? 0);
        da = Math.atan2(Math.sin(da), Math.cos(da));
        m += s.ridge * Math.exp(-da * da * 4.5);
      }
      const c = Math.cos(a) * rx * m;
      const sn = Math.sin(a) * rz * m;
      ring.push([
        s.p[0] + n1[0] * c + n2[0] * sn,
        s.p[1] + n1[1] * c + n2[1] * sn + (rnd() - 0.5) * (s.yj ?? 0.015),
        s.p[2] + n1[2] * c + n2[2] * sn,
      ]);
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      if ((i + k) & 1) { b.tri(A[k], B[k], A[k1]); b.tri(A[k1], B[k], B[k1]); }
      else { b.tri(A[k], B[k], B[k1]); b.tri(A[k], B[k1], A[k1]); }
    }
  }
  // pointed caps
  if (o.capTop !== false) {
    const s = secs[n - 1], fr = frames[n - 1];
    const tip = vadd(s.p, vscale(fr.t, o.tipTop ?? 0.08));
    const R = rings[n - 1];
    for (let k = 0; k < sides; k++) b.tri(R[k], tip, R[(k + 1) % sides]);
  }
  if (o.capBottom !== false) {
    const s = secs[0], fr = frames[0];
    const tip = vsub(s.p, vscale(fr.t, o.tipBottom ?? 0.06));
    const R = rings[0];
    for (let k = 0; k < sides; k++) b.tri(R[k], R[(k + 1) % sides], tip);
  }
  return rings;
}

/**
 * Swept blade: a curved, tapered, 6-sided blade along a polyline.
 * `hint` is the direction of the blade's thin axis (normal).
 */
function blade(b, pts, widths, thick, hint, rnd, o = {}) {
  const n = pts.length;
  const hintN = vnorm(hint);
  const rings = [];
  const axes = [];
  const jitter = o.jitter ?? 0.06;
  for (let i = 0; i < n; i++) {
    let t;
    if (i === 0) t = vsub(pts[1], pts[0]);
    else if (i === n - 1) t = vsub(pts[n - 1], pts[n - 2]);
    else t = vsub(pts[i + 1], pts[i - 1]);
    t = vnorm(t);
    let nn = vsub(hintN, vscale(t, vdot(hintN, t)));
    if (vlen(nn) < 1e-3) nn = vcross(t, [1, 0, 0]);
    nn = vnorm(nn);
    const ss = vnorm(vcross(t, nn));
    axes.push({ t, nn, ss });
    const w = (Array.isArray(widths) ? widths[i] : widths) * (1 + (rnd() * 2 - 1) * jitter);
    const th = (Array.isArray(thick) ? thick[i] : thick) * (1 + (rnd() * 2 - 1) * jitter);
    const c = pts[i];
    const ring = [];
    const prof = [
      [1.0, 0.0], [0.46, 1.0], [-0.46, 1.0], [-1.0, 0.0], [-0.46, -1.0], [0.46, -1.0],
    ];
    for (const [u, v] of prof) {
      ring.push([
        c[0] + ss[0] * u * w + nn[0] * v * th,
        c[1] + ss[1] * u * w + nn[1] * v * th,
        c[2] + ss[2] * u * w + nn[2] * v * th,
      ]);
    }
    rings.push(ring);
  }
  const S = 6;
  for (let i = 0; i < n - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    for (let k = 0; k < S; k++) {
      const k1 = (k + 1) % S;
      if ((i + k) & 1) { b.tri(A[k], B[k], A[k1]); b.tri(A[k1], B[k], B[k1]); }
      else { b.tri(A[k], B[k], B[k1]); b.tri(A[k], B[k1], A[k1]); }
    }
  }
  // caps
  const t0 = axes[0].t;
  const start = vsub(pts[0], vscale(t0, (o.tipStart ?? 0.02)));
  for (let k = 0; k < S; k++) b.tri(rings[0][k], rings[0][(k + 1) % S], start);
  const t1 = axes[n - 1].t;
  const end = vadd(pts[n - 1], vscale(t1, (o.tipEnd ?? 0.05)));
  const R = rings[n - 1];
  for (let k = 0; k < S; k++) b.tri(R[k], end, R[(k + 1) % S]);
}

/** Jagged crystal shard between two points (slight bend, diamond-ish section). */
function crystal(b, from, to, width, thick, rnd, o = {}) {
  const dir = vsub(to, from);
  const len = vlen(dir) || 1;
  const hint = o.hint || [0, 0, 1];
  let bend = o.bend;
  if (bend === undefined) {
    let bn = vsub(hint, vscale(vnorm(dir), vdot(hint, vnorm(dir))));
    if (vlen(bn) < 1e-3) bn = [1, 0, 0];
    bn = vnorm(bn);
    bend = vscale(bn, len * (0.07 + rnd() * 0.1) * (rnd() < 0.5 ? -1 : 1));
  }
  const pts = [
    from,
    vadd(vlerp(from, to, 0.34), vscale(bend, 0.55)),
    vadd(vlerp(from, to, 0.7), vscale(bend, 0.9)),
    to,
  ];
  const widths = [width * 0.16, width, width * 0.74, width * 0.045];
  const thicks = [thick * 0.2, thick, thick * 0.72, thick * 0.04];
  blade(b, pts, widths, thicks, hint, rnd, { jitter: o.jitter ?? 0.12, tipStart: 0.0, tipEnd: 0.02 });
}

/** Rough faceted rock: jittered icosahedron. */
const _ico0 = new THREE.IcosahedronGeometry(1, 0);
function rock(b, center, sx, sy, sz, rnd, o = {}) {
  const src = _ico0.attributes.position.array;
  const rot = o.rot || [rnd() * TAU, rnd() * TAU, rnd() * TAU];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  const v = new THREE.Vector3();
  const seed = rnd() * 100;
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453;
    const f = 1 + (h - Math.floor(h) - 0.5) * (o.jitter ?? 0.42);
    v.set(x * f * sx, y * f * sy, z * f * sz).applyQuaternion(q);
    b.p.push(v.x + center[0], v.y + center[1], v.z + center[2]);
  }
}

/** Tapered ink tube along a polyline (smooth normals recommended). */
function tube(b, pts, radii, sides, rnd, o = {}) {
  const secs = pts.map((p, i) => ({
    p, rx: radii[i], rz: radii[i] * (o.flatten ?? 1), rot: i * (o.twist ?? 0),
  }));
  return loftPath(b, secs, sides, rnd, {
    jitter: o.jitter ?? 0.08, tipTop: o.tipTop ?? 0.05, tipBottom: o.tipBottom ?? 0.02,
    ref: o.ref, capTop: o.capTop !== false, capBottom: o.capBottom !== false,
  });
}

/** push a builder's triangles into another builder after transform */
function mergeInto(dst, src, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  dst.addBuilder(src, pos, rot, scale);
}

const _ico1 = new THREE.IcosahedronGeometry(1, 1);
function addBlob(b, pos, scale = [1, 1, 1], rot = [0, 0, 0]) {
  b.addGeo(_ico1, pos, rot, scale);
}

/* ================================================================== */
/*  STALKER — 追猎者 · the huntsman                                     */
/*  A hunched obsidian predator: antlered skull, torn ribcage around a */
/*  burning core, long knuckle-dragging arms with scythe claws, a      */
/*  crown of orbiting shards and ink tendrils off the back.            */
/* ================================================================== */
export const STALKER_RIG = {
  torsoPivot: [0, 1.22, 0.02],   // hips / waist pivot (rig space)
  neck: [0, 0.86, 0.22],         // torso-local
  shoulder: [0.56, 0.76, 0.04],  // torso-local (x mirrored)
  elbow: [0, -0.78, 0],
  hip: [0.27, 0.02, -0.04],      // rig space offset from torso pivot → hip y 1.24
  knee: [0, -0.58, 0],
  core: [0, 0.44, 0.42],         // torso-local → creature (0, 1.66, 0.44)
  halo: [0, 1.82, -0.2],         // creature space (root)
  headCenter: [0, 2.0, 0.55],    // rest-space hit sphere centre (with 0.24 rad torso lean)
  bodyCenter: [0, 1.15, 0],
  shadow: [0, 0.8],
};

let _stalkerGeo = null;
export function getStalkerGeometry() {
  if (_stalkerGeo) return _stalkerGeo;
  const rnd = makeRng(0x51a1c3);
  const pivot = STALKER_RIG.torsoPivot;

  /* ---------------- torso: lean, narrow-waisted, rib-forward predator ---------------- */
  const t = new Builder();
  // pelvis + waist
  loftPath(t, [
    { p: [0, 0.96, -0.02], rx: 0.2, rz: 0.18 },
    { p: [0, 1.08, 0.0], rx: 0.31, rz: 0.25 },
    { p: [0, 1.22, 0.01], rx: 0.29, rz: 0.24 },
    { p: [0, 1.38, 0.02], rx: 0.27, rz: 0.23 },
  ], 7, rnd, { jitter: 0.1, tipBottom: 0.14, tipTop: 0.02 });
  // ribcage
  loftPath(t, [
    { p: [0, 1.4, 0.03], rx: 0.28, rz: 0.24 },
    { p: [0, 1.58, 0.06], rx: 0.42, rz: 0.29, ridge: 0.28, ridgeAngle: 1.0 },
    { p: [0, 1.76, 0.08], rx: 0.5, rz: 0.32, ridge: 0.28, ridgeAngle: 1.0 },
    { p: [0, 1.92, 0.06], rx: 0.53, rz: 0.3, ridge: 0.24, ridgeAngle: 0.9 },
    { p: [0, 2.04, 0.02], rx: 0.4, rz: 0.26 },
    { p: [0, 2.12, -0.04], rx: 0.22, rz: 0.19 },
  ], 8, rnd, { jitter: 0.085, tipTop: 0.1 });
  // dorsal hump
  loftPath(t, [
    { p: [0, 1.66, -0.24], rx: 0.32, rz: 0.2 },
    { p: [0, 1.88, -0.32], rx: 0.38, rz: 0.24 },
    { p: [0, 2.06, -0.28], rx: 0.26, rz: 0.18 },
    { p: [0, 2.18, -0.22], rx: 0.1, rz: 0.1 },
  ], 6, rnd, { jitter: 0.12, tipTop: 0.12, tipBottom: 0.14 });
  // a clean row of dorsal fins (3 centre + 2 side)
  blade(t, [[0, 1.5, -0.24], [0, 1.68, -0.36], [0, 1.84, -0.44]], [0.1, 0.13, 0.02], 0.06, [0, 0.2, 1], rnd);
  blade(t, [[0, 1.76, -0.34], [0, 1.96, -0.5], [0, 2.12, -0.58]], [0.11, 0.15, 0.02], 0.065, [0, 0.2, 1], rnd);
  blade(t, [[0, 1.98, -0.32], [0, 2.22, -0.46], [0, 2.44, -0.52]], [0.1, 0.13, 0.015], 0.06, [0, 0.2, 1], rnd);
  for (const s of [-1, 1]) {
    blade(t, [[s * 0.26, 1.86, -0.26], [s * 0.4, 2.08, -0.44], [s * 0.5, 2.24, -0.54]], [0.09, 0.09, 0.014], 0.05, [s * 0.25, 0.2, 1], rnd);
  }
  // asymmetric shoulders: heavy +X pauldron, lean -X shoulder
  rock(t, [0.6, 1.92, 0.08], 0.22, 0.2, 0.26, rnd);
  crystal(t, [0.62, 2.0, 0.04], [0.86, 2.32, -0.12], 0.14, 0.095, rnd, { hint: [0, 0.25, 1] });
  crystal(t, [0.7, 1.86, 0.0], [0.98, 1.98, -0.18], 0.11, 0.08, rnd, { hint: [0, 0.4, 1] });
  rock(t, [-0.58, 1.92, 0.08], 0.18, 0.17, 0.22, rnd);
  crystal(t, [-0.62, 2.0, 0.04], [-0.82, 2.18, -0.1], 0.11, 0.08, rnd, { hint: [0, 0.25, 1] });

  // rib blades wrapping the chest, leaving a narrow vertical ember seam
  const ribDefs = [
    { pts: [[0.5, 1.93, 0.0], [0.47, 1.86, 0.24], [0.3, 1.77, 0.4], [0.08, 1.74, 0.43]], w: [0.068, 0.064, 0.052, 0.024] },
    { pts: [[0.5, 1.77, -0.02], [0.45, 1.69, 0.22], [0.28, 1.59, 0.37], [0.075, 1.56, 0.4]], w: [0.06, 0.058, 0.045, 0.02] },
    { pts: [[0.43, 1.61, -0.02], [0.39, 1.53, 0.19], [0.24, 1.45, 0.31], [0.07, 1.42, 0.34]], w: [0.05, 0.046, 0.035, 0.016] },
  ];
  for (const rd of ribDefs) {
    for (const s of [-1, 1]) blade(t, rd.pts.map(([x, y, z]) => [s * x, y, z]), rd.w, 0.038, [s * 0.3, 0.1, 1], rnd);
  }
  // fang hooks framing the seam
  for (const s of [-1, 1]) {
    crystal(t, [s * 0.115, 1.88, 0.43], [s * 0.035, 1.83, 0.5], 0.05, 0.034, rnd, { hint: [0, 0.2, 1] });
    crystal(t, [s * 0.105, 1.5, 0.4], [s * 0.035, 1.54, 0.47], 0.045, 0.03, rnd, { hint: [0, 0.2, 1] });
  }
  // collar blades
  crystal(t, [0.3, 2.02, 0.02], [0.38, 2.26, -0.08], 0.09, 0.06, rnd, { hint: [0, 0.25, 1] });
  crystal(t, [-0.28, 2.02, 0.02], [-0.34, 2.22, -0.08], 0.08, 0.055, rnd, { hint: [0, 0.25, 1] });
  crystal(t, [0, 2.08, -0.08], [0.02, 2.32, -0.22], 0.085, 0.055, rnd, { hint: [0, 0.25, 1] });
  // hanging tatters
  for (const s of [-1, 1]) blade(t, [[s * 0.19, 1.38, 0.24], [s * 0.17, 1.16, 0.29], [s * 0.12, 0.94, 0.25]], [0.055, 0.048, 0.008], 0.03, [s * 0.4, 0, 1], rnd);
  blade(t, [[0, 1.34, -0.2], [0, 1.08, -0.27], [0, 0.84, -0.22]], [0.07, 0.055, 0.008], 0.035, [0, 0, 1], rnd);
  // hip shards
  for (const s of [-1, 1]) crystal(t, [s * 0.3, 1.2, 0.04], [s * 0.48, 0.98, 0.1], 0.085, 0.06, rnd, { hint: [0, 0.25, 1] });

  const torsoGeo = t.build();
  torsoGeo.translate(-pivot[0], -pivot[1], -pivot[2]);

  /* ---------------- head (neck-local; +Z forward) ---------------- */
  const hi = new Builder();
  loftPath(hi, [
    { p: [0, 0.02, -0.24], rx: 0.13, rz: 0.12, ridge: 0.25, ridgeAngle: Math.PI / 2 },
    { p: [0, 0.04, -0.1], rx: 0.2, rz: 0.17, ridge: 0.3, ridgeAngle: Math.PI / 2 },
    { p: [0, 0.05, 0.06], rx: 0.21, rz: 0.16, ridge: 0.36, ridgeAngle: Math.PI / 2 },
    { p: [0, 0.02, 0.22], rx: 0.15, rz: 0.11, ridge: 0.22, ridgeAngle: Math.PI / 2 },
    { p: [0, -0.01, 0.36], rx: 0.085, rz: 0.07 },
    { p: [0, -0.03, 0.47], rx: 0.02, rz: 0.02 },
  ], 6, rnd, { ref: [0, 1, 0], jitter: 0.1, tipTop: 0.05, tipBottom: 0.04 });
  for (const s of [-1, 1]) {
    // split mandibles
    blade(hi, [[s * 0.12, -0.12, 0.0], [s * 0.15, -0.2, 0.2], [s * 0.09, -0.17, 0.38], [s * 0.03, -0.08, 0.52]], [0.078, 0.074, 0.052, 0.01], 0.048, [0, 0.3, 1], rnd);
    // cheek fangs
    blade(hi, [[s * 0.18, 0.02, 0.08], [s * 0.34, 0.06, -0.06], [s * 0.48, 0.18, -0.18]], [0.07, 0.055, 0.008], 0.045, [0, 0.3, 1], rnd);
    // great swept antlers
    blade(hi, [[s * 0.14, 0.12, -0.08], [s * 0.26, 0.42, -0.26], [s * 0.36, 0.74, -0.44], [s * 0.38, 1.02, -0.56]], [0.095, 0.085, 0.058, 0.008], 0.062, [0, 0.3, 1], rnd);
    // forward brow tines
    blade(hi, [[s * 0.14, 0.2, 0.06], [s * 0.29, 0.38, 0.16], [s * 0.38, 0.58, 0.26]], [0.068, 0.052, 0.008], 0.042, [0, 0.3, 1], rnd);
    // brow plates
    crystal(hi, [s * 0.1, 0.14, 0.14], [s * 0.22, 0.24, 0.08], 0.07, 0.045, rnd, { hint: [0, 0.2, 1] });
  }
  crystal(hi, [0, 0.16, 0.0], [0.02, 0.34, -0.12], 0.075, 0.048, rnd, { hint: [0, 0.2, 1] });
  const headGeo = hi.build();

  // burning eyes, nostril slits and the gullet (head-local)
  const hg = new Builder();
  for (const s of [-1, 1]) {
    addBlob(hg, [s * 0.105, 0.06, 0.2], [0.07, 0.024, 0.05], [0, s * 0.22, s * 0.34]);
    addBlob(hg, [s * 0.04, 0.0, 0.36], [0.013, 0.01, 0.03], [0, s * 0.18, 0]);
  }
  addBlob(hg, [0, -0.085, 0.28], [0.075, 0.032, 0.15], [0.12, 0, 0]);
  addBlob(hg, [0, -0.04, 0.12], [0.06, 0.038, 0.09]);
  const headGlowGeo = hg.build();

  // orbiting shard halo behind the shoulders (local around STALKER_RIG.halo)
  const hb = new Builder();
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * TAU + 0.4;
    const R = 1.26 + (rnd() - 0.5) * 0.16;
    const cx = Math.cos(a) * R, cz = Math.sin(a) * R * 0.7;
    const tx = -Math.sin(a), tz = Math.cos(a) * 0.7;
    const len = 0.15 + rnd() * 0.13;
    crystal(hb, [cx - tx * len, (rnd() - 0.5) * 0.16 - 0.04, cz - tz * len], [cx + tx * len, (rnd() - 0.5) * 0.16 + 0.08, cz + tz * len], 0.07 + rnd() * 0.04, 0.045, rnd, { hint: [0, 1, 0.2] });
  }
  const haloGeo = hb.build();

  /* ---------------- long arms + scythe claws ---------------- */
  const arm = {};
  for (const s of [-1, 1]) {
    const heavy = s > 0 ? 1.14 : 0.95;
    const u = new Builder();
    loftPath(u, [
      { p: [0, -0.78, 0.0], rx: 0.1, rz: 0.11 },
      { p: [0, -0.58, 0.0], rx: 0.135, rz: 0.145, ridge: 0.5, ridgeAngle: s * 1.57 },
      { p: [0, -0.32, -0.01], rx: 0.17, rz: 0.18, ridge: 0.55, ridgeAngle: s * 1.57 },
      { p: [0, -0.1, 0.0], rx: 0.2, rz: 0.21, ridge: 0.42, ridgeAngle: s * 1.57 },
      { p: [0, 0.08, 0.0], rx: 0.17, rz: 0.18 },
    ], 6, rnd, { jitter: 0.1, tipTop: 0.06, tipBottom: 0.04 });
    crystal(u, [0, -0.68, -0.08], [0, -0.94, -0.3], 0.07 * heavy, 0.055, rnd, { hint: [0, 0.3, 1] });
    crystal(u, [s * 0.1, -0.18, -0.02], [s * 0.28, -0.5, -0.07], 0.09 * heavy, 0.06, rnd, { hint: [0, 0.4, 1] });
    if (s > 0) crystal(u, [s * 0.11, -0.34, 0.04], [s * 0.34, -0.66, 0.02], 0.1, 0.065, rnd, { hint: [0, 0.4, 1] });

    const f = new Builder();
    loftPath(f, [
      { p: [0, -0.86, 0.24], rx: 0.075, rz: 0.08 },
      { p: [0, -0.7, 0.17], rx: 0.1, rz: 0.105 },
      { p: [0, -0.48, 0.08], rx: 0.145, rz: 0.15, ridge: 0.5, ridgeAngle: s * 0.9 },
      { p: [0, -0.24, 0.02], rx: 0.17, rz: 0.18, ridge: 0.5, ridgeAngle: s * 0.9 },
      { p: [0, -0.02, 0.0], rx: 0.125, rz: 0.135 },
    ], 6, rnd, { jitter: 0.1, tipTop: 0.04, tipBottom: 0.03 });
    blade(f, [[s * 0.1, -0.14, 0.02], [s * 0.27, -0.4, 0.06], [s * 0.23, -0.66, 0.1], [s * 0.13, -0.82, 0.16]], [0.12 * heavy, 0.13 * heavy, 0.085, 0.018], 0.05, [s * 0.6, 0, 0.8], rnd);
    rock(f, [0, -0.86, 0.22], 0.12, 0.11, 0.12, rnd);
    // long scythe claws
    blade(f, [[0, -0.86, 0.24], [0.02, -1.08, 0.32], [0.05, -1.3, 0.5], [0.04, -1.48, 0.74]], [0.082 * heavy, 0.086 * heavy, 0.062, 0.008], 0.046, [1, 0, 0], rnd);
    for (const cs of [-1, 1]) {
      blade(f, [[cs * 0.09, -0.85, 0.23], [cs * 0.17, -1.04, 0.33], [cs * 0.24, -1.2, 0.52], [cs * 0.25, -1.32, 0.74]], [0.072 * heavy, 0.072 * heavy, 0.052, 0.007], 0.04, [1, 0, 0], rnd);
    }
    blade(f, [[-s * 0.1, -0.84, 0.16], [-s * 0.22, -0.96, 0.24], [-s * 0.3, -1.06, 0.4], [-s * 0.3, -1.12, 0.56]], [0.066 * heavy, 0.058 * heavy, 0.038, 0.006], 0.038, [1, 0, 0], rnd);
    crystal(f, [s * 0.1, -0.78, 0.1], [s * 0.2, -0.96, 0.02], 0.055, 0.04, rnd, { hint: [1, 0, 0] });
    arm[s < 0 ? 'L' : 'R'] = { upper: u.build(), fore: f.build() };
  }

  /* ---------------- digitigrade legs ---------------- */
  const leg = {};
  for (const s of [-1, 1]) {
    const th = new Builder();
    loftPath(th, [
      { p: [0, -0.58, 0.0], rx: 0.1, rz: 0.115 },
      { p: [0, -0.4, 0.01], rx: 0.15, rz: 0.17, ridge: 0.38, ridgeAngle: Math.PI / 2 },
      { p: [0, -0.18, 0.01], rx: 0.205, rz: 0.225, ridge: 0.38, ridgeAngle: Math.PI / 2 },
      { p: [0, 0.05, 0.0], rx: 0.22, rz: 0.23 },
    ], 6, rnd, { jitter: 0.1, tipTop: 0.05, tipBottom: 0.05 });
    blade(th, [[0, -0.08, 0.16], [0, -0.3, 0.24], [0, -0.5, 0.18]], [0.14, 0.12, 0.02], 0.055, [0, 0.2, 1], rnd);
    crystal(th, [s * 0.18, 0.0, -0.02], [s * 0.36, -0.2, -0.12], 0.085, 0.06, rnd, { hint: [0, 0.3, 1] });

    const sh = new Builder();
    loftPath(sh, [
      { p: [0, -0.56, 0.05], rx: 0.07, rz: 0.085 },
      { p: [0, -0.44, 0.03], rx: 0.1, rz: 0.11 },
      { p: [0, -0.26, -0.02], rx: 0.12, rz: 0.14, ridge: 0.4, ridgeAngle: -Math.PI / 2 },
      { p: [0, -0.06, 0.0], rx: 0.14, rz: 0.15 },
    ], 6, rnd, { jitter: 0.1, tipTop: 0.04, tipBottom: 0.04 });
    blade(sh, [[0, -0.08, -0.1], [0, -0.3, -0.2], [0, -0.48, -0.12]], [0.085, 0.095, 0.02], 0.045, [0, 0.2, 1], rnd);
    rock(sh, [0, -0.56, 0.1], 0.12, 0.075, 0.19, rnd);
    blade(sh, [[0, -0.585, 0.2], [0, -0.62, 0.38], [0, -0.68, 0.54]], [0.085, 0.065, 0.008], 0.048, [0, 0.3, 1], rnd);
    for (const cs of [-1, 1]) {
      blade(sh, [[cs * 0.08, -0.585, 0.17], [cs * 0.13, -0.62, 0.33], [cs * 0.15, -0.67, 0.46]], [0.065, 0.05, 0.007], 0.04, [0, 0.3, 1], rnd);
    }
    blade(sh, [[0, -0.55, 0.0], [0, -0.6, -0.16]], [0.06, 0.008], 0.04, [0, 0.3, 1], rnd);
    crystal(sh, [0, 0.03, 0.13], [0, -0.1, 0.31], 0.09, 0.06, rnd, { hint: [0, 0.3, 1] });
    leg[s < 0 ? 'L' : 'R'] = { thigh: th.build(), shin: sh.build() };
  }

  /* ---------------- ink tendrils streaming off the back ---------------- */
  const ink = new Builder();
  tube(ink, [[0.22, 2.02, -0.3], [0.38, 2.2, -0.62], [0.56, 1.98, -0.92], [0.62, 1.56, -1.02], [0.66, 1.2, -0.96]], [0.06, 0.055, 0.045, 0.03, 0.006], 5, rnd);
  tube(ink, [[-0.22, 2.02, -0.3], [-0.36, 2.24, -0.6], [-0.54, 2.08, -0.9], [-0.62, 1.66, -1.04], [-0.68, 1.32, -1.0]], [0.06, 0.055, 0.045, 0.03, 0.006], 5, rnd);
  tube(ink, [[0, 2.12, -0.36], [0.06, 2.34, -0.68], [0.1, 2.16, -1.02], [0.02, 1.8, -1.12], [-0.06, 1.46, -1.06]], [0.055, 0.05, 0.04, 0.026, 0.005], 5, rnd);
  tube(ink, [[0, 1.36, -0.24], [0.08, 1.06, -0.5], [0.12, 0.7, -0.58], [0.08, 0.42, -0.54]], [0.05, 0.045, 0.032, 0.005], 4, rnd);
  tube(ink, [[-0.1, 1.34, -0.24], [-0.2, 1.04, -0.46], [-0.26, 0.72, -0.5], [-0.24, 0.46, -0.44]], [0.045, 0.04, 0.028, 0.005], 4, rnd);
  const inkGeo = ink.build(true);

  _stalkerGeo = {
    torso: torsoGeo, head: headGeo, headGlow: headGlowGeo, halo: haloGeo,
    armL: arm.L, armR: arm.R, legL: leg.L, legR: leg.R, ink: inkGeo,
  };
  return _stalkerGeo;
}

/* ================================================================== */
/*  WARDEN — 凝视者 · the Gaze                                         */
/*  A floating obsidian icon: bell-shaped shroud with a tattered skirt, */
/*  a lantern core in a cage of fangs, a tall mask whose single burning */
/*  eye is the Gaze, a shard halo, long puppet fingers, orbiting glass. */
/* ================================================================== */
export const WARDEN_RIG = {
  center: [0, 1.78, 0],
  neck: [0, 2.28, 0.06],
  eyeCenter: [0, 2.56, 0.36],
  shoulder: [0.58, 2.02, 0.08],
  elbow: [0, -0.6, 0.04],
  core: [0, 1.86, 0.47],
  haloCenter: [0, 2.56, -0.14],
  bodyCenter: [0, 1.75, 0],
  headCenter: [0, 2.5, 0.18],
  orbAnchor: [0, 0.28, 1.28],   // local to `lean` group (centred at body center)
};

let _wardenGeo = null;
export function getWardenGeometry() {
  if (_wardenGeo) return _wardenGeo;
  const rnd = makeRng(0x0A2D3E);
  const C = WARDEN_RIG.center;
  const b = new Builder();

  // bell-shaped hooded shroud
  loftPath(b, [
    { p: [0, 1.08, 0.0], rx: 0.08, rz: 0.08 },
    { p: [0, 1.22, 0.0], rx: 0.2, rz: 0.18 },
    { p: [0, 1.42, 0.0], rx: 0.34, rz: 0.27 },
    { p: [0, 1.62, 0.01], rx: 0.48, rz: 0.33 },
    { p: [0, 1.84, 0.03], rx: 0.6, rz: 0.36, ridge: 0.2, ridgeAngle: 1.2 },
    { p: [0, 2.04, 0.03], rx: 0.64, rz: 0.36, ridge: 0.22, ridgeAngle: Math.PI / 2 },
    { p: [0, 2.2, 0.02], rx: 0.52, rz: 0.3 },
    { p: [0, 2.32, 0.0], rx: 0.3, rz: 0.23 },
  ], 8, rnd, { jitter: 0.085, tipBottom: 0.12, tipTop: 0.1 });

  // two long front stoles framing the lantern
  for (const s of [-1, 1]) {
    blade(b, [[s * 0.36, 2.14, 0.28], [s * 0.3, 1.86, 0.4], [s * 0.25, 1.5, 0.35], [s * 0.2, 1.08, 0.24], [s * 0.15, 0.78, 0.16]], [0.11, 0.125, 0.11, 0.075, 0.018], 0.036, [s * 0.4, 0, 1], rnd);
  }
  // tattered robe: 5 long torn blades
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.62;
    const ca = Math.cos(a), sa = Math.sin(a);
    const drop = 0.6 + rnd() * 0.2;
    const spread = 0.46 + rnd() * 0.1;
    blade(b, [
      [ca * 0.3, 1.5, sa * 0.28],
      [ca * 0.4, 1.2, sa * 0.36],
      [ca * spread, drop + 0.22, sa * spread * 0.88],
      [ca * (spread + 0.04), drop, sa * (spread + 0.04) * 0.86],
    ], [0.13, 0.17, 0.115, 0.014], 0.042, [ca, 0.2, sa], rnd);
  }

  // slim lantern cage around a small ember core
  for (const s of [-1, 1]) {
    blade(b, [[s * 0.2, 2.1, 0.27], [s * 0.2, 1.92, 0.44], [s * 0.14, 1.72, 0.44], [s * 0.06, 1.61, 0.34]], [0.052, 0.05, 0.04, 0.016], 0.028, [0, 0, 1], rnd);
    blade(b, [[s * 0.3, 1.98, 0.26], [s * 0.32, 1.82, 0.38], [s * 0.22, 1.62, 0.36]], [0.042, 0.04, 0.012], 0.024, [0, 0, 1], rnd);
  }
  blade(b, [[0, 2.17, 0.28], [0, 2.05, 0.42], [0, 1.99, 0.48]], [0.045, 0.036, 0.008], 0.026, [0, 0, 1], rnd);
  blade(b, [[0, 1.58, 0.3], [0, 1.5, 0.42], [0, 1.44, 0.47]], [0.042, 0.032, 0.008], 0.026, [0, 0, 1], rnd);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.2;
    const ca = Math.cos(a), sa = Math.sin(a);
    crystal(b, [ca * 0.2, 1.86 + sa * 0.2, 0.43], [ca * 0.29, 1.86 + sa * 0.29, 0.49], 0.03, 0.02, rnd, { hint: [0, 0, 1] });
  }

  // modest shoulder caps, each with one swept blade
  for (const s of [-1, 1]) {
    rock(b, [s * 0.62, 2.0, 0.05], 0.21, 0.18, 0.23, rnd);
    blade(b, [[s * 0.62, 2.06, 0.0], [s * 0.86, 2.28, -0.2], [s * 1.06, 2.44, -0.42]], [0.09, 0.07, 0.012], 0.05, [0, 0.25, 1], rnd);
  }

  // tall mask frame (authored in creature space, pivoted at the neck)
  const hb = new Builder();
  const hc = [0, 2.56, 0.14];
  function vesicaRing(halfW, halfH, cy, cz, zOff, scale = 1, count = 20) {
    const ring = [];
    for (let k = 0; k < count; k++) {
      const a = (k / count) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const x = Math.sign(ca) * Math.pow(Math.abs(ca), 0.82) * halfW * scale;
      const y = Math.sign(sa) * Math.pow(Math.abs(sa), 1.65) * halfH * scale;
      ring.push([hc[0] + x, cy + y, cz + zOff + (rnd() - 0.5) * 0.02]);
    }
    return ring;
  }
  const layers = [
    { z: -0.1, s: 0.6 }, { z: -0.01, s: 0.92 }, { z: 0.09, s: 1.0 }, { z: 0.17, s: 0.82 }, { z: 0.205, s: 0.62 },
  ];
  const lrings = layers.map((l) => vesicaRing(0.35, 0.56, hc[1], hc[2], l.z, l.s));
  for (let i = 0; i < lrings.length - 1; i++) {
    const A = lrings[i], B = lrings[i + 1];
    const N = A.length;
    for (let k = 0; k < N; k++) {
      const k1 = (k + 1) % N;
      if ((i + k) & 1) { hb.tri(A[k], B[k], A[k1]); hb.tri(A[k1], B[k], B[k1]); }
      else { hb.tri(A[k], B[k], B[k1]); hb.tri(A[k], B[k1], A[k1]); }
    }
  }
  for (let k = 1; k < lrings[0].length - 1; k++) hb.tri(lrings[0][0], lrings[0][k + 1], lrings[0][k]);

  // crown: a single tall spine and two swept horns
  crystal(hb, [0, 3.2, 0.04], [0.02, 3.72, -0.22], 0.08, 0.055, rnd, { hint: [0, 0.2, 1] });
  for (const s of [-1, 1]) {
    blade(hb, [[s * 0.16, 3.14, 0.04], [s * 0.36, 3.46, -0.22], [s * 0.56, 3.84, -0.42]], [0.085, 0.062, 0.01], 0.048, [0, 0.25, 1], rnd);
    // cheek fangs sweeping down
    blade(hb, [[s * 0.24, 2.32, 0.06], [s * 0.4, 2.06, -0.02], [s * 0.48, 1.82, 0.0]], [0.08, 0.064, 0.01], 0.048, [0, 0.2, 1], rnd);
  }
  // dark socket plate behind the eye
  addBlob(hb, [0, 2.56, 0.19], [0.32, 0.5, 0.06]);

  const neck = WARDEN_RIG.neck;
  const headGeo = hb.build();
  headGeo.translate(-neck[0], -neck[1], -neck[2]);

  // halo ring around WARDEN_RIG.haloCenter (slim shards)
  const hr = new Builder();
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * TAU + 0.2;
    const R = 0.94 + (rnd() - 0.5) * 0.05;
    const x = Math.cos(a) * R, y = Math.sin(a) * R;
    const tx = -Math.sin(a), ty = Math.cos(a);
    const len = 0.12 + rnd() * 0.08;
    crystal(hr, [x - tx * len, y - ty * len, (rnd() - 0.5) * 0.07], [x + tx * len, y + ty * len, (rnd() - 0.5) * 0.07], 0.055 + rnd() * 0.03, 0.04, rnd, { hint: [0, 0, 1] });
  }
  const haloGeo = hr.build();

  // one orbit ring of shards around the body (centred on body centre)
  const ob = new Builder();
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.3;
    const R = 1.06;
    const x = Math.cos(a) * R, z = Math.sin(a) * R * 0.88;
    const yy = 1.56 + z * 0.45;
    const tx = -Math.sin(a), tz = Math.cos(a) * 0.88;
    crystal(ob, [x - tx * 0.15, yy, z - tz * 0.15], [x + tx * 0.15, yy + 0.05, z + tz * 0.15], 0.075 + rnd() * 0.035, 0.045, rnd, { hint: [0, 1, 0.3] });
  }
  const orbitGeo = ob.build();
  orbitGeo.translate(-C[0], -C[1], -C[2]);

  // body geometry pivoted at body centre
  const bodyGeo = b.build();
  bodyGeo.translate(-C[0], -C[1], -C[2]);

  // small core glow (body-centre local)
  const cg = new Builder();
  addBlob(cg, [0, 1.86 - C[1], 0.455 - C[2]], [0.075, 0.09, 0.07]);
  addBlob(cg, [0, 1.86 - C[1], 0.5 - C[2]], [0.036, 0.05, 0.024]);
  const coreGlowGeo = cg.build();

  // long puppet arms
  const arm = {};
  for (const s of [-1, 1]) {
    const u = new Builder();
    loftPath(u, [
      { p: [0, -0.6, 0.0], rx: 0.07, rz: 0.076 },
      { p: [0, -0.42, 0.0], rx: 0.085, rz: 0.092, ridge: 0.32, ridgeAngle: s * 1.1 },
      { p: [0, -0.22, -0.01], rx: 0.1, rz: 0.108, ridge: 0.36, ridgeAngle: s * 1.1 },
      { p: [0, -0.06, 0.0], rx: 0.115, rz: 0.125 },
    ], 6, rnd, { jitter: 0.1, tipTop: 0.05, tipBottom: 0.04 });
    crystal(u, [s * 0.06, 0.02, -0.02], [s * 0.24, 0.22, -0.1], 0.08, 0.055, rnd, { hint: [0, 0.25, 1] });
    crystal(u, [0, -0.54, -0.05], [0, -0.76, -0.24], 0.055, 0.04, rnd, { hint: [0, 0.25, 1] });

    const f = new Builder();
    loftPath(f, [
      { p: [0, -0.66, 0.24], rx: 0.058, rz: 0.06 },
      { p: [0, -0.56, 0.2], rx: 0.066, rz: 0.07 },
      { p: [0, -0.36, 0.12], rx: 0.08, rz: 0.082, ridge: 0.28, ridgeAngle: s * 1.0 },
      { p: [0, -0.16, 0.05], rx: 0.088, rz: 0.092, ridge: 0.28, ridgeAngle: s * 1.0 },
      { p: [0, -0.02, 0.0], rx: 0.072, rz: 0.078 },
    ], 6, rnd, { jitter: 0.09, tipTop: 0.03, tipBottom: 0.03 });
    rock(f, [0, -0.72, 0.27], 0.1, 0.1, 0.065, rnd);
    const fingers = [
      [[0.06, -0.77, 0.3], [0.09, -0.93, 0.38], [0.1, -1.07, 0.53], [0.08, -1.14, 0.66]],
      [[0.015, -0.78, 0.32], [0.03, -0.97, 0.42], [0.03, -1.12, 0.59], [0.02, -1.19, 0.74]],
      [[-0.035, -0.78, 0.32], [-0.055, -0.95, 0.42], [-0.075, -1.08, 0.57], [-0.085, -1.13, 0.7]],
      [[-0.085, -0.76, 0.29], [-0.125, -0.89, 0.37], [-0.175, -1.0, 0.49], [-0.195, -1.05, 0.6]],
      [[0.09, -0.68, 0.25], [0.19, -0.76, 0.35], [0.25, -0.87, 0.49], [0.26, -0.92, 0.56]],
    ];
    for (const fi of fingers) blade(f, fi, [0.034, 0.033, 0.025, 0.005], 0.026, [1, 0, 0], rnd);
    arm[s < 0 ? 'L' : 'R'] = { upper: u.build(), fore: f.build() };
  }

  // ink tendrils under the robe + two trailing ribbons (creature space, smooth)
  const ink = new Builder();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.5;
    const ca = Math.cos(a), sa = Math.sin(a);
    const R = 0.2 + rnd() * 0.14;
    const x0 = ca * R, z0 = sa * R;
    const ox = ca * (0.28 + rnd() * 0.2), oz = sa * (0.28 + rnd() * 0.2);
    const endY = 0.42 + rnd() * 0.28;
    tube(ink, [
      [x0, 1.16, z0],
      [x0 + ox * 0.5 + (rnd() - 0.5) * 0.12, 0.94, z0 + oz * 0.5],
      [x0 + ox * 0.9, 0.68, z0 + oz * 0.9],
      [x0 + ox * 1.05 + (rnd() - 0.5) * 0.18, endY, z0 + oz * 1.05],
    ], [0.05, 0.045, 0.032, 0.006], 5, rnd);
  }
  for (const s of [-1, 1]) {
    tube(ink, [[s * 0.38, 2.06, -0.16], [s * 0.58, 1.66, -0.5], [s * 0.7, 1.14, -0.8], [s * 0.66, 0.66, -0.94], [s * 0.56, 0.36, -0.98]], [0.062, 0.082, 0.072, 0.048, 0.008], 5, rnd, { flatten: 0.4 });
    tube(ink, [[s * 0.22, 2.14, -0.28], [s * 0.4, 1.96, -0.66], [s * 0.42, 1.5, -0.94], [s * 0.3, 1.02, -1.02]], [0.044, 0.05, 0.035, 0.006], 5, rnd, { flatten: 0.45 });
  }
  const inkGeo = ink.build(true);
  inkGeo.translate(-C[0], -C[1], -C[2]);

  _wardenGeo = {
    body: bodyGeo, head: headGeo, halo: haloGeo, orbit: orbitGeo, coreGlow: coreGlowGeo,
    armL: arm.L, armR: arm.R, ink: inkGeo,
  };
  return _wardenGeo;
}

/* ================================================================== */
/*  BOSS — 遗忘之核 / THE ERASER                                        */
/*  A floating black eraser-obelisk: twin jaw monoliths clasping a      */
/*  molten core, a brow with two burning slit eyes, a crown of shards,  */
/*  a broken halo, colossal arms with four-fingered talons, roots of    */
/*  ink reaching the ground, a rune circle and a pool of tar below.     */
/* ================================================================== */
export const BOSS_RIG = {
  bodyCenter: [0, 0.7, 0],
  core: [0, 0.75, 2.05],        // visual sphere centre (local to root)
  coreHit: [0, 0.75, 2.15],     // hit sphere centre local (world: y 8.25, z -24.85)
  shoulder: [2.85, 2.5, 0.35],  // x mirrored
  elbow: [0, -2.4, 0],
  haloCenter: [0, 2.5, -1.0],
  haloR: 4.35,
  groundY: -7.5,                // local y of the world floor when root is at (0, 7.5, -27)
  shadowR: 5.2,
};

let _bossGeo = null;
export function getBossGeometry() {
  if (_bossGeo) return _bossGeo;
  const rnd = makeRng(0xE4A5E4);
  const b = new Builder();

  /* ---- back monolith spine ---- */
  loftPath(b, [
    { p: [0, -4.0, -0.1], rx: 0.12, rz: 0.12 },
    { p: [0, -3.2, -0.18], rx: 0.95, rz: 0.62 },
    { p: [0, -1.8, -0.22], rx: 1.9, rz: 1.05 },
    { p: [0, -0.2, -0.26], rx: 2.35, rz: 1.3 },
    { p: [0, 1.4, -0.2], rx: 2.3, rz: 1.25 },
    { p: [0, 2.9, -0.15], rx: 1.85, rz: 1.0 },
    { p: [0, 4.1, -0.05], rx: 1.15, rz: 0.72 },
    { p: [0, 4.9, 0.0], rx: 0.42, rz: 0.36 },
  ], 7, rnd, { jitter: 0.12, tipTop: 0.5, tipBottom: 0.6 });

  /* ---- twin jaw monoliths clasping the core ---- */
  for (const s of [-1, 1]) {
    loftPath(b, [
      { p: [s * 0.55, -3.4, 0.35], rx: 0.32, rz: 0.5 },
      { p: [s * 1.05, -2.5, 0.8], rx: 0.62, rz: 0.72 },
      { p: [s * 1.6, -1.2, 1.15], rx: 0.82, rz: 0.82, ridge: 0.3, ridgeAngle: s * 0.5 },
      { p: [s * 1.95, 0.3, 1.2], rx: 0.9, rz: 0.86, ridge: 0.28, ridgeAngle: s * 0.5 },
      { p: [s * 1.85, 1.8, 1.05], rx: 0.8, rz: 0.76 },
      { p: [s * 1.5, 3.0, 0.78], rx: 0.62, rz: 0.62 },
      { p: [s * 1.0, 4.0, 0.5], rx: 0.44, rz: 0.45 },
      { p: [s * 0.6, 4.8, 0.36], rx: 0.27, rz: 0.28 },
      { p: [s * 0.38, 5.35, 0.3], rx: 0.08, rz: 0.1 },
    ], 6, rnd, { jitter: 0.1, tipTop: 0.35, tipBottom: 0.4 });

    // outer jags on the jaws
    crystal(b, [s * 2.55, 0.8, 0.7], [s * 3.5, 1.3, 0.2], 0.38, 0.26, rnd, { hint: [0, 0.3, 1] });
    crystal(b, [s * 2.35, -0.7, 0.85], [s * 3.3, -1.4, 0.45], 0.34, 0.24, rnd, { hint: [0, 0.3, 1] });
    crystal(b, [s * 2.15, 2.1, 0.6], [s * 2.9, 2.7, 0.0], 0.32, 0.22, rnd, { hint: [0, 0.3, 1] });
    crystal(b, [s * 1.6, -2.3, 0.9], [s * 2.2, -3.1, 0.4], 0.34, 0.24, rnd, { hint: [0, 0.3, 1] });

    // fangs curling around the core (leave the centre exposed)
    blade(b, [[s * 1.55, 2.25, 1.75], [s * 1.15, 2.18, 2.35], [s * 0.56, 2.02, 2.64]], [0.4, 0.3, 0.06], 0.3, [0, 0.2, 1], rnd);
    blade(b, [[s * 1.5, -1.15, 1.68], [s * 1.02, -0.92, 2.3], [s * 0.5, -0.5, 2.56]], [0.38, 0.28, 0.055], 0.28, [0, 0.2, 1], rnd);
    blade(b, [[s * 2.0, 0.1, 1.5], [s * 1.75, 0.2, 2.2], [s * 1.35, 0.25, 2.66]], [0.36, 0.26, 0.05], 0.26, [0, 0.2, 1], rnd);
  }

  /* ---- brow / mask plate above the cavity ---- */
  loftPath(b, [
    { p: [0, 2.35, 0.9], rx: 1.45, rz: 0.5 },
    { p: [0, 2.72, 1.0], rx: 1.75, rz: 0.7, ridge: 0.25, ridgeAngle: Math.PI / 2 },
    { p: [0, 3.25, 0.98], rx: 1.68, rz: 0.72, ridge: 0.22, ridgeAngle: Math.PI / 2 },
    { p: [0, 3.85, 0.75], rx: 1.22, rz: 0.6 },
    { p: [0, 4.32, 0.46], rx: 0.7, rz: 0.42 },
  ], 6, rnd, { jitter: 0.1, tipTop: 0.35, tipBottom: 0.2 });
  for (const s of [-1, 1]) {
    // brow horns sweeping out
    blade(b, [[s * 0.68, 3.42, 1.55], [s * 1.45, 3.66, 1.5], [s * 2.08, 4.08, 1.02]], [0.24, 0.18, 0.02], 0.14, [0, 0.25, 1], rnd);
    // cheek shelves from brow to prong
    blade(b, [[s * 1.5, 2.5, 1.2], [s * 1.9, 2.72, 1.48], [s * 2.25, 2.58, 1.36]], [0.24, 0.2, 0.03], 0.15, [0, 0.25, 1], rnd);
  }
  // central crest
  blade(b, [[0.02, 4.0, 1.15], [0.08, 5.2, 0.72], [0.22, 6.3, 0.05]], [0.32, 0.24, 0.02], 0.16, [0, 0.25, 1], rnd);

  /* ---- crown shards ---- */
  blade(b, [[0.05, 4.6, 0.2], [0.25, 6.0, 0.0], [0.45, 7.15, -0.35]], [0.44, 0.3, 0.02], 0.22, [0, 0.2, 1], rnd);
  for (const s of [-1, 1]) {
    blade(b, [[s * 0.65, 4.7, 0.1], [s * 1.0, 6.0, -0.15], [s * 1.35, 6.95, -0.45]], [0.36, 0.25, 0.02], 0.18, [0, 0.2, 1], rnd);
    blade(b, [[s * 1.45, 4.5, 0.0], [s * 2.0, 5.5, -0.2], [s * 2.5, 6.25, -0.55]], [0.32, 0.2, 0.02], 0.16, [0, 0.2, 1], rnd);
    blade(b, [[s * 2.35, 3.8, 0.3], [s * 2.9, 4.5, 0.0], [s * 3.3, 5.0, -0.35]], [0.26, 0.17, 0.02], 0.14, [0, 0.2, 1], rnd);
  }

  /* ---- shoulders ---- */
  for (const s of [-1, 1]) {
    rock(b, [s * 2.75, 2.6, 0.2], 0.95, 0.9, 1.0, rnd, { jitter: 0.38 });
    blade(b, [[s * 2.5, 2.95, 0.1], [s * 3.5, 3.6, -0.2], [s * 4.45, 4.25, -0.5]], [0.36, 0.23, 0.02], 0.2, [0, 0.25, 1], rnd);
    blade(b, [[s * 3.0, 2.5, 0.2], [s * 4.15, 2.72, 0.0], [s * 4.95, 3.02, -0.3]], [0.32, 0.19, 0.02], 0.17, [0, 0.25, 1], rnd);
    blade(b, [[s * 2.9, 3.1, 0.3], [s * 3.6, 3.5, 0.55], [s * 4.0, 3.95, 0.35]], [0.28, 0.17, 0.02], 0.15, [0, 0.25, 1], rnd);
  }

  /* ---- lower spikes below the obelisk ---- */
  blade(b, [[0, -2.9, 0.1], [0.06, -4.0, -0.2], [0.12, -5.0, -0.5]], [0.42, 0.28, 0.02], 0.2, [0, 0.2, 1], rnd);
  for (const s of [-1, 1]) {
    blade(b, [[s * 0.8, -2.8, 0.1], [s * 1.3, -3.7, -0.1], [s * 1.6, -4.6, -0.4]], [0.32, 0.22, 0.02], 0.16, [0, 0.2, 1], rnd);
  }

  const bodyGeo = b.build();

  /* ---- body glow: slit eyes + fissures ---- */
  const bg = new Builder();
  const eyeDefs = [
    { p: [-0.82, 3.16, 1.66], s: [0.52, 0.105, 0.12], r: [0, 0.1, -0.26] },
    { p: [0.82, 3.16, 1.66], s: [0.52, 0.105, 0.12], r: [0, -0.1, 0.26] },
  ];
  for (const e of eyeDefs) addBlob(bg, e.p, e.s, e.r);
  // central brow fissure
  addBlob(bg, [0, 3.18, 1.7], [0.055, 0.62, 0.09], [0.06, 0, 0]);
  addBlob(bg, [0, 2.55, 1.62], [0.05, 0.26, 0.08]);
  // glowing rim seams inside the jaw prongs
  for (const s of [-1, 1]) {
    addBlob(bg, [s * 1.1, 0.9, 2.1], [0.06, 1.1, 0.09], [0, 0, s * 0.06]);
    addBlob(bg, [s * 1.08, -0.8, 2.02], [0.055, 0.7, 0.08], [0, 0, s * 0.05]);
    addBlob(bg, [s * 0.6, 4.1, 1.1], [0.045, 0.5, 0.08], [0, 0, s * 0.3]);
  }
  const bodyGlowGeo = bg.build();

  /* ---- colossal arms ---- */
  const arm = {};
  for (const s of [-1, 1]) {
    const u = new Builder();
    loftPath(u, [
      { p: [0, -2.4, 0.0], rx: 0.42, rz: 0.44 },
      { p: [0, -1.8, 0.0], rx: 0.5, rz: 0.52, ridge: 0.35, ridgeAngle: s * Math.PI * 0.5 },
      { p: [0, -1.1, 0.02], rx: 0.58, rz: 0.6, ridge: 0.36, ridgeAngle: s * Math.PI * 0.5 },
      { p: [0, -0.4, 0.0], rx: 0.66, rz: 0.68, ridge: 0.32, ridgeAngle: s * Math.PI * 0.5 },
      { p: [0, 0.25, 0.0], rx: 0.56, rz: 0.58 },
    ], 6, rnd, { jitter: 0.11, tipTop: 0.4, tipBottom: 0.25 });
    blade(u, [[s * 0.32, -0.4, -0.1], [s * 0.98, -1.0, 0.02], [s * 1.2, -1.9, -0.04]], [0.34, 0.3, 0.04], 0.2, [0, 0.2, 1], rnd);
    blade(u, [[s * 0.3, -1.5, -0.2], [s * 0.82, -2.0, -0.2], [s * 0.98, -2.6, -0.12]], [0.28, 0.22, 0.03], 0.16, [0, 0.2, 1], rnd);
    blade(u, [[0, -2.2, -0.36], [0, -2.9, -0.95], [0.1, -3.4, -1.25]], [0.34, 0.24, 0.025], 0.18, [0, 0.25, 1], rnd);

    const f = new Builder();
    loftPath(f, [
      { p: [0, -2.55, 0.08], rx: 0.3, rz: 0.34 },
      { p: [0, -2.2, 0.04], rx: 0.38, rz: 0.4 },
      { p: [0, -1.5, 0.0], rx: 0.46, rz: 0.48, ridge: 0.4, ridgeAngle: s * Math.PI * 0.5 },
      { p: [0, -0.7, 0.0], rx: 0.5, rz: 0.52, ridge: 0.38, ridgeAngle: s * Math.PI * 0.5 },
      { p: [0, -0.05, 0.0], rx: 0.42, rz: 0.44 },
    ], 6, rnd, { jitter: 0.11, tipTop: 0.3, tipBottom: 0.25 });
    blade(f, [[s * 0.3, -0.35, -0.1], [s * 0.85, -1.0, -0.15], [s * 0.95, -1.85, -0.25]], [0.32, 0.27, 0.035], 0.18, [0, 0.2, 1], rnd);
    blade(f, [[-s * 0.32, -0.5, 0.1], [-s * 0.72, -1.2, 0.4], [-s * 0.8, -1.9, 0.6]], [0.26, 0.2, 0.03], 0.15, [0, 0.2, 1], rnd);
    rock(f, [0, -2.62, 0.08], 0.52, 0.42, 0.5, rnd, { jitter: 0.35 });

    // four-fingered talons
    const fingers = [
      { pts: [[s * 0.32, -2.86, 0.14], [s * 0.42, -3.28, 0.4], [s * 0.5, -3.68, 0.68], [s * 0.52, -3.98, 1.02]], w: [0.18, 0.17, 0.12, 0.02] },
      { pts: [[s * 0.1, -2.92, 0.18], [s * 0.12, -3.42, 0.46], [s * 0.14, -3.88, 0.78], [s * 0.14, -4.22, 1.16]], w: [0.2, 0.18, 0.12, 0.02] },
      { pts: [[-s * 0.14, -2.9, 0.16], [-s * 0.2, -3.34, 0.42], [-s * 0.26, -3.74, 0.68], [-s * 0.28, -4.04, 1.02]], w: [0.18, 0.17, 0.12, 0.02] },
      { pts: [[-s * 0.36, -2.72, 0.12], [-s * 0.56, -3.02, 0.36], [-s * 0.68, -3.32, 0.64], [-s * 0.7, -3.52, 0.86]], w: [0.16, 0.14, 0.1, 0.018] },
      { pts: [[s * 0.5, -2.62, 0.2], [s * 0.86, -2.9, 0.5], [s * 1.02, -3.24, 0.86], [s * 1.04, -3.46, 1.04]], w: [0.16, 0.14, 0.1, 0.018] },
    ];
    for (const fi of fingers) blade(f, fi.pts, fi.w, 0.11, [1, 0, 0], rnd);
    arm[s < 0 ? 'L' : 'R'] = { upper: u.build(), fore: f.build() };
  }

  /* ---- halo rings (local around haloCenter) ---- */
  const halo = new Builder();
  const R = BOSS_RIG.haloR;
  for (let k = 0; k < 15; k++) {
    const a = (k / 15) * TAU + 0.15;
    const gap = (k === 4 || k === 11) ? 0.35 : 1;
    const cx = Math.cos(a) * R, cy = Math.sin(a) * R;
    const tx = -Math.sin(a), ty = Math.cos(a);
    const len = 0.34 + rnd() * 0.22;
    crystal(halo, [cx - tx * len * gap, cy - ty * len * gap, (rnd() - 0.5) * 0.3], [cx + tx * len * gap, cy + ty * len * gap, (rnd() - 0.5) * 0.3], 0.26 + rnd() * 0.12, 0.14, rnd, { hint: [0, 0, 1] });
  }
  const haloGeo = halo.build();
  // inner halo ring
  const halo2 = new Builder();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU + 0.5;
    const Rr = 2.85;
    const cx = Math.cos(a) * Rr, cy = Math.sin(a) * Rr;
    const tx = -Math.sin(a), ty = Math.cos(a);
    const len = 0.3 + rnd() * 0.18;
    crystal(halo2, [cx - tx * len, cy - ty * len, (rnd() - 0.5) * 0.25], [cx + tx * len, cy + ty * len, (rnd() - 0.5) * 0.25], 0.2 + rnd() * 0.09, 0.11, rnd, { hint: [0, 0, 1] });
  }
  const halo2Geo = halo2.build();

  /* ---- roots / ink tendrils (root-space, down to ground) ---- */
  const ink = new Builder();
  const rootDefs = [
    { top: [0.9, -2.7, 0.2], mid: [1.9, -4.6, 0.6], bot: [2.7, -7.42, 1.2], r: [0.36, 0.28, 0.18, 0.06] },
    { top: [-0.9, -2.7, 0.2], mid: [-1.9, -4.6, 0.6], bot: [-2.7, -7.42, 1.2], r: [0.36, 0.28, 0.18, 0.06] },
    { top: [1.6, -2.4, -0.4], mid: [2.8, -4.8, -1.0], bot: [3.5, -7.42, -1.6], r: [0.3, 0.24, 0.15, 0.05] },
    { top: [-1.6, -2.4, -0.4], mid: [-2.8, -4.8, -1.0], bot: [-3.5, -7.42, -1.6], r: [0.3, 0.24, 0.15, 0.05] },
    { top: [0.2, -3.0, -0.5], mid: [0.5, -5.2, -1.6], bot: [0.6, -7.42, -2.4], r: [0.34, 0.26, 0.16, 0.05] },
    { top: [0.0, -2.9, 0.4], mid: [0.1, -5.0, 1.4], bot: [0.2, -7.42, 2.3], r: [0.3, 0.22, 0.13, 0.045] },
    { top: [1.2, -2.2, 1.0], mid: [2.2, -4.4, 1.8], bot: [2.9, -6.6, 2.4], r: [0.22, 0.18, 0.1, 0.03] },
    { top: [-1.2, -2.2, 1.0], mid: [-2.2, -4.4, 1.8], bot: [-2.9, -6.6, 2.4], r: [0.22, 0.18, 0.1, 0.03] },
    { top: [0.5, -2.0, -0.9], mid: [0.9, -3.8, -2.0], bot: [1.2, -5.6, -3.0], r: [0.2, 0.16, 0.09, 0.025] },
    { top: [-0.5, -2.0, -0.9], mid: [-0.9, -3.8, -2.0], bot: [-1.2, -5.6, -3.0], r: [0.2, 0.16, 0.09, 0.025] },
  ];
  for (const rd of rootDefs) {
    tube(ink, [
      rd.top,
      vlerp(rd.top, rd.mid, 0.6),
      rd.mid,
      vlerp(rd.mid, rd.bot, 0.6),
      rd.bot,
    ], [rd.r[0], rd.r[1], rd.r[2], rd.r[1] * 0.8, rd.r[3]], 5, rnd, { tipTop: 0.02, tipBottom: 0.02 });
  }
  // thin dangling strands from the jaw / back
  for (let k = 0; k < 6; k++) {
    const s = k % 2 ? 1 : -1;
    const x = s * (1.2 + rnd() * 1.5), z = -0.8 - rnd() * 0.8;
    const y0 = -1.6 - rnd() * 1.2;
    tube(ink, [[x, y0, z], [x + s * 0.2, y0 - 0.9, z - 0.3], [x + s * 0.35, y0 - 1.8, z - 0.45], [x + s * 0.3, y0 - 2.7, z - 0.4]], [0.11, 0.09, 0.06, 0.008], 5, rnd);
  }
  const inkGeo = ink.build(true);

  _bossGeo = {
    body: bodyGeo, bodyGlow: bodyGlowGeo, armL: arm.L, armR: arm.R,
    halo: haloGeo, halo2: halo2Geo, ink: inkGeo,
  };
  return _bossGeo;
}

/* ================================================================== */
/*  Shared effect geometries (cached)                                  */
/* ================================================================== */
let _shared = null;
export function getSharedGeometry() {
  if (_shared) return _shared;
  const rnd = makeRng(0xBADF00D);
  // debris shard: a small jagged crystal centred at origin, longest along Y
  const db = new Builder();
  crystal(db, [0, -0.5, 0], [0, 0.5, 0], 0.24, 0.16, rnd, { bend: [0.05, 0, 0.04], hint: [0, 0, 1] });
  const debris = db.build();

  // orb cage: 4 thin shards orbiting a small sphere
  const cb = new Builder();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.3;
    const x = Math.cos(a) * 0.36, z = Math.sin(a) * 0.36;
    const tx = -Math.sin(a), tz = Math.cos(a);
    crystal(cb, [x - tx * 0.2, -0.2 + (k % 2) * 0.12, z - tz * 0.2], [x + tx * 0.2, 0.22 - (k % 2) * 0.1, z + tz * 0.2], 0.075, 0.05, rnd, { hint: [0, 0.3, 1] });
  }
  const orbCage = cb.build();

  // eruption spikes: a ring of obsidian fangs bursting from one point
  const eb = new Builder();
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * TAU + 0.2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const R = 0.45 + rnd() * 0.5;
    const h = 1.0 + rnd() * 1.5;
    const tip = [ca * R * 1.6, h, sa * R * 1.6];
    crystal(eb, [ca * R * 0.34, 0.0, sa * R * 0.34], tip, 0.28 + rnd() * 0.16, 0.18, rnd, { bend: [ca * 0.2, 0.1, sa * 0.2], hint: [0, 0.2, 1] });
  }
  crystal(eb, [0, 0, 0], [0.2, 2.9, -0.1], 0.4, 0.26, rnd, { hint: [0, 0, 1] });
  crystal(eb, [0.2, 0, 0.2], [-0.3, 2.4, 0.9], 0.34, 0.2, rnd, { hint: [0, 0.2, 1] });
  const spikes = eb.build();

  // portal plane: unit plane, UV 0..1
  const plane = new THREE.PlaneGeometry(1, 1, 1, 1);
  // flame column: open cylinder, base at y=0, height 1, radius 1
  const flame = new THREE.CylinderGeometry(0.25, 1.0, 1.0, 18, 8, true);
  flame.translate(0, 0.5, 0);
  // torus for halo ember rings
  const torus = new THREE.TorusGeometry(1, 0.011, 5, 72);
  const sphere = new THREE.IcosahedronGeometry(1, 2);

  _shared = { debris, orbCage, spikes, plane, flame, torus, sphere };
  return _shared;
}

/* ================================================================== */
/*  Disposal                                                           */
/* ================================================================== */
export function disposeEnemyGeometry() {
  const dispose = (g) => g && g.dispose && g.dispose();
  if (_stalkerGeo) {
    dispose(_stalkerGeo.torso); dispose(_stalkerGeo.head); dispose(_stalkerGeo.headGlow); dispose(_stalkerGeo.crown); dispose(_stalkerGeo.halo);
    dispose(_stalkerGeo.armL.upper); dispose(_stalkerGeo.armL.fore); dispose(_stalkerGeo.armR.upper); dispose(_stalkerGeo.armR.fore);
    dispose(_stalkerGeo.legL.thigh); dispose(_stalkerGeo.legL.shin); dispose(_stalkerGeo.legR.thigh); dispose(_stalkerGeo.legR.shin);
    dispose(_stalkerGeo.ink);
    _stalkerGeo = null;
  }
  if (_wardenGeo) {
    dispose(_wardenGeo.body); dispose(_wardenGeo.head); dispose(_wardenGeo.halo); dispose(_wardenGeo.orbit); dispose(_wardenGeo.coreGlow);
    dispose(_wardenGeo.armL.upper); dispose(_wardenGeo.armL.fore); dispose(_wardenGeo.armR.upper); dispose(_wardenGeo.armR.fore);
    dispose(_wardenGeo.ink);
    _wardenGeo = null;
  }
  if (_bossGeo) {
    dispose(_bossGeo.body); dispose(_bossGeo.bodyGlow); dispose(_bossGeo.armL.upper); dispose(_bossGeo.armL.fore); dispose(_bossGeo.armR.upper); dispose(_bossGeo.armR.fore);
    dispose(_bossGeo.halo); dispose(_bossGeo.halo2); dispose(_bossGeo.ink);
    _bossGeo = null;
  }
  if (_shared) {
    dispose(_shared.debris); dispose(_shared.orbCage); dispose(_shared.spikes); dispose(_shared.plane); dispose(_shared.flame); dispose(_shared.torus); dispose(_shared.sphere);
    _shared = null;
  }
  dispose(_ico0); dispose(_ico1);
}

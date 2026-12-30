/**
 * Small modelling and texture-baking kit for scripts/assets/build-props.mjs.
 *
 * Geometry is built as "charts" (vertices with position, normal and a 2D surface coordinate in metres). The charts
 * are shelf-packed into one atlas; every texel then knows its world position, normal and ambient occlusion (ray
 * cast against the whole model plus the ground), and a paint function turns that into albedo, ORM and a height
 * whose gradient becomes the normal map. Everything is seeded: the same input gives the same bytes.
 */
import path from 'node:path';
import * as THREE from 'three';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const rgb = (hex) => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash3 = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  const at = (i, j, k) => hash3(ix + i, iy + j, iz + k);
  return l(l(l(at(0, 0, 0), at(1, 0, 0), u), l(at(0, 1, 0), at(1, 1, 0), u), v), l(l(at(0, 0, 1), at(1, 0, 1), u), l(at(0, 1, 1), at(1, 1, 1), u), v), w);
}
export const fbm = (x, y, z) => 0.55 * noise(x, y, z) + 0.3 * noise(x * 2.1 + 17, y * 2.1, z * 2.1) + 0.15 * noise(x * 4.7, y * 4.7 + 31, z * 4.7);

// ------------------------------------------------------------------ charts
/** chart = { pos: Vector3[], nrm: Vector3[], st: [s,t][] (metres), tri: [a,b,c,edge][], mat, density, share? } */
const chart = (mat, density = 1) => ({ pos: [], nrm: [], st: [], tri: [], mat, density });
const vert = (c, p, n, s, t) => {
  c.pos.push(p);
  c.nrm.push(n);
  c.st.push([s, t]);
  return c.pos.length - 1;
};
const tri = (c, a, b, d, edge = 0) => {
  const [A, B, C] = [c.pos[a], c.pos[b], c.pos[d]];
  const g = B.clone().sub(A).cross(C.clone().sub(A));
  if (g.lengthSq() < 1e-14) return;
  const n = c.nrm[a].clone().add(c.nrm[b]).add(c.nrm[d]);
  c.tri.push(g.dot(n) < 0 ? [a, d, b, edge] : [a, b, d, edge]);
};
const quad = (c, a, b, d, e, edge = 0) => {
  tri(c, a, b, d, edge);
  tri(c, a, d, e, edge);
};

/** Box with a one-segment bevel whose smooth normals give rounded-looking edges. 44 triangles. */
export function box(w, h, d, mat, bevel = 0.012, density = 1) {
  if (!bevel) {
    // plain 12-triangle box for faces that are mostly hidden
    return box(w, h, d, mat, 1e-4, density).map((c) => ({ ...c, tri: c.tri.filter((t) => !t[3]) }));
  }
  const half = [w / 2, h / 2, d / 2];
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  const faces = [];
  for (const axis of [0, 1, 2])
    for (const sign of [-1, 1]) {
      const c = chart(mat, density);
      const [u, v] = [[2, 1], [0, 2], [0, 1]][axis];
      const n = V().setComponent(axis, sign);
      const at = (su, sv) => V().setComponent(axis, sign * half[axis]).setComponent(u, su * (half[u] - b)).setComponent(v, sv * (half[v] - b));
      const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => vert(c, at(su, sv), n, su * (half[u] - b), sv * (half[v] - b)));
      quad(c, ...ids);
      faces.push({ c, axis, sign, u, v, at, n });
    }
  const face = (axis, sign) => faces[axis * 2 + (sign > 0 ? 1 : 0)];
  const add = (f, g, signs) => {
    // vertex of face g (position and normal) stored in face f's chart, projected onto f's plane
    const p = V(), su = signs[g.u], sv = signs[g.v];
    p.copy(g.at(su, sv));
    return vert(f.c, p, g.n, p.getComponent(f.u) * 1.0, p.getComponent(f.v) * 1.0);
  };
  for (const [a0, a1, free] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]])
    for (const s0 of [-1, 1])
      for (const s1 of [-1, 1]) {
        const f = face(a0, s0), g = face(a1, s1);
        const sg = (t) => {
          const s = [0, 0, 0];
          s[a0] = s0;
          s[a1] = s1;
          s[free] = t;
          return s;
        };
        quad(f.c, add(f, f, sg(-1)), add(f, f, sg(1)), add(f, g, sg(1)), add(f, g, sg(-1)), 1);
      }
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const s = [sx, sy, sz];
        const f = face(1, sy);
        tri(f.c, add(f, face(0, sx), s), add(f, f, s), add(f, face(2, sz), s), 1);
      }
  return faces.map((f) => f.c);
}

/**
 * Surface of revolution about +Y. profile = [[r, y], ...] ordered outwards at the bottom, up, inwards at the top.
 * Corners sharper than 40 degrees become hard edges; short chamfer segments are flagged for edge wear.
 */
export function lathe(profile, seg, mat, { density = 1, shade = null } = {}) {
  const dirs = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const dr = profile[i + 1][0] - profile[i][0], dy = profile[i + 1][1] - profile[i][1];
    const l = Math.hypot(dr, dy);
    dirs.push({ l, n: [dy / l, -dr / l] });
  }
  const strips = [[0]];
  for (let i = 1; i < dirs.length; i++) {
    const a = dirs[i - 1].n, b = dirs[i].n;
    if (a[0] * b[0] + a[1] * b[1] < Math.cos((50 * Math.PI) / 180)) strips.push([i]);
    else strips[strips.length - 1].push(i);
  }
  const out = [];
  const cosA = [], sinA = [];
  for (let j = 0; j <= seg; j++) {
    const a = ((j % seg) / seg) * Math.PI * 2;
    cosA.push(Math.cos(a));
    sinA.push(Math.sin(a));
  }
  for (const strip of strips) {
    const pts = [strip[0], ...strip.map((i) => i + 1)];
    const flat = strip.every((i) => Math.abs(dirs[i].n[0]) < 0.45);
    const rmax = Math.max(...pts.map((i) => profile[i][0]));
    const c = chart(mat, density);
    let len = 0;
    const rows = pts.map((pi, k) => {
      if (k) len += dirs[strip[k - 1]].l;
      const before = k > 0 ? dirs[strip[k - 1]].n : null, after = k < strip.length ? dirs[strip[k]].n : null;
      let nr = (before?.[0] ?? 0) + (after?.[0] ?? 0), ny = (before?.[1] ?? 0) + (after?.[1] ?? 0);
      const l = Math.hypot(nr, ny);
      nr /= l;
      ny /= l;
      const [r, y] = profile[pi];
      const row = [];
      for (let j = 0; j <= seg; j++) {
        const p = V(r * cosA[j], y, -r * sinA[j]);
        row.push(vert(c, p, V(nr * cosA[j], ny, -nr * sinA[j]), flat ? p.x : (j / seg) * 2 * Math.PI * rmax, flat ? p.z : len));
      }
      return row;
    });
    for (let k = 0; k + 1 < rows.length; k++) {
      const s = strip[k];
      const edge = dirs[s].l < 0.035 && Math.abs(dirs[s].n[0]) > 0.2 && Math.abs(dirs[s].n[1]) > 0.2 ? 1 : 0;
      for (let j = 0; j < seg; j++) {
        if (shade === 'flat') {
          // faceted (hex bolt heads): per-face normals
          const ids = [rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j]];
          const am = ((j + 0.5) / seg) * Math.PI * 2;
          const n = V(dirs[s].n[0] * Math.cos(am), dirs[s].n[1], -dirs[s].n[0] * Math.sin(am)).normalize();
          quad(c, ...ids.map((i) => vert(c, c.pos[i], n, c.st[i][0], c.st[i][1])), edge);
        } else quad(c, rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j], edge);
      }
    }
    if (shade === 'flat') {
      // drop the unused smooth vertices
      const used = [...new Set(c.tri.flatMap((t) => t.slice(0, 3)))];
      const map = new Map(used.map((o, i) => [o, i]));
      c.pos = used.map((i) => c.pos[i]);
      c.nrm = used.map((i) => c.nrm[i]);
      c.st = used.map((i) => c.st[i]);
      c.tri = c.tri.map((t) => [map.get(t[0]), map.get(t[1]), map.get(t[2]), t[3]]);
    }
    if (c.tri.length) out.push(c);
  }
  return out;
}

/** Cylinder along +Y from 0 to h with chamfered rims. */
export function cyl(r, h, seg, mat, { bevel = 0.01, density = 1, shade = null } = {}) {
  const b = Math.min(bevel, r * 0.3, h * 0.3);
  return lathe([[0, 0], [r - b, 0], [r, b], [r, h - b], [r - b, h], [0, h]], seg, mat, { density, shade });
}

/** Round the corners of a polyline with arcs of radius `bend`. */
export function bendPath(points, bend, perQuarter = 5) {
  const out = [points[0].clone()];
  for (let i = 1; i + 1 < points.length; i++) {
    const p = points[i];
    const a = points[i - 1].clone().sub(p), b = points[i + 1].clone().sub(p);
    const la = a.length(), lb = b.length();
    a.normalize();
    b.normalize();
    const turn = Math.PI - Math.acos(clamp(a.dot(b), -1, 1));
    if (turn < 0.02) {
      out.push(p.clone());
      continue;
    }
    const cut = Math.min(bend * Math.tan(turn / 2), la * 0.95, lb * 0.95);
    const s = p.clone().addScaledVector(a, cut), e = p.clone().addScaledVector(b, cut);
    const n = Math.max(2, Math.round((turn / (Math.PI / 2)) * perQuarter));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      // quadratic Bezier: close enough to a circular elbow and tangent at both ends
      out.push(s.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(p, 2 * t * (1 - t)).addScaledVector(e, t * t));
    }
  }
  out.push(points[points.length - 1].clone());
  return out;
}

/** Sweep a circle along a path. radius may be a function of the 0..1 arc length. Long runs are cut into several charts. */
export function sweep(pathPts, radius, seg, mat, { closed = false, density = 1, chunk = 1.3 } = {}) {
  const pts = pathPts.filter((p, i) => !i || p.distanceTo(pathPts[i - 1]) > 1e-5);
  if (closed) pts.push(pts[0].clone());
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = len[len.length - 1];
  const rAt = (i) => (typeof radius === 'function' ? radius(len[i] / total) : radius);
  const tan = pts.map((p, i) => {
    const a = pts[i - 1] ?? (closed ? pts[pts.length - 2] : p);
    const b = pts[i + 1] ?? (closed ? pts[1] : p);
    return b.clone().sub(a).normalize();
  });
  let side = V(0, 1, 0);
  if (Math.abs(tan[0].dot(side)) > 0.9) side = V(1, 0, 0);
  const frames = pts.map((p, i) => {
    side = side.clone().addScaledVector(tan[i], -side.dot(tan[i])).normalize();
    return [side, tan[i].clone().cross(side)];
  });
  const ref = Math.max(...pts.map((_, i) => rAt(i)));
  const out = [];
  let c = null, prev = null, start = 0;
  const ring = (i) => {
    const row = [];
    for (let j = 0; j <= seg; j++) {
      const a = ((j % seg) / seg) * Math.PI * 2;
      const n = frames[i][0].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames[i][1], Math.sin(a));
      row.push(vert(c, pts[i].clone().addScaledVector(n, rAt(i)), n, (j / seg) * 2 * Math.PI * ref, len[i] - start));
    }
    return row;
  };
  for (let i = 0; i < pts.length; i++) {
    if (!c) {
      c = chart(mat, density);
      out.push(c);
      start = len[Math.max(0, i - 1)];
      prev = i ? ring(i - 1) : null;
    }
    const row = ring(i);
    if (prev) for (let j = 0; j < seg; j++) quad(c, prev[j], prev[j + 1], row[j + 1], row[j]);
    prev = row;
    if (len[i] - start > chunk && i + 1 < pts.length) c = null;
  }
  return out;
}

/** Straight tube; long ones get intermediate rings so the charts can be split. */
export function pipe(a, b, r, seg, mat, opts = {}) {
  const n = Math.max(1, Math.ceil(a.distanceTo(b) / 2));
  return sweep(Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n)), r, seg, mat, { chunk: 1.7, ...opts });
}

// ------------------------------------------------------------------ model
export class Model {
  constructor() {
    this.parts = [];
    this.drips = [];
    this.shared = new Map();
  }

  /** Add charts, rotated by `rot` (Euler or Quaternion) then moved to `pos`. `share` reuses the atlas area of equal parts. */
  add(charts, pos = V(), rot = null, share = null) {
    const q = !rot ? new THREE.Quaternion() : rot.isQuaternion ? rot : new THREE.Quaternion().setFromEuler(rot);
    charts.forEach((c, i) => {
      c.pos = c.pos.map((p) => p.clone().applyQuaternion(q).add(pos));
      c.nrm = c.nrm.map((n) => n.clone().applyQuaternion(q));
      if (share) {
        const key = `${share}:${i}`;
        const src = this.shared.get(key);
        if (src) c.share = src;
        else this.shared.set(key, c);
      }
      this.parts.push(c);
    });
    return this;
  }

  get triangles() {
    return this.parts.reduce((a, c) => a + c.tri.length, 0);
  }

  bounds() {
    const b = new THREE.Box3();
    for (const c of this.parts) for (const t of c.tri) for (let k = 0; k < 3; k++) b.expandByPoint(c.pos[t[k]]);
    return b;
  }

  /** Centre in x/z, put the lowest point on y = 0 and scale the height exactly. */
  normalise(height) {
    const b = this.bounds();
    const off = V(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    const s = height / (b.max.y - b.min.y);
    for (const c of this.parts) c.pos = c.pos.map((p) => p.clone().add(off).multiplyScalar(s));
    for (const d of this.drips) d.p.add(off).multiplyScalar(s);
  }
}

/** Rotation that takes +Y onto `dir`. */
export const along = (dir) => new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());

// ------------------------------------------------------------------ atlas
const GUTTER = 3;
function pack(charts, N) {
  const rects = charts.map((c) => {
    let [s0, t0, s1, t1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [s, t] of c.st) {
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
    }
    const w = (s1 - s0) * c.density, h = (t1 - t0) * c.density;
    return { c, s0, t0, w: Math.max(w, h), h: Math.min(w, h), rot: h > w };
  });
  rects.sort((a, b) => b.h - a.h || b.w - a.w);
  const tryScale = (k) => {
    // skyline packing
    const sky = new Int32Array(N);
    for (const r of rects) {
      const W = Math.ceil(r.w * k) + GUTTER * 2 + 1, H = Math.ceil(r.h * k) + GUTTER * 2 + 1;
      if (W > N) return false;
      let bx = -1, by = Infinity;
      for (let x = 0; x + W <= N; x += 2) {
        let y = 0;
        for (let i = x; i < x + W; i++) if (sky[i] > y) y = sky[i];
        if (y < by) [bx, by] = [x, y];
      }
      if (by + H > N) return false;
      sky.fill(by + H, bx, bx + W);
      r.x = bx + GUTTER;
      r.y = by + GUTTER;
    }
    return true;
  };
  let lo = 1, hi = 4000;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (tryScale(mid)) lo = mid;
    else hi = mid;
  }
  if (!tryScale(lo)) throw new Error('atlas: charts do not fit');
  for (const r of rects) {
    r.c.uv = r.c.st.map(([s, t]) => {
      const a = (s - r.s0) * r.c.density * lo, b = (t - r.t0) * r.c.density * lo;
      return r.rot ? [(r.x + b + 0.5) / N, (r.y + a + 0.5) / N] : [(r.x + a + 0.5) / N, (r.y + b + 0.5) / N];
    });
  }
  return lo;
}

// ------------------------------------------------------------------ ambient occlusion
function buildBvh(tris) {
  const nodes = [];
  const build = (list) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const t of list)
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], t[a], t[a] + t[3 + a], t[a] + t[6 + a]);
        max[a] = Math.max(max[a], t[a], t[a] + t[3 + a], t[a] + t[6 + a]);
      }
    const node = { min, max, list: null, l: null, r: null };
    nodes.push(node);
    if (list.length <= 6) node.list = list;
    else {
      const ext = [0, 1, 2].map((a) => max[a] - min[a]);
      const a = ext.indexOf(Math.max(...ext));
      list.sort((p, q) => p[a] * 3 + p[3 + a] + p[6 + a] - (q[a] * 3 + q[3 + a] + q[6 + a]));
      node.l = build(list.slice(0, list.length >> 1));
      node.r = build(list.slice(list.length >> 1));
    }
    return node;
  };
  return build(tris);
}

function hit(node, o, d, inv, max) {
  let t0 = 0, t1 = max;
  for (let a = 0; a < 3; a++) {
    let u = (node.min[a] - o[a]) * inv[a], v = (node.max[a] - o[a]) * inv[a];
    if (u > v) [u, v] = [v, u];
    if (u > t0) t0 = u;
    if (v < t1) t1 = v;
    if (t0 > t1) return Infinity;
  }
  if (!node.list) {
    const l = hit(node.l, o, d, inv, max);
    return l < max ? Math.min(l, hit(node.r, o, d, inv, l)) : hit(node.r, o, d, inv, max);
  }
  let best = Infinity;
  for (const t of node.list) {
    const px = d[1] * t[8] - d[2] * t[7], py = d[2] * t[6] - d[0] * t[8], pz = d[0] * t[7] - d[1] * t[6];
    const det = t[3] * px + t[4] * py + t[5] * pz;
    if (Math.abs(det) < 1e-10) continue;
    const sx = o[0] - t[0], sy = o[1] - t[1], sz = o[2] - t[2];
    const u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * t[5] - sz * t[4], qy = sz * t[3] - sx * t[5], qz = sx * t[4] - sy * t[3];
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const k = (t[6] * qx + t[7] * qy + t[8] * qz) / det;
    if (k > 1e-4 && k < max && k < best) best = k;
  }
  return best;
}

// ------------------------------------------------------------------ source textures (repo only)
async function loadTex(name) {
  const { data, info } = await sharp(path.join(root, 'public/assets/textures/ground', `${name}.webp`)).resize(512, 512).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const mean = [0, 0, 0];
  for (let i = 0; i < data.length; i += 3) for (let a = 0; a < 3; a++) mean[a] += data[i + a] / 255 / (512 * 512);
  return { data, w: info.width, mean };
}
function sampleTex(t, u, v, out, k) {
  const x = ((u % 1) + 1) % 1, y = ((v % 1) + 1) % 1;
  const fx = x * 512, fy = y * 512, ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy;
  for (let c = 0; c < 3; c++) {
    const at = (i, j) => t.data[(((iy + j) & 511) * 512 + ((ix + i) & 511)) * 3 + c];
    out[c] += (k / 255) * ((at(0, 0) * (1 - ax) + at(1, 0) * ax) * (1 - ay) + (at(0, 1) * (1 - ax) + at(1, 1) * ax) * ay);
  }
}
/** Triplanar lookup; `tile` is the size of one repeat in metres. */
function triplanar(t, p, n, tile) {
  const wx = Math.abs(n.x) ** 4, wy = Math.abs(n.y) ** 4, wz = Math.abs(n.z) ** 4, s = wx + wy + wz || 1;
  const out = [0, 0, 0];
  if (wx / s > 0.01) sampleTex(t, p.z / tile + 0.31, p.y / tile + 0.17, out, wx / s);
  if (wy / s > 0.01) sampleTex(t, p.x / tile, p.z / tile, out, wy / s);
  if (wz / s > 0.01) sampleTex(t, p.x / tile + 0.53, p.y / tile + 0.71, out, wz / s);
  return out;
}

// ------------------------------------------------------------------ bake
/**
 * paint(texel) -> { c: [r,g,b], rough, metal, h (metres of relief), ao?, emit? }.
 * texel = { p, n, st, mat, ao, edge, tex(name, tile), lum(name, tile) }
 */
export async function bake(model, paint, { size = 1024, small = 512, aoDist = 0.45, rays = 28, textures = [] } = {}) {
  const N = size;
  const unique = model.parts.filter((c) => !c.share);
  const density = pack(unique, N);
  for (const c of model.parts) if (c.share) c.uv = c.share.uv;

  const tex = {};
  for (const name of textures) tex[name] = await loadTex(name);

  const tris = [];
  for (const c of model.parts)
    for (const [a, b, d] of c.tri) {
      const A = c.pos[a], e1 = c.pos[b].clone().sub(A), e2 = c.pos[d].clone().sub(A);
      tris.push([A.x, A.y, A.z, e1.x, e1.y, e1.z, e2.x, e2.y, e2.z]);
    }
  tris.push([-30, -0.002, -30, 90, 0, 0, 0, 0, 90]); // the ground
  const bvh = buildBvh(tris);

  // raster: which triangle and barycentrics own each texel (inside first, then a half-texel rim)
  const owner = new Array(N * N);
  const dist = new Float32Array(N * N).fill(1e9);
  for (const c of unique)
    for (const t of c.tri) {
      const P = t.slice(0, 3).map((i) => [c.uv[i][0] * N - 0.5, c.uv[i][1] * N - 0.5]);
      const [A, B, C] = P;
      const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      if (Math.abs(den) < 1e-9) continue;
      const x0 = Math.floor(Math.min(A[0], B[0], C[0]) - 1), x1 = Math.ceil(Math.max(A[0], B[0], C[0]) + 1);
      const y0 = Math.floor(Math.min(A[1], B[1], C[1]) - 1), y1 = Math.ceil(Math.max(A[1], B[1], C[1]) + 1);
      for (let y = Math.max(0, y0); y <= Math.min(N - 1, y1); y++)
        for (let x = Math.max(0, x0); x <= Math.min(N - 1, x1); x++) {
          let w0 = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / den;
          let w1 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / den;
          let w2 = 1 - w0 - w1;
          let d = 0;
          if (w0 < 0 || w1 < 0 || w2 < 0) {
            w0 = Math.max(0, w0);
            w1 = Math.max(0, w1);
            w2 = Math.max(0, w2);
            const s = w0 + w1 + w2;
            w0 /= s;
            w1 /= s;
            w2 /= s;
            d = Math.hypot(w0 * A[0] + w1 * B[0] + w2 * C[0] - x, w0 * A[1] + w1 * B[1] + w2 * C[1] - y);
            if (d > 1.0) continue;
          }
          const i = y * N + x;
          if (d < dist[i]) {
            dist[i] = d;
            owner[i] = { c, t, w: [w0, w1, w2] };
          }
        }
    }

  // per-texel geometry
  const geo = new Array(N * N);
  const ao = new Float32Array(N * N);
  const hemi = Array.from({ length: rays }, (_, i) => {
    let bits = i, rad = 0, f = 0.5;
    while (bits) {
      rad += f * (bits & 1);
      bits >>= 1;
      f /= 2;
    }
    const r = Math.sqrt((i + 0.5) / rays), a = rad * Math.PI * 2;
    return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(Math.max(0, 1 - r * r))];
  });
  for (let i = 0; i < N * N; i++) {
    const o = owner[i];
    if (!o) continue;
    const { c, t, w } = o;
    const lerp3 = (arr) => V().addScaledVector(arr[t[0]], w[0]).addScaledVector(arr[t[1]], w[1]).addScaledVector(arr[t[2]], w[2]);
    const p = lerp3(c.pos), n = lerp3(c.nrm).normalize();
    const st = [0, 1].map((a) => c.st[t[0]][a] * w[0] + c.st[t[1]][a] * w[1] + c.st[t[2]][a] * w[2]);
    geo[i] = { p, n, st, c, t };
  }
  // occlusion at half resolution, shared by 2x2 texels of the same chart
  const cache = new Map();
  for (let i = 0; i < N * N; i++) {
    const g = geo[i];
    if (!g) continue;
    const key = (((i / N) | 0) >> 1) * N + ((i % N) >> 1);
    const got = cache.get(key);
    if (got && got.c === g.c) {
      ao[i] = got.v;
      continue;
    }
    const { p, n } = g;
    const t = Math.abs(n.y) < 0.9 ? V(0, 1, 0).cross(n).normalize() : V(1, 0, 0).cross(n).normalize();
    const b = n.clone().cross(t);
    const rot = hash3(i % N, (i / N) | 0, 7) * Math.PI * 2, cr = Math.cos(rot), sr = Math.sin(rot);
    const o = [p.x + n.x * 0.004, p.y + n.y * 0.004, p.z + n.z * 0.004];
    let occ = 0;
    for (const [hx, hy, hz] of hemi) {
      const u = hx * cr - hy * sr, v = hx * sr + hy * cr;
      const d = [t.x * u + b.x * v + n.x * hz, t.y * u + b.y * v + n.y * hz, t.z * u + b.z * v + n.z * hz];
      const k = hit(bvh, o, d, [1 / d[0], 1 / d[1], 1 / d[2]], aoDist);
      if (k < aoDist) occ += 1 - 0.6 * (k / aoDist);
    }
    ao[i] = 1 - occ / rays;
    cache.set(key, { c: g.c, v: ao[i] });
  }

  const col = new Uint8Array(N * N * 3), orm = new Uint8Array(N * N * 3), nor = new Uint8Array(N * N * 3), emit = new Uint8Array(N * N * 3);
  let anyEmit = false;
  const tang = new Map();
  for (let i = 0; i < N * N; i++) {
    const g = geo[i];
    if (!g) continue;
    const { p, n, st, c, t } = g;
    // soften the ray noise inside a chart
    let sum = 0, cnt = 0;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const j = i + dy * N + dx;
        if (geo[j]?.c === c) {
          sum += ao[j];
          cnt++;
        }
      }
    const occ = clamp(sum / cnt);
    const texel = {
      p, n, st, chart: c, mat: c.mat, ao: occ, edge: t[3],
      tex: (name, tile) => triplanar(tex[name], p, n, tile),
      lum: (name, tile) => {
        const s = triplanar(tex[name], p, n, tile), m = tex[name].mean;
        return (s[0] + s[1] + s[2]) / (m[0] + m[1] + m[2]);
      },
    };
    const out = paint(texel, model);
    const k = i * 3;
    for (let a = 0; a < 3; a++) col[k + a] = Math.round(clamp(out.c[a]) * 255);
    orm[k] = Math.round(clamp(out.ao ?? occ) * 255);
    orm[k + 1] = Math.round(clamp(out.rough) * 255);
    orm[k + 2] = Math.round(clamp(out.metal) * 255);
    if (out.emit) {
      anyEmit = true;
      for (let a = 0; a < 3; a++) emit[k + a] = Math.round(clamp(out.emit[a]) * 255);
    }

    // tangent frame of the triangle in atlas space: T = dP/du, B = -dP/dv (glTF: +Y points up in the image)
    let f = tang.get(t);
    if (!f) {
      const [a, b, d] = t;
      const e1 = c.pos[b].clone().sub(c.pos[a]), e2 = c.pos[d].clone().sub(c.pos[a]);
      const u1 = c.uv[b][0] - c.uv[a][0], v1 = c.uv[b][1] - c.uv[a][1], u2 = c.uv[d][0] - c.uv[a][0], v2 = c.uv[d][1] - c.uv[a][1];
      const r = u1 * v2 - u2 * v1 || 1e-9;
      f = [e1.clone().multiplyScalar(v2 / r).addScaledVector(e2, -v1 / r), e1.clone().multiplyScalar(-u2 / r).addScaledVector(e2, u1 / r).negate()];
      tang.set(t, f);
    }
    const T = f[0].clone().addScaledVector(n, -f[0].dot(n)).normalize();
    const B = f[1].clone().addScaledVector(n, -f[1].dot(n)).normalize();
    const eps = 0.006;
    const height = (q) => paint({ ...texel, p: q, tex: (nm, tl) => triplanar(tex[nm], q, n, tl), lum: (nm, tl) => { const s = triplanar(tex[nm], q, n, tl), m = tex[nm].mean; return (s[0] + s[1] + s[2]) / (m[0] + m[1] + m[2]); } }, model).h;
    const dT = (height(p.clone().addScaledVector(T, eps)) - height(p.clone().addScaledVector(T, -eps))) / (2 * eps);
    const dB = (height(p.clone().addScaledVector(B, eps)) - height(p.clone().addScaledVector(B, -eps))) / (2 * eps);
    const nn = V(-clamp(dT, -1, 1), -clamp(dB, -1, 1), 1).normalize();
    nor[k] = Math.round((nn.x * 0.5 + 0.5) * 255);
    nor[k + 1] = Math.round((nn.y * 0.5 + 0.5) * 255);
    nor[k + 2] = Math.round((nn.z * 0.5 + 0.5) * 255);
  }

  // dilate into the gutters
  const filled = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) filled[i] = geo[i] ? 1 : 0;
  const maps = [col, orm, nor, emit];
  for (let pass = 0; pass < 6; pass++) {
    const add = [];
    for (let i = 0; i < N * N; i++) {
      if (filled[i]) continue;
      for (const j of [i - 1, i + 1, i - N, i + N]) {
        if (j < 0 || j >= N * N || !filled[j]) continue;
        for (const m of maps) m.copyWithin(i * 3, j * 3, j * 3 + 3);
        add.push(i);
        break;
      }
    }
    for (const i of add) filled[i] = 1;
  }
  const mean = [0, 0, 0];
  let cnt = 0;
  for (let i = 0; i < N * N; i++)
    if (geo[i]) {
      for (let a = 0; a < 3; a++) mean[a] += col[i * 3 + a];
      cnt++;
    }
  for (let i = 0; i < N * N; i++)
    if (!filled[i]) {
      for (let a = 0; a < 3; a++) col[i * 3 + a] = mean[a] / cnt;
      orm.set([255, 200, 0], i * 3);
      nor.set([128, 128, 255], i * 3);
    }
  const webp = (buf, px, quality) => sharp(Buffer.from(buf), { raw: { width: N, height: N, channels: 3 } }).resize(px, px).webp({ quality, effort: 6 }).toBuffer();
  return { density, webp, col, orm, nor, emit: anyEmit ? emit : null, N, small };
}

// ------------------------------------------------------------------ output
export async function writeGlb(file, name, model, maps, { quality = 80, emissive = null } = {}) {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const buffer = doc.createBuffer();
  const pos = [], nrm = [], uv = [], idx = [];
  for (const c of model.parts) {
    const map = new Map();
    for (const t of c.tri)
      for (let k = 0; k < 3; k++) {
        const i = t[k];
        let j = map.get(i);
        if (j === undefined) {
          j = pos.length / 3;
          map.set(i, j);
          pos.push(c.pos[i].x, c.pos[i].y, c.pos[i].z);
          const n = c.nrm[i].clone().normalize();
          nrm.push(n.x, n.y, n.z);
          uv.push(clamp(c.uv[i][0]), clamp(c.uv[i][1]));
        }
        idx.push(j);
      }
  }
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const tex = async (slot, data, px, q) =>
    doc.createTexture(`${name}_${slot}`).setMimeType('image/webp').setURI(`${name}_${slot}.webp`).setImage(new Uint8Array(await maps.webp(data, px, q)));
  const orm = await tex('orm', maps.orm, maps.small, quality);
  const material = doc.createMaterial('mat0')
    .setBaseColorTexture(await tex('basecolor', maps.col, maps.N, quality))
    .setNormalTexture(await tex('normal', maps.nor, maps.small, quality))
    .setMetallicRoughnessTexture(orm)
    .setOcclusionTexture(orm)
    .setMetallicFactor(1)
    .setRoughnessFactor(1);
  if (maps.emit && emissive) material.setEmissiveTexture(await tex('emissive', maps.emit, 256, quality)).setEmissiveFactor(emissive);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
    .setAttribute('NORMAL', acc('VEC3', new Float32Array(nrm)))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)))
    .setIndices(acc('SCALAR', new Uint32Array(idx)))
    .setMaterial(material);
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  doc.getRoot().setDefaultScene(doc.createScene('Scene').addChild(node));
  await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder }));
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  await io.write(file, doc);
}

/** The renderer's LOD acceptance test (src/render/assets.ts uvError): mean UV distance to the nearest LOD0 vertex. */
export async function uvError(file0, fileLod) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const read = async (f) => {
    const out = [];
    for (const node of (await io.read(f)).getRoot().listNodes()) {
      if (!node.getMesh()) continue;
      const m = node.getWorldMatrix();
      for (const prim of node.getMesh().listPrimitives()) {
        const P = prim.getAttribute('POSITION'), T = prim.getAttribute('TEXCOORD_0');
        for (let i = 0; i < P.getCount(); i++) {
          const v = P.getElement(i, []), t = T.getElement(i, []);
          out.push([...[0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]), t[0], t[1]]);
        }
      }
    }
    return out;
  };
  const A = await read(file0), B = await read(fileLod);
  let sum = 0, cnt = 0;
  for (let j = 0; j < B.length; j += 5) {
    const d2 = (a) => (a[0] - B[j][0]) ** 2 + (a[1] - B[j][1]) ** 2 + (a[2] - B[j][2]) ** 2;
    let best = Infinity;
    for (const a of A) best = Math.min(best, d2(a));
    let e = Infinity;
    for (const a of A) if (d2(a) <= best + 1e-6) e = Math.min(e, Math.hypot(a[3] - B[j][3], a[4] - B[j][4]));
    sum += Math.min(e, 1);
    cnt++;
  }
  return sum / Math.max(1, cnt);
}

/**
 * Chamfered box geometry for the level. Which edges get a bevel is worked out from the box list: an edge that
 * touches a neighbour (floor seams, wall feet, ramp joints) stays sharp, or the chamfer would open a groove.
 * The chamfer only cuts inward, so nothing drawn ever leaves the collision box.
 */
import * as THREE from 'three';
import type { BoxDef } from '../content/levelTypes';

export function boxMatrix(b: BoxDef): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(b.pitch ?? 0, b.yaw ?? 0, 0, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z), q, new THREE.Vector3(1, 1, 1));
}

/** Boxes that are drawn and always there (gates open, invisible walls show nothing): these can cover an edge. */
export function isSolid(b: BoxDef): boolean {
  return b.mat !== 'invisible' && !b.gateOpensAfter && !b.gateClosesOn && !b.gateLocksOn?.length;
}

interface Solid {
  b: BoxDef;
  inv: THREE.Matrix4;
  hx: number;
  hy: number;
  hz: number;
  r: number;
}

/** Point-in-any-box test over the drawn, permanent boxes. `skip` leaves one box out. */
export function solidTest(boxes: readonly BoxDef[]): (p: THREE.Vector3, skip?: BoxDef, tol?: number) => boolean {
  const CELL = 12;
  const grid = new Map<number, Solid[]>();
  const key = (i: number, k: number) => i * 4096 + k;
  const list: Solid[] = boxes.filter(isSolid).map((b) => ({
    b,
    inv: boxMatrix(b).invert(),
    hx: b.size.x / 2,
    hy: b.size.y / 2,
    hz: b.size.z / 2,
    r: Math.hypot(b.size.x, b.size.y, b.size.z) / 2 + 0.1,
  }));
  for (const s of list) {
    const c = s.b.pos;
    for (let i = Math.floor((c.x - s.r) / CELL); i <= Math.floor((c.x + s.r) / CELL); i++) {
      for (let k = Math.floor((c.z - s.r) / CELL); k <= Math.floor((c.z + s.r) / CELL); k++) {
        let at = grid.get(key(i, k));
        if (!at) grid.set(key(i, k), (at = []));
        at.push(s);
      }
    }
  }
  const q = new THREE.Vector3();
  return (p, skip, tol = 0.004) => {
    for (const s of grid.get(key(Math.floor(p.x / CELL), Math.floor(p.z / CELL))) ?? []) {
      if (s.b === skip) continue;
      const c = s.b.pos;
      if (Math.abs(p.x - c.x) > s.r || Math.abs(p.y - c.y) > s.r || Math.abs(p.z - c.z) > s.r) continue;
      q.copy(p).applyMatrix4(s.inv);
      if (Math.abs(q.x) <= s.hx + tol && Math.abs(q.y) <= s.hy + tol && Math.abs(q.z) <= s.hz + tol) return true;
    }
    return false;
  };
}

/** Chamfer width by box thickness: walls and decks 4-7 cm, rails a little, floor decals none. */
export function bevelRadius(b: BoxDef): number {
  const thin = Math.min(b.size.x, b.size.y, b.size.z);
  if (thin < 0.09 || b.mat === 'water') return 0;
  return Math.min(0.065, thin * 0.15);
}

/**
 * Index of the edge running along `axis` (0 x, 1 y, 2 z) on the side `sb` of axis+1 and `sc` of axis+2.
 */
export function edgeIndex(axis: number, sb: number, sc: number): number {
  return axis * 4 + (sb > 0 ? 1 : 0) + (sc > 0 ? 2 : 0);
}

/** The 12 chamfer widths of every box (0 = sharp). */
export function edgeWidths(boxes: readonly BoxDef[]): Float32Array[] {
  const solid = solidTest(boxes);
  const p = new THREE.Vector3(), probe = new THREE.Vector3();
  return boxes.map((b) => {
    const out = new Float32Array(12);
    const r = bevelRadius(b);
    if (!r || b.mat === 'invisible') return out;
    const m = boxMatrix(b);
    const half = [b.size.x / 2, b.size.y / 2, b.size.z / 2];
    const eps = 0.012;
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      for (const sb of [-1, 1]) {
        for (const sc of [-1, 1]) {
          const len = half[axis] * 2;
          const n = Math.max(2, Math.ceil(len / 0.4));
          let open = 0, touching = false;
          for (let i = 0; i <= n && !touching; i++) {
            const t = -half[axis] + Math.min(len - 0.02, Math.max(0.02, (i / n) * len));
            const at = (du: number, dv: number): THREE.Vector3 => {
              const c = [0, 0, 0];
              c[axis] = t;
              c[u] = sb * (half[u] + du);
              c[v] = sc * (half[v] + dv);
              return probe.set(c[0], c[1], c[2]).applyMatrix4(m);
            };
            // a neighbour that fills the cut-away wedge hides the chamfer: it neither needs nor forbids it
            if (solid(p.copy(at(-r * 0.25, -r * 0.25)), b)) continue;
            if (solid(at(eps, -r), b) || solid(at(-r, eps), b)) touching = true;
            else open++;
          }
          if (!touching && open) out[edgeIndex(axis, sb, sc)] = r;
        }
      }
    }
    return out;
  });
}

export interface ChamferData {
  position: number[];
  normal: number[];
  /** Box face (axis 0..2) whose planar projection each vertex uses. */
  proj: number[];
  index: number[];
}

type V3 = [number, number, number];

/** A box of the given size around the origin with per-edge chamfer widths. Watertight for any mix of widths. */
export function chamferData(size: { x: number; y: number; z: number }, widths: ArrayLike<number>): ChamferData {
  const h = [size.x / 2, size.y / 2, size.z / 2];
  const out: ChamferData = { position: [], normal: [], proj: [], index: [] };
  /** Vertex of face `f` at the corner with signs `s`: inset from the two edges of that face. */
  const corner = (f: number, s: V3): V3 => {
    const c: V3 = [s[0] * h[0], s[1] * h[1], s[2] * h[2]];
    for (let g = 0; g < 3; g++) {
      if (g === f) continue;
      const k = 3 - f - g;
      c[g] = s[g] * (h[g] - widths[edgeIndex(k, s[(k + 1) % 3], s[(k + 2) % 3])]);
    }
    return c;
  };
  /** Convex polygon; every vertex carries the normal of the face it lies on, so chamfers shade round. */
  const poly = (verts: { f: number; s: V3; p?: V3 }[], proj: number): void => {
    const pts = verts.map((v) => v.p ?? corner(v.f, v.s));
    const base = out.position.length / 3;
    verts.forEach((v, i) => {
      out.position.push(...pts[i]);
      const n: V3 = [0, 0, 0];
      n[v.f] = v.s[v.f];
      out.normal.push(...n);
      out.proj.push(proj);
    });
    for (let i = 1; i + 1 < verts.length; i++) {
      let tri = [0, i, i + 1];
      const [a, b, c] = tri.map((j) => pts[j]);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const cr = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      if (Math.hypot(cr[0], cr[1], cr[2]) < 1e-9) continue;
      let dot = 0;
      for (const j of tri) dot += cr[verts[j].f] * verts[j].s[verts[j].f];
      if (dot < 0) tri = [tri[0], tri[2], tri[1]];
      // the last (provoking) vertex decides the flat face normal in the shader: take it from the projected face
      for (let k = 0; k < 3 && verts[tri[2]].f !== proj; k++) tri = [tri[1], tri[2], tri[0]];
      out.index.push(...tri.map((j) => base + j));
    }
  };
  for (let f = 0; f < 3; f++) {
    const g = (f + 1) % 3, k = (f + 2) % 3;
    for (const s of [-1, 1]) {
      const verts: { f: number; s: V3; p?: V3 }[] = [];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const c: V3 = [0, 0, 0];
        c[f] = s;
        c[g] = a;
        c[k] = b;
        const p = corner(f, c);
        // the edge running into this face is cut but the face's own two are not: the face loses that corner too
        const w = widths[edgeIndex(f, c[g], c[k])]!;
        if (w && p[g] === a * h[g]! && p[k] === b * h[k]!) {
          const alongK: V3 = [...p], alongG: V3 = [...p];
          alongK[k] -= b * w;
          alongG[g] -= a * w;
          for (const q of a * b > 0 ? [alongK, alongG] : [alongG, alongK]) verts.push({ f, s: c, p: q });
        } else verts.push({ f, s: c });
      }
      poly(verts, f);
    }
  }
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const sb of [-1, 1]) {
      for (const sc of [-1, 1]) {
        if (!widths[edgeIndex(axis, sb, sc)]) continue;
        const at = (end: number): V3 => {
          const c: V3 = [0, 0, 0];
          c[axis] = end;
          c[u] = sb;
          c[v] = sc;
          return c;
        };
        // continue the upright face's mapping over the edge
        poly([{ f: u, s: at(-1) }, { f: u, s: at(1) }, { f: v, s: at(1) }, { f: v, s: at(-1) }], u === 1 ? v : u);
      }
    }
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const s: V3 = [sx, sy, sz];
        // with a single edge cut the face it runs into has already lost the corner: nothing left to fill
        const cuts = [0, 1, 2].filter((k) => widths[edgeIndex(k, s[(k + 1) % 3]!, s[(k + 2) % 3]!)]).length;
        if (cuts > 1) poly([0, 1, 2].map((f) => ({ f, s })), 0);
      }
    }
  }
  return out;
}

/**
 * Chamfered version of the level box geometry: metre-scaled UVs, `aEdge` (height above the bottom, depth
 * below the top) and the box transform already applied.
 */
export function chamferedBoxGeometry(b: BoxDef, tile: number, widths: ArrayLike<number>): THREE.BufferGeometry {
  const d = chamferData(b.size, widths);
  const n = d.position.length / 3;
  const uv = new Float32Array(n * 2);
  const edge = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = d.position[i * 3], y = d.position[i * 3 + 1], z = d.position[i * 3 + 2];
    const f = d.proj[i];
    uv[i * 2] = (f === 0 ? z + b.pos.z : x + b.pos.x) / tile;
    uv[i * 2 + 1] = (f === 1 ? z + b.pos.z : y + b.pos.y) / tile;
    edge[i * 2] = y + b.size.y / 2;
    edge[i * 2 + 1] = b.size.y / 2 - y;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 2));
  g.setIndex(d.index);
  g.applyMatrix4(boxMatrix(b));
  return g;
}

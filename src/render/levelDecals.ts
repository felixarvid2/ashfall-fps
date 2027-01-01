/**
 * Static surface marks from one atlas: lane paint, gate stripes, stencils, stains, soot and tyre tracks on the
 * floors, plus the wall marks planned by wallKit. Flat quads just off the surface; marked play areas stay clean.
 */
import * as THREE from 'three';
import { isSolid } from './boxForm';
import { DECAL_CELLS, type DecalCell } from './textures';
import type { WallMark } from './wallKit';
import { facePoint, freeSpans, hasFloor, inZones, rng, type Site } from './wallPlan';

export interface Quad {
  cell: DecalCell;
  /** Four corners (x, y, z), bottom left, bottom right, top right, top left of the atlas cell. */
  p: number[];
  nx: number; ny: number; nz: number;
}

/** A mark lying on the ground: `w` across, `l` along the heading `yaw`. Null where it would hang or cover a marker. */
function onFloor(site: Site, cell: DecalCell, x: number, y: number, z: number, w: number, l: number, yaw: number): Quad | null {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const p: number[] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
    const px = x + (c * u * w) / 2 - (s * v * l) / 2, pz = z - (s * u * w) / 2 - (c * v * l) / 2;
    if (!hasFloor(site, px, y, pz) || inZones(site.play, px, y + 0.1, pz)) return null;
    if (u) p.push(px, y + 0.008, pz);
  }
  return { cell, p, nx: 0, ny: 1, nz: 0 };
}

function onWall(m: WallMark): Quad {
  const tx = Math.cos(m.yaw), tz = -Math.sin(m.yaw);
  const p: number[] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) p.push(m.x + (tx * u * m.w) / 2, m.y + (v * m.h) / 2, m.z + (tz * u * m.w) / 2);
  return { cell: m.cell, p, nx: Math.sin(m.yaw), ny: 0, nz: Math.cos(m.yaw) };
}

/** Vehicle routes: x, z pairs. */
const TRACKS: number[][] = [
  [-4, 97, -10, 86, -15, 68, -15, 46, -15, 33, -15, 20, -14, 10],
  [6, 97, 14, 84, 24, 76, 31, 79, 36, 79],
  [-32, 52, -20, 52, -12, 46, -4, 36, -2, 26, 0, 4, 2, -14, 14, -36, 8, -60, 0, -86],
  [-40, 52, -88, 52, -112, 49, -127, 37, -123, 12, -109, -14, -123, -44, -117, -76, -107, -104, -100, -132, -92, -145, -46, -145],
  [0, -94, -2, -118, -8, -132, -10, -150, -3, -163],
];

export function planDecals(site: Site, marks: readonly WallMark[]): Quad[] {
  const out: Quad[] = marks.map(onWall);
  const add = (q: Quad | null): void => {
    if (q) out.push(q);
  };
  // scattered wear over every ground slab
  for (const b of site.level.boxes) {
    if (!isSolid(b) || b.pitch || b.yaw || !b.id || !/^(floor_|platform)/.test(b.id)) continue;
    const top = b.pos.y + b.size.y / 2;
    const rand = rng(b.pos.x, b.pos.z, 23);
    const green = b.mat === 'soil' || b.mat === 'tiles' || b.mat === 'grate' || b.mat === 'overgrown';
    const cells: DecalCell[] = b.mat === 'ash' ? ['soot', 'soot', 'cracks'] : green ? ['drips', 'soot', 'cracks', 'drips'] : ['oil', 'soot', 'drips', 'cracks', 'soot'];
    const n = Math.round((b.size.x * b.size.z) / (b.mat === 'ash' ? 420 : 85));
    for (let i = 0; i < n; i++) {
      const cell = cells[Math.floor(rand() * cells.length)]!;
      const s = 1.1 + rand() * 2.4;
      add(onFloor(site, cell, b.pos.x + (rand() - 0.5) * (b.size.x - s), top, b.pos.z + (rand() - 0.5) * (b.size.z - s), s, s, rand() * 6.28));
    }
  }
  // worn lane paint a stride out from the refinery walls
  for (const f of site.faces) {
    if (f.box.mat !== 'concrete' || f.y1 - f.y0 < 4 || f.sector !== 'refinery') continue;
    const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 29);
    for (const [from, to] of freeSpans(site, f, f.y0 + 0.1, f.y0 + 0.5, 1.9, true, 3)) {
      const yaw = Math.atan2(f.tx, f.tz);
      for (let a = from + 0.2; a + 2.4 <= to; a += 2.4) {
        const q = facePoint(f, a + 1.2, 1.65);
        if (rand() < 0.86) add(onFloor(site, 'line', q.x, f.y0, q.z, 2.4, 0.5, yaw + Math.PI / 2));
      }
    }
  }
  // warning stripes inside the relay deck's three open edges (the rails there are invisible)
  const deck = site.level.boxes.find((b) => b.id === 'platform_relay');
  if (deck) {
    const top = deck.pos.y + deck.size.y / 2, hx = deck.size.x / 2, hz = deck.size.z / 2;
    for (const side of [-1, 1]) {
      for (let z = -hz + 1.5; z < hz - 1; z += 2) add(onFloor(site, 'hazard', deck.pos.x + side * (hx - 0.9), top, deck.pos.z + z, 2, 0.8, Math.PI / 2));
    }
    for (let x = -hx + 1.5; x < hx - 1; x += 2) add(onFloor(site, 'hazard', deck.pos.x + x, top, deck.pos.z - hz + 0.9, 2, 0.8, 0));
  }
  // stripes, arrow and stencil in front of each gate, both sides
  let gates = 0;
  for (const b of site.level.boxes) {
    if (isSolid(b) || b.mat === 'invisible') continue;
    const wideX = b.size.x >= b.size.z;
    const width = Math.max(b.size.x, b.size.z), thick = Math.min(b.size.x, b.size.z);
    const y = b.pos.y - b.size.y / 2;
    for (const side of [-1, 1]) {
      // heading away from the gate
      const yaw = wideX ? (side < 0 ? 0 : Math.PI) : side < 0 ? Math.PI / 2 : -Math.PI / 2;
      const ox = -Math.sin(yaw), oz = -Math.cos(yaw);
      const at = (d: number): [number, number] => [b.pos.x + ox * (thick / 2 + d), b.pos.z + oz * (thick / 2 + d)];
      for (let k = 0; k < Math.floor(width / 2); k++) {
        const t = (k + 0.5) * 2 - Math.floor(width / 2);
        const [x, z] = at(1.5);
        add(onFloor(site, 'hazard', x + (wideX ? t : 0), y, z + (wideX ? 0 : t), 2, 1, yaw));
      }
      const [ax, az] = at(3.6);
      // the arrow points at the gate
      add(onFloor(site, 'arrow', ax, y, az, 1.3, 2, yaw + Math.PI));
      const [sx, sz] = at(5.8);
      add(onFloor(site, gates % 2 ? 'keepClear' : 'number', sx, y, sz, 2.2, 2, yaw));
      gates++;
    }
  }
  // tyre tracks, laid in short pieces so they can bend and break off
  const rand = rng(31);
  for (const route of TRACKS) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < route.length; i += 2) pts.push(new THREE.Vector3(route[i], 0, route[i + 1]));
    const curve = new THREE.CatmullRomCurve3(pts);
    const n = Math.ceil(curve.getLength() / 2);
    for (let i = 0; i < n; i++) {
      const a = curve.getPointAt(i / n), b = curve.getPointAt((i + 1) / n);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (rand() < 0.92) add(onFloor(site, 'tyre', (a.x + b.x) / 2, 0, (a.z + b.z) / 2, 2.1, len + 0.04, Math.atan2(a.x - b.x, a.z - b.z)));
    }
  }
  return out;
}

/** Merge quads into one geometry (positions, normals, atlas UVs). */
export function decalGeometry(quads: readonly Quad[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], index: number[] = [];
  const pad = 4 / 1024;
  quads.forEach((q, i) => {
    const c = DECAL_CELLS[q.cell];
    const u0 = (c % 4) / 4 + pad, u1 = u0 + 0.25 - pad * 2;
    const v1 = 1 - Math.floor(c / 4) / 4 - pad, v0 = v1 - 0.25 + pad * 2;
    pos.push(...q.p);
    for (let k = 0; k < 4; k++) nor.push(q.nx, q.ny, q.nz);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    const a = i * 4;
    // wind toward the normal
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = q.p as [number, number, number, number, number, number, number, number, number];
    const front = ((by - ay) * (cz - az) - (bz - az) * (cy - ay)) * q.nx + ((bz - az) * (cx - ax) - (bx - ax) * (cz - az)) * q.ny + ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * q.nz > 0;
    if (front) index.push(a, a + 1, a + 2, a, a + 2, a + 3);
    else index.push(a, a + 2, a + 1, a, a + 3, a + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

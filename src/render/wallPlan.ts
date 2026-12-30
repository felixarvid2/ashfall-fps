/**
 * Where level dressing may go: the upright faces of the level's boxes, minus everything that already stands
 * against them (other boxes, props, gates, signs, hazards, pickups). Pure, so tests can check it.
 */
import * as THREE from 'three';
import type { BoxDef, LevelDef, SurfaceMat } from '../content/levelTypes';
import type { Vec3 } from '../sim/types';
import { isSolid, solidTest } from './boxForm';

export interface Zone {
  x0: number; x1: number;
  y0: number; y1: number;
  z0: number; z1: number;
}

/** Mulberry32 seeded from a few numbers: the same level always dresses the same way. */
export function rng(...seed: number[]): () => number {
  let h = 0x811c9dc5;
  for (const s of seed) h = Math.imul(h ^ Math.round(s * 100), 0x01000193) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function zone(p: Vec3, hx: number, hz: number, y0: number, y1: number): Zone {
  return { x0: p.x - hx, x1: p.x + hx, y0: p.y + y0, y1: p.y + y1, z0: p.z - hz, z1: p.z + hz };
}

/** Half extents of the axis-aligned box around a rectangle turned by `yaw`. */
function turned(w: number, d: number, yaw: number): [number, number] {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  return [(c * w + s * d) / 2, (s * w + c * d) / 2];
}

const BAY_WIDTH: Record<string, number> = { duct: 7.09, breach: 8.57, grow: 6.28, fan: 5.95, seed: 5.17 };

/** Ground-level things that paint and piles must leave alone, so their rings and glows read as before. */
export function playZones(level: LevelDef): Zone[] {
  const out: Zone[] = [];
  for (const h of level.hazards) out.push(zone(h.pos, h.radius + 0.6, h.radius + 0.6, -1, 3));
  for (const a of level.arenas) out.push(zone(a.cache, 1.6, 1.6, -1, 2.5));
  for (const p of level.pickups) out.push(zone(p.pos, 0.8, 0.8, -1, 1.5));
  for (const r of [level.weaponRack, ...(level.racks ?? [])]) out.push(zone(r.pos, 1.8, 1.8, -1, 2.5));
  out.push(zone(level.relay.pos, level.relay.interactRadius + 0.4, level.relay.interactRadius + 0.4, -1, 2));
  out.push(zone(level.extraction.pos, level.extraction.radius + 0.4, level.extraction.radius + 0.4, -1, 3));
  return out;
}

/** Everything that dressing on a wall must not intersect. */
export function blockedZones(level: LevelDef): Zone[] {
  const out = playZones(level);
  for (const p of level.props) {
    const h = p.height ?? 2;
    const yaw = p.yaw ?? 0;
    const c = p.collider;
    const bay = /wall_(\w+)_bay/.exec(p.asset);
    if (bay) {
      const [hx, hz] = turned((BAY_WIDTH[bay[1]!] ?? 8.6) * (h / 5.2) + 0.2, 3, yaw);
      out.push(zone(p.pos, hx, hz, 0, h));
    } else if (/blast_gate|vault_door|airlock|lift_cage/.test(p.asset)) {
      const [hx, hz] = turned(h * 1.5, 2.4, yaw);
      out.push(zone(p.pos, hx, hz, 0, h + 0.3));
    } else if (c?.type === 'box') {
      const [hx, hz] = turned(c.size.x + 0.5, c.size.z + 0.5, yaw);
      out.push(zone(p.pos, hx, hz, 0, Math.max(h, c.size.y)));
    } else if (c) {
      out.push(zone(p.pos, c.radius + 0.25, c.radius + 0.25, 0, Math.max(h, c.height)));
    } else {
      // no collider: guess from the height (hung girders are long, vines and pods are not)
      const r = /ceiling_/.test(p.asset) ? 5 : Math.max(0.7, h * 0.65);
      out.push(zone(p.pos, r, r, 0, h));
    }
  }
  for (const s of level.signs) {
    const [hx, hz] = turned(s.width + 0.4, 1.2, s.yaw);
    out.push(zone(s.pos, hx, hz, -s.height / 2 - 0.2, s.height / 2 + 0.2));
  }
  // gates and the doorway around them
  for (const b of level.boxes) {
    if (isSolid(b) || b.mat === 'invisible') continue;
    const [hx, hz] = turned(b.size.x + 1.6, b.size.z + 1.6, b.yaw ?? 0);
    out.push(zone(b.pos, hx, hz, -b.size.y / 2, b.size.y / 2 + 0.5));
  }
  return out;
}

const CELL = 12;
const grids = new WeakMap<readonly Zone[], Map<number, Zone[]>>();
const cellKey = (i: number, k: number) => i * 4096 + k;

/** Zones by map cell: dressing asks this some hundred thousand times. */
function gridOf(zones: readonly Zone[]): Map<number, Zone[]> {
  let grid = grids.get(zones);
  if (grid) return grid;
  grids.set(zones, (grid = new Map()));
  for (const q of zones) {
    for (let i = Math.floor(q.x0 / CELL); i <= Math.floor(q.x1 / CELL); i++) {
      for (let k = Math.floor(q.z0 / CELL); k <= Math.floor(q.z1 / CELL); k++) {
        let at = grid.get(cellKey(i, k));
        if (!at) grid.set(cellKey(i, k), (at = []));
        at.push(q);
      }
    }
  }
  return grid;
}

export function inZones(zones: readonly Zone[], x: number, y: number, z: number): boolean {
  for (const q of gridOf(zones).get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) if (x >= q.x0 && x <= q.x1 && y >= q.y0 && y <= q.y1 && z >= q.z0 && z <= q.z1) return true;
  return false;
}

export type Sector = 'refinery' | 'cinder' | 'vaults';

export function sectorOf(b: BoxDef): Sector {
  if (b.mat === 'vault_wall' || b.mat === 'vault_roof') return 'vaults';
  return b.pos.x < -86 ? 'cinder' : b.pos.x > 40 && b.mat === 'grate' ? 'vaults' : 'refinery';
}

/** One upright side of a box. Points on it: centre + t * along + n * out, heights y0..y1. */
export interface Face {
  box: BoxDef;
  /** Index into level.boxes; with `side` it seeds the dressing. */
  bi: number;
  side: number;
  cx: number; cz: number;
  tx: number; tz: number;
  nx: number; nz: number;
  len: number;
  y0: number;
  y1: number;
  sector: Sector;
}

export function wallFaces(level: LevelDef): Face[] {
  const out: Face[] = [];
  level.boxes.forEach((b, bi) => {
    if (!isSolid(b) || b.pitch || b.size.y < 1.2) return;
    const yaw = b.yaw ?? 0;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // local +x, -x, +z, -z
    const sides: [number, number, number, number][] = [
      [c, -s, b.size.x / 2, b.size.z],
      [-c, s, b.size.x / 2, b.size.z],
      [s, c, b.size.z / 2, b.size.x],
      [-s, -c, b.size.z / 2, b.size.x],
    ];
    sides.forEach(([nx, nz, off, len], side) => {
      if (len < 1.5) return;
      out.push({ box: b, bi, side, cx: b.pos.x + nx * off, cz: b.pos.z + nz * off, tx: -nz, tz: nx, nx, nz, len, y0: b.pos.y - b.size.y / 2, y1: b.pos.y + b.size.y / 2, sector: sectorOf(b) });
    });
  });
  return out;
}

export function facePoint(f: Face, along: number, out: number): { x: number; z: number } {
  return { x: f.cx + f.tx * along + f.nx * out, z: f.cz + f.tz * along + f.nz * out };
}

export interface Site {
  level: LevelDef;
  solid: (p: THREE.Vector3, skip?: BoxDef) => boolean;
  zones: Zone[];
  play: Zone[];
  faces: Face[];
}

export function makeSite(level: LevelDef): Site {
  return { level, solid: solidTest(level.boxes), zones: blockedZones(level), play: playZones(level), faces: wallFaces(level) };
}

const P = new THREE.Vector3();

/** Is (x, y, z) open air, clear of props and markers? */
export function isFree(site: Site, x: number, y: number, z: number, skip?: BoxDef): boolean {
  return !site.solid(P.set(x, y, z), skip) && !inZones(site.zones, x, y, z);
}

/** Is there drawn ground under (x, z) with its top at `y`? */
export function hasFloor(site: Site, x: number, y: number, z: number): boolean {
  return site.solid(P.set(x, y - 0.03, z)) && !site.solid(P.set(x, y + 0.09, z));
}

const STEP = 0.25;

/**
 * Stretches [from, to] (along the face) that are clear between heights `lo` and `hi` out to `depth`.
 * With `floor` they must also have ground in front, which drops the outer sides of the perimeter walls.
 */
export function freeSpans(site: Site, f: Face, lo: number, hi: number, depth: number, floor: boolean, minLen = 1): [number, number][] {
  const out: [number, number][] = [];
  const n = Math.max(1, Math.round(f.len / STEP));
  const step = f.len / n;
  const rows = Math.max(1, Math.ceil((hi - lo) / 0.8));
  let start: number | null = null;
  for (let i = 0; i <= n; i++) {
    let ok = i < n;
    if (ok) {
      const a = -f.len / 2 + (i + 0.5) * step;
      if (floor) {
        const q = facePoint(f, a, Math.max(0.4, depth));
        ok = hasFloor(site, q.x, f.y0, q.z);
      }
      for (const d of [0.05, depth]) {
        const q = facePoint(f, a, d);
        for (let r = 0; ok && r <= rows; r++) ok = isFree(site, q.x, lo + ((hi - lo) * r) / rows, q.z, f.box);
      }
    }
    if (ok && start === null) start = -f.len / 2 + i * step;
    else if (!ok && start !== null) {
      const end = -f.len / 2 + i * step;
      if (end - start >= minLen) out.push([start, end]);
      start = null;
    }
  }
  return out;
}

/** The material of the ground box under a point (top at `y`), for piles that grow out of it. */
export function floorMat(site: Site, x: number, y: number, z: number): SurfaceMat | null {
  let best: SurfaceMat | null = null;
  let area = Infinity;
  for (const b of site.level.boxes) {
    if (!isSolid(b) || b.pitch || Math.abs(b.pos.y + b.size.y / 2 - y) > 0.08) continue;
    const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0);
    const dx = x - b.pos.x, dz = z - b.pos.z;
    if (Math.abs(dx * c - dz * s) > b.size.x / 2 || Math.abs(dx * s + dz * c) > b.size.z / 2) continue;
    // patches lie on floors: the smallest slab is the one seen
    if (b.size.x * b.size.z < area) {
      area = b.size.x * b.size.z;
      best = b.mat;
    }
  }
  return best;
}

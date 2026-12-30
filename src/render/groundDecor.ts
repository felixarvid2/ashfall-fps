/**
 * Where wall meets ground: low banks of grit, slag, ash or root litter with scattered scrap, so no wall ends
 * in a ruled line. Never more than ankle high.
 */
import * as THREE from 'three';
import type { SurfaceMat } from '../content/levelTypes';
import type { KitMat, Piece } from './wallKit';
import { facePoint, floorMat, freeSpans, isFree, rng, type Face, type Site } from './wallPlan';

/** Highest a bank gets (m): it lies on walkable ground. */
export const PILE_MAX = 0.28;

export interface Pile {
  mat: KitMat;
  /** Rows of (x, y, z), each running from the wall face out to the rim. */
  rows: number[][];
}

/** What drifts against a wall on this kind of ground. */
function litter(ground: SurfaceMat, rand: () => number): KitMat {
  switch (ground) {
    case 'ash':
    case 'asphalt':
      return 'ash';
    case 'slag':
    case 'cooling_slag':
      return 'slag';
    case 'soil':
    case 'tiles':
    case 'grate':
    case 'overgrown':
    case 'moss':
    case 'roots':
    case 'infested':
      return rand() < 0.5 ? 'roots' : 'soil';
    default:
      return 'grit';
  }
}

export interface GroundPlan {
  piles: Pile[];
  scrap: Piece[];
}

function bank(site: Site, plan: GroundPlan, f: Face, from: number, to: number, rand: () => number): void {
  const mid = facePoint(f, (from + to) / 2, 0.6);
  const ground = floorMat(site, mid.x, f.y0, mid.z);
  if (!ground || ground === 'water') return;
  const mat = litter(ground, rand);
  const ash = mat === 'ash';
  const step = 0.45;
  const n = Math.max(3, Math.ceil((to - from) / step));
  const rows: number[][] = [];
  let w = 0.8, h = 0.22;
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    w = THREE.MathUtils.clamp(w + (rand() - 0.5) * 0.5, 0.35, ash ? 1.9 : 1.4);
    h = THREE.MathUtils.clamp(h + (rand() - 0.5) * 0.14, 0.07, PILE_MAX);
    const taper = Math.min(1, i / 2, (n - i) / 2);
    const row: number[] = [];
    for (const [t, k] of [[-0.03, 1], [0.28, 0.72], [0.62, 0.28], [1, -0.06]] as const) {
      const out = t < 0 ? t : t * w * (0.45 + 0.55 * taper) + (rand() - 0.5) * 0.1;
      const q = facePoint(f, a + (rand() - 0.5) * 0.15, out);
      row.push(q.x, f.y0 + (k < 0 ? -0.012 : h * k * taper + 0.004), q.z);
    }
    rows.push(row);
  }
  plan.piles.push({ mat, rows });
  // scrap half buried along the bank
  const green = mat === 'roots' || mat === 'soil';
  for (let a = from + rand(); a < to - 0.3; a += 1 + rand() * 2.4) {
    const q = facePoint(f, a, 0.12 + rand() * 0.45);
    if (!isFree(site, q.x, f.y0 + 0.15, q.z, f.box)) continue;
    const kind = rand();
    const s = 0.07 + rand() * 0.16;
    const base = { x: q.x, z: q.z, yaw: rand() * Math.PI * 2, cast: false, seed: rand(), y0: f.y0 - 1, y1: f.y0 + 8 };
    if (kind < 0.6 || green) plan.scrap.push({ ...base, shape: 'rock', mat, y: f.y0 + s * 0.2, w: s * 1.6, h: s, d: s * 1.3, roll: 0, tilt: 0 });
    else if (kind < 0.8 || ash) plan.scrap.push({ ...base, shape: 'pipe', mat: 'rust', y: f.y0 + 0.06, w: 0.5 + rand() * 0.7, h: 0.09, d: 0.09, roll: (rand() - 0.5) * 0.15, tilt: 0 });
    else plan.scrap.push({ ...base, shape: 'box', mat: 'rust', y: f.y0 + 0.08, w: 0.3 + rand() * 0.5, h: 0.03, d: 0.2 + rand() * 0.4, roll: (rand() - 0.5) * 0.5, tilt: (rand() - 0.5) * 0.4 });
  }
}

export function planGround(site: Site): GroundPlan {
  const plan: GroundPlan = { piles: [], scrap: [] };
  for (const f of site.faces) {
    if (f.y1 - f.y0 < 1.4) continue;
    const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 17);
    for (const [from, to] of freeSpans(site, f, f.y0 + 0.06, f.y0 + 0.4, 0.8, true, 1.6)) {
      let a = from;
      while (a < to - 1.5) {
        const len = Math.min(to - a, 2.5 + rand() * 7);
        if (rand() < 0.82) bank(site, plan, f, a, a + len, rand);
        a += len + rand() * 1.6;
      }
    }
  }
  return plan;
}

/** A bank as triangles, UVs in world metres like the floor it lies on. */
export function pileGeometry(p: Pile, tile: number): THREE.BufferGeometry {
  const pos = p.rows.flat();
  const cols = p.rows[0]!.length / 3;
  const uv: number[] = [];
  const edge: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    uv.push(pos[i]! / tile, pos[i + 2]! / tile);
    // far from any wall top or foot: the shader's edge grime stays off
    edge.push(8, 8);
  }
  const index: number[] = [];
  for (let r = 0; r + 1 < p.rows.length; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      const a = r * cols + c, b = a + cols;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // the wall's tangent can run either way: turn the triangles to face up
  if (g.getAttribute('normal').getY(cols + 1) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return g;
}

/** Roots creeping out of the ground and up a Vaults wall. */
export function planRoots(site: Site): THREE.CatmullRomCurve3[] {
  const out: THREE.CatmullRomCurve3[] = [];
  for (const f of site.faces) {
    if (f.box.mat !== 'vault_wall' || f.y0 > 0.1) continue;
    const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 19);
    for (const [from, to] of freeSpans(site, f, 0.1, 2.4, 0.35, true, 1.5)) {
      for (let a = from + rand() * 3; a < to - 0.5; a += 3 + rand() * 6) {
        const pts: THREE.Vector3[] = [];
        const top = 1 + rand() * 2.6;
        let along = a;
        for (let i = 0; i < 6; i++) {
          const t = i / 5;
          // starts out on the floor, then clings to the wall
          const q = facePoint(f, along, Math.max(0.02, 0.8 * (1 - t * 2.4)) + rand() * 0.06);
          pts.push(new THREE.Vector3(q.x, Math.max(0.02, (t - 0.2) * 1.25 * top), q.z));
          along = THREE.MathUtils.clamp(along + (rand() - 0.5) * 0.8, from, to);
        }
        out.push(new THREE.CatmullRomCurve3(pts));
      }
    }
  }
  return out;
}

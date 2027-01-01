/**
 * Modular add-ons that break up the flat box walls: plinths, ribs, broken crowns, pipes, cable ladders and
 * plates in the refinery; rock buttresses and sheet piling in Cinder Flats; conduits in the Vaults. Planned
 * from the level's boxes with a seeded hash, then merged by levelDressing.ts.
 */
import * as THREE from 'three';
import type { BoxDef, SurfaceMat } from '../content/levelTypes';
import { isSolid } from './boxForm';
import { isContainer } from './edgeKit';
import { facePoint, freeSpans, hasFloor, inZones, isFree, rng, type Face, type Site } from './wallPlan';

/** Deepest anything may stand out from a wall where the player can bump into it (m). */
export const MAX_PROUD = 0.3;
/** Above this (over the face's floor) nothing is in anyone's way. */
export const HEADROOM = 2.6;

export type KitMat = Exclude<SurfaceMat, 'invisible' | 'water'>;

export interface Piece {
  /** box: chamfered; pipe: capped cylinder along its local x; rock: displaced lump. */
  shape: 'box' | 'pipe' | 'rock';
  mat: KitMat;
  x: number; y: number; z: number;
  /** Full extents in the piece's own frame: x along the wall, y up, z out of it. */
  w: number; h: number; d: number;
  yaw: number;
  /** Lean: about the piece's local z (tilts along the wall), then local x (tilts out of it). */
  roll: number;
  tilt: number;
  /** Casts sun shadows; pieces that do not are also dropped at long range. */
  cast: boolean;
  seed: number;
  /** Bottom and top of the wall it hangs on (the surface shader's grime follows them). */
  y0: number;
  y1: number;
  /** Fixed to the side of a box (not on top of one): its front must be in open air. */
  hung?: boolean;
  /** A rock cut down to a split block of twelve faces: rubble laid by the hundred. */
  coarse?: boolean;
}

/** A flat mark for levelDecals: on a wall, `yaw` faces out of it. */
export interface WallMark {
  cell: 'soot' | 'sootUp' | 'rustLeak' | 'darkLeak' | 'stencil' | 'wash' | 'cracks';
  x: number; y: number; z: number;
  w: number; h: number;
  yaw: number;
}

export interface KitPlan {
  pieces: Piece[];
  marks: WallMark[];
}

interface Opts {
  d?: number;
  out?: number;
  cast?: boolean;
  roll?: number;
  tilt?: number;
  shape?: Piece['shape'];
}

/** Samples from -half to +half, no further apart than a sign or a bay could hide between. */
function samples(half: number): number[] {
  const n = Math.max(1, Math.ceil((half * 2) / 0.4));
  return Array.from({ length: n + 1 }, (_, i) => -half + (half * 2 * i) / n);
}

/** Open air over the whole front of a `w` wide strip at height `y`, `out` metres off the face. */
function rowFree(site: Site, f: Face, a: number, w: number, y: number, out: number): boolean {
  return samples(w * 0.48).every((s) => {
    const q = facePoint(f, a + s, out);
    return isFree(site, q.x, y, q.z, f.box);
  });
}

/**
 * Adds pieces in a face's own frame: `a` along the wall, `y` world height of the centre, out = the back's offset.
 * A piece that would run into a sign, a prop or another box is cut short below it (uprights) or left out.
 * Returns the height of its top, or null when nothing was added.
 */
function placer(site: Site, plan: KitPlan, f: Face, rand: () => number) {
  const yaw = Math.atan2(f.nx, f.nz);
  return (mat: KitMat, a: number, y: number, w: number, h: number, d: number, o: Opts = {}): number | null => {
    const out = (o.out ?? -0.03) + d;
    const q = facePoint(f, a, out - d / 2);
    const seed = rand();
    // a pipe stood on end has its length in `w`
    const onEnd = Math.abs(Math.abs(o.roll ?? 0) - Math.PI / 2) < 0.1;
    let tall = onEnd ? w : h;
    let cy = y;
    if (o.shape === 'rock') {
      // rock may sink into its neighbours, but not into props
      if (inZones(site.zones, q.x, y, q.z)) return null;
    } else {
      const bottom = y - tall / 2;
      let clear = 0;
      const rows = samples(tall * 0.48);
      while (clear < rows.length && rowFree(site, f, a, onEnd ? h : w, y + rows[clear]!, out)) clear++;
      if (clear < rows.length) {
        const run = clear ? y + rows[clear - 1]! - bottom : 0;
        if (tall < 1.5 || run < 1.2) return null;
        tall = run;
        cy = bottom + run / 2;
      }
    }
    plan.pieces.push({
      shape: o.shape ?? 'box', mat, x: q.x, y: cy, z: q.z, w: onEnd ? tall : w, h: onEnd ? h : tall, d, yaw, roll: o.roll ?? 0, tilt: o.tilt ?? 0,
      cast: o.cast ?? false, seed, y0: f.y0, y1: f.y1, hung: o.shape !== 'rock',
    });
    return cy + tall / 2;
  };
}

function mark(plan: KitPlan, f: Face, cell: WallMark['cell'], a: number, y: number, w: number, h: number): void {
  const q = facePoint(f, a, 0.012);
  plan.marks.push({ cell, x: q.x, y, z: q.z, w, h, yaw: Math.atan2(f.nx, f.nz) });
}

/** Rib positions shared by both sides of a wall and by neighbouring segments: a world-aligned grid. */
export function grid(f: Face, from: number, to: number, pitch: number): number[] {
  const origin = f.cx * f.tx + f.cz * f.tz;
  const out: number[] = [];
  const lo = origin + from, hi = origin + to;
  for (let k = Math.ceil((lo - pitch / 2) / pitch); k * pitch + pitch / 2 <= hi; k++) {
    const a = k * pitch + pitch / 2 - origin;
    if (a - from >= 0.45 && to - a >= 0.45) out.push(a);
  }
  return out;
}

/** Poured concrete and steel walls of the refinery (also the Flats' east wall). */
function refineryWall(site: Site, plan: KitPlan, f: Face, steel: KitMat): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side);
  const put = placer(site, plan, f, rand);
  const H = f.y1 - f.y0;
  const body: KitMat = f.box.mat === 'concrete' ? 'concrete' : 'rust';
  for (const [from, to] of freeSpans(site, f, f.y0 + 0.1, f.y0 + Math.min(H, 2.4) - 0.1, 0.25, true, 1.2)) {
    const mid = (from + to) / 2;
    // kerb poured against the foot, only in places: a continuous one would just be a new ruled line
    for (let a = from; a < to - 0.5; a += 3.5) {
      const w = Math.min(3.5, to - a);
      if (rand() < 0.45) put(body, a + w / 2, f.y0 + 0.15, w - 0.1, 0.3, 0.15);
    }
    mark(plan, f, 'wash', mid, f.y0 + 0.65, to - from, 1.3);
    const ribs = grid(f, from, to, 5.6);
    const stops = [from, ...ribs, to];
    for (let i = 0; i + 1 < stops.length; i++) refineryBay(site, plan, f, stops[i]!, stops[i + 1]!, steel, rand);
    for (const a of ribs) {
      const tall = isFree(site, facePoint(f, a, 0.1).x, f.y1 - 0.1, facePoint(f, a, 0.1).z, f.box);
      const top = tall ? f.y1 - 0.02 : f.y0 + 2.3;
      if (rand() < 0.6) {
        const reached = put(body, a, (f.y0 + top) / 2, 0.5, top - f.y0, 0.24, { cast: true });
        put(body, a, f.y0 + 0.3, 0.76, 0.6, 0.31, { cast: true });
        if (tall && H >= 4 && reached !== null && reached > top - 0.1) put(body, a, top - 0.18, 0.68, 0.36, 0.29, { cast: true });
      } else {
        // steel I-beam on a base plate
        put(steel, a, (f.y0 + top) / 2, 0.09, top - f.y0, 0.19, { cast: true });
        put(steel, a, (f.y0 + top) / 2, 0.34, top - f.y0, 0.05, { out: 0.15, cast: true });
        put(steel, a, f.y0 + 0.04, 0.5, 0.08, 0.3);
        for (const y of [1.1, H * 0.72]) if (y < top - f.y0) put(steel, a, f.y0 + y, 0.56, 0.3, 0.04);
      }
    }
  }
}

function refineryBay(site: Site, plan: KitPlan, f: Face, from: number, to: number, steel: KitMat, rand: () => number): void {
  const put = placer(site, plan, f, rand);
  const H = f.y1 - f.y0;
  const w = to - from - 0.7;
  const mid = (from + to) / 2;
  if (w < 0.9 || H < 4) return;
  const clear = (a: number, hw: number, lo: number, hi: number): boolean => samples((hi - lo) / 2).every((s) => rowFree(site, f, a, hw * 2, (lo + hi) / 2 + s, 0.2));
  const roll = rand();
  if (roll < 0.34 && clear(mid, w / 2, f.y0 + 3, f.y0 + 4.6)) {
    // pipe run with brackets, sometimes dropping into the ground
    const y = f.y0 + 3.2 + rand() * 1.1;
    const r = 0.09 + rand() * 0.05;
    put(steel, mid, y, to - from, r * 2, r * 2, { out: 0.05, shape: 'pipe' });
    if (rand() < 0.6) put(steel, mid, y + 0.34, to - from, 0.1, 0.1, { out: 0.03, shape: 'pipe' });
    for (const a of [from + 0.5, to - 0.5]) put(steel, a, y, 0.09, r * 2 + 0.14, 0.2);
    put(steel, mid + w * 0.2, y, 0.14, r * 2 + 0.07, r * 2 + 0.07, { out: 0.02 });
    if (rand() < 0.5 && clear(from + 0.55, 0.1, f.y0 + 0.2, y)) {
      put(steel, from + 0.55, (f.y0 + y) / 2, y - f.y0, r * 1.8, r * 1.8, { out: 0.04, shape: 'pipe', roll: Math.PI / 2 });
      put(steel, from + 0.55, f.y0 + 1.2, 0.3, 0.07, 0.24);
    }
    mark(plan, f, 'rustLeak', mid + w * 0.2, y - 0.95, 0.9, 1.8);
  } else if (roll < 0.52 && clear(mid, 0.3, f.y0 + 0.3, f.y1 - 0.3)) {
    // cable ladder with a bundle running up it
    for (const s of [-0.24, 0.24]) put(steel, mid + s, f.y0 + H / 2, 0.06, H - 0.04, 0.07, { out: 0.06 });
    for (let y = 0.45; y < H - 0.2; y += 0.42) put(steel, mid, f.y0 + y, 0.48, 0.04, 0.04, { out: 0.07 });
    put(steel, mid - 0.08, f.y0 + H / 2, H, 0.07, 0.07, { out: 0.02, shape: 'pipe', roll: Math.PI / 2 });
    put(steel, mid + 0.1, f.y0 + H / 2, H, 0.05, 0.05, { out: 0.02, shape: 'pipe', roll: Math.PI / 2 });
    put(steel, mid, f.y1 - 0.5, 0.72, 0.4, 0.14);
  } else if (roll < 0.72) {
    // bolted repair plate
    const pw = Math.min(w, 1.3 + rand() * 1.3), ph = 0.9 + rand() * 0.8;
    const a = mid + (rand() - 0.5) * (w - pw), y = f.y0 + 1.2 + rand() * 1.6;
    if (!clear(a, pw / 2, y - ph / 2, y + ph / 2)) return;
    put(steel, a, y, pw, ph, 0.06, { roll: (rand() - 0.5) * 0.05 });
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) put(steel, a + sx * (pw / 2 - 0.09), y + sy * (ph / 2 - 0.09), 0.07, 0.07, 0.05, { out: 0.025 });
    mark(plan, f, 'rustLeak', a, y - ph / 2 - 0.55, pw * 0.8, 1.2);
  } else if (roll < 0.84 && clear(mid, 0.6, f.y0 + 1.4, f.y0 + 3.2)) {
    // junction cabinet with a conduit off its top
    put(steel, mid, f.y0 + 2, 0.9, 1.15, 0.24, { cast: true });
    put(steel, mid, f.y0 + 2.6, 1.02, 0.08, 0.29);
    put(steel, mid + 0.25, (f.y0 + 2.6 + f.y1) / 2, f.y1 - f.y0 - 2.6, 0.08, 0.08, { out: 0.02, shape: 'pipe', roll: Math.PI / 2 });
    mark(plan, f, 'sootUp', mid, f.y0 + 3.4, 1.4, 1.8);
  } else if (rand() < 0.6 && clear(mid, 1, f.y0 + 1.5, f.y0 + 3.5)) {
    mark(plan, f, 'stencil', mid, f.y0 + 2.4, Math.min(2.2, w), Math.min(1.1, w / 2));
  } else {
    mark(plan, f, rand() < 0.5 ? 'cracks' : 'soot', mid, f.y0 + 1.6 + rand() * 1.6, Math.min(2.4, w), 2);
  }
}

/** Container sides, machine blocks, steel pocket walls and the platform skirts. */
function steelSide(site: Site, plan: KitPlan, f: Face, mat: KitMat): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 3);
  const put = placer(site, plan, f, rand);
  const H = f.y1 - f.y0;
  const big = H >= 4;
  for (const [from, to] of freeSpans(site, f, f.y0 + 0.1, f.y1 - 0.1, 0.16, false, 1)) {
    const mid = (from + to) / 2, len = to - from;
    put(mat, mid, f.y0 + 0.11, len, 0.22, 0.13);
    // the top rail ends flush with the roof: nothing to stand on or shoot past that is not there
    put(mat, mid, f.y1 - 0.12, len, 0.22, 0.14, { cast: true });
    const pitch = big ? 1.6 : 1.15;
    for (const a of grid(f, from, to, pitch)) put(mat, a, (f.y0 + f.y1) / 2, 0.16, H - 0.3, 0.09, { cast: big });
    for (const a of [from + 0.09, to - 0.09]) put(mat, a, (f.y0 + f.y1) / 2, 0.18, H - 0.02, 0.13, { cast: true });
    if (rand() < 0.5 && len > 2.5 && H > 2) {
      put(mat, mid, f.y0 + H * 0.62, len - 0.3, 0.09, 0.09, { out: 0.08, shape: 'pipe' });
      mark(plan, f, 'rustLeak', mid + (rand() - 0.5) * len * 0.5, f.y0 + H * 0.33, 0.8, H * 0.55);
    }
  }
}

/** Rail posts and top bars, and base and head plates on the deck columns. */
function steelwork(site: Site, plan: KitPlan, b: BoxDef): void {
  if (b.mat !== 'metal' || !isSolid(b) || b.pitch || b.yaw) return;
  const { x, y, z } = b.pos;
  const top = y + b.size.y / 2, foot = y - b.size.y / 2;
  const rand = rng(x, z, 37);
  const add = (px: number, py: number, pz: number, w: number, h: number, d: number, shape: Piece['shape'] = 'box', yaw = 0): void => {
    plan.pieces.push({ shape, mat: 'rust', x: px, y: py, z: pz, w, h, d, yaw, roll: 0, tilt: 0, cast: false, seed: rand(), y0: foot, y1: top });
  };
  const thin = Math.min(b.size.x, b.size.z), len = Math.max(b.size.x, b.size.z);
  if (thin < 0.2 && len > 2 && b.size.y >= 0.8 && b.size.y < 1.5) {
    const alongX = b.size.x >= b.size.z;
    add(x, top, z, len, thin + 0.06, thin + 0.06, 'pipe', alongX ? 0 : Math.PI / 2);
    const n = Math.round(len / 1.9);
    for (let i = 0; i <= n; i++) {
      const a = -len / 2 + 0.07 + ((len - 0.14) * i) / n;
      add(x + (alongX ? a : 0), y + 0.02, z + (alongX ? 0 : a), alongX ? 0.14 : 0.22, b.size.y + 0.04, alongX ? 0.22 : 0.14);
    }
  } else if (len <= 0.6 && b.size.y > 2 && site.level.boxes.some((o) => o !== b && Math.abs(o.pos.y - o.size.y / 2 - top) < 0.05 && Math.abs(o.pos.x - x) < o.size.x / 2 && Math.abs(o.pos.z - z) < o.size.z / 2)) {
    add(x, foot + 0.05, z, thin + 0.24, 0.1, len + 0.24);
    add(x, top - 0.09, z, thin + 0.22, 0.18, len + 0.22);
  }
}

/** Parapets and rooftop plant on the Vaults' slabs: from outside they are bare boxes against the sky. */
function roofPlant(plan: KitPlan, b: BoxDef): void {
  if (b.mat !== 'vault_roof' || b.pitch || b.yaw || b.size.y > 1 || Math.min(b.size.x, b.size.z) < 8) return;
  const rand = rng(b.pos.x, b.pos.z, 41);
  const top = b.pos.y + b.size.y / 2;
  const add = (x: number, z: number, w: number, h: number, d: number, shape: Piece['shape'] = 'box', yaw = 0, roll = 0): void => {
    plan.pieces.push({ shape, mat: 'concrete', x, y: top + h / 2 - 0.02, z, w, h, d, yaw, roll, tilt: 0, cast: false, seed: rand(), y0: top - 1, y1: top + 4 });
  };
  for (const [alongX, len, off] of [[true, b.size.x, b.size.z / 2], [true, b.size.x, -b.size.z / 2], [false, b.size.z, b.size.x / 2], [false, b.size.z, -b.size.x / 2]] as const) {
    for (let a = -len / 2; a < len / 2 - 2; a += 3 + rand() * 5) {
      const w = 1.5 + rand() * 3, at = Math.min(a + w / 2, len / 2 - w / 2), inset = off - Math.sign(off) * 0.25;
      if (rand() < 0.7) add(b.pos.x + (alongX ? at : inset), b.pos.z + (alongX ? inset : at), w, 0.4 + rand() * 1, 0.4, 'box', alongX ? 0 : Math.PI / 2);
    }
  }
  for (let i = Math.round((b.size.x * b.size.z) / 200); i > 0; i--) {
    const x = b.pos.x + (rand() - 0.5) * (b.size.x - 4), z = b.pos.z + (rand() - 0.5) * (b.size.z - 4);
    const kind = rand();
    if (kind < 0.45) add(x, z, 1.2 + rand() * 2.6, 0.9 + rand() * 2.4, 1.2 + rand() * 2, 'box', rand() < 0.5 ? 0 : Math.PI / 2);
    else if (kind < 0.75) add(x, z, 2 + rand() * 3.5, 0.7, 0.7, 'pipe', rand() < 0.5 ? 0 : Math.PI / 2);
    else {
      add(x, z, 2 + rand() * 2, 0.5, 0.5, 'pipe', 0, Math.PI / 2);
      plan.pieces[plan.pieces.length - 1]!.y = top + 1 + rand() * 0.6;
    }
  }
}

/** Low concrete cover and thick wall ends: a kerb only, so the silhouette the player shoots over stays true. */
function lowWall(site: Site, plan: KitPlan, f: Face): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 5);
  const put = placer(site, plan, f, rand);
  for (const [from, to] of freeSpans(site, f, f.y0 + 0.1, f.y0 + 0.5, 0.2, true, 0.8)) {
    put('concrete', (from + to) / 2, f.y0 + 0.11, to - from, 0.22, 0.13);
    for (const a of grid(f, from, to, 2)) put('rust', a, (f.y0 + f.y1) / 2, 0.14, f.y1 - f.y0 - 0.06, 0.07);
    mark(plan, f, 'wash', (from + to) / 2, f.y0 + 0.4, to - from, 0.8);
  }
}

/** Ash cliffs and the refinery-side of the Flats' perimeter: rock ribs, a jagged crest and wrecked steel. */
function cliff(site: Site, plan: KitPlan, f: Face): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 7);
  const put = placer(site, plan, f, rand);
  const H = f.y1 - f.y0;
  for (const [from, to] of freeSpans(site, f, f.y0 + 0.2, f.y0 + 2, 0.5, true, 2)) {
    for (let a = from + 1; a < to - 0.5; a += 2.4 + rand() * 2.6) {
      // foot: shallow, so it never stands far into the way
      const fw = Math.min(to - from, 2 + rand() * 2.6);
      put('ash', THREE.MathUtils.clamp(a, from + fw / 2, to - fw / 2), f.y0 + 0.5, fw, 1.6 + rand() * 1.2, 0.56, { shape: 'rock', out: -0.28 });
      // buttress: starts above head height and leans as far out as it likes
      const bh = 3 + rand() * (H - 4), d = 1.4 + rand() * 1.8;
      put('ash', a + (rand() - 0.5) * 2, f.y0 + HEADROOM + 0.3 + bh / 2 + rand() * Math.max(0, H - HEADROOM - 0.3 - bh), 2.2 + rand() * 3, bh, d, {
        shape: 'rock', out: -d / 2, roll: (rand() - 0.5) * 0.5, cast: true,
      });
      put('ash', a + (rand() - 0.5) * 3, f.y1 - 0.2 + rand() * 0.6, 2.4 + rand() * 4, 1.2 + rand() * 3.4, 2 + rand() * 2.5, { shape: 'rock', out: -2.2, roll: (rand() - 0.5) * 0.9, cast: true });
      if (rand() < 0.16) {
        // a hull rib or a girder lying against the rock
        const lean = (rand() - 0.5) * 0.9;
        put('rust', a + 1, f.y0 + 1.2, 0.22, 3.4 + rand() * 1.6, 0.14, { out: 0.04, roll: lean, cast: true });
        put('rust', a + 1.7, f.y0 + 0.7, 1.3 + rand(), 1.6, 0.07, { out: 0.06, roll: lean * 0.6, tilt: -0.1 });
      }
    }
  }
}

/** Dune sides: buried sheet piling and strata, all below the walkable top. */
function duneSide(site: Site, plan: KitPlan, f: Face): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 9);
  const put = placer(site, plan, f, rand);
  const H = f.y1 - f.y0;
  for (const [from, to] of freeSpans(site, f, f.y0 + 0.2, f.y1 - 0.2, 0.3, true, 1.5)) {
    let a = from + 0.3;
    while (a < to - 1) {
      const run = Math.min(to - 0.2 - a, 2 + rand() * 4);
      if (rand() < 0.45) {
        for (let s = 0.2; s < run; s += 0.46) {
          // some sheets torn out, the rest bent and sunk to different depths
          if (rand() < 0.22) continue;
          const h = H * (0.25 + rand() * 0.7);
          put('rust', a + s, f.y0 + h / 2 - 0.12, 0.3 + rand() * 0.14, h, 0.07, { out: s % 0.92 < 0.46 ? 0.02 : 0.07, roll: (rand() - 0.5) * 0.3, cast: true });
        }
        put('rust', a + run / 2, f.y0 + H * 0.34, run, 0.12, 0.08, { out: 0.13 });
      } else {
        for (let s = 0.6; s < run; s += 1.2 + rand()) {
          const h = Math.min(H - 0.1, 0.5 + rand() * H * 0.8);
          // never past the end of the stretch: around a corner it would stand in the open
          const w = Math.min(to - from, 1.2 + rand() * 1.6);
          put('ash', THREE.MathUtils.clamp(a + s, from + w / 2, to - w / 2), f.y0 + h * 0.4, w, h, 0.54, { shape: 'rock', out: -0.27 });
        }
      }
      a += run + 0.3 + rand() * 1.5;
    }
  }
}

/** Vault walls between the authored bays: steel ribs, conduit bundles and a fat wet main. */
function vaultWallKit(site: Site, plan: KitPlan, f: Face): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 11);
  const put = placer(site, plan, f, rand);
  const H = f.y1 - f.y0;
  if (f.y0 > 0.1) return;
  for (const [from, to] of freeSpans(site, f, 0.15, Math.min(H, 2.4), 0.26, true, 1)) {
    const mid = (from + to) / 2, len = to - from;
    put('vault_wall', mid, 0.14, len, 0.28, 0.12);
    mark(plan, f, 'wash', mid, 0.6, len, 1.2);
    for (const a of grid(f, from, to, 3.6)) {
      put('vault_roof', a, H / 2, 0.3, H - 0.04, 0.16, { cast: false });
      put('vault_roof', a, 0.25, 0.46, 0.5, 0.22);
      mark(plan, f, 'darkLeak', a + 0.55, 1.6, 0.8, 2.4);
    }
  }
  for (const [from, to] of freeSpans(site, f, 2.5, 3.9, 0.3, false, 1.2)) {
    const mid = (from + to) / 2, len = to - from;
    for (let i = 0; i < 3; i++) put(i === 1 ? 'rust' : 'vault_roof', mid, 2.65 + i * 0.16, len, 0.08, 0.08, { out: 0.17, shape: 'pipe' });
    put('rust', mid, 3.55, len, 0.3, 0.3, { out: 0.03, shape: 'pipe' });
    for (let a = from + 0.6; a < to - 0.3; a += 2.4) {
      put('vault_roof', a, 3.55, 0.12, 0.38, 0.36);
      put('vault_roof', a, 2.81, 0.07, 0.44, 0.27);
    }
    if (len > 3) mark(plan, f, 'darkLeak', mid + (rand() - 0.5) * len * 0.6, 2.4, 1.1, 2.3);
  }
}

/** The halls' outer walls stand over the yard as long dark slabs: pilasters above the perimeter break them up. */
function hallExterior(site: Site, plan: KitPlan, f: Face): void {
  if (f.y1 < 7 || f.len < 4) return;
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 43);
  const put = placer(site, plan, f, rand);
  const lo = Math.max(f.y0, 5);
  for (const a of grid(f, -f.len / 2, f.len / 2, 5.6)) {
    const q = facePoint(f, a, 0.8);
    // ground in front means this is a room's side, not the outside
    if (hasFloor(site, q.x, 0, q.z)) continue;
    const top = f.y1 + 0.5 + rand() * 0.9;
    put('concrete', a, (lo + top) / 2, 0.9, top - lo, 0.45);
  }
}

/** Broken coping along the top of a free-standing wall, with rebar where it has fallen off. */
function crown(site: Site, plan: KitPlan, bi: number): void {
  const b = site.level.boxes[bi]!;
  const thin = Math.min(b.size.x, b.size.z), len = Math.max(b.size.x, b.size.z);
  const y1 = b.pos.y + b.size.y / 2, y0 = b.pos.y - b.size.y / 2;
  if (b.pitch || b.yaw || thin > 1.6 || len < 3 || y1 < 5 || y1 - y0 < 4 || (b.mat !== 'concrete' && b.mat !== 'rust')) return;
  const alongX = b.size.x >= b.size.z;
  const rand = rng(b.pos.x, b.pos.z, 13);
  const at = (a: number): [number, number] => (alongX ? [b.pos.x + a, b.pos.z] : [b.pos.x, b.pos.z + a]);
  const yaw = alongX ? 0 : Math.PI / 2;
  const add = (mat: KitMat, a: number, y: number, w: number, h: number, d: number, roll = 0, tilt = 0, shape: Piece['shape'] = 'box', cast = true, across = 0): void => {
    const [x, z] = at(a);
    plan.pieces.push({ shape, mat, x: x + (alongX ? 0 : across), y, z: z + (alongX ? across : 0), w, h, d, yaw, roll, tilt, cast, seed: rand(), y0, y1 });
  };
  // a hair different per wall, so two copings meeting at a corner do not fight for the same plane
  const jitter = (bi % 7) * 0.006;
  // piers standing proud of the coping, on the same grid as the ribs below them
  const origin = alongX ? b.pos.x : b.pos.z;
  for (let k = Math.ceil((origin - len / 2) / 5.6 - 0.5); k * 5.6 + 2.8 < origin + len / 2 - 0.4; k++) {
    const a = k * 5.6 + 2.8 - origin;
    const [x, z] = at(a);
    if (a > -len / 2 + 0.4 && isFree(site, x, y1 + 0.3, z, b) && rand() < 0.8) add('concrete', a, y1 + 0.25 + jitter, 0.62, 0.75 + rand() * 0.35, thin + 0.5);
  }
  let a = -len / 2;
  while (a < len / 2 - 0.6) {
    const w = Math.min(len / 2 - a, 1.4 + rand() * 3);
    const [x, z] = at(a + w / 2);
    if (isFree(site, x, y1 + 0.15, z, b)) {
      const broken = rand() < 0.16;
      if (!broken) {
        const h = 0.3 + jitter + (rand() < 0.2 ? 0.24 : 0);
        add('concrete', a + w / 2, y1 + h / 2 - 0.03, w - 0.1, h, thin + 0.36, rand() < 0.12 ? (rand() - 0.5) * 0.07 : 0);
        if (rand() < 0.25) add('rust', a + w / 2, y1 + h + 0.45, 0.09, 1, 0.09, (rand() - 0.5) * 0.2);
      } else {
        for (let s = 0.25; s < w - 0.2; s += 0.3 + rand() * 0.4) {
          add('rust', a + s, y1 + 0.2, 0.025, 0.4 + rand() * 0.45, 0.025, (rand() - 0.5) * 0.9, (rand() - 0.5) * 0.7, 'box', false, (rand() - 0.5) * thin * 0.6);
        }
        add('concrete', a + w * 0.4, y1 + 0.05, 0.6 + rand() * 0.6, 0.3 + rand() * 0.35, thin * 0.9, (rand() - 0.5) * 0.4, 0, 'rock');
      }
    }
    a += w;
  }
}

export function planKit(site: Site): KitPlan {
  const plan: KitPlan = { pieces: [], marks: [] };
  for (const f of site.faces) {
    const b = f.box;
    const H = f.y1 - f.y0;
    if (b.mat === 'vault_wall') {
      vaultWallKit(site, plan, f);
      hallExterior(site, plan, f);
    }
    else if (b.mat === 'ash') {
      if (H >= 8) cliff(site, plan, f);
      else duneSide(site, plan, f);
    } else if (b.mat === 'concrete') {
      if (H >= 4) refineryWall(site, plan, f, 'rust');
      else if (Math.min(b.size.x, b.size.z) < 1.5 || H < 2.5) lowWall(site, plan, f);
    } else if ((b.mat === 'metal' || b.mat === 'rust') && H >= 2.4 && !isContainer(b, site.level.boxes)) {
      if (H >= 5.5) refineryWall(site, plan, f, 'rust');
      // platform and block trim in the one steel material: a second would cost a draw call per chunk
      // trim in the other steel, so the frame reads against its panel
      else steelSide(site, plan, f, b.mat === 'rust' ? 'metal' : 'rust');
    }
  }
  site.level.boxes.forEach((b, i) => {
    crown(site, plan, i);
    steelwork(site, plan, b);
    roofPlant(plan, b);
  });
  return plan;
}

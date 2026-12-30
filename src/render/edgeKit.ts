/**
 * What turns bare edge boxes into built things: girders and trim round the raised decks, stringers and cleats
 * on the steel ramps, rubble lips on the ash dunes, shipping-container fittings and the roof structure of the
 * Vaults halls. Found from the level's boxes (never from their ids), planned as wall-kit pieces so it shares
 * the kit's merged meshes. Looks only: nothing here collides.
 */
import * as THREE from 'three';
import type { BoxDef } from '../content/levelTypes';
import { boxMatrix, isSolid } from './boxForm';
import { vaultHalls, type Hall } from './vaultLights';
import { grid, HEADROOM, type KitMat, type KitPlan, type Piece } from './wallKit';
import { facePoint, freeSpans, hasFloor, inZones, isFree, rng, sectorOf, type Face, type Site } from './wallPlan';

/** Highest a cleat stands over its tread (m). */
export const CLEAT = 0.024;
/** Nothing under a Vaults deck may hang lower than this: the Matriarch walks there (m). */
export const VAULT_CLEAR = 4.25;
/** Steel ramps only get legs where there is no room to walk under them anyway (m). */
const LEG_UNDER = 1.15;

const P = new THREE.Vector3();

interface Opts {
  yaw?: number;
  roll?: number;
  tilt?: number;
  shape?: Piece['shape'];
  coarse?: boolean;
}

type Add = (mat: KitMat, x: number, y: number, z: number, w: number, h: number, d: number, o?: Opts) => void;

/** Adds pieces; `y0`/`y1` are padded, or the wall shader's foot and top grime would band every small part. */
function adder(plan: KitPlan, rand: () => number): Add {
  return (mat, x, y, z, w, h, d, o = {}) => {
    plan.pieces.push({ shape: o.shape ?? 'box', mat, x, y, z, w, h, d, yaw: o.yaw ?? 0, roll: o.roll ?? 0, tilt: o.tilt ?? 0, cast: false, seed: rand(), y0: y - 6, y1: y + 6, coarse: o.coarse });
  };
}

export const isRamp = (b: BoxDef): boolean => !!b.pitch && isSolid(b);

/** A free-standing steel block of a shipping container's build (or a load stacked on one). */
export function isContainer(b: BoxDef, boxes: readonly BoxDef[]): boolean {
  if (b.mat !== 'rust' || b.pitch || !isSolid(b) || Math.min(b.size.x, b.size.z) < 2.5 || b.size.y > 4.2) return false;
  if (b.size.y >= 2.4) return true;
  const foot = b.pos.y - b.size.y / 2;
  return boxes.some((o) => o !== b && o.mat === 'rust' && o.size.y >= 2.4 && o.size.y <= 4.2 && Math.abs(o.pos.y + o.size.y / 2 - foot) < 0.11 && Math.abs(o.pos.x - b.pos.x) < o.size.x / 2 && Math.abs(o.pos.z - b.pos.z) < o.size.z / 2);
}

// ---------------------------------------------------------------------------
// Ramps
// ---------------------------------------------------------------------------

/** A ramp in its own terms: `u` runs up the slope from the low end, `lx` across it, `ly` out of the tread. */
export interface Slope {
  box: BoxDef;
  w: number;
  len: number;
  /** Half thickness: the tread is at ly = +half. */
  half: number;
  at: (u: number, lx: number, ly: number) => THREE.Vector3;
  /** World height of the tread's middle line. */
  treadY: (u: number) => number;
}

export function slopeOf(b: BoxDef): Slope {
  const m = boxMatrix(b);
  const dir = Math.sign(b.pitch!);
  const len = b.size.z, half = b.size.y / 2;
  const at = (u: number, lx: number, ly: number): THREE.Vector3 => new THREE.Vector3(lx, ly, dir * (len / 2 - u)).applyMatrix4(m);
  return { box: b, w: b.size.x, len, half, at, treadY: (u) => at(u, 0, half).y };
}

/** A piece lying in the ramp's plane: `w` across it, `h` out of it, `d` along the slope. */
function onSlope(add: Add, s: Slope, mat: KitMat, u: number, lx: number, ly: number, w: number, h: number, d: number, shape?: Piece['shape']): void {
  const p = s.at(u, lx, ly);
  add(mat, p.x, p.y, p.z, w, h, d, { yaw: s.box.yaw ?? 0, tilt: s.box.pitch!, shape, coarse: true });
}

/** Is the side of the ramp open, or is it buried against a deck or a wall? */
function flankOpen(site: Site, s: Slope, side: number): boolean {
  let open = 0;
  for (const k of [0.3, 0.5, 0.7]) {
    const p = s.at(s.len * k, side * (s.w / 2 + 0.12), s.half - 0.1);
    if (!site.solid(P.copy(p), s.box)) open++;
  }
  return open >= 2;
}

function steelRamp(site: Site, plan: KitPlan, s: Slope): void {
  const b = s.box;
  const add = adder(plan, rng(b.pos.x, b.pos.z, 51));
  const clear = (u: number, lx: number): boolean => {
    const p = s.at(u, lx, s.half);
    return !inZones(site.zones, p.x, p.y + 0.05, p.z);
  };
  // cleats welded across the tread
  for (let u = 0.55; u < s.len - 0.3; u += 0.68) {
    if (clear(u, 0)) onSlope(add, s, 'rust', u, 0, s.half + CLEAT - 0.02, s.w - 0.4, 0.04, 0.06);
  }
  // side stringers: web, two flanges, stiffeners and bolt heads; flush with the tread, so no rail is promised
  const cut = s.len - 0.04;
  for (const side of [-1, 1]) {
    if (!flankOpen(site, s, side)) continue;
    const edge = side * (s.w / 2);
    onSlope(add, s, 'rust', s.len / 2, edge + side * 0.015, s.half - 0.205, 0.05, 0.4, cut);
    onSlope(add, s, 'rust', s.len / 2, edge + side * 0.035, s.half - 0.013, 0.1, 0.045, cut);
    onSlope(add, s, 'rust', s.len / 2, edge + side * 0.035, s.half - 0.39, 0.1, 0.05, cut);
    for (let u = 0.7; u < s.len - 0.2; u += 1.15) {
      onSlope(add, s, 'rust', u, edge + side * 0.05, s.half - 0.2, 0.04, 0.33, 0.08);
      for (const ly of [-0.1, -0.3]) onSlope(add, s, 'rust', u + 0.13, edge + side * 0.048, s.half + ly, 0.03, 0.05, 0.05);
    }
  }
  // cross members under the tread
  for (let u = 1; u < s.len - 0.4; u += 1.6) {
    const under = s.at(u, 0, -s.half);
    if (!hasRoom(site, under.x, under.y - 0.16, under.z, b)) continue;
    onSlope(add, s, 'rust', u, 0, -s.half - 0.06, s.w - 0.1, 0.13, 0.1);
  }
  const yaw = b.yaw ?? 0;
  // landing plates over the joints at both ends
  for (const [u, out] of [[0, -1], [s.len, 1]] as const) {
    const end = s.at(u, 0, s.half);
    const up = s.at(u + out, 0, s.half);
    const dx = up.x - end.x, dz = up.z - end.z, l = Math.hypot(dx, dz);
    const x = end.x + (dx / l) * 0.2, z = end.z + (dz / l) * 0.2;
    if (!hasFloor(site, x, Math.round(end.y * 100) / 100, z) || inZones(site.play, x, end.y + 0.05, z)) continue;
    add('rust', x, end.y - 0.001, z, s.w - 0.16, 0.024, 0.44, { yaw });
    for (const k of [-0.42, -0.14, 0.14, 0.42]) add('rust', x + Math.cos(yaw) * k * s.w, end.y + 0.012, z - Math.sin(yaw) * k * s.w, 0.06, 0.016, 0.06, { yaw });
  }
  // a pair of legs and a tie where the underside is too low to walk under
  const rise = Math.abs(Math.sin(b.pitch!));
  const thick = b.size.y / Math.cos(b.pitch!);
  const foot = s.treadY(0);
  const u = (LEG_UNDER + thick) / rise;
  if (u > s.len - 0.5) return;
  const legs: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const p = s.at(u, side * (s.w / 2 - 0.12), -s.half);
    if (hasFloor(site, p.x, Math.round(foot * 100) / 100, p.z) && isFree(site, p.x, foot + 0.5, p.z, b)) legs.push(p);
  }
  for (const p of legs) {
    const h = p.y - foot + 0.06;
    add('rust', p.x, foot + h / 2, p.z, 0.16, h, 0.16, { yaw });
    add('rust', p.x, foot + 0.03, p.z, 0.34, 0.06, 0.34, { yaw });
  }
  if (legs.length === 2) {
    const [a, c] = legs as [THREE.Vector3, THREE.Vector3];
    const span = Math.hypot(c.x - a.x, c.z - a.z), lean = Math.atan2(a.y - foot - 0.15, span);
    for (const sign of [-1, 1]) add('rust', (a.x + c.x) / 2, (a.y + foot) / 2, (a.z + c.z) / 2, span / Math.cos(lean), 0.07, 0.05, { yaw, roll: sign * lean });
  }
}

/** Room for something hanging under a deck or ramp: drawn geometry is not in the way. */
function hasRoom(site: Site, x: number, y: number, z: number, skip: BoxDef): boolean {
  return !site.solid(P.set(x, y, z), skip);
}

/** Dune ramps: packed rubble banked against the flanks and a broken lip along the top of them. No steel. */
function ashRamp(site: Site, plan: KitPlan, s: Slope): void {
  const b = s.box;
  const rand = rng(b.pos.x, b.pos.z, 53);
  const add = adder(plan, rand);
  const yaw = b.yaw ?? 0;
  const foot = s.treadY(0);
  for (const side of [-1, 1]) {
    if (!flankOpen(site, s, side)) continue;
    const edge = side * (s.w / 2);
    for (let u = 0.3; u < s.len - 0.2; u += 0.85 + rand() * 0.5) {
      const p = s.at(u, edge - side * 0.04, s.half);
      if (inZones(site.zones, p.x, p.y, p.z)) continue;
      // lip: half sunk in the tread, ankle high at most
      if (rand() < 0.8) onSlope(add, s, 'ash', u, edge - side * 0.04, s.half + 0.01, 0.34 + rand() * 0.14, 0.12 + rand() * 0.22, 0.4 + rand() * 0.45, 'rock');
      // flat slabs packed in courses down the bare flank
      const top = p.y - foot;
      // where the flank is barely ankle high the lip is enough
      for (let y = 0.17; top > 0.45 && y < top - 0.12; y += 0.4) {
        const d = 1.15 + rand() * 0.6, along = u + (rand() - 0.5) * 0.4;
        const at = y + (rand() - 0.5) * 0.06;
        // the slab lies level: its downhill end must not stand proud of the sloping tread
        const h = Math.min(0.46, (top - y) * 1.6, 2 * (s.treadY(Math.max(0, along - d / 2)) - foot + 0.14 - at));
        if (h < 0.22) continue;
        const q = s.at(along, edge, s.half);
        // low courses are short stones, not planks
        add('ash', q.x, foot + at, q.z, 0.4 + rand() * 0.14, h, Math.min(d, h * 4), { yaw, shape: 'rock', coarse: true });
      }
      // fallen stones at the foot
      if (rand() < 0.22) {
        const q = s.at(u, edge + side * (0.12 + rand() * 0.14), s.half);
        add('ash', q.x, foot + 0.04, q.z, 0.3 + rand() * 0.14, 0.14 + rand() * 0.14, 0.3 + rand() * 0.3, { yaw: rand() * 6.3, shape: 'rock', coarse: true });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Decks
// ---------------------------------------------------------------------------

const topOf = (b: BoxDef): number => b.pos.y + b.size.y / 2;

/** Flat tops a ramp leads up to, with their neighbours at the same height. */
export function raisedDecks(site: Site): BoxDef[] {
  const flat = site.level.boxes.filter((b) => isSolid(b) && !b.pitch && !b.yaw && b.mat !== 'vault_roof' && topOf(b) > 1 && Math.min(b.size.x, b.size.z) >= 1.5);
  const found = new Set<BoxDef>();
  for (const r of site.level.boxes.filter(isRamp)) {
    const s = slopeOf(r);
    const end = s.at(s.len, 0, s.half);
    for (const b of flat) {
      if (Math.abs(topOf(b) - end.y) < 0.05 && Math.abs(end.x - b.pos.x) <= b.size.x / 2 + 0.6 && Math.abs(end.z - b.pos.z) <= b.size.z / 2 + 0.6) found.add(b);
    }
  }
  const queue = [...found];
  for (const a of queue) {
    for (const b of flat) {
      if (found.has(b) || Math.abs(topOf(a) - topOf(b)) > 0.02) continue;
      if (Math.abs(a.pos.x - b.pos.x) > (a.size.x + b.size.x) / 2 + 0.05 || Math.abs(a.pos.z - b.pos.z) > (a.size.z + b.size.z) / 2 + 0.05) continue;
      found.add(b);
      queue.push(b);
    }
  }
  return [...found];
}

/** The stretches of a deck's four sides with a drop beside them, as faces (y1 = the deck top). */
export function dropEdges(site: Site, b: BoxDef): { f: Face; from: number; to: number }[] {
  const out: { f: Face; from: number; to: number }[] = [];
  const top = topOf(b);
  for (const [nx, nz, off, len] of [[1, 0, b.size.x / 2, b.size.z], [-1, 0, b.size.x / 2, b.size.z], [0, 1, b.size.z / 2, b.size.x], [0, -1, b.size.z / 2, b.size.x]] as const) {
    const f: Face = { box: b, bi: 0, side: 0, cx: b.pos.x + nx * off, cz: b.pos.z + nz * off, tx: -nz || 0, tz: nx, nx, nz, len, y0: top - b.size.y, y1: top, sector: sectorOf(b) };
    const n = Math.max(1, Math.round(len / 0.25)), step = len / n;
    let start: number | null = null;
    for (let i = 0; i <= n; i++) {
      let open = false;
      if (i < n) {
        const q = facePoint(f, -len / 2 + (i + 0.5) * step, 0.2);
        open = !site.solid(P.set(q.x, top - 0.25, q.z), b);
      }
      if (open && start === null) start = -len / 2 + i * step;
      else if (!open && start !== null) {
        const end = -len / 2 + i * step;
        if (end - start >= 0.7) out.push({ f, from: start, to: end });
        start = null;
      }
    }
  }
  return out;
}

function deckEdge(site: Site, plan: KitPlan, f: Face, from: number, to: number): void {
  const b = f.box;
  const rand = rng(b.pos.x, b.pos.z, f.nx * 3 + f.nz, from);
  const add = adder(plan, rand);
  const yaw = Math.atan2(f.nx, f.nz);
  const top = f.y1;
  const thin = b.size.y <= 0.5;
  const put = (mat: KitMat, a: number, y: number, w: number, h: number, d: number, out: number, o: Opts = {}): void => {
    const q = facePoint(f, a, out);
    add(mat, q.x, y, q.z, w, h, d, { yaw, ...o });
  };
  const mid = (from + to) / 2, len = to - from;
  if (b.mat === 'ash') {
    for (let a = from + 0.3; a < to - 0.3; a += 0.6 + rand() * 0.9) {
      const q = facePoint(f, a, -0.04);
      if (inZones(site.zones, q.x, top + 0.1, q.z) || rand() < 0.2) continue;
      // small enough to be a lump of twenty faces: a split block reads as a plank up here
      put('ash', a, top + 0.01, Math.min(0.26 + rand() * 0.18, 2 * Math.min(a - from, to - a)), 0.16 + rand() * 0.2, 0.28 + rand() * 0.16, -0.04, { shape: 'rock' });
    }
    return;
  }
  // the authored railing girders of the Vaults already dress an edge they run along
  let busy = 0, n = 0;
  for (let a = from + 0.2; a < to; a += 0.5, n++) {
    const q = facePoint(f, a, 0.1);
    if (inZones(site.zones, q.x, top - 0.2, q.z)) busy++;
  }
  const dressed = busy > n * 0.5;
  // worn angle iron along the lip, and a kick plate where a rail's collider stands
  put('rust', mid, top - 0.004, len, 0.024, 0.15, -0.07);
  const kick = facePoint(f, mid, 0.03);
  if (!inZones(site.zones, kick.x, top + 0.1, kick.z) && site.level.boxes.some((o) => o.mat === 'invisible' && Math.abs(o.pos.y - top - 0.1) < o.size.y / 2 && Math.abs(kick.x - o.pos.x) < o.size.x / 2 && Math.abs(kick.z - o.pos.z) < o.size.z / 2)) {
    put('rust', mid, top + 0.09, len - 0.04, 0.17, 0.03, 0.02);
    for (let a = from + 0.1; a < to; a += 1.9) put('rust', a, top + 0.1, 0.09, 0.2, 0.06, 0.03);
  }
  if (dressed) return;
  if (thin) {
    // a channel girder over the slab's edge
    put('rust', mid, top - 0.21, len, 0.4, 0.04, 0.012);
    put('rust', mid, top - 0.022, len, 0.05, 0.1, 0.03);
    put('rust', mid, top - 0.41, len, 0.05, 0.1, 0.03);
    for (let a = from + 0.35; a < to - 0.2; a += 1.25) {
      put('rust', a, top - 0.215, 0.07, 0.34, 0.05, 0.045);
      for (const u of [-0.11, 0.11]) for (const y of [0.1, 0.33]) put('rust', a + u, top - y, 0.045, 0.045, 0.03, 0.042);
    }
    return;
  }
  // a thick deck has its rails and ribs from the wall kit: gussets and bolts under the top one
  for (let a = from + 0.5; a < to - 0.4; a += 2.3) {
    const q = facePoint(f, a, 0.1);
    if (!isFree(site, q.x, top - 0.4, q.z, b)) continue;
    put('rust', a, top - 0.31, 0.3, 0.16, 0.12, 0.055);
    put('rust', a, top - 0.48, 0.14, 0.2, 0.09, 0.045);
    for (const u of [-0.4, 0, 0.4]) put('rust', a + u, top - 0.12, 0.06, 0.06, 0.04, 0.15);
  }
}

/** Beams under a thin deck, and knee braces off the columns that carry it. */
function underDeck(site: Site, plan: KitPlan, b: BoxDef): void {
  if (b.size.y > 0.5) return;
  const add = adder(plan, rng(b.pos.x, b.pos.z, 57));
  const under = topOf(b) - b.size.y;
  const vaults = b.mat === 'grate';
  const alongX = b.size.x >= b.size.z;
  const long = Math.max(b.size.x, b.size.z), short = Math.min(b.size.x, b.size.z);
  const yaw = alongX ? 0 : -Math.PI / 2;
  const at = (a: number, c: number): [number, number] => (alongX ? [b.pos.x + a, b.pos.z + c] : [b.pos.x + c, b.pos.z + a]);
  const n = Math.round(long / 2.6);
  for (let i = 0; i <= n; i++) {
    const a = -long / 2 + 0.2 + ((long - 0.4) * i) / n;
    const [x, z] = at(a, 0);
    add('rust', x, under - 0.09, z, 0.1, 0.19, short - 0.12, { yaw });
  }
  for (const side of [-1, 1]) {
    for (let a = -long / 2; a < long / 2 - 0.1; a += 8) {
      const l = Math.min(8, long / 2 - a);
      const [x, z] = at(a + l / 2, side * (short / 2 - 0.3));
      add('rust', x, under - 0.1, z, l, 0.21, 0.08, { yaw });
    }
  }
  // the lowest a brace may reach: over heads, and over the Matriarch's in the Vaults
  const drop = Math.min(0.34, under - Math.max(HEADROOM, vaults ? VAULT_CLEAR : 0) - 0.08);
  if (drop < 0.14) return;
  for (const c of site.level.boxes) {
    if (!isSolid(c) || c.pitch || Math.max(c.size.x, c.size.z) > 0.6 || Math.abs(topOf(c) - under) > 0.05) continue;
    if (Math.abs(c.pos.x - b.pos.x) > b.size.x / 2 || Math.abs(c.pos.z - b.pos.z) > b.size.z / 2) continue;
    const half = (alongX ? c.size.x : c.size.z) / 2;
    for (const s of [-1, 1]) {
      const a = s * (half + drop / 2);
      add('rust', c.pos.x + (alongX ? a : 0), under - drop / 2 - 0.02, c.pos.z + (alongX ? 0 : a), drop * Math.SQRT2, 0.08, 0.1, { yaw, roll: (s * Math.PI) / 4 });
    }
  }
}

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------

function container(site: Site, plan: KitPlan, b: BoxDef): void {
  const rand = rng(b.pos.x, b.pos.z, 59);
  const add = adder(plan, rand);
  const yaw = b.yaw ?? 0;
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  const y1 = topOf(b), y0 = y1 - b.size.y, H = b.size.y;
  const squat = H < 2.4;
  const rail = squat ? 0.12 : 0.2;
  // local +x, -x, +z, -z
  const sides: [number, number, number, number][] = [
    [c, -sn, b.size.x / 2, b.size.z],
    [-c, sn, b.size.x / 2, b.size.z],
    [sn, c, b.size.z / 2, b.size.x],
    [-sn, -c, b.size.z / 2, b.size.x],
  ];
  const endsOnZ = b.size.z >= b.size.x;
  sides.forEach(([nx, nz, off, len], side) => {
    const f: Face = { box: b, bi: 0, side, cx: b.pos.x + nx * off, cz: b.pos.z + nz * off, tx: -nz, tz: nx, nx, nz, len, y0, y1, sector: sectorOf(b) };
    const faceYaw = Math.atan2(nx, nz);
    const put = (mat: KitMat, a: number, y: number, w: number, h: number, d: number, out: number, o: Opts = {}): void => {
      const q = facePoint(f, a, out);
      if (!isFree(site, q.x, y, q.z, b)) return;
      add(mat, q.x, y, q.z, w, h, d, { yaw: faceYaw, ...o });
    };
    // rails and corner posts in short lengths, so one crate against the side does not take the whole run away
    const n = Math.ceil(len / 1.5), seg = len / n;
    for (let i = 0; i < n; i++) {
      const a = -len / 2 + (i + 0.5) * seg;
      put('metal', a, y0 + rail / 2 + 0.01, seg, rail, 0.09, 0.025);
      put('metal', a, y1 - rail / 2 - 0.004, seg, rail, 0.09, 0.025);
    }
    for (const s of [-1, 1]) {
      const a = s * (len / 2 - 0.07);
      put('metal', a, (y0 + y1) / 2, 0.15, H - 0.04, 0.09, 0.028);
      for (const y of [y0 + 0.1, y1 - 0.092]) put('metal', a, y, 0.22, 0.18, 0.15, 0.025);
    }
    const doorEnd = side === (endsOnZ ? 2 : 0) && !squat;
    const long = len > (endsOnZ ? b.size.x : b.size.z);
    const mid = (y0 + y1) / 2, tall = H - rail * 2 - 0.02;
    if (!doorEnd) {
      // corrugated sheet: a rib every third of a metre
      const count = Math.floor((len - 0.4) / 0.34);
      for (let i = 0; i < count; i++) put('rust', ((i + 0.5) / count - 0.5) * (len - 0.4), mid, 0.17, tall, 0.06, 0.012);
      if (long && !squat) {
        // forklift pockets in the bottom rail
        for (const s of [-1, 1]) {
          const a = s * Math.min(1.1, len * 0.2);
          put('rust', a, y0 + 0.245, 0.58, 0.05, 0.11, 0.035);
          for (const u of [-0.265, 0.265]) put('rust', a + u, y0 + 0.13, 0.05, 0.2, 0.11, 0.035);
        }
      }
      return;
    }
    // doors: a wide block reads as two boxes side by side
    const sets = len >= 4.4 ? 2 : 1;
    const dw = (len - 0.28) / sets;
    for (let k = 0; k < sets; k++) {
      const cx = -len / 2 + 0.14 + (k + 0.5) * dw;
      put('rust', cx, mid, 0.05, tall, 0.05, 0.015);
      if (k) put('metal', cx - dw / 2, mid, 0.18, tall, 0.09, 0.025);
      for (const leaf of [-1, 1]) {
        for (const rod of [0.14, 0.34]) {
          const a = cx + leaf * dw * rod;
          put('metal', a, mid, H - 0.12, 0.05, 0.05, 0.055, { shape: 'pipe', roll: Math.PI / 2 });
          for (const y of [y0 + rail + 0.05, y0 + H * 0.4, y1 - rail - 0.05]) put('rust', a, y, 0.11, 0.08, 0.08, 0.035);
          put('metal', a - leaf * 0.14, y0 + Math.min(1.25, H * 0.42), 0.32, 0.045, 0.035, 0.085);
        }
        for (let i = 0; i < 4; i++) put('metal', cx + leaf * (dw / 2 - 0.09), y0 + rail + 0.2 + (i * (tall - 0.4)) / 3, 0.12, 0.16, 0.05, 0.02);
        put('rust', cx + leaf * dw * 0.24, mid + H * 0.14, dw * 0.42, 0.07, 0.04, 0.01);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Vaults roof line
// ---------------------------------------------------------------------------

/** Halls this high carry trusses; lower passages only the cornice. */
const TRUSS_HALL = 10;
const TRUSS_DEPTH = 1;

/** Cornice beam, corbels, gutter and service runs where a hall's walls meet its ceiling, with growth on them. */
function cornice(site: Site, plan: KitPlan, f: Face, hall: Hall): void {
  const rand = rng(f.box.pos.x, f.box.pos.z, f.side, 61);
  const add = adder(plan, rand);
  const yaw = Math.atan2(f.nx, f.nz);
  const h = hall.h;
  const big = h >= TRUSS_HALL;
  const put = (mat: KitMat, a: number, y: number, w: number, ht: number, d: number, out: number, o: Opts = {}): void => {
    const q = facePoint(f, a, out);
    add(mat, q.x, y, q.z, w, ht, d, { yaw, ...o });
  };
  for (const [from, to] of freeSpans(site, f, h - 1.3, h - 0.08, 0.45, false, 1.2)) {
    const n = Math.ceil((to - from) / 7), seg = (to - from) / n;
    for (let i = 0; i < n; i++) {
      const a = from + (i + 0.5) * seg;
      put('vault_wall', a, h - 0.26, seg, 0.5, 0.46, 0.22);
      put('vault_roof', a, h - 0.56, seg - 0.02, 0.11, 0.3, 0.13);
      // gutter under the cornice, and the main run below it
      put(i % 3 === 1 ? 'rust' : 'vault_wall', a, h - 0.82, seg, 0.24, 0.24, 0.34, { shape: 'pipe' });
      if (big) put('rust', a, h - 1.45, seg, 0.12, 0.12, 0.13, { shape: 'pipe' });
    }
    for (const a of grid(f, from, to, 3.6)) {
      put('vault_wall', a, h - 0.7, 0.44, 0.4, 0.54, 0.25);
      put('vault_wall', a, h - 1.08, 0.34, 0.38, 0.28, 0.13);
      if (rand() < 0.4) {
        // roots spilling over the edge, moss packed behind them
        const u = a + (rand() - 0.5) * 2;
        if (u > from + 0.5 && u < to - 0.5) {
          put('roots', u, h - 0.54, 0.5 + rand() * 0.9, 0.22 + rand() * 0.2, 0.3, 0.34, { shape: 'rock' });
          for (let k = 2 + Math.floor(rand() * 4); k > 0; k--) {
            const long = 0.4 + rand() * (big ? 2.4 : 0.7);
            put('roots', u + (rand() - 0.5) * 0.7, h - 0.55 - long / 2, 0.035 + rand() * 0.03, long, 0.035, 0.4 + rand() * 0.1, { roll: (rand() - 0.5) * 0.25 });
          }
        }
      }
    }
  }
}

/** Trusses across each hall between the lamp rows, and a duct or two running the other way. */
function hallRoof(site: Site, plan: KitPlan, hall: Hall): void {
  if (hall.h < 5.5 || Math.min(hall.w, hall.d) < 8) return;
  const rand = rng(hall.x, hall.z, 67);
  const add = adder(plan, rand);
  const h = hall.h;
  // the slab runs to the middle of its walls
  const x0 = hall.x - hall.w / 2 + 1, x1 = hall.x + hall.w / 2 - 1;
  const z0 = hall.z - hall.d / 2 + 1, z1 = hall.z + hall.d / 2 - 1;
  // the authored girder-and-duct rows hang at their own lines: keep clear of them
  const taken = site.level.props.filter((p) => /ceiling_(beam|duct)/.test(p.asset) && p.pos.x > x0 && p.pos.x < x1).map((p) => p.pos.z);
  const big = h >= TRUSS_HALL;
  // lamp strips hang at (i + 0.5) * 8, so the ribs run on the lines between them
  for (let z = Math.ceil((z0 + 1) / 8) * 8; z < z1 - 1; z += 8) {
    if (taken.some((t) => Math.abs(t - z) < 2.8)) continue;
    const n = Math.ceil((x1 - x0) / 9.6), seg = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * seg;
      add('vault_roof', x, h - 0.12, z, seg, 0.26, big ? 0.36 : 0.3);
      if (!big) continue;
      add('vault_wall', x, h - TRUSS_DEPTH, z, seg, 0.16, 0.24);
      const bays = Math.round(seg / 3), bw = seg / bays, rise = TRUSS_DEPTH - 0.3;
      for (let k = 0; k < bays; k++) {
        const bx = x - seg / 2 + (k + 0.5) * bw;
        add('vault_wall', bx - bw / 2, h - TRUSS_DEPTH / 2 - 0.1, z, 0.11, rise + 0.08, 0.13);
        add('vault_roof', bx, h - TRUSS_DEPTH / 2 - 0.1, z, Math.hypot(bw, rise), 0.09, 0.09, { roll: (k % 2 ? -1 : 1) * Math.atan2(rise, bw) });
      }
    }
  }
  if (!big) return;
  for (const [k, mat] of [[0.22, 'vault_wall'], [0.76, 'rust']] as const) {
    const x = Math.round((x0 + (x1 - x0) * k) / 8) * 8;
    if (x < x0 + 2 || x > x1 - 2) continue;
    const n = Math.ceil((z1 - z0) / 8), seg = (z1 - z0) / n;
    for (let i = 0; i < n; i++) {
      const z = z0 + (i + 0.5) * seg;
      if (inZones(site.zones, x, h - 0.45, z)) continue;
      add(mat, x, h - 0.46, z, seg, 0.62, 0.62, { shape: 'pipe', yaw: Math.PI / 2 });
      add('vault_roof', x, h - 0.44, z - seg / 2 + 0.3, 0.76, 0.76, 0.16);
      add('vault_roof', x, h - 0.1, z - seg / 2 + 0.3, 0.1, 0.3, 0.1);
    }
  }
}

function vaultRoofs(site: Site, plan: KitPlan): void {
  const halls = vaultHalls(site.level).filter((r) => r.h >= 5.5);
  for (const f of site.faces) {
    if (f.box.mat !== 'vault_wall') continue;
    const q = facePoint(f, 0, 0.7);
    const hall = halls.find((r) => Math.abs(q.x - r.x) < r.w / 2 && Math.abs(q.z - r.z) < r.d / 2 && Math.abs(f.y1 - r.h) < 0.05);
    if (hall) cornice(site, plan, f, hall);
  }
  for (const hall of halls) hallRoof(site, plan, hall);
}

export function planEdges(site: Site): KitPlan {
  const plan: KitPlan = { pieces: [], marks: [] };
  for (const b of site.level.boxes) {
    if (isRamp(b)) (b.mat === 'ash' ? ashRamp : steelRamp)(site, plan, slopeOf(b));
    else if (isContainer(b, site.level.boxes)) container(site, plan, b);
  }
  for (const b of raisedDecks(site)) {
    for (const { f, from, to } of dropEdges(site, b)) deckEdge(site, plan, f, from, to);
    underDeck(site, plan, b);
  }
  vaultRoofs(site, plan);
  return plan;
}

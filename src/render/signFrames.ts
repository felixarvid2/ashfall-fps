/**
 * What holds up the signs that do not hang on a wall: a frame round the panel, stiffeners across its back, and rods
 * to the ceiling, beams to the walls beside it or, in the open, two slim posts. Planned as wall-kit pieces, so they share its meshes.
 */
import type { BoxDef, LevelDef, SignDef } from '../content/levelTypes';
import type { Piece } from './wallKit';

/** Under a roof up to this far above it the sign hangs from it (m), out of the way of whoever walks below. */
const HANG = 14;
const BAR = 0.1;
/** Walls this far beside a sign carry it from both sides; this close, one is enough (m). */
const REACH = 8;
const BRACKET = 2;
/** Beams and posts run behind the panel. */
const BACK = -0.15;

const solidAt = (boxes: readonly BoxDef[], x: number, z: number): BoxDef[] =>
  boxes.filter((b) => {
    if (b.mat === 'invisible' || b.mat === 'water') return false;
    const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0), dx = x - b.pos.x, dz = z - b.pos.z;
    return Math.abs(dx * c - dz * s) < b.size.x / 2 && Math.abs(dx * s + dz * c) < b.size.z / 2;
  });

/** True when nothing solid is right behind the panel. */
export function standsFree(level: LevelDef, s: SignDef): boolean {
  const x = s.pos.x - Math.sin(s.yaw) * 0.3, z = s.pos.z - Math.cos(s.yaw) * 0.3;
  return !solidAt(level.boxes, x, z).some((b) => Math.abs(s.pos.y - b.pos.y) < b.size.y / 2);
}

export function planSignFrames(level: LevelDef): Piece[] {
  const out: Piece[] = [];
  for (const s of level.signs) {
    if (!standsFree(level, s)) continue;
    const nx = Math.sin(s.yaw), nz = Math.cos(s.yaw);
    const bottom = s.pos.y - s.height / 2, top = s.pos.y + s.height / 2;
    // u along the panel, v up from its middle, n out of its front
    const bar = (u: number, v: number, n: number, w: number, h: number, d: number): void => {
      out.push({ shape: 'box', mat: 'rust', x: s.pos.x + nz * u + nx * n, y: s.pos.y + v, z: s.pos.z - nx * u + nz * n, w, h, d, yaw: s.yaw, roll: 0, tilt: 0, cast: false, seed: 1, y0: bottom - 6, y1: top + 6 });
    };
    const w = s.width, h = s.height;
    // a rim around the panel, seen from both sides; it stops short of the lettering
    for (const side of [-1, 1]) {
      bar(0, side * (h / 2 + BAR / 2), -0.02, w + BAR * 2, BAR, 0.12);
      bar(side * (w / 2 + BAR / 2), 0, -0.02, BAR, h, 0.12);
    }
    // the back: two rails across, ribs between them
    for (const v of [-0.27, 0.27]) bar(0, v * h, -0.07, w, 0.12, 0.09);
    const ribs = Math.max(2, Math.round(w / 1.2));
    for (let i = 0; i < ribs; i++) bar(((i + 0.5) / ribs - 0.5) * w, 0, -0.055, 0.07, h, 0.06);
    const at = (u: number, n: number) => ({ x: s.pos.x + nz * u + nx * n, z: s.pos.z - nx * u + nz * n });
    const upright = (u: number, lo: number, hi: number, r: number): void => bar(u, (lo + hi) / 2 - s.pos.y, BACK, r, hi - lo, r);
    const under = (u: number): { floor: number; ceiling: number } => {
      const q = at(u, BACK);
      let floor = -Infinity, ceiling = Infinity;
      for (const b of solidAt(level.boxes, q.x, q.z)) {
        const lo = b.pos.y - b.size.y / 2, hi = b.pos.y + b.size.y / 2;
        if (hi <= bottom + 0.05) floor = Math.max(floor, hi);
        if (lo >= top - 0.05) ceiling = Math.min(ceiling, lo);
      }
      return { floor, ceiling };
    };
    const post = (u: number, hi: number): void => {
      const { floor } = under(u);
      if (floor === -Infinity) return;
      upright(u, floor, hi, 0.12);
      bar(u, floor + 0.03 - s.pos.y, BACK, 0.32, 0.06, 0.32);
    };
    const uprights = [-1, 1].map((side) => side * (w / 2 - 0.35));
    if (under(0).ceiling - top < HANG) {
      for (const u of uprights) upright(u, bottom + h * 0.2, under(u).ceiling, 0.06);
      continue;
    }
    // walls within reach beside it carry it on beams, so nothing stands in the way of whoever walks below
    const wall = [-1, 1].map((side) => {
      for (let k = 0; k <= REACH; k += 0.05) {
        const u = side * (w / 2 + k);
        const solid = (n: number): boolean => {
          const q = at(u, n);
          return solidAt(level.boxes, q.x, q.z).some((b) => Math.abs(s.pos.y - b.pos.y) < b.size.y / 2);
        };
        if (solid(BACK)) return { u, flush: false };
        // just past the end of a wall: a post stands flat against it
        if (solid(BACK - 0.35) || solid(BACK + 0.7)) return { u: u + side * 0.35, flush: true };
      }
      return null;
    });
    const near = wall.map((a) => a !== null && Math.abs(a.u) - w / 2 < BRACKET);
    if ((wall[0] && wall[1]) || near[0] || near[1]) {
      const from = wall[0] && (wall[1] || near[0]) ? wall[0] : null, to = wall[1] && (wall[0] || near[1]) ? wall[1] : null;
      const lo = from ? from.u : -w / 2, hi = to ? to.u : w / 2;
      for (const v of [-0.27, 0.27]) bar((lo + hi) / 2, v * h, BACK, hi - lo, 0.14, 0.12);
      for (const a of [from, to]) if (a?.flush) post(a.u, top);
    } else for (const u of uprights) post(u, top - 0.1);
  }
  return out;
}

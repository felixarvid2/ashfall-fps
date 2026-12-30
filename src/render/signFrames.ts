/**
 * What holds up the signs that do not hang on a wall: a frame round the panel, stiffeners across its back, and two
 * slim posts to the ground (or rods to the ceiling). Planned as wall-kit pieces, so they share its meshes.
 */
import type { BoxDef, LevelDef, SignDef } from '../content/levelTypes';
import type { Piece } from './wallKit';

/** Under a roof up to this far above it the sign hangs from it (m), out of the way of whoever walks below. */
const HANG = 14;
const BAR = 0.1;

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
    for (const side of [-1, 1]) {
      const u = side * (w / 2 - 0.35);
      const x = s.pos.x + nz * u - nx * 0.15, z = s.pos.z - nx * u - nz * 0.15;
      let floor = -Infinity, ceiling = Infinity;
      for (const b of solidAt(level.boxes, x, z)) {
        // ramps have no single top; none of the signs stands on one
        const lo = b.pos.y - b.size.y / 2, hi = b.pos.y + b.size.y / 2;
        if (hi <= bottom + 0.05) floor = Math.max(floor, hi);
        if (lo >= top - 0.05) ceiling = Math.min(ceiling, lo);
      }
      const span = (lo: number, hi: number, r: number): void => bar(u, (lo + hi) / 2 - s.pos.y, -0.15, r, hi - lo, r);
      if (ceiling - top < HANG) span(bottom + h * 0.2, ceiling, 0.06);
      else if (floor > -Infinity) {
        span(floor, top - 0.1, 0.12);
        bar(u, floor + 0.03 - s.pos.y, -0.15, 0.32, 0.06, 0.32);
      }
    }
  }
  return out;
}

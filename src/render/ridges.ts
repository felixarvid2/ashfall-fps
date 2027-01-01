/**
 * Broken ridges on top of the tall ash walls around the Cinder Flats, so the horizon is not a ruler-straight box edge.
 * Looks only: they start a hand's breadth in front of the wall face, high above the player, and rise behind it.
 */
import * as THREE from 'three';
import type { BoxDef } from '../content/levelTypes';

/** Smooth value noise in one dimension, -1..1. */
export function noise1(x: number, seed: number): number {
  const at = (i: number): number => {
    let h = Math.imul(i ^ seed, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 2147483648 - 1;
  };
  const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f);
  return at(i) + (at(i + 1) - at(i)) * t;
}

const STEP = 2.5;

/** `inward`: +1 or -1, the side of the wall (along its thin axis) the player is on. */
export function ridgeGeometry(b: BoxDef, inward: 1 | -1, seed: number): THREE.BufferGeometry {
  const alongX = b.size.x > b.size.z;
  const len = Math.max(b.size.x, b.size.z), thick = Math.min(b.size.x, b.size.z);
  const top = b.pos.y + b.size.y / 2;
  const n = Math.ceil(len / STEP);
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const rows = 7;
  for (let i = 0; i <= n; i++) {
    const s = -len / 2 + (len * i) / n;
    const wide = noise1(s / 26, seed), mid = noise1(s / 9, seed + 7), fine = noise1(s / 3.1, seed + 13);
    // long swells cut by gullies; the crest never drops below the wall top
    const crest = 2.2 + 4.2 * Math.max(0, 0.35 + wide) + 2.2 * Math.max(0, mid) + 0.7 * fine;
    const j = (k: number): number => noise1(s / 4.3, seed + 31 * k);
    // [distance behind the wall face, height]
    const profile: [number, number][] = [
      [-0.05, top - 4.5 + 1.5 * j(1)],
      [-0.28 + 0.1 * j(2), top - 2.2 + 1.1 * j(2)],
      [0.5 + 0.5 * j(3), top - 0.2 + 0.9 * Math.max(-0.2, j(3))],
      [2.2 + j(4), top + crest * 0.45],
      [4.6 + 1.4 * j(5), top + crest * 0.85 + 0.5 * j(6)],
      [7.2 + 1.6 * j(6), top + crest],
      [15, top - 3],
    ];
    for (const [d, y] of profile) {
      const across = inward * (thick / 2 - d);
      const x = b.pos.x + (alongX ? s : across), z = b.pos.z + (alongX ? across : s);
      pos.push(x, y, z);
      uv.push((alongX ? x : z) / 6, (y + d) / 6);
    }
    if (i === n) continue;
    for (let r = 0; r < rows - 1; r++) {
      const a = i * rows + r, c = a + rows;
      // front face toward the player on either side and axis
      if ((inward > 0) === alongX) index.push(a, c, a + 1, a + 1, c, c + 1);
      else index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The tall ash walls and which side of each faces the middle of the Flats. */
export function ridgeWalls(boxes: readonly BoxDef[]): { box: BoxDef; inward: 1 | -1 }[] {
  const walls = boxes.filter((b) => b.mat === 'ash' && b.pos.y + b.size.y / 2 > 10 && Math.max(b.size.x, b.size.z) > 60);
  if (!walls.length) return [];
  const mean = (k: 'x' | 'z'): number => (Math.min(...walls.map((b) => b.pos[k] - b.size[k] / 2)) + Math.max(...walls.map((b) => b.pos[k] + b.size[k] / 2))) / 2;
  const cx = mean('x'), cz = mean('z');
  return walls.map((box) => ({ box, inward: (box.size.x > box.size.z ? cz > box.pos.z : cx > box.pos.x) ? 1 : -1 }));
}

/**
 * The UV check every static LOD must pass before the renderer draws it. Pure math, shared by the
 * renderer and tests/lodUv.test.ts so the two cannot drift.
 */

/** A LOD whose mean UV error is above this would sample the wrong part of LOD0's atlas. */
export const LOD_UV_MAX = 0.03;

/** Every LOD vertex in this many is checked. */
export const LOD_UV_STRIDE = 5;

/**
 * Mean UV distance from the sampled `lod` vertices to the nearest `lod0` vertex (the closest UV where
 * several share that position). Both are flat [x,y,z,u,v] per vertex, normalized to the same
 * height and base; `lod` holds only the sampled vertices. Returns 1 when either side is empty.
 */
export function meanUvError(lod0: ArrayLike<number>, lod: ArrayLike<number>): number {
  const n = lod0.length / 5;
  if (!n || !lod.length) return 1;
  // LOD0 sorted by x, so each search only walks the slab that can still hold the nearest vertex.
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => lod0[i * 5] - lod0[j * 5]);
  const A = new Float64Array(n * 5);
  order.forEach((i, k) => {
    for (let c = 0; c < 5; c++) A[k * 5 + c] = lod0[i * 5 + c];
  });
  let sum = 0;
  let cnt = 0;
  const near: number[] = [];
  for (let j = 0; j < lod.length; j += 5) {
    const x = lod[j], y = lod[j + 1], z = lod[j + 2];
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (A[mid * 5] < x) lo = mid + 1;
      else hi = mid;
    }
    let best = Infinity;
    near.length = 0;
    const visit = (k: number): boolean => {
      const i = k * 5;
      const dx = A[i] - x;
      if (dx * dx > best + 1e-6) return false;
      const dy = A[i + 1] - y, dz = A[i + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d <= best + 1e-6) near.push(i, d);
      if (d < best) best = d;
      return true;
    };
    for (let k = lo; k < n && visit(k); k++);
    for (let k = lo - 1; k >= 0 && visit(k); k--);
    let e = Infinity;
    for (let m = 0; m < near.length; m += 2) {
      if (near[m + 1] > best + 1e-6) continue;
      const i = near[m];
      e = Math.min(e, Math.hypot(A[i + 3] - lod[j + 3], A[i + 4] - lod[j + 4]));
    }
    sum += Math.min(e, 1);
    cnt++;
  }
  return sum / cnt;
}

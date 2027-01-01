#!/usr/bin/env node
/**
 * Bakes the level's light volume: node scripts/assets/light-volume.mjs   (about a minute, 3 threads)
 *
 * For every 2 m cell it traces rays against the level's boxes and stores
 *   a    how open the place is (1 = open ground, towards 0 = under roofs, in corners and narrow passages)
 *   rgb  light bounced once off walls and floors: sun, grow lamps and glowing slag (square root, 8 bit)
 * The result is public/assets/textures/light_volume.json, read by src/render/lightVolume.ts and applied to every
 * material by src/render/sceneLight.ts. Run it again after changing boxes in src/content/level.ts;
 * tests/lightVolume.test.ts fails while the file is out of date.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { REFINERY: level } = await import(path.join(ROOT, 'src/content/level.ts'));
const { lightVolumeKey } = await import(path.join(ROOT, 'src/content/lightVolumeKey.ts'));

const CELL = 2;
const MIN = [-224, -0.5, -278];
const DIM = [203, 8, 208];
/** Largest bounced irradiance the file can hold. */
const RANGE = 4;
const RAYS = 96;
/** Beyond this distance a surface no longer closes the place in. */
const OPEN_FAR = 16;
const MAX_RAY = 60;
const LAMP_PITCH = 8;
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
/** CASCADE_SUN in src/render/atmosphere.ts. */
const SUN = unit([-0.62, 0.6, 0.5]);
const SUN_BASE = [0.75 * 6.2, 0.55 * 6.2, 0.38 * 6.2];
const SUN_CINDER = [0.4 * 5, 0.48 * 5, 0.64 * 5];
const LAMP = [16, 26, 17];
/** Linear albedo per surface; anything not listed is 0.22 grey. */
const ALBEDO = {
  grit: [0.2, 0.13, 0.09], slag: [0.1, 0.075, 0.06], cooling_slag: [0.06, 0.04, 0.03], concrete: [0.26, 0.23, 0.2],
  metal: [0.2, 0.19, 0.18], rust: [0.26, 0.13, 0.07], hazard: [0.4, 0.26, 0.05], ash: [0.24, 0.24, 0.26], asphalt: [0.12, 0.12, 0.13],
  soil: [0.12, 0.1, 0.06], tiles: [0.24, 0.32, 0.27], moss: [0.08, 0.18, 0.07], roots: [0.12, 0.14, 0.07], overgrown: [0.1, 0.16, 0.09],
  infested: [0.08, 0.22, 0.1], vault_wall: [0.15, 0.22, 0.18], vault_roof: [0.09, 0.11, 0.1], grate: [0.12, 0.14, 0.13], water: [0.01, 0.05, 0.045],
};
const GLOW = { cooling_slag: [2.6, 0.62, 0.12] };

if (isMainThread) await main();
else work();

async function main() {
  const t0 = Date.now();
  const N = 3;
  const [nx, ny, nz] = DIM;
  const out = new Float32Array(nx * ny * nz * 4);
  await Promise.all(Array.from({ length: N }, (_, id) => new Promise((ok, bad) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { id, n: N } });
    w.on('message', ({ z, data }) => out.set(data, z * nx * ny * 4));
    w.on('error', bad);
    w.on('exit', (c) => (c ? bad(new Error(`worker ${id} exit ${c}`)) : ok()));
  })));
  // cells inside solid boxes (a = -1) take the average of their open neighbours, or filtering would pull black out of the walls
  let holes = 0;
  for (let pass = 0; pass < 3; pass++) {
    const src = out.slice();
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = (x + nx * (y + ny * z)) * 4;
      if (src[i + 3] >= 0) continue;
      if (pass === 0) holes++;
      const s = [0, 0, 0, 0];
      let k = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const j = (X + nx * (Y + ny * Z)) * 4;
        if (src[j + 3] < 0) continue;
        const w = 1 / (dx * dx + dy * dy + dz * dz);
        for (let c = 0; c < 4; c++) s[c] += src[j + c] * w;
        k += w;
      }
      if (k) for (let c = 0; c < 4; c++) out[i + c] = s[c] / k;
    }
  }
  const bytes = new Uint8Array(nx * ny * nz * 4);
  let peak = 0;
  for (let i = 0; i < out.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = Math.max(out[i + c], 0);
      peak = Math.max(peak, v);
      bytes[i + c] = Math.round(Math.sqrt(Math.min(v / RANGE, 1)) * 255);
    }
    bytes[i + 3] = Math.round(Math.min(Math.max(out[i + 3], 0), 1) * 255);
  }
  // planar + delta coding: neighbouring cells are alike, so the file packs to a fraction
  const planar = new Uint8Array(bytes.length);
  const cells = bytes.length / 4;
  for (let c = 0; c < 4; c++) for (let i = 0; i < cells; i++) planar[c * cells + i] = bytes[i * 4 + c] - (i ? bytes[(i - 1) * 4 + c] : 0);
  const data = zlib.deflateRawSync(planar, { level: 9 }).toString('base64');
  const file = path.join(ROOT, 'public/assets/textures/light_volume.json');
  fs.writeFileSync(file, JSON.stringify({ key: lightVolumeKey(level), dim: DIM, min: MIN, size: DIM.map((d) => d * CELL), range: RANGE, data }));
  console.log(`${path.relative(ROOT, file)}: ${DIM.join('x')} cells, ${(data.length / 1e6).toFixed(2)} MB, ${holes} solid cells, peak ${peak.toFixed(2)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

function work() {
  // oriented boxes; gates count as open, because they are while the player fights near them
  const boxes = level.boxes.filter((b) => b.mat !== 'invisible' && !b.gateOpensAfter && !b.gateLocksOn).map((b) => {
    const cy = Math.cos(b.yaw ?? 0), sy = Math.sin(b.yaw ?? 0), cx = Math.cos(b.pitch ?? 0), sx = Math.sin(b.pitch ?? 0);
    // columns of Ry * Rx
    const ax = [cy, 0, -sy], ay = [sy * sx, cx, cy * sx], az = [sy * cx, -sx, cy * cx];
    const h = [b.size.x / 2, b.size.y / 2, b.size.z / 2];
    const ext = [0, 1, 2].map((i) => Math.abs(ax[i]) * h[0] + Math.abs(ay[i]) * h[1] + Math.abs(az[i]) * h[2]);
    return { p: [b.pos.x, b.pos.y, b.pos.z], ax, ay, az, h, ext, mat: b.mat, albedo: ALBEDO[b.mat] ?? [0.22, 0.22, 0.22], glow: GLOW[b.mat], stamp: 0 };
  });
  const G = 8, GX = 54, GZ = 54, gx0 = MIN[0] - 8, gz0 = MIN[2] - 8;
  const grid = Array.from({ length: GX * GZ }, () => []);
  const cellOf = (v, o) => Math.floor((v - o) / G);
  for (const b of boxes)
    for (let i = Math.max(cellOf(b.p[0] - b.ext[0], gx0), 0); i <= Math.min(cellOf(b.p[0] + b.ext[0], gx0), GX - 1); i++)
      for (let k = Math.max(cellOf(b.p[2] - b.ext[2], gz0), 0); k <= Math.min(cellOf(b.p[2] + b.ext[2], gz0), GZ - 1); k++) grid[i + k * GX].push(b);

  let stamp = 0;
  const hit = { t: 0, b: null, n: [0, 0, 0] };
  /** Nearest hit along o + t d (or any hit when `any`), limited to tMax. */
  const trace = (ox, oy, oz, dx, dy, dz, tMax, any) => {
    stamp++;
    let best = tMax, bb = null, bAxis = 0, bSign = 1;
    let i = cellOf(ox, gx0), k = cellOf(oz, gz0);
    const si = dx > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1;
    const ix = Math.abs(dx) > 1e-9 ? 1 / dx : 1e18, iz = Math.abs(dz) > 1e-9 ? 1 / dz : 1e18;
    let tx = ix === 1e18 ? 1e18 : (gx0 + (i + (dx > 0 ? 1 : 0)) * G - ox) * ix;
    let tz = iz === 1e18 ? 1e18 : (gz0 + (k + (dz > 0 ? 1 : 0)) * G - oz) * iz;
    while (i >= 0 && k >= 0 && i < GX && k < GZ) {
      for (const b of grid[i + k * GX]) {
        if (b.stamp === stamp) continue;
        b.stamp = stamp;
        const rx = ox - b.p[0], ry = oy - b.p[1], rz = oz - b.p[2];
        let t0 = -1e18, t1 = 1e18, axis = 0, sign = 1, miss = false;
        for (let a = 0; a < 3; a++) {
          const A = a === 0 ? b.ax : a === 1 ? b.ay : b.az;
          const o = rx * A[0] + ry * A[1] + rz * A[2], d = dx * A[0] + dy * A[1] + dz * A[2], h = b.h[a];
          if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) { miss = true; break; } continue; }
          let u = (-h - o) / d, v = (h - o) / d, s = -1;
          if (u > v) { const q = u; u = v; v = q; s = 1; }
          if (u > t0) { t0 = u; axis = a; sign = s; }
          if (v < t1) t1 = v;
          if (t0 > t1) { miss = true; break; }
        }
        if (miss || t0 <= 1e-4 || t0 >= best) continue;
        if (any) return true;
        best = t0; bb = b; bAxis = axis; bSign = sign;
      }
      const next = Math.min(tx, tz);
      if (next > best) break;
      if (tx < tz) { i += si; tx += G * Math.abs(ix); } else { k += sk; tz += G * Math.abs(iz); }
    }
    if (any) return false;
    hit.t = best; hit.b = bb;
    if (bb) { const A = bAxis === 0 ? bb.ax : bAxis === 1 ? bb.ay : bb.az; for (let c = 0; c < 3; c++) hit.n[c] = A[c] * bSign; }
    return bb !== null;
  };
  const inside = (x, y, z) => {
    const i = cellOf(x, gx0), k = cellOf(z, gz0);
    for (const b of grid[i + k * GX] ?? []) {
      const r = [x - b.p[0], y - b.p[1], z - b.p[2]];
      const d = (A) => Math.abs(r[0] * A[0] + r[1] * A[1] + r[2] * A[2]);
      if (d(b.ax) < b.h[0] && d(b.ay) < b.h[1] && d(b.az) < b.h[2]) return true;
    }
    return false;
  };

  // the same grow lamps as buildGrowLamps in src/render/level.ts
  const lamps = [];
  const seen = new Set();
  for (const b of level.boxes) {
    if (b.mat !== 'vault_roof') continue;
    const y = b.pos.y - b.size.y / 2 - 0.3;
    for (let i = Math.ceil((b.pos.x - b.size.x / 2 + 1.6) / LAMP_PITCH - 0.5); (i + 0.5) * LAMP_PITCH <= b.pos.x + b.size.x / 2 - 1.6; i++)
      for (let k = Math.ceil((b.pos.z - b.size.z / 2 + 0.4) / LAMP_PITCH - 0.5); (k + 0.5) * LAMP_PITCH <= b.pos.z + b.size.z / 2 - 0.4; k++) {
        const key = `${i},${k}`;
        if (seen.has(key)) continue;
        seen.add(key);
        lamps.push([(i + 0.5) * LAMP_PITCH, y, (k + 0.5) * LAMP_PITCH]);
      }
  }

  /** Light leaving a surface point (irradiance x albedo), cached per half metre because many rays end near each other. */
  const cache = new Map();
  const leaving = (px, py, pz, n, b) => {
    const key = `${Math.round(px)},${Math.round(py)},${Math.round(pz)},${Math.round(n[0] * 2)}${Math.round(n[1] * 2)}${Math.round(n[2] * 2)}`;
    const old = cache.get(key);
    if (old) return old;
    const x = px + n[0] * 0.05, y = py + n[1] * 0.05, z = pz + n[2] * 0.05;
    const e = [0, 0, 0];
    const cos = n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2];
    if (cos > 0 && !trace(x, y, z, SUN[0], SUN[1], SUN[2], 90, true)) {
      const k = Math.min(Math.max((-76 - x) / 25, 0), 1);
      for (let c = 0; c < 3; c++) e[c] += (SUN_BASE[c] * (1 - k) + SUN_CINDER[c] * k) * cos;
    }
    if (x > 38) for (const l of lamps) {
      const dx = l[0] - x, dy = l[1] - y, dz = l[2] - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 400) continue;
      const d = Math.sqrt(d2), c1 = (dx * n[0] + dy * n[1] + dz * n[2]) / d, c2 = Math.max(dy / d, 0);
      if (c1 <= 0 || trace(x, y, z, dx / d, dy / d, dz / d, d - 0.5, true)) continue;
      for (let c = 0; c < 3; c++) e[c] += (LAMP[c] * c1 * (0.25 + 0.75 * c2)) / Math.max(d2, 1);
    }
    const r = [0, 1, 2].map((c) => e[c] * b.albedo[c] + (b.glow?.[c] ?? 0));
    if (cache.size > 400000) cache.clear();
    cache.set(key, r);
    return r;
  };

  const dirs = [];
  for (let i = 0; i < RAYS; i++) {
    const y = 1 - (2 * (i + 0.5)) / RAYS, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  const [nx, ny, nz] = DIM;
  for (let z = workerData.id; z < nz; z += workerData.n) {
    const data = new Float32Array(nx * ny * 4);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const px = MIN[0] + (x + 0.5) * CELL, py = MIN[1] + (y + 0.5) * CELL, pz = MIN[2] + (z + 0.5) * CELL;
      const i = (x + nx * y) * 4;
      if (inside(px, py, pz)) { data[i + 3] = -1; continue; }
      let open = 0, wSum = 0;
      for (const d of dirs) {
        const got = trace(px, py, pz, d[0], d[1], d[2], MAX_RAY, false);
        if (d[1] > -0.05) {
          const w = 0.35 + Math.max(d[1], 0);
          const k = got ? Math.min(hit.t / OPEN_FAR, 1) : 1;
          open += w * k * (1.6 - 0.6 * k);
          wSum += w;
        }
        if (!got) continue;
        const b = hit.b;
        const e = leaving(px + d[0] * hit.t, py + d[1] * hit.t, pz + d[2] * hit.t, [...hit.n], b);
        for (let c = 0; c < 3; c++) data[i + c] += e[c] / RAYS;
      }
      data[i + 3] = open / wSum;
    }
    parentPort.postMessage({ z, data });
  }
}

#!/usr/bin/env node
/**
 * Derives a tangent-space normal map and an ORM map (R = occlusion, G = roughness, B = metalness) from the
 * level albedos, for src/render/surface.ts. All filtering wraps around, so the maps tile like their source.
 * Usage: node scripts/assets/surface-maps.mjs [name ...]   (no downloads, only public/assets/textures/ground)
 *
 * Height = two band-passes of the albedo luminance (low-frequency lighting and stain blobs drop out), scaled
 * to a target RMS slope, plus explicit grooves for seams and holes. Normal green follows three.js with
 * flipY textures: +G points to the TOP of the image.
 */
import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const SRC = path.join(root, 'public/assets/textures/ground');
const OUT = path.join(root, 'public/assets/textures/surface');
const N = 1024;

/**
 * fine/mid: weights of the two bands. slope: RMS slope of that detail. groove: see grooveMask().
 * depth: groove depth in texels. kind: roughness/metalness classification.
 */
const TABLE = {
  industrial_grit: { fine: 1, mid: 0.6, slope: 0.34, kind: 'dirt' },
  slag_ground: { fine: 0.6, mid: 1.4, slope: 0.34, kind: 'slag', groove: 'cracks', depth: 4 },
  military_concrete: { fine: 0.35, mid: 0.12, slope: 0.09, kind: 'concrete', groove: 'concrete', depth: 6 },
  steel_plating: { fine: 1, mid: 0.08, slope: 0.2, kind: 'steel', groove: 'plates', depth: 4 },
  steel_grating: { fine: 0.3, mid: 0, slope: 0.08, kind: 'grating', groove: 'holes', depth: 7 },
};

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Wrapping box blur, three passes per axis (close to a gaussian). */
function blur(src, r) {
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  const w = 2 * r + 1;
  for (let pass = 0; pass < 6; pass++) {
    const horiz = pass % 2 === 0;
    const step = horiz ? 1 : N;
    for (let line = 0; line < N; line++) {
      const base = horiz ? line * N : line;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[base + ((i + N) % N) * step];
      for (let i = 0; i < N; i++) {
        b[base + i * step] = sum / w;
        sum += a[base + ((i + r + 1) % N) * step] - a[base + ((i - r + N) % N) * step];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** Wrapping distance from p to the nearest of a set of line positions. */
const lineDist = (p, lines) => Math.min(...lines.map((l) => Math.min(Math.abs(p - l), N - Math.abs(p - l))));

/** 0..1 recess mask. The seam positions are those of the source art (measured from its row/column means). */
function grooveMask(kind, L, rgb) {
  const m = new Float32Array(N * N);
  if (!kind) return m;
  const soft = blur(L, 1);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (kind === 'concrete') {
        // dark joint, only near the 4 x 4 slab lattice, so round stains stay flat
        const d = Math.min(lineDist(x, [167, 423, 679, 935]), lineDist(y, [61, 316, 573, 829]));
        m[i] = smooth(0.36, 0.24, soft[i]) * smooth(22, 10, d);
      } else if (kind === 'plates') {
        let d = lineDist(x, [0, 255, 511, 768]);
        d = Math.min(d, lineDist(y, x > 255 && x < 511 ? [255, 1022] : [511, 1022]));
        m[i] = smooth(4, 1, d);
      } else if (kind === 'holes') {
        m[i] = smooth(0.2, 0.08, soft[i]);
      } else if (kind === 'cracks') {
        const hot = smooth(0.12, 0.3, rgb[i * 3] / 255 - rgb[i * 3 + 2] / 255);
        m[i] = Math.max(hot, smooth(0.09, 0.05, soft[i]));
      }
    }
  }
  return blur(m, kind === 'plates' ? 1 : 2);
}

/** [occlusion, roughness, metalness] of one texel. */
function surface(kind, r, g, b, l, groove, fine) {
  const sat = r - b;
  if (kind === 'dirt') return [1 - clamp(-fine * 4, 0, 0.3), clamp(0.93 - fine * 0.8, 0.75, 1), 0];
  if (kind === 'slag') return [1 - 0.3 * groove, clamp(0.88 - (l - 0.15) * 0.7, 0.6, 0.97), 0];
  if (kind === 'concrete') {
    const stain = smooth(0.4, 0.3, l) * (1 - groove);
    return [1 - 0.3 * groove, clamp(0.9 - stain * 0.22 + groove * 0.08 - fine * 0.5, 0.55, 1), 0];
  }
  // metal: rust is rough and dielectric, soot likewise, bare worn steel smoother and metallic
  const rust = smooth(0.11, 0.24, sat);
  const paint = smooth(0.2, 0.35, g - b) * smooth(0.3, 0.45, l);
  const soot = smooth(0.14, 0.07, l);
  const bare = (1 - rust) * (1 - paint) * (1 - soot) * (kind === 'grating' ? 1 - groove : 1);
  const wear = smooth(0.24, 0.55, l);
  let rough = 0.9 + (0.52 - wear * 0.2 - 0.9) * bare;
  rough = rough + (0.62 - rough) * paint;
  const metal = bare * (kind === 'grating' ? 0.85 : 0.6 + 0.4 * wear);
  const ao = 1 - (kind === 'grating' ? 0.55 : 0.3) * groove;
  return [ao, clamp(rough + (kind === 'plates' ? groove * 0.3 : 0), 0.3, 1), metal * (1 - groove)];
}

async function derive(name) {
  const p = TABLE[name];
  const { data: rgb } = await sharp(path.join(SRC, `${name}.webp`)).resize(N, N).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const L = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) L[i] = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
  const l1 = blur(L, 1), l4 = blur(L, 4), l24 = blur(L, 22);
  const h = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) h[i] = p.fine * (l1[i] - l4[i]) + p.mid * (l4[i] - l24[i]);

  const at = (a, x, y) => a[((y + N) % N) * N + ((x + N) % N)];
  const sobel = (a, x, y) => [
    (at(a, x + 1, y - 1) + 2 * at(a, x + 1, y) + at(a, x + 1, y + 1) - at(a, x - 1, y - 1) - 2 * at(a, x - 1, y) - at(a, x - 1, y + 1)) / 8,
    (at(a, x - 1, y + 1) + 2 * at(a, x, y + 1) + at(a, x + 1, y + 1) - at(a, x - 1, y - 1) - 2 * at(a, x, y - 1) - at(a, x + 1, y - 1)) / 8,
  ];
  let sq = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [dx, dy] = sobel(h, x, y);
    sq += dx * dx + dy * dy;
  }
  const scale = p.slope / Math.sqrt(sq / (N * N) || 1);
  const groove = grooveMask(p.groove, L, rgb);
  const height = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) height[i] = h[i] * scale - groove[i] * (p.depth ?? 0);

  const normal = Buffer.alloc(N * N * 3);
  const orm = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let [dx, dy] = sobel(height, x, y);
      const s = Math.hypot(dx, dy);
      if (s > 1.4) {
        dx *= 1.4 / s;
        dy *= 1.4 / s;
      }
      const len = Math.hypot(dx, dy, 1);
      normal[i * 3] = Math.round((-dx / len) * 127.5 + 127.5);
      normal[i * 3 + 1] = Math.round((dy / len) * 127.5 + 127.5);
      normal[i * 3 + 2] = Math.round((1 / len) * 127.5 + 127.5);
      const v = surface(p.kind, rgb[i * 3] / 255, rgb[i * 3 + 1] / 255, rgb[i * 3 + 2] / 255, l1[i], groove[i], l1[i] - l4[i]);
      for (let c = 0; c < 3; c++) orm[i * 3 + c] = Math.round(clamp(v[c]) * 255);
    }
  }

  const raw = { raw: { width: N, height: N, channels: 3 } };
  for (const [suffix, buf, opts] of [
    ['normal', normal, { quality: 92, smartSubsample: true, effort: 6 }],
    ['orm', orm, { quality: 88, smartSubsample: true, effort: 6 }],
  ]) {
    const file = path.join(OUT, `${name}_${suffix}.webp`);
    await sharp(buf, raw).webp(opts).toFile(file);
    const dec = await sharp(file).removeAlpha().raw().toBuffer();
    let err = 0;
    for (let i = 0; i < dec.length; i++) err += (dec[i] - buf[i]) ** 2;
    console.log(`${name}_${suffix}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, rms error ${Math.sqrt(err / dec.length).toFixed(2)}/255`);
  }
}

fs.mkdirSync(OUT, { recursive: true });
const want = process.argv.slice(2);
for (const name of want.length ? want : Object.keys(TABLE)) await derive(name);

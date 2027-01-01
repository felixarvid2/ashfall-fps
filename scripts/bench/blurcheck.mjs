#!/usr/bin/env node
/**
 * Blur test for the rule "every sector must be recognisable by its light".
 *
 * Takes screenshots, shrinks each to 480x270, blurs it (sigma 18) so the fine detail is gone,
 * and keeps only what is left: the big light and dark shapes. For each screenshot it writes two
 * tiles side by side: the blurred colour image (left) and the same image in greyscale (right).
 * The tiles of all screenshots are stacked, one row per screenshot, in the order given, into one PNG.
 *
 * It also prints, per screenshot, the brightness numbers of the blurred colour tile, and the
 * distance between every pair of screenshots (lower = harder to tell apart).
 *
 *   node scripts/bench/blurcheck.mjs <out.png> <label=path.png> [<label=path.png> ...]
 *
 * Example:
 *   node scripts/bench/blurcheck.mjs shots/blur.png yard=shots/yard.png slag=shots/slag.png vaults=shots/vaults.png
 *
 * Luminance is 0.2126 R + 0.7152 G + 0.0722 B (Rec. 709), on a 0-255 scale.
 * Distance: the 16x9 greyscale thumbnail of each blurred tile is taken as 144 numbers (0-255);
 * the distance is the square root of the sum of squared differences. Nothing is normalised.
 * Needs the project's `sharp` package (npm install).
 */
import sharp from 'sharp';

const W = 480;
const H = 270;
const SIGMA = 18;
const GAP = 8;
const THUMB_W = 16;
const THUMB_H = 9;

const usage = 'usage: blurcheck.mjs <out.png> <label=path.png> [<label=path.png> ...]';
const [outPath, ...specs] = process.argv.slice(2);
if (!outPath || specs.length === 0) {
  console.error(usage);
  process.exit(2);
}
const inputs = specs.map((spec) => {
  const eq = spec.indexOf('=');
  if (eq <= 0 || eq === spec.length - 1) {
    console.error(`bad argument "${spec}": expected label=path.png\n${usage}`);
    process.exit(2);
  }
  return { label: spec.slice(0, eq), path: spec.slice(eq + 1) };
});

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hex2 = (v) => Math.round(v).toString(16).padStart(2, '0');

/** Shrink, blur and read back one screenshot. Returns RGB bytes and per-pixel luminance. */
async function blurred(path) {
  const { data, info } = await sharp(path)
    .resize(W, H, { fit: 'fill' })
    .removeAlpha()
    .blur(SIGMA)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const rgb = Buffer.alloc(W * H * 3);
  const grey = new Float64Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = data[i * ch];
    const g = data[i * ch + 1];
    const b = data[i * ch + 2];
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    grey[i] = lum(r, g, b);
  }
  return { rgb, grey };
}

function stats(rgb, grey) {
  const n = W * H;
  let sum = 0;
  let sumSq = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let i = 0; i < n; i++) {
    const l = grey[i];
    sum += l;
    sumSq += l * l;
    sr += rgb[i * 3];
    sg += rgb[i * 3 + 1];
    sb += rgb[i * 3 + 2];
  }
  const mean = sum / n;
  const sd = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  const sorted = Float64Array.from(grey).sort();
  const pct = (p) => sorted[Math.min(n - 1, Math.floor(p * (n - 1)))];
  const bandMean = (y0, y1) => {
    let s = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) s += grey[y * W + x];
    return s / ((y1 - y0) * W);
  };
  const third = H / 3;
  return {
    mean,
    sd,
    p5: pct(0.05),
    p95: pct(0.95),
    hex: `#${hex2(sr / n)}${hex2(sg / n)}${hex2(sb / n)}`.toUpperCase(),
    top: bandMean(0, Math.round(third)),
    middle: bandMean(Math.round(third), Math.round(2 * third)),
    bottom: bandMean(Math.round(2 * third), H),
  };
}

/** 16x9 greyscale thumbnail: the mean of each 30x30 block (480/16 and 270/9 are whole). */
function thumbnail(grey) {
  const bw = W / THUMB_W;
  const bh = H / THUMB_H;
  const out = new Float64Array(THUMB_W * THUMB_H);
  for (let ty = 0; ty < THUMB_H; ty++) {
    for (let tx = 0; tx < THUMB_W; tx++) {
      let s = 0;
      for (let y = ty * bh; y < (ty + 1) * bh; y++) for (let x = tx * bw; x < (tx + 1) * bw; x++) s += grey[y * W + x];
      out[ty * THUMB_W + tx] = s / (bw * bh);
    }
  }
  return out;
}

const rows = [];
for (const input of inputs) {
  const { rgb, grey } = await blurred(input.path);
  rows.push({ ...input, rgb, grey, stats: stats(rgb, grey), thumb: thumbnail(grey) });
}

// Layout: colour | grey per row, rows stacked, thin dark gaps between tiles.
const width = W * 2 + GAP;
const height = rows.length * H + (rows.length - 1) * GAP;
const compositeInputs = [];
rows.forEach((row, i) => {
  const top = i * (H + GAP);
  const greyBytes = Buffer.from(Uint8Array.from(row.grey, (v) => Math.round(v)));
  compositeInputs.push({ input: sharp(row.rgb, { raw: { width: W, height: H, channels: 3 } }).png(), top, left: 0 });
  compositeInputs.push({ input: sharp(greyBytes, { raw: { width: W, height: H, channels: 1 } }).png(), top, left: W + GAP });
});
for (const c of compositeInputs) c.input = await c.input.toBuffer();
await sharp({ create: { width, height, channels: 3, background: { r: 32, g: 32, b: 32 } } })
  .composite(compositeInputs)
  .png()
  .toFile(outPath);

const pad = (s, n) => String(s).padEnd(n);
const num = (v) => v.toFixed(1);
console.log(`wrote ${outPath} (${width}x${height}, ${rows.length} row${rows.length === 1 ? '' : 's'}: ${rows.map((r) => r.label).join(', ')})`);
console.log('');
console.log(
  `${pad('input', 12)}${pad('mean L', 9)}${pad('sd L', 8)}${pad('p5', 8)}${pad('p95', 8)}${pad('mean colour', 13)}${pad('top 1/3', 9)}${pad('middle', 9)}bottom 1/3`,
);
for (const r of rows) {
  const s = r.stats;
  console.log(
    `${pad(r.label, 12)}${pad(num(s.mean), 9)}${pad(num(s.sd), 8)}${pad(num(s.p5), 8)}${pad(num(s.p95), 8)}${pad(s.hex, 13)}${pad(num(s.top), 9)}${pad(num(s.middle), 9)}${num(s.bottom)}`,
  );
}
if (rows.length > 1) {
  console.log('');
  console.log('pairwise distance of 16x9 greyscale thumbnails (lower = harder to tell apart):');
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      let d2 = 0;
      for (let k = 0; k < THUMB_W * THUMB_H; k++) {
        const d = rows[i].thumb[k] - rows[j].thumb[k];
        d2 += d * d;
      }
      console.log(`  ${rows[i].label} - ${rows[j].label}: ${Math.sqrt(d2).toFixed(1)}`);
    }
  }
}

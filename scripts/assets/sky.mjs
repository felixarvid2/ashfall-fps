/**
 * Bakes the sector skies from CC0 photographs (Poly Haven "pure sky" HDRIs, credited in docs/ASSETS.md).
 *
 *   node scripts/assets/sky.mjs [folder with the .hdr files] [only this sky]
 *
 * Missing sources are downloaded into the folder (default: node_modules/.cache/sky). Each photo is turned so its
 * brightest cloud break sits where the game's sun is, and divided by its own mean per height. What is left is only the
 * clouds and the light behind them; colour and brightness per height come from `BANDS` in src/render/sky.ts, so the
 * palette can be tuned without baking again. Output per sky, all 1024 px WebP:
 *   <name>_a.webp  upper halves of the +x and -x cube faces
 *   <name>_b.webp  upper halves of the +z and -z cube faces
 *   <name>_t.webp  the +y face
 * Texels are sqrt(relative brightness / RANGE), so 8 bits go from soot to the sun behind the smoke without banding.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const SIZE = 1024;
/** Must match RANGE in src/render/sky.ts. */
const RANGE = 6;
/** Must match CASCADE_SUN in src/render/atmosphere.ts. */
const SUN = [-0.62, 0.6, 0.5];

/**
 * contrast: exponent on the photo's local brightness. chroma: how much of the photo's own colour variation survives.
 * sunAz: where the light sits in the photo (degrees from its left edge). glow: tint of the brightest breaks.
 * max: ceiling of the relative brightness. stars: the photo was taken at night, remove points of light.
 */
const SKIES = {
  // furnace smoke with the sun burning through it
  yard: { src: 'kloppenheim_07_puresky', sunAz: 216, contrast: 1.25, chroma: 0.25, glow: [1.2, 0.97, 0.75], max: 5.5, stars: true },
  // a heavy lid of soot, lit from below by the slag
  slag: { src: 'overcast_soil_puresky', sunAz: 168, contrast: 1.6, chroma: 0.15, glow: [1.1, 0.97, 0.85], max: 3 },
  // cold overcast over the ash
  cinder: { src: 'kloofendal_overcast_puresky', sunAz: 222, contrast: 1.7, chroma: 0.2, glow: [1.08, 1.02, 0.94], max: 3.5 },
};

async function source(dir, id) {
  const file = path.join(dir, `${id}_4k.hdr`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    const url = `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/${id}_4k.hdr`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return readRadiance(fs.readFileSync(file));
}

/** Radiance RGBE, run-length encoded or flat, top row first. */
function readRadiance(b) {
  let p = 0;
  const line = () => {
    const e = b.indexOf(10, p);
    const s = b.toString('latin1', p, e);
    p = e + 1;
    return s;
  };
  while (line() !== '');
  const [, hs, ws] = line().match(/-Y (\d+) \+X (\d+)/);
  const w = +ws, h = +hs;
  const data = new Float32Array(w * h * 3);
  const row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (b[p] === 2 && b[p + 1] === 2 && ((b[p + 2] << 8) | b[p + 3]) === w) {
      p += 4;
      for (let c = 0; c < 4; c++) {
        for (let x = 0; x < w; ) {
          const n = b[p++];
          if (n > 128) {
            const v = b[p++];
            for (let i = 0; i < n - 128; i++) row[x++ * 4 + c] = v;
          } else for (let i = 0; i < n; i++) row[x++ * 4 + c] = b[p++];
        }
      }
    } else {
      b.copy(row, 0, p, p + w * 4);
      p += w * 4;
    }
    for (let x = 0; x < w; x++) {
      const e = row[x * 4 + 3];
      const f = e ? 2 ** (e - 136) : 0;
      for (let c = 0; c < 3; c++) data[(y * w + x) * 3 + c] = row[x * 4 + c] * f;
    }
  }
  return { w, h, data };
}

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const TURN = 2 * Math.PI;

/** Mean brightness and colour per row, smoothed over a few degrees: what the photo looks like without its clouds. */
function rows({ w, h, data }) {
  const raw = new Float64Array(h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) raw[y * 3 + c] += data[(y * w + x) * 3 + c] / w;
  }
  const out = new Float64Array(h * 3);
  const r = Math.round(h / 24);
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let k = -r; k <= r; k++) {
      const yy = Math.min(h / 2 - 1, Math.max(0, y + k));
      const g = Math.exp((-2 * k * k) / (r * r));
      n += g;
      for (let c = 0; c < 3; c++) out[y * 3 + c] += raw[yy * 3 + c] * g;
    }
    for (let c = 0; c < 3; c++) out[y * 3 + c] /= n;
  }
  return out;
}

/** Replaces points clearly brighter than the ring around them. */
function removeStars({ w, h, data }) {
  const src = data.slice();
  const ring = [];
  for (let a = 0; a < 12; a++) ring.push([Math.round(5 * Math.cos((a / 12) * TURN)), Math.round(5 * Math.sin((a / 12) * TURN))]);
  const at = (x, y) => (Math.min(h - 1, Math.max(0, y)) * w + ((x + w) % w)) * 3;
  for (let y = 0; y < h / 2; y++) {
    for (let x = 0; x < w; x++) {
      const near = ring.map(([dx, dy]) => at(x + dx, y + dy)).sort((a, b) => src[a + 1] - src[b + 1]);
      const m = near[6], i = at(x, y);
      if (src[i + 1] > src[near[10] + 1] * 1.06) for (let c = 0; c < 3; c++) data[i + c] = src[m + c];
    }
  }
}

// heading: clockwise from -z, the way a panorama reads from left to right
const sunHeading = Math.atan2(SUN[0], -SUN[2]) / TURN;

function shade(img, mean, def, dx, dy, dz, out) {
  const n = Math.hypot(dx, dy, dz);
  const s = Math.max(dy / n, 0.002);
  let u = Math.atan2(dx, -dz) / TURN - sunHeading + def.sunAz / 360;
  u -= Math.floor(u);
  const fx = u * img.w - 0.5, fy = (Math.acos(s) / Math.PI) * img.h - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  const px = [0, 0, 0], m = [0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const x = (x0 + (k & 1) + img.w) % img.w, y = Math.min(img.h - 1, Math.max(0, y0 + (k >> 1)));
    const g = (k & 1 ? ax : 1 - ax) * (k >> 1 ? ay : 1 - ay);
    for (let c = 0; c < 3; c++) {
      px[c] += img.data[(y * img.w + x) * 3 + c] * g;
      m[c] += mean[y * 3 + c] * g;
    }
  }
  const L = lum(...px), M = lum(...m);
  let k = Math.pow(L / M, def.contrast);
  // roll the brightest breaks off toward `max`
  if (k > 1) k = 1 + (def.max - 1) * (1 - Math.exp(-(k - 1) / (def.max - 1)));
  const hot = Math.min(1, Math.max(0, (k - 1) / 2.5));
  for (let c = 0; c < 3; c++) {
    const own = Math.pow(px[c] / L / (m[c] / M), def.chroma);
    out[c] = k * own * (1 + (def.glow[c] - 1) * hot);
  }
}

// OpenGL cube faces: direction for s, t in -1..1 (t downward in the image)
const FACE = {
  px: (s, t) => [1, -t, -s],
  nx: (s, t) => [-1, -t, s],
  py: (s, t) => [s, 1, t],
  pz: (s, t) => [s, -t, 1],
  nz: (s, t) => [-s, -t, -1],
};

async function main() {
  const dir = process.argv[2] ?? 'node_modules/.cache/sky';
  const out = 'public/assets/textures/sky';
  fs.mkdirSync(out, { recursive: true });
  for (const [name, def] of Object.entries(SKIES)) {
    if (process.argv[3] && process.argv[3] !== name) continue;
    const img = await source(dir, def.src);
    if (def.stars) removeStars(img);
    const mean = rows(img);
    let sum = 0, weight = 0, top = 0;
    const render = async (faces, file) => {
      const buf = Buffer.alloc(SIZE * SIZE * 3);
      const h = SIZE / faces.length;
      const c = [0, 0, 0];
      faces.forEach((f, i) => {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < SIZE; x++) {
            const d = FACE[f]((2 * (x + 0.5)) / SIZE - 1, (2 * (y + 0.5)) / SIZE - 1);
            shade(img, mean, def, ...d, c);
            const w = Math.hypot(...d) ** -3;
            const l = lum(...c);
            sum += l * w;
            weight += w;
            top = Math.max(top, l);
            for (let k = 0; k < 3; k++) buf[((i * h + y) * SIZE + x) * 3 + k] = Math.round(255 * Math.sqrt(Math.min(1, c[k] / RANGE)));
          }
        }
      });
      const p = path.join(out, file);
      await sharp(buf, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 96, smartSubsample: true, effort: 6 }).toFile(p);
      return fs.statSync(p).size;
    };
    const size = (await render(['px', 'nx'], `${name}_a.webp`)) + (await render(['pz', 'nz'], `${name}_b.webp`)) + (await render(['py'], `${name}_t.webp`));
    console.log(`${name}: mean ${(sum / weight).toFixed(3)}, brightest ${top.toFixed(2)}, ${(size / 1024).toFixed(0)} KB`);
  }
}
await main();

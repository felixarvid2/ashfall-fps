/**
 * Procedural flipbook of one smoke puff growing and breaking up, `cols` x `cols` frames.
 * RG: surface normal (0.5 = facing the camera), B: brightness detail, A: coverage.
 */

/** Mean coverage inside the puff's disc and its peak: the same weight as the round sprite it replaces. */
export const SMOKE_MEAN = 0.17;
export const SMOKE_PEAK = 0.7;

/** Deterministic value noise, 0..1. */
function makeNoise(seed: number): (x: number, y: number) => number {
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let u = x - xi, v = y - yi;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function makeSmokeAtlas(frameSize = 128, cols = 4): Uint8Array<ArrayBuffer> {
  const frames = cols * cols;
  const W = frameSize * cols;
  const out = new Uint8Array(W * W * 4);
  const noise = makeNoise(11);
  const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.13 + 7, y * 2.13 + 3) * 0.29 + noise(x * 4.31 + 1, y * 4.31 + 9) * 0.16;
  const dens = new Float32Array(frameSize * frameSize);
  for (let f = 0; f < frames; f++) {
    const t = f / (frames - 1);
    let sum = 0, count = 0;
    for (let y = 0; y < frameSize; y++) {
      for (let x = 0; x < frameSize; x++) {
        const px = ((x + 0.5) / frameSize) * 2 - 1, py = ((y + 0.5) / frameSize) * 2 - 1;
        const r = Math.hypot(px, py);
        // billows: the pattern is warped and spreads outward over the frames
        const spread = 1 - 0.3 * t;
        const wx = px * spread + (noise(px * 2 + 5, py * 2 + t * 1.6) - 0.5) * 0.55;
        const wy = py * spread + (noise(px * 2 + 17, py * 2 - t * 1.6) - 0.5) * 0.55;
        const n = fbm(wx * 2.6 + 4, wy * 2.6 + 4 + t * 0.9);
        const body = 1 - smooth(0.25, 0.98, r + (0.5 - n) * 0.75);
        const holes = smooth(0.18 + 0.34 * t, 0.62 + 0.2 * t, n);
        const d = body * (0.3 + 0.7 * holes) * (1 - smooth(0.86, 0.99, r));
        dens[y * frameSize + x] = d;
        if (r < 1) {
          sum += d;
          count++;
        }
      }
    }
    const gain = SMOKE_MEAN / Math.max(sum / count, 1e-4);
    const at = (x: number, y: number) => dens[Math.max(0, Math.min(frameSize - 1, y)) * frameSize + Math.max(0, Math.min(frameSize - 1, x))];
    const fx = (f % cols) * frameSize, fy = Math.floor(f / cols) * frameSize;
    const s = Math.max(1, Math.round(frameSize / 32));
    for (let y = 0; y < frameSize; y++) {
      for (let x = 0; x < frameSize; x++) {
        const d = at(x, y);
        const px = ((x + 0.5) / frameSize) * 2 - 1, py = ((y + 0.5) / frameSize) * 2 - 1;
        // a dome over the whole puff, dented by the billows
        let nx = px * 0.75 + (at(x - s, y) - at(x + s, y)) * 1.3;
        let ny = py * 0.75 + (at(x, y - s) - at(x, y + s)) * 1.3;
        const l = Math.hypot(nx, ny);
        if (l > 0.95) {
          nx *= 0.95 / l;
          ny *= 0.95 / l;
        }
        const o = ((fy + y) * W + fx + x) * 4;
        // soft ceiling, so gaining up to the wanted mean keeps the detail in the core
        const a = SMOKE_PEAK * Math.tanh((d * gain) / SMOKE_PEAK);
        out[o] = Math.round((nx * 0.5 + 0.5) * 255);
        out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        out[o + 2] = Math.round(255 * fbm(px * 4.5 + 20 + t, py * 4.5 + 30));
        out[o + 3] = Math.round(255 * a);
      }
    }
  }
  return out;
}

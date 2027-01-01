/**
 * Distant silhouettes for the HDR sky: one tileable strip per setting, drawn once at start. Red, green and blue hold the
 * far, middle and near layer as coverage; the dome shader darkens the sky with them. Row 0 is the horizon.
 */
import * as THREE from 'three';

const W = 1024;
const H = 256;

/** Small deterministic generator (mulberry32), so the skyline is the same every run. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type G = CanvasRenderingContext2D;
type Draw = (g: G, x: number, r: () => number, k: number) => void;

const rect = (g: G, x: number, w: number, h: number, from = 0): void => g.fillRect(x, H - from - h, w, h);
const line = (g: G, w: number, pts: readonly (readonly [number, number])[]): void => {
  g.lineWidth = w;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, H - y) : g.moveTo(x, H - y)));
  g.stroke();
};

const stack: Draw = (g, x, r, k) => {
  const h = (90 + r() * 110) * k, w = (5 + r() * 6) * k;
  g.beginPath();
  g.moveTo(x - w * 0.75, H);
  g.lineTo(x - w * 0.45, H - h);
  g.lineTo(x + w * 0.45, H - h);
  g.lineTo(x + w * 0.75, H);
  g.fill();
  rect(g, x - w * 0.65, w * 1.3, 3 * k, h - 9 * k);
  rect(g, x - w * 0.7, w * 1.4, 2.5 * k, h * 0.6);
};
const cooling: Draw = (g, x, r, k) => {
  const h = (75 + r() * 40) * k, w = h * 0.42;
  g.beginPath();
  g.moveTo(x - w, H);
  g.quadraticCurveTo(x - w * 0.42, H - h * 0.6, x - w * 0.62, H - h);
  g.lineTo(x + w * 0.62, H - h);
  g.quadraticCurveTo(x + w * 0.42, H - h * 0.6, x + w, H);
  g.fill();
};
const tank: Draw = (g, x, r, k) => {
  const w = (22 + r() * 24) * k, h = (20 + r() * 26) * k;
  rect(g, x - w / 2, w, h);
  g.beginPath();
  g.ellipse(x, H - h, w / 2, w * 0.16, 0, 0, Math.PI * 2);
  g.fill();
};
const hall: Draw = (g, x, r, k) => {
  const n = 2 + Math.floor(r() * 4), w = 22 * k, h = (26 + r() * 26) * k;
  for (let i = 0; i < n; i++) {
    // saw-tooth roof
    g.beginPath();
    g.moveTo(x + i * w, H);
    g.lineTo(x + i * w, H - h - 11 * k);
    g.lineTo(x + (i + 1) * w + 0.6, H - h);
    g.lineTo(x + (i + 1) * w + 0.6, H);
    g.fill();
  }
};
const tower: Draw = (g, x, r, k) => {
  // open steel frame with floors and cross braces
  const h = (80 + r() * 80) * k, w = (17 + r() * 12) * k, floors = 4 + Math.floor(r() * 3);
  for (const s of [-0.5, 0, 0.5]) line(g, 2 * k, [[x + s * w, 0], [x + s * w, h]]);
  for (let i = 1; i <= floors; i++) {
    const y = (h * i) / floors, y0 = (h * (i - 1)) / floors;
    line(g, 2.2 * k, [[x - w * 0.62, y], [x + w * 0.62, y]]);
    line(g, 1.1 * k, i % 2 ? [[x - w / 2, y0], [x + w / 2, y]] : [[x + w / 2, y0], [x - w / 2, y]]);
    if (r() > 0.45) rect(g, x - w * 0.5 + r() * w * 0.4, w * 0.5, (h / floors) * 0.7, y0);
  }
  line(g, 1.2 * k, [[x, h], [x, h + 22 * k]]);
};
const crane: Draw = (g, x, r, k) => {
  const h = (95 + r() * 50) * k, s = r() > 0.5 ? 1 : -1, arm = (60 + r() * 40) * k;
  line(g, 3 * k, [[x, 0], [x, h]]);
  line(g, 2.6 * k, [[x - s * arm * 0.3, h * 0.93], [x + s * arm, h * 0.93]]);
  line(g, 1 * k, [[x - s * arm * 0.3, h * 0.93], [x, h * 1.1], [x + s * arm * 0.8, h * 0.93]]);
  rect(g, x - s * arm * 0.3 - 5 * k, 10 * k, 9 * k, h * 0.93 - 9 * k);
  line(g, 0.9 * k, [[x + s * arm * 0.7, h * 0.93], [x + s * arm * 0.7, h * 0.5]]);
};
const pipes: Draw = (g, x, r, k) => {
  const w = (60 + r() * 70) * k, h = (22 + r() * 14) * k;
  line(g, 3.4 * k, [[x, h], [x + w, h]]);
  line(g, 1.8 * k, [[x, h - 6 * k], [x + w, h - 6 * k]]);
  for (let i = 0; i <= 4; i++) line(g, 1.6 * k, [[x + (w * i) / 4, 0], [x + (w * i) / 4, h]]);
};
const pylon: Draw = (g, x, r, k) => {
  const h = (70 + r() * 40) * k, w = 15 * k, lean = (r() - 0.5) * 26 * k;
  line(g, 1.7 * k, [[x - w / 2, 0], [x + lean, h], [x + w / 2, 0]]);
  for (const t of [0.55, 0.75]) line(g, 1.5 * k, [[x + lean * t - w * 0.95, h * t], [x + lean * t + w * 0.95, h * t]]);
};
const ribs: Draw = (g, x, r, k) => {
  // keel and frames of a wrecked hull
  const n = 5 + Math.floor(r() * 4), s = r() > 0.5 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const h = (30 + 34 * Math.sin((Math.PI * (i + 1)) / (n + 1)) + r() * 10) * k, px = x + s * i * 13 * k;
    g.lineWidth = 3 * k;
    g.beginPath();
    g.moveTo(px, H);
    g.quadraticCurveTo(px - s * 5 * k, H - h * 0.8, px + s * 11 * k, H - h);
    g.stroke();
  }
};
const spire: Draw = (g, x, r, k) => {
  const h = (55 + r() * 80) * k, w = (14 + r() * 16) * k, lean = (r() - 0.5) * 16 * k;
  g.beginPath();
  g.moveTo(x - w, H);
  g.lineTo(x - w * 0.45, H - h * 0.45);
  g.lineTo(x - w * 0.3 + lean, H - h * (0.9 + r() * 0.1));
  g.lineTo(x + w * 0.2 + lean, H - h);
  g.lineTo(x + w * 0.4, H - h * 0.5);
  g.lineTo(x + w, H);
  g.fill();
};

/** Tileable ragged ground line: sines with whole periods per tile. */
function ground(g: G, r: () => number, base: number, amp: number, mesa: number): void {
  const waves = [2, 3, 5, 9, 17].map((n) => [n, r() * Math.PI * 2, 1 / Math.sqrt(n)] as const);
  g.beginPath();
  g.moveTo(-2, H);
  for (let x = -2; x <= W + 2; x += 2) {
    let v = 0;
    for (const [n, p, a] of waves) v += a * Math.sin((x / W) * Math.PI * 2 * n + p);
    // mesa > 0 flattens the crests into terraces
    if (mesa > 0) v = v * (1 - mesa) + mesa * Math.tanh(v * 5) * 0.9;
    g.lineTo(x, H - Math.max(2, base + amp * v));
  }
  g.lineTo(W + 2, H);
  g.fill();
}

interface Layer {
  base: number;
  amp: number;
  mesa: number;
  scale: number;
  every: number;
  things: readonly Draw[];
}

function strip(seed: number, layers: readonly [Layer, Layer, Layer]): THREE.DataTexture {
  const data = new Uint8Array(W * H * 4);
  layers.forEach((l, ch) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = g.strokeStyle = '#fff';
    const r = rng(seed + ch * 977);
    ground(g, r, l.base, l.amp, l.mesa);
    for (let x = r() * l.every; x < W; x += l.every * (0.45 + r() * 1.1)) {
      const draw = l.things[Math.floor(r() * l.things.length)]!;
      const s = Math.floor(r() * 1e9), k = l.scale * (0.75 + r() * 0.5);
      // drawn three times so shapes that cross the seam continue on the other side
      for (const o of [-W, 0, W]) draw(g, x + o, rng(s), k);
    }
    const px = g.getImageData(0, 0, W, H).data;
    // row 0 of the texture is the horizon
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[(y * W + x) * 4 + ch] = px[((H - 1 - y) * W + x) * 4 + 3]!;
  });
  // nothing may touch the top row: it is what the sampler repeats above the strip
  data.fill(0, W * (H - 1) * 4);
  const t = new THREE.DataTexture(data, W, H);
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function drawSkylines(): { industry: THREE.Texture; waste: THREE.Texture } {
  return {
    industry: strip(71, [
      { base: 12, amp: 5, mesa: 0, scale: 0.7, every: 26, things: [stack, tower, hall, tank, stack, cooling] },
      { base: 9, amp: 4, mesa: 0, scale: 0.85, every: 48, things: [tower, stack, pipes, hall, crane, tank, stack] },
      { base: 6, amp: 3, mesa: 0, scale: 1, every: 118, things: [crane, tower, pipes, tank, hall, stack] },
    ]),
    waste: strip(433, [
      { base: 128, amp: 44, mesa: 0.75, scale: 0.9, every: 170, things: [spire, spire, stack] },
      { base: 84, amp: 34, mesa: 0.45, scale: 1.1, every: 130, things: [spire, pylon, ribs, spire] },
      { base: 40, amp: 14, mesa: 0, scale: 1.5, every: 230, things: [pylon, ribs, pylon, stack] },
    ]),
  };
}

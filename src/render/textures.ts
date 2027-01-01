import * as THREE from 'three';
import type { SignDef } from '../content/levelTypes';

/** Procedural canvas textures and small texture helpers (no assets needed). */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function makeHazardTexture(): THREE.CanvasTexture {
  const N = 256;
  const [c, g] = canvas(N, N);
  g.fillStyle = '#1f1b17';
  g.fillRect(0, 0, N, N);
  // wide diagonal yellow stripes (2 per tile), then heavy wear on top
  g.fillStyle = '#c28f18';
  const period = N / 2;
  for (let i = -3; i < 5; i++) {
    g.beginPath();
    g.moveTo(i * period, N);
    g.lineTo(i * period + 52, N);
    g.lineTo(i * period + 52 + N, 0);
    g.lineTo(i * period + N, 0);
    g.closePath();
    g.fill();
  }
  // scuffed / rusted wear
  for (let i = 0; i < 1400; i++) {
    const r = Math.random();
    g.fillStyle = r < 0.5 ? `rgba(24,18,12,${0.15 + Math.random() * 0.4})` : r < 0.8 ? `rgba(110,60,25,${Math.random() * 0.35})` : `rgba(70,66,60,${Math.random() * 0.3})`;
    g.fillRect(Math.random() * N, Math.random() * N, 1 + Math.random() * 10, 1 + Math.random() * 4);
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(22,16,10,${0.25 + Math.random() * 0.3})`;
    g.beginPath();
    g.ellipse(Math.random() * N, Math.random() * N, 8 + Math.random() * 30, 5 + Math.random() * 18, Math.random() * 3, 0, 6.3);
    g.fill();
  }
  const t = finish(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function makeGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)'): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.25, mid);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return finish(c);
}

export function makeRingTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.strokeStyle = '#fff';
  g.lineWidth = 9;
  g.shadowColor = '#fff';
  g.shadowBlur = 10;
  g.beginPath();
  g.arc(64, 64, 46, 0, Math.PI * 2);
  g.stroke();
  return finish(c);
}

/** Soft star/streak used for muzzle flash. */
export function makeFlashTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 60);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < 6; i++) {
    g.save();
    g.translate(64, 64);
    g.rotate((i / 6) * Math.PI + 0.2);
    g.beginPath();
    g.moveTo(-62, 0);
    g.lineTo(0, -3.5);
    g.lineTo(62, 0);
    g.lineTo(0, 3.5);
    g.fill();
    g.restore();
  }
  return finish(c);
}

export function makeDecalTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.45, 'rgba(10,6,4,0.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return finish(c);
}

export function makeCrossTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#e9e4dc';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#c4281c';
  g.fillRect(24, 10, 16, 44);
  g.fillRect(10, 24, 44, 16);
  return finish(c);
}

const SIGN_STYLE: Record<SignDef['style'], { bg: string; fg: string; font: string; border: string }> = {
  stencil: { bg: '#2a2825', fg: '#d8d2c4', font: '700 {s}px "Rajdhani", "Arial Narrow", sans-serif', border: '#d8d2c4' },
  warning: { bg: '#d9a21b', fg: '#16120e', font: '700 {s}px "Rajdhani", "Arial Narrow", sans-serif', border: '#16120e' },
  scrawl: { bg: '#3a2c24', fg: '#b83a22', font: 'italic 600 {s}px "Segoe Print", "Comic Sans MS", cursive', border: '#3a2c24' },
};

export function makeSignTexture(def: SignDef): THREE.CanvasTexture {
  const px = 128; // pixels per meter
  const w = Math.max(64, Math.round(def.width * px));
  const h = Math.max(64, Math.round(def.height * px));
  const [c, g] = canvas(w, h);
  const st = SIGN_STYLE[def.style];
  g.fillStyle = st.bg;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h * 0.002; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 5, 1 + Math.random() * 2);
  }
  if (def.style !== 'scrawl') {
    g.strokeStyle = st.border;
    g.lineWidth = Math.max(3, h * 0.035);
    g.strokeRect(g.lineWidth, g.lineWidth, w - g.lineWidth * 2, h - g.lineWidth * 2);
  }
  const lines = def.lines.length ? def.lines : [''];
  const lh = (h * 0.8) / lines.length;
  let size = Math.min(lh * 0.82, 96);
  g.fillStyle = st.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = st.font.replace('{s}', String(size));
  const widest = Math.max(...lines.map((l) => g.measureText(l).width), 1);
  if (widest > w * 0.9) {
    size *= (w * 0.9) / widest;
    g.font = st.font.replace('{s}', String(size));
  }
  lines.forEach((l, i) => {
    g.save();
    if (def.style === 'scrawl') g.rotate(((i % 2 ? 1 : -1) * 0.025));
    g.fillText(l, w / 2, h * 0.1 + lh * (i + 0.5));
    g.restore();
  });
  const t = finish(c);
  t.anisotropy = 8;
  return t;
}

/** Emissive mask for cooling slag: only the bright orange cracks glow. */
export function makeCrackEmissive(img: CanvasImageSource & { width: number; height: number }): THREE.CanvasTexture {
  const size = 512;
  const [c, g] = canvas(size, size);
  g.drawImage(img, 0, 0, size, size);
  const d = g.getImageData(0, 0, size, size);
  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i],
      gg = d.data[i + 1],
      b = d.data[i + 2];
    const heat = Math.max(0, Math.min(1, ((r - Math.max(gg, b) - 60) / 120) * (r / 255)));
    const e = heat * heat;
    d.data[i] = 255 * e;
    d.data[i + 1] = 150 * e;
    d.data[i + 2] = 40 * e;
    d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const t = finish(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Emissive mask from an albedo image: keeps pixels whose hue is in range and bright/saturated enough.
 * glTF textures are not Y-flipped (flipY=false), so the mask must match.
 */
export function makeHueEmissive(
  img: CanvasImageSource & { width: number; height: number },
  h: { hue: [number, number]; sat: number; val: number },
): THREE.CanvasTexture {
  const size = 256;
  const [c, g] = canvas(size, size);
  g.drawImage(img, 0, 0, size, size);
  const d = g.getImageData(0, 0, size, size);
  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i] / 255, gg = d.data[i + 1] / 255, b = d.data[i + 2] / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    const v = mx, sat = mx > 0 ? (mx - mn) / mx : 0;
    let hue = 0;
    if (mx !== mn) {
      if (mx === r) hue = ((gg - b) / (mx - mn)) % 6;
      else if (mx === gg) hue = (b - r) / (mx - mn) + 2;
      else hue = (r - gg) / (mx - mn) + 4;
      hue = (hue * 60 + 360) % 360;
    }
    const inHue = hue >= h.hue[0] && hue <= h.hue[1];
    const k = inHue ? Math.min(1, Math.max(0, (sat - h.sat) / 0.2 + 0.2)) * Math.min(1, Math.max(0, (v - h.val) / 0.15 + 0.2)) : 0;
    const e = (sat >= h.sat * 0.8 && v >= h.val * 0.8 ? k : 0) * 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = e;
    d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Cells of the level decal atlas, 4 x 4 from the top left. */
export const DECAL_CELLS = {
  line: 0, hazard: 1, number: 2, arrow: 3,
  stencil: 4, soot: 5, sootUp: 6, rustLeak: 7,
  darkLeak: 8, tyre: 9, oil: 10, cracks: 11,
  keepClear: 12, sector: 13, drips: 14, wash: 15,
} as const;
export type DecalCell = keyof typeof DECAL_CELLS;

/** Paint, soot, leaks and tracks for the static level decals, on transparency (1024 px). Seeded: same every load. */
export function makeDecalAtlas(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S * 4, S * 4);
  let seed = 7411;
  const rnd = (): number => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647;
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const blob = (x: number, y: number, rx: number, ry: number, rgb: string, a: number): void => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(0.55, `rgba(${rgb},${a * 0.6})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  /** Flakes paint away. */
  const wear = (n: number, size: number): void => {
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < n; i++) blob(rnd() * S, rnd() * S, between(1, size), between(1, size * 0.6), '0,0,0', between(0.5, 1));
    g.globalCompositeOperation = 'source-over';
  };
  const cell = (name: DecalCell, draw: () => void): void => {
    const i = DECAL_CELLS[name];
    g.save();
    g.translate((i % 4) * S, Math.floor(i / 4) * S);
    g.beginPath();
    g.rect(4, 4, S - 8, S - 8);
    g.clip();
    draw();
    g.restore();
  };
  const text = (lines: string[], size: number, colour: string): void => {
    g.fillStyle = colour;
    g.font = `700 ${size}px "Rajdhani", "Arial Narrow", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, S / 2, S / 2 + (i - (lines.length - 1) / 2) * size, S - 24));
    // stencil bridges
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    for (let x = 40; x < S; x += 58) g.fillRect(x, 0, 4, S);
    g.globalCompositeOperation = 'source-over';
  };
  cell('line', () => {
    g.fillStyle = 'rgba(176,128,30,0.85)';
    g.fillRect(0, 98, S, 60);
    wear(260, 14);
  });
  cell('hazard', () => {
    g.fillStyle = 'rgba(20,16,12,0.85)';
    g.fillRect(0, 70, S, 116);
    g.fillStyle = 'rgba(178,130,26,0.9)';
    for (let x = -130; x < S; x += 64) {
      g.beginPath();
      g.moveTo(x, 186);
      g.lineTo(x + 32, 186);
      g.lineTo(x + 148, 70);
      g.lineTo(x + 116, 70);
      g.fill();
    }
    wear(320, 16);
  });
  const paint = 'rgba(182,172,152,0.55)';
  cell('number', () => {
    text(['07'], 190, paint);
    wear(420, 16);
  });
  cell('arrow', () => {
    g.fillStyle = paint;
    g.beginPath();
    for (const [x, y] of [[128, 20], [218, 128], [162, 128], [162, 236], [94, 236], [94, 128], [38, 128]] as const) g.lineTo(x, y);
    g.fill();
    wear(240, 14);
  });
  cell('stencil', () => {
    text(['BAY 3', 'SLAGWIRE'], 58, paint);
    wear(420, 12);
  });
  cell('soot', () => {
    for (let i = 0; i < 26; i++) blob(128 + between(-60, 60), 128 + between(-60, 60), between(16, 62), between(16, 56), '14,10,8', between(0.12, 0.34));
  });
  cell('sootUp', () => {
    for (let i = 0; i < 44; i++) {
      const t = rnd();
      blob(128 + between(-1, 1) * (20 + 70 * t), 236 - t * 200, between(14, 40), between(20, 54), '12,9,7', 0.34 * (1 - t * 0.75));
    }
  });
  const streaks = (rgb: string, n: number): void => {
    for (let i = 0; i < n; i++) {
      const x = 128 + between(-1, 1) * between(0, 84), len = between(40, 230), w = between(2, 12);
      const gr = g.createLinearGradient(0, 8, 0, 8 + len);
      gr.addColorStop(0, `rgba(${rgb},${between(0.25, 0.6)})`);
      gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr;
      g.fillRect(x, 8, w, len);
    }
    blob(128, 14, 90, 16, rgb, 0.5);
  };
  cell('rustLeak', () => streaks('86,38,12', 34));
  cell('darkLeak', () => streaks('10,14,10', 30));
  cell('tyre', () => {
    // two treads running down the cell; tiles end to end
    for (const x of [46, 176]) {
      g.fillStyle = 'rgba(22,15,10,0.28)';
      g.fillRect(x, 0, 34, S);
      g.fillStyle = 'rgba(14,10,7,0.5)';
      for (let y = 0; y < S; y += 16) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 17, y + 8);
        g.lineTo(x + 34, y);
        g.lineTo(x + 34, y + 6);
        g.lineTo(x + 17, y + 14);
        g.lineTo(x, y + 6);
        g.fill();
      }
    }
    wear(70, 18);
  });
  cell('oil', () => {
    blob(128, 128, 62, 48, '8,6,4', 0.85);
    for (let i = 0; i < 40; i++) {
      const a = rnd() * 6.283, r = between(30, 108);
      blob(128 + Math.cos(a) * r, 128 + Math.sin(a) * r * 0.8, between(3, 16), between(3, 13), '10,7,5', between(0.4, 0.8));
    }
  });
  cell('cracks', () => {
    g.strokeStyle = 'rgba(12,8,6,0.8)';
    for (let k = 0; k < 6; k++) {
      let x = 128, y = 128, a = (k / 6) * 6.283 + rnd();
      for (let i = 0; i < 9; i++) {
        g.lineWidth = Math.max(1, 4.5 - i * 0.45);
        g.beginPath();
        g.moveTo(x, y);
        a += between(-0.7, 0.7);
        x += Math.cos(a) * 13;
        y += Math.sin(a) * 13;
        g.lineTo(x, y);
        g.stroke();
      }
    }
  });
  cell('keepClear', () => {
    text(['KEEP', 'CLEAR'], 92, 'rgba(182,134,34,0.85)');
    wear(220, 11);
  });
  cell('sector', () => {
    g.strokeStyle = paint;
    g.lineWidth = 9;
    g.strokeRect(22, 58, 212, 140);
    text(['SECTOR C', 'LINE 2'], 50, paint);
    wear(220, 10);
  });
  cell('drips', () => {
    for (let i = 0; i < 90; i++) blob(between(20, 236), between(20, 236), between(2, 13), between(2, 11), '12,9,7', between(0.3, 0.75));
  });
  cell('wash', () => {
    // grime rising from the foot of a wall; runs edge to edge
    const gr = g.createLinearGradient(0, S, 0, 0);
    gr.addColorStop(0, 'rgba(36,23,13,0.62)');
    gr.addColorStop(0.4, 'rgba(36,23,13,0.24)');
    gr.addColorStop(0.9, 'rgba(36,23,13,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    wear(110, 26);
  });
  return finish(c);
}

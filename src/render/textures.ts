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

import { assetUrl } from '../content/assetTypes';
import { sceneLight, setLightVolumeData } from './sceneLight';

/** Header and packed cells written by scripts/assets/light-volume.mjs. */
export interface LightVolumeFile {
  key: string;
  dim: [number, number, number];
  min: [number, number, number];
  size: [number, number, number];
  range: number;
  data: string;
}

/** Undo the planar delta coding: returns RGBA8 cells, x fastest, then y, then z. */
export function decodeCells(planar: Uint8Array, cells: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(cells * 4);
  for (let c = 0; c < 4; c++) {
    let v = 0;
    for (let i = 0; i < cells; i++) out[i * 4 + c] = v = (v + planar[c * cells + i]) & 255;
  }
  return out;
}

async function inflate(b64: string): Promise<Uint8Array> {
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

let ready = false;
let loading: Promise<void> | null = null;
let wanted = 0;
/** Bounced light relative to the baked value, and how strongly the volume darkens closed places. */
const BOUNCE = 1.6;

/** Loads the baked volume once. Without it (missing file, old browser) the lighting simply stays unshaded. */
export function loadLightVolume(): Promise<void> {
  return (loading ??= load());
}

async function load(): Promise<void> {
  try {
    const res = await fetch(assetUrl('textures/light_volume.json'));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const f = (await res.json()) as LightVolumeFile;
    const [w, h, d] = f.dim;
    setLightVolumeData(decodeCells(await inflate(f.data), w * h * d), w, h, d);
    sceneLight.volumeMin.set(f.min, 0);
    sceneLight.volumeInv.set([1 / f.size[0], 1 / f.size[1], 1 / f.size[2], f.range * BOUNCE]);
    ready = true;
    setLightVolumeStrength(wanted);
  } catch (err) {
    console.warn('light volume not loaded', err);
  }
}

/** 0 = off (quality 'low'), 1 = full. */
export function setLightVolumeStrength(k: number): void {
  wanted = k;
  sceneLight.volumeMin[3] = ready ? k : 0;
}

/** The weapon is drawn in its own space: light all of it as if it were at the camera. */
export function lightVolumeAt(p: { x: number; y: number; z: number } | null): void {
  if (p) sceneLight.volumeAt.set([p.x, p.y, p.z, 1]);
  else sceneLight.volumeAt[3] = 0;
}

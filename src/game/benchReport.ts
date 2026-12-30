/** The benchmark's result shape, GPU name check and plain-text report. Pure. */
import { QUALITY, SHADOWS, type Quality, type ShadowQuality } from '../render/quality';
import type { Summary } from './frameStats';

export interface BenchViewResult {
  id: string;
  label: string;
  frame: Summary;
  /** null when GPU timing is unavailable or every query was disjoint. */
  gpu: Summary | null;
  drawCalls: number;
  triangles: number;
  enemies: number;
}

export interface BenchResult {
  when: string;
  gpuName: string;
  gpuWarning: string | null;
  timerQuery: boolean;
  userAgent: string;
  /** Canvas drawing buffer. */
  buffer: { width: number; height: number };
  /** Size of the 3D frame before it is stretched to the canvas. */
  frame: { width: number; height: number };
  css: { width: number; height: number };
  dpr: number;
  quality: string;
  renderScale: number;
  ao: boolean;
  bloom: number;
  shadows: string;
  fov: number;
  /** Some branch assets had not arrived when measuring started. */
  missingAssets: number;
  views: BenchViewResult[];
}

/** A warning when the renderer string points to a software or integrated GPU, else null. */
export function gpuWarning(name: string): string | null {
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(n)) {
    return 'SOFTWARE rendering: these numbers say nothing about your graphics card. Turn on hardware acceleration in the browser.';
  }
  const intel = n.includes('intel') && !/arc(\(tm\))?\s+(pro\s+)?[ab]\d{3}/.test(n);
  const amdIgpu = /radeon(\(tm\))?\s+(\d{3}m\b|graphics)|vega\s+\d+\s+graphics/.test(n);
  if (intel || amdIgpu) {
    return 'This looks like the INTEGRATED graphics chip, not the dedicated card. In Windows: Settings > System > Display > Graphics, set your browser to "High performance", restart the browser and run again (laptop plugged in).';
  }
  return null;
}

const f1 = (v: number): string => v.toFixed(1);

/** Sun cascades per level. Not in QUALITY or SHADOWS: quality.ts only describes "two-cascade" in a comment. */
const CASCADE_COUNT = 2;

/**
 * What the measured quality level turns on, read from QUALITY (feature flags, light counts) and
 * SHADOWS (map sizes, read from the `shadows` setting). Returns the text after "lighting", or null
 * for an unknown level. Flags that are off are left out.
 */
export function lightingSummary(quality: string, shadows: string): string | null {
  if (!Object.hasOwn(QUALITY, quality) || !Object.hasOwn(SHADOWS, shadows)) return null;
  const q = QUALITY[quality as Quality];
  const sh = SHADOWS[shadows as ShadowQuality];
  const parts = [
    q.cascades ? `cascades ${CASCADE_COUNT}x${sh.cascadeSize} to ${sh.cascadeFar} m` : `sun ${sh.size} px, ${sh.half} m box`,
  ];
  if (q.spotShadows > 0) parts.push(`spot shadows ${q.spotShadows}`);
  parts.push(`lights ${q.lights}`);
  if (q.shafts) parts.push('shafts on');
  if (q.lightVolume) parts.push('light volume on');
  if (q.heightFog) parts.push('height fog on');
  if (q.sectorEnv) parts.push('sector env on');
  return parts.join(', ');
}

export function formatBenchReport(r: BenchResult): string {
  const lines = [
    'ASHFALL: SLAGWIRE graphics benchmark',
    `date      ${r.when}`,
    `GPU       ${r.gpuName}`,
  ];
  if (r.gpuWarning) lines.push(`WARNING   ${r.gpuWarning}`);
  lines.push(
    `GPU timer ${r.timerQuery ? 'available' : 'NOT available: frame times are capped by the display refresh'}`,
    `canvas    ${r.buffer.width}x${r.buffer.height} (window ${r.css.width}x${r.css.height}, devicePixelRatio ${+r.dpr.toFixed(2)})`,
    `3D frame  ${r.frame.width}x${r.frame.height}`,
    `settings  quality ${r.quality}, renderScale ${r.renderScale}, AO ${r.ao ? 'on' : 'off'}, bloom ${r.bloom}, shadows ${r.shadows}, FOV ${r.fov} (auto scale off)`,
  );
  const lighting = lightingSummary(r.quality, r.shadows);
  if (lighting) lines.push(`lighting  ${lighting}`);
  lines.push(`browser   ${r.userAgent}`);
  if (r.missingAssets) lines.push(`WARNING   ${r.missingAssets} assets had not loaded; some views are incomplete`);
  lines.push('', 'view             frame ms p50/p95/p99     GPU ms p50/p95/p99    frames  draws  triangles  enemies');
  for (const v of r.views) {
    const frame = `${f1(v.frame.p50)}/${f1(v.frame.p95)}/${f1(v.frame.p99)}`;
    const gpu = v.gpu ? `${f1(v.gpu.p50)}/${f1(v.gpu.p95)}/${f1(v.gpu.p99)}` : 'n/a';
    lines.push(
      `${v.id.padEnd(16)} ${frame.padEnd(24)} ${gpu.padEnd(21)} ${String(v.frame.count).padStart(6)} ${String(v.drawCalls).padStart(6)} ${String(v.triangles).padStart(10)} ${String(v.enemies).padStart(8)}`,
    );
  }
  return lines.join('\n');
}

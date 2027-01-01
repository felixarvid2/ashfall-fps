import { describe, expect, it } from 'vitest';
import { formatBenchReport, gpuWarning, lightingSummary, type BenchResult } from '../src/game/benchReport';
import { QUALITY, SHADOWS } from '../src/render/quality';
import { BENCH_FIGHT_VIEW, BENCH_VIEWS } from '../src/game/benchViews';

describe('benchmark report', () => {
  it('accepts dedicated cards', () => {
    for (const n of [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Laptop GPU (0x00002D19) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, AMD Radeon RX 7600M XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11)',
    ]) expect(gpuWarning(n), n).toBeNull();
  });

  it('warns about integrated and software renderers', () => {
    for (const n of [
      'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)',
      'ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11)',
      'ANGLE (AMD, AMD Radeon(TM) 780M Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)',
    ]) expect(gpuWarning(n), n).toMatch(/INTEGRATED/);
    for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Microsoft Basic Render Driver']) {
      expect(gpuWarning(n), n).toMatch(/SOFTWARE/);
    }
  });

  it('writes one line per view', () => {
    const s = { count: 100, mean: 8, p50: 8, p95: 9.5, p99: 12 };
    const r: BenchResult = {
      when: '2026-01-01T00:00:00Z', gpuName: 'GPU X', gpuWarning: null, timerQuery: true, userAgent: 'UA',
      buffer: { width: 1920, height: 1080 }, frame: { width: 1920, height: 1080 }, css: { width: 1536, height: 864 }, dpr: 1.25,
      quality: 'high', renderScale: 1, ao: true, bloom: 0.6, shadows: 'high', fov: 90, missingAssets: 0,
      views: [{ id: 'yard_spawn', label: 'Yard', frame: s, gpu: null, drawCalls: 300, triangles: 1234567, enemies: 0 }],
    };
    const text = formatBenchReport(r);
    expect(text).toContain('GPU X');
    expect(text).toContain('1920x1080');
    expect(text).toMatch(/yard_spawn\s+8\.0\/9\.5\/12\.0\s+n\/a\s+100\s+300\s+1234567/);
  });

  it('states the lighting of the low preset (single sun box, no cascades)', () => {
    const sh = SHADOWS.low;
    expect(lightingSummary('low', 'low')).toBe(`sun ${sh.size} px, ${sh.half} m box, lights ${QUALITY.low.lights}`);
    const r = benchResult('low', 'low');
    expect(formatBenchReport(r)).toContain(`\nlighting  sun ${sh.size} px, ${sh.half} m box, lights ${QUALITY.low.lights}\n`);
    expect(formatBenchReport(r)).not.toMatch(/cascades|spot shadows|shafts/);
  });

  it('states the lighting of the high preset (cascades, spot shadow, all effects)', () => {
    const sh = SHADOWS.high;
    const q = QUALITY.high;
    expect(lightingSummary('high', 'high')).toBe(
      `cascades 2x${sh.cascadeSize} to ${sh.cascadeFar} m, spot shadows ${q.spotShadows}, lights ${q.lights}, shafts on, light volume on, height fog on, sector env on`,
    );
    expect(formatBenchReport(benchResult('high', 'high'))).toContain(`\nlighting  cascades 2x${sh.cascadeSize} to ${sh.cascadeFar} m, spot shadows 1, lights 8, shafts on`);
  });

  it('has unique view ids', () => {
    const ids = [...BENCH_VIEWS, BENCH_FIGHT_VIEW].map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  function benchResult(quality: string, shadows: string): BenchResult {
    const s = { count: 100, mean: 8, p50: 8, p95: 9.5, p99: 12 };
    return {
      when: '2026-01-01T00:00:00Z', gpuName: 'GPU X', gpuWarning: null, timerQuery: true, userAgent: 'UA',
      buffer: { width: 1920, height: 1080 }, frame: { width: 1920, height: 1080 }, css: { width: 1536, height: 864 }, dpr: 1.25,
      quality, renderScale: 1, ao: true, bloom: 0.6, shadows, fov: 90, missingAssets: 0,
      views: [{ id: 'yard_spawn', label: 'Yard', frame: s, gpu: null, drawCalls: 300, triangles: 1234567, enemies: 0 }],
    };
  }
});

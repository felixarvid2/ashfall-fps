import { describe, expect, it } from 'vitest';
import { AutoScaler, SCALE_STEPS } from '../src/game/autoScale';

/** Feeds `seconds` of frames; `cost` maps the current scale to [frame ms, GPU ms]. Returns every scale change. */
function run(a: AutoScaler, seconds: number, cost: (scale: number, i: number) => [number, number | null]): number[] {
  const changes: number[] = [];
  let t = 0;
  for (let i = 0; t < seconds * 1000; i++) {
    const before = a.scale;
    const [f, g] = cost(before, i);
    a.push(f, g);
    t += f;
    if (a.scale !== before) changes.push(a.scale);
  }
  return changes;
}
/** A 60 Hz display with timer jitter. */
const vsync60 = (i: number): number => 16.67 + (i % 2 ? 0.4 : -0.4);

describe('auto scale', () => {
  it('leaves a steady 60 Hz game alone', () => {
    const a = new AutoScaler();
    expect(run(a, 60, (_s, i) => [vsync60(i), null])).toEqual([]);
    expect(run(a, 30, (_s, i) => [vsync60(i), 9])).toEqual([]);
  });

  it('ignores single hitches, stalls and short slow spells', () => {
    const a = new AutoScaler();
    expect(run(a, 30, (_s, i) => (i % 200 === 100 ? [120, 100] : [16.7, 10]))).toEqual([]);
    expect(run(a, 30, (_s, i) => [i % 100 === 50 ? 4000 : 16.7, null])).toEqual([]);
    // one slow second in every ten
    expect(run(new AutoScaler(), 60, (_s, i) => (i % 600 < 30 ? [33, 30] : [16.7, 8]))).toEqual([]);
  });

  it('lowers after about 2 s over budget and stops at the floor', () => {
    const a = new AutoScaler();
    expect(run(a, 2.5, () => [33, 30])).toEqual([]);
    expect(run(a, 2, () => [33, 30])).toEqual([0.9]);
    run(a, 60, () => [50, 48]);
    expect(a.scale).toBe(SCALE_STEPS[SCALE_STEPS.length - 1]);
    expect(a.scale).toBe(0.6);
  });

  it('settles where the GPU fits, without oscillating', () => {
    const a = new AutoScaler();
    // 21 ms at full resolution, proportional to the pixel count
    const changes = run(a, 180, (s) => {
      const gpu = 21 * s * s;
      return [gpu > 16.7 ? 33.3 : 16.7, gpu];
    });
    expect(changes).toEqual([0.9, 0.8].slice(0, changes.length));
    expect(21 * a.scale * a.scale).toBeLessThanOrEqual(16.7);
    expect(changes.length).toBeLessThanOrEqual(2);
  });

  it('raises again when the load goes away', () => {
    const a = new AutoScaler();
    run(a, 20, () => [33, 30]);
    expect(a.scale).toBeLessThan(1);
    run(a, 120, () => [16.7, 5]);
    expect(a.scale).toBe(1);
  });

  it('without GPU time, probes upward and backs off when the probe fails', () => {
    const a = new AutoScaler();
    const changes = run(a, 600, (s) => [s > 0.85 ? 33.3 : 16.7, null]);
    expect(a.scale).toBeLessThanOrEqual(0.9);
    const probes = changes.filter((s) => s === 0.9).length;
    expect(probes).toBeGreaterThan(1);
    // every 12 s at most without backoff would be ~40 probes
    expect(probes).toBeLessThan(10);
  });

  it('restores full resolution on request', () => {
    const a = new AutoScaler();
    run(a, 10, () => [33, 30]);
    a.restore();
    expect(a.scale).toBe(1);
  });
});

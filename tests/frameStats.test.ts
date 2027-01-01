import { describe, expect, it } from 'vitest';
import { SampleRing, percentile, summarize } from '../src/game/frameStats';

describe('frame stats', () => {
  it('takes nearest-rank percentiles', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect([percentile(v, 50), percentile(v, 95), percentile(v, 99), percentile(v, 100), percentile(v, 0)]).toEqual([50, 95, 99, 100, 1]);
    expect(percentile([], 95)).toBe(0);
  });

  it('summarizes unsorted input without changing it', () => {
    const v = [30, 10, 20];
    expect(summarize(v)).toEqual({ count: 3, mean: 20, p50: 20, p95: 30, p99: 30 });
    expect(v).toEqual([30, 10, 20]);
    expect(summarize([])).toEqual({ count: 0, mean: 0, p50: 0, p95: 0, p99: 0 });
  });

  it('keeps only the newest samples', () => {
    const r = new SampleRing(3);
    for (const v of [1, 2, 3, 4, 5]) r.push(v);
    expect(r.count).toBe(3);
    expect(r.last).toBe(5);
    expect(r.recent()).toEqual([5, 4, 3]);
    r.push(NaN);
    expect(r.count).toBe(3);
    r.clear();
    expect([r.count, r.last]).toEqual([0, 0]);
  });

  it('limits a window by the time it covers', () => {
    const r = new SampleRing(100);
    for (let i = 0; i < 50; i++) r.push(100);
    for (let i = 0; i < 10; i++) r.push(10);
    expect(r.recent(100)).toHaveLength(10);
    expect(r.summary(100).p99).toBe(10);
    expect(r.summary().count).toBe(60);
  });
});

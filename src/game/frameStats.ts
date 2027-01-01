/** Ring buffer of timing samples (ms) with percentile summaries. Pure, unit-tested in tests/frameStats.test.ts. */

export interface Summary {
  count: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
}

/** Nearest-rank percentile of an ascending array; 0 when empty. */
export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

export function summarize(values: readonly number[]): Summary {
  const s = [...values].sort((a, b) => a - b);
  let sum = 0;
  for (const v of s) sum += v;
  return { count: s.length, mean: s.length ? sum / s.length : 0, p50: percentile(s, 50), p95: percentile(s, 95), p99: percentile(s, 99) };
}

export class SampleRing {
  private buf: Float64Array;
  private next = 0;
  private len = 0;

  constructor(readonly capacity: number) {
    this.buf = new Float64Array(Math.max(1, Math.floor(capacity)));
  }

  push(v: number): void {
    if (!Number.isFinite(v)) return;
    this.buf[this.next] = v;
    this.next = (this.next + 1) % this.buf.length;
    if (this.len < this.buf.length) this.len++;
  }

  clear(): void {
    this.next = 0;
    this.len = 0;
  }

  get count(): number {
    return this.len;
  }

  get last(): number {
    return this.len ? this.buf[(this.next - 1 + this.buf.length) % this.buf.length]! : 0;
  }

  /**
   * The newest samples, newest first. With `spanMs`, stops once they add up to that much time
   * (for frame intervals: "the last few seconds").
   */
  recent(spanMs = Infinity): number[] {
    const out: number[] = [];
    let sum = 0;
    for (let i = 1; i <= this.len && sum < spanMs; i++) {
      const v = this.buf[(this.next - i + this.buf.length) % this.buf.length]!;
      out.push(v);
      sum += v;
    }
    return out;
  }

  summary(spanMs = Infinity): Summary {
    return summarize(this.recent(spanMs));
  }
}

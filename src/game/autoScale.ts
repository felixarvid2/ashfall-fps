/**
 * Automatic resolution scaling: a pure controller fed one sample per rendered frame.
 *
 * Samples are grouped into half-second buckets and judged by their p95, so a single hitch can never
 * change anything. The scale steps down after four slow buckets in a row (1.5-2 s; a spell of one second never does) and back up
 * only after a long stretch with clear headroom; a step up that fails makes the next one wait longer.
 */
import { percentile } from './frameStats';

export const SCALE_STEPS = [1, 0.9, 0.8, 0.7, 0.6] as const;

export interface AutoScaleConfig {
  /** Frame budget, ms (60 fps). */
  targetMs: number;
  bucketMs: number;
  /** Slow buckets in a row before stepping down. */
  downBuckets: number;
  /** Good buckets in a row before stepping up, when GPU time shows the headroom. */
  upBuckets: number;
  /** Same without GPU time: a blind probe, so it waits longer. */
  probeBuckets: number;
  /** Ignored time after a reset or a scale change (targets are being rebuilt). */
  settleMs: number;
  /** A gap this long is loading or a hidden tab, not the GPU: drop everything collected. */
  stallMs: number;
}

const DEFAULTS: AutoScaleConfig = { targetMs: 1000 / 60, bucketMs: 500, downBuckets: 4, upBuckets: 8, probeBuckets: 20, settleMs: 1500, stallMs: 250 };

/** Without GPU time, frame intervals are quantised to the display refresh: require really missed frames. */
const FRAME_MARGIN = 1.2;
/** GPU time predicted after a step up must stay below this share of the budget. */
const UP_MARGIN = 0.85;
/** Slow again this soon after a step up: that step failed. */
const FAILED_UP_MS = 10_000;
const MAX_BACKOFF = 16;

export class AutoScaler {
  private cfg: AutoScaleConfig;
  private step = 0;
  private frames: number[] = [];
  private gpu: number[] = [];
  private bucket = 0;
  private settle = 0;
  private slow = 0;
  private good = 0;
  private backoff = 1;
  private sinceUp = Infinity;

  constructor(cfg: Partial<AutoScaleConfig> = {}) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.settle = this.cfg.settleMs;
  }

  get scale(): number {
    return SCALE_STEPS[this.step]!;
  }

  /** Forget the collected frames (pause, menu, hidden tab, ...). The scale is kept. */
  reset(): void {
    this.clearBucket();
    this.slow = 0;
    this.good = 0;
    this.settle = this.cfg.settleMs;
  }

  /** Back to full resolution (feature off, new run). */
  restore(): void {
    this.reset();
    this.step = 0;
    this.backoff = 1;
    this.sinceUp = Infinity;
  }

  private clearBucket(): void {
    this.frames.length = 0;
    this.gpu.length = 0;
    this.bucket = 0;
  }

  /** One rendered frame: its interval and, if measured, a GPU time. Returns the scale to use. */
  push(frameMs: number, gpuMs: number | null = null): number {
    if (!(frameMs >= 0) || frameMs > this.cfg.stallMs) {
      this.reset();
      return this.scale;
    }
    this.sinceUp += frameMs;
    if (this.settle > 0) {
      this.settle -= frameMs;
      return this.scale;
    }
    this.frames.push(frameMs);
    if (gpuMs !== null && Number.isFinite(gpuMs)) this.gpu.push(gpuMs);
    this.bucket += frameMs;
    if (this.bucket >= this.cfg.bucketMs) this.judge();
    return this.scale;
  }

  private judge(): void {
    const enough = 5;
    if (this.frames.length < enough) {
      this.clearBucket();
      return;
    }
    const byGpu = this.gpu.length >= enough;
    const sorted = (byGpu ? this.gpu : this.frames).slice().sort((a, b) => a - b);
    const p95 = percentile(sorted, 95);
    this.clearBucket();
    const limit = byGpu ? this.cfg.targetMs : this.cfg.targetMs * FRAME_MARGIN;

    if (p95 > limit) {
      this.good = 0;
      if (++this.slow >= this.cfg.downBuckets && this.step < SCALE_STEPS.length - 1) {
        if (this.sinceUp < FAILED_UP_MS) this.backoff = Math.min(MAX_BACKOFF, this.backoff * 2);
        this.sinceUp = Infinity;
        this.step++;
        this.reset();
      }
      return;
    }
    this.slow = 0;
    if (this.step === 0) return;
    if (byGpu) {
      // GPU cost grows with the pixel count: only step up if the bigger frame still fits.
      const ratio = SCALE_STEPS[this.step - 1]! / this.scale;
      if (p95 * ratio * ratio > this.cfg.targetMs * UP_MARGIN) {
        this.good = 0;
        return;
      }
    }
    if (++this.good >= (byGpu ? this.cfg.upBuckets : this.cfg.probeBuckets) * this.backoff) {
      this.step--;
      this.sinceUp = 0;
      this.reset();
    }
  }
}

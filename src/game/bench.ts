/**
 * The in-game graphics benchmark: the camera visits every view of benchViews.ts while the simulation
 * stands still. Each view gets an unmeasured warm-up (shader compiles, texture uploads), then frame
 * intervals and GPU times are sampled. It owns a private Run that is never stepped for the fixed views
 * (the crowd view steps it a fixed number of ticks) and never reaches the profile, audio or results.
 */
import type { LevelDef } from '../content/levelTypes';
import { PhysicsWorld } from '../physics/world';
import type { GameRenderer } from '../render';
import type { InputSample } from '../input/input';
import type { Settings } from '../ui/types';
import { BENCH_FIGHT_VIEW, BENCH_VIEWS, type BenchView } from './benchViews';
import { gpuWarning, type BenchResult, type BenchViewResult } from './benchReport';
import { DEFAULT_FACTORIES } from './factories';
import { summarize } from './frameStats';
import { buildRenderFrame } from './frames';
import type { GpuTimer } from './gpuTimer';
import { Run } from './run';

export interface BenchTiming {
  warmupMs: number;
  warmupFrames: number;
  sampleMs: number;
  sampleFrames: number;
}

export const BENCH_TIMING: BenchTiming = { warmupMs: 1500, warmupFrames: 30, sampleMs: 4000, sampleFrames: 60 };
/** For automation on software rendering, where a frame can take a second. */
export const BENCH_TIMING_QUICK: BenchTiming = { warmupMs: 0, warmupFrames: 4, sampleMs: 0, sampleFrames: 5 };

/** Crowd size and how long it gets to walk before it is frozen (fixed ticks: same crowd every run). */
const CROWD = 100;
const CROWD_TICKS = 540;
const ASSET_TIMEOUT_MS = 120_000;
const DRAIN_FRAMES = 60;
/** Warm-up also waits for this many frames with an unchanged draw-call count (late asset hydration). */
const STABLE_FRAMES = 8;

const IDLE: InputSample = {
  moveX: 0, moveZ: 0, fireHeld: false, firePressed: false, jump: false, dash: false, reload: false,
  slot1: false, slot2: false, backup: false, interactPressed: false, interactHeld: false, yaw: 0, pitch: 0,
};

export interface BenchHooks {
  renderer: GameRenderer;
  level: LevelDef;
  settings: Settings;
  gpu: GpuTimer<number>;
  timing: BenchTiming;
  progress(text: string): void;
  done(result: BenchResult): void;
}

type Phase = 'loading' | 'warmup' | 'sample' | 'drain' | 'done';

export class Benchmark {
  private readonly views: readonly BenchView[] = [...BENCH_VIEWS, BENCH_FIGHT_VIEW];
  private readonly settings: Settings;
  private run: Run | null = null;
  private phase: Phase = 'loading';
  private index = 0;
  private frames = 0;
  private elapsed = 0;
  private clock = 0;
  private frameMs: number[] = [];
  private gpuMs: number[] = [];
  private stable = 0;
  private lastCalls = -1;
  private results: BenchViewResult[] = [];
  private missing = 0;
  private enemyCount = 0;
  private cancelled = false;

  constructor(private h: BenchHooks) {
    // Nothing random or motion-dependent may change what a view costs.
    this.settings = { ...h.settings, screenShake: 0, cameraBob: 0, flashIntensity: 0 };
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /** Loads every branch's assets and builds the private run. The level must already be built. */
  async prepare(): Promise<void> {
    const { renderer } = this.h;
    this.h.progress('Loading all areas…');
    renderer.preloadBranches();
    const start = performance.now();
    const pending = (): number => renderer.debug.assets.pendingAssets();
    while (!this.cancelled && pending() > 0 && performance.now() - start < ASSET_TIMEOUT_MS) {
      this.h.progress(`Loading all areas… ${pending()} assets left`);
      await new Promise((r) => setTimeout(r, 200));
    }
    if (this.cancelled) return;
    this.missing = pending();
    renderer.resetRun();
    const phys = PhysicsWorld.createSync(this.h.level);
    this.run = new Run({ level: this.h.level, seed: 'BENCH', starter: 'coil_carbine', loadout: null, skipTo: null, branch: null, boss: null, give: null }, phys, DEFAULT_FACTORIES);
    this.run.start({ skipDeployment: true });
    this.run.drainEvents();
    this.enterView(0);
  }

  private enterView(index: number): void {
    this.index = index;
    this.restartView();
    const view = this.views[index]!;
    if (view === BENCH_FIGHT_VIEW) this.spawnCrowd();
    this.h.progress(`View ${index + 1}/${this.views.length}: ${view.label}`);
  }

  private restartView(): void {
    this.phase = 'warmup';
    this.frames = 0;
    this.elapsed = 0;
    this.stable = 0;
    this.lastCalls = -1;
    this.frameMs = [];
    this.gpuMs = [];
    this.h.gpu.clear();
  }

  private spawnCrowd(): void {
    const run = this.run!;
    run.director.startStress?.(CROWD);
    for (let i = 0; i < CROWD_TICKS && !run.frozen; i++) {
      run.step(IDLE);
      // Renderer only: no audio, no banners and no enterArena (which would unload the other areas).
      this.h.renderer.handleEvents(run.drainEvents());
    }
  }

  private onVisibility = (): void => {
    if (this.phase === 'warmup' || this.phase === 'sample') this.restartView();
  };

  /** A GPU time arrived; `tag` is the view it was measured in. */
  gpuResult(ms: number, tag: number): void {
    if (tag === this.index) this.gpuMs.push(ms);
  }

  /** One animation frame; `dtMs` is the time since the previous one (the cost of the previous frame). */
  frame(dtMs: number): void {
    const run = this.run;
    if (!run || this.phase === 'loading' || this.phase === 'done' || document.hidden) return;
    const t = this.h.timing;

    if (this.phase === 'sample') {
      // The first interval of the phase still belongs to the warm-up.
      if (this.frames > 0) {
        this.frameMs.push(dtMs);
        this.elapsed += dtMs;
      }
    } else this.elapsed += dtMs;

    this.render(run, Math.min(dtMs / 1000, 0.05));
    this.frames++;

    const calls = this.h.renderer.stats().drawCalls;
    this.stable = calls === this.lastCalls ? this.stable + 1 : 0;
    this.lastCalls = calls;

    if (this.phase === 'warmup') {
      const warm = this.frames >= t.warmupFrames && this.elapsed >= t.warmupMs;
      // Animated crowds never hold still, so give up on stability after three warm-ups.
      if (warm && (this.stable >= Math.min(STABLE_FRAMES, t.warmupFrames) || this.elapsed >= t.warmupMs * 3 && this.frames >= t.warmupFrames * 3)) {
        this.phase = 'sample';
        this.frames = 0;
        this.elapsed = 0;
      }
    } else if (this.phase === 'sample') {
      const enough = this.frameMs.length >= t.sampleFrames && this.elapsed >= t.sampleMs;
      // A very slow machine still finishes: at least 10 frames after three sample periods.
      const tooSlow = this.frameMs.length >= Math.min(10, t.sampleFrames) && this.elapsed >= Math.max(t.sampleMs * 3, 20_000);
      if (enough || tooSlow) {
        this.phase = 'drain';
        this.frames = 0;
      }
    } else if (this.h.gpu.inFlight === 0 || this.frames >= DRAIN_FRAMES) this.finishView();
  }

  private render(run: Run, dt: number): void {
    const view = this.views[this.index]!;
    this.clock += dt;
    const enemies = run.enemies.renderStates(1);
    this.enemyCount = enemies.filter((e) => e.state !== 'dead').length;
    const frame = buildRenderFrame(run, 1, { yaw: view.yaw, pitch: view.pitch, lookDX: 0, lookDY: 0 }, this.settings, enemies);
    frame.time = this.clock;
    frame.camera = { pos: { ...view.pos }, yaw: view.yaw, pitch: view.pitch, roll: 0, fov: this.settings.fov, shake: 0 };
    frame.flash = { amount: 0, color: 0 };
    frame.storm = 0;
    const measure = this.phase === 'sample';
    if (measure) this.h.gpu.begin(this.index);
    this.h.renderer.render(frame, dt);
    if (measure) this.h.gpu.end();
  }

  private finishView(): void {
    const view = this.views[this.index]!;
    const stats = this.h.renderer.stats();
    this.results.push({
      id: view.id,
      label: view.label,
      frame: summarize(this.frameMs),
      gpu: this.gpuMs.length ? summarize(this.gpuMs) : null,
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      enemies: this.enemyCount,
    });
    if (this.index + 1 < this.views.length) {
      this.enterView(this.index + 1);
      return;
    }
    this.phase = 'done';
    this.h.done(this.report());
  }

  private report(): BenchResult {
    const r = this.h.renderer;
    const gl = r.debug.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuName = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? 'unknown');
    const canvas = r.domElement;
    const frame = r.frameSize();
    const s = this.h.settings;
    return {
      when: new Date().toISOString(),
      gpuName,
      gpuWarning: gpuWarning(gpuName),
      timerQuery: this.h.gpu.available,
      userAgent: navigator.userAgent,
      buffer: { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight },
      frame: { width: Math.round(frame.width), height: Math.round(frame.height) },
      css: { width: canvas.clientWidth, height: canvas.clientHeight },
      dpr: window.devicePixelRatio || 1,
      quality: s.quality,
      renderScale: s.renderScale,
      ao: s.ao,
      bloom: s.bloom,
      shadows: s.shadows,
      fov: s.fov,
      missingAssets: this.missing,
      views: this.results,
    };
  }

  dispose(): void {
    this.cancelled = true;
    this.phase = 'done';
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.h.gpu.clear();
    this.run?.dispose();
    this.run = null;
    this.h.renderer.resetRun();
  }
}

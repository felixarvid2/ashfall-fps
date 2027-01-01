import { REFINERY } from '../content/level';
import { MAIN_WEAPONS, WEAPONS } from '../content/weapons';
import { DEBUG_LOADOUTS } from '../content/cards';
import type { LevelDef } from '../content/levelTypes';
import { normalizeSeed, randomSeed } from '../core/rng';
import { Input } from '../input/input';
import { initPhysics, PhysicsWorld } from '../physics/world';
import { GameRenderer } from '../render';

import { createAudioSystem } from '../audio';
import type { AudioSystem, MusicId, SfxId } from '../audio/types';
import { musicTrackAt } from './music';
import { Ui } from '../ui';
import { loadProfile, saveProfile, recordRunEnd } from '../profile/profile';
import type { Profile, ResultsView, RunSetup, Settings, UiActions } from '../ui/types';
import type { GameEvent, MainWeaponId } from '../sim/types';
import { Run } from './run';
import { Bot, type PactPolicy } from './bot';
import { DEFAULT_FACTORIES } from './factories';
import { FixedStepper } from './loop';
import { SampleRing } from './frameStats';
import { GpuTimer } from './gpuTimer';
import { AutoScaler } from './autoScale';
import { Benchmark, BENCH_TIMING, BENCH_TIMING_QUICK } from './bench';
import { formatBenchReport, type BenchResult } from './benchReport';
import { buildDebug, buildHud, buildRenderFrame } from './frames';
import { forwardOf } from './math';
import type { EnemyKind } from '../sim/types';
import { ENEMIES, isBoss } from '../content/enemies';
import { RELAY_BOSSES, type RelayBoss } from '../content/encounters';

export interface DevParams {
  active: boolean;
  seed: string | null;
  loadout: string | null;
  skipTo: 'yard' | 'slag' | 'cinder' | 'vaults' | 'approach' | 'relay' | null;
  /** Dev: start holding this main weapon (`?give=rivet_lance`). */
  give?: MainWeaponId | null;
  /** Dev: force the relay boss (`?boss=colossus|loader|warden`). */
  boss?: RelayBoss | null;
  /** Dev: branch alternative assumed by `skipTo` and followed by the dev bot (`?branch=cinder`). */
  branch: 'slag' | 'cinder' | 'vaults' | null;
  autostart: boolean;
  /** Treat pointer lock as granted (automation). */
  nolock: boolean;
  stress: number;
  /** Dev autoplayer pact policy. */
  bot: PactPolicy | null;
  /** Dev: simulation steps per rendered frame (slow software GL automation). 0 = normal. */
  turbo: number;
  assist: boolean;
  /** Dev: run the graphics benchmark right after boot (`?bench=1`, `&benchQuick=1` for very short sampling). */
  bench?: boolean;
  benchQuick?: boolean;
}

/** `?seed=XXXX&loadout=coil-cascade|arc-backwash&skipTo=yard|slag|cinder|vaults|approach|relay[&branch=slag|cinder|vaults][&autostart=1]` */
export function parseDevParams(search: string): DevParams {
  const q = new URLSearchParams(search);
  const seed = normalizeSeed(q.get('seed') ?? '');
  const lo = q.get('loadout');
  const loadout = lo && DEBUG_LOADOUTS[lo] ? lo : null;
  const st = q.get('skipTo');
  const skipTo = st === 'yard' || st === 'slag' || st === 'cinder' || st === 'vaults' || st === 'approach' || st === 'relay' ? st : null;
  const br = q.get('branch');
  const branch = br === 'slag' || br === 'cinder' || br === 'vaults' ? br : null;
  const autostart = q.get('autostart') === '1';
  const nolock = q.get('nolock') === '1';
  const stress = Math.max(0, Math.min(400, Number(q.get('stress') ?? 0) || 0));
  const b = q.get('bot');
  const bot = b === 'none' || b === 'coil' || b === 'arc' ? b : null;
  const bs = q.get('boss');
  const boss = RELAY_BOSSES.find((b) => b === bs) ?? null;
  const gv = q.get('give');
  const give = gv && (MAIN_WEAPONS as string[]).includes(gv) ? (gv as MainWeaponId) : null;
  const bench = q.get('bench') === '1';
  return { bench, benchQuick: q.get('benchQuick') === '1', give, boss, active: !!(give || boss || seed || loadout || skipTo || autostart || nolock || stress || bot || bench), seed, loadout, skipTo, branch, autostart, nolock, stress, bot, turbo: Math.max(0, Math.min(240, Number(q.get('turbo') ?? 0) || 0)), assist: q.get('assist') === '1' };
}

/** The menu keeps the refinery track as a quiet bed. */
const MENU_MUSIC_LEVEL = 0.4;

type Mode = 'loading' | 'menu' | 'playing' | 'draft' | 'paused' | 'resume' | 'resuming' | 'results' | 'bench';

/** GPU timer tag of a frame of normal play (the benchmark tags with its view index). */
const PLAY_FRAME = -1;
/** The debug overlay's percentiles cover this much recent time. */
const DEBUG_SPAN_MS = 5000;

const ENEMY_AUDIO_TELL: Record<string, SfxId> = {
  walker: 'walker_tell',
  hound: 'hound_charge',
  drone: 'drone_tell',
  loader: 'loader_tell',
  crawler: 'hound_charge', // emerge plume tell (no dedicated sfx yet)
  vine_stalker: 'stalker_tell',
  spore_carrier: 'spore_tell',
  root_hound: 'root_tell',
  matriarch: 'matriarch_tell',
  colossus: 'colossus_tell',
  slag_brute: 'loader_tell',
  slag_foreman: 'loader_tell',
  ash_broodback: 'loader_tell',
  graft_tender: 'loader_tell',
  ash_lancer: 'lancer_tell',
  crucible_sow: 'colossus_tell',
  ash_bombard: 'colossus_tell',
  warden: 'colossus_tell',
  sapper: 'walker_tell',
};

/** Release sounds of the Vaults natives and new bosses, by `kind:attack` (unlisted ones are silent). */
const ENEMY_AUDIO_ATTACK: Record<string, SfxId> = {
  'vine_stalker:wake': 'stalker_tell',
  'vine_stalker:lunge': 'stalker_lunge',
  'spore_carrier:spore_cloud': 'spore_vent',
  'root_hound:root': 'hound_lunge',
  'root_hound:snare': 'root_snare',
  'matriarch:sweep': 'matriarch_strike',
  'matriarch:eruption': 'matriarch_strike',
  'matriarch:call': 'boss_call',
  'colossus:wave': 'colossus_wave',
  'colossus:shock': 'colossus_shock',
  'colossus:call': 'boss_call',
  'slag_brute:bash': 'loader_swing',
  'slag_foreman:swing': 'loader_swing',
  'ash_broodback:swing': 'loader_swing',
  'graft_tender:swing': 'loader_swing',
  'ash_lancer:lance': 'lancer_shot',
  'crucible_sow:pour': 'colossus_wave',
  'crucible_sow:slam': 'matriarch_strike',
  'crucible_sow:call': 'boss_call',
  'ash_bombard:barrage': 'colossus_wave',
  'ash_bombard:shell': 'lobber_blast',
  'ash_bombard:vent': 'colossus_shock',
  'ash_bombard:call': 'boss_call',
  'warden:lattice': 'lancer_shot',
  'warden:scythe': 'colossus_wave',
  'warden:nova': 'colossus_shock',
  'warden:call': 'boss_call',
  'sapper:mine_trip': 'lancer_tell',
  'sapper:mine_blow': 'lobber_blast',
};
/** Kinds whose releases come only from the table above (no fallback growl). */
const TABLE_AUDIO: ReadonlySet<EnemyKind> = new Set<EnemyKind>(['vine_stalker', 'spore_carrier', 'root_hound', 'matriarch', 'colossus', 'slag_brute', 'ash_lancer', 'crucible_sow', 'ash_bombard', 'slag_foreman', 'ash_broodback', 'graft_tender', 'warden', 'sapper']);

export class Game {
  private mode: Mode = 'loading';
  private renderer: GameRenderer;
  private audio: AudioSystem;
  private ui: Ui;
  private input: Input;
  private profile: Profile;
  private level: LevelDef = REFINERY;
  private run: Run | null = null;
  private lastSetup: RunSetup = { seed: null, starter: 'coil_carbine' };
  private levelBuilt = false;

  private stepper = new FixedStepper();
  private frames = new SampleRing(1200);
  private gpuFrames = new SampleRing(300);
  private gpu: GpuTimer<number>;
  /** Newest GPU time not yet given to the auto scaler. */
  private newGpuMs: number | null = null;
  private scaler = new AutoScaler();
  private bench: Benchmark | null = null;
  private graphicsKey = '';
  private lastNow = 0;
  private alpha = 1;
  private raf = 0;
  private debugOn = false;
  private intensity = 0;
  private musicTrack: MusicId | null = null;
  private inspectOpen = false;
  private disposed = false;
  devBot: Bot | null = null;
  private pausedAt = 0;
  private botDraftAt = 0;

  private actions: UiActions = {
    startRun: (setup) => this.startRun(setup),
    resume: () => this.resume(),
    quitToMenu: () => this.quitToMenu(),
    restart: (same) => this.restart(same),
    draftPick: (offerId, index) => this.draftPick(offerId, index),
    draftReroll: (offerId) => this.draftReroll(offerId),
    draftSkip: (offerId) => this.draftSkip(offerId),
    settingsChanged: (s) => this.settingsChanged(s),
  };

  constructor(
    canvas: HTMLCanvasElement,
    uiRoot: HTMLElement,
    private dev: DevParams,
  ) {
    this.profile = loadProfile();
    this.debugOn = this.profile.settings.showDebug;
    this.renderer = new GameRenderer(canvas);
    this.audio = createAudioSystem();
    this.ui = new Ui(uiRoot, this.actions);
    this.ui.benchmark = () => this.runBenchmark();
    this.gpu = new GpuTimer<number>(this.renderer.debug.renderer.getContext());
    this.input = new Input(canvas, {
      onLockLost: () => this.pause(),
      onEscape: () => this.pause(),
      onBlur: () => this.pause(),
      onInspect: () => this.toggleInspect(),
      onToggleDebug: () => this.toggleDebug(),
    });
    this.input.configure(this.profile.settings);
    if (dev.nolock) this.input.fakeLock = true;
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onGlobalKey);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  // -- boot ----------------------------------------------------------------

  async boot(): Promise<void> {
    this.ui.showLoading(0, 'Initializing physics');
    await initPhysics();
    this.ui.showLoading(0.02, 'Loading assets');
    // Dev shortcuts into a branch need its assets before the level is built.
    const branches = (this.level.branches ?? []).flatMap((g) => g.arenas);
    const devBranch = this.dev.skipTo && this.dev.skipTo !== 'yard' ? (branches.find((a) => a === this.dev.skipTo) ?? this.dev.branch ?? branches[0]) : null;
    const startArenas = this.dev.stress ? branches : devBranch ? [devBranch] : [];
    await this.renderer.load((f, label) => this.ui.showLoading(0.02 + f * 0.98, label), this.level, startArenas);
    this.applySettings(this.profile.settings);
    this.onResize();
    this.mode = 'menu';
    this.ui.showMenu(this.profile);
    this.lastNow = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    if (this.dev.bench) this.runBenchmark();
    else if (this.dev.autostart) {
      const starter: MainWeaponId = this.dev.loadout === 'arc-backwash' ? 'arc_scattergun' : 'coil_carbine';
      this.startRun({ seed: this.dev.seed, starter });
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onGlobalKey);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.bench?.dispose();
    this.bench = null;
    this.gpu.clear();
    this.run?.dispose();
    this.run = null;
    this.input.dispose();
    this.audio.stopAll();
    this.renderer.dispose();
  }

  // -- settings / window ---------------------------------------------------

  private applySettings(s: Settings): void {
    // New graphics settings, new cost: start again from full resolution (not on a volume drag).
    const graphics = [s.quality, s.renderScale, s.ao, s.bloom, s.shadows, s.autoScale, s.fov].join();
    if (graphics !== this.graphicsKey) {
      this.graphicsKey = graphics;
      this.restoreScale();
    }
    this.input.configure(s);
    this.audio.setVolumes(s.masterVolume, s.sfxVolume, s.ambienceVolume, s.musicVolume);
    this.renderer.applySettings(s);
  }

  private restoreScale(): void {
    this.scaler.restore();
    this.renderer.setDynamicScale(1);
  }

  private onVisibility = (): void => this.scaler.reset();

  /** Resolution scaling only for people playing: never for bots, turbo automation or the benchmark. */
  private get autoScaling(): boolean {
    return this.profile.settings.autoScale && !this.devBot && this.dev.turbo === 0;
  }

  private settingsChanged(s: Settings): void {
    this.profile = { ...this.profile, settings: { ...s } };
    saveProfile(this.profile);
    this.debugOn = s.showDebug;
    this.applySettings(s);
  }

  /** Esc on the pause / click-to-resume screens resumes (the UI does not handle it). */
  private onGlobalKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && !e.repeat && (this.mode === 'paused' || this.mode === 'resume') && performance.now() - this.pausedAt > 400) {
      this.resume();
    }
  };

  get currentRun(): Run | null {
    return this.run;
  }
  get currentMode(): string {
    return this.mode;
  }
  get inputRef(): Input {
    return this.input;
  }
  get rendererRef(): GameRenderer {
    return this.renderer;
  }

  private onResize = (): void => {
    this.renderer.resize(window.innerWidth, window.innerHeight);
  };

  private toggleDebug(): void {
    this.debugOn = !this.debugOn;
    if (!this.debugOn) this.ui.updateDebug(null);
  }

  private toggleInspect(): void {
    if (!this.run || (this.mode !== 'playing' && this.mode !== 'paused')) return;
    this.inspectOpen = !this.inspectOpen;
    this.ui.toggleInspect(this.inspectOpen ? this.run.ownedCards() : null);
  }

  // -- run lifecycle -------------------------------------------------------

  private startRun(setup: RunSetup): void {
    this.lastSetup = setup;
    // Pointer lock + audio must start inside this user gesture.
    void this.audio.resume();
    this.beginRun(normalizeSeed(setup.seed ?? '') ?? this.dev.seed ?? randomSeed(), setup.starter);
  }

  private restart(sameSeed: boolean): void {
    void this.audio.resume();
    const seed = sameSeed && this.run ? this.run.seed : randomSeed();
    this.beginRun(seed, this.lastSetup.starter);
  }

  private beginRun(seed: string, requestedStarter: MainWeaponId): void {
    this.endRun();
    this.restoreScale();
    const devActive = !!(this.dev.loadout || this.dev.skipTo || this.dev.stress || this.dev.give);
    let starter = requestedStarter;
    if (starter === 'arc_scattergun' && !this.profile.unlocks.arcScattergun && !devActive) starter = 'coil_carbine';
    if (this.dev.loadout === 'arc-backwash') starter = 'arc_scattergun';
    try {
      if (!this.levelBuilt) {
        this.renderer.buildLevel(this.level);
        this.levelBuilt = true;
      }
      this.renderer.resetRun();
      const phys = PhysicsWorld.createSync(this.level);
      this.run = new Run({ level: this.level, seed, starter, loadout: this.dev.loadout, skipTo: this.dev.skipTo, branch: this.dev.branch, boss: this.dev.boss, give: this.dev.give }, phys, DEFAULT_FACTORIES);
    } catch (err) {
      console.error('[ashfall] failed to create run', err);
      this.mode = 'menu';
      this.ui.showMenu(this.profile);
      return;
    }
    const run = this.run;
    // The rest of the run's areas stream in while the player fights in the yard.
    this.renderer.preloadBranches(this.dev.branch);
    this.input.setView(this.level.playerStart.yaw, 0);
    if (this.dev.skipTo) this.input.setView(0, 0);
    this.input.setEnabled(false);
    this.stepper.reset();
    this.frames.clear();
    this.gpuFrames.clear();
    this.inspectOpen = false;
    this.intensity = 0;
    this.alpha = 1;
    this.ui.hideOverlays();
    this.ui.setHudVisible(true);
    this.audio.startAmbience();
    this.musicTrack = null;
    this.updateMusic(this.run);
    this.devBot = this.dev.bot ? new Bot(this.dev.bot, this.input.yaw, this.dev.branch ?? (this.dev.skipTo === 'cinder' || this.dev.skipTo === 'vaults' ? this.dev.skipTo : 'slag')) : null;
    if (this.devBot) this.devBot.assistOn = this.dev.assist;
    if (this.devBot && this.dev.skipTo) this.devBot.syncTo(run);
    run.start({ skipDeployment: devActive });
    if (this.dev.stress) run.director.startStress?.(this.dev.stress);
    if (run.draft) this.enterDraft();
    else void this.beginPlay();
  }

  private endRun(): void {
    if (this.run) {
      this.run.dispose();
      this.run = null;
    }
    this.input.setEnabled(false);
    this.input.exitLock();
    this.inspectOpen = false;
    this.ui.toggleInspect(null);
    this.ui.updateDebug(null);
  }

  private quitToMenu(): void {
    this.endRun();
    this.restoreScale();
    this.renderer.resetRun();
    this.audio.stopAll();
    this.audio.setMusic('refinery', MENU_MUSIC_LEVEL);
    this.mode = 'menu';
    this.ui.setHudVisible(false);
    this.ui.showMenu(this.profile);
  }

  // -- graphics benchmark --------------------------------------------------

  /** Only from the main menu (no run active). */
  runBenchmark(): void {
    if (this.mode !== 'menu' || this.run || this.bench) return;
    this.mode = 'bench';
    this.input.setEnabled(false);
    this.input.exitLock();
    this.ui.setHudVisible(false);
    this.ui.updateDebug(null);
    this.restoreScale();
    this.gpu.clear();
    const bench = new Benchmark({
      renderer: this.renderer,
      level: this.level,
      settings: this.profile.settings,
      gpu: this.gpu,
      timing: this.dev.benchQuick ? BENCH_TIMING_QUICK : BENCH_TIMING,
      progress: (text) => this.ui.showBenchProgress(text, () => this.closeBenchmark()),
      done: (result) => this.finishBenchmark(result),
    });
    this.bench = bench;
    this.ui.showBenchProgress('Preparing…', () => this.closeBenchmark());
    // The loading screen paints first; building the level blocks for a moment.
    requestAnimationFrame(() => {
      if (this.bench !== bench) return;
      try {
        if (!this.levelBuilt) {
          this.renderer.buildLevel(this.level);
          this.levelBuilt = true;
        }
      } catch (err) {
        this.failBenchmark(err);
        return;
      }
      bench.prepare().catch((err) => this.failBenchmark(err));
    });
  }

  private finishBenchmark(result: BenchResult): void {
    if (this.dev.bench) (window as unknown as { __benchResult?: BenchResult }).__benchResult = result;
    this.bench?.dispose();
    this.ui.showBenchResult(result, formatBenchReport(result), () => this.closeBenchmark());
  }

  private failBenchmark(err: unknown): void {
    console.error('[ashfall] benchmark failed', err);
    this.closeBenchmark();
  }

  private closeBenchmark(): void {
    if (this.mode !== 'bench') return;
    this.bench?.dispose();
    this.bench = null;
    this.mode = 'menu';
    this.ui.showMenu(this.profile);
  }

  // -- play / pause / lock -------------------------------------------------

  private async beginPlay(): Promise<void> {
    if (!this.run) return;
    this.mode = 'resuming';
    this.input.setEnabled(false);
    const ok = await this.input.requestLock();
    if (this.mode !== 'resuming' || !this.run) return;
    if (ok) this.enterPlaying();
    else {
      this.mode = 'resume';
      this.ui.showClickToResume();
    }
  }

  private enterPlaying(): void {
    this.mode = 'playing';
    this.ui.hideOverlays();
    this.ui.setHudVisible(true);
    this.input.setEnabled(true); // clears held keys/buttons: the confirming click cannot fire a shot
    this.stepper.reset();
    this.scaler.reset();
  }

  private pause(): void {
    if (this.mode !== 'playing' || !this.run) return;
    this.pausedAt = performance.now();
    this.mode = 'paused';
    this.input.setEnabled(false);
    this.input.exitLock();
    this.ui.showPause(this.run.seed, this.profile.settings);
  }

  private resume(): void {
    if (!this.run) return;
    if (this.mode === 'paused' || this.mode === 'resume') {
      void this.audio.resume();
      void this.beginPlay();
    }
  }

  private enterDraft(): void {
    const run = this.run;
    if (!run?.draft) return;
    this.mode = 'draft';
    this.input.setEnabled(false);
    this.input.exitLock();
    this.inspectOpen = false;
    this.ui.toggleInspect(null);
    this.ui.showDraft(run.draftView()!);
  }

  private draftPick(offerId: number, index: number): void {
    const run = this.run;
    if (!run || this.mode !== 'draft') return;
    if (!run.draftPick(offerId, index).ok) return;
    this.ui.hideDraft();
    void this.beginPlay();
  }

  private draftReroll(offerId: number): void {
    const run = this.run;
    if (!run || this.mode !== 'draft') return;
    if (run.draftReroll(offerId).ok) this.ui.showDraft(run.draftView()!);
  }

  private draftSkip(offerId: number): void {
    const run = this.run;
    if (!run || this.mode !== 'draft') return;
    if (!run.draftSkip(offerId).ok) return;
    this.ui.hideDraft();
    void this.beginPlay();
  }

  private finishRun(): void {
    const run = this.run;
    if (!run) return;
    this.mode = 'results';
    this.input.setEnabled(false);
    this.input.exitLock();
    this.ui.toggleInspect(null);
    this.inspectOpen = false;
    const outcome = run.outcome ?? 'dead';
    let unlockedNow: string[] = [];
    const devActive = !!(this.dev.loadout || this.dev.skipTo || this.dev.stress || this.dev.give);
    if (!devActive) {
      unlockedNow = recordRunEnd(this.profile, outcome, run.time);
      saveProfile(this.profile);
    }
    const weapons = run.weapons.mains.filter((w) => !run.weapons.isLocked(w)).map((w) => WEAPONS[w].name);
    weapons.push(WEAPONS.service_emitter.name);
    const view: ResultsView = {
      outcome,
      seed: run.seed,
      timeSec: run.time,
      encountersCleared: run.arenasCleared,
      encountersTotal: run.encountersTotal,
      weapons,
      pact: run.cards.pact ? `${WEAPONS[run.cards.pact].name} pact` : null,
      cards: run.ownedCards().map((c) => ({ name: c.name, rank: c.rank, inactive: c.inactive })),
      kills: run.kills,
      unlockedNow,
    };
    this.audio.setMusic(null);
    this.ui.showResults(view);
  }

  private updateMusic(run: Run): void {
    this.musicTrack = musicTrackAt(this.level, run.player.pos, this.musicTrack);
    this.audio.setMusic(this.musicTrack);
  }

  // -- frame loop ----------------------------------------------------------

  private tick = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    const dtMs = Math.max(0, now - this.lastNow);
    this.lastNow = now;
    const dt = Math.min(dtMs / 1000, 0.25);
    this.gpu.poll((ms, tag) => {
      if (tag !== PLAY_FRAME) this.bench?.gpuResult(ms, tag);
      else {
        this.gpuFrames.push(ms);
        this.newGpuMs = ms;
      }
    });
    if (this.mode === 'bench') {
      try {
        this.bench?.frame(dtMs);
      } catch (err) {
        this.failBenchmark(err);
      }
      return;
    }
    const run = this.run;
    if (!run) return;
    this.frames.push(dtMs);
    const gpuMs = this.newGpuMs;
    this.newGpuMs = null;
    if (this.mode === 'playing' && this.autoScaling && !document.hidden) this.renderer.setDynamicScale(this.scaler.push(dtMs, gpuMs));

    if (this.mode === 'playing' && !run.frozen) {
      const stepOnce = (): void => {
        if (this.devBot) this.input.override = this.devBot.step(run);
        if (!run.frozen) run.step(this.input.sample());
      };
      if (this.dev.turbo > 0) {
        for (let i = 0; i < this.dev.turbo && !run.frozen && !run.finished; i++) stepOnce();
        this.alpha = 1;
      } else this.alpha = this.stepper.advance(dt, stepOnce);
      if (run.draft) {
        this.routeEvents(run.drainEvents());
        this.enterDraft();
      }
    }
    if (this.devBot && this.mode === 'draft' && run.draft) {
      if (this.botDraftAt === 0) this.botDraftAt = now + 6000;
      else if (now >= this.botDraftAt) {
        this.botDraftAt = 0;
        const d = this.devBot.pickDraft(run.draft.offer);
        if (d.action === 'pick') this.draftPick(run.draft.offer.offerId, d.index);
        else this.draftSkip(run.draft.offer.offerId);
      }
    }
    const events = run.drainEvents();
    if (events.length) this.routeEvents(events);
    if (this.mode === 'playing' && run.finished) this.finishRun();

    this.drawFrame(run, dt);
  };

  private drawFrame(run: Run, dt: number): void {
    const settings = this.profile.settings;
    const look = this.input.takeLook();
    const enemies = run.enemies.renderStates(this.alpha);
    const frame = buildRenderFrame(
      run,
      this.alpha,
      { yaw: this.input.yaw, pitch: this.input.pitch, lookDX: look.dx, lookDY: look.dy },
      settings,
      enemies,
    );
    const timed = this.mode === 'playing' && (this.debugOn || this.autoScaling);
    if (timed) this.gpu.begin(PLAY_FRAME);
    this.renderer.render(frame, dt);
    if (timed) this.gpu.end();

    const fwd = forwardOf(frame.camera.yaw, frame.camera.pitch);
    this.audio.setListener(frame.camera.pos, fwd);
    const target = Math.min(1, run.enemies.liveCount() / 12);
    this.intensity += (target - this.intensity) * Math.min(1, dt * 1.5);
    this.audio.setIntensity(this.intensity);
    if (this.mode !== 'results') this.updateMusic(run);

    this.ui.updateHud(buildHud(run, settings, this.input.yaw, window.innerWidth, enemies));
    if (this.debugOn) {
      const f = this.frames.summary(DEBUG_SPAN_MS);
      const g = this.gpuFrames.count ? this.gpuFrames.summary() : null;
      const size = this.renderer.frameSize();
      this.ui.updateDebug(
        buildDebug(
          run,
          { ms: this.frames.last, p50: f.p50, p95: f.p95, p99: f.p99 },
          { ...this.renderer.stats(), gpuP50: g?.p50 ?? null, gpuP95: g?.p95 ?? null, width: Math.round(size.width), height: Math.round(size.height), dynamicScale: this.scaler.scale },
        ),
      );
    }
  }

  // -- events --------------------------------------------------------------

  private routeEvents(events: GameEvent[]): void {
    this.renderer.handleEvents(events);
    for (const e of events) this.playEvent(e);
  }

  /** Last boss that spawned (names the boss_phase banner). */
  private bossKind: EnemyKind = 'loader';

  private playEvent(e: GameEvent): void {
    if (e.type === 'enemy_spawn' && isBoss(e.kind)) this.bossKind = e.kind;
    const a = this.audio;
    const ui = this.ui;
    switch (e.type) {
      case 'shot':
        a.play(e.slug ? 'arc_slug' : (WEAPONS[e.weapon].audio.fire as SfxId));
        break;
      case 'impact':
        if (e.surface === 'world') a.play((e.weapon ? WEAPONS[e.weapon].audio.impact : 'impact_world') as SfxId, { pos: e.point, volume: 0.7 });
        break;
      case 'dry_fire':
        a.play(WEAPONS[e.weapon].audio.empty as SfxId);
        break;
      case 'reload_start':
        a.play(WEAPONS[e.weapon].audio.reload as SfxId);
        break;
      case 'swap':
        a.play(WEAPONS[e.to].audio.equip as SfxId);
        break;
      case 'charge_start':
        a.play('lance_charge');
        break;
      case 'vent':
        a.play('array_vent');
        break;
      case 'overheat':
        a.play('array_overheat');
        break;
      case 'blast':
        a.play(e.weapon === 'furnace_lobber' ? 'lobber_blast' : e.weapon === 'undertow_driver' ? 'well_collapse' : e.weapon === 'flak_culverin' ? 'flak_burst' : 'burst_proc', { pos: e.pos });
        break;
      case 'enemy_hit':
        a.play(e.armorBreak ? 'armor_break' : e.kind === 'loader' || e.kind === 'colossus' || e.kind === 'ash_bombard' || e.kind === 'warden' || e.kind === 'slag_brute' ? 'impact_metal' : 'impact_flesh', { pos: e.point });
        break;
      case 'enemy_die':
        a.play('enemy_die', { pos: e.pos });
        break;
      case 'enemy_tell':
        if (e.attack.endsWith('_spot')) break; // the attack's own windup already sounded
        a.play(ENEMY_AUDIO_TELL[e.kind] ?? 'walker_tell', { pos: e.pos });
        break;
      case 'enemy_attack': {
        if (e.attack === 'snare') ui.banner('ROOTED — DASH TO BREAK AWAY', 'warn');
        if (TABLE_AUDIO.has(e.kind)) {
          const sfx = ENEMY_AUDIO_ATTACK[`${e.kind}:${e.attack}`];
          if (sfx) a.play(sfx, { pos: e.pos });
          break;
        }
        const id: SfxId =
          e.kind === 'hound' ? 'hound_lunge'
          : e.kind === 'drone' ? 'drone_flame'
          : e.kind === 'loader' ? (e.attack === 'slam' ? 'loader_slam' : e.attack === 'call' ? 'loader_call' : 'loader_swing')
          : 'walker_growl';
        a.play(id, { pos: e.pos });
        break;
      }
      case 'arc':
        a.play('arc_proc', { pos: e.from });
        break;
      case 'burst':
        a.play('burst_proc', { pos: e.pos });
        break;
      case 'cone':
        a.play('backwash_proc', { pos: e.pos });
        break;
      case 'player_hurt':
        a.play('player_hurt');
        break;
      case 'player_die':
        a.play('player_die');
        break;
      case 'player_jump':
        a.play('jump');
        break;
      case 'player_land':
        a.play('land', { volume: Math.min(1, e.speed / 12) });
        break;
      case 'player_step':
        a.play('footstep');
        break;
      case 'player_dash':
        a.play('dash');
        break;
      case 'pickup': {
        const id: SfxId = e.item.startsWith('weapon') ? 'pickup_weapon' : e.item.startsWith('ammo') ? 'pickup_ammo' : e.item === 'salvage' ? 'pickup_salvage' : 'pickup_health';
        a.play(id, { pos: e.pos });
        break;
      }
      case 'hazard_warn':
        a.play('vent_warn', { pos: e.pos });
        break;
      case 'hazard_active':
        a.play('vent_burst', { pos: e.pos });
        break;
      case 'wave_warn':
        a.play('wave_warn');
        ui.banner(`INCOMING: ${e.label}`, 'warn');
        break;
      case 'wave_start':
        this.renderer.enterArena(e.encounter);
        ui.banner(`WAVE ${e.wave}/${e.total}`, 'wave');
        break;
      case 'encounter_clear':
        a.play('encounter_clear');
        ui.banner('SECTOR CLEAR', 'clear');
        break;
      case 'objective':
        ui.banner(e.text, 'objective');
        break;
      case 'subtitle':
        a.play('radio_blip');
        ui.subtitle(e.speaker, e.text, e.duration);
        break;
      case 'boss_phase': {
        const boss = ENEMIES[this.bossKind];
        const open = this.bossKind === 'loader' ? 'JOINT EXPOSED' : 'HIT THE CORE';
        ui.banner(`${boss.name.toUpperCase()}${e.phase <= 1 ? `: ${open}` : ' CALLS REINFORCEMENTS'}`, 'warn');
        break;
      }
      case 'relay_progress':
        if (e.value >= 1) a.play('relay_down');
        else if (Math.round(e.value * 100) % 20 === 0) a.play('relay_hum');
        break;
      case 'draft_open':
        a.play('ui_open');
        break;
      case 'card_picked':
        a.play('ui_select');
        break;
      default:
        break;
    }
  }
}

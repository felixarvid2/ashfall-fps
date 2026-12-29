import { afterEach, describe, expect, it } from 'vitest';
import { REFINERY } from '../src/content/level';
import { Run } from '../src/game/run';
import { DEFAULT_FACTORIES } from '../src/game/factories';
import { Bot, type Branch, type PactPolicy } from '../src/game/bot';
import type { InputSample } from '../src/input/input';
import type { GameEvent } from '../src/sim/types';

const BASE: InputSample = {
  moveX: 0, moveZ: 0, fireHeld: false, firePressed: false, jump: false, dash: false, reload: false,
  slot1: false, slot2: false, backup: false, interactPressed: false, interactHeld: false, yaw: 0, pitch: 0,
};

interface Result {
  outcome: string | null;
  finished: boolean;
  time: number;
  offers: string[][];
  picks: string[];
  cleared: string[];
  pact: string | null;
  kills: number;
  health: number;
  events: Map<string, number>;
  /** Most enemies alive at once during the run. */
  peakLive: number;
  /** Player state when the reward-2 cache (the branch arena's supply cache) opened. */
  atReward2: { time: number; health: number; coil: number; arc: number } | null;
}

/** Assist = a handful of free medkits/ammo crates, standing in for a human's better target selection. */
function playRun(seed: string, policy: PactPolicy, assist = true, maxSeconds = 25 * 60, branch: Branch = 'slag'): Promise<Result> {
  return Run.create({ level: REFINERY, seed, starter: 'coil_carbine' }, DEFAULT_FACTORIES).then((run) => {
    activeRun = run;
    const bot = new Bot(policy, REFINERY.playerStart.yaw, branch);
    let peakLive = 0;
    let atReward2: Result['atReward2'] = null;
    const offers: string[][] = [];
    const picks: string[] = [];
    const counts = new Map<string, number>();
    const take = (evs: GameEvent[]) => evs.forEach((e) => counts.set(e.type, (counts.get(e.type) ?? 0) + 1));
    run.start();
    bot.assistOn = assist;
    let steps = 0;
    while (!run.finished && run.time < maxSeconds && steps < maxSeconds * 60 * 2) {
      steps++;
      if (run.draft) {
        const offer = run.draft.offer;
        if (offer.rewardIndex === 2 && !atReward2) {
          const w = run.weapons;
          atReward2 = { time: run.time, health: run.player.health, coil: w.reserve('coil_carbine') + w.magazine('coil_carbine'), arc: w.owns('arc_scattergun') ? w.reserve('arc_scattergun') + w.magazine('arc_scattergun') : 0 };
        }
        offers.push(offer.options.map((o) => o.id));
        const d = bot.pickDraft(offer);
        if (d.action === 'pick') {
          picks.push(offer.options[d.index]!.id);
          run.draftPick(offer.offerId, d.index);
        } else {
          picks.push('skip');
          run.draftSkip(offer.offerId);
        }
        continue;
      }
      const sample = { ...BASE, ...bot.step(run) } as InputSample;
      run.step(sample);
      peakLive = Math.max(peakLive, run.enemies.liveCount());
      take(run.drainEvents());
    }
    const r: Result = {
      outcome: run.outcome, finished: run.finished, time: run.time, offers, picks,
      cleared: [...run.director.status.cleared], pact: run.cards.pact, kills: run.kills, health: run.player.health, events: counts, peakLive, atReward2,
    };
    run.dispose();
    activeRun = null;
    return r;
  });
}

let activeRun: Run | null = null;
afterEach(() => {
  activeRun?.dispose();
  activeRun = null;
});

const summary = (label: string, r: Result) =>
  `${label}: outcome=${r.outcome} time=${(r.time / 60).toFixed(1)}min cleared=${r.cleared.join(',')} kills=${r.kills} pact=${r.pact} picks=${r.picks.join('|')}`;

const BRANCHES: Branch[] = ['slag', 'cinder', 'vaults'];
const BRANCH_ARENA: Record<Branch, string[]> = { slag: ['approach', 'relay', 'slag', 'yard'], cinder: ['approach', 'cinder', 'relay', 'yard'], vaults: ['approach', 'relay', 'vaults', 'yard'] };
const resources = (r: Result) =>
  r.atReward2 ? `t=${(r.atReward2.time / 60).toFixed(1)}min hp=${r.atReward2.health.toFixed(0)} coil=${r.atReward2.coil} arc=${r.atReward2.arc}` : 'none';

describe('autoplayer full runs on the real level', () => {
  for (const branch of BRANCHES) {
    for (const policy of ['none', 'coil', 'arc'] as PactPolicy[]) {
      it(`completes a run (${branch} branch, pact: ${policy})`, async () => {
        const r = await playRun('AUTOPLAY-1', policy, true, 25 * 60, branch);
        console.log(summary(`${branch}/${policy}`, r), `peakLive=${r.peakLive}`);
        expect(r.outcome).toBe('extracted');
        expect(r.finished).toBe(true);
        expect([...r.cleared].sort()).toEqual(BRANCH_ARENA[branch]);
        expect(r.offers.length).toBe(4); // deployment + three caches, on either branch
        if (policy === 'none') expect(r.pact).toBeNull();
        else expect(r.pact).toBe(policy === 'coil' ? 'coil_carbine' : 'arc_scattergun');
      }, 120_000);
    }

    it(`unassisted bot (no pact) extracts the ${branch} branch with only level pickups and drops`, async () => {
      const r = await playRun('AUTOPLAY-1', 'none', false, 14 * 60, branch);
      console.log(summary(`unassisted ${branch}`, r), `peakLive=${r.peakLive}`, `reward2: ${resources(r)}`);
      expect(r.outcome).toBe('extracted');
      expect(r.time).toBeGreaterThan(6 * 60);
      expect(r.atReward2).not.toBeNull();
      expect(r.atReward2!.health).toBeGreaterThan(20); // arrives at the branch cache in shape
      expect(r.atReward2!.coil).toBeGreaterThan(60); // ... with ammo
    }, 240_000);
  }

  it('reports how the unassisted bot fares on the pact paths (informational)', async () => {
    for (const branch of BRANCHES) {
      for (const policy of ['coil', 'arc'] as PactPolicy[]) {
        const r = await playRun('AUTOPLAY-1', policy, false, 12 * 60, branch);
        console.log(summary(`unassisted ${branch}/${policy}`, r));
        expect(r.time).toBeGreaterThan(30);
      }
    }
  }, 720_000);

  it('rewards 2 and 3 offer the same cards on all three branches for the same seed and picks', async () => {
    for (const policy of ['none', 'coil'] as PactPolicy[]) {
      const a = await playRun('AUTOPLAY-1', policy, true, 25 * 60, 'slag');
      const b = await playRun('AUTOPLAY-1', policy, true, 25 * 60, 'cinder');
      expect(a.offers.length).toBe(4);
      expect(b.offers.length).toBe(4);
      expect(b.offers).toEqual(a.offers); // draft RNG and pick sequence do not depend on the branch
      expect(b.picks).toEqual(a.picks);
      const c = await playRun('AUTOPLAY-1', policy, true, 25 * 60, 'vaults');
      expect(c.offers).toEqual(a.offers);
      expect(c.picks).toEqual(a.picks);
    }
  }, 360_000);

  it('same seed + same picks gives identical offers; different seed differs', async () => {
    const a = await playRun('AUTOPLAY-2', 'coil');
    const b = await playRun('AUTOPLAY-2', 'coil');
    expect(a.offers.length).toBeGreaterThanOrEqual(2);
    expect(b.offers).toEqual(a.offers);
    expect(b.picks).toEqual(a.picks);
    const c = await playRun('AUTOPLAY-OTHER', 'coil');
    expect(c.offers[0]).not.toEqual(a.offers[0]);
  }, 240_000);
});

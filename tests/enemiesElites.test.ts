import { describe, expect, it } from 'vitest';
import { ASH_BROODBACK, GRAFT_TENDER, SLAG_FOREMAN } from '../src/content/enemies';
import { ENCOUNTERS, waveMaxCost } from '../src/content/encounters';
import { REFINERY } from '../src/content/level';
import { assetSetsFor } from '../src/render/areaAssets';
import { Rng } from '../src/core/rng';
import { EnemyManager, FakePhysics, type PlayerTarget } from '../src/sim/enemies';
import { SIM_DT, type EnemyKind, type GameEvent } from '../src/sim/types';

function setup() {
  const events: GameEvent[] = [];
  const mgr = new EnemyManager(REFINERY, new FakePhysics(REFINERY), new Rng('E'), (e) => events.push(e));
  const hurts: number[] = [];
  const player = { pos: { x: -130, y: 0, z: -10 }, vel: { x: 0, y: 0, z: 0 }, alive: true, dashing: false, hurt: (n: number) => hurts.push(n) };
  let t = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) mgr.step(SIM_DT, (t += SIM_DT), player as PlayerTarget);
  };
  const hit = (id: number, amount: number) => {
    const before = mgr.info(id)!.hp;
    mgr.applyDamage(id, amount, { x: 0, y: 1, z: 0 }, 'direct');
    return before - mgr.info(id)!.hp;
  };
  return { events, mgr, player, hurts, run, hit };
}

describe('Slag Foreman', () => {
  it('wards what stands near him, not himself or what is far off', () => {
    const s = setup();
    const near = s.mgr.spawn('walker', { x: -130, y: 0, z: -40 });
    const far = s.mgr.spawn('walker', { x: -130, y: 0, z: -60 });
    const boss = s.mgr.spawn('crucible_sow', { x: -127, y: 0, z: -40 });
    const f = s.mgr.spawn('slag_foreman', { x: -133, y: 0, z: -40 });
    s.run(1); // he is in place
    const mul = SLAG_FOREMAN.aura!.mul;
    expect(s.mgr.renderStates(1).find((e) => e.id === near)!.warded).toBe(true);
    expect(s.hit(near, 10)).toBeCloseTo(10 * mul);
    expect(s.hit(far, 10)).toBeCloseTo(10);
    expect(s.hit(f, 10)).toBeCloseTo(10);
    expect(s.hit(boss, 10)).toBeCloseTo(10 * 0.55); // only its own plating
    s.hit(f, 1e5);
    expect(s.hit(near, 10)).toBeCloseTo(10);
  });
});

describe('Ash Broodback', () => {
  it('bursts into a clutch of crawlers when killed', () => {
    const s = setup();
    const id = s.mgr.spawn('ash_broodback', { x: -130, y: 0, z: -40 });
    s.run(1);
    s.hit(id, 1e5);
    const clutch = s.mgr.renderStates(1).filter((e) => e.kind === 'crawler');
    expect(clutch.length).toBe(ASH_BROODBACK.split!.count);
    expect(s.mgr.liveCount()).toBe(ASH_BROODBACK.split!.count);
    expect(s.events.some((e) => e.type === 'enemy_attack' && e.attack === 'split')).toBe(true);
  });
});

describe('Graft Tender', () => {
  it('regrows once left alone, and not while under fire', () => {
    const s = setup();
    s.player.pos = { x: -130, y: 0, z: 40 };
    const id = s.mgr.spawn('graft_tender', { x: -130, y: 0, z: -40 });
    s.run(1);
    s.hit(id, 100);
    const hp = () => s.mgr.info(id)!.hp;
    const wounded = hp();
    for (let i = 0; i < 4; i++) {
      s.run(GRAFT_TENDER.regen!.delay * 0.6);
      s.hit(id, 1);
    }
    expect(hp()).toBeCloseTo(wounded - 4);
    s.run(GRAFT_TENDER.regen!.delay + 1);
    expect(hp()).toBeGreaterThan(wounded + 30);
    expect(s.mgr.renderStates(1).find((e) => e.id === id)!.healing).toBe(true);
    s.run(10);
    expect(hp()).toBe(GRAFT_TENDER.hp);
  });
});

describe('elites in the shipped encounters', () => {
  const where: [EnemyKind, string, string][] = [
    ['slag_foreman', 'slag', 'meshy.enemies.slag_foreman'],
    ['ash_broodback', 'cinder', 'meshy.enemies.ash_broodback'],
    ['graft_tender', 'vaults', 'meshy.enemies.graft_tender'],
  ];
  it('appear only in their own branch, in low counts, fit the wave budget and load with that branch', () => {
    const sets = assetSetsFor(REFINERY);
    for (const [kind, arena, asset] of where) {
      for (const e of Object.values(ENCOUNTERS)) {
        const groups = e.waves.flatMap((w) => w.groups).filter((g) => g.kind === kind);
        if (e.arena !== arena) expect(groups).toEqual([]);
      }
      const waves = ENCOUNTERS[arena]!.waves.filter((w) => w.groups.some((g) => g.kind === kind));
      expect(waves.length).toBeGreaterThan(0);
      // Late in the arena only: never in the first third of its waves.
      for (const w of waves) expect(ENCOUNTERS[arena]!.waves.indexOf(w)).toBeGreaterThanOrEqual(Math.floor(ENCOUNTERS[arena]!.waves.length / 3));
      for (const w of waves) {
        expect(w.groups.find((g) => g.kind === kind)!.count).toBeLessThanOrEqual(2);
        expect(w.budget).toBeGreaterThanOrEqual(waveMaxCost(w) * 0.9);
      }
      expect(sets.core).not.toContain(asset);
      expect(sets.branch.get(arena)).toContain(asset);
    }
  });
});

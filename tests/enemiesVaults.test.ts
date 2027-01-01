import { describe, expect, it } from 'vitest';
import { COLOSSUS, ENEMIES, MATRIARCH, ROOT_HOUND, SPORE_CARRIER, VINE_STALKER } from '../src/content/enemies';
import { ENCOUNTERS, matriarchBlock, relayEncounter, waveMaxCost } from '../src/content/encounters';
import { REFINERY } from '../src/content/level';
import { Rng } from '../src/core/rng';
import { Director } from '../src/sim/director';
import { EnemyManager, FakePhysics, type PlayerTarget } from '../src/sim/enemies';
import { SIM_DT, type GameEvent } from '../src/sim/types';

function setup(seed = 'V') {
  const events: GameEvent[] = [];
  const mgr = new EnemyManager(REFINERY, new FakePhysics(REFINERY), new Rng(seed), (e) => events.push(e));
  const hurts: { amount: number; t: number }[] = [];
  const roots: number[] = [];
  const clock = { t: 0 };
  const player = {
    pos: { x: 8, y: 0, z: 70 },
    vel: { x: 0, y: 0, z: 0 },
    alive: true,
    dashing: false,
    hurt: (amount: number) => hurts.push({ amount, t: clock.t }),
    root: (seconds: number) => roots.push(seconds),
  };
  const run = (seconds: number, each?: (t: number) => void) => {
    const n = Math.round(seconds / SIM_DT);
    for (let i = 0; i < n; i++) {
      clock.t += SIM_DT;
      each?.(clock.t);
      mgr.step(SIM_DT, clock.t, player as PlayerTarget);
    }
  };
  const state = (id: number) => mgr.renderStates(1).find((s) => s.id === id)!;
  const attacks = (name: string) => events.filter((e) => e.type === 'enemy_attack' && e.attack === name).length;
  return { events, mgr, player, hurts, roots, run, clock, state, attacks };
}

describe('Vine Stalker', () => {
  it('lies dormant at a distance, then wakes on its own so a wave cannot stall', () => {
    const { mgr, run, state } = setup();
    const id = mgr.spawn('vine_stalker', { x: 8, y: 0, z: 30 });
    run(1);
    expect(state(id).state).toBe('flank');
    run(VINE_STALKER.dormant[1] + 0.5);
    expect(state(id).state).not.toBe('flank');
  });

  it('wakes when shot, tells before it lunges, and hurts once per lunge', () => {
    const { mgr, run, state, events, hurts } = setup();
    const id = mgr.spawn('vine_stalker', { x: 8, y: 0, z: 54 });
    run(1);
    mgr.applyDamage(id, 1, { x: 0, y: 1, z: 50 }, 'direct');
    run(0.1);
    expect(state(id).state).toBe('advance');
    run(6);
    expect(events.some((e) => e.type === 'enemy_tell' && e.attack === 'lunge')).toBe(true);
    expect(hurts.length).toBeGreaterThan(0);
    expect(hurts[0]!.amount).toBe(VINE_STALKER.damage);
  });
});

describe('Spore Carrier', () => {
  it('leaves a cloud where it dies that hurts over time and then clears', () => {
    const { mgr, run, hurts, attacks, player } = setup();
    const id = mgr.spawn('spore_carrier', { x: 8, y: 0, z: 68 });
    run(0.1);
    mgr.applyDamage(id, 1000, { x: 0, y: 1, z: 68 }, 'direct');
    expect(attacks('spore_cloud')).toBe(1);
    run(SPORE_CARRIER.cloud.arm * 0.8);
    expect(hurts).toHaveLength(0); // still forming
    run(2);
    const dealt = hurts.reduce((s, h) => s + h.amount, 0);
    expect(dealt).toBeGreaterThan(SPORE_CARRIER.cloud.dps * 1.2);
    expect(dealt).toBeLessThan(SPORE_CARRIER.cloud.dps * 2.8);
    player.pos.z = 80;
    const before = hurts.length;
    run(1);
    expect(hurts).toHaveLength(before);
    player.pos.z = 70;
    run(SPORE_CARRIER.cloud.duration);
    expect(mgr.zones.zones).toHaveLength(0);
  });

  it('vents on a timer while alive; clear() removes clouds', () => {
    const { mgr, run, attacks } = setup();
    mgr.spawn('spore_carrier', { x: 8, y: 0, z: 62 });
    run(SPORE_CARRIER.ventEvery * 2 + 3);
    expect(attacks('spore_cloud')).toBeGreaterThanOrEqual(2);
    mgr.clear();
    expect(mgr.zones.zones).toHaveLength(0);
  });
});

describe('Root Hound', () => {
  it('bites and roots, but a pack cannot chain the snare', () => {
    const { mgr, run, roots, hurts } = setup();
    for (let i = 0; i < 6; i++) mgr.spawn('root_hound', { x: 5 + i, y: 0, z: 62 });
    const times: number[] = [];
    let seen = 0;
    run(8, (t) => {
      if (roots.length > seen) {
        seen = roots.length;
        times.push(t);
      }
    });
    expect(hurts.length).toBeGreaterThan(1);
    expect(roots.length).toBeGreaterThan(0);
    expect(roots[0]).toBe(ROOT_HOUND.rootTime);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(ROOT_HOUND.rootGuard - 0.05);
  });
});

describe.each(['matriarch', 'colossus'] as const)('%s', (kind) => {
  const P = ENEMIES[kind];

  it('uses two distinct attacks, then exposes its core for double damage with one armorBreak', () => {
    const { mgr, run, state, events, player } = setup();
    const id = mgr.spawn(kind, { x: 8, y: 0, z: 58 });
    let checked = false;
    run(30, (t) => {
      // step between near and far so both attacks get used
      player.pos.z = Math.floor(t / 8) % 2 ? 76 : 66;
      const s = state(id);
      if (!checked && s.boss?.coreExposed) {
        checked = true;
        const hp = mgr.info(id)!.hp;
        const a = mgr.applyDamage(id, 10, { x: 0, y: 2, z: 58 }, 'direct')!;
        const b = mgr.applyDamage(id, 10, { x: 0, y: 2, z: 58 }, 'direct')!;
        expect(hp - mgr.info(id)!.hp).toBe(20 * P.coreMul);
        expect([a.armorBreak, b.armorBreak]).toEqual([true, false]);
      }
    });
    expect(checked).toBe(true);
    const used = new Set(events.filter((e) => e.type === 'enemy_tell' && e.kind === kind).map((e) => (e.type === 'enemy_tell' ? e.attack : '')));
    expect(used.size).toBeGreaterThanOrEqual(2);
  });

  it('calls reinforcements exactly once at 66% and once at 33%', () => {
    const { mgr, run, state } = setup();
    const id = mgr.spawn(kind, { x: 8, y: 0, z: 55 });
    run(2);
    // wait out an exposed window so the damage is not doubled
    const closed = () => {
      while (state(id).boss?.coreExposed) run(0.2);
    };
    const calls: number[] = [];
    const drain = () => calls.push(...mgr.consumeCallRequests().map((c) => c.phase));
    closed();
    mgr.applyDamage(id, (P.hp * 0.4) / P.shellMul!, { x: 0, y: 2, z: 55 }, 'hazard');
    run(12, drain);
    closed();
    mgr.applyDamage(id, (P.hp * 0.3) / P.shellMul!, { x: 0, y: 2, z: 55 }, 'hazard');
    run(12, drain);
    drain();
    expect(calls).toEqual([0, 1]);
  });
});

describe('boss attacks can be dodged', () => {
  it('the Colossus shockwave misses an airborne or dashing player and hits a grounded one', () => {
    for (const [y, dashing, hit] of [[0, false, true], [1, false, false], [0, true, false]] as const) {
      const { mgr, run, hurts, player } = setup();
      mgr.zones.addRing({ x: 8, y: 0, z: 60, r: 4, speed: COLOSSUS.shock.speed, maxRadius: 20, damage: 30, clearHeight: COLOSSUS.shock.clearHeight });
      player.pos.y = y;
      player.dashing = dashing;
      run(2);
      expect(hurts.length > 0).toBe(hit);
    }
  });

  it('the Matriarch marks eruption circles before they strike', () => {
    const { mgr, run, events, player } = setup();
    mgr.spawn('matriarch', { x: 8, y: 0, z: 46 });
    player.pos.z = 70;
    run(6);
    const spots = events.filter((e) => e.type === 'enemy_tell' && e.attack === 'eruption_spot');
    expect(spots.length).toBeGreaterThanOrEqual(MATRIARCH.eruption.count);
    expect(events.indexOf(spots[0]!)).toBeLessThan(events.findIndex((e) => e.type === 'enemy_attack' && e.attack === 'erupt'));
  });
});

describe('relay boss pool and Vault Matriarch block', () => {
  it('each boss encounter spawns its boss and affords it', () => {
    for (const boss of ['loader', 'colossus'] as const) {
      const tpl = relayEncounter(boss);
      expect(tpl.waves[0]!.groups[0]!.kind).toBe(boss);
      expect(tpl.waves[0]!.budget).toBeGreaterThanOrEqual(waveMaxCost(tpl.waves[0]!));
      const events: GameEvent[] = [];
      const mgr = new EnemyManager(REFINERY, new FakePhysics(REFINERY), new Rng('r'), (e) => events.push(e));
      const dir = new Director(REFINERY, mgr, new Rng('r'), (e) => events.push(e), boss);
      dir.startArena('relay');
      for (let t = 0; t < 8; t += SIM_DT) dir.step(SIM_DT, t, { x: 0, y: 0, z: 0 });
      expect(events.some((e) => e.type === 'enemy_spawn' && e.kind === boss)).toBe(true);
    }
    expect(ENCOUNTERS.relay).toBe(relayEncounter('loader'));
  });

  it('matriarchBlock budgets the boss and calls Vaults natives', () => {
    const b = matriarchBlock({ boss: 'x', adds: ['a', 'b'] });
    expect(b.wave.budget).toBeGreaterThanOrEqual(waveMaxCost(b.wave));
    expect(b.calls.map((c) => c.kind)).toEqual(['vine_stalker', 'spore_carrier']);
  });
});

describe('seeded boss choice and the root on the player', async () => {
  const { Run } = await import('../src/game/run');
  const { DEFAULT_FACTORIES } = await import('../src/game/factories');
  const { PhysicsWorld } = await import('../src/physics/world');
  const make = async (seed: string, boss?: 'loader' | 'colossus' | 'warden') =>
    new Run({ level: REFINERY, seed, starter: 'coil_carbine', boss }, await PhysicsWorld.create(REFINERY), DEFAULT_FACTORIES);

  it('is deterministic per seed, offers every boss, and can be overridden', async () => {
    const seen = new Set<string>();
    for (const seed of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) {
      const a = await make(seed);
      expect((await make(seed)).relayBoss).toBe(a.relayBoss);
      seen.add(a.relayBoss);
    }
    expect(seen.size).toBe(3);
    expect((await make('A', 'colossus')).relayBoss).toBe('colossus');
    expect((await make('A', 'loader')).relayBoss).toBe('loader');
    expect((await make('A', 'warden')).relayBoss).toBe('warden');
  });
});

describe('Player root', async () => {
  const { Player, NO_INPUT } = await import('../src/sim/player');
  it('slows walking while rooted and wears off', () => {
    const mover = { moveCharacter: (f: { x: number; y: number; z: number }, d: { x: number; z: number }) => ({ pos: { x: f.x + d.x, y: 0, z: f.z + d.z }, grounded: true, hitCeiling: false }) };
    const p = new Player(mover, { maxHealth: 100, dashCooldown: 2, pickupAmmoMul: 1, moveSpeed: 6 }, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, -10, () => {});
    const walk = (s: number) => {
      for (let i = 0; i < s / SIM_DT; i++) p.step({ ...NO_INPUT, moveZ: 1 });
    };
    walk(1);
    expect(p.horizontalSpeed).toBeGreaterThan(5);
    p.root(ROOT_HOUND.rootTime, ROOT_HOUND.rootMul);
    walk(0.3);
    expect(p.horizontalSpeed).toBeLessThan(6 * ROOT_HOUND.rootMul + 0.2);
    walk(1);
    expect(p.horizontalSpeed).toBeGreaterThan(5);
  });
});

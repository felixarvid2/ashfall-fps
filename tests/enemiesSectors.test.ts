import { describe, expect, it } from 'vitest';
import { ASH_BOMBARD, ASH_LANCER, CRUCIBLE_SOW, isBoss, SLAG_BRUTE } from '../src/content/enemies';
import { ENCOUNTERS, waveMaxCost } from '../src/content/encounters';
import { REFINERY } from '../src/content/level';
import { assetSetsFor } from '../src/render/areaAssets';
import { Rng } from '../src/core/rng';
import { Director } from '../src/sim/director';
import { EnemyManager, FakePhysics, type PlayerTarget } from '../src/sim/enemies';
import { WEAPONS } from '../src/content/weapons';
import { SIM_DT, type GameEvent } from '../src/sim/types';

function setup(seed = 'S') {
  const events: GameEvent[] = [];
  const mgr = new EnemyManager(REFINERY, new FakePhysics(REFINERY), new Rng(seed), (e) => events.push(e));
  const hurts: number[] = [];
  const player = {
    pos: { x: -130, y: 0, z: -40 },
    vel: { x: 0, y: 0, z: 0 },
    alive: true,
    dashing: false,
    hurt: (amount: number) => hurts.push(amount),
  };
  const clock = { t: 0 };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) mgr.step(SIM_DT, (clock.t += SIM_DT), player as PlayerTarget);
  };
  /** Runs until `done` or the time limit; returns whether it happened. */
  const until = (done: () => boolean, seconds = 20) => {
    for (let t = 0; t < seconds; t += SIM_DT) {
      if (done()) return true;
      run(SIM_DT);
    }
    return done();
  };
  const state = (id: number) => mgr.renderStates(1).find((s) => s.id === id)!;
  const tells = (name: string) => events.filter((e) => e.type === 'enemy_tell' && e.attack === name);
  return { events, mgr, player, hurts, run, until, state, tells };
}
const at = { x: 0, y: 1, z: 0 };

describe('Slag Brute shield', () => {
  const hpLost = (yawOffset: number, origin: 'direct' | 'burst') => {
    const s = setup();
    s.player.pos = { x: -130, y: 0, z: -20 };
    const id = s.mgr.spawn('slag_brute', { x: -130, y: 0, z: -40 });
    s.run(1.5); // it faces the player
    const b = s.state(id).pos;
    // Move the shooter around the brute without giving it time to turn.
    const yaw = s.state(id).yaw + yawOffset;
    s.player.pos = { x: b.x - Math.sin(yaw) * 15, y: 0, z: b.z - Math.cos(yaw) * 15 };
    s.run(SIM_DT);
    const before = s.mgr.info(id)!.hp;
    s.mgr.applyDamage(id, 20, at, origin);
    return before - s.mgr.info(id)!.hp;
  };

  it('stops most direct fire from the front, takes extra in the back vent, and lets procs through', () => {
    expect(hpLost(0, 'direct')).toBeCloseTo(20 * SLAG_BRUTE.frontMul);
    expect(hpLost(Math.PI / 2, 'direct')).toBeCloseTo(20);
    expect(hpLost(Math.PI, 'direct')).toBeCloseTo(20 * SLAG_BRUTE.ventMul);
    expect(hpLost(0, 'burst')).toBeCloseTo(20);
  });

  it('charges, then stands open with the shield down', () => {
    const s = setup();
    s.player.pos = { x: -130, y: 0, z: -34 };
    const id = s.mgr.spawn('slag_brute', { x: -130, y: 0, z: -40 });
    expect(s.until(() => s.state(id).shieldDown === true)).toBe(true);
    const { pos, yaw } = s.state(id);
    s.player.pos = { x: pos.x - Math.sin(yaw) * 12, y: 0, z: pos.z - Math.cos(yaw) * 12 };
    s.run(SIM_DT);
    const before = s.mgr.info(id)!.hp;
    s.mgr.applyDamage(id, 20, at, 'direct');
    expect(before - s.mgr.info(id)!.hp).toBeCloseTo(20);
    expect(s.tells('bash').length).toBeGreaterThan(0);
  });

  it('turns no faster than its turn rate', () => {
    const s = setup();
    s.player.pos = { x: -130, y: 0, z: -32 };
    const id = s.mgr.spawn('slag_brute', { x: -130, y: 0, z: -40 });
    s.run(1);
    const before = s.state(id).yaw;
    s.player.pos = { x: -130, y: 0, z: -48 };
    s.run(0.5);
    let turned = Math.abs(s.state(id).yaw - before) % (Math.PI * 2);
    if (turned > Math.PI) turned = Math.PI * 2 - turned;
    expect(turned).toBeLessThanOrEqual(SLAG_BRUTE.turnRate * 0.5 + 0.05);
  });
});

describe('Ash Lancer', () => {
  const aimed = () => {
    const s = setup();
    const id = s.mgr.spawn('ash_lancer', { x: -130, y: 0, z: -62 });
    expect(s.until(() => s.state(id).state === 'windup')).toBe(true);
    return { ...s, id };
  };

  it('hits a player who stays on the locked line, and misses one who steps off it', () => {
    const still = aimed();
    still.run(ASH_LANCER.windup + 0.1);
    expect(still.hurts).toEqual([ASH_LANCER.damage]);

    const dodger = aimed();
    dodger.run(ASH_LANCER.windup * ASH_LANCER.lockAt + 0.05);
    const locked = dodger.state(dodger.id).aim!;
    dodger.player.pos.x += 3;
    dodger.run(ASH_LANCER.windup);
    expect(dodger.hurts).toHaveLength(0);
    expect(locked.x).toBeCloseTo(-130);
  });

  it('has its shot spoiled by enough damage while still tracking', () => {
    const s = aimed();
    s.mgr.applyDamage(s.id, ASH_LANCER.flinchDamage, at, 'direct');
    s.run(0.05);
    expect(s.state(s.id).state).toBe('stagger');
    s.run(ASH_LANCER.windup);
    expect(s.hurts).toHaveLength(0);
  });
});

describe('Crucible Sow', () => {
  it('pours marked circles that burn and then cool', () => {
    const s = setup();
    s.mgr.spawn('crucible_sow', { x: -130, y: 0, z: -60 });
    expect(s.until(() => s.tells('pour_spot').length >= CRUCIBLE_SOW.pour.count)).toBe(true);
    expect(s.mgr.zones.zones).toHaveLength(0); // still in the air
    expect(s.until(() => s.mgr.zones.zones.length === CRUCIBLE_SOW.pour.count)).toBe(true);
    expect(s.hurts[0]).toBe(CRUCIBLE_SOW.pour.damage);
    s.run(1.5); // standing in it keeps hurting
    expect(s.hurts.length).toBeGreaterThan(1);
  });

  it('exposes its crucible after an attack and calls help at two thirds health', () => {
    const s = setup();
    const id = s.mgr.spawn('crucible_sow', { x: -130, y: 0, z: -60 });
    expect(s.until(() => s.state(id).boss?.coreExposed === true)).toBe(true);
    const before = s.mgr.info(id)!.hp;
    s.mgr.applyDamage(id, 100, at, 'direct');
    expect(before - s.mgr.info(id)!.hp).toBe(100 * CRUCIBLE_SOW.coreMul);
    s.mgr.applyDamage(id, CRUCIBLE_SOW.hp * 0.3, at, 'direct');
    expect(s.until(() => s.mgr.consumeCallRequests().length > 0)).toBe(true);
  });
});

describe('Dune Bombard', () => {
  it('walks a barrage of marked shells that a standing player eats and a running one escapes', () => {
    const still = setup();
    still.mgr.spawn('ash_bombard', { x: -130, y: 0, z: -68 });
    expect(still.until(() => still.tells('shell_spot').length === ASH_BOMBARD.barrage.count)).toBe(true);
    still.run(ASH_BOMBARD.barrage.fall + 0.1);
    expect(still.hurts.length).toBeGreaterThan(1);

    const runner = setup();
    runner.mgr.spawn('ash_bombard', { x: -130, y: 0, z: -68 });
    expect(runner.until(() => runner.tells('barrage').length > 0)).toBe(true);
    for (let t = 0; t < ASH_BOMBARD.barrage.windup + 5; t += SIM_DT) {
      // Sprinting in a zig-zag under the guns.
      runner.player.vel.x = Math.floor(t / 1.5) % 2 ? -7 : 7;
      runner.player.pos.x += runner.player.vel.x * SIM_DT;
      runner.run(SIM_DT);
    }
    expect(runner.hurts.length).toBeLessThan(still.hurts.length);
  });
});

describe('Slag and Cinder finales', () => {
  for (const [arena, boss] of [['slag', 'crucible_sow'], ['cinder', 'ash_bombard']] as const) {
    it(`${arena} ends on its own mini-boss, with every wave affordable`, () => {
      const tpl = ENCOUNTERS[arena]!;
      const last = tpl.waves[tpl.waves.length - 1]!;
      expect(last.groups.map((g) => g.kind)).toEqual([boss]);
      expect(isBoss(boss)).toBe(true);
      expect(tpl.calls).toHaveLength(2);
      for (const w of tpl.waves) expect(w.budget, w.label).toBeGreaterThanOrEqual(waveMaxCost(w));
    });
  }

  it('the director can clear the slag arena down to the Sow', () => {
    const events: GameEvent[] = [];
    const mgr = new EnemyManager(REFINERY, new FakePhysics(REFINERY), new Rng('f'), (e) => events.push(e));
    const dir = new Director(REFINERY, mgr, new Rng('f'), (e) => events.push(e));
    dir.startArena('slag');
    let t = 0;
    for (let i = 0; i < 60 * 600 && !events.some((e) => e.type === 'encounter_clear'); i++) {
      dir.step(SIM_DT, (t += SIM_DT), { x: 0, y: 0, z: -44 });
      if (i % 30 === 0) for (const id of mgr.aliveIds()) mgr.applyDamage(id, 120, at, 'hazard');
      mgr.step(SIM_DT, t, { pos: { x: 0, y: 0, z: -44 }, vel: { x: 0, y: 0, z: 0 }, alive: true, hurt: () => {} });
    }
    expect(events.some((e) => e.type === 'enemy_spawn' && e.kind === 'crucible_sow')).toBe(true);
    expect(events.some((e) => e.type === 'encounter_clear')).toBe(true);
  });

});

describe('lazy loading of the sector units', () => {
  it('keeps them out of the boot set, each with its own branch', () => {
    const sets = assetSetsFor(REFINERY);
    for (const [arena, ids] of [['slag', ['slag_brute', 'crucible_sow']], ['cinder', ['ash_lancer', 'ash_bombard']]] as const) {
      for (const id of ids) {
        expect(sets.branch.get(arena), id).toContain(`meshy.enemies.${id}`);
        expect(sets.core).not.toContain(`meshy.enemies.${id}`);
      }
    }
  });
});

describe('mini-boss length', () => {
  // What a starting carbine sustains once reloads, turning and misses are counted: a bit over half its paper rate.
  const gun = WEAPONS.coil_carbine;
  const dps = 0.55 * (gun.damage / gun.fireInterval);

  for (const [kind, P] of [['crucible_sow', CRUCIBLE_SOW], ['ash_bombard', ASH_BOMBARD]] as const) {
    it(`${P.name} takes about a minute of the starting carbine`, () => {
      const s = setup(kind);
      const id = s.mgr.spawn(kind, { x: -130, y: 0, z: -40 });
      s.player.pos = { x: -130, y: 0, z: -24 };
      let t = 0;
      for (; t < 200 && s.mgr.info(id)?.alive; t += 0.1) {
        s.run(0.1);
        s.mgr.applyDamage(id, dps * 0.1, at, 'direct');
      }
      expect(t).toBeGreaterThan(45);
      expect(t).toBeLessThan(95);
    });
  }

  it('plating takes the edge off fire outside the core window', () => {
    const s = setup();
    const id = s.mgr.spawn('crucible_sow', { x: -130, y: 0, z: -40 });
    const before = s.mgr.info(id)!.hp;
    s.mgr.applyDamage(id, 100, at, 'direct');
    expect(before - s.mgr.info(id)!.hp).toBeCloseTo(100 * CRUCIBLE_SOW.shellMul!);
  });
});

describe('chasing the player out of the arena', () => {
  it('slag walkers follow them into the yard side corridor instead of looping back to their lanes', () => {
    for (const lane of ['slag_nw', 'slag_east', 'slag_rear_w']) {
      const s = setup(lane);
      s.mgr.setGateOpen('yard', true);
      // Behind the thick wall beside connector A: the only way there leaves the slag arena's bounds.
      s.player.pos = { x: -10, y: 0, z: 14 };
      const spawn = REFINERY.arenas.find((a) => a.id === 'slag')!.lanes.find((l) => l.id === lane)!.spawns[0]!;
      s.mgr.spawn('walker', spawn, lane, { charge: true });
      expect(s.until(() => s.hurts.length > 0, 60), lane).toBe(true);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { SAPPER, WARDEN } from '../src/content/enemies';
import { ENCOUNTERS, RELAY_BOSSES, relayEncounter, waveMaxCost } from '../src/content/encounters';
import { REFINERY } from '../src/content/level';
import { Rng } from '../src/core/rng';
import { EnemyManager, FakePhysics, type PlayerTarget } from '../src/sim/enemies';
import { ECHO_AT, scytheYaw } from '../src/sim/enemies/warden';
import { SIM_DT, type GameEvent } from '../src/sim/types';

function setup(seed = 'R') {
  const events: GameEvent[] = [];
  const phys = new FakePhysics(REFINERY);
  const mgr = new EnemyManager(REFINERY, phys, new Rng(seed), (e) => events.push(e));
  const hurts: number[] = [];
  const player = { pos: { x: 0, y: 3, z: -190 }, vel: { x: 0, y: 0, z: 0 }, alive: true, dashing: false, hurt: (n: number) => hurts.push(n), root: () => {} };
  let t = 0;
  const step = () => {
    t += SIM_DT;
    mgr.step(SIM_DT, t, player as PlayerTarget);
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) step();
  };
  const state = (id: number) => mgr.renderStates(1).find((s) => s.id === id)!;
  const until = (cond: () => boolean, max = 20) => {
    for (let i = 0; i < max / SIM_DT && !cond(); i++) step();
    expect(cond()).toBe(true);
  };
  const attacks = (name: string) => events.filter((e) => e.type === 'enemy_attack' && e.attack === name).length;
  return { events, mgr, player, hurts, run, step, state, until, attacks };
}

describe('relay boss pool', () => {
  it('holds three bosses that spawn the run a third of the time each, from the boss stream only', () => {
    expect(RELAY_BOSSES).toHaveLength(3);
    const n: Record<string, number> = { loader: 0, colossus: 0, warden: 0 };
    for (let i = 0; i < 3000; i++) n[new Rng(`S${i}`).fork('boss').pick(RELAY_BOSSES)]!++;
    for (const b of RELAY_BOSSES) expect(n[b]! / 3000).toBeGreaterThan(0.29);
    const plain = new Rng('x').fork('spawns').next();
    const root = new Rng('x');
    root.fork('boss').pick(RELAY_BOSSES);
    expect(root.fork('spawns').next()).toBe(plain);
  });

  it('budgets the Warden and its calls', () => {
    const tpl = relayEncounter('warden');
    expect(tpl.waves[0]!.groups[0]!.kind).toBe('warden');
    expect(tpl.waves[0]!.budget).toBeGreaterThanOrEqual(waveMaxCost(tpl.waves[0]!));
    expect(tpl.calls!.map((c) => c.kind)).toEqual(['walker', 'drone']);
  });
});

describe('Signal Warden', () => {
  const spawn = (s: ReturnType<typeof setup>, d: number) => s.mgr.spawn('warden', { x: 0, y: 3, z: -190 - d });

  it('tells the lattice, hits a player who stands on a lane and misses one who steps between two', () => {
    for (const dodge of [false, true]) {
      const s = setup();
      const id = spawn(s, 16);
      s.until(() => s.state(id).boss!.attack === 'lattice' && s.state(id).state === 'windup');
      s.run(WARDEN.lattice.windup * 0.8); // the aim is locked now
      if (dodge) {
        // Half a lane spacing to one side of the middle lane.
        const a = (WARDEN.lattice.spreadDeg / 2) * (Math.PI / 180);
        s.player.pos.x = Math.sin(a) * 16;
        s.player.pos.z = -206 + Math.cos(a) * 16;
      }
      s.until(() => s.attacks('lattice') > 0);
      expect(s.hurts).toEqual(dodge ? [] : [WARDEN.lattice.damage]);
      expect(s.state(id).state).toBe('attack');
      // Staying in the gap is not enough: the echo fires along it.
      s.hurts.length = 0;
      s.run(ECHO_AT + 0.05);
      expect(s.attacks('lattice')).toBe(2);
      expect(s.hurts).toEqual(dodge ? [WARDEN.lattice.damage] : []);
    }
  });

  it('sweeps a beam that hits once, misses a jumping player and opens the eye afterwards', () => {
    for (const jump of [false, true]) {
      const s = setup();
      const id = spawn(s, 14);
      s.until(() => s.state(id).boss!.attack === 'scythe' && s.state(id).state === 'windup', 30);
      if (jump) s.player.pos.y = 3 + WARDEN.scythe.clearHeight + 0.3;
      s.hurts.length = 0;
      s.until(() => s.state(id).state === 'recover', 10);
      expect(s.hurts).toEqual(jump ? [] : [WARDEN.scythe.damage]);
      expect(s.state(id).boss!.coreExposed).toBe(true);
    }
    expect(scytheYaw(1, 1, 0)).toBeLessThan(1);
    expect(scytheYaw(1, -1, 0)).toBeGreaterThan(1);
  });

  it('answers a point-blank player with a ring, and takes double damage only while open', () => {
    const s = setup();
    const id = spawn(s, 4);
    s.until(() => s.attacks('nova') > 0);
    expect(s.hurts).toContain(WARDEN.nova.damage);
    const hp = () => s.state(id).hpFrac * WARDEN.hp;
    s.until(() => s.state(id).state === 'recover');
    let before = hp();
    s.mgr.applyDamage(id, 100, { x: 0, y: 4, z: -194 }, 'direct');
    expect(before - hp()).toBeCloseTo(100 * WARDEN.coreMul, 3);
    s.until(() => s.state(id).state === 'advance');
    before = hp();
    s.mgr.applyDamage(id, 100, { x: 0, y: 4, z: -194 }, 'direct');
    expect(before - hp()).toBeCloseTo(100 * WARDEN.shellMul!, 3);
  });
});

describe('Ash Sapper', () => {
  const plant = () => {
    const s = setup();
    s.player.pos = { x: 0, y: 0, z: -142 };
    const id = s.mgr.spawn('sapper', { x: 12, y: 0, z: -142 });
    s.until(() => s.mgr.mines.length === 1);
    return { ...s, id, mine: s.mgr.mines[0]! };
  };

  it('mines trip after arming when the player walks up, and burst after the fuse', () => {
    const s = plant();
    s.run(SAPPER.mine.arm + 0.1);
    s.player.pos = { x: s.mine.x, y: 0, z: s.mine.z };
    s.step();
    expect(s.attacks('mine_trip')).toBe(1);
    expect(s.hurts).toEqual([]);
    s.run(SAPPER.mine.fuse + 0.1);
    expect(s.attacks('mine_blow')).toBe(1);
    expect(s.hurts).toContain(SAPPER.mine.damage);
  });

  it('can be outrun, keeps no more than its cap, and killing it defuses them', () => {
    const s = plant();
    s.run(SAPPER.mine.arm + 0.1);
    const at = { x: s.mine.x, z: s.mine.z };
    s.player.pos = { x: at.x, y: 0, z: at.z };
    s.step();
    s.player.pos = { x: at.x, y: 0, z: at.z + SAPPER.mine.radius + 1 };
    s.run(SAPPER.mine.fuse + 0.1);
    expect(s.hurts).toEqual([]);
    s.player.pos = { x: 0, y: 0, z: -122 };
    s.run(SAPPER.plantEvery * 5);
    expect(s.mgr.mines.length).toBeGreaterThan(0);
    expect(s.mgr.mines.length).toBeLessThanOrEqual(SAPPER.maxMines);
    s.mgr.applyDamage(s.id, 999, { x: 0, y: 1, z: 0 }, 'direct');
    expect(s.mgr.mines).toHaveLength(0);
  });

  it('is part of every relay approach wave at modest counts', () => {
    const n = ENCOUNTERS.approach!.waves.map((w) => w.groups.filter((g) => g.kind === 'sapper').reduce((a, g) => a + (g.count as number), 0));
    expect(n).toEqual([1, 2, 2]);
    for (const w of ENCOUNTERS.approach!.waves) expect(w.budget).toBeGreaterThanOrEqual(waveMaxCost(w));
  });
});

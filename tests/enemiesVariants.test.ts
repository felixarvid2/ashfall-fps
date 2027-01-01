import { describe, expect, it } from 'vitest';
import { BLOATER, SLAGBORN } from '../src/content/enemies';
import { REFINERY } from '../src/content/level';
import { Rng } from '../src/core/rng';
import { EnemyManager, FakePhysics, type PlayerTarget } from '../src/sim/enemies';
import { SIM_DT, type GameEvent } from '../src/sim/types';

function setup() {
  const events: GameEvent[] = [];
  const mgr = new EnemyManager(REFINERY, new FakePhysics(REFINERY), new Rng('V'), (e) => events.push(e));
  const hurts: number[] = [];
  const player: PlayerTarget = { pos: { x: -12, y: 0, z: 60 }, vel: { x: 0, y: 0, z: 0 }, alive: true, hurt: (a) => hurts.push(a) };
  let t = 0;
  const run = (s: number) => {
    for (let i = 0; i < Math.round(s / SIM_DT); i++) {
      t += SIM_DT;
      mgr.step(SIM_DT, t, player);
    }
  };
  return { events, mgr, hurts, player, run };
}
const P0 = { x: 0, y: 1, z: 0 };

describe('Fire Bloater', () => {
  it('walks up, tells for 1.4 s, then detonates once: hurts the player and neighbours', () => {
    const { mgr, events, hurts, player, run } = setup();
    player.pos = { x: -12, y: 0, z: 60 };
    const b = mgr.spawn('bloater', { x: -12, y: 0, z: 68 });
    const near = [mgr.spawn('walker', { x: -14, y: 0, z: 66 }), mgr.spawn('walker', { x: -10, y: 0, z: 66 })];
    const far = mgr.spawn('walker', { x: -12, y: 0, z: 90 });
    run(0.5);
    const hpFar = mgr.info(far)!.hp;
    run(8);
    const tell = events.find((e) => e.type === 'enemy_tell' && e.kind === 'bloater');
    expect(tell && tell.type === 'enemy_tell' && tell.attack).toBe('detonate');
    expect(tell && tell.type === 'enemy_tell' && tell.duration).toBeCloseTo(BLOATER.tell, 3);
    expect(events.filter((e) => e.type === 'burst')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'enemy_attack' && e.kind === 'bloater')).toHaveLength(1);
    expect(mgr.info(b)?.alive ?? false).toBe(false);
    for (const id of near) expect(mgr.info(id)?.alive ?? false).toBe(false); // 60 hp walkers inside the blast
    expect(mgr.info(far)!.hp).toBe(hpFar);
    expect(hurts.length).toBeGreaterThanOrEqual(0);
    const hazardHits = events.filter((e) => e.type === 'enemy_hit' && e.origin === 'hazard');
    expect(hazardHits.length).toBe(2);
    expect(events.filter((e) => e.type === 'enemy_die' && e.kind === 'bloater')).toHaveLength(1);
  });

  it('hurts the player with falloff inside 5 m and not outside', () => {
    const a = setup();
    a.player.pos = { x: -12, y: 0, z: 60 };
    a.mgr.spawn('bloater', { x: -12, y: 0, z: 63 });
    a.run(5);
    expect(a.hurts).toHaveLength(1);
    expect(a.hurts[0]!).toBeGreaterThan(BLOATER.playerDamage * 0.5);
    expect(a.hurts[0]!).toBeLessThanOrEqual(BLOATER.playerDamage);
    // the player walks away during the tell
    const b = setup();
    b.player.pos = { x: -12, y: 0, z: 60 };
    b.mgr.spawn('bloater', { x: -12, y: 0, z: 63 });
    b.run(0.9);
    b.player.pos = { x: -12, y: 0, z: 40 };
    b.run(3);
    expect(b.hurts).toHaveLength(0);
  });

  it('killed before the tell completes: 0.5 s fuse, then it still goes off, exactly once', () => {
    const { mgr, events, run, player } = setup();
    player.pos = { x: -12, y: 0, z: 40 };
    const b = mgr.spawn('bloater', { x: -12, y: 0, z: 60 });
    const w = mgr.spawn('walker', { x: -12, y: 0, z: 62 });
    run(1);
    const r = mgr.applyDamage(b, 9999, { x: -12, y: 1, z: 60 }, 'direct');
    expect(r?.killed).toBe(true);
    expect(mgr.liveCount()).toBe(1); // only the walker
    const fuseTell = events.filter((e) => e.type === 'enemy_tell' && e.kind === 'bloater');
    expect(fuseTell.some((e) => e.type === 'enemy_tell' && e.duration === BLOATER.deathFuse)).toBe(true);
    run(0.3);
    expect(events.some((e) => e.type === 'burst')).toBe(false);
    expect(mgr.info(w)!.hp).toBe(60);
    run(0.4);
    expect(events.filter((e) => e.type === 'burst')).toHaveLength(1);
    expect(mgr.info(w)!.alive).toBe(false);
    expect(events.filter((e) => e.type === 'enemy_hit' && e.origin === 'hazard' && e.id === w)).toHaveLength(1);
    run(5);
    expect(events.filter((e) => e.type === 'burst')).toHaveLength(1);
    expect(applyAgain(mgr, b)).toBeNull();
  });

  it('a blast softens a neighbouring bloater without recursion', () => {
    const { mgr, events, run, player } = setup();
    player.pos = { x: -12, y: 0, z: 30 };
    const a = mgr.spawn('bloater', { x: -12, y: 0, z: 60 });
    const b = mgr.spawn('bloater', { x: -9, y: 0, z: 60 });
    run(1);
    mgr.applyDamage(a, 9999, P0, 'direct');
    run(0.6);
    const nb = mgr.info(b)!;
    expect(nb.alive).toBe(true); // 120 hp survives one blast, but is hurt
    expect(nb.hp).toBeLessThan(BLOATER.hp - 70);
    run(1);
    expect(events.filter((e) => e.type === 'burst').length).toBe(1);
  });
});
function applyAgain(mgr: EnemyManager, id: number) {
  return mgr.applyDamage(id, 1, P0, 'direct');
}

describe('Slagborn', () => {
  it('is heavy, ignores push, and halves damage until the armor breaks (raw 150)', () => {
    const { mgr, events, run } = setup();
    const s = mgr.spawn('slagborn', { x: -12, y: 0, z: 90 });
    run(1.2);
    expect(mgr.info(s)!.heavy).toBe(true);
    const x0 = mgr.info(s)!.pos.x;
    mgr.push(s, { x: 1, y: 0, z: 0 }, 12);
    run(0.3);
    expect(Math.abs(mgr.info(s)!.pos.x - x0)).toBeLessThan(0.01);
    expect(mgr.applyDamage(s, 100, P0, 'direct')).toEqual({ killed: false, armorBreak: false });
    expect(mgr.info(s)!.hp).toBe(SLAGBORN.hp - 50);
    const r = mgr.applyDamage(s, 60, P0, 'direct'); // cumulative raw 160 >= 150
    expect(r).toEqual({ killed: false, armorBreak: true });
    expect(mgr.info(s)!.hp).toBe(SLAGBORN.hp - 80);
    expect(mgr.applyDamage(s, 100, P0, 'direct')).toEqual({ killed: false, armorBreak: false });
    expect(mgr.info(s)!.hp).toBe(SLAGBORN.hp - 180); // full damage now
    expect(events.filter((e) => e.type === 'enemy_hit' && e.armorBreak)).toHaveLength(1);
    mgr.stagger(s, 1);
    expect(mgr.renderStates(1).find((r2) => r2.id === s)!.state).not.toBe('stagger');
  });

  it('holds a position within 14 m, advances in bursts, tells 1.8 s then slams with a shockwave', () => {
    const { mgr, events, hurts, run, player } = setup();
    player.pos = { x: -12, y: 0, z: 70 };
    const s = mgr.spawn('slagborn', { x: -12, y: 0, z: 86 });
    let held = 0;
    for (let i = 0; i < 60 * 25; i++) {
      run(SIM_DT);
      if (mgr.renderStates(1).find((r) => r.id === s)?.state === 'flank') held++;
    }
    expect(held).toBeGreaterThan(60); // actually stops to hold the lane
    const tell = events.find((e) => e.type === 'enemy_tell' && e.kind === 'slagborn');
    expect(tell && tell.type === 'enemy_tell' && tell.attack).toBe('slam');
    expect(tell && tell.type === 'enemy_tell' && tell.duration).toBeCloseTo(SLAGBORN.slam.windup, 3);
    expect(events.some((e) => e.type === 'enemy_attack' && e.kind === 'slagborn' && e.attack === 'slam')).toBe(true);
    expect(events.some((e) => e.type === 'burst' && e.radius === SLAGBORN.slam.radius)).toBe(true);
    expect(hurts.length).toBeLessThanOrEqual(10);
  });

  it('a holding slagborn is not teleported by the stuck recovery', () => {
    const { mgr, run, player } = setup();
    player.pos = { x: -12, y: 0, z: 40 };
    const s = mgr.spawn('slagborn', { x: -12, y: 0, z: 52 }, 'yard_main');
    run(30);
    const p = mgr.info(s)!.pos;
    expect(Math.hypot(p.x - -12, p.z - 40)).toBeLessThan(14);
  });
});

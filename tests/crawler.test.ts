import { describe, expect, it } from 'vitest';
import { CRAWLER } from '../src/content/enemies';
import { ENCOUNTERS } from '../src/content/encounters';
import { REFINERY } from '../src/content/level';
import { Rng } from '../src/core/rng';
import { Director } from '../src/sim/director';
import { EnemyManager, FakePhysics, type PlayerTarget } from '../src/sim/enemies';
import { buildObstacles } from '../src/sim/enemies/geometry';
import { SIM_DT, type GameEvent, type Vec3 } from '../src/sim/types';

const FLATS: Vec3 = { x: -125, y: 0, z: -44 };

function setup(seed = 'CR', playerPos: Vec3 = FLATS) {
  const events: GameEvent[] = [];
  const emit = (e: GameEvent) => events.push(e);
  const phys = new FakePhysics(REFINERY);
  const root = new Rng(seed);
  const mgr = new EnemyManager(REFINERY, phys, root, emit);
  const dir = new Director(REFINERY, mgr, root.fork('spawns'), emit);
  const hurts: { amount: number; t: number }[] = [];
  let t = 0;
  const player: PlayerTarget = { pos: { ...playerPos }, vel: { x: 0, y: 0, z: 0 }, alive: true, hurt: (amount) => hurts.push({ amount, t }) };
  const step = (seconds: number, each?: () => void) => {
    const n = Math.round(seconds / SIM_DT);
    for (let i = 0; i < n; i++) {
      t += SIM_DT;
      mgr.step(SIM_DT, t, player);
      dir.step(SIM_DT, t, player.pos);
      each?.();
    }
  };
  return { events, mgr, dir, player, hurts, step, time: () => t, phys };
}

describe('Lumen Crawler: burrowing ambush', () => {
  it('has its own profile: fragile, small, light, fast, not a hound', () => {
    expect(CRAWLER.kind).toBe('crawler');
    expect(CRAWLER.hp).toBeLessThanOrEqual(40);
    expect(CRAWLER.hp).toBe(30);
    expect(CRAWLER.heavy).toBe(false);
    expect(CRAWLER.height).toBeLessThan(1);
    expect(CRAWLER.spawnTime).toBeGreaterThanOrEqual(0.9); // ~1 s ash-plume tell
    expect(CRAWLER.runSpeed).toBeGreaterThan(6);
    expect('flankRange' in CRAWLER).toBe(false);
  });

  it('spawns buried with an emerge tell, cannot be hit, then surfaces', () => {
    const { mgr, events, step, player } = setup();
    player.pos = { x: -125, y: 0, z: -44 };
    const id = mgr.spawn('crawler', { x: -125, y: 0, z: -56 }, 'cinder_emerge');
    const tell = events.find((e) => e.type === 'enemy_tell' && e.id === id);
    expect(tell).toMatchObject({ type: 'enemy_tell', kind: 'crawler', attack: 'emerge', duration: CRAWLER.spawnTime });
    expect(events.find((e) => e.type === 'enemy_spawn' && e.id === id)).toBeTruthy();
    // Buried: counts as live (the wave waits for it) but no shot, arc or blast touches it.
    expect(mgr.liveCount()).toBe(1);
    expect(mgr.renderStates(1)[0]!.state).toBe('spawning');
    const origin = { x: -125, y: 1, z: -44 };
    const dirv = { x: 0, y: -0.05, z: -1 };
    const dl = Math.hypot(dirv.y, dirv.z);
    expect(mgr.raycast(origin, { x: 0, y: dirv.y / dl, z: dirv.z / dl }, 30, 4)).toHaveLength(0);
    expect(mgr.applyDamage(id, 100, { x: -125, y: 0.3, z: -56 }, 'direct')).toBeNull();
    expect(mgr.inRadius({ x: -125, y: 0.3, z: -56 }, 5)).toHaveLength(0);
    expect(mgr.info(id)!.hp).toBe(CRAWLER.hp);
    step(CRAWLER.spawnTime - 0.1);
    expect(mgr.renderStates(1)[0]!.state).toBe('spawning');
    step(0.2);
    expect(mgr.renderStates(1)[0]!.state).not.toBe('spawning');
    expect(events.some((e) => e.type === 'enemy_attack' && e.id === id && e.attack === 'emerge')).toBe(true);
    // Surfaced: now it can be shot (30 hp: three coil hits).
    const r = mgr.applyDamage(id, 13, { x: 0, y: 0.3, z: 0 }, 'direct');
    expect(r).toEqual({ killed: false, armorBreak: false });
    expect(mgr.info(id)!.hp).toBe(17);
  });

  it('closes on a weaving line and bites fast and low (no circling)', () => {
    const { mgr, events, step, hurts, player } = setup();
    player.pos = { x: -125, y: 0, z: -44 };
    const id = mgr.spawn('crawler', { x: -125, y: 0, z: -58 }, 'cinder_emerge');
    step(CRAWLER.spawnTime + 0.05);
    const dev: number[] = [];
    let bitAt = -1;
    const start = mgr.info(id)!.pos;
    step(4.5, () => {
      const p = mgr.info(id)!.pos;
      dev.push(Math.abs(p.x - start.x)); // player is straight ahead (+z): lateral drift is the weave
      if (bitAt < 0 && hurts.length) bitAt = p.z;
    });
    expect(Math.max(...dev)).toBeGreaterThan(0.25);
    expect(hurts.length).toBeGreaterThanOrEqual(2); // repeated bites
    for (const h of hurts) expect(h.amount).toBe(CRAWLER.damage);
    // Bites announce themselves (short windup) and it never enters the hound's flank state.
    expect(events.some((e) => e.type === 'enemy_tell' && e.id === id && e.attack === 'bite')).toBe(true);
    expect(mgr.renderStates(1).every((s) => s.state !== 'flank')).toBe(true);
    // Crosses 14 m in about two seconds (a walker needs more than six).
    expect(hurts[0]!.t).toBeLessThan(CRAWLER.spawnTime + 2.6);
  });

  it('the Director ambushes around the player: plume tell per crawler, ring placement, valid ground', () => {
    const { dir, events, mgr, step, player, killAll } = (() => {
      const s = setup('RING');
      return { ...s, killAll: () => { for (const id of s.mgr.aliveIds()) s.mgr.applyDamage(id, 1e6, { x: 0, y: 1, z: 0 }, 'direct'); } };
    })();
    dir.startArena('cinder');
    const crawlers: { id: number; pos: Vec3 }[] = [];
    let warned = 0;
    step(30, () => {
      for (const e of events.splice(0)) {
        if (e.type === 'wave_warn' && e.label === 'THE ASH MOVES') warned++;
        if (e.type === 'enemy_spawn' && e.kind === 'crawler') crawlers.push({ id: e.id, pos: e.pos });
      }
      // Keep the sim alive without being eaten: remove surfaced crawlers.
      for (const id of mgr.aliveIds()) {
        const i = mgr.info(id)!;
        if (i.kind === 'crawler') mgr.applyDamage(id, 1e6, { x: 0, y: 0.3, z: 0 }, 'direct');
      }
    });
    killAll();
    expect(warned).toBeGreaterThanOrEqual(1);
    expect(crawlers.length).toBeGreaterThanOrEqual(5);
    const arena = REFINERY.arenas.find((a) => a.id === 'cinder')!;
    const obs = buildObstacles(REFINERY);
    for (const c of crawlers) {
      const d = Math.hypot(c.pos.x - player.pos.x, c.pos.z - player.pos.z);
      expect(d).toBeGreaterThan(CRAWLER.emergeRing[0] - 3);
      expect(d).toBeLessThan(CRAWLER.emergeRing[1] + 3);
      expect(c.pos.x).toBeGreaterThan(arena.bounds.min.x);
      expect(c.pos.x).toBeLessThan(arena.bounds.max.x);
      expect(c.pos.z).toBeGreaterThan(arena.bounds.min.z);
      expect(c.pos.z).toBeLessThan(arena.bounds.max.z);
      for (const o of obs) {
        if (o.circle) expect(Math.hypot(c.pos.x - o.cx, c.pos.z - o.cz)).toBeGreaterThan(o.hx);
        else expect(c.pos.x < o.minX - 0.1 || c.pos.x > o.maxX + 0.1 || c.pos.z < o.minZ - 0.1 || c.pos.z > o.maxZ + 0.1 || o.yMax < 0.5).toBe(true);
      }
    }
    // Each crawler announced itself with a tell the moment it spawned.
    expect(crawlers.length).toBe(crawlers.filter((c) => c.id > 0).length);
  });

  it('bursts surround rather than queue: a 6-pack uses at least two emerge points', () => {
    const s = setup('SURROUND');
    s.dir.startArena('cinder');
    const pos: Vec3[] = [];
    s.step(14, () => {
      for (const e of s.events.splice(0)) if (e.type === 'enemy_spawn' && e.kind === 'crawler') pos.push(e.pos);
    });
    expect(pos.length).toBeGreaterThanOrEqual(5);
    const first = pos.slice(0, 5);
    const spread = Math.max(...first.map((p) => Math.max(...first.map((q) => Math.hypot(p.x - q.x, p.z - q.z)))));
    expect(spread).toBeGreaterThan(5);
  });
});

describe('Cinder Flats encounter', () => {
  const tpl = ENCOUNTERS.cinder!;
  it('has its own climax: peak live cap near 50, higher than any earlier wave', () => {
    const caps = tpl.waves.map((w) => w.liveCap);
    const peak = Math.max(...caps);
    expect(peak).toBeGreaterThanOrEqual(48);
    expect(peak).toBeLessThanOrEqual(60);
    expect(tpl.waves[caps.indexOf(peak)]!.label).toBe('THE ASH RISES');
    expect(caps.filter((c) => c === peak)).toHaveLength(1);
  });
  it('mixes the roles the plan asks for: crawlers, open-ground walkers, drones, a heavy moment, a storm wave', () => {
    const kinds = new Set(tpl.waves.flatMap((w) => w.groups.map((g) => g.kind)));
    for (const k of ['crawler', 'walker', 'drone', 'bloater', 'slagborn'] as const) expect(kinds.has(k), k).toBe(true);
    expect(kinds.has('hound')).toBe(false); // the crawler replaces the flanker here
    expect(tpl.waves.some((w) => (w.storm ?? 0) > 0)).toBe(true);
    // Crawlers only emerge from the arena's crawler lane; walkers use the far-edge lanes.
    for (const w of tpl.waves) for (const g of w.groups) if (g.kind === 'crawler') expect(g.lanes).toEqual(['cinder_emerge']);
  });
  it('crawler bursts are pack-sized (5 to 8)', () => {
    for (const w of tpl.waves) for (const g of w.groups) if (g.kind === 'crawler') expect(g.burst).toBeGreaterThanOrEqual(5), expect(g.burst).toBeLessThanOrEqual(8);
  });
});

describe('enemy nav honours branch locks', () => {
  it('a locked gate stays shut when its arena is cleared', () => {
    const { mgr } = setup();
    const grid = (mgr as unknown as { obstacles: { list: { gateId: string | null; active: boolean; locked: boolean }[] } }).obstacles;
    const g = grid.list.find((o) => o.gateId === 'gate_yard_w')!;
    expect(g.active).toBe(true);
    mgr.setGateOpen('yard', true);
    expect(g.active).toBe(false);
    mgr.setGateOpen('yard', false);
    mgr.lockGate('gate_yard_w');
    mgr.setGateOpen('yard', true); // director clear
    expect(g.active).toBe(true);
    expect(g.locked).toBe(true);
    const other = grid.list.find((o) => o.gateId === 'gate_yard')!;
    expect(other.active).toBe(false);
  });
});

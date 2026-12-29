import { describe, expect, it } from 'vitest';
import { WeaponSystem, NO_WEAPON_INPUT, type WeaponInput } from '../src/sim/weapons';
import { CardRuntime, CardState, computeWeaponStats, previewLines, getCard, applyDebugLoadout } from '../src/sim/cards';
import { FakeWorld } from '../src/sim/cards/fakeWorld';
import { AMMO_OF, WEAPONS, ammoConversion } from '../src/content/weapons';
import { REFINERY } from '../src/content/level';
import { Rng } from '../src/core/rng';
import { SIM_DT, type GameEvent, type MainWeaponId, type RayEnemyHit, type Vec3 } from '../src/sim/types';
import type { PhysicsQueries } from '../src/physics/types';

/** A floor at y = 0 and, optionally, a wall facing +Z at z = -wallZ. */
function geometry(wallZ?: number): PhysicsQueries {
  return {
    raycast: (o, d, max) => {
      const hits: { dist: number; point: Vec3; normal: Vec3 }[] = [];
      const at = (t: number, normal: Vec3) => {
        if (t >= 0 && t <= max) hits.push({ dist: t, point: { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t }, normal });
      };
      if (d.y < -1e-6) at(o.y / -d.y, { x: 0, y: 1, z: 0 });
      if (wallZ !== undefined && d.z < -1e-6) at((o.z + wallZ) / -d.z, { x: 0, y: 0, z: 1 });
      return hits.sort((a, b) => a.dist - b.dist)[0] ?? null;
    },
    lineOfSight: () => true,
    groundHeight: () => 0,
  };
}

function rig(weapon: MainWeaponId, cards: string[] = [], wallZ?: number) {
  const world = new FakeWorld();
  const events: GameEvent[] = [];
  const state = new CardState([weapon]);
  for (const id of cards) state.add(id);
  const stats = (w: keyof typeof WEAPONS) => computeWeaponStats(WEAPONS[w], state);
  const raycast = (o: Vec3, d: Vec3, max: number, maxHits: number): RayEnemyHit[] => {
    const hits: RayEnemyHit[] = [];
    for (const e of world.enemies.values()) {
      if (!e.alive) continue;
      const v = { x: e.center.x - o.x, y: e.center.y - o.y, z: e.center.z - o.z };
      const along = v.x * d.x + v.y * d.y + v.z * d.z;
      const off = Math.hypot(v.x - d.x * along, v.y - d.y * along, v.z - d.z * along);
      if (along < 0 || along > max || off > 0.5) continue;
      hits.push({ enemy: e.id, dist: along, point: { x: o.x + d.x * along, y: o.y + d.y * along, z: o.z + d.z * along } });
    }
    return hits.sort((a, b) => a.dist - b.dist).slice(0, maxHits);
  };
  const ws: WeaponSystem = new WeaponSystem(
    { phys: geometry(wallZ), enemies: { raycast }, cards: new CardRuntime(state, stats), stats, world: () => world, rng: new Rng('r'), emit: (e) => events.push(e) },
    weapon,
  );
  world.emit = (e) => events.push(e);
  let time = 0;
  const tick = (input: Partial<WeaponInput> = {}, n = 1) => {
    for (let i = 0; i < n; i++) {
      time += SIM_DT;
      world.time = time;
      ws.step(SIM_DT, { ...NO_WEAPON_INPUT, ...input }, { eye: { x: 0, y: 1, z: 0 }, yaw: 0, pitch: 0, time });
    }
  };
  const pull = () => tick({ fireHeld: true, firePressed: true });
  const secs = (s: number) => Math.round(s / SIM_DT);
  const tough = (id: number, x: number, z: number, heavy = false) => world.add(id, x, z, { hp: 5000, maxHp: 5000, heavy });
  const hits = (id: number) => world.damageLog.filter((d) => d.id === id);
  return { ws, world, events, state, tick, pull, secs, tough, hits };
}


const drive = WEAPONS.undertow_driver;
const flak = WEAPONS.flak_culverin;
type Rig = ReturnType<typeof rig>;
const total = (r: Rig, id: number) => r.hits(id).reduce((a, h) => a + h.amount, 0);
const blasts = (r: Rig) => r.events.filter((e): e is Extract<GameEvent, { type: 'blast' }> => e.type === 'blast');

describe('Undertow Driver', () => {
  /** A target dead ahead with two neighbours off to the sides. */
  const clump = (r: Rig) => {
    r.tough(1, 0, -10);
    r.tough(2, 3, -10);
    r.tough(3, -3, -11);
  };

  it('opens a well on contact, drags and holds light enemies, then collapses once', () => {
    const r = rig('undertow_driver');
    clump(r);
    r.pull();
    expect(r.ws.magazine()).toBe(drive.capacity - 1);
    r.tick({}, r.secs(0.8));
    expect(r.ws.orbs).toHaveLength(0);
    expect(r.ws.wells).toHaveLength(1);
    expect(blasts(r)).toHaveLength(0);
    expect(r.world.pushes.some((p) => p.id === 2)).toBe(true);
    expect(r.world.staggers.some((p) => p.id === 3)).toBe(true);
    r.tick({}, r.secs(1.6));
    expect(r.ws.wells).toHaveLength(0);
    expect(blasts(r)).toHaveLength(1);
    const ticks = Math.floor(drive.vortex!.seconds / drive.vortex!.tick) * drive.vortex!.tickDamage;
    for (const id of [1, 2, 3]) expect(total(r, id)).toBeCloseTo(ticks + drive.damage, 5);
  });

  it('cannot move anything heavy, and opens at its range limit when it meets nothing', () => {
    const r = rig('undertow_driver');
    r.tough(1, 0, -10, true);
    r.pull();
    r.tick({}, r.secs(1));
    expect(r.world.pushes).toHaveLength(0);
    expect(r.world.staggers).toHaveLength(0);
    const open = rig('undertow_driver');
    open.pull();
    open.tick({}, open.secs(1.4));
    expect(open.ws.wells[0]!.pos.z).toBeLessThan(-drive.vortex!.range + 1.5);
  });

  it('Deep Well holds longer and wider; Crush Depth grows with the bodies caught', () => {
    const r = rig('undertow_driver', ['undertow_covenant', 'deep_well', 'crush_depth']);
    clump(r);
    r.pull();
    r.tick({}, r.secs(1));
    expect(r.ws.wells[0]!.radius).toBeCloseTo(drive.vortex!.radius + 1.5);
    r.tick({}, r.secs(1.2));
    expect(r.ws.wells).toHaveLength(1);
    r.tick({}, r.secs(1.2));
    expect(r.ws.wells).toHaveLength(0);
    expect(r.hits(1).at(-1)!.amount).toBeCloseTo(drive.damage * 1.1 * 1.3, 4);
  });
});

describe('Flak Culverin', () => {
  it('bursts on the target under the crosshair, with falloff to its neighbours', () => {
    const r = rig('flak_culverin');
    r.tough(1, 0, -20);
    r.tough(2, 2.6, -20);
    r.pull();
    r.tick({}, r.secs(1));
    expect(blasts(r)).toHaveLength(1);
    expect(total(r, 1)).toBeGreaterThan(flak.damage * 0.8);
    expect(total(r, 2)).toBeGreaterThan(0);
    expect(total(r, 2)).toBeLessThan(total(r, 1));
  });

  it('trips beside an enemy it would have missed and hits fliers twice as hard', () => {
    const near = rig('flak_culverin');
    near.tough(1, 1.6, -15);
    near.pull();
    near.tick({}, near.secs(1.2));
    expect(blasts(near)).toHaveLength(1);
    expect(blasts(near)[0]!.pos.z).toBeCloseTo(-15, 0);
    const air = rig('flak_culverin');
    air.tough(1, 1.6, -15);
    air.world.enemies.get(1)!.kind = 'drone';
    air.pull();
    air.tick({}, air.secs(1.2));
    expect(total(air, 1)).toBeCloseTo(total(near, 1) * flak.flak!.airMul, 4);
  });

  it('bursts on a wall', () => {
    const r = rig('flak_culverin', [], 12);
    r.pull();
    r.tick({}, r.secs(1));
    expect(blasts(r)).toHaveLength(1);
    expect(blasts(r)[0]!.pos.z).toBeGreaterThan(-12.1);
  });

  it('Proximity Net widens fuse and burst; Aftershock repeats every burst at half', () => {
    const r = rig('flak_culverin', ['flak_covenant', 'proximity_net', 'aftershock']);
    r.tough(1, 2.9, -15);
    r.pull();
    r.tick({}, r.secs(1.2));
    expect(blasts(r)).toHaveLength(2);
    expect(blasts(r)[0]!.radius).toBeCloseTo(flak.flak!.radius + 1.2);
    const [first, second] = r.hits(1);
    expect(second!.amount).toBeCloseTo(first!.amount * 0.5, 4);
  });
});

describe('new racks', () => {
  it('offers a second yard rack and one on the approach, with their own ammo and card text', () => {
    const at = (w: string) => REFINERY.racks!.find((k) => k.weapon === w)!.arena;
    expect(at('flak_culverin')).toBe('yard');
    expect(at('undertow_driver')).toBe('approach');
    expect(ammoConversion('coil_cells', AMMO_OF.flak_culverin)).toBeGreaterThan(0);
    for (const id of ['undertow_covenant', 'deep_well', 'crush_depth', 'flak_covenant', 'proximity_net', 'aftershock']) {
      expect(getCard(id), id).toBeDefined();
      expect(getCard(id)!.text, id).not.toContain('undefined');
    }
    for (const key of ['undertow-deep', 'flak-net']) {
      const s = new CardState();
      applyDebugLoadout(s, key);
      expect(s.pact).toBeTruthy();
    }
    expect(previewLines(getCard('alloy_windings')!, new CardState(['coil_carbine', 'flak_culverin'])).some((l) => l.startsWith('Flak: Damage'))).toBe(true);
  });
});

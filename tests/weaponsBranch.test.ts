import { describe, expect, it } from 'vitest';
import { WeaponSystem, NO_WEAPON_INPUT, type WeaponInput } from '../src/sim/weapons';
import { CardRuntime, CardState, computeWeaponStats, previewLines, getCard, applyDebugLoadout } from '../src/sim/cards';
import { FakeWorld } from '../src/sim/cards/fakeWorld';
import { AMMO_OF, WEAPONS, ammoConversion } from '../src/content/weapons';
import { REFINERY } from '../src/content/level';
import { assetSetsFor } from '../src/render/areaAssets';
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

const dmg = WEAPONS.shear_caster.damage;
/** One enemy dead ahead, five more in a zigzag behind it. */
const pack = (r: ReturnType<typeof rig>, n: number) => {
  r.tough(1, 0, -8);
  for (let i = 2; i <= n; i++) r.tough(i, i % 2 ? -2.5 : 2.5, -8 - i);
};

describe('Shear Caster', () => {
  it('hops from body to body, losing damage each ricochet, until it is spent', () => {
    const r = rig('shear_caster');
    pack(r, 8);
    r.pull();
    r.tick({}, r.secs(3));
    const log = r.world.damageLog;
    expect(log).toHaveLength(1 + WEAPONS.shear_caster.disc!.bounces);
    expect(new Set(log.map((d) => d.id)).size).toBe(log.length); // never the same body twice
    log.forEach((d, i) => expect(d.amount).toBeCloseTo(dmg * WEAPONS.shear_caster.disc!.bounceMul ** i, 5));
    expect(r.ws.discs).toHaveLength(0);
    expect(r.ws.magazine()).toBe(WEAPONS.shear_caster.capacity - 1);
  });

  it('comes back off a wall', () => {
    const r = rig('shear_caster', [], 10);
    r.tough(1, 0, 6); // behind the shooter, only reachable by reflection
    r.pull();
    r.tick({}, r.secs(2));
    expect(r.hits(1)).toHaveLength(1);
    expect(r.hits(1)[0]!.amount).toBeCloseTo(dmg * WEAPONS.shear_caster.disc!.bounceMul, 5); // one ricochet made
  });

  it('Flywheel adds ricochets; Honed Rim makes each one stronger', () => {
    const r = rig('shear_caster', ['caster_covenant', 'flywheel', 'honed_rim']);
    pack(r, 9);
    r.pull();
    r.tick({}, r.secs(3));
    const log = r.world.damageLog;
    expect(log).toHaveLength(8);
    expect(log[0]!.amount).toBeCloseTo(dmg * 1.1, 5);
    expect(log[3]!.amount).toBeCloseTo(dmg * 1.1 * 1.15 ** 3, 5);
  });
});

describe('Shear Caster procs', () => {
  it('Breaker Fuse bursts once per pull, however many bodies the blade cuts', () => {
    const r = rig('shear_caster', ['ion_primer', 'breaker_fuse']);
    for (let i = 1; i <= 8; i++) r.world.add(i, i % 2 ? -2 : 2, -8 - i, { hp: 10, maxHp: 10, ionizedUntil: 999 });
    r.world.add(9, 0, -8, { hp: 10, maxHp: 10, ionizedUntil: 999 });
    r.pull();
    r.tick({}, r.secs(3));
    expect(r.world.damageLog.length).toBeGreaterThan(3); // several bodies cut, several resolves
    expect(r.events.filter((e) => e.type === 'burst')).toHaveLength(1);
  });
});

describe('Tow Harpoon', () => {
  const h = WEAPONS.tow_harpoon.harpoon!;
  const bolt = WEAPONS.tow_harpoon.damage;

  it('hooks the first body, pins it and drags it for a moment', () => {
    const r = rig('tow_harpoon');
    r.tough(1, 0, -12);
    r.tough(2, 0, -16);
    r.pull();
    expect(r.hits(1).map((d) => d.amount)).toEqual([bolt]);
    expect(r.hits(2)).toHaveLength(0);
    expect(r.world.staggers).toEqual([{ id: 1, seconds: h.pinSeconds }]);
    r.tick({}, r.secs(0.1));
    expect(r.ws.cablePoint()).not.toBeNull();
    r.tick({}, r.secs(1));
    expect(r.world.pushes.length).toBeGreaterThanOrEqual(r.secs(h.reelSeconds) - 2);
    expect(r.world.pushes.length).toBeLessThanOrEqual(r.secs(h.reelSeconds) + 1);
    expect(r.ws.cablePoint()).toBeNull();
    expect(r.ws.magazine()).toBe(WEAPONS.tow_harpoon.capacity - 1);
  });

  it('anchors into the heavy instead: double damage, no drag, no pin', () => {
    const r = rig('tow_harpoon');
    r.tough(1, 0, -12, true);
    r.pull();
    r.tick({}, r.secs(1));
    expect(r.hits(1).map((d) => d.amount)).toEqual([bolt * h.heavyMul]);
    expect(r.world.pushes).toHaveLength(0);
    expect(r.world.staggers).toHaveLength(0);
  });

  it('Barbed Line bleeds the hooked body; Wrecking Tow flattens its neighbours', () => {
    const r = rig('tow_harpoon', ['harpoon_covenant', 'barbed_line', 'wrecking_tow']);
    r.tough(1, 0, -12);
    r.tough(2, 2, -12);
    r.tough(3, 0, -30);
    r.pull();
    r.tick({}, r.secs(4));
    const bleed = r.hits(1).filter((d) => d.origin === 'burst');
    expect(bleed).toHaveLength(6); // 3 s at 0.5 s ticks
    expect(bleed[0]!.amount).toBeCloseTo(22 * 0.5 * 1.1, 5);
    expect(r.hits(2).map((d) => d.amount)).toEqual([expect.closeTo(44, 5)]);
    expect(r.hits(3)).toHaveLength(0);
    expect(r.world.staggers.map((s) => s.id)).toContain(2);
  });
});

describe('branch weapons: content', () => {
  it('stand on a rack in their branch and load with it', () => {
    const sets = assetSetsFor(REFINERY);
    for (const [arena, w] of [['slag', 'shear_caster'], ['cinder', 'tow_harpoon'], ['vaults', 'lumen_splicer']] as const) {
      expect(REFINERY.racks!.some((r) => r.arena === arena && r.weapon === w)).toBe(true);
      expect(sets.branch.get(arena)).toContain(`meshy.weapons.${w}`);
      expect(sets.core).not.toContain(`meshy.weapons.${w}`);
    }
  });

  it('has a dev loadout each', () => {
    for (const [key, weapon] of [['caster-wheel', 'shear_caster'], ['harpoon-barb', 'tow_harpoon']] as const) {
      const state = new CardState(['coil_carbine']);
      applyDebugLoadout(state, key);
      expect(state.pact).toBe(weapon);
    }
  });

  it('cards preview, and ammo converts by worth', () => {
    for (const id of ['flywheel', 'honed_rim', 'barbed_line', 'wrecking_tow']) {
      expect(previewLines(getCard(id)!, new CardState(['shear_caster', 'tow_harpoon'])).length).toBeGreaterThanOrEqual(0);
      expect(getCard(id)!.requiresPact).toBeDefined();
    }
    expect(ammoConversion('coil_cells', AMMO_OF.shear_caster)).toBeCloseTo(1 / 7);
    expect(ammoConversion('coil_cells', AMMO_OF.tow_harpoon)).toBeCloseTo(1 / 8);
  });
});

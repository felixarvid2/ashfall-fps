import { afterEach, describe, expect, it } from 'vitest';
import { WeaponSystem, NO_WEAPON_INPUT, type WeaponInput, type WeaponView } from '../src/sim/weapons';
import { CardRuntime, CardState, DraftSystem, applyDebugLoadout, computeWeaponStats, previewLines, getCard } from '../src/sim/cards';
import { FakeWorld } from '../src/sim/cards/fakeWorld';
import { MAIN_WEAPONS, RACK_WEAPONS, WEAPONS, ammoConversion, AMMO_OF } from '../src/content/weapons';
import { Rng } from '../src/core/rng';
import { SIM_DT, type GameEvent, type MainWeaponId, type RayEnemyHit, type Vec3 } from '../src/sim/types';
import type { PhysicsQueries } from '../src/physics/types';
import { REFINERY } from '../src/content/level';
import { Run } from '../src/game/run';
import { DEFAULT_FACTORIES } from '../src/game/factories';
import { Bot } from '../src/game/bot';
import type { InputSample } from '../src/input/input';

/** A floor at y = 0 and nothing else. */
const floor: PhysicsQueries = {
  raycast: (o, d, max) => {
    if (d.y >= -1e-6) return null;
    const t = o.y / -d.y;
    return t >= 0 && t <= max ? { dist: t, point: { x: o.x + d.x * t, y: 0, z: o.z + d.z * t }, normal: { x: 0, y: 1, z: 0 } } : null;
  },
  lineOfSight: () => true,
  groundHeight: () => 0,
};

/** A weapon system wired to the real card runtime over an in-memory world; the eye looks down -Z. */
function rig(weapon: MainWeaponId, cards: string[] = []) {
  const world = new FakeWorld();
  const events: GameEvent[] = [];
  const state = new CardState([weapon]);
  for (const id of cards) state.add(id);
  const stats = (w: keyof typeof WEAPONS) => computeWeaponStats(WEAPONS[w], state);
  const runtime = new CardRuntime(state, stats);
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
    { phys: floor, enemies: { raycast }, cards: runtime, stats, world: () => world, rng: new Rng('r'), emit: (e) => events.push(e) },
    weapon,
  );
  world.emit = (e) => events.push(e);
  let time = 0;
  const view: WeaponView = { eye: { x: 0, y: 1, z: 0 }, yaw: 0, pitch: 0, time: 0 };
  const tick = (input: Partial<WeaponInput> = {}, n = 1) => {
    for (let i = 0; i < n; i++) {
      time += SIM_DT;
      world.time = time;
      ws.step(SIM_DT, { ...NO_WEAPON_INPUT, ...input }, { ...view, time });
    }
  };
  const secs = (s: number) => Math.round(s / SIM_DT);
  const dealt = (id: number) => world.damageLog.filter((d) => d.id === id).reduce((a, d) => a + d.amount, 0);
  const of = (type: GameEvent['type']) => events.filter((e) => e.type === type);
  return { ws, world, events, state, runtime, view, tick, secs, dealt, of };
}

describe('Rivet Lance', () => {
  const line = (r: ReturnType<typeof rig>, n = 7) => {
    for (let i = 1; i <= n; i++) r.world.add(i, 0, -4 - i * 2, { hp: 1000, maxHp: 1000 });
  };

  it('fires on release only, scales damage and pierce with charge, and recovers', () => {
    const r = rig('rivet_lance');
    line(r);
    r.tick({ fireHeld: true, firePressed: true });
    r.tick({ fireHeld: true }, r.secs(1.5));
    expect(r.world.damageLog).toHaveLength(0); // still held
    expect(r.ws.lanceCharge).toBe(1);
    r.tick();
    expect(r.ws.magazine()).toBe(WEAPONS.rivet_lance.capacity - 1);
    expect(r.world.damageLog.map((d) => d.id)).toEqual([1, 2, 3, 4, 5, 6]); // itself plus 5 pierced
    expect(r.dealt(1)).toBeCloseTo(150, 5);
    expect(r.dealt(6)).toBeCloseTo(150, 5);
    // Recovery: no new charge for 0.8 s.
    r.tick({ fireHeld: true }, r.secs(0.6));
    expect(r.ws.lanceCharge).toBe(0);
    r.tick({ fireHeld: true }, r.secs(0.4));
    expect(r.ws.lanceCharge).toBeGreaterThan(0);
  });

  it('a quick release is weak and barely pierces; swapping drops the charge', () => {
    const r = rig('rivet_lance');
    line(r);
    r.tick({ fireHeld: true }, r.secs(0.15));
    r.tick();
    expect(r.dealt(1)).toBeGreaterThan(150 * 0.3);
    expect(r.dealt(1)).toBeLessThan(150 * 0.55);
    expect(r.world.damageLog.map((d) => d.id)).toEqual([1, 2]);
    r.tick({}, r.secs(1));
    r.ws.takeMain('coil_carbine');
    r.tick({ fireHeld: true }, r.secs(0.3));
    r.tick({ fireHeld: true, slot2: true });
    r.tick({}, r.secs(1));
    expect(r.ws.magazine('rivet_lance')).toBe(WEAPONS.rivet_lance.capacity - 1);
  });

  it('Line Breaker ramps along the line; Recoil Recapture pays a full-charge kill', () => {
    const r = rig('rivet_lance', ['lance_covenant', 'line_breaker', 'recoil_recapture']);
    r.world.add(1, 0, -6, { hp: 1, maxHp: 1 });
    for (let i = 2; i <= 6; i++) r.world.add(i, 0, -6 - i * 2, { hp: 1000, maxHp: 1000 });
    const reserve = r.ws.reserve();
    r.tick({ fireHeld: true }, r.secs(0.7));
    r.tick();
    const base = 150 * 1.1;
    expect(r.dealt(2)).toBeCloseTo(base * 1.2, 4);
    expect(r.dealt(6)).toBeCloseTo(base * 1.8, 4); // capped at +80%
    expect(r.ws.reserve()).toBe(reserve + 1);
    r.tick({ fireHeld: true }, r.secs(0.4));
    expect(r.ws.lanceCharge).toBeGreaterThan(0); // recovery cut by 60%
  });
});

describe('Induction Array', () => {
  it('sweeps a fan, hitting each target once per pulse, one cell per three pulses', () => {
    const r = rig('induction_array');
    r.world.add(1, 0, -8, { hp: 1e6 });
    r.world.add(2, 0.6, -8, { hp: 1e6 });
    r.tick({ fireHeld: true });
    expect(r.world.damageLog).toHaveLength(2);
    expect(r.world.damageLog.every((d) => d.amount === 9)).toBe(true);
    r.tick({ fireHeld: true }, r.secs(1.8) - 1);
    const pulses = r.of('shot').length;
    expect(WEAPONS.induction_array.capacity - r.ws.magazine()).toBe(Math.floor(pulses / 3));
  });

  it('overheats, locks, and unlocks by cooling; venting dumps heat without ammo and has a cooldown', () => {
    const r = rig('induction_array');
    r.tick({ fireHeld: true }, r.secs(4));
    expect(r.ws.overheated).toBe(true);
    const shots = r.of('shot').length;
    expect(shots).toBeGreaterThanOrEqual(35);
    expect(shots).toBeLessThanOrEqual(37);
    expect(r.of('overheat')).toHaveLength(1);
    r.tick({ fireHeld: true }, r.secs(1));
    expect(r.of('shot')).toHaveLength(shots);
    r.tick({}, r.secs(2));
    expect(r.ws.overheated).toBe(false);
    r.tick({ fireHeld: true }, r.secs(1));
    const mag = r.ws.magazine();
    const heat = r.ws.heat;
    r.tick({ reload: true });
    expect(r.ws.ventProgress).not.toBeNull();
    r.tick({ fireHeld: true }, r.secs(0.5));
    expect(r.ws.heat).toBeLessThan(heat);
    r.tick({}, r.secs(0.4));
    expect(r.ws.heat).toBe(0);
    expect(r.ws.magazine()).toBe(mag);
    expect(r.ws.canVent()).toBe(false); // cooling down
    r.tick({ fireHeld: true }, r.secs(1));
    r.tick({ reload: true });
    expect(r.ws.ventProgress).toBeNull();
    expect(r.ws.reloading).toBe(true); // R reloads when it cannot vent
  });

  it('swapping out of a vent does not skip its cooldown', () => {
    const r = rig('induction_array');
    r.ws.takeMain('coil_carbine');
    r.tick({ fireHeld: true }, r.secs(2));
    r.tick({ reload: true });
    r.tick({}, r.secs(0.6));
    r.tick({ slot2: true });
    r.tick({}, r.secs(0.5));
    r.tick({ slot1: true });
    r.tick({ fireHeld: true }, r.secs(1.5));
    expect(r.ws.heat).toBeGreaterThan(0.15);
    expect(r.ws.canVent()).toBe(false);
  });

  it('heat per pulse does not depend on damage cards', () => {
    const a = rig('induction_array');
    const b = rig('induction_array', ['alloy_windings', 'alloy_windings']);
    a.tick({ fireHeld: true }, a.secs(1));
    b.tick({ fireHeld: true }, b.secs(1));
    expect(b.ws.heat).toBeCloseTo(a.ws.heat, 9);
  });

  it('White Hot boosts hot pulses; Purge Coil blasts on vent, scaled by heat and capped', () => {
    const r = rig('induction_array', ['array_covenant', 'white_hot', 'purge_coil']);
    r.world.add(1, 0, -8, { hp: 1e6 });
    for (let i = 2; i <= 10; i++) r.world.add(i, 2, -i * 0.3, { hp: 1e6 });
    r.tick({ fireHeld: true }, r.secs(2.5));
    const amounts = r.world.damageLog.filter((d) => d.id === 1).map((d) => d.amount);
    expect(amounts[0]).toBeCloseTo(9.9, 5);
    expect(amounts[amounts.length - 1]).toBeCloseTo(9.9 * 1.35, 5);
    const heat = r.ws.heat;
    r.world.damageLog.length = 0;
    r.tick({ reload: true });
    r.tick({}, r.secs(1));
    const blast = r.world.damageLog.filter((d) => d.origin === 'burst');
    expect(blast).toHaveLength(6);
    expect(blast[0]!.amount).toBeCloseTo(110 * heat * 1.1, 4);
  });
});

describe('Furnace Lobber', () => {
  /** Aimed down so the canister lands a few metres out. */
  const launch = (r: ReturnType<typeof rig>) => {
    r.view.pitch = -0.22;
    r.tick({ fireHeld: true, firePressed: true });
    r.view.pitch = 0;
  };
  const untilBlast = (r: ReturnType<typeof rig>) => {
    for (let i = 0; i < 600 && r.of('blast').length === 0; i++) r.tick();
    const e = r.of('blast')[0]!;
    return (e as Extract<GameEvent, { type: 'blast' }>).pos;
  };

  it('arcs, lights its fuse on landing and explodes with falloff; no damage before', () => {
    const r = rig('furnace_lobber');
    launch(r);
    expect(r.ws.magazine()).toBe(WEAPONS.furnace_lobber.capacity - 1);
    let landed = -1;
    for (let i = 0; i < 200 && landed < 0; i++) {
      r.tick();
      if (r.ws.canisters[0]?.fuse != null) landed = i;
    }
    expect(landed).toBeGreaterThan(5);
    const at = { ...r.ws.canisters[0]!.pos };
    r.world.add(1, at.x, at.z, { hp: 1000, center: { x: at.x, y: 0.35, z: at.z } });
    r.world.add(2, at.x, at.z - 3.5, { hp: 1000, center: { x: at.x, y: 0.35, z: at.z - 3.5 } });
    r.world.add(3, at.x, at.z - 9, { hp: 1000 });
    expect(r.world.damageLog).toHaveLength(0);
    r.tick({}, r.secs(0.5));
    expect(r.of('blast')).toHaveLength(0); // fuse 0.6 s
    r.tick({}, r.secs(0.2));
    expect(r.of('blast')).toHaveLength(1);
    expect(r.dealt(1)).toBeGreaterThan(125);
    expect(r.dealt(2)).toBeLessThan(r.dealt(1) * 0.65);
    expect(r.dealt(2)).toBeGreaterThan(140 * 0.35 - 1);
    expect(r.dealt(3)).toBe(0);
  });

  it('caps a blast at eight targets and respects line of sight', () => {
    const r = rig('furnace_lobber');
    launch(r);
    for (let i = 0; i < 200 && r.ws.canisters[0]?.fuse == null; i++) r.tick();
    const at = r.ws.canisters[0]!.pos;
    for (let i = 1; i <= 12; i++) r.world.add(i, at.x + i * 0.15, at.z, { hp: 1000 });
    r.world.lineOfSight = (_a, b) => b.x > at.x + 0.2; // the first one is behind cover
    untilBlast(r);
    const ids = r.world.damageLog.map((d) => d.id);
    expect(ids).toHaveLength(8);
    expect(ids).not.toContain(1);
  });

  it('Tar Jacket sticks to the enemy it strikes; Afterburn leaves a ticking pool', () => {
    const r = rig('furnace_lobber', ['lobber_covenant', 'tar_jacket', 'afterburn']);
    const foe = r.world.add(1, 0, -5, { hp: 1e6 });
    r.tick({ fireHeld: true, firePressed: true });
    for (let i = 0; i < 60 && r.ws.canisters[0]?.stuck == null; i++) r.tick();
    expect(r.ws.canisters[0]!.stuck).toBe(1);
    foe.center = { x: 4, y: 1, z: -9 }; // it runs; the canister goes with it
    const at = untilBlast(r);
    expect(at.x).toBeGreaterThan(3);
    expect(r.dealt(1)).toBeCloseTo(140 * 1.1, 4);
    const before = r.dealt(1);
    r.tick({}, r.secs(3.1));
    expect(r.dealt(1) - before).toBeCloseTo(24 * 3 * 1.1, 4);
    expect(r.ws.pools).toHaveLength(0);
  });
});

describe('Lumen Splicer', () => {
  const chain = (r: ReturnType<typeof rig>, n: number) => {
    for (let i = 1; i <= n; i++) r.world.add(i, (i - 1) * 2, -6, { hp: 1e6 });
  };

  it('latches the aimed target, chains up to three, ticks and drains only while linked', () => {
    const r = rig('lumen_splicer');
    r.tick({ fireHeld: true }, r.secs(0.5));
    expect(r.ws.magazine()).toBe(100); // nothing in reach: nothing spent
    chain(r, 6);
    r.tick({ fireHeld: true }, r.secs(1));
    expect(r.ws.linkCount).toBe(3);
    expect(r.ws.tetherPoints()).toHaveLength(3);
    const ticks = r.of('shot').length;
    expect(ticks).toBeGreaterThanOrEqual(10);
    expect(ticks).toBeLessThanOrEqual(11);
    expect(100 - r.ws.magazine()).toBe(ticks);
    expect(r.dealt(1)).toBeCloseTo(6 * ticks, 5);
    expect(r.dealt(2)).toBeCloseTo(6 * 0.7 * ticks, 5);
    expect(r.dealt(4)).toBe(0);
    r.tick();
    expect(r.ws.linkCount).toBe(0); // released
  });

  it('respects range and line of sight; Branching Graft adds two links', () => {
    const r = rig('lumen_splicer', ['splicer_covenant', 'branching_graft']);
    r.world.add(9, 0, -14, { hp: 1e6 });
    r.tick({ fireHeld: true });
    expect(r.ws.linkCount).toBe(0); // out of range
    chain(r, 7);
    r.tick({ fireHeld: true }, r.secs(0.2));
    expect(r.ws.linkCount).toBe(5);
    r.world.lineOfSight = () => false;
    r.tick({ fireHeld: true }, r.secs(0.2));
    expect(r.ws.linkCount).toBe(0);
  });

  it('recharges from reserve when idle; Siphon Graft refills on a tether kill', () => {
    const r = rig('lumen_splicer', ['splicer_covenant', 'siphon_graft']);
    r.world.add(1, 0, -6, { hp: 1e6 });
    r.tick({ fireHeld: true }, r.secs(4));
    const low = r.ws.magazine();
    const reserve = r.ws.reserve();
    expect(low).toBeLessThan(65);
    r.tick({}, r.secs(0.7));
    expect(r.ws.magazine()).toBe(low); // delay
    r.tick({}, r.secs(1));
    expect(r.ws.magazine()).toBeGreaterThan(low + 8);
    expect(reserve - r.ws.reserve()).toBe(r.ws.magazine() - low);
    const mag = r.ws.magazine();
    r.world.getEnemy(1)!.hp = 1;
    r.tick({ fireHeld: true });
    // One tick spent, 18 back (the idle recharge may add a unit on the same step).
    expect(r.ws.magazine() - mag).toBeGreaterThanOrEqual(17);
    expect(r.ws.magazine() - mag).toBeLessThanOrEqual(18);
  });
});

describe('racks, pacts and ammo', () => {
  it('a rack weapon fills the empty slot, then replaces the active main and keeps its ammo', () => {
    const { ws, tick, secs } = rig('coil_carbine');
    expect(ws.takeMain('rivet_lance')).toEqual({ dropped: null });
    tick({ slot2: true });
    tick({}, secs(1));
    expect(ws.takeMain('lumen_splicer')).toEqual({ dropped: 'rivet_lance' });
    expect(ws.mains).toEqual(['coil_carbine', 'lumen_splicer']);
    expect(ws.current).toBe('lumen_splicer');
    expect(ws.owns('rivet_lance')).toBe(false);
    (ws as unknown as { st: Record<string, { reserve: number }> }).st.rivet_lance!.reserve = 3;
    tick({}, secs(1));
    expect(ws.takeMain('rivet_lance')).toEqual({ dropped: 'lumen_splicer' });
    expect(ws.reserve()).toBe(3); // no free refill by swapping back and forth
  });

  it('ammo nobody carries feeds the rack weapon; a pact converts every type', () => {
    const { ws } = rig('coil_carbine');
    ws.takeMain('furnace_lobber');
    expect(ws.ammoTarget('coil_cells')).toEqual({ weapon: 'coil_carbine', mul: 1 });
    expect(ws.ammoTarget('arc_charges')).toEqual({ weapon: 'furnace_lobber', mul: ammoConversion('arc_charges', 'heat_canisters') });
    ws.applyPact('furnace_lobber');
    for (const m of MAIN_WEAPONS) {
      const t = ws.ammoTarget(AMMO_OF[m])!;
      expect(t.weapon).toBe('furnace_lobber');
      expect(t.mul).toBeGreaterThan(0);
    }
    expect(ws.pactWeaponConversion()!.salvage).toBe(15);
  });

  it('every rack weapon has a covenant and two upgrades, offered at reward 2 while held', () => {
    for (const w of RACK_WEAPONS) {
      const state = new CardState(['coil_carbine', w]);
      const draft = new DraftSystem(new Rng('p' + w));
      const offer = draft.open(2, { state, salvage: 0, depth: 2 });
      const covenant = offer.options.map((o) => getCard(o.id)).find((c) => c?.pactWeapon === w);
      expect(covenant, w).toBeDefined();
      expect(previewLines(covenant!, state).some((l) => /Damage/.test(l))).toBe(true);
      draft.pick(offer.offerId, offer.options.findIndex((o) => o.id === covenant!.id), { state, salvage: 0, depth: 2 });
      expect(state.equipped).toEqual([w]);
      const next = draft.open(3, { state, salvage: 0, depth: 3 });
      expect(next.options.some((o) => getCard(o.id)?.requiresPact === w)).toBe(true);
    }
  });

  it('a weapon left on a rack is no longer offered its covenant; general cards preview on the new mains', () => {
    const state = new CardState(['coil_carbine', 'arc_scattergun']);
    state.unequip('arc_scattergun');
    state.equip('induction_array');
    const draft = new DraftSystem(new Rng('q'));
    for (let i = 0; i < 20; i++) {
      const offer = draft.open(2, { state, salvage: 0, depth: 2 });
      expect(offer.options.map((o) => o.id)).not.toContain('arc_covenant');
    }
    const lines = previewLines(getCard('alloy_windings')!, state);
    expect(lines.some((l) => l.startsWith('Array: Damage'))).toBe(true);
    expect(previewLines(getCard('quick_swap_coupler')!, state).some((l) => l.includes('Vent'))).toBe(true);
    const splicer = new CardState(['lumen_splicer']);
    expect(previewLines(getCard('quick_swap_coupler')!, splicer)).toEqual(['Recharge 14.0/s → 16.1/s']);
  });

  it('debug loadouts pledge their weapon', () => {
    for (const key of ['lance-breaker', 'array-purge', 'lobber-tar', 'splicer-graft', 'undertow-deep', 'flak-net']) {
      const s = new CardState();
      applyDebugLoadout(s, key);
      expect(s.pact && RACK_WEAPONS.includes(s.pact)).toBeTruthy();
    }
  });
});

const BASE: InputSample = {
  moveX: 0, moveZ: 0, fireHeld: false, firePressed: false, jump: false, dash: false, reload: false,
  slot1: false, slot2: false, backup: false, interactPressed: false, interactHeld: false, yaw: 0, pitch: 0,
};

describe('racks on the real level', () => {
  let live: Run | null = null;
  afterEach(() => {
    live?.dispose();
    live = null;
  });

  it('has one rack per new weapon, standing on open floor, and swaps through it', async () => {
    live = await Run.create({ level: REFINERY, seed: 'RACK-1', starter: 'coil_carbine', skipTo: 'slag' }, DEFAULT_FACTORIES);
    const run = live;
    expect(run.racks.map((r) => r.weapon).sort()).toEqual([...RACK_WEAPONS].sort());
    for (const r of REFINERY.racks!) {
      const y = run.phys.groundHeight(r.pos.x, r.pos.z, r.pos.y + 3);
      expect(Math.abs((y ?? -99) - r.pos.y), r.weapon).toBeLessThan(0.2);
    }
    const i = REFINERY.racks!.findIndex((r) => r.arena === 'slag');
    const at = REFINERY.racks![i]!.pos;
    run.player.pos = { x: at.x + 1, y: at.y, z: at.z };
    run.player.prevPos = { ...run.player.pos };
    run.step(BASE);
    expect(run.interactPrompt).toContain('FURNACE LOBBER');
    const before = [...run.weapons.mains];
    run.step({ ...BASE, interactPressed: true });
    expect(run.weapons.mains).toContain('furnace_lobber');
    expect(run.cards.equipped.sort()).toEqual([...run.weapons.mains].sort());
    expect(run.racks[i]!.weapon).toBe(before.find((m) => !run.weapons.mains.includes(m)) ?? null);
    const kinds = run.renderPickups().map((p) => p.kind);
    expect(kinds).toContain('weapon_rivet_lance');
  });

  it('the yard rack comes early enough for the Array covenant at reward 2 and an upgrade at reward 3', async () => {
    live = await Run.create({ level: REFINERY, seed: 'RACK-3', starter: 'coil_carbine', skipTo: 'slag' }, DEFAULT_FACTORIES);
    const run = live;
    const rack = REFINERY.racks!.find((r) => r.weapon === 'induction_array')!;
    run.player.pos = { x: rack.pos.x, y: rack.pos.y, z: rack.pos.z + 1.5 };
    run.player.prevPos = { ...run.player.pos };
    run.step(BASE);
    run.step({ ...BASE, interactPressed: true });
    expect(run.weapons.mains).toContain('induction_array');
    const open = (reward: number) => {
      (run as unknown as { openDraft(r: number, a: string): void }).openDraft(reward, 'slag');
      return run.draft!.offer;
    };
    const second = open(2);
    const i = second.options.findIndex((o) => o.id === 'array_covenant');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(run.draftPick(second.offerId, i).ok).toBe(true);
    expect(open(3).options.some((o) => getCard(o.id)?.requiresPact === 'induction_array')).toBe(true);
  });

  it.each([
    ['slag', 'furnace_lobber'],
    ['cinder', 'rivet_lance'],
    ['vaults', 'lumen_splicer'],
    ['slag', 'shear_caster'],
    ['cinder', 'tow_harpoon'],
    ['slag', 'flak_culverin'],
    ['slag', 'undertow_driver'],
  ] as const)('the autoplayer takes the %s rack weapon and fights with it', async (branch, weapon) => {
    live = await Run.create({ level: REFINERY, seed: 'AUTOPLAY-1', starter: 'coil_carbine' }, DEFAULT_FACTORIES);
    const run = live;
    const bot = new Bot('none', REFINERY.playerStart.yaw, branch);
    bot.takeRacks = true;
    bot.rackWish = weapon;
    bot.assistOn = true;
    run.start();
    const fired = new Set<string>();
    const carried = new Set<string>();
    while (!run.finished && run.time < 20 * 60) {
      if (run.draft) {
        const d = bot.pickDraft(run.draft.offer);
        if (d.action === 'pick') run.draftPick(run.draft.offer.offerId, d.index);
        else run.draftSkip(run.draft.offer.offerId);
        continue;
      }
      run.step({ ...BASE, ...bot.step(run) });
      for (const e of run.drainEvents()) if (e.type === 'shot') fired.add(e.weapon);
      for (const w of run.weapons.mains) carried.add(w);
    }
    expect(run.outcome).toBe('extracted');
    expect(fired).toContain(weapon);
    // The yard rack comes first; the Vaults rack sits in the entry hall, so the array may be swapped out unfired.
    // Flak stands on the yard's second rack: wishing for it walks past the Array.
    if (weapon === 'flak_culverin') return;
    expect(carried).toContain('induction_array');
    if (branch !== 'vaults') expect(fired).toContain('induction_array');
  }, 240_000);

  it('?give= starts with the weapon in hand', async () => {
    live = await Run.create({ level: REFINERY, seed: 'RACK-2', starter: 'coil_carbine', give: 'lumen_splicer' }, DEFAULT_FACTORIES);
    expect(live.weapons.current).toBe('lumen_splicer');
    expect(live.cards.equipped).toEqual(['coil_carbine', 'lumen_splicer']);
  });
});

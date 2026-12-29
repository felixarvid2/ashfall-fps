import { afterEach, describe, expect, it } from 'vitest';
import { REFINERY } from '../src/content/level';
import { ARENA_REWARD, Run, type RunOptions } from '../src/game/run';
import { DEFAULT_FACTORIES } from '../src/game/factories';
import type { InputSample } from '../src/input/input';

const BASE: InputSample = {
  moveX: 0, moveZ: 0, fireHeld: false, firePressed: false, jump: false, dash: false, reload: false,
  slot1: false, slot2: false, backup: false, interactPressed: false, interactHeld: false, yaw: 0, pitch: 0,
};

let live: Run | null = null;
afterEach(() => {
  live?.dispose();
  live = null;
});
async function make(extra: Partial<RunOptions> = {}): Promise<Run> {
  live = await Run.create({ level: REFINERY, seed: 'BRANCH-1', starter: 'coil_carbine', ...extra }, DEFAULT_FACTORIES);
  return live;
}
const stand = (run: Run, x: number, z: number): void => {
  run.player.pos = { x, y: 0, z };
  run.player.prevPos = { x, y: 0, z };
  run.step(BASE);
};
const gate = (run: Run, id: string) => ({ open: run.phys.isGateOpen(id), locked: run.phys.isGateLocked(id) });

describe('branch fork: Slag Fields, Cinder Flats or Hydroponic Vaults', () => {
  it('has four encounters and rewards 2/3 on every branch', async () => {
    const run = await make();
    expect(run.encountersTotal).toBe(4);
    expect(ARENA_REWARD.cinder).toBe(ARENA_REWARD.slag);
    expect(ARENA_REWARD.cinder).toBe(2);
    expect(ARENA_REWARD.vaults).toBe(2);
  });

  it('clearing the yard opens all three exits and announces the fork', async () => {
    const run = await make();
    expect(gate(run, 'gate_yard').open).toBe(false);
    expect(gate(run, 'gate_yard_w').open).toBe(false);
    run.emit({ type: 'encounter_clear', encounter: 'yard', salvage: 0 });
    expect(gate(run, 'gate_yard')).toEqual({ open: true, locked: false });
    expect(gate(run, 'gate_yard_w')).toEqual({ open: true, locked: false });
    expect(gate(run, 'gate_yard_e')).toEqual({ open: true, locked: false });
    const evs = run.drainEvents();
    const line = evs.find((e) => e.type === 'subtitle');
    expect(line && line.type === 'subtitle' && /north gate.*west gate.*east stair/i.test(line.text)).toBe(true);
    const obj = evs.filter((e) => e.type === 'objective').map((e) => (e.type === 'objective' ? e.text : ''));
    expect(obj.some((t) => /Slag Fields/.test(t) && /Cinder Flats/.test(t) && /Hydroponic Vaults/.test(t))).toBe(true);
  });

  it('entering the Cinder trigger locks the Slag exits for good', async () => {
    const run = await make();
    run.emit({ type: 'encounter_clear', encounter: 'yard', salvage: 0 });
    stand(run, -97, 52); // cinder trigger
    expect(run.director.status.arena).toBe('cinder');
    expect(gate(run, 'gate_yard')).toEqual({ open: false, locked: true });
    expect(gate(run, 'gate_slag').locked).toBe(true);
    expect(gate(run, 'gate_yard_w')).toEqual({ open: true, locked: false }); // the way you came stays open
    // The sibling trigger is dead even if the player somehow stands in it.
    stand(run, 0, -8);
    expect(run.director.status.arena).toBe('cinder');
    // Clearing the Flats opens the Route 7 exit only.
    run.emit({ type: 'encounter_clear', encounter: 'cinder', salvage: 70 });
    expect(gate(run, 'gate_cinder_x').open).toBe(true);
    expect(gate(run, 'gate_yard').open).toBe(false);
    expect(run.caches.find((c) => c.arena.id === 'cinder')!.available).toBe(true);
    expect(run.caches.find((c) => c.arena.id === 'slag')!.available).toBe(false);
  });

  it('entering the Slag trigger locks the west gate and the Route 7 exit', async () => {
    const run = await make();
    run.emit({ type: 'encounter_clear', encounter: 'yard', salvage: 0 });
    stand(run, 0, -8); // slag trigger
    expect(run.director.status.arena).toBe('slag');
    expect(gate(run, 'gate_yard_w')).toEqual({ open: false, locked: true });
    expect(gate(run, 'gate_cinder_x').locked).toBe(true);
    stand(run, -97, 52);
    expect(run.director.status.arena).toBe('slag');
    run.emit({ type: 'encounter_clear', encounter: 'slag', salvage: 70 });
    expect(gate(run, 'gate_slag').open).toBe(true);
    expect(gate(run, 'gate_cinder_x').open).toBe(false);
  });

  it('entering the Vaults trigger locks both other branches', async () => {
    const run = await make();
    run.emit({ type: 'encounter_clear', encounter: 'yard', salvage: 0 });
    stand(run, 110, 43); // vaults trigger
    expect(run.director.status.arena).toBe('vaults');
    for (const id of ['gate_yard', 'gate_yard_w', 'gate_slag', 'gate_cinder_x']) expect(gate(run, id), id).toEqual({ open: false, locked: true });
    expect(gate(run, 'gate_yard_e')).toEqual({ open: true, locked: false });
    run.emit({ type: 'encounter_clear', encounter: 'vaults', salvage: 70 });
    expect(gate(run, 'gate_vault_x').open).toBe(true);
    expect(run.caches.find((c) => c.arena.id === 'vaults')!.available).toBe(true);
    expect(run.encountersTotal).toBe(4);
  });

  it('dev skipTo honours the Vaults', async () => {
    const run = await make({ skipTo: 'vaults' });
    expect(run.player.pos.x).toBeGreaterThan(90);
    expect(run.player.pos.y).toBeCloseTo(0, 1);
    expect(gate(run, 'gate_yard_e').open).toBe(true);
    expect(gate(run, 'gate_yard').locked).toBe(true);
    const late = await make({ skipTo: 'approach', branch: 'vaults' });
    expect(gate(late, 'gate_vault_x').open).toBe(true);
    expect(gate(late, 'gate_cinder_x').locked).toBe(true);
  });

  it('dev skipTo honours the branch', async () => {
    const run = await make({ skipTo: 'cinder' });
    expect(run.player.pos.x).toBeLessThan(-90);
    expect(gate(run, 'gate_yard_w').open).toBe(true);
    expect(gate(run, 'gate_yard').locked).toBe(true);
    expect(gate(run, 'gate_slag').locked).toBe(true);
    expect(gate(run, 'gate_cinder_x').open).toBe(false);
    const late = await make({ skipTo: 'approach', branch: 'cinder' });
    expect(gate(late, 'gate_cinder_x').open).toBe(true);
    expect(gate(late, 'gate_slag').locked).toBe(true);
    expect(gate(late, 'gate_slag').open).toBe(false);
    const late2 = await make({ skipTo: 'relay' });
    expect(gate(late2, 'gate_slag').open).toBe(true);
    expect(gate(late2, 'gate_cinder_x').locked).toBe(true);
    expect(late2.encountersTotal).toBe(4);
  });
});

describe('ash storm gusts', () => {
  it('is 0 outside the Flats, deterministic, and a storm wave reaches full strength', async () => {
    const run = await make({ skipTo: 'cinder' });
    expect(run.storm).toBeGreaterThanOrEqual(0);
    expect(run.storm).toBeLessThanOrEqual(1);
    const inRef = run.storm;
    run.player.pos = { x: 0, y: 0, z: 60 };
    expect(run.storm).toBe(0); // the yard
    run.player.pos = { x: -130, y: 0, z: -40 };
    expect(run.storm).toBe(inRef); // same time, same zone: same number
    // The ASH FRONT wave starts a gust: rises to 1, holds, then decays.
    run.emit({ type: 'wave_start', encounter: 'cinder', wave: 4, total: 7 });
    expect(run.drainEvents().some((e) => e.type === 'subtitle')).toBe(true);
    const samples: number[] = [];
    for (let i = 0; i < 60 * 24; i++) {
      run.step(BASE);
      if (i % 30 === 0) samples.push(run.storm);
    }
    expect(Math.max(...samples)).toBeCloseTo(1, 5);
    expect(samples[samples.length - 1]!).toBeLessThan(0.5);
    for (const v of samples) expect(v).toBeGreaterThanOrEqual(0);
  });
});

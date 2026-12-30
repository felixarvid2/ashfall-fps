import { describe, expect, it } from 'vitest';
import { GUN_PROFILES, glowLevels, stepHeat, stepSoot } from '../src/render/gunHeat';
import type { ViewmodelState } from '../src/render/types';
import { WEAPONS } from '../src/content/weapons';

const vm = (o: Partial<ViewmodelState>): ViewmodelState => ({ weapon: 'coil_carbine', raise: 1, reload: null, kick: 0, sinceShot: 9, speed: 0, grounded: true, lookDX: 0, lookDY: 0, slugReady: false, charge: 0, dashing: false, ...o });

describe('weapon heat', () => {
  it('has a profile for every weapon, with sane boxes', () => {
    for (const id of Object.keys(WEAPONS) as (keyof typeof GUN_PROFILES)[]) {
      for (const z of GUN_PROFILES[id].zones) {
        expect(z.box[0], id).toBeLessThan(z.box[1]);
        expect(z.box[2], id).toBeLessThan(z.box[3]);
      }
    }
  });

  it('heats while firing, cools after, and stays within 0..1', () => {
    const p = GUN_PROFILES.coil_carbine;
    let h = 0;
    for (let i = 0; i < 600; i++) h = stepHeat(h, p, 0, 1 / 60);
    expect(h).toBe(1);
    for (let i = 0; i < 600; i++) h = stepHeat(h, p, 9, 1 / 60);
    expect(h).toBe(0);
  });

  it('keeps fouling when the gun rests', () => {
    const p = GUN_PROFILES.flak_culverin;
    const s = stepSoot(0, p, 0, 1);
    expect(s).toBeGreaterThan(0);
    expect(stepSoot(s, p, 9, 10)).toBe(s);
  });

  it('follows the charge the sim reports', () => {
    const out: [number, number] = [0, 0];
    expect(glowLevels(vm({ weapon: 'service_emitter', charge: 1 }), 0, out)[0]).toBe(1);
    expect(glowLevels(vm({ weapon: 'rivet_lance', charge01: 1 }), 0, out)[0]).toBe(1);
    expect(glowLevels(vm({ weapon: 'induction_array', heat: 0 }), 1, out)).toEqual([0, 0]);
    expect(glowLevels(vm({}), 0, out)).toEqual([0, 0]);
  });
});

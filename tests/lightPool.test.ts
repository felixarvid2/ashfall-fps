import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { assignPool, emptySlot, LIGHT_FADE, lightKey, type LightCand, type LightSlot } from '../src/render/fx';
import { selectShaftLamps } from '../src/render/shafts';
import { chooseAnchors, hallAt, vaultAnchors, vaultHalls } from '../src/render/vaultLights';
import { REFINERY } from '../src/content/level';

const DT = 1 / 60;
const cand = (key: number, dist: number, combat = false): LightCand => ({ key, d: dist * dist, combat, c: 0xffffff, i: 1, p: new THREE.Vector3(key, 0, 0) });
const slots = (n: number): LightSlot[] => Array.from({ length: n }, emptySlot);
const run = (s: LightSlot[], make: () => LightCand[], seconds: number) => {
  for (let t = 0; t < seconds; t += DT) assignPool(s, make(), DT);
};
const held = (s: LightSlot[]) => s.map((x) => x.key).filter((k) => k !== null).sort();

describe('pooled lights', () => {
  it('settles on the nearest candidates', () => {
    const s = slots(3);
    run(s, () => [cand(1, 30), cand(2, 5), cand(3, 20), cand(4, 8), cand(5, 12)], 0.5);
    expect(held(s)).toEqual([2, 4, 5]);
    expect(s.every((x) => x.fade === 1)).toBe(true);
  });

  it('fades a steady lamp in, and out before the light is reused', () => {
    const s = slots(1);
    assignPool(s, [cand(1, 10)], DT);
    expect(s[0]!.fade).toBeCloseTo(DT / LIGHT_FADE);
    run(s, () => [cand(1, 10)], 0.5);
    let last = 1;
    for (let k = 0; k < 6; k++) {
      assignPool(s, [cand(2, 2), cand(1, 10)], DT);
      expect(s[0]!.key).toBe(1);
      expect(s[0]!.fade).toBeLessThan(last);
      last = s[0]!.fade;
    }
    run(s, () => [cand(2, 2), cand(1, 10)], 0.5);
    expect(s[0]).toMatchObject({ key: 2, fade: 1 });
  });

  it('keeps its candidate while another is only slightly closer', () => {
    const s = slots(1);
    run(s, () => [cand(1, 10), cand(2, 11)], 0.5);
    run(s, () => [cand(1, 10.5), cand(2, 10)], 0.5);
    expect(s[0]!.key).toBe(1);
    run(s, () => [cand(1, 14), cand(2, 8)], 0.6);
    expect(s[0]!.key).toBe(2);
  });

  it('gives a flash a light at once, ahead of nearer lamps, and drops it when spent', () => {
    const s = slots(2);
    run(s, () => [cand(1, 3), cand(2, 4)], 0.5);
    assignPool(s, [cand(1, 3), cand(2, 4), cand(-1, 25, true)], DT);
    const flash = s.find((x) => x.key === -1)!;
    expect(flash.fade).toBe(1);
    expect(held(s)).toContain(1);
    assignPool(s, [cand(1, 3), cand(2, 4)], DT);
    expect(held(s)).not.toContain(-1);
  });

  it('does not let a far-off fire push out a near lamp', () => {
    const s = slots(1);
    run(s, () => [cand(1, 3), cand(-1, 80, true)], 0.3);
    expect(s[0]!.key).toBe(1);
  });

  it('tells standing lights apart', () => {
    expect(lightKey({ x: 4, y: 5, z: 4 })).toBe(lightKey({ x: 4.1, y: 5, z: 4 }));
    expect(lightKey({ x: 4, y: 5, z: 4 })).not.toBe(lightKey({ x: 12, y: 5, z: 4 }));
  });
});

describe('vault spot lights', () => {
  const halls = vaultHalls(REFINERY);
  const anchors = vaultAnchors(halls);

  it('hangs every anchor inside its hall, off to the side', () => {
    expect(anchors.length).toBeGreaterThan(20);
    for (const a of anchors) {
      expect(hallAt(halls, a.lx, a.ly, a.lz)).toBe(a.hall);
      expect(Math.hypot(a.lx - a.x, a.lz - a.z)).toBeGreaterThan(1);
    }
  });

  it('takes the nearest, keeps it while nearly as good, and never doubles up', () => {
    const a = [0, 16, 32].map((x) => ({ x, z: 0, lx: x, ly: 8, lz: 0, hall: 0 }));
    expect(chooseAnchors(a, 1, 0, 0, [-1])).toEqual([0]);
    expect(chooseAnchors(a, 9, 0, 0, [0])).toEqual([0]);
    expect(chooseAnchors(a, 13, 0, 0, [0])).toEqual([1]);
    const two = chooseAnchors(a, 7, 0, 0, [-1, -1]);
    expect(new Set(two)).toEqual(new Set([0, 1]));
    expect(chooseAnchors(a, 9, 0, 0, two)).toEqual(two);
  });

  it('puts grow-lamp shafts only over open floor in the high halls', () => {
    const lamps: { x: number; z: number }[] = [];
    for (const h of halls) for (let x = 4; x < 200; x += 8) for (let z = -156; z < 100; z += 8) if (Math.abs(x - h.x) < h.w / 2 - 1.8 && Math.abs(z - h.z) < h.d / 2 - 0.5) lamps.push({ x, z });
    const picked = selectShaftLamps(lamps, REFINERY);
    expect(picked.length).toBeGreaterThan(8);
    expect(picked.length).toBeLessThan(lamps.length / 3);
    for (const p of picked) expect(p.y).toBeGreaterThan(9);
  });
});

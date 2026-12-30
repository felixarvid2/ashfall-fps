import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REFINERY } from '../src/content/level';
import { bandAt, SKY_BANDS, skyWeights } from '../src/render/sky';
import { ridgeGeometry, ridgeWalls } from '../src/render/ridges';
import { rng } from '../src/render/skyline';

const w = { x: 0, y: 0, z: 0, w: 0 };

describe('sector skies', () => {
  it('weights always sum to one', () => {
    for (let z = 140; z > -260; z -= 7) {
      for (const cinder of [0, 0.3, 1]) {
        skyWeights(z, cinder, w);
        expect(w.x + w.y + w.z + w.w).toBeCloseTo(1, 6);
        expect(Math.min(w.x, w.y, w.z, w.w)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('gives yard, Slag Fields, relay and Cinder Flats their own sky', () => {
    skyWeights(80, 0, w);
    expect(w.x).toBe(1);
    skyWeights(-40, 0, w);
    expect(w.y).toBe(1);
    skyWeights(-200, 0, w);
    expect(w.w).toBe(1);
    skyWeights(-40, 1, w);
    expect(w.z).toBe(1);
  });

  it('keeps the colour ramps ordered and darker overhead than at the horizon', () => {
    for (const b of SKY_BANDS) {
      for (let i = 1; i < b.length; i++) expect(b[i]![0]).toBeGreaterThan(b[i - 1]![0]);
      expect(bandAt(b, 1, 1)).toBeLessThan(bandAt(b, 0.03, 1));
    }
  });

  it('bakes with the same range and sun as the renderer', () => {
    const bake = readFileSync('scripts/assets/sky.mjs', 'utf8');
    const range = /const RANGE = (\d+)/;
    expect(bake.match(range)![1]).toBe(readFileSync('src/render/sky.ts', 'utf8').match(range)![1]);
    const sun = bake.match(/const SUN = \[(.*?)\]/)![1]!;
    expect(readFileSync('src/render/atmosphere.ts', 'utf8')).toContain(`CASCADE_SUN = new THREE.Vector3(${sun})`);
  });
});

describe('ridges', () => {
  const walls = ridgeWalls(REFINERY.boxes);

  it('finds the three tall ash walls, facing the Flats', () => {
    expect(walls.length).toBe(3);
    expect(walls.map((x) => x.inward).sort()).toEqual([-1, 1, 1]);
  });

  it('stays above the player and out of the walkable area', () => {
    walls.forEach(({ box, inward }, i) => {
      const g = ridgeGeometry(box, inward, 911 + i * 37);
      const p = g.getAttribute('position');
      const alongX = box.size.x > box.size.z;
      const face = (alongX ? box.pos.z : box.pos.x) + (inward * Math.min(box.size.x, box.size.z)) / 2;
      for (let k = 0; k < p.count; k++) {
        expect(p.getY(k)).toBeGreaterThan(4);
        expect(((alongX ? p.getZ(k) : p.getX(k)) - face) * inward).toBeLessThan(0.45);
      }
    });
  });
});

it('draws the same skyline every time', () => {
  const a = rng(71), b = rng(71);
  expect([a(), a(), a()]).toEqual([b(), b(), b()]);
});

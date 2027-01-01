import { describe, expect, it } from 'vitest';
import { DECAL_SLAG, decalFor, makeDecalAtlas } from '../src/render/decals';
import { addHeat, heat, MAX_HEAT } from '../src/render/haze';
import { makeSmokeAtlas, SMOKE_PEAK } from '../src/render/smokeAtlas';

/** Alpha at `r` (0..1 of the quad's half-size) of the round sprite the smoke replaces: 0.7, 0.4 at a quarter, 0 at the edge. */
const oldAlpha = (r: number) => (r < 0.25 ? 0.7 - (r / 0.25) * 0.3 : r < 1 ? (0.4 * (1 - r)) / 0.75 : 0);

describe('smoke atlas', () => {
  const size = 64, cols = 4, W = size * cols;
  const a = makeSmokeAtlas(size, cols);
  it('covers about as much as the old sprite in every frame, and nothing outside its disc', () => {
    let old = 0, n = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = Math.hypot(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);
      if (r < 1) { old += oldAlpha(r); n++; }
    }
    old /= n;
    for (let f = 0; f < cols * cols; f++) {
      let sum = 0, peak = 0, corner = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const v = a[((Math.floor(f / cols) * size + y) * W + (f % cols) * size + x) * 4 + 3]! / 255;
        const r = Math.hypot(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);
        if (r < 1) sum += v;
        else corner = Math.max(corner, v);
        peak = Math.max(peak, v);
      }
      expect(sum / n).toBeLessThanOrEqual(old * 1.05);
      expect(sum / n).toBeGreaterThan(old * 0.6);
      expect(peak).toBeLessThanOrEqual(SMOKE_PEAK + 0.01);
      expect(corner).toBe(0);
    }
  });
});

describe('decals', () => {
  it('gives every weapon, and none, a mark; only hot ones glow', () => {
    expect(decalFor('furnace_lobber').kind).toBe(DECAL_SLAG);
    expect(decalFor('induction_array').glow).toBeGreaterThan(0);
    expect(decalFor('arc_scattergun').glow).toBe(0);
    expect(decalFor(null).size).toBeGreaterThan(0);
  });
  it('leaves the edges of every atlas cell clear, so marks do not show their quads', () => {
    const cell = 64, W = cell * 2;
    const a = makeDecalAtlas(cell);
    for (let k = 0; k < 4; k++) {
      let edge = 0, middle = 0;
      const ox = (k % 2) * cell, oy = Math.floor(k / 2) * cell;
      const at = (x: number, y: number) => a[((oy + y) * W + ox + x) * 4 + 3]!;
      for (let i = 0; i < cell; i++) edge = Math.max(edge, at(i, 0), at(i, cell - 1), at(0, i), at(cell - 1, i));
      middle = at(cell / 2, cell / 2);
      expect(edge).toBe(0);
      expect(middle).toBeGreaterThan(150);
    }
  });
});

describe('heat sources', () => {
  it('keeps a bounded list and ignores cold ones', () => {
    heat.n = 0;
    addHeat({ x: 1, y: 2, z: 3 }, 1, 0);
    expect(heat.n).toBe(0);
    for (let i = 0; i < MAX_HEAT + 5; i++) addHeat({ x: i, y: 0, z: 0 }, 1, 2);
    expect(heat.n).toBe(MAX_HEAT);
    expect(heat.data[4]).toBe(1);
    heat.n = 0;
  });
});

import { describe, expect, it } from 'vitest';
import { dissolveColor, dissolveProgress } from '../src/render/dissolve';

describe('corpse dissolve', () => {
  it('runs from nothing to gone before the corpse is recycled', () => {
    expect(dissolveProgress(0)).toBe(0);
    expect(dissolveProgress(0.95)).toBe(1);
    expect(dissolveProgress(1)).toBe(1);
    expect(dissolveProgress(0.5)).toBeGreaterThan(dissolveProgress(0.25));
  });

  it('burns ember by default, green for Vaults natives and blue for the Warden', () => {
    expect(dissolveColor('walker')).toBe(dissolveColor('loader'));
    expect(dissolveColor('root_hound')).toBe(dissolveColor('matriarch'));
    expect(new Set([dissolveColor('walker'), dissolveColor('root_hound'), dissolveColor('warden')]).size).toBe(3);
  });
});

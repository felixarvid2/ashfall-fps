import { beforeEach, describe, expect, it } from 'vitest';
import {
  PROFILE_KEY,
  defaultProfile,
  defaultSettings,
  loadProfile,
  recordRunEnd,
  sanitizeSettings,
  saveProfile,
} from '../src/profile/profile';
import { applyPreset } from '../src/render/quality';

function stubStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    length: 0,
  } as Storage;
  return data;
}

describe('profile', () => {
  beforeEach(() => stubStorage());

  it('returns defaults when nothing is stored', () => {
    expect(loadProfile()).toEqual(defaultProfile());
    expect(defaultProfile().unlocks.arcScattergun).toBe(false);
  });

  it('recovers from corrupt JSON', () => {
    stubStorage({ [PROFILE_KEY]: '{not json' });
    expect(loadProfile()).toEqual(defaultProfile());
    stubStorage({ [PROFILE_KEY]: '42' });
    expect(loadProfile()).toEqual(defaultProfile());
  });

  it('clamps and repairs bad values', () => {
    stubStorage({
      [PROFILE_KEY]: JSON.stringify({
        version: 1,
        settings: { mouseSensitivity: 99, fov: 10, masterVolume: -3, renderScale: 'x', invertY: 'yes', showDebug: true },
        unlocks: { arcScattergun: 1 },
        stats: { runs: -4, extractions: 2.7, deaths: 'a', bestTimeSec: -1 },
      }),
    });
    const p = loadProfile();
    expect(p.settings.mouseSensitivity).toBe(5);
    expect(p.settings.fov).toBe(70);
    expect(p.settings.masterVolume).toBe(0);
    expect(p.settings.renderScale).toBe(defaultSettings().renderScale);
    expect(p.settings.invertY).toBe(false);
    expect(p.settings.showDebug).toBe(true);
    expect(p.unlocks.arcScattergun).toBe(false);
    expect(p.stats).toEqual({ runs: 0, extractions: 2, deaths: 0, bestTimeSec: null });
  });

  it('drops unknown ids and keys', () => {
    stubStorage({
      [PROFILE_KEY]: JSON.stringify({
        version: 1,
        feats: ['first_extraction', 'removed_feat', 7, 'first_extraction'],
        unlocks: { arcScattergun: true, laserCannon: true },
        extra: 1,
      }),
    });
    const p = loadProfile();
    expect(p.feats).toEqual(['first_extraction']);
    expect(p.unlocks).toEqual({ arcScattergun: true });
    expect('extra' in p).toBe(false);
  });

  it('round-trips through storage', () => {
    const p = defaultProfile();
    p.settings.fov = 100;
    expect(saveProfile(p)).toBe(true);
    expect(loadProfile().settings.fov).toBe(100);
  });

  it('works with storage disabled', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    expect(loadProfile()).toEqual(defaultProfile());
    expect(saveProfile(defaultProfile())).toBe(false);
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('unlocks Arc Scattergun on first extraction only', () => {
    stubStorage();
    const p = defaultProfile();
    expect(recordRunEnd(p, 'dead', 120)).toEqual([]);
    expect(p.unlocks.arcScattergun).toBe(false);
    expect(recordRunEnd(p, 'extracted', 600)).toEqual(['Arc Scattergun']);
    expect(p.unlocks.arcScattergun).toBe(true);
    expect(recordRunEnd(p, 'extracted', 500)).toEqual([]);
    expect(p.stats).toMatchObject({ runs: 3, extractions: 2, deaths: 1, bestTimeSec: 500 });
  });

  it('defaults the graphics settings to high quality', () => {
    const d = defaultSettings();
    expect({ quality: d.quality, ao: d.ao, bloom: d.bloom, shadows: d.shadows, autoScale: d.autoScale }).toEqual({
      quality: 'high',
      ao: true,
      bloom: 0.6,
      shadows: 'high',
      autoScale: true,
    });
  });

  it('falls back to defaults for bad graphics values', () => {
    const d = defaultSettings();
    const s = sanitizeSettings({ quality: 'ultra2', ao: 'yes', bloom: 'x', shadows: 'extreme', autoScale: 0 });
    expect(s.quality).toBe(d.quality);
    expect(s.ao).toBe(d.ao);
    expect(s.bloom).toBe(d.bloom);
    expect(s.shadows).toBe(d.shadows);
    expect(s.autoScale).toBe(d.autoScale);
    // Numbers are clamped to 0..1 rather than replaced.
    expect(sanitizeSettings({ bloom: 7 }).bloom).toBe(1);
    expect(sanitizeSettings({ bloom: -1 }).bloom).toBe(0);
    // Valid values are kept.
    expect(sanitizeSettings({ quality: 'low', ao: false, bloom: 0.25, shadows: 'medium', autoScale: false })).toMatchObject({
      quality: 'low',
      ao: false,
      bloom: 0.25,
      shadows: 'medium',
      autoScale: false,
    });
  });

  it('loads an old saved profile without the graphics fields using the defaults', () => {
    const old = defaultProfile();
    const { quality, ao, bloom, shadows, autoScale, ...rest } = old.settings;
    void [quality, ao, bloom, shadows, autoScale];
    stubStorage({ [PROFILE_KEY]: JSON.stringify({ version: 1, settings: { ...rest, fov: 100 } }) });
    const p = loadProfile();
    expect(p.settings).toEqual({ ...defaultSettings(), fov: 100 });
    expect(p.settings.quality).toBe('high');
    expect(p.settings.autoScale).toBe(true);
  });

  it('applyPreset writes ao, bloom and shadows and leaves everything else alone', () => {
    const base = { ...defaultSettings(), fov: 100, renderScale: 0.8, autoScale: false, invertY: true, showDebug: true };
    const low = applyPreset(base, 'low');
    expect(low).toEqual({ ...base, quality: 'low', ao: false, bloom: 0, shadows: 'low' });
    const medium = applyPreset(base, 'medium');
    expect(medium).toEqual({ ...base, quality: 'medium', ao: true, bloom: 0.6, shadows: 'medium' });
    const ultra = applyPreset({ ...base, ao: false, bloom: 0.1, shadows: 'low' }, 'ultra');
    expect(ultra).toEqual({ ...base, quality: 'ultra', ao: true, bloom: 0.6, shadows: 'high' });
    // Does not mutate its input.
    expect(base.quality).toBe('high');
  });
});

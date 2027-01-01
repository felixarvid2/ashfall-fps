import { describe, expect, it } from 'vitest';
import { REFINERY } from '../src/content/level';
import { musicTrackAt } from '../src/game/music';
import { createAudioSystem } from '../src/audio';

const at = (x: number, z: number) => ({ x, y: 0, z });

describe('music', () => {
  it('follows the zone the player stands in', () => {
    expect(musicTrackAt(REFINERY, at(0, 126))).toBe('refinery');
    expect(musicTrackAt(REFINERY, at(0, -40))).toBe('refinery');
    expect(musicTrackAt(REFINERY, at(-140, -40))).toBe('cinder');
    expect(musicTrackAt(REFINERY, at(126, 0))).toBe('vaults');
    expect(musicTrackAt(REFINERY, at(50, 79))).toBe('vaults'); // stairwell
    expect(musicTrackAt(REFINERY, at(0, -150), 'vaults')).toBe('refinery');
  });

  it('holds the current track just past a zone edge', () => {
    expect(musicTrackAt(REFINERY, at(-86, 52))).toBe('refinery');
    expect(musicTrackAt(REFINERY, at(-86, 52), 'cinder')).toBe('cinder');
    expect(musicTrackAt(REFINERY, at(-80, 52), 'cinder')).toBe('refinery');
  });

  it('is silent and safe without an AudioContext', async () => {
    const a = createAudioSystem();
    a.setVolumes(1, 1, 1, 1);
    a.setMusic('refinery');
    await a.resume();
    a.setMusic('cinder');
    a.setIntensity(1);
    a.setMusic(null);
    a.stopAll();
  });
});

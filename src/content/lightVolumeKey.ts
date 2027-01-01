import type { LevelDef } from './levelTypes';

/** Fingerprint of everything the baked light volume depends on; tests/lightVolume.test.ts fails when the file is stale. */
export function lightVolumeKey(level: LevelDef): string {
  let h = 0x811c9dc5;
  const add = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  };
  const n = (v: number | undefined) => (v ?? 0).toFixed(3) + ',';
  for (const b of level.boxes) {
    if (b.mat === 'invisible') continue;
    add(b.mat + n(b.pos.x) + n(b.pos.y) + n(b.pos.z) + n(b.size.x) + n(b.size.y) + n(b.size.z) + n(b.yaw) + n(b.pitch));
    add(b.gateOpensAfter || b.gateLocksOn ? 'g' : 's');
  }
  return h.toString(16).padStart(8, '0');
}

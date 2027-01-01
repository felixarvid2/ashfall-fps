import type { LevelDef } from '../content/levelTypes';
import type { MusicId } from '../audio/types';
import type { Vec3 } from '../sim/types';

/** Metres a player must step outside a zone before its track is dropped (stops crossfade flapping at the edge). */
const STAY_MARGIN = 3;

function within(z: NonNullable<LevelDef['zones']>[number], p: Vec3, margin: number): boolean {
  return p.x >= z.min.x - margin && p.x <= z.max.x + margin && p.z >= z.min.z - margin && p.z <= z.max.z + margin;
}

/** Which track belongs where the player stands: the Flats, the Vaults (three zone boxes), else the refinery. */
export function musicTrackAt(level: LevelDef, pos: Vec3, current: MusicId | null = null): MusicId {
  const trackOf = (id: string): MusicId | null => (id === 'cinder_flats' ? 'cinder' : id.startsWith('vaults') ? 'vaults' : null);
  const zones = level.zones ?? [];
  if (current && zones.some((z) => trackOf(z.id) === current && within(z, pos, STAY_MARGIN))) return current;
  for (const z of zones) {
    const t = trackOf(z.id);
    if (t && within(z, pos, 0)) return t;
  }
  return 'refinery';
}

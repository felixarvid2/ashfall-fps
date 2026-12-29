import { describe, expect, it } from 'vitest';
import { sectorForObjective } from '../src/ui/art';

describe('sectorForObjective', () => {
  it('maps each arena objective to its sector', () => {
    expect(sectorForObjective('Clear the yard. Open the exit gates.')).toBe('yard');
    expect(sectorForObjective('Cross the Slag Fields. Break the swarm.')).toBe('slag');
    expect(sectorForObjective('Cross the Cinder Flats. Keep moving: the ash is not empty.')).toBe('cinder');
    expect(sectorForObjective('Destroy the Cargo Loader. Cut the Relay 9 uplink.')).toBe('relay');
    expect(sectorForObjective('Purge the Hydroponic Vaults. The overgrowth is awake.')).toBe('vaults');
  });
  it('ignores the fork prompt that names both branches', () => {
    expect(
      sectorForObjective('Sector clear. Open the supply cache, then pick a gate: north to the Slag Fields or west to Route 7 and the Cinder Flats.'),
    ).toBeNull();
  });
  it('ignores lines without a sector', () => {
    expect(sectorForObjective('Sector clear. Push on.')).toBeNull();
  });
});

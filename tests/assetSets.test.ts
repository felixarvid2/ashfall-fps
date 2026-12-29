import { describe, expect, it } from 'vitest';
import { assetSetsFor } from '../src/render/areaAssets';
import { deriveAssetSets, type AreaLevel } from '../src/render/assetSets';
import { REFINERY } from '../src/content/level';
import { ASSETS } from '../src/content/assets';

const box = (x0: number, x1: number) => ({ min: { x: x0, z: 0 }, max: { x: x1, z: 10 } });
const prop = (asset: string, x: number) => ({ asset, pos: { x, z: 5 } });

describe('deriveAssetSets', () => {
  const level: AreaLevel = {
    arenas: [
      { id: 'hub', bounds: box(0, 10) },
      { id: 'a', bounds: box(9, 20) },
      { id: 'b', bounds: box(30, 40) },
    ],
    props: [prop('onlyA', 15), prop('both', 15), prop('both', 35), prop('corridor', 25), prop('overlap', 9.5), prop('hubAndB', 5), prop('hubAndB', 35), prop('mark', 15)],
    landmarks: [{ asset: 'mark' }],
    branches: [{ arenas: ['a', 'b'] }],
  };
  const sets = deriveAssetSets(
    level,
    [
      { arena: 'hub', waves: [{ groups: [{ kind: 'grunt' }] }] },
      { arena: 'b', waves: [{ groups: [{ kind: 'grunt' }, { kind: 'beast' }] }], calls: [{ kind: 'add' }] },
    ],
    new Map([
      ['grunt', ['grunt']],
      ['beast', ['beast']],
      ['add', ['add']],
    ]),
    ['onlyA', 'both', 'corridor', 'overlap', 'hubAndB', 'mark', 'grunt', 'beast', 'add', 'codeOnly'],
  );

  it('keeps shared, corridor, landmark and unplaced assets in core', () => {
    expect(sets.core.sort()).toEqual(['codeOnly', 'corridor', 'grunt', 'hubAndB', 'mark', 'overlap']);
  });

  it('assigns branch-only assets to every branch that uses them', () => {
    expect(sets.branch.get('a')!.sort()).toEqual(['both', 'onlyA']);
    expect(sets.branch.get('b')!.sort()).toEqual(['add', 'beast', 'both']);
    expect([...sets.enemies].sort()).toEqual(['add', 'beast']);
  });
});

describe('asset sets of the shipped level', () => {
  const sets = assetSetsFor(REFINERY);

  it('covers every non-audio asset exactly by core or branches', () => {
    const branch = new Set([...sets.branch.values()].flat());
    const all = Object.keys(ASSETS).filter((id) => ASSETS[id].kind !== 'audio');
    expect(sets.core.length + branch.size).toBe(all.length);
    expect(sets.core.some((id) => branch.has(id))).toBe(false);
  });

  it('keeps what is needed at once in core and defers something per branch', () => {
    for (const id of ['meshy.weapons.coil_carbine', 'enemy.walker', 'meshy.props.weapon_rack_t25', 'tex.slag']) expect(sets.core).toContain(id);
    for (const list of sets.branch.values()) expect(list.length).toBeGreaterThan(0);
  });
});

describe('the Vaults corridors', () => {
  it('keep their dressing out of the boot set', () => {
    const { core } = assetSetsFor(REFINERY);
    for (const n of ['wall_duct_bay', 'wall_grow_bay', 'ceiling_beam_roots', 'root_mound', 'lumen_pod_cluster', 'cryo_seed_unit', 'hanging_vines']) {
      expect(core).not.toContain(`meshy.props.${n}`);
    }
    expect(core).not.toContain('ashfall.props.control_terminal');
  });
});

describe('the Vaults hall landmarks', () => {
  it('are branch-only', () => {
    const { core } = assetSetsFor(REFINERY);
    for (const n of ['seed_dome', 'irrigation_wheel', 'pump_manifold', 'vault_airlock', 'lamp_rig', 'germination_tanks', 'grow_rack_wilted', 'wall_fan_bay', 'wall_seed_bay', 'ruptured_tank', 'standpipe_cluster']) {
      expect(core).not.toContain(`meshy.props.${n}`);
    }
  });
});

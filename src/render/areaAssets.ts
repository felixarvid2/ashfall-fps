/** Binds the pure area-set derivation to the game's content and the renderer's enemy skins. */
import { ASSETS } from '../content/assets';
import { ENCOUNTERS } from '../content/encounters';
import type { LevelDef } from '../content/levelTypes';
import { deriveAssetSets, type AssetSets } from './assetSets';
import { SPORE_NEST } from './level';
import { ENEMY_CFG, SECTOR_SKINS, enemyCfg } from './enemies';

export function assetSetsFor(level: LevelDef): AssetSets {
  const kinds = new Map<string, string[]>();
  for (const kind of Object.keys(ENEMY_CFG) as (keyof typeof ENEMY_CFG)[]) {
    // Skins are picked by enemy id: sample enough ids to see all of them.
    const assets = new Set([ENEMY_CFG[kind].asset]);
    for (let id = 0; id < 512; id++) assets.add(enemyCfg(kind, id).asset);
    kinds.set(kind, [...assets]);
  }
  const ids = Object.keys(ASSETS).filter((id) => ASSETS[id].kind !== 'audio');
  // Sector skins are chosen by spawn position, so they belong to their arena, not to every walker.
  const sectorSkins = (kind: string, arena: string) =>
    kind === 'walker' ? SECTOR_SKINS.filter((s) => s.arena === arena).map((s) => s.asset) : [];
  // The Vaults' stair and exit corridor reach outside the arena's bounds (and under the yard's): whatever stands
  // under their roofs belongs to the Vaults alone, so it is filed at the middle of that arena.
  const roofs = level.boxes.filter((b) => b.id === 'ceil_vault_stair' || b.id === 'ceil_vault_exit');
  const vaults = level.arenas.find((a) => a.id === 'vaults')?.bounds;
  const props = level.props.map((p) =>
    vaults && !p.asset.endsWith('.vault_door') && roofs.some((b) => Math.abs(p.pos.x - b.pos.x) < b.size.x / 2 && Math.abs(p.pos.z - b.pos.z) < b.size.z / 2)
      ? { ...p, pos: { x: (vaults.min.x + vaults.max.x) / 2, y: p.pos.y, z: (vaults.min.z + vaults.max.z) / 2 } }
      : p,
  );
  // The vents' nests are built by the renderer from the hazard list.
  for (const h of level.hazards) if (h.kind === 'spore_vent') props.push({ asset: SPORE_NEST, pos: h.pos, yaw: 0 });
  return deriveAssetSets({ ...level, props }, Object.values(ENCOUNTERS), kinds, ids, sectorSkins);
}

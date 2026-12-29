/** Binds the pure area-set derivation to the game's content and the renderer's enemy skins. */
import { ASSETS } from '../content/assets';
import { ENCOUNTERS } from '../content/encounters';
import type { LevelDef } from '../content/levelTypes';
import { deriveAssetSets, type AssetSets } from './assetSets';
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
  // The Vaults' stair and exit corridor lie outside the arena's bounds: their atmosphere zones say they belong to it.
  const corridors = (level.zones ?? []).filter((z) => z.id === 'vaults_stair' || z.id === 'vaults_exit').map((z) => ({ id: 'vaults', bounds: z }));
  return deriveAssetSets({ ...level, arenas: [...level.arenas, ...corridors] }, Object.values(ENCOUNTERS), kinds, ids, sectorSkins);
}

/**
 * Which assets the game needs at boot and which only one branch of the run needs, derived from level
 * and encounter data (no hand-kept id lists). Pure: no three.js, unit-tested in tests/assetSets.test.ts.
 *
 * An asset is branch-only when EVERY use of it is inside a branch arena:
 * - a prop placed inside the `bounds` (x/z) of branch arenas and of no other arena;
 * - an enemy asset whose kinds only appear in branch arenas' encounters.
 * - the weapon on a rack standing in a branch arena (the viewmodel fills in if it is granted earlier).
 * Everything else is core: textures, landmarks (seen from everywhere), props outside every arena
 * (corridors), and anything only referenced from code (starter weapons, pickups, rack lockers, ...).
 */

export interface AreaLevel {
  arenas: readonly { id: string; bounds: { min: { x: number; z: number }; max: { x: number; z: number } } }[];
  props: readonly { asset: string; pos: { x: number; z: number } }[];
  landmarks: readonly { asset: string }[];
  branches?: readonly { arenas: readonly string[] }[];
  /** Weapon racks: a rack's gun travels with the arena it stands in. */
  racks?: readonly { arena: string; weapon: string }[];
}

export interface AreaEncounter {
  arena: string;
  waves: readonly { groups: readonly { kind: string }[] }[];
  calls?: readonly { kind: string }[];
}

export interface AssetSets {
  core: string[];
  /** Branch arena id -> assets not in core that the arena needs (an asset may serve several branches). */
  branch: Map<string, string[]>;
  /** Branch-only assets that enemies use (pooled at spawn time, so they cannot be filled in late). */
  enemies: Set<string>;
}

export function deriveAssetSets(
  level: AreaLevel,
  encounters: readonly AreaEncounter[],
  /** Enemy kind -> every asset an instance of it may use (skins included). */
  kindAssets: ReadonlyMap<string, readonly string[]>,
  ids: readonly string[],
  /** Extra assets a kind uses only in one arena (e.g. sector skins picked by spawn position). */
  arenaKindAssets?: (kind: string, arena: string) => readonly string[],
): AssetSets {
  const branchArenas = new Set((level.branches ?? []).flatMap((g) => [...g.arenas]));
  const users = new Map<string, Set<string>>();
  const pinned = new Set<string>();
  const enemyAssets = new Set<string>();
  const use = (asset: string, arena: string) => {
    if (!branchArenas.has(arena)) pinned.add(asset);
    else {
      let s = users.get(asset);
      if (!s) users.set(asset, (s = new Set()));
      s.add(arena);
    }
  };

  for (const l of level.landmarks) pinned.add(l.asset);
  for (const p of level.props) {
    const inside = level.arenas.filter(({ bounds: b }) => p.pos.x >= b.min.x && p.pos.x <= b.max.x && p.pos.z >= b.min.z && p.pos.z <= b.max.z);
    if (!inside.length) pinned.add(p.asset);
    for (const a of inside) use(p.asset, a.id);
  }
  for (const r of level.racks ?? []) use(`meshy.weapons.${r.weapon}`, r.arena);
  for (const e of encounters) {
    const kinds = new Set([...e.waves.flatMap((w) => w.groups.map((g) => g.kind)), ...(e.calls ?? []).map((g) => g.kind)]);
    for (const k of kinds)
      for (const asset of [...(kindAssets.get(k) ?? []), ...(arenaKindAssets?.(k, e.arena) ?? [])]) {
        enemyAssets.add(asset);
        use(asset, e.arena);
      }
  }

  const sets: AssetSets = { core: [], branch: new Map([...branchArenas].map((a) => [a, []])), enemies: new Set() };
  for (const id of ids) {
    const u = users.get(id);
    if (!u || pinned.has(id)) sets.core.push(id);
    else {
      for (const a of u) sets.branch.get(a)!.push(id);
      if (enemyAssets.has(id)) sets.enemies.add(id);
    }
  }
  return sets;
}

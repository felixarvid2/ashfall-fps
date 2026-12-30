import type { AssetEntry } from './assetTypes';

/**
 * Shipped assets. Provenance: docs/ASSETS.md. Files copied unmodified from
 * felixarvid2/Ashfall @ 7c2b0a6 (public/assets) unless noted (some LOD files were rebuilt, see docs/ASSETS.md). Ashfall models
 * use EXT_meshopt_compression + EXT_texture_webp + KHR_mesh_quantization, and
 * their LOD files carry no images (share textures from LOD0).
 */
/** Props without a second level: it would smear the texture unless it kept nearly all of LOD1's triangles. */
const ONE_LOD = new Set(
  ['environment/pipe_cluster', 'props/crashed_lander', 'props/giant_crane', 'props/motorbike', 'props/spore_feeder', 'props/spore_nest'].map((n) => `${n}.glb`),
);
/** Too few triangles to spare any without tearing its lettering. */
const NO_LOD = new Set(['props/control_terminal.glb']);
const lods = (file: string): string[] => (NO_LOD.has(file) ? [] : ONE_LOD.has(file) ? [1] : [1, 2]).map((n) => file.replace('.glb', `_lod${n}.glb`));
const model = (id: string, file: string, heightMeters: number): AssetEntry => ({
  id,
  file,
  lods: lods(file),
  kind: 'model',
  heightMeters,
  meshopt: true,
});

const ashfallProps = (m: Record<string, number>): Record<string, AssetEntry> =>
  Object.fromEntries(Object.entries(m).map(([n, h]) => [`ashfall.props.${n}`, model(`ashfall.props.${n}`, `props/${n}.glb`, h)]));
const ashfallEnv = (m: Record<string, number>): Record<string, AssetEntry> =>
  Object.fromEntries(Object.entries(m).map(([n, h]) => [`ashfall.env.${n}`, model(`ashfall.env.${n}`, `environment/${n}.glb`, h)]));
const ashfallTex = (names: string[]): Record<string, AssetEntry> =>
  Object.fromEntries(names.map((n) => [`ashfall.tex.${n}`, { id: `ashfall.tex.${n}`, file: `textures/ground/${n}.webp`, kind: 'texture' } as AssetEntry]));
/** Normal and ORM maps derived from a ground albedo (scripts/assets/surface-maps.mjs), for src/render/surface.ts. */
const surfaceMaps = (albedo: Record<string, string>): Record<string, AssetEntry> =>
  Object.fromEntries(
    Object.entries(albedo).flatMap(([id, name]) =>
      ['normal', 'orm'].map((k) => [`${id}.${k}`, { id: `${id}.${k}`, file: `textures/surface/${name}_${k}.webp`, kind: 'texture' } as AssetEntry]),
    ),
  );
const meshyProps = (m: Record<string, number>): Record<string, AssetEntry> =>
  Object.fromEntries(
    Object.entries(m).map(([n, h]) => [`meshy.props.${n}`, { id: `meshy.props.${n}`, file: `meshy/props/${n}.glb`, lods: lods(`meshy/props/${n}.glb`), kind: 'model', heightMeters: h, forward: '+z', meshopt: true } as AssetEntry]),
  );

export const ASSETS: Record<string, AssetEntry> = {
  'env.smokestack': model('env.smokestack', 'environment/smokestack.glb', 16),
  'env.pipe_cluster': model('env.pipe_cluster', 'environment/pipe_cluster.glb', 3),
  'env.catwalk': model('env.catwalk', 'environment/catwalk.glb', 4),
  'prop.giant_crane': model('prop.giant_crane', 'props/giant_crane.glb', 35),
  'prop.the_pillar': model('prop.the_pillar', 'props/the_pillar.glb', 70),
  'prop.fuel_tank': model('prop.fuel_tank', 'props/fuel_tank.glb', 2.2),
  'prop.refinery_silhouette': model('prop.refinery_silhouette', 'props/refinery_silhouette.glb', 45),
  'prop.cargo_crate': model('prop.cargo_crate', 'props/cargo_crate.glb', 1.1),
  'prop.barricade': model('prop.barricade', 'props/barricade.glb', 1.3),

  // Meshy remakes of the two pre-Meshy enemies; the ids are the old ones so content stays as it was.
  'enemy.walker': { id: 'enemy.walker', file: 'meshy/enemies/refinery_walker.glb', kind: 'skinned', heightMeters: 1.75, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'enemy.loader': { id: 'enemy.loader', file: 'meshy/enemies/cargo_loader.glb', kind: 'skinned', heightMeters: 3.2, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Heavy_Hammer_Swing', death: 'Fall_Dead_from_Abdominal_Injury' }, forward: '+z', meshopt: true },
  'meshy.enemies.slag_foreman': { id: 'meshy.enemies.slag_foreman', file: 'meshy/enemies/slag_foreman.glb', kind: 'skinned', heightMeters: 2.5, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.ash_broodback': { id: 'meshy.enemies.ash_broodback', file: 'meshy/enemies/ash_broodback.glb', kind: 'skinned', heightMeters: 2.3, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.graft_tender': { id: 'meshy.enemies.graft_tender', file: 'meshy/enemies/graft_tender.glb', kind: 'skinned', heightMeters: 2.2, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },

  // Meshy assets (assets-src/meshy/manifest-*.json): ids meshy.<category>.<name>. Weapons: barrel along X, muzzle at -X (1.903 model units long).
  // Skinned rigs carry armature scale 0.01; clip names are the Meshy animation names. Bloater 'tell' clip (Zombie_Scream) is mapped render-side.
  'meshy.enemies.fire_bloater': { id: 'meshy.enemies.fire_bloater', file: 'meshy/enemies/fire_bloater.glb', kind: 'skinned', heightMeters: 1.85, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.flame_drone': { id: 'meshy.enemies.flame_drone', file: 'meshy/enemies/flame_drone.glb', lods: ['meshy/enemies/flame_drone_lod1.glb', 'meshy/enemies/flame_drone_lod2.glb'], kind: 'model', heightMeters: 1, forward: '-x', meshopt: true },
  'meshy.enemies.scorched_miner': { id: 'meshy.enemies.scorched_miner', file: 'meshy/enemies/scorched_miner.glb', kind: 'skinned', heightMeters: 1.75, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.slag_hound': { id: 'meshy.enemies.slag_hound', file: 'meshy/enemies/slag_hound.glb', kind: 'skinned', heightMeters: 1.5, clips: { idle: 'wolf_idle_fight', walk: 'wolf_walk_forward', run: 'wolf_run_fight_forward', attack: 'wolf_jump_start', death: 'wolf_dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.slagborn': { id: 'meshy.enemies.slagborn', file: 'meshy/enemies/slagborn.glb', kind: 'skinned', heightMeters: 2.4, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Heavy_Hammer_Swing', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.smelter_priest': { id: 'meshy.enemies.smelter_priest', file: 'meshy/enemies/smelter_priest.glb', kind: 'skinned', heightMeters: 2, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.smelter_zealot': { id: 'meshy.enemies.smelter_zealot', file: 'meshy/enemies/smelter_zealot.glb', kind: 'skinned', heightMeters: 1.75, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  // Hydroponic Vaults natives and the new bosses (assets-src/meshy/manifest-enemies2.json); extra attack clips are mapped render-side.
  'meshy.enemies.vine_stalker': { id: 'meshy.enemies.vine_stalker', file: 'meshy/enemies/vine_stalker.glb', kind: 'skinned', heightMeters: 1.95, clips: { idle: 'Idle', walk: 'run_fast_3_inplace', run: 'run_fast_3_inplace', attack: 'Left_Slash', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.spore_carrier': { id: 'meshy.enemies.spore_carrier', file: 'meshy/enemies/spore_carrier.glb', kind: 'skinned', heightMeters: 1.9, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Chest_Pound_Taunt', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.root_hound': { id: 'meshy.enemies.root_hound', file: 'meshy/enemies/root_hound.glb', kind: 'skinned', heightMeters: 1.15, clips: { idle: 'wolf_idle_fight', walk: 'wolf_walk_forward', run: 'wolf_run_fight_forward', attack: 'wolf_jump_start', death: 'wolf_dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.vault_matriarch': { id: 'meshy.enemies.vault_matriarch', file: 'meshy/enemies/vault_matriarch.glb', kind: 'skinned', heightMeters: 4.2, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Heavy_Hammer_Swing', death: 'Fall_Dead_from_Abdominal_Injury' }, forward: '+z', meshopt: true },
  'meshy.enemies.pyre_colossus': { id: 'meshy.enemies.pyre_colossus', file: 'meshy/enemies/pyre_colossus.glb', kind: 'skinned', heightMeters: 4.2, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Charged_Spell_Cast', death: 'Fall_Dead_from_Abdominal_Injury' }, forward: '+z', meshopt: true },
  // Relay boss: a static hovering construct (procedural motion). Relay approach native: the mine layer.
  'meshy.enemies.signal_warden': { id: 'meshy.enemies.signal_warden', file: 'meshy/enemies/signal_warden.glb', lods: ['meshy/enemies/signal_warden_lod1.glb', 'meshy/enemies/signal_warden_lod2.glb'], kind: 'model', heightMeters: 4.2, forward: '+z', meshopt: true },
  'meshy.enemies.ash_sapper': { id: 'meshy.enemies.ash_sapper', file: 'meshy/enemies/ash_sapper.glb', kind: 'skinned', heightMeters: 1.85, clips: { idle: 'Idle', walk: 'Run_02', run: 'Run_02', attack: 'Male_Bend_Over_Pick_Up', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.slag_brute': { id: 'meshy.enemies.slag_brute', file: 'meshy/enemies/slag_brute.glb', kind: 'skinned', heightMeters: 2.3, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Shield_Push_Left', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.ash_lancer': { id: 'meshy.enemies.ash_lancer', file: 'meshy/enemies/ash_lancer.glb', kind: 'skinned', heightMeters: 2.4, clips: { idle: 'Idle', walk: 'Stylish_Walk_inplace', attack: 'Cowboy_Quick_Draw_Shooting', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.crucible_sow': { id: 'meshy.enemies.crucible_sow', file: 'meshy/enemies/crucible_sow.glb', kind: 'skinned', heightMeters: 4.0, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Charged_Spell_Cast', death: 'Fall_Dead_from_Abdominal_Injury' }, forward: '+z', meshopt: true },
  'meshy.enemies.ash_bombard': { id: 'meshy.enemies.ash_bombard', file: 'meshy/enemies/ash_bombard.glb', kind: 'skinned', heightMeters: 4.2, clips: { idle: 'Idle', walk: 'Slow_Orc_Walk_inplace', attack: 'Charged_Spell_Cast', death: 'Fall_Dead_from_Abdominal_Injury' }, forward: '+z', meshopt: true },
  'meshy.enemies.cinder_walker': { id: 'meshy.enemies.cinder_walker', file: 'meshy/enemies/cinder_walker.glb', kind: 'skinned', heightMeters: 1.75, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.enemies.slag_walker': { id: 'meshy.enemies.slag_walker', file: 'meshy/enemies/slag_walker.glb', kind: 'skinned', heightMeters: 1.75, clips: { idle: 'Idle', walk: 'Stumble_Walk_inplace', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'Dead' }, forward: '+z', meshopt: true },
  'meshy.pickups.arc_charge': { id: 'meshy.pickups.arc_charge', file: 'meshy/pickups/arc_charge.glb', lods: ['meshy/pickups/arc_charge_lod1.glb', 'meshy/pickups/arc_charge_lod2.glb'], kind: 'model', heightMeters: 0.4, forward: '-z', meshopt: true },
  'meshy.pickups.coil_cell': { id: 'meshy.pickups.coil_cell', file: 'meshy/pickups/coil_cell.glb', lods: ['meshy/pickups/coil_cell_lod1.glb', 'meshy/pickups/coil_cell_lod2.glb'], kind: 'model', heightMeters: 0.35, forward: '-z', meshopt: true },
  'meshy.pickups.health_kit': { id: 'meshy.pickups.health_kit', file: 'meshy/pickups/health_kit.glb', lods: ['meshy/pickups/health_kit_lod1.glb', 'meshy/pickups/health_kit_lod2.glb'], kind: 'model', heightMeters: 0.3, forward: '-z', meshopt: true },
  'meshy.pickups.salvage': { id: 'meshy.pickups.salvage', file: 'meshy/pickups/salvage.glb', lods: ['meshy/pickups/salvage_lod1.glb', 'meshy/pickups/salvage_lod2.glb'], kind: 'model', heightMeters: 0.35, forward: '-z', meshopt: true },
  'meshy.props.antenna_array': { id: 'meshy.props.antenna_array', file: 'meshy/props/antenna_array.glb', lods: ['meshy/props/antenna_array_lod1.glb', 'meshy/props/antenna_array_lod2.glb'], kind: 'model', heightMeters: 3, forward: '+z', meshopt: true },
  'meshy.props.blast_gate': { id: 'meshy.props.blast_gate', file: 'meshy/props/blast_gate.glb', lods: ['meshy/props/blast_gate_lod1.glb', 'meshy/props/blast_gate_lod2.glb'], kind: 'model', heightMeters: 5, forward: '-z', meshopt: true },
  'meshy.props.broken_pipe': { id: 'meshy.props.broken_pipe', file: 'meshy/props/broken_pipe.glb', lods: ['meshy/props/broken_pipe_lod1.glb', 'meshy/props/broken_pipe_lod2.glb'], kind: 'model', heightMeters: 2.4, forward: '+z', meshopt: true },
  'meshy.props.burnt_effigy_cage': { id: 'meshy.props.burnt_effigy_cage', file: 'meshy/props/burnt_effigy_cage.glb', lods: ['meshy/props/burnt_effigy_cage_lod1.glb', 'meshy/props/burnt_effigy_cage_lod2.glb'], kind: 'model', heightMeters: 1.8, forward: '+z', meshopt: true },
  'meshy.props.cable_bundle': { id: 'meshy.props.cable_bundle', file: 'meshy/props/cable_bundle.glb', lods: ['meshy/props/cable_bundle_lod1.glb', 'meshy/props/cable_bundle_lod2.glb'], kind: 'model', heightMeters: 0.5, forward: '+z', meshopt: true },
  'meshy.props.cable_spool': { id: 'meshy.props.cable_spool', file: 'meshy/props/cable_spool.glb', lods: ['meshy/props/cable_spool_lod1.glb', 'meshy/props/cable_spool_lod2.glb'], kind: 'model', heightMeters: 1.6, forward: '-z', meshopt: true },
  'meshy.props.conveyor_section': { id: 'meshy.props.conveyor_section', file: 'meshy/props/conveyor_section.glb', lods: ['meshy/props/conveyor_section_lod1.glb', 'meshy/props/conveyor_section_lod2.glb'], kind: 'model', heightMeters: 2.6, forward: '-z', meshopt: true },
  'meshy.props.cooling_tower': { id: 'meshy.props.cooling_tower', file: 'meshy/props/cooling_tower.glb', lods: ['meshy/props/cooling_tower_lod1.glb', 'meshy/props/cooling_tower_lod2.glb'], kind: 'model', heightMeters: 40, forward: '-z', meshopt: true },
  'meshy.props.crane_hook': { id: 'meshy.props.crane_hook', file: 'meshy/props/crane_hook.glb', lods: ['meshy/props/crane_hook_lod1.glb', 'meshy/props/crane_hook_lod2.glb'], kind: 'model', heightMeters: 2.5, forward: '+z', meshopt: true },
  'meshy.props.damaged_radio': { id: 'meshy.props.damaged_radio', file: 'meshy/props/damaged_radio.glb', lods: ['meshy/props/damaged_radio_lod1.glb', 'meshy/props/damaged_radio_lod2.glb'], kind: 'model', heightMeters: 0.5, forward: '-z', meshopt: true },
  'meshy.props.dropship': { id: 'meshy.props.dropship', file: 'meshy/props/dropship.glb', lods: ['meshy/props/dropship_lod1.glb', 'meshy/props/dropship_lod2.glb'], kind: 'model', heightMeters: 5, forward: '-x', meshopt: true },
  'meshy.props.equipment_crates': { id: 'meshy.props.equipment_crates', file: 'meshy/props/equipment_crates.glb', lods: ['meshy/props/equipment_crates_lod1.glb', 'meshy/props/equipment_crates_lod2.glb'], kind: 'model', heightMeters: 1, forward: '+z', meshopt: true },
  'meshy.props.fallen_operator': { id: 'meshy.props.fallen_operator', file: 'meshy/props/fallen_operator.glb', lods: ['meshy/props/fallen_operator_lod1.glb', 'meshy/props/fallen_operator_lod2.glb'], kind: 'model', heightMeters: 1.2, forward: '-z', meshopt: true },
  'meshy.props.floodlight_tower': { id: 'meshy.props.floodlight_tower', file: 'meshy/props/floodlight_tower.glb', lods: ['meshy/props/floodlight_tower_lod1.glb', 'meshy/props/floodlight_tower_lod2.glb'], kind: 'model', heightMeters: 4.5, forward: '-z', meshopt: true },
  'meshy.props.forklift': { id: 'meshy.props.forklift', file: 'meshy/props/forklift.glb', lods: ['meshy/props/forklift_lod1.glb', 'meshy/props/forklift_lod2.glb'], kind: 'model', heightMeters: 2.2, forward: '+z', meshopt: true },
  'meshy.props.hazard_barrier': { id: 'meshy.props.hazard_barrier', file: 'meshy/props/hazard_barrier.glb', lods: ['meshy/props/hazard_barrier_lod1.glb', 'meshy/props/hazard_barrier_lod2.glb'], kind: 'model', heightMeters: 0.8, forward: '-z', meshopt: true },
  'meshy.props.landing_beacon': { id: 'meshy.props.landing_beacon', file: 'meshy/props/landing_beacon.glb', lods: ['meshy/props/landing_beacon_lod1.glb', 'meshy/props/landing_beacon_lod2.glb'], kind: 'model', heightMeters: 1.6, forward: '+z', meshopt: true },
  'meshy.props.lumen_growth': { id: 'meshy.props.lumen_growth', file: 'meshy/props/lumen_growth.glb', lods: ['meshy/props/lumen_growth_lod1.glb', 'meshy/props/lumen_growth_lod2.glb'], kind: 'model', heightMeters: 1.5, forward: '-z', meshopt: true },
  'meshy.props.mine_cart': { id: 'meshy.props.mine_cart', file: 'meshy/props/mine_cart.glb', lods: ['meshy/props/mine_cart_lod1.glb', 'meshy/props/mine_cart_lod2.glb'], kind: 'model', heightMeters: 1.2, forward: '+z', meshopt: true },
  'meshy.props.ore_hopper': { id: 'meshy.props.ore_hopper', file: 'meshy/props/ore_hopper.glb', lods: ['meshy/props/ore_hopper_lod1.glb', 'meshy/props/ore_hopper_lod2.glb'], kind: 'model', heightMeters: 4, forward: '+z', meshopt: true },
  'meshy.props.ore_sacks': { id: 'meshy.props.ore_sacks', file: 'meshy/props/ore_sacks.glb', lods: ['meshy/props/ore_sacks_lod1.glb', 'meshy/props/ore_sacks_lod2.glb'], kind: 'model', heightMeters: 1.2, forward: '-z', meshopt: true },
  'meshy.props.pallet_stack': { id: 'meshy.props.pallet_stack', file: 'meshy/props/pallet_stack.glb', lods: ['meshy/props/pallet_stack_lod1.glb', 'meshy/props/pallet_stack_lod2.glb'], kind: 'model', heightMeters: 2, forward: '+z', meshopt: true },
  'meshy.props.relay_console': { id: 'meshy.props.relay_console', file: 'meshy/props/relay_console.glb', lods: ['meshy/props/relay_console_lod1.glb', 'meshy/props/relay_console_lod2.glb'], kind: 'model', heightMeters: 1.4, forward: '-z', meshopt: true },
  'meshy.props.relay_uplink': { id: 'meshy.props.relay_uplink', file: 'meshy/props/relay_uplink.glb', lods: ['meshy/props/relay_uplink_lod1.glb'], kind: 'model', heightMeters: 9, forward: '-z', meshopt: true },
  'meshy.props.sandbag_wall': { id: 'meshy.props.sandbag_wall', file: 'meshy/props/sandbag_wall.glb', lods: ['meshy/props/sandbag_wall_lod1.glb', 'meshy/props/sandbag_wall_lod2.glb'], kind: 'model', heightMeters: 1.2, forward: '+z', meshopt: true },
  'meshy.props.scaffold': { id: 'meshy.props.scaffold', file: 'meshy/props/scaffold.glb', lods: ['meshy/props/scaffold_lod1.glb', 'meshy/props/scaffold_lod2.glb'], kind: 'model', heightMeters: 4, forward: '-z', meshopt: true },
  'meshy.props.server_cabinet': { id: 'meshy.props.server_cabinet', file: 'meshy/props/server_cabinet.glb', lods: ['meshy/props/server_cabinet_lod1.glb', 'meshy/props/server_cabinet_lod2.glb'], kind: 'model', heightMeters: 2, forward: '+z', meshopt: true },
  'meshy.props.shipping_container': { id: 'meshy.props.shipping_container', file: 'meshy/props/shipping_container.glb', lods: ['meshy/props/shipping_container_lod1.glb', 'meshy/props/shipping_container_lod2.glb'], kind: 'model', heightMeters: 2.6, forward: '+z', meshopt: true },
  'meshy.props.slag_boulder': { id: 'meshy.props.slag_boulder', file: 'meshy/props/slag_boulder.glb', lods: ['meshy/props/slag_boulder_lod1.glb', 'meshy/props/slag_boulder_lod2.glb'], kind: 'model', heightMeters: 1.5, forward: '+z', meshopt: true },
  'meshy.props.slag_heap': { id: 'meshy.props.slag_heap', file: 'meshy/props/slag_heap.glb', lods: ['meshy/props/slag_heap_lod1.glb', 'meshy/props/slag_heap_lod2.glb'], kind: 'model', heightMeters: 1.1, forward: '+z', meshopt: true },
  'meshy.props.slag_ladle': { id: 'meshy.props.slag_ladle', file: 'meshy/props/slag_ladle.glb', lods: ['meshy/props/slag_ladle_lod1.glb', 'meshy/props/slag_ladle_lod2.glb'], kind: 'model', heightMeters: 1.75, forward: '-z', meshopt: true },
  'meshy.props.smelter_banner': { id: 'meshy.props.smelter_banner', file: 'meshy/props/smelter_banner.glb', lods: ['meshy/props/smelter_banner_lod1.glb', 'meshy/props/smelter_banner_lod2.glb'], kind: 'model', heightMeters: 4, forward: '+z', meshopt: true },
  'meshy.props.smelter_furnace': { id: 'meshy.props.smelter_furnace', file: 'meshy/props/smelter_furnace.glb', lods: ['meshy/props/smelter_furnace_lod1.glb', 'meshy/props/smelter_furnace_lod2.glb'], kind: 'model', heightMeters: 25, forward: '-z', meshopt: true },
  'meshy.props.smelter_shrine': { id: 'meshy.props.smelter_shrine', file: 'meshy/props/smelter_shrine.glb', lods: ['meshy/props/smelter_shrine_lod1.glb', 'meshy/props/smelter_shrine_lod2.glb'], kind: 'model', heightMeters: 2, forward: '-z', meshopt: true },
  'meshy.props.supply_cache': { id: 'meshy.props.supply_cache', file: 'meshy/props/supply_cache.glb', lods: ['meshy/props/supply_cache_lod1.glb', 'meshy/props/supply_cache_lod2.glb'], kind: 'model', heightMeters: 0.6, forward: '-z', meshopt: true },
  'meshy.props.transformer': { id: 'meshy.props.transformer', file: 'meshy/props/transformer.glb', lods: ['meshy/props/transformer_lod1.glb', 'meshy/props/transformer_lod2.glb'], kind: 'model', heightMeters: 2.2, forward: '+z', meshopt: true },
  'meshy.props.valve_junction': { id: 'meshy.props.valve_junction', file: 'meshy/props/valve_junction.glb', lods: ['meshy/props/valve_junction_lod1.glb', 'meshy/props/valve_junction_lod2.glb'], kind: 'model', heightMeters: 2.5, forward: '-z', meshopt: true },
  'meshy.props.vent_grate': { id: 'meshy.props.vent_grate', file: 'meshy/props/vent_grate.glb', lods: ['meshy/props/vent_grate_lod1.glb', 'meshy/props/vent_grate_lod2.glb'], kind: 'model', heightMeters: 0.6, forward: '-z', meshopt: true },
  'meshy.props.weapon_rack_t25': { id: 'meshy.props.weapon_rack_t25', file: 'meshy/props/weapon_rack_t25.glb', lods: ['meshy/props/weapon_rack_t25_lod1.glb', 'meshy/props/weapon_rack_t25_lod2.glb'], kind: 'model', heightMeters: 1.5, forward: '-z', meshopt: true },
  'meshy.weapons.arc_scattergun': { id: 'meshy.weapons.arc_scattergun', file: 'meshy/weapons/arc_scattergun.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.coil_carbine': { id: 'meshy.weapons.coil_carbine', file: 'meshy/weapons/coil_carbine.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.service_emitter': { id: 'meshy.weapons.service_emitter', file: 'meshy/weapons/service_emitter.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.furnace_lobber': { id: 'meshy.weapons.furnace_lobber', file: 'meshy/weapons/furnace_lobber.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.induction_array': { id: 'meshy.weapons.induction_array', file: 'meshy/weapons/induction_array.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.lumen_splicer': { id: 'meshy.weapons.lumen_splicer', file: 'meshy/weapons/lumen_splicer.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.shear_caster': { id: 'meshy.weapons.shear_caster', file: 'meshy/weapons/shear_caster.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.tow_harpoon': { id: 'meshy.weapons.tow_harpoon', file: 'meshy/weapons/tow_harpoon.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.undertow_driver': { id: 'meshy.weapons.undertow_driver', file: 'meshy/weapons/undertow_driver.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.flak_culverin': { id: 'meshy.weapons.flak_culverin', file: 'meshy/weapons/flak_culverin.glb', kind: 'model', forward: '-x', meshopt: true },
  'meshy.weapons.rivet_lance': { id: 'meshy.weapons.rivet_lance', file: 'meshy/weapons/rivet_lance.glb', kind: 'model', forward: '-x', meshopt: true },


  'meshy.props.catwalk_stairs': { id: 'meshy.props.catwalk_stairs', file: 'meshy/props/catwalk_stairs.glb', lods: ['meshy/props/catwalk_stairs_lod1.glb', 'meshy/props/catwalk_stairs_lod2.glb'], kind: 'model', heightMeters: 3.0, forward: '-z', meshopt: true },
  'meshy.props.barrel_cluster': { id: 'meshy.props.barrel_cluster', file: 'meshy/props/barrel_cluster.glb', lods: ['meshy/props/barrel_cluster_lod1.glb', 'meshy/props/barrel_cluster_lod2.glb'], kind: 'model', heightMeters: 1.0, forward: '-z', meshopt: true },
  'meshy.props.steam_vent_stack': { id: 'meshy.props.steam_vent_stack', file: 'meshy/props/steam_vent_stack.glb', lods: ['meshy/props/steam_vent_stack_lod1.glb', 'meshy/props/steam_vent_stack_lod2.glb'], kind: 'model', heightMeters: 3.0, forward: '-z', meshopt: true },

  'tex.slag': { id: 'tex.slag', file: 'textures/ground/slag_ground.webp', kind: 'texture' },
  'tex.cooling_slag': { id: 'tex.cooling_slag', file: 'textures/ground/cooling_slag.webp', kind: 'texture' },
  'tex.grit': { id: 'tex.grit', file: 'textures/ground/industrial_grit.webp', kind: 'texture' },
  'tex.steel_grating': { id: 'tex.steel_grating', file: 'textures/ground/steel_grating.webp', kind: 'texture' },
  'tex.steel_plating': { id: 'tex.steel_plating', file: 'textures/ground/steel_plating.webp', kind: 'texture' },
  'tex.concrete': { id: 'tex.concrete', file: 'textures/ground/military_concrete.webp', kind: 'texture' },
  'tex.lumen': { id: 'tex.lumen', file: 'textures/ground/lumen_infested.webp', kind: 'texture' },
  ...surfaceMaps({ 'tex.slag': 'slag_ground', 'tex.grit': 'industrial_grit', 'tex.steel_grating': 'steel_grating', 'tex.steel_plating': 'steel_plating', 'tex.concrete': 'military_concrete' }),
  'tex.scorched': { id: 'tex.scorched', file: 'textures/ground/scorched_ground.webp', kind: 'texture' },

  'audio.amb.industrial': { id: 'audio.amb.industrial', file: 'audio/amb/industrial.ogg', kind: 'audio' },
  'audio.music.refinery': { id: 'audio.music.refinery', file: 'audio/music/refinery_district.ogg', kind: 'audio' },

  // --- Cinder Flats (docs/cinder-flats-plan.md) ---------------------------------------------------
  // Ashfall files copied unmodified (ids ashfall.<props|env|tex>.<name>); heights from Ashfall assets/manifest.json
  // (tyre / rim / jerrycan have no manifest height: measured estimates).
  ...ashfallProps({ crashed_lander: 3, meridian_freighter: 16, water_tanker: 3.4, fuel_station: 6, motorbike: 1.1, escape_pod: 2.4, explosive_barrel: 1.1, generator: 1.8 }),
  ...ashfallEnv({ debris_rock: 0.4, moon_rock_a: 0.6, moon_rock_b: 0.6, moon_rock_c: 0.6, old_tyre: 0.9, wheel_rim: 0.7, jerrycan: 0.5 }),
  ...ashfallTex(['ash_plain', 'cracked_asphalt', 'dry_silt', 'rail_track', 'scorched_flagstones']),
  // Meshy "later kit" props promoted from assets-src/meshy/later (heights: assets-src/meshy/manifest-later2.json).
  ...meshyProps({ burnt_hab_module: 2.0, wrecked_crawler_truck: 1.6, ash_dune_rock: 2.5, broken_pylon: 0.88, road_sign_post: 3.0, ash_ridge: 1.0, rock_ridge: 2.2, cliff_face: 5.0, wreck_ribs: 4.0, dead_lumen: 1.5, colonist_cairn: 1.2, guard_rail: 0.75, street_lamp: 5.0, fuel_seam_pipe: 1.0 }),
  // Lumen Crawler: true quadruped, rig ~0.58 w x 1.0 h x 1.86 l, length along +Z (decimated to ~6k tris).
  'meshy.enemies.lumen_crawler': { id: 'meshy.enemies.lumen_crawler', file: 'meshy/enemies/lumen_crawler.glb', kind: 'skinned', heightMeters: 1.0, clips: { idle: 'wolf_idle_fight', walk: 'wolf_walk_forward', run: 'wolf_run_fight_forward', attack: 'wolf_jump_start', death: 'wolf_dead' }, forward: '+z', meshopt: true },
  // --- Hydroponic Vaults (docs/vaults-weapons-bosses-plan.md) -----------------------------------
  // Ashfall ground textures and music copied unmodified (commit 2841758); Meshy "later kit" props at 512 px
  // (heights: assets-src/meshy/manifest-later2.json, lamp_array from manifest-final.json).
  ...ashfallTex(['vault_soil', 'lab_tiles', 'fungal_moss', 'root_mat', 'overgrown_asphalt']),
  // Ashfall props (commit 2841758), textures re-encoded at 512 px by scripts/meshy/optimize.mjs.
  ...ashfallProps({ spore_nest: 1.6, spore_feeder: 2.4, stim_pylon: 2.6, pipe_section: 1.2, control_terminal: 1.6, coolant_valve: 1.4, emergency_light: 3.2 }),
  ...meshyProps({ vault_door: 3.0, lamp_array: 1.5 }),
  // vault props: LODs written by `optimize.mjs --lods-only` (UV-aware; the earlier sloppy ones smeared)
  ...meshyProps({ grow_rack: 2.2, irrigation_tank: 2.5, infested_planter: 0.5 }),
  // Hydroponic Vaults sector dressing (assets-src/meshy/manifest-vaults.json). All face +Z; long pieces run along X.
  ...meshyProps({ great_root: 12.8, wall_duct_bay: 5.2, planting_bed: 1.3, gallery_girder: 1.8, lab_bench: 1.8, lift_cage: 6, support_column: 13, specimen_vat: 3.6 }),
  ...meshyProps({ pump_turbine: 7.5, lumen_pod_cluster: 1.3, wall_grow_bay: 5.2, seed_lock_arch: 4.6, wall_vine_growth: 7, hanging_vines: 4, cryo_seed_unit: 2.3, crop_patch: 1 }),
  ...meshyProps({ wall_breach_bay: 5.2, root_mound: 1, ceiling_debris: 1.3, overgrown_rack_tall: 3.2, ceiling_beam_roots: 2.4, ceiling_duct_cluster: 2.4, drain_grate_pump: 2.4 }),
  // Hall landmarks and variants (same manifest). The airlock opens along Z, front +Z.
  ...meshyProps({ seed_dome: 4.4, irrigation_wheel: 8, pump_manifold: 6, vault_airlock: 6, lamp_rig: 3.6, germination_tanks: 2.8 }),
  ...meshyProps({ grow_rack_wilted: 2.6, wall_fan_bay: 5.2, wall_seed_bay: 5.2, ruptured_tank: 3.4, standpipe_cluster: 4.2 }),
  'audio.music.vaults': { id: 'audio.music.vaults', file: 'audio/music/hydroponic_vaults.ogg', kind: 'audio' },
  'audio.music.cinder': { id: 'audio.music.cinder', file: 'audio/music/cinder_flats.ogg', kind: 'audio' },
};

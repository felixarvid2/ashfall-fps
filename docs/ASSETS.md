# Shipped asset provenance

Source repo: `felixarvid2/Ashfall` at commit `7c2b0a6612c1009771d298dac04f8aad21a66b3a` (read-only clone). Most files under `public/assets/` were copied from its `public/assets/` byte-for-byte; the copies were spot-checked with `cmp` and are identical. Ashfall's models, textures and audio are unmodified outputs of Ashfall's optimizer (Meshopt-compressed GLB, WebP textures, LOD files built from LOD0 with no embedded images). The exceptions are the Meshy models and textures generated for SLAGWIRE, listed in "Meshy-generated assets (2026-11-30)" and "Cinder Flats (2026-12-04)", and the photographed sky maps are listed in "Sector skies (2026-12-30)". The two earlier text-to-3D weapon models in `weapons/` are superseded and no longer referenced. "Role" is the in-game use in SLAGWIRE where the code shows one; otherwise it is the Ashfall role, marked as such.

## Meshy-generated assets (2026-11-30)

Wave 1 of the Meshy set for SLAGWIRE. Generated on 2026-11-30 through the spend gateway in `scripts/meshy/meshy.mjs`. Paths below are relative to `public/assets/`. Each row is one shipped file group: the base file plus its `_lod1` / `_lod2` files where they exist. The pipeline, ledger and rules are in `assets-src/meshy/README.md`. This section covers the 90 wave-1 shipped groups and their 190 files under `meshy/`. The 2026-12-04 additions are in "Cinder Flats (2026-12-04)" below.

Column notes:

- **Pipeline.** Concept image model, then mesh model (`meshy-7.1 remesh N` or `meshy-t2.5 smart-topology N`, where N is the target polycount), then rig check and rig (with rig type and height in metres) and animation (number of actions). `a-pose` means the concept was requested in A-pose.
- **Meshy task ids.** Ids of the accepted chain, taken from `assets-src/meshy/ledger.jsonl`. Each id is a Meshy task. The raw downloads are not kept in the repo (gitignored staging).
- **Credits.** Every paid submit made for that asset, including re-rolls and alternates. The figure in parentheses is the part spent on attempts that were not shipped.
- **Modifications.** Optimizer steps from `scripts/meshy/optimize.mjs`. The texture sizes and the absence of images in LOD files were checked by reading the shipped files. Static models get LOD1 and LOD2 with no embedded images. Skinned models get no LODs and keep their skins and clips. Viewmodel weapons get 2048 px textures; every other model gets 1024 px. Textures are WebP.

Licence: Meshy outputs are owned according to Meshy's terms for the plan the account was on when the tasks ran. The 2D art and the text-to-image concepts (`nano-banana` and `nano-banana-2` through Meshy) fall under the same terms. Plan at generation time: **verify plan** before release. Meshy's explanation of commercial use: https://help.meshy.ai/en/articles/9992001-can-i-use-meshy-assets-commercially-license-copyright-explained (not re-read for this document).

### Cards (2D)

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `meshy/cards/alloy_windings.webp` | Card illustration: Alloy Windings | concept: nano-banana-2 text-to-image | concept `01a22b80-10fb-726e-9130-f712b708c84e` | 6 | WebP 512×382 px |
| `meshy/cards/arc_covenant.webp` | Card illustration: Arc Covenant | concept: nano-banana-2 text-to-image | concept `01a22b82-1b94-71e5-a904-1c1356efeca0` | 6 | WebP 512×382 px |
| `meshy/cards/backwash.webp` | Card illustration: Backwash | concept: nano-banana-2 text-to-image | concept `01a22b83-ef26-711f-9ecc-faa0b16d166d` | 6 | WebP 512×382 px |
| `meshy/cards/breaker_fuse.webp` | Card illustration: Breaker Fuse | concept: nano-banana-2 text-to-image | concept `01a22b82-167a-70f2-a776-87e19ac0249b` | 6 | WebP 512×382 px |
| `meshy/cards/cascade_bus.webp` | Card illustration: Cascade Bus | concept: nano-banana-2 text-to-image | concept `01a22b82-a36e-7331-9730-be19b8be49c1` | 6 | WebP 512×382 px |
| `meshy/cards/chargeback.webp` | Card illustration: Chargeback | concept: nano-banana-2 text-to-image | concept `01a22b81-af77-7692-9c72-4ac819357bc4` | 6 | WebP 512×382 px |
| `meshy/cards/coil_covenant.webp` | Card illustration: Coil Covenant | concept: nano-banana-2 text-to-image | concept `01a22b87-d283-7736-be48-034fadea75da` | 12 (6 on unused re-roll/alt) | WebP 512×382 px |
| `meshy/cards/cold_chamber.webp` | Card illustration: Cold Chamber (Legendary) | concept: nano-banana-2 text-to-image | concept `01a22b83-ebb0-7722-8070-2c7b7d3c179e` | 6 | WebP 512×382 px |
| `meshy/cards/extended_cells.webp` | Card illustration: Extended Cells | concept: nano-banana-2 text-to-image | concept `01a22b80-162c-73df-81e3-2641f4fa193c` | 6 | WebP 512×382 px |
| `meshy/cards/ground_loop.webp` | Card illustration: Ground Loop | concept: nano-banana-2 text-to-image | concept `01a22b82-a817-7072-9f1c-256c7464f3a3` | 6 | WebP 512×382 px |
| `meshy/cards/hot_cycle.webp` | Card illustration: Hot Cycle | concept: nano-banana-2 text-to-image | concept `01a22b81-acdf-7182-9dda-6c8986d54fd8` | 6 | WebP 512×382 px |
| `meshy/cards/ion_fan.webp` | Card illustration: Ion Fan | concept: nano-banana-2 text-to-image | concept `01a22b83-428b-7069-bc88-1a5051eea20b` | 6 | WebP 512×382 px |
| `meshy/cards/ion_primer.webp` | Card illustration: Ion Primer | concept: nano-banana-2 text-to-image | concept `01a22b81-b20c-73a2-ab65-185f4d5c238f` | 6 | WebP 512×382 px |
| `meshy/cards/mass_driver.webp` | Card illustration: Mass Driver | concept: nano-banana-2 text-to-image | concept `01a22b82-a5c0-7357-af45-5be6e34cb30b` | 6 | WebP 512×382 px |
| `meshy/cards/quick_swap_coupler.webp` | Card illustration: Quick-Swap Coupler | concept: nano-banana-2 text-to-image | concept `01a22b80-13ff-70aa-8dfe-db94f70fa898` | 6 | WebP 512×382 px |
| `meshy/cards/reactive_liner.webp` | Card illustration: Reactive Liner | concept: nano-banana-2 text-to-image | concept `01a22b81-0431-7419-842f-e2f1d6174e1a` | 6 | WebP 512×382 px |
| `meshy/cards/repulsion_chamber.webp` | Card illustration: Repulsion Chamber | concept: nano-banana-2 text-to-image | concept `01a22b83-404f-77e1-8127-882ebb29c8a3` | 6 | WebP 512×382 px |
| `meshy/cards/rupture_relay.webp` | Card illustration: Rupture Relay (Legendary) | concept: nano-banana-2 text-to-image | concept `01a22b83-3dd5-723e-85c3-905f962bfdc9` | 6 | WebP 512×382 px |
| `meshy/cards/salvage_funnel.webp` | Card illustration: Salvage Funnel | concept: nano-banana-2 text-to-image | concept `01a22b81-01e4-7461-9a39-1588a6982b85` | 6 | WebP 512×382 px |
| `meshy/cards/step_assist.webp` | Card illustration: Step Assist | concept: nano-banana-2 text-to-image | concept `01a22b81-06ba-72ef-bcf6-afa4bb0a78e6` | 6 | WebP 512×382 px |
| `meshy/cards/caster_covenant.webp` | Card illustration: Shear Covenant | concept: nano-banana-2 text-to-image | concept `01a2c239-7854-7529-a7a2-756abc56d491` | 6 | WebP 512×382 px |
| `meshy/cards/flywheel.webp` | Card illustration: Flywheel | concept: nano-banana-2 text-to-image | concept `01a2c239-7c2d-747e-af3a-17b0c41fe671` | 6 | WebP 512×382 px |
| `meshy/cards/honed_rim.webp` | Card illustration: Honed Rim | concept: nano-banana-2 text-to-image | concept `01a2c239-7f4c-7753-99cb-d9032dd537ae` | 6 | WebP 512×382 px |
| `meshy/cards/harpoon_covenant.webp` | Card illustration: Winch Covenant | concept: nano-banana-2 text-to-image | concept `01a2c239-823a-7203-8361-2d3b7a825644` | 6 | WebP 512×382 px |
| `meshy/cards/barbed_line.webp` | Card illustration: Barbed Line | concept: nano-banana-2 text-to-image | concept `01a2c239-8571-76a5-af89-83883dacd663` | 6 | WebP 512×382 px |
| `meshy/cards/wrecking_tow.webp` | Card illustration: Wrecking Tow | concept: nano-banana-2 text-to-image | concept `01a2c23b-b34b-715c-a9f0-639c9497b834` | 12 (6 on the unused first take) | WebP 512×382 px |
| `meshy/cards/undertow_covenant.webp` | Card illustration: Undertow Covenant | concept: nano-banana-2 text-to-image | concept `01a2c292-ffe4-7024-9766-d97a0f6e00c2` | 6 | WebP 512×382 px |
| `meshy/cards/deep_well.webp` | Card illustration: Deep Well | concept: nano-banana-2 text-to-image | concept `01a2c293-02e6-7346-8bdd-b1b168fc8e84` | 6 | WebP 512×382 px |
| `meshy/cards/crush_depth.webp` | Card illustration: Crush Depth | concept: nano-banana-2 text-to-image | concept `01a2c293-0613-736e-b0d7-22ba4144ac50` | 6 | WebP 512×382 px |
| `meshy/cards/flak_covenant.webp` | Card illustration: Flak Covenant | concept: nano-banana-2 text-to-image | concept `01a2c293-09a2-71ca-93af-74280d86c24d` | 6 | WebP 512×382 px |
| `meshy/cards/proximity_net.webp` | Card illustration: Proximity Net | concept: nano-banana-2 text-to-image | concept `01a2c293-0ce4-70aa-913a-3913be59b624` | 6 | WebP 512×382 px |
| `meshy/cards/aftershock.webp` | Card illustration: Aftershock | concept: nano-banana-2 text-to-image | concept `01a2c293-0f92-73a3-8a37-d3966a370cd2` | 6 | WebP 512×382 px |


### Enemies

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `meshy/enemies/fire_bloater.glb` | Fire Bloater (later variant, explosion telegraph = tell clip, 2.8 s) | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 15000 (a-pose) → rig: biped, 1.85 m → animation: 5 actions | concept `01a22b80-fa1a-7466-9271-46a6a698e609`; mesh `01a22b83-7566-72f2-8b30-cce5ea0d7c0c`; rig-check `01a22b85-ff4e-766b-b39f-1b4895329060`; rig `01a22b86-65ba-74a1-94f2-dc9feab81919`; anim `01a22b87-660f-764f-9b70-5796f7568c1a` | 57 | embedded WebP textures, max edge 1024 px (verified); meshopt; no LODs (skinned); skinned: 1 skin(s), 5 clips, no re-pivot |
| `meshy/enemies/flame_drone.glb` (+ LODs) | Flame Drone (ranged hover); animate hover procedurally | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 12000 | concept `01a22b7f-f141-70a2-8551-d03caedaaac5`; mesh `01a22b80-cf0a-766c-874d-5958844829b6` | 36 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/enemies/scorched_miner.glb` | Third Scorched Walker look (walker variant) | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 15000 (a-pose) → rig: biped, 1.75 m → animation: 6 actions | concept `01a22b7f-d184-72c8-a41a-ae1f995721fd`; mesh `01a22b80-aa71-7566-8088-b015487f9e78`; rig-check `01a22b82-6414-7386-8dbe-816f995c7b98`; rig `01a22b82-b778-7520-be46-c6492b3d748a`; anim `01a22b83-5d6c-7694-ac51-4b75c35b742f` | 60 | embedded WebP textures, max edge 1024 px (verified); meshopt; no LODs (skinned); skinned: 1 skin(s), 6 clips, no re-pivot Simplified to ~6k tris (hound ~8k) for crowd budget (2026-11-30). |
| `meshy/enemies/slag_hound.glb` | Slag Hound quadruped enemy (pilot; `meshy.enemies.slag_hound`) | concept: nano-banana text-to-image → mesh: meshy-7.1 remesh 20000 → rig: quadruped, 1 m → animation: 5 actions | concept `01a22b73-7fd0-7133-bb3b-22e6aa2ad5a3`; mesh `01a22b74-db3f-751e-aa85-a90e710728b4`; rig-check `01a22b78-c781-75b7-b775-caa47bcad42a`; rig `01a22b79-0687-76ac-a751-c789bda8bb56`; anim `01a22b79-bc65-72cf-b858-2aa977167dd8` | 54 | embedded WebP textures, max edge 1024 px (verified); meshopt; no LODs (skinned); skinned: 1 skin(s), 5 clips, no re-pivot Simplified to ~6k tris (hound ~8k) for crowd budget (2026-11-30). |
| `meshy/enemies/slagborn.glb` | Slagborn (later heavy, holds a lane) | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 15000 (a-pose) → rig: biped, 2.4 m → animation: 5 actions | concept `01a22b82-e1d2-751d-af60-fd0d71c4536d`; mesh `01a22b83-9b30-7249-a512-c50958b1dab9`; rig-check `01a22b86-0ebe-74c0-b7cf-26a7314c0a58`; rig `01a22b86-94e3-738f-960a-7db3f14d7cd4`; anim `01a22b87-7e1d-701a-83a3-adcc3fc1f913` | 57 | embedded WebP textures, max edge 1024 px (verified); meshopt; no LODs (skinned); skinned: 1 skin(s), 5 clips, no re-pivot |
| `meshy/enemies/smelter_priest.glb` | Smelter Priest (elite walker) | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 15000 (a-pose) → rig: biped, 2 m → animation: 6 actions | concept `01a22b87-a57d-7245-abe2-d003750e41e8`; mesh `01a22b88-1199-76d1-b98f-3606bdb4cfe7`; rig-check `01a22b8a-0f78-7099-94a8-c5e7c94f3bc3`; rig `01a22b8a-373d-7609-82bc-462e942e3b9c`; anim `01a22b8a-c20d-727b-82ac-f6823786604b` | 60 | embedded WebP textures, max edge 1024 px (verified); meshopt; no LODs (skinned); skinned: 1 skin(s), 6 clips, no re-pivot Simplified to ~6k tris (hound ~8k) for crowd budget (2026-11-30). |
| `meshy/enemies/smelter_zealot.glb` | Smelter Zealot biped enemy (pilot; `meshy.enemies.smelter_zealot`) | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 20000 (a-pose) → rig: biped, 1.75 m → animation: 6 actions | concept `01a22b73-81b2-7488-bc25-b0c4def4b62a`; mesh `01a22b75-1e5c-72df-bf70-b6b6efea7726`; rig-check `01a22b78-c599-71a1-b4cc-38e8e0fa8715`; rig `01a22b78-f492-73fb-8add-38db89e649a7`; anim `01a22b79-b9ae-7798-bb4d-74e315578453` | 60 | embedded WebP textures, max edge 1024 px (verified); meshopt; no LODs (skinned); skinned: 1 skin(s), 6 clips, no re-pivot Simplified to ~6k tris (hound ~8k) for crowd budget (2026-11-30). |
| `meshy/enemies/lumen_crawler.glb` (no LODs) | Lumen Crawler burrowing ambush enemy (Cinder Flats). Quadruped, built from `lumen_crawler_v2` | concept: nano-banana text-to-image → mesh: meshy-7.1 remesh 15000 → rig-check → rig: quadruped → animation: 5 actions (walk, run, idle, jump, death) | concept `01a22b8f-affc-73c3-90d2-b7bdad20f174`; mesh `01a22b90-149e-751c-a763-446572d92d74`; rig-check `01a22b92-8d1f-74f0-9351-6c288ca87730`; rig `01a22b93-813f-7234-a4c0-9e0c87c5c5c4`; anim `01a22b94-0583-7708-9def-7e5373d09229` | 59 (5 on unused rig attempt `01a22b92-aa9d-755b-bb54-491003df4d37`, first call with the wrong parameter, and then redone) | skinned: 1 skin, 5 clips, no LODs; simplified to about 6k tris with `scripts/meshy/optimize.mjs` (build record; source manifest 15,482 tris; not re-counted for this table) |


### Pickups

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `meshy/pickups/arc_charge.glb` (+ LODs) | Arc charge ammo pickup | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 3000 | concept `01a22b7f-c260-77bc-9e8e-403b1a57815b`; mesh `01a22b80-670f-7292-ad4e-33899696d3aa` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/pickups/coil_cell.glb` (+ LODs) | Coil cell ammo pickup (pilot; `meshy.pickups.coil_cell`) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 3000 | concept `01a22b73-8ba3-7662-b67d-aaf90d4fccad`; mesh `01a22b74-d66e-77e9-928c-0a1ecf0debcc` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/pickups/health_kit.glb` (+ LODs) | Health pickup | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 3000 | concept `01a22b7f-c4ae-7553-972b-a28e960a190f`; mesh `01a22b80-6d94-71c4-ba26-f07ad807af7e` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/pickups/salvage.glb` (+ LODs) | Salvage pickup | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 3000 | concept `01a22b93-ba59-76d1-9a05-dd4a651bc8d8`; mesh `01a22b94-21b7-753d-a2c3-bf77fc40a2e0` | 36 (18 on unused re-roll/alt) | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |


### Props

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `meshy/props/antenna_array.glb` (+ LODs) | Relay approach: antenna cluster | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 14000 | concept `01a22b96-2d95-76f0-90a8-88b15f5e611b`; mesh `01a22b96-b229-75aa-917f-b5510c4bcaa9` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/barrel_cluster.glb` (+ LODs) | Cluster of five rusty fuel drums, one tipped over; cover and hazard dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b9e-d973-76c7-9ecf-a3a5e9050985`; mesh `01a22b9f-b902-7106-a071-77aaf3b635a7` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/blast_gate.glb` (+ LODs) | Sector blast gate | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b93-b823-7154-a894-84d43ecb5203`; mesh `01a22b94-1ba4-7160-87a8-be454c1c52f5` | 36 (18 on unused re-roll/alt) | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/broken_pipe.glb` (+ LODs) | Slag Fields: broken pipeline on supports | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b95-53cf-75bb-afd1-eaf512e6a5db`; mesh `01a22b96-272f-7758-b0e3-59a02946ac1f` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/burnt_effigy_cage.glb` (+ LODs) | Smelter lore: hanging iron cage with burnt bundle | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b9b-06b1-77be-af19-c05d7f2bb715`; mesh `01a22b9b-940c-729f-9b7f-bf235b0c5a77` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/cable_bundle.glb` (+ LODs) | Relay approach: cable bundle on tray (floor clutter) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b97-807a-753d-8e32-a37399481773`; mesh `01a22b98-b647-75f7-b09c-950425984ce5` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/cable_spool.glb` (+ LODs) | Cable spool dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b8e-0db3-7325-9aad-54a884c7e5d7`; mesh `01a22b8f-02ad-736c-a5a3-6a04b2588c93` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/catwalk_stairs.glb` (+ LODs) | Catwalk access staircase with handrails, about 3 m rise; cover and vertical traversal set piece | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b9e-57a3-7244-8028-55356d684daf`; mesh `01a22b9e-ba3d-7157-a0e9-e4243066a358` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/conveyor_section.glb` (+ LODs) | Yard central cover conveyor | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 15000 | concept `01a22b86-4396-7465-ba63-e5d085fee78b`; mesh `01a22b87-47d8-722a-aa97-55f2c04ca0a7` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/cooling_tower.glb` (+ LODs) | Distant landmark cooling tower | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 20000 | concept `01a22b90-1b02-7716-93d9-c86ee599a8c4`; mesh `01a22b91-1018-736e-bcb6-13aa1590d750` | 36 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/crane_hook.glb` (+ LODs) | Slag Fields: fallen crane hook block with chain | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 14000 | concept `01a22b94-bbca-7417-b1c4-d7e23f34a7a7`; mesh `01a22b95-4e14-73ac-9336-565d4706280d` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/damaged_radio.glb` (+ LODs) | Story prop: damaged field radio | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 5000 | concept `01a22b84-85f8-774d-a4aa-56f67d257fd4`; mesh `01a22b85-8b9e-74a5-9334-0fee6919df58` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/dropship.glb` (+ LODs) | Extraction dropship on pad | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 20000 | concept `01a22b81-6665-7411-abc4-10e5d932c325`; mesh `01a22b81-ed84-7277-b27a-5397e5a09ff5` | 36 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/equipment_crates.glb` (+ LODs) | Extraction: recovery gear case stack | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b9a-73be-76ec-ab05-97f3908797e6`; mesh `01a22b9b-0194-74d2-9986-b873215b73ef` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/fallen_operator.glb` (+ LODs) | Story prop: fallen operator | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 20000 | concept `01a22b81-68cd-7374-b706-5693526e3a3a`; mesh `01a22b81-f983-735f-8165-b7084f4ccae2` | 36 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/floodlight_tower.glb` (+ LODs) | Floodlight tower dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b8b-34e5-7024-b92a-37a0f4a91b4e`; mesh `01a22b8d-12d4-7098-adcb-64a1ab7cef19` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/forklift.glb` (+ LODs) | Yard: abandoned scorched forklift cover | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 14000 | concept `01a22b8f-ceb0-7690-81e8-6009e806ca83`; mesh `01a22b90-63f2-753a-8d3c-df0d4c819cd6` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/hazard_barrier.glb` (+ LODs) | Jersey barrier cover | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b88-52c6-777b-a160-eca1d31aff19`; mesh `01a22b8a-32d9-76c1-a31b-51593593f562` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/landing_beacon.glb` (+ LODs) | Extraction: landing beacon | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b99-e34d-74a6-8453-65200acd2908`; mesh `01a22b9a-6e77-7727-9181-ac416878d820` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/lumen_growth.glb` (+ LODs) | Lumen growth dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 9000 | concept `01a22b8b-39ca-74c7-977d-725ce45817d4`; mesh `01a22b8d-1d29-711e-9a47-cc0e0365c386` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/mine_cart.glb` (+ LODs) | Slag Fields: mine cart on rail stub | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b93-bd9d-746e-955b-13bbe41381b5`; mesh `01a22b94-4016-72f8-afcd-754e1b37c245` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/ore_hopper.glb` (+ LODs) | Yard: tall ore hopper on legs | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 14000 | concept `01a22b91-d4bc-712d-968a-8615cb266b99`; mesh `01a22b92-5fc0-76b3-8ada-985c9fdb8018` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/ore_sacks.glb` (+ LODs) | Ore sacks dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b8e-0b0d-77ab-9cec-514dd85c44e2`; mesh `01a22b8e-fd84-74ce-a32f-8e0aff9adef1` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/pallet_stack.glb` (+ LODs) | Yard: stacked crates on pallet | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b8f-e522-7690-87a8-3ca2d755a948`; mesh `01a22b91-3903-7761-b8fd-bb27c0e1a434` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/relay_console.glb` (+ LODs) | Shutdown terminal with lever | concept: nano-banana-2 text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b84-80ef-740a-803e-a2b47bab2244`; mesh `01a22b85-7fed-7038-88c9-e6465b294d81` | 21 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/relay_uplink.glb` (+ LODs) | Objective: relay uplink to cut | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 20000 | concept `01a22b81-63da-762e-ba0f-b87cfe0fbada`; mesh `01a22b81-e7b0-70f1-9a0c-e4158c8410f8` | 36 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/sandbag_wall.glb` (+ LODs) | Relay approach: recovery team barricade | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b99-0d5c-758e-853e-7aff50409b35`; mesh `01a22b99-dd31-751f-a93a-a4d47222c5f0` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/scaffold.glb` (+ LODs) | Scaffold dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 15000 | concept `01a22b8e-104a-773d-be1b-94f6583d33d6`; mesh `01a22b8f-088c-74bc-83e5-2666230927f6` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/server_cabinet.glb` (+ LODs) | Relay approach: relay electronics cabinet | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b98-bac1-72a1-badd-d8e14a5fc9d8`; mesh `01a22b99-06df-739b-b10a-fb4f69c16e1e` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/shipping_container.glb` (+ LODs) | Yard: container cover/skyline | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b8f-b25a-76ba-bc3a-4fc321c4dec5`; mesh `01a22b90-5dc1-77a6-b8dd-fd43acfba40d` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/slag_boulder.glb` (+ LODs) | Slag Fields: slag boulder cover | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 6000 | concept `01a22b92-bd2a-7163-b8cb-34b14b81c875`; mesh `01a22b92-fa80-74ba-902a-217f5459f4a8` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/slag_heap.glb` (+ LODs) | Slag Fields: cooled slag mound with molten cracks | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b91-f28c-7380-89f7-1ab12a02927c`; mesh `01a22b92-65b5-73fc-892c-be3687faa9a7` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/slag_ladle.glb` (+ LODs) | Slag ladle cart dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b88-557a-73ca-a730-cff66ec93e68`; mesh `01a22b8a-4997-7648-b236-24167585aa86` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/smelter_banner.glb` (+ LODs) | Smelter lore: scorched flame banner on iron pole | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b9b-9966-7558-8aeb-a3d56ea22d38`; mesh `01a22b9c-401b-7321-8056-c00781d0f8f7` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/smelter_furnace.glb` (+ LODs) | Distant landmark smelter furnace | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 20000 | concept `01a22b90-1d69-71f7-bae7-48e82dccbca0`; mesh `01a22b91-16df-76ea-808d-118d2d4919cc` | 36 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/smelter_shrine.glb` (+ LODs) | Smelter cult shrine dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b8b-374b-754f-9e9c-2a3acf6392e3`; mesh `01a22b8d-1816-7031-8121-aed2619be5b3` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/steam_vent_stack.glb` (+ LODs) | Slag-field steam vent: clustered exhaust pipes with rusted cap and valve, about 3 m | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b9f-dba9-73c1-919c-4785f1b15ef4`; mesh `01a22ba0-ca57-74b7-b982-4e0337a56fd6` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/supply_cache.glb` (+ LODs) | Supply cache crate | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 6000 | concept `01a22b84-8360-72d3-abf9-fa453152542c`; mesh `01a22b85-8635-7757-a888-2d7aec70038e` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/transformer.glb` (+ LODs) | Relay approach: transformer with Lumen crystals | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b96-b72a-7368-a1c8-aa42012d705c`; mesh `01a22b97-1e28-7618-a8bb-bfcb5b4c5753` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/valve_junction.glb` (+ LODs) | Pipe valve junction dressing | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a22b88-57d4-7232-a10e-0634ea72220a`; mesh `01a22b8a-4f94-75bd-896f-81a76774e54b` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/vent_grate.glb` (+ LODs) | Slag vent grate (floor hazard dressing) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b86-4600-76a4-a5a5-6ec971749332`; mesh `01a22b87-4d19-7568-b4ae-272865768d07` | 18 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/weapon_rack_t25.glb` (+ LODs) | Weapon rack prop (pilot, smart-topology mesh; `meshy.props.weapon_rack_t25`) | concept: nano-banana-2 text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b73-8f4b-75a4-b784-428e3e757628`; mesh `01a22b74-c9ba-709c-be05-0dc65790dcb0` | 21 | embedded WebP textures, max edge 1024 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; base-pivoted, y min = 0 |
| `meshy/props/ash_dune_rock.glb` (+ LODs) | Cinder Flats: wind-carved rock half buried in ash | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a22b94-7497-70ff-801b-b152f1dfab7d`; mesh `01a22b94-c1cf-7056-964c-ba18597799a0` | 18 | static, base-pivoted; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/broken_pylon.glb` (+ LODs) | Cinder Flats: toppled power pylon section (~4 m long) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b94-a936-77c6-9d2d-229073ac6eaa`; mesh `01a22b95-0753-7026-9277-b86037c4545b` | 18 | static, base-pivoted; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/burnt_hab_module.glb` (+ LODs) | Cinder Flats: collapsed prefab colony habitat | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b90-37d3-74cf-a1da-77f659bc0664`; mesh `01a22b90-f4a8-7521-97b9-a0ed4b3b4384` | 18 | static, base-pivoted; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/road_sign_post.glb` (+ LODs) | Cinder Flats: bent road sign post, blank plate | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 6000 | concept `01a22b95-79d1-754a-bdf2-5a4083c3f26c`; mesh `01a22b95-eb8d-7784-9fad-1719a6335349` | 18 | static, base-pivoted; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/wrecked_crawler_truck.glb` (+ LODs) | Cinder Flats: burnt mining crawler vehicle (~3.2 m long) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a22b90-7df4-75a6-aade-6588e399bbaa`; mesh `01a22b91-0889-75ca-931d-992cdadebd77` | 18 | static, base-pivoted; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/ash_ridge.glb` (+ LODs) | Cinder Flats: wind-carved ash dune ridge; softens mesa bases and breaks flat ground | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a241bd-643c-7308-8d1b-31c3f6158434`; mesh `01a241bd-d7ab-71f2-9592-7561dcf1370b` | 18 | smart-topology textured; `optimize.mjs --height 1`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/rock_ridge.glb` (+ LODs) | Cinder Flats: eroded dark rock outcrop with ash drifts (mesa tops and edges) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a241bd-7747-70bb-8351-ebc10cead60a`; mesh `01a241bd-dc7d-77bd-a988-9b56cd6949d7` | 18 | smart-topology textured; `optimize.mjs --height 2.2`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/cliff_face.glb` (+ LODs) | Cinder Flats: weathered rock cliff slab for the perimeter cliff boxes | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 12000 | concept `01a241bd-79d8-76f8-882e-b556abca2770`; mesh `01a241bd-e227-7582-82ba-9e22888d246c` | 18 | smart-topology textured; `optimize.mjs --height 5`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/wreck_ribs.glb` (+ LODs) | Cinder Flats: half-buried crashed hauler ribs on an ash mound (mid-scale cover) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 10000 | concept `01a241c3-4001-772b-bb4e-33149c5748c3`; mesh `01a241c3-b650-7761-b004-eea22239f912` | 18 | smart-topology textured; `optimize.mjs --height 4`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/dead_lumen.glb` (+ LODs) | Cinder Flats: dead ash-covered Lumen crystal husks, faint green core | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 6000 | concept `01a241c3-4236-7188-9421-b8d6b34b22db`; mesh `01a241c3-bd13-73a4-ab93-9ee635c81765` | 18 | smart-topology textured; `optimize.mjs --height 1.5`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/colonist_cairn.glb` (+ LODs) | Cinder Flats: stone cairn grave marker with scrap plate | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 6000 | concept `01a241c3-4522-75e7-b078-d463854bdd81`; mesh `01a241c3-c4c8-735b-8f2c-ac3dd3f96a7f` | 18 | smart-topology textured; `optimize.mjs --height 1.2`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/guard_rail.glb` (+ LODs) | Cinder Flats: bent highway guard-rail segment (about 4.1 m long, long axis X) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a241c4-4dfe-72c8-bc1b-d6b62ad0c1ec`; mesh `01a241c5-c763-7222-8407-53eab1bc27fa` | 18 | smart-topology textured; `optimize.mjs --height 0.75`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/street_lamp.glb` (+ LODs) | Cinder Flats: broken, leaning colony street lamp post | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a241c4-5077-705e-ba78-2316fae69592`; mesh `01a241c5-cc58-701e-acfb-a32685d2b781` | 18 | smart-topology textured; `optimize.mjs --height 5`; meshopt; LOD1/LOD2 (static, no images) |
| `meshy/props/fuel_seam_pipe.glb` (+ LODs) | Cinder Flats: cracked half-buried fuel pipeline section (about 4 m, axis X) | concept: nano-banana text-to-image → mesh: meshy-t2.5 smart-topology 8000 | concept `01a241c4-547f-76e9-b572-1089f00c2499`; mesh `01a241c5-d0f7-7031-8bc2-c6b49345462c` | 18 | smart-topology textured; `optimize.mjs --height 1`; meshopt; LOD1/LOD2 (static, no images) |


### Ground textures (2D)

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `assets-src/meshy/textures/conveyor_rubber.webp` | Ground texture: conveyor belt rubber with grime, 1024 px. Accepted; 2x2 tile check passes. | concept: nano-banana text-to-image | concept `01a22b84-dd13-7699-b33e-7b294e54d60b` | 3 | WebP 1024×1024 px; **not shipped** (no consumer yet) |
| `assets-src/meshy/textures/hazard_floor.webp` | Ground texture: worn yellow-black hazard-stripe steel floor plate, 1024 px. Accepted; 2x2 tile check passes. | concept: nano-banana text-to-image | concept `01a22b84-6280-729f-a4dd-47710dfee604` | 3 | WebP 1024×1024 px; **not shipped** (no consumer yet) |
| `assets-src/meshy/textures/oil_concrete.webp` | Ground texture: oil-stained concrete, 1024 px. Raw seam showed a visible edge; shipped version has a 96 px cross-fade on both axes (2x2 check passes). | concept: nano-banana text-to-image | concept `01a22b84-df8c-72b9-a12d-05cd6f42052a` | 3 | WebP 1024×1024 px; **not shipped** (no consumer yet) |
| `assets-src/meshy/textures/rusted_plate.webp` | Ground texture: rusted riveted steel plate, 1024 px. Shipped as a crop of the re-roll interior (raw image had a grey margin, not edge-to-edge). 2x2 check passes. | concept: nano-banana text-to-image | concept `01a22b84-da7c-7270-a69c-eafa722c632f` | 6 (3 on unused re-roll/alt) | WebP 1024×1024 px; **not shipped** (no consumer yet) |
| `assets-src/meshy/textures/steel_grating.webp` | Ground texture: steel grating over darkness, 1024 px. Shipped as a crop of the first attempt (black void); the re-roll had a grey margin. 2x2 check passes. | concept: nano-banana text-to-image | concept `01a22b85-4b9d-7484-8e88-de305bd9fa76` | 6 (3 on unused re-roll/alt) | WebP 1024×1024 px; **not shipped** (no consumer yet) |


### UI art (2D)

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `meshy/ui/enemy_codex_loader.webp` | enemy_codex_loader | concept: nano-banana-2 text-to-image | concept `01a22b91-553f-7440-aae3-7195c39e37cf` | 6 | WebP 1024×765 px |
| `meshy/ui/enemy_codex_walker.webp` | enemy_codex_walker | concept: nano-banana-2 text-to-image | concept `01a22b91-3587-7780-ac17-86726eacf909` | 6 | WebP 1024×765 px |
| `meshy/ui/keyart.webp` | Menu key art B, chosen: 16:9, upscaled 1376 to 1920 px | concept: nano-banana-2 text-to-image | concept `01a22b84-5fde-77dc-9615-7ae7854bf09c` | 12 (6 on unused re-roll/alt) | WebP 1920×1072 px |
| `meshy/ui/loading_bg.webp` | loading_bg | concept: nano-banana-2 text-to-image | concept `01a22b90-74d6-7663-8c94-05163ab935e2` | 6 | WebP 1920×1072 px |
| `meshy/ui/results_dead.webp` | results_dead | concept: nano-banana-2 text-to-image | concept `01a22b90-593a-7419-8836-c1aad68688ce` | 6 | WebP 1920×1072 px |
| `meshy/ui/results_extracted.webp` | results_extracted | concept: nano-banana-2 text-to-image | concept `01a22b90-cae2-7226-81d5-d7b101c14c6b` | 12 (6 on unused re-roll/alt) | WebP 1920×1072 px |
| `meshy/ui/sector_relay.webp` | sector_relay | concept: nano-banana-2 text-to-image | concept `01a22b8f-efc9-74dc-9bbd-5add820bff03` | 6 | WebP 1920×1072 px |
| `meshy/ui/sector_slag.webp` | sector_slag | concept: nano-banana-2 text-to-image | concept `01a22b8f-d1de-711e-9358-23084ed0f1ba` | 6 | WebP 1920×1072 px |
| `meshy/ui/sector_yard.webp` | sector_yard | concept: nano-banana-2 text-to-image | concept `01a22b8f-b5ad-7276-9ae6-77416efb3e46` | 6 | WebP 1920×1072 px |
| `meshy/ui/sector_cinder.webp` | Sector art: Cinder Flats (`ui/sector_cinder.webp` in `src/ui/art.ts`) | concept: nano-banana-2 text-to-image | concept `01a241a3-b594-7680-bf54-deaa1d1f53d2` | 6 | WebP 1920×1080 px |


### Weapons

| Shipped path | Role in game | Pipeline | Meshy task ids | Credits | Modifications |
|---|---|---|---|---|---|
| `meshy/weapons/arc_scattergun.glb` | Arc Scattergun held viewmodel; 2026-12-29 quality re-roll replacing the 2026-11-30 pilot mesh (it read as a small dark lump at the HUD-safe size) | concept: nano-banana-2 text-to-image → mesh: meshy-7.5 remesh 30000 | concept `01a2c2b0-827d-70ec-9436-c1105639d375`; mesh `01a2c2b0-db5b-7311-a667-40d394ebdd22` | 36 | embedded WebP textures, max edge 2048 px; meshopt; no LOD files; muzzle at -X, bbox-centre pivot |
| `meshy/weapons/coil_carbine.glb` (+ LODs) | Coil Carbine (main weapon 1) held viewmodel; replaces text-to-3D public/assets/weapons/coil_carbine.glb | concept: nano-banana-2 text-to-image → mesh: meshy-7.1 remesh 30000 | concept `01a22b7f-b2b3-73a5-8cf1-2a5c5c7aeb56`; mesh `01a22b80-3f25-748f-b5b5-a7d7067b28be` | 36 | embedded WebP textures, max edge 2048 px (verified); meshopt; LOD1/LOD2 (static, no images); 2 LOD files; barrel on X, muzzle at -X, bbox-centre pivot (see manifest) |
| `meshy/weapons/shear_caster.glb` | Shear Caster held viewmodel (Slag Fields rack; ricocheting saw blades) | concept: nano-banana-2 text-to-image → mesh: meshy-7.5 remesh 30000 | concept `01a2c22d-e16c-7392-b3c9-9ee20bf0005c`; mesh `01a2c22f-27ca-751d-af27-9bdfaa28304b` | 36 | embedded WebP textures, max edge 2048 px; meshopt; no LOD files; muzzle at -X, bbox-centre pivot |
| `meshy/weapons/tow_harpoon.glb` | Tow Harpoon held viewmodel (Cinder Flats rack; winch harpoon) | concept: nano-banana-2 text-to-image → mesh: meshy-7.5 remesh 30000 | concept `01a2c22d-e51f-7450-9b28-1a775bc6d1d2`; mesh `01a2c22f-3061-7498-8453-4c3848fb5353` | 36 | embedded WebP textures, max edge 2048 px; meshopt; no LOD files; muzzle at -X, bbox-centre pivot |
| `meshy/weapons/service_emitter.glb` | Service Emitter (backup, Q): compact pulse tool; replaces the 2026-11-30 wrist gauntlet | concept: nano-banana-2 text-to-image → mesh: meshy-7.5 remesh 30000 | concept `01a2c22d-e81d-7605-9422-7988ee13c88c`; mesh `01a2c22f-3903-70cf-b295-d3c18abbab3d` | 36 | embedded WebP textures, max edge 2048 px; meshopt; no LOD files; muzzle at -X, bbox-centre pivot |
| `meshy/weapons/undertow_driver.glb` | Undertow Driver held viewmodel (relay approach rack; gravity-well charges) | concept: nano-banana-2 text-to-image → mesh: meshy-7.5 remesh 30000 | concept `01a2c286-ef37-7340-b848-799293b015d3`; mesh `01a2c287-5118-766b-a8be-cf9e0d278167` | 36 | embedded WebP textures, max edge 2048 px; meshopt; no LOD files; muzzle at -X, bbox-centre pivot |
| `meshy/weapons/flak_culverin.glb` | Flak Culverin held viewmodel (Conveyor Yard rack; airburst shells) | concept: nano-banana-2 text-to-image → mesh: meshy-7.5 remesh 30000 | concept `01a2c286-f390-701e-9beb-67bca063d606`; mesh `01a2c287-58ab-7141-b0e7-6e30cb3bf098` | 36 | embedded WebP textures, max edge 2048 px; meshopt; no LOD files; muzzle at -X, bbox-centre pivot |

### Not shipped (`assets-src/meshy/later/**` and alternates)

These files exist in the repo and are not under `public/assets/`, so the build does not ship them. Each one is listed in `assets-src/meshy/manifest-*.json` under `later`.

- **Enemies:** `lumen_crawler` (static only, not rigged; not shipped). `lumen_crawler_v2` is shipped now as `meshy/enemies/lumen_crawler.glb` (see "Cinder Flats (2026-12-04)").
- **Props:** `grow_rack`, `infested_planter`, `irrigation_tank`, `lamp_array`, `vault_door`. Each is 18 credits except `grow_rack` (21). `ash_dune_rock`, `broken_pylon`, `burnt_hab_module`, `road_sign_post` and `wrecked_crawler_truck` are shipped now (see "Cinder Flats (2026-12-04)").
- **Weapons:** `furnace_lobber`, `induction_array`, `lumen_splicer`, `rivet_lance`. Each is 36 credits.
- **Pilot alternate:** `weapon_rack_71` (meshy-7.1 mesh of the weapon rack concept, 30 credits). Not shipped; `weapon_rack_t25` is the shipped version.
- **Art alternate:** `keyart_a` (menu key art A, 6 credits). Not shipped; `keyart_b` is `ui/keyart.webp`.

## Cinder Flats (2026-12-04)

Added for the Cinder Flats sector. The rows are in the tables above (Meshy props, enemies and UI; Environment and props; Textures; Audio).

- **Meshy, tag cinder (generated 2026-12-04):** nine props (`ash_ridge`, `rock_ridge`, `cliff_face`, `wreck_ribs`, `dead_lumen`, `colonist_cairn`, `guard_rail`, `street_lamp`, `fuel_seam_pipe`) and the sector art `ui/sector_cinder.webp`. Each prop is 3 credits for the concept plus 15 for image-to-3D, so 18. The sector art is 6. Tag cinder spent 168 of its 400 cap (`meshy.mjs spend`, read-only). The task ids are in `assets-src/meshy/manifest-cinder.json` and `manifest-art2d_b.json` (the sector art entry has no task list, so its id comes from `ledger.jsonl`).
- **Meshy, promoted from `later/` (generated 2026-11-30, tag later2):** `burnt_hab_module`, `wrecked_crawler_truck`, `ash_dune_rock`, `broken_pylon`, `road_sign_post`, and `enemies/lumen_crawler.glb`. The crawler is `lumen_crawler_v2` (59 credits, including 5 on an unused first rig attempt). These were paid under tag later2, not cinder, so they are not in the 168. Task ids are in `assets-src/meshy/manifest-later2.json`.
- **Ashfall copies (commit 7c2b0a6):** the eight Ashfall Meshy props and `debris_rock` (Environment and props), seven Poly Haven CC0 models (`moon_rock_a/b/c`, `old_tyre`, `wheel_rim`, `jerrycan`; same table), five ground textures (Textures), and the Cinder Flats music track (Audio). The Ashfall decision entry quoted in Textures (2026-10-03) covers Ashfall's Cinder set; it does not state the origin of these five textures, so they are marked "Not recorded".
- **Licences:** Meshy outputs follow Meshy's terms for the plan at generation time (**verify plan**, as for wave 1). Ground textures: licence not recorded (verify). Music: CC0 per Ashfall `docs/credits.md`.
- **Shipped `meshy/` tree:** `find public/assets/meshy -type f` now gives 223 files, 193 of them GLB. The wave-1 figures in the Meshy section above were not recounted.

## Environment and props

Each LOD file (`_lod1`, `_lod2`) is shipped alongside its base file and has the same source, task and licence as the base.

| Shipped path | Source path / commit or generation task | Creator / generator | Licence | Modifications | Attribution required | Role |
|---|---|---|---|---|---|---|
| `environment/smokestack.glb` (+ `_lod1`, `_lod2`) | Ashfall `public/assets/environment/smokestack.glb` @ 7c2b0a6. Meshy preview `01a1008f-35c5-756c-afa4-f8e2f582decf`, refine `01a10170-6d75-73aa-91bc-7630b83a57b3` (30 credits, manifest total) | Meshy AI (text-to-3D, prompt by Ashfall) | Meshy terms, plan-dependent (see Licence notes) | None in SLAGWIRE. Ashfall optimizer: 2K PBR textures to 1024 px WebP, Meshopt, LODs | Not recorded | Ashfall: Refinery District stack (`env.smokestack`). SLAGWIRE: registered in `src/content/assets.ts` only |
| `environment/pipe_cluster.glb` (+ LODs) | Scripted: `scripts/assets/build-props.mjs` (no generation service, no downloads, no credits), painted from `textures/ground/{steel_plating,industrial_grit}.webp` | This project | Project licence | Geometry, textures and LODs written by the script; replaces the decimated Ashfall (Meshy) model | No | Refinery and Slag yard pipe rack (`env.pipe_cluster`) |
| `environment/catwalk.glb` (+ LODs) | Ashfall `environment/catwalk.glb`. Meshy preview `01a1008f-3742-73ec-9393-ddcc1844509c`, refine `01a10170-6f2a-7632-bdea-717b9d1c1de7` (30 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: raised walkway (`env.catwalk`). SLAGWIRE: registered only |
| `environment/ammo_box.glb` (+ LODs) | Ashfall `environment/ammo_box.glb` (manifest `source: external`, credit "Poly Haven ammo_box (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only | No | Ashfall: scatter prop in Refinery, Cinder Flats and Deep Mines (`env.ammo_box`). SLAGWIRE: registered only |
| `props/the_pillar.glb` (+ LODs) | Ashfall `props/the_pillar.glb`. Meshy preview `01a10090-4942-7519-82f9-70cd6107a08a`, refine `01a10171-9169-72fe-a936-a4f17347137a` (30 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: 70 m landmark smokestack, "The Pillar". SLAGWIRE: registered only |
| `props/giant_crane.glb` (+ LODs) | Made for SLAGWIRE 2026-12-30, replaces the Ashfall model. Concept `01a2c7eb-247b-7214-ab8d-818ae69aedc1`, model `01a2c85a-5448-7077-89ad-4884d821268c` (33 credits); concept kept in `assets-src/meshy/concepts/giant_crane.webp` | Meshy AI (nano-banana concept → meshy-7.5 image-to-3d, 20,000 triangles) | Meshy terms, plan-dependent | `scripts/meshy/optimize.mjs`: 1024 px WebP, Meshopt, 35 m tall; LODs with `--lods-only` | Not recorded | 35 m gantry crane over the Slag Fields (landmark `prop.giant_crane`; leg colliders `col_crane_*` in `src/content/level.ts`) |
| `props/fuel_tank.glb` (+ LODs) | Ashfall `props/fuel_tank.glb`. Meshy preview `01a0fcb4-2795-7002-83d2-356866650c17`, refine `01a0fcc7-0f9d-721b-b283-c8d257f1320d` (30 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: decor. SLAGWIRE: used by `src/content/levelTypes.ts` (`prop.fuel_tank`) |
| `props/refinery_silhouette.glb` (+ LODs) | Ashfall `props/refinery_silhouette.glb`. Meshy preview `01a0fe87-0ab6-7418-a086-e5cd3c8aac69`, refine `01a0fe8f-674c-73fa-9197-23f5ac563782` (30 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: 45 m distant backdrop. SLAGWIRE: registered only |
| `props/cargo_crate.glb` (+ LODs) | Ashfall `props/cargo_crate.glb`. Meshy preview `01a0fcc7-d48d-752d-a693-c650ab7a7915`, refine `01a0fccc-7e0c-7192-864e-6aed49b9beaa` (50 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: decor and cover. SLAGWIRE: registered only |
| `props/barricade.glb` (+ LODs) | Ashfall `props/barricade.glb`. Meshy preview `01a0fcb3-b210-746f-b316-d151664d5445`, refine `01a0fcc6-e747-70cc-a618-e6d5b52752ca` (30 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: cover prop. SLAGWIRE: registered only |
| `props/supply_chest.glb` (+ LODs) | Ashfall `props/supply_chest.glb`. Meshy preview `01a0fe88-6bc2-77b3-b39e-0382188ab48f`, refine `01a0fe90-9b7d-7602-8377-ed276d44566d` (30 credits) | Meshy AI (text-to-3D) | Meshy terms, plan-dependent | As above | Not recorded | Ashfall: decor. SLAGWIRE: registered only |
| `props/crashed_lander.glb` (+ LODs) | Made for SLAGWIRE 2026-12-30, replaces the Ashfall model. Concept `01a2c85b-9d0a-700d-928b-d11e8c672d51`, model `01a2c85c-3809-71bf-be4e-054219400635` (18 (+3 for a rejected concept) credits); concept kept in `assets-src/meshy/concepts/crashed_lander.webp` | Meshy AI (nano-banana concept → meshy-t2.5 smart topology 10,000) | Meshy terms, plan-dependent | `scripts/meshy/optimize.mjs`: 1024 px WebP, Meshopt, 3 m tall, length ×0.55 and width ×0.75 (`--stretch`), dark box inside the open hull (`--fill`); LODs with `--lods-only` | Not recorded | Cinder Flats wrecks (`ashfall.props.crashed_lander`) |
| `props/meridian_freighter.glb` (+ LODs) | Made for SLAGWIRE 2026-12-30, replaces the Ashfall model. Concept `01a2c7eb-29f8-722e-8378-929e7e6c5104`, model `01a2c85a-5ba5-7769-a8f7-e54d9316ce37` (33 credits); concept kept in `assets-src/meshy/concepts/meridian_freighter.webp` | Meshy AI (nano-banana concept → meshy-7.5 image-to-3d, 20,000 triangles) | Meshy terms, plan-dependent | `scripts/meshy/optimize.mjs`: 1024 px WebP, Meshopt, 15 m tall, length ×0.72 to fit the collision box (`--stretch`), base colour darkened (`--tint 0.36,0.33,0.3`); LODs with `--lods-only` | Not recorded | Cinder Flats landmark wreck (`ashfall.props.meridian_freighter`, drawn with a `modelOffset` so the hull covers its box) |
| `props/water_tanker.glb` (+ LODs) | Ashfall `props/water_tanker.glb` @ 7c2b0a6. Meshy preview `01a0fe89-6e15-766b-ac90-a5f59fd6b8fd`, refine `01a0fe91-4739-7235-b7c8-00cfd4cf5288` (30 credits, manifest) | Meshy AI (text-to-3D, prompt by Ashfall) | Meshy terms, plan-dependent | Ashfall optimizer: Meshopt, WebP, LODs | Not recorded | Cinder Flats dressing (`ashfall.props.water_tanker`) |
| `props/fuel_station.glb` (+ LODs) | Ashfall `props/fuel_station.glb` @ 7c2b0a6. Meshy preview `01a0fe87-46b7-7581-80a3-9c4a425dff2f`, refine `01a0fe8f-e021-73ae-8673-29897ba1bfc0` (30 credits, manifest) | Meshy AI (text-to-3D, prompt by Ashfall) | Meshy terms, plan-dependent | Ashfall optimizer: Meshopt, WebP, LODs | Not recorded | Cinder Flats dressing (`ashfall.props.fuel_station`) |
| `props/motorbike.glb` (+ LODs) | Ashfall `props/motorbike.glb` @ 7c2b0a6. Meshy preview `01a10092-8942-7008-9c1a-8e60a5a4a434`, refine `01a10172-f29b-72dd-b6dc-693811fb595a` (30 credits, manifest) | Meshy AI (text-to-3D, prompt by Ashfall) | Meshy terms, plan-dependent | Ashfall optimizer: Meshopt, WebP, LODs | Not recorded | Cinder Flats dressing (`ashfall.props.motorbike`) |
| `props/escape_pod.glb` (+ LODs) | Made for SLAGWIRE 2026-12-30, replaces the Ashfall model. Concept `01a2c85b-9f92-73cd-be39-bbbd35749cc0`, model `01a2c85c-3ec1-739e-bd79-3289cacf4a6a` (18 (+3 for a rejected concept) credits); concept kept in `assets-src/meshy/concepts/escape_pod.webp` | Meshy AI (nano-banana concept → meshy-t2.5 smart topology 8,000) | Meshy terms, plan-dependent | `scripts/meshy/optimize.mjs`: 1024 px WebP, Meshopt, 2.2 m tall; LODs with `--lods-only` | Not recorded | Cinder Flats dressing (`ashfall.props.escape_pod`) |
| `props/explosive_barrel.glb` (+ LODs) | Scripted: `scripts/assets/build-props.mjs` (no generation service, no downloads, no credits), painted from `textures/ground/{steel_plating,industrial_grit}.webp` | This project | Project licence | Geometry, textures and LODs written by the script; replaces the decimated Ashfall (Meshy) model | No | Cinder Flats dressing (`ashfall.props.explosive_barrel`) |
| `props/generator.glb` (+ LODs) | Ashfall `props/generator.glb` @ 7c2b0a6. Meshy preview `01a0fe89-06cf-7328-8dfe-70dd78ad0a34`, refine `01a0fe90-f90f-75f5-baae-c167e5bc2754` (30 credits, manifest) | Meshy AI (text-to-3D, prompt by Ashfall) | Meshy terms, plan-dependent | Ashfall optimizer: Meshopt, WebP, LODs | Not recorded | Cinder Flats dressing (`ashfall.props.generator`) |
| `environment/debris_rock.glb` (+ LODs) | Ashfall `environment/debris_rock.glb` @ 7c2b0a6. Meshy preview `01a0fcb2-c4e6-7448-9341-16af71d524d5`, refine `01a0fcc6-285e-72e0-b099-b665f9e509e0` (30 credits, manifest) | Meshy AI (text-to-3D, prompt by Ashfall) | Meshy terms, plan-dependent | Ashfall optimizer: Meshopt, WebP, LODs | Not recorded | Cinder Flats clutter (`ashfall.env.debris_rock`) |
| `environment/moon_rock_a.glb` (+ LODs) | Ashfall `environment/moon_rock_a.glb` (manifest `source: external`, credit "Poly Haven moon_rock_01 (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only; 512 px textures | No | Cinder Flats clutter (`ashfall.env.moon_rock_a`) |
| `environment/moon_rock_b.glb` (+ LODs) | Ashfall `environment/moon_rock_b.glb` (manifest `source: external`, credit "Poly Haven moon_rock_03 (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only; 512 px textures | No | Cinder Flats clutter (`ashfall.env.moon_rock_b`) |
| `environment/moon_rock_c.glb` (+ LODs) | Ashfall `environment/moon_rock_c.glb` (manifest `source: external`, credit "Poly Haven moon_rock_06 (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only; 512 px textures | No | Cinder Flats clutter (`ashfall.env.moon_rock_c`) |
| `environment/old_tyre.glb` (+ LODs) | Ashfall `environment/old_tyre.glb` (manifest `source: external`, credit "Poly Haven old_tyre (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only; 512 px textures | No | Cinder Flats clutter (`ashfall.env.old_tyre`) |
| `environment/wheel_rim.glb` (+ LODs) | Ashfall `environment/wheel_rim.glb` (manifest `source: external`, credit "Poly Haven rusted_wheel_rim_01 (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only; 512 px textures | No | Cinder Flats clutter (`ashfall.env.wheel_rim`) |
| `environment/jerrycan.glb` (+ LODs) | Ashfall `environment/jerrycan.glb` (manifest `source: external`, credit "Poly Haven metal_jerrycan_green (CC0)") | Poly Haven (author not recorded in Ashfall) | CC0 | Ashfall optimizer only; 512 px textures | No | Cinder Flats clutter (`ashfall.env.jerrycan`) |

## Enemies

| Shipped path | Source path / commit or generation task | Creator / generator | Licence | Modifications | Attribution required | Role |
|---|---|---|---|---|---|---|
| `enemies/quad_shell.glb` | Ashfall `enemies/quad_shell.glb`; Quaternius Sci-Fi Essentials Kit, `Enemy_QuadShell` (manifest credit "Quaternius Sci-Fi Essentials Kit Enemy_QuadShell (CC0)") | Quaternius | CC0 | Ashfall optimizer only; no LODs. Clips: Idle, Walk, Run, Attack, Hit, TurnOff (death) | No | SLAGWIRE: not registered; replaced by Meshy `meshy/enemies/slag_hound.glb`. Ashfall: Slag Hound (`enemy.hound`) |
| `enemies/eye_drone.glb` | Ashfall `enemies/eye_drone.glb`; Quaternius Sci-Fi Essentials Kit, `Enemy_EyeDrone` (manifest credit "Quaternius Sci-Fi Essentials Kit Enemy_EyeDrone (CC0)") | Quaternius | CC0 | Ashfall optimizer only; no LODs. Clips: Idle, Attack, Hit | No | SLAGWIRE: not registered; replaced by Meshy `meshy/enemies/flame_drone.glb`. Ashfall: Flame Drone (`enemy.drone`). Ashfall also uses this model for its rust and governor drone variants |

## Weapons (superseded)

These two text-to-3D models were generated for SLAGWIRE before wave 1. They are superseded by the Meshy weapons in `meshy/weapons/` (see the Meshy section). Nothing in `src/content/assets.ts` references them now. They remain in the tree and should be removed in a later cleanup. They were not copied from Ashfall and are not Meshopt-compressed. Full details are in `assets-src/weapons/PROVENANCE.md`.

| Shipped path | Source path / commit or generation task | Creator / generator | Licence | Modifications | Attribution required | Role |
|---|---|---|---|---|---|---|
| `weapons/coil_carbine.glb` | Meshy text-to-3D (v2). Preview `01a1e43a-d457-7293-9354-ef2a33e24684`, refine `01a1e43c-1a90-737a-8fdd-97e7f1356bb8`. Raw download `assets-src/weapons/coil_carbine_meshy_raw.glb`. No concept image (fal.ai failed) | Meshy AI (prompt written for SLAGWIRE) | Meshy terms, plan-dependent | Textures resized to 1024 px and converted to WebP (gltf-transform). No geometry, orientation or scale edits. Requires `EXT_texture_webp` | Not recorded | Superseded by `meshy/weapons/coil_carbine.glb`. Was Coil Carbine (`weapon.coil_carbine`) |
| `weapons/arc_scattergun.glb` | Meshy text-to-3D (v2). Preview `01a1e43a-f67f-7663-87a1-c86e6a014f5c`, refine `01a1e43c-1b6e-7674-be5c-9be16fc98345`. Raw download `assets-src/weapons/arc_scattergun_meshy_raw.glb`. No concept image | Meshy AI (prompt written for SLAGWIRE) | Meshy terms, plan-dependent | As above | Not recorded | Superseded by `meshy/weapons/arc_scattergun.glb`. Was Arc Scattergun (`weapon.arc_scattergun`) |

Credit cost for these two tasks is not recorded in `PROVENANCE.md`, and neither task is in `assets-src/meshy/ledger.jsonl`.

## Textures

All thirteen are seamless ground textures from Ashfall `public/assets/textures/ground/` @ 7c2b0a6. The commit's `docs/decisions.md` (2026-10-03) says they were "generated outside Meshy". No generator, prompt or licence is recorded for them in the repo. Ashfall's `scripts/art/catalog.ts` does not list them, and its `docs/credits.md` does not credit them.

| Shipped path | Source path / commit or generation task | Creator / generator | Licence | Modifications | Attribution required | Role |
|---|---|---|---|---|---|---|
| `textures/ground/slag_ground.webp` | Ashfall `textures/ground/slag_ground.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: slag crust, Slag Fields base layer. SLAGWIRE: `tex.slag` |
| `textures/ground/cooling_slag.webp` | Ashfall `textures/ground/cooling_slag.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: half-cooled glowing crust around molten metal. SLAGWIRE: `tex.cooling_slag` |
| `textures/ground/industrial_grit.webp` | Ashfall `textures/ground/industrial_grit.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: Refinery District base (grit). SLAGWIRE: `tex.grit` |
| `textures/ground/steel_plating.webp` | Ashfall `textures/ground/steel_plating.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: belts and hubs layer (Refinery District). SLAGWIRE: `tex.steel_plating` |
| `textures/ground/steel_grating.webp` | Ashfall `textures/ground/steel_grating.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: interior floor in `instances.ts` and the Deep Mines layer. SLAGWIRE: `tex.steel_grating` |
| `textures/ground/military_concrete.webp` | Ashfall `textures/ground/military_concrete.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: Cinder Flats patches. SLAGWIRE: `tex.concrete` |
| `textures/ground/lumen_infested.webp` | Ashfall `textures/ground/lumen_infested.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: Lumen-infested ground patches (Cinder Flats). SLAGWIRE: `tex.lumen` |
| `textures/ground/scorched_ground.webp` | Ashfall `textures/ground/scorched_ground.webp` | Not recorded (outside Meshy) | Not recorded (verify) | None | Not recorded (verify) | Ashfall: scorched earth patches (Cinder Flats). SLAGWIRE: `tex.scorched` |
| `textures/ground/ash_plain.webp` | Ashfall `textures/ground/ash_plain.webp` (added 2026-12-04) | Not recorded | Not recorded (verify) | None | Not recorded (verify) | Cinder Flats ash base layer. SLAGWIRE: `ashfall.tex.ash_plain` (`src/render/level.ts`, ground `ash`) |
| `textures/ground/cracked_asphalt.webp` | Ashfall `textures/ground/cracked_asphalt.webp` (added 2026-12-04) | Not recorded | Not recorded (verify) | None | Not recorded (verify) | Cinder Flats cracked colony road. SLAGWIRE: `ashfall.tex.cracked_asphalt` (`src/render/level.ts`, ground `asphalt`) |
| `textures/ground/dry_silt.webp` | Ashfall `textures/ground/dry_silt.webp` (added 2026-12-04) | Not recorded | Not recorded (verify) | None | Not recorded (verify) | Ashfall: dry silt (dam basin). SLAGWIRE: registered in `src/content/assets.ts`; no other reference found |
| `textures/ground/rail_track.webp` | Ashfall `textures/ground/rail_track.webp` (added 2026-12-04) | Not recorded | Not recorded (verify) | None | Not recorded (verify) | SLAGWIRE: registered in `src/content/assets.ts`; no other reference found |
| `textures/ground/scorched_flagstones.webp` | Ashfall `textures/ground/scorched_flagstones.webp` (added 2026-12-04) | Not recorded | Not recorded (verify) | None | Not recorded (verify) | Ashfall: flagstones (Cathedral). SLAGWIRE: registered in `src/content/assets.ts`; no other reference found |

Ashfall ships 25 ground textures. SLAGWIRE ships these thirteen (eight from wave 0, five added 2026-12-04), and the other Ashfall textures are not shipped.

## Audio

| Shipped path | Source path / commit or generation task | Creator / generator | Licence | Modifications | Attribution required | Role |
|---|---|---|---|---|---|---|
| `audio/music/refinery_district.ogg` | Ashfall `scripts/audio/build.ts`, `music.refinery_district` = Abstraction "Week 20.1 - Magnetic Tape SCUFFED" | Abstraction (Ben Burnes), Music Loop Bundle | CC0 | Ashfall build: stereo loop, normalised to -16 LUFS, -1.5 dBTP; length untouched | Not required (credit to "Abstraction" appreciated) | Refinery District music (`audio.music.refinery`) |
| `audio/music/cinder_flats.ogg` | Ashfall `scripts/audio/build.ts`, `music.cinder_flats` = Abstraction "Week 20 - Dust Bowl PARCHED" (Ashfall `docs/credits.md`: Music Loop Bundle) | Abstraction (Ben Burnes), Music Loop Bundle | CC0 | Ashfall build entry sets gain 0.8; no other edits recorded | Not required (credit to "Abstraction" appreciated) | Cinder Flats music (`audio.music.cinder`) |

Ashfall also ships `audio/sfx.mp3`. It is not copied to SLAGWIRE.

## Fonts

| Shipped path | Source path / commit or generation task | Creator / generator | Licence | Modifications | Attribution required | Role |
|---|---|---|---|---|---|---|
| `fonts/rajdhani-500.woff2`, `fonts/rajdhani-600.woff2`, `fonts/rajdhani-700.woff2` | Ashfall `public/assets/fonts/` (Rajdhani, via Google Fonts per Ashfall `docs/credits.md`) | Indian Type Foundry (Copyright 2014) | SIL Open Font License 1.1 | Ashfall copy, unmodified. Not recorded whether subsetting was applied upstream | Yes: keep `fonts/OFL-Rajdhani.txt` with the files | UI font, weights 500/600/700 |
| `fonts/share-tech-mono-400.woff2` | Ashfall `public/assets/fonts/` (Share Tech Mono, via Google Fonts per Ashfall `docs/credits.md`) | Carrois Type Design (Copyright 2012) | SIL Open Font License 1.1 | Ashfall copy, unmodified | Yes: keep `fonts/OFL-ShareTechMono.txt` with the file | UI monospace font, weight 400 |

The two OFL licence files are shipped alongside the fonts: `public/assets/fonts/OFL-Rajdhani.txt` and `public/assets/fonts/OFL-ShareTechMono.txt`. Both are byte-identical to Ashfall's.

## Licence notes

**CC0 items.** These need no attribution, but Ashfall credits them anyway. Quaternius `quad_shell.glb` and `eye_drone.glb` (Sci-Fi Essentials Kit, CC0 1.0 per Ashfall `docs/credits.md`). Poly Haven `ammo_box`, `old_tyre`, `wheel_rim`, `jerrycan` and `moon_rock_a/b/c` (CC0). Kenney `amb/industrial` (CC0). Abstraction `refinery_district.ogg` (CC0; credit appreciated, not required). Ashfall keeps the pack licence files in its gitignored `assets-src/third-party/`; they are not in this repo.

**Meshy-generated items.** These are the 21 environment and prop models (12 earlier, plus 9 added 2026-12-04: `debris_rock` and eight props), and the two superseded weapons, all from Ashfall or the first SLAGWIRE weapon pass. The wave-1 Meshy set is in its own section above, and the same terms apply to it. Ownership of Meshy outputs depends on the plan the account was on when the tasks ran, under Meshy's terms. Neither the Ashfall nor the SLAGWIRE repo records which plan that was. Meshy's own explanation of commercial use is at https://help.meshy.ai/en/articles/9992001-can-i-use-meshy-assets-commercially-license-copyright-explained. That page was not re-read for this document. `assets-src/weapons/PROVENANCE.md` says to "confirm plan/terms before shipping". That confirmation is still open.

**Ground textures with no recorded licence (verify).** All thirteen files in `textures/ground/`. Ashfall's `docs/decisions.md` (2026-10-03) says they were generated outside Meshy. The generator, prompt, licence and any credit are not recorded. Either confirm the source and terms before release, or replace them.

**OFL fonts.** Rajdhani (Indian Type Foundry) and Share Tech Mono (Carrois Type Design) are under SIL OFL 1.1. The licence files are shipped as `public/assets/fonts/OFL-Rajdhani.txt` and `public/assets/fonts/OFL-ShareTechMono.txt`. Keep these with the font files.

## Placeholders and procedural elements

- **Service Emitter viewmodel.** Now a Meshy model, `meshy/weapons/service_emitter.glb`, registered in `src/content/assets.ts`. It was procedural before wave 1.
- **Pickups.** Four Meshy pickup models ship: `meshy/pickups/coil_cell`, `arc_charge`, `health_kit` and `salvage`. No other pickup model or sprite is shipped.
- **Sign boards.** No sign-board files are shipped. They are code-generated.
- **FX.** No particle or effect sprite is shipped in this set. Effects are code-generated.
- **Sound effects.** All weapon, enemy, player, UI and pickup sounds are synthesized at runtime with the Web Audio API (`src/audio/`). Only the industrial ambience and the refinery, Cinder Flats and Vaults music tracks are sample files.
- **Ambience and music.** The ambience and the three music tracks are sample-based, as described above.

## Hydroponic Vaults (2026-12-29)
- **Ashfall copies, commit `2841758`**, byte-for-byte: `textures/ground/{vault_soil,lab_tiles,fungal_moss,root_mat,overgrown_asphalt}.webp`, `audio/music/hydroponic_vaults.ogg` (`lumen_infested.webp` was already shipped and is identical at this commit).
- **Ashfall props, commit `2841758`**, run through `scripts/meshy/optimize.mjs --max 512` (textures resized, LODs rebuilt): `props/{spore_feeder,stim_pylon,pipe_section,control_terminal,emergency_light}.glb`. Meshy text-to-3D by Ashfall; Meshy terms, plan-dependent (verify). Heights from Ashfall `assets/manifest.json`.
- **Scripted replacements (2026-12-30).** `props/spore_nest.glb` and `props/coolant_valve.glb` (+ LODs) replace the decimated Ashfall copies: built by `node scripts/assets/build-props.mjs` from code and `textures/ground/{steel_plating,industrial_grit,fungal_moss,root_mat}.webp` (no generation service, no downloads, no credits; project licence). The script also writes `environment/pipe_cluster.glb` and `props/explosive_barrel.glb`.
- **Meshy later kit** promoted to `meshy/props/{grow_rack,irrigation_tank,vault_door,infested_planter,lamp_array}.glb` (+ LODs), textures at 512 px. Task ids in `assets-src/meshy/manifest-later2.json` / `manifest-final.json`.
- **Vaults prop LODs (2026-12-29, no credits).** `_lod1` / `_lod2` of the later-kit and sector-dressing props with smeared or missing LODs were rebuilt from the shipped LOD0 with `scripts/meshy/optimize.mjs --lods-only` (UV- and normal-weighted simplification, no sloppy fallback). The stair and exit-corridor dressing reuses shipped props; no new assets.
- **Rejected LODs rebuilt (2026-12-30, no credits).** The LOD files of 20 props (both levels, from the shipped LOD0 with `scripts/meshy/optimize.mjs --lods-only`) replace the copies listed above, the Ashfall ones included: the renderer rejected at least one of each for UVs that did not match LOD0. A level that could not save 15 % without smearing has no file, and `props/control_terminal.glb` has none at all. `tests/lodUv.test.ts` runs the renderer's check over every shipped LOD.

## Slag Fields and Cinder Flats enemies (2026-12-29)
Meshy (tag `enemies2`): concept with nano-banana-2 text-to-image, mesh with meshy-7.5 image-to-3d (textured, remeshed), biped rig and animation; `scripts/meshy/optimize.mjs --max 1024`. Meshy terms, plan-dependent (verify). Task ids and clip names: `assets-src/meshy/manifest-enemies2.json`; concepts in `assets-src/meshy/concepts/`.

| File (`public/assets/meshy/`) | In game | Tris | Credits |
|---|---|---|---|
| `enemies/slag_brute.glb` | Slag Brute (its door shield is built in code) | 6.5k | 56 |
| `enemies/ash_lancer.glb` | Ash Lancer | 6.5k | 56 |
| `enemies/crucible_sow.glb` | Crucible Sow (Slag Fields mini-boss) | 20k | 59 |
| `enemies/ash_bombard.glb` | Dune Bombard (Cinder Flats mini-boss) | 20k | 59 |
| `ui/codex_{slag_brute,crucible_sow,ash_lancer,dune_bombard}.webp` | Field notes art: nano-banana text-to-image (tag `art2d_c`), cropped to 1024x765 | - | 12 |

## Remakes and branch elites (2026-12-29)
Same recipe and tag (`enemies2`). The two remakes keep their old ids and replace the last pre-Meshy enemy files (`enemies/infected_colonist.glb` and `enemies/cargo_loader.glb` with its LODs, both removed). Meshy terms, plan-dependent (verify). Task ids in `assets-src/meshy/manifest-enemies2.json`.

| File (`public/assets/meshy/`) | In game | Tris | Credits |
|---|---|---|---|
| `enemies/refinery_walker.glb` | Scorched Walker base skin (`enemy.walker`) | 6.5k | 59 |
| `enemies/cargo_loader.glb` | Cargo Loader boss (`enemy.loader`), now rigged: idle, walk, sweep, slam, call, death | 20k | 59 |
| `enemies/slag_foreman.glb` | Slag Foreman (Slag elite) | 6.5k | 56 |
| `enemies/ash_broodback.glb` | Ash Broodback (Cinder elite) | 6.5k | 56 |
| `enemies/graft_tender.glb` | Graft Tender (Vaults elite; concept re-rolled once) | 6.5k | 62 |
| `ui/codex_{slag_foreman,ash_broodback,graft_tender}.webp` | Field notes art: nano-banana-2 text-to-image (tag `art2d_c`), 1024 px wide | - | 18 |


## Hydroponic Vaults hall landmarks (2026-12-29)
Meshy (tag `vaults`, 270 credits): concept with nano-banana-2 (heroes) or nano-banana (variants) text-to-image, mesh with meshy-7.5 remesh 20000 (heroes, 1024 px) or meshy-t2.5 smart-topology (variants, 512 px). Meshy terms, plan-dependent (verify). Task ids in `assets-src/meshy/manifest-vaults.json`; concepts in `assets-src/meshy/concepts/`. LODs from `optimize.mjs --lods-only` (heroes at `--lod-ratios 0.6,0.4`). Two modifications: the airlock mesh is scaled 1.7x along X before optimizing (wider opening), and the standpipe concept was cropped to remove a background beam. All are branch-only (loaded with the Vaults).

| File (`public/assets/meshy/props/`, + LODs) | In game | Tris | Credits |
|---|---|---|---|
| `seed_dome.glb` | Seed Nursery landmark | 20k | 36 |
| `irrigation_wheel.glb` | Great Farm landmark (north wall) | 20k | 36 |
| `pump_manifold.glb` | Pump Hall valve walls (two) | 20k | 36 |
| `vault_airlock.glb` | open airlocks in the stair and exit corridors | 20k | 36 |
| `lamp_rig.glb` | hanging grow-lamp rigs over the Farm aisle | 10k | 18 |
| `germination_tanks.glb` | Nursery tank clusters | 9.7k | 18 |
| `standpipe_cluster.glb` | Pump Hall pipe risers | 7.1k | 18 |
| `grow_rack_wilted.glb` | rack-row variant (Farm) | 9.5k | 18 |
| `wall_fan_bay.glb`, `wall_seed_bay.glb` | wall bay variants | 6.6k, 7.7k | 36 |
| `ruptured_tank.glb` | irrigation tank variant | 8.1k | 18 |

`pump_turbine_lod1` / `_lod2` were rebuilt at 0.6 / 0.4 (12.0k / 8.0k tris; no credits).

## Signal Warden, Ash Sapper and clip variants (2026-12-29)
Tags `enemies2` (623 credits) and `art2d_c` (12). Meshy terms, plan-dependent (verify). Concepts in `assets-src/meshy/concepts/`; task ids in `assets-src/meshy/manifest-enemies2.json`, and every submit (animations included) in `assets-src/meshy/ledger.jsonl`.

| File (`public/assets/meshy/`) | In game | Tris | Credits |
|---|---|---|---|
| `enemies/signal_warden.glb` + LODs | Signal Warden relay boss (static mesh, procedural hover), 1024 px | 20k / 10k / 4k | 36 |
| `enemies/ash_sapper.glb` | Ash Sapper, relay approach (rigged), 512 px | 6.5k | 56 |
| `ui/codex_signal_warden.webp`, `ui/codex_ash_sapper.webp` | Field notes art | - | 12 |

Clip variants (animation tasks, 3 credits per clip, 531 credits) are merged into the existing enemy GLBs with `node scripts/meshy/merge-clips.mjs <src.glb> <dst.glb> [--in-place <clips>] [--drop <clips>]`. Which enemy uses which clip is in `src/render/enemyClips.ts`; older skins retarget the walker's clips at load. A few paid clips were dropped as unusable (too slow to fall, or a poor fit).

## Surface maps (2026-12-30)

`textures/surface/*.webp` are computed from the ground albedos by `node scripts/assets/surface-maps.mjs` (sharp only; no generation service, no downloads, no credits). Each pair is 1024 x 1024: `_normal` is a tangent-space normal map (+G towards the top of the image), `_orm` holds R = occlusion, G = roughness, B = metalness. Rebuild them after changing a source albedo; the seam positions for concrete, plating and grating are measured from the art and listed in the script and in `src/render/surface.ts`. Together: 1.7 MB on disk, about 53 MB decoded with mips.

| Files | Derived from | Used by (level surfaces) |
|---|---|---|
| `industrial_grit_normal/orm` | `textures/ground/industrial_grit.webp` | grit; its normal map is also the close-range detail grain of every surface below |
| `steel_plating_normal/orm` | `textures/ground/steel_plating.webp` | metal, rust |
| `military_concrete_normal/orm` | `textures/ground/military_concrete.webp` | concrete |
| `steel_grating_normal/orm` | `textures/ground/steel_grating.webp` | conveyor |
| `slag_ground_normal/orm` | `textures/ground/slag_ground.webp` | slag |

## Sector skies (2026-12-30)

Three photographed skies behind the sectors, baked by `node scripts/assets/sky.mjs` from the Poly Haven "pure sky" HDRIs. The 4K `.hdr` originals are not kept in the repository; the script downloads them when they are missing. Paths below are relative to `public/assets/`. Licence: CC0 (Poly Haven, https://polyhaven.com; terms at https://polyhaven.com/license). No Meshy credits were used.

| Sky | Poly Haven source | Files (`textures/sky/`, bytes) | Used over |
|---|---|---|---|
| yard | `kloppenheim_07_puresky`: original Greg Zaal, sky edits Jarod Guest, https://polyhaven.com/a/kloppenheim_07_puresky | `yard_a.webp` 55876, `yard_b.webp` 51252, `yard_t.webp` 47904 | the yard and the relay |
| slag | `overcast_soil_puresky`: original Sergej Majboroda, sky edits Jarod Guest, https://polyhaven.com/a/overcast_soil_puresky | `slag_a.webp` 47682, `slag_b.webp` 46040, `slag_t.webp` 28354 | the Slag Fields |
| cinder | `kloofendal_overcast_puresky`: Greg Zaal, https://polyhaven.com/a/kloofendal_overcast_puresky | `cinder_a.webp` 30164, `cinder_b.webp` 36226, `cinder_t.webp` 39070 | the Cinder Flats |

Modifications (all in `scripts/assets/sky.mjs`): each photo is turned so the light sits at the game's sun, divided by its mean brightness per height, and its contrast raised. The yard photo also has its stars removed. Each sky is stored as 1024 px WebP cube faces: `_a` holds the upper halves of the +x and -x faces, `_b` the upper halves of +z and -z, and `_t` the +y face. The colour comes from the per-sector ramps in `SKY_BANDS` in `src/render/sky.ts`, not from the files.

Generated in code, not from photographs: the distant silhouettes (`src/render/skyline.ts`) and the Cinder Flats ridges (`src/render/ridges.ts`).

# Cinder Flats branch — plan and decisions (2026-12-04)

The owner asked for a new sector, placed as an **alternative branch** after the Conveyor Loading Yard. The Meshy budget is a ceiling of 400 credits (tag `cinder` in `assets-src/meshy/budgets.json`), not a target.

## Routing
- After `yard` clears, **two exits open**:
  - the existing north gate (`gate_yard`, x 0, z 30) to the Slag Fields;
  - a new **west gate** onto Route 7, which leads out of the refinery into the Cinder Flats.
- **The player chooses at the fork.**
  - A sign or signpost marks both ways, with no readable text on the models themselves.
  - Entering one branch's arena trigger commits the run to it.
  - The other branch's gates lock **permanently** (`BoxDef.gateLocksOn`).
  - `LevelDef.branches = [{ id: 'mid', arenas: ['slag', 'cinder'] }]`.
- **Both branches feed `approach`.**
  - Cinder Flats re-enters the refinery from the west and joins the approach arena or connector B.
  - After the relay the run is the same on both branches.
- **Rewards.** `ARENA_REWARD` gets `cinder: 2`. On either branch the run has exactly 4 encounters and 4 drafts.
  - For a given seed and pick sequence, rewards 2 and 3 must produce identical offers on both branches. Draft RNG does not depend on the branch.
  - The results screen shows "encounters cleared / 4" on both branches; it counts one arena per branch group.
- **Gate semantics today.**
  - `gateOpensAfter` opens a gate when that arena clears.
  - `gateClosesOn` closes a gate when that arena's trigger fires, and reopens it when the arena clears (`run.ts`).
  - The new `gateLocksOn: string[]` closes a gate when any listed trigger fires and never reopens it, overriding `opensAfter`. Physics, the run, enemy nav and the renderer must all honour it.

## Geography
- **Map orientation.** The route runs toward −Z. South is +Z (deployment at z 126), west is −X.
  - Ashfall's lore has Route 7 from the Cinder Flats entering at the refinery's south-west gate.
  - So the Flats lie **west** of the yard and Slag Fields: roughly x −80…−220, z +40…−150.
  - The worker decides the exact layout.
- **Landmarks to move.** The cooling tower at (−105, 0, −20) and the furnace at (−115, 0, −240) sit near this area. Move landmarks as needed, keep the skyline readable from both branches, and update `level.bounds`.
- **Look.** An ash wasteland outside the refinery walls, using the palette and fog from Ashfall `src/data/zones/cinderFlats.ts` and `docs/regions/cinder-flats.md`. It must look clearly different from the Slag Fields: an `AtmosphereZone` with its own fog colour, density, ambient light, sky and particles.

## Fight design: different from the Slag Fields, as the brief requires
- **Space.** Wide, rolling ash dunes with real height (ramps), long sightlines, and wrecks for cover (crawler trucks, hab modules, a crashed lander or freighter landmark).
- **Hazards.**
  - Ember pits (`HazardDef.kind: 'ember_pit'`): burning fuel seams on the same warn → active cycle as vents, with a different look.
  - Ash-storm gusts that briefly cut visibility in waves, signalled by the zone's particles and fog.
- **Signature enemy: Lumen Crawler.** Its role must differ from the Slag Hound, which flanks and lunges. The crawler is a **burrowing ambush pack**:
  - It surfaces from the ash near the player.
  - Before it appears there is a ~1 s visible ash plume and an audible tell.
  - It has low HP, comes in packs and bites quickly.
- **Mix.** Crawler packs, walkers in the open, drones that punish the open ground, and one Slagborn or Bloater moment.
- **Peak live count.** Decide this deliberately and record it. A player who takes this branch never sees the Slag swarm, so the Flats need their own climax.

## Asset sourcing (credits last)
1. **Ashfall files, copied unmodified** (Ashfall clone in scratchpad `src/Ashfall/public/assets`):
   - textures `ash_plain`, `cracked_asphalt`, `dry_silt`, `rail_track`, `scorched_flagstones`
   - props `crashed_lander`, `meridian_freighter`, `water_tanker`, `fuel_station`, `motorbike`, `escape_pod`, `explosive_barrel`, `generator`
   - environment `debris_rock`, `moon_rock_a`/`b`/`c`, `old_tyre`, `wheel_rim`, `jerrycan`
   - music `audio/music/cinder_flats.ogg`
   - Record each copied file's provenance in `docs/ASSETS.md`.
2. **Meshy assets already generated** and waiting in `assets-src/meshy/later/`:
   - props `burnt_hab_module`, `wrecked_crawler_truck`, `ash_dune_rock`, `broken_pylon`, `road_sign_post`
   - `lumen_crawler_v2`, rigged with wolf clips. **Decimate it to about 6k triangles** with `scripts/meshy/optimize.mjs --tris 6000`, re-render it, and confirm its forward axis.
3. **New Meshy generation** comes only after a graybox screenshot names a gap. A sector card image (`ui/sector_cinder.webp`) is one known gap.

## Ownership
| Worker | Paths |
|---|---|
| Sector sim and level | `src/content/{level,enemies,encounters}.ts`, `src/sim/**` (enemies, director), `src/game/{run,bot,game}.ts`, `src/physics/world.ts` (`gateLocksOn` only), tests; copying and promoting asset files into `public/assets/` |
| Render | `src/render/**`, `src/content/assets.ts` (registry) |
| UI | `src/ui/**`, `src/styles/**` (the `cinder` sector key, card art, fork prompts) |
| Lead | contracts (`src/sim/types.ts`, `src/content/levelTypes.ts`), budgets, docs, commits |

Temporary viewing folders go under `public/assets/_*`, which is gitignored.

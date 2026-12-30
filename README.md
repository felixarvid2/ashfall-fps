# ASHFALL: SLAGWIRE

A first-person horde-shooter roguelite set in the Refinery District of **Kharos IV**, part of the ASHFALL universe. You play a recovery-team operator following a signal into the refinery. Reach a compromised relay, cut its uplink before the Lumen uses it to reach orbit, and get out. Between fights you draft cards that change your weapons. You can also swear a **Weapon Pact** that commits you to one gun and opens its exclusive upgrade pool.

*Working title in the brief was "BLACK SIGNAL". That name is already used by three released games (ERMedia 2025, Dualbooted 2025, ConOps21), so the slice ships as **SLAGWIRE**. Searches found no game by that name.*

Stack: Vite 8, TypeScript 7, Three.js 0.186, `@dimforge/rapier3d-compat` 0.21, Web Audio, HTML/CSS UI. Targets desktop Firefox and Chromium on Linux with keyboard and mouse. The production build runs fully offline from a local static server.

## Install and run

```bash
npm ci
```

```bash
npm run dev
```

Open http://localhost:5173/

Checks and production build:

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run preview
```

Open http://localhost:4173/ (or serve `dist/` with any static server — the build uses relative URLs).

**Playable artifact.** A build is published on claude.ai at https://claude.ai/artifact/3pLZaB8a48VyFYtADQx99s (private until shared). The artifact host does not serve `.glb`, so that build packs each model as base64 JSON:

```bash
npm run build:artifact
```

This writes `dist-artifact/`, where every `*.glb` becomes `*.glb.json`. The renderer decodes those files when it is built with `VITE_MODEL_FORMAT=json`.

## Controls

| Action | Key |
|---|---|
| Move / look | WASD / mouse |
| Fire | Left click |
| Reload | R |
| Jump / Dash | Space / Left Shift |
| Main weapons / Service Emitter | 1, 2 / Q |
| Interact (rack, cache, relay) | E |
| Inspect cards | Tab |
| Pause | Esc |
| Debug overlay | F3 |
| Draft | 1/2/3 or ←/→ + Enter, R reroll, S skip |

The Settings menu has mouse sensitivity, invert Y, FOV, master/SFX/ambience/music volume, camera bob, screen shake, flash intensity, graphics quality (Low to Ultra), ambient occlusion, bloom, shadows, render scale, automatic resolution and the debug overlay. Settings and unlocks are saved in `localStorage` (`slagwire.profile.v1`), separately from run state.

**Graphics benchmark.** Main menu → Settings → *Run graphics benchmark* flies through nine fixed views, reports frame times and the GPU the browser actually uses, and gives a text to copy. `?bench=1` runs it directly. `scripts/bench/capture.mjs` takes screenshots of the eight static views, for before/after comparisons, and `scripts/bench/blurcheck.mjs` blurs and desaturates screenshots to check that each sector is recognisable by its light alone.

**Lighting.** `src/render/sceneLight.ts` adds height fog and a baked light volume to every material. The volume (`public/assets/textures/light_volume.json`) holds how open each place is and the light bounced off its walls. After changing boxes in `src/content/level.ts`, run `node scripts/assets/light-volume.mjs` (about ten seconds); `tests/lightVolume.test.ts` fails while it is out of date.

**Skies and level detail.** From Medium up, each sector has its own photographed HDR sky (CC0, credits in `docs/ASSETS.md`), baked by `node scripts/assets/sky.mjs`; the colours come from `SKY_BANDS` in `src/render/sky.ts`. Chamfers, wall fittings, dirt, floor marks and sign posts are generated from the level boxes when the level is built (`src/render/levelDressing.ts`), so they follow any change in `src/content/level.ts` and never affect collision.

## The run

1. **Deployment.** You start with the Coil Carbine and a deployment draft (one of three cards). Once you have extracted at least once, the Arc Scattergun can be your starter instead. You can enter a seed manually in the run setup. The seed is shown on the pause and results screens.
2. **Conveyor Loading Yard.** The Arc Scattergun hangs on a weapon rack before the fight. The encounter block runs in waves: a slow pack from the main gate, pressure on the outer lane, then hounds and drones. Clearing it opens a supply cache. That draft offers a pact for each equipped main weapon.
3. **Slag Fields.** A larger field with staggered lanes, an exposed shortcut under the giant crane, and vents that warn before they erupt. Mixed charging groups, hounds and drones, then a dense swarm.
   - **Fire Bloaters** wind up and explode. The blast also kills the enemies around them, so shoot one inside a pack.
   - A **Slagborn** holds a lane behind armour that breaks after 150 damage. It slams when you get close.
   - A draft follows.
3b. **The fork: Cinder Flats (alternative to step 3).**
   - When the yard clears, two gates open:
     - north to the Slag Fields;
     - west onto Route 7, out through the refinery wall into the **Cinder Flats**.
   - Crossing into one branch locks the other for the rest of the run.
   - The Flats are an ash wasteland with dunes and mesas, wrecks, a crashed freighter, ember pits and ash-storm gusts that drop visibility.
   - Its signature enemy is the **Lumen Crawler**, a burrowing ambush pack. Each crawler announces itself with an ash plume about a second before it surfaces near you.
   - Both branches rejoin at the relay approach and give the same draft. A run is 4 encounters either way.
4. **Relay approach.** A short fight, then a final supply and draft. **Ash Sappers** hang back and seed the lanes with proximity mines (up to three each); a mine arms after a second, chirps before it blows, and goes dead when its sapper dies.
5. **Relay platform.** One of three bosses holds it, picked from the seed (a third each). After each attack its weak point is exposed.
   - **Cargo Loader:** claw sweep and overhead slam.
   - **Pyre Colossus:** a furnace wave that leaves burning patches, and a ground ring you jump.
   - **Signal Warden:** a floating relay mast. Lattice (a fan of beams, then a second fan in the gaps), Scythe (one beam swept in an arc; jump it) and Nova (a shock ring if you stand under it). It calls walkers, then drones.

   Hold E at the relay to cut the uplink, then reach extraction.
6. **Results.** Shows seed, time, encounters cleared, weapons, pact, active cards and kills. You can restart with the same seed or a fresh one.

## Weapons

You start with the Coil Carbine and take the Arc Scattergun from the yard gate rack. Eight more weapons hang on racks further in (E takes one in place of the active main), and each has a Covenant card with two pact upgrades. `?give=<id>` starts a dev run holding one; `?loadout=<key>` adds its cards.

| Weapon (`id`) | Rack | Fire model | Loadout |
|---|---|---|---|
| Induction Array (`induction_array`) | Conveyor Yard | heat-limited pulse stream with a vent | `array-purge` |
| **Flak Culverin** (`flak_culverin`) | Conveyor Yard | shells that burst at the crosshair or beside a passing enemy; double damage on fliers | `flak-net` |
| Furnace Lobber (`furnace_lobber`) | Slag Fields | fused canisters | `lobber-tar` |
| **Shear Caster** (`shear_caster`) | Slag Fields | saw blade that ricochets from body to body and off walls | `caster-wheel` |
| Rivet Lance (`rivet_lance`) | Cinder Flats | hold to charge a piercing line shot | `lance-breaker` |
| **Tow Harpoon** (`tow_harpoon`) | Cinder Flats | reels in and pins light enemies; double damage on heavy ones | `harpoon-barb` |
| Lumen Splicer (`lumen_splicer`) | Hydroponic Vaults | chaining tether | `splicer-graft` |
| **Undertow Driver** (`undertow_driver`) | Relay approach | opens a gravity well that drags light enemies together, then collapses | `undertow-deep` |

The backup Service Emitter (Q) recharges on its own.

## Code map

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, damage pipeline, stat formulas and module APIs. Integration notes are in [docs/integration-notes.md](docs/integration-notes.md).

| Path | Contents |
|---|---|
| `src/sim/types.ts` | Shared simulation contracts and the `GameEvent` channel |
| `src/content/` | Weapons, cards, enemies, encounters, the Refinery level, asset registry |
| `src/sim/cards/` | Card engine, combat/damage pipeline with triggered effects, draft system |
| `src/sim/enemies/`, `src/sim/director.ts` | Horde AI with spatial hash and staggered updates; encounter director |
| `src/sim/player.ts`, `src/sim/weapons.ts` | Kinematic movement with dash; weapon state machine and shot tracing |
| `src/physics/` | Rapier world: static colliders, player capsule, ray queries |
| `src/game/` | Run ownership, fixed-step loop, game shell, frame builders, autoplay bot |
| `src/render/` | Two-pass Three.js renderer (world + viewmodel), assets, level, enemies, FX |
| `src/ui/`, `src/profile/` | HUD, menus, draft/inspect/results overlays; versioned profile |
| `src/audio/` | Procedural Web Audio SFX with voice limits, ambience, per-region music |

The simulation in `src/sim`, `src/content` and `src/core` is pure TypeScript and runs under Vitest in Node.

## Dev URL flags

These are combined as query parameters, e.g. `/?seed=TEST-1&loadout=coil-cascade&skipTo=slag&autostart=1`.

| Flag | Effect |
|---|---|
| `seed=XXXX` | Fixed run seed |
| `loadout=coil-cascade` or `arc-backwash` | Debug starting cards: Ion Primer → Coil Covenant → Cascade Bus → Rupture Relay, or Quick-Swap Coupler → Arc Covenant → Ion Fan → Backwash |
| `skipTo=yard` / `slag` / `cinder` / `approach` / `relay` | Start at that sector |
| `branch=slag` / `cinder` | Branch the autoplay bot takes |
| `boss=colossus` / `loader` / `warden` | Force the Relay boss |
| `autostart=1` | Skip the menu |
| `nolock=1` | Treat pointer lock as granted (automation) |
| `stress=120` | 120-enemy stress encounter |
| `bot=none` / `coil` / `arc` | Autoplayer; the value is the pact path. `assist=1` adds supplies; `turbo=N` speeds it up |

## Assets

**Meshy expansion (2026-11-30).** About 90 new shipped assets were generated with Meshy through a spend-capped gateway (`scripts/meshy/meshy.mjs`; ledger and pipeline in [assets-src/meshy/README.md](assets-src/meshy/README.md)). The pipeline was a Meshy text-to-image concept, then image-to-3D, then rigging and animation for characters, then `scripts/meshy/optimize.mjs` (meshopt, WebP, LODs). They include:

- all three viewmodel weapons
- four walker skins, the Slag Hound and the Flame Drone
- the new **Fire Bloater** and **Slagborn** enemies
- pickups, the relay uplink and console, the extraction dropship and about 40 arena-dressing props and landmarks
- 20 card illustrations, menu key art, and sector, results and loading art

Total Meshy spend for that expansion was 2165 credits. Its later-content art (four more weapons, the Lumen Crawler, the Cinder Flats and Vaults kits) has since been promoted into the game.


[docs/ASSETS.md](docs/ASSETS.md) records the provenance of every shipped file.

- **From ASHFALL.** The refinery architecture, the Cargo Loader, the infected colonist walker skin, the ground textures, the industrial ambience and the refinery music come unmodified from [felixarvid2/Ashfall](https://github.com/felixarvid2/Ashfall) @ `7c2b0a6`.
- **Replaced.** Meshy assets replace these Ashfall stand-ins: `quad_shell` (hound), `eye_drone` (drone), `supply_chest`, `ammo_box`, `signal_tower` and `vent`. They are no longer shipped.
- **Earlier weapons.** The first Text-to-3D weapon models (`assets-src/weapons/`) are superseded by the Meshy image-to-3D weapons.
- **Card mechanics** follow [felixarvid2/krypta](https://github.com/felixarvid2/krypta) @ `06e1521`; reference notes are in `docs/research/`.

## Status and verification

All four milestones are implemented: movement, weapons and import, horde encounters, the roguelite run, and refinery and weapon art. The Meshy asset expansion (2026-11-30) is integrated.

Every branch ends on its own mini-boss. The Slag Fields have the shielded Slag Brute and the Crucible Sow, which pours burning pools. The Cinder Flats have the long-range Ash Lancer and the Dune Bombard, which walks a mortar barrage after you (2026-12-29).

Each branch also has one elite in its later waves: the Slag Foreman (everything inside his furnace ring takes less damage), the Ash Broodback (bursts into crawlers when killed) and the Graft Tender (regrows health once left alone). The Cargo Loader and the base Scorched Walker are rigged Meshy models now. The Signal Warden joined the Relay pool and the Ash Sapper the approach (2026-12-29). Enemies pick alternate attack, flinch, death, walk and run clips from their id (render only). All six bosses are plated outside their weak-point window and last about a minute (roughly 55 to 90 s) in headless bot runs with the starting loadout.

The following was run and checked on 2026-11-30:

- `npm ci`, `npm run typecheck`, `npm test` (18 files, 198 tests) and `npm run build` all pass.
- The tests cover:
  - stat formulas and clamps, rank caps, distinct offers, exhausted pools
  - pact rules and inactive cards, reroll, skip and double-pick guards
  - same-seed offer determinism
  - proc limits: a 9-pellet Ionized check, a kill by secondary damage, a Mass Driver pierce, cascade counter consumption
  - frame-rate-independent movement at 30, 60 and 144 Hz
  - reload and swap rules, muzzle obstruction
  - ramp walkability, director accounting and stuck recovery
  - Fire Bloater detonation, which hurts neighbours once, has a fuse on death and uses a hazard origin
  - Slagborn armour break, push immunity and slam
  - full headless autoplay runs
- Autoplay bot runs on seed `AUTOPLAY-1` (simulated time, no pact, no assist):

  | Branch | Result | At the reward-2 cache | Peak live |
  |---|---|---|---|
  | Slag Fields | Extracts, 10.1 min | 7.0 min, 100 hp | 60 |
  | Cinder Flats | Extracts, 13.1 min | 10.2 min, 70 hp | 48 |
  | Vaults | Extracts, 10.3 min | 7.5 min, 100 hp | 44 |

  The Cinder Flats peak is kept below the Slag swarm's live cap of 76 on purpose. The unassisted Arc Pact bot still dies on the Slag Fields and Cinder Flats branches. Rewards 2 and 3 offer the same cards on the Slag and Cinder branches for the same seed and picks; a test asserts this.
- **Current 267-file artifact build (2026-12-29).** One unassisted bot run, Slag Fields with the Pyre Colossus as relay boss (seed 1, `turbo=30`, 800x450): EXTRACTED at 10:02, 4/4 encounters, 257 kills, zero console errors, 680 requests with none failed, peak JS heap 330 MB. The hosted files' sha256 values match the local bundle.
- **Artifact bundle, all branches and relay bosses (2026-12-29, the 531-file build before LOD files were packed into their LOD0 pack and before the menu-fit fix).** Unassisted bot, `turbo=30`, 800x450: Slag with the Cargo Loader (10:09), Cinder with the Pyre Colossus (12:05), Vaults with the Signal Warden (10:19) and the default seed 4 (9:37) all reached EXTRACTED with zero console errors and zero failed requests; peak JS heap 321–330 MB. The current artifact build bundles each model's LOD files into its LOD0 `.glb.json` (267 files); see the next item for the runs on that build.
- **Full runs in the browser, all branches (2026-12-29).** `?bot=none&turbo=120` on the dev server: Slag (9:45), Cinder (12:42) and Vaults (9:46) with `boss=colossus`, and Slag with `boss=loader` (9:45), all reached EXTRACTED with zero console errors.
- **Full run in the browser, Cinder branch.** A full bot run through the Cinder branch in the production build reached EXTRACTED in 9:34; a Slag-branch run on the artifact bundle reached EXTRACTED in 7:51. Both had 4/4 encounters and zero console errors. The artifact bundle (`dist-artifact`) loads in the Flats with no model-load failures; that view, with no enemies, comes to 272 draw calls and 614k triangles.
- **Full run in the browser, original slice.** The production build ran under `vite preview` in headless Chromium with SwiftShader, using `?bot=none&assist=1&turbo=240`. It went deployment draft → Yard → Slag Fields swarm with Bloaters and Slagborn → approach → Cargo Loader → relay shutdown → extraction → results. Results showed EXTRACTED, 8:21, 4/4 encounters and 252 kills, and the Arc Scattergun unlocked. There were zero console errors. Every request went to the local server; Rapier WASM and the Meshopt decoder are bundled.
- **Crowd budget.** The walker skins are about 6k triangles and the hound about 8k; they were simplified from 15–21k with no visible loss at eye height. Bloater, Slagborn and Drone are 11–16k.

The following has not been verified here:

- real GPU frame times at 1080p (software GL in this container is not representative)
- real pointer lock
- audible audio
- a human playthrough to confirm the 8–12 minute target

### Known issues and next tasks

1. **Human playtest on target hardware.** Do one full run per path. Record 1080p p50/p95/p99 frame times in `vite preview` together with browser, GPU, render scale and enemy count. Then tune run length and the Arc Pact path.
2. **Floating viewmodels by design.** There are no hands or arms in the game.
3. **Meshy meshes are fused.** Coils, jaws and fans cannot move separately, and emissive detail is baked into the albedo.
4. **Skinned LODs.** Rigged enemies have a single LOD. If profiling shows a cost, add far-distance rigs.
5. **`skipTo` objective text.** With `skipTo`, the first frame still shows the deployment objective. This only affects the dev flag.
6. **Later content.** Feats, sidegrades and difficulty modifiers.
7. **Scene cost (software GL, 1280x720, enemies cleared).** Static props are instanced per asset and LOD with per-instance culling (`src/render/propBatch.ts`).
   | View | Draw calls before / after | Triangles before / after |
   |---|---|---|
   | Great Farm from the nursery door | 519 / 189 | 1.37M / 0.63M |
   | Seed Nursery | 681 / 336 | 1.50M / 0.63M |
   | Pump Hall | 130 / 87 | 0.39M / 0.27M |
   | Cinder Flats, looking north-west | 246 / 134 | 0.58M / 0.62M |

   With the Vaults hall landmarks added (same views): Great Farm from the nursery door 201 / 0.70M, Seed Nursery 352 / 0.76M, Pump Hall 94 / 0.29M; the heaviest other Vaults view is the Farm from its own door, 238 / 0.76M.

   Real-GPU frame times are still unmeasured. `lumen_growth`, `cable_bundle`, `damaged_radio` and several Ashfall props still have LODs that the renderer rejects (UV mismatch), so they draw at full detail; `node scripts/meshy/optimize.mjs --lods-only <glb>` can rebuild them.
8. **Cinder Flats polish.**
   - The `fuel_seam_pipe` model lost its burnt stain.
   - The ash on `rock_ridge` and `wreck_ribs` is beige, against grey ground.
   - The cliff faces cover 6–8 m of the 12 m cliff walls.
   - There is no crawler-specific sound yet; it reuses the hound's charge.
9. **Texture memory.** Decoded textures (with mips) come to about 0.90 GB at boot (`node scripts/assets/audit.mjs` plus the core set from `src/render/assetSets.ts`), and the chosen branch adds 0.13 GB (Slag), 0.32 GB (Cinder) or 0.34 GB (Vaults). The three starter viewmodels are 2048 px; rack weapons, enemies and heroes are 1024 px; props 512 px. Two headless SwiftShader runs ran out of memory during development. If low-memory devices crash, drop the starter viewmodels to 1024 px or free the CPU-side copies of uploaded textures.
10. **Smaller open items.**
    - The Undertow Driver's Covenant can only appear in the last draft, so its two upgrades are reachable only through the `undertow-deep` loadout.
    - At 800x450 the Rivet Lance's recoil grazes the backup label; the viewmodel safe fit assumes 16:9.
    - Smelter Priest, Smelter Zealot and Scorched Miner borrow the walker's gaits, so their feet may slide; hounds have no clip variants yet.

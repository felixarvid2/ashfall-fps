# Hydroponic Vaults, new weapons, new enemies and bosses: plan (2026-12-29)

The owner asked to spend the **monthly** Meshy credits before they reset on 2 Jan 11:45 UTC. About 2,750 credits are available above the floor of 545, which leaves the 542 permanent credits untouched. The money goes to:

1. a Hydroponic Vaults sector;
2. new playable weapons;
3. more enemies and bosses.

**No hands or arms in the game.** The viewmodels stay as floating weapons by design. Generate no hand or arm assets.

## Ground rules

- **Durability.** This container replaced the previous one, and staging and scratchpad were lost. Meshy deletes outputs after 3 days.
  - Optimize, commit and push every accepted asset straight away.
  - Raw downloads go to gitignored `assets-src/meshy/staging/` and are disposable.
- **Spending.** Every paid call goes through `scripts/meshy/meshy.mjs` with its tag.
  - Floor: 545. Each wave re-reads the balance; about 75 credits went through the web app since 4 Dec.
  - Prices were re-checked on 2026-12-29 and are unchanged: image-to-3d with textures costs 30 on meshy-7.5/latest and meshy-7.1, and 15 on t2.5; Ultra geometry adds 5; text-to-image costs 3 (nano-banana) or 6 (nano-banana-2); rigging 5; animation 3 per action.
  - Use `meshy-7.5` (latest) for hero meshes. The new `add_low_poly: true` (+10, meshy-7.5 only) can give pack enemies a clean low-poly mesh.
  - meshy-7 retires 31 Dec and meshy-6 on 28 Jan 2027; don't use them. The recipe in `assets-src/meshy/WAVE1.md` assumes meshy-7.1 and meshy-t2.5 (`"model_type":"smart-topology"`); the quadruped rig takes `"animation_type":"quadruped"`.
- **Memory budget.** The renderer preloads every registry entry (`src/render/assets.ts` `loadAll`). There are already about 289 textures, roughly 1.6 GB decoded in the worst case. So:
  - Clutter and props default to **`--max 512`** textures.
  - Heroes, bosses and viewmodels keep 1024 (2048 only for held weapons).
  - Pack enemies are generated at about 6k triangles.
  - The infrastructure worker adds per-branch lazy loading.
- **Ashfall reference.** The clone is at `/tmp/claude-0/s/088716482620/scratchpad/src/Ashfall`, commit `2841758`. Earlier provenance recorded `7c2b0a6`. Record the actual commit for anything newly copied.

## Routing: a three-way fork

When the yard clears, three exits open:

| Exit | Leads to |
|---|---|
| North | Slag Fields |
| West | Route 7 and the Cinder Flats |
| East | A stairwell or freight lift down into the **Hydroponic Vaults** |

- `LevelDef.branches[mid].arenas` becomes `['slag', 'cinder', 'vaults']`.
- Committing to any branch locks the other two permanently (`gateLocksOn` lists both).
- The Vaults rejoin the relay approach from the east.
- `ARENA_REWARD.vaults = 2`. A run is still 4 encounters and 4 drafts.
- Rewards 2 and 3 must be identical across all three branches for the same seed and picks.

### The Vaults are the first interior
- Underground farm halls overgrown by the Lumen. Read Ashfall `docs/regions/hydroponic-vaults.md` and `src/data/zones/hydroponicVaults.ts`.
- **Shape.** Large halls with ceilings, galleries and real height, joined by short corridors. Keep the halls big: the brief wants room to move.
- **Things to check:**
  - `killY` if the floor sits below 0;
  - the roof under the single sun light;
  - 3 pooled point lights;
  - drone hover height against the ceiling;
  - crawler emergence under a roof.
- **Look.** An `AtmosphereZone` for interiors: humid green-white haze, grow-lamp light, darker ambient.
- **Music.** Ashfall `audio/music/hydroponic_vaults.ogg`.

## Bosses
- **Vault Matriarch.** A mini-boss and the climax of the Vaults encounter, inside the Vaults arena: a huge Lumen-overgrown plant-creature. It is a Meshy biped or quadruped rig, or a static mesh with procedural animation if rigging fails. It has two readable attacks, a vulnerable recovery, and add calls.
- **Relay boss pool.** The relay boss is chosen per seed from a dedicated RNG fork: the existing **Cargo Loader** or a new **Pyre Colossus**, a hulking burning Smelter giant built as a Meshy biped rig. Same arena; distinct attacks and recovery windows.

## New regular enemies (Vaults natives)
| Enemy | Rig | Role |
|---|---|---|
| **Vine Stalker** | Biped | Fast ambusher that drops or lunges from the overgrowth |
| **Spore Carrier** | Biped | Slow; releases a lingering spore cloud (area denial) on death or on a timer |
| **Root Hound** | Quadruped | Pack runner unique to the Vaults; needs a role distinct from the Slag Hound and the Crawler, e.g. it tethers or roots the player briefly |

Optional sector skins for the walker, if credits allow: an ash-crusted Cinder walker and a molten Slag walker.

## New playable weapons
Art already exists in `assets-src/meshy/later/weapons/` at 1024. Check each in the held view and regenerate only if it reads soft.

| Weapon | Firing model | Found on a rack in |
|---|---|---|
| **Furnace Lobber** | Slow arcing heat canisters on a short fuse; the explosion is AoE | Slag Fields |
| **Rivet Lance** | Hold to charge, release a piercing line shot; warm-up and recovery | Cinder Flats |
| **Lumen Splicer** | Short-lived tethers that chain to nearby targets; limited charge and range | Hydroponic Vaults |
| **Induction Array** | Sustained pulse stream that builds heat; deliberate vent action | Conveyor Yard, by the fork |

- **Getting one.** Each mid-branch arena has a rack with one new weapon, visible before the reward-2 cache. Picking it up replaces the currently active main.
  - Under a pact, the rack converts to pledged ammo plus Salvage, as today.
- **Ammo.** Each weapon has its own ammo type and reserve. Drops and top-ups adapt to the weapons carried.
- **Damage.** Lobber splash counts as **direct** damage, with falloff and a per-shot target cap, so card procs keep their existing per-shot caps.
- **Cards.** Each new weapon gets a Covenant card and 2 pact upgrades, 12 new cards in all. A pact is offered at reward 2 or 3 when a new weapon is equipped and no pact is held. General "both main weapons" cards apply to whichever mains are held.
- **Order.** Rivet Lance, Induction Array, Furnace Lobber, then Lumen Splicer.

## Credit allotments (`assets-src/meshy/budgets.json`)
| Tag | Cap | For |
|---|---|---|
| `enemies2` | 750 | 3 Vaults enemies, Vault Matriarch, Pyre Colossus, optional walker skins, re-rolls |
| `vaults` | 850 | Vaults props and heroes, generated after the graybox screenshots |
| `weapons2` | 300 | ammo and pickup models, weapon regenerations if needed |
| `art2d_c` | 200 | 12 card illustrations, Vaults sector card, boss and enemy codex art |
| `final2` | the rest | a final wave to bring the balance down to about 545 |

## Ownership
| Worker | Owns |
|---|---|
| Infrastructure | `src/render/assets.ts` loading and boot progress in `src/game/game.ts`, `scripts/meshy/optimize.mjs`, `scripts/artifact/**`. Texture-budget pass on existing files. |
| Weapons | contract edits for weapons (`MainWeaponId`, `AmmoType`, `FireModel`, related maps), `src/content/weapons.ts`, `src/sim/weapons.ts`, `src/content/cards.ts`, `src/sim/cards/**`, weapon parts of `src/render/viewmodel.ts`, weapon FX in `src/render/fx.ts`, HUD weapon bits in `src/ui/hud.ts`, weapon racks and ammo in `run.ts` and `level.ts` (small, localized edits), tests |
| Enemies and bosses | the `EnemyKind` extension, `src/content/enemies.ts`, `src/sim/enemies/**`, boss logic, the relay boss pool in `src/content/encounters.ts` and `src/sim/director.ts`, `ENEMY_CFG` in `src/render/enemies.ts`, Meshy tag `enemies2` |
| Vaults sim and level | `src/content/level.ts` (Vaults and fork), the Vaults encounters, branch code in `run.ts`, bot, tests, copying Ashfall Vaults files |
| Vaults render | atmosphere and interior lighting, surfaces, Vaults hazards and visuals in `src/render/level.ts` and `atmosphere.ts`, registry entries in `src/content/assets.ts` |
| Lead | `src/sim/types.ts`, `src/content/levelTypes.ts`, `src/render/types.ts` unless delegated above; budgets; docs; commits |

**Concurrent edits.** Workers edit concurrently. Re-read a file right before editing it, keep edits localized, and don't reformat others' code. Temp viewing files go under `public/assets/_*`, which is gitignored.

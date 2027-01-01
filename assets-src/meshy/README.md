# Meshy assets: pipeline, spend and inventory

This folder holds the source side of the Meshy-generated assets for SLAGWIRE. The shipped files are in `public/assets/meshy/`. Their provenance (task ids, credits, modifications) is in `docs/ASSETS.md`, section "Meshy-generated assets (2026-11-30)".

## Layout

| Path | Contents | In git |
|---|---|---|
| `WAVE1.md` | Rules and recipes for wave-1 workers (spend rules, proven settings, output format) | yes |
| `budgets.json` | Credit allotment per tag (`pilot`, `weapons`, `enemies`, `props`, `art2d`, `env2`, `later2`, `art2d_b`, `final`) | yes |
| `ledger.jsonl` | Append-only log. `submit` events (task id, kind, tag, asset, cost, balance before, body), `status` events (status and downloaded files), `rejected` events (HTTP error, cost 0) | yes |
| `manifest-<tag>.json` | One JSON entry per accepted asset: id, shipped `file` or `later` path, kind, LODs, height, tris, bytes, forward axis, clip names, role, models, task ids, credits, notes | yes |
| `concepts/<name>.webp` | Accepted concept images (see below) | yes |
| `later/**` | Optimized models for later content. Not loaded by the game yet | yes |
| `staging/<asset>/<kind>-<task id>/` | Raw downloads from Meshy, before optimizing | no (gitignored) |
| `.submit.lock/` | Lock directory used by the gateway while a submit runs | no (gitignored) |

Meshy keeps task outputs for at most 3 days. Staging is the only copy of a raw mesh until it is optimized, so optimize before the window closes.

## Pipeline

1. **Concept.** Text-to-image (`nano-banana` or `nano-banana-2`) on a plain light grey background, isolated object, "no text, no logos, no hands". Characters use `pose_mode: "a-pose"`. Every concept is checked by eye before a mesh is paid for. One re-roll per rejected concept.
2. **Mesh.** Image-to-3D. Static props and pickups use `meshy-t2.5` with `smart-topology`. Hero props, weapons and biped and quadruped enemies use `meshy-7.1` with `should_remesh` and a target polycount. Textured and PBR.
3. **Rig and animation (enemies only).** `rigging-check`, then `rigging` (`animation_type` biped or quadruped, `height_meters`), then one `animation` task with `action_ids` (3 credits per action).
4. **Review.** Each mesh is viewed rendered. One re-roll per rejected mesh.
5. **Optimize.** `scripts/meshy/optimize.mjs` (below) writes the game file, and LODs for static models.
6. **Place.** Shipped files go to `public/assets/meshy/<category>/`. Later content goes to `assets-src/meshy/later/<category>/`. Each accepted asset gets a manifest entry.
7. **Integrate.** The registry in `src/content/assets.ts` (ids `meshy.<category>.<name>`) and the renderers use the files. This is a separate code step, not part of the generation workers.

### Gateway: `scripts/meshy/meshy.mjs`

Every paid Meshy request goes through the gateway. Run it from the repo root with `NODE_USE_ENV_PROXY=1`.

- `balance` shows the account balance and the permanent and monthly credits.
- `spend` shows spend per tag against each allotment.
- `submit --kind <kind> --tag <tag> --asset <name> --cost <credits> [--body '<json>'] [--image f.png] [--images a,b] [--model f.glb] [--note text]` is the only way to start a paid task. It checks the allotment for the tag and the account floor, takes a lock, and appends the task to `ledger.jsonl` before anyone polls it. A task is never left unlogged.
- `wait --kind <kind> --id <task id> --asset <name>` polls the task and downloads its outputs into staging as soon as it succeeds.
- `get --kind <kind> --id <task id>` reads a task without downloading.

Rules enforced or stated in `WAVE1.md`:

- **Floor.** The account must not go below `MESHY_FLOOR`, which defaults to 545. A submit that would cross it is refused.
- **Allotments.** A tag may not spend more than its line in `budgets.json`.
- **Prices.** `--cost` must match Meshy's price: text-to-image `nano-banana` 3, `nano-banana-2` 6; image-to-3D `meshy-7.1` textured 30 (plus 5 for Ultra geometry), `meshy-t2.5` textured 15; rigging-check 1; rigging 5; animation 3 per action; remesh 5.
- **One submit per shell call**, and at most three of a worker's own tasks in flight. A rejected POST (for example HTTP 429) logs with cost 0; retry later.
- Rejected requests seen in wave 1 (8 in total, none charged): `meshy-t2.5` requires `model_type: smart-topology` (6 times). Two animation requests were refused: `lumen_crawler` (the four-legged rig's skeleton was not recognised) and `lumen_crawler_v2` (a quadruped action sent to a character that is not a quadruped animal).

### Optimizer: `scripts/meshy/optimize.mjs`

```
node scripts/meshy/optimize.mjs <raw.glb> --out public/assets/meshy/props/<name>.glb [options]
```

Options: `--max <px>` (default 1024; 2048 for viewmodel weapons), `--quality <1-100>` (WebP, default 88), `--height <m>`, `--scale <s>`, `--rotate-y <deg>`, `--pivot base|center|none`, `--tris <n>` (simplify LOD0 first), `--lod-ratios a,b` (default 0.5,0.2), `--no-lods`, `--keep-textures`, `--json`.

Static models: dedupe, weld, prune, base pivot (x and z centred, y min 0), textures to WebP, LOD1 and LOD2 with no images (their material names match LOD0), meshopt. Skinned models: no re-pivot, no LODs, skins and animations kept, animation keys resampled.

### Viewer

`render-test.html?asset=<path under public/assets>` renders one asset. Use `&mode=weapon` for viewmodels, `&mode=crowd` for enemy crowds, and `&lod=N` for a LOD level. It is a dev page (`src/render/devMain.ts`, `src/render/assetViewer.ts`) and is not part of the game.

## Concepts

`concepts/` holds the accepted concept images for each asset, saved as WebP. 69 of the 72 are 512 px on the longest edge. The other three (`grow_rack`, `irrigation_tank`, `road_sign_post`) are 512×702. They are kept in the repo for review. They are not shipped.

## Spend

Ledger totals (`ledger.jsonl`, 214 paid submits, 8 rejected at cost 0):

| Tag | Allotment | Spent | Left in allotment | Paid submits |
|---|---|---|---|---|
| pilot | 240 | 225 | 15 | 18 |
| weapons | 290 | 216 | 74 | 12 |
| enemies | 340 | 309 | 31 | 26 |
| props | 620 | 543 | 77 | 50 |
| art2d | 200 | 159 | 41 | 30 |
| env2 | 330 | 324 | 6 | 36 |
| later2 | 230 | 224 | 6 | 25 |
| art2d_b | 70 | 54 | 16 | 9 |
| final | 74 | 72 | 2 | 8 |
| **Total** | **2394** | **2126** | **268** | **214** |

By kind: text-to-image 498 (114 submits), image-to-3D 1455 (75), image-to-image 6 (1), rigging-check 8 (8), rigging 45 (9), animation 114 (7).

Split by what the credits bought:

- Shipped groups (`public/assets/meshy/`): 90 groups, 1671 credits. That includes 60 credits on attempts that were not shipped (re-rolls and alternates).
- Later content (`later/**`) and one unshipped pilot alternate (`weapon_rack_71`, 30): 425 + 30 credits.
- Together: 2126, which matches the ledger total.

### Balance

- Balance before the first paid submit: 2714.
- Balance before the last paid submit (`lamp_array`, 15 credits): 564. After it: **549**. Of that, 542 are permanent credits, which were not touched. The 549 and 542 figures were supplied for this write-up; they are not in the ledger.
- The floor is 545, so only 4 credits are spendable above it. The 268 credits left in the allotments cannot be spent without lowering the floor.
- **Not reconciled.** The balance fell by 2165 (2714 to 549), but the ledger records 2126. The 39-credit gap is not explained by the ledger. In four places the balance recorded at one submit is not the previous submit's balance minus its cost. Workers submit in parallel, so the order of balance reads is not reliable, and the gap may include charges that were never logged. Check the Meshy dashboard before budgeting from these numbers.

2026-12-04 Cinder Flats: tag cinder spent 168 credits (cap 400)

## Later content (not shipped)

These optimized models are in `later/`. The five Cinder Flats kit props and the Lumen Crawler were promoted to public/assets/meshy/ on 2026-12-04 (crawler simplified to 5,967 tris); the rest are still unregistered.

| Asset | Category | Tag | Credits | Note |
|---|---|---|---|---|
| `lumen_crawler` | enemy | enemies | 39 | Static only. Humanoid mesh on all fours; rigged as quadruped, but the animation API refused it. Superseded by v2 |
| `lumen_crawler_v2` | enemy | later2 | 59 | Quadruped rig, 39 joints. Replaces the humanoid wave-1 crawler |
| `ash_dune_rock` | prop | later2 | 18 | Cinder Flats |
| `broken_pylon` | prop | later2 | 18 | Cinder Flats |
| `burnt_hab_module` | prop | later2 | 18 | Cinder Flats |
| `grow_rack` | prop | later2 | 21 | Hydroponic Vaults. Concept re-rolled once |
| `infested_planter` | prop | later2 | 18 | Hydroponic Vaults |
| `irrigation_tank` | prop | later2 | 18 | Hydroponic Vaults |
| `lamp_array` | prop | final | 18 | Overhead, hang at about 2.5 m |
| `road_sign_post` | prop | later2 | 18 | Cinder Flats |
| `vault_door` | prop | later2 | 18 | Hydroponic Vaults |
| `wrecked_crawler_truck` | prop | later2 | 18 | Cinder Flats |
| `furnace_lobber` | weapon | weapons | 36 | Heat-canister launcher |
| `induction_array` | weapon | weapons | 36 | Sustained pulse projector |
| `lumen_splicer` | weapon | weapons | 36 | Tether projector |
| `rivet_lance` | weapon | weapons | 36 | Charged rail lance |

Other unshipped Meshy output: `weapon_rack_71` (pilot, a meshy-7.1 version of the weapon rack, 30 credits; the shipped version is `weapon_rack_t25`), and `keyart_a` (menu key art A, 6 credits; `keyart_b` is shipped as `ui/keyart.webp`).

## Reconciliation (2026-11-30)

The account balance fell from 2714 to 549 (2165 credits). The gateway ledger accounts for 2126 credits across 214 tasks, all SUCCEEDED; 8 POSTs were rejected with HTTP 400 and cost 0.

The 39-credit difference comes from three tasks that did **not** go through the gateway. They appear in Meshy's task listings but not in `ledger.jsonl`:

| Task | Created (UTC) | Type | Name / model |
|---|---|---|---|
| `e583a035-8dfd-4973-92de-037d412d5d89` | 08:10 | text-to-image | "Slagborn Bloater" concept, `gpt-image-2-5-flare` |
| `190c760c-0078-4c22-8fb1-0a2582daa9b8` | 08:30 | image-to-3d | "Slagborn Bloater Model" |
| `095dc0d9-f8ea-59d2-9a67-ac65b9fc1ff9` | 08:32 | image-to-3d | "Slagborn Bloater Model" |

The account owner confirmed on 2026-11-30 that they created these three tasks in the Meshy web app. They are not part of this pipeline, and none of their outputs are in this repository. With them, the spend reconciles exactly: 2126 + 39 = 2165.

## Raw outputs

By the owner's decision on 2026-11-30, the full-resolution Meshy outputs (2K textures, about 3.5 GB) are **not** kept. The gitignored `staging/` folder disappears with the container, and Meshy deletes API outputs after 3 days. The canonical sources are the optimized 1024 px assets (2048 px for viewmodel weapons), together with the 512 px concepts in `concepts/` and the task ids in `ledger.jsonl`.

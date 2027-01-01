# Meshy wave 1 — shared rules for generation workers

Project: ASHFALL: SLAGWIRE (`/home/user/ashfall-fps`). Read `README.md`, `docs/ASSETS.md`, `docs/research/ashfall-refinery.md` (lore, palette), `src/content/assets.ts`, `src/render/assets.ts`.

## Spending (hard rules)
- Every paid request goes through the gateway, **one submit per Bash call** (batched submits get blocked by the permission classifier):
  `NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1 node scripts/meshy/meshy.mjs submit --kind <kind> --tag <your tag> --asset <name> --cost <credits> [--body '<json>'] [--image f.png] [--images a.png,b.png] [--model f.glb] [--note text]`
  then `... meshy.mjs wait --kind <kind> --id <id> --asset <name>` (downloads into gitignored `assets-src/meshy/staging/<name>/`). `meshy.mjs spend` shows your tag's spend; the gateway refuses anything over your allotment or below the account floor.
- Prices (`--cost` must match): text-to-image / image-to-image nano-banana 3, nano-banana-2 6; image-to-3d meshy-7.1 textured 30 (+5 Ultra geometry); meshy-t2.5 textured 15; rigging-check 1; rigging 5; animation 3 per action; remesh 5.
- Keep at most 3 of your own tasks in flight (other workers share a ~10-task concurrency limit). If a POST is rejected (429 etc.) the gateway logs it with cost 0; just retry later.
- Look at every concept (Read the PNG) before paying for a mesh. Reject/iterate at the concept stage; max one re-roll per rejected concept or mesh. Accept a mesh only after viewing it rendered (`render-test.html?asset=<path under assets>` with `&mode=weapon|crowd`, `&lod=N`; Playwright helper in `/tmp/claude-0/-home-user-ashfall-fps/a279d549-df0a-5c1b-8507-39e5c0ea7dd9/scratchpad/meshy-pilot/shot.cjs`; run your own vite on a unique port).
- Use your allotment fully on the backlog, in rank order; if items remain unfunded, list them.

## Proven recipes (pilot)
- Concept: text-to-image, plain light grey background, isolated object, neutral studio light, "no text, no logos, no hands". Characters: `pose_mode: "a-pose"`, aspect 3:4. Avoid glows/beams/sparks that would become geometry (glow is baked into albedo anyway). Style: dark industrial refinery, scorched gunmetal, chipped off-white ceramic, rust, worn burnt-orange/hazard paint, sickly green Lumen accents.
- Static prop / pickup: `image-to-3d` `{"ai_model":"meshy-t2.5","model_type":"smart-topology","should_texture":true,"enable_pbr":true,"target_polycount":<3000 pickup / 8000–15000 prop>}` = 15. Hero props (seen up close, objectives): meshy-7.1 `{"should_remesh":true,"target_polycount":20000,"enable_pbr":true}` = 30.
- Weapon (viewmodel): meshy-7.1, remesh 30000, enable_pbr = 30. Orient so barrel is along X with muzzle at −X, +Y up (pilot scattergun came out that way).
- Biped enemy: a-pose concept → meshy-7.1 (pose_mode a-pose, remesh 20000) 30 → rigging-check 1 → rigging (height_meters) 5 → ONE animation task with `action_ids` (3 each; returns one GLB, one clip per action). Prefer in-place actions (e.g. 674 Stumble_Walk_inplace). Pilot used [0 Idle, 674, 14 Run_02, 4 Attack, 178 Hit_Reaction, 8 Dead]. Action list: `/tmp/claude-0/-home-user-ashfall-fps/a279d549-df0a-5c1b-8507-39e5c0ea7dd9/scratchpad/meshydocs/animation-library.txt`.
- Quadruped: rigging `{"animation_type":"quadruped"}` (NOT "type"); wolf actions 1264 walk_forward, 1257 run_fight_forward, 1253 idle_fight, 1256 jump_start, 1250 dead.
- Optimize every accepted raw GLB with `node scripts/meshy/optimize.mjs` (see its header: `--out`, `--max`, `--height`, `--rotate-y`, `--pivot`, `--tris`, `--lod-ratios`, `--no-lods`). Static assets get LOD1/LOD2 (no images); skinned assets get no LODs. Texture max 1024 (2048 only for viewmodel weapons).

## Outputs
- Assets the game will load now → `public/assets/meshy/<category>/<name>.glb` (+ `_lod1/_lod2`). Assets for later content (not loaded yet) → `assets-src/meshy/later/<category>/` (same optimized format).
- Concept → `assets-src/meshy/concepts/<name>.webp` (512 px, small).
- Append one JSON object per accepted asset to `assets-src/meshy/manifest-<your tag>.json` (a JSON array): `{ "id": "meshy.<category>.<name>", "file": "meshy/<category>/<name>.glb" | null, "later": "assets-src/meshy/later/...", "kind": "model"|"skinned", "lods": [...], "heightMeters": n, "tris": n, "bytes": n, "forward": "-z"|"+z"|"-x"|"+x", "clips": {"idle":"…","walk":"…","run":"…","attack":"…","hit":"…","death":"…"}, "role": "what it is in the game", "conceptModel": "…", "meshModel": "…", "tasks": ["ids…"], "credits": n, "notes": "…" }`.
- Do NOT edit `src/content/assets.ts`, gameplay code, or other workers' files; an integration step follows. You may extend `src/render/assetViewer.ts` only if needed for viewing.
- No git commits. Raw downloads stay in gitignored staging.

## Final report (< 350 words)
Accepted assets (name, model, tris, size, credits), rejects and why, unfunded backlog items, credit total from `meshy.mjs spend`, screenshot paths, integration notes (scale, forward axis, clip names, emissive hints).

# Asset pipeline: Gemini → Tripo → Blender/gltf-transform → checker

This is the spec for the tooling that makes D1–D4 assets reproducible. It doesn't load new assets into the game; wiring them in is each D ticket's job. Art rules come from `design/art/art-bible.md` (§5, §8, §9) and the prompts from `design/art/turnaround-prompts.md` and `design/art/concept-prompts.md`.

## Flow

1. **Sheet** (`art:image`): run a named prompt through Gemini and save the PNG and its metadata.
2. **Views** (`art:views`): split a four-view turnaround sheet into front, left, back and right PNGs. Turnaround sheets are four equal columns sharing one feet line.
3. **Model** (`art:model`): upload the views to Tripo, run multiview-to-model, poll until done, and download the GLB. Optional extra steps:
   - auto-rig (humanoid, Mixamo-compatible skeleton);
   - retarget preset animations.
4. **Process** (`art:process`), in two parts:
   - **gltf-transform (Node):** weld, prune, then simplify into LOD0, LOD1 and LOD2 to the §8 budget for the entity's class.
   - **Blender, headless:** resize textures to the tier size and bake a team-colour mask from the Azure (`#3FA9F5`) cloth regions.

   Output goes to a staging folder, not to `public/models/`.
5. **Check** (`art:check`): reject an asset that breaks any of the checker rules below.

### Reference images and base plans

- `pnpm art:image <prompt-id> --reference <file>[,<file>...]` sends reference images with the prompt. The flag can be repeated. PNG or JPEG, at most 6 files, each at most 15 MB. The images go first in `input`, in the order given, then the prompt text. A dry run checks that every file exists and is a PNG or JPEG, and names the bad file. The metadata JSON records the file paths (relative to the repo root where possible).
- `--name <output-name>` saves `<output-name>.png` and `.json` instead of `<prompt-id>.*`, so one prompt can be run more than once.
- `--new-chat` leaves out `previous_interaction_id` for that call. The session file is still updated afterwards.
- `pnpm art:plan <mapName> --territory <n> [--out <file>] [--size <px>]` (free) draws a to-scale, text-free top-down plan of one Territory's base to use as a reference. It covers the base and its lane out to 40 m past the gate, plus a 10 m margin. Default output is `art-src/raw/plan-<mapName>-t<n>.png`, 2048 px square.
  - Orientation matches the minimap: world +x is right, world +z is down.
  - Flat colours for unwalkable ground, walkable ground, deep water, ford, bridge, cliff, the Keep, each Structure Site (one colour per Structure id) and the gate (10 m by 3 m, turned to its facing). Footprints come from the game's registries.
  - `<out>.legend.json` lists the colours, each Structure's id, centre and footprint, the region bounds, metres per pixel and the orientation.

Raw outputs (sheets, views, Tripo GLBs) go to `art-src/raw/`, which is git-ignored. Only the processed assets that a D ticket accepts are committed later.

## Spending and key safety

- **Keys:** read only from `process.env.GEMINI_API_KEY` and `process.env.TRIPO_API_KEY` (Windows user variables). Never logged, written to metadata or put in URLs. The scripts fail fast with a clear message if a key is missing.
- **Dry run by default.** A paid call needs `--spend`, plus `--max-usd <n>`, a per-run cap. The scripts estimate cost before each call and refuse when the estimate would exceed the cap.
- **Cost ledger:** every paid call appends to `art-src/ledger.jsonl` (git-ignored) with the time, provider, operation, entity, estimate, and the actual `cost_amount` when Tripo returns one.

## Gemini image API (checked 2026-12-12, aistudio.google.com/docs/image-generation)

- **Request:** `POST https://generativelanguage.googleapis.com/v1beta/interactions` with header `x-goog-api-key`. The docs' examples also send `Api-Revision: 2026-05-20`.
- **Body:** `model`, `input` (text, or parts like `{type:"image", mime_type, data}`), and `response_format: {type:"image", mime_type:"image/png", aspect_ratio:"16:9", image_size:"2K"}`. The `image_size` value is uppercase.
- **Response:** the image is the base64 `data` of the first `type:"image"` block in `steps[type=="model_output"].content[]`.
- **Consistency:** pass `previous_interaction_id` from the prior response to keep one "chat", e.g. the style block, then each sheet. The metadata stores interaction ids.
- **Model:** `gemini-nano-banana-3` by default; configurable. `gemini-2.5-flash-image` is deprecated.
- **Price:** about $0.05 per 2K image. There's no free tier for image models.
- **Watermark:** outputs carry a SynthID watermark.

## Tripo API (checked 2026-12-12, developers.tripo3d.ai)

- **Base and auth:** `https://openapi.tripo3d.ai/v3`, header `Authorization: Bearer <key>`. Responses come wrapped as `{code:0, data}`.
- **Upload:** `POST /v3/files` (multipart, field `file`) returns `data.file_token`. Images up to 20 MB.
- **Multiview model:** `POST /v3/generation/multiview-to-model`.
  - Body: `inputs: [{front:<token>},{left:..},{back:..},{right:..}]` (front required, at least 2 views), `model: "v3.1-20260211"`, `texture:true`, `pbr:true`, `texture_quality:"detailed"`, `face_limit`, `smart_low_poly`.
  - Model versions are configurable, because the docs disagree about the newest one.
- **Single image:** `POST /v3/generation/image-to-model` takes the same options with a single `input`, e.g. for props from the armoury sheet.
- **Rig:**
  - `POST /v3/animations/rig-check` (free) first.
  - Then `POST /v3/animations/rig` with `model:"v3.0-20260909"`, `rig_type:"biped"`, `spec:"mixamo"`, `out_format:"glb"`.
- **Retarget:** `POST /v3/animations/retarget` takes the rig task id as `input`, plus `animations` (up to 5 presets), `animate_in_place:true` (root motion stays stripped, per §8) and `out_format:"glb"`.
- **Polling:** `GET /v3/tasks/{id}` every 2 s or more. Statuses are queued, running, success, failed and cancelled. The model is at `data.output.model_url`, and the cost at `data.cost_amount`.
- **Limits:** HTTP 429 means back off; obey `Retry-After`. Concurrency limits apply.
- **Retention:** outputs expire after about 7 days, so download them immediately.
- **Approximate prices:**

  | Step | Price |
  |---|---|
  | Multiview or image to model | $0.20–0.30 |
  | Auto-rig | $0.25 |
  | Retarget | $0.10 per animation |
  | Rig check | free |

## Budgets the checker enforces (art bible §8)

LOD0 triangle caps per class and tier. Structure and Keep are separate classes; the §8 row `2k / 4k` means Structure 2k and Keep 4k.

| Class | Low | Medium | High |
|---|---|---|---|
| troop | 1500 | 3000 | 5000 |
| hero | 4000 | 6000 | 10000 |
| knight (rider + horse) | 3000 | 5000 | 8000 |
| golem | 5000 | 8000 | 12000 |
| structure | 2000 | 4000 | 8000 |
| keep | 4000 | 8000 | 15000 |

**LOD1 and LOD2** use the troop row's ratios for every class, rounded down to the nearest 50:

| Tier | LOD1 | LOD2 |
|---|---|---|
| Low | 0.53 × LOD0 | 0.20 × LOD0 |
| Medium | 0.40 × LOD0 | 0.13 × LOD0 |
| High | 0.40 × LOD0 | 0.12 × LOD0 |

For troops this reproduces §8 exactly: 800/300, 1200/400 and 2000/600.

**Textures**, longest edge in pixels:

| Tier | Size | Normal map |
|---|---|---|
| Low | 512 | no |
| Medium | 1024 | no |
| High | 1024 | allowed |

## Clip names the checker enforces

Clip names live in a data file (`scripts/art/data/clips.json`) and are seeded with the names the game plays today:
- `Idle`, `Idle_HitReact1`, `Running_A`
- `1H_Melee_Attack_Chop`, `2H_Melee_Attack_Slice`, `1H_Ranged_Shoot`, `Spellcast_Shoot`
- `Hit_A`, `Death_A`
- the horse's `Death`

§10 adds names the game doesn't play yet:
- `Walk`, `Combat_Guard`, `Turn_Pivot`
- `Reload_Crossbow`, `Reload_Musket`
- `Death_B`, `Death_C`
- horse `Trot`, `Canter`
- Golem `Stomp_Walk`

The checker's rules:
- **Errors:** a clip name not on the list; any root translation in a clip.
- **Required clips:** an asset class can declare a required subset (foot troop: `Idle`, `Running_A`, `Hit_A`, `Death_A`, plus its attack clip). A missing required clip is an error.
- **Warnings:** missing optional §10 clips, until D1 makes them required.

Tripo's preset names are mapped to these names by a table in the same data file.

## Other checker rules

- **Skeleton:** a foot unit's bone names must match `scripts/art/data/skeleton-mixamo.json` (the Mixamo bone list Tripo's mixamo spec produces) until D1 fixes the canonical list.
- **Units:** 1 unit = 1 m, Y up.
- **Team mask:** present on every character and structure.
- **Download size:** the staged total stays under the 30 MB first-load budget.

# Art overhaul build plan, part 2

Follows `design/art/build-plan.md` (part 1, in PR #64). Same rules: presentation only, replay files byte-identical, view-side team palette, §8 budgets per tier.

**Decided on 2026-12-12:**
- **Asset budget:** $40 in total for AI generation (D2, D3, D4). Every paid run uses `--spend --max-usd`, and the cost ledger is the record.
- **Death clips:** Tripo's `preset:fall` is the stand-in `Death_A` for new characters. Mixamo clips replace it later in D1.
- **Branching:** each stream works on its own branch cut from `art-overhaul` and merges back into it, so it reaches `main` through PR #64 or a follow-up PR.

## Streams

Each stream owns a set of files. Streams that share a file run one after the other, never side by side.

| Stream | Tickets | Owns (main files) | Starts | Needs |
|---|---|---|---|---|
| **S1 Animation fix** | B0 #65: unit skeletons never animate; #52 | `src/view/cartoon-battlefield.ts` (mixer update), `src/view/graphics.ts` | now | — |
| **S2 Terrain** | A3 #50 | `src/view/cartoon-map.ts`, `src/view/cartoon-art.ts`, terrain textures | now, from `art-world-a3-wip` | — |
| **S3 Heraldry** | A4 #51 | `src/view/team-palette.ts`, emblem SVGs, banner textures, UI team colours | now | — |
| **S4 Assets** | #63 round 3, then D2 #60, D3 #61, D4 #62, D5 #66 | `scripts/art/`, `art-src/`, `public/models/`, `src/view/asset-loader.ts`, `src/view/cartoon-models.ts` | when #63 round 3 lands | $40 budget |
| **S5 Combat** | B2 #53, then B4 #55 | `src/view/cartoon-effects.ts`, death and structure code in `cartoon-battlefield.ts` | when S1 lands | S1 |
| **S6 Performance** | A5 #67: unit draw calls | unit rendering (instancing, LOD, impostors, shadows) | when D5 lands | S4 |
| **Chores** | #68: npm install conflict; declare `meshoptimizer` | `package.json`, lockfile | after #63 round 3 | — |

**Waiting on the owner:** sign off the #54 combat effects once S1 makes animation visible. #64 merges whenever you're ready; later streams retarget to `main` after that.

## New tickets

### B0 (#65): Unit skeletons never animate
In `cartoon-battlefield.ts`, the mixer timestamp starts as "now", so the first delta is 0, the update is skipped and the timestamp is never stored. Living units never leave their bind pose. The horse mixer has the same problem. This has been on `main` since phase 4.

**Done when:**
- Both mixers advance from their first frame.
- A pure helper decides whether to update and by how much, and it is tested.
- In the browser, `upperarmr` moves across frames on `?bench&armies=full&testhooks`.
- #52 is re-checked and closed.

### D5 (#66): Pipeline assets in the game
Load staged pipeline GLBs (LOD0–2, team mask) from `public/models/` in place of the KayKit model for that unit kind or Structure.

**Done when:**
- Each kind uses its LOD by camera distance.
- The team mask tints with the view palette (A4).
- Clips map by name (`Idle`, `Running_A`, attack, `Hit_A`, `Death_A`).
- Kinds without a pipeline asset keep their KayKit model.
- The download stays under 30 MB.
- Credit lines are in `public/models/asset-credits.md`.
- Tests cover the kind→asset table; a browser screenshot shows the footman against `blueprint_footman_sheet.jpg`.

### A5 (#67): Unit draw-call budget
The full-army Medium bench is about 930 draw calls against a budget of 400, almost all from units. Measure again after D5, then cut the cost:
- distant-LOD instancing or impostors;
- cheaper or merged shadow casters;
- a skinned-mesh batching experiment.

**Done when:** `?bench&armies=full&quality=medium` stays at or under 400 calls and Low stays cheap.

## Asset production order (S4)

1. **Footman** (D2):
   - retarget `preset:idle`, `run`, `slash`, `hurt` and `fall` on the existing rig ($0.50);
   - process, check and stage it;
   - D5 wires it in.

   This proves the whole path before spending more.
2. **Remaining characters** (D2): crossbowman, musketeer, warlord hero and knight rider. The horse and the Golem use their own rigs, so they come last, or keep their current models if Tripo's quadruped rig doesn't fit.
3. **Structures** (D3), each through image-to-model:
   - Keep, Gate, the structure types and arena ruins;
   - damage stages as separate models at the §10 HP bands.
4. **2D art** (D4) through Gemini: portraits, ability icons and title key art.

Stop and report when spend reaches $40, or when any asset fails `art:check` twice.

---
name: asset-spec
description: "Build Commander Wars' visual entity inventory and per-asset specs (3D models, animations, VFX, terrain, UI) anchored to design/art/art-bible.md, with sourcing notes and optional concept-art prompts. Run after the art bible."
argument-hint: "[unit:<name> | structure:<name> | map:<name> | vfx:<name> | ui:<screen>]"
user-invocable: true
---

Adapted from the `/asset-spec` skill of Claude Code Game Studios (MIT, Donchitos); see `.claude/THIRD-PARTY-NOTICES.md`. This version is wired to this repo: its source of truth is the game's registries, not GDD files.

# Asset Spec

## Phase 0: Pick the target

With no argument, check `design/assets/entity-inventory.md`:
- If it exists, find the first row with status **Needed** that has no spec yet, and ask "Spec **[name]** next?" (Yes / Pick another / Stop).
- If it doesn't exist, run the inventory flow below.

### Inventory flow

1. **Gather** what the game shows, from its data rather than guesses:
   - Units and heroes: `src/game/units/unit-registry.ts` (`UNIT_DEFINITION_DATA`, role flags).
   - Structures and gates: `src/game/structures/structure-registry.ts`.
   - Maps, Territories and Structure Sites: `src/game/maps/maps.ts`.
   - Abilities, skills and auras (for spell VFX): `src/game/abilities/ability-registry.ts`.
   - Items (icons): `src/game/items/catalog.ts`.
   - What is drawn now, and with which asset: `public/models/manifest.json` and the `src/view/` files.
   - UI screens and HUD: `src/ui/` and `design/title/`.
   - The art bible: named categories, Section 8 standards and the Section 10 motion list.
2. **Organise** the findings into: Heroes · Regiment troops · Cavalry and mounts · Structures · Gates and walls · Terrain and map · Vegetation and props · Animations · VFX · UI screens · HUD elements · Icons · Audio (descriptions only). For each entry, note its source and the current asset, if any.
3. **Review it with the user.** Show the list and ask what is missing and what isn't needed.
4. **Write** `design/assets/entity-inventory.md` after asking "May I write the entity inventory to `design/assets/entity-inventory.md`?". Use tables with these columns: # | Name | Type | Current asset | Description | Source | Status (Needed / Replace / Keep).

## Phase 1: Context for one target

Read `design/art/art-bible.md` by section; stop if it is missing ("Run `/art-bible` first"). Take Sections 1, 3, 4, 5/6 (whichever fits), 8 and 10. Read the target's registry entry and its current rendering code. Check `design/assets/specs/` for assets that can be shared, such as a hit spark used by several units.

## Phase 2: List the assets

Name every asset the target needs: the mesh or model, team-colour mask, LOD, animation clips (each with its role in Section 10), VFX, icons and portrait. Confirm the list with the user before speccing.

## Phase 3: Specs

Spawn `art-director` and `technical-artist` in parallel.
- **art-director:** a 2–3 sentence visual description per asset, specific enough that two artists would make the same thing; the art-bible rules it follows, cited by section; and an optional concept-art prompt.
- **technical-artist:** triangle and texture budget per quality tier (from Section 8, not invented); format and export settings; naming; animation clip list with frame timing that matches the simulation; and engine constraints.

Surface every disagreement between the two; never pick one silently.

## Phase 4: Compile and review

Present each asset in this format:

```
## ASSET-[NNN] — [Name]
| Field | Value |
|---|---|
| Category | Model / Animation / VFX / Terrain / UI / Icon / Audio |
| Budget | [tris per tier, texture size] |
| Format | [GLB / KTX2 / PNG / SVG …] |
| Naming | [e.g. char_footman_idle_01.glb] |
| Source | [CC0 pack + exact file / project-authored / commission / to be found] |
| Licence | [CC0 / …] |

**Visual description:** …
**Art bible anchors:** §3 …, §4 …, §10 …
**Animation / timing:** … (synced to the simulation's existing hit frame; never changes it)
**Concept prompt (optional):** …
**Status:** Needed
```

Then ask: approve all / revise one / change the direction.

## Phase 5: Write

After approval, ask "May I write `design/assets/specs/[target]-assets.md`?". If the file already exists, update it in place: keep the existing IDs and append any new ones. Then update `design/assets/asset-manifest.md` (a progress summary plus a table per target). Asset IDs are numbered across the whole project; grep `ASSET-` in the manifest to find the next one.

## Rules

- Every asset must be CC0 or project-authored. Record each new source in `public/models/asset-credits.md` once it is used. Don't spec anything that copies a specific existing game's characters or look.
- Rendering and asset changes are built by Codex through the `codex-build` skill; this skill only writes specs.
- Never change game rules or simulation timing for an animation.

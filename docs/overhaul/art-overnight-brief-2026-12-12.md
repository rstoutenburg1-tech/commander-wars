# Art overhaul: overnight brief, 2026-12-12

Everything is on branch `art-overhaul`, not pushed, no PR. Parent issue [#47](https://github.com/rstoutenburg1-tech/commander-wars/issues/47).

**Gates on the merged branch:**
- `pnpm test`: 362/362.
- `pnpm build`: passes.
- `pnpm test:browser`: 33/33.
- Replay test and baseline: byte-identical to before the overhaul.
- `TEAMS[].color`: unchanged.

## What landed (merged into `art-overhaul`)

| Ticket | What you'll see | Branch / commit |
|---|---|---|
| [#48](https://github.com/rstoutenburg1-tech/commander-wars/issues/48) A1 bench | `?bench&armies=full&quality=<tier>` puts all four full armies in camera at the arena. `window.__bench` reports fps, frame times, draw calls by pass and by category, and min/avg/max units on screen. | `art-world` 781410e |
| [#49](https://github.com/rstoutenburg1-tech/commander-wars/issues/49) A2 lighting | Low warm south-west sun with long shadows raking from trees, walls and the Keep; cool ash fill; height haze; smoke on land only (one draw call). Low grades inside ACES, Medium adds one grade pass, High adds half-res bloom. | `art-world` 3e48bf2 |
| [#52](https://github.com/rstoutenburg1-tech/commander-wars/issues/52) B1 melee timing | Sword and axe contact now plays on the damage frame, with a 2-frame visual hit-stop. Simulation timing is unchanged. | `art-combat` c260b9b |
| [#56](https://github.com/rstoutenburg1-tech/commander-wars/issues/56) and [#57](https://github.com/rstoutenburg1-tech/commander-wars/issues/57) C1 and C2 HUD | Bevelled steel panels with rivets; a stitched red-leather header with the team jewel; glyph command slots with corner hotkeys; regiment tabs attached to the HUD; a muted minimap; the green-amber-red health ramp. | `art-ui` 2f43491 |
| [#58](https://github.com/rstoutenburg1-tech/commander-wars/issues/58) C3 title and menus | A dusk title scene (warm sun behind a ridge, smoke bank, embers, the four beast banners); lobby seats with beasts; steel/leather loading screen and F10 menu. | `art-ui` 23ded18 |
| [#54](https://github.com/rstoutenburg1-tech/commander-wars/issues/54) B3 combat VFX | All combat effects in 7 shared instanced batches; bone-white shield sparks on frontal footman hits; merged musket smoke; bolt trails and capped spent bolts; dust at knockback and Golem steps. **Look not yet checked on screen** (no still caught them), so the issue stays open. | `art-combat` 4130a14 |
| D2 prompts | Gemini turnaround prompts for every character, plus an armoury sheet: `design/art/turnaround-prompts.md`. | `art-overhaul` 81d7ffa |

Before and after screenshots are in `docs/overhaul/art-shots/` (`before-*` and `after-*`).

## Measured performance (this machine, headless Chrome, 1920×1080)

| Scene | Draw calls | fps |
|---|---|---|
| `?bench&quality=high` before the overhaul | 332 | ~65 |
| `?bench&quality=high`, merged | 350 (bloom included) | ~89 |
| `?bench&armies=full&quality=medium` (165 on screen), before B3 | 1297 | ~18 |
| Same, after B3 effect pooling | **930** (effects 7, units 893) | **~27** |

**The full-army worst case is still about 2.3× over the 400 draw-call budget in art bible §8.** The overhaul didn't cause it; the new bench is the first thing to measure it.
- **Where the calls go:** units take about 900 (no instancing; each skinned character is its own draw, and shadows double it). Unpooled effects take most of the rest.
- **Effects:** fixed by B3 (about 140 calls → 7).
- **Units:** the unit cost needs its own ticket (instancing or impostors for distant troops, cheaper shadows). It is the real risk to the "full animation for every unit" decision.

## Brick walls (stopped, not merged)

- **[#50](https://github.com/rstoutenburg1-tech/commander-wars/issues/50) A3 terrain:** parked on branch `art-world-a3-wip` after three rounds.
  - **Achieved:** no turquoise; slate water; ochre lanes with broken ruts; olive verges and trees; draw calls level.
  - **Still below the blueprint:** open ground is a flat plane, and the water has no sheen.
  - **Possible regression:** one High run measured about 9 fps; re-measure on an idle machine.
  - **Next step:** a hands-on terrain pass with an authored splat texture.

- **[#53](https://github.com/rstoutenburg1-tech/commander-wars/issues/53) B2 blood, deaths and remains:** parked on branch `art-combat-b2-wip` after three rework rounds.
  - **Fixed:** living team colours match main.
  - **Still broken in the browser:**
    - corpses stay upright (the death clip doesn't apply in the runtime scene path);
    - stains aren't visible;
    - the new corpse, stain and spray counters read 0 during fights;
    - one stain test fails.
  - **Next step:** a live-browser debugging session, not another blind build.
- **D1 to D4 assets** ([#59](https://github.com/rstoutenburg1-tech/commander-wars/issues/59) to [#62](https://github.com/rstoutenburg1-tech/commander-wars/issues/62)) need you to produce them. The units are still the chunky KayKit models, which is now the largest gap against the blueprints. Recommended route:
  - **D1:** Mixamo rig and clips, polished in Cascadeur.
  - **D2 and D3:** Gemini turnaround sheet → image-to-3D → Blender cleanup to budget.
  - **D4:** Gemini directly.

## Decisions waiting on you

1. **Unit draw-call cost:** accept a follow-up ticket for instancing/impostors, or relax the "full animation for every unit" choice for Low and Medium?
2. **Title key art:** keep the in-engine dusk scene, or use the Gemini title painting as the shipped key art (D4)? Bible §9 says Gemini frames are direction only, so shipping it changes that rule.
3. **Spending on asset tools:** image-to-3D subscriptions for D2 and D3, if you go that route.

## Not started

A4 heraldry on units ([#51](https://github.com/rstoutenburg1-tech/commander-wars/issues/51)), B4 structure damage ([#55](https://github.com/rstoutenburg1-tech/commander-wars/issues/55)), and a new ticket for the unit draw-call cost.

## Tools needed for D1–D4

- **Gemini API key:** images and turnaround sheets.
- **One image-to-3D service with an API:** Meshy or Tripo.
- **Blender** (free, local): decimation, LODs, team mask, export.
- **Mixamo:** rig and clips; manual upload.

Once they exist, Codex builds the generation and Blender scripts and an import checker.

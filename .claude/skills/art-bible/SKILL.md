---
name: art-bible
description: "Author or extend Commander Wars' art bible (design/art/art-bible.md): visual identity, mood, shape, colour, characters, environment and map, UI, asset standards, references, and motion and combat animation. Run before any art overhaul work or asset specs."
argument-hint: "[section numbers to work on, e.g. 1-4 or 10]"
user-invocable: true
---

Adapted from the `/art-bible` skill of Claude Code Game Studios (MIT, Donchitos); see `.claude/THIRD-PARTY-NOTICES.md`. Unlike the original, this version is wired to this repo rather than that template's config files. It also adds Section 10, Motion & Combat Animation.

# Art Bible

The art bible is a constraint document. It narrows future visual choices in exchange for coherence. Every section should let an artist, or Codex writing render code, rule options out.

## Phase 0: Context

Read these, by section where they are long:
- `GLOSSARY.md`: game vocabulary.
- `docs/original-specification.md`: the game's concept. Use its headings, not the full text.
- `docs/ui-theme.md` and `design/title/`: the approved timber, stone and brass UI direction.
- `public/models/manifest.json` and `public/models/asset-credits.md`: the current art and its sources.
- `.claude/agents/art-director.md` and `.claude/agents/technical-artist.md`: the project-facts blocks, including the performance target and limits.

The game has no pillars document. The pillars are the user's goals for the overhaul: it should **feel like Warcraft III** (readable mouse-driven RTS), **look good** and **be easy to extend**. Within this run, also use what the user says they want to feel. If the user states pillars, record them at the top of the bible.

**Retrofit check.** If `design/art/art-bible.md` exists, build a status table without reading the whole file. Grep `^## ` for the headings, and grep `\[To be designed\]` for placeholders. A section is Complete, Placeholder or Empty. Work only on incomplete sections, or on the ones the user names. Otherwise this is a fresh run: ask "May I create `design/art/art-bible.md` from the template?" and copy `references/template.md`.

**Each section's approval is also approval to write it.** Every section is approved with an option worded as "Lock this in and write it to design/art/art-bible.md". Choosing that option approves writing that one section, and nothing is written without it.

## Phase 1: Framing

Ask before drafting anything, with AskUserQuestion where it fits:
- **Scope:** the full bible (all 10 sections) / the visual identity core (1–4) / motion and combat (10) / resume the missing sections.
- **References:** games, films, illustrators or art the user loves, and what they dislike about the current look. Take this as free text and don't preset options. Ask what exactly they like in each one.
- **Biggest pain:** what looks most lacking today (units, buildings, terrain and map, animation, combat effects, UI).

Write down the answers. They are the brief for every draft.

## Phase 2: Visual identity (Sections 1–4)

These four come first; every other section follows from them.

**Section 1, Visual Identity Statement.** Spawn `art-director` with the pillars, the user's references and the answers to Phase 1. Ask for 2–3 alternative anchor directions. Each should have a one-line visual rule and 2–3 principles, and each principle should have a design test ("when X is ambiguous, choose Y") and the pillar it serves. The user picks or edits one. Write it to the file immediately.

**Sections 2–4 in one draft.** Spawn `art-director` once with the locked statement. Ask for Mood & Atmosphere, Shape Language and Color System as three separately labelled, mutually consistent blocks. Then present them one at a time, and get each approved and written before showing the next.
- **2. Mood & Atmosphere:** per game state (title and lobby, match start, peaceful build-up, skirmish, large battle, hero death, victory, defeat, menus): the emotion, the lighting (key direction, colour temperature, contrast, time of day), 3–5 adjectives, the energy level, and one visual element that carries the mood.
- **3. Shape Language:** a silhouette rule per archetype (hero, each regiment type, cavalry, siege, buildings) that still reads at RTS camera distance. Also cover the dominant environment geometry, the UI shape grammar, and what stands out versus what recedes.
- **4. Color System:** 5–7 palette colours with their roles; the semantic vocabulary; **team colours** (Azure, Crimson, Amber, Violet) and how they stay distinct on units, buildings and the minimap; the UI palette; and colour-blind safety. Name every pair that can fail, and give each a backup cue: shape, pattern, icon or banner.

## Phase 3: Production guides (Sections 5–8)

Draft these in this conversation, through the lenses in `references/`. Read `lens-art-director.md` before Section 5. Read `lens-ux-designer.md` only at Section 7, and `lens-technical-artist.md` only at Sections 8 and 10.

- **5. Character Design Direction:** the hero archetypes, how each regiment type is told apart at a glance, how allies and enemies are told apart, pose and expression style, proportions (how chunky; head-to-body ratio), and how much detail survives at camera distance.
- **6. Environment & Map Design Language:** terrain (ground materials, transitions, paths and roads, water, elevation and cliffs); vegetation and prop density per area type (base, lane, wilds, Territory border); architecture and the culture behind each faction or Territory; how Structure Sites and Gates read as interactive; storytelling without text; and minimap style. Characters must read against the terrain detail this section sets.
- **7. UI/HUD Visual Direction:** write the art view, then the UX view as its own block. Surface any conflict between them and let the user decide.
- **8. Asset Standards:** write the art view (formats, naming, texture tiers, LOD, export settings), then the technical view as its own block (triangle and draw-call budgets per category and per quality tier, texture memory, compression, licence rules). Where no budget is set, propose one rather than inventing it as fact, and surface conflicts for the user.

Draft 5 and 6 together so they stay legible against each other, but get each approved and written on its own.

## Phase 4: Section 10, Motion & Combat Animation

Spawn `art-director` with Sections 1–8. Then check the draft through `lens-technical-artist.md`. Cover:
- **Motion principles:** how much squash, snap, anticipation and follow-through. Is the feel weighty and grounded, or snappy and cartoon?
- **Locomotion:** idle, walk and run per archetype; formation movement (marching in step versus loose); turning; cavalry gait; how foot sliding is avoided.
- **Combat animation:** melee swing phases (wind-up, contact, recovery) that match the simulation's existing hit-frame timing; ranged draw, release and recoil; hero spell casts; hit reactions; deaths and what remains on the ground afterwards; building damage and destruction.
- **Combat feedback VFX:** projectiles, impacts, blood or no blood, dust, spell effects, auras, damage numbers, and selection and Order Markers. Each needs a readability rule and a budget per quality tier.
- **Camera and screen feel:** screen shake or none, hit-stop or none (it must not change simulation timing).
- **What the current assets lack** (for example, no humanoid walk clip) and whether to fill each gap from another CC0 pack, by procedural motion or with authored clips.

Rules stay frozen: animation follows the simulation's timing and never drives it.

## Phase 5: Section 9, Reference Direction

Spawn `art-director` with Sections 1–8 and 10. Ask for 3–5 references. For each, name the specific element to take (a technique, a colour rule, a composition rule) and what to avoid, so the result doesn't read as a copy. No two references should point the same way. Don't copy any specific game's characters, art or look.

## Phase 6: Sign-off

Apply the checklist in `references/gate-ad-art-bible.md` here, in this conversation, against the file as written on disk. Re-read it by section. Put the verdict token first on its own line, then the findings, each naming its section. Look hardest for what is missing. Record the verdict in the bible's header.

## Phase 7: Close

Name every section not authored this run, and why. Then offer the next steps:
- `/asset-spec` to build the entity inventory and per-asset specs from the bible.
- A visual prototype: a showcase scene or mockup that tests the bible's look before the full overhaul.
- Break the art overhaul into GitHub issues (phases and tickets, as with the earlier overhaul) for Codex to build.
- Capture the decisions to the second brain.

## Collaborative protocol

Every section goes: question → options → decision → draft → approval → write.
- Write each section as soon as it's approved; don't batch writes or approvals.
- Surface every conflict (art versus UX, art versus performance) and never resolve one silently.
- Never draft from taste alone. Each section traces to a pillar or a stated wish of the user.

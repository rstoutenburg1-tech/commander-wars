# Art overhaul build plan

**Source of truth:** `design/art/art-bible.md`. Builds are judged against the four approved blueprints in `design/art/concepts/`.

**Rules for every ticket**
- **Presentation only.** No game rule, Balance number or simulation timing changes. `tests/replay.test.ts` and `tests/replay/baseline.json` stay byte-identical.
- **Team colours** come from a new view-side palette (`src/view/team-palette.ts`). `TEAMS[].color` in `src/game/core/teams.ts` stays untouched, because it flows into simulation effects and the replay baseline.
- **Assets.** Only project-authored art in code (procedural meshes, canvas or SVG textures, shaders, CSS). No new downloaded assets without the user's approval. Every new authored asset gets a line in `public/models/asset-credits.md`.
- **Quality tiers.** Each ticket respects the Section 8 budgets: Low stays cheap, and bloom runs on High only.
- **Gates:** `pnpm test`, `pnpm build`, `pnpm test:browser`, plus Claude's screenshot comparison against the named blueprint.

## Tickets

Buildable tonight, in three independent tracks:

| # | Ticket | Track | Blueprint | Depends on |
|---|---|---|---|---|
| A1 | Full-army bench (`?bench&armies=full`) | World | — | — |
| A2 | Lighting and atmosphere (§2, §8 post) | World | battlefield, HUD | A1 |
| A3 | Terrain and map palette (§4, §6) | World | battlefield | A2 |
| A4 | Team palette and heraldic beasts (§4) | World | battlefield, footman | A3 |
| B1 | Melee swings land on the hit frame (§10) | Combat | — | — |
| B2 | Blood, deaths and remains (§10) | Combat | battlefield | B1 |
| B3 | Combat VFX: sparks, musket smoke, dust, bolt trails (§10) | Combat | battlefield | B2 |
| B4 | Structure damage, collapse, screen shake and toggle (§10) | Combat | — | B3 |
| C1 | Steel and red-leather UI theme (§3, §4, §7) | UI | HUD | — |
| C2 | HUD reskin (§7) | UI | HUD | C1 |
| C3 | Title, lobby, loading and F10 restyle (§2, §7) | UI | title | C2 |

Asset production, which needs the user (labelled `ready-for-human`):

| # | Ticket | Why it's blocked |
|---|---|---|
| D1 | Shared humanoid rig and mocap clip library (§8, §10) | Needs a sourced or commissioned rig and clips |
| D2 | Character models to the footman blueprint (§5) | Needs AI-made or commissioned models |
| D3 | Structure, Keep, Gate and ruin models with damage stages (§3, §6, §10) | Needs AI-made or commissioned models |
| D4 | Painted portraits, ability icons and title key art (§7) | Needs painted 2D assets |

---

### A1: Full-army bench

**Why:** the Section 8 budgets and the full-animation risk can't be checked without a worst-case scene.

**Done when:**
- `?bench&armies=full` starts a match where every team fields its army cap of troops plus its hero, clustered so they fight in view.
- `window.__bench` reports fps, frame p50/p95, `drawCalls`, `triangles`, `units` and `unitsOnScreen` per quality tier.
- The bench mode is view and test-harness only, with no change to normal matches.
- A node test covers the army-filling helper.

### A2: Lighting and atmosphere

**Spec:** art bible §2 (base light, rule, table) and §8 (post per tier).

**Done when:**
- **Lights:**
  - The key light is `#FFC489`, from the south-west at 30–35° elevation.
  - The hemisphere fill is `#8A94A0` over `#4A4038`.
  - The old cool rim light is removed. Optionally, add a team-tinted rim in the unit material at 15%.
  - Shadows never fall below 20% value.
- **Haze:** height haze via a height-fog term (not `THREE.Fog`) and ground-hugging smoke cards in hollows. Smoke columns per the §2 states use pooled cards within the §8 caps.
- **Post-processing** per tier:
  - Low: grade only (tonemap plus LUT or equivalent).
  - Medium: grade plus vignette.
  - High: grade, half-resolution bloom and vignette.
- **Match start:** exposure ramps from −10% to 0 over 3 s.
- **Large-battle grade:** +5% contrast and −5% world saturation, easing over at least 2 s, triggered by a pure function of fighting units on screen (40 or more).
- **Tests:** pure functions for the grade state and the large-battle trigger are covered in `tests/graphics.test.ts`.
- **Visual check:** the screenshot reads as warm late-day light with ash shadows, like `blueprint_battlefield_rts.jpg`.

### A3: Terrain and map palette

**Spec:** art bible §4 (world palette) and §6.

**Done when:**
- **Ground:** blends Field Loam with Dry Ochre lanes. Lanes come from map lane data, and have ruts and worn edges.
- **Wilds:** Moss Olive grass and dark-olive woods. No bright greens remain anywhere (the old `#7cb74b`-style colours in `cartoon-art.ts` are retired).
- **Temperature rule:** walkable ground reads warm, and unwalkable ground (dense trees, cliffs) reads cool and green.
- **Centre arena:** reads as sandstone and weathered bronze ruin (tinted or procedurally dressed with existing hex-pack pieces). Base structures read as grey Ash Stone and timber.
- **Territories:** boundary stones flying the owner's banner, and neutral steel when unclaimed.
- **Battle scars:** trampled and muddy ground decals accumulate where fights happen, pooled and capped per tier.
- **Water and the map edge:** today the map floats on a bright turquoise sea, which is far from the blueprint. Replace it with muted surrounding land (low hills or woods fading into the §2 haze), or with dark, muddy, low-saturation water if the map needs water. Nothing turquoise remains.
- **Saturation:** all world surfaces stay under 40% saturation, checked by a test over the palette table.
- **Visual check:** compared with `blueprint_battlefield_rts.jpg`.

### A4: Team palette and heraldic beasts

**Spec:** art bible §4 (team table, emblems, colour-blind) and §3.

**Done when:**
- **Palette module:** `src/view/team-palette.ts` exports the bible's team hexes (Azure `#3FA9F5`, Crimson `#D7263D`, Amber `#F2B630`, Violet `#8E3FD9`), bone trim `#E8E2D4`, and each team's beast (hawk, wolf, lion, stag).
- **Who uses it:** view and UI team colours (unit tint, banners, rings, minimap, lobby, HUD jewel). `TEAMS[].color` is unchanged.
- **Beast emblems:** project-authored SVG paths with distinct outlines (wings, head in profile, rearing body, antlers) that read at 16 px in greyscale.
- **Where the emblems appear:**
  - rendered to canvas textures on Keep banners, territory banners and footman shields where the model allows;
  - minimap crest icons for Keeps and Structures;
  - beside each team name in the lobby.
- **Units:** team colour covers the largest cloth areas the current models allow (tabard/cape/shield materials).
- **Tests:** a test asserts the hexes and luminance ordering, and a greyscale-distinctness check runs on the emblem set.

### B1: Melee swings land on the hit frame

**Spec:** art bible §10 (Melee).

**Done when:**
- **Retiming:** the view retimes each melee clip (time scale and/or start offset) so the clip's contact frame plays exactly at the unit's `hitFrame` within `attackDuration`. Contact time per clip lives in a table in `graphics.ts`.
- **Recovery:** the clip finishes its follow-through before blending back.
- **Visual hit-stop:** the attacker's pose holds for 2 frames at contact, then catches up over 2 frames. The simulation clock is untouched.
- **Tests:** pure timing helpers are tested for footman, knight, hero and Golem windows.

### B2: Blood, deaths and remains

**Spec:** art bible §10 (Deaths and remains, Blood) and §8 caps.

**Done when:**
- **Hit spray:** 3/6/10 particles by tier, starting at `#7A1A16`.
- **Death pool:** a decal that grows over 2 s and reaches Old Blood `#33251F` by 4 s.
- **Darkening:** bodies shift to Old Blood from 1 to 4 s after death, with team cloth dropping to 15% saturation.
- **Sinking:** after about 20 s, a body sinks over 1.5 s into a dark ground stain. Stains are capped at 60/150/300 by tier, oldest removed first, and never pop.
- **Death direction:** deaths fall along the hit direction ±30° where the clip allows.
- **Tests:** timeline and cap helpers are tested.

### B3: Combat VFX

**Spec:** art bible §10 (Combat VFX, Ranged, Hit reactions).

**Done when:**
- **Shield sparks:** footmen hit inside their front 90° show bone-white sparks instead of a blood spray (decided in the view from facing).
- **Musket smoke:** one smoke puff per shot, growing to 1.5 units over 2 s, merged into at most 4 cards per regiment.
- **Other effects:** thin bone bolt and arrow trails of 0.1 s, with spent bolts left in the ground (capped); dust at Golem footfalls and knockback.
- **Cleanup:** all particles are pooled and the §8 live caps are enforced. The old warm cartoon bursts and glow slash are retired or re-coloured per §4.
- **Tests:** facing and cap helpers are tested.

### B4: Structure damage, collapse and screen shake

**Spec:** art bible §10 (Structure damage, Screen feel).

**Done when:**
- **Damage stages** at the §10 HP bands, built from the current models plus effects:
  - 66–34% HP: cracks or darkening plus a thin smoke column;
  - 33–1% HP: Ember fire plus thick leaning smoke.
- **Collapse:**
  - **Keep:** a 3 s sink with a dust column at twice the Keep's height, leaving a rubble mound.
  - **Gate:** 1.5 s, leaving low rubble.
- **Screen shake:** only for a Golem smash in view (0.15 units, 0.25 s) and a Keep or Gate collapse (0.3 units, 0.6 s).
- **Toggle:** a "Screen shake" setting in the F10 options turns it off and persists like the other settings.
- **Tests:** stage and shake helpers are tested, plus a browser test for the toggle.

### C1: Steel and red-leather UI theme

**Spec:** art bible §3 (UI shape grammar), §4 (UI palette), §7.

**Done when:**
- **Tokens:** `src/ui/theme/tokens.css` and `components.css` move from timber/stone/brass to the §4 UI palette: Steel Dark `#2B2F34`, Steel Edge `#9AA3AD`, Red Leather `#5E1E1A`, Inset Black `#16181B`, Text Bone `#E8E2D4`, plus Mana and Gold.
- **Shapes:** bevelled steel frames with 45° clipped corners and stitched red-leather header strips with a centred team jewel. Spiked corner pieces appear on top-level pop-up windows only. No pill shapes.
- **Fonts:** Cinzel (OFL) for titles and a readable text serif with tabular figures for body text, loaded the way fonts already load.
- **Text:** never on leather, with contrast of at least 4.5:1.
- **Docs:** `docs/ui-theme.md` is updated to the new theme.
- **Tests:** existing browser tests stay green.

### C2: HUD reskin

**Spec:** art bible §7 and `blueprint_hud_battlefield.jpg`.

**Done when:**
- **Layout:** the bottom HUD is at most 22% of the viewport height at 1080p.
- **Bottom bar:** a round minimap in a steel ring on the left; the portrait in a dark well under a red-leather header with the team jewel in the centre; a 4×3 command card of square steel slots with hotkey letters always visible on the right.
- **Top bar:** a thin steel resource strip.
- **Icons:** keep their current glyphs until D4, but sit in dark wells, with a cooldown sweep and a ready glint.
- **Animation:** panels open in 120–160 ms with an ease-out and never bounce.
- **Tests:** `hud.browser.mjs` checks the 22% height and the visible hotkey letters.

### C3: Title, lobby, loading and F10 restyle

**Spec:** art bible §2 (title state), §7 and `blueprint_title_keyart.jpg`.

**Done when:**
- **Title backdrop:** an in-engine dusk scene (2700K raking light, smoke bank, rising embers, the four beast banners) until painted key art (D4) exists. Calm dark space is left for the title.
- **Screens:** the title, lobby (team names with beasts), loading screen and F10 menu use the C1 theme.
- **Tests:** `title.browser.mjs`, `setup.browser.mjs` and `menu.browser.mjs` stay green.

# Art Bible: Commander Wars

> **Status**: Approved
> **Owned By**: art-director (decisions: the user)
> **Pillars**: feels like Warcraft III · looks good · easy to extend
> **Last Updated**: 2026-12-11
> **Art Director Sign-Off (AD-ART-BIBLE)**: CONCERNS (fixed) 2026-12-11. Three cross-section contradictions about bodies and instancing were corrected. Two items stay open: the bench must confirm the Section 8 budgets, and fog of war, if the game adds it, has no visual rule yet.

`/art-bible` writes these ten sections in this order and replaces each
section's `[To be designed]` line as that section is approved. A section still
holding its placeholder is incomplete; a later run fills only those.

## Direction decisions (2026-12-11)

- **Overall feel: grounded epic.** Muted, weighty, realistic proportions, dramatic lighting. This replaces the 2026-12-08 decision for bright, chunky low-poly CC0 art.
- **Combat: gritty and brutal.** Blood, and bodies left on the field.
- **Art sources: AI-made or commissioned custom art.** The game is no longer limited to free packs.
- **Scope: every visual area.** Menus and home screens, units and heroes, animation and combat, map and terrain, buildings, and the UI.
- **UI materials: steel and red leather.** This replaces the approved timber, stone and brass, so the title screen and HUD will be reworked to match (Section 7).
- **The dead:** blood and bodies stay on the field and turn dark and desaturated within seconds. After about 20 s each body sinks into a dark ground stain (Sections 4, 8 and 10).
- **References:** three images the user supplied:
  1. An overhead fortress battle in sandstone and bronze, with jungle and fire.
  2. A UI kit with steel frames and red leather.
  3. A misty dark-fantasy battle with ember glow.

  Section 9 records what to take from each and what to avoid.
- **Approved blueprints (2026-12-12).** The user approved four concept frames made with Gemini from `design/art/concept-prompts.md` as the target look. They are in `design/art/concepts/`:
  - `blueprint_battlefield_rts.jpg` (the RTS camera)
  - `blueprint_hud_battlefield.jpg` (HUD and battlefield)
  - `blueprint_title_keyart.jpg` (the title screen)
  - `blueprint_footman_sheet.jpg` (the footman)

  Builds are judged against them. They are direction only and never shipped as game assets (§9).

## 1. Visual Identity Statement

**"Muted World, Loud Allegiance": if it doesn't tell the player something, it doesn't get saturation.**

1. **Saturation budget.** Terrain, structures, props and corpses stay below about 40% saturation. Team colour, spell and combat effects, and UI signals get the rest.
   *Design test:* if a prop, texture or effect could be vivid, desaturate it unless it marks team, threat or selection.
   *Serves:* feels like Warcraft III (readability), and keeps Azure, Crimson, Amber and Violet distinct in a muted world.
2. **Team colour as big flat shapes.** Tabards, banners, shields and cloaks carry the team colour across at least 25% of a troop's top-down silhouette.
   *Design test:* if ornate detail competes with the team-colour area, cut the detail.
   *Serves:* readability at RTS camera distance. Units never vanish into the ground, unlike the figures in reference 1.
3. **The dead lose their colour.** Corpses and blood turn dark and desaturated (brown-red, value under 30%) within seconds of death.
   *Design test:* if gore could be mistaken for a living unit or for Crimson, darken it.
   *Serves:* gritty and brutal combat, without hurting readability.

*Feasibility in three.js:* use standard materials with baked ambient occlusion, a team-colour mask on each character's single material (not material clones), one shadowed directional light plus a hemisphere fill, and pooled corpse decals capped per quality tier. The warm, smoky, late-day drama of "Ember and Ash" carries over into Section 2 as the lighting mood.

## 2. Mood & Atmosphere

**Base light (fixed for the whole match)**
- **Key light:** warm and low, about 3500K (`#FFC489`), from the south-west at 30–35° elevation.
- **Fill:** a hemisphere light, cool ash sky (`#8A94A0`) over warm earth (`#4A4038`).
- **Shadows:** never darker than 20% value.
- **Haze:** builds with height (smoke columns, fog lying in hollows), using ground-hugging cards or height fog. Never use distance fog (`THREE.Fog`): it goes flat under an overhead camera.

**Rule:** during a match, the global light colour and angle never change. Game states are told apart only by local cues (particle density, smoke, decals) and a post grade.
- The grade eases in over at least 2 s.
- It stays within ±10% exposure and −5% saturation, so team colours hold.
- Global changes are allowed only after the match ends and on the title screen.

*Design test:* if a state can only be shown by moving the sun, it is not allowed.
*Serves:* looks good, and feels like Warcraft III (readability stays stable).

| State | Emotion | Light | Adjectives | Energy (0–10) | Carrying element | What changes (three.js) |
|---|---|---|---|---|---|---|
| Title / lobby | The eve of battle; gravitas | Dusk, 2700K, raking at 15°, high contrast | smouldering, hushed, vast, heavy | 2 | Embers rising through a smoke bank over a dark field | Own scene light; dense ember sprites; 25% vignette |
| Match start | Resolve, clarity | Base key, medium contrast | clearing, crisp, expectant | 4 | Smoke lifts out of the hollows; banners unfurl on each Keep | Exposure −10% → 0 over 3 s; hollow-fog opacity 0.6 → 0.25 |
| Peaceful build-up | Calm work, ownership | Base key, lowest contrast | settled, orderly, quiet | 2 | Thin vertical chimney smoke from owned Structures | Neutral grade; one thin smoke column per Structure |
| Skirmish | Tension | Base key | sharp, dusty, nervous | 6 | Dust and sparks at the line of contact; first blood decals | Local dust and spark bursts; no grade change |
| Large battle (40+ units fighting on screen) | Controlled chaos, weight | Base key; grade +5% contrast | roaring, ashen, choking, epic | 9 | Smoke columns thicken and lean, lit orange from below | Ash fall and embers up to the quality-tier cap; −5% world saturation |
| Hero death | A gut-punch; a beat of loss | Base key | stark, hollow, sudden | Spike, then 3 | The cape falls; a scorched ash ring on the ground | **Owner only:** edge vignette and −20% saturation for 1.5 s, recovering over 2 s. No slow motion, no pause |
| Victory | Earned triumph | Grade warms by about 300K, +10% exposure | golden, clearing, proud | 7 | The enemy Keep collapses into a gold-lit dust column | Smoke thins; the view is frozen, so the grade may change |
| Defeat | Grim finality | Grade cools to about 5500K, −40% saturation | cold, smothered, final | 1 | Your Keep's smoke column fills the frame | Embers fade; fog thickens |
| Menus / F10 | Out of time | No light change | suspended, muted | 0 | The steel-and-leather panel is the only saturated thing | Game view darkened to 40% and desaturated by 60%; soft blur on High |

*Distinctness test:* in a greyscale thumbnail of each state, you can name the state from particle density and smoke shape alone. The 40-unit "large battle" threshold is a visual trigger only; no game rule depends on it.

## 3. Shape Language

**Rule: each archetype has one shape, readable as a 24 px blob at default zoom.** Team colour covers at least 25% of the top-down silhouette (Section 1).

| Archetype | Shape | Distinguishing trait |
|---|---|---|
| Hero | Flared triangle | The only infantry unit with a cape wider than its shoulders. An oversized axe head breaks the shoulder line, and the crown trim is a pale point. Reads by its 1.35× scale and the cape triangle. |
| Footman | Circle | The round shield is a team-colour disc covering 30% or more of the top-down silhouette. No other unit carries a round shield. |
| Archer | Narrow T | The thinnest body, with a peaked hood and a horizontal crossbow bar. No shield, no cape. |
| Musketeer | Long line | The musket projects at least 0.6 body-lengths beyond the silhouette and is held diagonally at rest. The hat is tall and flat-topped, never round, so it can't be mistaken for the Footman's disc. |
| Knight (cavalry) | Long rectangle | About 2.5:1 from above. A team-colour caparison covers 30% or more of the horse, and the rider's cape trails behind. |
| Iron Golem (neutral boss) | Hunched block | Wider than it is tall, with slab shoulders. It has no team colour; ember glow in its seams marks the threat. |

**Regiments** read as Gestalt blocks: one kind per regiment, so a formation looks like a texture of circles, Ts or lines.

**Structures** each have one profile and are all heavy at the base:

| Structure | Profile |
|---|---|
| Keep | Square base with corner towers; always the tallest; team banner on top |
| Barracks | Long, low hall |
| Workshop | Crane gantry |
| Gold Mine | Dark rock mouth with a timber headframe |
| Forest | Managed grove and log stacks |
| Quarry | Stepped, cut terraces |
| Gate | A wall span between two towers; whether it is open or closed reads from the gap |

**Environment geometry**
- Broad, low horizontals; weathered, chamfered stone; cliffs as stepped terraces.
- Owned ground uses intact right angles. Neutral and contested ground uses broken angles and ruins.
- No spire may be taller than a Keep.

**UI shape grammar (steel and red leather)**
- Windows are rectangles with 45° clipped corners.
- Flared, spiked corner pieces appear only on top-level windows.
- A steel header bar carries a centred jewel in the player's team colour.
- Red leather appears only as stitched inset panels.
- Circles are only for portraits, the minimap and the side-rail buttons. Ability and item slots are squares.
- No pill shapes or soft rounded corners.

**Visual priority, highest first:** Hero → Golem → troops → Keep and Structures → props → terrain.
*Design test:* if a prop is troop-sized and sits in a lane, drop its contrast below the troops' or remove it.
*Serves:* feels like Warcraft III.

## 4. Color System

**World palette.** Every colour stays under 40% saturation except Ember.

| Name | Hex | Role |
|---|---|---|
| Field Loam | `#6B6150` | Base ground |
| Ash Stone | `#8C877D` | Structures, cliffs |
| Dry Ochre | `#9C8466` | Roads, paths, sandstone trim |
| Moss Olive | `#5C6448` | Vegetation |
| Smoke | `#5A6068` | Haze, hollows, shadow fill |
| Old Blood | `#33251F` | Corpses and blood once darkened (value 20%) |
| Ember | `#FF7A1F` | Fire, burning and threat glow only, never decoration |

**Team colours (cloth albedo).** All team cloth carries a bone trim band (`#E8E2D4`), which lifts the darker teams off the ground.

| Team | Hex | Relative luminance | Heraldic beast |
|---|---|---|---|
| Azure | `#3FA9F5` | 0.36 | Hawk, wings spread |
| Crimson | `#D7263D` | 0.16 | Wolf's head |
| Amber | `#F2B630` | 0.53 | Rampant lion |
| Violet | `#8E3FD9` | 0.14 | Stag's head with antlers |

- **Pairs are split by value.** Azure is light and Violet dark; Amber is light and Crimson dark. So each pair still separates in greyscale.
- **Clear of the world:**
  - Crimson vs Old Blood: value 84% vs 20%, and blood goes brown within seconds.
  - Amber vs Dry Ochre: saturation 89% vs 35%.
  - Amber vs Ember: hue 42° vs 24°, and Amber is never emissive.
- **Rim light** uses the team hue at 15% intensity.

**Semantic vocabulary**

| Meaning | Colour |
|---|---|
| Allegiance | Team colour only |
| Threat, fire | Ember |
| Health | `#7BC24F` → `#E0A030` (at 50%) → `#C8402E` (at 25%). Green is free because no team uses it. |
| Neutral (Golem, unclaimed Sites) | Steel `#9AA3AD` |
| Mana | `#5A78D6`, UI and the hero bar only, never in the world |
| Gold | `#C9A24A`, UI coin icon only |
| Own selection ring, Move Order Marker | Bone |
| Attack Order Marker | Ember |
| Targeted hostile | That team's colour, dashed |
| Spell VFX | A white core, never a pure team hue |

**UI palette.** Cool steel deliberately frames the warm world.

| Name | Hex |
|---|---|
| Steel Dark | `#2B2F34` |
| Steel Edge | `#9AA3AD` |
| Red Leather | `#5E1E1A` |
| Inset Black | `#16181B` |
| Text Bone | `#E8E2D4` |

Red Leather stays at value 40% or below so it never reads as Crimson. Bars sit on Inset Black, never on leather.

**Colour-blind safety.** Each team's heraldic beast is its backup cue, on banners, shields, caparisons, the minimap and the HUD. The four beasts must have distinct outlines: wings, a head in profile, a rearing body, and antlers. The minimap uses a simplified silhouette of each beast that still reads at 16 px. *Design test:* if two crests blur together at 16 px in greyscale, redraw one.

| Pair that can fail | Backup cue |
|---|---|
| Crimson / Amber (protan, deutan) | Value split + wolf vs lion |
| Azure / Violet (protan, deutan) | Value split + hawk vs stag |
| Crimson / Violet (tritan) | Wolf vs stag |
| Crimson / Old Blood (red, brown) | Value and saturation; blood never carries a crest |
| Amber / Ember fire | Emissive flicker vs matte cloth |
| Health green / red | Bar length, plus a pulse below 25% |

## 5. Character Design Direction

**One shared martial culture.** All four armies come from one late-medieval, early-gunpowder world (about 1450–1550): gambesons, mail, brigandines, kettle hats, crossbows and matchlocks. They are told apart **only** by team colour and heraldic beast (Section 4), never by kit. *Design test:* if a detail would make one team's troop look like a different unit type, cut it.

**Proportions.** Realistic, about 7 heads tall. Weapons, shields and helmets are scaled up about 15% so the Section 3 shapes survive at camera distance. *Design test:* if realism shrinks a key shape below readability, enlarge the shape, not the body.

| Unit | Kit | Team colour carried by |
|---|---|---|
| Hero | Warlord in scarred plate with a fur mantle, crowned helm and great axe | Wide cape and shoulder sash |
| Footman | Mail over gambeson, kettle hat, round shield | Shield face with the beast, plus a tabard |
| Archer | Hooded leather jerkin, crossbow, bolt quiver; no plate | Hood and tabard |
| Musketeer | Buff coat, bandolier, tall flat-topped hat, long matchlock | Hat band, sash and tabard |
| Knight | Full plate, plumed helm, two-handed sword | Horse caparison, plume and trailing cape |
| Iron Golem | Cracked iron-and-stone construct with ember light in its seams | None (neutral steel); Ember marks the threat |

**Allies and enemies** differ only by team colour, the beast and the Section 4 selection signals. There is no separate "enemy" tint.

**Wear.** Everyone is mud-stained to the knee, dented and sooty. Team cloth is weathered too, but keeps the Section 4 saturation so allegiance never fades.

**Pose and expression.** Weighty and grounded: weight shifts at idle, nothing bouncy or cartoonish. Faces are mostly hidden by helmets and hoods, and painted HUD portraits carry the faces and character.

**Detail and LOD.** A troop is about 24–40 px tall at default zoom, so detail lives in painted textures (edge wear, grime, baked AO), not geometry. Detail under 4 px is painted, never modelled. Three LOD levels; the farthest keeps only the silhouette and the team-colour areas.

## 6. Environment & Map Design Language

**Setting.** A contested borderland valley, temperate and dry, where four noble houses fight over the ruins of an older empire.

**Architecture**
- **Home bases (the four corners):** grey Ash Stone and timber, with slate roofs. Ordered and intact, with right angles, team banners, braziers and fenced yards. The Keep is a square stone keep with corner towers (Section 3).
- **Centre arena:** the ruin of the older empire, in sandstone and weathered bronze with domed towers and crenellated walls. Its masonry is broken, its rubble half-buried, and moss creeps over it. The Iron Golem guards it, and this is where reference 1's fortress lives. It is the only sandstone-and-bronze architecture on the map, so the centre always reads as "old and neutral".
- **Gates and Territory walls:** house masonry (grey stone and timber), damaged progressively as their HP drops.
- **Structure Sites:** an unbuilt site shows foundation stones, survey stakes and rope, readable as "build here". A built Structure follows its Section 3 profile in house masonry. A claimed site flies the owner's banner.

**How the map reads**
- **Lanes** are rutted dirt roads in Dry Ochre, worn wider where armies march. They are kept clear of troop-sized props.
- **Wilds** (between the lanes) are dense woods and scrub in Moss Olive.
- **Rule:** walkable ground reads warm (loam, ochre), and unwalkable ground reads cool and green (dense trees, cliffs, water). *Design test:* if a patch of ground is ambiguous, match its temperature to whether units can walk there.
- **Territories** are marked by boundary stones that fly the owner's banner, and are neutral steel when unclaimed. Owned ground is tidier; contested ground is broken.

**Terrain.** The ground blends loam, road, moss, mud and rock textures. Hills are gentle, cliffs are stepped terraces, and streams are shallow and muddy. There are no bright greens: grass stays Moss Olive.

**Texture philosophy.** Stylised-realistic: painted over realistic sources, with baked AO and roughness variation, and a light normal map only on High. Reason: AI-made and commissioned assets stay consistent under one painting rule, and the look holds on Low.

**Prop density**

| Area | Density | Typical props |
|---|---|---|
| Bases | Medium, ordered | Crates, carts, fences, braziers, weapon racks |
| Lanes | Sparse | Milestones, wheel ruts; nothing troop-sized |
| Wilds | Dense | Trees, undergrowth, boulders |
| Centre ruin | Medium, broken | Rubble rings, broken columns, toppled bronze |

**Storytelling without text.** The field records the battle over the match:
- grass is trampled along the routes armies take;
- mud and scorch decals build up where fights happen;
- arrows and bolts stick in the ground;
- darkened bodies stay for about 20 s, then sink into dark stains, capped per quality tier with the oldest removed first (Section 10);
- smashed gates leave rubble.

*Design test:* a screenshot from minute 15 should show where the fighting was.

**Minimap.** Dark, muted terrain: warm lanes and cool wilds. Units show as team-colour pips, and Keeps and Structures as team crest icons.

## 7. UI/HUD Visual Direction

### Art view

**Screen-space HUD in the Warcraft III layout, dressed in steel and red leather** (palette and shapes from Sections 3–4).
- **Bottom bar:**
  - left: a round minimap in a steel ring;
  - centre: the selected unit's painted portrait and stats on a red-leather inset;
  - right: a 4×3 command card of square, steel-framed slots.
- **Top bar:** a thin steel resource strip.
- **Window headers:** steel, with a centred jewel in the player's team colour.

**Typography**
- Titles: engraved Roman capitals in an openly licensed serif (for example Cinzel).
- Body text and numbers: a readable text serif with tabular figures.
- Size hierarchy: window title > section label > body > hint.

**Icons**
- Painted miniatures in dark square wells, as in reference 2. The subject is lit and the background desaturated.
- Cooldown: a dark sweep.
- Ready: a bone-white edge glint.
- Hero portraits and unit portraits are painted (Section 5).

**Animation feel:** weighty and short, 120–180 ms. Panels slide and settle with a metallic ease-out and never bounce. The header jewel pulses on alerts.

**Title, lobby, loading and menus**
- Full-screen painted key art: dusk embers rising over a battlefield (Section 2, title state).
- Menus are steel panels; pop-up windows may use the flared, spiked corner pieces.
- The lobby keeps the team names Azure, Crimson, Amber and Violet, each shown with its beast.
- This replaces the timber/stone/brass title screen and HUD from phase 10.

### UX view (binding rules)

- **HUD footprint:** the bottom HUD is at most 22% of screen height. Spiked corner ornaments appear only on pop-up windows (menus, F10, dialogs), never on the HUD.
- **Text contrast:** text never sits on red leather. It goes on Inset Black or Steel Dark at 4.5:1 contrast or better. Leather is for headers and decorative insets.
- **Icon legibility:** every icon reads as one clear silhouette at 32 px in greyscale.
- **Hotkeys:** grid hotkey letters (QWER/ASDF/ZXCV) are always visible on the command card.
- **Minimum size:** text is at least 13 px at 1080p, and the UI scales with resolution.
- **No colour-only signals:** team identity on the HUD uses colour plus beast (Section 4); health uses colour plus bar length.

*Conflict decided (2026-12-11):* ornate framing versus battle readability. Ornament stays on pop-up windows only; the user chose this over a more ornate HUD.

## 8. Asset Standards

### Art view

- **Formats:** GLB for every 3D asset; KTX2 for textures; SVG or PNG for UI.
- **Naming:** `[category]_[name]_[variant]_[size].[ext]`, for example `char_footman_base_1024.ktx2` or `struct_keep_t2_lod1.glb`.
- **Textures:** painted, stylised-realistic (Section 6). AO, roughness and metal are packed into one ORM map. Team colour is a mask channel, never a separate material.
- **LOD:** three levels per character and structure. The farthest keeps only the silhouette and the team-colour areas (Section 5).
- **One shared humanoid skeleton** for the hero and all foot troops: fixed bone names, rest pose and scale (1 unit = 1 m, +Z forward, Y up), and one shared animation library. AI-made or commissioned meshes are retargeted to it before export, and rejected if the hierarchy differs. The horse and the Golem each have their own rig.
- **Licence:** every asset gets a line in `public/models/asset-credits.md`, with its source and licence.

### Technical view (measured 2026-12-11)

**Worst case today**
- Up to 165 skinned characters: 4 teams × (40 troops + hero) + the Golem.
- About 325 skinned meshes once Knights' horses are counted.
- Each unit has its own mixer, and no instancing is used.
- That is an estimated 500–800 draw calls for units alone; `renderer.info` has not been measured yet.
- Today's lights don't match Section 2, and nothing implements post-processing, fog or decals yet.

**Budgets.** These are proposed figures. Confirm them with `?bench&quality=medium` and four full armies.

| | Low | Medium | High |
|---|---|---|---|
| Troop tris (LOD0/1/2) | 1.5k / 800 / 300 | 3k / 1.2k / 400 | 5k / 2k / 600 |
| Hero / Knight+horse / Golem | 4k / 3k / 5k | 6k / 5k / 8k | 10k / 8k / 12k |
| Structure / Keep | 2k / 4k | 4k / 8k | 8k / 15k |
| LOD switch distances | 60 / 120 | 80 / 160 | 110 / 220 |
| Character texture | 512 | 1024 | 1024 + normal map |
| Animation | Nearest 40 at full rate, the rest at 15 Hz | Nearest 80 full, the rest at 20 Hz | All full; far at 30 Hz |
| Draw calls | ≤ 250 | ≤ 400 | ≤ 700 |
| Shadow casters | None (blob discs) | Buildings, heroes, Golem | All in the shadow frustum |
| Live particles (embers/smoke cards/blood/sparks) | 100 / 16 / 60 / 60 | 250 / 32 / 150 / 150 | 500 / 64 / 300 / 300 |
| Post-processing | Grade only | Grade + vignette | Grade + half-res **bloom** + vignette + menu blur |
| GPU texture memory | — | ≤ 128 MB | — |

**Pipeline**
- **Mesh compression:** GLB with meshopt compression and quantisation (Draco only for large static meshes if needed).
- **Texture compression:** KTX2/Basis, using UASTC for normal maps and ETC1S for albedo and ORM.
- **Root motion:** stripped on export. Locomotion stays in place, with playback speed matched to ground speed, because the simulation's movement is authoritative.
- **Asset entries:** the manifest gains a LOD array and a tier field per entry.
- **Download budget:** at most **30 MB** compressed before a match can start. High-tier textures load in the background after the match starts.

### Trade-offs decided (2026-12-11)

| Conflict | Ideal | Constrained | Decision |
|---|---|---|---|
| 165 animated characters vs 60 fps | Full blended animation for all | Baked vertex-animation crowds | **Full blended animation for every unit, with a reduced update rate at distance.** *Risk:* Low and Medium may miss 60 fps at army cap. If the bench shows that, revisit baked crowds for Low only. |
| Bodies on the field vs memory and draw calls | Persistent bodies | Static pose or decal | **The body fades into a ground decal** (Section 10 has the timing). Decals: 60 / 150 / 300 by tier, oldest removed first. |
| Ember and magic glow | HDR bloom on every tier | Painted emissive glow | **Bloom on High only.** Low and Medium use emissive textures, so embers look flatter there. |
| Painted detail vs download size | Large textures up front | 15 MB first load | **30 MB first load.** |
| Realistic proportions vs triangle budget | 5k+ tris, 2k textures | The budgets above | The budgets above; Section 5 already puts detail in textures. |
| Smoke and height fog vs overdraw | Stacked soft cards | Few large cards plus a height-fog term in the terrain shader | Particle caps above; smoke is thinner on Low. |
| Unit shadows | All units cast shadows | Blob discs on Low | Shadow casters as in the budget table above. |

## 9. Reference Direction

**Rule: take one technique from each reference, never its look.** *Design test:* if an asset could be mistaken for its reference, change it until it can't.

1. **User reference 1 (overhead fortress battle in sandstone and bronze)**
   - **Take:** low raking sun on terraced masonry. Crenels and dome ribs cast hard shadows that show volume from above. Feeds the centre ruin (§6) and the Keep and Gate profiles (§3).
   - **Avoid:** jungle palms and saturated greens (grass stays Moss Olive); troops the same value as the ground; fire as decoration (Ember is for burning things and threats only); domes or arches traced from the image.
2. **User reference 2 (UI kit in steel and red leather)**
   - **Take:** how the frames are built: a bevelled steel frame, a stitched leather header strip, a centred jewel, and painted icons in dark square wells (§3, §7).
   - **Avoid:** its pink jewel (ours takes the team colour); text on leather; stacked, overlapping windows; glowing cyan icons; red text buttons; its corner-spike outlines (draw our own).
3. **User reference 3 (misty dark-fantasy battle with ember glow)**
   - **Take:** in a grey, hazy world, the only warm light comes from the threat. Ember shows through cracks in a giant construct, and ground haze separates near from far. Feeds the Golem seams (§3, §5), the saturation budget (§1) and the haze (§2).
   - **Avoid:** its creature design (caged head, body mass, weapon); the third-person ground-level framing; gold glowing-sword effects; its mobile-style HUD (round buttons, gem and coin counters). The image resembles a well-known commercial game, so nothing beyond the technique is taken from it.
4. **15th–16th-century European arms and armour (surviving museum pieces, period woodcuts)**
   - **Take:** how the kit is built: riveted brigandine plates, quilted gambeson seams, mail edging, kettle-hat brims, crossbow stirrups and cranks, matchlock serpentines (§5, §8).
   - **Avoid:** slashed, puffed and parti-coloured costume (it breaks the §1 saturation budget); real historical coats of arms (only the four heraldic beasts, §4).
5. **Early-16th-century panoramic battle painting (the high-viewpoint battle panels of the Danube School, for example Altdorfer, 1529)**
   - **Take:** how mass reads from high up. Massed formations become textures, with pikes and lances as hatching and banners as sharp accents above each block (§3 regiments, §1 flat team-colour shapes).
   - **Avoid:** cosmic, swirling skies and theatrical light changes (§2 keeps the global light fixed); fisheye distortion; reproducing any one painting's layout.

**Never**
- Reproduce any existing game's characters, creatures, logos, UI art, icons or map layouts.
- Trace, kitbash, or use img2img from any reference image, including the user's three.
- Name existing games, studios or living artists in AI-generation prompts. Prompts describe materials, period and technique only.
- Credit a reference as an asset's source. `asset-credits.md` lists only the real source and its licence (§8).

## 10. Motion & Combat Animation

**Rule: "Heavy before, heavy after."** Every action reads as mass: a long load, a short violent contact, and a follow-through that settles. Nothing squashes, stretches, overshoots or bounces. Animation reads the simulation's timing and never changes it.
*Design test:* if a pose could come from a cartoon, slow the follow-through and remove the overshoot.
*Serves:* grounded epic and gritty combat; feels like Warcraft III, because contact reads exactly on the hit frame.

**Principles**
- Clips are authored at 30 fps.
- Anticipation lives in a cocked combat guard held between swings.
- Follow-through takes at least 30% of the cycle; weapons travel 20–40° past contact.
- Hips drop 2–4% of body height on each planted foot.
- No airborne frames, except the Knight's charge.

**Locomotion**
- **Speed matching.** Playback rate = sim speed ÷ the clip's authored speed, clamped to 0.8–1.2×; outside that range, blend to the next gait. Feet never slide more than 5% of a stride.
- **Per archetype:**

| Archetype | Locomotion |
|---|---|
| Foot troops | Idle with a weight shift every 4–7 s, walk, combat guard, turn in place. The archer holds the crossbow low; the musketeer holds the musket diagonal. |
| Hero | Heavy run, axe on the shoulder; the cape lags 0.15 s |
| Knight | Horse walks below speed 1.5, trots at 1.5–3.5, canters at 3.5 and above, and gallops on a charge. The rider follows the horse's phase. |
| Golem | Stomp walk, with a dust puff on each footfall |

- **Turning:** the upper body leads by 0.1 s and the feet step round. Turns over 90° play a pivot-step clip. No skating spins.
- **Formation: loose march.** Each troop gets a random phase offset (0–1 cycle) and ±5% rate, so a regiment never marches in lockstep (user decision 2026-12-11).

**Melee.** Each attack is mapped onto the simulation window; contact lands exactly on `hitFrame`. Fix today's mismatch, where 1.1 s clips are cut at 0.4 s, by retiming the clips in the view. Never change `hitFrame`.

| Unit (window) | Wind-up | Strike | Contact | Follow-through and recovery |
|---|---|---|---|---|
| Footman (0.4 s, hit at 0.2) | 0–0.10: shield forward, sword back | 0.10–0.20 | 0.20 | Past the target until 0.32; back to guard by 0.40 |
| Knight (same) | Rises in the stirrups | Downward cut from the saddle | 0.20 | Blade low until 0.34; recovers by 0.40 |
| Hero axe (same) | 0–0.12: torso coils, axe overhead | 0.12–0.20 | 0.20 | Axe buries until 0.30; wrenches free by 0.40 |
| Golem (0.6 s, hit at 0.3) | 0–0.20: arms rise, seams brighten | 0.20–0.30 | 0.30 | Fists planted with a debris burst until 0.45; rises by 0.60 |

- The Golem's telegraph pose fills the whole boss-warning time.
- **Visual hit-stop:** at contact, the attacker's pose holds for 2 frames, then catches up over the next 2. The sim clock, the victim and projectiles are untouched.
- Between attacks, troops hold the combat guard.

**Ranged.** Shots play on the simulation's shot event; the reload fills the cooldown (archer 1.8 s, musketeer 2.5 s from the Balance).
- **Crossbow:** a 0.1 s loose with 3° recoil, then a stirrup-and-crank reload that ends at least 0.2 s before the next shot.
- **Matchlock:** 8° muzzle rise and a 0.1-unit shoulder kick, recovering over 0.3 s. Then ramming and priming.

**Spell casts:** a 0.25 s gather, release on the simulation's cast frame, then a 0.3 s settle.

**Hit reactions** (damage as a share of max HP)

| Hit | Reaction |
|---|---|
| Under 10% | Additive upper-body flinch, 0.15 s |
| 10% or more | Stagger, 0.3 s, one step back |
| Heavy source (Golem, charge, hero skill) | Visual knockback: the mesh slides 0.4–0.8 units, then the offset decays to 0 over 0.5 s. The sim position never moves. |
| Footman hit inside its front 90° | **Shield sparks instead of blood** (user decision); a block reported by the sim plays a full brace |

**Deaths and remains**
- **Death clips** last 0.8–1.2 s and fall along the hit direction ±30°.
- **Variants:** 3 per foot troop. The Knight has 2 rider variants (unhorsed backward, slumped over the neck) and 2 horse variants (side collapse, front-knee buckle).
- **Hero:** kneels on the planted axe, then falls; the cape settles last; then the ash ring appears (Section 2).
- **Golem:** collapses into rubble while its seams cool from Ember to steel over 3 s.
- **Darkening:** from 1 to 4 s after death, the body shifts to Old Blood (value 20%). Team cloth drops to 15% saturation and the crest fades.
- **Sinking (user decision: fade to decal):** after about 20 s, the body sinks over 1.5 s into a dark ground stain. Stains follow the Section 8 decal caps, oldest removed first. Bodies never pop out of existence.

**Blood**
- **Spray:** 3, 6 or 10 particles per hit (Low, Medium, High), starting at `#7A1A16`, darker than Crimson.
- **Pool:** on death, a pool decal grows over 2 s and reaches Old Blood by 4 s.

**Structure damage**

| HP | State |
|---|---|
| 100–67% | Intact |
| 66–34% | Cracks, chipped crenels, a thin smoke column |
| 33–1% | Breaches, Ember fire, thick leaning smoke |

- **Keep collapse:** 3 s. The towers fall inward, a dust column rises to twice the Keep's height, and a rubble mesh remains.
- **Gate collapse:** 1.5 s. The span drops and the towers stand. Rubble in the gap stays below 0.3 units so it still reads as walkable.

**Combat VFX.** Live particle caps follow Section 8.

| Effect | Rule |
|---|---|
| Sparks | Steel on steel only; bone-white, 0.15 s |
| Dust | Footfalls, knockback, collapse; Smoke grey; never above troop height except collapse |
| Bolt trails | Thin bone streak, 0.1 s; spent bolts stay in the ground |
| Musket smoke | One puff per shot, growing to 1.5 units over 2 s. A volley merges into at most 4 cards per regiment, so smoke never hides a ring. |
| Fire and embers | Ember colour, flicker, rising; only for burning things and threats |
| Spells | White core with a tinted edge, never a pure team hue. Drawn above troops, below selection rings. |
| Damage numbers, Order Markers, rings | Always on top; Section 4 colours |

**Screen feel**
- **Shake** only for a Golem smash in view (0.15 units, 0.25 s) and a Keep or Gate collapse (0.3 units, 0.6 s), with a smooth decay.
- **A settings toggle turns shake off** (user decision).
- No shake for troop hits or hero death, which uses the Section 2 vignette. No slow motion.

**UI motion:**
- Panels open in 120–160 ms with an ease-out cubic and close in 100 ms.
- Buttons sink 1–2 px for 60 ms.
- Scale changes stay at or below 2%; no bounce.

**Gaps and how to fill them**

| Missing today | Fill |
|---|---|
| Realistic humanoid rig and clip library (today's motion is procedural bob and lunge, with no walk, reload or death variants) | One shared humanoid skeleton (Section 8) with a mocap-based clip library (about 20 clips per archetype), cleaned and retargeted |
| Horse gaits, rider seat, deaths | Commissioned |
| Golem rig | Commissioned, hand-keyed |
| Death and hit variants | Mocap, plus AI video-to-motion for extra variants, cleaned by an animator |
| Blood, smoke, dust and fire flipbooks; decals | AI-generated textures painted down to the palette |
| Structure damage stages and rubble | Commissioned: 3 stages plus rubble per Structure |

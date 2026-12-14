# Art Bible: Commander Wars

> **Status**: Approved
> **Owned By**: art-director (decisions: the user)
> **Pillars**: feels like Warcraft III · looks good · easy to extend
> **Last Updated**: 2026-12-13
> **Art Director Sign-Off (AD-ART-BIBLE)**: CONCERNS (fixed) 2026-12-11. Three cross-section contradictions about bodies and instancing were corrected. Two items stay open: the bench must confirm the Section 8 budgets, and fog of war, if the game adds it, has no visual rule yet.

> **Client (2026-12-13)**: this bible now targets the installed Windows client built in Unreal Engine 5. The three.js browser client is frozen to bug fixes and gets no new art work; `docs/adr/0003-unreal-view-client-over-ts-rules.md` explains why. The approved direction, palette, mood, references and blueprints are unchanged. Section 8 was rewritten for the desktop minimum spec after the sign-off above, and its numbers are starting targets until the vertical-slice benchmark (#107) confirms them.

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
- **Approved blueprints (2026-12-12).** The user approved concept frames made with Gemini from `design/art/concept-prompts.md` as the target look. They are in `design/art/concepts/`:
  - `blueprint_battlefield_rts.jpg` (the RTS camera)
  - `blueprint_hud_battlefield.jpg` (HUD and battlefield)
  - `blueprint_title_keyart.jpg` (the title screen)
  - `blueprint_footman_sheet.jpg` (the footman)
  - `blueprint_hero_portrait.jpg` (the Hero's helm, face, mantle and clasp; approved 2026-12-13)

  Builds are judged against them. They are direction only and never shipped as game assets (§9).
- **HUD portraits and icons (2026-12-13).** The user reviewed four HUD concept frames made from prompts 18–21 of `design/art/concept-prompts.md` (unit portrait sheet, ability icon sheet, hero portrait close-up, command card with icons) and said: "Approve the direction, but give the archer a longbow and give the hero a more regal appearance."
  - **Approved:** painted busts and miniatures in square, clipped-corner, steel-framed dark wells, with no Team colour inside the art; the HUD frame carries it. Portraits are square wells, not circles (Sections 3 and 7).
  - **Changed:** the Archer carries a longbow, not a crossbow (Sections 3, 5, 6, 8, 9 and 10).
  - **Changed:** the Hero is regal: one fixed design (Sections 3 and 5).
  - **Revised the same day.** The regenerated Hero showed a separate gold-brass crown perched on a plain helmet, and the user said: "Change the crown to a regal helm instead of a crown sitting on a generic helmet." The helm itself is now the regal object; there is no crown (Sections 3 and 5).
  - **Approved the helm (2026-12-13).** The owner approved the regal helm as painted in the hero portrait close-up: "Yes, use it". `design/art/concepts/blueprint_hero_portrait.jpg` is the reference design for the Hero's helm, face, mantle and clasp. Every later portrait, icon and model of the Hero is made against it. Where a concept sheet differs (a brass or gold brow band, a closed face), the close-up wins: the brow band and its teeth are pale steel, and brass only edges the cheek plates, plate borders and clasp.
  - **Still proposed, not addressed by the user:** the four icon treatments listed at the end of Section 7's art view.
- **Desktop presets (2026-12-13):** no Lumen on Medium or Low for now, far troops vertex-animated on Low and Medium, bloom on every preset (Section 8).
- **Bases feel settled (2026-12-13), *Direction approved by the owner 2026-12-13 ("Direction is right") from concept frame 22; open decisions below still stand*.** The owner said of the earlier Structure models: "I was not a fan of the look of the buildings in the previous versions. Each person's base should feel more filled out and settled, while keeping the gritty aesthetic." The section "Bases feel settled (2026-12-13)" after Section 6 holds the proposed rules. It stays proposed until the owner approves concept frames 22–30 of `design/art/concept-prompts.md`.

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

*Feasibility in Unreal:* use one master character material with baked ambient occlusion, a team-colour mask driven per instance on each character's single material (not a material instance per unit), one shadowed directional light plus a sky light for the hemisphere fill, and pooled corpse decals capped per quality tier (Section 8). The warm, smoky, late-day drama of "Ember and Ash" carries over into Section 2 as the lighting mood.

## 2. Mood & Atmosphere

**Base light (fixed for the whole match)**
- **Key light:** warm and low, about 3500K (`#FFC489`), from the south-west at 30–35° elevation.
- **Fill:** a hemisphere light, cool ash sky (`#8A94A0`) over warm earth (`#4A4038`).
- **Shadows:** never darker than 20% value.
- **Haze:** builds with height (smoke columns, fog lying in hollows), using ground-hugging cards or Exponential Height Fog. Never use plain distance fog: it goes flat under an overhead camera.

**Rule:** during a match, the global light colour and angle never change. Game states are told apart only by local cues (particle density, smoke, decals) and a post grade.
- The grade eases in over at least 2 s.
- It stays within ±10% exposure and −5% saturation, so team colours hold.
- Global changes are allowed only after the match ends and on the title screen.

*Design test:* if a state can only be shown by moving the sun, it is not allowed.
*Serves:* looks good, and feels like Warcraft III (readability stays stable).

| State | Emotion | Light | Adjectives | Energy (0–10) | Carrying element | What changes (Unreal) |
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
| Hero | Flared triangle | The only infantry unit with a cape wider than its shoulders. An oversized axe head breaks the shoulder line, and the regal helm is the tallest and palest helm on the field: a pale ridged skull over a toothed brow band, with no separate crown (Section 5). Reads by its 1.35× scale and the cape triangle. |
| Footman | Circle | The round shield is a team-colour disc covering 30% or more of the top-down silhouette. No other unit carries a round shield. |
| Archer | Tall arc | The thinnest body, with a peaked hood and a curved longbow stave as tall as the archer, carried upright at the side (vertical, never diagonal). A back quiver shows a pale cluster of fletchings behind the hood. No shield, no cape. Against the Musketeer: the bow is curved, upright and stays inside the body's height; the musket is straight, diagonal and projects beyond the silhouette. *(Longbow: user decision 2026-12-13; this replaces the crossbow and the "Narrow T".)* |
| Musketeer | Long line | The musket projects at least 0.6 body-lengths beyond the silhouette and is held diagonally at rest. The hat is tall and flat-topped, never round, so it can't be mistaken for the Footman's disc. |
| Knight (cavalry) | Long rectangle | About 2.5:1 from above. A team-colour caparison covers 30% or more of the horse, and the rider's cape trails behind. |
| Iron Golem (neutral boss) | Hunched block | Wider than it is tall, with slab shoulders. It has no team colour; ember glow in its seams marks the threat. |

**Regiments** read as Gestalt blocks: one kind per regiment, so a formation looks like a texture of circles, upright arcs or diagonal lines.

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
- Circles are only for the minimap and the side-rail buttons. Portraits, ability slots and item slots are square wells with 45° clipped corners in steel frames. *(User decision 2026-12-13: portraits are square wells. This replaces "circles only for portraits"; Section 7 says the same.)*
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

**One shared martial culture.** All four armies come from one late-medieval, early-gunpowder world (about 1450–1550): gambesons, mail, brigandines, kettle hats, longbows and matchlocks. They are told apart **only** by team colour and heraldic beast (Section 4), never by kit. *Design test:* if a detail would make one team's troop look like a different unit type, cut it.

**Proportions.** Realistic, about 7 heads tall. Weapons, shields and helmets are scaled up about 15% so the Section 3 shapes survive at camera distance. *Design test:* if realism shrinks a key shape below readability, enlarge the shape, not the body.

| Unit | Kit | Team colour carried by |
|---|---|---|
| Hero | Regal warlord: a tall, open-faced regal helm of pale steel (ridged fluted skull, toothed brow band, brass-edged cheek plates; no crown), fine fluted plate with old-brass edging, dark fur mantle over a clasped cloak, great axe (see "The Hero is regal" below) | Wide cape (the cloak) and shoulder sash |
| Footman | Mail over gambeson, kettle hat, round shield | Shield face with the beast, plus a tabard |
| Archer | Hooded leather jerkin, longbow as tall as the archer, back quiver of arrows with pale fletchings, leather bracer; no plate | Hood and tabard |
| Musketeer | Buff coat, bandolier, tall flat-topped hat, long matchlock | Hat band, sash and tabard |
| Knight | Full plate, plumed helm, two-handed sword | Horse caparison, plume and trailing cape |
| Iron Golem | Cracked iron-and-stone construct with ember light in its seams | None (neutral steel); Ember marks the threat |

**The Hero is regal (user decisions 2026-12-13).** He is a sovereign who fights in the field, inside "grounded epic": muted, weighty and battle-used. Regal means these five things and nothing more:
1. **A regal helm, not a crown.** The user's words: "Change the crown to a regal helm instead of a crown sitting on a generic helmet." The helm is one piece of master armourer's work, and its own form carries the rank:
   - **Skull:** tall, fluted, raised from a single piece of pale worn steel, rising to a low keeled ridge that runs front to back. It stands about a quarter taller than a troop's helmet.
   - **Brow band:** broad and sculpted, forged as part of the same steel and flush with the skull. Its upper edge is cut into a row of short, blunt, square teeth like a battlement, the centre-front tooth slightly taller. The teeth are no taller than a quarter of the band's height and never stand free of the skull.
   - **Cheek plates:** two, hinged, each edged with a narrow line of old brass.
   - **Face:** open. No visor and no nasal bar, so the whole face shows in a portrait.
   - **Finish:** pale worn steel, scratched and dented. Old brass appears only as the cheek-plate edging.
   - **Reads as:** a tall ridged skull, a notched brow line and flared cheek plates in a 32 px greyscale portrait; the tallest, palest helm with a bright ridge line from the game camera.
   - **Fails if:** there is a separate crown, a gold or brass circlet resting on a helmet, free-standing points or fleurons, jewels, or a generic helmet (kettle hat, plain round skull, visored or banded helm).
2. **Finer plate.** Fluted and well fitted, with a narrow old-brass edging on the plate borders, at most 5% of the armour's surface. It is still scratched and dented.
3. **A rich mantle and cloak.** A heavy dark fur mantle lies over a full wool cloak, closed at the breast by one large round old-brass clasp. The cloak is the Section 3 cape.
4. **Bearing.** Upright, shoulders square, chin level, looking past the viewer. Never hunched, snarling or weary.
5. **A kept beard.** Full, grey-flecked, combed and cut square. He is about fifty, with one scar through the left brow.

- **Old brass** is about `#8C7A55`: matte, under 40% saturation and never emissive, so it cannot read as Amber or as the UI's Gold. It is still needed, but only as narrow accents: the cheek-plate edging, the plate-border edging and the cloak clasp. *Proposed:* this hex is a starting value and is not yet in the Section 4 palette.
- **Never:** a crown of any kind, polished or bright gold, gems, ermine or velvet, filigree, a clean or parade finish, glow. He is as mud-stained, dented and sooty as his troops (see Wear).
- **Team colour:** in the world, the cloak and the shoulder sash carry it. In portrait and icon art they are undyed grey wool and the clasp is plain, with no beast (Section 7).
- **One design.** Every image and the model show the same man, regal helm, mantle, clasp and axe. *Design test:* if two images of the Hero could be two different men or two different helms, redo one.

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

**Texture philosophy.** Stylised-realistic: painted over realistic sources, with baked AO and roughness variation, and a light normal map on every preset. Reason: AI-made and commissioned assets stay consistent under one painting rule, and the look holds on Low.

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
- arrows stick in the ground;
- darkened bodies stay for about 20 s, then sink into dark stains, capped per quality tier with the oldest removed first (Section 10);
- smashed gates leave rubble.

*Design test:* a screenshot from minute 15 should show where the fighting was.

**Minimap.** Dark, muted terrain: warm lanes and cool wilds. Units show as team-colour pips, and Keeps and Structures as team crest icons.

## Bases feel settled (2026-12-13)

> **Status: direction approved by the owner on 2026-12-13 after seeing the concept frames ("Direction is right"). The open decisions at the end of this section are not yet answered. The owner also asked for ambient peasants working the resource sites (#115) and for every level to look definitely upgraded. It answers the owner's feedback of 2026-12-13: "I was not a fan of the look of the buildings in the previous versions. Each person's base should feel more filled out and settled, while keeping the gritty aesthetic." The earlier models (prompts 5–12) showed each Structure as one building on its own stone plinth on bare ground.

**Rule: a base is one fortified settlement, not seven objects.** Every Structure stands in its own worked yard, every yard is joined to the Keep by a trodden path, and the wall line ties the whole into one shape.
- *Design test (settled):* crop any Structure from a base screenshot with a 5 m margin. If the crop shows a building on clean ground with nothing touching it, it fails.
- *Design test (gritty, not messy):* the grit is mud, soot, patching and wear. It is never disorder. If a stack is toppled or a prop lies at a random angle on an undamaged base, straighten it (Section 6: owned ground is ordered; broken things belong to contested ground and to damage).
- *Serves:* looks good; "Muted World, Loud Allegiance", because a fuller base adds no saturation except Team cloth.

### Model or dressing

A base is built from three layers. Each thing below belongs to exactly one.

| Layer | What it is | Holds |
|---|---|---|
| **Structure model** | One mesh per Structure per level (`SM_Struct_Barracks_T1` to `_T3`), wholly inside the Structure's footprint | The building, its lean-tos and chimney, its yard surface, the yard fence or wall, the work clutter that names the trade (the list under "Levels"), one fire pit or chimney, the banner pole and all its Team cloth |
| **Dressing kit** | 16 reusable props, placed by hand or by scatter rules, instanced, with no collision | Handcart, wagon, crate stack, barrel cluster, sack pile, spear rack, wall-hung shield board, ridge tent, canvas lean-to, woodpile, fire ring with tripod, brazier, banner pole, palisade straight segment, palisade post (corner and end), wattle fence segment |
| **Ground** | Landscape layers and decals, no geometry | Trodden mud paths, wheel ruts, straw and wood-chip scatter, puddles, ash patches, the worn mustering ground |

- **No plinth.** A Structure model has no raised slab. Its yard is a skirt of packed earth at ground level with an irregular edge that blends into the terrain. The slab is what made the earlier models read as game pieces.
- **No figures.** No villagers, workers, draught animals or livestock, in the models or the kit. Anything shaped like a person or a horse is a Unit (Section 3 priority). Carts and wagons stand unhitched.
- **No trees in a model.** The Forest site's grove is scanned woodland placed around the footprint; the model holds stumps, logs and the camp.
- **No fire or smoke in a model.** Flame, glow and smoke are engine effects on a socket. The model holds the cold fire pit, brazier or chimney.

### Footprints and paths

- **The footprint is fixed** by the rules and does not grow with level: Barracks 18.75 × 20 m, Workshop 17.5 × 17.5 m, Gold Mine 20 × 23.75 m, Forest 17.5 × 17.5 m, Quarry 13.75 × 15.5 m; the Keep is about 22 m across. (Read from `structure-registry.ts` on 2026-12-13; the registry wins if they differ.)
- **Everything solid in a Structure model stays 0.5 m inside the footprint.** Units path around the footprint, so anything outside it would be walked through. Only cloth above 3 m may overhang.
- **A level fills the footprint, it does not widen it.** Building mass covers about 40% of the footprint at level 1, 55% at level 2 and 70% at level 3. The rest is yard.
- **Dressing has no collision, so it goes where troops do not stand.** A dressing prop taller than 0.5 m sits within 2 m of a wall run's inner face or of a footprint's side or back, never its door side. Lower dressing and all ground decals go anywhere.
- **Kept clear, always:** lanes; a gate's gap and 10 m either side of it; 6 m in front of every Structure door; every trodden path; each rally point. At least half the ground inside the walls stays open as mustering ground.
- **Dressing comes in clusters of 3 to 7 props that lean on something** (a wall, a footprint side, a path edge), squared to the nearest building. No prop stands alone in open ground.
- **Dressing never carries information.** Small props may be thinned on Low (Section 8), so the Structure, its level and its owner must read from the Structure model alone.
- **Paths** run from every Structure door to the Keep's yard and from the Keep to each gate: warm trodden mud, Field Loam darkened by 15–20%, 3 to 4 m wide, with ruts. They are a ground layer, so they never block anything. Walkable stays warm (Section 6).

### Levels 1 to 3

A level is told by **material, fill and cloth**, never by height alone. Each Structure keeps its Section 3 profile at every level. Level 0 is the unbuilt site (foundation stones, stakes and rope, Section 6).

| | Level 1: staked | Level 2: built | Level 3: fortified |
|---|---|---|---|
| Walls | Earthfast timber posts and rough-sawn plank (owner, 2026-12-14: level 1 starts at timber, not thatch or wattle) | Timber frame on a stone sill, plaster panels | Ash Stone lower storey, timber above |
| Roof | Weathered plank or rough split-timber shingle | Neat split-timber shingle, a timber smoke louvre | Dark slate, a stone chimney |
| Yard edge | One wattle fence run | Post-and-rail or wattle on all sides but the door | Waist-high stone yard wall with coping |
| Fill of footprint | 40% | 55% | 70% |
| Roof ridge at most | 6 m | 9 m | 12 m |
| Team cloth | One pennon, 1 × 2.5 m | One banner, 1.5 × 4 m | That banner, two wall hangings and a row of 3 to 5 painted shields |

- **Cranes and headframes** (Workshop, Gold Mine, Quarry) may rise to 15 m at level 3. Nothing else in a base passes 15 m. The Keep's roofline is 16 m or more at level 1, so it is always the tallest (Section 3).
- **Thatch and straw are grey-brown, never yellow or golden**, so they cannot read as Amber.

| Structure | Level 1 | Level 2 | Level 3 | Clutter that names it |
|---|---|---|---|---|
| Keep (level = Keep tier) | Squat square stone tower, about 16 m, four low corner turrets with shingle caps, timber outer stair | About 20 m, a timber fighting gallery, a stone forebuilding at the door | About 24 m, slate cone roofs on the corner towers, a walled inner yard | Store sheds against the base, a well, stacked barrels, the largest banner in the base |
| Barracks | Long post-built hall under thatch with a row of four ridge tents | Long timber-framed hall on a stone sill, shingle roof, a cook-house lean-to | Long stone-and-timber hall, slate roof, two chimneys, a walled drill yard | Spear racks, practice posts, a pell, benches, a cook fire pit |
| Workshop | Open lean-to forge and a shear-legs hoist (two lashed poles) | Enclosed shed, a jib crane, a charcoal store | Stone forge-house, a treadwheel crane gantry | Anvil, quench trough, grindstone, timber baulks, iron bar stock, a part-built frame |
| Gold Mine | Timber-propped adit in dark rock, a hand windlass | Timber headframe with a pulley wheel, an ore cart on plank rails, a sorting shed | Stone-faced portal, a taller braced headframe, a washing trough | A spoil heap that grows with each level, pit props, ore baskets. Ore is dull, with no bright gold. |
| Forest (lumber camp) | Felling camp: a canvas lean-to, a sawhorse, one log pile | A roofed saw pit, squared log stacks, a log sledge | Timber-framed saw hall on a stone sill, slate roof, stacks of sawn planks, a timber wagon | Stumps, bark and chip litter, a chopping block, stacked logs with pale cut ends |
| Quarry | One cut step, sledges and levers, a canvas shelter | Two stepped terraces, a shear-legs hoist, stacked blocks | Three stepped terraces, a treadwheel crane, a mason's lodge, a timber ramp | Squared blocks, a rubble spoil heap, wedges, a stone sledge |
| Gate | Timber gate in the palisade between two open timber platforms | Stone gate arch between two timber-topped towers | Full stone span between two stone towers with slate roofs | Braziers and a spear rack on the inner side only, clear of the gap |

- **Walls upgrade (owner, 2026-12-14).** The base wall has three looks and takes the look of the owner's Keep tier. *Materials approved by the owner on 2026-12-14 from concept frames 31–36 ("Walls are great"):* tier 1 a palisade of sharpened logs, 3.5 m tall, with open timber watch platforms at the corners; tier 2 the palisade raised on a dry-stone footing with a timber wall-walk behind it and roofed timber corner towers, about 4.5 m; tier 3 an Ash Stone curtain wall with battlements and square stone corner towers under slate, about 6 m. The wall stands on ground the rules already block, around the base's edge; it never crosses walkable ground.
- **Gate levels (owner, 2026-12-14).** Three looks, one per Keep tier, matching the wall of that tier. The rules give a gate no level, so the client needs the Keep tier on the wire to draw them (additive protocol field).
- **Where the gate really is.** On the slice Map a base has one gate, and it does not stand in the base wall: it closes the approach about 120 m from the Keep, at the river ford. Concept frames must show it there.

### Team colour

Team cloth is the only saturated thing in a base, apart from Ember.

- **Where it shows:** on cloth flown above the roofline and hung on walls. Each Structure has the cloth listed for its level; the Keep's banner is the largest and highest in the base. From straight above, Team cloth covers 3–8% of a Structure's footprint. Under 3% the owner is lost at 120 m; over 8% a building out-shouts the troops in front of it (Section 3 priority).
- **Painted shields hang upright on a wall or board, in a row.** They never lie flat and never stand on the ground: a Team-colour disc at ground level is a Footman (Section 3).
- **Where it must not show:** roofs, walls, doors and timber are never painted in Team colour. Tent and awning canvas is undyed, at most 60% value, darker than bone. Carts, crates, barrels and fences carry none. No Team colour sits below 2 m except the shield row.
- **Dressing props carry none**, except the kit's banner pole. One kit serves all four teams.
- **How it is made:** all Team cloth is the mask channel on the Structure material (Section 8). The cloth is plain; the heraldic beast is added in the engine. A captured Structure changes owner by changing the mask colour.
- **Fire.** One fire source per Structure, and it is that Structure's one thin smoke column (Section 2). A cook fire sits in a stone ring in the yard at least 3 m from any wall, with flame under 0.5 m. Gate braziers glow and make no smoke column. A fire on a wall or roof, or smoke that is thick and leaning, means damage (Section 10) and nothing else.

### Wear and damage

- **Wear at full health, on every level:** mud splashed 1 m up the walls, soot above every opening, one roof patch, paler replacement planks, moss on the north side, ruts at the door. Fence posts lean at most 5°. Level 3 is as worn as level 1: more permanent, never cleaner.
- **Damage follows the Section 10 table** for anything the rules give health, which today is the Keep and the gates. Their yard clutter joins in: at 66–34% the banner is torn, one fence run is down and one stack has spilled; at 33–1% the clutter is scattered and charred.
- **Structures without health show wear only.** No damaged meshes are made for them unless the rules change.

### What must read from 60 to 120 m up

At 120 m a metre is about 12 px at 1080p, and at 60 m about 25 px. Detail under 0.3 m is painted, never modelled (Section 5).

| Question | Answered by |
|---|---|
| Which Structure is it? | Its Section 3 profile from above: the roof shape and the one tall feature. Yard clutter stays below 2.5 m and below the eaves so it cannot change the profile. |
| What level is it? | Roof material by value (thatch, shingle, slate against pale stone), how full the footprint is, and the amount of cloth |
| Whose is it? | The banner |
| Where do troops come out? | The door faces a clear 6 m apron and its path |
| Where can I walk? | Warm open ground and paths. Dressing stays within 15% of the value of the ground under it, so no prop reads as a troop. |

### How this sits with the existing rules

| Existing rule | Tension | Resolution |
|---|---|---|
| Section 6: home bases are "ordered and intact" and owned ground is tidier | "Gritty" and "filled out" could mean mess | Fill comes from more things, placed in order. Grit comes from wear. Disorder stays reserved for damage and contested ground. |
| Section 6: home bases are Ash Stone, timber and slate | Level 1 uses thatch, wattle and canvas | Stone and slate are what level 3 reaches. The Keep is stone at every level, so a base always has a stone heart. |
| Section 4: Ember is "never decoration" | Cook fires and braziers | Each fire is a working fire, one per Structure, small and contained. Fire on the building itself still only means damage. |
| Section 3: a troop-sized prop in a lane loses contrast or goes | Tents, carts and racks are troop-sized | They are banned from lanes, paths, door aprons and gate throats, held to the ground's value, and carry no Team colour. |
| Section 3: the Forest profile is "managed grove and log stacks" | Nature now comes from scanned woodland | The grove is scanned trees placed around the footprint. The model is the camp and the log stacks. |
| Prompts 5–12: each Structure "stands on a low stone footing that is its own base" | The plinth isolates the building | Replaced by the ground-level yard skirt once this section is approved. |
| Section 8 triangle and texture budgets | More clutter per model | Unchanged. Clutter is counted inside the Structure's budget; the kit shares one atlas. |

### Open decisions for the owner

1. Approve, change or reject this direction from concept frames 22–30.
2. **Wall material.** *Decided 2026-12-14:* the outer wall upgrades with the Keep tier. The material at each tier is proposed under "Levels 1 to 3" and shown in concept frames 31–33.
3. **Gate and wall levels.** *Decided 2026-12-14:* three gate looks, one per tier.
4. **Level 1.** *Decided 2026-12-14:* level 1 starts at timber. The level 1 models made on 2026-12-13 with thatch and tents (Barracks and others) no longer match and need redrawing once the new frames are approved.
5. **Kit size.** 16 props is a starting number.
6. **Soldier proportions.** *Decided 2026-12-14:* 7.5 heads.
7. **Concepts before models (owner, 2026-12-14).** No new 3D model is generated until the owner has approved concept frames of the full base at each level and of the gate at each level.

## 7. UI/HUD Visual Direction

### Art view

**Screen-space HUD in the Warcraft III layout, dressed in steel and red leather** (palette and shapes from Sections 3–4).
- **Bottom bar:**
  - left: a round minimap in a steel ring;
  - centre: the selected unit's painted portrait in a square, clipped-corner, steel-framed well, with its stats, on a red-leather inset;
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

**Portraits and icons: approved direction (user decision 2026-12-13)**
- **Wells:** every portrait and icon sits in a square dark well with 45° clipped corners in a bevelled steel frame. Portraits are never round (Section 3 says the same); the minimap is the only round element in the bottom bar.
- **Portraits:** painted head-and-shoulders busts for units, and the whole building for the Keep and Gate.
- **Icons:** painted miniatures of one object each.
- **No Team colour inside the art.** Cloth is undyed, trim is steel and bone, and there is no heraldic beast. The HUD frame (the header jewel and crest) carries the Team colour, so one painting serves all four teams.
- **The Archer's portrait and icon** show a longbow and a quiver; **the Hero's** show the Section 5 regal design, the same man and regal helm in every image.

**Still proposed (shown in the concepts; the user has not ruled on them)**
- *Proposed:* active ability icons carry a white-cored glow, and passive icons carry none.
- *Proposed:* a lilac tint at the tips of the Commander's Resolve burst. *Risk:* it can read as Team Violet; Section 4 forbids a pure team hue in spell VFX.
- *Proposed:* a disabled slot is darkened and drained to grey, with no edge glint.
- *Proposed:* an orange inner glow in the Iron Golem's portrait. *Risk:* Ember is reserved for fire, burning and threat (Section 4), so it must stay in the seams and stay Ember `#FF7A1F`, not become a general orange wash.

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

This section is written for the installed Unreal Engine 5 client (ADR 0003). It replaces the browser draw-call and download budgets of 2026-12-11.

**Every number here is a starting target.** Nothing has been measured in Unreal yet. The vertical-slice benchmark (#107) confirms or corrects each figure, and the user approves the corrected set.

- **Minimum spec:** RTX 4050 Laptop GPU with 6 GB of VRAM. **Medium at 1080p holds 60 fps with full armies.** Medium is the preset the look is judged on.
- **Presets:** Low, Medium, High and Epic (called "quality tier" elsewhere in this bible). Where another section gives three values for Low, Medium and High, Epic uses the High value until it is given its own.
- **A preset never changes what is on the field.** Every unit, Structure, corpse stain and tree that marks unwalkable ground is drawn on every preset. Presets change only how they are drawn.
- **Scale:** one simulation unit is one metre, which is 100 Unreal units. Distances below are in metres.

### Art view

- **Formats:** FBX (or glTF through Interchange) as the source for meshes and animation; PNG, TGA or EXR as the source for textures; PNG for UI, authored for 4K and scaled down (SVG is allowed as a source). Imports are scripted, and the imported `.uasset` files live in the Unreal repo under Git LFS, never in this repo.
- **Naming:** source files keep `[category]_[name]_[variant]_[size].[ext]`, for example `char_footman_base_2048.png`. Unreal assets use the engine prefix and the same parts: `SK_Char_Footman_Base`, `SM_Struct_Keep_T2`, `T_Char_Footman_Base_ORM`, `MI_Char_Footman`, `NS_Blood_Spray`.
- **Textures:** stylised-realistic (Section 6). AO, roughness and metal are packed into one ORM map. Team colour is a mask channel, driven per instance (custom primitive data, or per-instance custom data on instanced meshes). It is never a separate material or a material instance per unit.
- **Scanned surfaces:** Megascans and Megaplants count as realistic sources. They are graded down to the Section 4 palette and the Section 1 saturation budget in the material, not by editing the source textures.
- **LOD:** three levels per character. The farthest keeps only the silhouette and the team-colour areas (Section 5), and is also the mesh used for the far crowd. Structures, rocks and large props are Nanite meshes with a fallback mesh. LOD switches on screen size, not on distance.
- **One shared humanoid skeleton** for the hero and all foot troops: the mannequin skeleton that Epic's Game Animation Sample animates, so its clips play without a retarget per clip. AI-made or commissioned meshes are skinned to it before import (Z up, X forward, 1 Unreal unit = 1 cm), and rejected if the hierarchy differs. The horse and the Golem each have their own rig.
- **Licence:** every third-party asset gets a line in the Unreal repo's `asset-credits.md`, with its source and licence. The Fab licence terms for Megascans are confirmed before the first asset is committed (spec #80).

**Per-asset standards.** Triangle counts are for the authored asset. Presets pick the LOD and the texture size.

| Asset | Triangles (LOD0 / LOD1 / LOD2) | Authored textures | Largest size in game (Low / Medium / High / Epic) |
|---|---|---|---|
| Hero | 30k / 12k / 4k | 2048 body, 1024 weapon and cape | 1024 / 2048 / 2048 / 2048 |
| Troop (footman, archer, musketeer) | 12k / 4k / 1k | One 2048 set, one material | 512 / 1024 / 2048 / 2048 |
| Knight with horse | 28k / 10k / 3k for the pair | 2048 rider, 2048 horse | 512 / 1024 / 2048 / 2048 |
| Boss (Iron Golem) | 50k / 20k / 6k | Two 2048 sets, plus an emissive seam mask | 1024 / 2048 / 2048 / 4096 |
| Structure | Nanite source up to 300k; fallback 12k / 5k / 1.5k | Shared 2048 house-masonry and trim sets; one 2048 unique set | 1024 / 2048 / 2048 / 2048 |
| Keep | Nanite source up to 800k; fallback 25k / 10k / 3k | As Structure, with two unique sets | 1024 / 2048 / 2048 / 4096 |
| Prop | Small 3k, large 8k; a scanned prop may be Nanite up to 100k with a 1.5k fallback | 1024; small props share an atlas | 512 / 1024 / 1024 / 2048 |
| Tree | Megaplants as delivered (Nanite) up to 200k; otherwise 12k / 5k / 1.5k and an impostor | 2048 atlas | 1024 / 1024 / 2048 / 2048 |
| Grass and undergrowth | 200 a clump, 60 at LOD1 | One shared 1024 atlas per biome | 512 / 1024 / 1024 / 1024 |
| Terrain surface | — | Megascans at 2048 per layer | 1024 / 2048 / 2048 / 4096 |

- **A texture set** is base colour (with the team mask in alpha), normal and ORM.
- **Texel density at LOD0:** about 512 px per metre on characters and 256 px per metre on Structures and terrain. Structures reach it with tiling and trim sheets, not with larger unique textures.
- **Bones:** at most 4 influences per vertex. LOD1 drops fingers and twist bones (about 50 bones); LOD2 keeps about 25.
- **Default zoom draws troops at LOD2.** A troop is 24–40 px tall there (Section 5). LOD0 and LOD1 exist for the lowered zoom-in camera. Starting screen sizes: LOD1 below 0.15, LOD2 below 0.05.

### Technical view (starting targets, 2026-12-13)

**Load to plan for**
- The last measured worst case, in the three.js client on 2026-12-11, was 165 skinned characters: 4 teams × (40 troops + hero) + the Golem. That is about 325 skinned meshes once Knights' horses are counted.
- The real-scale Balance may change the army cap, and it is not final. Until it is, the budgets assume **400 skeletal characters on screen**, plus corpses.
- Nothing has been measured in Unreal. #107 measures a scripted battle with four full armies in view.

**Frame time.** 60 fps is 16.7 ms. Game thread, render thread and GPU run side by side, so the slowest of the three sets the frame. Targets for Medium at 1080p on the minimum spec:

| Game thread | ms | GPU | ms |
|---|---|---|---|
| Protocol decode, state and interpolation | 1.0 | Nanite and base pass (terrain, Structures, units, foliage) | 4.5 |
| Animation | 3.0 | Shadows | 2.5 |
| Unit transforms and crowd instance updates | 1.5 | Lighting, sky light, ambient occlusion, height fog | 2.0 |
| Effects, decals and sound | 1.5 | Translucency, particles and decals | 1.5 |
| HUD | 1.0 | Upscale and post-processing | 2.0 |
| Engine and other | 2.0 | HUD | 0.5 |
| **Total** | **≤ 10.0** | **Total, with 1.5 ms spare** | **≤ 14.5** |

- **Render thread:** at most 10 ms.
- **Proposed pass rule for #107:** an average of 60 fps or better with vsync off, and a 1% low frame time of 20 ms or less, over the scripted full-army battle.
- **Hitches:** no frame over 50 ms during a match. Shaders are precompiled (PSO precaching) on the loading screen.
- **Other presets:** Low is for hardware below the minimum spec. High and Epic have no target hardware yet; the user names it before those presets are tuned (M3).
- **Measured with:** `stat unit`, `stat gpu`, `stat RHI`, `stat anim`, `stat streaming`, `NaniteStats` and Unreal Insights.

**Triangles and resolution**

| | Low | Medium | High | Epic |
|---|---|---|---|---|
| Internal resolution at 1080p output (TSR) | 60% | 75% | 100% | 100% |
| Triangles drawn outside Nanite, all passes (`stat RHI`) | ≤ 1.5M | ≤ 3M | ≤ 5M | ≤ 8M |
| Nanite triangles in the main view (`NaniteStats`) | ≤ 2M | ≤ 4M | ≤ 6M | ≤ 8M |
| Nanite detail (`r.Nanite.MaxPixelsPerEdge`) | 2 | 1.5 | 1 | 1 |
| Skeletal LOD bias | +1 | 0 | 0 | 0 |
| Mesh draw calls (`stat RHI`), a figure to watch | 2,000 | 3,500 | 5,000 | 7,000 |

- Triangles outside Nanite are units, corpses, foliage that is not Nanite, effects and the Landscape.
- Draw calls are no longer the headline budget. They still cost render-thread time, so the watch figure flags a regression.
- A third-party upscaler (DLSS or FSR) is not assumed. It is an option if TSR at 75% looks too soft.

**GPU memory against 6 GB.** Medium uses at most 4.5 GB, which leaves 1.5 GB for Windows and other programs. Figures are in MB at 1080p.

| | Low | Medium | High | Epic |
|---|---|---|---|---|
| Texture streaming pool (`r.Streaming.PoolSize`) | 1,000 | 1,800 | 2,400 | 4,000 |
| Textures that do not stream (UI, flipbooks, vertex-animation textures, Landscape maps) | 250 | 400 | 450 | 600 |
| Nanite streaming pool | 256 | 384 | 512 | 768 |
| Mesh buffers outside Nanite | 250 | 300 | 400 | 500 |
| Scene render targets and TSR history | 350 | 500 | 700 | 900 |
| Shadow maps | 100 | 300 | 400 | 600 |
| Lumen and distance fields | 0 | 250 | 600 | 900 |
| **Total (cap)** | **2,206 (≤ 2,500)** | **3,934 (≤ 4,500)** | **5,462 (≤ 5,500)** | **8,268 (≤ 9,000)** |

- High only just fits a 6 GB card, and is not expected to hold 60 fps there. Epic needs a card with more than 8 GB.
- **Medium's 1,800 MB texture pool is split:** terrain 450, Structures 350, foliage 300, characters 250, props and rocks 250, effects and decals 100, spare 100.
- Every world texture streams. An asset that pushes its group over its share is cut to the next size down before anything else is.

**Skeletal meshes and the crowd.** There are three ways to draw the army. #107 picks between them (spec #80).

| Option | What it is | Good | Bad |
|---|---|---|---|
| A. Skeletal components | Each unit is a skeletal mesh with its own animation, held to budget by the Animation Budget Allocator, reduced update rates, LOD bone removal and no pose update when off screen | Full blending, hit reactions and hit-stop (Section 10); simplest to build | Game-thread and draw-call cost grows with every unit |
| B. Instanced skeletal rendering | One instanced skinned-mesh batch per troop type; poses come from a shared animation bank | Few draw calls; real skinning at any distance | The feature is new, so check its status in the engine version the slice uses. Blending is limited, and the phase and rate offsets of Section 10's loose march must come from per-instance data |
| C. Vertex-animated far troops | Beyond a screen size, a troop is an instanced static mesh (its LOD2) playing clips baked to textures | Cheapest; hundreds of troops cost little | No blending or additive flinch; each baked clip costs texture memory; the swap must not pop |

**Starting point: A near the camera and C far away.** B replaces both if #107 shows it is stable and no slower.

| | Low | Medium | High | Epic |
|---|---|---|---|---|
| Characters on screen | 400 | 400 | 400 | 400 |
| Skeletal, full-rate blended animation | Nearest 40 | Nearest 100 | Nearest 200 | All |
| Skeletal, reduced rate (every 2nd to 4th frame, interpolated) | Next 60 | Next 150 | The rest | — |
| Vertex-animated instances | The rest | The rest | None | None |
| Animation budget, game thread (`a.Budget.BudgetMs`) | 1.0 ms | 1.5 ms | 2.5 ms | 4.0 ms |

- "Nearest" means most significant: the hero, the Golem, selected units and units fighting near the screen centre rank first. The hero and the Golem are always full rate.
- A Knight and its horse count as one character and two skeletal meshes.
- A far troop still shows its team colour, its Section 3 shape, its walk, guard, attack and death, and it falls at the right moment. It loses flinches and blended turns.
- **Locomotion:** troops use a blend-space state machine with Section 10's speed matching. Motion matching, as the Game Animation Sample ships it, is tried on the hero only, and wider only if #107 shows the time for it.

**Shadows, Lumen and Nanite**

| | Low | Medium | High | Epic |
|---|---|---|---|---|
| Nanite | On for static meshes | On for static meshes | On | On |
| Trees | LOD meshes and impostors | Nanite foliage if #107 shows it fits, otherwise LOD meshes | Nanite foliage | Nanite foliage |
| Global illumination | Sky light, screen-space AO | Sky light, distance-field AO; **no Lumen** | Lumen, software tracing | Lumen, hardware ray tracing |
| Reflections | None | Screen-space | Lumen | Lumen, hardware ray tracing |
| Sun shadows | Cascaded, 2 cascades at 1024, to 80 m | Virtual Shadow Maps at half resolution (`r.Shadow.Virtual.ResolutionLodBiasDirectional` +1), low soft-shadow quality | Virtual Shadow Maps, default | Virtual Shadow Maps, high quality |
| Unit shadow casters | Hero and Golem; troops get blob discs | Every skeletal unit, using the next LOD down; far instances get blob discs | All | All |
| Foliage shadows | Trees only | Trees only | Trees and undergrowth | All, with contact shadows |
| Haze (Section 2) | Height fog | Height fog and smoke cards | Adds volumetric fog on a coarse grid | Volumetric fog |
| Post-processing | Grade, low-quality bloom | Grade, bloom, vignette | Adds menu blur | As High |

- **Medium runs without Lumen.** The key light is fixed for the whole match (Section 2), so the sky light's cool sky over warm earth already gives the Section 2 fill. The look has to hold on Medium, because that is where it is judged. If #107 shows 3 ms of GPU time and 400 MB of memory spare, Lumen at its lowest quality moves down to Medium.
- **Nanite stays on in every preset** for Structures, rocks, cliffs and props. Low saves triangles by coarsening the detail, not by switching to fallback meshes.
- **Wind:** foliage wind (world position offset) stops beyond 30 / 50 / 80 / 120 m, because moving foliage defeats shadow caching.
- **Effect lights** never cast shadows. At most 0 / 4 / 8 / 16 are lit at once.
- Motion blur, depth of field and lens flares are not budgeted. If the art director wants one, it comes out of the post-processing time.

**Effects, decals and remains**

| | Low | Medium | High | Epic |
|---|---|---|---|---|
| Live particles (embers / smoke cards / blood / sparks and dust) | 300 / 32 / 150 / 150 | 800 / 64 / 400 / 400 | 2,000 / 128 / 800 / 800 | 4,000 / 192 / 1,500 / 1,500 |
| Active Niagara systems | 60 | 120 | 200 | 300 |
| Translucent layers over any pixel | 3 | 4 | 6 | 8 |
| Bodies on the field (Section 10) | 60 | 150 | 300 | 400 |
| Blood stains and pools | 100 | 250 | 500 | 800 |
| Mud, scorch and trample decals | 50 | 150 | 300 | 500 |
| Spent arrows | 200 | 500 | 1,000 | 2,000 |
| Grass density (`grass.DensityScale`) | 0.4 | 0.7 | 1.0 | 1.0 |
| Grass draw distance | 40 m | 70 m | 100 m | 150 m |

- **Bodies:** when its death clip ends, a body becomes an instanced static mesh in its final pose, one batch per troop type and death variant. Darkening is per-instance data. It no longer counts as a skeletal mesh.
- **Over a cap, the oldest goes first, and it still sinks or fades.** A body over the cap sinks early into its stain; a stain over the cap fades over 2 s. Nothing pops (Section 10).
- **If decals go over budget,** stains are stamped into one ground texture that the Landscape material reads, at a fixed cost, instead of being drawn as separate decals. Trampled grass uses this from the start.
- **Selection Rings, Order Markers and health bars** are drawn as instanced batches, never as one decal or widget component per unit.
- Niagara systems are culled by significance through effect types. Spells, Order Markers and rings are never culled.
- Trees and rocks that mark unwalkable ground (Section 6) are never thinned by a preset. Only grass, undergrowth and small props are. No count of foliage instances is set yet; #107 reports it once the PCG rules exist.

**Pipeline**
- **Import:** scripted in editor Python, so an import can be repeated. No hand-clicked imports.
- **Texture compression:** done by the engine on import: BC7 for base colour with the team mask, BC5 for normals, BC7 or BC1 for ORM.
- **Nanite:** on for every static mesh over about 2k triangles. Skeletal meshes stay outside Nanite until #107 tests it.
- **Materials:** a small set of master materials (character, Structure, terrain, foliage, effects), with instances per asset.
- **Root motion:** never moves a unit, because the simulation's movement is authoritative. Clips play in place, and their root-motion speed is read only to set Section 10's speed matching.
- **Presets** are Unreal scalability groups in the Unreal repo's `DefaultScalability.ini`. Check the console-variable names above against the engine version in use.
- **Installed size:** no budget is set yet. Proposed: at most 4 GB for the vertical slice and 12 GB at parity, packed in chunks so that a patch is small.

### Trade-offs (2026-12-11 decisions restated for desktop, 2026-12-13)

Rows marked *Proposed* are new or changed because the browser limit behind the old decision is gone, and they wait for the user's approval. Rows marked *Approved 2026-12-13* were approved by the owner on that date.

| Conflict | Ideal | Constrained | Decision |
|---|---|---|---|
| Several hundred animated characters vs 60 fps | Full blended animation for all | Instanced or vertex-animated crowds | **Full blended animation as widely as the budget allows** (every unit on Epic), with a reduced update rate at distance, as decided on 2026-12-11. *Approved 2026-12-13:* far troops are vertex-animated on Low and Medium. #107 chooses the final technique (spec #80). |
| Bodies on the field vs memory and frame time | Persistent bodies | Static pose or decal | **The body fades into a ground decal** (Section 10 has the timing). Caps as in the effects table, oldest removed first. |
| Ember and magic glow | HDR bloom on every preset | Painted emissive glow | *Approved 2026-12-13:* **bloom on every preset**, at low quality on Low. It was High only in the browser. |
| Scanned and painted detail vs VRAM and installed size | 4096 textures everywhere | The 6 GB card | The per-asset sizes and memory table above. |
| Realistic proportions vs triangle budget | Full detail at every distance | The budgets above | LOD0 is for the zoom-in camera; default zoom draws LOD2. Section 5 already puts detail in textures. |
| Smoke and height fog vs overdraw | Stacked soft cards, volumetric fog | Few large cards plus height fog | Particle and layer caps above; smoke is thinner on Low, and volumetric fog is High and Epic only. |
| Unit shadows | All units cast shadows | Blob discs on Low | Shadow casters as in the table above. |
| Lumen vs 60 fps on the minimum spec | Lumen on every preset | Sky light and ambient occlusion | *Approved 2026-12-13:* **no Lumen on Medium or Low.** *Risk:* Medium looks flatter in shade than High. #107 shows whether Lumen can move down. |
| Dense forest vs frame time | Nanite foliage on every preset | LOD meshes and impostors | *Proposed:* as in the shadows table; #107 decides Medium. |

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
   - **Take:** how the kit is built: riveted brigandine plates, quilted gambeson seams, mail edging, kettle-hat brims, longbow staves with horn nocks, arrow quivers and bracers, matchlock serpentines (§5, §8).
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
| Foot troops | Idle with a weight shift every 4–7 s, walk, combat guard, turn in place. The archer carries the longbow upright at the side in the bow hand, stave vertical; the musketeer holds the musket diagonal. |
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
- **Longbow:** the loose lands on the shot event and takes 0.1 s: the bow hand rocks forward about 5° and the string hand carries back past the ear. Then the archer takes an arrow from the back quiver, nocks and draws with the whole back. Full draw is reached at least 0.2 s before the next shot and held, bow vertical. The bow is never drawn flat or sideways.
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
| Arrow trails | Thin bone streak, 0.1 s; spent arrows stay in the ground |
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

# Concept-frame prompts (Gemini)

These are look-prototype prompts derived from `design/art/art-bible.md`. Paste each one into Gemini as its own message. In Gemini, start each message with "Generate an image:" so it doesn't answer in text. If a result drifts, use the follow-up fixes at the end.

Rules from §9 of the bible:
- Never name existing games, studios or living artists.
- Never upload a reference image for Gemini to restyle.
- Frames are for direction only. They are never shipped as assets.

---

## 1. Battlefield from the RTS camera (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game, seen from a high three-quarter overhead camera looking down at about 55 degrees. A late-medieval battle in a dry, temperate borderland valley around the year 1500. Grounded and realistic, with realistic human proportions, painted over realistic materials, not cartoon, not toy-like.

The world is muted and earthy, every surface low in saturation: brown-grey loam ground, ash-grey stone, a rutted ochre dirt road running diagonally across the frame, moss-olive grass and scrub, dense dark olive woods at the edges. A warm, low late-afternoon sun from the lower left casts long shadows; shadows are cool ash-grey but never black. Thin smoke lies in the hollows, and two tall smoke columns lean with the wind, lit orange from below by small fires.

Two regiments clash on the road. They are soldiers in quilted gambesons, mail and kettle hats, carrying large round shields and short swords, with a few crossbowmen behind. One army wears vivid sky-blue tabards and shields bearing a white hawk with spread wings, trimmed in bone white. The other wears vivid crimson tabards and shields bearing a white wolf's head, trimmed in bone white. These team colours and the small orange fires and sparks are the only saturated colours in the whole image. Each soldier reads clearly as a separate figure against the ground. Several fallen soldiers lie dark and desaturated, with dark brown-red stains beneath them, and crossbow bolts are stuck in the dirt.

In the lower-left corner stands a grey stone and timber keep with slate roofs and corner towers, flying a sky-blue banner. In the upper-right distance are the half-buried ruins of an older empire: sandstone walls and a weathered bronze dome. No text, no interface, no logos.
```

## 2. Title screen key art (landscape, 16:9)

```
Generate an image: wide 16:9 painted key art for the title screen of a grounded medieval war game, with no text. Dusk on the eve of battle, seen from a low hill looking over a dark valley. The last sun is a deep, warm 2700-kelvin glow raking almost horizontally from the right, with high contrast. Below, a dark battlefield is scattered with campfires. A thick bank of smoke rolls across the middle distance, and glowing orange embers rise through it into a cool ash-grey sky.

In the foreground, seen from behind and in silhouette, a warlord in scarred plate armour with a heavy fur mantle and a wide cape stands with a great axe planted head-down beside him; a simple crowned helm is the only pale accent. Four tattered banners stand on the ridge around him: sky blue with a hawk, crimson with a wolf's head, amber gold with a rampant lion, and violet with a stag's head. They are the only saturated colours apart from the embers.

Mood: smouldering, hushed, vast, heavy. Painted over realistic materials, realistic proportions, not cartoon. Leave calm, dark space in the upper centre for a title. No text, no logos, no interface.
```

## 3. In-game HUD over the battlefield (landscape, 16:9)

```
Generate an image: wide 16:9 mockup of a real-time strategy game screen, desktop, 1920x1080. The top 78% shows a muted, earthy medieval battlefield from a high overhead camera: loam ground, an ochre dirt road, olive scrub, a warm low sun, thin smoke. Sky-blue and crimson soldiers fight on the road, and the selected blue soldiers have thin bone-white rings at their feet.

The bottom 22% is a heavy interface bar made of dark gunmetal steel panels, which have bevelled edges that catch the light, rivets, and 45-degree clipped corners, never rounded. On the left is a round minimap in a thick steel ring, showing muted terrain with small blue and red dots. In the centre is a painted portrait of a soldier in a kettle hat, set in a dark well, beside short stat lines in bone-white serif text on a near-black inset, with a green health bar. Above the portrait panel runs a dark oxblood red-leather header strip with stitched edges, and a small sky-blue jewel is set in its centre. On the right is a grid of 4 by 3 square ability slots in steel frames, each with a small painted icon (sword, shield, boot, flag) in a dark well, and a small bone-white hotkey letter in the corner of each slot.

Along the top runs a thin dark steel strip showing gold, wood and stone counts in bone-white serif numerals. Text never sits directly on the red leather. The interface is cool steel and dark red; the world is warm and muted. Crisp, readable, no glow effects, no rounded buttons, no mobile-game styling.
```

## 4. Footman character sheet (landscape, 16:9)

```
Generate an image: wide 16:9 character concept sheet on a plain warm-grey background for a grounded late-medieval infantry soldier from around 1500, with realistic proportions about seven heads tall. Three views side by side: front, three-quarter and back. To the right, a small top-down view showing how he reads from high above.

He wears a quilted off-white gambeson under a short mail shirt and a simple steel kettle hat with a wide brim, and carries a short arming sword. His large round wooden shield, slightly oversized, is painted vivid sky blue with a bone-white rim and a simple white hawk with spread wings. A sky-blue tabard with a bone-white trim band hangs over the mail. Everything else is muted and practical: browns, greys and dull steel.

He is weathered and gritty, mud-stained to the knee, with a dented helmet and soot on the gambeson. His stance is grounded and weighty, his face mostly shadowed by the hat brim. Painted over realistic materials with crisp edge wear and grime, not cartoon, not anime, not toy-like. In the top-down view, the round blue shield should be the dominant shape. Small swatch row below: sky blue #3FA9F5, bone #E8E2D4, loam #6B6150, steel #9AA3AD. No text other than the swatch hex codes.
```

---

## Follow-up fixes (send in the same Gemini chat)

| If you get | Send |
|---|---|
| Too bright or colourful | "Make the world much more muted and desaturated; keep only the team colours, fire and sparks saturated." |
| Cartoon or toy look | "More grounded and realistic: realistic proportions, painted realistic materials, no cartoon or stylised chunky shapes." |
| Units lost in the ground | "Make the soldiers stand out more from the ground: stronger team-colour tabards and shields, slightly lighter than the terrain." |
| Camera too low | "Raise the camera to a high overhead angle, looking down at about 55 degrees like a strategy game." |
| Text or logos appear | "Remove all text, letters and logos." |

Save the results to `design/art/concepts/` (for example `concept_battlefield_rts_01.png`), and they can be checked against the bible.

---

# Structure model sheets (D3, Tripo image-to-model)

These feed Tripo image-to-model, so each image shows one isolated object.
- **Camera:** one three-quarter view from about 30 degrees above, with the whole object in frame.
- **Background:** plain mid-grey with flat, shadowless light.
- **Excluded:** ground clutter, people, smoke, fire and text. Fire, smoke and rubble come from the game's own effects, and anything drawn here would become solid geometry.

Run a structure's intact prompt, then "Damaged stage" and "Critical stage" straight after it in the same chat, so the stages match. Generate with `--aspect-ratio 1:1`.

## 5. Keep structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval square stone keep: a heavy square tower of weathered grey ash stone with chamfered corners, four round corner towers slightly taller than the walls with crenellated tops and dark grey slate conical roofs, a timber-framed upper gallery, a heavy timber door with iron bands at the base, narrow arrow slits. A tall sky-blue banner with a bone-white trim band flies from a pole on the roof, and two short sky-blue cloth hangings drape over the wall above the door; these are the only saturated colours. The keep stands on a low square stone plinth that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 6. Gate closed structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval fortified gate: a long straight wall span of weathered grey ash stone, about five times as wide as it is tall, with a crenellated walkway on top, standing between two square stone towers with dark slate pyramid roofs at either end. In the middle of the span is a wide arched gateway closed by heavy timber double doors with iron bands. A sky-blue banner with a bone-white trim band hangs from the centre of the span above the doors; it is the only saturated colour. The whole gate stands on one flat stone footing that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 7. Gate open structure

```
Generate an image: the same fortified gate as in the first, undamaged gate image of this chat, fully intact with no damage at all, same camera, same materials and proportions, but the timber double doors are gone and the arched gateway is an open, empty passage you can see straight through. Everything else, including the two end towers and the sky-blue banner, is unchanged. Plain mid-grey background, flat shadowless studio lighting, nothing else in the image, no smoke, no fire, no people, no text.
```

## 8. Barracks structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval barracks: a long, low single-storey hall about three times as long as it is tall, with a weathered grey ash stone lower wall, a timber-framed upper wall with off-white plaster panels, and a steep dark grey slate roof with two stone chimneys. A wide timber door in the long side, with a weapon rack of spears beside it. A sky-blue cloth awning with a bone-white trim band over the door and a small sky-blue pennant on the roof ridge are the only saturated colours. The hall stands on a low flat stone footing that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 9. Workshop structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval siege workshop: a small open-sided timber workshop with a dark slate roof and a grey ash stone back wall, beside it a tall timber crane gantry with a treadwheel, a jib arm and a hanging iron hook, workbenches, stacked planks and barrels. A sky-blue cloth hanging with a bone-white trim band on the gantry is the only saturated colour. Everything stands on one flat packed-earth and stone footing that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 10. Gold mine structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval gold mine: a low outcrop of dark rock with a dark, timber-braced mine mouth in its face, above it a tall timber headframe with a pulley wheel and rope, a small ore cart on short rails leading out of the mouth with a few glints of gold ore in it, and a timber hut roofed with slate beside it. A sky-blue banner with a bone-white trim band on the headframe is the only saturated colour. Everything sits on one flat rocky footing that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 11. Forest camp structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval managed woodland camp: a small grove of five tall dark olive pine and oak trees on one side, neat stacks of cut logs, a chopping block with an axe, a sawhorse, and a small timber lumber shed with a slate roof. A sky-blue banner with a bone-white trim band on a pole by the shed is the only saturated colour. Everything stands on one flat patch of earth that is its own base. Grounded and realistic, stylised-realistic painted materials, muted moss-olive greens, no smoke, no fire, no people, no text.
```

## 12. Quarry structure

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval stone quarry: a block of pale grey rock cut into three stepped, square terraces, with cut stone blocks stacked at the bottom, a small timber lifting crane, a timber ramp and a ladder. A sky-blue banner with a bone-white trim band on a pole at the top terrace is the only saturated colour. Everything stands on one flat rocky footing that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 13. Damaged stage

```
Generate an image: exactly the same structure as in the previous image, same camera, same framing, same background and lighting, same proportions and materials, but now damaged in battle: cracks through the stonework, chipped and missing crenels and roof slates, scorched dark patches around openings, a few loose stones at the base, the banner torn. It is still standing and whole. No smoke, no fire, no people, no text.
```

## 14. Critical stage

```
Generate an image: exactly the same structure as in the previous image, same camera, same framing, same background and lighting, now badly wrecked: large breaches through the walls, part of the roof caved in with charred black timbers showing, a tower top broken off, heaps of fallen stone against the base, the banner hanging in shreds. It is still recognisably the same building and still mostly standing. No smoke, no flames, no people, no text.
```

## 15. Build site scaffolding

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A late-medieval construction site: a square of laid foundation stones one course high, a timber scaffolding frame lashed with rope on two sides, survey stakes joined by rope at the corners, a stack of cut stone blocks, planks and a wheelbarrow. A small sky-blue pennant on one stake is the only saturated colour. Everything stands on one flat packed-earth footing that is its own base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 16. Ruined domed tower

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. The ruin of a squat round tower from an older empire: weathered warm sandstone blocks with a band of carved ornament, the top crowned by a weathered green-bronze dome with ribs, part of the dome caved in, one side of the tower broken away to show the interior, moss creeping over the lower stones, half-buried rubble around its base. No banners, no team colours. It stands on its own rubble base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

## 17. Ruined wall segment

```
Generate an image: a single 3D game asset on a plain mid-grey background, flat shadowless studio lighting, three-quarter view from about 30 degrees above, the whole object in frame and centred, nothing else in the image. A broken segment of an ancient crenellated wall from an older empire: weathered warm sandstone blocks, about three times as long as it is tall, one end collapsed into a heap of fallen blocks, a weathered bronze fitting on the face, moss in the cracks, half-buried in dry earth. No banners, no team colours. It stands on its own rubble base. Grounded and realistic, stylised-realistic painted materials, no smoke, no fire, no people, no text.
```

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

---

# HUD portraits and icons (art bible §7)

These are direction sheets for the painted portraits and icons of the steel-and-red-leather HUD. Generate each at 16:9.
- **Team colour:** the art itself is neutral (steel, bone, undyed cloth, no heraldic beast). The HUD frame adds the team colour.
- **Saturation:** only a spell's white-cored glow, Ember in the Golem's seams and the one frame jewel are saturated.
- **Test:** shrink each result to 32 px in greyscale. Every well must still read as one clear silhouette.
- **Text:** only the labels and hotkey letters named in the prompt. If anything else appears, send the "Text or logos appear" fix above and name the labels to keep.

## 18. Unit portrait sheet (landscape, 16:9)

Eight painted portraits, one per Unit kind, in matching steel wells with neutral trim.

```
Generate an image: wide 16:9 concept sheet of eight painted portraits for the interface of a grounded late-medieval war game set around the year 1500. This is a concept sheet for art direction, not a game screenshot: a plain, flat, near-black charcoal background (#16181B) with eight identical square portrait wells in a tidy grid, four across and two down, evenly spaced with wide margins. Each well is a dark recess inside a bevelled gunmetal steel frame (dark steel #2B2F34 with a lighter worn edge #9AA3AD), with small rivets and 45-degree clipped corners, never rounded. Centred under each well is one short label in small engraved bone-white (#E8E2D4) Roman serif capitals. Top row, left to right: "HERO", "FOOTMAN", "ARCHER", "MUSKETEER". Bottom row, left to right: "KNIGHT", "KEEP", "IRON GOLEM", "GATE".

Each of the six figures is a head-and-shoulders bust turned three-quarters to the left, filling its well. Hero: a noble warlord of about fifty who holds himself upright with his chin level, with a full grey-flecked beard combed and cut square, a scar through his left brow and steady, commanding eyes. He wears a tall, open-faced war helm made by a master armourer, raised from a single piece of pale worn steel, with no visor and no nasal bar, its face opening wide and fully open; its fluted skull rises to a low keeled ridge running from front to back; a broad sculpted brow band, forged as part of the same steel and flush with the skull, runs around it, with its upper edge cut into a row of short, blunt, square teeth like a battlement, the tooth at the centre of the brow slightly taller; two hinged cheek plates hang at the sides of the face opening, each edged with a narrow line of dull aged brass; the helm is scratched and dented from long use. Nothing sits on top of the helm. His plate armour is finely made and fluted, with a narrow edging of dull aged brass, but scratched and dented from long use. A heavy dark fur mantle lies over a cloak of undyed grey wool and makes his shoulders very wide, and the cloak is closed at the breast by one large, plain round clasp of dull aged brass. The large head of a great axe rises behind his right shoulder, breaking the shoulder line. Footman: a tired, sturdy infantryman in a wide-brimmed steel kettle hat, mail over a quilted gambeson, the rim of a large round shield with a plain bone-white face and steel boss raised at his shoulder. Archer: a lean, watchful longbowman in a peaked hood and leather jerkin, no plate, holding a strung wooden longbow upright beside him so that its tall, gently curved stave rises vertically past his head along one side of the well, with the pale goose-feather fletchings of a quiver of arrows showing above his other shoulder. He has no crossbow. Musketeer: a soot-smudged soldier in a buff leather coat with a bandolier, a tall flat-topped hat, and the long barrel of a matchlock musket crossing the well diagonally. Knight: a rider in full plate of plain, undecorated steel with no brass trim anywhere, with the visor of a plain plumed helm raised to show his face, the plume bone white, and beside him the armoured head of his warhorse in an undyed bone-white cloth caparison. Iron Golem: a hunched construct of cracked iron and stone, wider than it is tall, with slab shoulders and a low, blunt, featureless head, vivid orange ember light (#FF7A1F) glowing only through the cracks in its seams.

The two buildings are portraits in the same wells. Keep: a square keep of weathered grey ash stone with four corner towers and dark slate roofs, seen from slightly above, a plain bone-white banner on top. Gate: a wall span between two square stone towers with a closed arched gateway of heavy timber doors banded in iron.

No team colours anywhere: all cloth is undyed bone linen and grey wool, all trim is steel and bone apart from the dull aged brass on the Hero, which is matte and worn and never bright or polished gold, no heraldry, no emblems. The whole sheet is muted and low in saturation; the ember light in the golem's seams is the only saturated colour. All eight share one light: a warm, low key light from the upper left, a cool ash-grey fill, shadows that are deep but never black. Each subject is lit and stands clear of a dark, desaturated, smoky background, so it reads as one clear silhouette even very small and in greyscale. Life-like faces with character and weariness, weathered and gritty: dents, soot, mud, edge wear. One consistent hand throughout, painted over realistic materials with visible brushwork, realistic proportions. Not cartoon, not anime, not toy-like, not a photograph, no saturated fantasy colours, no glow effects other than the golem's seams, no separate crown, no gold crown, no circlet on top of a helmet, no polished gold, no jewels, no crossbows, no modern objects, no watermark, no logos, no text other than the eight labels.
```

## 19. Ability icon sheet (landscape, 16:9)

The ten hero skill icons in branch order (Command, Warfare, Endurance, then the ultimate last), each showing what the skill does.

```
Generate an image: wide 16:9 concept sheet of ten painted ability icons for the interface of a grounded late-medieval war game set around the year 1500. This is a concept sheet for art direction, not a game screenshot: a plain, flat, near-black charcoal background (#16181B) with ten identical square icon wells in a tidy grid, five across and two down, centred and evenly spaced with wide margins. Each well is a dark recess inside a bevelled gunmetal steel frame (dark steel #2B2F34 with a lighter worn edge #9AA3AD), with small rivets and 45-degree clipped corners, never rounded. Centred under each well is one label in small engraved bone-white (#E8E2D4) Roman serif capitals.

Each icon is a painted miniature of one single object, large and centred, filling about three quarters of its well. Top row, five icons, left to right. "RALLY": a war banner of plain bone-white cloth on a tall pole, thrust forward and streaming hard in the wind, with a soft white glow along the cloth that fades to pale gold at its edge. "DISCIPLINE": three identical soldiers' heads and shoulders in steel kettle hats, standing shoulder to shoulder in a dead-straight rank, seen from the front. "COMMAND AURA": an empty helm standing alone, seen from the front, so that its dark, open face opening is plainly visible and not closed by any visor or plate: a tall, open-faced war helm made by a master armourer, raised from a single piece of pale worn steel, with no visor and no nasal bar, its face opening wide and fully open; its fluted skull rises to a low keeled ridge running from front to back; a broad sculpted brow band, forged as part of the same steel and flush with the skull, runs around it, with its upper edge cut into a row of short, blunt, square teeth like a battlement, the tooth at the centre of the brow slightly taller; two hinged cheek plates hang at the sides of the face opening, each edged with a narrow line of dull aged brass; the helm is scratched and dented from long use. Nothing sits on top of the helm. Behind it stands one thin bone-white ring standing behind it like a halo. "SWEEPING STRIKE": a great war axe caught mid-swing, trailing one wide horizontal crescent arc, white at its core and fading to pale orange at its edge. "MARTIAL TRAINING": a thick upright timber training post, deeply hacked and notched, with an axe buried in it at an angle.

Bottom row, five icons, left to right. "WAR CRY": a curved war horn bound in steel bands, raised and pointing up to the right, with three chevron-shaped blasts of sound leaving its mouth, white at the core and fading to pale rust red at the edge. "SECOND WIND": a clenched armoured fist raised upright, wrapped in a strip of linen bandage, with a soft white glow around it that fades to pale green at its edge. "RESILIENCE": a dented and scarred steel breastplate seen from the front, patched with a riveted plate. "STAND FAST": one large round shield with a plain bone-white face and a steel boss, planted upright in the earth, with broken arrows stuck in it, and a thin white glow along its rim that fades to pale blue. "COMMANDER'S RESOLVE", the last icon at the bottom right and the most striking of the ten: the whole standing figure of a noble warlord seen from the front, small in the well, upright with his chin level. He wears a tall, open-faced war helm made by a master armourer, raised from a single piece of pale worn steel, with no visor and no nasal bar, its face opening wide and fully open; its fluted skull rises to a low keeled ridge running from front to back; a broad sculpted brow band, forged as part of the same steel and flush with the skull, runs around it, with its upper edge cut into a row of short, blunt, square teeth like a battlement, the tooth at the centre of the brow slightly taller; two hinged cheek plates hang at the sides of the face opening, each edged with a narrow line of dull aged brass; the helm is scratched and dented from long use. Nothing sits on top of the helm. It is exactly the same helm as in the Command Aura icon. He also wears a heavy dark fur mantle over a wide cloak of undyed grey wool, closed at the breast by one round clasp of dull aged brass, the cloak flaring out so that his outline is a broad triangle, a great axe planted head-down in the earth beside him, and behind him a tall burst of straight white rays that reaches the edges of the well and fades to a faint cold lilac only at its tips, with one thin ring of white light spreading across the ground at his feet.

The objects are dull steel, bone-white cloth, brown leather and weathered wood, with a little dull aged brass on the helm's cheek plates and the cloak clasp that is matte and never bright gold, all muted and low in saturation, with no team colours and no heraldry. The only colour is the glow on six icons (Rally, Sweeping Strike, War Cry, Second Wind, Stand Fast, Commander's Resolve); each glow has a white core and only a faint tint at its edge, and the burst behind Commander's Resolve is the largest and brightest. The other four icons have no glow at all. All ten share one light: a warm, low key light from the upper left, a cool ash-grey fill, shadows that are deep but never black. Each subject is lit, and the background of every well is dark, desaturated and almost empty, so each icon reads as one clear, different silhouette when shrunk to a tiny thumbnail in greyscale. One consistent hand throughout, painted over realistic materials with visible brushwork, weathered and gritty. Not cartoon, not anime, not toy-like, not a photograph, not flat vector symbols, no glowing cyan, no saturated fantasy colours, no separate crown, no gold crown, no circlet on top of a helmet, no modern objects, no watermark, no logos, no text other than the ten labels.
```

## 20. Hero portrait close-up (landscape, 16:9)

One hero portrait at finished quality in its HUD frame, with two small reductions that prove it reads small.

```
Generate an image: wide 16:9 concept sheet showing one finished painted portrait for the interface of a grounded late-medieval war game set around the year 1500. This is a concept sheet for art direction, not a game screenshot, on a plain, flat, near-black charcoal background (#16181B).

Large in the centre-left, filling most of the height of the image, is a square portrait well in a heavy bevelled gunmetal steel frame (dark steel #2B2F34 with a lighter worn edge #9AA3AD), with rivets and 45-degree clipped corners, never rounded. The frame is set into a panel of dark oxblood red leather (#5E1E1A) with stitched edges, dark and matte, never bright red. One small faceted sky-blue jewel (#3FA9F5) is set in the centre of the steel frame's top edge; it is the only saturated colour in the image.

Inside the well is a head-and-shoulders bust, turned three-quarters to the left, of a noble warlord of about fifty who holds himself upright with his chin level, with a full grey-flecked beard combed and cut square, a scar through his left brow and steady, commanding eyes. He wears a tall, open-faced war helm made by a master armourer, raised from a single piece of pale worn steel, with no visor and no nasal bar, its face opening wide and fully open; its fluted skull rises to a low keeled ridge running from front to back; a broad sculpted brow band, forged as part of the same steel and flush with the skull, runs around it, with its upper edge cut into a row of short, blunt, square teeth like a battlement, the tooth at the centre of the brow slightly taller; two hinged cheek plates hang at the sides of the face opening, each edged with a narrow line of dull aged brass; the helm is scratched and dented from long use. Nothing sits on top of the helm. His plate armour is finely made and fluted, with a narrow edging of dull aged brass, but scratched and dented from long use. A heavy dark fur mantle lies over a cloak of undyed grey wool and makes his shoulders very wide, and the cloak is closed at the breast by one large, plain round clasp of dull aged brass. The large head of a great axe rises behind his right shoulder, breaking the shoulder line. He is stately but battle-worn: the brass is matte and aged, never bright or polished gold. A warm, low key light from the upper left models his face; a cool ash-grey fill lifts the shadow side; shadows are deep but never black. The background of the well is dark, desaturated smoke with a few faint grey ash flecks. Soot, mud, dents and edge wear on everything. No team colour on him, no heraldry, no emblem.

In the lower-right corner of the image, on the plain dark background, are two much smaller copies of exactly the same framed portrait, side by side: one about one eighth the height of the large portrait, labelled "64 PX" beneath it, and one about one sixteenth the height, labelled "32 PX" beneath it, both labels in small engraved bone-white (#E8E2D4) Roman serif capitals. Even at the smallest size the tall ridged helm, the wide fur shoulders and the axe head read as one clear silhouette.

Life-like and weighty, with real character in the face. Painted over realistic materials with visible brushwork, realistic proportions. Not cartoon, not anime, not toy-like, not a photograph, no saturated fantasy colours, no separate crown, no gold crown, no circlet on top of a helmet, no polished gold, no jewels, no glow effects, no rounded corners, no modern objects, no watermark, no logos, no text other than the two size labels.
```

## 21. Command card with icons (landscape, 16:9)

The icons in context: the HUD's command card with ready, cooldown, disabled and empty slots, and its hotkey letters.

```
Generate an image: wide 16:9 close-up mockup of one part of a desktop real-time strategy game interface: the command card in the lower-right corner of the screen, shown large so that it fills most of the image. The game is a grounded late-medieval war game set around the year 1500. Along the top edge of the image is a thin, out-of-focus strip of a muted, earthy battlefield seen from high above; everything else is interface.

The command card is a heavy panel of dark gunmetal steel (#2B2F34) with bevelled edges that catch the light (#9AA3AD), rivets, and 45-degree clipped corners, never rounded, with no spikes or ornament. It holds a grid of twelve square slots, four across and three down, evenly spaced. Each slot is a near-black well (#16181B) in its own bevelled steel frame. In the top-left corner of every slot is one small bone-white (#E8E2D4) serif capital letter on a tiny near-black tab. Top row, left to right: Q, W, E, R. Middle row: A, S, D, F. Bottom row: Z, X, C, V.

Each filled slot holds a painted miniature icon of one object, lit against a dark, desaturated background. Top row. Q: a bone-white war banner streaming forward on a pole, with a soft white-gold glow; this slot is ready, with a thin bright bone-white glint running along the inner edge of its frame. W: a great war axe trailing a wide crescent arc; this slot is on cooldown, with a dark translucent wedge like a clock hand's sweep covering about two thirds of the icon. E: a clenched armoured fist wrapped in a linen bandage with a soft white-green glow; ready, with the bone-white edge glint. R: a curved war horn with three chevron-shaped blasts of sound; on cooldown, with the dark wedge covering only about one quarter of the icon.

Middle row, the troop-training icons, each a small head-and-shoulders bust. A: a footman in a wide-brimmed steel kettle hat behind a large round bone-white shield; ready, with the edge glint. S: a hooded longbowman holding a strung wooden longbow upright beside him, its tall, gently curved stave rising vertically past his head, with the pale fletchings of a quiver of arrows showing above his other shoulder; ready, with the edge glint. D: a musketeer in a tall flat-topped hat with a long musket held diagonally; this slot is disabled, the whole icon darkened and drained to grey, with no glint. F: an armoured knight in a plumed helm beside his warhorse's head; disabled in the same way, dark and grey, with no glint.

Bottom row. Z: a large round shield planted in the earth with broken arrows stuck in it and a thin white-blue glow on its rim; ready, with the edge glint. X, C and V are empty wells, plain and near-black, showing only their letters.

The interface is cool steel and near-black; the icons are muted steel, bone-white cloth, leather and wood, with no team colours and no heraldry. The only colour is the faint tinted edge of the white glow on four icons. Painted over realistic materials, weathered and gritty, crisp and readable. Not cartoon, not anime, not toy-like, not a photograph, no glowing cyan, no saturated fantasy colours, no rounded buttons, no mobile-game styling, no red leather under any letter, no crossbows, no numbers, no tooltips, no cursor, no modern objects, no watermark, no logos, no text other than the twelve hotkey letters.
```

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

---

# Settled bases (art bible "Bases feel settled (2026-12-13)", proposed)

These are direction sheets for the owner to approve or change. They answer the feedback that a base should feel "more filled out and settled, while keeping the gritty aesthetic". Generate each at 16:9.
- **They are concept sheets, not Tripo inputs.** Each shows several objects, so none goes to image-to-model as it is. Once the direction is approved, each approved level is redrawn alone as a model sheet.
- **Light:** soft overcast for the sheets (23–30), so they work as modelling references. Only the overview (22) has dusk light.
- **Scale cue:** a plain dark-grey soldier silhouette 1.8 m tall stands beside each object. It is the only figure.
- **Team colour:** plain sky-blue cloth with a bone trim band and no emblem. Roofs, walls, canvas and props are never blue.
- **Levels sheets:** the three ground patches are the same size, because a Structure's footprint is fixed. A level makes the site fuller, taller and more permanent, never wider.
- **Words to avoid:** "crown", "king", "regal", "royal" and "castle" pull in crowns and fairy-tale towers. "Straw" and "golden" pull thatch towards yellow, which reads as Amber.
- **Test:** shrink each result to a quarter size in greyscale. The Structure's one tall feature, its level and its banner must still read.

## 22. Settled base overview (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game, seen from a high three-quarter overhead camera about 90 metres up, looking down at about 55 degrees. One whole fortified late-medieval settlement from around the year 1500 fills the frame: a military base that has been lived in for a few years, at true-to-life scale. Grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

At the back of the base stands the largest building, a square tower of weathered ash-grey stone about 20 metres tall with four corner turrets, a timber fighting gallery and split-timber shingle roofs. A tall timber palisade of sharpened logs, about twice the height of a man, encloses the base on its outer sides. Two gates pierce the palisade on the approaches, each a stone gate arch between two timber-topped towers with heavy timber doors standing open, and a rutted dirt road passes through each.

Inside the palisade, each building stands in its own fenced, worked yard, and no building stands alone on clean ground. A long, low timber-framed barracks hall on a stone sill, with a cook-house lean-to, spear racks, practice posts and a small cook fire in a stone ring. A smith's workshop shed with a timber jib crane, an anvil under an open lean-to, stacked timber and a charcoal store. Near a dark rock outcrop at the edge, a mine mouth braced with timber under a timber headframe with a pulley wheel, with a grey spoil heap beside it. At the woodland edge, a lumber camp with a roofed saw pit, squared stacks of logs and tree stumps. Beside a low rock face, a small quarry cut into two stepped terraces with stacked stone blocks.

Trodden mud paths, darker than the ground and marked with wheel ruts, run from every door to the yard of the stone tower and out through both gates. Small tidy clusters of clutter lean against the inside of the palisade and against the backs of the yards: unhitched carts, stacked crates and barrels, woodpiles, a few plain grey canvas tents, weapon racks. Everything is stacked square and in order. The middle of the base is open, bare, trampled ground, where one block of about twenty soldiers with round sky-blue shields stands in ranks; they are tiny next to the buildings. The roads and the gateways are completely clear.

The world is muted, earthy and low in saturation: brown-grey loam, ash-grey stone, weathered grey-brown timber, dark shingle, moss-olive temperate grass, mossy grey boulders, and pale-trunked aspen and hornbeam woodland beyond the palisade. It is dusk: a low, warm sun from the lower left casts long soft shadows that are cool grey and never black, and thin fog lies in the hollows and among the trees. One thin, straight thread of pale smoke rises from each building.

Allegiance is loud. A tall sky-blue banner with a bone-white trim band flies from the top of the stone tower and carries a white hawk with spread wings; one smaller plain sky-blue banner flies above each building and each gate; a short row of round sky-blue shields hangs on the wall beside the barracks door. This sky-blue cloth, the soldiers' shields and the few small orange cook fires are the only saturated colours in the image. No roof, wall, tent or cart is blue.

Gritty and worn: mud splashed up the walls, soot above the doors, patched roofs, moss on the shaded sides, puddles in the ruts. No civilians, no animals, no burning buildings, no text, no interface, no labels, no logos, no watermark.
```

## 23. Keep levels 1 and 3 (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Two versions of the same fortified stone tower stand side by side, the early one on the left and the fully grown one on the right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. Both are seen from the same close three-quarter view, about 30 degrees above, at exactly the same scale, with clear space between them. Each stands on its own square patch of trodden earth about 22 metres across, and the two patches are exactly the same size. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue.

Left, the early version: a squat, heavy, square tower of weathered ash-grey stone about 16 metres tall, wider at the base, with four low round corner turrets capped with split-timber shingles, narrow arrow slits, a heavy timber door banded with iron, and a timber outer stair. Timber store sheds lean against its base, with a stone well, a stack of barrels, a woodpile and a short run of wattle fence. One sky-blue banner with a bone-white trim band flies from a pole on the roof.

Right, the fully grown version of the same tower on the same patch: about 24 metres tall, with the four corner towers raised above the walls and roofed with dark slate cones, a timber fighting gallery around the top, a stone forebuilding in front of the door, and a waist-high stone yard wall with coping around the patch. The yard is fuller: more store sheds, stacked barrels and crates, an unhitched wagon, a spear rack, a cold fire pit in a stone ring. A larger sky-blue banner with a bone-white trim band flies from the roof, two sky-blue cloth hangings drape over the wall above the door, and a row of five round sky-blue shields hangs on the forebuilding wall.

The right version is taller, fuller and more permanent, but just as weathered: it is not cleaner or newer. Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, canvas, carts and crates are never blue. Everything else is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, undyed grey canvas. Gritty and lived-in but orderly: mud splashed up the walls, soot above the openings, a patched roof, paler replacement planks, moss on the shaded side, every stack squared and tidy. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not a fairy-tale tower, no saturated fantasy colours. No people other than the two scale silhouettes, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 24. Barracks levels sheet (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Three versions of the same army barracks stand side by side, growing from left to right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. All three are seen from the same three-quarter view, about 35 degrees above, at exactly the same scale, with clear space between them. Each stands on its own square patch of trodden earth about 19 metres across, and the three patches are exactly the same size: the site never gets wider from left to right, it gets fuller, taller and more permanent. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue. In all three the main building is a long, low hall, much longer than it is tall.

Left, the first version: a long, low hall built of earthfast timber posts and wattle panels under a grey-brown thatched roof, taking up less than half of its patch, with a row of four small grey canvas ridge tents beside it, one run of wattle fence, a spear rack, two timber practice posts and a cold fire pit in a stone ring. One small sky-blue pennon flies from a pole.

Middle, the second version: a long, low timber-framed hall on a stone sill with off-white plaster panels and a split-timber shingle roof, a cook-house lean-to on one end, a post-and-rail fence around the yard, more spear racks, benches, a woodpile and stacked barrels. One sky-blue banner flies from a pole taller than the roof.

Right, the third version: a long, low hall with an ash-grey stone lower wall, a timber-framed upper wall and a steep dark slate roof with two stone chimneys, filling most of its patch, with a waist-high stone wall around a drill yard, spear racks, practice posts, stacked crates and a woodpile. One sky-blue banner flies from a pole taller than the roof, two sky-blue cloth hangings flank the door, and a row of four round sky-blue shields hangs upright on the wall beside the door.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, canvas, carts and crates are never blue. Everything else is muted and low in saturation: ash-grey stone, weathered grey-brown timber, grey-brown thatch that is never yellow, dark slate, undyed grey canvas. All three are equally weathered; the right one is more permanent, not cleaner. Gritty and lived-in but orderly: mud splashed up the walls, soot above the openings, patched roofs, paler replacement planks, every stack squared and tidy. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not fairy-tale, no saturated fantasy colours. No people other than the three scale silhouettes, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 25. Workshop levels sheet (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Three versions of the same smith's and armourer's workshop stand side by side, growing from left to right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. All three are seen from the same three-quarter view, about 35 degrees above, at exactly the same scale, with clear space between them. Each stands on its own square patch of trodden earth about 17 metres across, and the three patches are exactly the same size: the site never gets wider from left to right, it gets fuller, taller and more permanent. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue. In all three the tallest thing is a timber lifting frame that stands well above the roof.

Left, the first version: an open timber lean-to under a plank roof sheltering a cold stone forge hearth and an anvil on a log, taking up less than half of its patch, with a simple hoist made of two tall lashed poles and a rope, a quench trough, a grindstone, a small stack of timber and one run of wattle fence. One small sky-blue pennon flies from the top of the hoist.

Middle, the second version: an enclosed timber-framed workshop shed on a stone sill with a split-timber shingle roof and a wide open front, a timber jib crane with a hanging iron hook beside it, a roofed charcoal store, workbenches, iron bar stock, stacked timber baulks, barrels and a post-and-rail fence. One sky-blue banner hangs from the crane.

Right, the third version: a forge-house with ash-grey stone walls, a dark slate roof and a broad stone chimney, filling most of its patch, and beside it a tall timber crane gantry with a large treadwheel, a jib arm and a hanging iron hook. In the yard are workbenches, a part-built timber frame, iron bar stock, stacked baulks, barrels and crates, inside a waist-high stone wall. One sky-blue banner hangs from the gantry, two sky-blue cloth hangings flank the door, and a row of three round sky-blue shields hangs upright on the wall.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, canvas, carts and crates are never blue. Everything else is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, black charcoal, dull iron. All three are equally weathered; the right one is more permanent, not cleaner. Gritty and lived-in but orderly: mud splashed up the walls, heavy soot above the forge openings, patched roofs, paler replacement planks, every stack squared and tidy. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not fairy-tale, no saturated fantasy colours. No people other than the three scale silhouettes, no animals, no flames, no glowing metal, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 26. Gold mine levels sheet (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Three versions of the same small mine stand side by side, growing from left to right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. All three are seen from the same three-quarter view, about 35 degrees above, at exactly the same scale, with clear space between them. Each stands on its own patch of trodden earth about 20 metres wide and 24 metres deep, and the three patches are exactly the same size: the site never gets wider from left to right, it gets fuller, taller and more permanent. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue. In all three, a low outcrop of dark rock at the back of the patch has a black mine mouth in its face.

Left, the first version: the mine mouth is a low tunnel braced with rough timber props, with a hand-cranked timber windlass and rope in front of it, a few ore baskets, a stack of pit props, a small grey spoil heap of broken rock, a grey canvas shelter and one run of wattle fence. One small sky-blue pennon flies from a pole.

Middle, the second version: above the mine mouth stands a timber headframe with a pulley wheel and rope, a small ore cart sits on plank rails leading out of the mouth, and beside it is a timber sorting shed with a split-timber shingle roof. The spoil heap is twice as large, with stacked pit props, ore baskets, barrels and a post-and-rail fence. One sky-blue banner flies from the top of the headframe.

Right, the third version: the mine mouth has a squared portal of ash-grey stone, and above it stands a taller, heavily braced timber headframe with a large pulley wheel. There are two ore carts on plank rails, a long timber washing trough, a stone-walled store with a dark slate roof and a large spoil heap held back by a low stone wall, filling most of the patch. One sky-blue banner flies from the top of the headframe, two sky-blue cloth hangings hang on the store, and a row of three round sky-blue shields hangs upright on its wall.

The ore is dull, dark rock with only a few tiny pale flecks; there is no bright gold, no glitter and no yellow anywhere. Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, canvas, carts and crates are never blue. Everything else is muted and low in saturation: dark grey rock, ash-grey stone, weathered grey-brown timber, dark slate, undyed grey canvas. All three are equally weathered; the right one is more permanent, not cleaner. Gritty and worked but orderly: mud, rock dust, patched roofs, paler replacement timbers, every stack squared and tidy. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not fairy-tale, no saturated fantasy colours. No people other than the three scale silhouettes, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 27. Lumber camp levels sheet (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Three versions of the same woodcutters' camp stand side by side, growing from left to right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. All three are seen from the same three-quarter view, about 35 degrees above, at exactly the same scale, with clear space between them. Each stands on its own square patch of trodden earth about 17 metres across, littered with bark and wood chips, and the three patches are exactly the same size: the site never gets wider from left to right, it gets fuller, taller and more permanent. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue. There are no standing trees anywhere in the image, only cut stumps: the woodland is added separately.

Left, the first version: a felling camp taking up less than half of its patch, with a grey canvas lean-to shelter on poles, a sawhorse, a chopping block with an axe in it, one pile of rough logs, four tree stumps and one run of wattle fence. One small sky-blue pennon flies from a pole.

Middle, the second version: a saw pit under an open timber roof of split-timber shingles, with a log lying across it and a long two-handled saw, two squared stacks of logs with pale cut ends, a timber log sledge, a woodpile of split firewood, stumps and a post-and-rail fence. One sky-blue banner flies from a pole taller than the roof.

Right, the third version: a long timber-framed saw hall on an ash-grey stone sill with a dark slate roof and open sides, filling most of its patch, with tall squared stacks of logs, neat stacks of sawn planks drying on spacers, an unhitched four-wheeled timber wagon loaded with logs, a woodpile and a waist-high stone wall along two sides. One sky-blue banner flies from a pole taller than the roof, two sky-blue cloth hangings hang on the hall, and a row of three round sky-blue shields hangs upright on its end wall.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, canvas, carts and crates are never blue. Everything else is muted and low in saturation: weathered grey-brown timber, pale fresh-cut wood ends, ash-grey stone, dark slate, undyed grey canvas, no green leaves. All three are equally weathered; the right one is more permanent, not cleaner. Gritty and worked but orderly: mud, bark litter, patched roofs, paler replacement planks, every stack squared and tidy. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not fairy-tale, no saturated fantasy colours. No people other than the three scale silhouettes, no animals, no standing trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 28. Quarry levels sheet (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Three versions of the same small stone quarry stand side by side, growing from left to right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. All three are seen from the same three-quarter view, about 35 degrees above, at exactly the same scale, with clear space between them. Each stands on its own patch of trodden earth about 14 metres wide and 16 metres deep, and the three patches are exactly the same size: the site never gets wider from left to right, it gets deeper cut, fuller and more permanent. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue. In all three, a block of pale grey rock at the back of the patch is cut into square, stepped terraces with flat tops and vertical faces.

Left, the first version: the rock is cut into one single square step. In front of it are a timber stone sledge, iron levers and wedges, a few rough-cut blocks, a small heap of rubble, a grey canvas shelter on poles and one run of wattle fence. One small sky-blue pennon flies from a pole.

Middle, the second version: the rock is cut into two stepped terraces. A simple hoist of two tall lashed poles with a rope stands on the lower terrace, a timber ladder joins the steps, and squared stone blocks are stacked in rows beside a larger rubble heap, a tool shed with a split-timber shingle roof and a post-and-rail fence. One sky-blue banner flies from a pole on the upper terrace.

Right, the third version: the rock is cut into three stepped terraces. A timber crane with a large treadwheel and a jib arm stands on the middle terrace, a timber ramp runs down to the ground, and there are tall, neat stacks of squared blocks, a stone sledge, a mason's lodge with ash-grey stone walls and a dark slate roof, and a large rubble heap held back by a low stone wall, filling most of the patch. One sky-blue banner flies from a pole on the top terrace, two sky-blue cloth hangings hang on the lodge, and a row of three round sky-blue shields hangs upright on its wall.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, canvas, carts and crates are never blue. Everything else is muted and low in saturation: pale grey cut rock, ash-grey stone, weathered grey-brown timber, dark slate, undyed grey canvas. All three are equally weathered; the right one is more permanent, not cleaner. Gritty and worked but orderly: mud, pale stone dust, tool marks on the cut faces, patched roofs, every stack squared and tidy. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not fairy-tale, no saturated fantasy colours. No people other than the three scale silhouettes, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 29. Gate and tower levels sheet (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Three versions of the same fortified gate stand side by side, growing from left to right, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. All three are seen from the same three-quarter view, about 35 degrees above, from the inner side, at exactly the same scale, with clear space between them. All three are exactly the same width, and the gateway opening is the same width in each, wide enough for six soldiers abreast: the gate never gets wider from left to right, it gets taller, heavier and more permanent. In each, the gate is a wall span between two towers, the heavy timber doors stand closed, and a rutted mud track runs through the gateway. A short length of wall continues past each tower and is cut off cleanly at the edge. Beside each version stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue.

Left, the first version: a timber gate in a palisade of sharpened logs about twice the height of a man, with plank doors on a heavy timber frame, between two open timber lookout platforms on four posts each, with ladders and plank roofs. One small sky-blue pennon flies from one platform.

Middle, the second version: a gate arch of ash-grey stone with iron-banded timber doors, between two square towers that are stone below and timber above, with split-timber shingle roofs; the wall on either side is still a palisade of sharpened logs. One sky-blue banner hangs above the doors.

Right, the third version: a full wall span of ash-grey stone with a walkway and square battlements along its top, an arched gateway with heavy iron-banded timber doors, between two square stone towers with dark slate pyramid roofs; the wall on either side is stone. One large sky-blue banner hangs above the doors, one sky-blue banner flies from each tower, and a row of five round sky-blue shields hangs upright along the wall top.

In all three, on the inner side and well clear of the gateway, stand one unlit iron brazier and one spear rack against the foot of a tower. The ground in front of and through the gateway is completely empty. Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls and doors are never blue. Everything else is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. All three are equally weathered; the right one is more permanent, not cleaner. Gritty: mud splashed up the lower walls, soot stains, paler replacement logs and planks, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a base, not fairy-tale, no saturated fantasy colours. No people other than the three scale silhouettes, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

## 30. Base dressing prop kit (landscape, 16:9)

```
Generate an image: wide 16:9 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference and not a game screenshot. Sixteen separate camp and fortification props are laid out in a tidy grid, eight across and two down, evenly spaced and not touching, on a plain, flat, pale grey-brown ground plane under soft, even, overcast daylight with only faint contact shadows, against a plain light grey backdrop. Every prop is seen from the same three-quarter view, about 35 degrees above, and all are at exactly one shared true-to-life scale. At the left end of each row stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue.

Top row, left to right: a two-wheeled timber handcart, empty, resting on its shafts; a four-wheeled timber wagon with no animals harnessed, loaded with sacks; a squared stack of six wooden crates; a tight cluster of five barrels, one lying on its side on chocks; a neat pile of grey-brown grain sacks; a timber rack holding eight spears upright; a timber board on two posts with four round shields hung upright on it in a row, their faces plain sky blue with bone-white rims; a small ridge tent of undyed grey canvas with guy ropes and pegs, its flaps closed.

Bottom row, left to right: a lean-to shelter of undyed grey canvas on four poles with a bench under it; a woodpile of split firewood stacked square between two posts; a cold fire pit in a ring of stones with charred logs and an iron pot hanging from a timber tripod; an unlit iron brazier on three legs; a banner pole about six metres tall with a braced foot, flying a long plain sky-blue banner with a bone-white trim band; a straight length of palisade about four metres long, made of sharpened logs about twice the height of a man, bound with a rail; a single heavier palisade post with a braced foot, for corners and ends; a length of woven wattle fence about waist high and three metres long.

Sky-blue (#3FA9F5) with bone-white trim appears only on the one banner and the four hung shields, plain with no emblem; it is the only saturated colour, and no cart, crate, barrel, canvas or timber is blue. Everything else is muted and low in saturation: weathered grey-brown timber, dull iron, undyed grey canvas, grey-brown sacking, with nothing yellow. Used and gritty but sound: mud on the wheels and lower edges, soot on the fire pit and brazier, worn rope, chipped edges, patched canvas. Nothing is broken, toppled or scattered. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not fairy-tale, no saturated fantasy colours. No people other than the two scale silhouettes, no animals, no flames, no embers, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos.
```

### Follow-up fixes for the settled-base sheets (same chat)

| If you get | Send |
|---|---|
| The right-hand level is wider than the others | "Keep all three ground patches exactly the same size. The third version fills its patch more and is taller, but is no wider." |
| The right-hand level is clean or new | "Make the third version as weathered, muddy and sooty as the first. It is more permanent, not cleaner." |
| Yellow or golden thatch or sacks | "Make the thatch and sacking weathered grey-brown, with no yellow anywhere." |
| Blue roofs, walls or tents | "Only the banners, cloth hangings and hung shields are sky blue. Roofs, walls, canvas, carts and crates are muted greys and browns." |
| Mess: toppled stacks, scattered clutter | "Keep all the clutter but put it in order: stacks squared, props lined up against walls and fences, nothing toppled." |
| A building on a raised slab or base | "Remove the raised base. The buildings stand directly on flat trodden earth at ground level." |
| Workers, animals or extra soldiers | "Remove every person and animal except the plain dark-grey scale silhouettes." |
| A crown, a fairy-tale tower or spires | "Make it a plain, heavy, practical military building with no ornament and no spires." |
| Lit fires or smoke on a sheet | "Make every fire pit and brazier cold and unlit, with no flames, glow or smoke." |

# The full base and the gate at each level (owner decisions 2026-12-14)

The owner asked for accurate pictures of the whole base and of the gate at each level before any more models are made. These six frames replace frame 22, which showed two gates in the base wall; the slice Map has one gate per base, out at the river ford.
- **Reference images, in this order:** `art-src/raw/plan-default-t0.png` (from `pnpm art:plan default --territory 0`), then `art-src/raw/concept-gate-and-tower-levels-sheet.png`. Frame 32 takes both (`--reference <plan>,<gate sheet>`) and is made first; frames 31 and 33 take those two and then the finished frame 32, so all three share one layout; frames 34 to 36 take the gate sheet only. Add `--new-chat --name <id>`.
- **Decisions shown:** level 1 is timber (no thatch, no tents as housing); the outer wall and the gate have three looks that follow the level; the wall materials are a proposal for the owner to approve.
- **These are approval frames, not Tripo inputs.**

## 31. Full base level 1 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game. One whole fortified late-medieval military settlement from around the year 1500 and the river crossing that guards its only approach, at true-to-life scale, grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

The first reference image is a to-scale plan of this place seen from straight above; the whole plan is 200 metres across. Follow its layout exactly: the positions, sizes and spacing of everything must match it. Its flat colours are a key and must not appear in the painting. Sand colour is open walkable ground: a square yard 130 metres across, with a broad strip of ground 60 metres wide leaving its upper right corner and running diagonally to the river. Dark grey is higher rough ground that nobody can cross. Pale blue is a shallow river ford and dark blue is deep river water. Red is the main stone tower in the middle of the yard. Orange, to the right of the tower, is the barracks. Purple, above the tower, is the smith's workshop. Green, upper left, is the lumber camp. Yellow, lower left, is the mine. Light grey, lower right, is the quarry. The short bright yellow bar in the ford is the one and only gate. Ignore the brown strips.

Camera: a high three-quarter overhead view from about 110 metres up, above the far bank of the river beyond the gate (the plan's upper right corner), looking back along the approach toward the yard at about 50 degrees down. The gate and the ford are in the foreground at the bottom of the frame, the approach runs up the middle, and the whole square yard with all six buildings fills the upper two thirds. Nothing is cropped. The third reference image is a finished painting of this same place at its second level: keep exactly its camera, composition, wall line, the open corner between two towers, the long open approach and the position of the gate out at the river, well apart from the settlement wall. Change only the materials, the wall, the gate and the buildings to the level described here.

This is the settlement at its first level: newly founded, all timber, rough but orderly.

The outer wall: a palisade of sharpened upright logs about 3.5 metres tall runs around all four sides of the square yard along its edge, with an open timber watch platform on four posts at each corner. The wall is unbroken except at the upper right corner, where it stops on both sides to leave the 60 metre wide approach completely open. There is no gate in this wall. The other three sides and all the other corners are solid, with no opening, door, gap or road of any kind: the only way out of the yard is this one open corner, which faces the camera, and the only road is the one from it down to the ford.

The gate: far down the approach, standing in the shallow water in the middle of the ford with water on both sides of it, is a timber gate exactly like the left-hand one in the second reference image: plank doors on a heavy timber frame between two open timber lookout platforms. A palisade of sharpened logs runs from each side of it across the shallows to the river banks, so the crossing is closed. The doors stand closed.

The buildings, each on its own plot of packed earth and each exactly where the plan puts it. Centre: a squat, heavy, square tower of weathered ash-grey stone about 16 metres tall with four low corner turrets capped with timber shingles and a timber outer stair; it is the tallest thing in the picture. Right of it: a long, low barracks hall of earthfast timber posts and rough-sawn planks under a weathered plank roof, with a spear rack and practice posts. Above it: an open timber lean-to forge with a hoist of two lashed poles. Upper left: a lumber camp with a plank shelter, a sawhorse and one log pile among stumps. Lower left: a dark rock outcrop with a timber-propped mine mouth and a hand windlass. Lower right: a pale rock face cut into one square step, with a stone sledge. Each plot has one short run of timber rail fence. Each building takes up less than half of its plot.

Trodden mud paths, darker than the ground, run from each building's door to the stone tower, and one rutted track runs from the tower out through the open corner, down the middle of the approach and through the gate. The middle of the yard is open, bare, trampled ground where one block of about twenty soldiers with round sky-blue shields stands in ranks; they are tiny next to the buildings. A few small tidy stacks of crates, barrels and firewood lean against the inside of the palisade. The approach, the track and the gateway are completely clear.

Around it: moss-olive temperate grass, mossy grey boulders and pale-trunked aspen and hornbeam woodland on the higher ground outside the wall; a slow dark river with reedy banks. The world is muted, earthy and low in saturation: brown-grey loam, ash-grey stone, weathered grey-brown timber. Soft overcast late-afternoon light, shadows cool grey and never black, thin mist over the river.

Allegiance is loud: one tall plain sky-blue banner with a bone-white trim band flies from the top of the stone tower, one small sky-blue pennon flies above each building and one above the gate. This sky-blue cloth and the soldiers' shields are the only saturated colours. No roof, wall or door is blue. Gritty and worn: mud splashed up the walls, soot above the doors, patched roofs. No thatch, no tents, no civilians, no animals, no fire, no glowing forge, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 32. Full base level 2 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game. One whole fortified late-medieval military settlement from around the year 1500 and the river crossing that guards its only approach, at true-to-life scale, grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

The first reference image is a to-scale plan of this place seen from straight above; the whole plan is 200 metres across. Follow its layout exactly: the positions, sizes and spacing of everything must match it. Its flat colours are a key and must not appear in the painting. Sand colour is open walkable ground: a square yard 130 metres across, with a broad strip of ground 60 metres wide leaving its upper right corner and running diagonally to the river. Dark grey is higher rough ground that nobody can cross. Pale blue is a shallow river ford and dark blue is deep river water. Red is the main stone tower in the middle of the yard. Orange, to the right of the tower, is the barracks. Purple, above the tower, is the smith's workshop. Green, upper left, is the lumber camp. Yellow, lower left, is the mine. Light grey, lower right, is the quarry. The short bright yellow bar in the ford is the one and only gate. Ignore the brown strips.

Camera: a high three-quarter overhead view from about 110 metres up, above the far bank of the river beyond the gate (the plan's upper right corner), looking back along the approach toward the yard at about 50 degrees down. The gate and the ford are in the foreground at the bottom of the frame, the approach runs up the middle, and the whole square yard with all six buildings fills the upper two thirds. Nothing is cropped.

This is the settlement at its second level: properly built, timber-framed on stone footings, lived in for a few years.

The outer wall: a palisade of heavy sharpened logs raised on a waist-high dry-stone footing, about 4.5 metres tall in all, runs around all four sides of the square yard along its edge, with a timber wall-walk behind it and a roofed timber watch tower with a shingle roof at each corner. The wall is unbroken except at the upper right corner, where it ends in two roofed timber towers that leave the 60 metre wide approach completely open. There is no gate in this wall. The other three sides and all the other corners are solid, with no opening, door, gap or road of any kind: the only way out of the yard is this one open corner, which faces the camera, and the only road is the one from it down to the ford.

The gate: far down the approach, standing in the shallow water in the middle of the ford with water on both sides of it, is a gate exactly like the middle one in the second reference image: an ash-grey stone gate arch with iron-banded timber doors between two square towers that are stone below and timber above, with shingle roofs. A palisade on a stone footing runs from each side of it across the shallows to the river banks, so the crossing is closed. The doors stand closed.

The buildings, each in its own fenced yard and each exactly where the plan puts it. Centre: a square tower of weathered ash-grey stone about 20 metres tall with four corner turrets, a timber fighting gallery around the top and a stone forebuilding at the door; it is the tallest thing in the picture. Right of it: a long, low timber-framed barracks hall on a stone sill with off-white plaster panels, a shingle roof and a cook-house lean-to, with spear racks and practice posts. Above it: an enclosed timber-framed smith's shed with a timber jib crane and a charcoal store. Upper left: a lumber camp with a roofed saw pit, squared log stacks and stumps. Lower left: a dark rock outcrop with a mine mouth under a timber headframe with a pulley wheel, and a grey spoil heap. Lower right: a pale rock face cut into two stepped terraces with a pole hoist and stacked stone blocks. Each yard has a post-and-rail fence on every side but the door. Each building takes up about half of its plot.

Trodden mud paths, darker than the ground and marked with wheel ruts, run from each building's door to the stone tower, and one rutted road runs from the tower out through the open corner, down the middle of the approach and through the gate. The middle of the yard is open, bare, trampled ground where one block of about twenty soldiers with round sky-blue shields stands in ranks; they are tiny next to the buildings. Small tidy clusters of unhitched carts, stacked crates, barrels and woodpiles lean against the inside of the wall. The approach, the road and the gateway are completely clear.

Around it: moss-olive temperate grass, mossy grey boulders and pale-trunked aspen and hornbeam woodland on the higher ground outside the wall; a slow dark river with reedy banks. The world is muted, earthy and low in saturation: brown-grey loam, ash-grey stone, weathered grey-brown timber, dark shingle, off-white plaster. Soft overcast late-afternoon light, shadows cool grey and never black, thin mist over the river.

Allegiance is loud: one tall plain sky-blue banner with a bone-white trim band flies from the top of the stone tower, one sky-blue banner flies above each building, and one hangs above the gate doors. This sky-blue cloth and the soldiers' shields are the only saturated colours. No roof, wall or door is blue. Gritty and worn: mud splashed up the walls, soot above the doors, patched roofs, moss on the shaded sides. No thatch, no tents, no civilians, no animals, no fire, no glowing forge, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 33. Full base level 3 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game. One whole fortified late-medieval military settlement from around the year 1500 and the river crossing that guards its only approach, at true-to-life scale, grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

The first reference image is a to-scale plan of this place seen from straight above; the whole plan is 200 metres across. Follow its layout exactly: the positions, sizes and spacing of everything must match it. Its flat colours are a key and must not appear in the painting. Sand colour is open walkable ground: a square yard 130 metres across, with a broad strip of ground 60 metres wide leaving its upper right corner and running diagonally to the river. Dark grey is higher rough ground that nobody can cross. Pale blue is a shallow river ford and dark blue is deep river water. Red is the main stone tower in the middle of the yard. Orange, to the right of the tower, is the barracks. Purple, above the tower, is the smith's workshop. Green, upper left, is the lumber camp. Yellow, lower left, is the mine. Light grey, lower right, is the quarry. The short bright yellow bar in the ford is the one and only gate. Ignore the brown strips.

Camera: a high three-quarter overhead view from about 110 metres up, above the far bank of the river beyond the gate (the plan's upper right corner), looking back along the approach toward the yard at about 50 degrees down. The gate and the ford are in the foreground at the bottom of the frame, the approach runs up the middle, and the whole square yard with all six buildings fills the upper two thirds. Nothing is cropped. The third reference image is a finished painting of this same place at its second level: keep exactly its camera, composition, wall line, the open corner between two towers, the long open approach and the position of the gate out at the river, well apart from the settlement wall. Change only the materials, the wall, the gate and the buildings to the level described here.

This is the settlement at its third and highest level: fortified in stone and slate, permanent, and just as weathered as before.

The outer wall: a curtain wall of ash-grey stone about 6 metres tall with a walkway and square battlements along its top runs around all four sides of the square yard along its edge, with a square stone tower under a dark slate pyramid roof at each corner. The wall is unbroken except at the upper right corner, where it ends in two such stone towers that leave the 60 metre wide approach completely open. There is no gate in this wall. The other three sides and all the other corners are solid, with no opening, door, gap or road of any kind: the only way out of the yard is this one open corner, which faces the camera, and the only road is the one from it down to the ford.

The gate: far down the approach, standing in the shallow water in the middle of the ford with water on both sides of it, is a gate exactly like the right-hand one in the second reference image: a full stone wall span with battlements and an arched gateway with heavy iron-banded timber doors, between two square stone towers with dark slate pyramid roofs. A battlemented stone wall runs from each side of it across the shallows to the river banks, so the crossing is closed. The doors stand closed.

The buildings, each in its own walled yard and each exactly where the plan puts it. Centre: a square tower of weathered ash-grey stone about 24 metres tall, its four corner towers raised above the walls and roofed with dark slate cones, with a timber fighting gallery, a stone forebuilding and a low walled inner yard; it is the tallest thing in the picture by far. Right of it: a long, low barracks hall with a stone lower wall, a timber-framed upper wall and a steep dark slate roof with two stone chimneys, beside a walled drill yard. Above it: a stone forge-house with a slate roof and a broad chimney, beside a tall timber crane gantry with a treadwheel. Upper left: a long timber-framed saw hall on a stone sill with a slate roof, tall squared log stacks and stacks of sawn planks. Lower left: a dark rock outcrop with a stone-faced mine portal under a tall braced timber headframe, ore carts on plank rails and a large spoil heap. Lower right: a pale rock face cut into three stepped terraces with a treadwheel crane, a stone mason's lodge and neat stacks of squared blocks. Each yard has a waist-high stone wall with coping on every side but the door. Each building fills most of its plot.

Trodden mud paths, darker than the ground and marked with wheel ruts, run from each building's door to the stone tower, and one rutted road runs from the tower out through the open corner, down the middle of the approach and through the gate. The middle of the yard is open, bare, trampled ground where one block of about twenty soldiers with round sky-blue shields stands in ranks; they are tiny next to the buildings. Tidy clusters of unhitched wagons, stacked crates, barrels, spear racks and woodpiles lean against the inside of the wall. The approach, the road and the gateway are completely clear.

Around it: moss-olive temperate grass, mossy grey boulders and pale-trunked aspen and hornbeam woodland on the higher ground outside the wall; a slow dark river with reedy banks. The world is muted, earthy and low in saturation: brown-grey loam, ash-grey stone, weathered grey-brown timber, dark slate. Soft overcast late-afternoon light, shadows cool grey and never black, thin mist over the river.

Allegiance is loud: one very tall plain sky-blue banner with a bone-white trim band flies from the top of the stone tower, one sky-blue banner flies above each building and from each gate tower, sky-blue cloth hangings flank the main doors, and a row of round sky-blue shields hangs along the gate's wall top. This sky-blue cloth and the soldiers' shields are the only saturated colours. No roof, wall or door is blue. Gritty and worn, not clean or new: mud splashed up the walls, soot above the doors, patched roofs, moss on the shaded sides. No thatch, no tents, no spires, no civilians, no animals, no fire, no glowing forge, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 34. Gate at the ford level 1 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game, a close three-quarter view from about 25 metres up and 40 metres away, looking down at about 35 degrees at a fortified gate that closes a river crossing, seen from the outer, enemy side. Late-medieval, around the year 1500, true-to-life scale, grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

A slow, dark river about 40 metres wide crosses the frame from left to right. In the middle it is a shallow gravel ford, ankle deep, with a rutted track entering the water in the foreground and leaving it on the far side. Standing in the shallows in the middle of the ford is the gate, exactly like the left-hand gate in the reference image and at the same proportions: plank doors on a heavy timber frame, wide enough for six soldiers abreast, between two open timber lookout platforms on four posts each with ladders and plank roofs. From each side of it a palisade of sharpened upright logs about 3.5 metres tall runs across the shallows on driven timber piles to the river bank and a little way along it, so the whole crossing is closed. The doors are shut. Beside the gate stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue.

Behind the gate the track climbs a broad open grass approach toward a distant palisaded settlement with a square stone tower, small and hazy, about 120 metres away. One small plain sky-blue pennon with a bone-white trim band flies from one platform; it is the only saturated colour. Moss-olive grass, reeds on the banks, mossy grey boulders, pale-trunked aspen woodland on rising ground either side. Muted, earthy, low in saturation: weathered grey-brown timber, brown-grey mud, dark water. Soft overcast light, shadows cool grey and never black, thin mist on the water. Gritty: mud and waterline stains on the piles, paler replacement logs, moss on the shaded side. The ground and water in front of the gate are completely empty. No bridge, no people other than the one silhouette, no animals, no boats, no fire, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 35. Gate at the ford level 2 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game, a close three-quarter view from about 25 metres up and 40 metres away, looking down at about 35 degrees at a fortified gate that closes a river crossing, seen from the outer, enemy side. Late-medieval, around the year 1500, true-to-life scale, grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

A slow, dark river about 40 metres wide crosses the frame from left to right. In the middle it is a shallow gravel ford, ankle deep, with a rutted road entering the water in the foreground and leaving it on the far side. Standing in the shallows in the middle of the ford is the gate, exactly like the middle gate in the reference image and at the same proportions: an ash-grey stone gate arch with iron-banded timber doors, wide enough for six soldiers abreast, between two square towers that are stone below and timber above, with split-timber shingle roofs. From each side of it a palisade of heavy sharpened logs on a low dry-stone footing, about 4.5 metres tall, runs across the shallows to the river bank and a little way along it, so the whole crossing is closed. The doors are shut. Beside the gate stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue.

Behind the gate the road climbs a broad open grass approach toward a distant walled settlement with a square stone tower, small and hazy, about 120 metres away. One plain sky-blue banner with a bone-white trim band hangs above the doors; it is the only saturated colour. Moss-olive grass, reeds on the banks, mossy grey boulders, pale-trunked aspen woodland on rising ground either side. Muted, earthy, low in saturation: ash-grey stone, weathered grey-brown timber, dark shingle, brown-grey mud, dark water. Soft overcast light, shadows cool grey and never black, thin mist on the water. Gritty: waterline stains on the stone, mud splashed up the walls, paler replacement logs, moss on the shaded side. The ground and water in front of the gate are completely empty. No bridge, no people other than the one silhouette, no animals, no boats, no fire, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 36. Gate at the ford level 3 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game, a close three-quarter view from about 25 metres up and 40 metres away, looking down at about 35 degrees at a fortified gate that closes a river crossing, seen from the outer, enemy side. Late-medieval, around the year 1500, true-to-life scale, grounded and realistic, painted over realistic materials, not cartoon, not toy-like, not a diorama.

A slow, dark river about 40 metres wide crosses the frame from left to right. In the middle it is a shallow gravel ford, ankle deep, with a rutted road entering the water in the foreground and leaving it on the far side. Standing in the shallows in the middle of the ford is the gate, exactly like the right-hand gate in the reference image and at the same proportions: a full wall span of ash-grey stone with a walkway and square battlements, an arched gateway with heavy iron-banded timber doors wide enough for six soldiers abreast, between two square stone towers with dark slate pyramid roofs. From each side of it a battlemented stone wall about 6 metres tall runs across the shallows on low stone piers to the river bank and a little way along it, so the whole crossing is closed. The doors are shut. Beside the gate stands one plain, flat, dark-grey silhouette of a soldier 1.8 metres tall as a height cue.

Behind the gate the road climbs a broad open grass approach toward a distant stone-walled settlement with a tall square stone tower, small and hazy, about 120 metres away. One large plain sky-blue banner with a bone-white trim band hangs above the doors, one flies from each tower, and a row of five round sky-blue shields hangs along the wall top; this cloth is the only saturated colour. Moss-olive grass, reeds on the banks, mossy grey boulders, pale-trunked aspen woodland on rising ground either side. Muted, earthy, low in saturation: ash-grey stone, dark slate, weathered timber, brown-grey mud, dark water. Soft overcast light, shadows cool grey and never black, thin mist on the water. Gritty and worn, not clean or new: waterline stains and moss on the stone, soot stains, mud splashed up the walls. The ground and water in front of the gate are completely empty. No bridge, no spires, no people other than the one silhouette, no animals, no boats, no fire, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```
| Labels or numbers | "Remove all text, letters, numbers and arrows." |

# Level repaints of the full base (owner, 2026-12-14: "for each upgrade the buildings themselves should also get an upgrade")

Frames 31 and 33 kept the level 2 buildings. These two repaint frame 32 with every building at the right level. References, in this order: the finished frame 32, then the Keep, Barracks, Workshop, Gold mine and Lumber camp level sheets (frames 23 to 27). Add `--new-chat --name <id>`.

## 37. Full base level 1 repaint (landscape, 16:9)

```
Generate an image: repaint the first reference image. It is a finished concept painting of a fortified late-medieval military settlement at its second level of development. Paint exactly the same place from exactly the same camera, with the same terrain, river, woodland, roads, light and painting style, and with every building, the wall and the gate standing in exactly the same position and at the same size on the ground. Change one thing only: rebuild every structure as its FIRST, earliest level, so the whole place reads at a glance as newly founded, smaller, lower and rougher, all in timber.

The other reference images are design sheets, each showing one building at several levels growing from left to right. Use the LEFT-hand version of each as the design, with two changes: every roof is weathered plank or rough timber shingle and never thatch, and there are no tents.

Every building must visibly change from the first reference image:
- The central stone tower becomes the squat early tower from the left of its sheet: about 16 metres tall, clearly lower than in the first reference image, four low corner turrets with timber shingle caps, a timber outer stair, no fighting gallery and no stone forebuilding.
- The barracks becomes a long, low hall of earthfast timber posts and rough-sawn planks under a plank roof: no plaster panels, no stone sill, no cook-house.
- The smith's workshop becomes an open timber lean-to over a forge hearth and anvil, with a hoist of two lashed poles: no enclosed shed, no jib crane.
- The mine becomes a bare timber-propped tunnel mouth in the rock with a hand windlass: no headframe.
- The lumber camp becomes a plank shelter, a sawhorse and one log pile among stumps: no roofed saw pit.
- The quarry becomes one single cut step in the rock with a stone sledge: no hoist, no terraces.
- Each plot has only one short run of timber rail fence, and each building takes up less than half of its plot.
- The outer wall becomes a plain palisade of sharpened upright logs about 3.5 metres tall with no stone footing and no wall-walk, with an open timber watch platform on four posts at each corner and each side of the open corner.
- The gate at the river becomes an all-timber gate: plank doors on a heavy timber frame between two open timber lookout platforms, with a plain log palisade running from it to the banks.

Team cloth is smaller: one small plain sky-blue pennon with a bone-white trim band on each building and on the gate, and one banner on the tower. Sky-blue cloth and the soldiers' shields are the only saturated colours. Keep the block of soldiers, the mud paths and the open ground as they are. Muted, earthy, gritty and worn. No thatch, no tents, no plaster, no stonework except the central tower, no civilians, no animals, no fire, no glowing forge, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 38. Full base level 3 repaint (landscape, 16:9)

```
Generate an image: repaint the first reference image. It is a finished concept painting of a fortified late-medieval military settlement at its second level of development. Paint exactly the same place from exactly the same camera, with the same terrain, river, woodland, roads, light and painting style, and with every building, the wall and the gate standing in exactly the same position and on the same plot. Change one thing only: rebuild every structure as its THIRD and highest level, so the whole place reads at a glance as a permanent fortress town in stone and dark slate: taller, heavier and fuller, but just as weathered and muddy, not clean or new.

The other reference images are design sheets, each showing one building at several levels growing from left to right. Use the RIGHT-hand version of each as the design.

Every building must visibly change from the first reference image:
- The central stone tower becomes the fully grown tower from the right of its sheet: about 24 metres tall, clearly taller than in the first reference image, its four corner towers raised above the walls and roofed with dark slate cones, a timber fighting gallery, a stone forebuilding and a low walled inner yard.
- The barracks becomes a long hall with an ash-grey stone lower wall, a timber-framed upper wall and a steep dark slate roof with two stone chimneys, beside a stone-walled drill yard.
- The smith's workshop becomes a stone forge-house with a slate roof and a broad stone chimney, beside a tall timber crane gantry with a large treadwheel.
- The mine gets a squared stone portal under a taller, heavily braced timber headframe, two ore carts on plank rails, a washing trough and a large spoil heap held by a low stone wall.
- The lumber camp becomes a long timber-framed saw hall on a stone sill with a slate roof, tall squared log stacks, stacks of sawn planks and a loaded timber wagon.
- The quarry is cut into three stepped terraces with a treadwheel crane, a stone mason's lodge with a slate roof and tall neat stacks of squared blocks.
- Every yard has a waist-high stone wall with coping on all sides but the door, and each building fills most of its plot.
- The outer wall becomes a curtain wall of ash-grey stone about 6 metres tall with a walkway and square battlements, with a square stone tower under a dark slate pyramid roof at each corner and each side of the open corner. It has no door, arch or opening anywhere except the one open corner.
- The gate at the river becomes a full stone gatehouse: a battlemented wall span with an arched gateway and heavy iron-banded doors between two square stone towers with slate pyramid roofs, with a battlemented stone wall running from it to the banks.

Team cloth is larger: a very tall plain sky-blue banner with a bone-white trim band on the central tower, a banner above each building and on each gate tower, sky-blue cloth hangings beside the main doors and a row of round sky-blue shields on the gate. Sky-blue cloth and the soldiers' shields are the only saturated colours; no roof, wall or door is blue. Keep the block of soldiers, the mud paths and the open ground as they are. Muted, earthy, gritty and worn. No thatch, no tents, no spires, no civilians, no animals, no fire, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

# Resource sites outside the walls (owner, 2026-12-14)

The owner asked for a realistic base: the mine, quarry and lumber mill stand outside the walls and blend into the country around the fort. Only the Keep, Barracks and Workshop are inside. This differs from the slice Map, which has all five Structure Sites inside the base square. References for frame 40, in this order: the finished frame 32 (style, wall and gate look), then the gate sheet (frame 29). Add `--new-chat --name <id>`.

## 40. Realistic base level 2 (landscape, 16:9)

```
Generate an image: wide 16:9 concept art for a real-time strategy game, a high three-quarter overhead view from about 110 metres up, looking down at about 50 degrees. A believable late-medieval frontier fort from around the year 1500 and the working country around it, at true-to-life scale. Grounded and realistic, as if painted from a real place: the fort sits where the ground suits it and the industries sit where their raw material is. Painted over realistic materials, not cartoon, not toy-like, not a diorama, not a neat game board.

Use the first reference image for the painting style, the palette, the light, the look of the wall and of the buildings, and the scale. Do not copy its layout: this is a new, more natural arrangement. The second reference image shows the gate design; use its middle version.

The fort stands on a low rise in the middle of the frame. Its wall is a palisade of heavy sharpened logs on a waist-high dry-stone footing, about 4.5 metres tall, with a timber wall-walk behind it and roofed timber watch towers with shingle roofs at its corners. The enclosure is compact, about 90 metres across, and roughly four-sided, but its line bends a little to follow the rise instead of being a perfect square. Inside the wall there are only three buildings, with open trampled mustering ground between them: in the middle a square tower of weathered ash-grey stone about 20 metres tall with four corner turrets, a timber fighting gallery and a stone forebuilding, the tallest thing in the picture; to one side a long, low timber-framed barracks hall on a stone sill with off-white plaster panels, a shingle roof and a fenced drill yard with practice posts and spear racks; to the other side an enclosed timber-framed smith's workshop with a timber jib crane and a charcoal store. One block of about twenty soldiers with round sky-blue shields stands in ranks on the open ground; they are tiny next to the buildings. The wall has a single opening on the side facing the river, flanked by two roofed timber towers.

Three working sites stand OUTSIDE the wall, each 60 to 120 metres from it, each set into the landscape where it belongs, and each joined to the fort's opening by its own rutted cart track:
- The mine: at the foot of a dark, craggy rock hillside on the left, a timber-propped tunnel mouth under a timber headframe with a pulley wheel, an ore cart on plank rails, a small sorting shed and a grey spoil heap spilling down the slope.
- The quarry: on the right, a pale stone cliff face cut into two stepped terraces, with a pole hoist, a ladder, neat rows of squared blocks, a rubble heap and a small tool shed.
- The lumber mill: at the back, at the edge of the woodland, in a clearing of fresh stumps where the tree line has been cut back, a roofed saw pit, squared stacks of logs with pale cut ends, a log sledge and a woodpile.
Each working site has only a simple post-and-rail fence, no defensive wall, and one small sky-blue banner on a pole.

In the foreground a slow dark river crosses the frame. A rutted road runs from the fort's opening down a long open grass approach to a shallow gravel ford. Standing at the ford is the gate, like the middle one in the second reference image: an ash-grey stone gate arch with iron-banded timber doors between two square towers that are stone below and timber above, with a palisade on a stone footing running from each side of it to the river banks. The doors are shut.

The country around is natural and uneven: moss-olive temperate grass with worn patches, mossy grey boulders, rock outcrops, gentle slopes, hedged scraps of rough pasture, pale-trunked aspen and hornbeam woodland that thins toward the fort where it has been felled, and cart tracks that curve with the ground instead of running straight. Small tidy stacks of crates, barrels and firewood lean against the inside of the wall.

Muted, earthy and low in saturation: brown-grey loam, ash-grey stone, weathered grey-brown timber, dark shingle, off-white plaster. Soft overcast late-afternoon light, shadows cool grey and never black, thin mist over the river. One tall plain sky-blue banner with a bone-white trim band flies from the stone tower, one sky-blue banner above each building and one above the gate doors; this cloth and the soldiers' shields are the only saturated colours, and no roof, wall or door is blue. Gritty and worn: mud splashed up the walls, soot above the doors, patched roofs, moss on the shaded sides. No thatch, no tents, no civilians, no animals, no fire, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

Frames 41 and 42 repaint the finished frame 40 at levels 1 and 3. References, in this order: the finished frame 40, then the Keep, Barracks, Workshop, Gold mine and Lumber camp level sheets (frames 23 to 27).

## 41. Realistic base level 1 (landscape, 16:9)

```
Generate an image: repaint the first reference image. It is a finished concept painting of a late-medieval frontier fort with a mine, a quarry and a lumber mill outside its wall, at its second level of development. Paint exactly the same place from exactly the same camera, with the same terrain, rock hillside, cliff, woodland, river, cart tracks, light and painting style, and with every building, the wall and the gate in exactly the same position. Change one thing only: rebuild every structure as its FIRST, earliest level, so the whole place reads at a glance as newly founded: smaller, lower, rougher and all in timber.

The other reference images are design sheets, each showing one building at several levels growing from left to right. Use the LEFT-hand version of each, with two changes: every roof is weathered plank or rough timber shingle and never thatch, and there are no tents.

Every structure must visibly change from the first reference image:
- The stone tower becomes a squat early tower about 16 metres tall, clearly lower, with four low corner turrets under timber shingle caps and a timber outer stair: no fighting gallery, no stone forebuilding.
- The barracks becomes a long, low hall of earthfast timber posts and rough-sawn planks under a plank roof: no plaster panels, no stone sill.
- The smith's workshop becomes an open timber lean-to over a forge hearth and anvil with a hoist of two lashed poles: no enclosed building, no crane.
- The mine becomes a bare timber-propped tunnel mouth in the rock with a hand windlass and a small spoil heap: no headframe, no rails, no shed.
- The quarry becomes one single shallow cut step in the cliff with a stone sledge and a few rough blocks: no hoist, no terraces, no shed.
- The lumber mill becomes a felling camp: a plank shelter, a sawhorse and one log pile among fresh stumps: no roofed saw pit.
- The fort wall becomes a plain palisade of sharpened upright logs about 3.5 metres tall with no stone footing and no wall-walk, with open timber watch platforms on four posts instead of roofed towers.
- The gate at the river becomes all timber: plank doors on a heavy timber frame between two open timber lookout platforms, with a plain log palisade either side.

Team cloth is smaller: one small plain sky-blue pennon with a bone-white trim band at each building, each working site and the gate, and one banner on the tower. Sky-blue cloth and the soldiers' shields are the only saturated colours. Keep the soldiers, the tracks and the open ground as they are. Muted, earthy, gritty and worn. No thatch, no tents, no plaster, no stonework except the tower, no civilians, no animals, no fire, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```

## 42. Realistic base level 3 (landscape, 16:9)

```
Generate an image: repaint the first reference image. It is a finished concept painting of a late-medieval frontier fort with a mine, a quarry and a lumber mill outside its wall, at its second level of development. Paint exactly the same place from exactly the same camera, with the same terrain, rock hillside, cliff, woodland, river, cart tracks, light and painting style, and with every building, the wall and the gate in exactly the same position, and no new buildings added anywhere. Change one thing only: rebuild every structure as its THIRD and highest level, so the whole place reads at a glance as a permanent stronghold in ash-grey stone and dark slate: taller, heavier and fuller, but just as weathered and muddy, not clean or new.

The other reference images are design sheets, each showing one building at several levels growing from left to right. Use the RIGHT-hand version of each.

Every structure must visibly change from the first reference image:
- The stone tower becomes about 24 metres tall, clearly taller, its four corner towers raised above the walls and roofed with dark slate cones, with a timber fighting gallery, a stone forebuilding and a low walled inner yard.
- The barracks loses its plaster panels and becomes a long hall with a full stone lower storey, a dark timber upper wall, a steep dark slate roof and two stone chimneys, with a stone-walled drill yard.
- The smith's workshop becomes a stone forge-house with a slate roof and a broad stone chimney, beside a tall timber crane gantry with a large treadwheel.
- The mine gets a squared portal of dressed stone, a headframe twice as tall and heavily braced with a large pulley wheel, two ore carts on plank rails, a long washing trough, a stone store with a slate roof and a much larger spoil heap held by a low stone wall.
- The quarry is cut into three clear stepped terraces with a timber treadwheel crane, a timber ramp, a stone mason's lodge with a slate roof and tall neat stacks of squared blocks.
- The lumber mill becomes a long timber-framed saw hall on a stone sill with a slate roof and open sides, with tall squared log stacks, stacks of pale sawn planks and a loaded timber wagon.
- The fort wall becomes a curtain wall of ash-grey stone about 6 metres tall with a walkway and square battlements, and square stone towers with dark slate pyramid roofs in place of the timber towers. It has no opening except the one it already has.
- The gate at the river becomes a full stone gatehouse: a battlemented span with an arched gateway and iron-banded doors between two square stone towers with slate pyramid roofs, with a battlemented stone wall either side.
- The three working sites keep simple fences and gain low stone yard walls; they still have no defensive wall.

Team cloth is larger: a very tall plain sky-blue banner with a bone-white trim band on the tower, a banner at each building, each working site and each gate tower, cloth hangings beside the main doors and a row of round sky-blue shields on the gatehouse. Sky-blue cloth and the soldiers' shields are the only saturated colours; no roof, wall or door is blue. Keep the soldiers, the tracks and the open ground as they are. Muted, earthy, gritty and worn. No thatch, no tents, no spires, no civilians, no animals, no fire, no smoke, no text, no labels, no numbers, no arrows, no interface, no logos, no watermark.
```


# Model sheets for the realistic base (owner approved the design and up to 5 USD of models, 2026-12-14)

One object per image, square, with no scale figure, so each can go straight to Tripo image-to-model. Level 1 is timber. Reference for the wall and tower sheets: the gate sheet (frame 29). Reference for each building sheet: that building's levels sheet (frames 23 to 28). Add `--aspect-ratio 1:1 --new-chat --name <id>`.

## 43. Wall segment level 1 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One straight length of palisade wall about 12 metres long and 3.5 metres tall: sharpened upright logs set side by side, bound by two horizontal timber rails on the inner side, with three slanted timber bracing props on the inner side. Both ends are cut off clean, square and vertical so that lengths can be joined end to end. It is seen from the inner side. No tower, no gate, no platform.

There is no flag, banner or cloth of any kind, and nothing blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 44. Wall segment level 2 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One straight length of defensive wall about 12 metres long and 4.5 metres tall: a palisade of heavy sharpened upright logs standing on a waist-high dry-stone footing, with a timber wall-walk on posts along the inner side and a plank handrail. Both ends are cut off clean, square and vertical so that lengths can be joined end to end. It is seen from the inner side. No tower, no gate, no roof.

There is no flag, banner or cloth of any kind, and nothing blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 45. Wall segment level 3 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One straight length of curtain wall about 12 metres long, 6 metres tall and 2 metres thick, of weathered ash-grey stone, with a walkway along its top behind square battlements and one shallow buttress on the outer face. Both ends are cut off clean, square and vertical so that lengths can be joined end to end. No tower, no gate, no roof.

There is no flag, banner or cloth of any kind, and nothing blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 46. Wall tower level 1 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One open timber watch platform about 7 metres tall: a plank floor with a waist-high plank parapet, carried on four stout braced posts, with a ladder up one side and a simple plank roof on four slimmer posts. One small sky-blue pennon flies from a pole at one corner.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 47. Wall tower level 2 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One square watch tower about 9 metres tall: a lower half of dry-stone masonry, an upper half that is an enclosed timber gallery with open lookout openings on all four sides, and a pyramid roof of split-timber shingles. A small plank door at the foot. One sky-blue banner hangs from the gallery.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 48. Wall tower level 3 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One square stone tower about 11 metres tall of weathered ash-grey stone, with narrow arrow slits, square battlements around the top and a dark slate pyramid roof rising behind them. A small iron-banded door at the foot. One sky-blue banner flies from the roof and one hangs down the outer face.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 49. Barracks level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One army barracks at its first level: a long, low hall, much longer than it is tall, built of earthfast timber posts and rough-sawn plank walls under a weathered plank roof, with a plank door in the long side. Beside it are a spear rack, two timber practice posts, a bench, a cold fire pit in a stone ring and one short run of timber rail fence. It stands on its own flat patch of packed earth about 19 metres wide and 20 metres deep with an irregular edge, at ground level with no raised slab, and takes up less than half of that patch. One small sky-blue pennon flies from a pole.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 50. Workshop level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One smith's workshop at its first level: an open timber lean-to under a plank roof sheltering a cold stone forge hearth and an anvil on a log, with a simple hoist made of two tall lashed poles and a rope standing well above the roof, a quench trough, a grindstone, a small stack of timber and one short run of timber rail fence. It stands on its own flat patch of packed earth about 17 metres wide and 17 metres deep with an irregular edge, at ground level with no raised slab, and takes up less than half of that patch. One small sky-blue pennon flies from the top of the hoist.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 51. Gold mine level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One small mine at its first level: a low outcrop of dark rock with a black tunnel mouth in its face, braced with rough timber props, with a hand-cranked timber windlass and rope in front of it, a few ore baskets, a stack of pit props, a small grey spoil heap of broken rock, a small plank shelter and one short run of timber rail fence. The ore is dull dark rock with no bright gold and nothing yellow. It stands on its own flat patch of packed earth about 20 metres wide and 24 metres deep with an irregular edge, at ground level with no raised slab, and takes up less than half of that patch. One small sky-blue pennon flies from a pole.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 52. Quarry level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One small stone quarry at its first level: a block of pale grey rock cut into one single square step with a flat top and a vertical face, and in front of it a timber stone sledge, iron levers and wedges, a few rough-cut blocks, a small heap of rubble, a small plank shelter on posts and one short run of timber rail fence. It stands on its own flat patch of packed earth about 14 metres wide and 16 metres deep with an irregular edge, at ground level with no raised slab, and takes up less than half of that patch. One small sky-blue pennon flies from a pole.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 53. Lumber camp level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One woodcutters' camp at its first level: a small open plank shelter on posts, a sawhorse, a chopping block with an axe in it, one pile of rough logs with pale cut ends, four tree stumps and one short run of timber rail fence, on ground littered with bark and wood chips. There are no standing trees. It stands on its own flat patch of packed earth about 17 metres wide and 17 metres deep with an irregular edge, at ground level with no raised slab, and takes up less than half of that patch. One small sky-blue pennon flies from a pole.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 54. Keep level 2 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One fortified stone tower at its second level, the stage between the two towers in the reference image: a heavy square tower of weathered ash-grey stone about 20 metres tall, wider at the base, with four round corner turrets capped with split-timber shingles, a covered timber fighting gallery projecting around the top, narrow arrow slits, and a stone forebuilding with a heavy iron-banded door at its foot. Against its base are timber store sheds, a stone well, stacked barrels and crates, a woodpile and a timber rail fence around part of the yard. It stands on its own flat patch of packed earth about 22 metres across with an irregular edge, at ground level with no raised slab. One sky-blue banner flies from a pole on the roof and one sky-blue cloth hanging drapes above the door.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 55. Building site level 0 model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One unbuilt building site, a staked-out plot where nothing has been raised yet: a rectangular plot of trampled bare earth about 16 metres across, marked out at its corners and edges by rough timber stakes joined with a taut cord, with a low rubble-and-timber footing line just begun along one side. On it stand a half-built timber frame of four tall posts and two cross-beams (no walls and no roof), a lashed timber scaffold with a ladder against the frame, a stack of sawn lumber on bearers, a pile of rough-cut grey stone blocks, a small heap of sand and a timber trestle with a mallet. It is flat and open with nothing over about 5 metres tall, so that it could stand on any building's plot. One small sky-blue pennant flies from a tall stake at one corner.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 56. Keep level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from a three-quarter view about 35 degrees above. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One timber keep at its first level, the stage below the stone tower in the reference image: a motte-and-bailey style timber hall-keep, a tall square tower of heavy squared oak logs and plank, about 16 metres tall including its roof, raised on a low earth-and-timber plinth, with a projecting upper storey and a covered timber fighting gallery around the top under a steep weathered plank-shingle roof, a few narrow slits for windows, a timber stair up to a heavy plank door with iron bands, and a timber forebuilding with a lean-to roof against its base. Round it are stacked barrels and crates, a woodpile, a small timber well-head and a short run of timber rail fence around part of the yard. There is no stone in the walls (only a stone footing course at the ground) and no turrets. It stands on its own flat patch of packed earth about 22 metres across with an irregular edge, at ground level with no raised slab. One sky-blue banner flies from a pole on the roof and one sky-blue cloth hangs above the door.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 57. Icon sheet A commands (square, 1:1)

```
Generate an image: one square 1:1 sheet holding a strict grid of 4 columns by 4 rows of equal square cells, separated by a clear gap of plain near-black, for a set of painted command icons for a grounded late-medieval war game. Each cell holds exactly one icon: one bold object, a painted miniature lit from the upper left and seen straight on, on a desaturated near-black vignette background (#16181B) that fills the whole cell. The object has a bold readable silhouette that still reads at 48 pixels and fills about 65 percent of the cell, centred, with safe padding. One consistent painting style in every cell. Muted palette only: ash stone, dull iron, weathered timber, bone-white (#E8E2D4), with one single brass (#C9A24A) or steel highlight per icon and no other saturated colour. No frame, no border, no bevel, no text, no letters, no numbers, no captions, no watermark. Bold arrows are allowed where described.

The sixteen icons in order, left to right, top to bottom:
1. Move: an iron-shod boot print with a bold bone-white arrow pointing up and to the right.
2. Stop: a raised steel gauntlet with an open palm facing the viewer.
3. Hold position: a heavy round shield with a brass boss planted upright in the ground.
4. Attack-move: one longsword angled forward with a bold bone-white arrow pointing the same way behind it.
5. Formation: a three by three block of nine small round shields seen from above in neat ranks.
6. Retreat: a bold bone-white U-turn arrow curling backwards, with a dropped spear beneath it.
7. Escort the hero: a regal steel helm with a brass crown rim between two upright spears.
8. Engagement stance: a steel gauntlet gripping a sword hilt, the blade half drawn from a leather scabbard.
9. Target priority: a round archery target with a single arrow stuck in the centre, brass rings.
10. Rejoin: three bone-white arrows converging inward on to a small war banner on a pole.
11. Ability: a four-pointed brass star with a white glowing core.
12. Panel: a closed leather-bound book with a brass clasp.
13. Upgrade structure: a smith's hammer with a bold bone-white upward arrow above it.
14. Upgrade keep: a small stone keep tower with a bold bone-white upward arrow above it.
15. Troop: an iron kettle helmet crossed with a pike.
16. Support: a wooden supply cart loaded with sacks and a barrel.
```

## 58. Icon sheet B card buttons (square, 1:1)

```
Generate an image: one square 1:1 sheet holding a strict grid of 4 columns by 4 rows of equal square cells, separated by a clear gap of plain near-black, for a set of painted icons for a grounded late-medieval war game. Each cell holds exactly one icon: one bold object, a painted miniature lit from the upper left and seen straight on, on a desaturated near-black vignette background (#16181B) that fills the whole cell. The object has a bold readable silhouette that still reads at 48 pixels and fills about 65 percent of the cell, centred, with safe padding. One consistent painting style in every cell. Muted palette only: ash stone, dull iron, weathered timber, bone-white (#E8E2D4), with one single brass (#C9A24A) or steel highlight per icon and no other saturated colour. No frame, no border, no bevel, no text, no letters, no numbers, no captions, no watermark. Bold arrows are allowed where described.

The sixteen icons in order, left to right, top to bottom:
1. Open the gate: a raised iron portcullis in a stone arch.
2. Territory regiment: a war banner on a pole planted on a small hill of earth.
3. Battle line: five small round shields side by side in one straight horizontal row, seen from the front.
4. Shield wall: a tight double rank of tall overlapping shields with spear tips poking up behind them.
5. Cavalry wedge: a V-shaped triangle of lance points and helmets, the apex pointing up.
6. Hero panel: a steel crown resting on a longsword laid across it.
7. Production panel: a canvas army tent with a small pennon on top.
8. Workshop panel: an iron anvil with a hammer lying on it.
9. Gate panel: a closed double timber gate with iron straps and a heavy bar across it.
10. Territory panel: a rolled parchment map with a brass flag pin stuck in it.
11. Upgrade keep: a keep tower with a bold bone-white upward arrow, and a new tier of battlements being added to its top.
12. Upgrade structure: a stack of cut stone blocks with a bold bone-white upward arrow above it.
13. Resupply: a leather quiver of arrows beside a sack of grain and a loaf of bread.
14. Siege: a timber trebuchet.
15. Neutral fallback: a plain faceted steel diamond with a brass rim.
16. Leave this cell completely empty, plain near-black.
```

## 59. Icon sheet C abilities and troops (square, 1:1)

```
Generate an image: one square 1:1 sheet holding a strict grid of 4 columns by 4 rows of equal square cells, separated by a clear gap of plain near-black, for a set of painted icons for a grounded late-medieval war game. Each cell holds exactly one icon: one bold object, a painted miniature lit from the upper left and seen straight on, on a desaturated near-black vignette background (#16181B) that fills the whole cell. The object has a bold readable silhouette that still reads at 48 pixels and fills about 65 percent of the cell, centred, with safe padding. One consistent painting style in every cell. Muted palette only: ash stone, dull iron, weathered timber, bone-white (#E8E2D4), with one single brass (#C9A24A) or steel highlight per icon and no other saturated colour. No frame, no border, no bevel, no text, no letters, no numbers, no captions, no watermark. The icons for active abilities (1, 4, 6, 7, 9, 10) carry a soft white glowing core; the others carry none.

The sixteen icons in order, left to right, top to bottom:
1. Rally: a tattered war banner on a pole streaming forward in wind, brass finial.
2. Discipline: a closed iron helmet with a brass buckled chin strap.
3. Command aura: a steel helm crowned by a brass laurel wreath with fine rays spreading outward.
4. Sweeping strike: a longsword with a wide curved bone-white slash arc sweeping around it.
5. Martial training: a longsword resting on a whetstone with a few small sparks.
6. War cry: a curved brass war horn with three bone-white chevron shock waves leaving its bell.
7. Second wind: a bone-white wind swirl curling around a small green herb sprig.
8. Resilience: a riveted iron breastplate with a brass rim.
9. Stand fast: a large kite shield planted in the ground with a glowing steel edge.
10. Commander's resolve: a radiant white starburst behind a crossed sword and steel crown.
11. Footman: a short sword and a round shield.
12. Archer: a longbow with one nocked arrow.
13. Musketeer: a long matchlock musket with a smouldering match cord.
14. Knight: a steel great helm with a short plume and a couched lance behind it.
15. Leave this cell completely empty, plain near-black.
16. Leave this cell completely empty, plain near-black.
```

## 60. Icon sheet D structures (square, 1:1)

```
Generate an image: one square 1:1 sheet holding a strict grid of 3 columns by 2 rows of equal square cells, separated by a clear gap of plain near-black, for a set of painted structure emblems for a grounded late-medieval war game. Each cell holds exactly one emblem: one small building or site in three-quarter view from slightly above, a painted miniature lit from the upper left, on a desaturated near-black vignette background (#16181B) that fills the whole cell. A bold readable silhouette that still reads at 48 pixels, filling about 70 percent of the cell, centred, with safe padding. One consistent painting style in every cell. Muted palette only: ash stone, weathered grey-brown timber, dull iron, bone-white (#E8E2D4), with one single brass (#C9A24A) highlight and no other saturated colour. No banners or flags, no people, no frame, no border, no text, no letters, no numbers, no captions, no watermark.

The six cells in order, left to right, top to bottom:
1. Barracks: a long timber hall with a steep shingle roof and a weapon rack at its door.
2. Workshop: a timber smithy with a stone chimney, an anvil and a grindstone in front.
3. Gold mine: a dark rock outcrop with a timber-braced tunnel mouth, a windlass and a few ore baskets, a small glint of brass.
4. Lumber camp: a plank shelter with a pile of rough logs and a chopping block with an axe.
5. Quarry: a stepped block of pale grey rock with a sledge, iron levers and rough-cut blocks.
6. Leave this cell completely empty, plain near-black.
```

## 61. Icon sheet E resources (square, 1:1)

```
Generate an image: one square 1:1 sheet holding a strict grid of 4 columns by 2 rows of equal square cells, for a set of simple, clean painted resource icons for a grounded late-medieval war game, each on a perfectly flat solid pure magenta background (#FF00FF) with no gradient, no shadow on the background and no vignette. Each cell holds exactly one object, painted, lit from the upper left, with a bold clear silhouette that reads at 32 pixels, filling about 70 percent of the cell, centred, with a thin dark outline around the object so its edge is crisp against the magenta. Muted palette; the object itself never uses magenta or pink. No frame, no border, no text, no letters, no numbers, no captions, no watermark.

The eight cells in order, left to right, top to bottom:
1. Gold: a stack of three thick brass-gold coins (#C9A24A), plain with no marking.
2. Wood: two short rough logs with pale cut ends, bundled.
3. Ore: a lump of dark grey rock with a few steel-blue metallic veins.
4. Experience: a single bone-white open-ended scroll with a brass seal.
5. Mana: a small round glass flask holding a glowing blue liquid (#5A78D6).
6. Income: a small brass-bound coin purse with one coin falling into it.
7. Clock: a round brass-framed pocket hourglass, simple, with bone-white sand.
8. Leave this cell completely empty, plain magenta.
```

## 62. Portrait sheet A hero footman archer musketeer (square, 1:1)

```
Generate an image: one square 1:1 sheet of a strict grid of 2 columns by 2 rows of equal square cells, separated by a clear gap of plain near-black, holding four painted head-and-shoulders character portraits for a grounded late-medieval war game. Reference image 1 is the Hero, reference image 2 the Footman, reference image 3 the Musketeer; paint each portrait to match its reference's armour, helmet and face exactly. Each portrait is a bust, the head and shoulders, three-quarter view facing slightly left, lit from the upper left, painted in a realistic painterly style, on a dark desaturated near-black vignette background (#16181B) that fills the whole cell. The face is clearly visible, the figure fills the cell with safe padding. Muted palette: steel, iron, leather, bone-white (#E8E2D4), one brass highlight. Any cloth (cape, sash, surcoat) is painted flat plain mid-grey (#808080) with a bone-white trim, with no emblem, no heraldic beast and no team colour. No frame, no border, no text, no letters, no numbers, no captions, no watermark.

The four portraits in order, left to right, top to bottom:
1. Hero: the same bearded commander in the same regal crenellated helm and fur-trimmed pauldrons as reference image 1.
2. Footman: the same infantryman and helmet as reference image 2, with a plain round shield edge visible at one shoulder.
3. Archer: a lean archer in a kettle hat and a padded jack, a longbow stave rising behind one shoulder and a leather quiver of arrows over the other shoulder, in the same style and armour materials as the Footman.
4. Musketeer: the same gunner and hat as reference image 3, with the long musket barrel rising behind one shoulder.
```

## 63. Portrait sheet B knight golem keep gate (square, 1:1)

```
Generate an image: one square 1:1 sheet of a strict grid of 2 columns by 2 rows of equal square cells, separated by a clear gap of plain near-black, holding four painted portraits for a grounded late-medieval war game. Reference image 1 is the Knight and reference image 2 the Iron Golem; paint those two to match their references' armour and design exactly. Each portrait is lit from the upper left, painted in a realistic painterly style, on a dark desaturated near-black vignette background (#16181B) that fills the whole cell, the subject filling the cell with safe padding. Muted palette: steel, iron, stone, timber, bone-white (#E8E2D4), one brass highlight. Any cloth is painted flat plain mid-grey (#808080) with a bone-white trim, with no emblem, no heraldic beast and no team colour. Reference image 3 shows the style of the timber keep. No frame, no border, no text, no letters, no numbers, no captions, no watermark.

The four portraits in order, left to right, top to bottom:
1. Knight: a head-and-shoulders bust, three-quarter view facing slightly left, of the armoured knight as reference image 1.
2. Iron Golem: a head-and-shoulders bust, three-quarter view, of the huge iron golem as reference image 2, with only a faint dull orange glow in the seams between its plates.
3. Keep: the whole building, a fortified stone tower keep of weathered ash-grey stone with four round corner turrets and a timber gallery, a heavy iron-banded door, in three-quarter view, with plain grey cloth banners.
4. Gate: the whole building, a stone gatehouse with a raised iron portcullis between two round towers, a timber drawbridge door, in three-quarter view.
```

## 64. Base dressing props sheet A, camp (square, 1:1)

```
Generate an image: square 1:1 modelling-reference sheet for a grounded late-medieval war game set around the year 1500, not a game screenshot. Exactly four separate small static props, each whole and uncropped, arranged in a 2 by 2 grid with wide empty space between them and around the edges, each filling about 70 percent of its quarter of the image, all at the same scale unit. Plain flat light grey backdrop and plain flat ground colour, soft even overcast light, no cast shadows beyond a faint contact shadow. Each prop is seen from a three-quarter view about 35 degrees above, stands directly on the ground with no base slab or diorama plinth. Use the reference image only for the painting style, materials and design language; paint only the four props described here.

Top left: one soldier's canvas ridge tent, about 3 metres long and 2.5 metres high, of undyed bone-coloured linen over a ridge pole and two A-frame end poles, with taut guy ropes pegged out with short wooden stakes and one front flap tied open to show a dark interior. Top right: one two-wheeled wooden hand cart for supplies, about 2.5 metres long, with two spoked wooden wheels with iron tyres, a plank bed with low side rails, two long shafts resting on the ground at the front, and three burlap sacks and a coil of rope lying in the bed. Bottom left: one cluster of stacked crates and barrels about 2.5 metres wide, three oak barrels with iron hoops and a stack of four plank crates, one barrel lying on its side. Bottom right: one fodder stack, a heap of five rectangular straw bales stacked in a small pyramid, with a wooden pitchfork stuck into the top bale.

Weathered grey-brown wood, rope, undyed canvas and dull iron, all muted and low in saturation with no saturated colour anywhere. Gritty and worn but sound: mud splashed on the lower parts, stains, patched canvas. Painted over realistic materials, true-to-life proportions. Not cartoon, not toy-like, not fairy-tale. No people, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 65. Base dressing props sheet B, post and yard (square, 1:1)

```
Generate an image: square 1:1 modelling-reference sheet for a grounded late-medieval war game set around the year 1500, not a game screenshot. Exactly four separate small static props, each whole and uncropped, arranged in a 2 by 2 grid with wide empty space between them and around the edges, each filling about 70 percent of its quarter of the image, all at the same scale unit. Plain flat light grey backdrop and plain flat ground colour, soft even overcast light, no cast shadows beyond a faint contact shadow. Each prop is seen from a three-quarter view about 35 degrees above, stands directly on the ground with no base slab or diorama plinth. Use the reference image only for the painting style, materials and design language; paint only the four props described here.

Top left: one standing iron brazier on a tripod, about 1.4 metres tall: three straight dark iron legs bound together at the top, holding a wide shallow iron fire bowl, empty, unlit, with a little old grey ash and a few charred sticks inside, no flame and no smoke. Top right: one tall banner pole about 3 metres tall, a straight weathered wooden pole with a small iron finial, and from a horizontal crossbar at the top hangs one long rectangular banner of plain flat sky-blue cloth (#3FA9F5) with a narrow bone-white trim band along its edges, no emblem, no pattern, no lettering, hanging straight and flat. Bottom left: one open timber weapon rack about 2 metres wide, a low plank frame with two posts and a crossbar, holding six upright spears with iron heads and three round wooden shields leaning against the frame, shields of plain weathered wood with iron bosses and no painted design. Bottom right: one training dummy, a straw-stuffed sack torso with a sack head tied on a stout wooden post about 1.8 metres tall with a short crosspiece for arms, with a few straw tufts poking out and rope bindings.

The sky-blue banner cloth is the only saturated colour, and it is a clear flat region. Everything else is weathered grey-brown wood, rope, burlap, straw and dull dark iron, muted and low in saturation. Gritty and worn but sound. Painted over realistic materials, true-to-life proportions. Not cartoon, not toy-like, not fairy-tale. No people, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 66. Base dressing props sheet C, shelters and work (square, 1:1)

```
Generate an image: square 1:1 modelling-reference sheet for a grounded late-medieval war game set around the year 1500, not a game screenshot. Exactly four separate small static props, each whole and uncropped, arranged in a 2 by 2 grid with wide empty space between them and around the edges, each filling about 70 percent of its quarter of the image, all at the same scale unit. Plain flat light grey backdrop and plain flat ground colour, soft even overcast light, no cast shadows beyond a faint contact shadow. Each prop is seen from a three-quarter view about 35 degrees above, stands directly on the ground with no base slab or diorama plinth. Use the reference image only for the painting style, materials and design language; paint only the four props described here.

Top left: one open-sided market stall about 3 metres wide, four rough timber posts under a shallow pitched roof of overlapping weathered planks, with a plank counter along the front and a couple of empty wooden crates and a bare shelf at the back, open on all sides. Top right: one woodpile shelter, a small lean-to of three posts and a sloping plank roof about 2.5 metres wide, with split logs stacked neatly under it and more logs in a short stack beside it, and in front a round chopping block with a hand axe stuck in it. Bottom left: one small wooden watch platform, a rough timber lookout about 5 metres tall, four slightly leaning legs with cross-bracing, a plank platform with a low rail and a ladder up one side, open and without a roof. Bottom right: one laundry line, two rough wooden posts about 2.2 metres tall about 3 metres apart with a rope strung between them and four pieces of undyed bone and oatmeal coloured linen cloth hanging from it, no bright colours.

Weathered grey-brown wood, rope, undyed linen and dull iron, all muted and low in saturation with no saturated colour anywhere. Gritty and worn but sound. Painted over realistic materials, true-to-life proportions. Not cartoon, not toy-like, not fairy-tale. No people, no animals, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 67. Gate level 1 timber model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 85 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from the front, nearly straight on and only about 15 degrees above, so the whole width of the gate and its door show. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One timber gatehouse at its first level, a palisade gate: two square flanking watchtowers of heavy upright sharpened logs and plank, each about 9 metres tall with a covered fighting platform and a steep weathered plank-shingle roof, joined across the top of the opening by a timber fighting walkway on heavy beams. The whole gate is about 16 metres wide, 4 to 5 metres deep front to back, and stands on bare packed earth with no slab. A clear opening 10 metres wide runs straight through it between two flanking towers; the towers stand entirely to the left and right of that opening, each about 3 metres wide, so nothing of either tower overhangs the opening. In the middle of the opening stands one wide double door, about 8 metres wide and 4.5 metres high, made of two equal plain plank leaves meeting at a central seam, with iron straps and hinges, set between a plain post on each side that is about 1 metre wide; the door is closed, flat and plain, with nothing hanging over it, and a straight horizontal beam spans above it. Behind and above the door the passage is open and hollow, so the doorway is a real through-passage and not a solid block. No stone in the structure except a low stone footing course. One sky-blue pennant flies from the top of each tower.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 68. Gate level 2 timber and stone model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 85 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from the front, nearly straight on and only about 15 degrees above, so the whole width of the gate and its door show. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One gatehouse at its second level, timber on a stone base: two square flanking towers, each about 10 metres tall, with a lower half of ash-grey rough-laid stone and an upper half of timber with a covered fighting gallery under a steep plank-shingle roof, joined across the top of the opening by a timber fighting walkway on heavy beams. The whole gate is about 16 metres wide, 4 to 5 metres deep front to back, and stands on bare packed earth with no slab. A clear opening 10 metres wide runs straight through it between two flanking towers; the towers stand entirely to the left and right of that opening, each about 3 metres wide, so nothing of either tower overhangs the opening. In the middle of the opening stands one wide double door, about 8 metres wide and 4.5 metres high, made of two equal plain plank leaves meeting at a central seam, with iron straps and hinges, set between a plain post on each side that is about 1 metre wide; the door is closed, flat and plain, with nothing hanging over it, and a straight horizontal beam spans above it. Behind and above the door the passage is open and hollow, so the doorway is a real through-passage and not a solid block. The door posts are stone. One sky-blue pennant flies from the top of each tower.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 69. Gate level 3 stone model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 85 percent of the frame, standing on a plain, flat, pale grey-brown ground under soft, even, overcast daylight with only a faint contact shadow, against a plain light grey backdrop. It is seen from the front, nearly straight on and only about 15 degrees above, so the whole width of the gate and its door show. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One stone gatehouse at its third level: two square flanking towers of weathered ash-grey dressed stone, each about 11 metres tall, with narrow arrow slits and crenellated tops, joined across the top of the opening by a stone parapet walk on a flat stone lintel. The whole gate is about 16 metres wide, 4 to 5 metres deep front to back, and stands on bare packed earth with no slab. A clear opening 10 metres wide runs straight through it between two flanking towers; the towers stand entirely to the left and right of that opening, each about 3 metres wide, so nothing of either tower overhangs the opening. In the middle of the opening stands one wide double door, about 8 metres wide and 4.5 metres high, made of two equal plain plank leaves meeting at a central seam, with iron straps and hinges, set between a plain post on each side that is about 1 metre wide; the door is closed, flat and plain, with nothing hanging over it, and a straight horizontal beam spans above it. Behind and above the door the passage is open and hollow, so the doorway is a real through-passage and not a solid block. The door posts are stone and the door itself stays heavy oak planks with iron straps. One sky-blue pennant flies from the top of each tower.

Sky-blue cloth (#3FA9F5) with a bone-white trim band, plain with no emblem, is the only saturated colour; roofs, walls, doors and timber are never blue. Everything is muted and low in saturation: ash-grey stone, weathered grey-brown timber, dark slate, dull iron. Gritty and worn but sound and orderly: mud splashed up the lower part, soot stains, paler replacement timbers, moss on the shaded side. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not a diorama on a raised base, not fairy-tale, no saturated fantasy colours. No people, no scale figure, no animals, no trees, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

## 70. Footman shield model sheet (square, 1:1)

```
Generate an image: square 1:1 concept design sheet for a grounded late-medieval war game set around the year 1500, a modelling reference for a 3D model and not a game screenshot. Exactly one object, whole and uncropped, centred and filling about 80 percent of the frame, shown floating upright against a plain light grey backdrop under soft, even, overcast light, with no ground and no cast shadow. It is seen straight on from the front, with the shield very slightly turned so the thickness of its edge shows a little. Use the reference image only for the painting style, the materials and the design language; paint only the one object described here.

One footman's round wooden shield, about 0.9 metres across, a shallow dished disc of edge-glued planks with a thin rawhide-bound rim and a small plain iron boss in the centre. The whole broad face of the shield is painted one flat, even, plain mid-grey (#808080) with no emblem, no pattern, no wood grain showing, no wear marks and no shading variation across it, and a narrow bone-white band runs round the edge just inside the rim. Only the rim edge and the boss are not grey.

The flat mid-grey face is the only large colour; the rim leather, boss and wood edge are muted dark brown and dull iron. Painted over realistic materials, true-to-life scale and proportions. Not cartoon, not toy-like, not fairy-tale. No hand, no arm, no person, no flames, no smoke, no text, no labels, no numbers, no arrows, no captions, no watermark, no logos, and nothing else in the image.
```

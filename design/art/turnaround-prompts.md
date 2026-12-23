# D2 turnaround prompts (Gemini → image-to-3D)

These prompts make **model sheets**, not concept art. A sheet feeds an image-to-3D tool (Meshy, Tripo or Rodin), then Blender cleanup, then the shared rig (D1). Ticket: [#60](https://github.com/rstoutenburg1-tech/commander-wars/issues/60). The specs come from `design/art/art-bible.md` §3, §4, §5 and §8, and the look from `concepts/blueprint_footman_sheet.jpg`.

## How to use

1. **One Gemini chat for all of them.** Paste the style block below once at the start, then send each prompt as its own message, starting with "Generate an image:". Staying in one chat keeps the bodies, scale and painting consistent between units.
2. **Don't upload images.** Bible §9 rules apply: describe in words; never name games, studios or living artists.
3. **Crop each view into its own square image** (front, left side, back, right side), keeping the same scale and the same feet line. Multi-view image-to-3D wants separate, aligned views.
4. **Check the sheet against the acceptance list** before you spend a 3D generation on it. Regenerate rather than fix a bad sheet in 3D.
5. **Make props separately** (the armoury sheet). Weapons and shields attach to hand bones in the engine, so bodies are made empty-handed. This lets one rig and one clip library serve every unit.

### Why the sheets differ from the blueprint

| Choice | Reason |
|---|---|
| A-pose, arms about 45° down, feet shoulder-width, empty hands | Auto-rigging and retargeting to the shared skeleton (D1) need a neutral pose. |
| Flat, even, shadowless light on a plain mid-grey background | Image-to-3D bakes any lighting into the texture; the engine lights the model itself. |
| Plain team cloth, **no beast emblems** | Each team's beast and colour come from the engine (heraldry, A4) as a decal or mask. A painted-on hawk would ship to all four teams. |
| Team cloth painted Azure `#3FA9F5` | It gives one consistent region to turn into the team mask in Blender. |
| Same body height and build for every foot unit | One skeleton fits all of them. The hero's 1.35× size is applied in the engine, not in the model. |
| Big shapes, painted wear, no fine filigree | Troops are 24–40 px tall with 512–1024 px textures (§5, §8), so detail lives in the paint, not the geometry. |

---

## Style block (paste once, first message)

```
For this whole chat you are making orthographic character model sheets for a grounded late-medieval war game set around 1450 to 1550. Every sheet follows these rules unless I say otherwise:

- Four full-body views side by side in equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All views the same scale, with the feet on one shared horizontal line and the head tops aligned.
- Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart, flat on the ground; head facing forward.
- Plain flat mid-grey background (#808080). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light, no ambient occlusion darkening the background.
- Realistic human proportions, about seven heads tall. Helmets, hats and other key shapes scaled up about 15 percent for readability.
- Painted over realistic materials: crisp edge wear, grime, mud to the knee, soot, dents. Not cartoon, not anime, not toy-like, not glossy.
- Muted, earthy palette: browns, greys, dull steel, off-white linen. The only saturated colour is the team cloth, painted sky blue #3FA9F5 with a bone-white #E8E2D4 trim band.
- Team cloth is plain: no emblems, symbols, beasts, crests or patterns on any tabard, sash, cape, hood or shield.
- No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
Reply only with "Ready" to this message.
```

---

## 1. Footman (Circle)

```
Generate an image: model sheet of a late-medieval infantry footman. He wears a quilted off-white gambeson to mid-thigh under a short riveted mail shirt with short sleeves, a sky-blue tabard with a bone-white trim band at its hem, a plain steel kettle hat with a wide brim (slightly oversized), leather gloves, wool hose and ankle boots, and a leather belt with an empty scabbard on the left hip. His face is weathered and mostly shadowed by the hat brim. No shield and no weapon in this sheet: hands empty.
```

## 2. Archer, crossbowman (Narrow T)

```
Generate an image: model sheet of a late-medieval crossbowman, the slimmest soldier of the army, with the same body height as the footman. He wears a tight hooded leather jerkin over a linen shirt, a sky-blue hood with a tall, sharply peaked tip (slightly oversized) and a sky-blue tabard with a bone-white trim band, fitted leather trousers, soft boots and a belt with a small pouch. On his right hip hangs a stiff leather bolt quiver, empty. No plate armour, no shield, no cape, no crossbow in this sheet: hands empty. His face is half-shadowed by the hood.
```

## 3. Musketeer (Long line)

```
Generate an image: model sheet of an early-1500s matchlock musketeer, with the same body height as the footman. He wears a heavy tan buff-leather coat to the knee, a crossbody bandolier of small wooden powder flasks on a leather strap, a sky-blue sash at the waist and a short sky-blue tabard with a bone-white trim band, breeches, tall boots, and a tall flat-topped felt hat with a stiff vertical crown and a sky-blue hat band (the crown clearly flat and tall, never round). No musket in this sheet: hands empty. His face is weathered with a short beard, shaded by the hat brim.
```

## 4. Hero, warlord (Flared triangle)

```
Generate an image: model sheet of a battle-scarred warlord, broad and powerful, with the same height as the footman. He wears dented, scratched dark steel plate armour over mail, a heavy dark-brown fur mantle over both shoulders, a wide sky-blue cape that hangs to the calves and flares wider than his shoulders, a sky-blue shoulder sash with a bone-white trim band, and a closed steel helm with a simple pale bone-and-gold crown band around it (the crown is the one pale accent). Heavy gauntlets and armoured boots. No weapon in this sheet: hands empty. The cape hangs straight down in every view without blowing, and it stays clear of the arms so the arms can be separated.
```

## 5. Knight, rider (Long rectangle, rider part)

```
Generate an image: model sheet of a mounted knight shown dismounted, standing, with the same body height as the footman. He wears full articulated steel plate armour, a closed great helm with a tall sky-blue plume (slightly oversized), a sky-blue surcoat with a bone-white trim band, and a sky-blue cape that hangs to the knee. No weapon in this sheet: hands empty. Polished but battle-worn steel: dents, scratches and mud on the greaves.
```

## 6. Warhorse with caparison (own rig)

```
Generate an image: orthographic model sheet of a heavy medieval warhorse, four views side by side in equal-width columns: front, left side, back, right side. The horse stands square, all four hooves flat on one shared ground line, head up and level, tail hanging straight. A dark bay coat. It wears a full-length sky-blue cloth caparison with a bone-white trim band that covers the body and upper legs (the caparison covers at least a third of the horse seen from above), plain with no emblems, a steel chanfron on the face, a leather bridle and reins, and a war saddle with high front and back. No rider. Flat shadowless lighting on a plain mid-grey background, realistic proportions, mud on the lower legs, no text.
```

## 7. Iron Golem, neutral boss (Hunched block, own rig)

```
Generate an image: orthographic model sheet of a massive ancient construct of iron plates and carved stone blocks, four views side by side in equal-width columns: front, left side, back, right side. It is wider than it is tall: huge slab shoulders, a small head sunk low between them, long heavy arms that reach to its knees, and short thick legs. It stands in a neutral pose, arms hanging slightly away from the body, hands open as stone-and-iron fists, feet flat on one shared ground line. The iron is dark, rusted and riveted; the stone is ash grey, weathered and cracked. Through the cracks and plate seams glows a warm ember orange #FF7A1F, the only bright colour. It carries no team colour. Flat shadowless lighting on a plain mid-grey background, no text.
```

## 8. Armoury sheet: all props, one shared scale

```
Generate an image: orthographic prop sheet on a plain mid-grey background, flat shadowless lighting, all items at one shared real-world scale and laid out in a neat grid with space between them, each shown straight-on from the front with a small side view beside it. Items:
1. A large round wooden infantry shield, slightly oversized, with a steel boss and an iron rim; its face painted plain sky blue #3FA9F5 with a bone-white #E8E2D4 rim band, no emblem; plus its back with the leather grip straps.
2. A short arming sword with a simple cross guard.
3. A crossbow with a wooden stock, a steel bow and a stirrup, unloaded.
4. A long matchlock musket, its barrel at least as long as a man's arm and torso together, with a curved wooden stock and a serpentine match holder.
5. A two-handed great axe, its head oversized, with a dark steel blade and a long ash-wood haft wrapped in leather.
6. A long two-handed knightly sword with a long grip and a straight cross guard.
All worn, nicked and grimy, painted over realistic materials, not cartoon. No text, no labels, no numbers.
```

---

## Acceptance list (check before image-to-3D)

- **Views:** four, aligned, one feet line, same scale, orthographic (no perspective lean).
- **Pose:** A-pose with empty hands, arms clear of the torso, legs apart; the cape or mantle stays clear of the arms.
- **Light:** flat, no cast shadows on the body or background, no rim glow.
- **Team cloth:** sky blue `#3FA9F5` with a bone trim band, and no emblems anywhere.
- **Silhouette (§3):**
  - footman, a hat disc;
  - archer, the thinnest body with a peaked hood;
  - musketeer, a tall flat hat;
  - hero, the widest cape and a pale crown;
  - knight, a tall plume;
  - golem, wider than it is tall.
- **Clean sheet:** no text, labels or swatches, and nothing cropped at the edges.
- **Consistency:** the body height and build match the footman sheet; put them side by side to check.

## Follow-up fixes (same chat)

| If you get | Send |
|---|---|
| A dramatic or shaded background | "Same sheet, but a perfectly flat mid-grey background and flat, shadowless, even lighting." |
| A perspective or three-quarter view | "Redo as strictly orthographic front, left side, back and right side views, all at one scale, feet on one line." |
| Weapons in hand or a combat pose | "Same character in a neutral A-pose with arms 45 degrees down and empty open hands; no weapons." |
| An emblem or pattern on the cloth | "Remove every emblem, symbol and pattern; the team cloth is plain sky blue with only a bone-white trim band." |
| Too cartoony or chunky | "Realistic human proportions, about seven heads tall, painted over realistic materials; not cartoon, not toy-like." |
| Text or labels on the sheet | "Same image with no text, labels, numbers or swatches anywhere." |
| A cape fused to the arms (hero, knight) | "Same sheet; the cape hangs straight behind the body with a clear gap between the cape and the arms." |

## After the sheets

The pipeline runs from image-to-3D through Blender cleanup to the rig:
- Each model is brought down to the §8 polygon budgets. The top-detail model (LOD0) for Low/Medium/High is: troops 1.5k/3k/5k triangles; hero 4k/6k/10k; knight plus horse 3k/5k/8k; Golem 5k/8k/12k. Each also needs two lower-detail levels (LOD1/2).
- Textures are baked at 512/1024 px, plus a team-colour mask from the Azure regions.
- Every model is retargeted to the shared skeleton from D1.

The armoury props get their own small budgets and attach to hand sockets.

---

# Unreal slice sheets (2026-12-13)

These are the sheets for the two soldiers of the Unreal vertical slice and their props. They feed `design/art/asset-pipeline.md`: Gemini four-view sheet → `art:views` → Tripo multiview model → auto-rig.

Each prompt is complete on its own and does not need the style block above. Each also tells the model to drop the style block's sky-blue cloth, enlarged helmets and mid-grey background, so it is safe in a chat that already holds that block.

## What they supersede

Nothing above is deleted. For the Unreal client:

| Old prompt | Status |
|---|---|
| 1. Footman (Circle) | Superseded by 9 |
| 2. Archer, crossbowman (Narrow T) | Superseded by 10. It was already out of date: the Archer has been a longbowman since the user decision of 2026-12-13. |
| 8. Armoury sheet, item 1 (round shield) | Superseded by 11 |
| 8. Armoury sheet, item 2 (arming sword) | Superseded by 12 |
| 8. Armoury sheet, item 3 (crossbow) | Dropped. Replaced by the longbow (13) and the arrow (14). |
| 3, 5, 6, 7 and items 4–6 of 8 | Still the only sheets for those units. They keep the browser proportions and sky-blue cloth until they are redone in this format. |
| 4. Hero, warlord | Out of date, and not replaced here: it asks for a "crown band", which the regal-helm decision of 2026-12-13 removed. Do not generate from it. |
| "After the sheets" triangle and texture figures | Browser budgets. For the Unreal client, art bible Section 8 applies (troop 12k / 4k / 1k, one 2048 set). |

## How these differ from the sheets above

| Choice | Reason |
|---|---|
| True-to-life build, about 7.5 heads tall and 1.8 m, kit at real size | The Unreal client is at life size and its zoom-in camera shows a soldier close up. The stockier browser build and enlarged helmets read as toys there. *Proposed:* this departs from art bible Section 5 ("about 7 heads tall", key shapes "scaled up about 15%"), and needs the owner's approval. |
| Team areas painted flat mid-grey `#808080`, not Azure | A material tints the area to any Team colour, and a grey base tints cleanly where a blue one would not. *Open:* `asset-pipeline.md` bakes the team mask from Azure regions, so that step must change to pick flat `#808080` regions, or the mask is painted by hand. |
| Team areas flat and clean, with no painted mud or stains | Dirt on the tinted area would be tinted too. Wear on Team cloth comes from the material. |
| Bone trim band kept | Section 4: all Team cloth carries a bone trim band. It also marks the edge of the area to mask. |
| Light grey background `#D0D0D0` | The Team areas are `#808080`, so the old mid-grey background would merge with them. |
| Weapons and shield each on their own sheet | Each is modelled as its own prop and attached to a hand socket. |
| The quiver is worn on the Archer's body sheet | It never leaves the back, so it is part of the body model. The arrow is its own prop. |

## 9. Footman, Unreal slice (Circle)

```
Generate an image: orthographic character model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth, enlarged helmets or a mid-grey background. Four full-body views of the same man side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line and the head tops aligned, and nothing is cropped. Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart; head facing forward. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light.

True-to-life adult male proportions: about seven and a half heads tall, about 1.8 metres, a lean, fit soldier's build, with a normal-sized head, hands and feet. His helmet and all his kit are at real size. Nothing is enlarged; he is not stocky, not heroic, not stylised.

He is a line infantry footman. He wears a quilted off-white gambeson to mid-thigh under a short riveted mail shirt with elbow-length sleeves, a plain steel kettle hat with a wide brim and a leather chin strap, leather gloves, grey wool hose and ankle boots, and a leather sword belt with an empty leather scabbard on the left hip. Over the mail hangs a sleeveless tabard, open at the sides, that covers his chest and back down to mid-thigh. The tabard is painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no mud, no pattern and no emblem, and only faint fold lines: it is a blank area to be coloured later. A bone-white (#E8E2D4) trim band about five centimetres wide runs along its hem. His face is weathered and clean-shaven, partly shaded by the hat brim. He has no shield and no weapon: his hands are empty.

Everything except the tabard is painted over realistic materials with crisp edge wear: dull scratched steel, grimy linen, worn brown leather, mud to the knee, soot on the gambeson, a dented hat. Muted, earthy and low in saturation, with no saturated colour anywhere. Not cartoon, not anime, not toy-like, not glossy. No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
```

## 10. Archer, longbowman, Unreal slice (Tall arc)

```
Generate an image: orthographic character model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth, enlarged helmets or hoods, or a mid-grey background. Four full-body views of the same man side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line and the head tops aligned, and nothing is cropped. Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart; head facing forward. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light.

True-to-life adult male proportions: about seven and a half heads tall, about 1.8 metres, with a normal-sized head, hands and feet. He is the leanest soldier of the army, with the broad back and shoulders of a man who draws a heavy bow. All his kit is at real size. Nothing is enlarged; he is not stocky, not heroic, not stylised.

He is a longbowman. He wears a fitted brown leather jerkin over a linen shirt, fitted wool trousers, soft leather boots and a belt with a small pouch. On his left forearm is a leather bracer, and on his right hand a leather three-finger shooting glove. He wears a hood with a short shoulder cape and a peaked tip at the back, the hood up, and a short sleeveless tabard, open at the sides, that covers his chest and back down to the hip. The hood, its shoulder cape and the tabard are painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no mud, no pattern and no emblem, and only faint fold lines: they are blank areas to be coloured later. A bone-white (#E8E2D4) trim band about five centimetres wide runs along the tabard's hem and the edge of the shoulder cape. On his back, held by a leather strap across the chest, is a brown leather quiver slanted so that its mouth sits behind his right shoulder, holding a dozen arrows whose pale goose-feather fletchings stand in a cluster just above the shoulder, clearly visible beside the hood in the front and back views. His face is lean and watchful, half shaded by the hood. He has no bow, no shield, no cape, no plate armour and no helmet: his hands are empty.

Everything except the hood and tabard is painted over realistic materials with crisp edge wear: worn brown leather, grimy linen, mud to the knee. Muted, earthy and low in saturation, with no saturated colour anywhere. Not cartoon, not anime, not toy-like, not glossy. No crossbow. No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
```

## 11. Round shield prop (Footman)

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue paint, enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright on its edge, and its lowest point rests on one shared horizontal line in every view; nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is a round wooden infantry shield at real size, 80 centimetres across and gently domed, built of planks. Front view: the face is painted one perfectly flat, even, matte mid-grey (#808080), with no emblem, no pattern, no scratches and no dirt: it is a blank area to be coloured later. Around the edge of the face runs a bone-white (#E8E2D4) painted band about four centimetres wide, inside a narrow rim of dull iron, and in the centre is a plain domed steel boss about 15 centimetres across. Left side and right side views: the shield seen edge-on, a thin, slightly curved shape with the boss standing out on the face side. Back view: bare, worn, dark timber planks, a riveted leather arm strap, a leather hand grip and a leather carrying strap.

The rim, boss, straps and back are painted over realistic materials: dull scratched steel, nicked iron, worn brown leather, grimy wood. Muted and low in saturation, with no saturated colour anywhere. Not cartoon, not toy-like, not glossy. No hand, no arm, no person, no other objects. No text, no labels, no numbers, no frame or border.
```

## 12. Arming sword prop (Footman)

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright with its point down, and the point rests on one shared horizontal line in every view; nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is a one-handed arming sword at real size, 90 centimetres long overall: a straight, double-edged steel blade 75 centimetres long and five centimetres wide at the guard, tapering to a point, with a shallow fuller down its upper half; a plain straight steel cross guard 18 centimetres wide; a grip wrapped in dark brown leather, long enough for one hand; and a plain steel wheel pommel. Front and back views: the flat of the blade facing the viewer, with the full width of the cross guard showing. Left side and right side views: the sword seen edge-on, a thin line with the cross guard end-on.

A soldier's plain weapon with no ornament: dull steel with small nicks along the edges, fine scratches, a little dark staining near the guard, worn leather. Muted and low in saturation, with no saturated colour and no glow. Not cartoon, not toy-like, not oversized, not glossy. No scabbard, no hand, no person, no other objects. No text, no labels, no numbers, no frame or border.
```

## 13. Longbow prop (Archer)

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright and vertical, and its lower tip rests on one shared horizontal line in every view; nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is a strung wooden longbow at real size, 1.9 metres tall, standing vertically: a single plain stave of yew, thickest at the middle and tapering evenly to both tips, pale sapwood on the outer face and darker heartwood on the inner face, with a small dark horn nock at each tip, a short wrapped leather grip at the middle, and a taut pale hemp string running straight from tip to tip. The stave bends in one gentle, even curve, so that the string stands about 16 centimetres from the grip. Front view and back view: the bow seen in profile, so that the curve of the stave and the straight string beside it are both clearly visible, mirrored between the two views. Left side and right side views: the bow seen edge-on, a single thin, straight, vertical line with the string hidden in line with the stave.

A working war bow with no ornament: smooth worn wood with handling marks at the grip, a waxed string, scuffed horn. Muted and low in saturation, with no saturated colour. Not cartoon, not toy-like, not a recurve bow, not a crossbow, not oversized, not glossy. No arrow, no quiver, no hand, no person, no other objects. No text, no labels, no numbers, no frame or border.
```

## 14. Arrow prop (Archer)

Thin props often fail in image-to-3D. If this one does, the sheet is the reference for modelling the arrow by hand.

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright and vertical with its point down, and the point rests on one shared horizontal line in every view; nothing is cropped. The object is drawn large, filling most of the height of each column. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is one war arrow at real size, 78 centimetres long: a straight, pale ash-wood shaft about one centimetre thick; a small, narrow, dull steel bodkin point at the bottom; at the top, three pale grey-white goose-feather fletchings 18 centimetres long, set evenly around the shaft and bound on with fine dark thread; and a slotted nock at the very top. The four views show the arrow turned a quarter turn each time, so the three fletchings appear at different angles.

Plain and used: a slightly grimy shaft, ruffled feather edges, dull steel. Muted and low in saturation, with no saturated colour and no glow. Not cartoon, not toy-like, not oversized. No bow, no quiver, no hand, no person, no other objects. No text, no labels, no numbers, no frame or border.
```

## Acceptance list for the Unreal slice sheets

- **Views:** four equal columns in the order front, left, back, right; one shared feet line (or base line for a prop); one scale; orthographic.
- **Pose (9, 10):** A-pose, empty open hands, arms clear of the torso, legs apart.
- **Proportions (9, 10):** about 7.5 heads tall; the head is not enlarged; the kettle hat and hood are real size. Put 9 and 10 side by side: same height, and the Archer is the leaner.
- **Team areas:** flat `#808080` with no dirt, pattern or emblem, and a bone trim band: the Footman's tabard and shield face; the Archer's hood, shoulder cape and tabard. Nothing else on the sheet is that flat grey.
- **Background:** light grey, clearly lighter than the Team areas.
- **Light:** flat, no cast shadows, no rim glow.
- **Silhouette (Section 3):** Footman, the wide hat brim; Archer, the peaked hood with the pale fletchings beside it; longbow, taller than the soldier and gently curved; shield, a plain disc.
- **Props:** one object per sheet, real size, nothing held, no hand.
- **Clean sheet:** no text, labels or swatches, and nothing cropped.

## Follow-up fixes for the Unreal slice sheets (same chat)

| If you get | Send |
|---|---|
| A large head, a stocky body or an oversized helmet | "Same sheet with true-to-life adult proportions, about seven and a half heads tall, with a normal-sized head and a real-size helmet." |
| Blue or coloured cloth | "Paint the tabard (and hood) one perfectly flat mid-grey #808080 with a bone-white trim band. No blue, no other colour." |
| Dirt, shading or a pattern on the grey areas | "Make the grey tabard, hood and shield face perfectly flat, clean and even, with only faint fold lines." |
| A mid-grey background | "Same sheet on a plain flat light grey #D0D0D0 background." |
| The Archer holds a bow or has a crossbow | "Same sheet with empty open hands, no bow and no crossbow. Keep the quiver on his back." |
| No fletchings showing above the shoulder | "Raise the quiver so the pale feather fletchings stand in a cluster just above the right shoulder, visible from the front and the back." |
| The bow drawn as a recurve or shown at an angle | "A plain, straight-limbed longbow with one gentle curve, standing exactly vertical, in profile in the front and back views and edge-on in the side views." |
| Several objects or a hand on a prop sheet | "Show only the one object, four views, with no hand and nothing else." |

---

# Unreal unit sheets for #125 and #115 (2026-12-14)

Same format as the Unreal slice sheets above (prompt 9 onwards). Each is sent with the footman sheet as a reference image (`--reference art-src/raw/turnaround-footman-unreal-slice.png`) so the build and scale match.

## 15. Hero, regal warlord, Unreal slice (Flared triangle)

```
Generate an image: orthographic character model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth, enlarged helmets or hats or a mid-grey background. The attached reference image is the army's footman sheet: match its drawing style, its light, its scale, its true-to-life proportions, its head size and its A-pose exactly, but not its clothing. Four full-body views of the same man side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line and the head tops aligned, and nothing is cropped. Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart; head facing forward. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light.

True-to-life adult male proportions: about seven and a half heads tall, about 1.8 metres, with a normal-sized head, hands and feet, a broad and powerful build but no larger than the footman in height. Nothing is enlarged.

He is the army's hero, a regal warlord of about fifty who fights in the field: upright, shoulders square, chin level, looking past the viewer. He wears a tall, open-faced regal helm of pale worn steel, raised from one piece: a tall fluted skull rising to a low keeled ridge from front to back, a broad brow band whose upper edge is cut into a row of short blunt square teeth like a battlement, and two hinged cheek plates edged with a narrow line of old brass (#8C7A55, matte, dull). There is no crown, no visor, no nasal bar and nothing standing free of the skull; the whole face shows: a full, grey-flecked, combed and squared beard and one scar through the left brow. Fine fluted dark steel plate armour over mail, scratched and dented, with only a narrow edging of old brass on the plate borders, and heavy gauntlets and armoured boots. A heavy dark-brown fur mantle lies over both shoulders, closed at the breast by one large round old-brass clasp. Behind him hangs a wide wool cloak, which is the army's Team colour area: the cloak hangs straight down to the calves behind his body in a simple flared shape, wider than his shoulders, with a clear gap between the cloak and his arms and legs so that the arms can be separated from it, and a sash of the same cloth crosses one shoulder. The cloak and the sash are painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no mud, no pattern and no emblem, and only faint fold lines: a blank area to be coloured later. A bone-white (#E8E2D4) trim band about five centimetres wide runs along its edge. No weapon and no shield: his hands are empty.

Everything except the grey areas is painted over realistic materials with crisp edge wear. Muted, earthy and low in saturation, with no saturated colour anywhere. Not cartoon, not anime, not toy-like, not glossy. No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
```

## 16. Knight, rider, Unreal slice (Long rectangle)

```
Generate an image: orthographic character model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth, enlarged helmets or hats or a mid-grey background. The attached reference image is the army's footman sheet: match its drawing style, its light, its scale, its true-to-life proportions, its head size and its A-pose exactly, but not its clothing. Four full-body views of the same man side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line and the head tops aligned, and nothing is cropped. Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart; head facing forward. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light.

True-to-life adult male proportions: about seven and a half heads tall, about 1.8 metres, with a normal-sized head, hands and feet and a strong, fit build. Nothing is enlarged. He is a mounted knight shown dismounted, standing.

He wears full articulated steel plate armour, battle-worn: dented and scratched dull steel, mud on the greaves and sabatons, leather straps and a mail skirt showing at the hips, a closed great helm with a visor slit and a tall plume standing on its crown, a sleeveless surcoat over the breastplate and a cape that hangs straight down behind him to the knee with a clear gap between the cape and his arms. The plume, the surcoat and the cape are the army's Team colour areas: each painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no mud, no pattern and no emblem, and only faint fold lines: a blank area to be coloured later. A bone-white (#E8E2D4) trim band about five centimetres wide runs along its edge. No weapon and no shield: his hands are empty, in steel gauntlets.

Everything except the grey areas is painted over realistic materials with crisp edge wear. Muted, earthy and low in saturation, with no saturated colour anywhere. Not cartoon, not anime, not toy-like, not glossy. No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
```

## 17. Warhorse with caparison, Unreal slice (own rig)

```
Generate an image: orthographic model sheet of a heavy medieval warhorse for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth or a mid-grey background. Four views of the same horse side by side, left to right: front, left side, back, right side. The two side views are each about twice as wide as the front and back views, and the four views are clearly separated by empty background so that no view overlaps or touches another. Orthographic, no perspective, camera at mid-body height, the side views in strict profile with the head turned forward along the body, not toward the viewer. All four views are at the same scale, with all hooves flat on one shared horizontal line, and nothing is cropped. The horse stands square and still, head up and level, tail hanging straight, true-to-life proportions, a big destrier about 1.65 metres at the withers. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

A dark bay coat. The horse wears a cloth caparison that covers the barrel and haunches and hangs to just above the knees and hocks, and a cloth cover over the neck; the caparison and the neck cover are painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no pattern and no emblem, and only faint fold lines: a blank area to be coloured later, with a bone-white (#E8E2D4) trim band about five centimetres wide along their hems. A steel chanfron covers the face, a plain leather bridle and reins, and a war saddle with a high front and back and stirrups hang under the caparison's edge. No rider, no weapon. Mud on the lower legs. Everything except the grey areas is painted over realistic materials with crisp edge wear; muted, earthy and low in saturation, not cartoon, not toy-like, not glossy. No text, no labels, no numbers, no frame or border.
```

## 18. Musketeer, matchlock, Unreal slice (Long line)

```
Generate an image: orthographic character model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth, enlarged helmets or hats or a mid-grey background. The attached reference image is the army's footman sheet: match its drawing style, its light, its scale, its true-to-life proportions, its head size and its A-pose exactly, but not its clothing. Four full-body views of the same man side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line and the head tops aligned, and nothing is cropped. Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart; head facing forward. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light.

True-to-life adult male proportions: about seven and a half heads tall, about 1.8 metres, with a normal-sized head, hands and feet, a lean build like the archer's. Nothing is enlarged.

He is an early-1500s matchlock musketeer. He wears a heavy tan buff-leather coat to the knee, a crossbody leather bandolier carrying a row of small wooden powder flasks, a small powder horn and a bullet pouch on his belt, breeches, tall boots and leather gloves, and a tall capotain hat of stiff felt: a straight-sided, flat-topped crown standing about 20 centimetres above his head, taller than the hat is wide, with a narrow brim that projects no more than three centimetres beyond the crown (never a wide brim, never a round or domed crown, not a cowboy hat and not a kettle hat; seen from the side the hat is a tall rectangle). A hat band, a waist sash and a short sleeveless tabard open at the sides that covers his chest and back to the hip are the army's Team colour areas: each painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no mud, no pattern and no emblem, and only faint fold lines: a blank area to be coloured later. A bone-white (#E8E2D4) trim band about five centimetres wide runs along its edge. His face is weathered with a short beard, shaded by the hat brim. No musket and no weapon: his hands are empty.

Everything except the grey areas is painted over realistic materials with crisp edge wear. Muted, earthy and low in saturation, with no saturated colour anywhere. Not cartoon, not anime, not toy-like, not glossy. No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
```

## 19. Iron Golem, neutral boss, Unreal slice (Hunched block)

```
Generate an image: orthographic character model sheet of the neutral boss of a grounded late-medieval war game set around the year 1500: a massive ancient construct of riveted iron plates and carved stone blocks, the Iron Golem. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth or a mid-grey background. Four full-body views of the same construct side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line, and nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

It is a humanoid with two arms, two legs and a head, so that a humanoid skeleton can move it, and it is wider than it is tall: huge slab shoulders, a small blocky head sunk low between them, a hunched upper body, long heavy arms that hang down to its knees and end in fists of stone and iron, and short thick legs with broad flat feet. Neutral stance: arms hanging slightly away from the body, hands open as heavy fists, legs apart, head facing forward. The iron is dark, rusted and riveted; the stone is ash grey, weathered and cracked. Along the cracks and plate seams, and as two narrow slits for eyes, a warm ember orange (#FF7A1F) glows: the only bright colour. It carries no cloth, no banner and no team colour at all. Painted over realistic materials with crisp edge wear and flaking rust, muted everywhere except the ember glow. Not cartoon, not toy-like, not glossy, not fairy-tale, no weapon, no horns. No text, no labels, no numbers, no frame or border.
```

## 20. Peasant, Unreal slice (Plain labourer)

```
Generate an image: orthographic character model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about sky-blue cloth, enlarged helmets or hats or a mid-grey background. The attached reference image is the army's footman sheet: match its drawing style, its light, its scale, its true-to-life proportions, its head size and its A-pose exactly, but not its clothing. Four full-body views of the same man side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective, camera at mid-body height. All four views are at the same scale, with the feet flat on one shared horizontal line and the head tops aligned, and nothing is cropped. Neutral A-pose: arms straight, angled about 45 degrees down and away from the body, palms facing in, hands open and empty; feet shoulder-width apart; head facing forward. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light, no dramatic light.

True-to-life adult male proportions, a little smaller than the soldier in the reference: about seven and a half heads tall but only about 1.7 metres, a lean, work-hardened build, a normal-sized head, hands and feet.

He is a peasant labourer of the 1500s. He wears a plain, undyed, much-mended linen shirt with rolled sleeves, a short rough brown wool jerkin, patched grey-brown hose, a rope belt with a small knife sheath, worn leather shoes wrapped with strips of cloth, and a soft, shapeless brown wool cap. Round his neck hangs a short neckerchief: this one small item is the army's Team colour area, painted one perfectly flat, even, matte mid-grey (#808080), with no stains, no mud, no pattern and no emblem, and only faint fold lines: a blank area to be coloured later. A bone-white (#E8E2D4) trim band about five centimetres wide runs along its edge. His face is weathered and clean-shaven or lightly stubbled. He carries nothing: his hands are empty and open.

Everything except the neckerchief is painted over realistic materials with crisp edge wear: grimy linen, worn wool, mud to the knee, dust. Muted, earthy and low in saturation, with no saturated colour anywhere. Not cartoon, not anime, not toy-like, not glossy. No tools, no weapon, no armour. No text, no labels, no captions, no numbers, no colour swatches, no frame or border.
```

## 21. Matchlock musket prop (Musketeer)

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright and vertical with its butt on one shared horizontal line in every view; nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is one early-1500s matchlock musket at real size, 1.5 metres long: a long, plain, round iron barrel about 1.1 metres long with a dull blued finish and a small front sight; a straight walnut stock that runs the whole length under the barrel and ends in a slim, slightly curved butt; a brass-edged matchlock mechanism on the right side with an S-shaped serpentine that holds a short length of unlit grey match cord; an iron trigger and guard. There is no sling. Front view: the musket's right side, with the lock and serpentine showing, upright with the muzzle up; back view: its left side, mirrored. Left side and right side views: the musket seen from its front edge and its back edge, a thin upright line with the sight and the trigger guard in profile.

A soldier's plain weapon: oiled worn wood with handling marks, dull dark iron, a little rust, grey cord. Muted and low in saturation, with no saturated colour and no glow. Not cartoon, not toy-like, not oversized, not glossy. No hand, no person, no other objects. No text, no labels, no numbers, no frame or border.
```

## 22. Great axe prop (Hero)

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright and vertical with the foot of its haft on one shared horizontal line in every view; nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is one two-handed war axe for a king who fights in the field, at real size, 1.4 metres long overall: a long ash-wood haft about 1.3 metres long wrapped in dark leather along its lower half with a steel-capped foot, and at the top a large single-bladed steel axe head with a broad crescent blade about 30 centimetres across on one side and a short blunt steel spike on the other, bound to the haft with two steel langets running down the haft. The head is slightly oversized for readability. Front view: the axe seen side-on so that the broad blade shows in profile; back view: the same from the other side; left side and right side views: the axe turned a quarter turn, so the blade is seen edge-on as a thin line.

A fine but battle-used weapon: pale worn dark steel with scratches and nicks, a very narrow edging of dull old brass (#8C7A55) on the langets only, worn leather, grimy wood. Muted and low in saturation, with no saturated colour and no glow. Not cartoon, not toy-like, not oversized, not glossy. No hand, no person, no other objects. No text, no labels, no numbers, no frame or border.
```

## 23. Two-handed knightly sword prop (Knight)

```
Generate an image: orthographic prop model sheet for a grounded late-medieval war game set around the year 1500. For this sheet, ignore any earlier instruction in this chat about enlarged props or a mid-grey background. Four views of the same single object side by side in four equal-width columns, left to right: front, left side, back, right side. Orthographic, no perspective. All four views are at the same scale, the object stands upright with its point down, and the point rests on one shared horizontal line in every view; nothing is cropped. Plain flat light grey background (#D0D0D0). Flat, even, shadowless studio lighting: no cast shadows, no rim light.

The object is one two-handed knightly longsword at real size, 1.3 metres long overall: a straight, double-edged steel blade about 1.0 metre long and five centimetres wide at the guard, tapering to a point, with a shallow fuller; a plain straight steel cross guard 25 centimetres wide; a long grip of 20 centimetres wrapped in dark leather; and a plain wheel pommel. Front and back views: the flat of the blade facing the viewer with the full width of the cross guard showing. Left side and right side views: the sword seen edge-on, a thin line with the cross guard end-on.

A plain knight's weapon with no ornament: dull steel with small nicks along the edges, fine scratches, worn leather. Muted and low in saturation, with no saturated colour and no glow. Not cartoon, not toy-like, not oversized, not glossy. No hand, no person, no other objects. No text, no labels, no numbers, no frame or border.
```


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

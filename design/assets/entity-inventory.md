# Visual Entity & Screen Inventory

> Generated: 2026-12-12 (`/asset-spec` inventory flow)
> Sources: `src/game/units/unit-registry.ts`, `src/game/structures/structure-registry.ts`, `src/game/maps/maps.ts`, `src/game/abilities/ability-registry.ts`, `src/game/items/catalog.ts`, `public/models/manifest.json`, `src/view/`, `src/ui/`, `design/art/art-bible.md`
>
> Status meanings:
> - **Replace:** a new asset is needed (D tickets, user-sourced).
> - **Code:** buildable in code now (A, B and C tickets).
> - **Keep:** fine as is.

## Units and heroes

| # | Name | Type | Current asset | Bible target | Status |
|---|---|---|---|---|---|
| 1 | Hero (warlord) | Character | KayKit barbarian ×1.35, axe, cape, hat | §5 warlord in scarred plate with fur mantle, crowned helm and great axe; flared-triangle silhouette | Replace (D2) |
| 2 | Footman | Character | KayKit knight, 1H sword, round shield | `blueprint_footman_sheet.jpg`: gambeson, mail, kettle hat, round team shield with beast | Replace (D2) |
| 3 | Archer (crossbow) | Character | KayKit rogue hooded, crossbow | §5 hooded leather jerkin, crossbow, bolt quiver; narrow T | Replace (D2) |
| 4 | Musketeer | Character | KayKit rogue + procedural musket | §5 buff coat, bandolier, tall flat-topped hat, long matchlock | Replace (D2) |
| 5 | Knight | Character + mount | KayKit knight ×1.08, 2H sword, cape, on the Quaternius horse | §5 full plate, plumed helm, caparisoned horse; long rectangle | Replace (D2) |
| 6 | Iron Golem | Boss | KayKit knight ×3 | §5 cracked iron-and-stone construct with ember seams; hunched block | Replace (D2) |
| 7 | Team cloth and heraldry on current models | Material / texture | Team-tinted discs and rings | §4 team hexes, bone trim, beast crests | Code (A4) |

## Structures and map

| # | Name | Type | Current asset | Bible target | Status |
|---|---|---|---|---|---|
| 8 | Keep | Structure unit | KayKit hex `building_castle` | Square stone keep with corner towers, tallest, team banner | Replace (D3); banner in Code (A4) |
| 9 | Gate and walls | Structure unit | KayKit wall and gate | House masonry, damage stages, open or closed reads from the gap | Replace (D3); damage FX in Code (B4) |
| 10 | Barracks | Structure | `building_barracks` | Long low hall | Replace (D3) |
| 11 | Workshop | Structure | — / scaffolding | Crane gantry | Replace (D3) |
| 12 | Gold Mine | Structure | `building_mine` | Dark rock mouth with timber headframe | Replace (D3) |
| 13 | Forest (wood) | Structure | `building_lumbermill` / trees | Managed grove and log stacks | Replace (D3) |
| 14 | Quarry | Structure | — | Stepped cut terraces | Replace (D3) |
| 15 | Structure Site (unbuilt) | Prop set | Scaffolding | Foundation stones, survey stakes and rope | Code (A3) as placeholder; Replace (D3) |
| 16 | Centre ruin arena | Environment | Hex pieces, ring of stones | Sandstone and bronze domed ruin of the older empire | Code tint (A3); Replace (D3) |
| 17 | Terrain: loam, ochre lanes, moss, mud, rock | Material | Flat bright hex plates on turquoise water | §6 blended muted terrain, ruts, hollows | Code (A3) |
| 18 | Water and the map edge | Environment | Bright turquoise sea | §6 shallow muddy streams; muted surrounding land or haze | Code (A3) |
| 19 | Trees, scrub, rocks | Props | KayKit hex trees and rocks (bright green) | Dark olive woods, scrub, boulders | Code tint (A3); Replace later |
| 20 | Territory boundary stones and banners | Props | Claimed-territory labels | Boundary stones flying the owner's beast banner | Code (A3, A4) |
| 21 | Battle scars (trampled ground, mud, scorch, bolts) | Decals | — | §6 storytelling, capped per tier | Code (A3, B2, B3) |

## Animation

| # | Name | Current | Target | Status |
|---|---|---|---|---|
| 22 | Humanoid clip library | KayKit animations.glb: idle, run, 1H/2H attacks, shoot, spellcast, hit, death; no walk, reload or death variants | §10: about 20 clips per archetype on a shared skeleton | Replace (D1) |
| 23 | Melee timing to the hit frame | Clips cut at 0.4 s, so contact is late | Contact on `hitFrame`, plus visual hit-stop | Code (B1) |
| 24 | Horse gaits and deaths | Walk, gallop, idle, attacks, hit, death | Walk, trot, canter, gallop; rider seat; 2 death variants | Partly Code; Replace (D1) |
| 25 | Golem rig | Scaled knight with procedural bob | Hand-keyed construct | Replace (D1) |

## VFX

| # | Name | Status |
|---|---|---|
| 26 | Blood spray, pools, body darkening and sinking into stains | Code (B2) |
| 27 | Shield sparks, musket smoke, dust, bolt trails | Code (B3) |
| 28 | Fire and embers, smoke columns, height haze | Code (A2, B4) |
| 29 | Structure damage stages and collapse dust | Code (B4) |
| 30 | Spell effects (Rally, Sweeping Strike, War Cry, Second Wind, Stand Fast, Commander's Resolve): white core with a tinted edge | Code (follow-up after B3) |
| 31 | Selection rings and Order Markers in the §4 colours (bone for own selection and move, Ember for attack) | Code (A4 or C2 follow-up) |

## UI screens

| # | Screen | Status |
|---|---|---|
| 32 | Title | Code (C3) in-engine dusk scene; painted key art later (D4) |
| 33 | Lobby / setup (team names and beasts) | Code (C3) |
| 34 | Loading screen | Code (C3) |
| 35 | F10 menu and panels (hero, territory, structure) | Code (C3) |

## HUD elements

| # | Element | Status |
|---|---|---|
| 36 | Bottom bar: minimap ring, portrait well, leather header with jewel, 4×3 command card | Code (C2) |
| 37 | Top resource strip | Code (C2) |
| 38 | Painted unit and hero portraits | Replace (D4); glyph placeholders until then |
| 39 | Ability, item and command icons (painted miniatures in wells) | Replace (D4) |
| 40 | Minimap: muted terrain, team pips, crest icons | Code (A4, C2) |

## Audio

The art bible covers no audio. Audio is out of scope for this inventory.

# Asset credits

All runtime models and textures in this phase are from KayKit by Kay Lousberg and are released under CC0 1.0.

- [KayKit Character Pack: Adventures](https://kaylousberg.itch.io/kaykit-adventurers) — pinned commit 672074b73ba276876a19e8816ecdc5241817ab47.
- [KayKit Medieval Hexagon Pack](https://kaylousberg.itch.io/kaykit-medieval-hexagon-pack) — pinned commit 84fa4e91af6a88989be7c99e0891cede11f2ca38.

The musket, selection indicators, UI labels, terrain floor, combat effects, and the A2 height haze and pooled smoke-card texture remain project-authored.

- Project-authored blood and remains (B2): canvas-drawn blood stain texture, instanced pool/stain quads and spray droplets, and the corpse darkening shader (`src/view/ground-decals.ts`, `blood-spray.ts`, `corpse-materials.ts`).

- Project-authored title dusk scene: procedural Three.js ridge, canvas-drawn banner and smoke textures, shader ember field, and `public/title/dusk-fallback.svg`.

- A3 field-loam and ochre lane surfaces, mottled olive wild-ground patches, slate water with a vertex-colour sky reflection and map-edge silt shelf, sandstone and bronze arena domes, boundary banners, and instanced battle-scar decals are project-authored procedural geometry and palette code in `src/view/cartoon-map.ts`, `src/view/cartoon-art.ts`, and `src/view/terrain-palette.ts`.

- Quaternius LowPoly Animals by Quaternius — CC0 1.0, Horse.gltf, downloaded by hand on 2026-12-09 (quaternius.com).

- Combat VFX instance geometry (rings, faceted sparks, bolt streaks, spent bolts, and smoke cards) is procedural Three.js geometry authored for this project; no external asset or licence applies.

- Project-authored structure damage and collapse art (procedural ember/fire and dust instances, smoke cards, and persistent instanced rubble) is implemented in `src/view/structure-effects.ts`; no external asset or licence applies.

Phase 4B presents the Iron Golem with the KayKit Knight runtime model; no external golem model is used.

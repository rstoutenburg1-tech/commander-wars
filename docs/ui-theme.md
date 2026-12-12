# Shared UI theme

Import the theme through `src/style.css`. Use steel panels for windows and controls, and reserve red leather for stitched inset headers. Avoid rounded and pill shapes; panels and buttons use square edges or 45-degree clipped corners.

- **Palette:** Steel Dark `#2B2F34`, Steel Edge `#9AA3AD`, Red Leather `#5E1E1A`, Inset Black `#16181B`, Text Bone `#E8E2D4`, Mana `#5A78D6`, and Gold `#C9A24A`.
- **Materials:** `.theme-steel` for steel panels, `.theme-leather` for stitched red-leather insets, and `.theme-chamfer` for 45-degree clipped corners. `.theme-timber` and `.theme-stone` remain compatibility aliases while older surfaces are migrated.
- **Windows:** `.theme-frame` supplies a bevelled steel frame. Its corner fittings are reserved for top-level screens and pop-up windows; do not add them to the HUD.
- **Controls:** `.theme-button` supports `--primary` and `--quiet` modifiers. `.theme-field`, `.theme-label`, `.theme-input`, and `.theme-input--code` style form controls. `.theme-divider`, `.theme-chip`, and `.theme-pill` provide separators and status surfaces with square or clipped corners.
- **Team colours:** `.team-azure`, `.team-crimson`, `.team-amber`, and `.team-violet` set `--team-color`. `.theme-team-marker` applies it. View-side colours and heraldic beasts live in `src/view/team-palette.ts`; `TEAMS[].color` remains gameplay data.
- **Typography:** Cinzel is used for titles, and Source Serif 4 for body text and tabular figures. `index.html` loads both from Google Fonts; CSS includes serif fallbacks.

Text sits on steel or Inset Black, never on red leather. Body and control text use bone or a tested high-contrast steel tint. The HUD uses CSS gradients and inset shadows for the steel face, with a subtle dashed stitch line on leather; it uses no image textures.

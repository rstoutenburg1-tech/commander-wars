# Shared UI theme

Import the theme through `src/style.css`. Prefer these classes for new setup, lobby, HUD, and menu surfaces; combine modifier classes with the base class.

- Materials: `.theme-timber`, `.theme-stone`, and `.theme-chamfer` for clipped stone or panel corners.
- Brass frame: `.theme-frame` with four `.theme-frame__fitting` elements using `--tl`, `--tr`, `--bl`, and `--br` modifiers.
- Buttons: `.theme-button` with `--primary`, `--quiet`, or default timber styling. Put the action name in `<strong>` and its consequence in `<small>`.
- Fields: `.theme-field`, `.theme-label`, `.theme-input`, and `.theme-input--code`.
- Separators and status: `.theme-divider`, `.theme-chip`, and `.theme-pill`.
- Team colours: `.team-azure`, `.team-crimson`, `.team-amber`, and `.team-violet` set `--team-color`; use `.theme-team-marker` to apply it.

The design tokens live in `src/ui/theme/tokens.css`. The Google Fonts link in `index.html` requests Figtree and Marcellus; the tokens include system font fallbacks for offline play. Self-hosting the fonts can be handled as a follow-up.

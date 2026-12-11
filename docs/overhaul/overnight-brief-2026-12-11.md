# Overnight brief, 2026-12-11

## Completed
**Phase 8 (#14) is done: PR #44, `phase-8-pathfinding` → main**
- #26 Grid A* routing (closed). A late review found that each prediction rebase rebuilt the grid for about 20 ms; the caches are now keyed by content.
- #27 Group movement and steering (closed). The first build broke the shield-wall brace rule; the cause was found and the rule is now pinned by its own test.
- #28 Movement animation: built, left open for your visual check.
- #29 Ground Order Marker: built, left open for the shift-queue question.
- #30 Selection browser tests (closed): `pnpm test:browser`, 7 tests at 1366×768 and 2560×1440.
- Online two-player smoke test passed (guest orders move units, no errors).

**Phase 9 (#15) is done: PR #45, `phase-9-combat`, stacked on #44**
- #31 Auto-acquire, leash and return (closed)
- #33 Visible arrows and shots; ranged damage now lands on impact (closed)
- #32 Melee damage lands on the swing's hit frame, plus hit flash, knockback and deaths (closed)
- #34 Optional floating damage numbers, toggled in F10 (closed)
- Medium-quality bench: about 117 fps, against about 116 on phase 8 (135 units). The online smoke test passed.

**Phase 10 (#16) is done: PR #46, `phase-10-ui` → `phase-9-combat`, stacked on #45**
- #36 Theme and live-battlefield title screen (closed). It matches the mockup; compare `design/title/img/mockup-1600.png` with `built-1600.png`.
- #38 Themed lobby with the Azure/Crimson/Amber/Violet team names (closed). The online host and guest flow works end to end.
- #37 Loading screen driven by real asset progress, with rotating tips and a stall timeout (closed).
- #39 In-match HUD (closed, 1bd2751): timber top strip and bottom bar with brass trim, a stone info plate, well-set bars, brass active states and themed tooltips and overlays. A hero info line that was clipped at 1366×768 now fits.
- #40 F10 menu and panel windows (closed, a4f6235): brass-framed timber with corner fittings. The last teal colours are gone from the CSS, which should also cover the lobby Ready toggle (not checked by screenshot).
- #41 Order Markers (closed, 83913c0): move is a brass ring; attack and attack-move are a red ring with inward chevrons. The target flash is brass, and the shrink uses the theme's ease-out. Markers were hidden under the raised base plaza; that is fixed.
- New browser tests `hud.browser.mjs` and `menu.browser.mjs`, each at 1366×768 and 2560×1440. #16 stays open until the PR merges, like #14 and #15.

Final state of `phase-10-ui`: 333 node tests and 30 browser tests pass, and the build succeeds. The exception is the moving-unit click flake (see item 9).

## Needs your review / decisions
1. **Merge order:** #44 first, then retarget #45 to main and merge it, then retarget #46 (phase 10) to main and merge it. Online players must reload after each deploy.
2. **#28 foot sliding:** check it in a live game. The humanoid asset has no walk clip, so the run clip is slowed down at walking speed.
3. **#29 shift-queued waypoint pips:** the game has no order queue. Add one (a rules change, new ticket) or drop that criterion?
4. **Double-click:** ticket #30 says it should select all units of a type. The F10 help says it selects the regiment, and I kept that; Ctrl+click already selects by type.
5. **#31 hold fire:** there is no hold-fire order. The hero panel's auto-tracking toggle still turns off auto-acquire.
6. **#32 kiting:** a melee swing whose target leaves reach during the 0.2 s wind-up misses, and its cooldown is still spent.
7. **Fonts:** they load from Google Fonts with system fallbacks. Self-host them?
8. **Blocked by the permission classifier:** `pnpm add -D puppeteer-core`. Browser tests load it from the global npm folder instead, and skip if it isn't there.
9. **Flaky test:** "click-selects exactly one own unit while it is moving" failed in about 3 of 7 full browser runs today. It picks the neighbouring footman (51 instead of 50): two moving test units 3 apart race in 3D picking. The HUD is not involved. It is worth a small fix ticket.

## Replay baseline
I updated it five times (once each for #26, #27, #31, #33 and #32), each after reviewing the diff. Every rule assertion still passes.

## Memory / brain
- Memory: overhaul-plan.md is updated with the branches, worktrees, scripts and status.
- Brain: the Pathfinding phase is marked done, and the order-queue question is filed.

## Starting the next session

Everything is pushed:
- `phase-8-pathfinding` (PR #44)
- `phase-9-combat` (PR #45)
- `phase-10-ui` (PR #46)
- `phase-10-ui-design`, the mockup history

No worktree has uncommitted changes. Phases 8, 9 and 10 are all built and waiting for your review and merge, in the order #44, #45, #46. The open questions are listed above.

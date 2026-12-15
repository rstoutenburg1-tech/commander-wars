# Playtest 2: gates open for friends, a melee-only hero, obstacles from the level, formations that hold

Owner playtest 2, 2026-12-15. These are rules changes made in the rules repo; the client only draws and sends orders. Each ticket adds its own section.

## Gates open for friends, with Lock and Hold open (#130)

- **Modes.** A gate has a mode: `auto` (the default), `locked` or `heldOpen` (`Gate.mode`). The paid toggle and `balance.gates.toggleGold` are gone; changing a mode is free and only the owner may do it (`setGateMode`, `src/game/structures/gates.ts`). Actions: `{ type: 'gate', action: 'lock' | 'holdOpen' | 'auto', site }`. The old `toggle` action no longer exists and is refused. The command card's gate panel has Lock (Q), Hold open (W) and Auto (E) in place of the toggle, with Rebuild gate on A and Build tower on S.
- **Auto.** `stepGates` opens the gate when a living troop or hero of the gate's owner or an ally, not stationed on a tower, is within `tuning.gates.autoOpenReach` (14 m) of it and either stands in the passage (within `passageHalfDepth` of the gate plane and the opening width plus `passageMargin`) or is moving (not on `hold`) towards a goal or target on the far side of the gate plane. It stays open while any such unit is in the passage and shuts when the passage is clear. Enemies are not asked: while the gate is open they may slip through.
- **Lock** shuts the gate for everyone, own troops too. **Hold open** keeps it open for everyone, enemies too. Both take hold at once.
- **A destroyed gate stays open** and refuses modes; rebuilding it, like capturing a Territory, puts it back on `auto`.
- **AI.** The AI locks its gate while an enemy army threatens its base and keeps it on `auto` otherwise.
- **Wire.** Additive only: `world.gates[i].mode` in the snapshot and `hud.selection.gate.mode`; the `gate` action gains `lock`, `holdOpen` and `auto` and loses `toggle`. The protocol version stays 1: a client that sent `toggle` gets a refused action, and nothing else changes shape.
- **Marching through the opening.** A squeeze lets files stand a body's width and 0.45 m apart (`corridorPitch`) and a unit's radius plus 0.2 m from blocked ground (`CORRIDOR_EDGE_MARGIN`), and a narrowed formation is dealt into full rows of that many files (`narrowSlots`). A 10 m opening carries six footmen or four knights abreast (it carried four footmen before). On the open march the 1 m corner margin is unchanged.

## Hero melee-only (#130)

- The hero has no ranged attack. It closes to melee reach on an attack order or when it acquires a target itself, and never queues a projectile. Melee damage is unchanged (135 at the start); the Balance `hero.damage` stays as the base melee damage is derived from.
- The hero is no longer on the gate-tower garrison list (`canGarrison` is false for it), so a tower holds archers and musketeers only. Abilities are unchanged.
- The `heroSetting` `combatStyle` field is still on the wire and still stored, but it no longer changes anything; the style buttons are gone from the hero panel.
- `tests/gates-hero.test.ts` drives the hero through real `step`s with orders: an attack order on a footman, on a gate and on a Keep reduces their hp, and an `advance` order makes it acquire an enemy and hit it, with no hero projectile ever queued.

## Obstacles from the level

To be written by the obstacles ticket (#131).

## Formations that hold

To be written by the formations ticket.

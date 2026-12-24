# Kingdom mode: build plan

Design: ADR 0016. Rules tickets are for this repo, client tickets for `commander-wars-unreal`. Tickets in one wave touch different files unless a line says otherwise. Every rules ticket keeps `tests/replay/baseline.json` byte-identical.

## Wave 1: make room (rules, no change in play)

| Ticket | Goal |
|---|---|
| R1 | A Unit may carry its own footprint, with a size and an angle, and the walk grid, body tests and routes honour it |
| R2 | A Gate carries its own place, facing and opening; one function answers "where is this player's home" |
| R3 | `MatchSettings.mode`, the Kingdom layout made from a Map, and a Kingdom match that starts with a hero, a builder and a stock (after R1 and R2) |

## Wave 2: a town that works (rules)

| Ticket | Goal |
|---|---|
| R4 | Building definitions, the `build` action with its placement test and reasons, builders that build and repair, destruction |
| R5 | Walls drawn as a line, Gates set into them, Towers with troops, what may damage timber and stone |
| R6 | Goods, stores, Carts and pay on arrival; the troop cap from Farms |
| R7 | Training queues, one building for each troop type, builders from the Keep, Keep Tiers |
| R8 | Plunder, defeat, and the hero's return |

R4 comes first. R5 and R6 can then run side by side, then R7 and R8.

## Wave 3: fog, trade and an opponent (rules)

| Ticket | Goal |
|---|---|
| R9 | Vision, one snapshot for each seat, remembered buildings, why a Unit left the picture, orders checked against sight |
| R10 | Market and Caravans |
| R11 | The first AI player, from a build order in Balance |
| R12 | HUD and command cards for Kingdom; protocol transcripts and presentation fixtures for the client |

## Wave 4: the Unreal client

Worktrees start from the current `main` of `commander-wars-unreal`. **Every client ticket's brief says:** draw with the Riverlands graphics, and read `docs/riverlands.md`, "Using these graphics elsewhere", before making a model or a material (owner, 2026-12-24). Judge looks in the running game only. Run one Unreal editor or Blender at a time, and no benchmark beside either.

| Ticket | Goal |
|---|---|
| U1 | Read the new state; `hidden` is not a death; mode choice in Solo set-up and `-CwSoloMode=` |
| U2 | Placement: a preview under the cursor that shows whether the place is allowed, turning, and dragging a wall line |
| U3 | Draw buildings from Units: building stages, damage, collapse; wall pieces of their own; level base scenery hidden |
| U4 | Builders, Carts and Caravans; selecting and ordering builders |
| U5 | Fog on the ground and the minimap |
| U6 | Farm, stables and archery range put together from the kit's models; new models in the kit's style for the gunsmith, siege workshop, market and a drawn cart; a building motion for the peasant |

## Wave 5: play it

| Ticket | Goal |
|---|---|
| P1 | All-AI Kingdom matches in the harness: length 30 to 45 minutes, no stalemates, tick time |
| P2 | Packaged build for the owner's playtest |

Later, not in the first version: troops on walls, guarded neutral camps, the boss, building upgrades beyond stone walls, a planning AI.

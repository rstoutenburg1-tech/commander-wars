# Solid ground is a hard constraint on every position change (#142)

Owner playtest 3: troops still walked through walls, towers and rock in the Unreal client, although a soak that sampled unit centres against blocked cells reported zero. The rules treated solid ground as a thing routes avoided and steering respected, and checked only the unit's centre.

## Decision

A unit's body (a circle of its collision radius, `balance.stats.<kind>.radius`) never overlaps a wall, tower, gate wall, closed Gate, cliff, deep water, the edge of the playable ground or an obstacle, and never crosses one between two ticks. This is enforced where positions change, not by steering.

- **One function writes a unit's ground position.** `moveUnit(w, unit, to, { structureRoom? })` (`src/game/core/placement.ts`) sweeps the step in pieces of at most 0.2 m, stops at the first piece whose body would touch blocked ground or pass through a closed Gate (`blockingGate`), and then slides along the one axis that is still open. Walking (`moveWithGates`), separation pushes, the "do not step into a crowd" revert, the merchant circle's step out, the boss's clamp and the glide below all go through it. Navigation plans a step on a stand-in copy of the unit and never writes the unit's position. `placeUnit(w, unit, near)` is the only teleport: spawns, respawns, stepping out of a tower, units standing in an obstacle at load. `settleUnit(w, unit)` runs every tick after separation; a unit whose body overlaps something anyway (a Gate rebuilt on it, an obstacle that turned solid) glides out at most 0.4 m a tick, so nothing jumps.
- **A body that already overlaps** may move to ground that is no worse than where it stands (the largest fraction of its radius that fits there), or, when its centre is inside solid ground, towards the nearest open ground; so it can walk out but never in.
- **Clearance.** `bodyFits(p, radius, map, structures, units, structureRoom)` (`navigation.ts`) is true when the whole body is clear of blocking polygons, ravines, Terrain, the edge of the playable ground and Structure footprints. Most queries are answered by a window of grid cells that hold no blocking geometry; near geometry it is exact. A besieger may stand `SIEGE_ROOM` (0.1 m) from the footprint of the Keep, Gate or Structure it is hitting; walls, rock and obstacles always get the full radius.
- **Routes keep 0.75 m from blocking shapes** (`PLAN_CLEARANCE`; a metre, as Terrain gets, made one of three seeded default-Map matches overrun the pacing window), so a body walking a route is not pressed against a wall; exact point queries (`walkable`) are unchanged.
- **Formation slots and goals** that fall where a body does not fit (`slotGround`) move to the nearest open ground that connects to the unit.
- **An open Gate's passage is free; a closed Gate blocks** (ADR 0004, unchanged).

## What the drawn wall and the blocked ground do

The rules block a gate wall strip 2 m thick (`GATE_WALL_THICKNESS`) centred on the line. The Unreal client draws a gate wall at most the strip plus 0.5 m thick (`CW_GATE_WALL_EXTRA_THICKNESS_CM`), so up to 0.25 m a side beyond the strip. A body's centre now stays at least its radius (0.5 m for a footman, 1 m for the hero) from the strip, so the drawn face is never reached; the strip itself stays 2 m, so the visible edge of the wall is not where the rules stop a body but up to 0.25 m inside it. A client soak should test bodies (below), not centres. The hero (radius 1 m) is the widest body; the 10 m gate opening between the walls carries six footmen abreast and a hero.

## For the Unreal soak

Mirror `bodyOverlapsBlockedGround(w, p, radius)` and `segmentCrossesBlockedGround(w, a, b)` (`src/game/core/solid-ground.ts`): sample 12 points on a circle of 0.9 of the unit's radius plus its centre against the `walkableGround` query, and each 0.25 m of the step between two snapshots. Structure footprints are deliberately not part of it (a besieger presses to the Keep). The rules test (`tests/solid-ground.test.ts`) runs seeded 4-seat AI matches with the level's real obstacles (`tests/fixtures/default.obstacles.json`, a copy of the Unreal build's file) and asserts zero overlapping unit-ticks and zero crossing steps: one 4-minute match in `pnpm test`, three of 20 minutes in `pnpm test:soak` (`CW_LONG_SOAK=1`).

## Considered Options

- **Only inflate the navigation grid by the body radius.** Rejected as the enforcement: routes already steer round the grid, and every leak found was a step that did not follow a route (pushes, slot pulls, spawns, long steps over thin walls).
- **Per-radius-class grids.** Rejected: one 1 m planning clearance plus an exact sweep needs one grid, and the sweep is what guarantees the rule.

## Joined with engagement (ADR 0007) and the hero in formation (ADR 0008)

- Every step an engaged soldier takes (#140) goes through `moveUnit`: walking to its place, the sidestep along the line (`via`), and the step round its own men when it is boxed in (to `bodyFits` ground only, the besieger with `SIEGE_ROOM`). The sidestep point is taken only when the body fits all the way there (every 2 m of the 6 m step).
- A place to swing from (an attack slot) is one the whole body fits on. One whose centre is open but whose body would touch a wall is moved by `slotGround` to the nearest ground the body fits on, and kept as a front-rank place only while it is still within weapon reach; so sieges at Gates and Keeps keep their front rank and nobody is sent to stand in a wall.
- A boxed-in engaged soldier tries its side steps as soon as it is half a metre out of reach (it was 2.5 m): with bodies kept off walls a second rank could otherwise stand pinned behind the first.
- The hero joined to a Regiment (#143) moves through the same code as the soldiers; soldiers give way to it in hard separation, whose pushes are `moveUnit` steps.
- A Rally Point (#152) is refused where the widest troop's body does not fit (`bodyFits`), not only where the centre is blocked.
- Any branch that moves units adds no direct write of `x` or `z`: the guard test in `tests/solid-ground.test.ts` fails on one.

## Joined with routing (ADR 0010) and siege engines (ADR 0011)

- A rout is an ordinary Retreat order: its run, the crowd rule's revert and a routing soldier's side-steps are `moveUnit` steps, the side-steps only to ground the body fits on.
- Bodies wider than 1 m (the ram, 1.8 m, and the catapult, 1.4 m) aim for the turns of their route on ground they fit on and step sideways round a spur their route grazes (ADR 0011): a route keeps only 0.75 m from blocking shapes. Everything narrower moves as before.

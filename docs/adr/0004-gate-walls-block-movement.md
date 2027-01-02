# Gate walls are blocking ground, derived from the Map's gate wall lines

The default Map draws a wall across each lane at the Gate, from each end of the Gate's 10 m body to the rock bluff at the lane's edge. Before this decision the rules knew only the Gate unit: a closed, living Gate blocked a step across its plane, but an open or destroyed Gate blocked nothing, so units crossed the drawn wall anywhere along the 60 m lane, even straight off the bridges. The wall was a picture.

The gate walls now block movement. `fortifications.gateWall` is no longer presentation only: each segment of each line blocks a strip of ground `GATE_WALL_THICKNESS` (2 m, the level 3 wall) wide centred on the line. The strips are computed from the lines (`gateWallStrips` in `src/game/maps/gate-walls.ts`) and added to the polygons the navigation grid already blocks for `obstacles` (`mapBlockers`), so the drawn wall and the blocked ground cannot drift apart. Routing, projection, the walk grid and the `walkableGround` export all see the strips with no new mechanism. Two metres is wider than the longest step between neighbouring cells of the 1 m grid (1.41 m on a diagonal), so no step can slip through, and the segments of one line overlap at their joints.

The gap between the two gate walls is the Gate's opening (10 m on the default Map). `blockingGate` now covers only the opening: a closed, living Gate stops a step across it, an open or destroyed Gate lets it through. The line of sight for targeting and fire keeps its old reach (`gateInTheWay`): a closed Gate seals its whole line, so closing the Gate still shelters whoever stands behind the wall. A Map without gate walls keeps the old behaviour, the whole lane being the gate line.

`validateMap` checks each gate wall: it starts on the gate line no further than the Gate's body from the Gate (no walkable gap between wall and Gate), has no walkable point along it, ends in rock with 1.5 m of rock all round, and the opening between the two is at least `MIN_GATE_OPENING` (8 m, as wide as a bridge, which regiments already cross).

## Considered Options

- **Paint the wall into the Terrain as cliff.** Rejected: it would change `kinds` and the Terrain height and look of the Map, which is data for clients, and the wall's thickness would be a multiple of the 2.5 m Terrain cell. The strips need no change to Terrain.
- **Keep the wall presentation only and have the Gate unit block the whole lane open or closed.** Rejected: an open Gate has to let units through, and a destroyed Gate has no unit to block with.
- **Make the base wall blocking too.** Not done here; units cross the base square's edge today (see the ticket report).

## Amendment (#216, owner rulings of 2026-12-19 and 2026-12-20)

Base walls and towers block movement too, on authored Maps and the coded default: a wall never stands on walkable ground. A base wall blocks from its line to 3.5 m outward (`BASE_WALL_THICKNESS`, the drawn wall's inner face is on the line), a tower the ground within 2.5 m of its point (`BASE_TOWER_RADIUS`). `validateMap` and the authored import no longer refuse or warn about a base wall across walkable ground: it is blocked, and what it cuts off is refused. Kingdom mode has no fortifications and is unchanged.

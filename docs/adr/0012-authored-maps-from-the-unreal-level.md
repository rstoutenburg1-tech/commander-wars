# Authored Maps: the Unreal level is the source of a Map

Status: accepted by the owner, 2026-12-18 (#162, plan #156).

Owner decisions, 2026-12-16 (#156): "The editor may move every asset in the game", "walkability is derived, not painted" and "Maps do not need to be symmetric". Until now a Map was code in this repo, exported to a file, and the Unreal level was generated from the file; nothing done in the editor reached the rules. This ADR reverses that direction for one kind of Map. ADR 0003 still holds: the Unreal client authors data and holds no rule; the rules decide what the data means.

## Decision

- **Two kinds of Map.** A *coded Map* is a definition in this repo (`MAPS`), as today. An *authored Map* comes from an Unreal level. The default Map stays coded; the owner replaces it by publishing an authored Map under a new name when ready. An authored Map may not be named `default` or take the name of a coded Map.
- **The level is the source; the file is still generated.** The Map file is never edited by hand, as before. What changes is where it comes from: for an authored Map the level is edited by hand and **Publish Map** is the only way from the level to the file. The published file is what a match is played on.
- **The editor owns, in an authored Map:** the ground heights; the water surface; fords and bridges; props (through the obstacles file, unchanged, ADR 0006); and the position and facing of everything placed: the Keep (the Territory's base point), Structure Sites with their kind and starting level, Barracks spawns, the Gate and the width of its gate line, base wall and tower lines, gate walls, hero, troop, production and starting-troop spawns, the Regiment anchor, the Territory's muster and retreat points, flags, the boss and its radius, the merchant and its radius, optionally the trading post of a Kingdom match and the openings of its fence or its yard (`kingdomMerchant`, `kingdomFenceOpenings`, `kingdomYard`; `docs/trading-post-fence.md`), and the Atmosphere.
- **The rules own:** Balance, unit and Structure definitions, sizes and footprints, what the slope and depth limits mean, the derivation of walkability, and every refusal and warning. The Unreal repo's "never implement a rule here" is unchanged.

### The file

- One format, the existing Map export (`docs/map-export-format.md`), at `formatVersion` 2. `pnpm map:export` writes version 2 for coded Maps too, with `source: "coded"`; an authored file has `source: "authored"`. A reader refuses a version it does not know.
- **The exporter writes the `map` part and nothing derived.** Placed things go where they go today (`territories`, `gates`, `fortifications`, `boss`, `merchant`). Terrain is rasters, not shapes:
  - `map.terrain.cell`: 2.5 m, the corner spacing of the default Map. `map.terrain.heights`: one height per corner, as today.
  - `map.terrain.waterSurface`: one entry per corner, the height of the water surface there in metres or `null` where there is no water.
  - `map.terrain.fords` and `map.terrain.bridges`: shapes with a width, as today, with their `crossings` spans.
  - `map.terrain.limits` (optional): `{ maxSlopeDegrees, maxWaterDepth }`. A Map carries its own; a limit it leaves out comes from Balance (`tuning.terrain`, starting values 35 degrees and 0.6 m, to be set by the round-trip test on the default level).
  - No `cliffs` and no `deepWater` shapes, no `lanes`, no `ravines`.
- **The import writes the derived part**: the `terrain` section (`kinds`, `heights`, `walkableGround`, `walkableAtStart`), built by the same code as the coded export. The published file is therefore the same shape the client already reads.

### Walkability is derived in the rules

- Per Terrain cell, from its four corners. *Slope* is the angle of the plane through the cell: the mean rise across the cell in x and in z, combined. The cell is `cliff` when the slope is over the limit. *Depth* is the mean water surface minus the mean ground height; a cell with a corner that has no water is dry. The cell is `deepWater` when the depth is over the limit. A ford or bridge shape overrides both, bridges over fords, cliffs over water, as the paint order is today.
- **The playable ground of an authored Map is its walkable ground**: every cell of the Map's square that is not cliff, deep water, a gate wall strip or an obstacle. The union of arena, base squares and lanes is not applied. The Map's square is still its edge.
- **The overlay shows the rules' answer.** Publish reads `walkableGround` from the published file and the editor draws it. The exporter computes no walkability, so there is one definition. (The owner's note said the exporter computes it; the owner's result, an overlay after every publish, is kept.)
- Heights are sampled every 2.5 m and routes run on a 1 m grid with a margin: a ridge or ditch narrower than a Terrain cell can be invisible to the slope test. The editing guide says so.

### Lanes: an authored Map has none

Read at rules `f9f1f2c`:

- The AI player (`src/game/ai`) never reads a lane. It reads `map.arena` once, for a rally point a third of the way from the Map centre to its base.
- No march or routing code follows a lane. Marches are A* routes over the walk grid (ADR 0001).
- In the rules a lane is three things: a 60 m corridor in the union that makes ground playable (`navigation.ts`); its width as the width of a gate line, read in three places in `structures/gates.ts` and one in `maps/obstacles.ts`; and the subject of one validation check (a lane that meets deep water needs a crossing).
- The remaining readers are the builders of the default Map's Terrain and fortifications and the frozen browser view.

So neither option of the spec is taken: no placed lane markers, and no lanes derived from paths. The three uses are replaced:

- The corridor: by the playable-ground rule above.
- The gate line: each Gate of an authored Map carries `lineWidth` (metres, the full width of its gate line; the Gate marker's property, 60 by default). The rules read the gate line's width from the Gate, and fall back to the lane only on a coded Map.
- The crossing check: by reachability.
- `map.arena`: its centre is the boss's position; its `half`, and each base's `half`, are kept as numbers for clients and are not read by the rules on an authored Map.

The D3 planner (#160), when it needs a way to an enemy, asks the pathfinder for it; it must not depend on lanes.

### Refusals and warnings

The import (`pnpm map:import <file>`) prints one list and exits non-zero on any refusal. Every line names the thing, its Territory and the place (the point, or the cells).

**Refused:**

- A `formatVersion` the rules do not know; a raster whose size does not match the Map's size and cell; a name that is taken.
- A Territory without a Keep point, a Gate, a hero spawn, a troop spawn, a muster point or a retreat point.
- Any of these not on walkable ground: the Keep point, a Structure Site, a Barracks spawn, the Gate, a hero, troop, production or starting-troop spawn, the Regiment anchor, the muster point, the retreat point, the boss, the merchant.
- A base that cannot reach another base or the Map centre; a spawn, muster or retreat point that cannot reach its own Keep. Gates count as open; gate walls and obstacles block.
- An obstacles file the rules refuse (ADR 0006, unchanged).

**Warned, not refused** (refusals on a coded Map today):

- Water within 30 m of a base wall, a Gate or a gate wall, or inside a base.
- A base wall that crosses walkable ground.
- A gate wall that leaves a gap to the Gate's body or does not end in rock; a Gate opening narrower than 8 m.
- A ford or bridge narrower than 8 m, or one that leads nowhere.
- A Keep or Structure Site footprint whose ground varies in height by more than a limit (#169).

There is no symmetry check and no fairness check.

### Loading

- The server reads authored Maps from a directory at start (`--maps-dir`, beside `--obstacles-dir`), runs the same import on each and registers the accepted ones beside the coded Maps. A file it refuses is reported and skipped.
- A lobby that names a Map the server does not have is refused with a reason. The Map still never travels in the protocol: client and server must both have the file. The protocol version does not change.

## Consequences

- `validateMap` gains a mode: the coded Map's checks stay refusals and its symmetry test stays; the replay baseline does not move, because no coded Map changes.
- `MapDefinition` gains the marks an authored Map needs (`source`, `terrain.waterSurface`, `terrain.limits`, a Gate's `lineWidth`) and `lanes` may be empty. `mapLane` may no longer be called by rules code without a fallback.
- The frozen browser view (ADR 0003) draws lanes and is not made to draw an authored Map. Authored Maps are for the Unreal client.
- On an asymmetric Map the AI's rally point (a third of the way from the centre to its base) can fall on blocked ground; the move order is projected to walkable ground as any order is. The D3 planner should choose it by path instead.
- In the Unreal repo the Landscape check changes meaning for an authored Map: it proves the round trip (level to file to derived grid) instead of comparing the level with a file made elsewhere. Generating a level from an export becomes the way to start a Map, and never overwrites a level marked hand-edited unless forced.
- `GLOSSARY.md` gains Coded Map, Authored Map, Lane and Publish; the Unreal repo's project rules replace "never hand-edit" with the rule above.

## Considered options

- *Paint walkability by hand on a Landscape layer.* Rejected by the owner: the picture and the rule could disagree, and every sculpt would need a repaint.
- *The exporter derives walkability.* Rejected: a rule in the client and a second definition to drift from the pathfinder's.
- *A placed lane marker per Territory* (the spec's first choice). Rejected: nothing in the AI or the march code reads a lane, so the marker would be a thing to place, validate and refuse that changes nothing in play.
- *Lanes derived from paths between bases.* Rejected for the same reason; the pathfinder already answers the question when it is asked.
- *Keep cliffs and deep water as shapes drawn in the editor.* Rejected: a second, hand-kept copy of what the Landscape and the water already say.
- *Send the Map from server to client.* Out of scope: both must already have it.

- 2026-12-18 (owner decision): coded Maps keep export format version 1 until the Unreal exporter and reader change in #165; authored Map files are version 2. The terrain limits live in Balance as `tuning.terrain` (35 degrees, 0.6 m); a Map's own `limits` still override them.

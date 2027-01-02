# Map export format (formatVersion 1; authored Maps formatVersion 2)

`pnpm map:export [name] [--out <dir>] [--obstacles <file>]` writes `<dir>/<name>.map.json` (default `dist/maps/default.map.json`). The file is compact single-line JSON plus a trailing newline, deterministic (same Map gives identical bytes). It is produced by `exportMap(name)` in `src/game/core/map-export.ts`. The client consumes the file by Map name; the Map never travels in the network protocol.

## Conventions

- Units are metres (one world unit is one metre). Axes: `x` and `z` are the ground plane; `y` is up (height).
- All grids cover the square `[origin, origin + extent]` on both axes, `origin = -map.size.half`.
- Grid cell `(column c, row r)` spans `x in [origin.x + c*cell, origin.x + (c+1)*cell]`, `z in [origin.z + r*cell, ...]`; its centre is `+ 0.5*cell`. Column index increases with +x, row index with +z. Row 0 is the minimum-z row.
- Grids that are arrays of strings: `array[r]` is row `r`, `array[r][c]` is column `c`. Each array's length equals its `...Rows` and each string's length its `...Columns` (see `terrain.grid`).

## Top level

| Field | Meaning |
|---|---|
| `formatVersion` | `1`. Bumped on any breaking change. |
| `name` | Map registry name. |
| `map` | The whole Map definition as registered (`MapDefinition`): `size`, `arena`, `lanes`, `gates`, `territories` (with `base`, Structure Sites in `structures`, spawns), `merchant` (of a classic match; the optional `kingdomMerchant` is his place in Kingdom, and the optional `kingdomFenceOpenings` the openings of the fence there), `boss`, `labels`, `dressing`, `ravines`, `obstacles`, `minimap`, `cartoon`, the optional `fortifications` (below), and the raw `terrain` shape lists/heights if the Map has Terrain. Points are `{x, z}`. |
| `atmosphere` | `{biome, timeOfDay, weather}` resolved with defaults filled in (`map.atmosphere` may be absent). |
| `terrain` | Derived grids, below. |

## Fortifications

`map.fortifications` (optional, additive: `formatVersion` stays 1) is what clients draw the walls and towers from, and the rules block the ground they stand on (below). One entry per Territory, `{territory, baseWall, baseTowers, gateWall}`, all points `{x, z}` on the ground in metres.

- `baseWall`: an open polyline along the base square's edge. **Base walls block movement** (#216): each segment blocks a strip from its line to 3.5 m outward (away from the base's Keep point), the line itself excluded; where two segments meet at a corner that points outward both run 3.5 m past it. Draw the wall with its inner face on the line. It leaves the lane's mouth open: the straight gap between its first and last point is the lane's full width where the lane crosses the square's edge (it cuts the base's inner corner).
- `baseTowers`: the wall's corner points and the two ends of the gap. Each blocks the ground within 2.5 m of its point (a 16-sided polygon round that circle).
- `gateWall`: two polylines, one each side of the Gate, each from an end of the Gate's 10 m body across the lane to the foot of its bluff. The last point lies at least 2 m inside a `cliff` shape (the gate bluffs, rock rising at least 6 m above the lane), so the wall ends in rock. **Gate walls block movement** (ADR 0004): the rules block a strip 2 m thick centred on each segment of each `gateWall` line (a rectangle per segment, widened by 1 m to either side and, at the joints of a multi-segment line, by 1 m along it), so the drawn wall and the blocked ground are the same thing. The strips are part of `walkableGround` and `walkableAtStart` and nowhere else in the export: `kinds` and `heights` do not change. The gap between the two lines' first points (10 m on the default Map) is the Gate's opening, the only way through the gate line; a closed Gate blocks it. A client may draw the wall as thick as it likes up to 2 m, but must not move or reshape the line.
- The four Territories are exact 90 degree turns of one another. `validateMap` rejects, for each gate wall: a first point off the gate line or more than the Gate's 5 m half body from the Gate's centre (a walkable gap between wall and Gate), a walkable point along it, an end that is not on a cliff or has less than 1.5 m of rock all round, and an opening narrower than 8 m (as wide as a bridge).

Structure Sites of the gold mine, quarry and lumber camp stand outside the base square, on ground that is not in `walkableGround`. The Keep, Barracks and Workshop stand inside it. The gold mine has rock (cliff with real height) behind it and the quarry a cliff face.

## River reaches and crossing spans

`map.terrain.rivers` and `map.terrain.crossings` (both optional and additive: `formatVersion` stays 1, and a Map without them simply has none) are presentation data for clients. They sit inside the `map` object next to the raw shape lists. The rules never read them: the water that blocks movement is `map.terrain.deepWater`, and the walkable crossings are `fords` and `bridges`, which the spans match.

- `rivers`: one entry per river reach, `{name, points}`. `points` is the centreline in **flow order** (the last point is downstream); each point is `{x, z, width}` in metres, `width` being the full width of the water there. Draw flowing water along it and scroll the water from the first point to the last. Reaches share end points where they join. On the default Map: `north stream` and `south stream` flow in from the Map edge to the loop; `north-east branch`, `north-west branch`, `south-west branch` and `south-east branch` are the four arcs of the loop round the central hill (water flows from the north and south streams round to the east and west); `east stream` and `west stream` flow out from the loop to the Map edge. The painted `deepWater` is the union of chords of these centrelines at these widths, so drawn water and blocked ground agree to a terrain cell.
- `crossings`: one entry per ford or bridge, `{kind, territory, start, end, width}` with `kind` `"ford"` or `"bridge"`. `start` and `end` are the middles of the span's two short edges: `start` the end nearer the Territory's base, `end` the end nearer the Map centre. `width` is across the span, so the deck is the rectangle of length `|end - start|` and that width, lying on the matching `fords`/`bridges` shape (a bridge shape is a path whose round end caps reach the span's ends, a ford shape is the rectangle). The span is square to the bank. A ford reaches 3.5 m onto each bank; a bridge reaches 16 m onto each bank, because the ground rises gently from the water, so the deck climbs from the bank over the water as a ramp. A client can draw one continuous bridge model (or a ford bed) from a span instead of a box per cell. `territory` is the Territory whose lane the crossing is on.

Map validation (`validateMap`) keeps the water off the bases: no deep water, ford or bridge within `WATER_CLEARANCE` (30 m) of a base wall, a Gate or a gate wall, or inside a base; every lane section that holds deep water must have a ford, bridge or open ground at least `MIN_CROSSING_WIDTH` (8 m) wide through it; and no ford or bridge may lead nowhere (it must join two separate banks of walkable ground).

## `terrain`

`grid`:

| Field | Meaning |
|---|---|
| `origin` | `{x, z}` world position of the minimum corner (`-half`). |
| `extent` | Side length in world units (`2*half`). |
| `terrainCell`, `terrainColumns`, `terrainRows` | Terrain grid (kinds, heights). `terrainCell` is the Map's Terrain cell size; for a Map without Terrain it is 1 and everything is `open`/flat. |
| `walkCell`, `walkColumns`, `walkRows` | Walkability grid. This is the pathfinding grid's own resolution (currently cell 1), independent of the Terrain cell. |

`kindCodes`: `["open","cliff","deepWater","ford","bridge"]`; the digit in `kinds` indexes this array. Cliffs and deepWater block movement; fords and bridges cross them.

`kinds`: `terrainRows` strings of `terrainColumns` digits `0-4`, on the Terrain grid.

`heights`: `{mode, columns, rows, values}`. `columns`/`rows` are the corner-sample counts (`terrainColumns+1`, `terrainRows+1`). `mode "samples"`: `values` is row-major (z outer): sample `(i, j)` is at `x = origin.x + i*terrainCell`, `z = origin.z + j*terrainCell`, height in world units. `mode "flat"`: `values` is empty and the ground is 0 everywhere (Map with no Terrain or no heights). Between samples the game interpolates bilinearly per cell (`terrainHeightAt`), clamped at the Map edge.

`walkableGround` and `walkableAtStart`: `walkRows` strings of `walkColumns` characters, `1` walkable, `0` blocked, evaluated at each cell centre with the game's own query:

- `walkableGround`: Map geometry (arena, Territory bases, lanes; minus ravines, obstacles) and Terrain blocking only. No Structures.
- `walkableAtStart`: the same with the Map's starting Structure footprints (all Structure Sites) also blocked. Cells that are `1` in ground and `0` here are Structure footprints.

`terrain.solid`: the blocked ground as exact shapes, for a check that has to measure finer than the walk grid's cells. `squares` (`x`, `z`, `half`) and `lanes` (`from`, `to`, `width`) are the playable ground; `polygons` (ravines, obstacles of the Map, gate walls, base walls and towers) are solid. Ground is blocked outside every square and lane, inside any polygon, or on a blocking `kinds` cell: the same answer as `walkableGround`, which samples it once a cell. The obstacles file is not in it. Additive: `formatVersion` is unchanged.

Walkability is a coarse grid answer; the game also checks exact geometry near edges, so treat cell centres as authoritative and edge cells as approximate.

## Obstacles file

The level's solid objects (rocks, trees, props) arrive as `<name>.obstacles.json`: `{ "version": 1, "map": "<name>", "obstacles": [ { "id", "shape": "circle", "x", "z", "r" } | { "id", "shape": "box", "x", "z", "hx", "hz", "yaw" } ] }`, metres in Map coordinates, `yaw` in radians (local +x points to `(cos yaw, sin yaw)` in x/z), `hx`/`hz` half extents. Any obstacle may also carry `territory` (integer, the Map's Territory index, the `site` number: 0 to 3 on the default Map) and `minTier` (1, 2 or 3): it is solid only while the Keep Tier of that Territory's current owner is at least `minTier` (an unowned Territory or a destroyed Keep counts as Tier 1; a captured base follows its captor). No `minTier` means always solid; `minTier` without `territory` is refused. `obstacles:check` and `walkableGround` treat every obstacle as active; `walkableAtStart` only those solid at Tier 1. `pnpm map:export` bakes the file into `walkableGround` and `walkableAtStart` (a cell whose centre is on an obstacle is `0`); the `map` field stays as registered, so `map.obstacles` does not list them. The file used is `--obstacles <file>`, else `$CW_OBSTACLES_DIR/<name>.obstacles.json`, else `maps/<name>.obstacles.json` in the repo, else none. A file the rules refuse (see ADR 0006, "Obstacles from the level") stops the export with the reasons and exit code 1. `pnpm obstacles:check <map> <file>` runs the same check alone: exit 0 when usable, 1 with a line `offending: <id> <id>...` on stdout and the reasons on stderr, 2 on bad usage. `formatVersion` is unchanged.

## Authored Maps (formatVersion 2, ADR 0012)

A Map that comes from an Unreal level is an *authored* Map. Its file has `formatVersion: 2` and a top-level `source: "authored"`. A coded Map's file stays at version 1 with no `source`, byte for byte as before. A reader refuses a version it does not know: `pnpm map:import` accepts version 2 only, with `source: "authored"`.

`pnpm map:import <file> [--out <dir>] [--obstacles <file>] [--grid <file|->]` reads such a file, derives the Terrain kinds and the walk grid, checks the Map, and writes the Map the server can load to `<out>/<name>.map.json` (default `dist/maps`). The written file is the same shape the client already reads (the `terrain` section below is filled in) and can be imported again. It prints one list: `REFUSED: ...` lines (each names the thing, its Territory and the point, and lists the Terrain cells as `(column, row)`) and `WARNING: ...` lines. It exits 0 when the Map is usable and 1 when refused (2 for bad arguments). `--grid <file>` writes the derived walk grid for the editor overlay as JSON (`{name, origin, walkCell, walkColumns, walkRows, walkableGround}`, rows as in `walkableGround` below); `--grid -` prints it to stdout and sends the list to stderr. `--obstacles <file>` bakes an obstacles file in and refuses the Map when the rules refuse that file.

What the file holds, in `map` (the exporter writes this and nothing derived):

- `size.half`, `boss` and `merchant` (`{x, z, radius}`), `atmosphere` (optional), `territories` (as above; required per Territory: `base` with `half` (the Keep point), `regimentAnchor`, `heroSpawn`, `troopSpawn`, `rally` (the muster point), `retreat`; `startingTroops`, `productionSpawns`, `debugSpawns`, `flagPositions`, `structures` default to empty), `gates` (one per Territory, each with `lineWidth`, the full width in metres of its gate line, 60 when left out), `fortifications` (optional), `kingdomMerchant` (optional, `{x, z}`: where the trading post of a Kingdom match stands, when not at `merchant`; its radius is Balance), `kingdomFenceOpenings` (optional, a list of at least one `{x, z}`: the middles of the openings in that post's fence, on the rim 15 m from it; one toward each base when left out; `docs/trading-post-fence.md`), `kingdomYard` (optional, and not together with `kingdomFenceOpenings`: a fenced yard for that post, `{outline, gates, path, sellingSpot}`: its four corners in order, the middles of its gates on the outline, the Caravans' path as a list of points from one gate to another, and the point on it where they sell; each point `{x, z}`; same document, "A yard"). `arena`, `labels`, `dressing`, `ravines`, `obstacles`, `minimap` and `cartoon` may be left out and are filled with defaults. There are no `lanes`.
- `terrain`: `cell` (2.5 m), `heights` (one per corner, `(columns+1)^2` numbers, row-major with z outer, as `heights.values` below), `waterSurface` (the same layout: the water surface height in metres at each corner, or `null` where there is no water), `fords` and `bridges` (shapes with a width, as above), optional `rivers`, `crossings`, and `limits` (`{maxSlopeDegrees, maxWaterDepth}`, default 35 and 0.6). No `cliffs` or `deepWater` shapes: a non-empty list is refused.

How the rules derive walkability, per Terrain cell from its four corners: *slope* is the angle of the plane through the cell (the mean rise across it in x and in z, combined); over `maxSlopeDegrees` the cell is a `cliff`. *Depth* is the mean water surface minus the mean ground height; a cell with a corner that has no water is dry; over `maxWaterDepth` the cell is `deepWater`. A ford or bridge shape overrides both (bridges over fords, cliffs over water). The playable ground is the walkable ground inside the Map's square (no arena, base or lane union).

Refused: an unknown version or a source other than authored; a name that is `default` or taken; a raster that does not match `size.half` and `terrain.cell`; a Territory without a Keep point, muster point, retreat point, hero or troop spawn, or Gate; the Keep, a Structure Site, a Barracks spawn, the Gate, a hero, troop, production or starting-troop spawn, the Regiment anchor, the muster or retreat point, the boss, the merchant or `kingdomMerchant` on blocked ground (base walls, towers, gate walls and obstacles count); `kingdomFenceOpenings` that is empty, has a point more than 2 m off the rim or two openings (6 m wide) that overlap; `kingdomYard` together with `kingdomFenceOpenings`, or a yard that is not sound, stands on blocked ground, or has a gate or path Caravans cannot use (the list is in `docs/trading-post-fence.md`); with `kingdomMerchant` or `kingdomFenceOpenings`, a base from which a Caravan cannot reach the Kingdom trading post through an opening of its fence; a base that cannot reach another base or the Map centre (the boss); a Structure Site, Barracks spawn, hero, troop, production or starting-troop spawn, Regiment anchor, muster or retreat point that cannot reach its own Keep; an obstacles file the rules refuse. Warned only: water near a base wall, a Gate or a gate wall; a gate wall that leaves a gap or does not end in rock, or a Gate opening under 8 m; a ford or bridge under 8 m wide or that leads nowhere. There is no symmetry or fairness check.

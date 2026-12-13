# Map export format (formatVersion 1)

`pnpm map:export [name] [--out <dir>]` writes `<dir>/<name>.map.json` (default `dist/maps/default.map.json`). The file is compact single-line JSON plus a trailing newline, deterministic (same Map gives identical bytes). It is produced by `exportMap(name)` in `src/game/core/map-export.ts`. The client consumes the file by Map name; the Map never travels in the network protocol.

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
| `map` | The whole Map definition as registered (`MapDefinition`): `size`, `arena`, `lanes`, `gates`, `territories` (with `base`, Structure Sites in `structures`, spawns), `merchant`, `boss`, `labels`, `dressing`, `ravines`, `obstacles`, `minimap`, `cartoon`, and the raw `terrain` shape lists/heights if the Map has Terrain. Points are `{x, z}`. |
| `atmosphere` | `{biome, timeOfDay, weather}` resolved with defaults filled in (`map.atmosphere` may be absent). |
| `terrain` | Derived grids, below. |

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

Walkability is a coarse grid answer; the game also checks exact geometry near edges, so treat cell centres as authoritative and edge cells as approximate.

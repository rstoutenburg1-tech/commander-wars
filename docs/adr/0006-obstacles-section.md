## Obstacles from the level

(Section for ADR 0006, ticket #131. To be folded into `0006-playtest-2-gates-hero-obstacles-formations.md` at merge.)

Every solid object in the Unreal level blocks troops, wherever it is placed. The rules cannot read the level, so the level build writes an **obstacles file** per Map, `<name>.obstacles.json`, and the rules read it:

```json
{ "version": 1, "map": "default", "obstacles": [
  { "id": "dress-0001", "shape": "circle", "x": 12.5, "z": -40.0, "r": 1.6 },
  { "id": "hand-0007", "shape": "box", "x": 3.0, "z": 9.0, "hx": 1.5, "hz": 0.8, "yaw": 0.6 }
] }
```

Metres in Map coordinates (x/z on the ground). A box's `hx`/`hz` are half extents along its local x and z axes and `yaw` (radians, default 0) turns them: local +x points to `(cos yaw, sin yaw)` in (x, z). `id` is unique in the file. At most 20,000 obstacles.

**Same mechanism as Map `obstacles`.** Each obstacle becomes a blocking polygon (a box as its four rotated corners, a circle as a 16-sided polygon that circumscribes it, so it never covers less than the object) appended to the Map's blocked ground (`mapWithObstacles`). Walkability, routes, projection and the `walkableGround` export then see it with no new mechanism, as they see the gate wall strips (ADR 0004). Units never end a step inside one (the existing step rules); a unit found inside one when the match is created is moved to the nearest free ground it can walk to (`createWorld`, buildings keep their place). The 1 m grid keeps its half cell of clearance round every polygon, as for footprints.

**Loading.** The server reads the file when a match is created (`obstaclesForMatch`, `server/obstacles.ts`): from the directory given by `--obstacles-dir` or the `CW_OBSTACLES_DIR` environment variable when the file is there (the option wins over the variable; the solo local server uses it), otherwise from `maps/<name>.obstacles.json` in the repo. A missing file means no obstacles.

**Validation.** `checkObstacles(map, file)` (pure, `src/game/maps/obstacles.ts`) refuses a file when any obstacle overlaps a Gate passage (the Gate's opening plus the unit radius, 8 m deep each side of the Gate's plane), a spawn, anchor, rally, retreat, starting-troop, production, debug or barracks spawn point (each with the 1 m unit radius), a Structure Site footprint (grown by the unit radius) or the Keep, or when a hero or troop spawn can no longer reach its Gate or the Map centre (checked only for pairs that connect without the file; the obstacle that first cuts the connection is named). A refused file is not used: the match starts without it and the refusal and its reasons are logged. `pnpm obstacles:check <map> <file>` runs the same check and exits non-zero, printing the offending ids, for the Unreal build to call; `pnpm map:export` bakes a checked file into `walkableGround` and `walkableAtStart` (and refuses a bad one).

**Cost.** The navigation grid buckets the blocking polygons on a 16 m grid so a query only looks at nearby ones; with 1,500 obstacles a cold grid build and first route take about 0.1 s (it took about a minute testing every polygon for each of the grid's 390,000 cells).

**Considered options.**
- *Have the level export blocking cells instead of shapes.* Rejected: the grid is a rules detail; shapes in metres survive a change of cell size and let the build check them.
- *Check only at export.* Rejected: the server can be pointed at any directory, so it checks at load too.
- *Fail the match when the file is bad.* Rejected: a bad level file must not stop a game; the owner sees the logged refusal and plays on the bare Map.

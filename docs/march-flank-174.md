# Does facing the walk (#174) change Cohesion lost to flank and rear hits?

Follow-up to #174, asked before the Utility AI work (ADR 0014) tunes Cohesion. Test: `tests/march-flank.test.ts` (scripted, no AI player, default Map and Balance).

> Since #192 there is one rule: a Move that is attacked stops and fights back. The "before" and "off" columns below are history and can no longer be run; the test keeps the "stands" and "fights" columns.

## Verdict

**The same, to the last decimal, in all 16 runs.** Facing the way a troop walks instead of toward its own place does not change how much Cohesion a marching Regiment loses to flank and rear hits, nor soldiers lost, nor when it routs.

Why, from the code (not only from the numbers):

- A blow on a formed Regiment is classed front, flank or rear by `formationBlow` (`src/game/combat/routing.ts`) against **`Regiment.facing`**, not the struck troop's `facing`. `Regiment.facing` is set when the order is given (`orderRegiment`, bearing from the anchor to the goal, or the ordered facing) and by Follow; no troop's facing feeds it.
- Troop `facing` is read by no rule except one: a **routing** soldier takes `routing.rearDamageMultiplier` damage from behind, judged against its own facing (`formationBlow`, routing branch). That changes damage, and Cohesion only indirectly through casualties. In the 5 runs here that rout, the soldier counts and times are still identical.
- So the 17 -> 23 routs and 309 -> 596 rear-hit Cohesion in the two uncontrolled AI matches were not caused by this change through the Cohesion rules. The change moved the replay (troop facing is on the wire, so the baseline was regenerated), but a match that differs in length or in any chaotic detail is not comparable. Do not tune Cohesion against that pair.

## Scenarios

Team 0 marches 8 troops of one kind on a `move` order (a marching troop never fights back); team 1 attacks with 6 of one kind. Kinds: footman and archer for both. Melee attackers get `advance` (they chase), archers `hold` and shoot. 80 s (90 s for d), 20 ticks a second, full `step`. The rules hold no random number, so no seed exists; the runs repeat exactly (the test asserts that).

- (a) (-70,0) to (70,0), attacker at (0,14), to the side.
- (b) same march, attacker at (-82,0), behind the start.
- (c) control: (-70,0) to (30,0), attacker at (45,0) in front.
- (d) (148,-132) to (-35,-141): the route bends round an obstacle near (85,-98). Walk and own-place bearing differ by about 23 degrees on average (up to 100 at the bend), against 2 to 3 degrees in a, b, c. Attacker at (80,-82).

Losses are Cohesion fall by cause from the ledger (`flankHit`, `rearHit`, `casualty`; rout and rally entries and recovery excluded), over the whole run. Cohesion floors at 0, so 100 means "lost it all", not an exact amount; the rout time then tells more.

## Before and after

"before" = the same file run unchanged on `69d7ddb^` (8723a24), "after" = this branch. Cell: total (f flank, r rear, c casualty) soldiers lost, rout time.

| scenario | marcher | attacker | before | after |
|---|---|---|---|---|
| a side | footman | footman | 100 (f2 r98 c0), 0 lost, rout 77.7 | same |
| a side | footman | archer | 2.5 (f1 r1.5 c0), 0, no rout | same |
| a side | archer | footman | 100 (f1 r90 c9), 3, rout 60.15 | same |
| a side | archer | archer | 1 (f1 r0 c0), 0, no rout | same |
| b rear | footman | footman | 95.5 (f0.5 r87 c8), 1, no rout | same |
| b rear | footman | archer | 1.5 (f0 r1.5 c0), 0, no rout | same |
| b rear | archer | footman | 90 (f0 r90 c0), 0, no rout | same |
| b rear | archer | archer | 1.5 (f0 r1.5 c0), 0, no rout | same |
| c front (control) | footman | footman | 100 (f0 r100 c0), 3, rout 60.45 | same |
| c front (control) | footman | archer | 0, 0, no rout | same |
| c front (control) | archer | footman | 100 (f1.5 r82.5 c16), 4, rout 50.2 | same |
| c front (control) | archer | archer | 0, 0, no rout | same |
| d bend | footman | footman | 1.5 (f0 r1.5 c0), 0, no rout | same |
| d bend | footman | archer | 11 (f1.5 r1.5 c8), 1, no rout | same |
| d bend | archer | footman | 100 (f3.5 r66 c30.5), 5, rout 84.25 | same |
| d bend | archer | archer | 10.5 (f1 r1.5 c8), 1, no rout | same |

The test prints the full table (with facing and walk angles) when run.

## How "before" was produced

By running the unchanged test file in a temporary worktree of `69d7ddb^` (8723a24, the commit just before #174's code change `69d7ddb`; removed afterwards). That is the real old code, so it is exact. In that run the mean angle between facing and own-place bearing was 0.1 to 0.5 degrees (the old rule), in this branch 1.8 to 23 degrees (it follows the walk), so the scenarios do exercise the difference.

The cheaper switch also exists and is printed beside the real numbers: setting `tuning.steering.marchFaceMinStep` to 1e9 makes the new code always take its fallback (toward the move goal). It gave the same numbers in all 16 runs, but it is only an emulation (facing is set after the step, toward the goal rather than the own place), so the frozen real numbers are the "before".

## What the test asserts

Only: the same scenario twice gives the same numbers; the bend really bends (walk off own-place bearing over 10 degrees); the control (c) is unchanged between old and new (total within 2 Cohesion, soldiers lost within 1; it is in fact identical).

## Not proven

- Only these 16 runs, two kinds, one Map, line formation, one attacker type per run. Other formations (wedge, column) and mounted kinds were not run.
- Cavalry or a hero in the Regiment, and a routing Regiment's rear-damage multiplier, were not isolated: no case separated them.
- A rule change is not proposed. If Cohesion should depend on where a troop faces, that is a design decision (today the Regiment's facing decides the side, which is stable and does not wobble with each troop's walk).

## Attacked on the march (#217)

ADR 0014 amendment 1 (owner, 2026-12-19): a Regiment under a Move that is attacked stops marching and fights back; it can then be routed; when the fight is over it takes up its Move again. It is built behind `utility.switches.attackedOnMarch` (off by default; needs `engageHold`, validated). The scenarios above are unchanged and still run with every switch off; the test `#217: the scenarios with attackedOnMarch on ...` in `tests/march-flank.test.ts` runs the same 16 with both switches on and prints the table. `CW_MARCH_ON_JSON=<file>` writes it as JSON.

Cell: total Cohesion lost (f flank, r rear, c casualty), soldiers lost, rout time, time every living marcher stood at its place. Three columns:

- **off**: the table above (switch off; the marcher is never able to strike).
- **stands**: the switch on, the scenario as it is. The marching team has `autoTracking` off here (as in the scenarios), so its troops stop but strike nobody (a troop with no auto-tracking never picks a target; this is the old rule, not new).
- **fights**: the switch on and the marching team's `autoTracking` on, the default of a real match: the marcher stops and strikes back.

| scenario | marcher | attacker | off | stands | fights |
|---|---|---|---|---|---|
| a side | footman | footman | 100 (f2 r98 c0), 0 lost, rout 77.7, arr 60.4 | 0, 0 lost, no rout, arr 52.75 | 9 (f1 r0 c8), 1 lost, no rout, arr 52.75 |
| a side | footman | archer | 2.5 (f1 r1.5 c0), 0, no rout | same | same |
| a side | archer | footman | 100 (f1 r90 c9), 3, rout 60.15, arr 43.65 | 73 (f4.5 r4.5 c64), 8, no rout, arr 37.75 | 0, 0, no rout, arr 37.75 |
| a side | archer | archer | 1 (f1 r0 c0), 0, no rout | 0, 0, no rout | 12.5 (f4.5 r0 c8), 1, no rout |
| b rear | footman | footman | 95.5 (f0.5 r87 c8), 1, no rout | 87.5 (f4.5 r75 c8), 1, no rout | 91 (f6 r69 c16), 2, no rout |
| b rear | footman | archer | 1.5 (f0 r1.5 c0), 0, no rout | same | same |
| b rear | archer | footman | 90 (f0 r90 c0), 0, no rout | 100 (f2 r90 c8), 6, rout 23.4 | 34.5 (f4 r22.5 c8), 1, no rout |
| b rear | archer | archer | 1.5 (f0 r1.5 c0), 0, no rout | 1.5, 0, no rout | 37 (f0 r21 c16), 2, no rout |
| c front (control) | footman | footman | 100 (f0 r100 c0), 3, rout 60.45 | 88 (f6 r18 c64), 8, no rout | 23 (f7 r0 c16), 2, no rout |
| c front (control) | footman | archer | 0, 0, no rout | same | same |
| c front (control) | archer | footman | 100 (f1.5 r82.5 c16), 4, rout 50.2 | 74.5 (f3 r7.5 c64), 8, no rout | 0, 0, no rout |
| c front (control) | archer | archer | 0, 0, no rout | same | same |
| d bend | footman | footman | 1.5 (f0 r1.5 c0), 0, no rout | 0, 0, no rout, arr 86.25 | 0, 0, no rout |
| d bend | footman | archer | 11 (f1.5 r1.5 c8), 1, no rout | 77.5 (f13.5 r0 c64), 8, no rout, arr 38.4 | 77 (f7.5 r13.5 c56), 7, no rout |
| d bend | archer | footman | 100 (f3.5 r66 c30.5), 5, rout 84.25 | 51.5 (f2 r1.5 c48), 6, no rout, arr 63.65 | 0, 0, no rout, arr 80.35 |
| d bend | archer | archer | 10.5 (f1 r1.5 c8), 1, no rout | 32 (f0 r0 c32), 4, no rout | 12.5 (f4.5 r0 c8), 1, no rout |

How to read it:

- With the marching team fighting back, no run routs: the marcher strikes back, where the old marcher (which fights nothing) routed in five of the 16. Rear-hit Cohesion falls sharply (a Regiment that stops and turns is hit less from behind than one that walks away with its back to the enemy).
- Standing still without striking back ("stands") is worse for casualties in some runs (c front, footman/footman: 8 lost against 3) and is not a rule, only the column that shows what the stop alone does. The arrival time in a few "stands" and "fights" cells is not comparable: a Regiment that stops, fights and then marches on arrives later or, in some runs, not within the 80 s (`-`), and the cells where a routed Regiment's troops run home "arrive" at their old place early (b rear archer/footman, 1.95 s in the full table).
- Only these 16 runs, one Map, line formation. The "fights" column is the realistic one; "off" is what the rules still do with the switch off.

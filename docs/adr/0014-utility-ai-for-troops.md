# Utility AI for troops

Status: Accepted, 2026-12-19 (#183, plan #159). The owner agreed the five points under "Agreed by the owner" as written; the marks **[Owner]** show where they apply.

Owner request after the playtest of 2026-12-16: "All troops should be designed with Utility AI architecture. Troops should act based on in-game context." Today a Regiment's behaviour is a set of hard switches: the order it holds (`Regiment.movement`), its engagement doctrine (`Regiment.engagement`: aggressive, defensive, charge, read for aggro and leash in `combat.ts` and for the charge bonus in the damage rule), whether it is Engaged (ADR 0007), whether it is Routing (ADR 0010, `routing.ts`), whether its hero is Joined (ADR 0008), plus special cases for rams, catapults and the boss. This ADR fixes the names and the design so the build tickets (#184 to #193) need no further design decisions. Where it gives a number it is a starting value, to be set by the harness (#191) and kept in Balance (one block, `utility`).

## Decision

- **A Regiment chooses.** A few times a second every Regiment scores a fixed list of **Behaviours** against its situation and does the best-scoring one that its order allows. A troop still makes only the small local choices it makes today (which enemy in reach to strike, which gap or ring place to take, the sidestep of ADR 0007, the re-dealt place or queue at a locked Gate of #212). Nothing is scored per troop. ADR 0007 (Engaged Regiments fight as individuals) therefore stands unchanged for troops: see "The engagement doctrine".
- **One path to the troops.** A Behaviour acts only by setting the Regiment's *effective order* (`movement`, `goal`, `target`) through the functions the player's orders use (`orderRegiment`, `updateRegimentGoals`) and by the existing `garrisonUnit` and `leaveTower`. It never writes a position or a damage, and it writes Cohesion only through `changeCohesion` with a cause from the closed list of #177. Moving is still `moveUnit` (ADR 0009), so solid ground holds for every Behaviour.
- **The player stays in command.** The player's order is kept apart from what the Regiment is doing (see "State"). An order limits the Behaviours that may be scored (the Stance) and is never overruled. Only Rout, which the rules already let override orders (ADR 0010: a Routing Regiment ignores orders), takes a Regiment off its order.
- **No fog of war and no new randomness.** Considerations may read the whole World, as the rules do. Nothing here uses a random number.

## Names

- **Behaviour** is what a Regiment scores and does. The rules already say "action" for what a player sends (`GameAction`, `applyAction`), ADR 0013 says "Task" for a planner step and "Goal" for what an AI player wants, and "mode" is already a gate word. "Behaviour" is none of these. The code type is `Behaviour`; its ids are the lower-case names below.
- **Consideration** is one input to a Behaviour: a pure function of the World for one Regiment, returning 0 to 1. It is not scored on its own: it passes through a response curve and the curve's output is multiplied into a Behaviour's score.
- **Stance** is what an order, with the Regiment's engagement doctrine, allows: for each Behaviour *forbidden*, *allowed* or *forced*, and a weight. It is a lookup in a Balance table, not a Consideration (the spec lists Stance among the Considerations; it is a filter on the Behaviours, and the doctrine's weight is part of it).
- The engagement doctrine (aggressive, defensive, charge) stays a player setting. It is an input to the Stance, and its `aggro` and `leash` are read by the proximity Consideration. It is not a second system. It has no glossary entry; this ADR uses "the doctrine" in text only.
- Words to avoid, as in the glossary: morale (use Cohesion), fleeing and panic (Routing), soldier (troop), army for a Regiment.

## Behaviours

A Behaviour has an id, a weight (Balance), a list of (Consideration, curve) pairs and an effect. Its score is the product of its curved Considerations times its weight. The order of the list below is the fixed order that breaks ties (the first wins).

### For a Regiment

| Behaviour | Scores higher with | Effect on the Regiment |
|---|---|---|
| `hold` Hold formation | nothing: a floor weight, so something always scores | effective order `hold` where it stands, re-formed if it was marching |
| `march` Carry out the order | no enemy near; the order's goal still to reach | the effective order is the player's own (`move`, `advance`, `attack`, `follow`) to the order's goal |
| `engage` Advance to engage | enemy near, force ratio up, Cohesion up | effective order `attack` on the nearest enemy troop within the engage reach; the goal leaves the road; the order's goal is kept to return to |
| `charge` Charge | as Engage, a mounted share, an unbraced front, the doctrine `charge` | as Engage, at the run-up the charge bonus needs; the bonus itself stays the combat rule (travel and `CHARGE_WINDOW`) |
| `shoot` Shoot | ranged troops with an enemy in range, nothing closing | effective order `hold` at the place; ranged troops fire from where they stand, melee troops hold the front |
| `stepback` Step back | ranged share up, enemy closing, a clear way back | effective order `move` a short way back (`stepBackDistance`), formation kept; the Regiment then resumes `shoot` |
| `fallback` Fall back in order | Cohesion down, force ratio down, flank or rear threat | effective order `move` toward home (`fallBackDistance`), formation kept; under a Retreat order, the order's own `retreat` to the muster point |
| `rout` Rout | Cohesion at the rout threshold, force ratio down, rear threat; not at home, not near the hero | the rout of ADR 0010: effective order `retreat`, formation dropped, the `routing` mark set |
| `rally` Rally | the rally rules of ADR 0010 met | the rally of ADR 0010: Cohesion `routing.ralliedCohesion`, hold and re-form; `hold` is then the current Behaviour |
| `defend` Defend the base | base threatened, at home | engage enemies inside the base; hold the Gate (stand inside it) when the enemy is at the Gate and not inside |
| `pursue` Pursue | beaten enemy near, force ratio up, pursuit not spent | effective order toward the nearest Routing enemy troop, formation kept; ends `pursueLimit` from where it began, then `march` returns it to its order |
| `regroup` Regroup with the hero | hero far, nothing urgent | effective order `move` toward the hero. It does not Join the hero: Joined stays what orders make it (ADR 0008) |
| `garrison` Garrison | base threatened, an open gate tower, troops of the kinds flagged `aiGarrison` | those troops (up to `gates.capacity`) go up with `garrisonUnit`; they come down with `leaveTower` after `garrisonQuiet` seconds without a threat |

As built in #187 (switch `shoot`): `shoot` is an effective `hold` at the place, except under a Hold (already held) or an Attack (the order is kept, so the target is not lost). `stepback` is an effective `move` `stepBackDistance` directly away from the nearest enemy that can close, facing kept, and is taken again on arrival while the enemy still closes. The group also scores `march`, so it stands alone with `engageHold` off. A new Consideration, Enemy closing, is 0 with no melee enemy within `closingRadius` of a ranged troop, rises to 1 just short of contact and is 0 in contact; enemy archers and artillery do not close. Way back is one fit test at the step-back point plus a same-ground test. A change to or from `shoot` or `stepback` is not held while Engaged, because a ranged Regiment is Engaged by its own reach (ADR 0007). The weights (4 each, `closingRadius` 12 m, `stepBackDistance` 8 m) are starting values, not tuned. First harness reading of decision time with three switches on: about 0.69 ms mean and 10 ms worst per tick, over the budget proposed below; not yet resolved.

`stepback` is not in the spec's list: the spec has one "fall back" for both a losing Regiment and a ranged Regiment keeping its distance, and their Considerations are opposite (a ranged share and a closing enemy against a bad Cohesion and bad odds). `march` is also new: the spec has no Behaviour that simply carries out a Move or Advance.

### For a unit with no Regiment

Each decides with the same scorer on the same cadence, from its own short list.

| Unit | Behaviours |
|---|---|
| **Hero** not Joined (any player's) | `hold`, `march` (its order), `engage` (enemies within its awareness, while its order allows), `withdraw` (health below `retreatHp`, toward the Keep), `escort` (stay with the Regiments nearest it: today's `marchWithArmy` rule) |
| **Boss** | `guard` (stay at its post), `engage` (an attacker inside its leash circle), `return` (back to its post when none is). It never routs and has no order. The smash stays the timer in `objectives.ts` |
| **Siege engine** | a troop of a Regiment (a ram in `tuning.ai.ramRegiment`, artillery in `artilleryRegiment`), not a unit with none, but it decides for itself: `station` (keep its rear place), `strike` (ram: a Structure or a gate with no defender at the passage; catapult: fire in range, outside its minimum range), `pullback` (an unescorted enemy troop within `engineDanger`: toward its Regiment). Engines are few and are counted in the budget |

A Keep, a gate and a garrisoned troop do not decide; their shooting stays as it is.

## Considerations

Each is evaluated once per decision for one Regiment. Its troops are those of `regimentTroops` (formed, not garrisoned, not detached): recruits waiting at the Rally Point of a Routing Regiment (#180) and troops the player has detached are not counted. A Consideration that looks at the enemy reads troops and heroes only, never Structures, gates or Keeps, so a Regiment queued at a locked Gate (#212) or striking a Structure does not have an "enemy near" and stays not Engaged. Distances are measured as the rules measure them and use the spatial hash the combat step already builds, so a Consideration is one bounded scan per decision, never one per troop per tick.

| Consideration | 0 means, 1 means | From |
|---|---|---|
| Cohesion | 0 at Cohesion 0, 1 at 100 | `Regiment.cohesion` / 100 |
| Strength left | 0 none, 1 as strong as it has been | living troops over the most it has had since it formed (a new rules-side peak) |
| Force ratio | 0 outnumbered, 0.5 even, 1 no enemy near | own power over own plus enemy power of troops within `forceRadius` (40 m) of the anchor, own side including allied Regiments; power is hit points times damage |
| Flank or rear threat | 0 none, 1 all the enemy power near is behind it | enemy power in the flank and rear arcs of the Regiment's facing (the arcs of `hitSide`: rear full, flank half) over all enemy power within `forceRadius`; 0 with none |
| Enemy proximity | 1 within the doctrine's `aggro`, falling to 0 at `proximityFactor` (3) times its `leash` | nearest enemy troop or hero to any of its troops. The only place `doctrine.*.aggro` and `leash` are read for this; they are not copied |
| Distance to base | 1 at home, 0 at `homeFalloff` (60 m) beyond it | home as ADR 0010 and its 2026-12-18 decision have it: the whole base (`isHome`), or within `routing.musterRadius` of the muster point |
| Hero near | 1 Joined or within `routing.heroRadius`, 0 at `heroFalloff` (60 m) or with no hero alive | the Team's hero and the Regiment's troops |
| Under fire without reply | 1 every troop can be hit by an enemy none of ours can hit back, 0 none | enemy ranged and artillery troops within range of ours, and our troops with an enemy in weapon range |
| Reply ready | 0 no troop has an enemy in weapon range, 1 all do | ranged troops (for Shoot) |
| Ranged share | 0 none, 1 all ranged | the Regiment's troops |
| Way back | 0 shut, 1 clear | walkable ground `stepBackDistance` behind the Regiment, by the query `slotGround` uses (one test, no search) |
| Mounted share | 0 none, 1 all cavalry | the `cavalry` flag |
| Charge opening | 0 the enemy front is braced (`bracedAgainst`), 1 soft | enemy troops in reach |
| Base threat | 0 none, 1 enemy power inside the walls or at the Gate as large as the Regiment's | enemy troops within `defendRadius` of the Keep or inside the base square |
| Tower open | 0 no tower or full, 1 an open place within `gates.garrisonDistance` | `w.gates` |
| Beaten enemy near | 0 none, 1 all the enemy power within `pursueRadius` is Routing | `Regiment.routing` of the enemy Regiments |
| Pursuit spent | 0 not begun, 1 at `pursueLimit` from where it began | rules-side start point |
| Rally ready | 1 when any rally rule of ADR 0010 holds, else a ramp | the rules of `routing.ts` as one Consideration: troops home (`routing.homeShare`), quiet time (`routing.rallySeconds`, or `heroRallySeconds`) with no enemy within `routing.quietRadius`, rout longer than `routing.maxSeconds`; it takes the largest of the three ramps |

**Ammunition**, which the spec lists, is dropped: no kind has any in the rules (`support.ts` has "siege ammunition", a damage buff, and nothing counts shots). It joins when a kind gets some.

**Response curves.** A Consideration passes through one curve of a fixed set, `linear`, `step`, `quadratic` and `logistic`, with shape numbers in Balance (`from` and `to`, or `midpoint` and `steepness`; `invert`; and a `floor`, the lowest it may return). The `logistic` curve is the plain-arithmetic sigmoid `0.5 + 0.5 * s / (1 + |s|)` with `s = steepness * (x - midpoint)`, not an exponential: see Scoring. A `floor` above zero lets a Consideration lower a Behaviour but never forbid it; forbidding belongs to the Stance.

## Stance

An order maps to a row of the Balance table `utility.stance`. F is forced (the only Behaviour scored), A allowed, a dash forbidden. A Move that has been carried out stays a Move: the Regiment stands where it arrived and starts no fight (amendment 2 below). Rout and Rally are allowed under every order but a Retreat (amendment 1 below), since a Routing Regiment ignores orders (ADR 0010).

| Order | hold | march | engage | charge | shoot | stepback | fallback | defend | pursue | regroup | garrison |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Move | - | F | - | - | - | - | - | - | - | - | - |
| Advance | A | A | A | A | A | A | A | A | A | A | A |
| Hold | A | - | - | - | A | - | - | - | - | - | - |
| Attack (target) | - | A | - | A | A | - | - | - | - | - | - |
| Follow | A | A | - | - | A | - | - | A | - | - | - |
| Retreat | - | - | - | - | - | - | F | - | - | - | - |

The doctrine then weights the allowed Behaviours (`utility.doctrineFit`; 0 forbids): `aggressive` favours engage, charge and pursue; `defensive` favours hold, shoot, stepback and defend and forbids charge and pursue; `charge` allows `charge` (only a Regiment with a mounted share) and favours engage.

1. **An order is never overruled.** The scorer never returns a forbidden Behaviour and always returns the forced one. A Hold never advances; a Retreat always withdraws; a Move marches to its goal and starts no fight on the way, but a Regiment attacked on the march stops and fights back (amendment 1 below); an Attack stays on its target while it is alive and reachable.
2. **A Hold stays held, also at home [Owner].** The spec's story 13 (a Hold is always obeyed) and its ticket #189 ("a Regiment at base with an enemy inside the walls engages it, whatever its last order short of Retreat") disagree. This ADR keeps the Hold: a Regiment on Hold at home does not leave its place, but its troops strike what comes within the Hold's reach, as they do today (`holdAwarenessBonus`). `defend` is allowed under Advance and Follow only. #189 is then to read "whatever its last order but Retreat, Hold and a Move not yet carried out".
3. **An Attack is not given up [Owner].** The spec's story 6 (a Regiment that is losing falls back before it breaks) and story 15 (an Attack keeps the Regiment on its target while it is able) disagree for an Attack order. This ADR obeys the Attack: no `fallback` under it. An Advance, the order a right-click and the AI player give by default, leaves the Regiment the discretion. Rout is the one way off an Attack.
4. **A new order takes effect at once.** It forces a decision on the next tick and waives the commit time (see Stability).
5. **A Routing Regiment refuses orders as ADR 0010 and #158 have it.** The refusal, `reason: "routing"` and the recruits' waiting are unchanged.

### Amendment 1: attacked on the march (owner, 2026-12-19)

The owner decided: when a Regiment is marching and gets attacked, it stops marching and fights back; once it is fighting it can be routed. This replaces "fights nothing on the way" and closes the gap that a forced `march` could never lose to `rout`.

- Under a Move, `march` is forced only while the Regiment is not attacked. Attacked means the rules state Engaged (a troop of the Regiment has been struck, ADR 0007).
- While it is Engaged under a Move, the Move row reads: `engage` and `shoot` allowed against its attackers, `rout` and `rally` allowed, `march` not forced. It does not seek out enemies that have not attacked it.
- As built in #217: `hold` is also allowed in that row (Balance row `stance.moveEngaged`), so a Regiment too outnumbered to score `engage` still stops; the stop is an effective Advance to its own anchor, so troops strike what is in reach (ADR 0007); troops strike back only when their player has `autoTracking` on, as today; the Regiment may march up to one decision interval (0.25 s) after the first blow.
- This changes what the rules do today, so it is built behind its own switch and ticket (#217), after #186 and before #188.
- When the fight is over (the Regiment is no longer Engaged) it takes up its Move again (owner, 2026-12-19).
- **A Regiment that is already retreating does not rout** (owner, 2026-12-19). Under a Retreat, `fallback` stays forced and `rout` is forbidden; this is the one exception to "Rout and Rally are allowed under every order". Where this differs from what the rules do today it is built with Routing in #188, behind that ticket's switch.

### Amendment 2: a finished Move, and how engage is carried out (owner, 2026-12-19)

- **A Regiment that has finished a Move stays put.** It is not read as an Advance: it starts no fight and fights back only when attacked (amendment 1). A Move means "go there and stand"; an Advance is the order for "go there and fight". Found in #186: read as an Advance, a Regiment that had just arrived marched three leashes at an enemy.
- **`engage` is an effective `advance` toward the nearest enemy troop,** not an `attack` on it. An Attack on one troop gives every soldier the same target and skips the individual target choice and queueing of ADR 0007.

## Scoring, determinism and stability

- **Scoring.** For each Behaviour the Stance allows: `score = weight * doctrineFit * product(curve(consideration))`. The highest wins. A forced Behaviour is chosen without being scored against others (its score is still written to the debug read-out); a forbidden one is not scored.
- **Plain arithmetic.** The scorer and the curves use `+ - * /`, comparisons, `min`, `max`, `abs` and square roots only: no `exp`, `log`, `pow`, `sin`, `cos` or `atan2`. The standard library does not promise the same last digit for those on every machine, and a score on a tie boundary could then differ between the server and a replay. The Considerations read geometry only with the functions the rules already use (`distance`, `hitSide`) and add none.
- **Order of work.** Regiments decide in the order of `w.regiments` (by Team, then by index), in `stepRegiments`, each before its own goals update and after `stepAI`. A Behaviour's effect is applied at once, so the next Regiment sees it. A tie goes to the Behaviour first in the list above. Everything a decision keeps is World state (see State), so a cloned World and a replay agree.
- **Inertia.** The current Behaviour's score is multiplied by `1 + inertiaBonus` (0.25) when Behaviours are compared. It cannot lift a Behaviour whose product is zero.
- **Commit time.** A Behaviour cannot be dropped for another before `commitSeconds` (1.5) have passed since it began. Three things waive the commit and force a decision on the next tick: a new order, the death of the hero, and the first blow to the rear since the Regiment last decided. A Rout is left only by Rally; a Behaviour the Stance has just forbidden ends at once.
- **Cadence.** A Regiment decides every `decisionTicks` (5) steps, 4 times a second at 20 steps a second, staggered: it decides on the step when `(step + slot) mod decisionTicks` is 0, `slot` being its position in `w.regiments`. A Routing Regiment decides every step: the rally rules of ADR 0010 are clocks read every step today, and a rally must come on the same step as before. Between decisions a Regiment carries on.
- **Performance budget.** A decision costs a fixed number of Consideration evaluations (the union of the Behaviours' Considerations, each computed once) and each is a bounded scan from the combat step's spatial hash. With at most nine Regiments a Team (36), a few engines and heroes, about 8 Regiments decide in a step. Budget, measured by the harness in a full four-Team battle on its machine: decisions take at most 0.5 ms a step on average and 2 ms in the worst step, against the 50 ms step. Nothing is evaluated per troop per step. Fixed by the owner on 2026-12-20 (#220): the cost is cut to meet the budget, the budget is not raised. The harness reports it as decision time per tick (the Behaviour loop for all Regiments in one tick: mean of the match means, and the worst tick of any match) and names the three dearest Considerations.

## State

Rules-side and in the World (so a replay and a cloned World agree), all optional and absent while no switch is on:

- `Regiment.order`: the player's standing order (`movement`, `goal`, `target`, `facing`, `width`), set where `orderRegiment` sets `movement` today. With a switch on, `Regiment.movement`, `goal` and `target` are the *effective* order a Behaviour wrote; they stay what the troops and the wire read.
- `Regiment.behaviour` and `Regiment.behaviourSince`; the start point of a pursuit; the peak strength for "strength left".
- `World.step`, a counter of simulation steps for the cadence.

Kept as today: `Regiment.routing` (the Routing mark), `routingQuietSince`, the rout clock, `engagedSince` and `engagedUntil`.

**The debug read-out.** Per Regiment, the last decision: every Behaviour's score and its Consideration values (raw and curved). It is kept beside the World like the Cohesion ledger (`enableDecisionLog(w)`; off in a normal run, never on the wire), so tests and the harness read it.

**The wire [Owner].** The Regiment's wire entry gains one optional field naming the current Behaviour. The spec makes it a development-build field and raises the protocol version by one; see "Agreed by the owner".

## Routing becomes a Behaviour

- **Cohesion stays a number** with its causes and ledger (#177, #181: hero death costs only within `cohesion.heroDeathRadius`, ranged blows only within `cohesion.hitRange` and once a `cohesion.hitInterval`, one boss-smash loss a Regiment). It is an input, and `changeCohesion` stays its only writer.
- **Rout** is scored from Cohesion, force ratio, flank or rear threat, distance to base and hero near. To keep every Routing test green with the switch on, its first version breaks only when Cohesion is at or below `utility.routBelow`, which starts at 0 (the Cohesion curve is a `step` there). The other Considerations then decide whether it breaks *now*: force ratio and rear threat have a `floor` above 0, distance to base and hero near have `floor` 0. A Regiment at zero Cohesion at home or beside its hero does not rout: it `rally`s at once, which is what the old code did in two steps (rout, then rally at the home share). **[Owner]** whether `routBelow` should later rise above 0, so a Regiment can rout with a little Cohesion left, as the spec's "when Cohesion is low" suggests. That would be a change of the rules that moves routs, not a port; this ADR starts at 0 and makes it a Balance number.
- **As built in #188 (switch `routing`).** The group scores `hold`, `march`, `fallback`, `rout` and `rally`, so it stands alone. `fallback` is an effective `move` `fallBackDistance` (15 m) toward the muster point, taken again on arrival while it still scores, allowed only under an Advance and forced (the order's own retreat) under a Retreat. `rout` is forbidden under a Retreat (owner, 2026-12-19); before this switch a retreating Regiment could rout, and with the switch off it still can. The standing order is kept across a rout. Rally ready is 0 unless the Regiment is Routing or at `routBelow`; Routing, it is the rally rules of ADR 0010 as a ramp capped at 0.99 and 1 when a rule holds; not Routing, it is 1 at home or with Hero near at 1. So a Regiment that breaks at its base or beside its hero rallies where it stands and never runs (the old code ran, then rallied after 3 s beside the hero). A Routing Regiment, and one at `routBelow`, decides every step with the commit waived; a Regiment at `routBelow` reads the `<order>Engaged` row even when not attacked; changes to or from `fallback`, `rout` and `rally` are not held while Engaged. With only the boss near, odds read as even (the boss is not counted) but the floors still let the Regiment break, and the rally rule still counts the boss as an enemy near. Starting weights: fallback 4, rout 50, rally 100. Looser fallback curves stretched the free-for-all pacing test past its window.
- **As built in #189 (switch `defendBase`).** The group scores `hold`, `march` and `defend`, so it stands alone. `defend` is allowed under an Advance and a Follow only: a Hold stays held, a Retreat withdraws, and a finished Move stays put and, once attacked, fights back with `engage` under the `moveEngaged` row, never `defend`. `defend` is an effective Advance at the nearest enemy inside the walls (`isHome`, or within `defendRadius` 40 m of the Keep); with none inside and an enemy within `gateRadius` 25 m of the Gate, to the point `gateHoldDepth` 12 m inside the Gate, facing out. Base threat is the enemy power inside the walls or at the Gate over the Regiment's own, 0 to 1; the boss, Structures and Keeps are not counted. Starting values: weight 3, Base threat linear 0 to 0.25, Distance to base linear 0.2 to 0.6. The free-for-all pacing test is very sensitive to `gateHoldDepth` (808 s at 12 m, 1343 s at 6 m against a 1250 s limit); 12 m comes from one probe.
- **As built in #190 (switches `pursue` and `regroupGarrison`).** Each group also scores `hold` and `march`; all three Behaviours are allowed under an Advance only. `pursue` is an effective Advance at the nearest Routing enemy troop, held within `pursueLimit` (25 m) of where the pursuit began; at the limit `march` takes the Regiment back, and the pursuit is not begun again until no beaten enemy is near. Beaten enemy near is the share of enemy power within `pursueRadius` (50 m) that is Routing. With `pursue` on a Routing enemy does not count for Enemy proximity or as a target of `engage`. `regroup` is scored only once the standing order is done (Order done: the formation is at the standing goal and the order has no attack target), with the hero far, no enemy near, no threat to the base and nothing in reach to strike (Strike near, so a Regiment at a locked Gate stays); the place half `routing.heroRadius` short of the hero then becomes the standing goal, the Regiment marches there once and stays, and a new order replaces it. Regrouping is for AI players' Regiments only, by owner decision of 2026-12-20 (#218): a human player's Regiment never scores or takes `regroup` and stays at its standing goal. `garrison` puts up to `gates.capacity` troops of the `aiGarrison` kinds within `garrisonDistance` of an open tower; it is instant and the Regiment keeps its Behaviour; they come down and rejoin `garrisonQuiet` (10 s) after the last enemy inside the walls or at the Gate, or at once when the order stops allowing it; with the switch on the AI player neither garrisons nor dismounts. Changes to or from these three are not held while Engaged. **Not built:** the lists of engines, boss and hero that the Migration table gives to `regroupGarrison`; they need a decision loop for single units, Behaviour ids and a table not keyed by player order, and a rule for an engine's own choice beside its Regiment's order. The pacing tests are very sensitive to `pursueLimit` and `pursueRadius`, as they were to the fallback curves and `gateHoldDepth`: the starting values of all the switches need a tuning pass on more than 12 matches before any is turned on by default.
- **As built in #220 (decision cost).** Budget: 0.5 ms mean and 2 ms worst per tick for every Regiment's decision together, all seven switches on, over the 12 harness matches; the worst tick is the worst of any match, as `observeDecisionTime` times it, GC pauses and a cold first tick included. Nothing about a decision changed: the harness results, and the replay with the switches on, are byte-identical to before (timings apart). What was cut: building a Regiment's view (its troops sorted by formation role looked up once per kind, not on every comparison in `regimentTroops`; the enemy list built lazily, so a Regiment with no troops, which is most of the 36 and decides every tick because it never has a Behaviour, no longer scans the World); the nearest-enemy scan (`Math.hypot` on every troop and enemy pair, the dearest thing a decision did) now finds the smallest squared distance in flat coordinate arrays and measures with `distance`, in the old order, only the pairs within a relative 1e-9 of it, so the pick, ties included, and the distance are the same; `within` does the same for a radius test; Enemy closing, Reply ready, Strike near and Force ratio use the same tables, per-kind radius lookups and flat arrays; Enemy proximity does not ask `isBeaten` of every enemy while no Regiment is Routing (then none is beaten). `stepRegiments` opens a decision pass (`beginDecisionPass`, `endDecisionPass`): within one step the Regiments share the troop groups, each Team's enemy and ally lists and their coordinate and power tables instead of scanning the World once per Regiment; the loop and `admitRecruits` call `invalidateDecisionPass` when they change who is garrisoned or waiting, and nothing else in `stepRegiments` changes who is alive, a troop or an enemy, or where anyone stands. Outside `stepRegiments` (tests, a hand-driven World) there is no pass and every read scans as before. `observeConsiderationTime(fn)` is the Consideration timer the harness reads, inert unset. The worst tick: the first tick of a match (every Regiment decides, cold code in a fresh worker) costs several times what the same tick costs once the code is warm, and the harness takes a worker a match; a garbage collection inside a tick adds 0.3 to 3 ms. Result (12 matches, all seven switches, the harness's default 4 workers): decision time per tick 1.00 ms mean and 14.9 ms worst before, 0.42 to 0.46 ms mean and 7.7 to 9.5 ms worst after (three runs); ticks over 2 ms per match 165 to 2629 before, 3 to 41 after. **The mean is inside the budget; the worst tick is not.** Played one match to a fresh process with nothing else running, the mean is 0.27 to 0.44 ms and the worst 3.8 to 7.5 ms; the same match played again in the same process (warm code) has 1 or 2 ticks over 2 ms and a worst of about 2.5 to 2.9 ms. Open question for the owner: the harness takes a fresh worker for each match, so tick 0 (every Regiment decides, code cold: 4 ms cold against 0.6 to 1.2 ms warm) and the first large burst (all Regiments re-decide together when orders are issued, about every 6 s) are the worst ticks of most matches; whether the worst tick should be read after a warm-up, or from the second play of a match, is a change to the measure and is not made here. Round 2 of #220 added a second figure beside the worst, and changed no decision and no number of the first: **warm worst tick** is the worst decision tick of a second play of the same match in the same worker (the harness plays each new-side match twice, `--no-warm` skips the second play), chosen because it needs no choice of which ticks to leave out: every tick of the match counts, only the code is already compiled and the heap already grown; it is reported next to, never instead of, the worst above (`decision.maxMs`, unchanged). Ticks over 2 ms are counted per match, and how many of them had a garbage collection inside (a `PerformanceObserver` 'gc' entry overlapping the tick; entries arrive when the event loop turns, so they are matched to the ticks' wall-clock spans after the play). Result, two clean runs (12 matches, 4 workers, nothing else running): mean 0.424 and 0.425 ms (budget 0.5: inside); worst tick as before 7.41 and 13.19 ms (budget 2: not inside); warm worst tick 8.10 and 8.34 ms; warm mean 0.405 and 0.403 ms; ticks over 2 ms in the first plays 227 and 234 over all 12 matches, of which 179 and 191 had a garbage collection inside, so about four in five of the slow ticks are collections or a collection plus the burst. **The warm worst is not inside 2 ms either**: in the first run eight of the twelve matches' warm worst ticks are 2.2 to 3.8 ms and four are 4.2 to 8.1 ms; the dearest, at ticks 5190 and 8437, are the worst tick of both plays of their match, so they are code, not a collection or a cold start. In those ticks the Considerations take about 0.9 ms; the rest is applying a decision's order: `updateRegimentGoals` moves a Regiment's troop slots out of walls and rock (`slotGround`, `freeGroundNear`, `projectWalkable`, `nearestGeometryPointAmong` in `core/navigation.ts`), about 0.1 ms per blocked slot and many slots on a burst tick. Memoising that search did not help (the repeated slots are cheap; the dear ones are first sightings), so under 2 ms would need that projection made cheaper in the navigation code (not decision code, and not touched here) or the decisions spread across ticks, which changes Behaviour and is not done. Open question for the owner: which measure is the budget read against, the worst tick as the harness takes it (cold tick and collections included), or the warm worst; and, whichever it is, is a faster slot projection in `core/navigation.ts` wanted, or a spread of the burst decisions? The budget is met for the mean and is not met for the worst by either measure.
- **The Routing mark stays on the wire.** `Regiment.routing` is set exactly while `rout` is the current Behaviour and removed on `rally`; `routingQuietSince` and the rest are as ADR 0010 and its amendments have them. The client needs no change.
- **What stays as ADR 0010 has it:** the run home on an ordinary Retreat order; refused orders; the recruits that wait at the Rally Point and join when the Regiment rallies (#180); `routingSelfDefence` for troops (a Regiment caught in the open by faster troops fights in place until `routing.maxSeconds`; at home, meaning the whole base and the muster point, a Routing troop strikes any melee enemy in reach: the owner decisions of 2026-12-18); the rear-damage rule. These are troop and rout rules, not Regiment choices.
- **Rally** is the Behaviour whose Consideration is Rally ready. Rout is left only by it.
- ADR 0010 gains an amendment at #192 saying that its trigger is the `rout` Behaviour. Its numbers do not change.

## The engagement doctrine (ADR 0007)

- **Engaged stays** a rules state (`engagedSince`, `engagedUntil`, 25 m, 3 s) and ADR 0007 stands for troops: while engaged they ignore aggro and leash and fight as individuals. Engaged is not a Behaviour and not a Consideration of its own: it is the reason a Regiment already fighting keeps fighting, because while Engaged the effects of `hold`, `march` and `engage` leave the troops to their local choices. A Regiment besieging a locked Gate and queued for a place is not Engaged (#212), and that does not change.
- **The doctrine stays a player setting** (`regimentSetting`). Its `aggro` and `leash` become the range of the Enemy proximity Consideration; troops still read them in `combat.ts` for their own acquisition. They exist once, in Balance `doctrine`. Its name picks a row of doctrine-fit weights and gates `charge`.
- **The charge bonus stays a combat rule** (the charge doctrine, travel since the last blow, `CHARGE_WINDOW`). The `charge` Behaviour decides whether a Regiment runs at the enemy to earn it, not whether the bonus exists.
- **The AI player** keeps choosing formation and doctrine through the `formation` and `regimentSetting` actions of ADR 0013 (its "Group Regiments into a force" Task), once for a Plan step and not on every think; it gives orders and nothing more. The spec says the AI "stops setting engagement and formation per think": that is read as per think, not for good, since no Behaviour changes either setting and a column on a long march or a wall at a threatened Gate would otherwise be lost.

## Migration

One Balance switch for each group, off by default, under `utility.switches`. A group's switch adds its Behaviours to the scored list and bypasses that group's old branch. A Regiment with every switch off is not scored at all and `Regiment.order` is not written, so the replay baseline is byte-identical.

| Order | Switch | Behaviours | Ticket |
|---|---|---|---|
| 1 | `engageHold` | hold, march, engage, charge | #186 |
| 2 | `shoot` | shoot, stepback | #187 |
| 3 | `routing` | fallback, rout, rally | #188 |
| 4 | `defendBase` | defend | #189 |
| 5 | `pursue` | pursue | #190 |
| 6 | `regroupGarrison` | regroup, garrison, and the lists of engines, boss and hero | #190 |

1. The scorer (#184) and the Considerations (#185) are built and tested and nothing calls them: the baseline does not move.
2. For each group, its tests (engagement, formation, ranged, siege, Routing, Gate and hero-in-formation) run twice, switch off and switch on, and must pass both ways. Any combination of switches must work: a group does not read another's.
3. The harness (#191) compares all off with all on: routs a match, the length of each rout, changes of Behaviour per Regiment per minute, decision time a step.
4. When the harness shows the new no worse (#192), the switches and the old branches are removed and the replay baseline is updated **once**, as an intended rules change, with the reason stated. The Unreal fixtures are then refreshed (#193).

The fixes built but not yet merged (#181 warranted routs, #212 gate queue) merge first and move the baseline on their own account; this ADR starts from the baseline after them.

## Testing

A test states a situation and checks the Behaviour a player would see: this Regiment, with these odds and this order, holds; with its flank turned and half its troops gone, it falls back. It does not check score values, except the scorer's own unit tests. The seams are the spec's: the scorer on toy Behaviours; each Consideration on a hand-built World at both ends and in the middle; the stepped World, with the existing tests run both ways; bulk AI fights in the harness; the replay test; and a determinism test (the same scripted fight twice gives the same decisions, tick for tick, read from the decision log).

## Consequences

Troops react to what is around them, and the reason can be read (the decision log, the wire field). The hard switches become one table and a set of Balance numbers, so a change of behaviour is a change of weights. The cost is the state a Regiment keeps (the standing order apart from the effective one), a new thing to tune, and the care it takes to keep each Consideration pure and bounded. Until the switches go, the code holds two systems for one group at a time.

## Out of scope

The AI player's planning (ADR 0013, #160); new orders or settings for the player; scoring per troop; fog of war; new animations or sounds; retuning combat numbers; ammunition (no kind has any).

## Agreed by the owner (2026-12-19)

1. **Rout threshold.** Starts at Cohesion 0 (`utility.routBelow`), as the rules have it, so the Routing tests stay green. Raise it after the harness, or keep.
2. **A Hold at home.** A Hold stays held; `defend` works under Advance and Follow only. #189 says "whatever its last order short of Retreat".
3. **An Attack order.** It is obeyed: no falling back under it. An Advance has the discretion.
4. **Automatic garrisoning.** `garrison` applies to every player's Regiments, never under a Hold, Move, Attack or Retreat order, and only to kinds flagged `aiGarrison`; a troop the player takes down by hand is detached and stays so. The spec asks for it to need no AI player; it takes over something a human does by hand today.
5. **The wire field.** One optional field naming the current Behaviour, sent in every build, not only development builds, so the banner of #193 can show it; added as `waiting` (#180) and `hitLossAt` (#181) were, with no protocol version rise. The spec says development builds and a version bump.

## Mismatches between the spec (#159) and the code at `84d6e86`

- **Ammunition** has no meaning: no kind has any. Dropped from the Considerations.
- **Siege engines** are troops in Regiments, not units with none. They get their own short list and decide for themselves.
- **Pursuit, regrouping with the hero and garrisoning** are not Regiment decisions today. Pursuit is each troop chasing a Routing enemy (the crowd rule of ADR 0010); the hero's march with its army is the hero's own rule (`marchWithArmy`); garrisoning is done by the AI player, per troop, with `garrisonUnit`. Porting these adds rules (the pursuit limit, a Regiment going to its hero, troops mounting a tower on their own); the tickets' word "port" is read with that in mind.
- **Routing today is a threshold, not a score**: a Regiment routs when Cohesion reaches 0 (`updateRouting`). The spec's "low Cohesion, bad odds and a threatened rear" is a new trigger. See To agree 1.
- **No Behaviour carries out a Move or an Advance** in the spec's list: `march` is added. **One "fall back"** is two Behaviours here, `fallback` and `stepback`.
- **`logistic` needs an exponential**, which the determinism rule forbids; it is the rational sigmoid above.
- **The player's order is `Regiment.movement`**, which a Behaviour would overwrite; a new field holds the order.
- **The AI "gives orders only"** (spec) against ADR 0013's Tasks that send `formation` and `regimentSetting`. Reconciled above.
- **The protocol version** rises with the debug field in the spec; the precedent of #180 and #181 is an optional field with no bump. See To agree 5.
- **The Stance** is a filter and a weight, not a Consideration as the spec lists it.
- **Cadence** is not uniform: a Routing Regiment decides every step so the rally clocks of ADR 0010 hold exactly.

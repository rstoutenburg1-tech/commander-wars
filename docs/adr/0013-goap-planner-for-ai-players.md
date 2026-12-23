# A goal-planning AI player

Status: Accepted, 2026-12-18 (#194, plan #160). The owner agreed the four points below on 2026-12-18.

Owner request after the playtest of 2026-12-16: "For the AI NPC bases/player the AI should be designed with GOAP architecture." Today `src/game/ai/ai.ts` is one routine run on a timer: train skills, pick a composition, pick the next Structure, cast, pick a threat or target, set every Regiment's formation and order. It remembers a timer and one of four state names (`Recover`, `Defend`, `Attack`, `Muster`, in `Player.aiState`). This ADR fixes the names and the design so the build tickets (#195 to #203) need no further design decisions.

## Agreed by the owner (2026-12-18)

1. **The name of a planner step.** "Action" is taken: it is what a player sends (`GameAction`, `applyAction`). It is a **Task**. "Operator" (the planning literature's word) was the alternative and is not used. Not "Step": the server already says "simulation step".
2. **The word for a group of Regiments under one purpose.** It is a **Force**. "Battle group" was the alternative and is not used. A force is not a new kind of thing in the World: it is a set of Regiment numbers the plan is using, and each Regiment is still ordered by `order`, `formation` and `assign` as today. Never "army" (a Regiment) or "faction" (a Team).
3. **The bar for removing the old AI.** The table under "Migration", as written.
4. **Vision around its forces.** The AI sees around each of its own Regiments as well as its hero, base and gate. This is new for the AI (see Mismatches).

Where this ADR gives a number for a search bound, a delay or a margin it is a starting value, to be set by the harness (#196) and kept in Balance.

## Decision

- **An AI player plans.** It picks a Goal that fits the situation, finds a Plan (a sequence of Tasks) that reaches it from the present Facts, carries it out, and plans again when the world changes.
- **One action path.** Every Task is carried out by sending the same `GameAction`s a human sends, through `applyAction`, with every check it makes today. The AI never writes to the World. `applyAction` refuses any seat that is not human in a networked World (`w.networked && p.controller !== 'human'`); it gains one entry for the rules' own AI that skips only that test. The direct writes the AI makes today are replaced by the matching actions: production counts and reserve (`roster`, `production`), Regiment membership (`assign`), Regiment formation and engagement (`formation`, `regimentSetting`) and the hero's order (`order`). An action the AI sends that is refused is a bug, and a test failure.
- **What the AI may know.** There is no fog of war and this ADR adds none. The planner reads enemy units only inside the vision radii the AI already has, in Balance `tuning.ai`: `visionRadius` (35 m) around its hero, or its base when it has no hero, and `defenseVisionRadius` (25 m) around its base and its gate; and `rules.ai.defendRadius` (40 m) around its base for a threat. Keeps and Territories are known to everyone, as today. The vision around "its forces" in the spec is new (see Mismatches): each Regiment of the AI's own sees `tuning.ai.visionRadius` too. The AI has no other information a player lacks: its own Facts come from its own Regiments, Structures, gold, wood and ore.
- **Deterministic.** No random numbers, a fixed Task order, ties to the earlier Task. Everything the AI keeps is part of the World, so a replay reproduces it.

### Facts

A Fact is a plain value (number, boolean, short enum) derived from the World at each planning tick, so that states can be compared and hashed. A Fact is symbolic and coarse: gold in bands, strength in bands, not exact numbers.

| Fact | Derived from |
|---|---|
| gold, wood, ore (banded) and income | `Player.gold/wood/ore`, `resourceIncome` |
| Keep Tier, upgrade in progress | `Player.tier`, `Player.keepUpgrade`, `keepUpgrades` |
| Structure level per role; construction in progress; Structure Sites free | `w.structures`, `structureUpgradeSpec`, `homeStructure` |
| Territories owned, contested, free | `w.territories` |
| per Regiment: strength, place (home, marching, at target), Routing, Engaged | `w.regiments`, `isRouting`, units |
| siege engines alive, per kind | `w.units` |
| enemy strength seen on each approach to the base (gate, Territories on the way) | units inside the vision radii above |
| threat at own base | enemy army inside `rules.ai.defendRadius` of the base or `defenseVisionRadius` of the gate |
| gate mode and gate health, tower built | `w.gates`, `gate.mode` |
| hero state: alive, health band, joined to which Regiment | the hero unit, `retreatHp` |
| skills trained, abilities ready, support ready, craft running | `Player` fields, `cooldowns`, `craft` |
| time, and time since the base was last attacked | `w.time` |

### Goals

Each Goal has a priority that is a function of the Facts; the highest priority above zero is chosen. The priority is a number in Balance (`aiGoals`), built from the drivers below.

| Goal | Drives its priority up | Satisfied when |
|---|---|---|
| Survive an attack on the base | threat at own base, enemy strength on the approach, Keep health falling | no threat for a quiet period |
| Rescue a Routing Regiment | one of our Regiments Routing, its strength, a steady Regiment within reach | it has rallied or is lost |
| Grow the economy | income below what a wave costs (`cycleCost`), a resource Structure missing or below `maxResourceTier` | resource Structures at the wanted levels |
| Reach the next Keep Tier | Tier below `maxBaseTier`, time past `baseTierDelay`, Keep upgrade affordable soon | `Player.tier` rises |
| Field an army of a given make-up | fewer soldiers than `minAttackArmy`, composition differs from the wanted one (and from what the enemy fields, when `adapt`) | wanted counts alive |
| Take or hold a Territory | a Territory neutral or the enemy's in reach, one of ours threatened | owner is us and held |
| Break an enemy gate | strength to attack, siege engines alive, gate standing | gate destroyed |
| Destroy an enemy Keep | strength above the enemy's seen, gate broken or open, `firstAttack`/`baseAssault` passed | Keep destroyed |

Priority order breaks ties in the order listed. A different Goal replaces the current one only when its priority passes the current one's by a margin (`aiGoalMargin`, starting value 25 percent), so the AI does not flip. The Goals known to a difficulty are in its Balance row.

### Tasks

The planner's step is a **Task**. A Task has preconditions and effects on the Facts and a cost; the planner minimises total cost. Costs are in seconds of expected delay plus a price for the resources spent, in Balance (`aiTasks`). The last column names the real `GameAction`s the Task sends.

| Task | Preconditions | Effects | Cost | Sends |
|---|---|---|---|---|
| Build or upgrade a Structure | Site free or upgradable, Tier allows it (`requiresTier`), no construction there, resources | Structure level up, resources down | its build time plus resource price | `upgradeStructure` |
| Upgrade the Keep | next Tier exists, no Keep upgrade running, resources | Keep Tier up after the build time | build time plus price | `upgradeKeep` |
| Set production | the troop is unlocked (`unlocked`), cycle under `maxCycleUnits` | wanted make-up, reserve, interval, Regiment | near zero | `roster`, `production` |
| Set a Rally Point | Structure or Keep of ours | new troops gather at the point | near zero | `rallyPoint` |
| Group Regiments into a force | at least one steady Regiment not already in a force | a force exists with those Regiments | near zero | `assign`, `formation`, `regimentSetting` |
| Order a force to a place or target | force steady, not Engaged | force at place or attacking the target | travel time at its pace | `order` |
| Hold or garrison | force or troops present, tower free for garrison | place held, troops in tower | near zero | `order` (hold), `garrison`, `dismount` |
| Set a gate's mode | the gate is ours | gate locked, held open or auto | zero | `gate` |
| Build a gate tower or repair a gate | Tier, gold, gate ours | tower or gate repaired | price | `gate` (tower, repair) |
| Send siege engines with an escort | engines alive, an escort force, gate standing | engines and escort at the gate, escort lead per `siegeEscortLead` | travel time | `order`, `assign` |
| Withdraw to base | force or hero hurt or beaten | force at base, `Retreat` order | travel time | `order` (retreat) |
| Send the hero with a force | hero alive, above `retreatHp`, force steady | hero joined to the force | travel time | `escort`, `order`, `formation` |
| Train a skill | skill points | skill rank up | zero | `skill`, `training` |
| Craft or use an item | workshop level, resources, no craft running | item made or equipped | craft time | `craft`, `equip`, `unequip` |
| Cast an ability | ability ready, mana, condition from the ability's AI hook | ability effect | zero | `ability` |
| Call support | support unlocked, resources, off cooldown | support effect (resupply, siege) | price | `support` |

The abilities' existing `aiUse` hooks stay: the Task asks them, and what they decide is sent as `ability`.

### The planner

- **A\*** over the Fact state, from the present Facts to a state that satisfies the Goal, with the Tasks above. The heuristic is admissible: zero where no better bound is known.
- **Search bounds**, per difficulty: a depth (Tasks in a Plan) and a limit on nodes expanded. Starting values: easy 6 and 200, normal 8 and 600, hard 10 and 1500. If the limit is hit or no Plan exists, the result is "no plan": the AI sends nothing new for that Goal and goes to the next, with the reason recorded. Four AI seats at the hard limit must stay inside a tick budget set by the harness (see the bar).
- **Planning interval**: `thinkInterval`, kept from today (easy 6 s, normal 3 s, hard 1.5 s). The planner also runs at once on a replan trigger.
- **Replan triggers**: base attacked (the threat Fact turns on); a force destroyed or Routing; the Goal reached; a higher Goal's priority passes the current one by the margin; a Task failed. The reason is recorded.
- **Execution monitor.** The current Task is sent as actions. Each Task has a completion test on the Facts and a time allowance (its expected time times `aiTaskPatience`, starting value 2, and not less than one planning interval). A Task that passes neither fails the Plan and forces a replan with the reason `task-failed:<task>` recorded. A refused action fails the Task at once. The AI never waits for ever.
- **Reaction delay.** After a trigger the new Plan is made only when the delay of the difficulty has passed (starting values easy 4 s, normal 2 s, hard 0.5 s).

### State kept per AI player

Today: `aiTimer`, `aiState`. New, all in `Player` (so all in the World and in a replay): current Goal, current Plan, the step index, the time the step began, the last replan reason, the forces. `aiState` stays a one-word value, derived from the current Goal (Survive: `Defend`; Rescue and Withdraw: `Recover`; Take, Break, Destroy: `Attack`; the others: `Muster`), so `tests/match.test.ts` and anything reading it keep working. Goal, Plan and last replan reason go to a log line each time they change and are readable by tests.

### Seats

What depends on the seat number today becomes Balance profiles that a seat is given: the compositions (`teamOneComposition`, `teamTwoComposition`, `otherComposition`), the skill training order (`rallyOpening`, `cleaveOpening`, now in `ai.ts`), the craft choice (`sword` for seat 2, `armor` otherwise), and the timings (`earlyBarracksSeat`, `lateBarracksSeat`, `seatUpgradeDelay`). Any seat can be given any profile; by default the seat-to-profile map reproduces today's.

### Difficulty

The three names `easy`, `normal`, `hard` stay in match settings and in set-up. A Balance table (`aiDifficulties`) gives, per difficulty: planning interval, search depth, node limit, the Goals known, reaction delay and the army it waits for before attacking (`minAttackArmy`). Today's numbers that still apply move in (`thinkInterval`, `firstAttack`, `baseAssault`, `minAttackArmy`, `retreatHp`, `upgradeDelay`); `adapt` and `tactics` become Goals and Tasks known (adapt: Field-an-army looks at the enemy's make-up; tactics: ability use, support, Break an enemy gate). The duplicate `rules.ai` block (`thinkInterval`, `firstAttack`, `baseAssault`, `minAttackArmy`, `retreatHp`, `defendRadius`) is removed, `defendRadius` moving to `tuning.ai` with the vision radii.

**Difficulty never changes a rule.** Not costs, income, damage, build times, vision, what is refused or what a Task may send. It changes how often the AI plans, how far ahead it looks, which Goals it knows, how fast it reacts and how big an army it waits for. Easy and hard play the same game as a human.

### Migration

The new AI sits behind a Balance switch (`rules.aiPlanner`, off by default) beside the old routine. The order of work: prefactoring (the actions replace the direct writes, on the old AI, #195; this moves the replay baseline once, and says why), the planner, then the Goals and Tasks. With the switch off the baseline is byte-identical to the prefactored one. When the bar below is met the old routine and the switch are removed and the replay baseline is updated once more, as an intended rules change. Fixtures for the Unreal client are refreshed at the end; no protocol change.

**The bar for removing the old AI**, measured by the harness (#196) on the default Map, over 40 seeded all-AI matches (a mix of the three difficulties, four seats, the three alliance layouts of `tests/fixtures/pacing-match.ts`), with new and old AI sharing each match two seats each and swapping seats in half of them:

| Measure | Bar | Where it comes from |
|---|---|---|
| Win share, new against old | at least 50 percent of decided matches, and at least 45 percent in each difficulty | "at least as good" (spec #160); 45 allows noise on 13 matches |
| Match length | every match finishes in the pacing window, 580 to 1250 s | ADR 0005 and ADR 0007; the owner fixed 580 to 1250 s for this bar on 2026-12-18 (`tests/match-pacing.test.ts` still allows 450 to 1250 s) |
| Refused actions | zero | the "same rules as a human" promise (spec #160) |
| Stalled plans | zero beyond the monitor: no Task runs past its allowance without failing its Plan | the monitor above |
| Failed Plans | at most one in ten Plans fails | proposal, to be checked on the first harness run |
| Seat spread, all-new matches | no seat wins over 40 percent, none under 10 percent | a fair share is 25 percent; spec user story 18 |
| Idle time per AI | no more than the old AI's | harness, old AI as the measure |
| Planning time | at most 2 ms per AI think on the harness machine (hard limits) | proposal: four AIs at the hard interval stay far below the 50 ms step at 20 Hz |
| Solid-ground soak | `pnpm test:soak` passes in full with the switch on | ADR 0009; the AI drives all movement in it |
| Replay | switch off byte-identical to the baseline after prefactoring | spec #160 |

## Testing

A test states a situation and checks what the AI does about it from outside: with its base attacked and its army away it brings the army home; with wood short it builds a forest before a barracks. The seams: the planner core on toy domains with known shortest plans (cheapest, depth and node limits, "no plan", determinism); Fact extraction (hand-built World in, Facts out; prior art `tests/ai-balance.test.ts`); one AI think on a hand-built World (Goal choice, first Task); whole matches (the all-AI runner of `tests/solid-ground.test.ts`, wrapped by the harness); an action-path test (every action the AI sends in a full match passes validation); the replay test.

## Consequences

The AI has a reason for what it does, and the reason can be read. There is one action path to maintain. The cost is in the Facts, the Tasks' effects and the tuning, not in the search. Any change of AI behaviour moves the solo and multiplayer replay baselines, which pin the AI state each tick; that is why it waits behind the switch.

## Out of scope

How Regiments fight once ordered (#159); fog of war or scouting; new difficulty levels; learning, or any behaviour that differs between runs; AI for neutral camps; talk, taunts or diplomacy.

## Mismatches between the spec (#160) and the code at `9fc0f00`

- The spec says the AI reads enemy strength around "its hero, its base and its forces". The code uses its hero (or base) and its base and gate only; there is no vision around forces. This ADR adds it (a new rule for the AI, not a rule of the game); the owner agreed it on 2026-12-18.
- The spec says the AI's four direct writes are production counts and reserve, Regiment membership, formation and engagement, and the hero's order. The code also calls game functions directly rather than `applyAction` for `trainSkill`, `cast`, `useSupport`, `buildTower`, `setGateMode`, `garrisonUnit`, `leaveTower`, `startStructureUpgrade`, `startKeepUpgrade` and `startCraft`. These skip `applyAction`'s argument and ownership checks (for example `upgradeStructure` requires the Structure's Territory to be owned). They are not writes to fields but still not one path; this ADR treats them as in scope of "one action path".
- The spec calls the present AI "under 200 lines covered by nine tests". The file is 197 lines, which holds; `tests/ai-balance.test.ts` has ten `test(` blocks, and `tests/match.test.ts` also tests the AI state.
- The spec says "the duplicate AI block in Balance is removed" and that the difficulty numbers that apply move in. `rules.ai` is not wholly dead: `defendRadius` is read by `ai.ts` and asserted by `tests/ai-balance.test.ts`, and `rules.ai.minAttackArmy` is asserted too. They must move, not vanish.
- `applyAction` has no action that sets a production count to a value: only `roster` with delta of one (capped by `maxCycleUnits`), `production` interval only from `productionIntervals` and reserve at most `maxProductionReserve`. The AI's composition therefore takes several actions, and the fallback interval of 30 must be one of the allowed intervals (it is).
- `GameAction` has no action that is "group Regiments into a force"; a force is only AI bookkeeping over `assign`. A force owns whole Regiments, and there are nine (`regimentCount`), two of them fixed today for rams and artillery (`tuning.ai.ramRegiment`, `artilleryRegiment`).
- The spec says the match-length window is a given pacing window; the ADRs say 580 to 1250 s but `tests/match-pacing.test.ts` has `WINDOW = { min: 450, max: 1250 }`. The owner settled it on 2026-12-18: the bar uses 580 to 1250 s.
- The spec is silent on: the numbers for search bounds, reaction delay, goal margin and task patience (given here as starting values); the Goal priority formulas (left to Balance and the harness); what happens to an AI-controlled seat that is allied with a human in a networked match (it is covered by the one new entry); and whether `aiState` must keep exactly the four names (kept).

## Build notes: the economy planner (#199)

With `rules.aiPlanner` on, `src/game/ai/economy-plan.ts` replaces the present routine's skill training and `planEconomy`; the rest of the think (hero, Regiments, Gate, support, captured Territories) still runs as before, with its direct writes, until #200 moves it. Balance key `planner` holds the numbers: `seatProfiles` and `profiles` (composition, training order, craft, Barracks delays, Keep delay offset: what depended on the seat number), `goals` (priorities), `goalMargin`, `taskPatience`, `waitCap`, `intervalHold`, `resourcePrice` and `limits` (depth, nodes and reaction delay per difficulty; #201 moves these into `aiDifficulties`).

- Goals: `grow-economy`, `field-army`, `next-keep-tier`. Tasks: `build:<structure>:<level>`, `keep:<tier>`, `setProduction`, `train`, `craft` and `wait` (for the construction under way). A build Task's cost is the seconds until it is affordable plus its build time, so the search weighs "build the forest first" against "wait for wood".
- A Task's actions go through `applyAiAction` and are sent only when the game would accept them. The interval action restarts the wave timer, so it is sent once per set-production step and not again within `intervalHold` seconds.
- The planner state is `Player.planner` (profile, goal, plan, step, step start, allowances, last reason); it exists only for an AI player with the switch on, so a World with the switch off is unchanged.

# commander-wars

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on `rstoutenburg1-tech/commander-wars`, using the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Architecture

`src/game` is organized by feature. Each folder's `index.ts` is its public import surface; imports between features must target the folder, never a deep file. Files within one feature may import that feature's local modules directly. Do not do module-scope work that reads another feature's registry; defer it to a function or lazy accessor so import order cannot observe a partially initialized registry.

### Folders

- `units/`: unit definitions, kind/role lookups and hero stat refresh.
- `structures/`: Structure definitions, Structure Sites, Territories and gate rules.
- `abilities/`: skill/ability definitions, hooks, skills, auras, hotkeys and ability progression.
- `items/`: item catalog, consumables, crafting, equipment and trading.
- `maps/`: named Map definitions, Map registry and layout lookups.
- `kingdom/`: Kingdom mode (ADR 0016, `MatchSettings.mode`; `isKingdom`): the Kingdom layout made from a Map and its obstacles (`layout.ts`: starts, Deposits, Woods; `SnapshotDecoder` builds the same Map), where a team is at home (`home.ts`, behind `home()` in `core/`) and what a seat starts with (`match.ts`). In Kingdom `step` runs no classic economy, boss or AI. A builder is category `worker`: not a troop, not an army unit, no Regiment. Buildings (`buildings.ts`, plain data; numbers in Balance `kingdom`) are `structure-unit` Units placed by the `build` / `cancelBuild` actions (`build.ts`): `buildRefusal` is the one placement test, a pure read with a reason code per case; while `Unit.build` is set (`isFinished` is false) a building does nothing, is not home and meets no need. No building goes on the merchant or covers a Deposit or Woods point. `work.ts` (`stepKingdom`, run where classic runs its AI) stands builders round their `Unit.job`, adds their work (each adds less than the one before) and repairs for a price; `Unit.working` is set only while work is done; orders are `work` and `move`/`hold`. A building falls at zero health, the Keep too, and eliminates nobody. It is fought over as its turned footprint, not a circle (`body.ts`: `buildingBox`, `targetGap`; `roundBox` in `core/navigation.ts`; box rings in `combat/slots.ts`): measure any new reach to a Unit with `targetGap`. Soldiers and heroes at hand come before buildings, also under an Attack order. `tellSeat` (`notice.ts`) tells one seat something (`Player.notices`). On a coded Map `layout.ts` lays a way from each start to its Deposits and Woods, which otherwise stand off the played ground. Defences (`defences.ts`; unit flags `wall`, `gate`, `tower` and `material` timber or stone; Balance `kingdom.walls` / `gates` / `towers`, checks and line geometry in `defence-site.ts`): `buildWall` draws a line as pieces of at most 8 m, all or nothing, ends snapping to wall, Gate and Tower ends and allowed only into blocked ground (`walls.ts`; no `closes-in` test; a refusal may carry `at`); `build` takes `gate` (onto own wall, replacing or cutting the pieces) and `tower` (`gate-tower.ts`); `demolish` takes down any finished own building but the Keep. A Kingdom Gate is one Unit with `opening` (only the two sides block once finished, `core/navigation.ts`) and an entry in `w.gates` with `site` -1, whose geometry goes over the wire and which goes with the Unit; it is named by Unit id (`gate`), and opens for workers too. A Tower has no record: `Unit.garrison` holds its id (`towers.ts`). Nothing auto-targets an enemy wall, Gate or empty Tower (`combat.ts`, `passive`) but what shuts its group out (below). Sieges (Balance `kingdom.siege`): `material.ts` says what hurts timber and stone (`materialFactor`, applied where a blow is worked out, not in `damageUnit`; an `attack` nobody named can do is refused with `needs-siege`); `side-ground.ts` is the walk grid as one alliance can walk it, with the Gates shut to it closed (`sideGround`, `sameGround`; `walkAs` makes the ground queries of a unit's step use it), `blowStopped` is the one test for a melee blow through a wall, Gate or Tower and `canGetAt` whether a unit can walk to or shoot a target; `way-in.ts` finds the cheapest way through walls; `breach.ts` (`stepBreaches`, before the combat step) gives each shut-out group one piece to break or a place to wait (`Unit.breach`, `Unit.aim`, `StandingOrder.aim`; the first two are not sent). A line's end near the side of an own or allied wall joins it there (`snapLine`). In Kingdom `placeUnit` keeps a unit on its own side of a wall, and builders work a wall from the side they are on. Goods (`goods.ts`, `stepGoods`; numbers in `kingdom.goods`): a finished producer (`makes` in `buildings.ts`) fills `Unit.store`; its Carts (category `worker`, never commandable; `Unit.producer` / `carrying` / `haul`) take a load each to the Keep and the seat is paid only when one unloads. Carts walk like builders (`standPlace`), are replaced after a delay, and one removed with its producer is not a kill. Builders and Carts are attacked after soldiers and heroes and before buildings. `troopCap` (`troops.ts`; Keep and Farms, army cap in classic) is the one troop limit.
- `balance/`: Balance registry/defaults and Balance-backed text.
- `combat/`: damage, targeting, regiment movement and priority data; attack slots and hard separation (`slots.ts`, `separation.ts`, ADR 0005); how a group walks, with no formation (`walking.ts`, ADR 0015: spots, shared routes, stepping aside, arrival; the hero has no contact with his own troops while he walks); engagement and routing (`engagement.ts`, `routing.ts`, ADR 0007 and 0010); siege engines (`siege.ts`, ADR 0011). A melee soldier commits to one enemy (`Unit.commitment`, ADR 0014 amendment 5: World state, cleared by an order, not sent to clients); an Engaged Regiment's soldiers are dealt their places by the shortest walk between the bodies on the Regiment's beat (`walks.ts`). Fights are chaotic: judge a change to targeting over many set-ups (counts, gaps, starts; `tests/fixtures/places.ts`, `jitter.ts`), not by one fight.
- `economy/`: income, recruitment, upgrades and support operations.
- `ai/`: AI decisions and tactics. The AI player gives a Regiment its engagement and priority once, when its situation changes (`Regiment.aiSituation`, #192: retreat, threat, march, assault, and whether musketeers are in the army), never on every think; `aiSituation` is not sent to clients.
- `behaviour/`: the pure Behaviour scorer of ADR 0014 (`decide`, `applyCurve`; reads the Balance `utility` block, `balance/utility.ts`, and nothing from the World), the Considerations from the World (`considerations.ts`) and the decision loop (`decision.ts`, #186: `decideRegiment`, called by `stepRegiments`). Every Regiment behaves by it (#192): there are no Migration switches and no older branches, and a Balance that still has `utility.switches` is refused by `validateUtility`. `shoot` and `stepback` (#187), `fallback`, `rout` and `rally` (#188: the Routing mark is set exactly while `rout` is current; `updateRouting` starts and ends no rout; a Regiment under a Retreat order does not rout, and one that breaks at its base or beside its hero rallies at once), `defend` (#189), `pursue`, `regroup` (AI players' Regiments only, #218) and `garrison` (#190: the AI player places no troops) are described at the top of `decision.ts`; a Regiment under a Move that is attacked stops and fights back (#217, the `moveEngaged` Stance row). `charge` is in the tables and not scored. Siege engines, the boss and an AI hero keep their own rules (#219). An Attack on a troop or hero only prefers it and chases it at most `utility.attackChaseLimit` from where it stood at the order (#227, ADR 0014 amendment 3; `combat.ts`, `updateRegimentGoals`). The debug read-out is `enableDecisionLog(w)` then `lastDecision(w, r)`. Decision cost (#220): the budget is 0.5 ms mean and 2 ms worst per tick (ADR 0014; the owner ruled 2026-12-21 that the mean is the pass mark; the worst tick and the ticks over 2 ms are reported, not gated). Spread of burst decisions (#220): `planDecisions` / `endDecisionPlan` in `behaviour/decision.ts`, called from `stepRegiments`, let at most `utility.decisionsPerTick` Regiments decide in a step and make none wait more than `utility.decisionMaxWaitTicks` steps; a human player's new order goes first, a Routing or broken Regiment is never put off; `Regiment.deferredSince` is its only state, and code that adds a Behaviour trigger must keep it from stranding a Regiment. To measure it, `pnpm fights:harness` reports it with the three dearest Considerations (`observeConsiderationTime(fn)`), a warm worst tick from a second play of each match in the same worker (`--no-warm` skips it) and the ticks over 2 ms that had a garbage collection inside, and `stepRegiments` opens a decision pass (`beginDecisionPass`) in which the Regiments share World scans; code that changes who is garrisoned or waiting inside a step must call `invalidateDecisionPass(w)`.
- `core/`: World, Match, actions, commands, objectives, command-card, teams, definition-data, simulation, shared types, math, selection and navigation. `placement.ts` holds the only functions that write a unit's ground position (`moveUnit`, `placeUnit`, `settleUnit`, ADR 0009): never assign a unit's `x` or `z` anywhere else. `slotGround` remembers its answers by `groundQueryKey` (the grid, the blocking shapes and the unit's component), and the slot projection in `navigation.ts` has its old form kept as the reference: `setProjectionModeForTests('both')` runs both and throws on any difference, `tests/navigation-projection.test.ts` holds the equivalence tests (#220); a change to either projection must keep them bit-identical.

Keep `src/view`, `src/ui` and `src/network` in place. They consume game data through feature indexes. `server/` also consumes game features through their indexes. View/UI presentation uses unit definitions and role flags; do not add branches keyed to unit IDs.

### Registries and match data

- Units: `units/unit-registry.ts` (`UNIT_DEFINITION_DATA`, `unitDefinition`, `unitDefinitions`, role flags).
- Structures: `structures/structure-registry.ts` (`STRUCTURES`, `structureDefinition`). A Structure Site belongs to a Map, not this registry.
- Abilities and skills: `abilities/ability-registry.ts` (`SKILL_DEFINITION_DATA`, `skillDefinition`, `abilityDefinition`). Hook wiring lives in `abilities/ability-hooks.ts`; built-in behavior lives in `abilities/ability-default-hooks.ts`.
- Items: `items/catalog.ts` (`ITEMS`).
- Maps: `maps/maps.ts` (`MAPS`, `registerMap`).
- Balances: `balance/balance.ts` (`BALANCES`, `registerBalance`); default values live in `balance/balance-default.ts`.

`core/match.ts` validates the selected Balance and Map names in `MatchSettings`. `core/world.ts` resolves those names through `BALANCES` and `MAPS` when creating a World. `defaultSettings()` selects `default` for both; online lobbies exchange the names, not the definition tables. Names are selected only through `MatchSettings`; there is no setup-UI picker.

### Ability hooks

Register a named hook with `registerAbilityHook(name, abilityId, fn)`. A name/ability pair can have one hook; return the cleanup function in tests.

- `canCast`: before mana/cooldown are charged; return `false` to reject the cast.
- `onCast`: after an accepted cast charges mana and starts cooldown.
- `auraTick`: per unit while combat resolves active aura channels.
- `damageModifier`: while a hit's damage is calculated, before HP is reduced.
- `statRefresh`: when `refreshStats()` recalculates a hero or troop.
- `cohesionRecovery`: during each regiment's cohesion recovery update.
- `onHeroDeath`: after the death penalty and respawn state are applied.
- `aiUse`: during an AI decision, in its configured ability-use order.

### Adding content

- **Unit:** Add its plain-data entry to `units/unit-registry.ts`; add stats, costs, modifiers and rows/columns for the new kind in each per-kind counter matrix in `balance/balance-default.ts` (the attack modifier tables, around lines 682–790). If it unlocks at a Keep tier, set its `unlock` key in the definition and add the matching tier value under `tuning.economy`. Add its counts to the default and adaptation AI composition entries under `tuning.ai`. Test registration and runtime data in `tests/unit-registry.test.ts`, combat interactions in `tests/combat-balance.test.ts`, and AI composition in `tests/ai-balance.test.ts` when affected.
- **Structure:** Add a `StructureDefinition` in `structures/structure-registry.ts`; add upgrade, income or territory-rule numbers in `balance/balance-default.ts`. Add registry/site behavior coverage in `tests/structure-sites.test.ts` and the relevant economy test.
- **Structure Site:** Add the site entry to the desired territory's `structures` array in `maps/maps.ts`; the Map owns its position and starting level. Cover its layout in `tests/map.test.ts` and build/selection behavior in `tests/structure-sites.test.ts`.
- **Ability without a hook:** Add a skill/ability entry to `abilities/ability-registry.ts` and its skill/ability numbers to `balance/balance-default.ts`. Cover learning, casting and text in `tests/ability-registry.test.ts`.
- **Ability with a hook:** Make the same definition and Balance changes, then register behavior in `abilities/ability-default-hooks.ts` under the appropriate hook name. Add a focused assertion to `tests/ability-registry.test.ts`; use `tests/ai-balance.test.ts` or `tests/visual-events.test.ts` when the AI or visuals are affected.
- **Map:** Add a named `MapDefinition` and registry entry in `maps/maps.ts`. It can be selected only through `MatchSettings`; the setup UI has no Map picker. Cover its layout, lanes, sites and spawns in `tests/map.test.ts`; add a `tests/structure-sites.test.ts` case if its sites affect building behavior.
- **Balance:** Add a named definition to `BALANCES` in `balance/balance.ts` (or extend the default in `balance/balance-default.ts`). It can be selected only through `MatchSettings`; the setup UI has no Balance picker. Change `balance/balance.ts` only when the schema/normalization changes. Cover selection and changed rules in `tests/balance.test.ts` and, if Match validation is involved, `tests/match.test.ts`.

### Regression rule

Keep `tests/replay.test.ts` and `tests/replay/baseline.json` byte-identical for refactors. The replay pins stable solo, multiplayer and combat scenarios; add focused tests that pin behavior the replay cannot see. Update the baseline only for an intentional rules change, never to make a structural move pass.

### Test commands

- `pnpm test` runs every test once, including one 4-minute solid-ground soak (`tests/solid-ground.test.ts`, ADR 0009). That soak is long enough to catch bodies on blocked ground with the movement code before #142 (167 overlapping unit-ticks); it is a smoke check, not the full guarantee.
- `pnpm test:soak` runs the full solid-ground soak (`CW_LONG_SOAK=1`): three seeded 4-seat AI matches of 20 minutes each, side by side in workers. Run it after any change to movement, placement, separation, slots or navigation, and before merging such a change.

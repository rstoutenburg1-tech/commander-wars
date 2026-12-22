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
- `balance/`: Balance registry/defaults and Balance-backed text.
- `combat/`: damage, targeting, formations, regiment movement and priority data; attack slots and hard separation (`slots.ts`, `separation.ts`, ADR 0005) and formation marches that follow the corridor (`corridor.ts`, `march.ts`); engagement and routing (`engagement.ts`, `routing.ts`, ADR 0007 and 0010); siege engines (`siege.ts`, ADR 0011).
- `economy/`: income, recruitment, upgrades and support operations.
- `ai/`: AI decisions and tactics.
- `behaviour/`: the pure Behaviour scorer of ADR 0014 (`decide`, `applyCurve`; reads the Balance `utility` block, `balance/utility.ts`, and nothing from the World), the Considerations from the World (`considerations.ts`) and the decision loop (`decision.ts`, #186: `decideRegiment`, called by `stepRegiments`; with every `utility.switches` entry off it does nothing). `pnpm test:utility` runs the suite with the `engageHold` switch on (`CW_ATTACKED_ON_MARCH=1 pnpm test:utility` also turns on `attackedOnMarch`, #217: a Regiment under a Move that is attacked stops and fights back; the `<order>Engaged` Stance row, `moveEngaged`; `CW_SHOOT=1` also turns on `shoot`, #187: ranged Regiments shoot from where they stand and `stepback` when a melee enemy closes, with an inert `observeDecisionTime(fn)` hook for the fight harness; `CW_ROUTING=1` also turns on `routing`, #188: `fallback` (a losing Regiment under an Advance falls back in order), `rout` and `rally` are Behaviours, the Routing mark is set exactly while `rout` is current, `updateRouting` no longer breaks a Regiment at Cohesion 0 and a Regiment under a Retreat order does not rout, so a test that asserts the old trigger skips with the switch on and says why; `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 CW_ROUTING=1 pnpm test:utility` runs with all four on; `CW_DEFEND_BASE=1` also turns on `defendBase`, #189: `defend` (a Regiment at its base under an Advance or a Follow engages an enemy inside the walls, or holds the Gate, `gateHoldDepth` inside it, when the enemy is at the Gate and not inside; a Hold, a Move and a Retreat never defend; Base threat is the new Consideration, `defendRadius` and `gateRadius` its Balance numbers); the group scores `hold` and `march` too, so it stands alone; `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 CW_ROUTING=1 CW_DEFEND_BASE=1 pnpm test:utility` runs with all five on; `CW_PURSUE=1` also turns on `pursue`, #190: a Regiment under an Advance whose enemy routs advances at it no further than `utility.pursueLimit` from where it began (`Regiment.pursuit`), then `march` takes it back to its order, and with it on a Routing enemy is not near for `march` and `engage`; `CW_REGROUP_GARRISON=1` also turns on `regroupGarrison`, #190: `regroup` (an AI player's Regiment under an Advance, #218, goes toward a far hero when nothing is urgent, without Joining it) and `garrison` (troops of the kinds flagged `aiGarrison` man an open gate tower when the base is threatened and come down `utility.garrisonQuiet` seconds after it is not, `Regiment.garrisoned`; the AI player then places no troops), engines, boss and hero lists not built; `CW_ATTACKED_ON_MARCH=1 CW_SHOOT=1 CW_ROUTING=1 CW_DEFEND_BASE=1 CW_PURSUE=1 CW_REGROUP_GARRISON=1 pnpm test:utility` runs with all seven on). The debug read-out is `enableDecisionLog(w)` then `lastDecision(w, r)`. Decision cost (#220): the budget is 0.5 ms mean and 2 ms worst per tick (ADR 0014; the owner ruled 2026-12-21 that the mean is the pass mark; the worst tick and the ticks over 2 ms are reported, not gated). Spread of burst decisions (#220): `planDecisions` / `endDecisionPlan` in `behaviour/decision.ts`, called from `stepRegiments`, let at most `utility.decisionsPerTick` Regiments decide in a step and make none wait more than `utility.decisionMaxWaitTicks` steps; a human player's new order goes first, a Routing or broken Regiment is never put off, and with every switch off it does nothing (a state hash identical to before); `Regiment.deferredSince` is its only state, and code that adds a Behaviour trigger must keep it from stranding a Regiment. To measure it, `pnpm fights:harness` reports it with the three dearest Considerations (`observeConsiderationTime(fn)`), a warm worst tick from a second play of each new-side match in the same worker (`--no-warm` skips it) and the ticks over 2 ms that had a garbage collection inside, and `stepRegiments` opens a decision pass (`beginDecisionPass`) in which the Regiments share World scans; code that changes who is garrisoned or waiting inside a step must call `invalidateDecisionPass(w)`.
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

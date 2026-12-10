# Replay regression baseline

`tests/replay.test.ts` runs fixed 20 Hz, three-minute solo-versus-AI and
two-human allied matches against AI players, plus a 60-second troop-combat
scenario. The prepared fixtures supply
resources and XP, places each human hero by a target keep, sets that keep and a
nearby opposing footman to 1 HP, and opens the target approach. These fixture
changes compress the capture and combat setup; the kills, territory capture,
outpost construction, AI, production, upgrades, orders, abilities, and match
simulation still run through `applyAction` and `step`. The troop-combat scenario
uses opposing regiments to exercise line, wall and wedge formations, a braced
frontal wall, cavalry charges, all four troop kinds, heroes, auras, siege damage
against a Keep and gate, tower garrison mitigation, deaths, and cohesion loss.
It includes mid-match assertions for the claimed interactions and an isolated
auto-target probe at the aggressive, charge and defensive aggro boundaries.
These replays check behavior across stable scripted scenarios, not natural
match pacing.

To intentionally record the current rules as the new baseline, run:

```sh
UPDATE_REPLAY=1 pnpm test
```

In PowerShell, use:

```powershell
$env:UPDATE_REPLAY = '1'; pnpm test
```

The environment variable writes `tests/replay/baseline.json` only when its
value is exactly `1`. Ordinary `pnpm test` runs compare against the committed
file and never update it. Review baseline changes alongside code changes.
Numeric values are rounded to six decimal places and object keys are sorted
before comparison. Array order remains significant. Mismatches report changed
paths rather than dumping the full world.

`REPLAY_COMBAT_ONLY=1 pnpm test` runs the troop-combat scenario alone. It is
useful for local mutation audits and still compares against the combat branch
of the full baseline; it cannot record a partial baseline.

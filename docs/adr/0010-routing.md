# Routing

**Flank and rear are judged by the struck soldier's own facing, with new losses, since [ADR 0015](0015-no-formations-troops-walk-and-fight-as-individuals.md) (2026-12-23), and nothing re-forms; the rest stands.**

Owner decision 2026-12-15 (issue #138, ticket #150): "a Regiment whose cohesion reaches zero breaks and runs toward its Keep, ignoring orders, until it rallies (a few seconds out of combat, sooner near its hero); routing troops take extra damage from behind." A rules change in `src/game/combat` (`routing.ts`, with small hooks in `formations.ts` and `combat.ts`); the client draws the state it is sent.

## Decision

- **Cohesion** stays the Regiment's existing 0 to 100 value. It falls with casualties (`cohesion.casualtyLoss`, 8 a death), the hero's death (35), charges and, new, blows on the Regiment's flank (`cohesion.flankHitLoss`, 0.5) and rear (`cohesion.rearHitLoss`, 1.5), sides measured from the Regiment's facing with the front and rear arcs mirroring `frontalCosThreshold`. It recovers only out of combat (not while engaged, ADR 0007), at the old rates. Soldiers away from their slots no longer cost cohesion (`cohesion.separationLoss` is gone): the old rule counted every soldier more than 7 m from his final slot, so any march longer than that drained 1.6 a second, and with routing a shield wall marching 150 m unopposed broke halfway (tests/formations-hold.test.ts).
- **Charges.** A charge shakes the Regiment it hits by `cohesion.chargeLoss` (22) in all, shared over the charging Regiment's riders (22 / riders per charge blow), not 22 for every blow. Since ADR 0007 every rank of a charging wedge strikes with the charge bonus for 4 s; at 22 a blow, two 20-rider wedges both broke 1.4 s after contact with nobody dead. A lone rider still costs 22 a blow.
- **Rout.** When cohesion reaches zero (checked before any recovery) a Regiment with soldiers in the field routs: `Regiment.routing` is `true`, it gets an ordinary Retreat order to its home Territory's muster point in front of its Keep, drops its formation (no march block, no formation pace: each soldier runs on its own path at the Retreat speed, `retreatSpeedMultiplier` times its own) and fights no one (a Retreat order acquires no targets). Its cohesion stays 0 while it routs. Detached soldiers of the Regiment run with it; soldiers in a tower stay there.
- **Orders refused.** A routing Regiment ignores orders: `commandRegiment` does nothing for it (this covers the AI and escort-all), `command` leaves its soldiers out, and an `order`, `formation`, `escort` or `assign` action that reaches only routing soldiers is refused with `reason: "routing"` (`actionRefusal`; the server sends `error` `code: "action-refused"`, also for `card` commands). An action that also reaches the hero or a steady Regiment is accepted for those. Engagement and target priority are settings, not orders, and still change. The AI leaves routing Regiments and their soldiers alone.
- **Rally.** A routing Regiment rallies after `routing.rallySeconds` (6) with no enemy (any hostile unit but a gate: troops, also in a tower, heroes, the boss, a Keep) within `routing.quietRadius` (25 m) of any of its soldiers, or after `routing.heroRallySeconds` (3) when its hero is within `routing.heroRadius` (20 m) of one of them. The clock (`Regiment.routingQuietSince`) restarts whenever an enemy comes within 25 m. A hero placed in the Regiment's formation (#143) stands among its soldiers, so it counts without any field from that change. On rallying, `routing` is removed, cohesion is `routing.ralliedCohesion` (40), the Regiment holds where it stands and re-forms facing back the way it came, and takes orders again.
- **Rear damage.** A routing soldier has no formation: no frontal cover, no flank penalty, no shield-wall brace. A blow from behind it (relative to the way the soldier itself faces, which is the way it runs) does `routing.rearDamageMultiplier` (1.5) times the damage.
- **Empty Regiment.** A routing or zero-cohesion Regiment whose last soldier falls stops routing, holds, and has the rallied cohesion (40), so its next recruits do not break the moment they arrive.
- **Names.** Routing troops *rally*; that is not a Rally Point (where new waves gather, #152) and not the hero's Rally ability. Code and wire use `routing` and `routingQuietSince`; Balance uses the `routing` block.
- **Spacing in pursuit.** A rout at run speed and a pursuit at full speed ran through crowds (40 against 40 knights overlapped to 74% of their radii; ADR 0005 holds them to 90%). The rule that a fighter does not step into another unit, which held only within 8 m of its enemy, now also holds at any distance for a soldier chasing a routing enemy, and for a routing soldier against enemies. A routing soldier still flows through its own side, as on any march: blocked by friends too, a router stood behind a friend in its way for minutes. A routing soldier whose step is blocked tries the same side-steps as an engaged one (#140). Applying the rule to every engaged soldier instead made soldiers queue for over 5 s in the seeded AI fights of tests/regiment-engagement.test.ts. Soldiers with no enemy left, dressing back into formation after the fight, still flow through one another (ADR 0005), and tests/combat-spacing.test.ts counts only pairs where one of the two is in the fight (has an enemy or is routing).
- **Movement.** `routing.ts` writes no positions; the run is an ordinary order through the existing movement code, so the single `moveUnit` rule of #142 applies to it unchanged.

## Consequences

Fights end with one side running before it is wiped out, and pursuers cut down routers from behind. In the seeded four-AI matches Regiments rout often (dozens of times a match) and most rally within ten seconds. Match lengths and rout counts before and after are in the ticket report; the pacing window was rechecked.

## Joined with solid ground (ADR 0009) and the hero in formation (ADR 0008)

Routing was built before #142 and #143 and joined onto them unchanged in its rules (renumbered from 0008 to 0010 in the join; 0008 is the hero in formation).

- **Every step of a rout is a `moveUnit` step.** The run home is an ordinary Retreat order on the ordinary path, so it stops or slides at walls, rock and closed Gates. The crowd rule (a pursuer and a router do not step into the other side) reverts a step with `moveUnit`, and a routing soldier whose step is blocked tries the same side-steps as an engaged one, each to ground its whole body fits on (`bodyFits`). tests/routing.test.ts runs a rout from places pressed against the Regiment's own base wall, up to 40 m either side of its gate: every soldier gets home through the gate, and no body overlaps or crosses solid ground on the way.
- **The hero is let go.** A Regiment that routs is given a Retreat order, and a joined hero leaves a Regiment on Retreat (ADR 0008): it stands where it is and fights, it does not run with the rout. A hero is never joined to a routing Regiment (`heroJoinIndex` passes over it), so an order to the hero and a routing Regiment together moves the hero alone. A hero standing in a formation takes the formation's blows like its soldiers, so a blow on its flank or rear costs the Regiment cohesion as one on a soldier does.
- **Measuring fights.** A seeded AI fight in which a Regiment of either side is ordered to Retreat or routs while it is measured is a pursuit and is not scored for the striking share in tests/regiment-engagement.test.ts (its idle limit still holds).

## Amendment (#178, parent spec #158): rally at base and a maximum rout time

- **Rally at base.** A routing Regiment also rallies the moment at least `routing.homeShare` (0.6) of its living, ungarrisoned troops are home, whether or not an enemy is near. Home is inside the walls of its own base (the square the base wall encloses, its gap at the Gate included; `MapTerritory.base`), or within `routing.homeRadius` (30 m) of its Keep on a Map with no base wall. The chase that followed a Regiment home used to hold its quiet clock at zero for ever (ADR "Rally" above); it no longer matters at home.
- **At base, facing.** A Regiment that rallies at base holds as before, re-formed with `routing.ralliedCohesion`, but faces the nearest enemy within `routing.quietRadius` of its troops, else its own nearest Gate, instead of turning about. Holding, it engages enemies in reach inside the base.
- **Maximum rout time.** No rout lasts longer than `routing.maxSeconds` (60 s from the moment it broke): it then rallies where it stands, turning about as in the field, enemy near or not. The start time is rules-side state, not on the wire.
- **Field rally unchanged:** the quiet time (`rallySeconds`, `heroRallySeconds`) with no enemy within `quietRadius`.

## Amendment (#179): Routing troops defend themselves

The line above that a Routing Regiment "fights no one" is no longer true. A Routing troop takes a target in two cases, and only a **melee** target already **in reach**; it never chases, never leaves its path for one, and an enemy it cannot reach is ignored:

- it stands within `routing.homeRadius` (30 m) of its own Keep: any enemy in reach, whether it struck first or not; or
- it was struck in melee (the enemy is a melee troop that has it as its target) and the enemy is faster than it (its retreat speed, `tuning.combat.retreatSpeedMultiplier`) or the troop is blocked (its path made no progress: `navigationStuck`).

Otherwise it keeps running, so a rout with a clear way home and a slower attacker is still a rout. Ranged and garrisoned troops, and the hero, take no such target. Routing orders are still refused, and a troop that strikes holds still while it does. Nothing new on the wire. The test "chased home" now starts the Regiment near its base: knights faster than footmen catch a Regiment further out, and its troops stand and fight there until the maximum rout time.

## Amendment (#180): recruits never arrive Routing

Routing is a mark on the Regiment, so a recruit that joined while any survivor still ran took the retreat order and counted as Routing. Now the rules tell the troops that broke from the troops that joined after:

- A wave raised into a Routing Regiment (both spawn paths: the home Territory and a captured one share `raiseWave` in `stepTerritory`) is marked `Unit.waiting`. A waiting recruit is ordered on its own (`tactical`), not Routing: it takes no retreat order, runs no rout rule (full formation speed, no rear-damage bonus, no Cohesion loss from blows), and goes to the Rally Point of its Structure or Keep, else the Territory's muster point, with an ordinary move order.
- It can be ordered and selected like a troop of a steady Regiment: an `order` that reaches a waiting recruit is not refused with `routing`.
- It is left out of the rally test: the home share, the quiet clock, the hero check and the maximum rout time look only at the troops that broke. A recruit standing at home does not rally the Regiment.
- When the Regiment rallies, or its last survivor falls, every waiting recruit is a plain member again (`waiting` removed, not `tactical`) and takes its slot in the hold-and-re-form that follows; nobody assigns it by hand.
- The AI never moves fresh troops into a Routing Regiment (`ai.ts`: a troop whose role names a Routing Regiment stays where it is) and leaves waiting recruits alone.
- Wire: `waiting` (`true`, absent otherwise) is a new optional field on a unit in the snapshot; the protocol version does not change.

**Owner decision 2026-12-18 (follow-up to #179):** for self-defence "at its own Keep" means *home* as the #178 rally rule has it: the whole base (`isHome`: the base square, or `routing.homeRadius` of the Keep on a Map with no wall) and also the Territory's muster point (`territory.rally`) within `routing.musterRadius` (15 m). A Routing troop there strikes any melee enemy in reach. A Regiment caught in the open by faster troops fights in place until the maximum rout time, as the amendment above says; that stands.

## Amendment (#181): every loss of Cohesion has a cause the player can see

The ledger report (docs/cohesion-report.md, #177) found three losses that reached Regiments with no enemy near them. Each is fixed by a Balance number in the `cohesion` block:

- **Hero death** (report: 3 routs finished, heroDeath falls from 152 m to 383 m): the hero's death costs `cohesion.heroDeathLoss` only for the Team's Regiments whose anchor is within `cohesion.heroDeathRadius` (60 m, a little over twice the quiet radius, about where a Regiment could see its commander fall) of where it fell.
- **Flank and rear hits from fire** (report: rear/flank falls from attackers 37 m to 249 m away, up to six 1.5 losses within 0.6 s): a flank or rear hit by a non-melee attacker (arrows, muskets, tower garrisons, Keep shots, catapult hits) costs Cohesion only when the attacker is within `cohesion.hitRange` (25 m, the quiet radius) of the struck troop, and at most once per `cohesion.hitInterval` (1 s) for a Regiment (`Regiment.hitLossAt`). Sides are judged from the Regiment's facing, as before (the spec's "single troop's facing" was not what the code did). Melee hits are unchanged. The distance in the ledger note is now from the struck troop.
- **Boss smash** (report: 11 losses of 3.3 in one blow): one loss of `cohesion.bossSmashLoss` (3.3, the old 0.15 of `chargeLoss`) for each Regiment the blow reaches, however many of its troops it hits.

Nothing else is changed: casualty and charge losses, and recovery, are as before. A test holds that every fall in a seeded AI fight has a cause from the closed list and that no rout's window holds a fall from beyond these ranges. `Regiment.hitLossAt` is a new optional field on the wire (a time), the protocol version does not change.

## Amendment (#192, 2026-12-21): the trigger is the `rout` Behaviour

ADR 0014 replaces the threshold of "Rout" above. A Regiment breaks when `rout` is its best Behaviour and rallies when `rally` is; the old trigger in `updateRouting` is deleted, and that function now only keeps the quiet clock and the zero Cohesion of a Routing Regiment. No number of this ADR changes. `rout` still needs Cohesion at or below `utility.routBelow`, which is 0. The rally rules (home share, quiet time, hero near, maximum rout time) are read as the Consideration Rally ready and end a rout on the same step as before.

What is different for a player:

- A Regiment that breaks at its base or beside its hero (joined or within `routing.heroRadius`) rallies at once, where it stands, and never runs. Before, it broke first and rallied after 3 s beside its hero, or as soon as the home share was met. So a joined hero is no longer let go by a rout; a hero that comes near a Regiment already running still hurries its rally to `routing.heroRallySeconds`.
- A Regiment under a Retreat order does not rout (owner, 2026-12-19).
- The player's standing order is kept apart while the Regiment routs. After the rally it holds, as before.

Refused orders, waiting recruits, self-defence and the rear-damage rule are unchanged.

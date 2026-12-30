# Kingdom has no Routing and no Cohesion; troops move only on an order or at an enemy

Status: 2026-12-29. The first three points under "Decision" (no Cohesion and no Routing; what goes with them; what stays) are built and Accepted (#265), and so are the fourth and fifth (men stay where a fight ended; a fighting soldier keeps to his enemy; #266), in both modes. The points on Summon, on following the hero and on escorts are built and Accepted (#267). The other points are Proposed: the tickets of the series "Kingdom rebalance / R" build them. The points are the owner's answers of that day.

Owner, after playtest 5: "Combat mechanics are also not what they should be, troops still run around randomly some times, look at how The Scouring handles combat and clone it for this game." Asked when: "when it is escorting a caravan or when the hero calls army."

ADR 0010 (Routing) holds for Classic only from here on. ADR 0015 said "routing stays"; in Kingdom it does not.

## Decision

- **No Cohesion and no Routing in Kingdom.** A Regiment there has no Cohesion value, never routs and never rallies. Its troops obey every order and fight until they die or are ordered away. Classic keeps both as they are.
- **What goes with them in Kingdom:** the Cohesion losses for casualties, flank and rear blows, charges and the hero's death; the extra damage a routing soldier takes from behind; the Cohesion part of the hero skills Rally, Discipline and Commander's Resolve. Rally keeps its speed burst, Discipline its troop health, Commander's Resolve its healing.
- **What stays:** the knights' charge and the footman's brace against it (they are damage, not Cohesion); the engagement and target-priority settings on the troop card; a computer player's own decision to take an army home, which is an order like any other.
- **After a fight men stay where it ended** (both modes). Before, each walked back to his Spot.
- **A soldier who is fighting keeps to his enemy** until it is dead or out of his reach; only a player's Move pulls him off (both modes). This is the one rule of The Scouring's fighting that its data files show; how its player units choose targets is compiled and was not read.
- **Summon replaces following the hero** (Kingdom). *Summon all* and *Summon Regiment*: the troops walk once to where the hero stood when he called and stay there. They walk without fighting until they are within 16 m of that place, then fight what is there. Garrisons, Caravan escorts and Catapults that are set up do not answer *Summon all*. The escort layouts (ring, vanguard, rear guard), "Gather army" and "stop escorts" leave the Kingdom cards.
- **Escort is for Carts, Caravans and Builders only** (Kingdom). The hero can no longer be escorted.
- **The Caravan escort is reproduced in a test and fixed**: it walks in a clump behind the Caravan, stops when it stops, and leaves only for an enemy within 12 m of what it guards.

## Why

- The Scouring's data files hold no morale, rout or formation of any kind.
- A routing Regiment runs home and ignores orders for up to 60 s. To a player that is troops running about on their own, whatever the reason.
- The two cases the owner named are both a Regiment following something that moves. One is removed (the hero), the other fixed (the Caravan).

## Consequences

- A fight in Kingdom is to the death unless the player orders his troops away: a beaten army is lost, not sent home at 40 Cohesion. Battles decide more, and the harness numbers for army sizes and match length move.
- The hero's death no longer shakes the troops near him.
- The Behaviours rout and rally are never chosen in Kingdom. The Behaviour loop stays.
- Rally, Discipline and Commander's Resolve are worth less in Kingdom than in Classic; their prices and texts are checked in the ticket.
- Classic's replay baseline changes once, for the two rules that reach both modes.
- The wire (protocol version stays 1): in a Kingdom match every Regiment's `cohesion` is the constant 100 (snapshot and HUD) and `routing` is never present, the same shape a steady Regiment has always had, so an existing client reads it safely. The Unreal client hides the Cohesion bar and the Routing mark in a Kingdom match.
- In the rules, `changeCohesion`, `startRout` and `updateRouting` do nothing in a Kingdom match, and the Behaviour loop leaves `rout` and `rally` out. The Behaviours `fallback` and `pursue` are never chosen there either: the first needs low Cohesion, the second a Routing enemy.

- As built (#266): when a Regiment stops being Engaged and has no way still to go, the middle of its men becomes its goal and the goal of its order, and each man's Spot is where he stands. That is so under an Advance or a Move that had arrived, a Hold, and an Attack whose target is gone. An Advance that had not arrived goes on to its goal after the fight, whether it was given before the fight or during it: ADR 0016's "then goes on to its goal" holds for Regiments, heroes and soldiers ordered one by one, in both modes. A Move, Retreat or Follow also goes on, an Attack goes on while its target lives, and in Kingdom a Regiment that waits before a wall for a way in has not arrived. A recruit still on the road comes up to the others.
- The enemy a soldier keeps to is a soldier or hero in his weapon's reach, for shooters too: an Attack on another enemy turns those who have none in reach. The exception of ADR 0014 amendment 5 stays: one who strikes turns, without walking off, to another enemy in reach with at least three fewer men on it. Without it 13% fewer blows were struck over head counts 10 to 40 (footmen, median 505 against 583), and attackers crowded on too few enemies. Heroes and Siege engines choose as before.

## Considered options

- *Keep Routing with gentler numbers.* Rejected: it is still movement against orders, which is what the owner objects to.
- *Remove Routing in both modes.* Rejected: Classic is not being changed, and its computer players and tests are built round it.
- *Copy The Scouring's Follow me and Dismiss.* Rejected: the owner chose a one-time Summon, and following is where he saw troops run about.

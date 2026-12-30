# Formations are removed; troops move and fight as individuals

Status: Accepted, 2026-12-23. Owner's decision after a playtest: "Let's remove the formation mechanics, they are sloppy and don't help with gameplay. Go all in on The Scouring attack/movement mechanics. One thing from my playtest I found is troops shuffling around and moving more slowly than they should because they are trying to get into formation. Hero also struggles to get through friendly troops when moving with a large regiment and can't get to enemies to swing."

It replaces the formation parts of ADR 0005 and 0006, the wedge and the return to formation of ADR 0007, ADR 0008 as a whole, the "sides measured from the Regiment's facing" of ADR 0010, and every mention of a formation in ADR 0014. Routing (ADR 0010), solid ground (ADR 0009), the orders (ADR 0014 amendment 4) and the commitment to one enemy (amendment 5) stay.

## Decision

- **Gone:** line, wall, wedge and column, slots, files, ranks and width, the march of a block, formation speeds, frontal cover, the flank penalty, the wall brace, the wedge's charge, the hero's place in a formation and "march at army speed". A Regiment is a control group: members, reinforcements, engagement, priority, Cohesion and a standing order.
- **Walking** (`combat/walking.ts`). `Regiment.goal` is the middle of a loose clump and `Unit.spot` a man's own place in it, dealt when the order is given from where the men stand to one another, so ways do not cross. Each walks there at his own full speed and waits for nobody. Men who go the same way share one route. He has arrived when he is at his spot, or near the point with arrived friends in his way, and then stands there: his spot becomes where he stands.
- **Friends in the way.** A standing friend steps aside for a walking one and stays where that leaves him. A siege engine does not step aside.
- **The hero** walks at his own speed. While he walks he has no contact with his own side's troops; where he stops to fight they are pushed off him (`HERO_INERTIA`), and he takes a place to swing from before any soldier. Ordered together with a Regiment he gets the same order and the ordered point itself; he joins nothing. Walls, rock and enemies stop him as they stop all.
- **Flank and rear** are judged by the way the struck soldier himself faces. `cohesion.flankHitLoss` is 0.4 (was 0.5) and `cohesion.rearHitLoss` 1.2 (was 1.5), so that fights break about as often and as early as before.
- **The charge** is for every knight in a charging Regiment that has run far enough: `tuning.combat.chargeMultiplier` 1.8. A footman who faces the rider braces: the charge then does nothing more than an ordinary blow. Into his side or back, while he routs, and into any other troop it has its full force. Footmen do 1.7 (was 1.4) times their damage to knights. Owner, 2026-12-23: rebalance knights against footmen; 10 charging knights beat 40 footmen, and now about 25 hold them.
- **Balance.** The `formations` block and the formation tuning are gone; `tuning.regiments` holds what is left.
- **The wire** (protocol version 1 kept). The `formation` action is refused as unknown; `facing` and `width` in an order are accepted and ignored. Gone: `formation`, `width`, `facingOrdered`, `march` and `hero` of a Regiment, `slotIndex`, `marchProgress` and `movementGroup` of a unit, `movementGroups`, and a player's `marchWithArmy`. New: `spot` of a unit.

## Consequences

- Ranged soldiers have no rear rank. Under an Advance they stop at their own reach.
- After a fight under an order that is done a man stays where he stands (ADR 0017; before, he went back to his spot); one on his way goes on. The Regiment does not dress.
- Escort layouts of the hero (ring, vanguard, rear guard) stay.
- The archers of an AI player step back at full speed and so stay away from footmen for longer than in a formation.
- At the start of a fight one Regiment is dealt its places in a step (`walks.ts`), since a deal is the dearest thing in a step.

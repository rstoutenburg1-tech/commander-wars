# Engaged Regiments fight as individuals

**What it says of formations (the wedge's charge, dressing back into formation) is replaced by [ADR 0015](0015-no-formations-troops-walk-and-fight-as-individuals.md) (2026-12-23); engagement stands.**

Owner playtest 3, 2026-12-15: "Most troops simply hang back without attacking, especially cavalry wedges: only one or two front troops do anything. In battle lines or shield walls almost everyone just sits around." A rules change in `src/game/combat` (`engagement.ts`, `combat.ts`, `slots.ts`); the client only draws positions.

## Cause

Measured on 20 against 20 on open ground (share of living soldiers striking, per second after first contact; line, wall, wedge of knights, column): 50%, 30%, 25% and 25% at best, and they stayed there. Soldiers kept the slot of the target they had picked, and only ring 0 of a target's attack slots may swing (ADR 0005). Behind the front rank the ring 0 slots were already occupied by the front men's bodies, so the rest picked the same few front enemies, queued behind their own front rank (blocked by the rule that a fighter never steps into another unit) and never struck. Nothing sent them round the flank. A soldier also kept a target it could not reach while an enemy stood in reach beside it.

## Decision

- **Engaged.** A Regiment becomes engaged at first contact (an enemy troop or hero within a soldier's weapon reach, plus half a metre) and stays engaged while any enemy troop is within 25 m of any of its soldiers; it ends 3 s after the last one leaves. `Regiment.engagedSince` and `engagedUntil` hold this (plain numbers, so a cloned World and a replay agree). The numbers are constants in `engagement.ts`, not Balance data.
- **While engaged**, a soldier ignores the doctrine's aggro and leash and looks for enemies out to 25 m. A melee soldier that cannot reach its enemy (no free ring 0 slot, or friends standing in the way) takes the nearest enemy within 25 m that has a free ring 0 slot, preferring one it can walk to directly; if the straight way is shut it sidesteps along the line toward the nearer flank (left of the regiment's centre goes left, right goes right), so the rear ranks lap round like a conveyor. Slots stay spaced by ADR 0005 and a slot is not offered where another soldier already stands.
- **Open ground only.** The sidestep point must be walkable, free of gates and with room for the soldier (on a ford beside cliffs the old rule pinned a soldier against rock for 14 s). A soldier boxed in by its own men tries a step to either side of its heading, never nearer its enemy and never into another body.
- **Whoever can reach, strikes.** An engaged soldier that has an enemy within weapon reach strikes it from wherever it stands, whatever ring it holds; the slot only says where it walks to. A soldier whose chosen enemy is out of reach but whose neighbour is in reach strikes the neighbour.
- **Ranged soldiers** in range stay put and shoot; out of range they close to range (the 25 m looking distance replaces the leash).
- **Pace.** An engaged soldier with an enemy is not held to a slow formation's march pace (the shield wall's 65%); it fights at its own speed, and a wedge keeps its own faster pace through contact.
- **Charge.** A wedge of cavalry on the Charge doctrine strikes with the charge bonus in every rank during the first 4 s after first contact, on top of the existing rule (travel since the last blow). Shield wall braces still cancel it.
- **Shield wall** keeps its line (front rank soldiers already in reach do not move) and its frontal reduction; the ranks behind close gaps as soldiers fall and wrap the flanks once the front is full. Formation numbers in Balance do not change.
- When the engagement lapses the Regiment's existing dress behaviour (ADR 0006) takes the soldiers back to their slots.

## Consequences

More soldiers strike at once, so fights are shorter. The pacing window (580 to 1250 s) and the replay baseline were rechecked after this change (see the ticket report for results).

## Amendment (#212): sieges across a shut Gate are not scored

The engagement measure (tests/regiment-engagement.test.ts) leaves out soldiers whose nearest enemy is behind a shut Gate, and a fight with fewer than 3 soldiers left on its smaller side is a siege: its share is not scored and its soldiers are not held to the idle limit (owner decision, 2026-12-19). A Regiment besieging a shut Gate is still not engaged; the rule above is unchanged.

## Amendment (#224): a soldier boxed in by its own men (2026-12-27)

- A soldier whose step is shut by a friend tries a step to either side as soon as it is out of reach at all, not only once it is more than 0.5 m out.
- One with no place to swing from still waits behind the fight (ADR 0014 amendment 5), also when that is just out of reach. Letting it go on instead was tried and left only one standing fight in the large-fights test.
- The step to the side of a crowd before a Gate or Keep, or in a pursuit, is not turned the other way within `commitStallSeconds` of the last turn (`commitment.sideAt`, server only).
- A way walked to its end is looked for again when the destination has moved at all, not only by more than 1.5 m (`moveOnGrid`).
- The fourth fault the ticket names, the enemy changing every tick when every way is shut, went with the deal of places (ADR 0014 amendment 5).

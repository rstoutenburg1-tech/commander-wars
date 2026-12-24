# The hero fights in formation

**Replaced by [ADR 0015](0015-no-formations-troops-walk-and-fight-as-individuals.md) (2026-12-23).**

Owner playtest 3, 2026-12-15: "Hero should be able to be in formation with troops (leading cavalry charges, in the middle of a battle line, etc.)." A rules change in `src/game/combat` and `src/game/core` (#143). The client draws positions and sends the same orders as before; its selection mirror changes (below).

## Before

The hero was never part of a Regiment. A selection of the hero and a Regiment was split into two orders: the Regiment marched to the click in its formation and the hero walked straight to the click point on its own, at its own speed, and stood wherever it got to.

## Decision

- **Joining.** `Regiment.hero` holds the id of the hero standing in that Regiment's formation; the hero's `regiment` is then that Regiment's number and its `tactical` is false. When a move, advance or attack order goes to a selection holding the hero and one or more whole Regiments, the hero joins the one with the most living soldiers; a tie goes to the one whose soldiers' middle is nearest the hero, then to the lower number (`heroJoinIndex`, `core/selection.ts`). A Regiment with no soldiers is never joined. A formation order (`formation` action) given with the hero also joins it, unless that Regiment is escorting the hero or retreating. A Hold given to the hero with its own Regiment keeps it in. A hero is in one Regiment at a time.
- **Its place.** The hero takes the place nearest the middle of the front rank: the tip of a wedge, the middle of a line's or wall's front rank, the head of a column (with an even number of files, the middle place with the lower index, `floor((files - 1) / 2)`, which has the negative side offset). The soldiers fill the other places in slot order, so a soldier whose place the hero took moves one place along (`troopFormationSlots` with the hero in the list). A ranged-only Regiment puts the hero alone in front of its first rank. Without a hero the layout is unchanged.
- **Moving.** The hero marches in the block (`formationMembers`, `regimentMarchGoals`) at the pace of the Regiment's slowest soldier, whether that is slower than its own speed (a shield wall) or faster (a cavalry wedge carries it). It does not set the pace. Walking to its place it may use its own speed if that is faster, and soldiers make way for it (it gives way last in hard separation, as a soldier holding its ground does), so a hero joining from behind a wedge reaches the tip in a few seconds instead of being held behind the second rank.
- **Fighting.** The joined hero is one of the Regiment's fighters: its contact engages the Regiment, and while the Regiment is engaged it follows the engagement rule (ADR 0007) with the soldiers, at the formation's pace. It gets the formation's frontal reduction (at the non-footman factor) and flank increase like a soldier; leading a cavalry wedge on the Charge doctrine it strikes with the charge bonus like the riders. It keeps its own target priority and its own melee damage.
- **Near its hero.** A Regiment with its hero joined counts as near the hero for cohesion recovery (and the Discipline skill), and its soldiers get the Command aura, however far the block stretches.
- **Leaving.** The hero leaves when it is ordered without a whole Regiment (it then carries out that order on its own), on Retreat (ordered with the Regiment it retreats on its own; the Regiment retreating alone lets it go), when its Regiment is told to escort the hero, when the Regiment has no soldiers left, or when the hero falls. A Regiment that lets the hero go leaves it standing where it is, fighting anything that comes near (an advance to its own position, as after Stop). `stopEscorts` holds a joined hero's Regiment rather than ordering the hero alone, which would take it out. Ordering the Regiment alone keeps the hero in it. Hero abilities work while joined.

## Wire

Additive, so the protocol version stays 1. Snapshots gain `regiments[i].hero` (the joined hero's unit id, absent when none). While joined, `units[hero].regiment` is that Regiment and `units[hero].tactical` is false. No action changes shape; an `order` that holds the hero's id and a whole Regiment's soldiers (or its number in `regiments`) now joins the hero.

## Selection (mirrored by the Unreal client)

`orderGroups` puts a selected hero into the group of the whole Regiment it would join (`heroJoinIndex`) instead of the loose group, so a click order sends the hero in that Regiment's `order` action (`ids` = the soldiers then the hero, `regiments` = [that number]) and with that Regiment's destination. With no whole Regiment selected the hero stays loose as before. The group's centre is still its soldiers' middle; its weight in `groupDestinations` counts the hero.

## Considered options

- *Let the hero set the pace (slowest member).* Rejected: a hero on foot would slow a knight wedge by a third, and the owner asked for the hero to lead cavalry charges.
- *Give the hero a separate place in front of the formation.* Rejected: the owner asked for the hero in the formation, in the middle of a line; a real place keeps the shape and the frontage.
- *Keep the hero out of hard separation's give-way rule.* Rejected: measured, a hero joining a wedge from behind was held behind the second rank (2.1 m spacing, two knights' bodies) for the whole march, and the block slowed to its catch-up pace (80%) waiting for it.

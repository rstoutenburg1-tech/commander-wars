# Troops keep their spacing in combat and march in formations that follow the corridor

**The formation marches and corridors are replaced by [ADR 0015](0015-no-formations-troops-walk-and-fight-as-individuals.md) (2026-12-23); the spacing in combat stands.**

Owner playtest, 2026-12-14: combat troops piled on top of one another, and a moving group did not adapt to gates, bridges and fords. Both are rules changes (the client only draws positions), made in `src/game/combat` and nothing else outside Balance data.

## Spacing in combat (#118)

- **Hard separation** (`separation.ts`). After every unit has moved, no two living units are closer than `overlapFloor` (0.95) of the sum of their collision radii. Pairs are found over a spatial hash, pushed apart in several rounds per tick (the unit that is holding its ground gives way last), each unit moves at most `separationMaxStep` per tick, and a push never enters ground that is not walkable, never crosses a closed gate and never squeezes a unit against a Structure footprint. Ranged troops keep `rangedSpacingFactor` times their radii from each other, so archers and musketeers stand in loose ranks.
- **Slots** (`slots.ts`). A melee attacker does not walk to its target's centre. Around a target there are rings of slots (ring 0 touches it, ring 1 stands one rank behind, and so on), by attacker and target radius; for a Structure or gate the slots are the arc facing the attacker (the frontage). Slots are claimed nearest attacker first, so the assignment depends only on positions and is rebuilt every tick: replays and prediction need no extra state. Only ring 0 swings; the rest queue behind and step up as slots free. A fighter does not step into another unit, so a crowd in a fight queues instead of piling up.
- **Targets.** A melee unit that chooses its own target counts the attackers a target already has (`crowdPenalty` per attacker beyond the room round it), so two regiments meeting pair off along the line instead of everyone converging on one.
- **Facing** turns at most `turnRate` radians per second (`Unit.facing`, already on the wire), and a unit eases off over the last `arrivalSlowDistance` metres of a walk instead of stopping dead.

- **Sieges.** Slots round a Keep or Gate that stands behind walls and rock cannot sit on the ring: a slot over blocked ground moves outward along its bearing to the first open place, and a besieger may press up to the footprint it is hitting (otherwise nobody could reach the Keep).
- **No hops.** A step that ends on blocked ground keeps the open part of the step, slides along the obstacle or glides to the nearest open cell by at most one step (`moveOnGrid`), never the old snap of a metre or more; the Merchant's circle (which lanes cross where rock hems it in) no longer pushes a soldier on the march back to the rim, only one that has stopped inside it, a step at a time. `tests/blocking-invariant.test.ts` now fails on any unit moving more than a metre in a tick.

Fewer attackers at once means a longer fight. The pacing window (580 to 1250 s) is kept by Balance data only: `attackModifiers.melee` against `base` (Keep) and `gate` was raised from 1 (0.8 for the musketeer) to 1.4 and 2.1 (musketeer 1.12 and 1.68, knight Keep 1.05), because a Gate has room for about six attackers in front where a blob used to put forty on it. Match lengths: free for all 631 s, neighbours allied 1087 s, across the river 677 s.

## Formations through corridors (#119)

- **Corridor profile** (`corridor.ts`). The free width to either side of a route is measured on the same walkability the pathfinder uses (cliffs, deep water, gate walls and Structure footprints all block), sampled every 2 m and measured lazily.
- **March** (`march.ts`). A regiment marching as a body keeps ranks and files by unit radius. The files it can keep at a point are `floor(usable width / spacing) + 1`; it narrows at once when the corridor within a block's length behind and eight metres ahead is narrower, and widens only after the way has stayed clear for half a second. Narrowing (`narrowSlots`) cuts every rank into evenly sized rows left to right, so the order of the soldiers never changes. Each soldier heads for its own place on the route two metres ahead, so no one takes a detour of their own; the block slides sideways only as far as it needs to stay inside the free ground and keeps a margin clear of corners; soldiers that are in place do not outrun the slowest member (stragglers are not held back). When the median soldier is within `formationReformDistance` of the end, ranks are matched to the destination slots front to back and left to right.
- Existing formation and engagement commands are unchanged: the formation's own slots are the natural width, narrowing only changes how many files are in use while marching.

## Considered Options

- **Soft separation only (the old push factor).** Rejected: it is a spring, so crowded fights stayed overlapped.
- **A flow field or per-unit reservation tables for corridors.** Rejected as out of scope: the full regiment and marching revamp is a parked idea. Measuring the corridor along the existing route is enough for gates, bridges and fords.

## Amendment (#212): a soldier at a Gate or Keep is not stuck behind a striking friend

A soldier whose target is a Gate, Keep or other Structure takes a place on the attack ring (ring 0 strikes, the rest queue behind). Its first step toward a ring 0 place can be reverted every tick by the crowd rule when a friend stands striking in the next place (about 1.03 m against a floor of 1.14 m), and the waypoint that gets an engaged soldier round such a friend was dealt only to soldiers of an engaged Regiment. A Regiment that besieges a locked Gate is never engaged (ADR 0007: contact is an enemy troop or hero), so the soldier stood for ever (seen in a seeded AI match: 75 s).

The rule now: a soldier that is not a ram, whose slot is on ring 0 of a Structure or Gate, and who is inside the crowd rule's zone (less than its attack range plus 8 m from the target) is dealt the same waypoint round the friend as an engaged soldier when its first step toward the place is shut by bodies (or the way is blocked). It still strikes only from ring 0, no place is dealt where another soldier stands, and the spacing rules above are unchanged. The Regiment is not engaged by this (ADR 0007 is unchanged), and no soldier leaves the siege for an enemy behind the locked Gate. No Balance number, no wire field.

Two more rules, from the scan of the six seeded layouts (#212):

- Places are dealt only where the soldier can walk. A place across a shut Gate and its wall line is not usable for it (one plane test per Gate in the place-dealing callback, no path search), so when no reachable ring 0 place is free the soldier takes ring 1 or deeper and queues; it never holds a far-side place.
- At the end of a row of strikers the friend beside the soldier is the only thing in its way: it steps 1.2 m out from that friend first, then on to its place. When bodies stand on the straight way, the waypoint goes to the side with no body on the way out or on the way back to the place.

A soldier waiting behind a full ring 0 is in the queue, and is not stuck: it is stuck only when it neither moves nor strikes for more than 20 s while a free ring 0 place exists at its target (`tests/gate-queue.test.ts`, `tests/fixtures/ring-zero.ts`; the scan of a layout is `CW_STUCK_SCAN=0011 pnpm exec tsx --test tests/stuck-scan.test.ts`, which reads the dealt ring through `structureRingForTests`, a map no rule reads).

Rejected for this: counting a siege as engagement (it makes a besieging Regiment hold and fight, ADR 0007); a sidestep in the advance (it broke pacing and the fights test); re-dealing the soldier to ring 1 (one footman in three struck a Keep that had room); an unbounded waypoint (it broke the scripted matches and the ram siege).

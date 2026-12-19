# Commander Wars

A real-time strategy game where each player commands a hero and regiments of troops, holds territories and fights to destroy the enemy Keep.

## Battlefield

**Unit**:
Anything on the battlefield that has health and can be ordered or attacked: troops, the hero, the boss, the Keep and gates.
_Avoid_: Entity, actor

**Team**:
One of the four sides in a match, named Azure, Crimson, Amber and Violet, each with its own colour; a lobby seat takes its team's name.
_Avoid_: Seat colour, faction, Blue/Red/Green/Purple

**Troop**:
A trainable soldier: footman, archer, musketeer or knight, or a Siege engine.
_Avoid_: Soldier, minion

**Siege engine**:
A large crewed machine trained like a Troop once the Keep reaches the Tier it needs: the ram (Tier 2) or the catapult (Tier 3). It stands only at the rear of its Regiment's formation and does not fight as an individual when the Regiment is Engaged.
_Avoid_: Siege weapon, artillery unit (for both)

**Ram**:
The Siege engine that strikes Structures from reach: hardest against gates, less against the Keep, almost nothing against soldiers. It strikes a gate only while no defender stands at the gate's passage on its side; soldiers wreck it unless it is escorted.
_Avoid_: Battering ram, siege ram

**Catapult**:
The Siege engine that throws a stone in an arc over long range: it lands after a flight on where its target stood and hits everyone in a small area there, hardest the Keep and gate towers. It cannot fire inside its minimum range.
_Avoid_: Trebuchet, artillery (for the unit)

**Regiment**:
A numbered group of troops that takes orders together, with a formation and a facing.
_Avoid_: Squad, group, army

**Column**:
The fourth formation a Regiment can take, next to line, wall and wedge: two to four files wide, the fastest on the march (a little faster than the wedge), with no frontal damage reduction and the worst damage from the flanks. It is meant for long marches; it keeps the Regiment's slots like any formation and is narrow enough to pass a gate or bridge without squeezing.
_Avoid_: Marching column, file

**Engaged**:
A Regiment from first contact until no enemy has been within 25 m of any of its soldiers for 3 s. While engaged its soldiers fight on their own: every soldier who can reach an enemy strikes, the rest go to the nearest enemy they can reach (lapping round the flanks), and the doctrine's aggro and leash are ignored. When it ends, the Regiment dresses back into its formation.
_Avoid_: In combat, aggroed

**Joined**:
The hero standing in a Regiment's formation. Ordered to move, advance or attack (or given a formation) together with one or more Regiments, the hero joins the largest of them (a tie goes to the nearest): it takes the tip of a wedge, the middle of the front rank of a line or wall, or the head of a column, marches at the soldiers' pace, gets the formation's protection and charge, and fights with them when they are engaged. It leaves when ordered without a Regiment, on Retreat, when its Regiment escorts the hero or is destroyed, or when it falls. Its abilities work as usual.
_Avoid_: Attached, embedded, leading (for the state)

**Cohesion**:
A Regiment's order and nerve, 0 to 100. It scales the formation's frontal cover, falls with casualties, the hero's death (only for Regiments within 60 m of where it fell), charges and blows to the flank and rear (fire from further than 25 m costs none, and at most one such loss a second), and the boss's smash (one loss for each Regiment), and recovers only out of combat. At zero the Regiment routs.
_Avoid_: Morale

**Routing**:
A Regiment whose cohesion has reached zero: it drops its formation, runs toward its own Keep, ignores orders until it rallies and fights only to save itself (a troop struck in melee by a faster attacker, or blocked, or at its own Keep, strikes a melee enemy in reach and never chases), 6 s after the last enemy was within 25 m of it (3 s when its hero is within 20 m of it or in it). It also rallies as soon as 60% of its troops are home (inside the walls of its own base, or within 30 m of its Keep where there is no wall), enemy near or not, and faces the nearest Gate or enemy; and no rout lasts longer than 60 s, when it rallies where it stands. A Regiment that rallies holds, re-formed, with 40 cohesion. Routing soldiers take 50% more damage from behind. A routing Regiment *rallies*; that is not a Rally Point and not the hero's Rally ability.
_Avoid_: Fleeing, panic, broken (as the name of the state; "it breaks" for the moment it routs is fine)

**Structure**:
A building on a territory site: Barracks, Workshop, Gold Mine, Forest or Quarry. The Keep is a unit, not a structure.
_Avoid_: Building (in general speech), outpost

**Structure Site**:
A spot on the map, set by the map, where one structure can stand.
_Avoid_: Slot, plot, building spot

**Territory**:
A group of structure sites with an owner; a player's home base is their starting territory.
_Avoid_: Outpost, zone, region

**Map**:
The layout of one battlefield: its size, bases, territories, structure sites, gates, obstacles, terrain and atmosphere, and on a Coded Map its lanes. Distances on a map are in metres, and troops and structures are true to life size. A Map is either a Coded Map or an Authored Map (ADR 0012).
_Avoid_: Level (for the Map; the level is the Unreal file an Authored Map is made from), arena

**Coded Map**:
A Map defined in the rules repo's code, such as the default Map. Its blocked ground is hand-written cliff and water shapes inside the arena, the base squares and the lanes.
_Avoid_: Built-in map, generated map

**Authored Map**:
A Map made in the Unreal editor: the level's ground, water, props and placed markers are published to a Map file, and the rules work out from it where troops can walk. It has no lanes and need not be symmetric.
_Avoid_: Custom map, edited map, hand-made map

**Lane**:
On a Coded Map, the straight corridor of playable ground from a base to the Map centre. No rule or AI follows a lane; an Authored Map has none.
_Avoid_: Road, path, route

**Publish**:
To turn an Unreal level into an Authored Map: export the level, let the rules derive the walkable ground and accept or refuse it, and put the file where the server and the client load it. The only way from a level to a Map file.
_Avoid_: Export (for the whole step), bake, save

**Obstacle**:
A solid object of the level (a rock, a tree, a hand-placed prop) that blocks troops. The level build lists them in a Map's obstacles file, as circles and boxes in metres; they block ground exactly like the Map's own blocked shapes, and a file that would block a spawn, a Gate, a Structure Site or the Keep, or cut a spawn off, is refused.
_Avoid_: Prop, collider, blocker

**Solid ground**:
Everything a troop's body cannot overlap or pass through: walls, towers, gate walls, a closed Gate, cliffs, deep water, obstacles and the edge of the playable ground. It is a hard rule on every change of a unit's position, tested against the whole body (its collision radius), not only its centre.
_Avoid_: Collision, steering

**Terrain**:
The shape of a map's ground: hills, rivers, fords and cliffs. Cliffs and deep water block movement, and fords and bridges are the crossings; terrain has no other effect on play. On an Authored Map a cliff is ground steeper than the Map's slope limit and deep water is water deeper than its depth limit.
_Avoid_: Landscape, heightmap (in general speech)

**Atmosphere**:
A map's look: biome, time of day and weather. It never affects play.
_Avoid_: Environment, theme, skybox

**Balance**:
A named set of every gameplay number (unit stats, attacker-versus-defender modifiers, formation, cohesion and aura values, costs and timers) that a match is played with.
_Avoid_: Config, tuning, stats file

## Controls

**Order Marker**:
The brief indicator shown where the player clicked to give a move or attack order.
_Avoid_: Selector, cursor, move indicator

**Selection Ring**:
The circle drawn under each selected unit.
_Avoid_: Selector, highlight

**Rally Point**:
A spot of reachable ground a player sets for a production Structure or for the Keep, by right-clicking the ground with it selected; each new wave from that Structure marches there with an ordinary move order and forms up. The Keep's Rally Point serves every production Structure without its own; setting it on the Structure itself clears it. Not the Map's muster point (a Territory's `rally`), not the hero's Rally ability and not a routing Regiment rallying.
_Avoid_: Waypoint, muster flag

**Game Speed**:
How fast a match with exactly one human player runs: pause, half, normal or double. The server runs the same simulation steps, only fewer or more of them per second, so the battle is the same at any speed.
_Avoid_: Time scale, fast-forward

## Gates

**Lock**:
A gate mode set by the gate's owner: the gate is shut for everyone, the owner's own troops included. Free of charge.

**Hold open**:
A gate mode set by the gate's owner: the gate stays open for anyone, enemies too, until the owner changes it. Free of charge.

## The AI player

**AI player**:
A seat played by the rules' own AI rather than a human. It sends the same actions a player sends, through the same checks, and knows only what a player could (the vision radii in Balance; no fog of war). Its difficulty changes how it plays, never the rules (ADR 0013).
_Avoid_: Bot, NPC, computer player, CPU

**Seat**:
One of the four numbered places in a match (0 to 3), held by a human, an AI player or no one (closed). A seat has the Team of its number and, in a lobby, takes its name. What an AI player does never depends on which seat it holds, only on the profile it is given.
_Avoid_: Slot (in speech about the rules), player number

**Difficulty**:
The level of an AI player: easy, normal or hard. It sets how often the AI plans, how far ahead it looks, which Goals it knows, how fast it reacts and how big an army it waits for before attacking. It never changes a rule.
_Avoid_: Level, skill, handicap

**Keep Tier**:
The upgrade level of a player's Keep, 1 to 4, bought with resources and raised by a Keep upgrade. It decides which Troops, Siege engines and Structure levels the player can have.
_Avoid_: Base level, age, rank

**Goal**:
What an AI player is trying to achieve now, chosen by priority from the Facts: survive an attack on the base, grow the economy, reach the next Keep Tier, field an army of a given make-up, take or hold a Territory, break an enemy gate, destroy an enemy Keep, or rescue a Routing Regiment.
_Avoid_: Objective, mission, state

**Plan**:
The sequence of Tasks an AI player has worked out to reach its Goal from the present Facts. It is thrown away and made again when the world changes or a Task fails.
_Avoid_: Strategy, script, build order

**Fact**:
One plain value about the world as an AI player sees it (gold, Keep Tier, a Regiment's strength, whether the base is threatened). Facts are derived from the World at each planning tick and are what a Plan is searched over.
_Avoid_: Belief, state variable

**Task**:
One step of a Plan, with preconditions on the Facts, effects on them and a cost. It is carried out by sending ordinary player actions. Not an "action": an action is what a player sends.
_Avoid_: Action (for a Task), operator, move

**Force**:
A group of an AI player's Regiments that its Plan uses for one purpose. It is only the AI's own grouping: each Regiment is still ordered as a Regiment.
_Avoid_: Army, faction, squad

## Troop behaviour

**Behaviour**:
What a Regiment (or a unit with no Regiment, such as the hero or the boss) scores and does: hold formation, carry out its order, advance to engage, charge, shoot, step back, fall back in order, rout, rally, defend the base, pursue, regroup with the hero or garrison a tower. A few times a second it does the best-scoring one that its order allows (ADR 0014). Routing is one Behaviour, and a Regiment's Routing mark is set while it is the current one. Not an "action": an action is what a player sends. Not a Task: that is a step of an AI player's Plan.
_Avoid_: Action, state, mode

**Consideration**:
One input a Behaviour weighs, worked out for one Regiment from the World and scored 0 to 1: its Cohesion, its strength left, the odds nearby, a threat to its flank or rear, how near the enemy and its own base are, whether its hero is near, whether it is under fire without reply. It passes through a response curve, and a Behaviour's score is the product of its curved Considerations times a weight.
_Avoid_: Factor, criterion, Fact (a Fact is what an AI player plans over)

**Stance**:
What an order, with the Regiment's engagement doctrine, allows it to do: for each Behaviour forbidden, allowed or forced, and a weight. Hold forbids advancing and Retreat forces withdrawal: the Regiment decides how to carry an order out, never whether to. An order is never overruled, but by Routing.
_Avoid_: Posture, mode, doctrine (the doctrine is the player's engagement setting, one input to the Stance)

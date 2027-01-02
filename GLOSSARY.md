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
A trainable soldier: footman, archer, musketeer or knight, or a Siege engine. In Kingdom a seat's Branch of the Barracks adds one more: the pikeman, whose long pike stops a charge from any side, or the swordsman, whose big shield halves arrows and shot from the front and who hacks a timber Gate faster. Its Branch of the Archery Range adds the longbowman, who shoots half again as far as an archer, or the crossbowman, whose slow heavy bolt stops knights and hurts heroes; its Branch of the Gunsmith adds the sharpshooter, who fires one hard shot from very far off, or the grenadier, who throws a short way at a place and hurts every enemy there. Its Branch of the Stables adds the lancer, a heavier and slower knight with a far harder charge, or the hussar, a fast, cheap, light raider who does double damage to Carts, Caravans, Builders, Catapults and archers.
_Avoid_: Soldier, minion

**Siege engine**:
A large crewed machine trained like a Troop once the Keep reaches the Tier it needs: the ram (Tier 2) or the catapult (Tier 3). It does not step aside for walking friends and does not fight as an individual when the Regiment is Engaged.
_Avoid_: Siege weapon, artillery unit (for both)

**Ram**:
The Siege engine that strikes Structures from reach: hardest against gates, less against the Keep, almost nothing against soldiers. It strikes a gate only while no defender stands at the gate's passage on its side; soldiers wreck it unless it is escorted. In Kingdom it only forces Gates: it takes and damages nothing else, not the Keep, a building, a wall or a Tower, and it rolls very slowly. One Ram left undisturbed forces a timber Gate in about 20 seconds and a stone Gate in about a minute.
_Avoid_: Battering ram, siege ram

**Catapult**:
The Siege engine that throws a stone in an arc over long range: it lands after a flight on where its target stood and hits everyone in a small area there, hardest the Keep and gate towers. It cannot fire inside its minimum range. In Kingdom it sets up for 8 s before it throws and packs up for 5 s before it moves, throws one stone every 15 s that hits the Keep, buildings and Gates as hard a minute as before, is the only thing that damages a wall piece or Tower (slowly), leaves a full Garrison alive with its first stone and kills it with the second, never aims at a troop, hero or worker on the ground, and does those a stone lands beside a quarter of the old damage.
_Avoid_: Trebuchet, artillery (for the unit)

**Regiment**:
A numbered group of troops that takes orders together: the player's control group. Its soldiers walk and fight each on his own (ADR 0015).
_Avoid_: Squad, group, army

**Spot**:
The place of one soldier in the loose clump his Regiment stands in round the ordered point, dealt when the order is given. He walks to it at his own speed and stands there. When a fight ends and his Regiment has no way still to go, it is the place where he stands then, until a new order.
_Avoid_: Slot, rank, formation

**Engaged**:
A Regiment from first contact until no enemy has been within 25 m of any of its soldiers for 3 s. While engaged its soldiers fight on their own: every soldier who can reach an enemy strikes, the rest go to the nearest enemy they can reach (lapping round the flanks), and the doctrine's aggro and leash are ignored. A soldier who has a living enemy in reach keeps to him when places are dealt again or another Advance or Attack is ordered, until one of them is dead or he is out of reach (he may turn to another in reach that far fewer men are on); a Move takes him out of the fight. When it ends, a Regiment that was still on its way (an Advance or Move not yet arrived) goes on to its goal; otherwise its soldiers stay where they are and that is each one's Spot.
_Avoid_: In combat, aggroed

**Cohesion**:
A Regiment's order and nerve, 0 to 100. It falls with casualties, the hero's death (only for Regiments within 60 m of where it fell), charges and blows to a soldier's own flank and rear (fire from further than 25 m costs none, and at most one such loss a second), and the boss's smash (one loss for each Regiment), and recovers only out of combat. At zero the Regiment routs. Classic only: a Kingdom Regiment has none.
_Avoid_: Morale

**Routing**:
A Regiment whose cohesion has reached zero: it runs toward its own Keep, ignores orders until it rallies and fights only to save itself (a troop struck in melee by a faster attacker, or blocked, or at its own Keep, strikes a melee enemy in reach and never chases), 6 s after the last enemy was within 25 m of it (3 s when its hero is within 20 m of it or in it). It also rallies as soon as 60% of its troops are home (inside the walls of its own base, or within 30 m of its Keep where there is no wall), enemy near or not, and faces the nearest Gate or enemy; and no rout lasts longer than 60 s, when it rallies where it stands. A Regiment that rallies holds with 40 cohesion. Routing soldiers take 50% more damage from behind. A routing Regiment *rallies*; that is not a Rally Point and not the hero's Rally ability. Classic only: a Kingdom Regiment never routs.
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
A named set of every gameplay number (unit stats, attacker-versus-defender modifiers, cohesion and aura values, costs and timers) that a match is played with.
_Avoid_: Config, tuning, stats file

## Kingdom

The terms of this section were decided on 2026-12-29 (ADR 0017, ADR 0018) and are built by the tickets "Kingdom rebalance / R". Until a ticket is done the rules may not behave as its term says.

**Building level**:
The level, 1 to 3, of one Barracks, Archery Range, Gunsmith or Stables. Level 2 needs Keep Tier 2 and level 3 needs Tier 3; each building is upgraded on its own. Not a Keep Tier, and not the level of a Classic Structure.
_Avoid_: Building tier, building rank

**Branch**:
One of the two kinds of advanced troop a building type can lead to, chosen by a seat when it orders its first building of that type to level 2. Once a building of the type reaches level 2 the choice holds for the match and for every building of that type.
_Avoid_: Upgrade path, tech path, specialisation

**Elite**:
A troop of a Branch's kind that stepped out of a building of its type at level 3: better numbers and one trait of its kind, for as long as he lives. A basic troop is never elite, and nobody becomes so later.
_Avoid_: Veteran, rank, upgraded unit

**Garrison**:
The shooting troops (archers, musketeers and the shooter kinds of their Branches) stationed on top of a Tower, a gatehouse or a stone wall piece. They shoot over every wall, no blow on foot reaches them, and the Catapult is what kills them.
_Avoid_: Troops on walls, wall guards

**Forced open**:
A Gate whose doors have been broken: its passage stands open to everyone, the gatehouse and its Garrison stay, and it cannot shut until Builders have repaired the doors. A Gate is forced open, never removed, by what breaks it.
_Avoid_: Destroyed gate, breached gate

**Powder keg**:
A charge bought at the Gunsmith and handed to a Regiment of foot troops, one of whom carries it to a Gate and sets it there. Its blast forces a timber Gate open (a stone Gate takes two) and hurts everyone near, friends too. It does nothing to a wall.
_Avoid_: Explosives, bomb, mine

**Summon**:
The hero's call to all Regiments or to one: the troops walk once to where the hero stood when he called and stay there. They do not follow him afterwards. Not a Rally Point, not the Rally ability and not an Escort.
_Avoid_: Gather, follow, call army

## Controls

**Order Marker**:
The brief indicator shown where the player clicked to give a move or attack order.
_Avoid_: Selector, cursor, move indicator

**Selection Ring**:
The circle drawn under each selected unit.
_Avoid_: Selector, highlight

**Rally Point**:
A spot of reachable ground a player sets for a production Structure or for the Keep, by right-clicking the ground with it selected; each new wave from that Structure marches there with an ordinary move order. The Keep's Rally Point serves every production Structure without its own; setting it on the Structure itself clears it. Not the Map's muster point (a Territory's `rally`), not the hero's Rally ability and not a routing Regiment rallying.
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
What a Regiment (or a unit with no Regiment, such as the hero or the boss) scores and does: hold its ground, carry out its order, advance to engage, charge, shoot, step back, fall back in order, rout, rally, defend the base, pursue, regroup with the hero or garrison a tower. A few times a second it does the best-scoring one that its order allows (ADR 0014). Routing is one Behaviour, and a Regiment's Routing mark is set while it is the current one. Not an "action": an action is what a player sends. Not a Task: that is a step of an AI player's Plan.
_Avoid_: Action, state, mode

**Consideration**:
One input a Behaviour weighs, worked out for one Regiment from the World and scored 0 to 1: its Cohesion, its strength left, the odds nearby, a threat to its flank or rear, how near the enemy and its own base are, whether its hero is near, whether it is under fire without reply. It passes through a response curve, and a Behaviour's score is the product of its curved Considerations times a weight.
_Avoid_: Factor, criterion, Fact (a Fact is what an AI player plans over)

**Stance**:
What an order, with the Regiment's engagement doctrine, allows it to do: for each Behaviour forbidden, allowed or forced, and a weight. Hold forbids advancing and Retreat forces withdrawal: the Regiment decides how to carry an order out, never whether to. An order is never overruled, but by Routing.
_Avoid_: Posture, mode, doctrine (the doctrine is the player's engagement setting, one input to the Stance)

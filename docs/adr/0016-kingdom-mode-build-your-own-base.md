# Kingdom mode: a player builds the whole base

Status: Proposed, 2026-12-24. The points under "Agreed by the owner" are the owner's answers of that day. Everything else is a design choice made for them and is open to change. Every number is a starting value for the harness and playtests, and lives in Balance.

Owner's request: "I want to create a new scheme where the game is closer to a Civilizations game. The scheme should start with just a hero and a builder. You then build your entire base. You build each wall, barracks, gates, towers, stables, lumber mill, ect. Each building can be destroyed. There will also be actual caravans carrying goods that can be ambushed. The new mode gives no gold reward for killing enemies, you just plunder enemies bases or caravans. There's a new building for each troop type."

## Agreed by the owner (2026-12-24)

1. **Placement** is free on open, fairly level ground. Walls are drawn as lines. Gold Mines and Quarries stand on a Deposit, Lumber Mills near forest.
2. **Carts and trade, both.** Carts carry everything a mine, quarry or mill makes to the Keep, and the player is paid when a cart arrives. A Market adds longer trade runs.
3. **Troops are queued by hand** in each troop building and paid for when ordered.
4. **A player is out** the moment their Keep falls (changed by the owner after playtest 5, 2026-12-26; before, a Keep could be rebuilt). An alliance loses when every allied Keep has fallen. The hero comes back at the Keep.
   **Every seat starts with a finished level one Keep**, a hero and a builder (same decision; before, the player built the Keep too).
5. **Real time, 30 to 45 minutes.**
6. **Fog of war from the first version.**
7. **The first playable version** has a simple AI player: a set build order, carts, attacks.

## Decision

### A mode beside the present game

- `MatchSettings` gains `mode`: `classic` (the present game, and the default) or `kingdom`. Classic does not change: `tests/replay/baseline.json` stays byte-identical through all of this work.
- Kingdom has its own economy step and its own AI. Movement, combat, Regiments, Cohesion, Routing, hero skills and items are shared.
- It plays on the existing Maps. A pure function makes the Kingdom layout from a Map: each Territory's base point is a start, its Gold Mine and Quarry Sites become Deposits, its Forest Site marks Woods. Structure Sites, Gates, base walls and gate walls are dropped, and so are obstacles inside a base square and those whose id marks them as part of a ready-made base outside it (`bailey-` on Riverlands: the 23 pieces of Base 4's outer walls). Woods, crags, field fences and other scenery stay. No Map file changes.
- **Riverlands is its first Map.** It has Deposits cut into mountains and Woods near every base. It is an authored Map, so this repo does not hold it: tests build their own Kingdom layout from the default Map, and the harness and local server read Riverlands through `--maps-dir`.
- The server sends the layout (starts, Deposits, Woods) with the World, so that the client draws it and does not work it out again. The client hides the level's base scenery by its actor tags (`CwRole:authored_building`, `authored_yard`, `authored_postern` and `authored_bailey`); levelled ground and painted wear stay.
- The boss is left out of the first version. The merchant stays: it is where trade goes.

### A building is a Unit

- Every building is a Unit of category `structure-unit`, like the Keep and the Gate today. It gets health, a footprint, selection, targeting, damage and the wire format from code that exists. `w.structures` (Sites that cannot be destroyed) is empty in Kingdom.
- A building carries `build` (work done and work needed) until it is finished. It blocks ground from the moment it is placed, can be attacked while unfinished, and gains health as work is done. An unfinished building does nothing else.
- At zero health it is removed and its ground is free again at once. A finished Gate is the one exception: it is forced open ("What breaks a wall").
- Footprints may be turned to any angle, because walls are.

### Buildings

| Building | Needs | Does |
|---|---|---|
| Keep | never built | Every seat starts with one, and is out when it falls. Takes in goods, trains builders, returns the hero. One per player. Upgrades to Tier 2 (needs a Barracks) and 3 (needs two buildings that need Tier 2) |
| Farm | Keep | Makes food, with workers |
| Lumber Mill | 5 trees within 12 m (see Trees and the Lumber Mill) | Makes wood, with workers. While a seat has none (standing, going up or planned), the wood of one is what it has, up to the price |
| Gold Mine, Quarry | a Deposit | Makes gold, ore, with workers |
| Barracks | Keep | Trains footmen |
| Archery Range | Lumber Mill | Trains archers |
| Gunsmith | Tier 2, Quarry | Trains musketeers |
| Stables | Tier 2, Farm | Trains knights |
| Siege Workshop | Tier 2 | Trains rams; catapults at Tier 3 |
| Training | | Queued by hand, up to 10 in a building, paid when ordered. Knights, musketeers, rams and catapults cannot be ordered while the Keep's Tier is too low, even in a building that stands; what is already queued is finished |
| Workshop | Keep | Hero gear, as today |
| Market | Tier 2 | Sends trade Caravans |
| Wall, Gate, Tower | Keep | Defence. Timber, then stone from Tier 2 |

A Barracks, Archery Range, Gunsmith and Stables have levels 1 to 3, level N needing Keep Tier N; each is upgraded on its own ([ADR 0018](0018-building-levels-and-branches.md)).

### Trees and the Lumber Mill

Owner, after playtest 5: "You should be able to demolish trees to place walls/buildings."

Owner, after the first Riverlands playtest: "the lumbermill should be able to be placed near any trees not one specific spot".

- Trees are the obstacles of the match's obstacle file whose id starts with `tree` or `fill-tree`, as the Kingdom layout keeps them. A mill needs `placement.treesNeeded` (5) of them within `placement.treesReach` (12 m) of its box, not counting those it fells. With no trees known (no obstacle file) it needs a Woods point within `placement.woodsReach` (15 m). A coded Map (`default`) accepts either: its trees stand off the played ground.
- A Woods point forbids no building. Deposits still do.
- **Trees are in nobody's way.** Every building, wall piece, Gate and Tower fells the trees that touch its box grown by `placement.margin`: they do not block it and are not solid while it stands, finished or not. This is derived from the standing buildings and never stored or sent; a client hides its trees by the same footprint. When the building goes, the trees are solid again and units inside are pushed out. No wood is given for them.
- The builder clears them first, `placement.treeSeconds` (2 s) a tree: `build.need` is longer by that, and `build.clearing` says how many of its seconds these are. Meanwhile the building gets no stronger, and cancelled then it is paid back whole. Several builders clear faster, as they build faster. A tree that another building the seat knows of has felled costs nothing more; one between two pieces of a wall counts once.
- The answer to `preview` lists the trees that will go (`felled`), whether the place is refused or not.
- A building or Gate or Tower so deep among trees that nobody could get to it is refused (`closes-in`). A wall line is not asked: on Riverlands every line tried in the thick of the woods was built to its end.
- What a mill makes does not depend on the trees left round it once it stands, so building over its woods costs it nothing. They count only when a mill is placed.
- A computer player takes open ground in its town while there is some, then ground with trees on it. The line of its wall runs through woods; before, trees ended a stretch of wall as rock does.
- Four or fewer open cells of the walk grid that are shut off, as between a new wall and a tree beside it, are not planned on (`CRANNY` in `core/navigation.ts`). Before, a builder who stood in one had no way anywhere, and the ring of a computer player in the woods never closed.
- A mill that does not fit where asked takes the nearest pose within `placement.millSnap` (6 m) that does, at any angle in steps of 15 degrees, the asked angle first; preview and build share the one function.
- A refusal of reason `blocked` says what is in the way (a building, rocks or cliffs, the merchant, a Deposit). The preview of a mill also carries `trees`: up to 24 of the nearest that count.

- Rams and catapults share a building: both are Siege engines, and either alone would leave it idle for most of a match.
- **A siege engine goes wherever a man goes.** The walk grid is planned for a man's width, so a way can lead between two rocks or posts nearer together than a Ram is wide. In Kingdom its ways keep its own width where they can, and where they cannot it squeezes through at a man's width; so do a horseman and a hero, and a man whose way grazes a slanted wall or a Gate's post steps round it. Before, a Ram stood wedged in its own town for good, and the army it belonged to waited for it at every leg of the way.
- **Walls** are drawn as a line and become pieces of up to 8 m, each a Unit with its own health, so an attacker makes a hole and does not remove the wall. A Gate is placed on a wall line and replaces the pieces under it: it takes a wall only when that runs under or right beside the pressed point (`walls.snap`), its middle moves at most `gates.slide` (3 m) along the wall from there, and pressed at the end of a wall it carries it on. Gates keep Lock, Hold open and Auto.
- **What breaks a wall** (rewritten 2026-12-29, #261). Walls and Towers are very hard to knock down, and the Gate is the way in. A wall piece or Tower, timber or stone, takes damage only from a Catapult: one takes down a timber one in about 90 s from its first stone and a stone one in about 4 minutes (its attack modifiers against those four kinds; health is unchanged). A timber Gate also falls to soldiers with a melee weapon and the hero, slowly (20 footmen about 2 minutes; Balance `kingdom.siege.timberMelee`), and to a Ram. A stone Gate falls only to a Ram or a Catapult. Arrows and shot do nothing to any of them. What breaks a Gate only forces it open (below, "Forced open"). No blow and no shot goes through a wall ("Line of fire" below). Troops on an Advance or Attack that are shut out go for the Gate on the cheapest way in that they can break, and go through it; a Catapult among them may open a wall piece where that is cheaper. At a stone Gate with no Ram or Catapult, or where there is no Gate, they wait outside and the player is told once. A Move never breaks anything. The owner's idea that a wall with armed troops on it cannot be broken without siege tools (2026-12-14) comes with troops on walls, after the first version. Troops can stand in Towers from the start; sent from farther than `gates.garrisonDistance`, a man leaves his Regiment's walk, goes to the Tower and in on arrival, and waits beside it when it is full then (the seat is told once). Any other order ends the walk.
- **Forced open** (2026-12-29, #272; GLOSSARY). A finished Gate that would reach no health is not removed: its doors are broken. It stays the same Unit, marked `forced`, with 1 health (every rule reads a Unit with none as gone). Its passage is open to friend and enemy: troops plan their way through it, shots and blows pass between its posts, and whoever waited before it goes on. It takes no more damage, nobody picks it as a target unasked, orders and targets that were on it end, and an Attack on it is refused (`forced-open`, "That Gate is already forced open"). Lock, Hold open and Auto are refused too (`forced-open`), and its mode is kept. It pays no plunder; the XP of a Gate broken is given. Builders repair it as any damaged building, at the ordinary repair price, and it stays open meanwhile; at full health the mark goes and it obeys the mode it had. It goes only by Demolish or when its seat is out. A seat that saw it forced remembers it so under the fog. The mark is sent with the Unit, to an enemy too. A Gate still being built has no doors yet: at no health it is removed like any building site. Classic's Gate is unchanged.
- **Powder keg** (2026-12-30, #276; GLOSSARY; Balance `kingdom.keg`). A way through a Gate without a Ram, paid for each time (20 gold and 100 ore). A finished Gunsmith sells one to a Regiment that has foot troops (footmen, archers, musketeers) and none already: the man nearest walks to the Gunsmith and picks it up, and no order calls him off that errand (with no Gunsmith left the price is paid back). *Blow open a Gate* then sends him to an enemy Gate the seat sees or remembers, where he needs 8 s beside it, doing nothing else; on the errand, walking there or setting it, he fights nobody, not even one who strikes him; the rest of the Regiment does what its orders say. Another order of his, or the Gate being forced, ends it and he keeps the keg. If he falls, the nearest foot soldier of his Regiment has it at once and goes on to the same Gate, where the 8 s start again; with none left it is lost, and an enemy never gets it. The blast, where he stands, forces a timber Gate and takes half a stone Gate's full health (one still being built comes down when none is left), and does 300 to everyone on the ground within 4 m, friends and the carrier too: a footman at full health dies at any Keep Tier (278 at Tier 3). Nothing else that is built is hurt, nor anybody up on a wall. Who carries a keg, and the seconds left and the Gate while it is set, are sent with the Unit, to an enemy too; an effect of kind `keg` marks the blast.
- **The Catapult** (2026-12-29, #263; Balance `kingdom.catapult`). A slow siege piece that kills Garrisons and breaks walls and buildings, and is no use against an army in the field. With a target in reach it sets up for 8 s, neither moving nor throwing, and then throws every 15 s. A Move, a retreat or a target out of reach makes it pack up for 5 s and then go; under Hold it stays. A Move given while it sets up costs the whole 5 s. Its stone does 235.7 in place of 110, so that its damage a minute against the Keep, buildings and Gates is what it was (against wall pieces and Towers it is far less since #261, "What breaks a wall"). Men on a Tower or gatehouse take a share of a stone (`garrisonShare`): four archers or musketeers at full health all live through the first and die to the second. It never takes a troop, hero, Builder, Cart or Caravan on the ground as its target (a Catapult or Ram is a troop), and an Attack on one by siege engines with a Catapult among them is refused (`no-ground-targets`). One a stone lands beside takes a quarter of what a stone did before (`groundShare`); men on a Tower or gatehouse are not on the ground. A Summon leaves one that is set up or setting up. Classic's Catapult is unchanged.
- **Men on a gatehouse.** Owner, after playtest 5: "you should be able to have them on gate towers and the towers themselves." A finished Gate takes archers and musketeers as a Tower does: four (`towers.capacity`), with the same reach, strength and cover ("The Garrison" below). They stand in a row on the deck over the passage, lower than on a Tower (4.5 m, a Tower's platform 6.5 m), come down on the inner side, clear of the passage so that nobody keeps the Gate open, and stand there unhurt when it is demolished. A Gate forced open keeps its Garrison: the men stay up, shoot, can be hit by a Catapult as before, and can be sent up and brought down. Those sent from afar wait there too. A stone wall piece takes two and a timber one nobody ("The Garrison" below). The Gate works as before with men on it. Like a Tower, a manned Gate is something enemies who can hurt it go for unasked. A refusal says why: `no-place` (a timber wall), `unfinished`, `cannot-garrison`, `tower-full`, `garrisoned`.
- **The Garrison** (2026-12-29, #274; GLOSSARY; Balance `kingdom.garrison`, so that Classic's gate towers keep `gates.*`). Men on walls are to be worth having: four on a Tower beat twenty of their kind on the ground. A finished stone wall piece takes two archers or musketeers (`wallPlaces`), along its top; a timber one nobody. On a wall piece, a gatehouse or a Tower a man reaches 8 m farther (`reach`, was 6), does 2.5 times the damage (`strength`, was 1.25) and is spared 0.92 of an arrow or a shot (`cover`, was 0.35). Against a Catapult's stone his cover stays 0.35 (`stoneCover`), so it kills as before: the first stone leaves a full-health man alive and the second kills him. No blow on foot reaches him, one begun before he went up and a hero's sweep among them. When what he stands on is destroyed, demolished or replaced by a Gate he stands unhurt on its inner side; a piece cut back for a Gate keeps its men on what is left. The card's slot reads *Man the wall* once a stone wall stands, and a stone piece's card has *Let the men out*. Measured in twelve set-ups each, at 12 to 36 m and all round: four on a Tower beat twenty on the ground in 12 (archers) and 11 (musketeers), two on a wall piece beat ten in 12 and 12, four on a gatehouse beat twenty in 12 and 10. A Ram alone at a stone Gate with four above it is destroyed before the Gate is forced.
- **Seeing a Gate forced** (#274). A seat that remembered an enemy Gate as whole may order an Attack on it after it has been forced; when it sees the Gate forced, the order ends as if the Gate had fallen. A forced Gate is nothing to strike when a Regiment regroups.

### Builders

- A builder is an unarmed Unit that belongs to no Regiment. It builds, repairs, works at mines, quarries, mills and Farms, and can be killed. The Keep trains more, up to 30, for 40 gold and 12 s each; they do not count against the troop cap. (30, because fifty foot soldiers eat 400 a minute and a full Farm leaves 90 when its own workers have eaten: a full army with nine workers at the mines and the mill needs about 25.)
- **A seat with no builder, living or queued, can always train one:** his gold is then what the seat has, up to the price, and a cancelled one gives back only what was paid. Without workers nothing is made, so the seat could otherwise never recover.
- Several builders on one building work faster, each adding less than the one before.

### Start and defeat

The owner, after playtests 4 and 5 (2026-12-26): losing the Keep loses the match, and every seat starts with a level one Keep.

- A seat starts with a finished Keep of Tier 1 on its start, the hero in front of it, one builder beside him, and the start stock (400 gold, 300 wood, 100 ore, 100 food), which the Keep does not come out of.
- **One Keep to a seat.** Another can never be built: the order is refused `have-keep`, and the builder's card has no Keep on it. A Keep cannot be demolished.
- **A seat is out in the step its Keep falls**, whatever builders, troops and stock it has: no time to rebuild and no countdown. It is told so, and every other player is told that it is out.
- Everything of a player who is out is removed, buildings and walls too: no ruins block the ground, and nobody is paid for them.
- A player who is out and watches the others play on may still pause and set the Game Speed (owner, 2026-12-27), where a playing seat may: with one human in the match. Every other action of a seat that is out is refused. The rule is `dispatchAction`'s, so Classic has it too.
- **An alliance loses only when every allied Keep has fallen.** An ally whose own Keep stands plays on. When the last Keeps fall in one step nobody has won.
- Everybody knows where every Keep stands, at the starts, so a match never ends in a hunt.
- Replaced: a Keep free for a seat without one, five minutes to finish it, and a hero who waited for it. Beaten seats lingered, and what decides a match was not clear.

### Workers

The owner, after playing (2026-12-24): "make it so you have to have peasants/builders to run the mines similar to the way the scouring has it set up", and then that mills and Farms need them too. His earlier decision stands that Carts carry the goods and can be ambushed. So builders work the building and Carts carry.

- A Gold Mine, Quarry, Lumber Mill or Farm (`workplace` of its definition) has places for three builders of its own seat. With one, two or three **at work beside it** it makes 0.5, 0.75 or 1 of its full rate (Balance `kingdom.goods.workers.shares`), and with none nothing. The full rate is 3.6 gold or wood or 2.4 ore a second.
- The order `work` on an own, finished and undamaged one gives a builder a post there (`Unit.post`); an unfinished or damaged one he builds or repairs first. Several ordered together fill the free places, the nearest first; with none free the order is refused `full`. Those who finish a place of work take its free places by themselves.
- A worker walks to a place of his own beside the building, out of the way of its Carts, and stands there as an ordinary Unit that can be seen, attacked and killed. Any other order ends his post. If he cannot get there he gives it up, and the owner is told once.
- An order to build that names nobody takes a free builder; only when there is none does it take the nearest worker. He keeps his post in mind (`postAfter`) and goes back when the job is over, if there is still a place. One named in the order leaves his post for good.
- The Keep's Rally Point set on an own place of work (`Player.rallyWork`) sends new builders to work there while it has places. The Rally Point itself is then open ground beside it, where everybody else goes.
- A place of work at which nobody has a post is marked (`Unit.noWorkers`) so that the client can show it over the building, and its owner is told once after 20 s, and again only after somebody has worked there.
- Allies are sent posts and the mark; an enemy sees only a builder working.

### Food

The owner, after playing (2026-12-24): "Farm should have workers to. I want the economy to be very similar to the Scouring". The numbers are the Scouring's (Balance `kingdom.food`).

- A seat starts with 400 gold (300 before builders had to work the mines), 300 wood and 100 ore: the first three builders cost 120.
- Every seat has food: it starts with 100 and holds at most 200. A Farm makes 60, 90 or 120 a minute with one, two or three builders at work, straight into the stock: no store and no Cart.
- Living Units eat, a minute: a builder 10; a footman, archer or musketeer 8; a knight 12; a ram or catapult 16. The hero, Carts and Caravans eat nothing.
- **Farms do not raise the troop cap any more.** The cap is 50 for everybody (`troops.max`); what an army may be is decided by who feeds it.
- A seat with nothing in stock that eats more than it makes is hungry. Its troops and builders lose 0.5% of their full health a second times the share of the need that is not met, never below a quarter of it: hunger kills nobody. No new Unit begins training (refused `hungry`, and what is queued waits), except a builder for a seat that has none, who can work on a Farm. One already begun is finished.
- What hunger took (`Unit.starved`) comes back at the same slow pace once the seat is no longer hungry, because Kingdom has no healing away from home. Wounds do not.
- The seat is told when at the present balance the stock will be empty within 45 s, and when it is, each at most once in 60 s. Its HUD has the stock and what is made and eaten; nobody else is sent any of it.

### Goods, Carts and Caravans

- A mine, quarry or mill makes goods into its own store while builders work at it, which has a limit. When a load (50) is ready one of its Carts takes it to the Keep by road or open ground, unloads and goes back. Only then does the player own it. A longer way therefore earns less, and a Gate on Lock stops the player's own Carts.
- **Carts are hired** (the owner, after playtest 5). Every mine, quarry and mill starts with one Cart, and *Hire a Cart* on its card adds one for 50 wood, at once (#260). The most it may have is 8 (`goods.cartLimit`; the owner, 2026-12-27: "more than that will most likely be excessive"; 32 before). Eight carry all that a fully manned mine or mill makes from up to 182 m of way to the Keep, and a quarry's from up to 276 m. A seat's own Deposits and Woods (78 to 111 m) need 4 to 5. From a neighbour's (539 to 676 m) eight carry about a third of a mine's or mill's output and under half of a quarry's, and the store stands full most of the time. A hired Cart that is lost is replaced like the first.
- A full store is marked (`Unit.storeFull`, for the owner and his allies), because work has stopped; the owner is told once, and again only after the store has been under half full. Workers stay at their posts.
- A Cart is a Unit: it can be attacked, it does not fight, and the player does not steer it. The routes of workers (builders, Carts, Caravans) are as wide as their bodies, so that a thin post does not stop one. A lost Cart is replaced after a delay at no cost. A Regiment can be told to escort one.
- **Escort.** The order `follow` with a `target`, an own or allied Cart, Caravan, builder or hero. The Regiment walks round a hero as round its own; it trails a worker, at about 7 to 12 m, and waits where it is while the worker comes back toward it, so it does not shut a yard or a Gate. It goes at an enemy within 12 m of what it guards, or attacking it from within 25 m (Balance `kingdom.escort`), and comes back. When the guarded Unit is gone the Regiment holds and its owner is told once. Other seats see nothing of it.
- **The escort of a Caravan is for good** (the owner, after playtest 5). It goes on every trip and waits beside the Caravan at home. When the Caravan is lost it goes to the Market, which is its `target` meanwhile, the owner is told, and it goes on with the next Caravan. With the Market gone too it sees a loaded Caravan home and then holds. The order may name the Market in place of its Caravan. The Market's card has *Escort this Caravan*: troops are never on that card, so the client asks for one of them, and his Regiment goes; with troops and a Market selected together the button acts at once.
- A Market sends a **Caravan** to the merchant and back. It **sells goods for gold**: at the Market it takes a load (80) of the wood or ore its owner has set it to sell (or nothing, on `off`) out of the stock, sells it beside the merchant's building and brings the gold home; the seat has the gold when the Caravan unloads at the Market. So it carries something worth taking **both ways**, the goods out and the gold back.
- Price: `load x worth x (distance / 55 - 0.1)`, the distance straight from the Market to the rim of the merchant's safe area, capped at 500 m; wood is worth 1 and ore 1.5. It is fixed when the load is taken. A farther Market earns more for a load and somewhat more for a minute. With wood at 1, a Market 250 to 300 m out earns about 85 to 90 gold a minute more than the wood was worth, half of a Gold Mine 50 m from the Keep; one under about 60 m out sells at a loss.
- A player may have two Markets. Each has one Caravan, three times a Cart's health and four fifths of its speed; a lost one is replaced after 60 s at no cost. A Market that goes leaves a loaded Caravan to finish: outward it sells and takes the gold to the Keep, homeward to the Keep or a nearer Market.
- A selling Caravan stands beside the merchant's building, 6.5 m from the middle of his safe area (`trade.beside`), where nothing can be damaged, so the ambush is on the road. Several have a place each, and the hero's place (9 m) stays free. Its escort waits outside the fence, beside the opening.

### Plunder replaces bounties

- A kill pays no gold in Kingdom. It still gives the hero XP.
- **Cart or Caravan destroyed:** the attacker gets everything it was carrying.
- **Mine, quarry or mill destroyed:** the attacker gets what was in its store.
- **Any other finished building destroyed:** the attacker gets a quarter of its cost. Walls, Gates and Towers give nothing.
- **Keep destroyed:** the attacker gets half of the owner's stock, and the owner loses it.
- Unfinished buildings, troops, heroes and builders give nothing either. Amounts are rounded down, and are paid at once to the seat whose Unit struck the last blow (an ally's blow pays the ally).
- Losses without an enemy attacker pay no one.
- The Cart of a producer that falls keeps a load it already has and takes it to the Keep.

### The merchant

- **The trading post is in the middle, small and fenced** (the owner, after playtest 5: "The merchant/trader needs to be in a more central location and caravans trading should actually reach the trading outpost"). His safe area is a circle of 15 m (`trade.safeRadius`; 25 m before). On the `default` Map he stands at its centre, 339 m from every start. That is a place of Kingdom's own (`MapDefinition.kingdomMerchant`): in classic the boss stands there, and classic does not change. An authored Map puts him where its marker is, or at a `kingdomMerchant` of its own.
- A **fence** on the rim has openings of 6 m: where the Map says (`kingdomFenceOpenings`; the owner, 2026-12-27: where the roads cross the fence), else one toward each start. It blocks walking, shots go over it, and it cannot be damaged. It comes with the Map's obstacles file; the rule by which the client builds it is `docs/trading-post-fence.md`.
- A Map may give the post a **yard** in place of the round safe area (`kingdomYard`; the owner, 2026-12-27, with a picture of a fenced yard in a corner of the crossroads: "Caravans should go through the gates and follow the path through the trading post when selling goods"): four corners, gates of 6 m, a path from gate to gate and a selling spot on it. A Map has a yard or `kingdomFenceOpenings`, not both. The inside of the yard is then the safe area for everything. Caravans come in by a gate, follow the path, sell at the spot and leave by a gate, driving through where that is not much longer; they keep to the right and stand in line. Their escort waits outside the gate they will leave by. Rule, fields and checks: `docs/trading-post-fence.md`.
- The place and radius, and the yard if there is one, go over the wire with the layout (`World.kingdom.merchant`).
- Soldiers may stand inside, as before; they are safe there and cannot strike.
- The hero's card has **Merchant** (`page:merchant`), with pages for weapons, armour and boots, charms and tomes, and selling. "Go to the merchant" walks the hero to a free spot `kingdom.shop.beside` (9 m) from the middle of the zone, toward his own start. The rules of buying and selling are those of items; the reasons are `shopRefusal`.
- Gear and tomes cost `kingdom.shop.priceFactor` (2) times the classic price, so that the start stock (400 gold) buys none: the cheapest is 440 gold, the best 5,600. Potions keep their price (90, 120), and selling pays the classic value, so that crafting to sell earns no more than in classic. Gear dearer than what is worn in its slot is put on at once.
- A computer player whose hero is free, with nobody at its town, no army out and `shop.aiSpare` (400) gold beyond what it saves for, buys the dearest gear it can pay for and would wear.

### Late in a match

The match itself has no late rules: troops train and buildings take damage at minute 60 as at minute 5, and a match may run long (the owner, 2026-12-26: "It's fine if games run long"). Slower training and extra damage to buildings from minute 25 on are removed, and nothing takes their place.

- Computer players late in the match (`attack.late`: Easy 35, Normal 24, Hard 20 minutes; the first attacks are as before) attack with a whole army, or with much more than there is to meet, and not with whoever happens to be there. They take a town not looked at for long to have a good army, not none; go home to fill up after a victory unless they are strong enough for the next town; do not let a few men lead the army off its way; go straight for a Keep that would fall in seconds; send everybody when one enemy is left; and go at once for a seat whose army has just fallen. They still know only what a player could.

### Fog of war

- A seat sees what is within the vision radius of its own and its allies' Units and buildings. The Map itself is always known.
- **The server decides.** Each human seat gets its own snapshot with everything unseen left out, so a changed client cannot look through the fog. Hidden: enemy Units, their effects and Regiments, and the stock, training and plans of enemy players.
- An enemy building once seen stays on that seat's picture as it was last seen, until the spot is looked at again.
- **Out of sight is not dead.** The Unreal client takes a Unit that is missing from a message as killed: it leaves a body, shows damage and plays the sound. So in Kingdom each message lists what left the picture and why (`killed`, `destroyed`, `removed` or `hidden`), and the client shows a death only for the first two. `removed` is a Unit taken away without being killed (cancelled, demolished, a Cart that went with its producer, a wall piece a Gate replaced) or a remembered building found gone.
- Sight: each Unit and building has a radius in Balance `kingdom.sight`, at least its reach and 5 m (so the catapult has 47 m); walls and hills do not block it, a building is seen when any part of its box is, and an attacker is seen for 2 s.
- An enemy player is sent only what the lobby shows, whether he is out, and his Tier while his Keep is in sight or remembered. An enemy Unit is sent without its owner's plans; what a Cart or a Caravan carries is shown, and never what a Market is set to sell. A Regiment with nobody in sight says nothing. Each seat gets its own notices and no World events.
- Not hidden: Unit and projectile ids are given out in turn, so an id seen tells roughly how much has been made. An effect seen at one end carries the place of the other.
- Play in the browser with no server has no fog.
- The AI player reads the picture through the same function (ADR 0013: it knows only what a player could).

#### Orders and refusals

- An order that names an id the seat neither sees nor remembers is answered exactly as one naming an id that does not exist, so ids cannot be probed. A remembered building may be ordered attacked: the troops go where it was seen, and if it is gone the order ends there as an advance; nothing is told before they see it.
- An enemy ordered attacked who goes out of sight is gone after where he was last seen. If he is seen again on the way, or from there, the chase goes on; else the troops stand there as after an advance. His death out of sight is not told either. Automatic targets, tower men, Siege engines, Gates on Auto and the Behaviour loop read only enemies the alliance sees, as of the last step. A man's sight is wider than anything he goes for by himself, so this changes little: what it takes away is what only another's eyes, or nobody's, had.
- A building, wall, Gate or Tower goes up only on ground the alliance sees: what it stands on and, round an ordinary building, the placement margin. Every check reads only what the seat knows, so no answer depends on anything hidden, and nothing is put onto an unseen thing that the builders would not see.
- **A mine turns itself.** A Gold Mine or Quarry goes onto the point of its Deposit, so only its angle is free: it takes the nearest angle to the asked one, in steps of 15 degrees, at which the ground is free. Between rocks (Riverlands, the default Map) only some angles fit, and a player should not have to look for them.
- **Planned buildings.** An order that only the sight of its ground stands against is accepted as a plan, answered exactly as an order for ground in sight. The builders named (else the nearest free one, else the nearest) walk there; nothing is paid, reserved or put on the Map. As soon as the ground is in sight the order is carried out with the ordinary checks and the price is taken; if it is refused then, the owner is told why, with the building's name, and the builders stand. A plan also ends at once when the seat learns that a building or a taken Deposit is in the way, with another order to the builder, with his death, with `cancelBuild` naming him (for all who share it), or when he cannot get near. A wall line is planned as a whole: a builder walks along it, each stretch counts once it has been looked at (a long line is never all in sight at once), and then the whole line is placed. The plan is `Unit.plan` on the builder, for the owner to draw; other seats are not sent it.
- With no plan the alternative was a plain refusal ("your builders cannot see that ground"), which made a player walk a builder to a Deposit he already knew of. A radius round one's own buildings instead of sight was rejected too: it leaves a ring in which a refusal would tell that something hidden is there.
- A Rally Point is judged by what the seat knows, with no need to see the place.
- The way through walls is chosen among pieces seen or remembered, as they were seen; a piece never seen is walked up to and looked at.

#### Accepted leaks

- Everybody's Units walk by the true walk grid. An enemy wall not yet seen bends a way the owner can see, and an order's goal is put on free ground beside a building that stands there unseen. Where troops wait before an unseen wall says where it is.
- "That would close off part of the Map" is judged without unseen buildings, so a seat can close a pocket together with a wall it does not know.
- Unit and projectile ids are given out in turn.
- Measured on this machine with 4 seats of 152 Units each (608), with other work running: sight 1.4 ms a tick (median; 1.9 ms at the 95th percentile), one seat's message 2.7 ms (4.1), four seats' 9.8 ms (13.4), against 5.4 ms (7.1) for the classic shared encoding of the same World. A solo match needs one view.

### Line of fire

Owner, after playtest 5 (2026-12-26): "Archers and musketeers do not shoot through walls unless they stand on top." Before, shots went over every wall.

- An archer or musketeer on the ground has no line of fire to an enemy when the straight line between them crosses a wall piece, a Tower or a shut Gate, his own or anybody's, finished or not. He does not shoot. An open Gate lets shots through between its posts, and so does a breach.
- A man on a Tower or gatehouse shoots over all of them, and can be shot at over all of them from the ground.
- The Keep's bowmen stand on its roof, and a catapult throws in an arc: no wall stops either. Classic base walls and Gates are as they were.
- Ordinary buildings, trees and hills stop no shot.
- An enemy without a line of fire counts as out of reach. A shooter first takes another enemy he has a line to; with none he walks to one, round the end of the wall, through the breach or an open Gate. At a building he goes to the nearest place beside it from which he has one (`firing-place.ts`). Shut out altogether, his group goes for the way in like any other ("What breaks a wall"), and shooters alone wait outside and the player is told.
- Shooters do not go out through their own shut Gate for a line of fire unless ordered: going out would let the enemy in. Those who defend a wall belong on it.
- A Regiment of shooters does not count an enemy behind a wall as one it can answer (`replyReady`), and is not Engaged by him.
- The line is tried when the shot is loosed. An arrow already in the air hits.

### Who fights unasked

Owner, after a playtest: enemies stood near the hero and neither side struck (the hero's tracking switch was off, and computer armies walked home on orders that never fight).

- An Attack-move fights on the way whatever the tracking switch says, then goes on to its goal. It has arrived within 2 m of its spot.
- Tracking off, a hero or troop that stands, guards or follows strikes only what is within weapon reach, and answers whoever struck it in the last `strikeBack.answerSeconds` (4) if that one is within `strikeBack.answer` (8 m) of its place; it does not chase, and behaviour `engage` does not march its Regiment. Under Hold or Stop it does not leave its spot. Buildings are left alone unless they shoot at it. A player's plain Move and Retreat do not fight.
- A computer player's men on a Move fight what comes within `strikeBack.way` (5 m), or strikes them from within 8 m, never drawn further from home than that, then go on. On a Retreat they swing at what is in reach as they pass and keep running; an army retreats from the war only when what is near is stronger than it.
- A player's Attack on a named soldier holds until he is dead or out of sight: the chase limit of ADR 0014 (#227) applies to computer players only.

### The hero and his Sweeping Strike

Owner, after playtest 5: the hero "dies almost immediately in every battle", and one Sweeping Strike must not kill a ring of ten. The target (#259): a new hero with no gear, training or abilities beats six footmen and loses to ten. It replaces the first target of being taken down by four or five (240 health), which left him too weak to use in a battle.

- A new hero in Kingdom does 100 damage a blow (in Classic, 135) and has 750 health (in Classic, 1800): Balance `kingdom.hero`, read through `heroBase`; his armour is as it was. Classic keeps the hero it had, 135 and 1800 (owner, 2026-12-27: with a weak one its computer matches took two to three times as long). A level adds 2.5% of what he starts with here (18.75 health, 2.5 damage).
- **Fixed bonuses are scaled down with him** (owner, 2026-12-27): Balance `tuning.hero` and `items` hold the Classic amounts, and `heroBonuses` gives a Kingdom hero the share his start is of the Classic one: health (Vitality, gear) and health a second (Resilience, gear) 750/1800, ranged damage 40/45, melee damage 100/135. So a rank of Vitality is about 104 health, not 250, and one of Warfare 11 melee and 4.4 ranged damage, not 15 and 5. Bonuses in percent, mana, speed and range are as in Classic, and so are the 2 health a second every hero gets back. The merchant's pages show the scaled amounts.
- Measured, twelve fights each, with no rank of anything: against four footmen he wins 11 and against eight 11 (in the twelfth the last footman stops out of reach, and neither has won), against six all 12; against ten he falls in 10, wins 1 and 1 ends with neither; against twelve he falls in all. Over sixty fights ten beat him in 52. With one rank of Vitality ten beat him in 7 of 12 and twelve in all; with all three ranks ten never do, twelve in 9 and fourteen in 11.
- Sweeping Strike in Kingdom does a fixed number, by his starting damage (Balance `kingdom.sweep`): 80 at rank 1 and 10 more a rank, 120 at rank 5. Level, gear and training do not change it. It hits every enemy his own blows would reach from where he stands (`tuning.combat.meleeReach`, 2.5 m to the edge of a body or building), all round him, and as a blow it does not pass a wall and does a fifth to timber. Classic keeps 1.6 and 0.4 a rank times his blow within 6 m.
- The strike is an effect of kind `cleave` in the snapshot, as every ability is one: it appears in the step the damage is done, at the hero (`source`), with `radius` 2.5 here, and lasts 0.9 s.

### The first AI player

It follows a build order from Balance through the same actions as a human: mill, mine, farm, Barracks, a wall ring with a Gate toward the Map centre, then the other troop buildings as Tiers allow. It rebuilds what it loses, defends its base, and attacks with a set army, going for Carts it can see first and then the nearest building. It does not plan. The planner of ADR 0013 is written for Structure Sites and is not used in Kingdom yet.

As built:

- The list is data (Balance `kingdom.ai.order`), and differs from the order above: Tier 2 comes before the second Lumber Mill, and the Market right after it, because gold is what a town lacks first; then the Siege Workshop, the first of Stables and Gunsmith, the Archery Range and Tier 3, and only then the wall, stone Towers at the Gates, the Workshop, the other troop building and a second Market.
- The price of the next Tier is kept from training once the army has its set least size, and that of a step marked `keep` also before. While a step waits for gold alone, Farms and mills go on with the timber it does not need.
- **Workers** (`ai/staff.ts`). It fills its places of work in an order: the first at the mine and at the mill, food for those there are, the second at the mine, then food for an army still to be raised, more wood, ore, and the rest. While the stock of food would not last 90 s without the Farms, these come before everything. It hires a Cart for a producer whose store is over half full, unless one of its Carts finds no way or a lost one is still to come. (With two Carts for good it kept the workers of a far mine to one.) With much timber in stock one worker cuts it.
- It trains builders for the places it wants filled and not up to the limit. The first pay for themselves at once; the rest leave alone the price of what the list saves for and of the next Tier. One builder always stays free to build, at Tier 2 a second when the places that matter most are filled, and three at Tier 3, for the wall (normal difficulty). A dead worker's place is filled again. Workers run home from five or more soldiers within 40 m, and go back when these are gone.
- **Food.** It wants as many Farms, each with two workers, as feed all it has and is training and a few more, up to a number by difficulty; they come before the list once a mine is begun, and from the third on after the Barracks, whose ground a Farm would take if they were lost. It trains no soldier its Farms, as they are staffed, could not feed.
- Its Markets sell the good it has too much of, above a reserve, and else nothing. While timber piles up and gold is short it builds up to three.
- The ring has Gates on the ways to the mines, Woods and Map centre, built before the wall. Timber only. Where timber comes so slowly that the ring would take longer than `ring.patience`, it waits until the Keep is Tier 3, and the other steps go on.
- While it has no Lumber Mill it spends nothing that would leave less wood than one costs: without it no wood ever comes in again.
- **Ground is kept.** Once the Keep stands and the ways are known it chooses a place inside the ring for the buildings of Balance `ai.town.reserve`, now the Siege Workshop alone, and Farms, Markets and mills keep off it; when something stands there after all, another place is chosen. Ground kept for all the troop buildings left too little for Farms on Riverlands. Before, seven Farms and the Markets had filled the ring by the time of Tier 3, no seat ever got a Siege Workshop, and no walled town fell. What finds no room inside goes outside the ring, up to `ai.town.farReach` from the Keep. A Farm that stands on the line of the wall by then leaves an opening in it, so that a ring that counts as closed often is not; keeping Farms off that line made whole rings on the default Map, but a later Tier 3 and smaller armies.
- A town with no room left may take the ground of a ring not yet begun, which is then planned again. When a Cart finds no way for `jamSeconds`, or is held again and again at one spot for as long, the building it stands against (else its own, once all its Carts are stuck) is taken down and put elsewhere if there is room.
- **Defence.** Those at home and the hero meet enemies in sight near anything of theirs, the nearest to something valuable first, up to `defend.reach` from the Keep, and go home afterwards. What is far too strong they await beside the Keep. A few archers or musketeers (`defend.towerMen`, leaving `towerSpare` on the ground) man the gatehouses and Towers first and then the stone wall pieces beside its Gates (`defend.besideGate`), the emptiest first. Once no enemy is near (`defend.near`) a forced Gate of its own gets builders (`defend.menders`), and not before.
- **Attack.** An army of a set size, larger with each attack, gathers outside the Gate and goes in one body from leg to leg; a guard stays. It chooses the enemy by distance, by what it has seen of his strength and town, and by its own failures there. It takes Carts and Caravans it meets on the way. In the town it goes straight for the Keep when it would break it before those in sight broke the army; else it fights a real defence, and then goes for the Keep all the same, past the other buildings, because the seat falls with it; not having seen it yet, it marches to the start, where it stands. Only a Keep behind a ring the army cannot open comes after the buildings that lie open. What opens a ring is asked of the men it would send: a Catapult opens any ring, a timber Gate also falls to hand-to-hand soldiers or a Ram, a stone Gate to a Ram, and a ring with no Gate it knows of to a Catapult alone. It prefers a town it can open; lacking the engine, it trains that one first and waits for it (`war.patience`, twice as long where no Gate is known). Its Catapults are ordered apart from the army: first at manned Towers and gatehouses within `war.gunReach`, then, while the Keep is shut off, at the Towers of the Gate in the way, then with the rest at the Keep. Where only they can open the way, the rest wait up to `war.setUpWait` for one to set up. Rams and Catapults count for nothing in its estimate of strength against troops (#270). A town with a Gate forced open counts as open: the army goes in and does not touch that Gate. Against a Gate with men seen on it or on a Tower beside it (remembered for `war.forget`) it trains a Catapult where it can and waits for it as for any engine, and with one the others wait `war.holdOff` metres off while it clears them, `war.clearWait` at the most. **Powder kegs** (#278): while the army gathers, with a finished Gunsmith, the price and no Ram at hand, it buys one keg for a timber Gate that would take longer than `war.kegWorth` to hack, or one for each blast a stone Gate needs, each for a Regiment of its own (none for a stone Gate with a Catapult at hand, which opens it; none against a Gate it knows to be fully manned unless a Catapult comes too). The army then waits `war.kegStand` metres before the Gate while one carrier at a time sets his keg, `war.kegSeconds` at the most. A man on that errand is left out of the army's orders while the others fight what is near. The first keg goes to the ranged Regiment. The rules' `regroup` Behaviour (ADR 0014) is not scored in Kingdom: its Regiments keep the order given wherever the hero goes. It comes home when it is too weak for what it sees, when nothing is won for a while, or when its own Keep is in danger, and then wants more strength against that enemy. One whose attack on it has just failed is gone after at once. Every state has a time limit.
- **One party** at a time is out beside the army: the hero or horsemen who look at the other starts while no enemy town is known, raiders on Carts and Caravans from Tier 2 on, or an escort after a Cart or Caravan was lost.
- **No seat is everybody's enemy.** Of enemies about as far away, each goes for the next one in the round of the seats, when it looks for a town as when it attacks. Before, a tie went to the lowest number, so seats 0 and 1 had two armies each at their Gates in the first attack.
- It takes only Woods and Deposits that are not nearest to an enemy's start, and no Woods farther than `ai.town.woodsFar`. Before, builders went to look at an enemy's Woods for a second mill, and the ring waited for them.
- **Searches are spread.** A think looks at no more than a set number of candidates, asks the exact ground test for a few of them and the placement test for two (`sitesPerThink`), and works out one lane or one size of the ring; the search goes on at the next think.
- Army size, Farms, workers, builders kept free, first attack, rest between attacks and raids depend on the difficulty (`kingdom.ai.difficulty`).

## Client

The client draws what the server sends and holds no rule (ADR 0003).

- **Command cards.** Every selection has its own card kind, under which a player keeps his slot order. A builder's card opens three pages (Economy, Military, Defences) that hold every building once. A slot says what it needs from the client besides a press: a ground point, a target Unit, a place (a turned ghost, then a `build` action) or a line (then `buildWall`).
- **Man the Tower** (`man`; labelled *Man the wall* once a stone wall of your own stands) is on the card of troops, and of the hero while a key is free, when archers or musketeers on the ground are selected: click an own stone wall piece, Tower or gatehouse. The cards of a stone wall piece, a Tower and a Gate have *Let the men out*.
- **Preview.** The client may not judge a place, so it asks: `preview` carries a `build` or `buildWall` action and is answered with the boxes that would stand, the price and the refusal. The server answers with the placement tests of the action itself, so the two cannot disagree, and by what the seat knows. At most 15 are answered a second for each connection.
- **Demolish** takes a second press within 3 s (Balance `kingdom.cards.confirmSeconds`), held by the server for that seat and dropped when the selection changes. The `demolish` action itself needs no second sending. The Keep's card shows Demolish as refused, since a Keep cannot be demolished.
- **HUD.** `builders` (with the idle ones' ids, so a key can pick the next), `troops`, a selected builder's job, and for a selected building what it needs, its state, its builders and the seconds left at the present pace. A producer shows its workers, the most it may have and the rate it makes now. An idle builder has no job, plan or post and stands.
- **Workers.** The card of a place of work has *Call a worker* (the nearest idle builder) and *Send a worker away*, and that of a mine, quarry or mill *Hire a Cart* (action `hireCart`). *Call a builder* on a building site takes a worker when nobody is free, and he goes back.

## Consequences

- Gates are found by Territory number in many places (`mapGate(map, site)`, `gatePosition`, the `site` of the gate actions). A Gate must carry its own place, facing and opening. Classic fills those from the Map and keeps its behaviour.
- `routing.ts`, `considerations.ts`, `commands.ts` and the hero's return read `map.territories[team]` for "home". They need one function that answers "where is this player's home", which in Kingdom is the Keep, or the start point when there is none.
- A new footprint rebuilds the walk grid: 6.6 ms median and 20 ms at worst here. A drawn wall is built piece by piece, but all its pieces are placed at once, so placing it must cost one rebuild and not one for each piece.
- A base can now be closed with no way in. Troops sent to a target they cannot reach must go for the wall or Gate in the way instead of standing.
- In the Unreal client walls are Map scenery today, with no identity, health or picking, so Kingdom's wall pieces need a new way of drawing. The Gate actions of the wire send a Territory number; Kingdom sends the Gate's Unit id.
- The wire gains building, builder and Cart fields and Kingdom's actions. The protocol version is raised only if a classic client would misread a classic match.

## Considered options

- *Make every Structure destructible and keep Sites.* Rejected: Structures have no health, targeting or body, so this would rebuild beside the Units what Units already have.
- *Hide units in the client.* Rejected: simple and cheap, but every player's client would still hold the whole battlefield.
- *A separate game or fork.* Rejected: movement and fighting are where most of the work of this repo went, and both modes should gain from each fix.

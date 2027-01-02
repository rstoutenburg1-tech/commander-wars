# Troop buildings have levels, and a seat takes one Branch per building type for the match

Status: Accepted, 2026-12-31 (proposed 2026-12-29). The points under "Decision" are the owner's answers of 2026-12-29, and all of them are built: see the "Built" sections below. Every number lives in Balance; prices and training times are still the starting values and wait for the owner's playtest. Kingdom only.

Owner: "There should be upgrades to each type of building that let's you train more advanced troops with each keep level, and I want to create a mechanic that let's you choose different upgrade paths so all people don't simply have the same troops, so there's more strategy involved."

## Decision

- **Building levels.** A Barracks, Archery Range, Gunsmith and Stables each have levels 1 to 3. Level 2 needs Keep Tier 2 and level 3 needs Tier 3. Each building is upgraded on its own, paid mostly in wood and ore, and trains nothing while it upgrades. A Gunsmith or Stables, which can only be built at Tier 2, may go to level 2 at once. The Siege Workshop has no levels.
- **Branch.** When the first building of a type goes to level 2 the seat chooses one of two Branches for that type. The choice holds for the whole match and for every building of that type the seat has or builds later, a rebuilt one too. Later buildings pay for their own levels.
- **Level 2 adds the Branch's kind; level 3 makes it elite.** The kind is a new troop with a role of its own and its own model. Level 3 gives it better numbers and one trait, with the same model.
- **The basic troop stays.** Footman, archer, musketeer and knight stay trainable and cheap beside the Branch's kind. Troops already trained never change.

| Building | Branch kind | Role | Level 3 trait |
|---|---|---|---|
| Barracks | Pikeman | Long reach; stops a charge from any side; the answer to horsemen. Weak to arrows | The second row strikes over the first |
| Barracks | Swordsman | Big shield: half damage from arrows and shot from the front; beats other foot; hacks timber Gates faster | Under Hold the shield covers all sides |
| Archery Range | Longbowman | Half again the archer's reach; the best Garrison | Fire arrows: double damage to Rams and Catapults |
| Archery Range | Crossbowman | Slow, heavy bolt; strong against knights and heroes | Pavise: half damage from other shooters, so the best at shooting a Garrison from the ground |
| Gunsmith | Sharpshooter | Very long reach, slow reload, one hard shot | Shots at a Garrison ignore its cover |
| Gunsmith | Grenadier | Short throw, small area; strong against massed foot and buildings | Sets a Powder keg in half the time |
| Stables | Lancer | Heavier and slower knight with a harder charge | Only Pikemen can brace against his charge |
| Stables | Hussar | Fast, cheap, light; double damage to Carts, Caravans, Builders, Catapults and archers | Half again the plunder |

- **Computer players.** Each of the four AI profiles has its own fixed set of Branches, so no two AI seats field the same army.
- **Presentation** is chosen from role flags, never unit ids, as for every troop. Until the owner's model for a kind arrives it is drawn with a stand-in: the basic troop's model with a different weapon and a marker.

## Built: building levels (R17, #280)

- Which buildings have levels is data: `levels` on the building definition (what each level gives, as the card says it). Prices and times are Balance `kingdom.levels`, level 2 at about half the building's price and level 3 at about its whole price, in 30 s and 45 s.
- A building is level 1 once finished. The actions are `upgradeBuilding` and `cancelUpgrade`, each with the building's Unit id. Cancelling pays the whole price back, and so does demolishing the building; one that is destroyed pays nothing.
- Only a finished, undamaged building can be ordered to the next level. Damage afterwards does not stop it.
- While it upgrades it trains nothing. Orders still join its queue, up to the usual limit, and training goes on afterwards from where it stopped. The Gunsmith still sells Powder kegs.
- On the wire a building carries `level`, and while it upgrades `upgrade` (`to`, `remaining`, `total`). An enemy who sees it gets both, and remembers them as last seen.
- A level gives nothing in play yet.

## Built: Branches (R18, #282)

- Which Branches a type has, and the kind each gives, is Balance `kingdom.branches`; a Branch's id is its kind's id. The name and role a card shows are with the card texts.
- The first upgrade of a type to level 2 names its Branch: `upgradeBuilding` takes `branch`. It is refused without one (`needs-branch`), with one that is not the type's (`no-such-branch`), and, once the seat has one, with the other (`other-branch`).
- The choice is stored when the upgrade is ordered and held while a living building of the type upgrades to level 2; a further one ordered meanwhile takes it. If every such upgrade ends unfinished (cancelled, demolished or destroyed) the choice is open again. It is fixed once a building of the type reaches level 2, and stays fixed for a seat with none left.
- The Branch's kind is ordered only in a building of its type at level 2 or more (`no-branch`, `other-branch`, `needs-level`). A kind with no unit definition or no `kingdom.training` row is refused like any unknown kind. What is queued goes on through a level 3 upgrade.
- A seat's Branches are `Player.branches`: by building id, `{ branch, fixed? }`, absent while open. A seat and its allies are sent them; an enemy is not. The HUD's selected building carries `branch` (`id`, `name`, `fixed?`).
- While the choice is open the Upgrade slot of a building is two slots, one for each Branch.
- What computer players choose and upgrade is under "Built: computer players".

## Built: the Barracks kinds (R19a, #283)

- `pikeman` and `swordsman` are troop definitions that no Classic wave holds (`trainable` is false); a Kingdom building trains them by the seat's Branch. Stats, attack modifiers, price, time, food and sight are Balance.
- Long reach is the Pikeman's `range`: more than a footman's, and short of the second rank, which is the level 3 trait's to give.
- A charge is stopped from any side by the role flag `braceAllSides`; `frontline` alone braces to the front, as before.
- The big shield is the role flag `shield`: an arrow or a shot from the front arc (the arc a brace and a flank blow are judged by, `frontalCosThreshold`) does `shieldFactor` of its damage. Thrown stones and blows are not stopped.
- The faster hacking of a timber Gate is the Swordsman's number against `timbergate` in the melee attack modifiers, set so that he takes two thirds of a footman's time.
- Level 3 and its traits are not built.

## Built: the shooter kinds (R19b, #284)

- `longbowman`, `crossbowman`, `sharpshooter` and `grenadier` are troop definitions as the Barracks kinds are. All four are `rangedTroop`, so they need a line of fire, and may man a Garrison. The role flags `longbow`, `heavyBolt`, `marksman` and `thrown` tell them apart, for a client and for the level 3 traits.
- The long reach, the slow heavy bolt and the hard shot are numbers in Balance (`stats`, `attackModifiers`). The bolt is an `arrow` on the wire and the Sharpshooter's shot a `shot`: a big shield halves both from the front.
- The Grenadier's throw is an area hit on the point where his target stood (Balance `tuning.siege.thrown`: radius and flight). It hurts every enemy whose body reaches into the area and no friend. A wall, Tower or shut Gate between that point and a man shields him. Walls, Towers and Gates take nothing from it, and a big shield does not stop it.
- A man of a Garrison is spared from a grenade what he is spared from an arrow or a shot (`kingdom.garrison.cover`); a man of a Garrison who throws does so harder, as he would shoot harder.
- On the wire the throw is an effect of kind `grenade`, shaped as a Catapult's `stone` (`to`, `arc`, `area`, `flightTime`, `projectileId`, `height`, `toHeight`), followed by an `impact` with `area` where it lands.
- At equal price the Grenadier beats footmen and Pikemen and loses to every shooter and to knights. Level 3 and its traits are not built.

## Built: the Stables kinds (R19c, #285)

- `lancer` and `hussar` are troop definitions as the Barracks kinds are. Both are `mounted` (they carry no Powder keg) and `cavalry` (they charge, and computer players count them as horsemen). The role flags `lance` and `lightHorse` tell them apart, for a client and for the level 3 traits.
- The Lancer's harder charge is a number of his kind, Balance `stats.lancer.chargeMultiplier`, used in place of `tuning.combat.chargeMultiplier`. A man who braces (footmen and Swordsmen to their front, Pikemen all round) still takes an ordinary blow.
- The Hussar's double damage is in his rows of the attack modifier tables: Carts, Caravans, Builders, Catapults, and the archer, Longbowman and Crossbowman. Musketeers and the other Gunsmith kinds are not archers here.
- A Hussar's reach is a little more than a knight's, so that his blows land on a Cart that is driving away.
- At equal price charging Lancers beat knights, and footmen, Pikemen and Crossbowmen beat Lancers; knights beat Hussars. Level 3 and its traits are not built.

## Built: the elite level (R20, #287)

- A man is elite when he steps out of a building of his Branch's type that is at level 3 (`Unit.elite`, set then and for good). A basic troop never is. A level 2 man stays as he is when his building reaches level 3. What was queued when the upgrade was ordered steps out after it, and so is elite: the building trains nothing meanwhile, and the level is judged when the man steps out.
- Balance `kingdom.elite`, by kind: factors `health` and `damage` on the kind's one stats row, and the number of its trait. Health 1.25 and damage 1.2, except where that turned a fight the kind is meant to lose: the Pikeman 1.15 and 1.1 (else they beat Swordsmen), the Swordsman 1.15 and 1.1 (else they beat knights charging their flank or rear), the Grenadier 1 and 1.1 (his 160 health is exactly five musket shots, so any more turns the fight with musketeers) and the Lancer 1.03 and 1.2 (with no more health footmen hold elite Lancers, and the Crossbowman's modifier against the Lancer is 2.6 to match). An elite man costs, eats and sees what any of his kind does.
- Each trait is chosen by the kind's role flag and the man being elite:
  - Pikeman (`braceAllSides`, `secondRow` 1.2 m): he strikes an enemy up to that much beyond his reach while a friend on foot stands between the two. His range is unchanged, so he stays a man who fights hand to hand.
  - Swordsman (`shield`): while his order is Hold the shield stops arrows and shot from every side.
  - Longbowman (`longbow`, `siegeEngineDamage` 2): on Rams and Catapults.
  - Crossbowman (`heavyBolt`, `shooterDamage` 0.5): arrows and shot from every side. A grenade is not one, as no big shield stops it either; nor is a Catapult's stone.
  - Sharpshooter (`marksman`, `coverIgnored` 1): the share of a Garrison's cover his shots go through.
  - Grenadier (`thrown`, `kegSetting` 0.5): a factor on `kingdom.keg.setSeconds`.
  - Lancer (`lance`): against his charge only `braceAllSides` braces. It has no number.
  - Hussar (`lightHorse`, `plunder` 1.5): when the last blow is his. The extra is not taken from the owner, who loses what he would lose to anyone.
- On the wire a troop carries `elite: true`, to its owner and to whoever sees it. Men are not remembered under fog, so one out of sight is not sent at all. The HUD's selected troop carries `elite.trait`; the Branch choice and the level 3 upgrade slot say the trait. No protocol version change.
- Elite Crossbowmen beat Longbowmen, whom those of level 2 lose to (the pavise; their better numbers alone already come close), and footmen who face elite Lancers no longer hold them (their trait: 6 of 12, where they win 9 or more at level 2). The other match-ups each kind lost at equal price are still lost.

## Built: computer players (R21, #288)

- Each profile of `kingdom.ai.profiles` names a Branch for every building type (`branches`) and gives the Branch's kind a share of its army `mix` beside the basic troop. A seat's profile is its number modulo four.

| Profile | Barracks | Archery Range | Gunsmith | Stables |
|---|---|---|---|---|
| 0 | Pikeman | Crossbowman | Sharpshooter | Hussar |
| 1 | Swordsman | Longbowman | Grenadier | Lancer |
| 2 | Swordsman | Crossbowman | Grenadier | Hussar |
| 3 | Pikeman | Longbowman | Sharpshooter | Lancer |

- The profile's Branch is named with the first upgrade of a type; a seat that already has one keeps it. A profile that names none, or one the Balance does not have, takes the type's first in `kingdom.branches`.
- **Upgrading.** Level 2 as soon as Tier 2 allows and level 3 as soon as Tier 3 does, the lowest level first, one building of a type at a time (with one Barracks that is the only one, for 30 or 45 s). It is not a step of `kingdom.ai.order`: it is looked at at every think, beside the list.
  - It is paid only out of what is left beside what the list's `keep` step waits for: that step's whole price, and of a ring one timber Gate's, since a ring is paid piece by piece.
  - With none it can pay for, the first one's price (and the `keep` step's) is set aside, and training leaves it alone.
  - With enemies at home, or with fewer than `kingdom.ai.upgrade.army` troops (12, times the difficulty's `army`), nothing is ordered and nothing set aside.
- **Training.** A Branch kind's share of the mix is trained once a building of the seat can train it; until then the basic troop of that building has that share too. Nothing is queued in a building that is upgrading, and of two buildings the higher one trains. While a Branch's kind that is furthest behind its share is short of a good, no kind after it spends that good (engines apart), unless the army is below `ai.minArmy`: otherwise the cheaper troops take the ore as it comes and the dear kinds are never trained.
- A Branch's kind joins the Regiment of its building at home, and by its role flags the Regiments of an army; shooters with `aiGarrison` man walls, `cavalry` rides with parties, and a keg goes to a man on foot.

## Built: the balance pass (R23, #290)

- `pnpm kinds:harness` (`scripts/kinds-harness.ts`) fights every kind against every other at 1200 gold, wood and ore a side, twelve fixed set-ups a pair, basic and elite; `--targets` scores the outcomes of the roles. Both sides Advance on each other and horsemen charge. Which of two kinds is the first side can change a close score, so the tables always take the kind listed earlier as the first, and a target takes the kind it names first.
- No kind wins or loses every match-up in any of the three tables, and the roles hold, elite included.
- Prices, training times, the basic troops and the shared combat numbers are unchanged.

| Number | Was | Is | Why |
|---|---|---|---|
| `kingdom.elite.lancer.health` | 1 | 1.03 | After the combat changes of #224 and #230 footmen held elite Lancers in 10 of 12 (6 now) |
| Crossbowman against Lancer | 2.5 | 2.6 | With the line above, Crossbowmen beat elite Lancers in none of 12 (10 now) |
| Pikeman against footman | 1 | 1.25 | Pikemen take 4 of 12 from footmen, where they took none. `stats.pikeman.cooldown` stays 1.7: at 1.72 they take none since #224 and #230 |
| Longbowman against footman | 1.3 | 1.6 | Longbowmen took none of 12 from footmen, archers 10 |
| Longbowman against Pikeman | 1.5 | 2 | Elite Pikemen beat Longbowmen 10 of 12 |
| Crossbowman against Pikeman | 1 | 1.6 | Crossbowmen beat Pikemen 8 of 12, and lost to elite ones |
| Crossbowman against footman | 1 | 0.9 | Elite Crossbowmen beat footmen 11 of 12 |
| Sharpshooter against knight | 1.35 | 1.2 | Elite Sharpshooters beat knights 7 of 12 |
| Sharpshooter against Crossbowman | 1 | 2.5 | The pavise turned the Sharpshooter's win: elite Crossbowmen beat him 12 of 12 |
| Lancer against knight | 1 | 1.05 | Lancers beat knights 8 of 12 |
| Lancer against Swordsman | 1 | 1.1 | Elite Swordsmen took 4 of 12 from Lancers |

The attack modifiers are changed in both tables (normal and melee).

The three tables below were measured before the combat changes of #224 and #230 and have not been measured again; the role outcomes have.

Wins of 12 for the row kind; `(k n)`: k set-ups that neither won. The last column is match-ups won and lost.

**Basic against basic (Branch kinds at level 2)**

| | footman | archer | musketeer | knight | pikeman | swordsman | longbowman | crossbowman | sharpshooter | grenadier | lancer | hussar | |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| footman | - | 1 | 12 | 12 | 9 | 0 | 0 | 12 | 12 | 0 | 12 | 12 | 7-4 |
| archer | 11 | - | 0 | 0 | 12 | 0 | 0 | 0 | 0 | 10 | 0 | 0 | 3-8 |
| musketeer | 0 | 12 | - | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 | 0 | 2-9 |
| knight | 0 | 12 | 12 | - | 0 | 12 | 12 | 0 | 12 | 12 | 0 | 12 | 7-4 |
| pikeman | 3 | 0 | 12 | 12 | - | 0 | 0 | 0 | 3 | 0 | 12 | 12 | 4-7 |
| swordsman | 12 | 12 | 12 | 0 | 12 | - | 12 | 12 | 12 | 8 | 0 | 12 | 9-2 |
| longbowman | 12 | 12 | 12 | 0 | 12 | 0 | - | 12 | 0 | 12 | 0 | 0 | 6-5 |
| crossbowman | 0 | 12 | 12 | 12 | 12 | 0 | 0 | - | 0 | 12 | 12 | 5 | 6-5 |
| sharpshooter | 0 | 12 | 12 | 0 | 9 | 0 | 12 | 12 | - | 12 | 0 | 2 (1 n) | 6-5 |
| grenadier | 12 | 2 | 0 | 0 | 12 | 4 | 0 | 0 | 0 | - | 0 | 1 | 2-9 |
| lancer | 0 | 12 | 12 | 12 | 0 | 12 | 12 | 0 | 12 | 12 | - | 12 | 8-3 |
| hussar | 0 | 12 | 12 | 0 | 0 | 0 | 12 | 7 | 9 (1 n) | 11 | 0 | - | 6-5 |

**Elite against elite (basic troops as they are)**

| | footman | archer | musketeer | knight | pikeman | swordsman | longbowman | crossbowman | sharpshooter | grenadier | lancer | hussar | |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| footman | - | 1 | 12 | 12 | 0 | 0 | 0 | 12 | 9 | 0 | 1 | 12 | 5-6 |
| archer | 11 | - | 0 | 0 | 12 | 0 | 0 | 0 | 0 | 10 | 0 | 0 | 3-8 |
| musketeer | 0 | 12 | - | 0 | 0 | 0 | 0 | 0 | 0 | 12 | 0 | 0 | 2-9 |
| knight | 0 | 12 | 12 | - | 0 (1 n) | 11 | 12 | 0 | 12 | 12 | 0 | 12 | 7-4 |
| pikeman | 12 | 0 | 12 | 11 (1 n) | - | 0 | 0 | 0 | 0 | 0 | 12 | 12 | 5-6 |
| swordsman | 12 | 12 | 12 | 1 | 12 | - | 12 | 12 | 12 | 12 | 0 | 12 | 9-2 |
| longbowman | 12 | 12 | 12 | 0 | 12 | 0 | - | 0 | 0 | 12 | 0 | 0 | 5-6 |
| crossbowman | 0 | 12 | 12 | 12 | 12 | 0 | 12 | - | 0 | 12 | 12 | 6 | 7-3 |
| sharpshooter | 3 | 12 | 12 | 0 | 12 | 0 | 12 | 12 | - | 12 | 0 | 3 (1 n) | 6-5 |
| grenadier | 12 | 2 | 0 | 0 | 12 | 0 | 0 | 0 | 0 | - | 0 | 0 | 2-9 |
| lancer | 11 | 12 | 12 | 12 | 0 | 12 | 12 | 0 | 12 | 12 | - | 12 | 9-2 |
| hussar | 0 | 12 | 12 | 0 | 0 | 0 | 12 | 6 | 8 (1 n) | 12 | 0 | - | 5-5 |

**Elite (row) against level 2 (column)**

| | footman | archer | musketeer | knight | pikeman | swordsman | longbowman | crossbowman | sharpshooter | grenadier | lancer | hussar | |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| pikeman | 12 | 0 | 12 | 11 (1 n) | 12 | 0 | 0 | 0 | 9 | 0 | 12 | 12 | 6-5 |
| swordsman | 12 | 12 | 12 | 1 | 12 | 12 | 12 | 12 | 12 | 12 | 0 | 12 | 9-2 |
| longbowman | 12 | 12 | 12 | 0 | 12 | 0 | 12 | 12 | 0 | 12 | 0 | 0 | 6-5 |
| crossbowman | 0 | 12 | 12 | 12 | 12 | 0 | 12 | 12 | 2 | 12 | 12 | 9 | 8-3 |
| sharpshooter | 3 | 12 | 12 | 0 | 12 | 0 | 12 | 12 | 12 | 12 | 0 | 10 (2 n) | 7-4 |
| grenadier | 12 | 2 | 0 | 0 | 12 | 4 | 0 | 0 | 0 | 12 | 0 | 5 | 2-9 |
| lancer | 11 | 12 | 12 | 12 | 0 | 12 | 12 | 2 | 12 | 12 | 12 | 12 | 9-2 |
| hussar | 0 | 12 | 12 | 0 | 0 | 12 | 12 | 11 | 12 | 12 | 0 | 12 | 7-4 |

## Consequences

- Eight new unit kinds: definitions, stats, a row and a column each in the attack-modifier table, training prices, food, sight, and entries in the Unreal client's presentation and visuals files.
- Eight new soldier models, made and staged by the owner as the knight and musketeer were.
- The number of pairings to balance roughly triples. The fight harness needs every kind against every other before a playtest build.
- A seat that loses every building of a type keeps its Branch.
- An enemy learns a seat's Branch only by seeing its troops, or a level of the building if the model shows it.
- The wire gains a building's level, its upgrade in progress, a seat's Branches and the new kinds. All additive.

## Considered options

- *The choice belongs to each building.* Rejected: with two Barracks a seat has both Branches, and by mid-match every player has everything.
- *Upgrades as research that everyone can buy, as in The Scouring.* Rejected: its data show no exclusive choice but race and hero, and the owner wants players to differ.
- *One doctrine chosen for the whole kingdom at the start.* Rejected: the choice should answer what the enemy is seen to build.
- *A new model at level 3 too.* Rejected: sixteen models instead of eight for the same strategy.
- *The Branch's kind replaces the basic troop.* Rejected: a cheap basic troop beside the special one gives a choice in every training queue.

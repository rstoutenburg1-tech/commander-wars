import { type Kind, type TroopKind } from '../units';
import { type SkillId, type Ability } from '../abilities';
import { type ItemId, type ItemSlot } from '../items';
import type { Priority } from '../combat';
import type { StructureId } from '../structures';
import type { Balance, BehaviourId } from '../balance';
import type { MapDefinition } from '../maps';
import type { Fog, KingdomAiState, KingdomLayout } from '../kingdom';
import type { MatchController, AIDifficulty, MatchSettings } from './match';
export interface Point { x: number; z: number }
export type Order = 'move' | 'advance' | 'hold' | 'attack' | 'follow' | 'retreat';
export interface Unit extends Point {
  id: number; team: number; kind: Kind; hp: number; maxHp: number;
  damage: number; meleeDamage: number; speed: number; range: number; cooldown: number; attackTimer: number;
  order: Order; goal: Point; target?: number; autoTarget?: number; autoTargetAnchor?: Point; reacquireAfter?: number;
  /** Kingdom: who last struck him, and when (server side, not sent). */
  struck?: { by: number; at: number };
  facing: number; regiment: number; travel: number; tactical: boolean; garrison?: number;
  /** Kingdom (ADR 0018): a Branch's troop that stepped out of a level 3 building. Set then and for good; absent on every other Unit. */
  elite?: true;
  /** The Kingdom Tower he walks to, to go in on arrival; any other order ends it. Not sent to clients. */
  boarding?: number;
  /** A Kingdom Tower that has turned a man away as full and said so. Not sent to clients. */
  turnedAway?: boolean;
  /** A recruit that joined its Regiment while it was Routing (#180, ADR 0010): not Routing itself, ordered on its own (tactical) and waiting at the Rally Point or muster point; a plain member again when the Regiment rallies. */
  waiting?: true;
  /** A Kingdom Catapult that is not packed (ADR 0011): absent when it is, and on every other Unit. `setUpLeft` is the seconds left of setting up or packing up. */
  setUp?: 'setting-up' | 'set-up' | 'packing-up';
  setUpLeft?: number;
  /** Kingdom (ADR 0016, "Powder keg"): he is on his way to fetch a Powder keg from a Gunsmith, or carries one. Absent otherwise. */
  keg?: 'fetching' | 'carried';
  /** While he sets it: at which Gate (Unit id), and the seconds left. */
  kegSetting?: { gate: number; left: number };
  /** The Gate (Unit id) he was told to blow open; any other order ends it. Server side: not sent to clients. */
  kegTarget?: number;
  /**
   * A melee soldier's commitment to the enemy it chose: `best` the least gap reached and `at` when it last got nearer (or struck), `left` the enemy it
   * came from, which it does not go back to, and the way round bodies it chose (`via`, the `side` and when he last changed it, and the least distance to it),
   * and whether it held a place to swing from (`placed`). Server-side: not sent to clients.
   */
  commitment?: { target: number; best: number; at: number; left?: number; via?: Point; viaBest?: number; side?: number; sideAt?: number; placed?: boolean;
    /** The place to swing from reserved for him (where it lies from the enemy), the waypoints of his walk to it, and that he `wait`s, having nowhere to go. */
    place?: Point; failed?: Point; path?: Point[]; pathBest?: number; wait?: boolean };
  navigationStuck?: { goal: Point; ticks: number };
  /** `wide`: made for the whole width of his body, once he was caught at a corner of a way without width; `nearest`: the least metres he has had left to a turn of it (both Kingdom). */
  navigationRoute?: { target: Point; points: Point[]; signature: string; wide?: true; nearest?: { goal: Point; gap: number } };
  /** The soldier's own spot, from the Regiment's goal (ADR 0015): dealt when an order is given, moved to where he stands when he arrives or steps aside. Absent on a detached soldier. */
  spot?: Point;
  /** A siege engine pulling back (#219, ADR 0014 amendment 6). Server side, not sent. */
  behaviour?: import('../balance').UnitBehaviourId;
  behaviourSince?: number;
  /** Where a siege engine that pulls back is going. Server side, not sent. */
  refuge?: Point;
  /** This Unit's own footprint, in place of its definition's. `yaw` is radians as `facing` is (0 looks along +z), halfWidth across that heading and halfDepth along it; it is not tied to `facing`. */
  footprint?: Footprint;
  /** A Kingdom Gate (ADR 0016): half the width of its opening. Once it is finished only the two parts of its footprint beside the opening block the ground; the rule of the opening is its `Gate` entry. */
  opening?: number;
  /** A Kingdom Gate whose doors are broken (ADR 0016, "Forced open"): it stands with 1 health, open to all, and takes no damage until Builders have repaired it to full health. Absent otherwise. */
  forced?: true;
  /** A Kingdom building still being built (ADR 0016); absent once it is finished, and on every other Unit. */
  build?: BuildSite;
  /** The id of the Kingdom Deposit a mine or quarry stands on: taken while that Unit is alive. */
  deposit?: string;
  /** A builder's job: the id of the building it is to work on. A move or hold order clears it. */
  job?: number;
  /** A builder's post (ADR 0016): the id of the own building he works at. Any other order ends it. */
  post?: number;
  /** The post he was called away from by an order that named nobody: he goes back to it when his job is over, if there is a place. */
  postAfter?: number;
  /** Kingdom, fog of war: a building this builder is walking to look at the ground of (kingdom/plan.ts). */
  plan?: BuildPlan;
  /** A builder who is adding to a building, repairing it or working at his post this step (ADR 0016); absent otherwise. */
  working?: true;
  /** A builder's repair waits because his seat cannot pay for it; its owner has been told. */
  unpaid?: true;
  /** How a builder is getting on toward his job: the least way left, on which walk grid, and since when he has not got nearer. Server side: not sent to clients. */
  jobProgress?: { since: number; best?: number; signature?: string };
  /** When a Kingdom building was last damaged: no repair for `kingdom.work.repairQuiet` seconds after it. */
  damagedAt?: number;
  /** What a Kingdom producer has made and no Cart has taken yet (ADR 0016); not the seat's. */
  store?: number;
  /** A finished place of work at which no builder has a post: it makes nothing. For its owner and his allies. */
  noWorkers?: true;
  /** Health hunger has taken and that comes back once the seat has food. Server side: not sent to clients. */
  starved?: number;
  /** Since when it has had none, and what its owner has been told: that, and that a builder cannot get there. Server side: not sent to clients. */
  staffing?: { since?: number; told?: true; cutOff?: true };
  /** When a producer makes the Carts it lacks; set from the step it is first found finished. */
  cartsDue?: number[];
  /** How many Carts a producer is to have: the first and those hired. A lost one is replaced. */
  fleet?: number;
  /** A producer's store is at its limit: work has stopped. For its owner and his allies. */
  storeFull?: true;
  /** Its owner has been told so; forgotten once the store is under half full. Server side: not sent to clients. */
  fullTold?: true;
  /** A Cart's producer, by id. */
  producer?: number;
  /** A Cart's load: what a seat is paid when it is unloaded. Still on the Unit when it is killed. */
  carrying?: { resource: Resource; amount: number };
  /** What a Cart is doing, and when its loading or unloading ends. */
  haul?: CartHaul;
  haulUntil?: number;
  /** How a Cart is getting on: where it last was and since when, when it looks for a way again, and whether it has none. Server side: not sent to clients. */
  cartRun?: { x?: number; z?: number; since?: number; tries?: number; look?: number; blocked?: true };
  /** A Caravan's way through the yard of the trading post (kingdom/yard-way.ts): the ends of the path it comes in and leaves by, whether it is on the path, how many metres along it and in which
   * direction, whether it has sold, a corner of the yard to go by on the way outside it, where it last got on and since when, and the side it goes by one who stands in its way. Server side: not sent to clients. */
  yardWay?: { in: 0 | 1; out: 0 | 1; at: number; inside?: true; heading?: number; leaving?: true; via?: Point; x?: number; z?: number; since?: number; side?: { lane: number; gone: number } };
  /** What a Kingdom Market sells; set once it is finished. */
  trade?: { sell: TradeGood };
  /** A Caravan's Market, by id. */
  market?: number;
  /** The gold the merchant pays for what an outward Caravan has aboard, fixed when it was loaded. */
  bargain?: number;
  /** A Caravan whose Market is gone: the building it takes its gold to. Server side: not sent to clients. */
  bringTo?: number;
  /** A Caravan's owner has been told that it waits for goods. Server side: not sent to clients. */
  toldShort?: true;
  /** What a Kingdom building has queued to train, the one in work first (paid when ordered); absent when nothing is. */
  queue?: Kind[];
  /** The gold paid for the first of the queue when that was less than its price (a seat's only builder): what is paid back. */
  cutPrice?: number;
  /** How far the first of the queue has got, in seconds of its training time. */
  training?: { done: number; total: number };
  /** The first of the queue is finished and waits in the building until there is room under the troop cap. */
  roomWait?: true;
  /** The Regiment (0 based) a Kingdom troop building's recruits join. */
  musterRegiment?: number;
  /** A Kingdom troop building's own Rally Point (the Keep's is `Player.rally`). */
  rally?: Point;
  /** A Kingdom Keep's Tier upgrade under way, or a building's upgrade to its next level (ADR 0018): `to` is the Tier or the level. */
  upgrade?: ConstructionJob;
  /** The level, 1 to 3, of a finished Kingdom building that has levels (ADR 0018); absent on every other Unit. */
  level?: number;
  /** Fog of war: an enemy building shown as it was last seen, at `seenAt`. Only in a seat's picture, never in the server's World. */
  remembered?: true;
  seenAt?: number;
  /** Kingdom: where the hero or a detached soldier was really ordered to, though walls may keep his `goal` short of it, his own spot there, and whether the order is to `fight`. Server side: not sent to clients. */
  aim?: Point & { dx: number; dz: number; fight: boolean };
  /** Kingdom: walls keep him from where he is ordered (kingdom/breach.ts). Server side: not sent to clients. */
  breach?: Breach;
  /** Kingdom: where the enemy he is ordered to attack was last seen (kingdom/quarry.ts). Server side: not sent to clients. */
  lastSeen?: Point;
  /** Kingdom: summoned, and near enough to the place by now to fight what is there (ADR 0017). Server side: not sent to clients. */
  answered?: true;
}
/** What a group shut out of its goal does about it: the `piece` it breaks, or none while it `wait`s, and where its men stand meanwhile. */
export interface Breach {
  /** When a way in was last looked for, and the walk grid it was looked for on. */
  searched: number; signature: string;
  piece?: number; wait?: true;
  /** Open ground in front of the piece, the way out from it, and where the group stands. */
  mouth?: Point; out?: Point; stage?: Point;
  /** Metres and pieces, in metres, that lie behind the piece. */
  beyond: number;
  /** The owner has been told that they wait. */
  told?: true;
  /** This man's own place round `stage`. */
  goal?: Point;
}
export type Resource = 'gold' | 'wood' | 'ore';
/** The last two are a Caravan's alone. */
export type CartHaul = 'loading' | 'toKeep' | 'unloading' | 'returning' | 'waiting' | 'toMerchant' | 'selling';
export type TradeGood = 'wood' | 'ore' | 'off';
/** Work done and needed, in seconds of one builder's work, and what was paid. */
/** `clearing`: the first seconds of `need`, in which the trees on its ground are felled; absent when there were none. */
export interface BuildSite { done: number; need: number; clearing?: number; paid: { gold: number; wood: number; ore: number } }
export interface Footprint { halfWidth: number; halfDepth: number; yaw: number }
export interface ConstructionJob { to: number; remaining: number; total: number }
export interface Effect extends Point {
  to?: Point; color: string; life: number; radius: number; duration?: number;
  kind?: 'melee' | 'arrow' | 'shot' | 'stone' | 'grenade' | 'impact' | 'charge' | 'boss-warning' | 'boss-smash' | 'plunder' | 'keg' | Ability;
  source?: number; target?: number; height?: number; toHeight?: number; flightTime?: number; projectileId?: number;
  /** An arcing shot (#151, kind `stone`): the apex of its flight above the straight line from launch to impact, in metres. */
  arc?: number;
  /** Radius in metres of the ground a siege shot hits (#151): on the `stone` in flight and on its `impact`. */
  area?: number;
  /** Kingdom (kind `plunder`): the seat that took the goods and how much, at the place they were taken. */
  seat?: number; loot?: Record<Resource, number>;
  /** Kingdom (kind `plunder`): the seat they were taken from. */
  from?: number;
}
/**
 * A shot in flight. With `area` (an artillery shot, #151) it lands on that fixed point, not on its target, and hits every enemy whose body
 * reaches into the area; `damage` is then the shot's strength before each victim's attack modifier.
 */
export interface PendingProjectileHit { projectileId: number; attacker: Unit; target: number; remaining: number; damage: number; area?: { x: number; z: number; radius: number } }
export interface PendingMeleeHit { attacker: number; target: number; remaining: number; damage: number; reach: number; chargeCohesionLoss?: number }
/** What an AI player that plans keeps (#199, ADR 0013). In the World so that a replay reproduces it; absent until the planner first thinks for the seat. */
export interface AiPlannerState {
  /** The Balance profile the seat plays (`planner.profiles`). */
  profile: string;
  /** The Goal being pursued ('' for none), its Plan as Task ids, the index of the current step, when it began, and the time allowed for each step. */
  goal: string; plan: string[]; step: number; stepStart: number; allowances: number[];
  /** Why the Plan was last made: `first`, `goal-reached`, `higher-goal`, `production-changed`, `task-failed:<task>`, or `no-plan:<goal>:<reason>`. */
  reason: string;
  /** Not before this time may a Plan be made after a failure or a change of Goal (the difficulty's reaction delay). */
  replanAt: number;
  /** When the production interval was last sent: the action restarts the wave timer, so it is not sent again within `planner.intervalHold`. */
  intervalAt: number;
}
export interface Player {
  controller: MatchController; alliance: number; difficulty: AIDifficulty; name: string;
  id: number; gold: number; wood: number; ore: number; level: number; xp: number; respawn: number; eliminated: boolean;
  tier: number;
  keepUpgrade?: ConstructionJob;
  production: { interval: number; counts: Record<string, number>; reserve: number; timer: number; regiment: number; status: string };
  mana: number; auraTimers: Record<SkillId, number>; cooldowns: Record<Ability, number>; aiTimer: number; aiState: string;
  highestLevel: number; skills: Record<SkillId, number>; abilityOrder: Ability[];
  bankedXP: number; items: Partial<Record<ItemId, boolean>>; equipment: Partial<Record<ItemSlot, ItemId>>; itemAbilities: Ability[];
  combatStyle: 'melee' | 'ranged'; training: { warfare: number; vitality: number; command: number };
  autoTracking: boolean; heroPriority: Priority; escortLayout: 'ring' | 'vanguard' | 'rearguard';
  siegeUntil: number; supportReady: { resupply: number; siege: number };
  craft?: { item: ItemId; remaining: number };
  /** The Keep's Rally Point (#152): where new waves march from every production Structure that has none of its own. */
  rally?: Point;
  /** Kingdom: the own place of work the Keep's Rally Point was set on: new builders work there while it has places. `rally` is then ground beside it. */
  rallyWork?: number;
  /** Kingdom: food in stock (see kingdom/food.ts), and what the seat has been told of it, and when. Server side: the HUD carries the stock. */
  food?: number;
  foodTold?: { hungry?: true; hungryAt?: number; short?: true; shortAt?: number };
  /** Kingdom: the last five things this seat alone was told (see kingdom/notice.ts). */
  notices?: string[];
  /** Kingdom: when this seat was last told that a Cart is attacked. Server side: not sent to clients. */
  cartWarnedAt?: number;
  /** Kingdom: the same for a Caravan. Server side: not sent to clients. */
  caravanWarnedAt?: number;
  /** Kingdom: a Caravan of this seat has come home once. Server side: not sent to clients. */
  caravanHome?: true;
  /** Kingdom: all this seat has plundered, and all that has been plundered from it. Absent means nothing yet. */
  plundered?: Record<Resource, number>; lostGoods?: Record<Resource, number>;
  /**
   * Kingdom (ADR 0018): the seat's Branch of each building type it has chosen one for, by building id. `fixed` once a building of
   * the type has reached level 2; without it the choice is held only while one upgrades to it. A type that is absent is open.
   */
  branches?: Record<string, { branch: string; fixed?: true }>;
  /** The planner's state (#199); only an AI player under the planner Balance switch has one. */
  planner?: AiPlannerState;
}
export type Engagement = 'aggressive' | 'defensive' | 'charge';
/** The player's standing order to a Regiment (ADR 0014, State): kept apart from `Regiment.movement`, `goal` and `target`, which a Behaviour may set (the effective order). */
/** An order to build on ground not yet seen: a building (`point`, `yaw`) or a wall line (`from`, `to`; `looked`: stretches of it seen). */
export interface BuildPlan { building: string; point?: Point; yaw?: number; material?: 'timber' | 'stone'; from?: Point; to?: Point; looked?: number }
export interface StandingOrder {
  movement: Order; goal: Point; target?: number; facing: number;
  /** Kingdom: the point asked for, when walls keep `goal` short of it. */
  aim?: Point;
  /** A Move that has arrived (ADR 0014 amendment 4): the Regiment stands guard at the goal, its effective order an Advance to it. A new order is a new object without it. */
  stand?: true;
  /** Kingdom: a Summon (ADR 0017): within `kingdom.summonReach` of the goal its men fight, on the way there they do not. */
  summon?: true;
  /** An Advance that has arrived once (`regimentArrived`): after a fight its men stay where it ended. Without it they go on to `goal` (ADR 0016, 0017). */
  arrived?: true;
  /** Kingdom: where the named enemy was last seen, for when he is out of sight (kingdom/quarry.ts). */
  lastSeen?: Point;
}
export interface Regiment {
  team: number; index: number; movement: Order;
  engagement: Engagement; priority: Priority; cohesion: number; facing: number; anchor: Point; goal: Point; target?: number;
  /** Engagement (#140, ADR 0007): when the current fight began (absent when there is none) and until when the regiment stays engaged (refreshed while an enemy is within 25 m). */
  engagedSince?: number; engagedUntil?: number;
  /**
   * Routing (#150, ADR 0010): present (true) from the moment its cohesion reached zero until it rallies. A routing Regiment
   * runs toward its Keep on a Retreat order, refuses orders and fights no one; absent when it is not routing.
   */
  routing?: boolean;
  /** While routing: since when no enemy has been within Balance `routing.quietRadius` of any of its soldiers; absent while one is. */
  routingQuietSince?: number;
  /** When a flank or rear hit from ranged fire last cost this Regiment Cohesion (#181): such hits cost at most once per Balance `cohesion.hitInterval`. */
  hitLossAt?: number;
  /**
   * Decision state of the Behaviour loop (#186, ADR 0014 "State").
   * `order` is the player's standing order; `behaviour` the Behaviour being done (absent: the standing order itself) and `behaviourSince`
   * the time it began; `peak` the most troops the Regiment has had; `redecide` a new order, the hero's death or a blow to the rear since it last decided.
   */
  order?: StandingOrder; behaviour?: BehaviourId; behaviourSince?: number; peak?: number; redecide?: true;
  /** The step on which this Regiment's turn at the Behaviour loop was first put off because too many Regiments were due at once (#220, ADR 0014 amendment "Spread"); removed when it decides. */
  deferredSince?: number;
  /**
   * Pursuit (#190): where the Regiment's centre was when it began to pursue a beaten enemy, and whether it has gone `utility.pursueLimit` from there.
   * Kept after the pursuit ends, `spent`, until no beaten enemy is near any more, so that a Regiment called back to its order does not start again at once.
   */
  pursuit?: { from: Point; spent: boolean };
  /**
   * Garrison (#190): the ids of troops this Regiment's `garrison` Behaviour put up in the gate tower (a troop the player puts up or takes down by hand is not in it), and when
   * an enemy was last inside the walls or at the Gate, for `utility.garrisonQuiet`.
   */
  garrisoned?: number[]; garrisonThreatAt?: number;
  /** Kingdom: the Market whose Caravan this Regiment escorts, the one it has now and those that replace it (kingdom/escort.ts). Server side: not sent to clients. */
  convoy?: number;
  /** The situation in which the AI player last gave this Regiment its engagement and priority (#192); it gives them again only when that changes. Server side only: not in the snapshot. */
  aiSituation?: string;
  /** A deal of places left some of its men over: they are dealt on the next step (combat.ts). Server side only: not in the snapshot. */
  dealRest?: true;
  /** The order the AI player has decided on and not yet given: it gives a few a step (ai/ai.ts). Server side only: not in the snapshot. */
  aiOrder?: { order: 'advance' | 'retreat'; point: Point };
}
export interface World {
  localPlayer?: number; networked?: boolean; settings?: MatchSettings; balance: Balance; map: MapDefinition;
  time: number; units: Unit[]; players: Player[]; effects: Effect[]; projectileHits: PendingProjectileHit[]; meleeHits: PendingMeleeHit[]; events: string[];
  nextId: number; nextProjectileId: number; winner: number | null; paused: boolean; regiments: Regiment[];
  aiEnabled: boolean; invulnerable: boolean; bossTimer: number; merchantGold: number;
  structures: Structure[]; gates: Gate[]; territories: Territory[];
  /** Present only in a Kingdom match (ADR 0016): the Map's starts, Deposits and Woods. */
  kingdom?: KingdomLayout;
  /** Kingdom: what each alliance remembers of the fog of war (kingdom/sight.ts). Server side: not sent to clients. */
  fog?: Fog;
  /** Kingdom: what each computer seat keeps between its thinks (kingdom/ai/). Server side: not sent to clients. */
  kingdomAi?: Record<number, KingdomAiState>;
  /** This World is one seat's picture of a Kingdom match: a client holds it, and keeps no fog of its own. */
  fogged?: true;
  /** Only when the match has an obstacle file (#139); see syncObstacles. */
  obstacleRules?: ObstacleRules;
  /** Game Speed (#152), only in a match with one human seat: 0, 0.5, 1 or 2 simulation steps per server tick. Absent means 1. step() never reads it. */
  gameSpeed?: number;
  /** Debug only (#177): per-Regiment record of every Cohesion change with its cause. Absent in a normal run. See enableCohesionLedger. Never sent on the wire. */
  cohesionLedger?: Map<string, import('./cohesion').CohesionEntry[]>;
  /** Steps simulated, for the Behaviour cadence (#186, ADR 0014). */
  step?: number;
  /** Debug only (#186): per-Regiment record of every decision with every Behaviour's score and Consideration values. Absent in a normal run. See enableDecisionLog. Never sent on the wire. */
  decisionLog?: Map<string, import('../behaviour').DecisionEntry[]>;
  unitDecisionLog?: Map<number, import('../behaviour').UnitDecisionEntry[]>;
}
/** The level's obstacles as polygons with the Keep Tier each waits for, the Map's own blockers, and what is solid now. */
export interface ObstacleRules { base: Point[][]; entries: { polygon: Point[]; territory?: number; minTier?: number;
  /** Kingdom: the obstacle is a tree: whatever is built on it fells it, and a Lumber Mill stands near some (ADR 0016). */
  tree?: { x: number; z: number; r: number } }[]; tiers: number[]; active: boolean[];
  /** Kingdom: the buildings whose felling `active` shows. */
  buildings?: string }
export interface Structure extends Point { id: number; team: number; site: number; siteIndex: number; structure: StructureId; level: number; construction?: ConstructionJob; spawnTimer?: number;
  /** Rally Point of a production Structure (#152); wins over the Keep's. */
  rally?: Point }
/** `auto` opens for friendly troops, `locked` is shut for everyone, `heldOpen` stays open (#130). */
export type GateMode = 'auto' | 'locked' | 'heldOpen';
export interface Gate {
  id: number; site: number; owner: number; mode: GateMode; open: boolean; tower: boolean; towerRemaining: number; garrison: number[];
  /** The Gate's own place and the way it faces (radians). The rules read these, never the Map. Server side only: a client fills them from its Map. A Kingdom Gate (ADR 0016) has `site` -1 and they go over the wire. */
  x: number; z: number; facing: number;
  /** Half the width of the opening a ground step is stopped across; half the width of the line a closed Gate seals for sight, targeting and fire; half the width of the passage `auto` watches. */
  openingHalf: number; lineHalf: number; passageHalf: number;
}
export type TerritoryKind = 'home' | 'captured';
export interface Territory { site: number; owner: number | null; kind: TerritoryKind; regiment: number }

import { hasAbilityDefinition, hasSkillDefinition, isShopTomeId, trainSkill, cast, type Ability, type ShopTomeId, type SkillId } from '../abilities';
import { targetPriorities, gatherArmy, inRoutingRegiment, isRouting, summon, summonRefusal, type Priority } from '../combat';
import { ITEMS, buyConsumable, buyItem, equipItem, sellItem, startCraft, trainHero, unequipItem, type ConsumableId, type ItemId, type ItemSlot, type Training } from '../items';
import { SUPPORT, type Support, startKeepUpgrade, startStructureUpgrade, unlocked, useSupport } from '../economy';
import { hasUnitFlag, isArmyUnit, isBuilderKind, isTroopDefinition, type TroopKind } from '../units';
import type { Engagement, Order, Point, TradeGood, World } from './types';
import { command, commandRegiment, recordStandingOrder, rejoinRegiment } from './commands';
import { buildTower, garrisonUnit, leaveTower, repairGate, setGateMode, setGateModeById, hasTerritoryPanel } from '../structures';
import { enemies } from './match';
import { clamp } from './math';
import { rallyPointRefusal, setRallyPoint, type ActionRefusal } from './rally';
import { gameSpeedRefusal, setGameSpeed } from './speed';
import { besideRemembered, blowGate, blowGateRefusal, buildingRegimentRefusal, buyKeg, buyKegRefusal, followRefusal, buildRefusal, buildWall, cancelBuild, cancelRefusal, cancelUpgrade, cancelUpgradeRefusal, startUpgrade, upgradeRefusal, cancelTrain, cancelTrainRefusal, demolish, demolishRefusal, escortRefusal, standDown, garrisonTower, hireCart, hireCartRefusal, orderEscort, orderTarget, orderWork, pressRefusal, selectionLimit, setBuildingRegiment, setTrade, siegeRefusal, startBuild, tierRefusal, tradeRefusal, shopRefusal, train, trainRefusal, wallRefusal, workRefusal } from '../kingdom';
export type GameAction =
  /** `facing` and `width` are from the time of formations (ADR 0015): an old client may send them, they are ignored. */
  | { type: 'order'; ids: number[]; regiments?: number[]; order: Order; point?: Point; target?: number; facing?: number; width?: number }
  | { type: 'assign'; ids: number[]; index: number }
  | { type: 'escort'; ids: number[]; regiments?: number[]; all?: boolean }
  | { type: 'stopEscorts' }
  /** Kingdom (ADR 0017): the hero calls every Regiment, or the one `regiment` (0 based), to where he stands now. */
  | { type: 'summon'; regiment?: number }
  | { type: 'rejoin'; ids: number[] }
  | { type: 'ability'; ability: Ability }
  | { type: 'upgradeStructure'; id: number }
  | { type: 'upgradeKeep' }
  | { type: 'production'; field: 'interval' | 'reserve' | 'regiment'; value: number }
  | { type: 'roster'; kind: string; delta: -1 | 1 }
  | { type: 'heroSetting'; field: 'combatStyle' | 'escortLayout' | 'heroPriority' | 'autoTracking'; value: string | boolean }
  | { type: 'regimentSetting'; indices: number[]; field: 'engagement' | 'priority'; value: Engagement | Priority }
  | { type: 'skill'; skill: SkillId }
  | { type: 'training'; training: Training }
  | { type: 'craft'; item: ItemId }
  | { type: 'equip'; item: ItemId }
  | { type: 'unequip'; slot: ItemSlot }
  | { type: 'buy'; item: ItemId }
  | { type: 'sell'; item: ItemId }
  | { type: 'consumable'; item: ConsumableId | ShopTomeId }
  | { type: 'support'; support: Support }
  /** A classic Gate is named by its Territory (`site`), a Kingdom one by its Unit id (`gate`), which takes no `repair` or `tower`. */
  | { type: 'gate'; action: 'lock' | 'holdOpen' | 'auto' | 'repair' | 'tower'; site?: number; gate?: number }
  /** Into the Gate tower of `site` (classic), or into the Kingdom Tower whose Unit id is `tower`. */
  | { type: 'garrison'; unit: number; site?: number; tower?: number }
  | { type: 'dismount'; unit: number }
  | { type: 'territoryRegiment'; site: number; index: number }
  | { type: 'pause' }
  /** #152: `source` is a production Structure id or the Keep's unit id; a point on the source itself clears its Rally Point. */
  | { type: 'rallyPoint'; source: number; point: Point }
  /** #152: 0, 0.5, 1 or 2; only in a match with exactly one human seat. */
  | { type: 'gameSpeed'; speed: number }
  /** Kingdom (ADR 0016): place a building as an unfinished site; `ids` are the builders to give it to (none: the nearest free one). */
  | { type: 'build'; building: string; point: Point; yaw?: number; ids?: number[]; material?: 'timber' | 'stone' }
  /** Kingdom: a line of wall from one point to another, timber unless `material` says stone. */
  | { type: 'buildWall'; from: Point; to: Point; material?: 'timber' | 'stone'; ids?: number[] }
  /** Kingdom: take down one's own finished building (not the Keep), for nothing back. */
  | { type: 'demolish'; id: number }
  /** Kingdom: take back one's own unfinished building for the unbuilt share of what was paid. */
  | { type: 'cancelBuild'; id: number }
  /** Kingdom: the listed own builders work on the building `target`, own or allied: they build it or repair it, and at an own mine, quarry,
   * mill or Farm they take a post. `called`: the player named none of them, so they go back to their posts afterwards. */
  | { type: 'work'; ids: number[]; target: number; called?: true }
  /** Kingdom: queue `count` (1 to 5, default 1) of `kind` in the own building whose Unit id is `building`, paid now, all or nothing. */
  | { type: 'train'; building: number; kind: string; count?: number }
  /** Kingdom: take the entry at `index` out of a building's queue, at full price back. */
  | { type: 'cancelTrain'; building: number; index: number }
  /** Kingdom (ADR 0018): upgrade the own building whose Unit id is `building` to its next level, paid now. The first of its type to go to level 2 names the `branch`. */
  | { type: 'upgradeBuilding'; building: number; branch?: string }
  /** Kingdom: take back a building's upgrade under way, at full price back. */
  | { type: 'cancelUpgrade'; building: number }
  /** Kingdom: the Regiment (0 based) the recruits of the troop building `id` join. */
  | { type: 'buildingRegiment'; id: number; index: number }
  /** Kingdom: what the own Market whose Unit id is `building` sells from its next loading on. */
  | { type: 'trade'; building: number; sell: TradeGood }
  /** Kingdom: one more Cart for the own mine, quarry or mill whose Unit id is `building`, paid now. */
  | { type: 'hireCart'; building: number }
  /** Kingdom: a Powder keg from the own finished Gunsmith `building` for the Regiment of the own troop `unit`, paid now. */
  | { type: 'buyKeg'; building: number; unit: number }
  /** Kingdom: the Regiment (0 based) that carries a keg takes it to the enemy Gate whose Unit id is `gate`. */
  | { type: 'blowGate'; regiment: number; gate: number };

/**
 * The machine-readable reason a `rallyPoint`, `gameSpeed`, `build` or `work` action is refused (or a `cancelBuild` in a classic
 * match, or an order only routing Regiments would get), or null (accepted, or another action type: those have no specific reason). The server sends it as `error.code: "action-refused"` with `reason`.
 */
export function actionRefusal(w: World, seat: number, input: unknown): ActionRefusal | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const a = input as { type?: unknown; source?: unknown; point?: unknown; speed?: unknown; building?: unknown; yaw?: unknown; ids?: unknown; target?: unknown; material?: unknown; from?: unknown; to?: unknown; id?: unknown; kind?: unknown; count?: unknown; index?: unknown; sell?: unknown; unit?: unknown; regiment?: unknown; gate?: unknown; branch?: unknown };
  if (a.type === 'rallyPoint') return rallyPointRefusal(w, seat, a.source, a.point);
  if (a.type === 'gameSpeed') return gameSpeedRefusal(w, a.speed);
  if (a.type === 'build') return buildRefusal(w, seat, a.building, a.point, a.yaw, a.material);
  if (a.type === 'buildWall') return wallRefusal(w, seat, a.from, a.to, a.material);
  if (a.type === 'demolish') return demolishRefusal(w, seat, a.id);
  if (a.type === 'cancelBuild' && !w.kingdom) return cancelRefusal(w);
  if (a.type === 'work') return workRefusal(w, seat, a.ids, a.target);
  if (a.type === 'train') return trainRefusal(w, seat, a.building, a.kind, a.count);
  if (a.type === 'cancelTrain') return cancelTrainRefusal(w, seat, a.building, a.index);
  if (a.type === 'upgradeBuilding') return upgradeRefusal(w, seat, a.building, a.branch);
  if (a.type === 'cancelUpgrade') return cancelUpgradeRefusal(w, seat, a.building);
  if (a.type === 'trade') return tradeRefusal(w, seat, a.building, a.sell);
  if (a.type === 'hireCart') return hireCartRefusal(w, seat, a.building);
  if (a.type === 'buyKeg') return buyKegRefusal(w, seat, a.building, a.unit);
  if (a.type === 'blowGate') return blowGateRefusal(w, seat, a.regiment, a.gate);
  if (a.type === 'buy' || a.type === 'sell' || a.type === 'consumable') return shopRefusal(w, seat, input);
  if (a.type === 'buildingRegiment') return buildingRegimentRefusal(w, seat, a.id, a.index);
  // A classic Keep upgrade has no coded reason.
  if (a.type === 'upgradeKeep' && w.kingdom) return tierRefusal(w, seat);
  if (routingOnly(w, seat, input as GameAction)) return ROUTING_REFUSAL;
  if (a.type === 'summon') return summonRefusal(w, seat, (input as { regiment?: unknown }).regiment);
  if (a.type === 'escort') return followRefusal(w);
  if (a.type === 'cancelBuild' || a.type === 'gate' || a.type === 'garrison' || a.type === 'dismount') return pressRefusal(w, seat, a);
  return a.type === 'order' ? escortRefusal(w, seat, input) ?? siegeRefusal(w, seat, input) : null;
}

/** #150: the reason an order, escort or assign action is refused when it reaches only routing Regiments. */
const ROUTING_REFUSAL: ActionRefusal = { reason: 'routing', message: 'Routing troops ignore orders until they rally' };
/**
 * True when the action is an order, escort or assign that would reach only soldiers of routing Regiments
 * (#150). An action that also reaches the hero or a steady Regiment is accepted: those obey and the routing ones keep running.
 */
function routingOnly(w: World, seat: number, a: GameAction): boolean {
  if (a.type !== 'order' && a.type !== 'escort' && a.type !== 'assign') return false;
  const routing = (index: unknown) => isRouting(w.regiments.find(r => r.team === seat && r.index === index));
  const ids = Array.isArray(a.ids) ? a.ids : [], regiments = 'regiments' in a && Array.isArray(a.regiments) ? a.regiments : [];
  const units = w.units.filter(u => ids.includes(u.id) && u.team === seat && u.hp > 0 && isArmyUnit(u.kind));
  const troops = units.filter(u => isTroopDefinition(u.kind));
  if (a.type === 'assign') return routing(a.index) || troops.length > 0 && troops.every(u => !u.waiting && routing(u.regiment));
  if (a.type === 'escort' && a.all) return false;
  // The hero takes move orders; an escort is for Regiments only.
  const heroObeys = a.type === 'order' && units.some(u => !isTroopDefinition(u.kind));
  // A builder belongs to no Regiment, so it obeys a move order too.
  const builderObeys = a.type === 'order' && w.units.some(u => ids.includes(u.id) && u.team === seat && u.hp > 0 && isBuilderKind(u.kind));
  // A waiting recruit (#180) obeys like a troop of a steady Regiment.
  const reached = [...regiments, ...troops.filter(u => !u.waiting).map(u => u.regiment)];
  return reached.length > 0 && reached.every(routing) && !heroObeys && !builderObeys && !troops.some(u => u.waiting);
}

// All UI and network commands enter through this player-scoped dispatcher.
// The server derives the seat from the connection rather than trusting a client.
const ownKey = (object: object, key: unknown) => typeof key === 'string' && Object.hasOwn(object, key);
const list = (value: unknown, max: number, valid: (value: unknown) => boolean): value is number[] => Array.isArray(value) && value.length <= max && value.every(valid);
export function applyAction(w: World, seat: number, input: unknown): boolean { return dispatchAction(w, seat, input, false); }
/**
 * The entry for the rules' own AI player (#195, ADR 0013). It is `applyAction` for a seat whose controller is `ai`: every
 * check of a human's action still runs, and it works in a networked World, where `applyAction` refuses any seat that is
 * not human. A seat that is not an AI player is refused here.
 */
export function applyAiAction(w: World, seat: number, input: unknown): boolean { return dispatchAction(w, seat, input, true); }
/** What a seat that is out may still ask of the match it watches: its clock, as any seat may (owner, 2026-12-27). */
const isClockAction = (type: unknown) => type === 'gameSpeed' || type === 'pause';
function dispatchAction(w: World, seat: number, input: unknown, ai: boolean): boolean {
  const index = (value: unknown, max: number = w.balance.rules.regimentCount) => Number.isInteger(value) && (value as number) >= 0 && (value as number) < max;
  const p = w.players[seat];
  if (!index(seat, 4) || !p || p.controller === 'closed' || w.winner !== null || !input || typeof input !== 'object' || Array.isArray(input)) return false;
  if (p.eliminated && !isClockAction((input as { type?: unknown }).type)) return false;
  if (ai ? p.controller !== 'ai' : w.networked && p.controller !== 'human') return false;
  const a = input as GameAction;
  if (typeof a.type !== 'string') return false;
  const selection = (ids: unknown) => list(ids, selectionLimit(w), id => Number.isSafeInteger(id) && (id as number) > 0) &&
    !(ids as number[]).some(id => {
      // Kingdom: another's Unit that the seat does not know of is as an id that is nobody's.
      const unit = w.kingdom ? orderTarget(w, seat, id) : w.units.find(u => u.id === id);
      return !!unit && unit.team !== seat;
    });
  const groups = (ids: unknown) => ids === undefined || list(ids, w.balance.rules.regimentCount, value => index(value));
  // A routing Regiment ignores orders until it rallies (#150); see actionRefusal for the reason sent back.
  if (routingOnly(w, seat, a)) return false;
  switch (a.type) {
    case 'order': {
      if (!selection(a.ids) || !groups(a.regiments) || !['move', 'advance', 'hold', 'attack', 'follow', 'retreat'].includes(a.order)) return false;
      if (a.point && (typeof a.point !== 'object' || !Number.isFinite(a.point.x) || !Number.isFinite(a.point.z))) return false;
      if (['move', 'advance', 'attack'].includes(a.order) && !a.point) return false;
      if (a.target !== undefined && (!Number.isSafeInteger(a.target) || a.target <= 0)) return false;
      if (w.kingdom && a.order === 'follow') {
        if (a.target !== undefined) return orderEscort(w, seat, a.ids, a.regiments ?? [], a.target);
        if (escortRefusal(w, seat, a)) return false;
      }
      const target = a.target === undefined ? undefined : w.kingdom ? orderTarget(w, seat, a.target) : w.units.find(u => u.id === a.target && u.hp > 0);
      if (target && !enemies(w, seat, target.team) || siegeRefusal(w, seat, a)) return false;
      // Kingdom: a building no longer in sight is gone for where it was seen.
      const asked = target?.remembered && a.point ? besideRemembered(w, seat, target, a.ids, a.regiments ?? []) : a.point;
      const point = asked ? { x: clamp(asked.x, -w.map.size.half, w.map.size.half), z: clamp(asked.z, -w.map.size.half, w.map.size.half) } : undefined;
      // An enemy can die while an internet command is in flight. Keep the order
      // useful instead of rejecting the whole army's command against a stale ID.
      const order = a.order === 'attack' && a.target !== undefined && !target ? 'advance' : a.order;
      command(w, new Set(a.ids), order, point, target?.id, a.regiments, seat); return true;
    }
    case 'assign': {
      if (!selection(a.ids) || !index(a.index)) return false;
      const troops = w.units.filter(u => a.ids.includes(u.id) && u.team === seat && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && !inRoutingRegiment(w, u));
      if (!troops.length) return false;
      const occupied = w.units.some(u => u.team === seat && u.regiment === a.index && u.hp > 0 && isTroopDefinition(u.kind) && !troops.includes(u));
      const r = w.regiments.find(r => r.team === seat && r.index === a.index)!;
      // Kingdom (ADR 0017): an empty Regiment follows nobody; escorts stay so only by joining a Regiment that escorts.
      const following = troops.every(u => u.order === 'follow') && (occupied ? r.movement === 'follow' : !w.kingdom);
      for (const u of troops) { u.regiment = a.index; delete u.spot; delete u.boarding; u.tactical = !following; if (!following && u.order === 'follow') u.order = 'move'; }
      if (!occupied) { r.anchor = { x: troops.reduce((s, u) => s + u.x, 0) / troops.length, z: troops.reduce((s, u) => s + u.z, 0) / troops.length }; r.goal = { ...r.anchor }; r.movement = following ? 'follow' : 'hold'; r.target = undefined; recordStandingOrder(w, r); }
      return true;
    }
    case 'escort': {
      if (followRefusal(w) || !selection(a.ids) || !groups(a.regiments) || a.all !== undefined && typeof a.all !== 'boolean') return false;
      if (!w.units.some(u => u.team === seat && hasUnitFlag(u.kind, 'hero') && u.hp > 0)) return false;
      if (a.all) gatherArmy(w, seat);
      else { const indices = new Set([...(a.regiments ?? []), ...w.units.filter(u => a.ids.includes(u.id) && u.team === seat && isTroopDefinition(u.kind)).map(u => u.regiment)]); for (const n of indices) commandRegiment(w, seat, n, 'follow'); }
      return true;
    }
    case 'stopEscorts': {
      const hero = w.units.find(u => u.team === seat && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
      if (hero) command(w, new Set([hero.id]), 'hold', undefined, undefined, [], seat);
      for (const r of w.regiments.filter(r => r.team === seat && r.movement === 'follow' && (!w.kingdom || r.target === undefined))) commandRegiment(w, seat, r.index, 'hold'); return true;
    }
    case 'summon': return (a.regiment === undefined || index(a.regiment)) && summon(w, seat, a.regiment);
    case 'rejoin': return selection(a.ids) && rejoinRegiment(w, seat, new Set(a.ids));
    case 'ability': return hasAbilityDefinition(a.ability) && cast(w, seat, a.ability);
    case 'upgradeStructure': {
      if (!Number.isSafeInteger(a.id) || a.id <= 0) return false;
      const site = w.structures.find(candidate => candidate.id === a.id);
      if (!site || site.team !== seat || w.territories[site.site]?.owner !== seat) return false;
      return startStructureUpgrade(w, seat, a.id);
    }
    case 'upgradeKeep': return startKeepUpgrade(w, seat);
    case 'production': {
      if (!Number.isFinite(a.value)) return false;
      if (a.field === 'interval' && w.balance.productionIntervals.includes(a.value)) { p.production.interval = a.value; p.production.timer = a.value; return true; }
      if (a.field === 'reserve' && a.value >= 0 && a.value <= w.balance.rules.maxProductionReserve) { p.production.reserve = Math.floor(a.value); return true; }
      if (a.field === 'regiment' && index(a.value)) { p.production.regiment = a.value; return true; } return false;
    }
    case 'roster': {
      if (!isTroopDefinition(a.kind) || ![-1, 1].includes(a.delta) || !unlocked(w, seat, a.kind)) return false;
      if (a.delta > 0 && Object.values(p.production.counts).reduce((s, n) => s + n, 0) >= w.balance.rules.maxCycleUnits) return false;
      p.production.counts[a.kind] = Math.max(0, (p.production.counts[a.kind] ?? 0) + a.delta); return true;
    }
    case 'heroSetting': {
      if (a.field === 'autoTracking') { if (typeof a.value !== 'boolean') return false; p.autoTracking = a.value; }
      else if (a.field === 'combatStyle' && (a.value === 'melee' || a.value === 'ranged')) p.combatStyle = a.value;
      else if (a.field === 'escortLayout' && !w.kingdom && ['ring', 'vanguard', 'rearguard'].includes(a.value as string)) p.escortLayout = a.value as typeof p.escortLayout;
      else if (a.field === 'heroPriority' && ownKey(targetPriorities(), a.value)) p.heroPriority = a.value as Priority;
      else return false;
      for (const u of w.units.filter(u => u.team === seat && hasUnitFlag(u.kind, 'hero'))) { u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; } return true;
    }
    case 'regimentSetting': {
      if (!groups(a.indices) || !Array.isArray(a.indices)) return false;
      if (a.field === 'priority' ? !ownKey(targetPriorities(), a.value) : a.field !== 'engagement' || !['aggressive', 'defensive', 'charge'].includes(a.value)) return false;
      for (const r of w.regiments.filter(r => r.team === seat && a.indices.includes(r.index))) { if (a.field === 'priority') r.priority = a.value as Priority; else r.engagement = a.value as Engagement; }
      for (const u of w.units.filter(u => u.team === seat)) { u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; } return true;
    }
    case 'skill': return hasSkillDefinition(a.skill) && trainSkill(w, seat, a.skill);
    case 'training': return ['warfare', 'vitality', 'command'].includes(a.training) && trainHero(w, a.training, seat);
    case 'craft': return ownKey(ITEMS, a.item) && startCraft(w, seat, a.item);
    case 'equip': return ownKey(ITEMS, a.item) && equipItem(w, seat, a.item);
    case 'unequip': if (!['melee', 'ranged', 'armor', 'boots', 'charm'].includes(a.slot)) return false; unequipItem(w, seat, a.slot); return true;
    case 'buy': return ownKey(ITEMS, a.item) && buyItem(w, a.item, seat);
    case 'sell': return ownKey(ITEMS, a.item) && sellItem(w, a.item, seat);
    case 'consumable': return (a.item === 'healing' || a.item === 'mana' || isShopTomeId(a.item)) && buyConsumable(w, a.item, seat);
    case 'support': return ownKey(SUPPORT, a.support) && useSupport(w, seat, a.support);
    case 'gate': {
      if (w.kingdom) {
        const mode = a.action === 'lock' ? 'locked' : a.action === 'holdOpen' ? 'heldOpen' : a.action === 'auto' ? 'auto' : undefined;
        return !!mode && Number.isSafeInteger(a.gate) && setGateModeById(w, a.gate!, mode, seat);
      }
      if (!index(a.site, 4)) return false;
      return a.action === 'lock' ? setGateMode(w, a.site!, 'locked', seat) : a.action === 'holdOpen' ? setGateMode(w, a.site!, 'heldOpen', seat) : a.action === 'auto' ? setGateMode(w, a.site!, 'auto', seat) : a.action === 'repair' ? repairGate(w, a.site!, seat) : a.action === 'tower' && buildTower(w, a.site!, seat);
    }
    case 'garrison':
      if (w.kingdom) return Number.isSafeInteger(a.unit) && Number.isSafeInteger(a.tower) && garrisonTower(w, seat, a.tower!, a.unit);
      return index(a.site, 4) && Number.isSafeInteger(a.unit) && garrisonUnit(w, a.site!, a.unit, seat);
    case 'dismount': { const u = w.units.find(u => u.id === a.unit && u.team === seat && u.hp > 0); if (!u) return false; if (u.boarding !== undefined) standDown(u); leaveTower(w, u); return true; }
    case 'territoryRegiment': {
      if (!index(a.site, 4) || !index(a.index)) return false; const t = w.territories[a.site];
      if (!hasTerritoryPanel(w, a.site) || t.owner !== seat) return false; t.regiment = a.index; return true;
    }
    case 'pause': if (w.networked) return false; w.paused = !w.paused; return true;
    case 'rallyPoint': return setRallyPoint(w, seat, a.source, a.point);
    case 'gameSpeed': return setGameSpeed(w, a.speed);
    case 'build': return (a.ids === undefined || selection(a.ids)) && startBuild(w, seat, a.building, a.point, a.yaw, a.ids, a.material);
    case 'buildWall': return (a.ids === undefined || selection(a.ids)) && buildWall(w, seat, a.from, a.to, a.material, a.ids);
    case 'demolish': return Number.isSafeInteger(a.id) && demolish(w, seat, a.id);
    case 'cancelBuild': return Number.isSafeInteger(a.id) && cancelBuild(w, seat, a.id);
    case 'work': return selection(a.ids) && orderWork(w, seat, a.ids, a.target, a.called === true);
    case 'train': return train(w, seat, a.building, a.kind, a.count);
    case 'cancelTrain': return cancelTrain(w, seat, a.building, a.index);
    case 'upgradeBuilding': return startUpgrade(w, seat, a.building, a.branch);
    case 'cancelUpgrade': return cancelUpgrade(w, seat, a.building);
    case 'buildingRegiment': return setBuildingRegiment(w, seat, a.id, a.index);
    case 'trade': return setTrade(w, seat, a.building, a.sell);
    case 'hireCart': return hireCart(w, seat, a.building);
    case 'buyKeg': return buyKeg(w, seat, a.building, a.unit);
    case 'blowGate': return index(a.regiment) && blowGate(w, seat, a.regiment, a.gate);
    default: return false;
  }
}

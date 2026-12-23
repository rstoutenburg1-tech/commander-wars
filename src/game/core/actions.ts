import { hasAbilityDefinition, hasSkillDefinition, isShopTomeId, trainSkill, cast, type Ability, type ShopTomeId, type SkillId } from '../abilities';
import { FORMATIONS, targetPriorities, gatherArmy, heroRegiment, inRoutingRegiment, isRouting, joinRegiment, selectedRegiments, updateRegimentGoals, type Formation, type Priority } from '../combat';
import { ITEMS, buyConsumable, buyItem, equipItem, sellItem, startCraft, trainHero, unequipItem, type ConsumableId, type ItemId, type ItemSlot, type Training } from '../items';
import { SUPPORT, type Support, startKeepUpgrade, startStructureUpgrade, unlocked, useSupport } from '../economy';
import { hasUnitFlag, isArmyUnit, isTroopDefinition, type TroopKind } from '../units';
import type { Engagement, Order, Point, World } from './types';
import { command, commandRegiment, recordStandingOrder, rejoinRegiment } from './commands';
import { heroJoinIndex } from './selection';
import { buildTower, garrisonUnit, leaveTower, repairGate, setGateMode, hasTerritoryPanel } from '../structures';
import { enemies } from './match';
import { clamp } from './math';
import { rallyPointRefusal, setRallyPoint, type ActionRefusal } from './rally';
import { gameSpeedRefusal, setGameSpeed } from './speed';
export type GameAction =
  | { type: 'order'; ids: number[]; regiments?: number[]; order: Order; point?: Point; target?: number; facing?: number; width?: number }
  | { type: 'formation'; ids: number[]; regiments?: number[]; formation: Formation }
  | { type: 'assign'; ids: number[]; index: number }
  | { type: 'escort'; ids: number[]; regiments?: number[]; all?: boolean }
  | { type: 'stopEscorts' }
  | { type: 'rejoin'; ids: number[] }
  | { type: 'ability'; ability: Ability }
  | { type: 'upgradeStructure'; id: number }
  | { type: 'upgradeKeep' }
  | { type: 'production'; field: 'interval' | 'reserve' | 'regiment'; value: number }
  | { type: 'roster'; kind: string; delta: -1 | 1 }
  | { type: 'heroSetting'; field: 'combatStyle' | 'escortLayout' | 'heroPriority' | 'autoTracking' | 'marchWithArmy'; value: string | boolean }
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
  | { type: 'gate'; action: 'lock' | 'holdOpen' | 'auto' | 'repair' | 'tower'; site: number }
  | { type: 'garrison'; unit: number; site: number }
  | { type: 'dismount'; unit: number }
  | { type: 'territoryRegiment'; site: number; index: number }
  | { type: 'pause' }
  /** #152: `source` is a production Structure id or the Keep's unit id; a point on the source itself clears its Rally Point. */
  | { type: 'rallyPoint'; source: number; point: Point }
  /** #152: 0, 0.5, 1 or 2; only in a match with exactly one human seat. */
  | { type: 'gameSpeed'; speed: number };

/**
 * The machine-readable reason a `rallyPoint` or `gameSpeed` action is refused, or null (accepted, or another action
 * type: those have no specific reason). The server sends it as `error.code: "action-refused"` with `reason`.
 */
export function actionRefusal(w: World, seat: number, input: unknown): ActionRefusal | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const a = input as { type?: unknown; source?: unknown; point?: unknown; speed?: unknown };
  if (a.type === 'rallyPoint') return rallyPointRefusal(w, seat, a.source, a.point);
  if (a.type === 'gameSpeed') return gameSpeedRefusal(w, a.speed);
  if (routingOnly(w, seat, input as GameAction)) return ROUTING_REFUSAL;
  return null;
}

/** #150: the reason an order, formation, escort or assign action is refused when it reaches only routing Regiments. */
const ROUTING_REFUSAL: ActionRefusal = { reason: 'routing', message: 'Routing troops ignore orders until they rally' };
/**
 * True when the action is an order, formation change, escort or assign that would reach only soldiers of routing Regiments
 * (#150). An action that also reaches the hero or a steady Regiment is accepted: those obey and the routing ones keep running.
 */
function routingOnly(w: World, seat: number, a: GameAction): boolean {
  if (a.type !== 'order' && a.type !== 'formation' && a.type !== 'escort' && a.type !== 'assign') return false;
  const routing = (index: unknown) => isRouting(w.regiments.find(r => r.team === seat && r.index === index));
  const ids = Array.isArray(a.ids) ? a.ids : [], regiments = 'regiments' in a && Array.isArray(a.regiments) ? a.regiments : [];
  const units = w.units.filter(u => ids.includes(u.id) && u.team === seat && u.hp > 0 && isArmyUnit(u.kind));
  const troops = units.filter(u => isTroopDefinition(u.kind));
  if (a.type === 'assign') return routing(a.index) || troops.length > 0 && troops.every(u => !u.waiting && routing(u.regiment));
  if (a.type === 'escort' && a.all) return false;
  // The hero takes move orders; a formation or escort is for Regiments only.
  const heroObeys = a.type === 'order' && units.some(u => !isTroopDefinition(u.kind));
  // A waiting recruit (#180) obeys like a troop of a steady Regiment.
  const reached = [...regiments, ...troops.filter(u => !u.waiting).map(u => u.regiment)];
  return reached.length > 0 && reached.every(routing) && !heroObeys && !troops.some(u => u.waiting);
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
function dispatchAction(w: World, seat: number, input: unknown, ai: boolean): boolean {
  const index = (value: unknown, max: number = w.balance.rules.regimentCount) => Number.isInteger(value) && (value as number) >= 0 && (value as number) < max;
  const p = w.players[seat];
  if (!index(seat, 4) || !p || p.eliminated || p.controller === 'closed' || w.winner !== null || !input || typeof input !== 'object' || Array.isArray(input)) return false;
  if (ai ? p.controller !== 'ai' : w.networked && p.controller !== 'human') return false;
  const a = input as GameAction;
  if (typeof a.type !== 'string') return false;
  const selection = (ids: unknown) => list(ids, w.balance.rules.armyCap + 1, id => Number.isSafeInteger(id) && (id as number) > 0) &&
    !(ids as number[]).some(id => w.units.some(u => u.id === id && u.team !== seat));
  const groups = (ids: unknown) => ids === undefined || list(ids, w.balance.rules.regimentCount, value => index(value));
  // A routing Regiment ignores orders until it rallies (#150); see actionRefusal for the reason sent back.
  if (routingOnly(w, seat, a)) return false;
  switch (a.type) {
    case 'order': {
      if (!selection(a.ids) || !groups(a.regiments) || !['move', 'advance', 'hold', 'attack', 'follow', 'retreat'].includes(a.order)) return false;
      if (a.point && (typeof a.point !== 'object' || !Number.isFinite(a.point.x) || !Number.isFinite(a.point.z))) return false;
      if (['move', 'advance', 'attack'].includes(a.order) && !a.point) return false;
      if (a.target !== undefined && (!Number.isSafeInteger(a.target) || a.target <= 0)) return false;
      if (a.facing !== undefined && (typeof a.facing !== 'number' || !Number.isFinite(a.facing) || Math.abs(a.facing) > 1e6)) return false;
      if (a.width !== undefined && (typeof a.width !== 'number' || !Number.isFinite(a.width) || a.width <= 0 || a.width > 1000)) return false;
      const target = a.target === undefined ? undefined : w.units.find(u => u.id === a.target && u.hp > 0);
      if (target && !enemies(w, seat, target.team)) return false;
      const point = a.point ? { x: clamp(a.point.x, -w.map.size.half, w.map.size.half), z: clamp(a.point.z, -w.map.size.half, w.map.size.half) } : undefined;
      // An enemy can die while an internet command is in flight. Keep the order
      // useful instead of rejecting the whole army's command against a stale ID.
      const order = a.order === 'attack' && a.target !== undefined && !target ? 'advance' : a.order;
      command(w, new Set(a.ids), order, point, target?.id, a.regiments, seat, { facing: a.facing, width: a.width }); return true;
    }
    case 'formation': {
      if (!selection(a.ids) || !groups(a.regiments) || !ownKey(FORMATIONS, a.formation)) return false;
      const indices = new Set([...(a.regiments ?? []), ...selectedRegiments(w, new Set(a.ids), null, seat).map(r => r.index)]);
      // A hero given a formation with Regiments takes its place in one (#143), unless that one is escorting it; never in a routing one (#150, heroJoinIndex).
      const hero = w.units.find(u => a.ids.includes(u.id) && u.team === seat && u.hp > 0 && hasUnitFlag(u.kind, 'hero'));
      const join = hero && heroJoinIndex(w, seat, hero, indices), joined = w.regiments.find(r => r.team === seat && r.index === join);
      if (hero && joined && joined.movement !== 'follow' && joined.movement !== 'retreat') joinRegiment(w, hero, joined);
      for (const r of w.regiments.filter(r => r.team === seat && indices.has(r.index) && !isRouting(r))) { r.formation = a.formation; updateRegimentGoals(w, r, { reform: true }); }
      return true;
    }
    case 'assign': {
      if (!selection(a.ids) || !index(a.index)) return false;
      const troops = w.units.filter(u => a.ids.includes(u.id) && u.team === seat && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && !inRoutingRegiment(w, u));
      if (!troops.length) return false;
      const occupied = w.units.some(u => u.team === seat && u.regiment === a.index && u.hp > 0 && isTroopDefinition(u.kind) && !troops.includes(u));
      const r = w.regiments.find(r => r.team === seat && r.index === a.index)!;
      const following = troops.every(u => u.order === 'follow') && (!occupied || r.movement === 'follow');
      for (const u of troops) { u.regiment = a.index; u.tactical = !following; if (!following && u.order === 'follow') u.order = 'move'; }
      if (!occupied) { r.anchor = { x: troops.reduce((s, u) => s + u.x, 0) / troops.length, z: troops.reduce((s, u) => s + u.z, 0) / troops.length }; r.goal = { ...r.anchor }; r.movement = following ? 'follow' : 'hold'; r.target = undefined; recordStandingOrder(w, r); }
      return true;
    }
    case 'escort': {
      if (!selection(a.ids) || !groups(a.regiments) || a.all !== undefined && typeof a.all !== 'boolean') return false;
      if (!w.units.some(u => u.team === seat && hasUnitFlag(u.kind, 'hero') && u.hp > 0)) return false;
      if (a.all) gatherArmy(w, seat);
      else { const indices = new Set([...(a.regiments ?? []), ...w.units.filter(u => a.ids.includes(u.id) && u.team === seat && isTroopDefinition(u.kind)).map(u => u.regiment)]); for (const n of indices) commandRegiment(w, seat, n, 'follow'); }
      return true;
    }
    case 'stopEscorts': {
      const hero = w.units.find(u => u.team === seat && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
      // A hero in a formation (#143) halts with its Regiment rather than being ordered alone, which would take it out.
      const led = hero && heroRegiment(w, hero);
      if (led) commandRegiment(w, seat, led.index, 'hold');
      else if (hero) command(w, new Set([hero.id]), 'hold', undefined, undefined, [], seat);
      for (const r of w.regiments.filter(r => r.team === seat && r.movement === 'follow')) commandRegiment(w, seat, r.index, 'hold'); return true;
    }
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
      if (a.field === 'autoTracking' || a.field === 'marchWithArmy') { if (typeof a.value !== 'boolean') return false; p[a.field] = a.value; }
      else if (a.field === 'combatStyle' && (a.value === 'melee' || a.value === 'ranged')) p.combatStyle = a.value;
      else if (a.field === 'escortLayout' && ['ring', 'vanguard', 'rearguard'].includes(a.value as string)) p.escortLayout = a.value as typeof p.escortLayout;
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
      if (!index(a.site, 4)) return false;
      return a.action === 'lock' ? setGateMode(w, a.site, 'locked', seat) : a.action === 'holdOpen' ? setGateMode(w, a.site, 'heldOpen', seat) : a.action === 'auto' ? setGateMode(w, a.site, 'auto', seat) : a.action === 'repair' ? repairGate(w, a.site, seat) : a.action === 'tower' && buildTower(w, a.site, seat);
    }
    case 'garrison': return index(a.site, 4) && Number.isSafeInteger(a.unit) && garrisonUnit(w, a.site, a.unit, seat);
    case 'dismount': { const u = w.units.find(u => u.id === a.unit && u.team === seat && u.hp > 0); if (!u) return false; leaveTower(w, u); return true; }
    case 'territoryRegiment': {
      if (!index(a.site, 4) || !index(a.index)) return false; const t = w.territories[a.site];
      if (!hasTerritoryPanel(w, a.site) || t.owner !== seat) return false; t.regiment = a.index; return true;
    }
    case 'pause': if (w.networked) return false; w.paused = !w.paused; return true;
    case 'rallyPoint': return setRallyPoint(w, seat, a.source, a.point);
    case 'gameSpeed': return setGameSpeed(w, a.speed);
    default: return false;
  }
}

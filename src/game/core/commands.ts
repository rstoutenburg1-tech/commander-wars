import type { Order, Point, Regiment, StandingOrder, Unit, World } from './types';
import { hasUnitFlag, isArmyUnit, isTroopDefinition } from '../units';
import { leaveTower } from '../structures';
import { centroid, formationMembers, heroRegiment, inRoutingRegiment, isRouting, isUnitTarget, joinRegiment, leaveRegiment, ledHero, troopFormationSlots, updateRegimentGoals } from '../combat';
import { heroJoinIndex } from './selection';
import { copyPoint } from './math';
import { clearRoute, projectWalkable } from './navigation';
import { slotGround } from './placement';
import { enemies, localPlayer } from './match';
import type { MovementGroup } from './types';

function clearMovementGroups(w: World, memberIds: ReadonlySet<number>) {
  const removed = new Set(w.movementGroups.filter(group => group.memberIds.some(id => memberIds.has(id))).map(group => group.id));
  if (!removed.size) return;
  for (const group of w.movementGroups) if (removed.has(group.id)) for (const id of group.memberIds) {
    const unit = w.units.find(candidate => candidate.id === id);
    if (unit) { unit.movementGroup = undefined; unit.marchProgress = undefined; clearRoute(unit); }
  }
  w.movementGroups = w.movementGroups.filter(group => !removed.has(group.id));
}

function createMovementGroup(w: World, troops: readonly Unit[], goal: Point) {
  if (troops.length < 2 || new Set(troops.map(unit => unit.regiment)).size < 2) return;
  const anchor = centroid([...troops]), facing = Math.atan2(goal.x - anchor.x, goal.z - anchor.z);
  const slots = troopFormationSlots('line', troops, facing, w.balance), slotData: Record<number, Point> = {};
  const id = Math.max(0, ...w.movementGroups.map(group => group.id)) + 1;
  for (const troop of troops) {
    const slot = slots.get(troop.id)!;
    slotData[troop.id] = copyPoint(slot);
    troop.movementGroup = id; troop.marchProgress = undefined; troop.navigationStuck = undefined;
    troop.goal = slotGround(w, { x: goal.x + slot.x, z: goal.z + slot.z }, troop);
    clearRoute(troop);
  }
  const group: MovementGroup = {
    id, team: troops[0].team, memberIds: troops.map(unit => unit.id), anchor: copyPoint(anchor), goal: copyPoint(goal), facing,
    slots: slotData, points: [], signature: '', navigationSignature: '',
  };
  w.movementGroups.push(group);
}

/** Optional shape of a move or advance order (#132): the heading the block ends up facing (radians, 0 along +z, as `Regiment.facing`) and its width in metres. */
export interface OrderShape { facing?: number; width?: number }
/** An order to a whole Regiment. A routing Regiment ignores it (#150): it runs until it rallies. */
export function commandRegiment(w: World, team: number, index: number, order: Order, point?: Point, target?: number, shape: OrderShape = {}) {
  if (isRouting(w.regiments.find(r => r.team === team && r.index === index))) return;
  orderRegiment(w, team, index, order, point, target, shape);
}
/** commandRegiment without the routing check: only the routing rule itself (combat/routing.ts) sends a rout and a rally this way. */
export function orderRegiment(w: World, team: number, index: number, order: Order, point?: Point, target?: number, shape: OrderShape = {}) {
  const r = w.regiments.find(r => r.team === team && r.index === index);
  if (!r) return;
  if (target !== undefined && !w.units.some(u => u.id === target && u.hp > 0 && enemies(w, team, u.team))) return;
  const troops = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroopDefinition(u.kind) && u.garrison === undefined);
  clearMovementGroups(w, new Set(troops.map(unit => unit.id)));
  if (troops.length) r.anchor = centroid(troops);
  r.march = undefined;
  r.movement = order;
  r.target = target;
  if (point) r.goal = projectWalkable(point, w.map, w.structures, w.units, troops[0]);
  if (order === 'hold') r.goal = { ...r.anchor };
  if (order === 'retreat') r.goal = { ...w.map.territories[team].rally };
  if (order !== 'hold' && order !== 'follow') r.facing = Math.atan2(r.goal.x - r.anchor.x, r.goal.z - r.anchor.z);
  // Facing and width only mean something for a march to a point; any other order (but Hold, which keeps the stance) goes back to the formation's own shape.
  if (order !== 'hold') {
    const marching = order === 'move' || order === 'advance';
    r.width = marching && shape.width !== undefined && Number.isFinite(shape.width) && shape.width > 0 ? shape.width : undefined;
    r.facingOrdered = marching && shape.facing !== undefined && Number.isFinite(shape.facing);
    if (r.facingOrdered) r.facing = Math.atan2(Math.sin(shape.facing!), Math.cos(shape.facing!));
  }
  // The joined hero (#143) takes the Regiment's orders with its soldiers; on Retreat or Follow it is let go (updateRegimentGoals).
  const hero = ledHero(w, r);
  for (const u of hero ? [...troops, hero] : troops) {
    u.tactical = false; u.order = order; u.target = target; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.navigationStuck = undefined; u.marchProgress = undefined; clearRoute(u);
    if (order === 'hold') u.goal = { x: u.x, z: u.z };
  }
  // The order before this one no longer says anything about the chase of a named target (#227); recordStandingOrder writes the new one.
  r.order = undefined;
  updateRegimentGoals(w, r);
  recordStandingOrder(w, r);
}
/**
 * The player's order is kept apart from what the Regiment is doing (ADR 0014, State): a new order writes
 * `Regiment.order`, clears the Behaviour (the standing order is the effective one again) and makes the Regiment decide on its next step with no commit time.
 */
export function recordStandingOrder(w: World, r: Regiment) {
  r.order = { movement: r.movement, goal: copyPoint(r.goal), target: r.target, facing: r.facing, width: r.width, facingOrdered: r.facingOrdered };
  r.behaviour = undefined; r.behaviourSince = undefined; r.redecide = true; delete r.pursuit;
}
/**
 * A Behaviour's effect (ADR 0014, "One path to the troops"): sets the Regiment's effective order, `movement`, `goal` and `target`, as an order does,
 * for the formed troops and the joined hero only. Unlike `orderRegiment` it leaves the standing order alone and does not take troops the player
 * detached back into the formation. The caller runs `updateRegimentGoals` (stepRegiments does, next).
 */
export function setEffectiveOrder(w: World, r: Regiment, order: Pick<StandingOrder, 'movement' | 'goal' | 'target' | 'facing' | 'width' | 'facingOrdered'>) {
  const members = formationMembers(w, r);
  clearMovementGroups(w, new Set(members.map(unit => unit.id)));
  const troops = members.filter(unit => isTroopDefinition(unit.kind));
  if (troops.length) r.anchor = centroid(troops);
  r.march = undefined;
  r.movement = order.movement;
  r.target = order.target;
  r.goal = order.movement === 'hold' ? { ...r.anchor } : copyPoint(order.goal);
  r.width = order.width;
  r.facingOrdered = order.facingOrdered;
  if (order.movement !== 'hold' && order.movement !== 'follow') r.facing = order.facingOrdered && order.facing !== undefined ? order.facing : Math.atan2(r.goal.x - r.anchor.x, r.goal.z - r.anchor.z);
  for (const u of members) {
    u.order = order.movement; u.target = order.target; u.navigationStuck = undefined; u.marchProgress = undefined; clearRoute(u);
    if (order.movement === 'hold') u.goal = { x: u.x, z: u.z };
  }
}
/** The hero ordered together with Regiments (#143): it joins one on a move, advance or attack, keeps its place on a Hold given with its own Regiment, and leaves otherwise. */
function placeHero(w: World, hero: Unit, team: number, order: Order, regiments: ReadonlySet<number>) {
  const current = heroRegiment(w, hero);
  const index = order === 'move' || order === 'advance' || order === 'attack' ? heroJoinIndex(w, team, hero, regiments)
    : order === 'hold' && current && regiments.has(current.index) ? current.index : undefined;
  const r = index === undefined ? undefined : w.regiments.find(r => r.team === team && r.index === index);
  if (r) joinRegiment(w, hero, r); else leaveRegiment(w, hero);
  return r !== undefined;
}
export function command(w: World, ids: Set<number>, order: Order, point?: Point, target?: number, regimentIndices: readonly number[] = [], team = localPlayer(w), shape: OrderShape = {}) {
  if (target !== undefined && !w.units.some(u => u.id === target && u.hp > 0 && enemies(w, team, u.team))) return;
  // Soldiers of a routing Regiment ignore orders (#150), even picked out one by one.
  const units = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isArmyUnit(u.kind) && !inRoutingRegiment(w, u));
  for (const u of units) leaveTower(w, u);
  clearMovementGroups(w, new Set(units.map(unit => unit.id)));
  const fullRegiments = new Set<number>(), ordered: number[] = [];
  // Number-key selections represent a regiment, including recruits born after
  // selection and empty groups whose future troops should inherit this order.
  for (const index of regimentIndices) { fullRegiments.add(index); ordered.push(index); }
  for (const index of new Set(units.filter(u => !hasUnitFlag(u.kind, 'hero')).map(u => u.regiment))) {
    const members = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroopDefinition(u.kind) && u.garrison === undefined);
    if (!fullRegiments.has(index) && members.every(u => ids.has(u.id))) { fullRegiments.add(index); ordered.push(index); }
  }
  // The hero joins (or leaves) before the Regiments are ordered, so the one it joins places it with its soldiers (#143).
  const hero = units.find(u => hasUnitFlag(u.kind, 'hero'));
  const joined = !!hero && placeHero(w, hero, team, order, fullRegiments);
  for (const index of ordered) commandRegiment(w, team, index, order, point, target, shape);
  const independent = units.filter(u => hasUnitFlag(u.kind, 'hero') ? !joined : !fullRegiments.has(u.regiment));
  const troops = independent.filter(u => isTroopDefinition(u.kind));
  const center = troops.length ? centroid(troops) : undefined;
  const facing = shape.facing !== undefined && Number.isFinite(shape.facing) && (order === 'move' || order === 'advance') ? shape.facing : point && center ? Math.atan2(point.x - center.x, point.z - center.z) : 0;
  const slots = new Map([...new Set(troops.map(u => w.regiments.find(r => r.team === u.team && r.index === u.regiment)?.formation ?? 'line'))]
    .map(formation => [formation, troopFormationSlots(formation, troops, facing, w.balance, order === 'move' || order === 'advance' ? shape.width : undefined)]));
  // A soldier sent alone at a troop or hero measures its chase from where that target stands now (#227), so that is its place.
  const named = target === undefined ? undefined : w.units.find(u => u.id === target);
  const place = order === 'attack' && named && isUnitTarget(named.kind) ? named : point;
  independent.forEach(u => {
    const hero = hasUnitFlag(u.kind, 'hero');
    if (!hero && fullRegiments.has(u.regiment)) return;
    u.tactical = true;
    u.order = order; u.target = target; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.navigationStuck = undefined; u.marchProgress = undefined; clearRoute(u);
    const aim = hero ? point : place;
    if (aim) {
      const r = w.regiments.find(r => r.team === u.team && r.index === u.regiment);
      const offset = hero ? { x: 0, z: 0 } : slots.get(r?.formation ?? 'line')!.get(u.id)!;
      u.goal = slotGround(w, { x: aim.x + offset.x, z: aim.z + offset.z }, u);
    }
    if (order === 'hold') u.goal = { x: u.x, z: u.z };
    if (order === 'retreat') u.goal = { ...w.map.territories[team].retreat };
  });
  if (order === 'move' && point) {
    const groupTroops = units.filter(unit => isTroopDefinition(unit.kind) && unit.garrison === undefined);
    if (groupTroops.length > 1 && new Set(groupTroops.map(unit => unit.regiment)).size > 1) {
      const goal = projectWalkable(point, w.map, w.structures, w.units, groupTroops[0]);
      createMovementGroup(w, groupTroops, goal);
    }
  }
}
/** Return detached soldiers to their regiment's current order and formation. */
export function rejoinRegiment(w: World, team: number, ids: ReadonlySet<number>) {
  const troops = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && u.tactical && !inRoutingRegiment(w, u));
  clearMovementGroups(w, new Set(troops.map(unit => unit.id)));
  for (const u of troops) {
    const r = w.regiments.find(r => r.team === team && r.index === u.regiment);
    if (!r) continue;
    u.tactical = false; u.order = r.movement; u.target = r.target; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; clearRoute(u);
  }
  for (const index of new Set(troops.map(u => u.regiment))) {
    const r = w.regiments.find(r => r.team === team && r.index === index);
    if (r) updateRegimentGoals(w, r, { reform: true });
  }
  return troops.length > 0;
}

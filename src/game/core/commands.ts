import type { Order, Point, Regiment, StandingOrder, Unit, World } from './types';
import { hasUnitFlag, isArmyUnit, isBuilderKind, isTroopDefinition } from '../units';
import { leaveTower } from '../structures';
import { centroid, clumpRadius, dealSpots, foeInReach, inRoutingRegiment, isRouting, isUnitTarget, looseSpots, regimentTroops, staysPut, updateRegimentGoals } from '../combat';
import { clearRoute, projectWalkable } from './navigation';
import { copyPoint, distance } from './math';
import { slotGround } from './placement';
import { enemies, localPlayer } from './match';
import { home } from './world';
import { rememberedUnit } from '../kingdom';

/** What a unit was doing ends with a new order: its enemies, its commitment and its way. A soldier told to advance or attack keeps the enemy he is striking (ADR 0017); call `foeInReach` before his target changes. */
function forgetOldOrder(u: Unit, foe?: Unit) {
  delete u.aim; delete u.breach; delete u.boarding; delete u.lastSeen; delete u.answered; delete u.kegTarget; delete u.kegSetting;
  u.autoTarget = undefined; u.commitment = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.navigationStuck = undefined; clearRoute(u);
  if (foe) u.autoTarget = foe.id;
}
const fightsOn = (order: Order) => order === 'advance' || order === 'attack';
/** The orders that send troops to a point; two in a row to the same point leave everybody the spot he has. */
const walks = (order: Order) => order === 'move' || order === 'advance' || order === 'retreat';
const SAME_POINT = 1;
/** Metres beyond his clump at which a man's spot is one a fight left him with, not one dealt to him. */
const STRAYED = 2;
/** A living enemy, or in Kingdom an enemy building the side remembers, which may be gone. */
const mayName = (w: World, team: number, target: number) => w.units.some(u => u.id === target && u.hp > 0 && enemies(w, team, u.team)) || !!w.kingdom && !!rememberedUnit(w, team, target);
/** An order to a whole Regiment. A routing Regiment ignores it (#150): it runs until it rallies. */
export function commandRegiment(w: World, team: number, index: number, order: Order, point?: Point, target?: number, stays?: (u: Unit) => boolean) {
  if (isRouting(w.regiments.find(r => r.team === team && r.index === index))) return;
  orderRegiment(w, team, index, order, point, target, stays);
}
/** commandRegiment without the routing check: only the routing rule itself (combat/routing.ts) sends a rout and a rally this way. */
export function orderRegiment(w: World, team: number, index: number, order: Order, point?: Point, target?: number, stays?: (u: Unit) => boolean) {
  const r = w.regiments.find(r => r.team === team && r.index === index);
  if (!r) return;
  const escort = order === 'follow' && !!w.kingdom && target !== undefined;
  if (target !== undefined && !escort && !mayName(w, team, target)) return;
  const troops = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroopDefinition(u.kind) && u.garrison === undefined && !stays?.(u));
  if (troops.length) r.anchor = centroid(troops);
  const before = { movement: r.movement, goal: r.goal }, settled = r.engagedSince !== undefined && staysPut(w, r);
  r.movement = order;
  r.target = target;
  if (point) r.goal = projectWalkable(point, w.map, w.structures, w.units, troops[0]);
  if (order === 'hold' || escort) r.goal = { ...r.anchor };
  if (order === 'retreat') r.goal = { ...home(w, team).rally };
  face(r);
  const sameWay = walks(order) && walks(before.movement) && distance(before.goal, r.goal) <= SAME_POINT && troops.every(u => u.spot && !u.tactical && !(settled && Math.hypot(u.spot.x, u.spot.z) > clumpRadius(w, troops) + STRAYED));
  for (const u of troops) { const foe = fightsOn(order) ? foeInReach(w, u) : undefined; u.tactical = false; u.order = order; u.target = target; forgetOldOrder(u, foe); }
  // An order to the place where they stand (a Stop) leaves everybody standing.
  if (order === 'hold' || walks(order) && distance(r.anchor, r.goal) <= SAME_POINT) holdSpots(r, troops);
  else if (!sameWay) dealSpots(w, r, troops);
  // The order before this one no longer says anything about the chase of a named target (#227); recordStandingOrder writes the new one.
  r.order = undefined;
  updateRegimentGoals(w, r);
  recordStandingOrder(w, r);
  // Walls may have kept the goal on this side of them: the point itself is remembered for when there is a way in.
  if (w.kingdom && point && (order === 'advance' || order === 'attack')) r.order!.aim = copyPoint(point);
}
/** The Regiment looks the way it goes; on the spot it keeps the way it looks. */
function face(r: Regiment) {
  if (r.movement !== 'hold' && r.movement !== 'follow' && distance(r.goal, r.anchor) > SAME_POINT) r.facing = Math.atan2(r.goal.x - r.anchor.x, r.goal.z - r.anchor.z);
}
/** Everybody stays where he stands. */
function holdSpots(r: Regiment, troops: readonly Unit[]) {
  for (const u of troops) { u.goal = { x: u.x, z: u.z }; u.spot = { x: u.x - r.goal.x, z: u.z - r.goal.z }; }
}
/**
 * The player's order is kept apart from what the Regiment is doing (ADR 0014, State): a new order writes
 * `Regiment.order`, clears the Behaviour (the standing order is the effective one again) and makes the Regiment decide on its next step with no commit time.
 */
export function recordStandingOrder(w: World, r: Regiment) {
  r.order = { movement: r.movement, goal: copyPoint(r.goal), target: r.target, facing: r.facing };
  r.behaviour = undefined; r.behaviourSince = undefined; r.redecide = true; delete r.pursuit;
}
/**
 * A Behaviour's effect (ADR 0014, "One path to the troops"): sets the Regiment's effective order, `movement`, `goal` and `target`, as an order does. Unlike `orderRegiment` it leaves the standing
 * order, the men's spots and the troops the player detached alone. The caller runs `updateRegimentGoals` (stepRegiments does, next).
 */
export function setEffectiveOrder(w: World, r: Regiment, order: { movement: Order; goal: Point; target?: number; facing?: number }) {
  const troops = regimentTroops(w, r);
  if (troops.length) r.anchor = centroid(troops);
  r.movement = order.movement;
  r.target = order.target;
  r.goal = order.movement === 'hold' ? { ...r.anchor } : copyPoint(order.goal);
  if (order.facing === undefined) face(r); else r.facing = order.facing;
  for (const u of troops) { u.order = order.movement; u.target = order.target; u.navigationStuck = undefined; clearRoute(u); }
  if (order.movement === 'hold') holdSpots(r, troops);
}
export function command(w: World, ids: Set<number>, order: Order, point?: Point, target?: number, regimentIndices: readonly number[] = [], team = localPlayer(w)) {
  if (target !== undefined && !mayName(w, team, target)) return;
  // Soldiers of a routing Regiment ignore orders (#150), even picked out one by one.
  const units = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isArmyUnit(u.kind) && !inRoutingRegiment(w, u));
  for (const u of units) leaveTower(w, u);
  const fullRegiments = new Set<number>(), ordered: number[] = [];
  // Number-key selections represent a regiment, including recruits born after
  // selection and empty groups whose future troops should inherit this order.
  for (const index of regimentIndices) { fullRegiments.add(index); ordered.push(index); }
  for (const index of new Set(units.filter(u => !hasUnitFlag(u.kind, 'hero')).map(u => u.regiment))) {
    const members = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroopDefinition(u.kind) && u.garrison === undefined);
    if (!fullRegiments.has(index) && members.every(u => ids.has(u.id))) { fullRegiments.add(index); ordered.push(index); }
  }
  for (const index of ordered) commandRegiment(w, team, index, order, point, target);
  const independent = units.filter(u => hasUnitFlag(u.kind, 'hero') || !fullRegiments.has(u.regiment));
  // A soldier sent alone at a troop or hero measures its chase from where that target stands now (#227), so that is its place.
  const named = target === undefined ? undefined : w.units.find(u => u.id === target);
  const place = order === 'attack' && named && isUnitTarget(named.kind) ? named : point;
  // All who walk to the same point share one clump round it: detached soldiers, the hero in its middle, and Regiments ordered together.
  const commanded = w.regiments.filter(r => r.team === team && ordered.includes(r.index) && !isRouting(r));
  const together = place && (order === 'move' || order === 'advance' || order === 'attack') ? [...independent, ...commanded.flatMap(r => regimentTroops(w, r))] : [];
  const staying = !!place && walks(order) && together.length > 0 && distance(centroid(together), place) <= SAME_POINT;
  const spots = looseSpots(w, together);
  if (!staying && independent.length + commanded.length > 1) for (const r of commanded) {
    for (const u of regimentTroops(w, r)) u.spot = spots.get(u.id)!;
    updateRegimentGoals(w, r);
  }
  orderBuilders(w, w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isBuilderKind(u.kind)), together, order, point);
  for (const u of independent) {
    const foe = fightsOn(order) ? foeInReach(w, u) : undefined;
    u.tactical = true; delete u.spot;
    u.order = order; u.target = target; forgetOldOrder(u, foe);
    const aim = hasUnitFlag(u.kind, 'hero') ? point : place;
    if (aim) { const spot = spots.get(u.id) ?? { x: 0, z: 0 }; u.goal = slotGround(w, { x: aim.x + spot.x, z: aim.z + spot.z }, u); }
    if (order === 'hold' || staying) u.goal = { x: u.x, z: u.z };
    if (order === 'retreat') u.goal = { ...home(w, team).retreat };
    const asked = order === 'retreat' ? u.goal : walks(order) || order === 'attack' ? aim : undefined, spot = order === 'retreat' ? undefined : spots.get(u.id);
    if (w.kingdom && asked && !staying) u.aim = { x: asked.x, z: asked.z, dx: spot?.x ?? 0, dz: spot?.z ?? 0, fight: order === 'advance' || order === 'attack' };
  }
}
/**
 * Builders take move and hold. Any other order walks them to its point, if it has one, and is otherwise ignored: they neither
 * fight nor follow. `others` are those who share the point with them.
 */
function orderBuilders(w: World, builders: readonly Unit[], others: readonly Unit[], order: Order, point: Point | undefined) {
  const moving = order !== 'hold';
  if (!builders.length || moving && !point) return;
  const spots = looseSpots(w, [...others, ...builders]);
  for (const u of builders) {
    const spot = spots.get(u.id)!;
    u.tactical = true; u.order = moving ? 'move' : 'hold'; u.target = undefined; forgetOldOrder(u); delete u.job; delete u.post; delete u.postAfter; delete u.plan; delete u.working; delete u.unpaid; delete u.jobProgress;
    u.goal = moving ? slotGround(w, { x: point!.x + spot.x, z: point!.z + spot.z }, u) : { x: u.x, z: u.z };
  }
}
/** Return detached soldiers to their regiment and its current order; each takes a free spot. */
export function rejoinRegiment(w: World, team: number, ids: ReadonlySet<number>) {
  const troops = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && u.tactical && !inRoutingRegiment(w, u));
  for (const u of troops) {
    const r = w.regiments.find(r => r.team === team && r.index === u.regiment);
    if (!r) continue;
    u.tactical = false; u.order = r.movement; u.target = r.target; delete u.spot; forgetOldOrder(u);
  }
  for (const index of new Set(troops.map(u => u.regiment))) {
    const r = w.regiments.find(r => r.team === team && r.index === index);
    if (r) updateRegimentGoals(w, r);
  }
  return troops.length > 0;
}

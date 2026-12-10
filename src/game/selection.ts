import { isTroop } from './config';
import type { Order, Point, Unit, World } from './types';
import { hasUnitFlag, isArmyUnit } from './unit-registry';

/** A unit of a group order: a whole regiment, or the loose individuals of a selection. */
export interface OrderGroup { regiment?: number; ids: number[]; center: Point }

const mean = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
});

/** Living, unmounted troops that make up regiment `index`. */
export function regimentMembers(w: World, team: number, index: number): Unit[] {
  return w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroop(u.kind) && u.garrison === undefined);
}

/**
 * Split a selection into whole regiments and loose individuals.
 * A regiment counts as whole when it was selected by number (or double-click),
 * or when every one of its living soldiers is selected.
 */
export function orderGroups(w: World, team: number, ids: ReadonlySet<number>, regiments: Iterable<number> = []): OrderGroup[] {
  const selected = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isArmyUnit(u.kind));
  const whole = new Set(regiments);
  for (const index of new Set(selected.filter(u => isTroop(u.kind) && u.garrison === undefined).map(u => u.regiment))) {
    if (regimentMembers(w, team, index).every(u => ids.has(u.id))) whole.add(index);
  }
  const groups: OrderGroup[] = [];
  for (const index of [...whole].sort((a, b) => a - b)) {
    const members = regimentMembers(w, team, index), r = w.regiments.find(r => r.team === team && r.index === index);
    if (!members.length && !r) continue;
    groups.push({ regiment: index, ids: members.map(u => u.id), center: members.length ? mean(members) : { ...r!.anchor } });
  }
  const loose = selected.filter(u => hasUnitFlag(u.kind, 'hero') || u.garrison !== undefined || !whole.has(u.regiment));
  if (loose.length) groups.push({ ids: loose.map(u => u.id), center: mean(loose) });
  return groups;
}

/**
 * Destination for each group so a mixed selection keeps its relative layout
 * around the clicked point. Offsets longer than `maxSpread` are shortened, so
 * groups from opposite ends of the map still converge on the click.
 */
export function groupDestinations(groups: readonly OrderGroup[], point: Point, maxSpread = 24): Point[] {
  if (groups.length < 2) return groups.map(() => ({ ...point }));
  const weights = groups.map(g => Math.max(1, g.ids.length)), total = weights.reduce((a, b) => a + b, 0);
  const center = {
    x: groups.reduce((sum, g, i) => sum + g.center.x * weights[i], 0) / total,
    z: groups.reduce((sum, g, i) => sum + g.center.z * weights[i], 0) / total,
  };
  return groups.map(g => {
    let dx = g.center.x - center.x, dz = g.center.z - center.z;
    const length = Math.hypot(dx, dz);
    if (length > maxSpread) { dx *= maxSpread / length; dz *= maxSpread / length; }
    return { x: point.x + dx, z: point.z + dz };
  });
}

export interface OrderRequest {
  order: Order;
  clickPoint?: Point;
  /** Preserve target coordinates in the action while placing feedback at the actual click. */
  actionPoint?: Point;
  target?: number;
  groups: readonly OrderGroup[];
  ids: readonly number[];
  regiments: readonly number[];
}
export interface PlannedOrderAction { type: 'order'; ids: number[]; regiments?: number[]; order: Order; point?: Point; target?: number }
export interface OrderPlan { actions: PlannedOrderAction[]; marker?: { order: Order; point: Point } }

/** Build the orders sent for one command and its one click-point Order Marker placement. */
export function planOrderRequest(request: OrderRequest): OrderPlan {
  const { order, clickPoint, actionPoint = clickPoint, target, groups, ids, regiments } = request;
  if (!groups.length) return { actions: [] };
  const marker = clickPoint ? { order, point: { ...clickPoint } } : undefined;
  if (!clickPoint || target !== undefined || groups.length === 1) {
    return { actions: [{ type: 'order', ids: [...ids], order, point: actionPoint ? { x: actionPoint.x, z: actionPoint.z } : undefined, target, regiments: [...regiments] }], marker };
  }
  const destinations = groupDestinations(groups, clickPoint);
  return {
    actions: groups.map((group, i) => ({ type: 'order', ids: [...group.ids], order, point: destinations[i], regiments: group.regiment === undefined ? [] : [group.regiment] })),
    marker,
  };
}

/** Units of `kind` belonging to `team` whose screen position lies inside `rect`. */
export function unitsInRect(units: readonly Unit[], team: number, rect: { left: number; top: number; right: number; bottom: number }, screen: (u: Unit) => { x: number; y: number }, kind?: Unit['kind']) {
  return units.filter(u => {
    if (u.team !== team || u.hp <= 0 || !isArmyUnit(u.kind) || kind && u.kind !== kind) return false;
    const p = screen(u);
    return p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;
  });
}

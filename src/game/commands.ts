import type { Order, Point, World } from './types';
import { isTroop } from './config';
import { leaveTower } from './gates';
import { centroid, troopFormationSlots, updateRegimentGoals } from './regiment-movement';
import { clearRoute, projectWalkable } from './navigation';
import { enemies, localPlayer } from './match';
import { hasUnitFlag, isArmyUnit } from './unit-registry';
export function commandRegiment(w: World, team: number, index: number, order: Order, point?: Point, target?: number) {
  const r = w.regiments.find(r => r.team === team && r.index === index);
  if (!r) return;
  if (target !== undefined && !w.units.some(u => u.id === target && u.hp > 0 && enemies(w, team, u.team))) return;
  const troops = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroop(u.kind) && u.garrison === undefined);
  if (troops.length) r.anchor = centroid(troops);
  r.movement = order;
  r.target = target;
  if (point) r.goal = projectWalkable(point);
  if (order === 'hold') r.goal = { ...r.anchor };
  if (order === 'retreat') { const base = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'keep')); if (base) r.goal = { x: base.x * 0.8, z: base.z * 0.8 }; }
  if (order !== 'hold' && order !== 'follow') r.facing = Math.atan2(r.goal.x - r.anchor.x, r.goal.z - r.anchor.z);
  for (const u of troops) {
    u.tactical = false; u.order = order; u.target = target; u.autoTarget = undefined; clearRoute(u);
    if (order === 'hold') u.goal = { x: u.x, z: u.z };
  }
  updateRegimentGoals(w, r);
}
export function command(w: World, ids: Set<number>, order: Order, point?: Point, target?: number, regimentIndices: readonly number[] = [], team = localPlayer(w)) {
  if (target !== undefined && !w.units.some(u => u.id === target && u.hp > 0 && enemies(w, team, u.team))) return;
  const units = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isArmyUnit(u.kind));
  for (const u of units) leaveTower(w, u);
  const fullRegiments = new Set<number>();
  // Number-key selections represent a regiment, including recruits born after
  // selection and empty groups whose future troops should inherit this order.
  for (const index of regimentIndices) { fullRegiments.add(index); commandRegiment(w, team, index, order, point, target); }
  for (const index of new Set(units.filter(u => !hasUnitFlag(u.kind, 'hero')).map(u => u.regiment))) {
    const members = w.units.filter(u => u.hp > 0 && u.team === team && u.regiment === index && isTroop(u.kind) && u.garrison === undefined);
    if (!fullRegiments.has(index) && members.every(u => ids.has(u.id))) { fullRegiments.add(index); commandRegiment(w, team, index, order, point, target); }
  }
  const independent = units.filter(u => hasUnitFlag(u.kind, 'hero') || !fullRegiments.has(u.regiment));
  const troops = independent.filter(u => isTroop(u.kind));
  const center = troops.length ? centroid(troops) : undefined;
  const facing = point && center ? Math.atan2(point.x - center.x, point.z - center.z) : 0;
  const slots = new Map([...new Set(troops.map(u => w.regiments.find(r => r.team === u.team && r.index === u.regiment)?.formation ?? 'line'))]
    .map(formation => [formation, troopFormationSlots(formation, troops, facing, w.balance)]));
  independent.forEach(u => {
    const hero = hasUnitFlag(u.kind, 'hero');
    if (!hero && fullRegiments.has(u.regiment)) return;
    u.tactical = true;
    u.order = order; u.target = target; u.autoTarget = undefined; clearRoute(u);
    if (point) {
      const r = w.regiments.find(r => r.team === u.team && r.index === u.regiment);
      const offset = hero ? { x: 0, z: 0 } : slots.get(r?.formation ?? 'line')!.get(u.id)!;
      u.goal = projectWalkable({ x: point.x + offset.x, z: point.z + offset.z });
    }
    if (order === 'hold') u.goal = { x: u.x, z: u.z };
    if (order === 'retreat') { const base = w.units.find(b => b.team === team && hasUnitFlag(b.kind, 'keep')); if (base) u.goal = { x: base.x * 0.85, z: base.z * 0.85 }; }
  });
}
/** Return detached soldiers to their regiment's current order and formation. */
export function rejoinRegiment(w: World, team: number, ids: ReadonlySet<number>) {
  const troops = w.units.filter(u => ids.has(u.id) && u.team === team && u.hp > 0 && isTroop(u.kind) && u.garrison === undefined && u.tactical);
  for (const u of troops) {
    const r = w.regiments.find(r => r.team === team && r.index === u.regiment);
    if (!r) continue;
    u.tactical = false; u.order = r.movement; u.target = r.target; u.autoTarget = undefined; clearRoute(u);
  }
  for (const index of new Set(troops.map(u => u.regiment))) {
    const r = w.regiments.find(r => r.team === team && r.index === index);
    if (r) updateRegimentGoals(w, r, { reform: true });
  }
  return troops.length > 0;
}

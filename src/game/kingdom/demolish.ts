import type { ActionRefusal, Unit, World } from '../core';
import { leaveTower } from '../structures';
import { hasUnitFlag, isStructureUnit } from '../units';
import { kingdomRefusal } from './build';
import { refundQueue } from './training';
import { noteRemoved } from './sight';

/** Taking a building away at once: cancelled, demolished or replaced by a Gate (ADR 0016). */

/** The Unit goes, with its Gate entry and the builders' jobs on it; those in a Tower come out. */
export function removeBuilding(w: World, building: Unit) {
  for (const unit of w.units) if (unit.garrison === building.id) leaveTower(w, unit);
  building.hp = 0;
  noteRemoved(w, building);
  w.units.splice(w.units.indexOf(building), 1);
  w.gates = w.gates.filter(g => g.id !== building.id);
  for (const unit of w.units) if (unit.job === building.id) { delete unit.job; delete unit.working; delete unit.jobProgress; }
}

function assess(w: World, seat: number, id: unknown): Unit | ActionRefusal {
  if (!w.kingdom) return kingdomRefusal('not-kingdom');
  const building = w.units.find(u => u.id === id && u.team === seat && u.hp > 0 && isStructureUnit(u.kind));
  if (!building) return kingdomRefusal('not-yours');
  if (hasUnitFlag(building.kind, 'keep')) return kingdomRefusal('keep');
  return building.build ? kingdomRefusal('unfinished') : building;
}

export function demolishRefusal(w: World, seat: number, id: unknown): ActionRefusal | null {
  const found = assess(w, seat, id);
  return 'reason' in found ? found : null;
}

/** The owner takes down one of his finished buildings, for nothing back but what it had queued, so that nobody can wall himself in. */
export function demolish(w: World, seat: number, id: unknown): boolean {
  const found = assess(w, seat, id);
  if ('reason' in found) return false;
  refundQueue(w, found);
  removeBuilding(w, found);
  return true;
}

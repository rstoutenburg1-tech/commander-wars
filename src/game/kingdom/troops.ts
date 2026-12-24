import type { World } from '../core';
import { hasUnitFlag } from '../units';
import { isFinished, kingdomBuildings } from './buildings';

/**
 * The most troops a seat may have (ADR 0016). Kingdom: none without a finished Keep, then the Keep's share and one for each finished
 * Farm, up to the Balance maximum. Losing a Farm lowers it and kills nobody. Classic: the army cap.
 */
export function troopCap(w: World, team: number): number {
  if (!w.kingdom) return w.balance.rules.armyCap;
  const rules = w.balance.kingdom.troops, farms = new Set<string>(kingdomBuildings().filter(building => building.raisesCap).map(building => building.kind));
  let keep = false, raised = 0;
  for (const u of w.units) {
    if (u.team !== team || u.hp <= 0 || !isFinished(u)) continue;
    if (hasUnitFlag(u.kind, 'keep')) keep = true; else if (farms.has(u.kind)) raised++;
  }
  return keep ? Math.min(rules.max, rules.keep + rules.farm * raised) : 0;
}

/** The most units one action may name. Kingdom: room for the highest troop cap (a seat can hold more than its cap after losing a Farm), the hero and every builder. */
export const selectionLimit = (w: World) => w.kingdom ? w.balance.kingdom.troops.max + 1 + w.balance.kingdom.troops.builders : w.balance.rules.armyCap + 1;

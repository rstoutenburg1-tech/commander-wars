import { type Unit, type World } from '../core';
import { isBuilderKind, isStructureUnit, isTroopDefinition, unitDefinition } from '../units';
import { isFinished, kingdomBuildings } from './buildings';
import { branchName, buildingNeeds, eliteTrait } from './cards';
import { defenceRepairPrice } from './defences';
import { seatBranch } from './levels';
import { troopCap } from './troops';
import { plannedKind } from './plan';
import { jobOf } from './work';
import { isIdle } from './workers';

/** What the HUD says of a Kingdom seat's builders, troops and selected builder or building. Pure reads. */

const living = (w: World, seat: number) => w.units.filter(u => u.team === seat && u.hp > 0);

export interface SeatInfo {
  builders: { total: number; idle: number; limit: number; idleIds: number[] };
  troops: { have: number; cap: number };
}
export function seatInfo(w: World, seat: number): SeatInfo {
  const own = living(w, seat), builders = own.filter(u => isBuilderKind(u.kind));
  const idleIds = builders.filter(u => isIdle(w, u)).map(u => u.id);
  return {
    builders: { total: builders.length, idle: idleIds.length, limit: w.balance.kingdom.troops.builders, idleIds },
    troops: { have: own.filter(u => isTroopDefinition(u.kind)).length, cap: troopCap(w) },
  };
}

export interface KingdomUnitInfo {
  /** A troop that is elite (ADR 0018), with its trait in words. */
  elite?: { trait: string };
  /** A building that has levels: its level (ADR 0018). */
  level?: number;
  /** A building that has levels: its owner's Branch of the type, once chosen; `fixed` when it is for the match. */
  branch?: { id: string; name: string; fixed?: true };
  /** A builder's job; absent when he has none. `look`: on his way to see the ground of a planned building; `id` is then his own, and `cancelBuild` with it ends the plan. `work`: his post at a mine, quarry, mill or Farm, there or on his way. */
  job?: { id: number; name: string; task: 'build' | 'repair' | 'look' | 'work' };
  /** A building: what it needs, its state, the builders given to it, and the seconds left at the pace of those now at work. */
  building?: { state: 'building' | 'damaged' | 'ready'; needs: string[]; workers: number; secondsLeft?: number };
}
export function kingdomUnitInfo(w: World, unit: Unit): KingdomUnitInfo {
  if (!w.kingdom) return {};
  if (isBuilderKind(unit.kind)) {
    if (unit.plan) return { job: { id: unit.id, name: unitDefinition(plannedKind(unit.plan)).hud.name, task: 'look' } };
    const post = unit.post === undefined ? undefined : w.units.find(u => u.id === unit.post && u.hp > 0);
    if (post) return { job: { id: post.id, name: unitDefinition(post.kind).hud.name, task: 'work' } };
    const on = jobOf(w, unit);
    return on ? { job: { id: on.id, name: unitDefinition(on.kind).hud.name, task: on.build ? 'build' : 'repair' } } : {};
  }
  if (unit.elite) return { elite: { trait: eliteTrait(unit.kind) } };
  if (!isStructureUnit(unit.kind)) return {};
  const definition = kingdomBuildings().find(entry => entry.kind === unit.kind);
  const workers = w.units.filter(u => u.hp > 0 && isBuilderKind(u.kind) && u.job === unit.id);
  const rates = w.balance.kingdom.work.rates;
  const pace = workers.filter(u => u.working).reduce((sum, _u, n) => sum + (rates[n] ?? 0), 0);
  const work = !isFinished(unit) ? unit.build!.need - unit.build!.done : unit.hp < unit.maxHp
    ? (definition ? w.balance.kingdom.buildings[definition.id as keyof World['balance']['kingdom']['buildings']].work : defenceRepairPrice(w, unit)?.work ?? 0) * (unit.maxHp - unit.hp) / unit.maxHp : 0;
  const chosen = definition?.levels ? seatBranch(w, unit.team, definition.id) : undefined;
  return { ...unit.level !== undefined && { level: unit.level }, ...chosen && { branch: { id: chosen.branch, name: branchName(chosen.branch), ...chosen.fixed && { fixed: true as const } } }, building: {
    state: !isFinished(unit) ? 'building' : unit.hp < unit.maxHp ? 'damaged' : 'ready',
    needs: definition ? buildingNeeds(definition) : ['a finished Keep'],
    workers: workers.length,
    ...pace > 0 && work > 0 && { secondsLeft: Math.ceil(work / pace - 1e-6) },
  } };
}

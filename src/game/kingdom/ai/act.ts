import { send } from '../../ai';
import { actionRefusal, type GameAction, type Player, type Unit, type World } from '../../core';
import { hasUnitFlag, isBuilderKind } from '../../units';
import { isFinished } from '../buildings';
import { isDefenceRole } from '../defences';
import { makesFood } from '../food';
import type { Foes } from './foes';
import { FREE, type KingdomAiState, type Price } from './state';

/** What the parts of a think share: the seat's own things as they stand, and the one way it acts, `applyAction`'s checks and all. */
export interface Think {
  w: World;
  p: Player;
  state: KingdomAiState;
  /** The seat's own living Units, as they were when the think began. */
  own: Unit[];
  /** Stock nothing but the thing it is kept for may touch: the price of the Lumber Mill while there is none. */
  floor: Price;
  /** How many costly site checks this think has left. */
  checks?: number;
  /** How many exact tests of the ground, for candidate sites, it has left. */
  ground?: number;
  /** What it knows of its enemies, once asked for (foes.ts). */
  foes?: Foes;
  /** Troops have been given an order, which places every man: the list waits for the next think. */
  ordered?: true;
}

/** Own builders on their way to look at the ground for a wall, Gate or Tower. */
export const lookingForDefence = (t: Think) => t.own.some(u => u.plan && (u.plan.from || isDefenceRole(u.plan.building)));
export const builders = (t: Think) => t.own.filter(u => u.hp > 0 && isBuilderKind(u.kind));
/** His Keep, finished or not. */
export const keepOf = (t: Think) => t.own.find(u => u.hp > 0 && hasUnitFlag(u.kind, 'keep'));
export const finishedKeep = (t: Think) => t.own.find(u => u.hp > 0 && isFinished(u) && hasUnitFlag(u.kind, 'keep'));

/** His living hero. */
export const heroOf = (t: Think) => t.own.find(u => u.hp > 0 && hasUnitFlag(u.kind, 'hero'));

/** A builder with nothing to do, or only repairing something that is not the Keep; when every builder has a post, those with one, but not on a Farm while there are others. */
export function freeBuilders(t: Think): Unit[] {
  const units = new Map(t.w.units.map(u => [u.id, u]));
  const all = builders(t), posted = all.every(u => u.post !== undefined);
  const farmer = (u: Unit) => makesFood(units.get(u.post!)?.kind ?? ''), sparable = posted && !all.every(farmer);
  return all.filter(u => {
    if (u.plan || u.post !== undefined && (!posted || sparable && farmer(u))) return false;
    const job = u.job === undefined ? undefined : units.get(u.job);
    return !job || job.hp <= 0 || !job.build && (job.hp >= job.maxHp || !hasUnitFlag(job.kind, 'keep'));
  });
}

const covers = (stock: number, price: number, floor: number) => !price || stock >= price + floor;
export const canPay = (p: Player, price: Price, floor: Price = FREE) => covers(p.gold, price.gold, floor.gold) && covers(p.wood, price.wood, floor.wood) && covers(p.ore, price.ore, floor.ore);

/** Sends an action whose refusal is part of the search for a place: nothing if it was taken, else the reason. The rules check it but once when they take it. */
export function attempt(t: Think, action: GameAction): string | undefined {
  if (send(t.w, t.p, action)) { delete t.state.refused; return undefined; }
  return actionRefusal(t.w, t.p.id, action)?.reason ?? 'refused';
}

/**
 * Sends the action if the rules would take it; otherwise remembers why not. `checked` says the caller has just asked for its refusal
 * (or did at the last think): the rules check it again themselves, and on a large Map that check is not cheap.
 */
export function act(t: Think, action: GameAction, checked = false): boolean {
  let reason = checked ? undefined : actionRefusal(t.w, t.p.id, action)?.reason;
  if (!reason && send(t.w, t.p, action)) { delete t.state.refused; return true; }
  if (checked) reason = actionRefusal(t.w, t.p.id, action)?.reason;
  const key = `${action.type}:${reason ?? 'refused'}`, count = t.state.refused?.key === key ? t.state.refused.count + 1 : 1;
  t.state.refused = { key, count };
  t.state.worstRefused = Math.max(t.state.worstRefused, count);
  return false;
}

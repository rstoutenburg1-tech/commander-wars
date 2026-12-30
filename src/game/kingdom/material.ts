import { enemies, type ActionRefusal, type Unit, type World } from '../core';
import { hasUnitFlag, isArmyUnit, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isTroopDefinition, isWorkerKind, unitDefinition } from '../units';
import { isDefence, type Material } from './defences';
import { orderTarget } from './knowledge';

/** What breaks a defence (ADR 0016): a wall piece or Tower only a Catapult; a timber Gate a Catapult, a Ram, or slowly soldiers with a melee weapon and the hero; a stone Gate a Ram or a Catapult. Arrows and shot do nothing to any. A Ram strikes Gates only. */

const fightsHandToHand = (kind: string) => hasUnitFlag(kind, 'hero') || isTroopDefinition(kind) && !isRangedTroopDefinition(kind) && !isSiegeEngine(kind);

/** The share of its strength `attacker` has against `victim` because of what the victim is: 1 for everything but a Kingdom wall, Gate or Tower, and a Ram on any Structure. */
export function materialFactor(w: World, attacker: Pick<Unit, 'kind'>, victim: Pick<Unit, 'kind' | 'forced'>): number {
  if (!w.kingdom) return 1;
  // There is nothing left to break of a forced Gate.
  if (victim.forced) return 0;
  if (hasUnitFlag(attacker.kind, 'ram') && isStructureUnit(victim.kind) && !hasUnitFlag(victim.kind, 'gate')) return 0;
  if (!isDefence(victim)) return 1;
  const { material } = unitDefinition(victim.kind);
  if (!material || isSiegeEngine(attacker.kind)) return 1;
  return material === 'timber' && hasUnitFlag(victim.kind, 'gate') && fightsHandToHand(attacker.kind) ? w.balance.kingdom.siege.timberMelee : 0;
}
export const canHurt = (w: World, attacker: Pick<Unit, 'kind'>, victim: Pick<Unit, 'kind' | 'forced'>) => materialFactor(w, attacker, victim) > 0;

/** A troop, hero, Builder, Cart or Caravan that stands on the ground: what a Kingdom Catapult never aims at. One on a Tower or gatehouse is not. */
export const onGround = (u: Pick<Unit, 'kind' | 'garrison'>) => u.garrison === undefined && (isArmyUnit(u.kind) || isWorkerKind(u.kind));

const NEEDS_AT_GATE: Record<Material, string> = {
  timber: 'Arrows and shot do nothing to a Gate: send soldiers who fight hand to hand, a Ram or a Catapult',
  stone: 'Only a Ram or a Catapult can break a stone Gate',
};
const needs = (kind: string) => hasUnitFlag(kind, 'gate') ? NEEDS_AT_GATE[unitDefinition(kind).material!] : 'Only a Catapult can break walls and Towers';
/** An Attack order that names Rams alone on an enemy that is no Gate, siege engines with a Catapult on an enemy on the ground, or one on a wall, Gate or Tower that none of those it names can hurt. */
export function siegeRefusal(w: World, seat: number, a: { order?: unknown; ids?: unknown; regiments?: unknown; target?: unknown }): ActionRefusal | null {
  if (!w.kingdom || a.order !== 'attack' || a.target === undefined) return null;
  // What the seat does not know of is answered as if it were not there.
  const target = orderTarget(w, seat, a.target);
  if (!target) return null;
  if (target.forced && enemies(w, seat, target.team)) return { reason: 'forced-open', message: 'That Gate is already forced open' };
  const ids = Array.isArray(a.ids) ? a.ids : [], regiments = Array.isArray(a.regiments) ? a.regiments : [];
  const units = w.units.filter(u => u.team === seat && u.hp > 0 && isArmyUnit(u.kind) && (ids.includes(u.id) || isTroopDefinition(u.kind) && u.garrison === undefined && regiments.includes(u.regiment)));
  if (units.length && units.every(u => hasUnitFlag(u.kind, 'ram')) && !hasUnitFlag(target.kind, 'gate') && enemies(w, seat, target.team)) return { reason: 'gates-only', message: 'A Ram can only strike Gates' };
  if (onGround(target) && units.some(u => hasUnitFlag(u.kind, 'artillery')) && units.every(u => isSiegeEngine(u.kind)) && enemies(w, seat, target.team))
    return { reason: 'no-ground-targets', message: 'A Catapult cannot aim at troops on the ground: order it at a building, a wall or a Tower' };
  return isDefence(target) && units.length && !units.some(u => canHurt(w, u, target)) ? { reason: 'needs-siege', message: needs(target.kind) } : null;
}

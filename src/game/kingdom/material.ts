import type { ActionRefusal, Unit, World } from '../core';
import { hasUnitFlag, isArmyUnit, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isTroopDefinition, unitDefinition } from '../units';
import { buildingWear } from './long-war';
import { isDefence, type Material } from './defences';
import { orderTarget } from './knowledge';

/** What breaks timber and stone (ADR 0016): siege engines break both, soldiers with a melee weapon and the hero cut timber slowly, arrows and shot do nothing to either. */

const fightsHandToHand = (kind: string) => hasUnitFlag(kind, 'hero') || isTroopDefinition(kind) && !isRangedTroopDefinition(kind) && !isSiegeEngine(kind);

/** The share of its strength `attacker` has against `victim` because of what the victim is made of, 1 for everything but a Kingdom wall, Gate or Tower, and because of how worn the buildings are in a long war. */
export function materialFactor(w: World, attacker: Pick<Unit, 'kind'>, victim: Pick<Unit, 'kind'>): number {
  if (!w.kingdom || !isStructureUnit(victim.kind)) return 1;
  const worn = buildingWear(w);
  if (!isDefence(victim)) return worn;
  const { material } = unitDefinition(victim.kind);
  if (!material || isSiegeEngine(attacker.kind)) return worn;
  return material === 'timber' && fightsHandToHand(attacker.kind) ? w.balance.kingdom.siege.timberMelee * worn : 0;
}
export const canHurt = (w: World, attacker: Pick<Unit, 'kind'>, victim: Pick<Unit, 'kind'>) => materialFactor(w, attacker, victim) > 0;

const NEEDS: Record<Material, string> = {
  timber: 'Arrows and shot do nothing to timber: send soldiers who fight hand to hand, or siege engines',
  stone: 'Only siege engines can break stone',
};
/** An Attack order on a wall, Gate or Tower that none of those it names can hurt. */
export function siegeRefusal(w: World, seat: number, a: { order?: unknown; ids?: unknown; regiments?: unknown; target?: unknown }): ActionRefusal | null {
  if (!w.kingdom || a.order !== 'attack' || a.target === undefined) return null;
  // What the seat does not know of is answered as if it were not there.
  const target = orderTarget(w, seat, a.target);
  if (!target || !isDefence(target)) return null;
  const ids = Array.isArray(a.ids) ? a.ids : [], regiments = Array.isArray(a.regiments) ? a.regiments : [];
  const units = w.units.filter(u => u.team === seat && u.hp > 0 && isArmyUnit(u.kind) && (ids.includes(u.id) || isTroopDefinition(u.kind) && u.garrison === undefined && regiments.includes(u.regiment)));
  return units.length && !units.some(u => canHurt(w, u, target)) ? { reason: 'needs-siege', message: NEEDS[unitDefinition(target.kind).material!] } : null;
}

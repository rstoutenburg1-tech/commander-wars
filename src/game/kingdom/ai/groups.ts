import { distance, home, type GameAction, type Point, type Unit } from '../../core';
import { isRouting } from '../../combat';
import { isRangedTroopDefinition, isSiegeEngine, isTroopDefinition } from '../../units';
import { kingdomBuildings } from '../buildings';
import { act, heroOf, type Think } from './act';
import { bodyOf } from './foes';

/**
 * Who is where: the Regiments the troop buildings fill are the troops at home; an attack and a party get Regiments of their own, so
 * that a recruit never walks after an army that has left.
 */
export const ATTACK = { melee: 5, ranged: 6, siege: 7 } as const;
export const PARTY = 8;
const ARMY: readonly number[] = Object.values(ATTACK);

/** The Regiment a troop of this kind joins at home. */
const homeRegiment = (kind: string) => kingdomBuildings().find(b => b.trains?.some(entry => entry.kind === kind))?.regiment ?? 0;
const attackRegiment = (kind: string) => isSiegeEngine(kind) ? ATTACK.siege : isRangedTroopDefinition(kind) ? ATTACK.ranged : ATTACK.melee;

const troops = (t: Think, belongs: (u: Unit) => boolean) => t.own.filter(u => u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && belongs(u));
export const homeMen = (t: Think) => troops(t, u => u.regiment < ATTACK.melee);
export const armyMen = (t: Think) => troops(t, u => ARMY.includes(u.regiment));
export const partyMen = (t: Think) => troops(t, u => u.regiment === PARTY);
export const routs = (t: Think, index: number) => isRouting(t.w.regiments.find(r => r.team === t.p.id && r.index === index));
/** Those who take an order now. */
export const steady = (t: Think, men: readonly Unit[]) => men.filter(u => !routs(t, u.regiment));

/** One order for all of them, whole Regiments by their number; false when nobody could take it. */
export function orderMen(t: Think, men: readonly Unit[], hero: Unit | undefined, order: 'move' | 'advance' | 'attack' | 'retreat' | 'follow', point: Point, target?: number): boolean {
  const regiments = [...new Set(steady(t, men).map(u => u.regiment))].sort((a, b) => a - b);
  if (!regiments.length && !hero) return false;
  const action: GameAction = { type: 'order', ids: hero ? [hero.id] : [], regiments, order, point: { x: point.x, z: point.z }, ...target !== undefined && { target } };
  t.ordered = true;
  return act(t, action);
}

function assign(t: Think, men: readonly Unit[], indexOf: (kind: string) => number) {
  const groups = new Map<number, number[]>();
  for (const u of steady(t, men)) { const index = indexOf(u.kind); if (!routs(t, index)) groups.set(index, [...groups.get(index) ?? [], u.id]); }
  for (const [index, ids] of [...groups].sort((a, b) => a[0] - b[0])) {
    act(t, { type: 'assign', ids, index });
    for (const u of men) if (ids.includes(u.id) && u.regiment !== index) return;
  }
}
export const intoArmy = (t: Think, men: readonly Unit[]) => assign(t, men, attackRegiment);
export const intoParty = (t: Think, men: readonly Unit[]) => assign(t, men, () => PARTY);

/** Men of an army or a party that has no task any more belong to the town again; those far off walk home first. */
export function bringHome(t: Think, men: readonly Unit[]) {
  if (!steady(t, men).length) return;
  const at = home(t.w, t.p.id), rules = t.w.balance.kingdom.ai.war, back = men.filter(u => distance(u, at.rally) <= rules.backWithin);
  if (back.length) { assign(t, back, homeRegiment); orderMen(t, back, undefined, 'move', at.rally); }
  const away = men.filter(u => !back.includes(u));
  if (away.some(u => distance(u.goal, at.rally) > rules.backWithin)) orderMen(t, away, undefined, 'move', at.rally);
}

/** All of them belong to the town again, wherever they are, and walk home. */
export function handOver(t: Think, men: readonly Unit[]) {
  assign(t, men, homeRegiment);
  orderMen(t, men, undefined, 'move', home(t.w, t.p.id).rally);
}

/** The hero, while he may be sent anywhere. */
export const freeHero = (t: Think) => t.state.resting || t.state.party?.hero ? undefined : heroOf(t);
/** The hero when he is with the army that is out; one who has come back to life at home does not walk after it alone. */
export function armyHero(t: Think): Unit | undefined {
  const { phase } = t.state.war, hero = freeHero(t), rules = t.w.balance.kingdom.ai.war;
  if (!hero || phase === 'home' || phase === 'plan') return undefined;
  const men = armyMen(t);
  return !men.length || distance(hero, bodyOf(men, rules.body).at) <= rules.heroNear ? hero : undefined;
}

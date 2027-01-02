import { distance, home, type GameAction, type Point, type Unit, type World } from '../../core';
import { isRangedTroopDefinition, isSiegeEngine, isTroopDefinition } from '../../units';
import { kingdomBuildings } from '../buildings';
import { branchesOf } from '../levels';
import { act, heroOf, type Think } from './act';
import { bodyOf } from './foes';

/**
 * Who is where: the Regiments the troop buildings fill are the troops at home; an attack and a party get Regiments of their own, so
 * that a recruit never walks after an army that has left.
 */
export const ATTACK = { melee: 5, ranged: 6, siege: 7 } as const;
export const PARTY = 8;
const ARMY: readonly number[] = Object.values(ATTACK);

/** The Regiment a troop of this kind joins at home: that of the building that trains it, itself or by one of its Branches. */
const homeRegiment = (w: World) => (kind: string) => kingdomBuildings().find(b => b.trains?.some(entry => entry.kind === kind) ||
  Object.values(branchesOf(w, b.id)).some(branch => branch.kind === kind))?.regiment ?? 0;
const attackRegiment = (kind: string) => isSiegeEngine(kind) ? ATTACK.siege : isRangedTroopDefinition(kind) ? ATTACK.ranged : ATTACK.melee;

const troops = (t: Think, belongs: (u: Unit) => boolean) => t.own.filter(u => u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && belongs(u));
export const homeMen = (t: Think) => troops(t, u => u.regiment < ATTACK.melee);
export const armyMen = (t: Think) => troops(t, u => ARMY.includes(u.regiment));
export const partyMen = (t: Think) => troops(t, u => u.regiment === PARTY);

/** Whether this man is on his way to set a Powder keg, or setting it, and is still waited for. */
export function onKegErrand(t: Think, u: Unit): boolean {
  const { blow } = t.state.war;
  return u.kegTarget !== undefined && blow?.gate === u.kegTarget && t.w.time <= blow.until;
}

/**
 * Whether this man keeps behind the army with his Powder keg (`trailKegs`, #278): on the march and in the field the keg is no fighter's,
 * and he goes forward only when he is sent to the Gate. Not once the wait for the keg is over, nor with nobody to walk behind.
 */
export function trailing(t: Think, u: Unit): boolean {
  const { phase, blow } = t.state.war;
  return !!u.keg && (phase === 'march' || phase === 'fight') && ARMY.includes(u.regiment) && !onKegErrand(t, u) && !(blow && t.w.time > blow.until) &&
    armyMen(t).some(man => !man.keg);
}
/** Whether the hero has just called this man's Regiment, and it is still on its way to him (`call.ts`). */
function called(t: Think, u: Unit): boolean {
  const { call } = t.state;
  return !!call && !call.over && t.w.time < call.until && call.regiments.includes(u.regiment);
}
const apart = (t: Think, u: Unit) => onKegErrand(t, u) || trailing(t, u) || called(t, u);

/** Sends the men with a keg to their place: this far behind the middle of the others, toward home. */
export function trailKegs(t: Think) {
  const men = armyMen(t), carriers = men.filter(u => trailing(t, u));
  if (!carriers.length) return;
  const rules = t.w.balance.kingdom.ai.war, { at } = bodyOf(men.filter(u => !u.keg), rules.body), { rally } = home(t.w, t.p.id);
  const gap = distance(at, rally), back = Math.min(1, rules.kegBehind / (gap || 1));
  const point = { x: at.x + (rally.x - at.x) * back, z: at.z + (rally.z - at.z) * back };
  const ids = carriers.filter(u => distance(u.goal, point) > rules.moved && distance(u, point) > rules.moved).map(u => u.id);
  if (ids.length && act(t, { type: 'order', ids, order: 'move', point })) t.ordered = true;
}

/**
 * One order for all of them, whole Regiments by their number; false when nobody could take it. A man on a keg errand is left out: any
 * order calls him off it. So is one who walks behind with his keg, and a Regiment the hero has just called.
 */
export function orderMen(t: Think, all: readonly Unit[], hero: Unit | undefined, order: 'move' | 'advance' | 'attack' | 'retreat' | 'follow', point: Point, target?: number): boolean {
  const men = all.filter(u => !apart(t, u));
  let regiments = [...new Set(men.map(u => u.regiment))].sort((a, b) => a - b);
  if (!regiments.length && !hero) return false;
  // Catapults may be sent apart from the Rams of their Regiment, and a keg's man from his: then those meant are named one by one.
  const split = regiments.filter(index => t.own.some(u => u.regiment === index && apart(t, u)) ||
    index === ATTACK.siege && armyMen(t).some(u => u.regiment === ATTACK.siege && !men.includes(u)));
  const named = men.filter(u => split.includes(u.regiment)).map(u => u.id);
  regiments = regiments.filter(index => !split.includes(index));
  const action: GameAction = { type: 'order', ids: [...hero ? [hero.id] : [], ...named], regiments, order, point: { x: point.x, z: point.z }, ...target !== undefined && { target } };
  t.ordered = true;
  return act(t, action);
}

function assign(t: Think, men: readonly Unit[], indexOf: (kind: string) => number) {
  const groups = new Map<number, number[]>();
  for (const u of men) { const index = indexOf(u.kind); groups.set(index, [...groups.get(index) ?? [], u.id]); }
  for (const [index, ids] of [...groups].sort((a, b) => a[0] - b[0])) {
    act(t, { type: 'assign', ids, index });
    for (const u of men) if (ids.includes(u.id) && u.regiment !== index) return;
  }
}
export const intoArmy = (t: Think, men: readonly Unit[]) => assign(t, men, attackRegiment);
export const intoParty = (t: Think, men: readonly Unit[]) => assign(t, men, () => PARTY);

/** Men of an army or a party that has no task any more belong to the town again; those far off walk home first. */
export function bringHome(t: Think, men: readonly Unit[]) {
  if (!men.length) return;
  const at = home(t.w, t.p.id), rules = t.w.balance.kingdom.ai.war, back = men.filter(u => distance(u, at.rally) <= rules.backWithin);
  if (back.length) { assign(t, back, homeRegiment(t.w)); orderMen(t, back, undefined, 'move', at.rally); }
  const away = men.filter(u => !back.includes(u));
  if (away.some(u => distance(u.goal, at.rally) > rules.backWithin)) orderMen(t, away, undefined, 'move', at.rally);
}

/** All of them belong to the town again, wherever they are, and walk home. */
export function handOver(t: Think, men: readonly Unit[]) {
  assign(t, men, homeRegiment(t.w));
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

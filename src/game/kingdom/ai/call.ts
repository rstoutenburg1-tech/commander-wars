import { distance, type Unit } from '../../core';
import { isStructureUnit } from '../../units';
import { act, keepOf, type Think } from './act';
import { foesOf, middleOf, near, strength } from './foes';
import { armyHero, armyMen, ATTACK, freeHero, orderMen } from './groups';
import type { CallState } from './state';

/**
 * The computer player's hero calls its army with Summon (ADR 0017, #270): while the army gathers, when the town is attacked and the
 * army is on its way back, and when the hero is set upon and men of the army are within reach. Only Regiments of the army's foot
 * troops and riders, each by its number; never the engines, nor one with a Powder keg. While a call runs its Regiments get no other
 * order (`orderMen`).
 */

const rulesOf = (t: Think) => t.w.balance.kingdom.ai.call;

/** The Regiments of the army that can be called to this hero: none of their men is here yet, and none has a Powder keg to look after. */
function callable(t: Think, hero: Unit, reach: number): { index: number; away: number }[] {
  const men = armyMen(t);
  return [ATTACK.melee, ATTACK.ranged].flatMap(index => {
    const part = men.filter(u => u.regiment === index);
    // A Garrison man is not in `armyMen`; a keg's man is called off his errand by any order.
    if (!part.length || t.own.some(u => u.regiment === index && (u.keg || u.kegTarget !== undefined))) return [];
    const away = distance(middleOf(part), hero);
    return away > rulesOf(t).gap && away <= reach ? [{ index, away }] : [];
  });
}

function call(t: Think, why: CallState['why'], regiments: readonly { index: number; away: number }[], most: number) {
  if (!regiments.length) return;
  const done = regiments.filter(r => act(t, { type: 'summon', regiment: r.index }));
  if (!done.length) return;
  const far = Math.max(...done.map(r => r.away));
  t.state.call = { why, regiments: done.map(r => r.index), at: t.w.time, until: t.w.time + Math.min(most, far / rulesOf(t).pace + rulesOf(t).slack) };
  t.ordered = true;
}

/** A call that has run its time: the Regiments go back to what the army is doing. */
function finish(t: Think) {
  const { war, call: last } = t.state;
  if (!last || last.over || t.w.time < last.until) return;
  last.over = true;
  if (war.phase === 'fight') delete war.aim;
  else if (war.phase === 'march' || war.phase === 'gather') orderMen(t, armyMen(t).filter(u => last.regiments.includes(u.regiment)), undefined, 'advance', war.way[war.leg]);
}

/** One think of the call, after the war has had its own. `danger`: those at home have an enemy to meet. */
export function stepCall(t: Think, danger: boolean) {
  finish(t);
  const { w, state } = t, { war } = state, rules = rulesOf(t), last = state.call;
  if (war.phase === 'home' || war.phase === 'plan' || state.resting) return;
  const rested = !last || w.time - last.at >= rules.every;
  if (war.phase === 'gather') {
    // Once for each gathering, when the hero has got there.
    const hero = freeHero(t);
    if (danger || !hero || war.legLimit === 0 || last && last.at >= war.since || distance(hero, war.way[0]) > w.balance.kingdom.ai.war.together) return;
    call(t, 'gather', callable(t, hero, Infinity), rules.most);
    return;
  }
  if (!rested) return;
  if (war.phase === 'return') {
    // The town is attacked: the army comes to where the hero stands against it, however far it is.
    const hero = freeHero(t), keep = keepOf(t);
    if (!state.danger || !hero || !keep || distance(hero, keep) > w.balance.kingdom.ai.defend.keepReach) return;
    if (near(foesOf(t).soldiers, hero, rules.town).length) call(t, 'town', callable(t, hero, Infinity), rules.townMost);
    return;
  }
  const hero = armyHero(t);
  if (!hero) return;
  // Men breaking a Gate or a building stay at it.
  const aimed = war.aim?.id;
  if (aimed !== undefined && foesOf(t).buildings.some(u => u.id === aimed && isStructureUnit(u.kind))) return;
  const against = strength(w, near(foesOf(t).soldiers, hero, rules.fight));
  if (!against || against <= strength(w, [...near(armyMen(t), hero, rules.gap), hero])) return;
  call(t, 'fight', callable(t, hero, rules.reach), rules.most);
}

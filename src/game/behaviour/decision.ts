import { anyUtilitySwitch, STANCE_ORDERS, type BehaviourId, type StanceOrder, type UtilityBalance, type UtilitySwitch } from '../balance';
import { distance, projectWalkable, setEffectiveOrder, type Regiment, type World } from '../core';
import { isEngaged, isRouting, updateRegimentGoals } from '../combat';
import { isTroopDefinition } from '../units';
import { decide, type BehaviourScore, type Decision } from './scorer';
import { evaluateConsiderations, nearestEnemy, regimentView } from './considerations';

/**
 * The decision loop of ADR 0014 (#186): a Regiment scores the Behaviours of the switch groups that are on, a few times a second, and does the best
 * one its order allows. It acts only by setting the Regiment's effective order (`setEffectiveOrder`, the path the player's orders use), never a position
 * or a damage. With every Balance switch off `decideRegiment` returns at once: nothing is scored, nothing is written, the replay baseline is as before.
 *
 * Ported here (switch `engageHold`): `hold`, `march` and `engage`. `charge`, in the same group by the ADR's Migration table, is not scored yet.
 *  - `march` carries out the player's order: the effective order is the standing order. It is also what the loop does most of the time.
 *  - `engage` marches the Regiment (effective `advance`) at the nearest enemy troop within the engage reach (where Enemy proximity is above 0); the standing
 *    order's goal is kept in `Regiment.order` to return to. Its troops still choose their own enemies in reach, as ADR 0007 has it.
 *  - `hold` is the floor: effective `hold` where it stands. Under a Hold order it is the only Behaviour the Stance allows.
 */
export const SWITCH_BEHAVIOURS: Record<UtilitySwitch, readonly BehaviourId[]> = {
  engageHold: ['hold', 'march', 'engage'],
  attackedOnMarch: [], // no Behaviour of its own: it reads the `<order>Engaged` Stance row and lets `engage` and `hold` stop a marching Regiment (#217)
  shoot: [], routing: [], defendBase: [], pursue: [], regroupGarrison: [],
};

/** The Behaviours scored now: those of every group whose switch is on. */
export function scoredBehaviours(utility: Pick<UtilityBalance, 'switches'>): Set<BehaviourId> {
  const out = new Set<BehaviourId>();
  for (const name of Object.keys(SWITCH_BEHAVIOURS) as UtilitySwitch[]) if (utility.switches[name]) for (const id of SWITCH_BEHAVIOURS[name]) out.add(id);
  return out;
}

/** One decision, for the debug read-out: the order the Stance was read for, the Consideration values, and every scored Behaviour's score with its curved Consideration values. */
export interface DecisionEntry {
  step: number; time: number; order: StanceOrder;
  chosen: BehaviourId | null; reason: Decision['reason'] | 'engaged';
  /** The Behaviour done after this decision (the last one when none was chosen). */
  behaviour: BehaviourId | undefined;
  considerations: Record<string, number>;
  scores: BehaviourScore[];
}
/** Starts the per-Regiment decision log for this World (debug and test runs). A normal World has none and pays one `undefined` test per decision. */
export function enableDecisionLog(w: World): Map<string, DecisionEntry[]> { return w.decisionLog ??= new Map(); }
const logKey = (r: Pick<Regiment, 'team' | 'index'>) => `${r.team}:${r.index}`;
/** The decisions a Regiment has made, oldest first; empty without `enableDecisionLog`. */
export function decisionHistory(w: World, r: Pick<Regiment, 'team' | 'index'>): readonly DecisionEntry[] { return w.decisionLog?.get(logKey(r)) ?? []; }
/** The Regiment's last decision: every Behaviour's score and its Consideration values. Needs `enableDecisionLog` before the decision is made. */
export function lastDecision(w: World, r: Pick<Regiment, 'team' | 'index'>): DecisionEntry | undefined { return w.decisionLog?.get(logKey(r))?.at(-1); }

/**
 * The row of the Stance table: the standing order, whatever the Regiment is doing. The ADR also reads a Move that has been carried out as an Advance in
 * place; that is not done here (#186 keeps a Move as the rules have it, and the `move` row of `utility.stance` is data, so a later change to it is a Balance edit):
 * engaging from a finished Move would march it at enemies 3 leashes away, which the old code never does (tests/march-flank.test.ts, scenario c).
 */
/**
 * With `attackedOnMarch` on (and `engageHold`, which it needs) a Regiment that is Engaged reads the row `<standing order>Engaged` if the Stance table has one
 * (ADR 0014 amendment 1; today only `moveEngaged`): which orders are read differently while Engaged is Balance data, not a test on the order's name.
 */
function stanceOrder(w: World, r: Regiment, utility: Pick<UtilityBalance, 'switches'>): StanceOrder {
  const standing = r.order!.movement;
  if (!utility.switches.attackedOnMarch || !utility.switches.engageHold || !isEngaged(r, w.time)) return standing;
  const engaged = `${standing}Engaged`;
  return (STANCE_ORDERS as readonly string[]).includes(engaged) ? engaged as StanceOrder : standing;
}

/** Back to the player's order: the effective order is the standing order again. */
function restoreStanding(w: World, r: Regiment) {
  const o = r.order!;
  setEffectiveOrder(w, r, o);
}

/**
 * One Regiment's turn at the Behaviour loop, called by `stepRegiments` for each Regiment in `w.regiments` order (`slot` is its place there), after
 * the AI and before the Regiment's own goals update. It decides when `(w.step + slot) mod decisionTicks` is 0, on its first turn, and at once on a new
 * order, the death of its Team's hero or a first blow to its rear (`Regiment.redecide`, which also waives the commit time).
 *
 * A Routing Regiment is left alone: routing is not ported (#188), the old Routing code stays in charge (it sets and clears the mark and gives the
 * Retreat and Hold orders through `orderRegiment`, which are standing orders), so the ADR's gap, that a forced `march` or `fallback` cannot lose to
 * `rout`, cannot bite: with the `routing` switch off no Regiment ever scores `rout` or `fallback`, and this loop never touches a Routing one.
 * A Regiment whose Cohesion reaches 0 is marked by `updateRouting` later in the same step, before it can act on a decision.
 */
export function decideRegiment(w: World, r: Regiment, slot: number) {
  const utility = w.balance.utility;
  if (!anyUtilitySwitch(utility)) return;
  const enabled = scoredBehaviours(utility);
  if (!enabled.size || isRouting(r)) return;
  const due = r.redecide === true || r.behaviour === undefined || ((w.step ?? 0) + slot) % utility.decisionTicks === 0;
  if (!due) return;
  const view = regimentView(w, r);
  if (!view.troops.length) { delete r.redecide; return; }
  // The standing order is what the player last ordered; a Regiment that was never ordered while a switch was on stands on what it was doing.
  r.order ??= { movement: r.movement, goal: { x: r.goal.x, z: r.goal.z }, target: r.target, facing: r.facing, width: r.width, facingOrdered: r.facingOrdered };
  const standing = r.order;
  r.peak = Math.max(r.peak ?? 0, view.troops.length);
  const table: UtilityBalance = { ...utility, behaviours: utility.behaviours.filter(b => enabled.has(b.id)) };
  const names = new Set(table.behaviours.flatMap(b => b.considerations.map(use => use.consideration)));
  const considerations = evaluateConsiderations(w, r, r.peak, view, names);
  const order = stanceOrder(w, r, utility);
  const decision = decide(table, {
    order, doctrine: r.engagement, considerations,
    current: r.behaviour, elapsed: r.behaviourSince === undefined ? undefined : w.time - r.behaviourSince, waiveCommit: r.redecide === true,
  });
  delete r.redecide;
  const previous = r.behaviour;
  // Engaged (ADR 0007) the troops fight on their own and the effects of `hold`, `march` and `engage` leave them to it (ADR 0014): a Regiment in a fight keeps the
  // Behaviour it has, so it is not turned back to its order's goal with its flank to the enemy. The new Behaviour comes when the fight lapses (3 s with no enemy within 25 m).
  // One exception (#217): a Behaviour the Stance row has just forbidden ends at once (a Move's `march` when the Regiment is attacked), it is not kept.
  const previousForbidden = decision.scores.some(s => s.id === previous && s.mark === 'forbidden');
  const held = previous !== undefined && decision.chosen !== null && decision.chosen !== previous && decision.reason !== 'forced' && isEngaged(r, w.time) && !previousForbidden;
  const chosen = held ? previous : decision.chosen;
  if (chosen) {
    const changed = chosen !== previous;
    if (changed) { r.behaviour = chosen; r.behaviourSince = w.time; }
    if (chosen === 'engage') {
      const found = nearestEnemy(view, e => isTroopDefinition(e.kind)); // a hero near counts in the score, but the Regiment is marched only at a troop
      if (found && !isEngaged(r, w.time) && (changed || distance(found.enemy, r.goal) > utility.engageRetarget + utility.engageStandoff)) {
        // Short of the enemy, on the line from the Regiment to it: the block's centre stops `engageStandoff` metres off and its front rank meets the enemy.
        const gap = distance(r.anchor, found.enemy), back = gap > 0 ? Math.min(utility.engageStandoff, gap) / gap : 0;
        const goal = projectWalkable({ x: found.enemy.x + (r.anchor.x - found.enemy.x) * back, z: found.enemy.z + (r.anchor.z - found.enemy.z) * back }, w.map, w.structures, w.units, found.enemy);
        setEffectiveOrder(w, r, { movement: 'advance', goal, target: undefined, facing: standing.facing, width: standing.width, facingOrdered: false });
      } else if (changed && isEngaged(r, w.time) && r.movement === 'move') {
        // Attacked on the march (#217): the Regiment stops where it is and fights its attackers. A Move's troops fight nothing, so the effective order becomes an Advance
        // to its own place (it does not go looking: the troops fight what is in reach, ADR 0007) and it keeps its facing. The Move comes back when the fight lapses.
        setEffectiveOrder(w, r, { movement: 'advance', goal: r.anchor, target: undefined, facing: r.facing, width: standing.width, facingOrdered: true });
      }
    } else if (chosen === 'hold') {
      if (changed && standing.movement !== 'hold') { setEffectiveOrder(w, r, { movement: 'hold', goal: r.anchor, facing: standing.facing }); updateRegimentGoals(w, r, { reform: true }); }
    } else if (changed && (previous === 'engage' || previous === 'hold' && standing.movement !== 'hold')) restoreStanding(w, r);
  }
  const log = w.decisionLog;
  if (log) {
    const key = logKey(r);
    let list = log.get(key);
    if (!list) log.set(key, list = []);
    list.push({ step: w.step ?? 0, time: w.time, order, chosen, reason: held ? 'engaged' : decision.reason, behaviour: r.behaviour, considerations: { ...considerations }, scores: decision.scores });
  }
}

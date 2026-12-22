import { anyUtilitySwitch, STANCE_ORDERS, type BehaviourId, type StanceOrder, type UtilityBalance, type UtilitySwitch } from '../balance';
import { distance, projectWalkable, rejoinRegiment, setEffectiveOrder, type Regiment, type World } from '../core';
import { isEngaged, isRouting, rallyReading, rallyRegiment, startRout, updateRegimentGoals } from '../combat';
import { isTroopDefinition } from '../units';
import { garrisonUnit, leaveTower } from '../structures';
import { decide, type BehaviourScore, type Decision } from './scorer';
import { invalidateDecisionPass, baseIntruders, beatenEnemyNear, garrisonTroops, isBeaten, regroupPoint, evaluateConsiderations, defendAim, fallBackPoint, nearestEnemy, pursuitAim, hasTroops, regimentView, stepBackPoint } from './considerations';

/**
 * The decision loop of ADR 0014 (#186): a Regiment scores the Behaviours of the switch groups that are on, a few times a second, and does the best
 * one its order allows. It acts only by setting the Regiment's effective order (`setEffectiveOrder`, the path the player's orders use), never a position
 * or a damage. With every Balance switch off `decideRegiment` returns at once: nothing is scored, nothing is written, the replay baseline is as before.
 *
 * Ported here (switch `engageHold`): `hold`, `march` and `engage`. `charge`, in the same group by the ADR's Migration table, is not scored yet.
 * Switch `shoot` (#187) adds `shoot` and `stepback`, and scores `march` too so that the group stands on its own: a Regiment with nothing to shoot at carries out its order.
 *  - `march` carries out the player's order: the effective order is the standing order. It is also what the loop does most of the time.
 *  - `engage` marches the Regiment (effective `advance`) at the nearest enemy troop within the engage reach (where Enemy proximity is above 0); the standing
 *    order's goal is kept in `Regiment.order` to return to. Its troops still choose their own enemies in reach, as ADR 0007 has it.
 *  - `hold` is the floor: effective `hold` where it stands. Under a Hold order it is the only Behaviour the Stance allows.
 *  - `shoot` (#187): effective `hold` where it stands; ranged troops fire at what is in range and do not walk after it. Under a Hold nothing changes; under an Attack
 *    the order is kept (its troops already shoot their target from reach and an effective hold would drop the target).
 *  - `stepback` (#187): effective `move` to the point `utility.stepBackDistance` behind the Regiment (away from the enemy that is closing), facing kept. While it is the
 *    Behaviour and the Regiment has arrived, a new step is taken if the enemy is still closing; otherwise the next decision is `shoot` and it stands and fires.
 * Switch `routing` (#188) adds `fallback`, `rout` and `rally`, and scores `hold` and `march` too so that the group stands alone.
 *  - `fallback`: effective `move` `utility.fallBackDistance` toward home (the Territory's muster point), facing kept, formation kept; taken again on arrival while it still scores. Under a
 *    Retreat order it is forced and is the order's own retreat (nothing is written). Forbidden under every order but Advance and Retreat (ADR rule 3: not under an Attack).
 *  - `rout`: the rout of ADR 0010 (`startRout`): the Routing mark, Cohesion 0, a Retreat order, formation dropped. The player's standing order is kept apart, since a Routing Regiment
 *    refuses orders and takes none until it rallies. The Behaviour loop is then the only trigger: `updateRouting` no longer breaks a Regiment at Cohesion 0. The Routing mark is set
 *    exactly while `rout` is the current Behaviour. Forbidden under a Retreat order (owner, 2026-12-19: a Regiment already retreating does not rout).
 *  - `rally`: the rally of ADR 0010 (`rallyRegiment`); `hold` is the Behaviour after it. A Regiment whose Cohesion is at `utility.routBelow` but that is at home or beside its hero
 *    does not rout: it rallies at once, where it stands, never having run.
 * Switch `defendBase` (#189) adds `defend`, and scores `hold` and `march` too so that the group stands alone. Allowed under an Advance and a Follow only (ADR 0014 rule 2: a Hold stays held at home, a Move
 *    stands, a Retreat withdraws).
 *  - `defend`: with an enemy inside the walls (`isHome`, or `utility.considerations.defendRadius` of the Keep) the effective order is an `advance` at the nearest one, as `engage` does; with none inside
 *    and an enemy at the Gate (`gateRadius`) it is an `advance` to the place `gateHoldDepth` inside the Gate, facing out. Where it is also Engaged its troops fight on their own. Leaving it restores the standing order.
 * Switch `pursue` (#190) adds `pursue`, and scores `hold` and `march` too so that the group stands alone. Allowed under an Advance only (a Hold stays held, a Follow stays with its hero, a Move stands, a Retreat withdraws).
 *  - `pursue`: effective `advance` at the nearest Routing enemy troop, held within `utility.pursueLimit` of where the pursuit began (`Regiment.pursuit`); at the limit it scores 0 and `march` takes the Regiment back to its
 *    order. The pursuit is not begun again (`spent`) until no beaten enemy is near. A change to or from `pursue` is not held while Engaged: a Regiment that has just broken its enemy is Engaged by definition.
 * Switch `regroupGarrison` (#190) adds `regroup` and `garrison`, and scores `hold` and `march` too so that the group stands alone. Both are allowed under an Advance only.
 *  - `regroup`: with the Team's hero far (Hero far) and nothing urgent (no enemy near, no threat to the base, nothing in reach to strike: Strike near), only once the standing order is done (Order done), and only for an AI player's Regiment (#218). The standing goal becomes the point half `routing.heroRadius` short of the hero and the Regiment marches there and stays; it does not Join the hero (ADR 0008).
 *    Changes to or from it are not held while Engaged, since a Move's troops fight nothing.
 *  - `garrison`: troops of the kinds flagged `aiGarrison` within `tuning.gates.garrisonDistance` of an open gate tower go up with `garrisonUnit` (up to `gates.capacity`) when the base is threatened. The Regiment keeps the
 *    Behaviour it had (going up is done once, not a way of standing); the troops put up are in `Regiment.garrisoned` and come down with `leaveTower`, and rejoin the formation, `utility.garrisonQuiet` seconds after
 *    the last enemy inside the walls or at the Gate, or at once when the standing order stops allowing it (not an Advance). Troops the player took down by hand are detached and stay so.
 *    The AI player does not place troops while this switch is on.
 *  A Routing Regiment decides on every step, scoring `rout` and `rally` only, and so does a Regiment at `routBelow` (the commit time is waived for both): a rally and a rout
 *    come on the same step as the old rules had them. Neither change is held while Engaged.
 */
export const SWITCH_BEHAVIOURS: Record<UtilitySwitch, readonly BehaviourId[]> = {
  engageHold: ['hold', 'march', 'engage'],
  attackedOnMarch: [], // no Behaviour of its own: it reads the `<order>Engaged` Stance row and lets `engage` and `hold` stop a marching Regiment (#217)
  shoot: ['march', 'shoot', 'stepback'], routing: ['hold', 'march', 'fallback', 'rout', 'rally'], defendBase: ['hold', 'march', 'defend'], pursue: ['hold', 'march', 'pursue'], regroupGarrison: ['hold', 'march', 'regroup', 'garrison'],
};

const SWITCH_NAMES = Object.keys(SWITCH_BEHAVIOURS) as UtilitySwitch[];
const scoredByMask = new Map<number, Set<BehaviourId>>();
/** `scoredBehaviours` for the decision loop (#220): the Set is built once for each combination of switches (read from `utility.switches` each time) and shared, never changed. */
function scoredNow(utility: Pick<UtilityBalance, 'switches'>): ReadonlySet<BehaviourId> {
  let mask = 0;
  for (let i = 0; i < SWITCH_NAMES.length; i++) if (utility.switches[SWITCH_NAMES[i]]) mask |= 1 << i;
  let set = scoredByMask.get(mask);
  if (!set) scoredByMask.set(mask, set = scoredBehaviours(utility));
  return set;
}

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
function stanceOrder(w: World, r: Regiment, utility: Pick<UtilityBalance, 'switches' | 'routBelow'>): StanceOrder {
  const standing = r.order!.movement;
  // A Regiment at `routBelow` reads the Engaged row too (with `routing` on), so a Move that is not yet attacked can still lose to `rout` (ADR 0014 amendment 1: rout is allowed there).
  const broken = utility.switches.routing && r.cohesion <= utility.routBelow;
  if (!broken && (!utility.switches.attackedOnMarch || !utility.switches.engageHold || !isEngaged(r, w.time))) return standing;
  const engaged = `${standing}Engaged`;
  return (STANCE_ORDERS as readonly string[]).includes(engaged) ? engaged as StanceOrder : standing;
}

/**
 * The pursuit state of `Regiment.pursuit` (#190), kept at each decision: forgotten once no beaten enemy is near; marked spent when the Regiment pursuing has gone the limit from where it began (and, in the loop, when `pursue` is left for any reason).
 */
function trackPursuit(w: World, r: Regiment, view: ReturnType<typeof regimentView>) {
  const p = r.pursuit;
  if (!p) return;
  if (beatenEnemyNear(w, r, view) === 0) { delete r.pursuit; return; }
  if (r.behaviour === 'pursue' && view.centre && distance(view.centre, p.from) >= w.balance.utility.pursueLimit - w.balance.tuning.formations.movingDestinationThreshold) p.spent = true;
}

/**
 * The troops `garrison` put up (#190) come down: when no enemy has been inside the walls or at the Gate for `utility.garrisonQuiet` seconds, or at once when the Regiment's standing order no longer allows
 * `garrison` (a Hold, Move, Attack or Retreat given since). They leave with `leaveTower` and rejoin the formation (`rejoinRegiment`). A troop no longer in the tower (dead, or taken down by the player's hand) is
 * forgotten: one taken down by hand stays detached. A Routing Regiment's troops stay where they are.
 */
function releaseGarrison(w: World, r: Regiment, view: ReturnType<typeof regimentView>, utility: UtilityBalance) {
  const up = (r.garrisoned ?? []).filter(id => w.units.some(u => u.id === id && u.hp > 0 && u.garrison !== undefined));
  if (!up.length) { delete r.garrisoned; return; }
  r.garrisoned = up;
  if (isRouting(r)) return;
  const { inside, atGate } = baseIntruders(w, r, view);
  if (inside.length || atGate.length) r.garrisonThreatAt = w.time;
  const allowed = utility.stance[r.order?.movement ?? r.movement].garrison !== undefined;
  if (allowed && w.time - (r.garrisonThreatAt ?? w.time) < utility.garrisonQuiet - 1e-9) return;
  for (const id of up) { const u = w.units.find(unit => unit.id === id); if (u) leaveTower(w, u); }
  invalidateDecisionPass(w);
  rejoinRegiment(w, r.team, new Set(up));
  delete r.garrisoned; delete r.garrisonThreatAt;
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
  if (!decisionObserver) return decideRegimentNow(w, r, slot);
  const started = performance.now();
  try { decideRegimentNow(w, r, slot); } finally { decisionObserver(performance.now() - started); }
}

/**
 * An optional observer of the decision loop's cost (#187, for the fight harness): it is called with the milliseconds each `decideRegiment` call took. Set from outside
 * (`observeDecisionTime(fn)`, `observeDecisionTime(undefined)` to stop); unset, which is always the case in the game and the server, the loop pays one test and
 * writes no state. The observer must not touch the World.
 */
export function observeDecisionTime(observer: ((milliseconds: number) => void) | undefined) { decisionObserver = observer; }
let decisionObserver: ((milliseconds: number) => void) | undefined;

/**
 * The spread of the burst decisions (#220, ADR 0014 amendment "Spread"). Before the Regiments take their turns in a step, those that are due and have something to do (troops or a
 * garrison) are counted; at most `utility.decisionsPerTick` of them decide in this step and the rest are put off to the next, in this order: a Regiment that has waited
 * `utility.decisionMaxWaitTicks` steps (always, the cap does not hold it), then a human player's Regiment with a new order or a blow taken (a player's order never waits behind the
 * AI's), then the longest waiting (the first step it was put off), then the Regiment's place in `w.regiments`. A Routing or broken Regiment is never put off. A Regiment put off keeps its
 * Behaviour and order and, with `redecide` still set if it was, decides at the first step the order allows. No clock and no random number is read.
 */
let turnPlan: { w: World; deferred: Set<Regiment> } | undefined;
export function endDecisionPlan(w: World) { if (turnPlan?.w === w) turnPlan = undefined; }
export function planDecisions(w: World) {
  turnPlan = undefined;
  const utility = w.balance.utility;
  if (!anyUtilitySwitch(utility) || !scoredNow(utility).size) return;
  const step = w.step ?? 0, routingOn = utility.switches.routing;
  const candidates: { r: Regiment; slot: number; since: number; rank: number }[] = [];
  for (const [slot, r] of w.regiments.entries()) {
    const routingNow = routingOn && isRouting(r), broken = routingOn && !routingNow && r.cohesion <= utility.routBelow && r.order?.movement !== 'retreat';
    if (routingNow || broken || isRouting(r)) continue;
    const due = r.redecide === true || r.behaviour === undefined || r.deferredSince !== undefined || (step + slot) % utility.decisionTicks === 0;
    if (!due || !(r.garrisoned?.length || hasTroops(w, r))) continue;
    const since = r.deferredSince ?? step, expired = step - since >= utility.decisionMaxWaitTicks;
    const human = r.redecide === true && w.players.find(p => p.id === r.team)?.controller === 'human';
    candidates.push({ r, slot, since, rank: expired ? 0 : human ? 1 : 2 });
  }
  if (candidates.length <= utility.decisionsPerTick) return;
  candidates.sort((a, b) => a.rank - b.rank || a.since - b.since || a.slot - b.slot);
  const deferred = new Set<Regiment>();
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (i < utility.decisionsPerTick || c.rank === 0) continue;
    deferred.add(c.r);
    c.r.deferredSince ??= step;
  }
  if (deferred.size) turnPlan = { w, deferred };
}
/** An optional observer of how long each deferred decision waited, in steps, and whether it was a human player's new order or blow (for the harness and tests; writes nothing). */
export function observeDecisionDelay(observer: ((ticks: number, human: boolean) => void) | undefined) { delayObserver = observer; }
let delayObserver: ((ticks: number, human: boolean) => void) | undefined;

function decideRegimentNow(w: World, r: Regiment, slot: number) {
  const utility = w.balance.utility;
  if (!anyUtilitySwitch(utility)) return;
  const enabled = scoredNow(utility);
  const routingOn = utility.switches.routing;
  if (!enabled.size || isRouting(r) && !routingOn) return;
  // With `routing` on, a Routing Regiment decides every step (its rally clocks are read every step, ADR 0014 "Cadence") and so does one at `routBelow` that is not already retreating.
  const routingNow = routingOn && isRouting(r), broken = routingOn && !routingNow && r.cohesion <= utility.routBelow && r.order?.movement !== 'retreat';
  const due = r.redecide === true || r.behaviour === undefined || routingNow || broken || r.deferredSince !== undefined || ((w.step ?? 0) + slot) % utility.decisionTicks === 0;
  if (!due) return;
  // Too many Regiments are due this step: this one waits for a later step, keeping its Behaviour and its order until then (`planDecisions`).
  if (turnPlan?.w === w && turnPlan.deferred.has(r)) return;
  if (r.deferredSince !== undefined) {
    if (delayObserver) delayObserver((w.step ?? 0) - r.deferredSince, r.redecide === true && w.players.find(p => p.id === r.team)?.controller === 'human');
    delete r.deferredSince;
  } else if (delayObserver && (r.redecide === true || r.behaviour === undefined) && hasTroops(w, r)) delayObserver(0, r.redecide === true && w.players.find(p => p.id === r.team)?.controller === 'human');
  const view = regimentView(w, r);
  if (enabled.has('garrison') && r.garrisoned?.length) releaseGarrison(w, r, view, utility);
  if (!view.troops.length && !routingNow && !broken) { delete r.redecide; return; }
  // The standing order is what the player last ordered; a Regiment that was never ordered while a switch was on stands on what it was doing.
  r.order ??= { movement: r.movement, goal: { x: r.goal.x, z: r.goal.z }, target: r.target, facing: r.facing, width: r.width, facingOrdered: r.facingOrdered };
  const standing = r.order;
  r.peak = Math.max(r.peak ?? 0, view.troops.length);
  if (enabled.has('pursue')) trackPursuit(w, r, view);
  // A Routing Regiment scores `rout` and `rally` only: it is left by `rally` alone (ADR 0014).
  // `regroup` is for AI players' Regiments only (owner decision of 2026-12-20, #218): a human player's Regiment stays at its standing goal.
  const aiRegiment = w.players.find(p => p.id === r.team)?.controller === 'ai';
  const table: UtilityBalance = { ...utility, behaviours: utility.behaviours.filter(b => enabled.has(b.id) && (b.id !== 'regroup' || aiRegiment) && (!routingNow || b.id === 'rout' || b.id === 'rally')) };
  const names = new Set(table.behaviours.flatMap(b => b.considerations.map(use => use.consideration)));
  const considerations = evaluateConsiderations(w, r, r.peak, view, names);
  const order = routingNow ? 'advance' : stanceOrder(w, r, utility);
  const decision = decide(table, {
    order, doctrine: r.engagement, considerations,
    current: r.behaviour, elapsed: r.behaviourSince === undefined ? undefined : w.time - r.behaviourSince, waiveCommit: r.redecide === true || routingNow || broken,
  });
  delete r.redecide;
  const previous = r.behaviour;
  // Nothing in the row scores above 0 (a Balance that leaves only `rout` and `rally` allowed, say): the scorer's first allowed Behaviour is not a choice, and the Regiment carries on.
  const picked = decision.reason === 'scored' ? decision.scores.find(s => s.id === decision.chosen) : undefined;
  const choice = picked && picked.score <= 0 ? null : decision.chosen;
  // Engaged (ADR 0007) the troops fight on their own and the effects of `hold`, `march` and `engage` leave them to it (ADR 0014): a Regiment in a fight keeps the
  // Behaviour it has, so it is not turned back to its order's goal with its flank to the enemy. The new Behaviour comes when the fight lapses (3 s with no enemy within 25 m).
  // One exception (#217): a Behaviour the Stance row has just forbidden ends at once (a Move's `march` when the Regiment is attacked), it is not kept.
  const previousForbidden = decision.scores.some(s => s.id === previous && s.mark === 'forbidden');
  // Another exception (#187): a ranged Regiment shooting is Engaged by its own reach (ADR 0007: contact is an enemy within weapon range), so it would never step back, or
  // leave `shoot` when its target has gone out of range; changes to or from `shoot` and `stepback` are not held.
  const ranged = (id: BehaviourId | null | undefined) => id === 'shoot' || id === 'stepback';
  // Another (#188): a losing Regiment is Engaged almost by definition, so changes to or from `fallback`, `rout` and `rally` are not held either. And (#190) `pursue`: a Regiment that has just
  // broken its enemy is still Engaged (the fight lapses 3 s after the last enemy within 25 m), so a pursuit could neither begin nor end while it lasts. And `regroup` (a Move's troops fight nothing) and `garrison` (the base
  // is under attack, so the Regiment is Engaged).
  const routingGroup = (id: BehaviourId | null | undefined) => id === 'fallback' || id === 'rout' || id === 'rally' || id === 'pursue' || id === 'regroup' || id === 'garrison';
  const held = previous !== undefined && choice !== null && choice !== previous && decision.reason !== 'forced' && isEngaged(r, w.time) && !previousForbidden
    && !ranged(choice) && !ranged(previous) && !routingGroup(choice) && !routingGroup(previous);
  const chosen = held ? previous : choice;
  if (chosen) {
    const instant = chosen === 'garrison'; // going up the tower is done once; the Regiment keeps the Behaviour it had
    const changed = chosen !== previous && !instant;
    if (changed) { r.behaviour = chosen; r.behaviourSince = w.time; if (previous === 'pursue' && r.pursuit) r.pursuit.spent = true; } // a pursuit given up is over, whatever ended it
    if (chosen === 'engage') {
      const found = nearestEnemy(view, e => isTroopDefinition(e.kind) && !(utility.switches.pursue && isBeaten(w, e))); // a hero near counts in the score, but the Regiment is marched only at a troop; a beaten one is pursued, not engaged
      if (found && !isEngaged(r, w.time) && (changed || distance(found.enemy, r.goal) > utility.engageRetarget + utility.engageStandoff)) {
        // Short of the enemy, on the line from the Regiment to it: the block's centre stops `engageStandoff` metres off and its front rank meets the enemy.
        const gap = distance(r.anchor, found.enemy), back = gap > 0 ? Math.min(utility.engageStandoff, gap) / gap : 0;
        const goal = projectWalkable({ x: found.enemy.x + (r.anchor.x - found.enemy.x) * back, z: found.enemy.z + (r.anchor.z - found.enemy.z) * back }, w.map, w.structures, w.units, found.enemy);
        setEffectiveOrder(w, r, { movement: 'advance', goal, target: undefined, facing: standing.facing, width: standing.width, facingOrdered: false });
      } else if (changed && isEngaged(r, w.time) && r.movement === 'move') {
        // Attacked on the march (#217): the Regiment stops where it is and fights its attackers. A Move's troops fight nothing, so the effective order becomes an Advance
        // to its own place (it does not go looking: the troops fight what is in reach, ADR 0007) and it keeps its facing. The Move comes back when the fight lapses.
        setEffectiveOrder(w, r, { movement: 'advance', goal: r.anchor, target: undefined, facing: r.facing, width: standing.width, facingOrdered: true });
      } else if (changed && (ranged(previous) || previous === 'fallback' || previous === 'regroup')) restoreStanding(w, r); // leaving shoot, stepback or fallback for a fight already on: back to the order, the troops fight on their own
    } else if (chosen === 'defend') {
      const aim = defendAim(w, r, view);
      if (aim && !isEngaged(r, w.time)) {
        if (aim.kind === 'intruder') {
          const enemy = aim.enemy;
          if (changed || r.movement !== 'advance' || distance(enemy, r.goal) > utility.engageRetarget + utility.engageStandoff) {
            const gap = distance(r.anchor, enemy), back = gap > 0 ? Math.min(utility.engageStandoff, gap) / gap : 0;
            const goal = projectWalkable({ x: enemy.x + (r.anchor.x - enemy.x) * back, z: enemy.z + (r.anchor.z - enemy.z) * back }, w.map, w.structures, w.units, enemy);
            setEffectiveOrder(w, r, { movement: 'advance', goal, target: undefined, facing: standing.facing, width: standing.width, facingOrdered: false });
          }
        } else if (changed || r.movement !== 'advance' || distance(aim.point, r.goal) > 1) {
          setEffectiveOrder(w, r, { movement: 'advance', goal: aim.point, target: undefined, facing: aim.facing, width: standing.width, facingOrdered: true });
        }
      } else if (changed && (ranged(previous) || previous === 'fallback' || previous === 'regroup')) restoreStanding(w, r);
    } else if (chosen === 'garrison') {
      const plan = garrisonTroops(w, r, view);
      if (plan) {
        const put = plan.troops.filter(u => garrisonUnit(w, plan.site, u.id, r.team)).map(u => u.id);
        invalidateDecisionPass(w);
        if (put.length) r.garrisoned = [...(r.garrisoned ?? []), ...put];
      }
      r.garrisonThreatAt = w.time;
    } else if (chosen === 'regroup') {
      // The order is done, so the Regiment goes to the hero once and stays (amendment 2): the standing goal becomes the place by the hero, and the march there is the order's own.
      // Nothing pulls it back to the old goal, and `orderDone` keeps `regroup` from scoring on the way. A new order from the player or the AI replaces it as usual.
      const point = regroupPoint(w, r, view);
      if (point && changed) { standing.goal = point; standing.facingOrdered = false; setEffectiveOrder(w, r, standing); }
    } else if (chosen === 'pursue') {
      r.pursuit ??= { from: { ...view.centre! }, spent: false };
      const aim = pursuitAim(w, r, view);
      if (aim && (changed || r.movement !== 'advance' || distance(aim.goal, r.goal) > utility.engageRetarget + utility.engageStandoff))
        setEffectiveOrder(w, r, { movement: 'advance', goal: aim.goal, target: undefined, facing: standing.facing, width: standing.width, facingOrdered: false });
    } else if (chosen === 'hold') {
      if (changed && standing.movement !== 'hold') { setEffectiveOrder(w, r, { movement: 'hold', goal: r.anchor, facing: standing.facing }); updateRegimentGoals(w, r, { reform: true }); }
    } else if (chosen === 'shoot') {
      if (changed && standing.movement !== 'hold' && standing.movement !== 'attack' && r.movement !== 'hold') { setEffectiveOrder(w, r, { movement: 'hold', goal: r.anchor, facing: standing.facing }); updateRegimentGoals(w, r, { reform: true }); }
    } else if (chosen === 'stepback') {
      const arrived = distance(r.anchor, r.goal) <= w.balance.tuning.formations.movingDestinationThreshold;
      const point = changed || arrived || r.movement !== 'move' ? stepBackPoint(w, r, view) : undefined;
      if (point) setEffectiveOrder(w, r, { movement: 'move', goal: point, target: undefined, facing: r.facing, width: standing.width, facingOrdered: true });
    } else if (chosen === 'fallback') {
      if (standing.movement === 'retreat') { if (changed && r.movement !== 'retreat') restoreStanding(w, r); } // the Retreat order is its own fall back
      else {
        const arrived = distance(r.anchor, r.goal) <= w.balance.tuning.formations.movingDestinationThreshold;
        const point = changed || arrived || r.movement !== 'move' ? fallBackPoint(w, r, view) : undefined;
        if (point) setEffectiveOrder(w, r, { movement: 'move', goal: point, target: undefined, facing: r.facing, width: standing.width, facingOrdered: true });
      }
    } else if (chosen === 'rout') {
      // The rout of ADR 0010. `orderRegiment` writes the Retreat order into the standing order and clears the Behaviour, so both are put back: the player's order is not the rout's.
      if (!isRouting(r)) { const keep = r.order; startRout(w, r); r.order = keep; delete r.redecide; }
      r.behaviour = 'rout'; if (changed || r.behaviourSince === undefined) r.behaviourSince = w.time;
    } else if (chosen === 'rally') {
      // Home and rallied: face the enemy or Gate; broke but never ran (at home by its centre, or beside its hero): stand as it is; else turn about. It takes orders again and holds, as ADR 0010 has it.
      const mode = rallyReading(w, r).atBase ? 'base' : isRouting(r) ? 'field' : 'stand';
      rallyRegiment(w, r, mode);
      r.behaviour = 'hold'; r.behaviourSince = w.time;
    } else if (changed && (previous === 'engage' || previous === 'defend' || previous === 'pursue' || previous === 'regroup' || previous === 'stepback' || previous === 'shoot' && standing.movement !== 'hold' && standing.movement !== 'attack' || previous === 'hold' && standing.movement !== 'hold')) restoreStanding(w, r);
  }
  const log = w.decisionLog;
  if (log) {
    const key = logKey(r);
    let list = log.get(key);
    if (!list) log.set(key, list = []);
    list.push({ step: w.step ?? 0, time: w.time, order, chosen, reason: held ? 'engaged' : decision.reason, behaviour: r.behaviour, considerations: { ...considerations }, scores: decision.scores });
  }
}

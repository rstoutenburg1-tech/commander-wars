import type { UnitBehaviourId, UnitList } from '../balance';
import { distance, enemies, home, projectWalkable, type Player, type Point, type Regiment, type Unit, type World } from '../core';
import { defenderAtPassage, isRouting, siegeTargetable } from '../combat';
import { inMerchantZone } from '../items';
import { hasUnitFlag, isArmyUnit, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isTroopDefinition } from '../units';
import { targetGap } from '../kingdom';
import { timeDecision } from './decision';
import { choose, type BehaviourScore, type Decision, type Scored } from './scorer';

/**
 * The decision loop for single units (#219, ADR 0014 amendment 6): siege engines, the boss and an AI player's hero choose from the lists
 * of Balance `utility.units` with the scorer the Regiments use. A Behaviour acts only through order fields. It does not run in Kingdom.
 */

export interface UnitDecisionEntry {
  step: number; list: UnitList; chosen: UnitBehaviourId | null; reason: Decision['reason'];
  considerations: Record<string, number>;
  scores: BehaviourScore<UnitBehaviourId>[];
}
/** The decisions a single unit has made, oldest first; empty without `enableDecisionLog`. */
export function unitDecisions(w: World, id: number): readonly UnitDecisionEntry[] { return w.unitDecisionLog?.get(id) ?? []; }

/** A radius test without a square root: these scans run over every Unit. */
const within = (a: Point, b: Point, radius: number) => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z) <= radius * radius;
/** More than any footprint reaches from its middle: an enemy further off than a reach and this is not looked at closer. */
const FOOTPRINT_SLACK = 20;
const due = (w: World, u: Unit) => ((w.step ?? 0) + u.id) % w.balance.utility.decisionTicks === 0;

function score<L extends UnitList>(w: World, u: Unit, list: L, considerations: Record<string, number>, allowed: (id: UnitBehaviourId<L>) => boolean, waiveCommit = false): UnitBehaviourId<L> | null {
  const specs = w.balance.utility.units[list] as readonly Scored<UnitBehaviourId<L>>[];
  const current = u.behaviour as UnitBehaviourId<L> | undefined;
  const decision = choose<UnitBehaviourId<L>>(specs, id => allowed(id) ? 'allowed' : 'forbidden', () => 1, w.balance.utility, {
    considerations, current, elapsed: u.behaviourSince === undefined ? undefined : w.time - u.behaviourSince, waiveCommit,
  });
  const log = w.unitDecisionLog;
  if (log) {
    let entries = log.get(u.id);
    if (!entries) log.set(u.id, entries = []);
    entries.push({ step: w.step ?? 0, list, chosen: decision.chosen, reason: decision.reason, considerations, scores: decision.scores });
  }
  return decision.chosen;
}

/**
 * The boss's Behaviour, asked by the combat step just before it picks the boss's enemy. Nothing is kept: no commit time, so it turns on an
 * enemy the step one is inside its circle.
 */
export function decideBoss(w: World, boss: Unit): UnitBehaviourId<'boss'> | null {
  const post = w.map.boss;
  const intruder = w.units.some(t => within(t, post, post.radius) && t.hp > 0 && t.garrison === undefined && enemies(w, boss.team, t.team) && !isStructureUnit(t.kind) && !inMerchantZone(t, w.map));
  return score(w, boss, 'boss', { intruder: intruder ? 1 : 0, offPost: distance(boss, post) > 0.05 ? 1 : 0 }, () => true);
}

/** Where an AI player's hurt hero, and its army with it, withdraws to. */
export function withdrawPoint(w: World, p: Player): Point {
  const base = home(w, p.id).base, factor = w.balance.tuning.ai.retreatBaseFactor;
  return { x: base.x * factor, z: base.z * factor };
}

/**
 * An AI player's hero. `fresh`: the AI has just thought (`stepAI`), so no commit time holds and the chosen order is written even when the
 * Behaviour is the same; otherwise it is written only when the Behaviour changes. A player's hero is never asked.
 */
export function decideHero(w: World, p: Player, hero: Unit, fresh = false) {
  if (w.kingdom || p.controller !== 'ai') return;
  const awareness = w.balance.tuning.combat.defaultAwareness;
  let near: Unit | undefined, nearest: number = awareness;
  for (const t of w.units) {
    if (!within(hero, t, nearest) || t.hp <= 0 || t.garrison !== undefined || !isArmyUnit(t.kind) || !enemies(w, p.id, t.team) || inMerchantZone(t, w.map)) continue;
    const d = distance(hero, t);
    if (d <= nearest) { near = t; nearest = d; }
  }
  const hurt = hero.hp < hero.maxHp * w.balance.aiDifficulties[p.difficulty].retreatHp;
  const chosen = score(w, hero, 'hero', { hasPlan: hero.aiGoal ? 1 : 0, enemyAtHand: near ? 1 : 0, hurt: hurt ? 1 : 0 }, () => true, fresh);
  const changed = chosen !== (hero.behaviour ?? 'hold');
  if (changed) {
    if (chosen === null || chosen === 'hold') { delete hero.behaviour; delete hero.behaviourSince; }
    else { hero.behaviour = chosen; hero.behaviourSince = w.time; }
  }
  const write = (order: Unit['order'], goal: Point) => { hero.order = order; hero.target = undefined; hero.goal = { x: goal.x, z: goal.z }; };
  if (chosen === 'withdraw') { if (changed || fresh) write('retreat', withdrawPoint(w, p)); }
  else if (chosen === 'march') { if (changed || fresh) write('advance', hero.aiGoal!); }
  else if (chosen === 'engage' && near && (changed || distance(near, hero.goal) > w.balance.utility.engageRetarget))
    write('advance', projectWalkable(near, w.map, w.structures, w.units, near));
}

/** Something the engine may strike from where it is, or walk to under its doctrine: a ram a Structure or a Gate with a clear passage, artillery an enemy between its minimum and its range. */
function targetAtHand(w: World, engine: Unit, r: Regiment | undefined) {
  const ram = hasUnitFlag(engine.kind, 'ram');
  const reach = ram ? Math.max(engine.range, r ? w.balance.doctrine[r.engagement].aggro : w.balance.tuning.combat.defaultAwareness) : engine.range;
  return w.units.some(t => within(engine, t, reach + FOOTPRINT_SLACK) && t.hp > 0 && (!ram || isStructureUnit(t.kind) || hasUnitFlag(t.kind, 'gate')) && enemies(w, engine.team, t.team) && !inMerchantZone(t, w.map) && targetGap(w, engine, t) <= reach
    && siegeTargetable(w, engine, t) && !(ram && hasUnitFlag(t.kind, 'gate') && defenderAtPassage(w, engine, t)));
}

/** The friend an engine pulls back to: the nearest troop of its Regiment that is no engine, else of its Team, else the hero; with none, the muster point. */
function refugeFor(w: World, engine: Unit): Point {
  let best: Unit | undefined, bestRank = 3, nearest = Infinity;
  for (const u of w.units) {
    if (u.hp <= 0 || u.team !== engine.team || u.garrison !== undefined || !isArmyUnit(u.kind) || isSiegeEngine(u.kind)) continue;
    const rank = !isTroopDefinition(u.kind) ? 2 : u.regiment === engine.regiment ? 0 : 1, d = distance(engine, u);
    if (rank < bestRank || rank === bestRank && d < nearest) { best = u; bestRank = rank; nearest = d; }
  }
  const to = best ?? home(w, engine.team).rally;
  return { x: to.x, z: to.z };
}

/** One siege engine's turn, and the effect of the Behaviour it has: the Regiment's goals were written before this, so `pullback` is written over them on every step. */
function stepEngine(w: World, u: Unit) {
  const r = w.regiments.find(group => group.team === u.team && group.index === u.regiment);
  const routing = isRouting(r) && !u.waiting;
  const standing = r?.order?.movement ?? r?.movement;
  const mayLeave = !routing && !u.tactical && (standing === 'advance' || standing === 'follow') && w.players[u.team]?.controller === 'ai';
  if (due(w, u) || u.behaviour === 'pullback' && !mayLeave) {
    const { engineDanger, engineEscort } = w.balance.utility.units;
    let threatened = false, escorted = false;
    const look = Math.max(engineDanger, engineEscort);
    if (mayLeave) for (const t of w.units) {
      if (!within(u, t, look) || t.hp <= 0 || t === u || t.garrison !== undefined || !isArmyUnit(t.kind) || isSiegeEngine(t.kind)) continue;
      if (enemies(w, u.team, t.team)) threatened ||= !isRangedTroopDefinition(t.kind) && distance(u, t) <= engineDanger;
      else if (t.team === u.team) escorted ||= distance(u, t) <= engineEscort;
    }
    // The order the engine is under, before any pull back of its own was written over it.
    const order = r && !u.tactical ? r.movement : u.order;
    const mayStrike = !routing && order !== 'move' && order !== 'retreat';
    const chosen = score(w, u, 'siege', { targetAtHand: mayStrike && targetAtHand(w, u, r) ? 1 : 0, threatened: threatened ? 1 : 0, escorted: escorted ? 1 : 0 },
      id => id === 'station' || (id === 'strike' ? mayStrike : mayLeave));
    if (chosen === 'pullback') {
      if (u.behaviour !== 'pullback') { u.behaviour = 'pullback'; u.behaviourSince = w.time; }
      u.refuge = refugeFor(w, u);
    } else if (u.behaviour === 'pullback') { delete u.behaviour; delete u.behaviourSince; delete u.refuge; }
  }
  if (u.behaviour === 'pullback' && u.refuge) {
    u.order = 'move'; u.goal = { ...u.refuge }; u.target = undefined; u.autoTarget = undefined;
  }
}

/** The turns of the siege engines and of the AI players' heroes, called at the end of `stepRegiments`. */
export function stepUnitBehaviours(w: World) {
  if (w.kingdom) return;
  for (const u of w.units) {
    if (u.hp <= 0) continue;
    if (isSiegeEngine(u.kind)) { if (u.garrison === undefined) timeDecision(() => stepEngine(w, u)); }
    else if (hasUnitFlag(u.kind, 'hero')) {
      const p = w.players[u.team];
      if (p?.controller !== 'ai') { delete u.behaviour; delete u.behaviourSince; delete u.aiGoal; }
      else if (w.aiEnabled && !p.eliminated && due(w, u)) timeDecision(() => decideHero(w, p, u));
    }
  }
}

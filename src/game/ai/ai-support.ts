import { hasUnitFlag, isSiegeEngine, isTroopDefinition, trainableTroopKinds } from '../units';
import { applyAiAction, type GameAction, type Player, type Unit, type World } from '../core';
import { unlocked } from '../economy';

/**
 * The AI plays through the same actions as a human (#195, ADR 0013): production counts and reserve, Regiment
 * membership, formation, engagement, priority and every order go through `applyAiAction` and its checks. The AI only sends
 * what it expects to be accepted; an observer (tests) sees each action and whether it was, and a refusal there is a defect.
 */
type AiActionObserver = (seat: number, action: GameAction, accepted: boolean) => void;
let aiActionObserver: AiActionObserver | undefined;
export function observeAiActions(observer: AiActionObserver): () => void {
  aiActionObserver = observer;
  return () => { if (aiActionObserver === observer) aiActionObserver = undefined; };
}
export function send(w: World, p: Player, action: GameAction): boolean {
  const accepted = applyAiAction(w, p.id, action);
  aiActionObserver?.(p.id, action, accepted);
  return accepted;
}
/** Bring the wave's counts to `counts` with roster actions: fewer first, so that the wave never passes its cap on the way. */
export function setProduction(w: World, p: Player, counts: Record<string, number>) {
  const kinds = Object.keys(counts);
  for (const kind of kinds) for (let n = p.production.counts[kind] ?? 0; n > counts[kind]; n--) send(w, p, { type: 'roster', kind, delta: -1 });
  for (const kind of kinds) for (let n = p.production.counts[kind] ?? 0; n < counts[kind]; n++) send(w, p, { type: 'roster', kind, delta: 1 });
}

/** The wave the AI wants from what it sees. `profile` (the planner path, #199) names the Balance composition the seat plays; without it the seat number picks one, as before. */
export function composition(w: World, p: Player, visible: Unit[], profile?: Record<string, number>) {
  const tuning = w.balance.tuning.ai;
  const preset = profile ? { ...profile } : p.id === 1
    ? { ...tuning.teamOneComposition }
    : p.id === 2
      ? { ...tuning.teamTwoComposition }
      : { ...tuning.otherComposition };
  const counts: Record<string, number> = Object.fromEntries(trainableTroopKinds().map(kind => [kind, preset[kind as keyof typeof preset] ?? 0]));
  const ranged = visible.filter(u => hasUnitFlag(u.kind, 'rangedTroop')).length;
  const cavalry = visible.filter(u => hasUnitFlag(u.kind, 'cavalry')).length;
  const infantry = visible.filter(u => hasUnitFlag(u.kind, 'frontline')).length;
  if (w.balance.aiDifficulties[p.difficulty].adapt) {
    if (cavalry >= tuning.cavalryAdaptThreshold && unlocked(w, p.id, 'musketeer')) Object.assign(counts, tuning.cavalryAdaptComposition);
    else if (ranged >= tuning.rangedAdaptThreshold && unlocked(w, p.id, 'knight')) Object.assign(counts, tuning.rangedAdaptComposition);
    else if (infantry >= tuning.infantryAdaptThreshold && infantry > ranged + cavalry) Object.assign(counts, tuning.infantryAdaptComposition);
  }
  const fallback = trainableTroopKinds().find(kind => hasUnitFlag(kind, 'frontline')) ?? trainableTroopKinds()[0];
  for (const kind of trainableTroopKinds()) if (!unlocked(w, p.id, kind)) {
    // A siege engine (#151) is not replaced by infantry while it is locked: the wave simply has none.
    if (!isSiegeEngine(kind)) counts[fallback] += counts[kind] ?? 0;
    counts[kind] = 0;
  }
  // Siege engines are a luxury: built only with gold to spare and an army to escort them, and only up to a small train of
  // each kind, not one more with every wave.
  const soldiers = w.units.filter(u => u.hp > 0 && u.team === p.id && isTroopDefinition(u.kind) && !isSiegeEngine(u.kind)).length;
  for (const kind of trainableTroopKinds()) if (isSiegeEngine(kind) && counts[kind]) {
    const alive = w.units.filter(u => u.hp > 0 && u.team === p.id && u.kind === kind).length;
    const affordable = p.gold >= tuning.siegeGoldThreshold && soldiers >= tuning.siegeArmyMinimum;
    counts[kind] = affordable ? Math.min(counts[kind], Math.max(0, tuning.siegeEngineCap - alive)) : 0;
  }
  return counts;
}

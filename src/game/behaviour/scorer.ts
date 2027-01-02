import type { BehaviourId, ConsiderationUse, CurveSpec, StanceDoctrine, StanceMark, StanceOrder, UtilityBalance } from '../balance';

/**
 * The Behaviour scorer of ADR 0014. Pure: it reads the `utility` Balance block and the Consideration values it is given
 * and returns a Behaviour. It uses `+ - * /`, comparisons, `min`, `max` and `abs` only, never a random number, a clock or a
 * transcendental function, so a server and a replay agree to the last digit. It does not know the World.
 */

export interface Situation {
  /** The player's order, which picks the Stance row. */
  order: StanceOrder;
  /** The Regiment's engagement doctrine, which picks the doctrine-fit row. */
  doctrine: StanceDoctrine;
  /** The value, 0 to 1, of each Consideration by name. A name that is missing counts as 0. */
  considerations: Readonly<Record<string, number>>;
  /** The Behaviour being done now, if any. */
  current?: BehaviourId;
  /** Seconds since `current` began. */
  elapsed?: number;
  /** A new order, the hero's death or a blow to the rear: the commit time does not hold. */
  waiveCommit?: boolean;
}

export interface BehaviourScore<Id extends string = BehaviourId> {
  id: Id;
  mark: StanceMark;
  /** weight * doctrine fit * product of the curved Considerations; 0 when forbidden (not scored). */
  score: number;
  /** The score as compared, with the inertia bonus on the current Behaviour. */
  compared: number;
  /** Each Consideration's raw value and its curved value, in the Behaviour's list order. */
  values: { consideration: string; raw: number; curved: number }[];
}

export interface Decision<Id extends string = BehaviourId> {
  /** The Behaviour to do; null only when the Stance leaves none. */
  chosen: Id | null;
  /** Why: `forced`, `committed` (the commit time holds the current one) or `scored`. */
  reason: 'forced' | 'committed' | 'scored' | 'none';
  /** Every Behaviour of the table, in table order, for the debug read-out. */
  scores: BehaviourScore<Id>[];
}

const clamp01 = (x: number): number => max(0, min(1, x));
function min(a: number, b: number): number { return a < b ? a : b; }
function max(a: number, b: number): number { return a > b ? a : b; }
function abs(a: number): number { return a < 0 ? -a : a; }

/** One response curve: the curve, then `invert`, then the `floor`; always 0 to 1. */
export function applyCurve(curve: CurveSpec, input: number): number {
  const x = clamp01(Number.isFinite(input) ? input : 0);
  let v: number;
  if (curve.kind === 'step') v = x > (curve.from ?? 0) ? 1 : 0;
  else if (curve.kind === 'logistic') {
    const s = (curve.steepness ?? 1) * (x - (curve.midpoint ?? 0.5));
    v = 0.5 + 0.5 * s / (1 + abs(s));
  } else {
    const from = curve.from ?? 0, to = curve.to ?? 1;
    const t = to === from ? 0 : clamp01((x - from) / (to - from));
    v = curve.kind === 'quadratic' ? t * t : t;
  }
  if (curve.invert) v = 1 - v;
  return max(curve.floor ?? 0, clamp01(v));
}

/** What the scorer scores: a Behaviour's id, weight and (Consideration, curve) pairs. */
export interface Scored<Id extends string> { id: Id; weight: number; considerations: readonly ConsiderationUse[] }

/** Score and choose for a Regiment: the Stance row of its order and the fit row of its doctrine. See ADR 0014 "Scoring, determinism and stability". */
export function decide(table: UtilityBalance, situation: Situation): Decision {
  const row = table.stance[situation.order];
  const fit = table.doctrineFit[situation.doctrine];
  return choose(table.behaviours, id => row[id] ?? 'forbidden', id => fit[id] ?? 1, table, situation);
}

/** The scorer itself, used for Regiments and for single units (#219): `markOf` says what is forbidden or forced, `fitOf` weighs. */
export function choose<Id extends string>(
  specs: readonly Scored<Id>[], markOf: (id: Id) => StanceMark, fitOf: (id: Id) => number,
  tuning: Pick<UtilityBalance, 'inertiaBonus' | 'commitSeconds'>,
  situation: Pick<Situation, 'considerations' | 'elapsed' | 'waiveCommit'> & { current?: Id },
): Decision<Id> {
  const inertia = 1 + tuning.inertiaBonus;
  const scores: BehaviourScore<Id>[] = [];
  let forced = -1;
  for (const spec of specs) {
    const mark = markOf(spec.id);
    const doctrineWeight = fitOf(spec.id);
    const values: BehaviourScore['values'] = [];
    let product = 1;
    for (const use of spec.considerations) {
      const raw = situation.considerations[use.consideration] ?? 0;
      const curved = applyCurve(use.curve, raw);
      values.push({ consideration: use.consideration, raw, curved });
      product *= curved;
    }
    const scored = mark !== 'forbidden' && doctrineWeight > 0;
    const score = scored ? spec.weight * doctrineWeight * product : 0;
    scores.push({ id: spec.id, mark: scored ? mark : 'forbidden', score, compared: spec.id === situation.current ? score * inertia : score, values });
    if (forced < 0 && scored && mark === 'forced') forced = scores.length - 1;
  }
  if (forced >= 0) return { chosen: scores[forced].id, reason: 'forced', scores };
  const allowed = (id: Id | undefined) => scores.find(s => s.id === id && s.mark !== 'forbidden');
  const current = allowed(situation.current);
  if (current && !situation.waiveCommit && (situation.elapsed ?? 0) < tuning.commitSeconds) return { chosen: current.id, reason: 'committed', scores };
  let best: BehaviourScore<Id> | undefined;
  for (const s of scores) if (s.mark !== 'forbidden' && (!best || s.compared > best.compared)) best = s;
  return { chosen: best?.id ?? null, reason: best ? 'scored' : 'none', scores };
}

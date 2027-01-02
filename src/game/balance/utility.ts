/** The Balance block `utility` (ADR 0014): the tables the Behaviour scorer reads, and the check that refuses a malformed one. */

export const BEHAVIOUR_IDS = ['hold', 'march', 'engage', 'charge', 'shoot', 'stepback', 'fallback', 'rout', 'rally', 'defend', 'pursue', 'regroup', 'garrison'] as const;
export type BehaviourId = typeof BEHAVIOUR_IDS[number];
/** The Behaviours of each kind of single unit (#219, ADR 0014 amendment 6), not keyed by any player order. */
export const UNIT_BEHAVIOUR_IDS = {
  siege: ['station', 'strike', 'pullback'], boss: ['guard', 'engage', 'return'], hero: ['hold', 'march', 'engage', 'withdraw'],
} as const;
export type UnitList = keyof typeof UNIT_BEHAVIOUR_IDS;
export type UnitBehaviourId<L extends UnitList = UnitList> = typeof UNIT_BEHAVIOUR_IDS[L][number];
/**
 * The Stance rows. `moveEngaged` is the row read for a standing Move while the Regiment is Engaged; the loop reads `<order>Engaged` when such a row exists. `stand` is the row of a Move that has
 * arrived and stands guard (ADR 0014 amendment 4).
 */
export const STANCE_ORDERS = ['move', 'moveEngaged', 'stand', 'advance', 'hold', 'attack', 'follow', 'retreat'] as const;
export type StanceOrder = typeof STANCE_ORDERS[number];
export const STANCE_DOCTRINES = ['aggressive', 'defensive', 'charge'] as const;
export type StanceDoctrine = typeof STANCE_DOCTRINES[number];
export const STANCE_MARKS = ['forbidden', 'allowed', 'forced'] as const;
export type StanceMark = typeof STANCE_MARKS[number];
export const CURVE_KINDS = ['linear', 'step', 'quadratic', 'logistic'] as const;
export type CurveKind = typeof CURVE_KINDS[number];

/** A response curve. `linear` and `quadratic` use `from` (default 0) and `to` (default 1); `step` is 1 above `from`, else 0; `logistic` uses `midpoint` and `steepness`. */
export interface CurveSpec { kind: CurveKind; from?: number; to?: number; midpoint?: number; steepness?: number; invert?: boolean; floor?: number }
export interface ConsiderationUse { consideration: string; curve: CurveSpec }
export interface BehaviourSpec { id: BehaviourId; weight: number; considerations: ConsiderationUse[] }
export interface UnitBehaviourSpec<L extends UnitList> { id: UnitBehaviourId<L>; weight: number; considerations: ConsiderationUse[] }
/** The tables of the single units: each list is scored in its order, an earlier Behaviour wins a tie. */
export interface UnitUtility {
  siege: UnitBehaviourSpec<'siege'>[];
  boss: UnitBehaviourSpec<'boss'>[];
  hero: UnitBehaviourSpec<'hero'>[];
  /** Metres from a siege engine within which an enemy melee troop or hero threatens it. */
  engineDanger: number;
  /** Metres from a siege engine within which a friendly troop or hero escorts it. */
  engineEscort: number;
}

/** The normalising numbers of the Considerations (ADR 0014, #185). The doctrine's `aggro` and `leash` and the `routing` radii are read where they already live, not copied here. */
export interface ConsiderationBalance {
  /** Metres from a Regiment's centre within which troops count for the local force ratio and the flank or rear threat. */
  forceRadius: number;
  /** Enemy proximity falls to 0 at this many times the doctrine's `leash`. */
  proximityFactor: number;
  /** Metres beyond home at which distance to base reaches 0. */
  homeFalloff: number;
  /** Metres from the nearest troop at which hero near reaches 0 (it is 1 within `routing.heroRadius`). */
  heroFalloff: number;
  /** The share of a flank blow's enemy power that counts in the flank or rear threat (a rear blow counts in full). */
  flankThreatWeight: number;
  /** Enemy closing (#187): a melee enemy this many metres (gap between bodies) from a ranged troop begins to count as closing; it counts in full just short of melee contact. */
  closingRadius: number;
  /** Base threat (#189): enemy troops within this many metres of the Keep, or inside the base square, are inside the walls. */
  defendRadius: number;
  /** Base threat (#189): enemy troops not inside the walls but within this many metres of the Gate are at the Gate. */
  gateRadius: number;
  /** Beaten enemy near (#190): enemy troops within this many metres of the Regiment's centre count; Routing ones are the beaten. */
  pursueRadius: number;
}

export interface UtilityBalance {
  inertiaBonus: number;
  commitSeconds: number;
  decisionTicks: number;
  /** At most this many Regiments with troops (or a garrison) take their turn at the Behaviour loop in one step; the rest wait for the next steps (#220, ADR 0014 "Spread"). */
  decisionsPerTick: number;
  /** A Regiment put off is never kept waiting more than this many steps: past it, it decides whatever the cap says. */
  decisionMaxWaitTicks: number;
  routBelow: number;
  /** Metres the nearest enemy must move from the goal an engaging Regiment is marching to before the goal follows it (#186): a route is worked out again for each new goal. */
  engageRetarget: number;
  /** Metres short of the nearest enemy that an engaging Regiment's centre is sent to, so its front rank meets the enemy instead of its whole block standing on it. */
  engageStandoff: number;
  /** Metres `stepback` moves a Regiment back (#187), and the distance behind it the Way back Consideration tests. */
  stepBackDistance: number;
  /** Metres `fallback` moves a losing Regiment toward home in one go (#188); it is cut short at home. */
  fallBackDistance: number;
  /** Metres inside the Gate (on its base side) where `defend` stands a Regiment when the enemy is at the Gate and not inside (#189). */
  gateHoldDepth: number;
  /** Metres from where a pursuit began at which the Regiment stops pursuing and goes back to its order (#190). */
  pursueLimit: number;
  /** Metres from the place of an Attack on a troop or hero (where it stood when ordered) beyond which the named target is given up and not chased (#227). */
  attackChaseLimit: number;
  /** A melee soldier that has got no nearer to its chosen enemy for this many seconds may choose another. */
  commitStallSeconds: number;
  /** Metres of a soldier's way in which a body starts a sidestep. */
  sidestepLookAhead: number;
  /** Seconds between two looks for a place by a soldier that is waiting for one. */
  dealBeatSeconds: number;
  /** Seconds without an enemy inside the walls or at the Gate after which troops the `garrison` Behaviour put up come down (#190). */
  garrisonQuiet: number;
  considerations: ConsiderationBalance;
  units: UnitUtility;
  /** Scored in this order; an earlier Behaviour wins a tie. */
  behaviours: BehaviourSpec[];
  /** Per order, the mark of each Behaviour; one not named is forbidden. */
  stance: Record<StanceOrder, Partial<Record<BehaviourId, StanceMark>>>;
  /** Per doctrine, a weight for each Behaviour; one not named weighs 1, 0 forbids it. */
  doctrineFit: Record<StanceDoctrine, Partial<Record<BehaviourId, number>>>;
}

const fail = (path: string, problem: string): never => { throw new Error(`Balance ${path} ${problem}`); };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown, path: string): Record<string, unknown> => isRecord(value) ? value : fail(path, 'must be an object');
const number = (value: unknown, path: string, min = 0, max = Infinity): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value
    : fail(path, `must be a number${max === Infinity ? ` of at least ${min}` : ` from ${min} to ${max}`}`);
const positive = (value: unknown, path: string): number => { const n = number(value, path); return n > 0 ? n : fail(path, 'must be greater than 0'); };
const oneOf = <T extends string>(value: unknown, list: readonly T[], path: string): T =>
  typeof value === 'string' && (list as readonly string[]).includes(value) ? value as T : fail(path, `must be one of ${list.join(', ')}`);
function onlyKeys(obj: Record<string, unknown>, list: readonly string[], path: string) {
  for (const key of Object.keys(obj)) if (!list.includes(key)) fail(`${path}.${key}`, `is not a known name (${list.join(', ')})`);
}

function curve(value: unknown, path: string): CurveSpec {
  const raw = record(value, path);
  const kind = oneOf(raw.kind, CURVE_KINDS, `${path}.kind`);
  onlyKeys(raw, ['kind', 'from', 'to', 'midpoint', 'steepness', 'invert', 'floor'], path);
  const out: CurveSpec = { kind };
  for (const key of ['from', 'to', 'midpoint', 'floor'] as const) if (raw[key] !== undefined) out[key] = number(raw[key], `${path}.${key}`, 0, 1);
  if (raw.steepness !== undefined) out.steepness = number(raw.steepness, `${path}.steepness`);
  if (raw.invert !== undefined) { if (typeof raw.invert !== 'boolean') fail(`${path}.invert`, 'must be true or false'); out.invert = raw.invert as boolean; }
  if (kind === 'logistic' && (out.midpoint === undefined || out.steepness === undefined)) fail(path, 'logistic curve needs midpoint and steepness');
  if ((kind === 'linear' || kind === 'quadratic') && (out.from ?? 0) === (out.to ?? 1)) fail(path, `${kind} curve needs from and to to differ`);
  if (kind === 'step' && out.from === undefined) fail(path, 'step curve needs from');
  return out;
}

function uses(value: unknown, path: string): ConsiderationUse[] {
  if (!Array.isArray(value)) fail(path, 'must be a list');
  return (value as unknown[]).map((use, i) => {
    const usePath = `${path}[${i}]`;
    const parts = record(use, usePath);
    if (typeof parts.consideration !== 'string' || !parts.consideration) fail(`${usePath}.consideration`, 'must be a name');
    return { consideration: parts.consideration as string, curve: curve(parts.curve, `${usePath}.curve`) };
  });
}

function unitList<L extends UnitList>(value: unknown, list: L): UnitBehaviourSpec<L>[] {
  const path = `utility.units.${list}`;
  if (!Array.isArray(value)) fail(path, 'must be a list');
  const seen = new Set<string>();
  return (value as unknown[]).map((item, index) => {
    const entryPath = `${path}[${index}]`;
    const entry = record(item, entryPath);
    const id = oneOf<UnitBehaviourId<L>>(entry.id, UNIT_BEHAVIOUR_IDS[list], `${entryPath}.id`);
    if (seen.has(id)) fail(`${entryPath}.id`, `repeats ${id}`);
    seen.add(id);
    return { id, weight: number(entry.weight, `${entryPath}.weight`), considerations: uses(entry.considerations, `${entryPath}.considerations`) };
  });
}

/** Check a `utility` block and return it typed; throws an Error naming the first bad entry. */
export function validateUtility(value: unknown): UtilityBalance {
  const raw = record(value, 'utility');
  if ('switches' in raw) fail('utility.switches', 'is gone (#192, ADR 0014): every Regiment behaves by the Utility AI; remove it');
  if (!Array.isArray(raw.behaviours)) fail('utility.behaviours', 'must be a list');
  const seen = new Set<string>();
  const behaviours = (raw.behaviours as unknown[]).map((item, index): BehaviourSpec => {
    const path = `utility.behaviours[${index}]`;
    const entry = record(item, path);
    const id = oneOf(entry.id, BEHAVIOUR_IDS, `${path}.id`);
    if (seen.has(id)) fail(`${path}.id`, `repeats ${id}`);
    seen.add(id);
    return { id, weight: number(entry.weight, `${path}.weight`), considerations: uses(entry.considerations, `${path}.considerations`) };
  });
  // Rout breaks only at Cohesion <= `routBelow` (ADR 0014): the Cohesion curve of `rout` is a step at that value, so the two cannot drift apart.
  const routBelow = number(raw.routBelow, 'utility.routBelow', 0, 100);
  const routSpec = behaviours.find(b => b.id === 'rout');
  routSpec?.considerations.forEach((use, i) => {
    if (use.consideration === 'cohesion' && use.curve.kind === 'step' && Math.abs((use.curve.from ?? 0) - routBelow / 100) > 1e-12)
      fail(`utility.behaviours[${behaviours.indexOf(routSpec)}].considerations[${i}].curve.from`, `must be utility.routBelow / 100 (${routBelow / 100})`);
  });
  const stanceRaw = record(raw.stance, 'utility.stance');
  onlyKeys(stanceRaw, STANCE_ORDERS, 'utility.stance');
  const stance = {} as UtilityBalance['stance'];
  for (const order of STANCE_ORDERS) {
    const row = record(stanceRaw[order], `utility.stance.${order}`);
    onlyKeys(row, BEHAVIOUR_IDS, `utility.stance.${order}`);
    stance[order] = {};
    for (const [id, mark] of Object.entries(row)) stance[order][id as BehaviourId] = oneOf(mark, STANCE_MARKS, `utility.stance.${order}.${id}`);
  }
  const fitRaw = record(raw.doctrineFit, 'utility.doctrineFit');
  onlyKeys(fitRaw, STANCE_DOCTRINES, 'utility.doctrineFit');
  const doctrineFit = {} as UtilityBalance['doctrineFit'];
  for (const doctrine of STANCE_DOCTRINES) {
    const row = record(fitRaw[doctrine], `utility.doctrineFit.${doctrine}`);
    onlyKeys(row, BEHAVIOUR_IDS, `utility.doctrineFit.${doctrine}`);
    doctrineFit[doctrine] = {};
    for (const [id, weight] of Object.entries(row)) doctrineFit[doctrine][id as BehaviourId] = number(weight, `utility.doctrineFit.${doctrine}.${id}`);
  }
  const decisionTicks = number(raw.decisionTicks, 'utility.decisionTicks', 1);
  if (!Number.isInteger(decisionTicks)) fail('utility.decisionTicks', 'must be a whole number of at least 1');
  const decisionsPerTick = number(raw.decisionsPerTick, 'utility.decisionsPerTick', 1);
  if (!Number.isInteger(decisionsPerTick)) fail('utility.decisionsPerTick', 'must be a whole number of at least 1');
  const decisionMaxWaitTicks = number(raw.decisionMaxWaitTicks, 'utility.decisionMaxWaitTicks', 1);
  if (!Number.isInteger(decisionMaxWaitTicks)) fail('utility.decisionMaxWaitTicks', 'must be a whole number of at least 1');
  const c = record(raw.considerations, 'utility.considerations');
  onlyKeys(c, ['forceRadius', 'proximityFactor', 'homeFalloff', 'heroFalloff', 'flankThreatWeight', 'closingRadius', 'defendRadius', 'gateRadius', 'pursueRadius'], 'utility.considerations');
  const considerations: ConsiderationBalance = {
    forceRadius: positive(c.forceRadius, 'utility.considerations.forceRadius'),
    proximityFactor: number(c.proximityFactor, 'utility.considerations.proximityFactor', 1),
    homeFalloff: positive(c.homeFalloff, 'utility.considerations.homeFalloff'),
    heroFalloff: positive(c.heroFalloff, 'utility.considerations.heroFalloff'),
    flankThreatWeight: number(c.flankThreatWeight, 'utility.considerations.flankThreatWeight', 0, 1),
    closingRadius: positive(c.closingRadius, 'utility.considerations.closingRadius'),
    defendRadius: positive(c.defendRadius, 'utility.considerations.defendRadius'),
    gateRadius: positive(c.gateRadius, 'utility.considerations.gateRadius'),
    pursueRadius: positive(c.pursueRadius, 'utility.considerations.pursueRadius'),
  };
  const u = record(raw.units, 'utility.units');
  onlyKeys(u, ['siege', 'boss', 'hero', 'engineDanger', 'engineEscort'], 'utility.units');
  const units: UnitUtility = {
    siege: unitList(u.siege, 'siege'), boss: unitList(u.boss, 'boss'), hero: unitList(u.hero, 'hero'),
    engineDanger: positive(u.engineDanger, 'utility.units.engineDanger'),
    engineEscort: positive(u.engineEscort, 'utility.units.engineEscort'),
  };
  return {
    inertiaBonus: number(raw.inertiaBonus, 'utility.inertiaBonus'),
    commitSeconds: number(raw.commitSeconds, 'utility.commitSeconds'),
    decisionTicks, decisionsPerTick, decisionMaxWaitTicks,
    routBelow,
    engageRetarget: positive(raw.engageRetarget, 'utility.engageRetarget'),
    engageStandoff: number(raw.engageStandoff, 'utility.engageStandoff'),
    stepBackDistance: positive(raw.stepBackDistance, 'utility.stepBackDistance'),
    fallBackDistance: positive(raw.fallBackDistance, 'utility.fallBackDistance'),
    gateHoldDepth: number(raw.gateHoldDepth, 'utility.gateHoldDepth'),
    pursueLimit: positive(raw.pursueLimit, 'utility.pursueLimit'),
    attackChaseLimit: positive(raw.attackChaseLimit, 'utility.attackChaseLimit'),
    commitStallSeconds: positive(raw.commitStallSeconds, 'utility.commitStallSeconds'),
    sidestepLookAhead: positive(raw.sidestepLookAhead, 'utility.sidestepLookAhead'),
    dealBeatSeconds: positive(raw.dealBeatSeconds, 'utility.dealBeatSeconds'),
    garrisonQuiet: number(raw.garrisonQuiet, 'utility.garrisonQuiet'),
    considerations, units, behaviours, stance, doctrineFit,
  };
}

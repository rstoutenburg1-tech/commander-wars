import assert from 'node:assert/strict';
import test from 'node:test';
import { BALANCES, registerBalance, validateUtility, type Balance, type BehaviourId, type CurveSpec, type UtilityBalance } from '../src/game/balance';
import { applyCurve, decide, type Situation } from '../src/game/behaviour';

const lin: CurveSpec = { kind: 'linear' };
/** A toy table: three Behaviours, an Advance row that allows all, a Hold row that allows only `hold`. */
function toy(extra: Partial<UtilityBalance> = {}): UtilityBalance {
  return {
    inertiaBonus: 0.25, commitSeconds: 1.5, decisionTicks: 5, decisionsPerTick: 3, decisionMaxWaitTicks: 6, routBelow: 0,
    considerations: { forceRadius: 40, proximityFactor: 3, homeFalloff: 60, heroFalloff: 60, flankThreatWeight: 0.5 },
    switches: { engageHold: false, attackedOnMarch: false, shoot: false, routing: false, defendBase: false, pursue: false, regroupGarrison: false },
    behaviours: [
      { id: 'hold', weight: 0.5, considerations: [] },
      { id: 'march', weight: 2, considerations: [{ consideration: 'a', curve: lin }, { consideration: 'b', curve: lin }] },
      { id: 'engage', weight: 1, considerations: [{ consideration: 'a', curve: lin }] },
    ],
    stance: {
      move: { march: 'forced' }, advance: { hold: 'allowed', march: 'allowed', engage: 'allowed' },
      hold: { hold: 'allowed' }, attack: { march: 'allowed', engage: 'allowed' }, follow: { hold: 'allowed' }, retreat: { engage: 'forced' },
    },
    doctrineFit: { aggressive: {}, defensive: {}, charge: {} },
    ...extra,
  };
}
const sit = (considerations: Record<string, number>, rest: Partial<Situation> = {}): Situation => ({ order: 'advance', doctrine: 'aggressive', considerations, ...rest });
const score = (d: ReturnType<typeof decide>, id: BehaviourId) => d.scores.find(s => s.id === id)!.score;

test('a score is the weight times the product of the curved Considerations', () => {
  const d = decide(toy(), sit({ a: 0.5, b: 0.4 }));
  assert.equal(score(d, 'march'), 2 * 0.5 * 0.4);
  assert.equal(score(d, 'engage'), 0.5);
  assert.equal(score(d, 'hold'), 0.5, 'no Considerations: the weight alone');
  assert.deepEqual(d.scores[1].values.map(v => [v.consideration, v.raw, v.curved]), [['a', 0.5, 0.5], ['b', 0.4, 0.4]]);
  assert.equal(score(decide(toy(), sit({ a: 0.5 })), 'march'), 0, 'a missing Consideration counts as 0');
});

test('each response curve', () => {
  assert.equal(applyCurve({ kind: 'linear', from: 0.2, to: 0.6 }, 0.1), 0);
  assert.ok(Math.abs(applyCurve({ kind: 'linear', from: 0.2, to: 0.6 }, 0.4) - 0.5) < 1e-12);
  assert.equal(applyCurve({ kind: 'linear', from: 0.2, to: 0.6 }, 0.9), 1);
  assert.equal(applyCurve({ kind: 'linear', from: 1, to: 0 }, 0.25), 0.75, 'from above to falls');
  assert.equal(applyCurve({ kind: 'quadratic' }, 0.5), 0.25);
  assert.equal(applyCurve({ kind: 'step', from: 0.5 }, 0.5), 0, 'a step is 1 only above its threshold');
  assert.equal(applyCurve({ kind: 'step', from: 0.5 }, 0.51), 1);
  assert.equal(applyCurve({ kind: 'step', from: 0, invert: true }, 0), 1, 'inverted step at 0: at or below');
  assert.equal(applyCurve({ kind: 'step', from: 0, invert: true }, 0.01), 0);
  assert.equal(applyCurve({ kind: 'logistic', midpoint: 0.5, steepness: 10 }, 0.5), 0.5);
  assert.equal(applyCurve({ kind: 'logistic', midpoint: 0.5, steepness: 10 }, 0.6), 0.5 + 0.5 * 1 / 2, 's = 1 gives 0.75');
  assert.ok(applyCurve({ kind: 'logistic', midpoint: 0.5, steepness: 10 }, 0) < 0.1);
  assert.equal(applyCurve({ kind: 'linear', invert: true }, 0.25), 0.75);
  assert.equal(applyCurve({ kind: 'linear', floor: 0.2 }, 0), 0.2, 'a floor lowers but never zeroes');
  assert.equal(applyCurve({ kind: 'linear', invert: true, floor: 0.2 }, 1), 0.2);
  assert.equal(applyCurve(lin, 7), 1, 'inputs are held to 0..1');
  assert.equal(applyCurve(lin, NaN), 0);
});

test('the highest score wins and a tie goes to the earlier Behaviour', () => {
  assert.equal(decide(toy(), sit({ a: 1, b: 1 })).chosen, 'march');
  assert.equal(decide(toy(), sit({ a: 0, b: 0 })).chosen, 'hold', 'the floor weight wins when the rest score nothing');
  // march 2*a*b = 0.5 ties engage 1*a = 0.5 and hold 0.5: the first listed wins
  const tied = decide(toy(), sit({ a: 0.5, b: 0.5 }));
  assert.equal(score(tied, 'march'), 0.5); assert.equal(score(tied, 'engage'), 0.5);
  assert.equal(tied.chosen, 'hold');
  const reordered = toy(); reordered.behaviours = [reordered.behaviours[1], reordered.behaviours[2], reordered.behaviours[0]];
  assert.equal(decide(reordered, sit({ a: 0.5, b: 0.5 })).chosen, 'march');
  assert.equal(decide(toy(), sit({ a: 0, b: 0 }, { order: 'attack' })).chosen, 'march', 'an all-zero tie among allowed ones goes to the first allowed');
});

test('the inertia bonus lifts the current Behaviour only in the comparison', () => {
  const s = { a: 0.5, b: 0.5 }; // engage 0.5 vs hold 0.5
  const t = toy(); t.behaviours[1].weight = 0;
  assert.equal(decide(t, sit(s, { current: 'engage', elapsed: 9 })).chosen, 'engage', '0.5 * 1.25 beats hold at 0.5');
  assert.equal(decide(t, sit(s, { current: 'hold', elapsed: 9 })).chosen, 'hold');
  const d = decide(t, sit({ a: 0.55, b: 0 }, { current: 'hold', elapsed: 9 }));
  assert.equal(d.chosen, 'hold', '0.5 * 1.25 = 0.625 beats 0.55');
  assert.equal(score(d, 'hold'), 0.5, 'the shown score is unlifted');
  assert.equal(decide(t, sit({ a: 0.7, b: 0 }, { current: 'hold', elapsed: 9 })).chosen, 'engage', 'a clear lead still wins');
  const zero = decide(t, sit({ a: 0, b: 0 }, { current: 'engage', elapsed: 9 }));
  assert.equal(zero.scores[2].compared, 0, 'it cannot lift a zero product');
  assert.equal(zero.chosen, 'hold');
});

test('the minimum commit time holds the current Behaviour until it passes or is waived', () => {
  const hi = { a: 1, b: 1 };
  assert.deepEqual([decide(toy(), sit(hi, { current: 'hold', elapsed: 1.4 })).chosen, decide(toy(), sit(hi, { current: 'hold', elapsed: 1.4 })).reason], ['hold', 'committed']);
  assert.equal(decide(toy(), sit(hi, { current: 'hold', elapsed: 1.5 })).chosen, 'march', 'the commit ends at commitSeconds');
  assert.equal(decide(toy(), sit(hi, { current: 'hold', elapsed: 0, waiveCommit: true })).chosen, 'march', 'a new order or hero death waives it');
  assert.equal(decide(toy(), sit(hi, { current: 'hold' })).chosen, 'hold', 'no elapsed time given: just begun');
  assert.equal(decide(toy(), sit(hi, { current: 'engage', elapsed: 0.1, order: 'hold' })).chosen, 'hold', 'a Behaviour the Stance forbids ends at once');
});

test('forbidden and forced Behaviours', () => {
  const hi = { a: 1, b: 1 };
  const held = decide(toy(), sit(hi, { order: 'hold' }));
  assert.equal(held.chosen, 'hold', 'a Hold never advances');
  assert.equal(held.scores.find(s => s.id === 'march')!.mark, 'forbidden');
  assert.equal(score(held, 'march'), 0, 'a forbidden Behaviour is not scored');
  const moving = decide(toy(), sit({ a: 0, b: 0 }, { order: 'move', current: 'hold', elapsed: 99 }));
  assert.deepEqual([moving.chosen, moving.reason], ['march', 'forced'], 'forced even when it scores nothing');
  const retreat = decide(toy(), sit({ a: 0, b: 0 }, { order: 'retreat', current: 'hold', elapsed: 0 }));
  assert.equal(retreat.chosen, 'engage', 'the commit time does not stop a forced Behaviour');
  const none = decide(toy(), sit(hi, { order: 'follow', doctrine: 'defensive' }));
  assert.equal(none.chosen, 'hold');
  const t = toy({ doctrineFit: { aggressive: {}, defensive: { hold: 0 }, charge: {} } });
  const empty = decide(t, sit(hi, { order: 'follow', doctrine: 'defensive' }));
  assert.deepEqual([empty.chosen, empty.reason], [null, 'none'], 'a doctrine weight of 0 forbids');
  assert.equal(decide(t, sit(hi, { doctrine: 'defensive' })).chosen, 'march');
});

test('the doctrine weights the allowed Behaviours', () => {
  const t = toy({ doctrineFit: { aggressive: { engage: 3 }, defensive: {}, charge: {} } });
  assert.equal(decide(t, sit({ a: 1, b: 0.8 })).chosen, 'engage', 'march 1.6, engage 3');
  assert.equal(decide(toy(), sit({ a: 1, b: 0.8 })).chosen, 'march');
});

test('the same input gives the same output every time, and nothing is mutated', () => {
  const table = toy(); const frozen = structuredClone(table);
  const input = sit({ a: 0.37, b: 0.91 }, { current: 'engage', elapsed: 0.7 });
  const first = JSON.stringify(decide(table, input));
  for (let i = 0; i < 50; i++) assert.equal(JSON.stringify(decide(table, input)), first);
  assert.deepEqual(table, frozen);
  const source = `${decide}${applyCurve}`;
  assert.doesNotMatch(source, /Math\.(random|exp|log|pow|sin|cos|atan|tan|sqrt)|Date|performance/);
});

test('the default Balance utility block validates and the default Stance matches ADR 0014', () => {
  const u = BALANCES.default.utility;
  assert.deepEqual(validateUtility(u), u);
  assert.deepEqual(Object.values(u.switches), [false, false, false, false, false, false, false], 'every group switch is off');
  assert.deepEqual(u.behaviours.map(b => b.id), ['hold', 'march', 'engage', 'charge', 'shoot', 'stepback', 'fallback', 'rout', 'rally', 'defend', 'pursue', 'regroup', 'garrison']);
  assert.equal(u.stance.move.march, 'forced');
  assert.equal(u.stance.retreat.fallback, 'forced');
  assert.equal(u.stance.hold.march, undefined, 'a Hold forbids marching');
  assert.equal(u.stance.attack.fallback, undefined, 'an Attack is never given up');
  assert.equal(u.stance.follow.defend, 'allowed');
  assert.equal(u.stance.hold.defend, undefined, 'a Hold stays held at home');
  for (const [order, row] of Object.entries(u.stance)) assert.deepEqual([row.rout, row.rally], [order === 'retreat' ? undefined : 'allowed', 'allowed'], `${order}: a Regiment already retreating does not rout (owner, 2026-12-19, #188)`);
  assert.equal(u.doctrineFit.defensive.charge, 0);
  assert.equal(u.doctrineFit.defensive.pursue, 0);
});

test('the Balance schema refuses a malformed utility block with a message', t => {
  const bad = (mutate: (u: any) => void, message: RegExp) => {
    const u = structuredClone(BALANCES.default.utility) as any; mutate(u);
    assert.throws(() => validateUtility(u), message);
    const balance = structuredClone(BALANCES.default) as Balance; mutate(balance.utility);
    assert.throws(() => registerBalance('malformed', balance), message, 'registerBalance refuses it too');
    assert.equal(Object.hasOwn(BALANCES, 'malformed'), false);
  };
  assert.throws(() => validateUtility(undefined), /Balance utility must be an object/);
  bad(u => { u.inertiaBonus = -1; }, /utility\.inertiaBonus must be a number of at least 0/);
  bad(u => { u.commitSeconds = 'soon'; }, /utility\.commitSeconds/);
  bad(u => { u.decisionTicks = 2.5; }, /utility\.decisionTicks must be a whole number/);
  bad(u => { u.routBelow = 101; }, /utility\.routBelow must be a number from 0 to 100/);
  bad(u => { u.switches.engageHold = 1; }, /utility\.switches\.engageHold must be true or false/);
  bad(u => { u.switches.extra = true; }, /utility\.switches\.extra is not a known name/);
  bad(u => { delete u.stance.hold; }, /utility\.stance\.hold must be an object/);
  bad(u => { u.stance.hold.hold = 'maybe'; }, /utility\.stance\.hold\.hold must be one of forbidden, allowed, forced/);
  bad(u => { u.stance.hold.dance = 'allowed'; }, /utility\.stance\.hold\.dance is not a known name/);
  bad(u => { u.doctrineFit.aggressive.engage = -1; }, /utility\.doctrineFit\.aggressive\.engage must be a number of at least 0/);
  bad(u => { u.behaviours[1].id = 'hold'; }, /utility\.behaviours\[1\]\.id repeats hold/);
  bad(u => { u.behaviours[0].weight = Infinity; }, /utility\.behaviours\[0\]\.weight/);
  bad(u => { u.behaviours[0].considerations = [{ consideration: 'x', curve: { kind: 'sine' } }]; }, /considerations\[0\]\.curve\.kind must be one of linear, step, quadratic, logistic/);
  bad(u => { u.behaviours[0].considerations = [{ consideration: 'x', curve: { kind: 'logistic', midpoint: 0.5 } }]; }, /logistic curve needs midpoint and steepness/);
  bad(u => { u.behaviours[0].considerations = [{ consideration: 'x', curve: { kind: 'linear', from: 0.4, to: 0.4 } }]; }, /from and to to differ/);
  bad(u => { u.behaviours[0].considerations = [{ consideration: 'x', curve: { kind: 'linear', floor: 2 } }]; }, /curve\.floor must be a number from 0 to 1/);
  bad(u => { u.behaviours[0].considerations = [{ consideration: '', curve: { kind: 'linear' } }]; }, /consideration must be a name/);
  t.diagnostic('every case threw with a path in the message');
});

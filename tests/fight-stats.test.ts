import assert from 'node:assert/strict';
import test from 'node:test';
import { changesPerRegimentMinute, comparisonRows, parseGroups, renderConsoleTable, renderMarkdownTable, renderTopConsiderations, routLengths, summariseSide, type FightResult } from './fixtures/fight-stats';
import { applyOverride, pickExtended, pickVariations, VARIATIONS } from './fixtures/fight-harness';
import { BALANCES } from '../src/game/balance';
import { pacingFailures, spread, winnerCounts } from './fixtures/fight-stats';

// Pure helpers of the fight harness (#191). No match is played here; the bulk run is `pnpm fights:harness`.

test('rout length runs from the break to the rally or the destruction, and a rout still going is open', () => {
  const routs = routLengths([
    { time: 10, regiment: '0:1', kind: 'rout' }, { time: 40, regiment: '0:1', kind: 'rally' },
    { time: 20, regiment: '1:0', kind: 'rout' }, { time: 25, regiment: '1:0', kind: 'destroyed' },
    { time: 90, regiment: '2:2', kind: 'rout' }, { time: 100, regiment: '2:2', kind: 'rout' },
    { time: 50, regiment: '0:1', kind: 'rout' },
  ], 120);
  assert.deepEqual(routs.map(r => [r.regiment, r.seconds, r.outcome]), [['0:1', 30, 'rallied'], ['1:0', 5, 'destroyed'], ['0:1', 70, 'open'], ['2:2', 30, 'open']]);
});

test('a rally with no rout before it is ignored', () => assert.deepEqual(routLengths([{ time: 5, regiment: '0:0', kind: 'rally' }], 10), []));

const result = (side: string, routSeconds: number[], changes: number, minutes: number, maxMs = 2, decision = { meanMs: 0.1, maxMs: 0.5, worstTick: 0, over2Ms: 0 }): FightResult => ({
  variation: 'v', side, layout: 'l', difficulties: [], length: 100, finished: true, winnerSeat: 0,
  routs: routSeconds.map((seconds, i) => ({ regiment: `0:${i}`, start: 0, end: seconds, seconds, outcome: 'rallied' as const })),
  behaviourChanges: changes, regimentMinutes: minutes, tick: { ticks: 10, meanMs: 1, p95Ms: 1.5, maxMs }, decision, considerations: {}, wallSeconds: 1,
});

test('a side summary pools routs and rates over its matches', () => {
  const s = summariseSide([result('new', [10, 30], 6, 3, 4), result('new', [50], 0, 1, 9)]);
  assert.equal(s.routs, 3); assert.equal(s.routsPerMatch, 1.5); assert.equal(s.meanRoutSeconds, 30); assert.equal(s.medianRoutSeconds, 30); assert.equal(s.maxRoutSeconds, 50);
  assert.equal(s.changesPerRegimentMinute, 1.5); assert.equal(s.maxTickMs, 9);
  assert.equal(changesPerRegimentMinute(result('x', [], 5, 0)), 0);
  assert.equal(summariseSide([]).routs, 0);
});

test('the tables put old beside new with the difference', () => {
  const rows = comparisonRows(summariseSide([result('old', [10], 0, 2)]), summariseSide([result('new', [30, 30], 4, 2)]));
  const routs = rows.find(r => r.metric === 'routs (total)')!;
  assert.deepEqual([routs.old, routs.new, routs.delta], ['1', '2', '+1']);
  assert.match(renderConsoleTable(rows, { old: 'old', new: 'new (engageHold)' }), /routs \(total\)\s+1\s+2\s+\+1/);
  assert.match(renderMarkdownTable(rows, { old: 'old', new: 'new' }), /\| routs \(total\) \| 1 \| 2 \| \+1 \|/);
});

test('switch groups are checked against the names the Balance has, and all means all', () => {
  assert.deepEqual(parseGroups('engageHold, shoot', ['engageHold', 'shoot', 'pursue']), ['engageHold', 'shoot']);
  assert.deepEqual(parseGroups('all', ['a', 'b']), ['a', 'b']);
  assert.throws(() => parseGroups('nope', ['a']), /Unknown switch group/);
});

test('set-ups are picked deterministically from a fixed list', () => {
  assert.deepEqual(pickVariations(4, 2).map(v => v.name), pickVariations(4, 2).map(v => v.name));
  assert.equal(pickVariations(100).length, VARIATIONS.length);
  assert.equal(pickVariations(2, VARIATIONS.length)[0].name, VARIATIONS[0].name);
  assert.equal(new Set(VARIATIONS.map(v => v.name)).size, VARIATIONS.length);
});

test('decision time: the mean of the match means and the worst tick of any match, on its own rows beside the whole-step time (#187)', () => {
  const s = summariseSide([result('new', [], 0, 1, 4, { meanMs: 0.2, maxMs: 1.5, worstTick: 0, over2Ms: 0 }), result('new', [], 0, 1, 9, { meanMs: 0.4, maxMs: 3, worstTick: 7, over2Ms: 2 })]);
  assert.ok(Math.abs(s.meanDecisionMs - 0.3) < 1e-12); assert.equal(s.maxDecisionMs, 3);
  assert.equal(s.maxTickMs, 9, 'the whole-step figures are unchanged');
  assert.equal(summariseSide([]).meanDecisionMs, 0); assert.equal(summariseSide([]).maxDecisionMs, 0);
  const rows = comparisonRows(summariseSide([result('old', [], 0, 1, 2, { meanMs: 0, maxMs: 0, worstTick: 0, over2Ms: 0 })]), s);
  const mean = rows.find(r => r.metric.startsWith('decision time per tick, mean'))!, worst = rows.find(r => r.metric.startsWith('decision time per tick, worst'))!;
  assert.deepEqual([mean.old, mean.new, mean.delta], ['0.0000', '0.3000', '+0.3000']);
  assert.deepEqual([worst.old, worst.new, worst.delta], ['0.000', '3.000', '+3.000']);
  assert.match(renderConsoleTable(rows, { old: 'old', new: 'new' }), /decision time per tick, worst tick/);
});

test('the dearest Considerations are ranked by their pooled cost per tick (#220)', () => {
  const a = { ...result('new', [], 0, 1), considerations: { forceRatio: { totalMs: 2, calls: 4, maxMs: 1 }, enemyProximity: { totalMs: 6, calls: 4, maxMs: 3 }, view: { totalMs: 1, calls: 4, maxMs: 0.5 } } };
  const b = { ...result('new', [], 0, 1), considerations: { forceRatio: { totalMs: 3, calls: 4, maxMs: 2 }, cohesion: { totalMs: 0, calls: 4, maxMs: 0 } } };
  const top = summariseSide([a, b]).topConsiderations; // 20 ticks over the two matches, 12 ms in all
  assert.deepEqual(top.map(c => c.id), ['enemyProximity', 'forceRatio', 'view', 'cohesion']);
  assert.ok(Math.abs(top[0].msPerTick - 0.3) < 1e-12); assert.ok(Math.abs(top[1].msPerTick - 0.25) < 1e-12);
  assert.ok(Math.abs(top[0].share - 0.5) < 1e-12); assert.equal(top[1].maxMs, 2);
  assert.match(renderTopConsiderations(top, 2), /^enemyProximity 0\.3000 ms\/tick \(50%, dearest call 3\.000 ms\), forceRatio 0\.2500 ms\/tick/);
  assert.equal(renderTopConsiderations([]), 'none');
});

test('the warm figures sit beside the worst tick and pool over the matches that have a second play; ticks over 2 ms are counted with those that had a collection (#220)', () => {
  const a = { ...result('new', [], 0, 1), decision: { meanMs: 0.4, maxMs: 6, worstTick: 0, over2Ms: 5, over2Gc: 2, warm: { meanMs: 0.3, maxMs: 2.5, worstTick: 9, over2Ms: 1, over2Gc: 1 } } };
  const b = { ...result('new', [], 0, 1), decision: { meanMs: 0.5, maxMs: 4, worstTick: 3, over2Ms: 2, over2Gc: 0, warm: { meanMs: 0.2, maxMs: 1.8, worstTick: 5, over2Ms: 0 } } };
  const s = summariseSide([a, b]);
  assert.equal(s.maxDecisionMs, 6); assert.equal(s.maxWarmDecisionMs, 2.5); assert.ok(Math.abs(s.meanWarmDecisionMs - 0.25) < 1e-12);
  assert.equal(s.over2Ms, 7); assert.equal(s.over2Gc, 2);
  assert.equal(summariseSide([result('old', [], 0, 1)]).maxWarmDecisionMs, 0, 'no second play, no warm figure');
  const rows = comparisonRows(summariseSide([result('old', [], 0, 1)]), s);
  assert.deepEqual(rows.filter(r => /warm|garbage/.test(r.metric)).map(r => r.new), ['2.500', '0.2500', '2']);
});

// The tuning pass (#221).

test('spread gives the mean, the sample standard deviation, the minimum and the maximum', () => {
  const s = spread([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.n, 8); assert.equal(s.mean, 5); assert.equal(s.min, 2); assert.equal(s.max, 9); assert.ok(Math.abs(s.sd - Math.sqrt(32 / 7)) < 1e-12);
  assert.deepEqual(spread([]), { n: 0, mean: 0, sd: 0, min: 0, max: 0 });
  assert.equal(spread([3]).sd, 0);
});

test('the extended set-ups are 16 of each layout at 48, none repeats, and the first three are the four-normal-AI matches of the pacing test', () => {
  const list = pickExtended(48);
  assert.equal(list.length, 48); assert.equal(new Set(list.map(v => v.name)).size, 48);
  for (const layout of ['free for all', 'neighbours allied', 'neighbours across the river allied']) assert.equal(list.filter(v => v.layout === layout).length, 16);
  assert.deepEqual(list.slice(0, 3).map(v => v.difficulties.join()), Array(3).fill('normal,normal,normal,normal'));
  assert.deepEqual(pickExtended(48), list, 'the same arguments pick the same matches');
  assert.equal(pickExtended(1000).length, 243);
});

test('a match passes the pacing rules or names what it broke', () => {
  const ok = { finished: true, length: 700, pacing: { firstDeath: 200, captures: 2, crossings: ['ford'], blocked: 0, longestRiverStall: 20 } };
  assert.deepEqual(pacingFailures(ok), []);
  assert.deepEqual(pacingFailures({ ...ok, length: 449 }), ['too short']);
  assert.deepEqual(pacingFailures({ ...ok, length: 1251 }), ['too long']);
  assert.deepEqual(pacingFailures({ ...ok, finished: false }), ['no winner']);
  assert.deepEqual(pacingFailures({ ...ok, pacing: { ...ok.pacing, firstDeath: 450, captures: 0, crossings: [], blocked: 1, longestRiverStall: 90 } }), ['first death', 'no capture', 'no crossing', 'blocked terrain', 'river stall']);
  assert.deepEqual(winnerCounts([{ winnerSeat: 2 }, { winnerSeat: null }, { winnerSeat: 2 }] as never), { none: 1, seats: [0, 0, 2, 0] });
});

test('an override sets one utility number by path, in a copy, and refuses a path that names nothing', () => {
  const copy = structuredClone(BALANCES.default.utility);
  applyOverride(copy, 'gateHoldDepth', 9); applyOverride(copy, 'considerations.pursueRadius', 61);
  applyOverride(copy, 'behaviours.fallback.cohesion.curve.to', 0.4); applyOverride(copy, 'behaviours.defend.weight', 7);
  assert.equal(copy.gateHoldDepth, 9); assert.equal(copy.considerations.pursueRadius, 61); assert.equal(copy.behaviours.find(b => b.id === 'defend')!.weight, 7);
  assert.equal(copy.behaviours.find(b => b.id === 'fallback')!.considerations.find(c => c.consideration === 'cohesion')!.curve.to, 0.4);
  assert.equal(BALANCES.default.utility.gateHoldDepth, 12, 'the registered Balance is untouched');
  for (const bad of ['nothing', 'considerations.nothing', 'behaviours.nope.cohesion.curve.to', 'behaviours.fallback.nope.curve.to']) assert.throws(() => applyOverride(copy, bad, 1), bad);
});

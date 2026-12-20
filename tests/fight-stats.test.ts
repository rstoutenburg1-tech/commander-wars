import assert from 'node:assert/strict';
import test from 'node:test';
import { changesPerRegimentMinute, comparisonRows, parseGroups, renderConsoleTable, renderMarkdownTable, routLengths, summariseSide, type FightResult } from './fixtures/fight-stats';
import { pickVariations, VARIATIONS } from './fixtures/fight-harness';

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

const result = (side: string, routSeconds: number[], changes: number, minutes: number, maxMs = 2): FightResult => ({
  variation: 'v', side, layout: 'l', difficulties: [], length: 100, finished: true, winnerSeat: 0,
  routs: routSeconds.map((seconds, i) => ({ regiment: `0:${i}`, start: 0, end: seconds, seconds, outcome: 'rallied' as const })),
  behaviourChanges: changes, regimentMinutes: minutes, tick: { ticks: 10, meanMs: 1, p95Ms: 1.5, maxMs }, wallSeconds: 1,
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

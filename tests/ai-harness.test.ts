import assert from 'node:assert/strict';
import test from 'node:test';
import { LAYOUTS, formatReport, harnessJobs, runHarnessMatch, summarise } from './fixtures/ai-harness';

// The AI harness (#196) in its short mode: a few seconds of match time. The full run is `pnpm ai:harness`, which is not part of `pnpm test`.

test('a short harness match reports length, winner, idle time and planning time', () => {
  const result = runHarnessMatch({ layout: 'neighbours allied', alliance: LAYOUTS['neighbours allied'], difficulty: 'hard', limitSeconds: 20 });
  assert.equal(result.difficulty, 'hard');
  assert.ok(Math.abs(result.length - 20) < 0.1);
  assert.equal(result.finished, false);
  assert.equal(result.winnerSeat, null);
  assert.equal(result.idleSeconds.length, 4);
  assert.ok(result.idleShare.every(share => share >= 0 && share <= 1));
  assert.ok(result.planning.thinks > 0 && result.planning.ticks === 400 && result.planning.meanMs >= 0);
});

test('the harness is deterministic in everything but wall time', () => {
  const job = { layout: 'free for all', alliance: LAYOUTS['free for all'], difficulty: 'easy' as const, limitSeconds: 10 };
  const a = runHarnessMatch(job), b = runHarnessMatch(job);
  assert.deepEqual([a.length, a.idleSeconds, a.winnerSeat], [b.length, b.idleSeconds, b.winnerSeat]);
});

test('jobs cover each difficulty at each layout, and the report names winners by seat and alliance', () => {
  assert.equal(harnessJobs({ limitSeconds: 1 }).length, 9);
  assert.equal(harnessJobs({ difficulties: ['normal'], layouts: ['free for all'], limitSeconds: 1 }).length, 1);
  const finished = { layout: 'neighbours allied', alliance: [0, 0, 1, 1], difficulty: 'normal' as const, length: 700, finished: true, winnerSeat: 2, winnerAlliance: 1, idleSeconds: [1, 2, 3, 4], idleShare: [0.1, 0.2, 0.3, 0.4], planning: { thinks: 5, meanMs: 0.1, p95Ms: 0.2, maxMs: 0.3, ticks: 10, meanTickMs: 1, maxTickMs: 2 }, wallSeconds: 1 };
  const summary = summarise([finished]);
  assert.deepEqual([summary.finished, summary.inWindow, summary.winsBySeat], [1, 1, [0, 0, 1, 0]]);
  const report = formatReport([finished], { limitSeconds: 1500, generated: '2026-12-18' });
  assert.match(report, /\| normal \| neighbours allied \| 700\.0 \| 2 \| 1 \|/);
});

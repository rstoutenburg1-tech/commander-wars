import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import type { PacingResult } from './fixtures/pacing-match';

// Match length on the metre-scale default Map (#87). Before the Map was enlarged (#86) four normal AIs finished in
// about 773 s; #87 retuned the AI's staging and defence numbers so the longer walks do not stretch the match.
// "Seeds" are alliance layouts (the rules are deterministic); the three matches run in parallel workers.

const LAYOUTS: Record<string, number[]> = { 'free for all': [0, 1, 2, 3], 'neighbours allied': [0, 0, 1, 1], 'neighbours across the river allied': [0, 1, 1, 0] };
// Widened 2026-12-14 (owner accepted): gate walls block movement since a723ab3 (ADR 0004), so units walk round to the
// gate opening and the neighbours allied match grew from about 773 s to 1002 s. The upper bound is now 1250 s (1002 s
// plus 25 percent); the lower bound is unchanged at 580 s. Troops keep their spacing in combat since #118 (attack slots,
// hard separation, ADR 0005), which slows sieges, so melee damage against a Gate or Keep was retuned in Balance data.
// Current results: free for all 631 s, neighbours allied 1087 s, across the river 677 s.
// Re-measured for #141 (the default Map lost its bridges, so every army crosses by the 24 m ford): free for all 624 s,
// neighbours allied 643 s, across the river 474 s; no unit idled more than 18 s at a river. The lower bound is now 450 s.
// Re-measured for #234 (foot troops 3.5 m/s instead of 2.4 to 3.3, knights 5 instead of 6.5): free for all 589 s, neighbours allied 438 s,
// across the river 815 s: armies on foot are there sooner. The lower bound is now 400 s.
const WINDOW = { min: 400, max: 1250 }; // seconds
const LIMIT = 1500;

const results = Promise.all(Object.values(LAYOUTS).map(alliance => new Promise<PacingResult>((resolve, reject) => {
  const worker = new Worker(new URL('./fixtures/pacing-match.ts', import.meta.url), { workerData: { alliance, limitSeconds: LIMIT } });
  worker.once('message', resolve); worker.once('error', reject);
})));

for (const [name, alliance] of Object.entries(LAYOUTS)) {
  test(`four normal AIs finish a ${name} match within the pacing window`, async () => {
    const result = (await results).find(entry => entry.alliance === alliance || entry.alliance.join() === alliance.join())!;
    assert.notEqual(result.winner, null, `no winner by t=${LIMIT}`);
    assert.ok(result.time >= WINDOW.min && result.time <= WINDOW.max, `finished at ${result.time.toFixed(0)} s, outside ${WINDOW.min}-${WINDOW.max} s`);
    assert.ok(result.firstDeath > 0 && result.firstDeath < 450, `first death at ${result.firstDeath.toFixed(0)} s`);
  });
}

test('the AIs capture Territories, use fords or bridges, and never stand in blocked Terrain or idle at a river', async () => {
  for (const result of await results) {
    const label = result.alliance.join('');
    assert.ok(result.captures >= 1, `layout ${label}: no Territory was captured`);
    assert.ok(result.crossings.length > 0, `layout ${label}: nobody used a ford or bridge`);
    assert.equal(result.blocked, 0, `layout ${label}: a unit stood in blocked Terrain`);
    assert.ok(result.longestRiverStall < 90, `layout ${label}: a unit idled ${result.longestRiverStall.toFixed(0)} s at a river`);
  }
});

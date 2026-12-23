import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { walkable, type Point } from '../src/game/core';
import { MAPS, validateMap } from '../src/game/maps';
import type { BlockingResult } from './fixtures/blocking-match';

// #117: troops were seen walking through walls, closed gates, cliffs and the river. Whole AI-vs-AI matches on the
// default Map, every unit checked on every tick: it never stands or steps (sampled along the step) on ground that is
// not walkable (gate walls, cliffs, deep water outside fords and bridges), and never crosses the opening of a gate
// that was closed for the whole tick. "Seeds" are alliance layouts and difficulties (the rules are deterministic).

const RUNS: { alliance: number[]; difficulty: string }[] = [
  { alliance: [0, 1, 2, 3], difficulty: 'normal' },
  { alliance: [0, 0, 1, 1], difficulty: 'normal' },
  { alliance: [0, 1, 1, 0], difficulty: 'normal' },
  { alliance: [0, 1, 2, 3], difficulty: 'hard' },
];
const LIMIT = 1500;

const results = Promise.all(RUNS.map(run => new Promise<BlockingResult>((resolve, reject) => {
  const worker = new Worker(new URL('./fixtures/blocking-match.ts', import.meta.url), { workerData: { ...run, limitSeconds: LIMIT } });
  worker.once('message', resolve); worker.once('error', reject);
})));

RUNS.forEach((run, index) => {
  test(`AI match ${run.alliance.join('')} (${run.difficulty}): no unit ever stands or steps on blocked ground or through a closed gate`, async () => {
    const result = (await results)[index];
    assert.ok(result.samples > 10000, `only ${result.samples} unit samples: the match did not run`);
    assert.deepEqual(result.offGround, [], 'units on ground that is not walkable');
    assert.deepEqual(result.gateCrossings, [], 'units crossed a closed gate');
    assert.deepEqual(result.jumps, [], 'units moved further in one tick than any unit can walk (a snap, #118)');
  });
});

test('a base wall is the edge of the walkable ground: one side of it is always blocked, so nothing can cross it except at the lane mouth', () => {
  const map = MAPS.default;
  assert.deepEqual(validateMap(map), []);
  for (const f of map.fortifications!) {
    const gate = map.gates.find(entry => entry.territory === f.territory)!, facing = gate.facingDegrees * Math.PI / 180;
    for (let i = 0; i + 1 < f.baseWall.length; i++) {
      const a = f.baseWall[i], b = f.baseWall[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(length);
      const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length;
      for (let k = 0; k <= n; k++) {
        const p: Point = { x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n };
        if (Math.abs((p.x - gate.x) * Math.sin(facing) + (p.z - gate.z) * Math.cos(facing)) <= 2) continue;
        const sides = [1, -1].map(sign => walkable({ x: p.x + nx * sign * 1.5, z: p.z + nz * sign * 1.5 }, map, [], []));
        assert.ok(!(sides[0] && sides[1]), `Territory ${f.territory}: ground is open on both sides of the base wall at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
      }
    }
  }
});

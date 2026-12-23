import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { createWorld, defaultSettings, step, bodyOverlapsBlockedGround, segmentCrossesBlockedGround, bodyRadius, type World } from '../../src/game/core';
import { isStructureUnit } from '../../src/game/units';
import { parseObstacleFile } from '../../src/game/maps';

// One all-AI 4-seat match on the default Map with the level's real obstacles (tests/fixtures/default.obstacles.json, a copy of the
// Unreal build's file), counting unit-ticks whose body overlaps blocked ground and tick-to-tick steps that cross it (#142).
// Run in a worker (tests/solid-ground.test.ts).

export interface SolidResult { seed: SolidSeed; time: number; samples: number; overlaps: string[]; overlapCount: number; crossings: string[]; crossingCount: number }
export interface SolidSeed { alliance: number[]; difficulty: string }

export function obstacleFile() {
  const parsed = parseObstacleFile(JSON.parse(readFileSync(new URL('./default.obstacles.json', import.meta.url), 'utf8')), 'default');
  if (!parsed.file) throw new Error(parsed.problems.map(p => p.message).join('; '));
  return parsed.file;
}

export function runSolidMatch(seed: SolidSeed, limitSeconds: number): SolidResult {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = seed.difficulty as typeof slot.difficulty; slot.alliance = seed.alliance[index]; });
  const world: World = createWorld(settings, { obstacles: obstacleFile() });
  const last = new Map<number, { x: number; z: number }>();
  const overlaps: string[] = [], crossings: string[] = [];
  let samples = 0, overlapCount = 0, crossingCount = 0;
  for (let tick = 0; tick < 20 * limitSeconds && world.winner === null; tick++) {
    step(world, 0.05);
    for (const unit of world.units) {
      if (unit.hp <= 0 || isStructureUnit(unit.kind) || unit.kind === 'boss' || unit.garrison !== undefined) { last.delete(unit.id); continue; }
      samples++;
      const before = last.get(unit.id), now = { x: unit.x, z: unit.z };
      last.set(unit.id, now);
      const where = `t=${world.time.toFixed(2)} unit ${unit.id} ${unit.kind} team ${unit.team} at (${now.x.toFixed(2)}, ${now.z.toFixed(2)})`;
      if (tick % 2 === 0 && bodyOverlapsBlockedGround(world, now, bodyRadius(world, unit))) { overlapCount++; if (overlaps.length < 20) overlaps.push(where); }
      if (before && Math.hypot(now.x - before.x, now.z - before.z) <= 2 && segmentCrossesBlockedGround(world, before, now)) { crossingCount++; if (crossings.length < 20) crossings.push(`${where} from (${before.x.toFixed(2)}, ${before.z.toFixed(2)})`); }
    }
  }
  return { seed, time: world.time, samples, overlaps, overlapCount, crossings, crossingCount };
}

if (parentPort) parentPort.postMessage(runSolidMatch(workerData.seed, workerData.limitSeconds));

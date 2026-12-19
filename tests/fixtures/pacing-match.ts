import { parentPort, workerData } from 'node:worker_threads';
import { createWorld, defaultSettings, step, type World } from '../../src/game/core';
import { terrainBlocksAt, terrainKindAt } from '../../src/game/maps';

// One all-AI match on the default Map, run in a worker so several matches share the wall clock (tests/match-pacing.test.ts).
// The rules are deterministic, so "seeds" are alliance layouts: who is allied with whom changes who the AIs pick on.

export interface PacingResult { alliance: number[]; time: number; winner: number | null; firstDeath: number; captures: number; crossings: string[]; blocked: number; longestRiverStall: number }

const SAMPLE = 10; // ticks between samples (0.5 s)
const NEAR_RIVER = 4; // metres: a unit this close to blocked Terrain, or on a ford or bridge, counts as "at the river"

/** Optional extras for the AI harness (scripts/ai-harness.ts, #196): the difficulty of every seat, and a callback after each tick with the wall time `step` took. */
export interface PacingOptions { difficulty?: 'easy' | 'normal' | 'hard'; /** The Balance by name (#199: the planner Balance, tests/fixtures/planner-balance.ts); the default one when absent. */ balance?: string; onStep?: (world: World, stepMs: number) => void }

export function runPacingMatch(alliance: number[], limitSeconds: number, options: PacingOptions = {}): PacingResult {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = options.difficulty ?? 'normal'; slot.alliance = alliance[index]; });
  if (options.balance) settings.balance = options.balance;
  const world: World = createWorld(settings);
  const mobile = (w: World) => w.units.filter(unit => unit.hp > 0 && !['base', 'gate', 'boss'].includes(unit.kind));
  const atRiver = (x: number, z: number) => {
    const kind = terrainKindAt(world.map, x, z);
    return kind === 'ford' || kind === 'bridge' || [[NEAR_RIVER, 0], [-NEAR_RIVER, 0], [0, NEAR_RIVER], [0, -NEAR_RIVER]].some(([dx, dz]) => terrainBlocksAt(world.map, x + dx, z + dz));
  };
  const seen = new Set<number>(mobile(world).map(unit => unit.id)), crossings = new Set<string>(), owners = world.territories.map(territory => territory.owner);
  const dwell = new Map<number, { x: number; z: number; since: number }>();
  let firstDeath = -1, captures = 0, blocked = 0, longest = 0;
  for (let tick = 0; tick < 20 * limitSeconds && world.winner === null; tick++) {
    if (options.onStep) { const started = performance.now(); step(world, 0.05); options.onStep(world, performance.now() - started); } else step(world, 0.05);
    if (tick % SAMPLE !== 0) continue;
    const alive = new Set<number>();
    for (const unit of mobile(world)) {
      alive.add(unit.id); seen.add(unit.id);
      if (terrainBlocksAt(world.map, unit.x, unit.z)) blocked++;
      const kind = terrainKindAt(world.map, unit.x, unit.z);
      if (kind === 'ford' || kind === 'bridge') crossings.add(kind);
      if (!atRiver(unit.x, unit.z)) { dwell.delete(unit.id); continue; }
      const mark = dwell.get(unit.id);
      if (!mark || Math.hypot(unit.x - mark.x, unit.z - mark.z) > 3) dwell.set(unit.id, { x: unit.x, z: unit.z, since: world.time });
      else longest = Math.max(longest, world.time - mark.since);
    }
    if (firstDeath < 0) for (const id of seen) if (!alive.has(id)) { firstDeath = world.time; break; }
    world.territories.forEach((territory, index) => { if (territory.kind !== 'home' && territory.owner !== null && owners[index] !== territory.owner) captures++; owners[index] = territory.owner; });
  }
  return { alliance, time: world.time, winner: world.winner, firstDeath, captures, crossings: [...crossings].sort(), blocked, longestRiverStall: longest };
}

// The AI harness (ai-harness.ts) imports this file inside its own workers; it sets `difficulty` and posts its own result.
if (parentPort && !workerData.difficulty) parentPort.postMessage(runPacingMatch(workerData.alliance, workerData.limitSeconds));

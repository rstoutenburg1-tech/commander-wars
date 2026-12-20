import { parentPort, workerData } from 'node:worker_threads';
import { BALANCES, registerBalance, type Balance } from '../../src/game/balance';
import { isRouting } from '../../src/game/combat';
import { createWorld, defaultSettings, step, type World } from '../../src/game/core';
import { isTroopDefinition } from '../../src/game/units';
import { percentile, routLengths, type FightResult, type RoutEvent } from './fight-stats';

// The fight harness (#191): plays seeded all-AI matches with the Behaviour switch groups of `utility.switches` off ("old") or on ("new"), and
// measures routs, rout lengths and Behaviour changes by watching the World after every tick. It writes nothing into the World and adds no hook to the
// rules. Driven by scripts/fight-harness.ts (not part of `pnpm test`).
//
// The rules hold no random number, so matches differ only by their set-up: the difficulty of each seat and the alliance layout. Both are chosen from
// the fixed `VARIATIONS` list, so a run is the same list in the same order every time.

/** The three alliance layouts of the AI harness (tests/fixtures/ai-harness.ts), repeated here because importing that file inside a worker would start its own match. */
export const LAYOUTS: Record<string, number[]> = { 'free for all': [0, 1, 2, 3], 'neighbours allied': [0, 0, 1, 1], 'neighbours across the river allied': [0, 1, 1, 0] };
export type DifficultyName = 'easy' | 'normal' | 'hard';
/** Per-seat difficulty patterns: all alike, and two mixed ones (so a strong seat meets weak ones; which seat is strong decides who is picked on). */
export const DIFFICULTY_PATTERNS: Record<string, DifficultyName[]> = {
  easy: ['easy', 'easy', 'easy', 'easy'], normal: ['normal', 'normal', 'normal', 'normal'], hard: ['hard', 'hard', 'hard', 'hard'],
  'hard-first': ['hard', 'normal', 'normal', 'easy'], 'hard-last': ['easy', 'normal', 'normal', 'hard'],
};
export interface Variation { name: string; layout: string; alliance: number[]; pattern: string; difficulties: DifficultyName[] }
/** Every combination of alliance layout and difficulty pattern, in a fixed order (layouts outer). */
export const VARIATIONS: Variation[] = Object.keys(LAYOUTS).flatMap(layout => Object.keys(DIFFICULTY_PATTERNS).map(pattern => ({
  name: `${layout} / ${pattern}`, layout, alliance: LAYOUTS[layout], pattern, difficulties: DIFFICULTY_PATTERNS[pattern],
})));
/** The first `count` variations from a starting point (`seed`, wrapping): the same arguments pick the same matches. Capped at the number of distinct variations, since a repeat would replay an identical match. */
export function pickVariations(count: number, seed = 0): Variation[] {
  const n = VARIATIONS.length;
  return Array.from({ length: Math.min(count, n) }, (_, i) => VARIATIONS[(((seed + i) % n) + n) % n]);
}

export interface FightJob { variation: Variation; side: string; groups: string[]; planner: boolean; limitSeconds: number }

/** The name of the Balance for a set of switch groups, registered once per process: the default Balance with exactly those groups on. */
export function ensureFightBalance(groups: readonly string[], planner: boolean): string {
  if (!groups.length && !planner) return 'default';
  const name = `fights:${[...groups].sort().join('+') || 'none'}${planner ? ':planner' : ''}`;
  if (!Object.hasOwn(BALANCES, name)) {
    const copy = structuredClone(BALANCES.default) as Balance;
    const switches = copy.utility.switches as Record<string, boolean>;
    for (const group of groups) { if (!(group in switches)) throw new Error(`Unknown switch group: ${group}`); switches[group] = true; }
    if (planner) copy.rules.aiPlanner = true as never;
    registerBalance(name, copy);
  }
  return name;
}

const SAMPLE = 10; // ticks between Regiment-minute samples (0.5 s)

export function runFight(job: FightJob): FightResult {
  const wallStart = performance.now();
  const { variation } = job;
  const events: RoutEvent[] = [], routing = new Map<string, number>(), lastBehaviour = new Map<string, string>();
  const tickMs: number[] = [];
  let changes = 0, regimentSeconds = 0, ticks = 0;
  const living = (w: World, team: number, index: number) => w.units.some(u => u.hp > 0 && !u.waiting && u.team === team && u.regiment === index && isTroopDefinition(u.kind));
  const settings = defaultSettings();
  settings.slots.forEach((slot, seat) => { slot.controller = 'ai'; slot.difficulty = variation.difficulties[seat]; slot.alliance = variation.alliance[seat]; });
  settings.balance = ensureFightBalance(job.groups, job.planner);
  const world: World = createWorld(settings);
  const observe = (stepMs: number) => {
      tickMs.push(stepMs);
      const seen = new Set<string>();
      for (const r of world.regiments) {
        const key = `${r.team}:${r.index}`;
        seen.add(key);
        if (r.behaviour !== undefined) { const before = lastBehaviour.get(key); if (before !== undefined && before !== r.behaviour) changes++; lastBehaviour.set(key, r.behaviour); }
        const was = routing.has(key);
        if (isRouting(r) && !was) { routing.set(key, world.time); events.push({ time: world.time, regiment: key, kind: 'rout' }); }
        else if (!isRouting(r) && was) { routing.delete(key); events.push({ time: world.time, regiment: key, kind: living(world, r.team, r.index) ? 'rally' : 'destroyed' }); }
      }
      for (const key of [...routing.keys()]) if (!seen.has(key)) { routing.delete(key); events.push({ time: world.time, regiment: key, kind: 'destroyed' }); }
      if (ticks++ % SAMPLE !== 0) return;
      const present = new Set<string>();
      for (const u of world.units) if (u.hp > 0 && !u.waiting && isTroopDefinition(u.kind)) present.add(`${u.team}:${u.regiment}`);
      regimentSeconds += present.size * 0.5;
  };
  for (let tick = 0; tick < 20 * job.limitSeconds && world.winner === null; tick++) { const started = performance.now(); step(world, 0.05); observe(performance.now() - started); }
  const result = { time: world.time, winner: world.winner };
  const total = tickMs.reduce((a, b) => a + b, 0);
  return {
    variation: variation.name, side: job.side, layout: variation.layout, difficulties: variation.difficulties,
    length: result.time, finished: result.winner !== null, winnerSeat: result.winner,
    routs: routLengths(events, result.time), behaviourChanges: changes, regimentMinutes: regimentSeconds / 60,
    tick: { ticks: tickMs.length, meanMs: tickMs.length ? total / tickMs.length : 0, p95Ms: percentile(tickMs, 0.95), maxMs: Math.max(0, ...tickMs) },
    wallSeconds: (performance.now() - wallStart) / 1000,
  };
}

if (parentPort && workerData && (workerData as FightJob).variation) parentPort.postMessage(runFight(workerData as FightJob));

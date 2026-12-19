import { parentPort, workerData } from 'node:worker_threads';
import type { World } from '../../src/game/core';
import { runPacingMatch } from './pacing-match';
import { ensurePlannerBalance } from './planner-balance';

// The AI-versus-AI harness (#196, ADR 0013): wraps the all-AI match runner of pacing-match.ts and measures how the AI plays.
// Driven by scripts/ai-harness.ts (not part of `pnpm test`); tests/ai-harness.test.ts runs it for a few seconds of match time only.
// The rules are deterministic, so a "seed" is a difficulty and an alliance layout.

export type Difficulty = 'easy' | 'normal' | 'hard';
export const LAYOUTS: Record<string, number[]> = { 'free for all': [0, 1, 2, 3], 'neighbours allied': [0, 0, 1, 1], 'neighbours across the river allied': [0, 1, 1, 0] };
/** The pacing window of ADR 0013's bar (the owner fixed 580 to 1250 s on 2026-12-18). */
export const PACING_WINDOW = { min: 580, max: 1250 };

export interface HarnessJob { layout: string; alliance: number[]; difficulty: Difficulty; limitSeconds: number; /** Play with the planner Balance switch on (#199). */ planner?: boolean }
export interface HarnessResult {
  layout: string; alliance: number[]; difficulty: Difficulty; planner?: boolean;
  /** Per seat, the match time at which the Keep first reached Tier 2, 3, 4 (#199). */
  tierTimes?: number[][];
  /** Match length in seconds of match time (the limit when nobody won). */
  length: number; finished: boolean;
  /** The surviving seat that won (-1 a draw, null no winner by the limit) and the alliance (group number) it belongs to. */
  winnerSeat: number | null; winnerAlliance: number | null;
  /** Per seat: seconds in which the AI player was alive and none of its mobile units moved (sampled every 0.5 s), and the share of its alive time. */
  idleSeconds: number[]; idleShare: number[];
  /** Wall-clock cost of the AI. A think is a tick in which at least one AI player's timer ran out; the cost of one AI think is the tick's `step` time minus the median `step` time of the other ticks, divided by the AIs that thought. */
  planning: { thinks: number; meanMs: number; p95Ms: number; maxMs: number; ticks: number; meanTickMs: number; maxTickMs: number };
  wallSeconds: number;
}

const SAMPLE = 10; // ticks between idle samples (0.5 s)
const MOVED = 0.05; // metres a unit must move between samples to count as active

function percentile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

export function runHarnessMatch(job: HarnessJob): HarnessResult {
  const wallStart = performance.now();
  const idle = [0, 0, 0, 0], alive = [0, 0, 0, 0];
  let ticks = 0, previousTimers: number[] | undefined, previous = new Map<number, { x: number; z: number }>(), winnerWorld: World | undefined;
  const thinkTicks: { ms: number; thinkers: number }[] = [], otherMs: number[] = [];
  let totalMs = 0, maxTickMs = 0;
  const tierTimes: number[][] = [[], [], [], []], tierSeen = [1, 1, 1, 1];
  const result = runPacingMatch(job.alliance, job.limitSeconds, { difficulty: job.difficulty, balance: job.planner ? ensurePlannerBalance() : undefined, onStep(world, stepMs) {
    winnerWorld = world;
    world.players.forEach((player, seat) => { while (player.tier > tierSeen[seat]) { tierSeen[seat]++; tierTimes[seat].push(Math.round(world.time * 10) / 10); } });
    const timers = world.players.map(player => player.aiTimer);
    const thinkers = previousTimers ? timers.filter((timer, seat) => world.players[seat].controller === 'ai' && !world.players[seat].eliminated && timer > previousTimers![seat]).length : 0;
    previousTimers = timers;
    if (thinkers) thinkTicks.push({ ms: stepMs, thinkers }); else otherMs.push(stepMs);
    totalMs += stepMs; maxTickMs = Math.max(maxTickMs, stepMs);
    if (ticks++ % SAMPLE !== 0) return;
    const now = new Map<number, { x: number; z: number }>(), moved = [false, false, false, false], present = [false, false, false, false];
    for (const unit of world.units) {
      if (unit.hp <= 0 || ['base', 'gate', 'boss'].includes(unit.kind) || unit.team > 3) continue;
      now.set(unit.id, { x: unit.x, z: unit.z }); present[unit.team] = true;
      const before = previous.get(unit.id);
      if (!before || Math.hypot(unit.x - before.x, unit.z - before.z) > MOVED) moved[unit.team] = true;
    }
    previous = now;
    for (let seat = 0; seat < 4; seat++) { if (!present[seat]) continue; alive[seat] += 0.5; if (!moved[seat]) idle[seat] += 0.5; }
  } });
  const baseline = percentile(otherMs, 0.5);
  const perThink = thinkTicks.map(({ ms, thinkers }) => Math.max(0, ms - baseline) / thinkers);
  const finished = result.winner !== null;
  return {
    layout: job.layout, alliance: job.alliance, difficulty: job.difficulty, planner: !!job.planner, tierTimes, length: result.time, finished,
    winnerSeat: result.winner, winnerAlliance: result.winner !== null && result.winner >= 0 ? job.alliance[result.winner] : null,
    idleSeconds: idle, idleShare: idle.map((seconds, seat) => alive[seat] ? seconds / alive[seat] : 0),
    planning: { thinks: perThink.length, meanMs: perThink.length ? perThink.reduce((a, b) => a + b, 0) / perThink.length : 0, p95Ms: percentile(perThink, 0.95), maxMs: Math.max(0, ...perThink), ticks, meanTickMs: ticks ? totalMs / ticks : 0, maxTickMs },
    wallSeconds: (performance.now() - wallStart) / 1000,
  };
}

/** The jobs of a run: every difficulty at every alliance layout (the four seats share the difficulty). */
export function harnessJobs(options: { difficulties?: Difficulty[]; layouts?: string[]; limitSeconds: number; planner?: boolean }): HarnessJob[] {
  const difficulties = options.difficulties ?? ['easy', 'normal', 'hard'], layouts = options.layouts ?? Object.keys(LAYOUTS);
  return difficulties.flatMap(difficulty => layouts.map(layout => ({ layout, alliance: LAYOUTS[layout], difficulty, limitSeconds: options.limitSeconds, planner: options.planner })));
}

export interface HarnessSummary {
  matches: number; finished: number; inWindow: number;
  winsBySeat: number[]; draws: number; meanLength: number; meanIdleShare: number[]; meanThinkMs: number; maxThinkMs: number;
}

export function summarise(results: HarnessResult[]): HarnessSummary {
  const winsBySeat = [0, 0, 0, 0];
  for (const result of results) if (result.winnerSeat !== null && result.winnerSeat >= 0) winsBySeat[result.winnerSeat]++;
  const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  return {
    matches: results.length, finished: results.filter(result => result.finished).length,
    inWindow: results.filter(result => result.finished && result.length >= PACING_WINDOW.min && result.length <= PACING_WINDOW.max).length,
    winsBySeat, draws: results.filter(result => result.winnerSeat === -1).length, meanLength: mean(results.map(result => result.length)),
    meanIdleShare: [0, 1, 2, 3].map(seat => mean(results.map(result => result.idleShare[seat]))),
    meanThinkMs: mean(results.map(result => result.planning.meanMs)), maxThinkMs: Math.max(0, ...results.map(result => result.planning.maxMs)),
  };
}

export function formatReport(results: HarnessResult[], meta: { limitSeconds: number; generated: string }): string {
  const f1 = (n: number) => n.toFixed(1), pct = (n: number) => `${(n * 100).toFixed(0)}%`;
  const rows = results.map(r => `| ${r.difficulty} | ${r.layout} | ${r.finished ? f1(r.length) : `${f1(r.length)} (no winner)`} | ${r.winnerSeat === null ? '-' : r.winnerSeat === -1 ? 'draw' : r.winnerSeat} | ${r.winnerAlliance ?? '-'} | ${r.idleShare.map(pct).join(' / ')} | ${r.planning.meanMs.toFixed(3)} / ${r.planning.p95Ms.toFixed(3)} / ${r.planning.maxMs.toFixed(3)} |`);
  const perDifficulty = [...new Set(results.map(r => r.difficulty))].map(difficulty => {
    const s = summarise(results.filter(r => r.difficulty === difficulty));
    return `| ${difficulty} | ${s.matches} | ${s.finished} | ${s.inWindow} | ${s.winsBySeat.join(' / ')} | ${s.draws} | ${f1(s.meanLength)} | ${s.meanIdleShare.map(pct).join(' / ')} | ${s.meanThinkMs.toFixed(3)} |`;
  });
  return `# AI harness results: the present AI

Generated by \`pnpm ai:harness\` (#196, ADR 0013) on ${meta.generated}. Four AI seats on the default Map, every seat at the same difficulty, the three alliance layouts of \`tests/fixtures/pacing-match.ts\`; limit ${meta.limitSeconds} s of match time. The rules are deterministic, so these match lengths and winners reproduce exactly; only the planning times (wall clock) vary with the machine.

This is the bar for ADR 0013: the new AI is measured against these numbers. Pacing window ${PACING_WINDOW.min} to ${PACING_WINDOW.max} s. Idle time is the share of a seat's alive time (sampled every 0.5 s) in which none of its mobile units moved. Planning time is wall-clock ms per AI think (the tick's \`step\` time minus the median of the other ticks, divided by the AIs that thought that tick), shown mean / 95th percentile / max. Seats are listed 0 / 1 / 2 / 3.

## By difficulty

| Difficulty | Matches | Finished | In window | Wins by seat | Draws | Mean length (s) | Mean idle share | Mean think (ms) |
|---|---|---|---|---|---|---|---|---|
${perDifficulty.join('\n')}

## Per match

| Difficulty | Layout | Length (s) | Winner seat | Winner alliance | Idle share per seat | Think ms (mean / p95 / max) |
|---|---|---|---|---|---|---|
${rows.join('\n')}
`;
}

if (parentPort) parentPort.postMessage(runHarnessMatch(workerData as HarnessJob));

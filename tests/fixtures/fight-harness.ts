import { PerformanceObserver } from 'node:perf_hooks';
import { parentPort, workerData } from 'node:worker_threads';
import { BALANCES, registerBalance, type Balance } from '../../src/game/balance';
import { observeConsiderationTime, observeDecisionTime } from '../../src/game/behaviour';
import { isRouting } from '../../src/game/combat';
import { createWorld, defaultSettings, step, type World } from '../../src/game/core';
import { terrainBlocksAt, terrainKindAt } from '../../src/game/maps';
import { isTroopDefinition } from '../../src/game/units';
import { mean, percentile, routLengths, type ConsiderationCost, type FightResult, type RoutEvent } from './fight-stats';

// The fight harness (#191): plays seeded all-AI matches with the Behaviour switch groups of `utility.switches` off ("old") or on ("new"), and
// measures routs, rout lengths and Behaviour changes by watching the World after every tick. It writes nothing into the World; its only touch on the rules is the inert
// `observeDecisionTime` observer (#187), which times the decision loop and is unset outside a run. Driven by scripts/fight-harness.ts (not part of `pnpm test`).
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

const DIFFICULTY_ORDER: DifficultyName[] = ['easy', 'normal', 'hard'];
/**
 * The extended set-ups of the tuning pass (#221): a layout with any of the 81 difficulty combinations of the four seats (3 layouts, 243 set-ups in all). The rules hold no random number,
 * so these are the "several seeds for each match-up": the same layout with another seat strong or weak is another match. Layouts take turns (so 48 is 16 of each), and the combination
 * steps by 7 (coprime to 81, so none repeats within a layout) from 40, which is four normal seats: the set-ups of tests/match-pacing.test.ts come first. `seed` shifts the start.
 */
export function pickExtended(count: number, seed = 0): Variation[] {
  const layouts = Object.keys(LAYOUTS);
  return Array.from({ length: Math.min(count, layouts.length * 81) }, (_, i) => {
    const layout = layouts[i % layouts.length], code = (((40 + seed + 7 * Math.floor(i / layouts.length)) % 81) + 81) % 81;
    const difficulties = [0, 1, 2, 3].map(seat => DIFFICULTY_ORDER[Math.floor(code / 3 ** seat) % 3]);
    return { name: `${layout} / ${difficulties.map(d => d[0]).join('')}`, layout, alliance: LAYOUTS[layout], pattern: difficulties.join('-'), difficulties };
  });
}

export interface FightJob { variation: Variation; side: string; groups: string[]; planner: boolean; limitSeconds: number;
  /** Balance `utility` numbers set for this run (#221): a dotted path from `utility` (`gateHoldDepth`, `considerations.pursueRadius`, `behaviours.fallback.cohesion.curve.to`, `behaviours.defend.weight`) and its value. */ overrides?: Record<string, number>;
  /** Play the match a second time in the same worker once the first is done, and report that second play's decision time as the warm figure (#220). */ warm?: boolean }

/** The name of the Balance for a set of switch groups, registered once per process: the default Balance with exactly those groups on. */
/** Sets one number of a `utility` block by dotted path; a Consideration's curve is reached as `behaviours.<id>.<consideration>.curve.<field>`. Throws on a path that names nothing. */
export function applyOverride(utility: Balance['utility'], path: string, value: number): void {
  const parts = path.split('.');
  let node: Record<string, unknown> = utility as unknown as Record<string, unknown>;
  if (parts[0] === 'behaviours') {
    const spec = utility.behaviours.find(b => b.id === parts[1]);
    if (!spec) throw new Error(`No Behaviour in override ${path}`);
    if (parts[2] === 'weight' && parts.length === 3) { spec.weight = value; return; }
    const use = spec.considerations.find(c => c.consideration === parts[2]);
    if (!use) throw new Error(`No Consideration in override ${path}`);
    node = use as unknown as Record<string, unknown>; parts.splice(0, 3);
  }
  for (const part of parts.slice(0, -1)) { const next = node[part]; if (typeof next !== 'object' || next === null) throw new Error(`Bad override path ${path}`); node = next as Record<string, unknown>; }
  const last = parts[parts.length - 1];
  if (parts.length === 0 || (typeof node[last] !== 'number' && !(parts.includes('curve') || parts[0] === 'curve'))) throw new Error(`Unknown override ${path}`);
  node[last] = value;
}

export function ensureFightBalance(groups: readonly string[], planner: boolean, overrides: Record<string, number> = {}): string {
  const keys = Object.keys(overrides).sort();
  if (!groups.length && !planner && !keys.length) return 'default';
  const name = `fights:${[...groups].sort().join('+') || 'none'}${planner ? ':planner' : ''}${keys.map(k => `:${k}=${overrides[k]}`).join('')}`;
  if (!Object.hasOwn(BALANCES, name)) {
    const copy = structuredClone(BALANCES.default) as Balance;
    const switches = copy.utility.switches as Record<string, boolean>;
    for (const group of groups) { if (!(group in switches)) throw new Error(`Unknown switch group: ${group}`); switches[group] = true; }
    if (planner) copy.rules.aiPlanner = true as never;
    for (const key of keys) applyOverride(copy.utility, key, overrides[key]);
    registerBalance(name, copy);
  }
  return name;
}

const SAMPLE = 10; // ticks between Regiment-minute samples (0.5 s)

export function runFight(job: FightJob): FightResult {
  const wallStart = performance.now();
  const { variation } = job;
  const events: RoutEvent[] = [], routing = new Map<string, number>(), lastBehaviour = new Map<string, string>();
  const tickMs: number[] = [], decisionTickMs: number[] = [], slow: number[][] = [];
  let decisionMs = 0;
  const costs: Record<string, ConsiderationCost> = {};
  let changes = 0, regimentSeconds = 0, ticks = 0;
  // The pacing measures of tests/fixtures/pacing-match.ts, read the same way every 0.5 s (#221), so a match is judged by the pacing test's own rules.
  const NEAR_RIVER = 4, crossings = new Set<string>(), dwell = new Map<number, { x: number; z: number; since: number }>(), seenIds = new Set<number>();
  let firstDeath = -1, captures = 0, blocked = 0, longestStall = 0, owners: (number | null)[] | undefined;
  const atRiver = (w: World, x: number, z: number) => { const kind = terrainKindAt(w.map, x, z); return kind === 'ford' || kind === 'bridge' || [[NEAR_RIVER, 0], [-NEAR_RIVER, 0], [0, NEAR_RIVER], [0, -NEAR_RIVER]].some(([dx, dz]) => terrainBlocksAt(w.map, x + dx, z + dz)); };
  const living = (w: World, team: number, index: number) => w.units.some(u => u.hp > 0 && !u.waiting && u.team === team && u.regiment === index && isTroopDefinition(u.kind));
  const settings = defaultSettings();
  settings.slots.forEach((slot, seat) => { slot.controller = 'ai'; slot.difficulty = variation.difficulties[seat]; slot.alliance = variation.alliance[seat]; });
  settings.balance = ensureFightBalance(job.groups, job.planner, job.overrides);
  const world: World = createWorld(settings);
  const observe = (stepMs: number) => {
      tickMs.push(stepMs); decisionTickMs.push(decisionMs);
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
      const alive = new Set<number>();
      for (const u of world.units) {
        if (u.hp <= 0 || ['base', 'gate', 'boss'].includes(u.kind)) continue;
        alive.add(u.id); seenIds.add(u.id);
        if (terrainBlocksAt(world.map, u.x, u.z)) blocked++;
        const kind = terrainKindAt(world.map, u.x, u.z);
        if (kind === 'ford' || kind === 'bridge') crossings.add(kind);
        if (!atRiver(world, u.x, u.z)) { dwell.delete(u.id); continue; }
        const mark = dwell.get(u.id);
        if (!mark || Math.hypot(u.x - mark.x, u.z - mark.z) > 3) dwell.set(u.id, { x: u.x, z: u.z, since: world.time }); else longestStall = Math.max(longestStall, world.time - mark.since);
      }
      if (firstDeath < 0) for (const id of seenIds) if (!alive.has(id)) { firstDeath = world.time; break; }
      owners ??= world.territories.map(t => t.owner);
      world.territories.forEach((t, i) => { if (t.kind !== 'home' && t.owner !== null && owners![i] !== t.owner) captures++; owners![i] = t.owner; });
      regimentSeconds += present.size * 0.5;
  };
  // The decision loop's own time per tick (#187): an observer that only adds up what `decideRegiment` reports; it writes nothing into the World.
  observeDecisionTime(ms => { decisionMs += ms; });
  // What each Consideration costs (#220): the sum, call count and dearest call per name; `view` is the shared RegimentView. Like the decision timer it writes nothing into the World.
  observeConsiderationTime((id, ms) => { const c = costs[id] ??= { totalMs: 0, calls: 0, maxMs: 0 }; c.totalMs += ms; c.calls++; if (ms > c.maxMs) c.maxMs = ms; });
  try {
    for (let tick = 0; tick < 20 * job.limitSeconds && world.winner === null; tick++) { decisionMs = 0; const started = performance.now(); step(world, 0.05); const spent = performance.now() - started; if (decisionMs > 2) slow.push([started, started + spent]); observe(spent); }
  } finally { observeDecisionTime(undefined); observeConsiderationTime(undefined); }
  const result = { time: world.time, winner: world.winner };
  const total = tickMs.reduce((a, b) => a + b, 0);
  return {
    variation: variation.name, side: job.side, layout: variation.layout, difficulties: variation.difficulties,
    length: result.time, finished: result.winner !== null, winnerSeat: result.winner,
    routs: routLengths(events, result.time), behaviourChanges: changes, regimentMinutes: regimentSeconds / 60,
    tick: { ticks: tickMs.length, meanMs: tickMs.length ? total / tickMs.length : 0, p95Ms: percentile(tickMs, 0.95), maxMs: Math.max(0, ...tickMs) },
    decision: { meanMs: mean(decisionTickMs), maxMs: Math.max(0, ...decisionTickMs), worstTick: decisionTickMs.indexOf(Math.max(0, ...decisionTickMs)), over2Ms: decisionTickMs.filter(ms => ms > 2).length, slow },
    considerations: costs,
    pacing: { firstDeath, captures, crossings: [...crossings].sort(), blocked, longestRiverStall: longestStall },
    wallSeconds: (performance.now() - wallStart) / 1000,
  };
}

/**
 * `runFight` with the two extra readings of #220: how many of the ticks over 2 ms had a garbage collection inside (GC entries arrive only when the event loop turns, so they are read after the
 * play and matched to the ticks' wall-clock spans), and, with `job.warm`, the match played again in the same worker. The first play's figures are the ones the harness has always reported.
 */
export async function playFight(job: FightJob): Promise<FightResult> {
  const collections: { start: number; end: number }[] = [];
  const watcher = new PerformanceObserver(list => { for (const e of list.getEntries()) collections.push({ start: e.startTime, end: e.startTime + e.duration }); });
  watcher.observe({ entryTypes: ['gc'] });
  const first = runFight(job), second = job.warm ? runFight(job) : undefined;
  await new Promise(resolve => setTimeout(resolve, 20)); // let the observer deliver
  watcher.disconnect();
  const withGc = (spans: number[][] | undefined) => (spans ?? []).filter(([start, end]) => collections.some(c => c.end >= start && c.start <= end)).length;
  first.decision.over2Gc = withGc(first.decision.slow);
  if (second) first.decision.warm = { meanMs: second.decision.meanMs, maxMs: second.decision.maxMs, worstTick: second.decision.worstTick, over2Ms: second.decision.over2Ms, over2Gc: withGc(second.decision.slow) };
  delete first.decision.slow;
  return first;
}

if (parentPort && workerData && (workerData as FightJob).variation) playFight(workerData as FightJob).then(result => parentPort!.postMessage(result));

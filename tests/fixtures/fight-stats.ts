// Pure helpers of the fight harness (#191): rout lengths from an event list, per-match and pooled figures, and the old-against-new table.
// No match is played here, so the unit tests in tests/fight-stats.test.ts run in milliseconds.

export type RoutEventKind = 'rout' | 'rally' | 'destroyed';
/** One thing seen while a match ran: a Regiment (`team:index`) broke, rallied, or ran out of soldiers while routing. */
export interface RoutEvent { time: number; regiment: string; kind: RoutEventKind }
export interface Rout { regiment: string; start: number; end: number; seconds: number; outcome: 'rallied' | 'destroyed' | 'open' }

/** Each rout from its start to its rally or destruction. A rout still going at `endTime` (the match ended) is `open` and measured to `endTime`. */
export function routLengths(events: readonly RoutEvent[], endTime: number): Rout[] {
  const started = new Map<string, number>(), out: Rout[] = [];
  for (const event of [...events].sort((a, b) => a.time - b.time)) {
    if (event.kind === 'rout') { if (!started.has(event.regiment)) started.set(event.regiment, event.time); continue; }
    const start = started.get(event.regiment);
    if (start === undefined) continue;
    started.delete(event.regiment);
    out.push({ regiment: event.regiment, start, end: event.time, seconds: event.time - start, outcome: event.kind === 'rally' ? 'rallied' : 'destroyed' });
  }
  for (const [regiment, start] of started) out.push({ regiment, start, end: endTime, seconds: Math.max(0, endTime - start), outcome: 'open' });
  return out.sort((a, b) => a.start - b.start);
}

export interface ConsiderationCost { totalMs: number; calls: number; maxMs: number }
/** What one match reports. Wall-clock fields depend on machine load; everything else repeats exactly. */
export interface FightResult {
  variation: string; side: string; layout: string; difficulties: string[];
  length: number; finished: boolean; winnerSeat: number | null;
  routs: Rout[];
  /** Times a Regiment's Behaviour changed (the first Behaviour a Regiment takes is not a change), and the Regiment-minutes they are counted over. */
  behaviourChanges: number; regimentMinutes: number;
  /** Wall-clock ms of one tick of `step` (includes AI thinking, combat and the Behaviour loop). */
  tick: { ticks: number; meanMs: number; p95Ms: number; maxMs: number };
  /** Wall-clock ms the decision loop alone took in one tick (all Regiments together), from `observeDecisionTime` (#187): its mean per tick and its worst tick. */
  decision: { meanMs: number; maxMs: number; /** The tick (0 is the first) the worst decision time fell on, and how many ticks took more than 2 ms: where the worst ticks are, not a different measure of them (#220). */ worstTick: number; over2Ms: number;
    /** Ticks over 2 ms that had a garbage collection inside them (from `PerformanceObserver` 'gc' entries; absent when not observed). */ over2Gc?: number;
    /** The same match played a second time in the same worker, so its code is warm (#220): the figures of that second play. Absent on the old side and with `--no-warm`. */
    warm?: { meanMs: number; maxMs: number; worstTick: number; over2Ms: number; over2Gc?: number };
    /** Wall-clock [start, end] of each tick over 2 ms, in `performance.now()` terms, kept only to match GC entries; removed before the result is reported. */ slow?: number[][] };
  /** Wall-clock cost of each Consideration (`view` is building the shared RegimentView) over the match (#220): total ms, calls and the dearest single call, from `observeConsiderationTime`. */
  considerations: Record<string, ConsiderationCost>;
  wallSeconds: number;
}

export const mean = (values: readonly number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
export function percentile(values: readonly number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}
export const changesPerRegimentMinute = (r: Pick<FightResult, 'behaviourChanges' | 'regimentMinutes'>) => r.regimentMinutes > 0 ? r.behaviourChanges / r.regimentMinutes : 0;

export interface SideSummary {
  matches: number; finished: number; meanLength: number;
  routs: number; routsPerMatch: number; meanRoutSeconds: number; medianRoutSeconds: number; maxRoutSeconds: number; openRouts: number; destroyedRouts: number;
  changesPerRegimentMinute: number; meanTickMs: number; maxTickMs: number; meanDecisionMs: number; maxDecisionMs: number;
  /** Over the matches that have a warm second play: the mean of their means and their worst tick; zero with none. */
  meanWarmDecisionMs: number; maxWarmDecisionMs: number;
  /** Ticks over 2 ms in the first play, over all matches, and how many of them had a garbage collection inside. */
  over2Ms: number; over2Gc: number;
  /** The Considerations by cost, dearest first (#220): ms per tick pooled over the side's matches, the share of the decision loop's time, and the dearest single call. */
  topConsiderations: { id: string; msPerTick: number; share: number; maxMs: number }[];
}

/** Pools the Consideration costs of a side's matches and ranks them by total time. `msPerTick` is the total over all the side's ticks (every tick of every match counts, as the decision mean does). */
export function rankConsiderations(results: readonly FightResult[]): SideSummary['topConsiderations'] {
  const total = new Map<string, ConsiderationCost>();
  for (const r of results) for (const [id, c] of Object.entries(r.considerations ?? {})) {
    const t = total.get(id) ?? { totalMs: 0, calls: 0, maxMs: 0 };
    t.totalMs += c.totalMs; t.calls += c.calls; t.maxMs = Math.max(t.maxMs, c.maxMs); total.set(id, t);
  }
  const ticks = results.reduce((sum, r) => sum + r.tick.ticks, 0), all = [...total.values()].reduce((sum, c) => sum + c.totalMs, 0);
  return [...total.entries()].map(([id, c]) => ({ id, msPerTick: ticks ? c.totalMs / ticks : 0, share: all > 0 ? c.totalMs / all : 0, maxMs: c.maxMs }))
    .sort((a, b) => b.msPerTick - a.msPerTick || (a.id < b.id ? -1 : 1));
}
/** The top `count` Considerations as one line: "enemyProximity 0.210 ms/tick (31%, worst call 2.1 ms), ...". */
export function renderTopConsiderations(top: SideSummary['topConsiderations'], count = 3): string {
  return top.slice(0, count).map(c => `${c.id} ${c.msPerTick.toFixed(4)} ms/tick (${(c.share * 100).toFixed(0)}%, dearest call ${c.maxMs.toFixed(3)} ms)`).join(', ') || 'none';
}
/** The figures of one side over its matches. Rates are pooled (total changes over total Regiment-minutes), not a mean of per-match rates. */
export function summariseSide(results: readonly FightResult[]): SideSummary {
  const routs = results.flatMap(r => r.routs), seconds = routs.map(r => r.seconds);
  const minutes = results.reduce((sum, r) => sum + r.regimentMinutes, 0), changes = results.reduce((sum, r) => sum + r.behaviourChanges, 0);
  return {
    matches: results.length, finished: results.filter(r => r.finished).length, meanLength: mean(results.map(r => r.length)),
    routs: routs.length, routsPerMatch: results.length ? routs.length / results.length : 0,
    meanRoutSeconds: mean(seconds), medianRoutSeconds: percentile(seconds, 0.5), maxRoutSeconds: Math.max(0, ...seconds),
    openRouts: routs.filter(r => r.outcome === 'open').length, destroyedRouts: routs.filter(r => r.outcome === 'destroyed').length,
    changesPerRegimentMinute: minutes > 0 ? changes / minutes : 0,
    meanTickMs: mean(results.map(r => r.tick.meanMs)), maxTickMs: Math.max(0, ...results.map(r => r.tick.maxMs)),
    meanDecisionMs: mean(results.map(r => r.decision.meanMs)), maxDecisionMs: Math.max(0, ...results.map(r => r.decision.maxMs)),
    meanWarmDecisionMs: mean(results.flatMap(r => r.decision.warm ? [r.decision.warm.meanMs] : [])), maxWarmDecisionMs: Math.max(0, ...results.map(r => r.decision.warm?.maxMs ?? 0)),
    over2Ms: results.reduce((sum, r) => sum + r.decision.over2Ms, 0), over2Gc: results.reduce((sum, r) => sum + (r.decision.over2Gc ?? 0), 0),
    topConsiderations: rankConsiderations(results),
  };
}

const f = (n: number, digits = 2) => n.toFixed(digits);
export interface TableRow { metric: string; old: string; new: string; delta: string }
/** The side-by-side rows: old against new, with the difference (new minus old). */
export function comparisonRows(old: SideSummary, now: SideSummary): TableRow[] {
  const row = (metric: string, a: number, b: number, digits = 2): TableRow => ({ metric, old: f(a, digits), new: f(b, digits), delta: `${b - a >= 0 ? '+' : ''}${f(b - a, digits)}` });
  return [
    row('matches', old.matches, now.matches, 0), row('finished (a winner)', old.finished, now.finished, 0), row('mean match length (s)', old.meanLength, now.meanLength, 1),
    row('routs (total)', old.routs, now.routs, 0), row('routs per match', old.routsPerMatch, now.routsPerMatch),
    row('rout length, mean (s)', old.meanRoutSeconds, now.meanRoutSeconds, 1), row('rout length, median (s)', old.medianRoutSeconds, now.medianRoutSeconds, 1), row('rout length, longest (s)', old.maxRoutSeconds, now.maxRoutSeconds, 1),
    row('routs ended by destruction', old.destroyedRouts, now.destroyedRouts, 0), row('routs still going at match end', old.openRouts, now.openRouts, 0),
    row('Behaviour changes per Regiment per minute', old.changesPerRegimentMinute, now.changesPerRegimentMinute),
    row('tick time, mean of match means (ms, wall clock)', old.meanTickMs, now.meanTickMs, 3), row('tick time, worst tick (ms, wall clock)', old.maxTickMs, now.maxTickMs, 3),
    row('decision time per tick, mean of match means (ms, wall clock)', old.meanDecisionMs, now.meanDecisionMs, 4), row('decision time per tick, worst tick (ms, wall clock)', old.maxDecisionMs, now.maxDecisionMs, 3),
    row('decision time per tick, worst tick of a second play in the same worker, warm code (ms, wall clock)', old.maxWarmDecisionMs, now.maxWarmDecisionMs, 3), row('decision time per tick, mean of a second play, warm code (ms, wall clock)', old.meanWarmDecisionMs, now.meanWarmDecisionMs, 4),
    row('ticks over 2 ms (decision time, first play, all matches)', old.over2Ms, now.over2Ms, 0), row('  of which with a garbage collection inside', old.over2Gc, now.over2Gc, 0),
  ];
}

const pad = (text: string, width: number) => text.padEnd(width);
/** The comparison as a plain-text table for the console. */
export function renderConsoleTable(rows: readonly TableRow[], labels: { old: string; new: string }): string {
  const header: TableRow = { metric: 'metric', old: labels.old, new: labels.new, delta: 'new - old' };
  const all = [header, ...rows], width = (key: keyof TableRow) => Math.max(...all.map(r => r[key].length));
  const [a, b, c, d] = [width('metric'), width('old'), width('new'), width('delta')];
  const line = (r: TableRow) => `${pad(r.metric, a)}  ${r.old.padStart(b)}  ${r.new.padStart(c)}  ${r.delta.padStart(d)}`;
  return [line(header), `${'-'.repeat(a)}  ${'-'.repeat(b)}  ${'-'.repeat(c)}  ${'-'.repeat(d)}`, ...rows.map(line)].join('\n');
}
/** The comparison as a Markdown table. */
export function renderMarkdownTable(rows: readonly TableRow[], labels: { old: string; new: string }): string {
  return [`| Metric | ${labels.old} | ${labels.new} | new - old |`, '|---|---:|---:|---:|', ...rows.map(r => `| ${r.metric} | ${r.old} | ${r.new} | ${r.delta} |`)].join('\n');
}

/** A short list of the groups in a comma list, for labels: "engageHold,shoot". */
export function parseGroups(text: string | undefined, known: readonly string[]): string[] {
  if (!text) return [];
  const groups = text === 'all' ? [...known] : text.split(',').map(s => s.trim()).filter(Boolean);
  const unknown = groups.filter(g => !known.includes(g));
  if (unknown.length) throw new Error(`Unknown switch group(s): ${unknown.join(', ')}. Known: ${known.join(', ')}`);
  return [...new Set(groups)];
}

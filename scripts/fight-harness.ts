import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { pickExtended, pickVariations, VARIATIONS, type FightJob } from '../tests/fixtures/fight-harness';
import { changesPerRegimentMinute, pacingFailures, renderConsoleTable, renderMarkdownTable, renderSpreadTable, renderTopConsiderations, summarise, summaryRows, type FightResult } from '../tests/fixtures/fight-stats';

// The fight harness (#191): plays seeded all-AI matches and reports routs, rout lengths, Behaviour changes per Regiment per minute, the pacing rules, tick time and
// decision time. Not part of `pnpm test`. The old rules it once compared against are gone (#192); their figures are in docs/adr/0014. To compare two settings, run it
// twice with the same --matches and --seed, once with --set.
// Usage: pnpm fights:harness [--extended] [--matches N] [--seconds N] [--seed N] [--workers N] [--planner] [--no-warm] [--set path=value]... [--out DIR]
//   --matches   how many set-ups to play (default 12; at most the number of distinct set-ups, 15)
//   --seconds   match-time limit per match (default 600)
//   --seed      where in the fixed list of set-ups to start (wraps); same arguments, same matches
//   --workers   worker threads (default: half the cores, at most 4)
//   --planner   play with the planner Balance switch on (#199)
//   --no-warm   do not play each match a second time in the same worker (the warm worst-tick figure is then 0)
//   --extended  the tuning pass's set-ups (#221): each layout with any difficulty combination of the four seats (243 in all, see pickExtended), instead of the 15 fixed ones; `--matches 48` is then 16 per layout
//   --set       path=value, repeatable: a number of the `utility` block for this run, e.g. --set gateHoldDepth=9 --set behaviours.fallback.cohesion.curve.to=0.4
//   --out       folder for <stamp>.json and <stamp>.md (default out/fights, git-ignored)
const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const matches = Number(option('matches') ?? 12), limitSeconds = Number(option('seconds') ?? 600), seed = Number(option('seed') ?? 0);
const workers = Number(option('workers') ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))), outDir = option('out') ?? 'out/fights', planner = args.includes('--planner'), warm = !args.includes('--no-warm');
if (!(matches >= 1) || !(limitSeconds > 0) || !(workers >= 1) || !Number.isInteger(seed)) { console.error('bad arguments; see the usage comment in scripts/fight-harness.ts'); process.exit(2); }

const extended = args.includes('--extended');
for (const gone of ['--switches', '--side']) if (args.includes(gone)) { console.error(`${gone} is gone (#192): there is one side; see the usage comment in scripts/fight-harness.ts`); process.exit(2); }
const overrides: Record<string, number> = {};
args.forEach((a, i) => { if (a === '--set') { const [k, v] = (args[i + 1] ?? '').split('='); if (!k || !Number.isFinite(Number(v))) { console.error('--set needs path=number'); process.exit(2); } overrides[k] = Number(v); } });
const variations = extended ? pickExtended(matches, seed) : pickVariations(matches, seed);
if (variations.length < matches) console.log(`note: only ${VARIATIONS.length} distinct set-ups exist; playing ${variations.length}`);
const jobs: FightJob[] = variations.map(variation => ({ variation, planner, limitSeconds, warm, overrides }));
const results: FightResult[] = new Array(jobs.length);
let next = 0, done = 0;
const runJob = (job: FightJob) => new Promise<FightResult>((resolve, reject) => {
  const worker = new Worker(new URL('../tests/fixtures/fight-harness.ts', import.meta.url), { workerData: job });
  worker.once('message', resolve); worker.once('error', reject);
});
const started = Date.now();
await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, async () => {
  while (next < jobs.length) {
    const index = next++, r = await runJob(jobs[index]);
    results[index] = r;
    console.log(`[${++done}/${jobs.length}] ${r.variation.padEnd(52)} ${r.length.toFixed(0)} s ${r.finished ? '' : '(no winner) '}routs ${r.routs.length} changes/reg-min ${changesPerRegimentMinute(r).toFixed(2)} tick ${r.tick.meanMs.toFixed(3)}/${r.tick.maxMs.toFixed(1)} ms, decisions ${r.decision.meanMs.toFixed(4)}/${r.decision.maxMs.toFixed(2)} ms (worst at tick ${r.decision.worstTick}, ${r.decision.over2Ms} over 2 ms, ${r.decision.over2Gc ?? '?'} with GC${r.decision.warm ? `; warm second play ${r.decision.warm.meanMs.toFixed(4)}/${r.decision.warm.maxMs.toFixed(2)} ms at tick ${r.decision.warm.worstTick}, ${r.decision.warm.over2Ms} over 2 ms, ${r.decision.warm.over2Gc ?? '?'} with GC` : ''}) [${r.wallSeconds.toFixed(0)} s wall]`);
  }
}));
const summary = summarise(results), rows = summaryRows(summary), setting = Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(', ');
const spreads = `### ${results.length} matches${setting ? `, ${setting}` : ''}\n\n${renderSpreadTable(results)}`;
console.log(`\n${spreads}\n`);
const topLine = `Dearest Considerations (ms per tick, share of the Consideration time; \`view\` is building the shared RegimentView): ${renderTopConsiderations(summary.topConsiderations)}`;
console.log(`\n${renderConsoleTable(rows)}\n`);
console.log(`${topLine}\n`);
console.log('Tick time is the wall-clock of one `step` (AI thinking, combat and the Behaviour loop together) and depends on machine load and the other workers; a second run on a busier machine reads higher. Decision time is the Behaviour loop alone in one tick (all Regiments), read from `observeDecisionTime`; the pass mark of ADR 0014 is a 0.5 ms mean; ticks over 2 ms are reported, not gated.');

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const meta = { generated: new Date().toISOString(), extended, overrides, planner, matches: variations.length, seconds: limitSeconds, seed, workers, wallSeconds: (Date.now() - started) / 1000 };
const perMatch = results.map(r => `| ${r.variation} | ${r.length.toFixed(0)}${r.finished ? '' : ' (no winner)'} | ${r.routs.length} | ${r.routs.map(x => `${x.seconds.toFixed(0)}${x.outcome === 'open' ? '+' : x.outcome === 'destroyed' ? 'x' : ''}`).join(' ') || '-'} | ${changesPerRegimentMinute(r).toFixed(2)} | ${pacingFailures(r).join(', ') || 'pass'} |`);
const markdown = `# Fight harness results (#191)

Generated ${meta.generated}. ${variations.length} set-ups${setting ? `, ${setting}` : ''}${planner ? ', planner on' : ''}, limit ${limitSeconds} s of match time, seed ${seed}. Matches differ only by alliance layout and per-seat difficulty (the rules hold no random number), so the run repeats exactly except for wall-clock figures.

${renderMarkdownTable(rows)}

## Spread over matches

Sample standard deviation (n - 1), minimum and maximum over the matches. Pacing rules are those of tests/match-pacing.test.ts applied to each match.

${spreads}

${topLine}

Tick time is the wall-clock of one \`step\` (AI thinking, combat and the Behaviour loop together); it depends on machine load and on the other workers. Decision time is the Behaviour loop alone in one tick (all Regiments together; ADR 0014: the pass mark is a 0.5 ms mean, ticks over 2 ms are reported). A rout length is seconds from the break to the rally or the Regiment's destruction.

## Per set-up

| Set-up | Length (s) | Routs | Rout lengths (s; x destroyed, + still going) | Changes per Regiment-minute | Pacing rules |
|---|---|---|---|---|---|
${perMatch.join('\n')}
`;
await mkdir(outDir, { recursive: true });
await writeFile(`${outDir}/${stamp}.json`, JSON.stringify({ meta, results }, null, 2) + '\n');
await writeFile(`${outDir}/${stamp}.md`, markdown);
console.log(`wrote ${outDir}/${stamp}.json and ${outDir}/${stamp}.md`);

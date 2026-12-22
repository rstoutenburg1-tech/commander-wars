import { mkdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { BALANCES } from '../src/game/balance';
import { pickExtended, pickVariations, VARIATIONS, type FightJob } from '../tests/fixtures/fight-harness';
import { changesPerRegimentMinute, comparisonRows, parseGroups, renderConsoleTable, renderMarkdownTable, renderSpreadTable, renderTopConsiderations, summariseSide, type FightResult } from '../tests/fixtures/fight-stats';

// The fight harness (#191): plays seeded all-AI matches with the Behaviour switch groups off ("old") and on ("new") and prints old against new:
// routs, rout lengths, Behaviour changes per Regiment per minute and tick time. Not part of `pnpm test`.
// Usage: pnpm fights:harness [--switches engageHold[,shoot,...]|all] [--matches N] [--seconds N] [--seed N] [--workers N] [--planner] [--out DIR]
//   --switches  the `utility.switches` groups that are on for the "new" side (default engageHold); the "old" side has them all off. Names are read from the
//               Balance, so a group added later works with no change here. `--switches all` turns every group on.
//   --matches   how many set-ups to play, each once per side (default 12; at most the number of distinct set-ups, 15)
//   --seconds   match-time limit per match (default 600)
//   --seed      where in the fixed list of set-ups to start (wraps); same arguments, same matches
//   --workers   worker threads (default: half the cores, at most 4)
//   --planner   both sides play with the planner Balance switch on (#199) as well
//   --no-warm   do not play each new-side match a second time in the same worker (the warm worst-tick figure is then 0)
//   --extended  the tuning pass's set-ups (#221): each layout with any difficulty combination of the four seats (243 in all, see pickExtended), instead of the 15 fixed ones; `--matches 48` is then 16 per layout
//   --side      both (default), new or old: play only that side (the old side does not depend on any Balance number, so a sweep plays it once)
//   --set       path=value, repeatable: a number of the `utility` block for the new side, e.g. --set gateHoldDepth=9 --set behaviours.fallback.cohesion.curve.to=0.4
//   --out       folder for <stamp>.json and <stamp>.md (default out/fights, git-ignored)
const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const known = Object.keys(BALANCES.default.utility.switches);
let groups: string[];
try { groups = parseGroups(option('switches') ?? 'engageHold', known); } catch (error) { console.error((error as Error).message); process.exit(2); }
const matches = Number(option('matches') ?? 12), limitSeconds = Number(option('seconds') ?? 600), seed = Number(option('seed') ?? 0);
const workers = Number(option('workers') ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))), outDir = option('out') ?? 'out/fights', planner = args.includes('--planner'), warm = !args.includes('--no-warm');
if (!groups.length || !(matches >= 1) || !(limitSeconds > 0) || !(workers >= 1) || !Number.isInteger(seed)) { console.error('bad arguments; see the usage comment in scripts/fight-harness.ts'); process.exit(2); }

const extended = args.includes('--extended'), side = option('side') ?? 'both';
const overrides: Record<string, number> = {};
args.forEach((a, i) => { if (a === '--set') { const [k, v] = (args[i + 1] ?? '').split('='); if (!k || !Number.isFinite(Number(v))) { console.error('--set needs path=number'); process.exit(2); } overrides[k] = Number(v); } });
if (!['both', 'new', 'old'].includes(side)) { console.error('--side is both, new or old'); process.exit(2); }
const variations = extended ? pickExtended(matches, seed) : pickVariations(matches, seed);
if (variations.length < matches) console.log(`note: only ${VARIATIONS.length} distinct set-ups exist; playing ${variations.length} per side`);
const newLabel = `new (${groups.join('+')})`;
const jobs: FightJob[] = variations.flatMap(variation => [
  ...side === 'new' ? [] : [{ variation, side: 'old', groups: [], planner, limitSeconds } as FightJob],
  ...side === 'old' ? [] : [{ variation, side: 'new', groups, planner, limitSeconds, warm, overrides } as FightJob],
]);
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
    console.log(`[${++done}/${jobs.length}] ${r.side.padEnd(3)} ${r.variation.padEnd(52)} ${r.length.toFixed(0)} s ${r.finished ? '' : '(no winner) '}routs ${r.routs.length} changes/reg-min ${changesPerRegimentMinute(r).toFixed(2)} tick ${r.tick.meanMs.toFixed(3)}/${r.tick.maxMs.toFixed(1)} ms, decisions ${r.decision.meanMs.toFixed(4)}/${r.decision.maxMs.toFixed(2)} ms (worst at tick ${r.decision.worstTick}, ${r.decision.over2Ms} over 2 ms, ${r.decision.over2Gc ?? '?'} with GC${r.decision.warm ? `; warm second play ${r.decision.warm.meanMs.toFixed(4)}/${r.decision.warm.maxMs.toFixed(2)} ms at tick ${r.decision.warm.worstTick}, ${r.decision.warm.over2Ms} over 2 ms, ${r.decision.warm.over2Gc ?? '?'} with GC` : ''}) [${r.wallSeconds.toFixed(0)} s wall]`);
  }
}));
const oldResults = results.filter(r => r.side === 'old'), newResults = results.filter(r => r.side === 'new');
const oldSummary = summariseSide(oldResults), newSummary = summariseSide(newResults), rows = comparisonRows(oldSummary, newSummary);
const spreads = [oldResults.length ? `### Old side (all off), ${oldResults.length} matches\n\n${renderSpreadTable(oldResults)}` : '', newResults.length ? `### New side (${groups.join(', ')}${Object.keys(overrides).length ? `; ${Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(', ')}` : ''}), ${newResults.length} matches\n\n${renderSpreadTable(newResults)}` : ''].filter(Boolean).join('\n\n');
console.log(`\n${spreads}\n`);
const topLine = `Dearest Considerations on the new side (ms per tick, share of the Consideration time; \`view\` is building the shared RegimentView): ${renderTopConsiderations(newSummary.topConsiderations)}`;
const labels = { old: 'old (all off)', new: newLabel };
console.log(`\n${renderConsoleTable(rows, labels)}\n`);
console.log(`${topLine}\n`);
console.log('Tick time is the wall-clock of one `step` (AI thinking, combat and the Behaviour loop together) and depends on machine load and the other workers; compare the sides run in the same session, not across runs. Decision time is the Behaviour loop alone in one tick (all Regiments), read from `observeDecisionTime`; the budget of ADR 0014 is 0.5 ms mean and 2 ms worst.');

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const meta = { generated: new Date().toISOString(), side, extended, overrides, switches: groups, planner, matches: variations.length, seconds: limitSeconds, seed, workers, wallSeconds: (Date.now() - started) / 1000 };
const perMatch = side !== 'both' ? [] : variations.map(v => {
  const o = oldResults.find(r => r.variation === v.name)!, n = newResults.find(r => r.variation === v.name)!;
  return `| ${v.name} | ${o.length.toFixed(0)} / ${n.length.toFixed(0)} | ${o.routs.length} / ${n.routs.length} | ${n.routs.map(r => `${r.seconds.toFixed(0)}${r.outcome === 'open' ? '+' : r.outcome === 'destroyed' ? 'x' : ''}`).join(' ') || '-'} | ${changesPerRegimentMinute(n).toFixed(2)} |`;
});
const markdown = `# Fight harness results (#191)

Generated ${meta.generated}. New side: \`utility.switches\` ${groups.join(', ')} on; old side: all off${planner ? '; planner on for both' : ''}. ${variations.length} set-ups, each played once per side, limit ${limitSeconds} s of match time, seed ${seed}. Matches differ only by alliance layout and per-seat difficulty (the rules hold no random number), so the run repeats exactly except for wall-clock figures.

${renderMarkdownTable(rows, labels)}

## Spread over matches

Sample standard deviation (n - 1), minimum and maximum over the matches of a side. Pacing rules are those of tests/match-pacing.test.ts applied to each match.

${spreads}

${topLine}

Tick time is the wall-clock of one \`step\` (AI thinking, combat and the Behaviour loop together); it depends on machine load and on the other workers, so compare the two sides of one run, not runs. Decision time is the Behaviour loop alone in one tick (all Regiments together; ADR 0014 proposes 0.5 ms mean, 2 ms worst). A rout length is seconds from the break to the rally or the Regiment's destruction.

## Per set-up (old / new)

| Set-up | Length (s) | Routs | New side rout lengths (s; x destroyed, + still going) | New side changes per Regiment-minute |
|---|---|---|---|---|
${perMatch.join('\n')}
`;
await mkdir(outDir, { recursive: true });
await writeFile(`${outDir}/${stamp}.json`, JSON.stringify({ meta, results }, null, 2) + '\n');
await writeFile(`${outDir}/${stamp}.md`, markdown);
console.log(`wrote ${outDir}/${stamp}.json and ${outDir}/${stamp}.md`);

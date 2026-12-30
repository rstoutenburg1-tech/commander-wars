import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { KINGDOM_ALLIANCES, summariseKingdom, type KingdomResult } from '../tests/fixtures/kingdom-stocks';
import { LAYOUTS,formatReport, harnessJobs, type Difficulty, type HarnessJob, type HarnessResult } from '../tests/fixtures/ai-harness';

// The AI-versus-AI harness (#196, ADR 0013). Plays all-AI matches in worker threads and reports, per match: length, winner by seat and by
// alliance layout, idle time per AI player and planning time per think. Not part of `pnpm test`.
// Usage: pnpm ai:harness [--seconds N] [--difficulty easy,normal,hard] [--layout 0,1,2] [--workers N] [--out docs/ai-harness-baseline]
//   --seconds   match-time limit per match (default 1500; a short value such as 60 is a quick smoke run)
//   --layout    indexes into the three alliance layouts (0 free for all, 1 neighbours allied, 2 across the river allied)
//   --planner   play with the planner Balance switch on (#199); the result lists, per seat, when the Keep reached each Tier
//   --out       path without extension: writes <out>.json and <out>.md; without it only a summary is printed
//   --kingdom   instead: Kingdom matches of four Normal seats (#260), eight per Map, the median gold, wood and ore in stock at minutes 15
//               and 30 and the Tier 3 and Siege Workshop times. --map default,riverlands; --seconds (1800); --matches N: only the first N of the eight; --out writes <out>.json;
//               --peace: nobody attacks, one match per Map (a match at war is often over before minute 30).
//               Riverlands is read from CW_CLIENT_FIXTURES, by default ../commander-wars-unreal/Fixtures.
const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
if (args.includes('--kingdom')) {
  const seconds = Number(option('seconds') ?? 1800), maps = option('map')?.split(',') ?? ['default', 'riverlands'];
  const pool = Number(option('workers') ?? Math.max(1, availableParallelism() - 1));
  // With nobody attacking, who is allied changes nothing: one match a Map.
  const queue = maps.flatMap(map => KINGDOM_ALLIANCES.slice(0, Number(option('matches') ?? (args.includes('--peace') ? 1 : KINGDOM_ALLIANCES.length))).map(alliance => ({ map, alliance, limitSeconds: seconds, peace: args.includes('--peace') })));
  const done: KingdomResult[] = new Array(queue.length);
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(pool, queue.length) }, async () => {
    while (at < queue.length) {
      const index = at++;
      done[index] = await new Promise<KingdomResult>((resolve, reject) => {
        const worker = new Worker(new URL('../tests/fixtures/kingdom-stocks.ts', import.meta.url), { workerData: queue[index] });
        worker.once('message', resolve); worker.once('error', reject);
      });
      console.log(JSON.stringify(done[index]));
    }
  }));
  console.log(summariseKingdom(done));
  const path = option('out');
  if (path) await writeFile(`${path}.json`, JSON.stringify(done) + '\n');
  process.exit(0);
}
const limitSeconds = Number(option('seconds') ?? 1500);
const difficulties = option('difficulty')?.split(',') as Difficulty[] | undefined;
const layoutNames = Object.keys(LAYOUTS), layouts = option('layout')?.split(',').map(index => layoutNames[Number(index)]);
const workers = Number(option('workers') ?? Math.max(1, availableParallelism() - 1)), out = option('out');
if (difficulties?.some(d => !['easy', 'normal', 'hard'].includes(d)) || layouts?.some(l => !l) || !(limitSeconds > 0) || !(workers >= 1)) { console.error('bad arguments; see the usage comment in scripts/ai-harness.ts'); process.exit(2); }

const jobs = harnessJobs({ difficulties, layouts, limitSeconds, planner: args.includes('--planner') });
const results: HarnessResult[] = new Array(jobs.length);
let next = 0;
const runJob = (job: HarnessJob) => new Promise<HarnessResult>((resolve, reject) => {
  const worker = new Worker(new URL('../tests/fixtures/ai-harness.ts', import.meta.url), { workerData: job });
  worker.once('message', resolve); worker.once('error', reject);
});
await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, async () => {
  while (next < jobs.length) {
    const index = next++, result = await runJob(jobs[index]);
    results[index] = result;
    console.log(`${result.difficulty.padEnd(6)} ${result.layout.padEnd(36)} length ${result.length.toFixed(0)} s ${result.finished ? '' : '(no winner) '}winner seat ${result.winnerSeat} alliance ${result.winnerAlliance} idle ${result.idleShare.map(share => `${(share * 100).toFixed(0)}%`).join('/')} tiers ${(result.tierTimes ?? []).map(times => times.map(Math.round).join(',') || '-').join(' | ')} think ${result.planning.meanMs.toFixed(3)} ms (max ${result.planning.maxMs.toFixed(3)}) [${result.wallSeconds.toFixed(0)} s wall]`);
  }
}));
if (out) {
  await writeFile(`${out}.json`, JSON.stringify({ limitSeconds, results }, null, 2) + '\n');
  await writeFile(`${out}.md`, formatReport(results, { limitSeconds, generated: new Date().toISOString().slice(0, 10) }));
  console.log(`wrote ${out}.json and ${out}.md`);
}

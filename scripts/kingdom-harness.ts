import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { BALANCES } from '../src/game/balance';
import { MINUTES, type MatchJob, type MatchResult, type Sample } from '../tests/fixtures/kingdom-harness';
import { KINGDOM_ALLIANCES, hasObstacles, sumLedgers, type Goods } from '../tests/fixtures/kingdom-stocks';

// The Kingdom harness (#258, #288): whole matches of four Normal computer players; per seat and minute 10/15/20/30/45 the stocks,
// what came in and went out in gold, wood and ore, the army and what it cost, the Keep Tier times, when the match ended and who won.
// Not part of `pnpm test`.
// Usage: pnpm kingdom:harness [--map default,riverlands] [--alliance 0] [--rotate 0,1,2,3] [--seconds 2700] [--set path=value]...
//                             [--workers 2] [--out out/kingdom/name] [--from a.json,b.json]
//   --alliance  indexes into KINGDOM_ALLIANCES (0 all against all)
//   --rotate    each value plays every Map and alliance once with the AI profiles that many seats on: seat s plays profile s + rotate
//   --set       path=value, repeatable: a number of the Balance for this run, e.g. --set kingdom.tiers.2.time=60
//   --workers   1 or 2 worker threads (default 2)
//   --out       path without extension: <out>.json and <out>.md (default out/kingdom/<stamp>, git-ignored)
//   --from      play nothing: report the matches of these JSON files together
//   Riverlands is read from CW_CLIENT_FIXTURES, by default ../commander-wars-unreal/Fixtures.
const args = process.argv.slice(2);
const usage = (why: string): never => { console.error(`${why}; see the usage comment in scripts/kingdom-harness.ts`); process.exit(2); };
const values = new Map<string, string>(), overrides: Record<string, number> = {};
for (let i = 0; i < args.length; i++) {
  const name = args[i];
  if (name === '--set') { const [k, v] = (args[++i] ?? '').split('='); if (!k || !v || !Number.isFinite(Number(v))) usage('--set needs path=number'); overrides[k] = Number(v); }
  else if (['--map', '--alliance', '--rotate', '--seconds', '--workers', '--out', '--from'].includes(name) && args[i + 1]) values.set(name, args[++i]);
  else usage(`unknown argument ${name}`);
}
const list = (name: string, fallback: string) => (values.get(name) ?? fallback).split(',');
const limitSeconds = Number(values.get('--seconds') ?? 2700), workers = Number(values.get('--workers') ?? 2);
if (!(limitSeconds > 0) || workers !== 1 && workers !== 2) usage('bad --seconds or --workers (1 or 2)');
// Maps take turns, so that a run stopped early has played every one.
const jobs: MatchJob[] = list('--rotate', '0,1,2,3').flatMap(rotate => list('--alliance', '0').flatMap(alliance => list('--map', 'default,riverlands').map(map => {
  if (!KINGDOM_ALLIANCES[Number(alliance)] || !(Number(rotate) >= 0)) usage('bad --alliance or --rotate');
  return { map, alliance: KINGDOM_ALLIANCES[Number(alliance)], rotate: Number(rotate), limitSeconds, overrides };
})));
const out = values.get('--out') ?? `out/kingdom/${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;

const median = (all: number[]) => {
  const sorted = [...all].sort((a, b) => a - b), mid = sorted.length / 2;
  return sorted.length ? Math.round((sorted[Math.floor(mid - 0.5)] + sorted[Math.ceil(mid - 0.5)]) / 2 * 10) / 10 : NaN;
};
const total = (goods: Goods) => goods.reduce((a, b) => a + b, 0);
const share = (goods: Goods) => goods.map(n => Math.round(100 * n / (total(goods) || 1))).join('/');
const add = (all: Goods[]) => all.reduce((sum, g): Goods => [sum[0] + g[0], sum[1] + g[1], sum[2] + g[2]], [0, 0, 0] as Goods);
const NOT_SPENT = ['sold', 'lost'];
const TROOPS = new Set(Object.keys(BALANCES.default.kingdom.training).filter(kind => kind !== 'builder'));

function report(results: MatchResult[]): string {
  const lines: string[] = [];
  for (const map of [...new Set(results.map(r => r.map))]) {
    const of = results.filter(r => r.map === map);
    lines.push(`\n## ${map} (${of.length} matches)\n`, `Obstacles loaded: ${hasObstacles(map) ? 'yes' : 'no'}.\n`, '| Minute | Seats | Median gold/wood/ore | Largest / smallest | Income % | Spending % | Army cost % | Median troops | Median Tier |', '|---|---|---|---|---|---|---|---|---|');
    MINUTES.forEach((minute, i) => {
      // Seats still in a match that was still going.
      const seats = of.flatMap(r => r.seats.flatMap(s => s.samples[i] && !s.samples[i].out ? [s.samples[i]] : []));
      if (!seats.length) return;
      const stock = [0, 1, 2].map(g => median(seats.map(s => s.stock[g])));
      const ledger = sumLedgers(seats.map(s => s.ledger));
      const spent = add(Object.entries(ledger.spend).flatMap(([category, amounts]) => NOT_SPENT.includes(category) ? [] : [amounts]));
      lines.push(`| ${minute} | ${seats.length} | ${stock.join(' / ')} | ${(Math.max(...stock) / Math.max(1, Math.min(...stock))).toFixed(1)} | ${share(ledger.income)} | ${share(spent)} | ${share(add(seats.map(s => s.army)))} | ${median(seats.map(s => s.troops))} | ${median(seats.map(s => s.tier))} |`);
    });
    // What the troops of the whole run cost, those who fell too, and everything else that was bought.
    const ledger = sumLedgers(of.flatMap(r => r.seats.map(s => s.ledger)));
    const troopSpend = add(Object.entries(ledger.spend).flatMap(([category, amounts]) => TROOPS.has(category) ? [amounts] : []));
    lines.push('', `Gold share of all troops trained: ${share(troopSpend)}% (gold/wood/ore ${troopSpend.map(Math.round).join('/')}).`);
    lines.push(`Spent by category, gold/wood/ore: ${Object.entries(ledger.spend).map(([category, amounts]) => `${category} ${amounts.map(Math.round).join('/')}`).join('; ')}.`);
    for (const [name, key] of [['Tier 2', 'tier2'], ['Tier 3', 'tier3']] as const) {
      const times = of.flatMap(r => r.seats.map(s => s[key])).filter(t => t !== null);
      const firsts = of.map(r => Math.min(...r.seats.map(s => s[key] ?? Infinity))).filter(Number.isFinite);
      lines.push(`${name}: median ${median(times)} min over ${times.length} of ${of.length * 4} seats; first of a match, median ${median(firsts)} min.`);
    }
    lines.push('', '| Alliances | Rotate | Length (min) | Ended | Winner | Strength by profile 0/1/2/3 | Out (profile at minute) |', '|---|---|---|---|---|---|---|');
    for (const r of of) {
      const byProfile = [...r.seats].sort((a, b) => a.profile - b.profile);
      const alive = r.seats.filter(s => s.outAt === null);
      const leader = [...r.seats].sort((a, b) => b.strength - a.strength)[0];
      lines.push(`| ${r.alliance.join('')} | ${r.rotate} | ${r.length.toFixed(1)} | ${r.ended ? 'yes' : 'no'} | ${r.ended ? `profile ${alive.map(s => s.profile).join('+')}` : `strongest: ${leader.profile}`} | ${byProfile.map(s => s.strength).join('/')} | ${r.seats.filter(s => s.outAt !== null).map(s => `${s.profile} at ${s.outAt!.toFixed(1)}`).join(', ') || '-'} |`);
    }
    lines.push('', '| Profile | Won (match ended) | Strongest at the limit | Share of matches | Fell | Mean share of strength |', '|---|---|---|---|---|---|');
    for (let profile = 0; profile < 4; profile++) {
      const won = of.filter(r => r.ended && r.seats.some(s => s.profile === profile && s.outAt === null)).length;
      const strongest = of.filter(r => !r.ended && [...r.seats].sort((a, b) => b.strength - a.strength)[0].profile === profile).length;
      const fell = of.filter(r => r.seats.some(s => s.profile === profile && s.outAt !== null)).length;
      const strength = of.reduce((sum, r) => sum + r.seats.find(s => s.profile === profile)!.strength / (r.seats.reduce((a, s) => a + s.strength, 0) || 1), 0) / of.length;
      lines.push(`| ${profile} | ${won} | ${strongest} | ${Math.round(100 * (won + strongest) / of.length)}% | ${fell} | ${Math.round(100 * strength)}% |`);
    }
  }
  return lines.join('\n');
}

let results: MatchResult[] = [];
if (values.has('--from')) {
  for (const file of list('--from', '')) results.push(...(JSON.parse(await readFile(file, 'utf8')) as MatchResult[]));
} else {
  const queue = jobs.map((job, index) => ({ job, index }));
  await mkdir(dirname(out), { recursive: true });
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, async () => {
    const worker = new Worker(new URL('../tests/fixtures/kingdom-harness.ts', import.meta.url), { workerData: 'kingdom' });
    for (let next = queue.shift(); next; next = queue.shift()) {
      const result = await new Promise<MatchResult>((resolve, reject) => {
        const failed = (error: unknown) => reject(error);
        worker.once('error', failed);
        worker.once('message', (r: MatchResult) => { worker.off('error', failed); resolve(r); });
        worker.postMessage(next!.job);
      });
      results[next.index] = result;
      // Written as it goes, so that a stopped run keeps what it has played.
      await writeFile(`${out}.json`, JSON.stringify(results.filter(Boolean)) + '\n');
      console.log(`${result.map} alliances ${result.alliance.join('')} rotate ${result.rotate}: ${result.length.toFixed(1)} min${result.ended ? ', ended' : ''} [${result.wallSeconds.toFixed(0)} s]`);
    }
    await worker.terminate();
  }));
  results = results.filter(Boolean);
}
const setting = Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(', ');
const body = `# Kingdom harness\n${setting ? `\nSet for this run: ${setting}.\n` : ''}${report(results)}\n`;
await mkdir(dirname(out), { recursive: true });
await writeFile(`${out}.md`, body);
console.log(body);
console.log(`wrote ${out}.md`);

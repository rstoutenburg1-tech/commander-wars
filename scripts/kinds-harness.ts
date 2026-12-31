import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { BALANCES } from '../src/game/balance';
import type { Kind } from '../src/game/units';
import { PURSE } from '../tests/fixtures/foot-fights';
import { ensureKindsBalance, type KindsJob, type Score } from '../tests/fixtures/kinds-harness';

// The kinds harness (#290, ADR 0018): every Kingdom troop kind against every other at equal training price (PURSE, gold + wood + ore), twelve fixed set-ups a pair,
// basic and elite. Both sides are ordered to Advance on where the other stands; horsemen are under the Charge doctrine. Not part of `pnpm test`.
// Usage: pnpm kinds:harness [--tables basic,elite,mixed] [--pairs a:b,c:d] [--targets] [--set path=value]... [--workers N] [--out FILE]
//   --tables   basic: the twelve at level 2 (basic troops as they are); elite: elite against elite (a basic troop has no elite form); mixed: each elite kind against the level 2 form of every kind
//   --pairs    only these pairs, in whichever of the chosen tables hold them; the first of a pair is the row
//   --targets  instead of the tables, the outcomes the roles of ADR 0018 ask for, each with its score; `--pairs` narrows them to those pairs
//   --set      path=value, repeatable: a number of the Balance for this run, e.g. --set stats.pikeman.damage=18 --set kingdom.elite.lancer.health=1.1
//   --workers  worker threads (default 2)
//   --out      the Markdown file (default out/kinds/<stamp>.md, git-ignored)
const args = process.argv.slice(2);
const usage = (why: string): never => { console.error(`${why}; see the usage comment in scripts/kinds-harness.ts`); process.exit(2); };
const values = new Map<string, string>(), overrides: Record<string, number> = {};
let targetsOnly = false;
for (let i = 0; i < args.length; i++) {
  const name = args[i];
  if (name === '--targets') targetsOnly = true;
  else if (name === '--set') { const [k, v] = (args[++i] ?? '').split('='); if (!k || !v || !Number.isFinite(Number(v))) usage('--set needs path=number'); overrides[k] = Number(v); }
  else if (['--tables', '--pairs', '--workers', '--out'].includes(name) && args[i + 1]) values.set(name, args[++i]);
  else usage(`unknown argument ${name}`);
}
const balance = BALANCES[ensureKindsBalance(overrides)];
const ELITE = Object.keys(balance.kingdom.elite) as Kind[], BASIC: Kind[] = ['footman', 'archer', 'musketeer', 'knight'], KINDS: Kind[] = [...BASIC, ...ELITE];
const priceOf = (kind: Kind) => { const { gold, wood, ore } = balance.kingdom.training[kind as 'footman'].cost; return gold + wood + ore; };
const workers = Number(values.get('--workers') ?? 2);
if (!(workers >= 1)) usage('bad --workers');
const tables = (values.get('--tables') ?? 'basic,elite,mixed').split(',');
if (tables.some(t => !['basic', 'elite', 'mixed'].includes(t))) usage('bad --tables');
const pairs = values.get('--pairs')?.split(',').map(p => {
  const [a, b] = p.split(':') as Kind[];
  if (!KINDS.includes(a) || !KINDS.includes(b)) usage(`bad pair ${p}`);
  return [a, b] as const;
});
const wanted = (a: Kind, b: Kind) => !pairs || pairs.some(([x, y]) => x === a && y === b || x === b && y === a);

/** A kind has an elite form or it does not: a basic troop fights as he is. */
const job = (mode: KindsJob['mode'], first: Kind, second: Kind, eliteFirst: boolean, eliteSecond: boolean, extra: Record<string, number> = {}): KindsJob =>
  ({ mode, first, second, elites: [eliteFirst && ELITE.includes(first), eliteSecond && ELITE.includes(second)], overrides: { ...overrides, ...extra } });
const label = (kind: Kind, elite: boolean) => `${elite ? 'elite ' : ''}${kind}`;
const describe = (j: KindsJob) => `${label(j.first, j.elites[0])} ${j.mode === 'held' ? 'held and charged by' : j.mode === 'contact' ? 'at contact v' : 'v'} ${label(j.second, j.elites[1])}${j.overrides?.['kingdom.elite.crossbowman.shooterDamage'] === 1 ? ' (no pavise)' : ''}`;

/** Runs the jobs on the worker threads, each distinct one once, and prints a line as each finishes. */
async function play(jobs: readonly KindsJob[]): Promise<(j: KindsJob) => Score> {
  const key = (j: KindsJob) => JSON.stringify([j.mode, j.first, j.second, j.elites, Object.entries(j.overrides ?? {}).sort()]);
  const queue = [...new Map(jobs.map(j => [key(j), j])).values()], scores = new Map<string, Score>(), total = queue.length;
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(workers, total) }, async () => {
    const worker = new Worker(new URL('../tests/fixtures/kinds-harness.ts', import.meta.url), { workerData: 'kinds' });
    for (let j = queue.shift(); j; j = queue.shift()) {
      const started = Date.now();
      const score = await new Promise<Score>((resolve, reject) => {
        const failed = (error: unknown) => reject(error);
        worker.once('error', failed);
        worker.once('message', (s: Score) => { worker.off('error', failed); resolve(s); });
        worker.postMessage(j);
      });
      scores.set(key(j), score);
      console.log(`[${++done}/${total}] ${describe(j)}: ${score.first}-${score.second}${score.neither ? ` (${score.neither} neither)` : ''} [${((Date.now() - started) / 1000).toFixed(1)} s]`);
    }
    await worker.terminate();
  }));
  return j => scores.get(key(j))!;
}

const counts = `Purse ${PURSE} (gold + wood + ore). Head counts: ${KINDS.map(k => `${k} ${Math.floor(PURSE / priceOf(k))} at ${priceOf(k)}`).join(', ')}.`;
const setting = Object.entries(overrides).map(([k, v]) => `${k}=${v}`).join(', ');
const started = Date.now();
const out = values.get('--out') ?? `out/kinds/${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
async function write(body: string) {
  const minutes = ((Date.now() - started) / 60000).toFixed(1);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `# Kinds harness (#290)\n\n${counts}${setting ? ` Set for this run: ${setting}.` : ''} ${minutes} minutes with ${workers} workers.\n\n${body}\n`);
  console.log(`wrote ${out} (${minutes} minutes)`);
}

/** The outcomes of the roles (ADR 0018): the first of each wins at least nine of the twelve. */
const ROLES: readonly [winner: Kind, loser: Kind][] = [
  ['pikeman', 'knight'], ['pikeman', 'lancer'], ['pikeman', 'hussar'], ['archer', 'pikeman'], ['longbowman', 'pikeman'], ['crossbowman', 'pikeman'],
  ['swordsman', 'footman'], ['swordsman', 'pikeman'], ['knight', 'swordsman'], ['lancer', 'swordsman'],
  ['longbowman', 'archer'], ['longbowman', 'musketeer'], ['knight', 'longbowman'], ['hussar', 'longbowman'],
  ['crossbowman', 'knight'], ['crossbowman', 'lancer'], ['footman', 'crossbowman'], ['swordsman', 'crossbowman'],
  ['sharpshooter', 'archer'], ['sharpshooter', 'musketeer'], ['sharpshooter', 'longbowman'], ['sharpshooter', 'crossbowman'], ['footman', 'sharpshooter'], ['knight', 'sharpshooter'],
  ['grenadier', 'footman'], ['grenadier', 'pikeman'], ['archer', 'grenadier'], ['longbowman', 'grenadier'], ['sharpshooter', 'grenadier'], ['knight', 'grenadier'],
  ['lancer', 'knight'],
  ['hussar', 'archer'], ['knight', 'hussar'], ['lancer', 'hussar'],
];
/** Footmen who hold facing a Lancer's charge stop it. */
const HELD_ROLES: readonly [held: Kind, rider: Kind][] = [['footman', 'lancer']];

interface Target { point: number; job: KindsJob; text: (s: Score) => string; met: (s: Score) => boolean }
function targets(): Target[] {
  const list: Target[] = [];
  const add = (point: number, j: KindsJob, text: (s: Score) => string, met: (s: Score) => boolean) => { if (wanted(j.first, j.second)) list.push({ point, job: j, text, met }); };
  const atLeast = (point: number, j: KindsJob) => add(point, j, s => `${s.first} of 12, needs 9 or more`, s => s.first >= 9);
  for (const [a, b] of ROLES) atLeast(2, job('duel', a, b, false, false));
  for (const [a, b] of HELD_ROLES) atLeast(2, job('held', a, b, false, false));
  add(3, job('duel', 'pikeman', 'footman', false, false), s => `${s.first} of 12, needs 4 to 8`, s => s.first >= 4 && s.first <= 8);
  add(3, job('duel', 'archer', 'footman', false, false), s => `${s.first} of 12 (the measure for Longbowmen)`, () => true);
  add(3, job('duel', 'longbowman', 'footman', false, false), s => `${s.first} of 12, needs no more than 3 under the archers`, () => true);
  for (const kind of ELITE) atLeast(4, job('duel', kind, kind, true, false));
  // The role losses of an elite kind against the same level 2 enemy, but for the pavise against Longbowmen and footmen who hold against Lancers.
  for (const [a, b] of ROLES) if (ELITE.includes(b) && !(a === 'longbowman' && b === 'crossbowman')) atLeast(4, job('duel', a, b, false, true));
  add(4, job('duel', 'crossbowman', 'longbowman', true, true, { 'kingdom.elite.crossbowman.shooterDamage': 1 }), s => `${s.first} of 12, needs 8 or fewer`, s => s.first <= 8);
  return list;
}

if (targetsOnly) {
  const list = targets(), score = await play(list.map(t => t.job));
  const archers = list.find(t => t.job.first === 'archer' && t.job.second === 'footman');
  const rows = list.map(t => {
    const s = score(t.job);
    const met = t.job.first === 'longbowman' && t.job.second === 'footman' && archers ? s.first >= score(archers.job).first - 3 : t.met(s);
    return `| ${t.point} | ${describe(t.job)} | ${t.text(s)}${s.neither ? ` (${s.neither} neither)` : ''} | ${met ? 'met' : 'NOT MET'} |`;
  });
  const missed = rows.filter(r => r.endsWith('NOT MET |'));
  console.log(`\n${missed.length} of ${rows.length} not met\n${missed.join('\n')}`);
  await write(`${missed.length} of ${rows.length} not met.\n\n| Point | Match-up | Score | |\n|---|---|---|---|\n${rows.join('\n')}`);
} else {
  interface Table { id: string; title: string; rows: Kind[]; job: (a: Kind, b: Kind) => KindsJob | undefined }
  // Of two kinds the earlier in KINDS is the first side, so a pair is fought once and read from both ends.
  const ordered = (a: Kind, b: Kind, elite: boolean) => KINDS.indexOf(a) < KINDS.indexOf(b) ? job('duel', a, b, elite, elite) : job('duel', b, a, elite, elite);
  const all: Table[] = [
    { id: 'basic', title: 'Basic against basic (Branch kinds at level 2)', rows: KINDS, job: (a, b) => a === b ? undefined : ordered(a, b, false) },
    { id: 'elite', title: 'Elite against elite (basic troops as they are)', rows: KINDS, job: (a, b) => a === b ? undefined : ordered(a, b, true) },
    // Elite is the first side here; against a basic troop it is the fight of the elite table seen with the same sides.
    { id: 'mixed', title: 'Elite (row) against level 2 (column)', rows: ELITE, job: (a, b) => BASIC.includes(b) ? ordered(a, b, true) : job('duel', a, b, true, false) },
  ];
  const chosen = all.filter(t => tables.includes(t.id));
  const cells = (t: Table) => t.rows.flatMap(a => KINDS.flatMap(b => { const j = wanted(a, b) ? t.job(a, b) : undefined; return j ? [{ a, b, j }] : []; }));
  const score = await play(chosen.flatMap(t => cells(t).map(c => c.j)));
  const body = chosen.map(t => {
    const held = new Map(cells(t).map(c => [`${c.a}:${c.b}`, c.j]));
    const columns = KINDS.filter(b => t.rows.some(a => held.has(`${a}:${b}`)));
    const summary: string[] = [];
    const lines = t.rows.filter(a => columns.some(b => held.has(`${a}:${b}`))).map(a => {
      let won = 0, lost = 0, played = 0;
      const row = columns.map(b => {
        const j = held.get(`${a}:${b}`);
        if (!j) return '-';
        const s = score(j), mine = j.first === a ? s.first : s.second, theirs = j.first === a ? s.second : s.first;
        if (a !== b) { played++; if (mine > theirs) won++; else if (theirs > mine) lost++; }
        return `${mine}${s.neither ? ` (${s.neither} n)` : ''}`;
      });
      if (!pairs && won === played) summary.push(`${a} wins every match-up`);
      if (!pairs && lost === played) summary.push(`${a} loses every match-up`);
      return `| ${a} | ${row.join(' | ')} | ${won}-${lost} |`;
    });
    return `## ${t.title}\n\nWins of 12 for the row kind; (k n): k set-ups that neither won. Last column: match-ups won-lost.\n\n| | ${columns.join(' | ')} | |\n|---|${columns.map(() => '---').join('|')}|---|\n${lines.join('\n')}\n\n${pairs ? '' : summary.join('; ') || 'No kind wins or loses every match-up.'}`;
  }).join('\n\n');
  await write(body);
}

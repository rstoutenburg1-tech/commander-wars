import { writeFile } from 'node:fs/promises';
import { formatReport, runLedgerFight } from '../tests/fixtures/cohesion-report';

// Runs the seeded four-seat AI matches with the Cohesion ledger on and writes the report of every rout with the entries that led to it (#177).
// Usage: pnpm cohesion:report [seconds] [outfile]   (default 900 s, docs/cohesion-report.md)
const seconds = Number(process.argv[2] ?? 900), file = process.argv[3] ?? 'docs/cohesion-report.md';
const layouts = [[0, 1, 2, 3], [0, 0, 1, 1], [0, 1, 1, 0]];
const runs = layouts.map(alliance => { const fight = runLedgerFight(alliance, seconds); console.log(`${alliance.join('')}: ${fight.routs.length} routs in ${fight.seconds.toFixed(0)} s`); return { layout: alliance.join(''), fight }; });
await writeFile(file, formatReport(runs));
console.log(`wrote ${file}`);

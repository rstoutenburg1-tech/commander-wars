import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { COHESION_CAUSES, changeCohesion, createWorld, enableCohesionLedger, ledgerKey, spawn, step, type CohesionEntry } from '../src/game/core';
import { formatReport, routReports, runLedgerFight } from './fixtures/cohesion-report';

// The Cohesion ledger (#177): every change of Cohesion goes through changeCohesion with a cause from a closed list.

test('a normal World keeps no ledger and changeCohesion still clamps and sets', () => {
  const w = createWorld(), r = w.regiments[0];
  assert.equal(w.cohesionLedger, undefined);
  changeCohesion(w, r, 'casualty', { by: -30 }); assert.equal(r.cohesion, 70);
  changeCohesion(w, r, 'resupply', { by: 100 }); assert.equal(r.cohesion, 100);
  changeCohesion(w, r, 'rally', { to: -5 }); assert.equal(r.cohesion, 0);
  step(w, 0.05);
  assert.equal(w.cohesionLedger, undefined);
});

test('with the ledger on, each change is recorded per Regiment with its cause, and recovery entries merge', () => {
  const w = createWorld(), r = w.regiments[0];
  enableCohesionLedger(w);
  let noted = 0;
  changeCohesion(w, r, 'flankHit', { by: -10 }, () => { noted++; return { distance: 12 }; });
  changeCohesion(w, r, 'recovery', { by: 1 }); changeCohesion(w, r, 'recovery', { by: 1 }); changeCohesion(w, r, 'recovery', { by: 0 });
  changeCohesion(w, r, 'rout', { to: 0 });
  const entries = w.cohesionLedger!.get(ledgerKey(r))!;
  assert.deepEqual(entries.map(e => e.cause), ['flankHit', 'recovery', 'rout']);
  assert.equal(noted, 1);
  assert.equal(entries[0].note?.distance, 12);
  assert.deepEqual([entries[1].before, entries[1].after, entries[1].delta], [90, 92, 2]);
  assert.deepEqual(w.regiments.filter(x => x !== r).map(x => w.cohesionLedger!.get(ledgerKey(x))), w.regiments.filter(x => x !== r).map(() => undefined));
});

/** All .ts files under `dir`. */
function sources(dir: string): string[] { return readdirSync(dir).flatMap(name => { const file = path.join(dir, name); return statSync(file).isDirectory() ? sources(file) : file.endsWith('.ts') ? [file] : []; }); }

test('nothing in src or server writes Regiment cohesion except changeCohesion', () => {
  const allowed = path.join('src', 'game', 'core', 'cohesion.ts');
  for (const file of [...sources('src'), ...sources('server')].filter(file => !file.endsWith(allowed))) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => assert.doesNotMatch(line, /\.cohesion\s*([-+*/]?=)(?!=)/, `${file}:${i + 1} writes cohesion outside changeCohesion`));
  }
});

// Over a full AI fight, every fall in Cohesion carries a cause from the closed list: after every step each Regiment's cohesion
// is what its last ledger entry says (a write that bypassed the ledger would leave the two apart), and every entry has a listed cause.
test('over a seeded AI fight every change of cohesion is in the ledger with a cause from the closed list', () => {
  const last = new Map<string, number>();
  const { world, routs } = runLedgerFight([0, 0, 1, 1], 420, w => {
    for (const r of w.regiments) {
      const entries = w.cohesionLedger!.get(ledgerKey(r));
      const expected = entries ? entries[entries.length - 1].after : 100;
      assert.equal(r.cohesion, expected, `regiment ${ledgerKey(r)} at ${w.time.toFixed(2)} s: cohesion ${r.cohesion} but the ledger says ${expected}`);
      last.set(ledgerKey(r), r.cohesion);
    }
  });
  const causes = new Set<string>(COHESION_CAUSES);
  let falls = 0;
  for (const entries of world.cohesionLedger!.values()) for (const e of entries) { assert.ok(causes.has(e.cause), e.cause); if (e.delta < 0) falls++; }
  assert.ok(falls > 0, 'no cohesion fell in 420 s');
  // The report lists each rout once with the entries that led to it, ending in the break itself.
  for (const rout of routs) { assert.ok(rout.entries.length > 0); assert.equal(rout.entries[rout.entries.length - 1].cause, 'rout'); assert.ok(rout.entries.every(e => e.time <= rout.breakTime)); }
  assert.match(formatReport([{ layout: '0011', fight: { world, routs, seconds: world.time } }]), /# Cohesion report/);
});

test('the report marks a rout whose every fall came from beyond the stated ranges', () => {
  const e = (time: number, cause: CohesionEntry['cause'], before: number, after: number, distance?: number): CohesionEntry => ({ time, cause, before, after, delta: after - before, note: distance === undefined ? undefined : { distance } });
  const far = new Map<string, CohesionEntry[]>([['0:0', [e(10, 'flankHit', 3, 2, 90), e(11, 'heroDeath', 2, 0, 200), e(11, 'rout', 0, 0)]]]);
  const mixed = new Map<string, CohesionEntry[]>([['1:0', [e(10, 'casualty', 8, 0), e(10, 'rout', 0, 0), e(30, 'rally', 0, 40), e(40, 'flankHit', 40, 39, 90), e(41, 'rout', 39, 0), e(60, 'rally', 0, 40), e(70, 'rout', 40, 0)]]]);
  const [a] = routReports(far);
  assert.equal(a.onlyBeyondRange, true); assert.equal(a.beyondRange.length, 2); assert.equal(a.lastCause, 'heroDeath');
  const reports = routReports(mixed), [b, c] = reports;
  assert.equal(b.onlyBeyondRange, false); assert.equal(b.lastCause, 'casualty');
  assert.equal(c.onlyBeyondRange, true);
  assert.equal(reports.length, 3);
});

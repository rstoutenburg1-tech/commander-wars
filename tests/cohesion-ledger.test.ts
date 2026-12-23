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

// #181: every fall of Cohesion has a cause the player can see; a Regiment far from the fight does not break.
import { damageUnit, kill } from '../src/game/combat';
import { distance } from '../src/game/core';

const bare = () => {
  const w = createWorld(); w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate' || u.kind === 'hero');
  return w;
};

test('#181: the hero\'s death costs Cohesion only for Regiments within the Balance radius of where it fell', () => {
  const w = bare();
  const hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const near = w.regiments.find(r => r.team === 0 && r.index === 0)!, far = w.regiments.find(r => r.team === 0 && r.index === 1)!;
  near.anchor = { x: hero.x + 10, z: hero.z }; far.anchor = { x: hero.x + w.balance.cohesion.heroDeathRadius + 50, z: hero.z };
  const enemy = spawn(w, 1, 'footman', { x: hero.x + 1, z: hero.z });
  kill(w, hero, enemy);
  assert.equal(near.cohesion, 100 - w.balance.cohesion.heroDeathLoss);
  assert.equal(far.cohesion, 100);
});

test('#181: fire from beyond the hit range costs a formed Regiment nothing, and fire in range costs at most once per interval', () => {
  const w = bare();
  const [target] = [spawn(w, 0, 'footman', { x: -100, z: 100 }, 0)];
  const r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  r.anchor = { x: target.x, z: target.z }; r.facing = 0; // faces +z: an archer at -z is behind it
  const rangeLimit = w.balance.cohesion.hitRange;
  const shoot = (distanceBehind: number) => { const a = spawn(w, 1, 'archer', { x: target.x, z: target.z - distanceBehind }); damageUnit(w, target, a, 0.01); };
  shoot(rangeLimit + 5);
  assert.equal(r.cohesion, 100, 'a rear hit from beyond the range cost Cohesion');
  shoot(10);
  assert.equal(r.cohesion, 100 - w.balance.cohesion.rearHitLoss);
  shoot(10); shoot(10);
  assert.equal(r.cohesion, 100 - w.balance.cohesion.rearHitLoss, 'a second rear hit within the interval cost Cohesion');
  w.time += w.balance.cohesion.hitInterval;
  shoot(10);
  assert.equal(r.cohesion, 100 - 2 * w.balance.cohesion.rearHitLoss);
});

test('#181: a boss smash costs a Regiment one loss however many of its troops it hits', () => {
  const w = createWorld(); w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  enableCohesionLedger(w);
  const boss = w.units.find(u => u.kind === 'boss')!;
  const troops = Array.from({ length: 8 }, (_, i) => spawn(w, 0, 'footman', { x: boss.x + (i % 4) * 1.5, z: boss.z + 3 + Math.floor(i / 4) * 1.5 }, 0));
  for (const t of troops) { t.hp = 1e6; t.maxHp = 1e6; }
  const r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  assert.ok(troops.every(t => distance(t, boss) < w.balance.boss.smashRadius));
  w.bossTimer = w.balance.boss.smashInterval - 0.01;
  step(w, 0.05);
  const smashes = (w.cohesionLedger!.get(ledgerKey(r)) ?? []).filter(e => e.cause === 'bossSmash');
  assert.equal(smashes.length, 1, 'one loss for the Regiment, not one for each troop hit');
  assert.ok(Math.abs(-smashes[0].delta - w.balance.cohesion.bossSmashLoss) < 1e-9);
});

test('#181: over seeded AI fights no rout has every fall from beyond the stated ranges, and the report lists none beyond them', () => {
  for (const alliance of [[0, 1, 2, 3], [0, 0, 1, 1]]) {
    const { routs } = runLedgerFight(alliance, 600);
    for (const rout of routs) { assert.equal(rout.onlyBeyondRange, false); assert.equal(rout.beyondRange.length, 0, `a fall from beyond the ranges before the break at ${rout.breakTime.toFixed(1)} s`); }
  }
});

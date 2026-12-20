import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createWorld, spawn, commandRegiment, enableCohesionLedger, ledgerKey, step, type Point, type World } from '../src/game/core';
import type { Kind } from '../src/game/units';
import { BALANCES } from '../src/game/balance';

// #174 follow-up: does a troop facing the way it walks (instead of its goal) change how much Cohesion a marching Regiment loses to flank and rear hits?
// Scripted, no AI player: team 0 marches on a move order (which never fights back), team 1 attacks it. Default Map, default Balance, 20 ticks a second.
// Findings and the before/after table: docs/march-flank-174.md.
//
// "Before" numbers (the old facing, code of 69d7ddb^, the commit before #174) are frozen in OLD below; they were produced by running this same file,
// unchanged, in a temporary worktree of that commit with CW_MARCH_JSON set. `CW_MARCH_JSON=<file>` writes this run's numbers as JSON.

interface Scenario { id: string; label: string; from: Point; goal: Point; attackerAt: Point; attackerGoal?: Point; seconds: number }
const SCENARIOS: Scenario[] = [
  { id: 'a-side', label: '(a) march past, attacked from the side', from: { x: -70, z: 0 }, goal: { x: 70, z: 0 }, attackerAt: { x: 0, z: 14 }, seconds: 80 },
  { id: 'b-rear', label: '(b) attacked from behind while marching away', from: { x: -70, z: 0 }, goal: { x: 70, z: 0 }, attackerAt: { x: -82, z: 0 }, seconds: 80 },
  { id: 'c-front', label: '(c) control: marching toward the attacker', from: { x: -70, z: 0 }, goal: { x: 30, z: 0 }, attackerAt: { x: 45, z: 0 }, attackerGoal: { x: -70, z: 0 }, seconds: 80 },
  { id: 'd-bend', label: '(d) route bends round an obstacle, attacker at the bend', from: { x: 148, z: -132 }, goal: { x: -35, z: -141 }, attackerAt: { x: 80, z: -82 }, seconds: 90 },
];
const MARCHERS: Kind[] = ['footman', 'archer'];
const ATTACKERS: Kind[] = ['footman', 'archer'];
const MARCHER_COUNT = 8, ATTACKER_COUNT = 6, DT = 0.05;
const deg = (rad: number) => rad * 180 / Math.PI;
const angleBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export interface Outcome {
  total: number; flank: number; rear: number; casualty: number; other: number;
  soldiersLost: number; routedAt: number | null; routedBy: string | null;
  /** Mean angle in degrees between a walking troop's facing and the bearing to its own place (the old facing target). 0 under the old rule. */
  facingOffGoal: number;
  /** Mean angle in degrees between the way a troop actually walked and the bearing to its own place: how far apart the two facing rules can be in this scenario. */
  walkOffGoal: number;
  /** Seconds when every living marcher stood at its place, or null when they never did. Losses are counted over the whole run, also after the arrival (the attackers go on). */
  arrivedAt: number | null;
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/** One scripted run. The same inputs always give the same numbers: the rules hold no random number. */
export function runScenario(s: Scenario, marcher: Kind, attacker: Kind, tweak?: (w: World) => void): Outcome {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = false; }
  w.players[1].autoTracking = true;
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate'); // no hero, no boss, no field troops
  enableCohesionLedger(w);
  tweak?.(w);
  const marchers = Array.from({ length: MARCHER_COUNT }, (_, i) => spawn(w, 0, marcher, { x: s.from.x + (i % 4) * 2.5, z: s.from.z - Math.floor(i / 4) * 2.5 }));
  Array.from({ length: ATTACKER_COUNT }, (_, i) => spawn(w, 1, attacker, { x: s.attackerAt.x + (i % 2) * 2.5, z: s.attackerAt.z + Math.floor(i / 2) * 2.5 }));
  commandRegiment(w, 0, 0, 'move', s.goal);
  const ranged = attacker === 'archer';
  if (ranged) commandRegiment(w, 1, 0, 'hold'); else commandRegiment(w, 1, 0, 'advance', s.attackerGoal ?? s.goal);
  let offSum = 0, offCount = 0, walkSum = 0, arrivedAt: number | null = null;
  const arrival = w.balance.tuning.formations.movingDestinationThreshold;
  for (let tick = 0; tick < s.seconds / DT; tick++) {
    const before = marchers.map(u => ({ x: u.x, z: u.z }));
    step(w, DT);
    marchers.forEach((u, i) => {
      if (u.hp <= 0 || Math.hypot(u.x - before[i].x, u.z - before[i].z) < 0.4 * u.speed * DT || Math.hypot(u.goal.x - u.x, u.goal.z - u.z) < 3) return;
      const bearing = Math.atan2(u.goal.x - u.x, u.goal.z - u.z);
      offSum += deg(angleBetween(u.facing, bearing)); walkSum += deg(angleBetween(Math.atan2(u.x - before[i].x, u.z - before[i].z), bearing)); offCount++;
    });
    if (arrivedAt === null && marchers.every(u => u.hp <= 0 || Math.hypot(u.goal.x - u.x, u.goal.z - u.z) <= arrival)) arrivedAt = w.time;
  }
  const entries = w.cohesionLedger!.get(ledgerKey(w.regiments.find(r => r.team === 0 && r.index === 0)!)) ?? [];
  const lost: Record<string, number> = {};
  for (const e of entries) if (e.delta < 0 && e.cause !== 'rout' && e.cause !== 'rally') lost[e.cause] = (lost[e.cause] ?? 0) - e.delta;
  const total = Object.values(lost).reduce((a, b) => a + b, 0);
  const rout = entries.find(e => e.cause === 'rout');
  const routIndex = rout ? entries.indexOf(rout) : -1;
  const lastFall = routIndex > 0 ? [...entries.slice(0, routIndex)].reverse().find(e => e.delta < 0) : undefined;
  return {
    total: round(total), flank: round(lost.flankHit ?? 0), rear: round(lost.rearHit ?? 0), casualty: round(lost.casualty ?? 0), other: round(total - (lost.flankHit ?? 0) - (lost.rearHit ?? 0) - (lost.casualty ?? 0)),
    soldiersLost: MARCHER_COUNT - marchers.filter(u => u.hp > 0).length, arrivedAt: arrivedAt === null ? null : round(arrivedAt), routedAt: rout ? round(rout.time) : null, routedBy: lastFall?.cause ?? null,
    facingOffGoal: offCount ? round(offSum / offCount) : 0, walkOffGoal: offCount ? round(walkSum / offCount) : 0,
  };
}

const key = (s: Scenario, m: Kind, a: Kind) => `${s.id}|${m}|${a}`;
const results = new Map<string, Outcome>(), emulated = new Map<string, Outcome>();
const cases = SCENARIOS.flatMap(s => MARCHERS.flatMap(m => ATTACKERS.map(a => ({ s, m, a }))));

for (const { s, m, a } of cases) {
  test(`${s.id}: ${m} marchers, ${a} attackers: the same scenario twice gives the same numbers`, () => {
    const first = runScenario(s, m, a), second = runScenario(s, m, a);
    assert.deepEqual(second, first);
    results.set(key(s, m, a), first);
  });
}

test('marchFaceMinStep huge (the walk test always fails, so the old fallback toward the move goal is taken) is only an emulation of the old facing; reported for comparison', () => {
  // Not an assertion about the rules: the emulated old facing (toward the move goal after the step) is printed beside the frozen real numbers.
  for (const { s, m, a } of cases) emulated.set(key(s, m, a), runScenario(s, m, a, w => { w.balance.tuning.steering.marchFaceMinStep = 1e9; }));
  assert.equal(emulated.size, cases.length);
});

const SWITCH_ON = BALANCES.default.utility.switches.attackedOnMarch; // the old numbers are the switch-off rule (#217)
test('report: before and after', { skip: SWITCH_ON && 'the frozen numbers are the switch-off rules; see the #217 test' }, () => {
  const rows = cases.map(({ s, m, a }) => ({ s, m, a, now: results.get(key(s, m, a)) ?? runScenario(s, m, a) }));
  if (process.env.CW_MARCH_JSON) writeFileSync(process.env.CW_MARCH_JSON, JSON.stringify(Object.fromEntries(rows.map(r => [key(r.s, r.m, r.a), r.now])), null, 1));
  const line = (o: Outcome | undefined) => o ? `${o.total} (f${o.flank} r${o.rear} c${o.casualty} o${o.other}) lost${o.soldiersLost} rout ${o.routedAt ?? '-'}` : 'n/a';
  const out = ['scenario | marcher | attacker | before | after | emulated old (marchFaceMinStep 1e9) | facing off goal after, walk off goal (deg) | arrived'];
  for (const r of rows) out.push(`${r.s.id} | ${r.m} | ${r.a} | ${line(OLD[key(r.s, r.m, r.a)])} | ${line(r.now)} | ${line(emulated.get(key(r.s, r.m, r.a)))} | ${r.now.facingOffGoal}, ${r.now.walkOffGoal} | ${r.now.arrivedAt ?? '-'}`);
  console.log(out.join('\n'));
  // Scenario (d) really is the bend: the way the troops walk and the bearing to their own place differ by tens of degrees on average.
  for (const r of rows.filter(r => r.s.id === 'd-bend')) assert.ok(r.now.walkOffGoal > 10, `bend ${r.m}/${r.a}: walk off goal only ${r.now.walkOffGoal} degrees`);
  // Control (c): the march toward the attacker is unchanged between the old and the new facing, within a stated tolerance of 2 Cohesion points in total and 1 soldier.
  for (const r of rows.filter(r => r.s.id === 'c-front')) {
    const old = OLD[key(r.s, r.m, r.a)];
    if (!old) continue;
    assert.ok(Math.abs(r.now.total - old.total) <= 2, `control ${r.m}/${r.a}: total ${old.total} -> ${r.now.total}`);
    assert.ok(Math.abs(r.now.soldiersLost - old.soldiersLost) <= 1, `control ${r.m}/${r.a}: soldiers lost ${old.soldiersLost} -> ${r.now.soldiersLost}`);
  }
});

// #217: the same scenarios with the switches `engageHold` and `attackedOnMarch` on (the marcher is attacked on the march and fights back). The scenarios above are
// not changed and run with every switch off. Two columns: the scenario as it is (the marching team has no auto-tracking, so it stops but strikes nobody), and with its
// troops fighting what is in reach (`autoTracking`, the default of a real match). Numbers: docs/march-flank-174.md, "Attacked on the march (#217)".
const attackedOnMarch = (fight: boolean) => (w: World) => {
  w.balance.utility.switches.engageHold = true;
  w.balance.utility.switches.attackedOnMarch = true;
  if (fight) w.players[0].autoTracking = true;
};
test('#217: the scenarios with attackedOnMarch on repeat exactly, and the report is printed', () => {
  const stand = (s: Scenario, m: Kind, a: Kind) => runScenario(s, m, a, attackedOnMarch(false));
  assert.deepEqual(stand(SCENARIOS[0], 'footman', 'footman'), stand(SCENARIOS[0], 'footman', 'footman'));
  const line = (o: Outcome) => `${o.total} (f${o.flank} r${o.rear} c${o.casualty}) lost${o.soldiersLost} rout ${o.routedAt ?? '-'} arrived ${o.arrivedAt ?? '-'}`;
  const out = ['scenario | marcher | attacker | switch off | on, marcher stands, strikes nobody | on, marcher fights back'];
  const json: Record<string, unknown> = {};
  for (const { s, m, a } of cases) {
    const off = results.get(key(s, m, a)) ?? runScenario(s, m, a), stood = stand(s, m, a), fought = runScenario(s, m, a, attackedOnMarch(true));
    out.push(`${s.id} | ${m} | ${a} | ${line(off)} | ${line(stood)} | ${line(fought)}`);
    json[key(s, m, a)] = { off, stood, fought };
  }
  console.log(out.join('\n'));
  if (process.env.CW_MARCH_ON_JSON) writeFileSync(process.env.CW_MARCH_ON_JSON, JSON.stringify(json, null, 1));
});

/** Frozen "before" numbers (old facing), from this file run unchanged on 69d7ddb^ (8723a24, the commit before #174's code change). */
const OLD: Record<string, Outcome> = {
  'a-side|footman|footman': { total: 100, flank: 2, rear: 98, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 60.4, routedAt: 77.7, routedBy: "rearHit", facingOffGoal: 0.427, walkOffGoal: 2.389 },
  'a-side|footman|archer': { total: 2.5, flank: 1, rear: 1.5, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 58.8, routedAt: null, routedBy: null, facingOffGoal: 0.115, walkOffGoal: 1.762 },
  'a-side|archer|footman': { total: 100, flank: 1, rear: 90, casualty: 9, other: 0, soldiersLost: 3, arrivedAt: 43.65, routedAt: 60.15, routedBy: "casualty", facingOffGoal: 0.367, walkOffGoal: 2.712 },
  'a-side|archer|archer': { total: 1, flank: 1, rear: 0, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 42.75, routedAt: null, routedBy: null, facingOffGoal: 0.158, walkOffGoal: 1.782 },
  'b-rear|footman|footman': { total: 95.5, flank: 0.5, rear: 87, casualty: 8, other: 0, soldiersLost: 1, arrivedAt: 58.8, routedAt: null, routedBy: null, facingOffGoal: 0.129, walkOffGoal: 1.847 },
  'b-rear|footman|archer': { total: 1.5, flank: 0, rear: 1.5, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 58.8, routedAt: null, routedBy: null, facingOffGoal: 0.115, walkOffGoal: 1.762 },
  'b-rear|archer|footman': { total: 90, flank: 0, rear: 90, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 42.75, routedAt: null, routedBy: null, facingOffGoal: 0.158, walkOffGoal: 1.782 },
  'b-rear|archer|archer': { total: 1.5, flank: 0, rear: 1.5, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 42.75, routedAt: null, routedBy: null, facingOffGoal: 0.158, walkOffGoal: 1.782 },
  'c-front|footman|footman': { total: 100, flank: 0, rear: 100, casualty: 0, other: 0, soldiersLost: 3, arrivedAt: 43.7, routedAt: 60.45, routedBy: "rearHit", facingOffGoal: 0.444, walkOffGoal: 3.316 },
  'c-front|footman|archer': { total: 0, flank: 0, rear: 0, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 42.1, routedAt: null, routedBy: null, facingOffGoal: 0.162, walkOffGoal: 2.468 },
  'c-front|archer|footman': { total: 100, flank: 1.5, rear: 82.5, casualty: 16, other: 0, soldiersLost: 4, arrivedAt: 32.6, routedAt: 50.2, routedBy: "rearHit", facingOffGoal: 0.474, walkOffGoal: 2.649 },
  'c-front|archer|archer': { total: 0, flank: 0, rear: 0, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: 30.65, routedAt: null, routedBy: null, facingOffGoal: 0.223, walkOffGoal: 2.496 },
  'd-bend|footman|footman': { total: 1.5, flank: 0, rear: 1.5, casualty: 0, other: 0, soldiersLost: 0, arrivedAt: null, routedAt: null, routedBy: null, facingOffGoal: 0.108, walkOffGoal: 23.343 },
  'd-bend|footman|archer': { total: 11, flank: 1.5, rear: 1.5, casualty: 8, other: 0, soldiersLost: 1, arrivedAt: null, routedAt: null, routedBy: null, facingOffGoal: 0.114, walkOffGoal: 22.313 },
  'd-bend|archer|footman': { total: 100, flank: 3.5, rear: 66, casualty: 30.5, other: 0, soldiersLost: 5, arrivedAt: null, routedAt: 84.25, routedBy: "casualty", facingOffGoal: 0.231, walkOffGoal: 23.666 },
  'd-bend|archer|archer': { total: 10.5, flank: 1, rear: 1.5, casualty: 8, other: 0, soldiersLost: 1, arrivedAt: null, routedAt: null, routedBy: null, facingOffGoal: 0.157, walkOffGoal: 22.536 },
};

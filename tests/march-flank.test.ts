import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createWorld, spawn, commandRegiment, enableCohesionLedger, ledgerKey, step, type Point, type World } from '../src/game/core';
import type { Kind } from '../src/game/units';

// #174 follow-up: does a troop facing the way it walks (instead of its goal) change how much Cohesion a marching Regiment loses to flank and rear hits?
// Scripted, no AI player: team 0 marches on a move order, team 1 attacks it. Default Map, default Balance, 20 ticks a second.
// Findings and the before/after table: docs/march-flank-174.md.
// The frozen numbers of the old facing were taken under the old rules (a Move fought nothing) and went with them (#192); they are in that document.
// `CW_MARCH_JSON=<file>` writes this run's numbers as JSON.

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
  // Not an assertion about the rules: the emulated old facing (toward the move goal after the step) is printed beside the real numbers.
  for (const { s, m, a } of cases) emulated.set(key(s, m, a), runScenario(s, m, a, w => { w.balance.tuning.steering.marchFaceMinStep = 1e9; }));
  assert.equal(emulated.size, cases.length);
});

// ADR 0014 amendment 1 (#217): the marcher is attacked on the march, stops and fights back. In the scenarios above the marching team has no auto-tracking, so it stops
// but strikes nobody; the second column has its troops fighting what is in reach (`autoTracking`, the default of a real match). Numbers: docs/march-flank-174.md.
test('report: the marcher that stands and the one that fights back', () => {
  const rows = cases.map(({ s, m, a }) => ({ s, m, a, stood: results.get(key(s, m, a)) ?? runScenario(s, m, a), fought: runScenario(s, m, a, w => { w.players[0].autoTracking = true; }) }));
  if (process.env.CW_MARCH_JSON) writeFileSync(process.env.CW_MARCH_JSON, JSON.stringify(Object.fromEntries(rows.map(r => [key(r.s, r.m, r.a), { stood: r.stood, fought: r.fought }])), null, 1));
  const line = (o: Outcome | undefined) => o ? `${o.total} (f${o.flank} r${o.rear} c${o.casualty} o${o.other}) lost${o.soldiersLost} rout ${o.routedAt ?? '-'} arrived ${o.arrivedAt ?? '-'}` : 'n/a';
  const out = ['scenario | marcher | attacker | stands, strikes nobody | fights back | stands, emulated old facing (marchFaceMinStep 1e9) | facing off goal, walk off goal (deg)'];
  for (const r of rows) out.push(`${r.s.id} | ${r.m} | ${r.a} | ${line(r.stood)} | ${line(r.fought)} | ${line(emulated.get(key(r.s, r.m, r.a)))} | ${r.stood.facingOffGoal}, ${r.stood.walkOffGoal}`);
  console.log(out.join('\n'));
  // Scenario (d) really is the bend: the way the troops walk and the bearing to their own place differ by tens of degrees on average.
  for (const r of rows.filter(r => r.s.id === 'd-bend')) assert.ok(r.stood.walkOffGoal > 10, `bend ${r.m}/${r.a}: walk off goal only ${r.stood.walkOffGoal} degrees`);
});

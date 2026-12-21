import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { enableDecisionLog, hasTroops, observeDecisionDelay } from '../src/game/behaviour';
import { commandRegiment, createWorld, defaultSettings, step, type Regiment, type World } from '../src/game/core';

// #220 (ADR 0014 amendment "Spread"): at most `utility.decisionsPerTick` Regiments with troops take their turn at the Behaviour loop in one step; the others wait in a fixed order.

/** A 4-seat match, seat 0 a human player, with `engageHold` on. */
function match(cap: number, maxWait: number): World {
  const w = createWorld(defaultSettings());
  w.balance.utility.switches.engageHold = true;
  w.balance.utility.decisionsPerTick = cap; w.balance.utility.decisionMaxWaitTicks = maxWait;
  return w;
}
const key = (r: Pick<Regiment, 'team' | 'index'>) => `${r.team}:${r.index}`;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, 0.05); };
/** Who decided in each step, from the decision log. */
function byStep(w: World) {
  const steps = new Map<number, string[]>();
  for (const [who, entries] of w.decisionLog!) for (const e of entries) { const list = steps.get(e.step); if (list) list.push(who); else steps.set(e.step, [who]); }
  return steps;
}
const digest = (w: World) => createHash('sha256').update(JSON.stringify([w.units.map(u => [u.id, u.x, u.z, u.hp]), w.regiments.map(r => [r.team, r.index, r.behaviour, r.deferredSince, r.goal])])).digest('hex');

test('the cap holds: with a long maximum wait no step has more than decisionsPerTick Regiments with troops decide, and none is left out', () => {
  const w = match(2, 1000); enableDecisionLog(w);
  run(w, 400);
  const steps = byStep(w);
  assert.ok(steps.size > 20);
  for (const [at, who] of steps) assert.ok(who.length <= 2, `step ${at}: ${who.join(' ')}`);
  // Everyone with troops decides at least once (nobody starves behind the cap).
  const decided = new Set([...steps.values()].flat());
  for (const r of w.regiments) if (hasTroops(w, r) && (r.peak ?? 0) > 0) assert.ok(decided.has(key(r)), `Regiment ${key(r)} never decided`);
});

test('a burst: the Regiments due at once take their turns in order of their place, cap per step, and the rest keep their Behaviour and wait', () => {
  const w = match(1, 1000); enableDecisionLog(w);
  run(w, 100);
  const burst = w.regiments.filter(r => r.team !== 0 && hasTroops(w, r));
  assert.ok(burst.length >= 3, 'three AI Regiments with troops');
  for (const r of burst) r.redecide = true;
  const before = new Map(burst.map(r => [r, r.behaviour])), at = w.step ?? 0;
  run(w, 1);
  assert.deepEqual(byStep(w).get(at + 1), burst.slice(0, 1).map(key));
  for (const r of burst.slice(1)) { assert.equal(r.behaviour, before.get(r), `${key(r)} keeps its Behaviour until its turn`); assert.equal(r.deferredSince, at + 1); assert.equal(r.redecide, true); }
  run(w, 1);
  assert.deepEqual(byStep(w).get(at + 2), burst.slice(1, 2).map(key), 'the longest waiting go next, by place');
});

test('a Regiment waits at most decisionMaxWaitTicks steps, even when the cap would hold it longer', () => {
  const w = match(1, 3); enableDecisionLog(w);
  let longest = 0, count = 0;
  observeDecisionDelay(ticks => { longest = Math.max(longest, ticks); count++; });
  try { for (let i = 0; i < 30; i++) { for (const r of w.regiments) if (r.team !== 0 && hasTroops(w, r)) r.redecide = true; run(w, 20); } } finally { observeDecisionDelay(undefined); }
  assert.ok(count > 30);
  assert.ok(longest <= 3, `a Regiment waited ${longest} steps`);
  assert.ok(longest >= 1, 'with a cap of one the test did spread something');
});

test('a human player\'s new order is not queued behind the AI: it decides on the next step although the cap is spent', () => {
  const w = match(1, 1000); enableDecisionLog(w);
  run(w, 30);
  const mine = w.regiments.find(r => r.team === 0 && hasTroops(w, r))!;
  assert.ok(w.players.find(p => p.id === 0)?.controller === 'human');
  // Make sure other Regiments are waiting, then give the order off the Regiment's beat.
  for (const r of w.regiments) if (r.team !== 0 && hasTroops(w, r)) { r.redecide = true; }
  commandRegiment(w, 0, mine.index, 'advance', { x: 0, z: 0 });
  assert.equal(mine.redecide, true);
  const before = w.step ?? 0;
  run(w, 1);
  assert.ok((byStep(w).get(before + 1) ?? []).includes(key(mine)), 'the order was acted on at once');
});

test('the same seed gives the same result twice, with the spread on', () => {
  const a = match(2, 6), b = match(2, 6);
  run(a, 500); run(b, 500);
  assert.equal(digest(a), digest(b));
});

test('with every switch off the cap does nothing: no Regiment is ever deferred and no step is counted', () => {
  const w = createWorld(defaultSettings());
  for (const k of Object.keys(w.balance.utility.switches)) (w.balance.utility.switches as Record<string, boolean>)[k] = false;
  w.balance.utility.decisionsPerTick = 1;
  run(w, 100);
  assert.equal(w.step, undefined);
  for (const r of w.regiments) assert.equal('deferredSince' in r, false);
});

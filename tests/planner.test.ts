import assert from 'node:assert/strict';
import test from 'node:test';
import { factsEqual, factsKey, hashFacts, plan, type Facts, type PlannerGoal, type PlannerTask } from '../src/game/ai';

// The planner core on toy domains with known answers (#197). Nothing here touches the game.

const num = (facts: Facts, key: string) => facts[key] as number;
const task = (id: string, cost: number, pre: (f: Facts) => boolean, eff: (f: Facts) => Facts): PlannerTask => ({ id, cost, preconditions: pre, effects: eff });

// Counter: reach n = 10 with +1 (cost 1), +3 (cost 2), +5 (cost 4), never above 10; the optimum (7: three +3 and a +1) is checked against a brute-force table.
const counter: PlannerTask[] = [
  task('+1', 1, f => num(f, 'n') + 1 <= 10, f => ({ n: num(f, 'n') + 1 })),
  task('+3', 2, f => num(f, 'n') + 3 <= 10, f => ({ n: num(f, 'n') + 3 })),
  task('+5', 4, f => num(f, 'n') + 5 <= 10, f => ({ n: num(f, 'n') + 5 })),
];
const reach10: PlannerGoal = { satisfied: f => f.n === 10 };

function bruteForce(): number {
  const cost = new Map<number, number>([[0, 0]]);
  for (let n = 0; n < 10; n++) if (cost.has(n)) for (const [step, c] of [[1, 1], [3, 2], [5, 4]]) if (n + step <= 10) cost.set(n + step, Math.min(cost.get(n + step) ?? Infinity, cost.get(n)! + c));
  return cost.get(10)!;
}

test('it finds the cheapest Plan on a counter domain', () => {
  const result = plan({ n: 0 }, counter, reach10, { maxDepth: 12, maxNodes: 1000 });
  assert.ok(result.found);
  assert.equal(result.cost, bruteForce());
  assert.equal(result.cost, 7);
  assert.deepEqual([...result.tasks].sort(), ['+1', '+3', '+3', '+3']);
});

test('it prefers a longer cheaper Plan to a shorter dearer one, and the heuristic does not change the answer', () => {
  const tasks = [task('direct', 10, f => !f.done, () => ({ done: true, step: 0 })), task('a', 1, f => f.step === undefined, () => ({ step: 1 })), task('b', 1, f => f.step === 1, () => ({ step: 2 })), task('c', 1, f => f.step === 2, () => ({ done: true, step: 3 }))];
  const goal: PlannerGoal = { satisfied: f => f.done === true };
  const plain = plan({}, tasks, goal, { maxDepth: 5, maxNodes: 100 });
  assert.deepEqual(plain.found && plain.tasks, ['a', 'b', 'c']);
  const guided = plan({}, tasks, { ...goal, heuristic: f => f.done ? 0 : 1 }, { maxDepth: 5, maxNodes: 100 });
  assert.deepEqual(guided.found && guided.tasks, ['a', 'b', 'c']);
});

test('a start that already satisfies the Goal gives an empty Plan', () => {
  const result = plan({ n: 10 }, counter, reach10, { maxDepth: 3, maxNodes: 10 });
  assert.deepEqual(result, { found: true, tasks: [], cost: 0, nodes: 0 });
});

test('the depth limit is respected and reported', () => {
  assert.equal(plan({ n: 0 }, counter, reach10, { maxDepth: 1, maxNodes: 1000 }).found, false);
  const result = plan({ n: 0 }, counter, reach10, { maxDepth: 1, maxNodes: 1000 });
  assert.ok(!result.found && result.reason === 'depth-limit');
  const exact = plan({ n: 0 }, counter, reach10, { maxDepth: 4, maxNodes: 1000 });
  assert.ok(exact.found && exact.tasks.length <= 4);
  const tooShort = plan({ n: 0 }, [counter[0]], reach10, { maxDepth: 9, maxNodes: 1000 });
  assert.ok(!tooShort.found && tooShort.reason === 'depth-limit');
  const enough = plan({ n: 0 }, [counter[0]], reach10, { maxDepth: 10, maxNodes: 1000 });
  assert.ok(enough.found && enough.tasks.length === 10);
});

test('the node limit is respected and reported', () => {
  const result = plan({ n: 0 }, counter, reach10, { maxDepth: 12, maxNodes: 3 });
  assert.ok(!result.found && result.reason === 'node-limit' && result.nodes === 3);
  const zero = plan({ n: 0 }, counter, reach10, { maxDepth: 12, maxNodes: 0 });
  assert.ok(!zero.found && zero.reason === 'node-limit' && zero.nodes === 0);
});

test('an unreachable Goal gives "no plan" without a limit being hit', () => {
  const result = plan({ n: 0 }, counter, { satisfied: f => f.n === 11 }, { maxDepth: 50, maxNodes: 100000 });
  assert.ok(!result.found && result.reason === 'no-plan');
  assert.deepEqual(plan({ n: 0 }, [], reach10, { maxDepth: 5, maxNodes: 5 }), { found: false, reason: 'no-plan', nodes: 1 });
});

test('the same input gives the same Plan, and ties go to the earlier Task', () => {
  const tied = [task('first', 1, f => !f.done, () => ({ done: true })), task('second', 1, f => !f.done, () => ({ done: true }))];
  const goal: PlannerGoal = { satisfied: f => f.done === true };
  for (let i = 0; i < 5; i++) assert.deepEqual(plan({}, tied, goal, { maxDepth: 3, maxNodes: 50 }), { found: true, tasks: ['first'], cost: 1, nodes: 1 });
  const swapped = plan({}, [tied[1], tied[0]], goal, { maxDepth: 3, maxNodes: 50 });
  assert.ok(swapped.found && swapped.tasks[0] === 'second');
  const a = plan({ n: 0 }, counter, reach10, { maxDepth: 12, maxNodes: 1000 }), b = plan({ n: 0 }, counter, reach10, { maxDepth: 12, maxNodes: 1000 });
  assert.deepEqual(a, b);
});

test('the planner does not change its input and rejects a negative cost', () => {
  const start = Object.freeze({ n: 0 });
  assert.ok(plan(start, counter, reach10, { maxDepth: 12, maxNodes: 1000 }).found);
  assert.deepEqual(start, { n: 0 });
  assert.throws(() => plan(start, [task('bad', -1, () => true, f => f)], reach10, { maxDepth: 2, maxNodes: 5 }), /invalid cost/);
});

test('Fact states compare and hash by value, whatever the key order', () => {
  const a: Facts = { gold: 100, tier: 2, gate: 'open', hurt: false }, b: Facts = { hurt: false, gate: 'open', tier: 2, gold: 100 };
  assert.ok(factsEqual(a, b));
  assert.equal(factsKey(a), factsKey(b));
  assert.equal(hashFacts(a), hashFacts(b));
  assert.ok(!factsEqual(a, { ...a, gold: 99 }));
  assert.notEqual(hashFacts(a), hashFacts({ ...a, gold: 99 }));
  assert.ok(!factsEqual({ x: 1 }, { x: '1' }), 'a number and a string of it are different Facts');
  assert.ok(!factsEqual({ x: true }, { x: 'true' }));
  assert.equal(hashFacts({}), hashFacts({}));
});

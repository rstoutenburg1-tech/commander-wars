import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, distance, spawn, type Unit, type World } from '../src/game/core';
import { formationRole, regimentTroops } from '../src/game/combat';
import {
  beginDecisionPass, endDecisionPass, evaluateConsiderations, nearestEnemy, observeConsiderationTime, regimentView, type ConsiderationId, type RegimentView,
} from '../src/game/behaviour';

// The cost cuts of #220 must not change an answer: each fast path is checked against the plain way it replaced, and the cost observer is checked to report.

function field(troops: number, foes: number, place: (i: number) => { x: number; z: number }) {
  const w: World = createWorld();
  w.aiEnabled = false;
  for (const player of w.players) player.production.interval = 0;
  w.units = w.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  for (let i = 0; i < troops; i++) spawn(w, 0, i % 3 === 0 ? 'archer' : 'footman', place(i), 0);
  for (let i = 0; i < foes; i++) spawn(w, 1, i % 4 === 0 ? 'archer' : 'footman', place(1000 + i), 0);
  return { w, r: w.regiments.find(entry => entry.team === 0 && entry.index === 0)! };
}

/** The pick the original scan made: every enemy the filter accepts against every troop, `distance` on each pair, the first of equals kept. */
function plainNearest(view: RegimentView, accept: (e: Unit) => boolean) {
  let best: Unit | undefined, nearest = Infinity;
  for (const e of view.enemies) if (accept(e)) for (const u of view.troops) { const d = distance(u, e); if (d < nearest) { nearest = d; best = e; } }
  return best ? { enemy: best, distance: nearest } : undefined;
}

test('the nearest enemy is the one the plain scan picks, ties to the first, on a lattice where many are equal', () => {
  // Whole-metre lattice positions make many pairs exactly equal in distance.
  const { w, r } = field(12, 30, i => i < 1000 ? { x: -60 + (i % 4) * 2, z: (i % 5) * 3 } : { x: -40 + (i % 7) * 3, z: -10 + (i % 6) * 3 });
  const view = regimentView(w, r);
  assert.ok(view.troops.length > 5 && view.enemies.length > 10);
  for (const accept of [() => true, (e: Unit) => e.id % 2 === 0, (e: Unit) => e.kind === 'archer', () => false]) {
    assert.deepEqual(nearestEnemy(view, accept), plainNearest(view, accept));
  }
  assert.deepEqual(nearestEnemy(view), plainNearest(view, () => true));
  assert.equal(nearestEnemy({ ...view, troops: [] }), undefined, 'no troops, no answer');
});

test('troops come in formation order: role, then slot, then id', () => {
  const { w, r } = field(14, 0, i => ({ x: -60 + i, z: 0 }));
  const troops = w.units.filter(u => u.team === 0 && u.regiment === 0 && u.kind !== 'base' && u.kind !== 'gate');
  troops.forEach((u, i) => { u.slotIndex = i % 2 === 0 ? undefined : 20 - i; }); // some with no slot, some out of order
  const expected = [...troops].sort((a, b) => formationRole(a.kind) - formationRole(b.kind) || (a.slotIndex ?? Infinity) - (b.slotIndex ?? Infinity) || a.id - b.id);
  assert.deepEqual(regimentTroops(w, r).map(u => u.id), expected.map(u => u.id));
});

test('a decision pass shares the World scans but gives every Consideration the value it has without one', () => {
  const { w, r } = field(10, 12, i => i < 1000 ? { x: -60 + (i % 5) * 2, z: Math.floor(i / 5) * 2 } : { x: -40 + (i % 6) * 2, z: 10 + (i % 3) * 2 });
  const names = new Set<string>(['cohesion', 'forceRatio', 'enemyProximity', 'strikeNear', 'replyReady', 'enemyClosing', 'baseThreat', 'wayBack']);
  const plain = evaluateConsiderations(w, r, 10, regimentView(w, r), names);
  beginDecisionPass(w);
  try {
    const view = regimentView(w, r);
    assert.deepEqual(view.troops.map(u => u.id), regimentView(w, r).troops.map(u => u.id));
    assert.deepEqual(evaluateConsiderations(w, r, 10, view, names), plain);
    // Someone is put up a tower or dies: the pass is told, and reads the World again.
    view.enemies[0].hp = 0;
  } finally { endDecisionPass(w); }
  const after = evaluateConsiderations(w, r, 10, regimentView(w, r), names);
  assert.equal(regimentView(w, r).enemies.length, 11, 'outside a pass every read scans');
  assert.ok(after.forceRatio >= plain.forceRatio);
});

test('the cost observer is called once for each Consideration evaluated and for the view, and is inert when unset', () => {
  const { w, r } = field(6, 4, i => ({ x: -60 + (i % 5) * 2, z: i < 1000 ? 0 : 12 }));
  const seen: string[] = [];
  observeConsiderationTime((id: ConsiderationId | 'view', ms) => { assert.ok(ms >= 0); seen.push(id); });
  try { evaluateConsiderations(w, r, 6, regimentView(w, r), new Set(['cohesion', 'enemyProximity'])); } finally { observeConsiderationTime(undefined); }
  assert.deepEqual(seen.filter(id => id !== 'view'), ['cohesion', 'enemyProximity']);
  assert.ok(seen.includes('view'));
  const count = seen.length;
  evaluateConsiderations(w, r, 6, regimentView(w, r), new Set(['cohesion']));
  assert.equal(seen.length, count, 'nothing is reported once the observer is cleared');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, defaultSettings, spawn, step, type Regiment, type World } from '../src/game/core';
import { observeAiActions, stepAI } from '../src/game/ai';
import { worldSnapshot } from '../src/network/delta';

// #192 (ADR 0014, "The AI player"): the AI gives a Regiment its formation, engagement and priority when its plan for that Regiment changes, never again on every think.

/** Seat 1 is an AI player past its first attack time, with a hero and three Regiments near its base; nobody else is on the field. */
function plannedWorld() {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = index === 1 ? 'ai' : 'human'; });
  const w = createWorld(settings), base = w.map.territories[1].base;
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate' || u.kind === 'hero' && u.team === 1);
  w.time = 400;
  const inward = { x: base.x * .85, z: base.z * .85 };
  for (let i = 0; i < 10; i++) for (const kind of ['footman', 'archer', 'knight'] as const) spawn(w, 1, kind, { x: inward.x + i, z: inward.z }, kind === 'footman' ? 0 : kind === 'archer' ? 1 : 2);
  return { w, base, regiments: w.regiments.filter(r => r.team === 1) };
}
const think = (w: World) => { w.players[1].aiTimer = 0; stepAI(w, .05); };
/** Runs `run` and returns what the AI wrote: every engagement or priority assignment (the same value counts too) and every formation action. */
function writes(regiments: Regiment[], run: () => void): string[] {
  const list: string[] = [], restore: (() => void)[] = [];
  for (const r of regiments) for (const key of ['formation', 'engagement', 'priority'] as const) {
    let value: unknown = r[key];
    Object.defineProperty(r, key, { configurable: true, enumerable: true, get: () => value, set: next => { list.push(`${r.index} ${key} ${next}`); value = next; } });
    restore.push(() => Object.defineProperty(r, key, { configurable: true, enumerable: true, writable: true, value }));
  }
  const stop = observeAiActions((_seat, action) => { if (action.type === 'formation' || action.type === 'regimentSetting') list.push(`action ${action.type}`); });
  try { run(); } finally { stop(); restore.forEach(undo => undo()); }
  return list;
}

test('a think with no plan change writes no formation, engagement or priority; a changed plan does', () => {
  const { w, base, regiments } = plannedWorld();
  const first = writes(regiments, () => think(w));
  assert.ok(first.includes('0 formation column') && first.includes('0 engagement aggressive') && first.includes('2 engagement charge'), first.join(', '));
  assert.deepEqual(writes(regiments, () => { for (let i = 0; i < 5; i++) think(w); }), [], 'the same plan: nothing is written again');
  assert.equal(regiments[0].formation, 'column', 'the long march keeps its column');

  // A threat at the Gate: wall and defensive, once.
  const enemy = spawn(w, 0, 'footman', { x: base.x * .9, z: base.z * .9 }, 0);
  const threatened = writes(regiments, () => think(w));
  assert.ok(threatened.includes('0 formation wall') && threatened.includes('0 engagement defensive'), threatened.join(', '));
  assert.deepEqual(writes(regiments, () => think(w)), []);

  // The threat gone: back to the march, once.
  enemy.hp = 0;
  const marching = writes(regiments, () => think(w));
  assert.ok(marching.includes('0 formation column') && marching.includes('0 engagement aggressive'), marching.join(', '));
  assert.deepEqual(writes(regiments, () => think(w)), []);

  // The hero badly hurt: everyone withdraws in line.
  w.units.find(u => u.team === 1 && u.kind === 'hero')!.hp = 1;
  const withdrawing = writes(regiments, () => think(w));
  assert.ok(withdrawing.includes('0 formation line'), withdrawing.join(', '));
  assert.ok(regiments.slice(0, 3).every(r => r.movement === 'retreat'));
  assert.deepEqual(writes(regiments, () => think(w)), []);
});

test('a plan that changes while a Regiment routs reaches it at the first think after the rally', () => {
  const { w, base, regiments } = plannedWorld();
  think(w);
  regiments[0].routing = true;
  spawn(w, 0, 'footman', { x: base.x * .9, z: base.z * .9 }, 0);
  think(w);
  assert.equal(regiments[0].formation, 'column', 'the AI leaves a Routing Regiment alone');
  delete regiments[0].routing;
  think(w);
  assert.equal(regiments[0].formation, 'wall'); assert.equal(regiments[0].engagement, 'defensive');
});

test('a seat a human had in between gets the AI plan again when the AI takes it over', () => {
  const { w, regiments } = plannedWorld();
  think(w);
  w.players[1].controller = 'human'; step(w, .05);
  regiments[0].formation = 'wedge'; regiments[0].engagement = 'defensive';
  w.players[1].controller = 'ai'; think(w);
  assert.equal(regiments[0].formation, 'column'); assert.equal(regiments[0].engagement, 'aggressive');
});

test('what the AI remembers of its plan is not sent to clients', () => {
  const { w, regiments } = plannedWorld();
  think(w);
  assert.ok(regiments[0].aiSituation !== undefined);
  assert.ok(worldSnapshot(w).regiments.every(r => !('aiSituation' in r)));
});

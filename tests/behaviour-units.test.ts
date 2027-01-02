import assert from 'node:assert/strict';
import test from 'node:test';
import { decideHero, enableDecisionLog, unitDecisions } from '../src/game/behaviour';
import { stepCombat } from '../src/game/combat';
import { commandRegiment, createWorld, distance, home, spawn, step, type Unit, type World } from '../src/game/core';

// #219 (ADR 0014 amendment 6): siege engines, the boss and an AI hero choose from their own lists with the Regiments' scorer.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const last = (w: World, u: Unit) => unitDecisions(w, u.id).at(-1)?.chosen;
const still = (u: Unit) => { u.hp = u.maxHp = 1e9; u.attackTimer = 1e9; u.speed = 0; };

/** A catapult of seat 0 on the open middle ground with an enemy footman beside it and no friend near. */
function lonelyEngine(controller: 'ai' | 'human', order: 'advance' | 'move' | 'hold' | 'attack' = 'advance') {
  const w = createWorld();
  enableDecisionLog(w);
  w.aiEnabled = false;
  w.units = [];
  w.players[0].controller = controller;
  const at = { x: w.map.boss.x + 70, z: w.map.boss.z };
  const engine = spawn(w, 0, 'catapult', at), friend = spawn(w, 0, 'footman', { x: at.x + 30, z: at.z });
  engine.regiment = 0; friend.regiment = 0;
  const foe = spawn(w, 1, 'footman', { x: at.x - 5, z: at.z });
  still(foe); still(friend); engine.hp = engine.maxHp = 1e9;
  commandRegiment(w, 0, 0, order, order === 'move' || order === 'advance' ? { x: at.x - 40, z: at.z } : undefined, order === 'attack' ? foe.id : undefined);
  return { w, engine, friend, foe };
}

test('a siege engine of an AI player pulls back from an unescorted enemy toward its Regiment, and takes its place again when he is gone', () => {
  const { w, engine, friend, foe } = lonelyEngine('ai');
  const before = distance(engine, friend);
  run(w, 40);
  assert.equal(engine.behaviour, 'pullback');
  assert.equal(engine.order, 'move');
  assert.deepEqual(engine.goal, { x: friend.x, z: friend.z });
  assert.ok(distance(engine, friend) < before - 1, 'it walks toward its Regiment');
  w.units = w.units.filter(u => u !== foe);
  run(w, 40);
  assert.equal(engine.behaviour, undefined);
  assert.equal(engine.order, 'advance');
  assert.equal(last(w, engine), 'station');
});

test('a player\'s engine, and an AI engine under Move, Hold or Attack, never leaves its Regiment\'s order', () => {
  for (const [controller, order] of [['human', 'advance'], ['ai', 'move'], ['ai', 'hold'], ['ai', 'attack']] as const) {
    const { w, engine } = lonelyEngine(controller, order);
    run(w, 40);
    assert.ok(unitDecisions(w, engine.id).length > 0, `${controller} ${order}: it chooses`);
    assert.ok(unitDecisions(w, engine.id).every(d => d.chosen !== 'pullback'), `${controller} ${order}`);
    assert.equal(engine.behaviour, undefined);
  }
});

test('a siege engine with something in reach chooses strike', () => {
  const { w, engine } = lonelyEngine('human', 'hold');
  const far = spawn(w, 1, 'footman', { x: engine.x - 30, z: engine.z });
  still(far);
  run(w, 10);
  assert.equal(last(w, engine), 'strike');
});

test('the boss chooses guard at its post, engage with an enemy inside its circle, and return when he is gone', () => {
  const w = createWorld(), boss = w.units.find(u => u.kind === 'boss')!, post = w.map.boss;
  enableDecisionLog(w);
  w.units = [boss]; w.aiEnabled = false;
  stepCombat(w, DT);
  assert.equal(last(w, boss), 'guard');
  const foe = spawn(w, 0, 'footman', { x: post.x + 8, z: post.z });
  still(foe);
  for (let i = 0; i < 60; i++) stepCombat(w, DT);
  assert.equal(last(w, boss), 'engage');
  assert.equal(boss.autoTarget, foe.id);
  assert.ok(boss.x > post.x + 0.5);
  w.units = [boss];
  stepCombat(w, DT);
  assert.equal(last(w, boss), 'return');
  assert.equal(boss.autoTarget, undefined);
});

test('the boss takes no enemy when the Balance gives engage no weight', () => {
  const w = createWorld(), boss = w.units.find(u => u.kind === 'boss')!, post = w.map.boss;
  w.balance = structuredClone(w.balance);
  w.balance.utility.units.boss.find(b => b.id === 'engage')!.weight = 0;
  w.units = [boss]; w.aiEnabled = false;
  const foe = spawn(w, 0, 'footman', { x: post.x + 8, z: post.z });
  still(foe);
  for (let i = 0; i < 40; i++) stepCombat(w, DT);
  assert.equal(boss.autoTarget, undefined);
  assert.ok(distance(boss, post) < 0.05);
});

/** Seat 1's AI hero, asked as `stepAI` asks it. */
function aiHero() {
  const w = createWorld();
  enableDecisionLog(w);
  const p = w.players[1], hero = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  p.controller = 'ai'; p.aiTimer = 1e9;
  const goal = { x: home(w, 1).base.x * 0.5, z: home(w, 1).base.z * 0.5 };
  return { w, p, hero, goal };
}

test('an AI hero marches to the goal of the AI, withdraws when it is hurt, and marches again once it is well', () => {
  const { w, p, hero, goal } = aiHero();
  decideHero(w, p, hero, goal);
  assert.equal(last(w, hero), 'march');
  assert.equal(hero.order, 'advance');
  assert.deepEqual(hero.goal, goal);
  hero.hp = hero.maxHp * 0.1;
  decideHero(w, p, hero, goal);
  assert.equal(last(w, hero), 'withdraw');
  assert.equal(hero.order, 'retreat');
  hero.hp = hero.maxHp;
  decideHero(w, p, hero, goal);
  assert.equal(last(w, hero), 'march');
  assert.equal(hero.order, 'advance');
});

test('an AI hero with no goal holds, and goes at an enemy at hand', () => {
  const { w, p, hero } = aiHero();
  const order = hero.order, at = { ...hero.goal };
  decideHero(w, p, hero);
  assert.equal(last(w, hero), 'hold');
  assert.equal(hero.order, order);
  assert.deepEqual(hero.goal, at);
  const foe = spawn(w, 0, 'footman', { x: hero.x + 6, z: hero.z });
  still(foe);
  decideHero(w, p, hero);
  assert.equal(last(w, hero), 'engage');
  assert.equal(hero.order, 'advance');
});

test('the AI asks its hero when it thinks', () => {
  const { w, p, hero } = aiHero();
  p.aiTimer = 0;
  run(w, 1);
  assert.ok(unitDecisions(w, hero.id).length > 0);
});

test('a player\'s hero is never given a Behaviour', () => {
  const w = createWorld();
  enableDecisionLog(w);
  const p = w.players[0], hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  assert.equal(p.controller, 'human');
  const order = hero.order, goal = { ...hero.goal };
  hero.hp = 1;
  const foe = spawn(w, 1, 'footman', { x: hero.x + 6, z: hero.z });
  foe.attackTimer = 1e9;
  decideHero(w, p, hero, { x: 0, z: 0 });
  run(w, 100);
  assert.equal(unitDecisions(w, hero.id).length, 0);
  assert.equal(hero.behaviour, undefined);
  assert.equal(hero.order, order);
  assert.deepEqual(hero.goal, goal);
});

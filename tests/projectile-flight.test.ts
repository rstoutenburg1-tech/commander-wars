import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, step } from '../src/game/core';
import { stepCombat, projectileTiming } from '../src/game/combat';
import { gatePosition, garrisonUnit } from '../src/game/structures';
import { ProjectilePool } from '../src/view/projectile-pool';
import { SnapshotDecoder, SnapshotEncoder, type WorldSnapshot } from '../src/network/delta';

function isolatedWorld() {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = false; }
  w.units = []; w.effects = [];
  return w;
}

test('ranged damage and the visible projectile impact occur at the same simulation time', () => {
  const w = isolatedWorld();
  const archer = spawn(w, 0, 'archer', { x: 0, z: 0 });
  const target = spawn(w, 1, 'hero', { x: 8, z: 0 });
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;
  const startingHp = target.hp;

  stepCombat(w, 0.05);
  const arrow = w.effects.find(effect => effect.source === archer.id && effect.target === target.id)!;
  assert.ok(arrow, 'the attack should create a visible arrow');
  assert.equal(target.hp, startingHp, 'the target should remain unharmed while the arrow is in flight');
  assert.equal(arrow.flightTime, 0.5);

  step(w, 0.45);
  assert.equal(target.hp, startingHp, 'damage should not land before the arrow reaches impact');
  step(w, 0.05);

  assert.ok(target.hp < startingHp, 'damage should land when the arrow reaches the target');
  const impact = w.effects.find(effect => effect.kind === 'impact' && effect.projectileId === arrow.projectileId);
  assert.ok(impact, 'a visible impact should begin on the damage tick');
  assert.equal(w.projectileHits.length, 0);
});

test('projectile flight keeps its established arrow and shot timings', () => {
  assert.deepEqual(projectileTiming('arrow'), { flightTime: 0.5, duration: 0.5 });
  assert.deepEqual(projectileTiming('shot'), { flightTime: 0.3, duration: 0.3 });
});

test('projectile pool reuses released meshes and recycles the oldest active slot at its cap', () => {
  let created = 0;
  const pool = new ProjectilePool(2, () => ({ mesh: ++created }));
  const first = pool.acquire();
  const second = pool.acquire();
  assert.equal(pool.release(first), true);
  const reused = pool.acquire();
  assert.equal(reused.value, first.value, 'a released mesh should be reused');

  const newest = pool.acquire();
  assert.equal(newest.value, second.value, 'when full, the oldest live mesh should be recycled');
  assert.equal(pool.isActive(second), false, 'the recycled projectile lease should be invalidated');
  assert.equal(pool.activeCount, 2);
  assert.equal(created, 2, 'the pool cap should bound mesh creation');
});

test('a projectile still shows its impact when its target dies in flight', () => {
  const w = isolatedWorld();
  const archer = spawn(w, 0, 'archer', { x: 0, z: 0 });
  const target = spawn(w, 1, 'hero', { x: 8, z: 0 });
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;

  stepCombat(w, 0.05);
  const arrow = w.effects.find(effect => effect.source === archer.id && effect.target === target.id)!;
  target.hp = 0;
  step(w, 0.5);

  assert.equal(target.hp, 0, 'a dead target should not receive damage again');
  assert.equal(w.projectileHits.length, 0, 'the in-flight hit should resolve and leave the World queue');
  const impact = w.effects.find(effect => effect.kind === 'impact' && effect.projectileId === arrow.projectileId);
  assert.ok(impact, 'the shot should still visibly reach its locked impact point');
  assert.deepEqual({ x: impact.x, z: impact.z }, { x: 8, z: 0 });
});

test('a fired projectile keeps its damage when its shooter dies in flight', () => {
  const w = isolatedWorld();
  const archer = spawn(w, 0, 'archer', { x: 0, z: 0 });
  const target = spawn(w, 1, 'hero', { x: 8, z: 0 });
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;
  const startingHp = target.hp;

  stepCombat(w, 0.05);
  archer.hp = 0;
  step(w, 0.05);
  assert.ok(!w.units.some(unit => unit.id === archer.id), 'the shooter should be removed before impact');
  step(w, 0.45);

  assert.ok(target.hp < startingHp, 'a launched shot should still hit after its shooter dies');
});

test('a cloned World resolves in-flight projectiles deterministically', () => {
  const original = isolatedWorld();
  const archer = spawn(original, 0, 'archer', { x: 0, z: 0 });
  const target = spawn(original, 1, 'hero', { x: 8, z: 0 });
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;
  stepCombat(original, 0.05);
  const clone = structuredClone(original);

  for (let tick = 0; tick < 12; tick++) { step(original, 0.05); step(clone, 0.05); }

  assert.deepEqual(clone, original);
  assert.ok(original.units.find(unit => unit.id === target.id)!.hp < target.maxHp);
  assert.equal(original.projectileHits.length, 0);
});

test('a projectile follows its locked target when it moves beyond the firing range', () => {
  const w = isolatedWorld();
  const archer = spawn(w, 0, 'archer', { x: 0, z: 0 });
  const target = spawn(w, 1, 'hero', { x: 8, z: 0 });
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;
  const startingHp = target.hp;
  stepCombat(w, 0.05);
  target.x = 40; target.speed = 0;

  step(w, 0.5);

  assert.ok(target.hp < startingHp, 'leaving weapon range after launch should not cancel the shot');
  const impact = w.effects.find(effect => effect.kind === 'impact' && effect.target === target.id)!;
  assert.ok(impact);
  assert.equal(impact.x, 40, 'the visible impact should follow the locked target');
});

test('a target entering a tower during flight receives garrison mitigation and an elevated impact', () => {
  const w = createWorld(); w.aiEnabled = false;
  for (const player of w.players) player.autoTracking = false;
  const gate = w.gates[1], gateUnit = w.units.find(unit => unit.id === gate.id)!;
  gate.mode = 'heldOpen'; gate.open = true; gate.tower = true;
  const target = spawn(w, 1, 'archer', gatePosition(1, w.map), 99);
  const archer = spawn(w, 0, 'archer', { x: target.x + 8, z: target.z });
  w.units = [gateUnit, target, archer];
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;
  const startingHp = target.hp;

  stepCombat(w, 0.05);
  const arrow = w.effects.find(effect => effect.kind === 'arrow' && effect.target === target.id)!;
  assert.equal(arrow.toHeight, 0, 'the target was on the ground when the arrow was fired');
  const firedDamage = w.projectileHits[0].damage;
  assert.equal(garrisonUnit(w, 1, target.id, 1), true);
  step(w, 0.5);

  const expectedDamage = firedDamage * (1 - w.balance.gates.mitigation);
  assert.ok(Math.abs(startingHp - target.hp - expectedDamage) < 1e-9);
  const impact = w.effects.find(effect => effect.kind === 'impact' && effect.target === target.id)!;
  assert.equal(impact.height, 6.5, 'the impact should meet the target at tower height');
});

test('a garrisoned tower shooter launches its projectile from tower height', () => {
  const w = createWorld(); w.aiEnabled = false;
  for (const player of w.players) player.autoTracking = false;
  const gate = w.gates[0], gateUnit = w.units.find(unit => unit.id === gate.id)!;
  gate.mode = 'heldOpen'; gate.open = true; gate.tower = true;
  const archer = spawn(w, 0, 'archer', gatePosition(0, w.map), 99);
  const target = spawn(w, 1, 'hero', { x: gatePosition(0, w.map).x + 8, z: gatePosition(0, w.map).z });
  w.units = [gateUnit, archer, target];
  assert.equal(garrisonUnit(w, 0, archer.id, 0), true);
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;

  stepCombat(w, 0.05);

  const arrow = w.effects.find(effect => effect.kind === 'arrow' && effect.source === archer.id)!;
  assert.ok(arrow, 'the garrisoned archer should create a visible arrow');
  assert.equal(arrow.height, 6.5, 'the arrow should begin at tower height');
  assert.equal(arrow.toHeight, 0, 'the target remains on the ground');
});

test('snapshot deltas deliver pending hits and impacts on the authoritative damage tick', () => {
  const server = isolatedWorld();
  const archer = spawn(server, 0, 'archer', { x: 0, z: 0 });
  const target = spawn(server, 1, 'hero', { x: 8, z: 0 });
  archer.order = 'attack'; archer.target = target.id; target.attackTimer = 100;
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  const firstSeq = encoder.next(server);
  decoder.full(JSON.parse(encoder.full(server)) as WorldSnapshot, firstSeq);

  const deliver = () => {
    const seq = encoder.next(server), delta = JSON.parse(encoder.delta()!);
    return decoder.delta(seq, delta.base, delta.patch, delta.fx)!;
  };
  stepCombat(server, 0.05);
  let client = deliver();
  assert.equal(client.projectileHits.length, 1);
  assert.equal(client.units.find(unit => unit.id === target.id)!.hp, target.hp);

  step(server, 0.5);
  client = deliver();
  assert.equal(client.units.find(unit => unit.id === target.id)!.hp, server.units.find(unit => unit.id === target.id)!.hp);
  assert.ok(client.effects.some(effect => effect.kind === 'impact'));
  assert.equal(client.projectileHits.length, 0);
});

test('snapshot deltas preserve a pending melee swing until its damage frame', () => {
  const server = isolatedWorld();
  const footman = spawn(server, 0, 'footman', { x: 0, z: 0 });
  const target = spawn(server, 1, 'hero', { x: 2, z: 0 });
  footman.order = 'attack'; footman.target = target.id; target.attackTimer = 100;
  const encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  const firstSeq = encoder.next(server);
  decoder.full(JSON.parse(encoder.full(server)) as WorldSnapshot, firstSeq);
  const deliver = () => {
    const seq = encoder.next(server), delta = JSON.parse(encoder.delta()!);
    return decoder.delta(seq, delta.base, delta.patch, delta.fx)!;
  };

  stepCombat(server, 0);
  let client = deliver();
  assert.equal(client.meleeHits.length, 1);
  assert.equal(client.units.find(unit => unit.id === target.id)!.hp, target.hp);

  step(server, 0.2);
  client = deliver();
  assert.equal(client.meleeHits.length, 0);
  assert.equal(client.units.find(unit => unit.id === target.id)!.hp, target.hp);
  assert.ok(target.hp < target.maxHp, 'the delayed melee hit reached the client on its damage frame');
});

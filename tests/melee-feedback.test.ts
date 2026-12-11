import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn } from '../src/game/core';
import { meleeHitDelay, stepCombat } from '../src/game/combat';
import { corpseOverflowCount, deathPresentation, hitFlashIntensity, knockbackOffset, MAX_CORPSES } from '../src/view/graphics';

function isolatedWorld() {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) { player.production.interval = 0; player.autoTracking = false; }
  world.units = [];
  world.effects = [];
  return world;
}

test('melee damage resolves at the model swing hit frame', () => {
  const world = isolatedWorld();
  const attacker = spawn(world, 0, 'footman', { x: 0, z: 0 });
  const target = spawn(world, 1, 'hero', { x: 2, z: 0 });
  attacker.order = 'attack'; attacker.target = target.id;
  target.attackTimer = 100;
  const hp = target.hp;

  assert.equal(meleeHitDelay(attacker.kind), 0.2);
  assert.equal(meleeHitDelay('hero'), 0.2);
  assert.equal(meleeHitDelay('knight'), 0.2);
  assert.equal(meleeHitDelay('boss'), 0.3);
  stepCombat(world, 0);
  assert.equal(target.hp, hp, 'the swing starts before its damage frame');
  assert.equal(world.meleeHits.length, 1);

  stepCombat(world, 0.19);
  assert.equal(target.hp, hp, 'damage must not land before the visible strike peak');
  stepCombat(world, 0.01);
  assert.ok(target.hp < hp, 'damage lands on the configured hit frame');
  assert.equal(world.meleeHits.length, 0);
});

test('pending melee damage remains deterministic in cloned Worlds', () => {
  const world = isolatedWorld();
  const attacker = spawn(world, 0, 'footman', { x: 0, z: 0 });
  const target = spawn(world, 1, 'hero', { x: 2, z: 0 });
  attacker.order = 'attack'; attacker.target = target.id; target.attackTimer = 100;
  stepCombat(world, 0);
  const clone = structuredClone(world);

  stepCombat(world, 0.2);
  stepCombat(clone, 0.2);

  assert.equal(world.units.find(unit => unit.id === target.id)!.hp, clone.units.find(unit => unit.id === target.id)!.hp);
  assert.deepEqual(world.meleeHits, clone.meleeHits);
});

test('a melee wind-up is cancelled if its attacker dies or its target leaves reach', () => {
  for (const cancel of ['attacker-dead', 'target-out-of-reach'] as const) {
    const world = isolatedWorld();
    const attacker = spawn(world, 0, 'footman', { x: 0, z: 0 });
    const target = spawn(world, 1, 'hero', { x: 2, z: 0 });
    attacker.order = 'attack'; attacker.target = target.id; target.attackTimer = 100;
    const hp = target.hp;
    stepCombat(world, 0);
    if (cancel === 'attacker-dead') attacker.hp = 0;
    else target.x = 6;

    stepCombat(world, 0.2);

    assert.equal(target.hp, hp, `${cancel} must not leave a delayed melee hit behind`);
    assert.equal(world.meleeHits.length, 0);
  }
});

test('hit flash and visual knockback decay smoothly to zero', () => {
  assert.equal(hitFlashIntensity(0, 0.18), 1);
  assert.equal(hitFlashIntensity(0.09, 0.18), 0.25);
  assert.equal(hitFlashIntensity(0.18, 0.18), 0);
  assert.equal(knockbackOffset(0, 0.2, 0.3), 0.3);
  assert.equal(knockbackOffset(0.1, 0.2, 0.3), 0.075);
  assert.equal(knockbackOffset(0.2, 0.2, 0.3), 0);
});

test('death clips follow definition flags and the corpse list has a fixed cap', () => {
  assert.deepEqual(deathPresentation('footman', true, true), { character: 'Death_A', horse: undefined, toppleBoss: false });
  assert.deepEqual(deathPresentation('hero', true, true), { character: 'Death_A', horse: undefined, toppleBoss: false });
  assert.deepEqual(deathPresentation('knight', true, true), { character: 'Death_A', horse: 'Death', toppleBoss: false });
  assert.deepEqual(deathPresentation('boss', false, false), { character: undefined, horse: undefined, toppleBoss: true });
  assert.equal(corpseOverflowCount(MAX_CORPSES + 3, MAX_CORPSES), 3);
  assert.equal(corpseOverflowCount(MAX_CORPSES, MAX_CORPSES), 0);
});

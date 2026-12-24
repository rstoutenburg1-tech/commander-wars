import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, command, commandRegiment, distance, type Point } from '../src/game/core';
import { stepRegiments, stepCombat } from '../src/game/combat';
import { type TroopKind } from '../src/game/units';
import { gatePosition, gateSide } from '../src/game/structures';
import { MAPS, gateGeometry } from '../src/game/maps';

function setup() {
  const w = createWorld(); w.units = []; w.gates = []; w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = false; }
  for (const r of w.regiments) { r.movement = 'hold'; r.goal = { x: 0, z: 0 }; }
  return w;
}
function firingSetup(kind: TroopKind) {
  const w = setup(), ranged = spawn(w, 0, kind, { x: 0, z: 0 }), enemy = spawn(w, 1, 'footman', { x: 0, z: 25 });
  Object.assign(enemy, { hp: 1e6, maxHp: 1e6, speed: 0, attackTimer: 1000 });
  return { w, ranged, enemy };
}
for (const kind of ['archer', 'musketeer'] as const) {
  test(`${kind} stops at weapon reach, holds during cooldown and follows only when the target leaves range`, () => {
    const { w, ranged, enemy } = firingSetup(kind);
    commandRegiment(w, 0, 0, 'attack', enemy, enemy.id);
    for (let i = 0; i < 300; i++) {
      stepRegiments(w, .05); stepCombat(w, .05);
      assert.ok(distance(ranged, enemy) - w.balance.stats[enemy.kind].radius >= ranged.range - 1e-6, 'movement must never overshoot weapon reach');
    }
    assert.ok(enemy.hp < enemy.maxHp); assert.ok(Math.abs(distance(ranged, enemy) - w.balance.stats[enemy.kind].radius - ranged.range) < 1e-6);
    // Engaged, a Regiment's cohesion does not recover (#150); what matters is that firing costs none.
    const stopped = { x: ranged.x, z: ranged.z }, cohesion = w.regiments[0].cohesion; ranged.attackTimer = 100;
    for (let i = 0; i < 20; i++) { stepRegiments(w, .05); stepCombat(w, .05); }
    assert.deepEqual({ x: ranged.x, z: ranged.z }, stopped);
    enemy.z += 6; enemy.goal = { ...enemy }; stepRegiments(w, .05); stepCombat(w, .05);
    assert.ok(ranged.z > stopped.z, 'a moving target outside reach should be pursued');
    assert.ok(w.regiments[0].cohesion >= cohesion - 1e-9, 'firing from range is not a formation separation penalty');
  });
  test(`${kind} under defensive doctrine engages an in-range enemy before reaching an attack-move destination`, () => {
    const { w, ranged, enemy } = firingSetup(kind); enemy.z = ranged.range + w.balance.stats[enemy.kind].radius - .1; enemy.goal = { ...enemy };
    w.players[0].autoTracking = true; w.regiments[0].engagement = 'defensive';
    commandRegiment(w, 0, 0, 'advance', { x: 0, z: 35 }); stepCombat(w, .05);
    stepCombat(w, ranged.kind === 'archer' ? .5 : .3);
    assert.equal(ranged.autoTarget, enemy.id); assert.ok(enemy.hp < enemy.maxHp);
    assert.deepEqual({ x: ranged.x, z: ranged.z }, { x: 0, z: 0 });
  });
}

test('a large movement tick stops a ranged soldier at reach rather than walking into its target', () => {
  const { w, ranged, enemy } = firingSetup('archer');
  commandRegiment(w, 0, 0, 'attack', enemy, enemy.id); stepCombat(w, 30);
  assert.ok(Math.abs(distance(ranged, enemy) - w.balance.stats[enemy.kind].radius - ranged.range) < 1e-6);
  stepCombat(w, .05); stepCombat(w, .5); assert.ok(enemy.hp < enemy.maxHp);
});

test('a hero set to the old ranged style still closes to melee reach: it has no bow', () => {
  const w = setup(), hero = spawn(w, 0, 'hero', { x: 0, z: 0 }), enemy = spawn(w, 1, 'footman', { x: 0, z: 25 });
  w.players[0].combatStyle = 'ranged'; Object.assign(enemy, { hp: 1e6, maxHp: 1e6, speed: 0, attackTimer: 1000 });
  command(w, new Set([hero.id]), 'attack', enemy, enemy.id);
  let closest = Infinity;
  for (let i = 0; i < 200; i++) { stepCombat(w, .05); closest = Math.min(closest, distance(hero, enemy)); assert.equal(w.projectileHits.length, 0); }
  assert.ok(closest < 3, `closed to ${closest.toFixed(1)} m`); assert.ok(enemy.hp < enemy.maxHp);
});

test('a plain move drops the target at once and is obeyed with an enemy in weapon reach: no arrow is launched on the way, and it reaches the clicked ground point (ADR 0014 amendment 4)', () => {
  const { w, ranged, enemy } = firingSetup('archer'); ranged.z = 16;
  commandRegiment(w, 0, 0, 'attack', enemy, enemy.id); stepCombat(w, .05);
  assert.equal(ranged.target, enemy.id);
  const goal = { x: 20, z: 16 }, r = w.regiments.find(regiment => regiment.team === 0 && regiment.index === 0)!;
  commandRegiment(w, 0, 0, 'move', goal);
  assert.equal(ranged.target, undefined); assert.equal(ranged.order, 'move');
  const arrows = () => w.effects.filter(effect => effect.source === ranged.id && effect.kind === 'arrow').map(effect => effect.projectileId);
  const before = arrows();
  let marching = 0;
  for (let i = 0; i < 400 && !r.order!.stand; i++, marching++) {
    w.time += .05; stepRegiments(w, .05); stepCombat(w, .05);
    if (!r.order!.stand) assert.ok(arrows().every(id => before.includes(id)), 'the march does not launch another arrow');
  }
  assert.ok(marching > 0 && r.order!.stand, 'it arrived');
  assert.equal(r.behaviour, 'march');
  assert.equal(r.order!.movement, 'move', 'the Move is still its standing order');
  enemy.hp = 0;
  for (let i = 0; i < 100; i++) { w.time += .05; stepRegiments(w, .05); stepCombat(w, .05); }
  assert.ok(distance(ranged, goal) < .1, `${distance(ranged, goal)} m from the point`);
  assert.equal(ranged.target, undefined);
});

test('an allied closed gate blocks ranged attacks until the owner opens it', () => {
  const w = setup(), point = gatePosition(0, MAPS.default), gate = spawn(w, 0, 'gate', point);
  w.gates.push({ id: gate.id, site: 0, owner: 0, open: false, tower: false, towerRemaining: 0, garrison: [], ...gateGeometry(MAPS.default, 0) });
  const ranged = spawn(w, 0, 'musketeer', { x: point.x - 4, z: point.z + 4 }), enemy = spawn(w, 1, 'footman', { x: point.x + 4, z: point.z - 4 });
  Object.assign(enemy, { speed: 0, attackTimer: 1000 }); const hp = enemy.hp;
  commandRegiment(w, 0, 0, 'attack', enemy, enemy.id);
  for (let i = 0; i < 20; i++) stepCombat(w, .05);
  assert.equal(enemy.hp, hp); assert.ok(gateSide(0, ranged, MAPS.default) > 0);
  w.gates[0].mode = 'heldOpen'; w.gates[0].open = true; stepCombat(w, .05); stepCombat(w, .3); assert.ok(enemy.hp < hp);
});

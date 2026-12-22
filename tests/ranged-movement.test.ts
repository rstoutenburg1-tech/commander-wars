import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, command, commandRegiment, distance, type Point } from '../src/game/core';
import { stepRegiments, setSelectionFormation, stepCombat, type Formation } from '../src/game/combat';
import { isRangedTroopDefinition, type TroopKind } from '../src/game/units';
import { gatePosition, gateSide } from '../src/game/structures';
import { MAPS } from '../src/game/maps';

function setup() {
  const w = createWorld(); w.units = []; w.gates = []; w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = false; }
  for (const r of w.regiments) { r.movement = 'hold'; r.goal = { x: 0, z: 0 }; }
  return w;
}
const forward = (p: Point, facing: number) => p.x * Math.sin(facing) + p.z * Math.cos(facing);

for (const formation of ['line', 'wall', 'wedge'] as Formation[]) {
  test(`mixed ${formation} puts every archer/musketeer behind melee, including short rows and turning`, () => {
    for (const [meleeCount, rangedCount] of [[1, 1], [4, 4], [9, 11]]) for (const facing of [0, Math.PI / 2, -Math.PI / 3]) {
      const w = setup(), r = w.regiments[0]; r.formation = formation;
      // Create ranged IDs first: spawn order must not determine the front rank.
      for (let i = 0; i < rangedCount; i++) spawn(w, 0, i % 2 ? 'archer' : 'musketeer', { x: i * 2, z: -15 });
      for (let i = 0; i < meleeCount; i++) spawn(w, 0, i % 2 ? 'footman' : 'knight', { x: i * 2, z: -10 });
      commandRegiment(w, 0, 0, 'move', { x: 15, z: 25 }); r.facing = facing; stepRegiments(w, .05);
      const front = w.units.filter(u => !isRangedTroopDefinition(u.kind)), rear = w.units.filter(u => isRangedTroopDefinition(u.kind));
      assert.ok(Math.min(...front.map(u => forward(u.goal, facing))) - Math.max(...rear.map(u => forward(u.goal, facing))) >= w.balance.formations[formation].spacing - 1e-6);
      assert.equal(new Set(w.units.map(u => `${u.goal.x}:${u.goal.z}`)).size, w.units.length, 'all troops have distinct slots');
    }
  });
}

test('partial mixed selection keeps ranged behind melee without pulling unselected troops', () => {
  const w = setup(), archer = spawn(w, 0, 'archer', { x: -5, z: -10 }), footman = spawn(w, 0, 'footman', { x: 5, z: -10 }), spare = spawn(w, 0, 'footman', { x: -15, z: -10 });
  const before = { order: spare.order, goal: { ...spare.goal } };
  command(w, new Set([archer.id, footman.id]), 'move', { x: 0, z: 25 });
  assert.ok(archer.goal.z < footman.goal.z); assert.equal(archer.goal.x, footman.goal.x);
  assert.deepEqual({ order: spare.order, goal: spare.goal }, before);
});

test('new melee recruits and formation switches keep ranged ranks behind the frontline', () => {
  const w = setup(), archer = spawn(w, 0, 'archer', { x: 0, z: 0 });
  commandRegiment(w, 0, 0, 'move', { x: 0, z: 30 });
  const footman = spawn(w, 0, 'footman', { x: 0, z: -10 });
  assert.ok(archer.goal.z < footman.goal.z);
  const musket = spawn(w, 0, 'musketeer', { x: -5, z: -10 });
  setSelectionFormation(w, new Set([archer.id, footman.id, musket.id]), 'wedge');
  assert.ok(archer.goal.z < footman.goal.z && musket.goal.z < footman.goal.z);
  assert.equal(archer.order, 'move'); assert.equal(musket.order, 'move');
});

test('mixed vanguard/rearguard footprints stay entirely on their intended side of the hero', () => {
  for (const layout of ['vanguard', 'rearguard'] as const) for (const formation of ['line', 'wall', 'wedge'] as Formation[]) {
    const w = setup(), hero = spawn(w, 0, 'hero', { x: 0, z: 0 }); hero.facing = 0;
    w.players[0].escortLayout = layout; w.regiments[0].formation = formation;
    for (let i = 0; i < 14; i++) spawn(w, 0, i < 3 ? 'footman' : 'archer', { x: 0, z: -20 });
    commandRegiment(w, 0, 0, 'follow'); stepRegiments(w, .05);
    const troops = w.units.filter(u => u.kind !== 'hero');
    assert.ok(troops.every(u => layout === 'vanguard' ? u.goal.z >= 7.99 : u.goal.z <= -7.99));
    assert.ok(Math.min(...troops.filter(u => u.kind === 'footman').map(u => u.goal.z)) > Math.max(...troops.filter(u => u.kind === 'archer').map(u => u.goal.z)));
  }
});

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

test('a plain move drops the target at once; with the enemy still in weapon reach the Regiment is Engaged and fights on (ADR 0014 amendment 1), and it reaches the clicked ground point when the enemy is gone', () => {
  const { w, ranged, enemy } = firingSetup('archer'); ranged.z = 16;
  // A wedge has no frontal cover and no flank penalty, so a hit does its plain damage (zero cohesion would now rout the target, #150).
  w.regiments.find(regiment => regiment.team === enemy.team && regiment.index === enemy.regiment)!.formation = 'wedge';
  commandRegiment(w, 0, 0, 'attack', enemy, enemy.id); stepCombat(w, .05);
  assert.equal(ranged.target, enemy.id);
  const goal = { x: 20, z: 16 }, r = w.regiments.find(regiment => regiment.team === 0 && regiment.index === 0)!;
  commandRegiment(w, 0, 0, 'move', goal);
  assert.equal(ranged.target, undefined); assert.equal(ranged.order, 'move');
  for (let i = 0; i < 160; i++) { stepRegiments(w, .05); stepCombat(w, .05); }
  assert.equal(r.order!.movement, 'move', 'the Move is still its standing order');
  assert.equal(r.behaviour, 'shoot', 'it shoots what is in its reach');
  // The enemy gone, the Move is taken up again and no more arrows are launched on the way.
  enemy.hp = 0;
  const arrows = () => w.effects.filter(effect => effect.source === ranged.id && effect.kind === 'arrow').map(effect => effect.projectileId);
  const before = arrows();
  for (let i = 0; i < 240; i++) { w.time += .05; stepRegiments(w, .05); stepCombat(w, .05); }
  assert.ok(distance(ranged, goal) < .1, `${distance(ranged, goal)} m from the point`);
  assert.ok(arrows().every(id => before.includes(id)), 'the march does not launch another arrow');
  assert.equal(ranged.target, undefined);
});

test('an allied closed gate blocks ranged attacks until the owner opens it', () => {
  const w = setup(), point = gatePosition(0, MAPS.default), gate = spawn(w, 0, 'gate', point);
  w.gates.push({ id: gate.id, site: 0, owner: 0, open: false, tower: false, towerRemaining: 0, garrison: [] });
  const ranged = spawn(w, 0, 'musketeer', { x: point.x - 4, z: point.z + 4 }), enemy = spawn(w, 1, 'footman', { x: point.x + 4, z: point.z - 4 });
  Object.assign(enemy, { speed: 0, attackTimer: 1000 }); const hp = enemy.hp;
  commandRegiment(w, 0, 0, 'attack', enemy, enemy.id);
  for (let i = 0; i < 20; i++) stepCombat(w, .05);
  assert.equal(enemy.hp, hp); assert.ok(gateSide(0, ranged, MAPS.default) > 0);
  w.gates[0].mode = 'heldOpen'; w.gates[0].open = true; stepCombat(w, .05); stepCombat(w, .3); assert.ok(enemy.hp < hp);
});

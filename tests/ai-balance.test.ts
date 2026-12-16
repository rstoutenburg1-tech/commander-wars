import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, stepObjectives } from '../src/game/core';
import { stepAI } from '../src/game/ai';
import { stepEconomy } from '../src/game/economy';
import { homeStructure, playerStructureLevel, stepGates } from '../src/game/structures';
import { progressHero, isTroopDefinition } from '../src/game/units';
import { MAPS } from '../src/game/maps';
const MAP = MAPS.default;

function developed(w: ReturnType<typeof createWorld>, team: number, tier = 1) {
  const p = w.players[team];
  Object.assign(p, { tier, gold: 3000, wood: 2000, ore: 2000, aiTimer: 0 });
  const levels = { barracks: tier === 1 ? 2 : 3, forest: Math.min(3, tier), quarry: Math.min(3, tier), goldmine: Math.min(3, tier), crafting: tier === 1 ? 1 : 2 };
  for (const [kind, level] of Object.entries(levels) as [keyof typeof levels, number][]) homeStructure(w, team, kind)!.level = level;
  return p;
}

test('bots choose distinct affordable openings without granting hero levels', () => {
  const w = createWorld(); w.time = 100;
  for (const team of [1, 2, 3]) developed(w, team);
  stepAI(w, .05);
  assert.deepEqual(w.players[1].production.counts, { footman: 3, archer: 1, musketeer: 0, knight: 0, ram: 0, catapult: 0 });
  assert.deepEqual(w.players[2].production.counts, { footman: 2, archer: 0, musketeer: 2, knight: 0, ram: 0, catapult: 0 });
  assert.deepEqual(w.players[3].production.counts, { footman: 2, archer: 2, musketeer: 0, knight: 0, ram: 0, catapult: 0 });
  assert.equal(w.players[1].production.interval, 20);
  assert.equal(w.players[2].production.interval, 30);
  assert.ok(w.players.slice(1).every(p => p.level === 1 && p.highestLevel === 1));
});

test('nearby cavalry changes reinforcements but distant enemy composition does not', () => {
  const w = createWorld(), p = developed(w, 3, 2); w.time = 250;
  const enemies = [spawn(w, 0, 'knight', { x: 250, z: 237.5 }), spawn(w, 0, 'knight', { x: 252, z: 237.5 })];
  stepAI(w, .05);
  assert.deepEqual(p.production.counts, { footman: 2, archer: 0, musketeer: 2, knight: 0, ram: 0, catapult: 0 });
  assert.equal(w.regiments.find(r => r.team === 3 && r.index === 0)!.formation, 'wall');
  assert.equal(w.regiments.find(r => r.team === 3 && r.index === 1)!.formation, 'line');
  for (const u of enemies) Object.assign(u, MAP.territories[0].base);
  p.aiTimer = 0; stepAI(w, .05);
  assert.deepEqual(p.production.counts, { footman: 1, archer: 2, musketeer: 0, knight: 1, ram: 0, catapult: 0 });
});

test('bots save upgrade materials while retaining gold-only reinforcements', () => {
  const w = createWorld(), p = developed(w, 2); w.time = 220;
  Object.assign(p, { gold: 100, wood: 75, ore: 55 });
  stepAI(w, .05);
  assert.equal(p.production.reserve, 240);
  assert.deepEqual(p.production.counts, { footman: 4, archer: 0, musketeer: 0, knight: 0, ram: 0, catapult: 0 });
  assert.equal(p.keepUpgrade, undefined);
  w.time += 30; stepEconomy(w, 30); stepAI(w, 30);
  w.time += 8; stepEconomy(w, 8); stepAI(w, 8);
  assert.ok(p.keepUpgrade, 'AI starts a Keep upgrade after retaining its reinforcement reserve');
  assert.ok(p.gold >= 0 && p.wood >= 0 && p.ore >= 0);
});

test('AI does not station the hero in a tower under threat', () => {
  const w = createWorld(), p = developed(w, 1, 2), hero = w.units.find(u => u.team === p.id && u.kind === 'hero')!;
  const gate = w.gates.find(g => g.site === p.id)!;
  const gateUnit = w.units.find(u => u.id === gate.id)!;
  Object.assign(hero, { x: gateUnit.x, z: gateUnit.z });
  gate.tower = true;
  spawn(w, 0, 'footman', { x: gateUnit.x + 2, z: gateUnit.z });
  p.aiTimer = 0;
  stepAI(w, .05);
  assert.equal(hero.garrison, undefined);
});

test('default material fallback lists match the pre-registry AI lists', () => {
  const w = createWorld();
  const troopKinds = Object.keys(w.balance.troopCosts);
  assert.deepEqual(troopKinds.filter(kind => w.balance.troopCosts[kind].wood > 0), ['archer', 'knight', 'ram', 'catapult']);
  assert.deepEqual(troopKinds.filter(kind => w.balance.troopCosts[kind].ore > 0), ['musketeer', 'knight', 'ram', 'catapult']);
});

test('attacking bots place ranged regiments behind infantry and cavalry on a flank', () => {
  const w = createWorld(); developed(w, 3, 2); w.time = 200;
  const hero = w.units.find(u => u.team === 3 && u.kind === 'hero')!;
  Object.assign(hero, { x: 0, z: 112.5 });
  for (let i = 0; i < 8; i++) spawn(w, 3, i < 4 ? 'archer' : 'knight', { x: i, z: 112.5 });
  stepAI(w, .05);
  const front = w.regiments.find(r => r.team === 3 && r.index === 0)!;
  const ranged = w.regiments.find(r => r.team === 3 && r.index === 1)!;
  const cavalry = w.regiments.find(r => r.team === 3 && r.index === 2)!;
  assert.deepEqual(front.goal, { x: 80, z: 80 });
  const length = Math.hypot(front.goal.x - hero.x, front.goal.z - hero.z);
  const direction = { x: (front.goal.x - hero.x) / length, z: (front.goal.z - hero.z) / length };
  assert.ok(Math.abs((ranged.goal.x - front.goal.x) * direction.x + (ranged.goal.z - front.goal.z) * direction.z + 8) < .001);
  assert.ok(Math.abs((cavalry.goal.x - front.goal.x) * direction.x + (cavalry.goal.z - front.goal.z) * direction.z) < .001);
  assert.ok(Math.abs(Math.hypot(cavalry.goal.x - front.goal.x, cavalry.goal.z - front.goal.z) - 8) < .001);
  assert.ok(Math.hypot(front.goal.x - MAP.boss.x, front.goal.z - MAP.boss.z) > MAP.boss.radius + 10);
  assert.equal(front.formation, 'line'); assert.equal(ranged.formation, 'line'); assert.equal(cavalry.formation, 'wedge');
});

test('AI resupply heals a withdrawn army and waits when an enemy remains nearby', () => {
  const w = createWorld(), p = developed(w, 2); w.time = 100;
  const hero = w.units.find(u => u.team === 2 && u.kind === 'hero')!;
  const troops = w.units.filter(u => u.team === 2 && isTroopDefinition(u.kind));
  // Troops start about 35 m from their hero at this scale; the resupply aura reaches 18 m.
  troops.forEach((u, i) => { u.x = hero.x - 4 - i * .5; u.z = hero.z; u.hp = u.maxHp * .5; });
  stepAI(w, .05);
  assert.ok(troops.every(u => u.hp > u.maxHp * .5));
  assert.ok(p.supportReady.resupply > w.time);
  w.time = 200; p.aiTimer = 0;
  for (const u of troops) u.hp = u.maxHp * .3;
  spawn(w, 0, 'footman', { x: hero.x + 20, z: hero.z });
  const ready = p.supportReady.resupply; stepAI(w, .05);
  assert.equal(p.supportReady.resupply, ready);
  assert.ok(troops.every(u => u.hp === u.maxHp * .3));
});

test('AI buys siege ammunition near an enemy structure with a ranged assault force', () => {
  const w = createWorld(), p = developed(w, 1, 4); w.time = 400;
  const hero = w.units.find(u => u.team === 1 && u.kind === 'hero')!;
  Object.assign(hero, { x: MAP.territories[3].base.x - 16, z: MAP.territories[3].base.z });
  for (let i = 0; i < 3; i++) spawn(w, 1, 'archer', { x: hero.x - i, z: hero.z });
  stepAI(w, .05);
  assert.ok(p.siegeUntil > w.time);
  const until = p.siegeUntil;
  homeStructure(w, 1, 'crafting')!.level = 1; p.aiTimer = 0; p.supportReady.siege = 0; w.time = 500;
  stepAI(w, .05);
  assert.equal(p.siegeUntil, until);
});

test('twenty-minute bot economy sustains replacements and advances material production without debt', () => {
  const w = createWorld(); w.players[0].production.interval = 0;
  // Exercise real purchasing and recruitment with steady troop losses. Movement
  // and combat are covered separately; one-second ticks avoid a long renderless match.
  for (let second = 1; second <= 1200; second++) {
    w.time = second;
    if (second >= 240 && second % 30 === 0) {
      for (const team of [1, 2, 3]) {
        const lost = new Set(w.units.filter(u => u.team === team && isTroopDefinition(u.kind)).slice(0, 4).map(u => u.id));
        w.units = w.units.filter(u => !lost.has(u.id));
      }
    }
    stepEconomy(w, 1); stepGates(w, 1); stepAI(w, 1); progressHero(w, 1); stepObjectives(w, 1);
    for (const p of w.players) assert.ok(p.gold >= 0 && p.wood >= 0 && p.ore >= 0);
  }
  for (const p of w.players.slice(1)) {
    assert.ok(p.tier >= 3, `team ${p.id} stalled at keep ${p.tier}`);
    assert.ok(playerStructureLevel(w, p.id, 'forest') >= 2 && playerStructureLevel(w, p.id, 'quarry') >= 2 && playerStructureLevel(w, p.id, 'goldmine') >= 2);
    assert.equal(p.level, 1); assert.equal(p.highestLevel, 1);
    const army = w.units.filter(u => u.team === p.id && isTroopDefinition(u.kind));
    assert.ok(army.length >= w.balance.rules.ai.minAttackArmy && army.length <= w.balance.rules.armyCap);
    assert.ok(new Set(army.map(u => u.kind)).size >= 2);
  }
});

test('normal bots stage at the rally point after their first attack time, then march on the enemy Keep once the base assault starts (real-scale pacing, #87)', () => {
  const w = createWorld(), p = developed(w, 3, 2);
  const normal = w.balance.aiDifficulties.normal, rally = { x: 80, z: 80 };
  assert.ok(normal.firstAttack < normal.baseAssault && normal.baseAssault <= 240, 'the staging wait is short enough that the longer walk does not stretch the match');
  for (let i = 0; i < 8; i++) spawn(w, 3, 'footman', { x: i, z: 112.5 });
  w.time = normal.firstAttack + 10; p.aiTimer = 0; stepAI(w, .05);
  assert.deepEqual(w.regiments.find(r => r.team === 3 && r.index === 0)!.goal, rally);
  w.time = normal.baseAssault + 10; p.aiTimer = 0; stepAI(w, .05);
  assert.notDeepEqual(w.regiments.find(r => r.team === 3 && r.index === 0)!.goal, rally);
  assert.equal(w.balance.rules.ai.defendRadius, 40);
});

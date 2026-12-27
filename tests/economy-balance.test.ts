import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, step } from '../src/game/core';
import { cycleCost, productionBurn, resourceIncome, recruit, startKeepUpgrade, startStructureUpgrade, stepEconomy, stepTerritory, unlocked, supportReason, useSupport } from '../src/game/economy';
import { progressHero, refreshStats, isTroopDefinition } from '../src/game/units';
import { captureTerritory, homeStructure } from '../src/game/structures';

const home = (w: ReturnType<typeof createWorld>, kind: 'barracks' | 'crafting' | 'goldmine' | 'forest' | 'quarry') => homeStructure(w, 0, kind)!;

test('home Structure Sites preserve their current starting levels, upgrade costs and unlock gates', () => {
  const w = createWorld(), p = w.players[0];
  const barracks = w.structures.find(s => s.team === 0 && s.structure === 'barracks')!;
  const mine = w.structures.find(s => s.team === 0 && s.structure === 'goldmine')!;
  assert.equal(barracks.level, 1);
  assert.equal(mine.level, 1);
  assert.deepEqual(resourceIncome(w, p), { gold: 4, wood: 0, ore: 0 });
  Object.assign(p, { gold: 1000, wood: 1000, ore: 1000 });
  assert.equal(startStructureUpgrade(w, 0, barracks.id), true);
  assert.deepEqual([p.gold, p.wood, p.ore], [820, 960, 970]);
  assert.equal(barracks.level, 1, 'the level changes only when construction completes');
  stepEconomy(w, 15.1);
  assert.equal(barracks.level, 2);
  assert.equal(unlocked(w, 0, 'musketeer'), true);
  assert.equal(unlocked(w, 0, 'knight'), false);
});

test('early barracks choices unlock archers and musketeers before keep promotion', () => {
  const w = createWorld(), p = w.players[0];
  assert.equal(unlocked(w, 0, 'archer'), true); assert.equal(unlocked(w, 0, 'musketeer'), false);
  assert.equal(startStructureUpgrade(w, 0, home(w, 'barracks').id), true); stepEconomy(w, 15.1);
  assert.equal(p.tier, 1); assert.equal(unlocked(w, 0, 'musketeer'), true); assert.equal(unlocked(w, 0, 'knight'), false);
  p.tier = 2; p.gold = p.wood = p.ore = 1000; assert.equal(startStructureUpgrade(w, 0, home(w, 'barracks').id), true); stepEconomy(w, 25.1);
  assert.equal(unlocked(w, 0, 'knight'), true);
});

test('mixed waves pay all three resources once and expose their full ongoing burn', () => {
  const w = createWorld(), p = w.players[0]; home(w, 'barracks').level = 3;
  p.production.counts = { footman: 1, archer: 1, musketeer: 1, knight: 1 };
  assert.deepEqual(cycleCost(w, p), { gold: 129, wood: 18, ore: 28 });
  assert.deepEqual(productionBurn(w, p), { gold: 387, wood: 54, ore: 84 });
  Object.assign(p, { gold: 1000, wood: 100, ore: 100 }); p.production.timer = 0;
  stepEconomy(w, 0);
  assert.deepEqual([p.gold, p.wood, p.ore], [871, 82, 72]);
  assert.equal(w.units.filter(u => u.team === 0 && isTroopDefinition(u.kind)).length, w.balance.rules.startingFootmen + 4);
});

test('resource shortages skip only unaffordable recruits without partial charges or debt', () => {
  const w = createWorld(), p = w.players[0]; home(w, 'barracks').level = 3;
  Object.assign(p, { gold: 1000, wood: 10, ore: 0 });
  assert.equal(recruit(w, p, 'knight'), false); assert.deepEqual([p.gold, p.wood, p.ore], [1000, 10, 0]);
  p.production.counts = { footman: 1, archer: 2, musketeer: 1, knight: 1 }; p.production.timer = 0;
  stepEconomy(w, 0);
  assert.deepEqual([p.gold, p.wood, p.ore], [962, 0, 0]);
  assert.match(p.production.status, /wood, ore/);
  assert.equal(recruit(w, p, 'footman'), true);
  p.gold = p.production.reserve + 15; assert.equal(recruit(w, p, 'footman'), false);
});

test('captured barracks shares material costs, reserves and budget with the home roster', () => {
  const w = createWorld(), p = w.players[0], t = w.territories[1];
  captureTerritory(w, 1, 0); Object.assign(t, { regiment: 0 });
  const localBarracks = w.structures.find(s => s.site === 1 && s.structure === 'barracks')!; localBarracks.level = 1; localBarracks.spawnTimer = 0;
  p.production.counts = { footman: 0, archer: 2, musketeer: 0, knight: 0 };
  Object.assign(p, { gold: 1000, wood: 10, ore: 0 }); stepTerritory(w, 1, 0);
  assert.equal(p.gold, 978); assert.equal(p.wood, 0);
  assert.equal(w.units.filter(u => u.team === 0 && u.kind === 'archer').length, 1);
  assert.deepEqual(productionBurn(w, p), { gold: 264, wood: 120, ore: 0 });
  for (const kind of ['forest', 'quarry', 'goldmine'] as const) w.structures.find(s => s.site === 1 && s.structure === kind)!.level = 1;
  assert.deepEqual(resourceIncome(w, p), { gold: 8, wood: 1.2, ore: 0.9 });
});

test('sustained heavy waves strain ore while a stronger quarry supports the same roster', () => {
  const run = (quarry: number) => {
    const w = createWorld(), p = w.players[0]; Object.assign(p, { gold: 10000, wood: 10000, ore: 0 });
    home(w, 'goldmine').level = 2; home(w, 'forest').level = 2; home(w, 'quarry').level = quarry; home(w, 'barracks').level = 3;
    p.production.counts = { footman: 1, archer: 1, musketeer: 1, knight: 1 };
    let raised = 0;
    for (let i = 0; i < 18; i++) {
      w.units = w.units.filter(u => u.team !== 0 || !isTroopDefinition(u.kind));
      p.production.timer = 0; stepEconomy(w, 20);
      raised += w.units.filter(u => u.team === 0 && (u.kind === 'knight' || u.kind === 'musketeer')).length;
      assert.ok(p.gold >= p.production.reserve && p.wood >= 0 && p.ore >= 0);
    }
    return { raised, ore: p.ore };
  };
  const strained = run(1), supported = run(2);
  assert.ok(strained.raised < 36); assert.equal(supported.raised, 36);
  assert.ok(supported.ore < 50, 'ongoing ore spending prevents a huge unused stockpile');
});

test('keep promotion grants technology but no free hero levels or skill points', () => {
  const w = createWorld(), p = w.players[0]; home(w, 'crafting').level = 1; p.production.interval = 0;
  Object.assign(p, { gold: 1000, wood: 200, ore: 200 });
  const h = w.units.find(u => u.team === 0 && u.kind === 'hero')!, t = w.units.find(u => u.team === 0 && u.kind === 'footman')!;
  const hp = h.maxHp, damage = h.meleeDamage, troopHP = t.maxHp;
  assert.equal(startKeepUpgrade(w, 0), true); assert.deepEqual([p.gold, p.wood, p.ore], [760, 120, 140]); stepEconomy(w, 45.1); progressHero(w, 0);
  assert.equal(p.tier, 2); assert.equal(p.level, 1); assert.equal(p.highestLevel, 1);
  assert.equal(h.maxHp, hp); assert.equal(h.meleeDamage, damage);
  assert.ok(Math.abs(t.maxHp / troopHP - 1.08) < 0.001);
  p.xp = 300; progressHero(w, 0); assert.equal(p.level, 5); assert.equal(p.highestLevel, 5);
  assert.ok(h.maxHp > hp);
});

test('hero experience and keep technology have independent stat effects', () => {
  const w = createWorld(), p = w.players[0], h = w.units.find(u => u.team === 0 && u.kind === 'hero')!, t = w.units.find(u => u.team === 0 && u.kind === 'footman')!;
  const hp = h.maxHp, troopHP = t.maxHp; p.level = 20; p.tier = 2; refreshStats(w, 0);
  assert.ok(Math.abs(h.maxHp / hp - 1.475) < .001);
  assert.ok(Math.abs(t.maxHp / troopHP - 1.08) < .001);
});

test('field resupply requires withdrawal, heals nearby living army only and restores cohesion', () => {
  const w = createWorld(), p = w.players[0], h = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  home(w, 'crafting').level = 1; p.gold = p.wood = p.ore = 1000;
  Object.assign(h, { x: 60, z: 60, hp: 500 });
  const nearby = spawn(w, 0, 'footman', { x: 62, z: 60 }), far = spawn(w, 0, 'footman', { x: 85, z: 60 }, 1);
  nearby.hp = 100; far.hp = 100; w.regiments[0].cohesion = 40; w.regiments[1].cohesion = 40;
  const enemy = spawn(w, 1, 'footman', { x: 70, z: 60 });
  assert.match(supportReason(w, 0, 'resupply')!, /Withdraw/); assert.equal(useSupport(w, 0, 'resupply'), false);
  assert.equal(p.wood, 1000); enemy.x = 100;
  assert.equal(useSupport(w, 0, 'resupply'), true);
  assert.equal(h.hp, 860); assert.equal(nearby.hp, 148); assert.equal(far.hp, 100);
  assert.equal(w.regiments[0].cohesion, 60); assert.equal(w.regiments[1].cohesion, 40);
  assert.deepEqual([p.gold, p.wood, p.ore], [940, 950, 965]);
  assert.equal(useSupport(w, 0, 'resupply'), false); assert.match(supportReason(w, 0, 'resupply')!, /45s/);
  w.time = 45; assert.equal(useSupport(w, 0, 'resupply'), true);
});

test('supply actions have independent timers, obey workshop tiers and pause with simulation', () => {
  const w = createWorld(), p = w.players[0]; p.gold = p.wood = p.ore = 1000; home(w, 'crafting').level = 1;
  assert.equal(useSupport(w, 0, 'siege'), false); assert.match(supportReason(w, 0, 'siege')!, /Workshop 2/);
  home(w, 'crafting').level = 2; assert.equal(useSupport(w, 0, 'siege'), true);
  assert.equal(p.siegeUntil, w.balance.support.siege.duration); assert.equal(p.supportReady.siege, w.balance.support.siege.cooldown); assert.equal(p.supportReady.resupply, 0);
  w.paused = true; step(w, 20); assert.equal(w.time, 0); assert.equal(p.siegeUntil, 35);
  w.time = 35; assert.equal(useSupport(w, 0, 'siege'), false); assert.match(supportReason(w, 0, 'siege')!, /40s/);
});

test('full-health supplied armies and insufficient materials cannot consume support', () => {
  const w = createWorld(), p = w.players[0]; home(w, 'crafting').level = 2; p.gold = p.wood = p.ore = 1000;
  assert.equal(useSupport(w, 0, 'resupply'), false); assert.deepEqual([p.gold, p.wood, p.ore], [1000, 1000, 1000]);
  p.wood = 49; assert.equal(useSupport(w, 0, 'siege'), false); assert.equal(p.gold, 1000);
});

test('a solo player\'s opening income is unchanged by the real-scale pacing retune (#87): 4 gold a second, 240 a minute', () => {
  const w = createWorld(); w.aiEnabled = false; w.players[0].production.interval = 1e9;
  for (let tick = 0; tick < 20 * 60; tick++) step(w, 0.05);
  const gold = w.players[0].gold;
  for (let tick = 0; tick < 20 * 60; tick++) step(w, 0.05);
  assert.ok(Math.abs(w.players[0].gold - gold - 240) < 1, `gained ${w.players[0].gold - gold} gold in a minute`);
  assert.equal(w.balance.rules.income, 4);
  assert.equal(w.balance.rules.startingGold, 360);
});

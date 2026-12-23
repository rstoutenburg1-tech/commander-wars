import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, command } from '../src/game/core';
import { isTroopDefinition, refreshStats } from '../src/game/units';
import { MAPS } from '../src/game/maps';
const MAP = MAPS.default;
import { gatePosition, gateSide, setGateMode, moveWithGates, blockingGate, gateInTheWay, buildTower, stepGates, garrisonUnit, repairGate, captureTerritory, selectedStructure } from '../src/game/structures';
import { startStructureUpgrade, stepEconomy, stepTerritory, resourceIncome } from '../src/game/economy';
import { damageUnit, kill, stepCombat, gatherArmy } from '../src/game/combat';
import { Input } from '../src/view/input';
const point = (site: number, side: number, lateral = 0) => {
  const c = gatePosition(site, MAP), b = MAP.territories[site].base, n = Math.hypot(b.x, b.z);
  return { x: c.x + b.x / n * side + b.z / n * lateral, z: c.z + b.z / n * side - b.x / n * lateral };
};
test('gate modes belong to their owner only, stop both directions through the opening, keep the walls beside it closed and reopen passage', () => {
  const w = createWorld(), p = w.players[0], gold = p.gold;
  assert.equal(setGateMode(w, 1, 'locked'), false); assert.equal(p.gold, gold);
  assert.equal(setGateMode(w, 0, 'locked'), true); assert.equal(p.gold, gold, 'a gate mode costs nothing');
  for (const lateral of [-11, 0, 11]) for (const side of [-1, 1]) {
    const a = point(0, side * 5, lateral), b = point(0, -side * 5, lateral), before = { ...a };
    // The gate itself seals the opening; the wall beside it is solid ground (gate-walls.test.ts), so a unit there stays on its side.
    assert.equal(blockingGate(w, a, b)?.id, lateral === 0 ? w.gates[0].id : undefined); assert.equal(gateInTheWay(w, a, b)?.id, w.gates[0].id);
    moveWithGates(w, a, b, 100);
    if (lateral === 0) assert.deepEqual(a, before); else assert.ok(gateSide(0, a, MAP) * gateSide(0, before, MAP) > 0, 'a unit crossed the wall');
  }
  p.gold = 0; assert.equal(setGateMode(w, 0, 'heldOpen'), true); assert.equal(p.gold, 0);
  const a = point(0, 5), b = point(0, -5); moveWithGates(w, a, b, 100); assert.ok(gateSide(0, a, MAP) < 0);
});
test('closed enemy gate absorbs keep attack orders, blocks damage through it and can be breached', () => {
  const w = createWorld(), h = w.units.find(u => u.team === 0 && u.kind === 'hero')!, base = w.units.find(u => u.team === 1 && u.kind === 'base')!, gate = w.units.find(u => u.id === w.gates[1].id)!;
  w.units = [h, base, gate]; Object.assign(h, point(1, -10)); h.goal = { ...h }; const hp = base.hp;
  damageUnit(w, base, h, 1000); assert.equal(base.hp, hp);
  command(w, new Set([h.id]), 'attack', base, base.id); for (let i = 0; i < 120; i++) stepCombat(w, .05);
  assert.equal(base.hp, hp); assert.ok(gate.hp < w.balance.stats.gate.hp); assert.ok(gateSide(1, h, MAP) <= 0);
  damageUnit(w, gate, h, 20000); assert.equal(gate.hp, 0); assert.equal(w.gates[1].open, true);
  command(w, new Set([h.id]), 'move', MAP.territories[1].base); for (let i = 0; i < 100; i++) stepCombat(w, .05);
  assert.ok(gateSide(1, h, MAP) > 5);
});
test('tower construction is paid once, allows only eligible nearby occupants (not the hero) and excludes them from escorts', () => {
  const w = createWorld(), p = w.players[0]; Object.assign(p, { gold: 4000, wood: 1000, ore: 1000 });
  assert.equal(buildTower(w, 1), false); assert.equal(buildTower(w, 0), true); assert.equal(p.gold, 4000 - w.balance.gates.tower.gold); assert.equal(buildTower(w, 0), false);
  stepGates(w, 29); assert.equal(w.gates[0].tower, false); stepGates(w, 1.1); assert.equal(w.gates[0].tower, true);
  const pos = point(0, 3), h = w.units.find(u => u.team === 0 && u.kind === 'hero')!; Object.assign(h, pos);
  const a = spawn(w, 0, 'archer', pos), m = spawn(w, 0, 'musketeer', pos), extra = spawn(w, 0, 'archer', pos), footman = spawn(w, 0, 'footman', pos);
  assert.equal(garrisonUnit(w, 0, footman.id), false); assert.equal(garrisonUnit(w, 0, a.id), true); assert.equal(garrisonUnit(w, 0, m.id), true); assert.equal(garrisonUnit(w, 0, h.id), false, 'the hero is melee-only and no longer mans a tower'); assert.equal(garrisonUnit(w, 0, extra.id), true); assert.equal(garrisonUnit(w, 0, spawn(w, 0, 'archer', pos).id), false, 'a fourth is over capacity');
  gatherArmy(w); assert.equal(a.garrison, w.gates[0].id);
  command(w, new Set([a.id]), 'move', { x: 0, z: 0 }); assert.equal(a.garrison, undefined); assert.equal(w.gates[0].garrison.length, 2);
});
test('tower range, damage and protection work in combat; losing a gate dismounts survivors', () => {
  const w = createWorld(); w.gates[0].tower = true; w.gates[0].mode = 'locked'; w.gates[0].open = false;
  const a = spawn(w, 0, 'archer', point(0, 3)), enemy = spawn(w, 1, 'footman', point(0, -14)); enemy.attackTimer = 100;
  assert.equal(garrisonUnit(w, 0, a.id), true); const hp = enemy.hp; const gate = w.units.find(u => u.id === w.gates[0].id)!;
  w.units = [a, enemy, gate]; stepCombat(w, .05); stepCombat(w, .5); assert.ok(Math.abs(hp - enemy.hp - w.balance.stats.archer.damage * w.balance.gates.damageBonus * 1.3) < .001);
  const before = a.hp; damageUnit(w, a, enemy, 100); assert.ok(Math.abs(before - a.hp - 65) < .001);
  kill(w, gate, enemy); assert.equal(a.garrison, undefined); assert.equal(w.gates[0].garrison.length, 0); assert.equal(w.gates[0].tower, false); assert.ok(a.hp > 0);
});
test('destroying a keep transfers its ruined sites and allows paid local construction without altering the home base', () => {
  const w = createWorld(), p = w.players[0], h = w.units.find(u => u.team === 0 && u.kind === 'hero')!, base = w.units.find(u => u.team === 1 && u.kind === 'base')!;
  Object.assign(p, { gold: 3000, wood: 1000, ore: 1000 }); assert.equal(startStructureUpgrade(w, 0, w.structures.find(s => s.site === 1 && s.structure === 'goldmine')!.id), false);
  kill(w, base, h); stepCombat(w, 0); const t = w.territories[1]; assert.equal(t.owner, 0); assert.equal(t.kind, 'captured'); assert.equal(w.winner, null);
  assert.equal(w.units.some(unit => unit.id === base.id), false); assert.equal(selectedStructure(w, new Set(), 1)?.site, 1); assert.equal(w.structures.filter(s => s.site === 1 && s.team === 0).length, 5);
  const homeMine = w.structures.find(s => s.site === 0 && s.structure === 'goldmine')!, before = p.gold;
  const capturedMine = w.structures.find(s => s.site === 1 && s.structure === 'goldmine')!;
  assert.equal(startStructureUpgrade(w, 0, capturedMine.id), true); assert.equal(p.gold, before - w.balance.territoryRules.captured.structureUpgrades.goldmine[1].cost.gold);
  assert.equal(startStructureUpgrade(w, 0, w.structures.find(s => s.site === 1 && s.structure === 'forest')!.id), false);
  stepTerritory(w, 1, 19); assert.equal(capturedMine.level, 0); stepTerritory(w, 1, 1.1); assert.equal(capturedMine.level, 1); assert.equal(homeMine.level, 1);
  assert.deepEqual(resourceIncome(w, p), { gold: 8, wood: 0, ore: 0 });
  const gold = p.gold; stepTerritory(w, 1, 5); assert.equal(p.gold, gold + 20); assert.equal(homeMine.level, 1);
  assert.equal(capturedMine.level, 1);
  assert.equal(startStructureUpgrade(w, 0, capturedMine.id), false); assert.equal(startStructureUpgrade(w, 0, w.structures.find(s => s.site === 2 && s.structure === 'quarry')!.id), false);
  assert.equal(repairGate(w, 1), true); assert.equal(w.units.find(u => u.id === w.gates[1].id)!.team, 0);
  const gateHP = w.units.find(u => u.id === w.gates[1].id)!.hp; p.tier = 4; refreshStats(w, 0); assert.equal(w.units.find(u => u.id === w.gates[1].id)!.hp, gateHP);
});
test('selecting a captured Territory targets its ruined Keep site and opens the territory card context', () => {
  const w = createWorld(), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  kill(w, w.units.find(u => u.team === 1 && u.kind === 'base')!, hero);
  const centers: { x: number; z: number }[] = [];
  const input = Object.create(Input.prototype) as Input;
  Object.assign(input, {
    w, selected: new Set<number>(), regiments: new Set<number>(), activeRegiment: null, selectionView: 'selection',
    view: { canvas: { parentElement: { classList: { toggle() {} } } }, setZoom() {}, center(point: { x: number; z: number }) { centers.push(point); } },
    onChange() {},
  });
  input.selectTerritory(1);
  assert.equal(input.selectedTerritorySite, 1);
  assert.deepEqual(centers.at(-1), MAP.territories[1].base);
  assert.deepEqual(input.card().map(slot => slot.label), ['Build Barracks', 'Build Gold Mine', 'Build Forest', 'Build Quarry', 'Territory']);
});
test('captured barracks spawns paid local waves to its own regiment while respecting reserves and shared cap', () => {
  const w = createWorld(), p = w.players[0], h = w.units.find(u => u.team === 0 && u.kind === 'hero')!; kill(w, w.units.find(u => u.team === 1 && u.kind === 'base')!, h);
  Object.assign(p, { gold: 3000, wood: 1000, ore: 1000 }); const barracks = w.structures.find(s => s.site === 1 && s.structure === 'barracks')!; assert.equal(startStructureUpgrade(w, 0, barracks.id), true); stepTerritory(w, 1, 25.1);
  const t = w.territories[1]; t.regiment = 8; p.gold = 90; barracks.spawnTimer = 0; const before = w.units.filter(u => u.team === 0 && isTroopDefinition(u.kind)).length;
  stepTerritory(w, 1, .05); const local = w.units.filter(u => u.team === 0 && u.regiment === 8 && isTroopDefinition(u.kind)); assert.equal(local.length, 2); assert.ok(local.every(u => Math.hypot(u.x - MAP.territories[1].base.x, u.z - MAP.territories[1].base.z) < 65)); assert.equal(p.gold, 58);
  barracks.spawnTimer = 0; p.gold = 60; stepTerritory(w, 1, .05); assert.equal(w.units.filter(u => u.team === 0 && isTroopDefinition(u.kind)).length, before + 2);
  for (let i = before + 2; i < w.balance.rules.armyCap; i++) spawn(w, 0, 'footman', MAP.territories[0].base); p.gold = 1000; barracks.spawnTimer = 0; stepTerritory(w, 1, .05); assert.equal(w.units.filter(u => u.team === 0 && isTroopDefinition(u.kind)).length, w.balance.rules.armyCap);
  p.production.interval = 0; barracks.spawnTimer = 0; stepTerritory(w, 1, 25); assert.equal(barracks.spawnTimer, 0);
});

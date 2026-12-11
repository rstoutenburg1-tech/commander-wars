import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, defaultSettings, commandCard } from '../src/game/core';
import { cloneMap, MAPS, registerMap } from '../src/game/maps';
import { selectedStructure, STRUCTURES } from '../src/game/structures';
import { isStructureUnit, registerUnitDefinition, unitDefinition, unitDefinitions } from '../src/game/units';
import { startStructureUpgrade, resourceIncome, stepEconomy } from '../src/game/economy';
import { structureHudState } from '../src/ui/structure-display';

test('building collision footprints live in the correct definition registries', () => {
  for (const [id, definition] of Object.entries(STRUCTURES)) {
    assert.ok(definition.footprint.halfWidth > 0 && definition.footprint.halfDepth > 0, `${id} Structure footprint is positive`);
  }
  const keep = unitDefinition('base') as { category: string; footprint?: { halfWidth: number; halfDepth: number } };
  assert.equal(keep.category, 'structure-unit');
  assert.ok(keep.footprint, 'the Keep Unit, not STRUCTURES, owns its footprint');
  assert.ok(keep.footprint.halfWidth >= 4.5 && keep.footprint.halfDepth >= 5);
  for (const definition of unitDefinitions().filter(entry => entry.category === 'structure-unit' && entry.model.type !== 'gate')) {
    assert.ok(definition.footprint && definition.footprint.halfWidth > 0 && definition.footprint.halfDepth > 0, `${definition.id} building Unit footprint is positive`);
  }
  const unregister = registerUnitDefinition({ ...unitDefinition('base'), id: 'test-building-unit', flags: { ...unitDefinition('base').flags, keep: false } });
  try { assert.equal(isStructureUnit('test-building-unit'), true, 'building behavior follows the Unit category'); }
  finally { unregister(); }
  assert.equal(unitDefinition('gate').footprint, undefined, 'Gate clearance stays governed by the gate crossing rule');
});

test('one additional map Structure Site can be built, upgraded, shown in the HUD and counted in income', t => {
  const map = cloneMap(MAPS.default);
  map.territories[0].structures.push({ structure: 'forest', x: -104, z: 104 });
  const unregister = registerMap('second-home-forest-fixture', map); t.after(unregister);
  const settings = defaultSettings(); settings.map = 'second-home-forest-fixture';
  const w = createWorld(settings), p = w.players[0];
  const forests = w.structures.filter(s => s.site === 0 && s.structure === 'forest');
  assert.equal(forests.length, 2);
  const second = forests[1];
  assert.equal(selectedStructure(w, new Set([second.id]))?.id, second.id);
  p.tier = 2; p.gold = 1000; p.wood = 1000; p.ore = 1000;
  const card = commandCard(w, 0, { ids: new Set([second.id]) });
  assert.equal(card[0].label, 'Develop Forest');
  assert.equal(structureHudState(w, second).title, 'Forest · Undeveloped site');
  assert.equal(structureHudState(w, second).stats, '0 wood per second');
  assert.equal(startStructureUpgrade(w, 0, second.id), true);
  stepEconomy(w, 15.1);
  assert.equal(second.level, 1);
  assert.equal(structureHudState(w, second).title, 'Forest · Level 1');
  assert.equal(structureHudState(w, second).stats, '1.2 wood per second');
  assert.equal(commandCard(w, 0, { ids: new Set([second.id]) })[0].label, 'Upgrade Forest');
  assert.equal(startStructureUpgrade(w, 0, second.id), true);
  stepEconomy(w, 15.1);
  assert.equal(second.level, 2);
  assert.equal(structureHudState(w, second).stats, '2 wood per second');
  assert.deepEqual(resourceIncome(w, p), { gold: 4, wood: 2, ore: 0 });
});

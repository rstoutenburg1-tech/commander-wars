import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ATMOSPHERE, MAPS, mapAtmosphere, mapTerritory, registerMap } from '../src/game/maps';
import { defaultSettings, projectWalkableOnMap, walkableOnMap, walkable, createWorld, spawn, command, step } from '../src/game/core';
import { SnapshotDecoder, worldSnapshot } from '../src/network/delta';
import { navigationFixtureMap } from './fixtures/navigation-map';

test('default Map and derived battlefield positions match the metre-scale values', () => {
  const map = MAPS.default;
  const world = createWorld();
  const teams = [0, 1, 2, 3];
  assert.deepEqual({
    size: map.size,
    arena: map.arena,
    lanes: map.lanes,
    gates: map.gates,
    territories: map.territories.map(({ site, base, regimentAnchor, heroSpawn, troopSpawn, startingTroops, productionSpawns, debugSpawns, rally, retreat, facingDegrees, wallSides, flagPositions, structures }) => ({
      site, base, regimentAnchor, heroSpawn, troopSpawn, startingTroops, productionSpawns, debugSpawns, rally, retreat, facingDegrees, wallSides, flagPositions,
      structures: structures.map(({ structure, x, z, barracksSpawns }) => ({ structure, x, z, ...(barracksSpawns ? { barracksSpawns } : {}) })),
    })),
    merchant: map.merchant, boss: map.boss, labels: map.labels, dressing: map.dressing, ravines: map.ravines, obstacles: map.obstacles,
    minimap: map.minimap, cartoon: map.cartoon,
    spawned: {
      bases: world.units.filter(unit => unit.kind === 'base').map(({ x, z }) => ({ x, z })),
      structures: world.map.territories.flatMap(({ site, base, structures }) => [
        { site, structure: 'base', x: base.x, z: base.z },
        ...world.structures.filter(s => s.site === site).map(({ structure, x, z }) => ({ site, structure, x, z })),
      ]),
      gates: world.units.filter(unit => unit.kind === 'gate').map(({ x, z }) => ({ x, z })),
      heroes: teams.map(team => { const { x, z } = world.units.find(unit => unit.team === team && unit.kind === 'hero')!; return { x, z }; }),
      footmen: teams.map(team => world.units.filter(unit => unit.team === team && unit.kind === 'footman').map(({ x, z }) => ({ x, z }))),
      anchors: world.regiments.filter(regiment => regiment.index === 0).map(({ anchor, facing }) => ({ anchor, facing })),
      boss: world.units.filter(unit => unit.kind === 'boss').map(({ x, z }) => ({ x, z })),
    },
  }, {
    size: { half: 312.5 }, arena: { x: 0, z: 0, half: 125 },
    lanes: [
      { territory: 0, from: { x: -240, z: 240 }, to: { x: 0, z: 0 }, width: 60 },
      { territory: 1, from: { x: -240, z: -240 }, to: { x: 0, z: 0 }, width: 60 },
      { territory: 2, from: { x: 240, z: -240 }, to: { x: 0, z: 0 }, width: 60 },
      { territory: 3, from: { x: 240, z: 240 }, to: { x: 0, z: 0 }, width: 60 },
    ],
    gates: [
      { territory: 0, x: -153.6, z: 153.6, facingDegrees: -45 },
      { territory: 1, x: -153.6, z: -153.6, facingDegrees: -135 },
      { territory: 2, x: 153.6, z: -153.6, facingDegrees: 135 },
      { territory: 3, x: 153.6, z: 153.6, facingDegrees: 45 },
    ],
    territories: [
      { site: 0, base: { x: -240, z: 240, half: 65 }, regimentAnchor: { x: -196.8, z: 196.8 }, heroSpawn: { x: -220.8, z: 220.8 }, troopSpawn: { x: -196.8, z: 196.8 },
        startingTroops: [{ x: -199.3, z: 196.8 }, { x: -197.6, z: 196.8 }, { x: -195.9, z: 196.8 }, { x: -194.2, z: 196.8 }, { x: -199.3, z: 198.5 }, { x: -197.6, z: 198.5 }, { x: -195.9, z: 198.5 }, { x: -194.2, z: 198.5 }],
        productionSpawns: [{ x: -200.4, z: 196.8 }, { x: -198.6, z: 196.8 }, { x: -196.8, z: 196.8 }, { x: -195, z: 196.8 }, { x: -193.2, z: 196.8 }, { x: -200.4, z: 198.6 }, { x: -198.6, z: 198.6 }, { x: -196.8, z: 198.6 }, { x: -195, z: 198.6 }, { x: -193.2, z: 198.6 }],
        debugSpawns: [{ x: -196.8, z: 196.8 }, { x: -194.8, z: 196.8 }, { x: -192.8, z: 196.8 }, { x: -190.8, z: 196.8 }], rally: { x: -192, z: 192 }, retreat: { x: -204, z: 204 }, facingDegrees: 135, wallSides: { x: -1, z: 1 }, flagPositions: [{ x: -287.5, z: 292.5 }, { x: -192.5, z: 292.5 }],
        structures: [{ structure: 'barracks', x: -202.5, z: 240, barracksSpawns: [{ x: -202.5, z: 255 }, { x: -200.7, z: 255 }, { x: -198.9, z: 255 }, { x: -197.1, z: 255 }] }, { structure: 'crafting', x: -240, z: 202.5 }, { structure: 'goldmine', x: -147, z: 228 }, { structure: 'forest', x: -268, z: 135 }, { structure: 'quarry', x: -135, z: 268 }] },
      { site: 1, base: { x: -240, z: -240, half: 65 }, regimentAnchor: { x: -196.8, z: -196.8 }, heroSpawn: { x: -220.8, z: -220.8 }, troopSpawn: { x: -196.8, z: -196.8 },
        startingTroops: [{ x: -199.3, z: -196.8 }, { x: -197.6, z: -196.8 }, { x: -195.9, z: -196.8 }, { x: -194.2, z: -196.8 }, { x: -199.3, z: -195.1 }, { x: -197.6, z: -195.1 }, { x: -195.9, z: -195.1 }, { x: -194.2, z: -195.1 }],
        productionSpawns: [{ x: -200.4, z: -196.8 }, { x: -198.6, z: -196.8 }, { x: -196.8, z: -196.8 }, { x: -195, z: -196.8 }, { x: -193.2, z: -196.8 }, { x: -200.4, z: -195 }, { x: -198.6, z: -195 }, { x: -196.8, z: -195 }, { x: -195, z: -195 }, { x: -193.2, z: -195 }],
        debugSpawns: [{ x: -196.8, z: -196.8 }, { x: -194.8, z: -196.8 }, { x: -192.8, z: -196.8 }, { x: -190.8, z: -196.8 }], rally: { x: -192, z: -192 }, retreat: { x: -204, z: -204 }, facingDegrees: 45, wallSides: { x: -1, z: -1 }, flagPositions: [{ x: -287.5, z: -292.5 }, { x: -192.5, z: -292.5 }],
        structures: [{ structure: 'barracks', x: -202.5, z: -240, barracksSpawns: [{ x: -202.5, z: -225 }, { x: -200.7, z: -225 }, { x: -198.9, z: -225 }, { x: -197.1, z: -225 }] }, { structure: 'crafting', x: -240, z: -202.5 }, { structure: 'goldmine', x: -147, z: -228 }, { structure: 'forest', x: -268, z: -135 }, { structure: 'quarry', x: -135, z: -268 }] },
      { site: 2, base: { x: 240, z: -240, half: 65 }, regimentAnchor: { x: 196.8, z: -196.8 }, heroSpawn: { x: 220.8, z: -220.8 }, troopSpawn: { x: 196.8, z: -196.8 },
        startingTroops: [{ x: 194.3, z: -196.8 }, { x: 196, z: -196.8 }, { x: 197.7, z: -196.8 }, { x: 199.4, z: -196.8 }, { x: 194.3, z: -195.1 }, { x: 196, z: -195.1 }, { x: 197.7, z: -195.1 }, { x: 199.4, z: -195.1 }],
        productionSpawns: [{ x: 193.2, z: -196.8 }, { x: 195, z: -196.8 }, { x: 196.8, z: -196.8 }, { x: 198.6, z: -196.8 }, { x: 200.4, z: -196.8 }, { x: 193.2, z: -195 }, { x: 195, z: -195 }, { x: 196.8, z: -195 }, { x: 198.6, z: -195 }, { x: 200.4, z: -195 }],
        debugSpawns: [{ x: 196.8, z: -196.8 }, { x: 198.8, z: -196.8 }, { x: 200.8, z: -196.8 }, { x: 202.8, z: -196.8 }], rally: { x: 192, z: -192 }, retreat: { x: 204, z: -204 }, facingDegrees: -45, wallSides: { x: 1, z: -1 }, flagPositions: [{ x: 192.5, z: -292.5 }, { x: 287.5, z: -292.5 }],
        structures: [{ structure: 'barracks', x: 202.5, z: -240, barracksSpawns: [{ x: 202.5, z: -225 }, { x: 204.3, z: -225 }, { x: 206.1, z: -225 }, { x: 207.9, z: -225 }] }, { structure: 'crafting', x: 240, z: -202.5 }, { structure: 'goldmine', x: 147, z: -228 }, { structure: 'forest', x: 268, z: -135 }, { structure: 'quarry', x: 135, z: -268 }] },
      { site: 3, base: { x: 240, z: 240, half: 65 }, regimentAnchor: { x: 196.8, z: 196.8 }, heroSpawn: { x: 220.8, z: 220.8 }, troopSpawn: { x: 196.8, z: 196.8 },
        startingTroops: [{ x: 194.3, z: 196.8 }, { x: 196, z: 196.8 }, { x: 197.7, z: 196.8 }, { x: 199.4, z: 196.8 }, { x: 194.3, z: 198.5 }, { x: 196, z: 198.5 }, { x: 197.7, z: 198.5 }, { x: 199.4, z: 198.5 }],
        productionSpawns: [{ x: 193.2, z: 196.8 }, { x: 195, z: 196.8 }, { x: 196.8, z: 196.8 }, { x: 198.6, z: 196.8 }, { x: 200.4, z: 196.8 }, { x: 193.2, z: 198.6 }, { x: 195, z: 198.6 }, { x: 196.8, z: 198.6 }, { x: 198.6, z: 198.6 }, { x: 200.4, z: 198.6 }],
        debugSpawns: [{ x: 196.8, z: 196.8 }, { x: 198.8, z: 196.8 }, { x: 200.8, z: 196.8 }, { x: 202.8, z: 196.8 }], rally: { x: 192, z: 192 }, retreat: { x: 204, z: 204 }, facingDegrees: -135, wallSides: { x: 1, z: 1 }, flagPositions: [{ x: 192.5, z: 292.5 }, { x: 287.5, z: 292.5 }],
        structures: [{ structure: 'barracks', x: 202.5, z: 240, barracksSpawns: [{ x: 202.5, z: 255 }, { x: 204.3, z: 255 }, { x: 206.1, z: 255 }, { x: 207.9, z: 255 }] }, { structure: 'crafting', x: 240, z: 202.5 }, { structure: 'goldmine', x: 147, z: 228 }, { structure: 'forest', x: 268, z: 135 }, { structure: 'quarry', x: 135, z: 268 }] },
    ],
    merchant: { x: -85, z: -30, radius: 25 }, boss: { x: 0, z: 0, radius: 50 },
    labels: { merchant: { x: -85, z: -13 }, boss: { x: 0, z: 57.5 }, villages: [{ x: -240, z: 267.5 }, { x: -240, z: -212.5 }, { x: 240, z: -212.5 }, { x: 240, z: 267.5 }] },
    dressing: [{ x: -280, z: 280 }, { x: -280, z: -280 }, { x: 280, z: -280 }, { x: 280, z: 280 }, { x: -137.5, z: 137.5 }, { x: -137.5, z: -137.5 }, { x: 137.5, z: -137.5 }, { x: 137.5, z: 137.5 }, { x: -105, z: 87.5 }, { x: 105, z: 87.5 }, { x: -105, z: -87.5 }, { x: 105, z: -87.5 }], ravines: [], obstacles: [],
    minimap: { arena: { x: -125, z: -125, width: 125, height: 125 }, territoryRects: [{ territory: 0, xOffset: -65, zOffset: -65, width: 65, height: 65 }, { territory: 1, xOffset: -65, zOffset: -65, width: 65, height: 65 }, { territory: 2, xOffset: -65, zOffset: -65, width: 65, height: 65 }, { territory: 3, xOffset: -65, zOffset: -65, width: 65, height: 65 }], lanes: [{ from: { x: 20, z: 20 }, to: { x: 140, z: 140 } }, { from: { x: 140, z: 20 }, to: { x: 20, z: 140 } }], laneWidth: 7, capturedTerritoryHalf: 15 },
    cartoon: { nearLaneMargin: 42.5 / Math.SQRT2, tuftLaneMargin: 17.5 / Math.SQRT2 },
    spawned: {
      bases: [{ x: -240, z: 240 }, { x: -240, z: -240 }, { x: 240, z: -240 }, { x: 240, z: 240 }],
      structures: [
        { site: 0, structure: 'base', x: -240, z: 240 }, { site: 0, structure: 'barracks', x: -202.5, z: 240 }, { site: 0, structure: 'crafting', x: -240, z: 202.5 }, { site: 0, structure: 'goldmine', x: -147, z: 228 }, { site: 0, structure: 'forest', x: -268, z: 135 }, { site: 0, structure: 'quarry', x: -135, z: 268 },
        { site: 1, structure: 'base', x: -240, z: -240 }, { site: 1, structure: 'barracks', x: -202.5, z: -240 }, { site: 1, structure: 'crafting', x: -240, z: -202.5 }, { site: 1, structure: 'goldmine', x: -147, z: -228 }, { site: 1, structure: 'forest', x: -268, z: -135 }, { site: 1, structure: 'quarry', x: -135, z: -268 },
        { site: 2, structure: 'base', x: 240, z: -240 }, { site: 2, structure: 'barracks', x: 202.5, z: -240 }, { site: 2, structure: 'crafting', x: 240, z: -202.5 }, { site: 2, structure: 'goldmine', x: 147, z: -228 }, { site: 2, structure: 'forest', x: 268, z: -135 }, { site: 2, structure: 'quarry', x: 135, z: -268 },
        { site: 3, structure: 'base', x: 240, z: 240 }, { site: 3, structure: 'barracks', x: 202.5, z: 240 }, { site: 3, structure: 'crafting', x: 240, z: 202.5 }, { site: 3, structure: 'goldmine', x: 147, z: 228 }, { site: 3, structure: 'forest', x: 268, z: 135 }, { site: 3, structure: 'quarry', x: 135, z: 268 },
      ],
      gates: [{ x: -153.6, z: 153.6 }, { x: -153.6, z: -153.6 }, { x: 153.6, z: -153.6 }, { x: 153.6, z: 153.6 }],
      heroes: [{ x: -220.8, z: 220.8 }, { x: -220.8, z: -220.8 }, { x: 220.8, z: -220.8 }, { x: 220.8, z: 220.8 }],
      footmen: [
        [{ x: -199.3, z: 196.8 }, { x: -197.6, z: 196.8 }, { x: -195.9, z: 196.8 }, { x: -194.2, z: 196.8 }],
        [{ x: -199.3, z: -196.8 }, { x: -197.6, z: -196.8 }, { x: -195.9, z: -196.8 }, { x: -194.2, z: -196.8 }],
        [{ x: 194.3, z: -196.8 }, { x: 196, z: -196.8 }, { x: 197.7, z: -196.8 }, { x: 199.4, z: -196.8 }],
        [{ x: 194.3, z: 196.8 }, { x: 196, z: 196.8 }, { x: 197.7, z: 196.8 }, { x: 199.4, z: 196.8 }],
      ],
      anchors: [{ anchor: { x: -196.75, z: 196.8 }, facing: 0 * Math.PI / 180 }, { anchor: { x: -196.75, z: -196.8 }, facing: 45 * Math.PI / 180 }, { anchor: { x: 196.85, z: -196.8 }, facing: -45 * Math.PI / 180 }, { anchor: { x: 196.85, z: 196.8 }, facing: -135 * Math.PI / 180 }],
      boss: [{ x: 0, z: 0 }],
    },
  });
  assert.deepEqual(map.territories.map(territory => territory.base), [{ x: -240, z: 240, half: 65 }, { x: -240, z: -240, half: 65 }, { x: 240, z: -240, half: 65 }, { x: 240, z: 240, half: 65 }]);
  assert.equal(map.territories[0].structures.some(site => site.structure === 'base'), false, 'the Keep coordinate remains separate from the five Structure Sites');
  const projected = projectWalkableOnMap({ x: -172.5, z: 307.5 }, map);
  // The corner itself is under its wall tower (#216): the nearest ground is on the edge, clear of the tower.
  assert.ok(Math.abs(projected.x + 175.18) < 0.01 && Math.abs(projected.z - 302.09) < 0.01, 'projection follows the continuous base edge');
});

test('a selected fixture Map controls spawning and lane movement during simulation', () => {
  const fixture = navigationFixtureMap();
  const fixtureOnly = { x: 220, z: -42.5 };
  assert.equal(walkableOnMap(fixtureOnly, fixture), true);
  assert.equal(walkableOnMap(fixtureOnly, MAPS.default), false);
  const unregister = registerMap('fixture', fixture);
  try {
    assert.equal(Object.isFrozen(MAPS.fixture), true);
    assert.equal(Object.isFrozen(MAPS.fixture.territories[0].base), true);
    const settings = { ...defaultSettings(), map: 'fixture' };
    const world = createWorld(settings);
    assert.notEqual(world.map, fixture, 'world owns a deep clone of the registered entry');
    assert.notEqual(world.map.territories, fixture.territories, 'nested Map data is cloned too');
    assert.equal(Object.isFrozen(world.map), false, 'the match owns its mutable clone');
    const snapshot = worldSnapshot(world);
    assert.equal('map' in snapshot, false);
    assert.equal(snapshot.settings?.map, 'fixture');
    assert.deepEqual(new SnapshotDecoder().full(snapshot).map, fixture);
    const fixtureTerritory = mapTerritory(fixture, 0);
    const spawnedBase = world.units.find(unit => unit.team === 0 && unit.kind === 'base')!;
    const hero = world.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
    const footmen = world.units.filter(unit => unit.team === 0 && unit.kind === 'footman');
    assert.deepEqual({ x: spawnedBase.x, z: spawnedBase.z }, { x: fixtureTerritory.base.x, z: fixtureTerritory.base.z });
    assert.deepEqual({ x: hero.x, z: hero.z }, fixtureTerritory.heroSpawn);
    assert.deepEqual(footmen.map(({ x, z }) => ({ x, z })), fixtureTerritory.startingTroops.slice(0, world.balance.rules.startingFootmen));
    assert.deepEqual(fixtureTerritory.regimentAnchor, { x: -356.8, z: 356.8 });
    assert.ok(footmen.every(unit => walkable(unit, world.map, world.structures, world.units)));

    world.aiEnabled = false;
    world.players.forEach(player => { player.production.interval = 0; });
    world.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
    const traveler = spawn(world, 0, 'footman', fixtureTerritory.troopSpawn);
    const target = { x: fixture.lanes[0].from.x + (fixture.arena.x - fixture.lanes[0].from.x) * 0.15, z: fixture.lanes[0].from.z + (fixture.arena.z - fixture.lanes[0].from.z) * 0.15 };
    command(world, new Set([traveler.id]), 'move', target);
    for (let i = 0; i < 1200 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.75; i++) step(world, 0.05);
    assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) <= 0.75, 'unit arrives at its fixture lane point through step');
    assert.equal(walkable(target, world.map, world.structures, world.units), true);
  } finally {
    unregister();
  }
});

test('server-side MatchSettings rejects an unknown Map name', () => {
  assert.throws(() => createWorld({ ...defaultSettings(), map: 'missing-map' }), /Unknown match Map/);
});

test('Atmosphere is plain data with a default, and never affects the simulation', () => {
  assert.deepEqual(mapAtmosphere(MAPS.default), { biome: 'temperate', timeOfDay: 'dusk', weather: 'fog' });
  const { atmosphere: _omitted, ...bare } = structuredClone(MAPS.default);
  assert.deepEqual(mapAtmosphere(bare), DEFAULT_ATMOSPHERE);
  assert.deepEqual(JSON.parse(JSON.stringify(mapAtmosphere(MAPS.default))), mapAtmosphere(MAPS.default));

  const calm = { ...structuredClone(MAPS.default), atmosphere: { biome: 'arid', timeOfDay: 'day', weather: 'clear' } } as const;
  const storm = { ...structuredClone(MAPS.default), atmosphere: { biome: 'snow', timeOfDay: 'night', weather: 'rain' } } as const;
  const offA = registerMap('atmo-calm', calm);
  const offB = registerMap('atmo-storm', storm);
  try {
    const run = (map: string) => {
      const world = createWorld({ ...defaultSettings(), map });
      for (let i = 0; i < 400; i++) step(world, 0.05);
      return world;
    };
    const a = run('atmo-calm'), b = run('atmo-storm');
    assert.notDeepEqual(mapAtmosphere(a.map), mapAtmosphere(b.map));
    assert.deepEqual(new SnapshotDecoder().full(worldSnapshot(b)).map.atmosphere, storm.atmosphere, 'client resolves the Atmosphere from the registry by Map name');
    const strip = (world: typeof a) => { const snap = JSON.parse(JSON.stringify(worldSnapshot(world))); delete snap.settings.map; return snap; };
    assert.ok(a.units.length > 0 && a.time > 0);
    assert.deepEqual(strip(a), strip(b));
  } finally { offA(); offB(); }
});

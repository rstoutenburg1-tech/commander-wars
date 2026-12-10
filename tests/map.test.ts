import assert from 'node:assert/strict';
import test from 'node:test';
import { cloneMap, MAPS, mapTerritory, registerMap } from '../src/game/maps';
import { defaultSettings } from '../src/game/match';
import { navigationWaypoints, projectWalkable, walkable } from '../src/game/navigation';
import { createWorld, spawn } from '../src/game/world';
import { command } from '../src/game/commands';
import { step } from '../src/game/simulation';
import { SnapshotDecoder, worldSnapshot } from '../src/network/delta';

test('default Map and derived battlefield positions match the original values', () => {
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
    navigation: navigationWaypoints(map),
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
    size: { half: 125 }, arena: { x: 0, z: 0, half: 50 },
    lanes: [
      { territory: 0, from: { x: -96, z: 96 }, to: { x: 0, z: 0 }, width: 24, waypoints: [{ x: -81.6, z: 81.6 }, { x: -43.2, z: 43.2 }] },
      { territory: 1, from: { x: -96, z: -96 }, to: { x: 0, z: 0 }, width: 24, waypoints: [{ x: -81.6, z: -81.6 }, { x: -43.2, z: -43.2 }] },
      { territory: 2, from: { x: 96, z: -96 }, to: { x: 0, z: 0 }, width: 24, waypoints: [{ x: 81.6, z: -81.6 }, { x: 43.2, z: -43.2 }] },
      { territory: 3, from: { x: 96, z: 96 }, to: { x: 0, z: 0 }, width: 24, waypoints: [{ x: 81.6, z: 81.6 }, { x: 43.2, z: 43.2 }] },
    ],
    gates: [
      { territory: 0, x: -61.44, z: 61.44, facingDegrees: -45 }, { territory: 1, x: -61.44, z: -61.44, facingDegrees: -135 },
      { territory: 2, x: 61.44, z: -61.44, facingDegrees: 135 }, { territory: 3, x: 61.44, z: 61.44, facingDegrees: 45 },
    ],
    territories: [
      { site: 0, base: { x: -96, z: 96, half: 26 }, regimentAnchor: { x: -78.72, z: 78.72 }, heroSpawn: { x: -88.32, z: 88.32 }, troopSpawn: { x: -78.72, z: 78.72 },
        startingTroops: [{ x: -81.22, z: 78.72 }, { x: -79.52, z: 78.72 }, { x: -77.82, z: 78.72 }, { x: -76.12, z: 78.72 }, { x: -81.22, z: 80.42 }, { x: -79.52, z: 80.42 }, { x: -77.82, z: 80.42 }, { x: -76.12, z: 80.42 }],
        productionSpawns: [{ x: -82.32, z: 78.72 }, { x: -80.52, z: 78.72 }, { x: -78.72, z: 78.72 }, { x: -76.92, z: 78.72 }, { x: -75.12, z: 78.72 }, { x: -82.32, z: 80.52 }, { x: -80.52, z: 80.52 }, { x: -78.72, z: 80.52 }, { x: -76.92, z: 80.52 }, { x: -75.12, z: 80.52 }],
        debugSpawns: [{ x: -78.72, z: 78.72 }, { x: -76.72, z: 78.72 }, { x: -74.72, z: 78.72 }, { x: -72.72, z: 78.72 }], rally: { x: -76.8, z: 76.8 }, retreat: { x: -81.6, z: 81.6 }, facingDegrees: 135, wallSides: { x: -1, z: 1 }, flagPositions: [{ x: -115, z: 117 }, { x: -77, z: 117 }],
        structures: [{ structure: 'barracks', x: -81, z: 96, barracksSpawns: [{ x: -81, z: 102 }, { x: -79.2, z: 102 }, { x: -77.4, z: 102 }, { x: -75.6, z: 102 }] }, { structure: 'crafting', x: -96, z: 81 }, { structure: 'goldmine', x: -109, z: 108 }, { structure: 'forest', x: -110, z: 83 }, { structure: 'quarry', x: -83, z: 110 }] },
      { site: 1, base: { x: -96, z: -96, half: 26 }, regimentAnchor: { x: -78.72, z: -78.72 }, heroSpawn: { x: -88.32, z: -88.32 }, troopSpawn: { x: -78.72, z: -78.72 },
        startingTroops: [{ x: -81.22, z: -78.72 }, { x: -79.52, z: -78.72 }, { x: -77.82, z: -78.72 }, { x: -76.12, z: -78.72 }, { x: -81.22, z: -77.02 }, { x: -79.52, z: -77.02 }, { x: -77.82, z: -77.02 }, { x: -76.12, z: -77.02 }],
        productionSpawns: [{ x: -82.32, z: -78.72 }, { x: -80.52, z: -78.72 }, { x: -78.72, z: -78.72 }, { x: -76.92, z: -78.72 }, { x: -75.12, z: -78.72 }, { x: -82.32, z: -76.92 }, { x: -80.52, z: -76.92 }, { x: -78.72, z: -76.92 }, { x: -76.92, z: -76.92 }, { x: -75.12, z: -76.92 }],
        debugSpawns: [{ x: -78.72, z: -78.72 }, { x: -76.72, z: -78.72 }, { x: -74.72, z: -78.72 }, { x: -72.72, z: -78.72 }], rally: { x: -76.8, z: -76.8 }, retreat: { x: -81.6, z: -81.6 }, facingDegrees: 45, wallSides: { x: -1, z: -1 }, flagPositions: [{ x: -115, z: -117 }, { x: -77, z: -117 }],
        structures: [{ structure: 'barracks', x: -81, z: -96, barracksSpawns: [{ x: -81, z: -90 }, { x: -79.2, z: -90 }, { x: -77.4, z: -90 }, { x: -75.6, z: -90 }] }, { structure: 'crafting', x: -96, z: -81 }, { structure: 'goldmine', x: -109, z: -108 }, { structure: 'forest', x: -110, z: -83 }, { structure: 'quarry', x: -83, z: -110 }] },
      { site: 2, base: { x: 96, z: -96, half: 26 }, regimentAnchor: { x: 78.72, z: -78.72 }, heroSpawn: { x: 88.32, z: -88.32 }, troopSpawn: { x: 78.72, z: -78.72 },
        startingTroops: [{ x: 76.22, z: -78.72 }, { x: 77.92, z: -78.72 }, { x: 79.62, z: -78.72 }, { x: 81.32, z: -78.72 }, { x: 76.22, z: -77.02 }, { x: 77.92, z: -77.02 }, { x: 79.62, z: -77.02 }, { x: 81.32, z: -77.02 }],
        productionSpawns: [{ x: 75.12, z: -78.72 }, { x: 76.92, z: -78.72 }, { x: 78.72, z: -78.72 }, { x: 80.52, z: -78.72 }, { x: 82.32, z: -78.72 }, { x: 75.12, z: -76.92 }, { x: 76.92, z: -76.92 }, { x: 78.72, z: -76.92 }, { x: 80.52, z: -76.92 }, { x: 82.32, z: -76.92 }],
        debugSpawns: [{ x: 78.72, z: -78.72 }, { x: 80.72, z: -78.72 }, { x: 82.72, z: -78.72 }, { x: 84.72, z: -78.72 }], rally: { x: 76.8, z: -76.8 }, retreat: { x: 81.6, z: -81.6 }, facingDegrees: -45, wallSides: { x: 1, z: -1 }, flagPositions: [{ x: 77, z: -117 }, { x: 115, z: -117 }],
        structures: [{ structure: 'barracks', x: 81, z: -96, barracksSpawns: [{ x: 81, z: -90 }, { x: 82.8, z: -90 }, { x: 84.6, z: -90 }, { x: 86.4, z: -90 }] }, { structure: 'crafting', x: 96, z: -81 }, { structure: 'goldmine', x: 109, z: -108 }, { structure: 'forest', x: 110, z: -83 }, { structure: 'quarry', x: 83, z: -110 }] },
      { site: 3, base: { x: 96, z: 96, half: 26 }, regimentAnchor: { x: 78.72, z: 78.72 }, heroSpawn: { x: 88.32, z: 88.32 }, troopSpawn: { x: 78.72, z: 78.72 },
        startingTroops: [{ x: 76.22, z: 78.72 }, { x: 77.92, z: 78.72 }, { x: 79.62, z: 78.72 }, { x: 81.32, z: 78.72 }, { x: 76.22, z: 80.42 }, { x: 77.92, z: 80.42 }, { x: 79.62, z: 80.42 }, { x: 81.32, z: 80.42 }],
        productionSpawns: [{ x: 75.12, z: 78.72 }, { x: 76.92, z: 78.72 }, { x: 78.72, z: 78.72 }, { x: 80.52, z: 78.72 }, { x: 82.32, z: 78.72 }, { x: 75.12, z: 80.52 }, { x: 76.92, z: 80.52 }, { x: 78.72, z: 80.52 }, { x: 80.52, z: 80.52 }, { x: 82.32, z: 80.52 }],
        debugSpawns: [{ x: 78.72, z: 78.72 }, { x: 80.72, z: 78.72 }, { x: 82.72, z: 78.72 }, { x: 84.72, z: 78.72 }], rally: { x: 76.8, z: 76.8 }, retreat: { x: 81.6, z: 81.6 }, facingDegrees: -135, wallSides: { x: 1, z: 1 }, flagPositions: [{ x: 77, z: 117 }, { x: 115, z: 117 }],
        structures: [{ structure: 'barracks', x: 81, z: 96, barracksSpawns: [{ x: 81, z: 102 }, { x: 82.8, z: 102 }, { x: 84.6, z: 102 }, { x: 86.4, z: 102 }] }, { structure: 'crafting', x: 96, z: 81 }, { structure: 'goldmine', x: 109, z: 108 }, { structure: 'forest', x: 110, z: 83 }, { structure: 'quarry', x: 83, z: 110 }] },
    ],
    merchant: { x: -34, z: -12, radius: 10 }, boss: { x: 0, z: 0, radius: 20 },
    labels: { merchant: { x: -34, z: -5.2 }, boss: { x: 0, z: 23 }, villages: [{ x: -96, z: 107 }, { x: -96, z: -85 }, { x: 96, z: -85 }, { x: 96, z: 107 }] },
    dressing: [{ x: -112, z: 112 }, { x: -112, z: -112 }, { x: 112, z: -112 }, { x: 112, z: 112 }, { x: -55, z: 55 }, { x: -55, z: -55 }, { x: 55, z: -55 }, { x: 55, z: 55 }, { x: -42, z: 35 }, { x: 42, z: 35 }, { x: -42, z: -35 }, { x: 42, z: -35 }], ravines: [], obstacles: [],
    minimap: { arena: { x: -50, z: -50, width: 50, height: 50 }, territoryRects: [{ territory: 0, xOffset: -26, zOffset: -26, width: 26, height: 26 }, { territory: 1, xOffset: -26, zOffset: -26, width: 26, height: 26 }, { territory: 2, xOffset: -26, zOffset: -26, width: 26, height: 26 }, { territory: 3, xOffset: -26, zOffset: -26, width: 26, height: 26 }], lanes: [{ from: { x: 20, z: 20 }, to: { x: 140, z: 140 } }, { from: { x: 140, z: 20 }, to: { x: 20, z: 140 } }], laneWidth: 7, capturedTerritoryHalf: 15 },
    cartoon: { nearLaneMargin: 17 / Math.SQRT2, tuftLaneMargin: 7 / Math.SQRT2 },
    navigation: [{ x: 0, z: 0 }, { x: -81.6, z: 81.6 }, { x: -43.2, z: 43.2 }, { x: -81.6, z: -81.6 }, { x: -43.2, z: -43.2 }, { x: 81.6, z: -81.6 }, { x: 43.2, z: -43.2 }, { x: 81.6, z: 81.6 }, { x: 43.2, z: 43.2 }],
    spawned: {
      bases: [{ x: -96, z: 96 }, { x: -96, z: -96 }, { x: 96, z: -96 }, { x: 96, z: 96 }],
      structures: [
        { site: 0, structure: 'base', x: -96, z: 96 }, { site: 0, structure: 'barracks', x: -81, z: 96 }, { site: 0, structure: 'crafting', x: -96, z: 81 }, { site: 0, structure: 'goldmine', x: -109, z: 108 }, { site: 0, structure: 'forest', x: -110, z: 83 }, { site: 0, structure: 'quarry', x: -83, z: 110 },
        { site: 1, structure: 'base', x: -96, z: -96 }, { site: 1, structure: 'barracks', x: -81, z: -96 }, { site: 1, structure: 'crafting', x: -96, z: -81 }, { site: 1, structure: 'goldmine', x: -109, z: -108 }, { site: 1, structure: 'forest', x: -110, z: -83 }, { site: 1, structure: 'quarry', x: -83, z: -110 },
        { site: 2, structure: 'base', x: 96, z: -96 }, { site: 2, structure: 'barracks', x: 81, z: -96 }, { site: 2, structure: 'crafting', x: 96, z: -81 }, { site: 2, structure: 'goldmine', x: 109, z: -108 }, { site: 2, structure: 'forest', x: 110, z: -83 }, { site: 2, structure: 'quarry', x: 83, z: -110 },
        { site: 3, structure: 'base', x: 96, z: 96 }, { site: 3, structure: 'barracks', x: 81, z: 96 }, { site: 3, structure: 'crafting', x: 96, z: 81 }, { site: 3, structure: 'goldmine', x: 109, z: 108 }, { site: 3, structure: 'forest', x: 110, z: 83 }, { site: 3, structure: 'quarry', x: 83, z: 110 },
      ],
      gates: [{ x: -61.44, z: 61.44 }, { x: -61.44, z: -61.44 }, { x: 61.44, z: -61.44 }, { x: 61.44, z: 61.44 }],
      heroes: [{ x: -88.32, z: 88.32 }, { x: -88.32, z: -88.32 }, { x: 88.32, z: -88.32 }, { x: 88.32, z: 88.32 }],
      footmen: [
        [{ x: -81.22, z: 78.72 }, { x: -79.52, z: 78.72 }, { x: -77.82, z: 78.72 }, { x: -76.12, z: 78.72 }],
        [{ x: -81.22, z: -78.72 }, { x: -79.52, z: -78.72 }, { x: -77.82, z: -78.72 }, { x: -76.12, z: -78.72 }],
        [{ x: 76.22, z: -78.72 }, { x: 77.92, z: -78.72 }, { x: 79.62, z: -78.72 }, { x: 81.32, z: -78.72 }],
        [{ x: 76.22, z: 78.72 }, { x: 77.92, z: 78.72 }, { x: 79.62, z: 78.72 }, { x: 81.32, z: 78.72 }],
      ],
      anchors: [{ anchor: { x: -78.67, z: 78.72 }, facing: 0 }, { anchor: { x: -78.67, z: -78.72 }, facing: 45 * Math.PI / 180 }, { anchor: { x: 78.77, z: -78.72 }, facing: -45 * Math.PI / 180 }, { anchor: { x: 78.77, z: 78.72 }, facing: -135 * Math.PI / 180 }],
      boss: [{ x: 0, z: 0 }],
    },
  });
  assert.deepEqual(map.territories.map(territory => territory.base), [{ x: -96, z: 96, half: 26 }, { x: -96, z: -96, half: 26 }, { x: 96, z: -96, half: 26 }, { x: 96, z: 96, half: 26 }]);
  assert.equal(map.territories[0].structures.some(site => site.structure === 'base'), false, 'the Keep coordinate remains separate from the five Structure Sites');
  assert.deepEqual(projectWalkable({ x: -69, z: 123 }, map), { x: -70.4, z: 121.6 }, 'projection chooses the nearest walkable candidate');
});

test('a selected fixture Map controls spawning and lane movement during simulation', () => {
  const fixture = cloneMap(MAPS.default);
  fixture.size.half = 220;
  fixture.arena = { x: 72, z: -17, half: 18 };
  const shifts = new Map([[0, { x: -64, z: 64 }], [1, { x: 20, z: -16 }], [2, { x: 20, z: -16 }], [3, { x: 20, z: -16 }]]);
  for (const territory of fixture.territories) {
    const shift = shifts.get(territory.site)!;
    const move = (point: { x: number; z: number }) => ({ x: point.x + shift.x, z: point.z + shift.z });
    territory.base = { ...move(territory.base), half: territory.site === 0 ? 35 : territory.base.half };
    territory.regimentAnchor = move(territory.regimentAnchor);
    territory.heroSpawn = move(territory.heroSpawn);
    territory.troopSpawn = move(territory.troopSpawn);
    territory.startingTroops = territory.startingTroops.map(move);
    territory.productionSpawns = territory.productionSpawns.map(move);
    territory.debugSpawns = territory.debugSpawns.map(move);
    territory.rally = move(territory.rally); territory.retreat = move(territory.retreat);
    territory.flagPositions = territory.flagPositions.map(move);
    territory.structures = territory.structures.map(site => ({ ...site, ...move(site), barracksSpawns: site.barracksSpawns?.map(move) }));
    const gate = fixture.gates.find(entry => entry.territory === territory.site)!;
    Object.assign(gate, move(gate));
  }
  fixture.lanes = fixture.territories.map(({ site, base }) => ({
    territory: site, from: { x: base.x, z: base.z }, to: { x: fixture.arena.x, z: fixture.arena.z }, width: 28,
    waypoints: [
      { x: base.x + (fixture.arena.x - base.x) * 0.15, z: base.z + (fixture.arena.z - base.z) * 0.15 },
      { x: base.x + (fixture.arena.x - base.x) * 0.55, z: base.z + (fixture.arena.z - base.z) * 0.55 },
    ],
  }));
  const fixtureOnly = { x: 88, z: -17 };
  assert.equal(walkable(fixtureOnly, fixture), true);
  assert.equal(walkable(fixtureOnly, MAPS.default), false);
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
    assert.deepEqual(fixtureTerritory.regimentAnchor, { x: -142.72, z: 142.72 });
    assert.ok(footmen.every(unit => walkable(unit, world.map)));

    world.aiEnabled = false;
    world.players.forEach(player => { player.production.interval = 0; });
    world.gates.forEach(gate => { gate.open = true; });
    const traveler = spawn(world, 0, 'footman', fixtureTerritory.troopSpawn);
    const target = fixture.lanes[0].waypoints[0];
    command(world, new Set([traveler.id]), 'move', target);
    for (let i = 0; i < 240 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.75; i++) step(world, 0.05);
    assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) <= 0.75, 'unit arrives at its fixture lane waypoint through step');
    assert.equal(walkable(target, world.map), true);
  } finally {
    unregister();
  }
});

test('server-side MatchSettings rejects an unknown Map name', () => {
  assert.throws(() => createWorld({ ...defaultSettings(), map: 'missing-map' }), /Unknown match Map/);
});

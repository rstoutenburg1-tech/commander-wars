import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { beginNavigationTick, command, createWorld, defaultSettings, endNavigationTick, moveOnMap, moveOnMapStatic, navigationGeometryBuildCountForTests, navigationGeometryKeyForTests, navigationGridBuildCountForTests, projectWalkable, projectWalkableOnMap, route, routeOnMap, spawn, step, walkable, walkableOnMap } from '../src/game/core';
import { cloneMap, mapGate, MAPS, registerMap } from '../src/game/maps';
import { STRUCTURES } from '../src/game/structures';
import { unitDefinition } from '../src/game/units';
import { predictionCopy } from '../src/network/prediction';
import { navigationFixtureMap } from './fixtures/navigation-map';

/** A work Structure inside the base: the Quarry on fixture Maps; on the default Map the Quarry stands outside the base wall, so the Workshop stands in. */
function innerWorkSite(world: ReturnType<typeof createWorld>, site: number) {
  const base = world.map.territories[site].base;
  const inside = (s: { x: number; z: number }) => Math.abs(s.x - base.x) <= base.half && Math.abs(s.z - base.z) <= base.half;
  return world.structures.find(s => s.site === site && s.structure === 'quarry' && inside(s)) ?? world.structures.find(s => s.site === site && s.structure === 'crafting')!;
}
function insideStructureFootprint(point: { x: number; z: number }, structures: ReturnType<typeof createWorld>['structures']) {
  return structures.some(structure => {
    const footprint = STRUCTURES[structure.structure].footprint;
    return Math.abs(point.x - structure.x) <= footprint.halfWidth && Math.abs(point.z - structure.z) <= footprint.halfDepth;
  });
}
function insideAnyFootprint(point: { x: number; z: number }, world: ReturnType<typeof createWorld>) {
  if (insideStructureFootprint(point, world.structures)) return true;
  const footprint = unitDefinition('base').footprint!;
  return world.units.some(unit => unit.hp > 0 && unit.kind === 'base' && Math.abs(point.x - unit.x) <= footprint.halfWidth && Math.abs(point.z - unit.z) <= footprint.halfDepth);
}

test('building Unit definitions carry footprints and Keep-adjacent map points stay clear', () => {
  const world = createWorld();
  const definition = unitDefinition('base') as { footprint?: { halfWidth: number; halfDepth: number } };
  assert.ok(definition.footprint, 'Keep collision data belongs to Unit definitions');
  assert.ok(definition.footprint.halfWidth >= 4.5 && definition.footprint.halfDepth >= 5);
  for (const territory of world.map.territories) {
    const keep = world.units.find(unit => unit.team === territory.site && unit.kind === 'base')!;
    assert.equal(walkable(keep, world.map, world.structures, world.units), false);
    for (const point of [territory.heroSpawn, territory.troopSpawn, ...territory.startingTroops, ...territory.productionSpawns, ...territory.debugSpawns, territory.rally, territory.retreat, ...territory.structures.flatMap(site => site.barracksSpawns ?? [])]) {
      assert.ok(Math.abs(point.x - keep.x) > definition.footprint.halfWidth || Math.abs(point.z - keep.z) > definition.footprint.halfDepth,
        `map point overlaps Keep at ${point.x}, ${point.z}`);
      assert.equal(walkable(point, world.map, world.structures, world.units), true);
    }
  }
});

test('a standing Keep remains centered on its own blocked footprint during simulation', () => {
  const world = createWorld(), keeps = world.units.filter(unit => unit.kind === 'base').map(unit => [unit.id, unit.x, unit.z]);
  world.aiEnabled = false;
  step(world, 0.05);
  assert.deepEqual(world.units.filter(unit => unit.kind === 'base').map(unit => [unit.id, unit.x, unit.z]), keeps);
});

test('routes around a living Keep and reaches a point behind it', () => {
  const world = createWorld(), keep = world.units.find(unit => unit.kind === 'base' && unit.team === 0)!;
  const footprint = (unitDefinition('base') as { footprint: { halfWidth: number; halfDepth: number } }).footprint;
  const start = { x: keep.x - 30, z: keep.z }, target = { x: keep.x + 30, z: keep.z };
  const path = [start, ...route(start, target, world.map, world.structures, world.units)];
  assert.ok(path.length > 2, 'the Keep divides the direct segment');
  for (let i = 1; i < path.length; i++) for (let n = 0; n <= 30; n++) {
    const t = n / 30, x = path[i - 1].x + (path[i].x - path[i - 1].x) * t, z = path[i - 1].z + (path[i].z - path[i - 1].z) * t;
    assert.ok(Math.abs(x - keep.x) > footprint.halfWidth || Math.abs(z - keep.z) > footprint.halfDepth, `route entered Keep at ${x},${z}`);
  }
});

test('units route around a Structure and clicks on its footprint project beside it', () => {
  const world = createWorld();
  const barracks = world.structures.find(structure => structure.structure === 'barracks')!;
  const start = { x: barracks.x - 25, z: barracks.z };
  const target = { x: barracks.x + 25, z: barracks.z };

  assert.equal(walkableOnMap(barracks, world.map), false);
  const projected = projectWalkableOnMap(barracks, world.map);
  assert.equal(walkableOnMap(projected, world.map), true);
  assert.ok(Math.hypot(projected.x - barracks.x, projected.z - barracks.z) < 20);

  const path = routeOnMap(start, target, world.map);
  assert.ok(path.length > 1, 'a route around the Structure has intermediate points');
  assert.ok(path.every(point => walkableOnMap(point, world.map)));

  const traveler = { ...start };
  for (let i = 0; i < 300 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.5; i++) {
    moveOnMapStatic(traveler, target, 0.25, world.map);
    assert.ok(walkableOnMap(traveler, world.map), `traveler entered blocked ground at ${traveler.x}, ${traveler.z}`);
  }
  assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) < 0.5);
});

test('orders use live Structure occupancy when a Structure appears or disappears', () => {
  const world = createWorld();
  const structure = world.structures.find(entry => entry.structure === 'barracks')!;
  const index = world.structures.indexOf(structure);
  const initialBuilds = navigationGridBuildCountForTests(world.map);
  world.structures.splice(index, 1);
  const hero = world.units.find(unit => unit.team === structure.team && unit.kind === 'hero')!;
  const site = { x: structure.x, z: structure.z };

  assert.equal(walkable(site, world.map, world.structures, world.units), true);
  assert.equal(navigationGridBuildCountForTests(world.map), initialBuilds + 1);
  command(world, new Set([hero.id]), 'move', site, undefined, [], structure.team);
  assert.deepEqual(hero.goal, site);

  world.structures.push(structure);
  assert.equal(walkable(site, world.map, world.structures, world.units), false);
  assert.equal(navigationGridBuildCountForTests(world.map), initialBuilds + 2);
  command(world, new Set([hero.id]), 'move', site, undefined, [], structure.team);
  assert.equal(walkable(hero.goal, world.map, world.structures, world.units), true);
  assert.ok(Math.hypot(hero.goal.x - site.x, hero.goal.z - site.z) < 20);
});

test('living Keep occupancy rebuilds when a building Unit replaces another in-place', () => {
  const world = createWorld(), keep = world.units.find(unit => unit.kind === 'base' && unit.team === 0)!;
  const keepIndex = world.units.indexOf(keep), oldSite = { x: keep.x, z: keep.z }, newSite = { x: world.map.arena.x, z: world.map.arena.z };
  assert.equal(walkable(oldSite, world.map, world.structures, world.units), false);
  assert.equal(walkable(newSite, world.map, world.structures, world.units), true);

  world.units[keepIndex] = { ...keep, id: 999_999, x: newSite.x, z: newSite.z };
  assert.equal(walkable(oldSite, world.map, world.structures, world.units), true);
  assert.equal(walkable(newSite, world.map, world.structures, world.units), false);

  world.units[keepIndex] = keep;
  assert.equal(walkable(oldSite, world.map, world.structures, world.units), false);
  assert.equal(walkable(newSite, world.map, world.structures, world.units), true);
});

test('map spawn, rally, retreat and gate exit points stay outside Structure footprints', () => {
  const world = createWorld();
  const points = world.map.territories.flatMap(territory => [
    territory.heroSpawn, territory.troopSpawn, ...territory.startingTroops, ...territory.productionSpawns,
    ...territory.debugSpawns, territory.rally, territory.retreat,
    ...territory.structures.flatMap(structure => structure.barracksSpawns ?? []),
  ]);
  for (const gate of world.map.gates) {
    const facing = mapGate(world.map, gate.territory).facingDegrees * Math.PI / 180;
    const exit = { x: gate.x + Math.sin(facing) * 3, z: gate.z + Math.cos(facing) * 3 };
    assert.equal(insideStructureFootprint(exit, world.structures), false, `gate exit overlaps a Structure at ${exit.x}, ${exit.z}`);
    points.push(projectWalkable(exit, world.map, world.structures, world.units));
  }
  for (const point of points) assert.equal(walkable(point, world.map, world.structures, world.units), true, `map point is blocked at ${point.x}, ${point.z}`);
});

test('clicks in water project to a reachable point and units stay walkable en route', () => {
  const world = createWorld();
  const click = { x: 0, z: 200 };
  assert.equal(walkable(click, world.map, world.structures, world.units), false);
  const target = projectWalkable(click, world.map, world.structures, world.units);
  assert.equal(walkable(target, world.map, world.structures, world.units), true);
  assert.ok(Math.hypot(target.x - click.x, target.z - click.z) <= 80);

  const start = { ...world.map.territories[0].troopSpawn }, path = route(start, click, world.map, world.structures, world.units);
  assert.ok(path.length > 0);
  assert.ok(path.every(point => walkable(point, world.map, world.structures, world.units)));
  const traveler = { ...start };
  for (let i = 0; i < 2000 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.5; i++) {
    moveOnMap(traveler, click, 0.75, world.map, world.structures, world.units);
    assert.equal(walkable(traveler, world.map, world.structures, world.units), true);
  }
  assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) < 0.5);
});

test('unwalkable goals project to the nearest continuous map edge point', () => {
  const world = createWorld(), click = { x: 28.75, z: 155 };
  const projected = projectWalkable(click, world.map, world.structures, world.units);
  assert.ok(Math.abs(projected.x - click.x) < 0.5, `projection shifted along the edge to x=${projected.x}`);
  assert.ok(Math.abs(projected.z - 125) < 0.5, `projection should sit at the arena edge, got z=${projected.z}`);
});

test('routes use map obstacle polygons to detour around blocked terrain', () => {
  const map = cloneMap(createWorld().map);
  map.obstacles = [[{ x: -15, z: -30 }, { x: 15, z: -30 }, { x: 15, z: 30 }, { x: -15, z: 30 }]];
  const start = { x: -75, z: 0 }, target = { x: 75, z: 0 };
  assert.equal(walkableOnMap(start, map), true);
  assert.equal(walkableOnMap({ x: 0, z: 0 }, map), false);
  const path = routeOnMap(start, target, map);
  assert.ok(path.length > 1);
  assert.ok(path.every(point => walkableOnMap(point, map)));

  const traveler = { ...start };
  for (let i = 0; i < 600 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.5; i++) {
    moveOnMapStatic(traveler, target, 0.5, map);
    assert.equal(walkableOnMap(traveler, map), true);
  }
  assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) < 0.5);
});

test('projectWalkable and route stay in the reachable component around an enclosed pocket', () => {
  const map = navigationFixtureMap();
  map.obstacles.push(
    [{ x: 155, z: -62.5 }, { x: 165, z: -62.5 }, { x: 165, z: -22.5 }, { x: 155, z: -22.5 }],
    [{ x: 195, z: -62.5 }, { x: 205, z: -62.5 }, { x: 205, z: -22.5 }, { x: 195, z: -22.5 }],
    [{ x: 165, z: -62.5 }, { x: 195, z: -62.5 }, { x: 195, z: -52.5 }, { x: 165, z: -52.5 }],
    [{ x: 165, z: -32.5 }, { x: 195, z: -32.5 }, { x: 195, z: -22.5 }, { x: 165, z: -22.5 }],
  );
  const click = { x: 180, z: -42.5 }, start = { x: 180, z: -75 };
  assert.equal(walkableOnMap(click, map), true, 'the pocket is walkable geometry');
  const projected = projectWalkableOnMap(click, map);
  assert.ok(Math.hypot(projected.x - click.x, projected.z - click.z) >= 10, 'without a mover, projection selects the main component');
  const path = routeOnMap(start, click, map);
  assert.ok(path.length > 0);
  assert.ok(Math.hypot(path.at(-1)!.x - click.x, path.at(-1)!.z - click.z) >= 10, 'a mover cannot route into the pocket');
});

test('all adjacent Structure gaps wider than three units and barracks rally routes stay open on both Maps', () => {
  const fixture = navigationFixtureMap(), unregister = registerMap('structure-gap-fixture', fixture);
  try {
    const worlds = [createWorld(), createWorld({ ...defaultSettings(), map: 'structure-gap-fixture' })];
    let checkedGaps = 0;
    for (const world of worlds) {
      const sites = world.structures;
      for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
        const a = sites[i], b = sites[j], af = STRUCTURES[a.structure].footprint, bf = STRUCTURES[b.structure].footprint;
        const overlapX = Math.min(a.x + af.halfWidth, b.x + bf.halfWidth) - Math.max(a.x - af.halfWidth, b.x - bf.halfWidth);
        const overlapZ = Math.min(a.z + af.halfDepth, b.z + bf.halfDepth) - Math.max(a.z - af.halfDepth, b.z - bf.halfDepth);
        let start: { x: number; z: number } | undefined, end: { x: number; z: number } | undefined;
        if (overlapX > 0 && Math.abs(a.z - b.z) > af.halfDepth + bf.halfDepth + 3) {
          const tangent = (Math.max(a.x - af.halfWidth, b.x - bf.halfWidth) + Math.min(a.x + af.halfWidth, b.x + bf.halfWidth)) / 2;
          const low = a.z < b.z ? [a, af, b, bf] as const : [b, bf, a, af] as const;
          start = { x: tangent, z: low[0].z + low[1].halfDepth + 0.1 };
          end = { x: tangent, z: low[2].z - low[3].halfDepth - 0.1 };
        } else if (overlapZ > 0 && Math.abs(a.x - b.x) > af.halfWidth + bf.halfWidth + 3) {
          const tangent = (Math.max(a.z - af.halfDepth, b.z - bf.halfDepth) + Math.min(a.z + af.halfDepth, b.z + bf.halfDepth)) / 2;
          const left = a.x < b.x ? [a, af, b, bf] as const : [b, bf, a, af] as const;
          start = { x: left[0].x + left[1].halfWidth + 0.1, z: tangent };
          end = { x: left[2].x - left[3].halfWidth - 0.1, z: tangent };
        }
        if (!start || !end) continue;
        // A different site may cross the centreline of a pair's bounding gap.
        // Probe the shared opening and route each genuinely clear corridor.
        let corridor: { start: { x: number; z: number }; end: { x: number; z: number } } | undefined;
        for (let offset = 0; offset <= 20 && !corridor; offset++) {
          const t = offset / 20;
          const candidateStart = { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
          const candidateEnd = { x: end.x + (start.x - end.x) * t, z: end.z + (start.z - end.z) * t };
          if (!walkable(candidateStart, world.map, world.structures, world.units) || !walkable(candidateEnd, world.map, world.structures, world.units)) continue;
          let clear = true;
          for (let sample = 0; sample <= 20; sample++) {
            const ratio = sample / 20, point = { x: candidateStart.x + (candidateEnd.x - candidateStart.x) * ratio, z: candidateStart.z + (candidateEnd.z - candidateStart.z) * ratio };
            if (!walkable(point, world.map, world.structures, world.units)) { clear = false; break; }
          }
          if (clear) corridor = { start: candidateStart, end: candidateEnd };
        }
        if (!corridor) continue;
        const path = route(corridor.start, corridor.end, world.map, world.structures, world.units);
        assert.ok(path.length > 0);
        assert.ok(Math.hypot(path.at(-1)!.x - corridor.end.x, path.at(-1)!.z - corridor.end.z) < 0.75, `route did not cross the gap between sites ${a.id} and ${b.id}: ${JSON.stringify({ ...corridor, path })}`);
        checkedGaps++;
      }
      const territory = world.map.territories[0];
      const barracks = sites.find(site => site.site === territory.site && site.structure === 'barracks')!;
      const quarry = sites.find(site => site.site === territory.site && site.structure === 'quarry')!;
      // The default Map's Quarry stands outside the base wall, so there is no Barracks to Quarry gap to open there.
      if (Math.abs(quarry.x - territory.base.x) <= territory.base.half && Math.abs(quarry.z - territory.base.z) <= territory.base.half) {
        const barracksFootprint = STRUCTURES[barracks.structure].footprint, quarryFootprint = STRUCTURES[quarry.structure].footprint;
        const x = (Math.max(barracks.x - barracksFootprint.halfWidth, quarry.x - quarryFootprint.halfWidth) + Math.min(barracks.x + barracksFootprint.halfWidth, quarry.x + quarryFootprint.halfWidth)) / 2;
        const lower = barracks.z < quarry.z ? [barracks, barracksFootprint, quarry, quarryFootprint] as const : [quarry, quarryFootprint, barracks, barracksFootprint] as const;
        const gapStart = { x, z: lower[0].z + lower[1].halfDepth + 0.1 };
        const gapEnd = { x, z: lower[2].z - lower[3].halfDepth - 0.1 };
        assert.ok(Math.hypot(gapEnd.x - gapStart.x, gapEnd.z - gapStart.z) >= 3, 'the Barracks to Quarry opening is at least three units wide');
        assert.equal(walkable(gapStart, world.map, world.structures, world.units), true, 'the Barracks to Quarry gap starts on walkable ground');
        assert.equal(walkable(gapEnd, world.map, world.structures, world.units), true, 'the Barracks to Quarry gap ends on walkable ground');
        for (let sample = 0; sample <= 20; sample++) {
          const t = sample / 20, point = { x: gapStart.x + (gapEnd.x - gapStart.x) * t, z: gapStart.z + (gapEnd.z - gapStart.z) * t };
          assert.equal(walkable(point, world.map, world.structures, world.units), true, 'the full Barracks to Quarry gap is walkable');
        }
        const gapPath = route(gapStart, gapEnd, world.map, world.structures, world.units);
        assert.ok(Math.hypot(gapPath.at(-1)!.x - gapEnd.x, gapPath.at(-1)!.z - gapEnd.z) < 0.75, `the Barracks to Quarry gap is not routable: ${JSON.stringify(gapPath)}`);
      }
      const rally = territory.rally;
      for (const spawn of barracks.barracksSpawns ?? []) {
        const path = route(spawn, rally, world.map, world.structures, world.units);
        assert.ok(path.length > 0);
        assert.ok(Math.hypot(path.at(-1)!.x - rally.x, path.at(-1)!.z - rally.z) < 1,
          `barracks spawn ${spawn.x},${spawn.z} cannot reach rally`);
      }
    }
    assert.ok(checkedGaps > 0, 'both Maps contain tested adjacent gaps of at least three units');
  } finally {
    unregister();
  }
});

test('fixture Structure sites move independently relative to their bases and spawn areas', () => {
  const fixture = navigationFixtureMap();
  const territory = fixture.territories[0], original = MAPS.default.territories[0];
  const deltas = territory.structures.map(site => {
    const old = original.structures.find(entry => entry.structure === site.structure)!;
    return `${(site.x - territory.base.x) - (old.x - original.base.x)},${(site.z - territory.base.z) - (old.z - original.base.z)}`;
  });
  assert.ok(deltas.some(delta => delta !== '0,0'));
  assert.ok(new Set(deltas).size > 1, 'site types no longer share one translated layout');
});

test('cell-path cache eviction leaves deterministic route results', () => {
  const map = cloneMap(MAPS.default);
  map.size.half = 60; map.arena = { x: 0, z: 0, half: 50 }; map.territories = []; map.lanes = [];
  map.obstacles = [[{ x: -1, z: -8 }, { x: 1, z: -8 }, { x: 1, z: 8 }, { x: -1, z: 8 }]];
  const queries = Array.from({ length: 540 }, (_, index) => {
    const column = Math.floor(index / 13), row = index % 13 - 6;
    return [{ x: -4 - column, z: row }, { x: 4 + column, z: row }] as const;
  });
  const before = [0, 127, 511].map(index => routeOnMap(queries[index][0], queries[index][1], map));
  for (const [start, end] of queries) routeOnMap(start, end, map);
  assert.deepEqual([0, 127, 511].map(index => routeOnMap(queries[index][0], queries[index][1], map)), before);
});

test('Structure-safe routing also works on the shifted fixture Map', () => {
  const fixture = navigationFixtureMap(), unregister = registerMap('navigation-fixture', fixture);
  try {
    const world = createWorld({ ...defaultSettings(), map: 'navigation-fixture' });
    const mapPoints = world.map.territories.flatMap(territory => [
      territory.heroSpawn, territory.troopSpawn, ...territory.startingTroops, ...territory.productionSpawns,
      ...territory.debugSpawns, territory.rally, territory.retreat,
      ...territory.structures.flatMap(site => site.barracksSpawns ?? []),
    ]);
    for (const gate of world.map.gates) {
      const facing = mapGate(world.map, gate.territory).facingDegrees * Math.PI / 180;
      const exit = { x: gate.x + Math.sin(facing) * 3, z: gate.z + Math.cos(facing) * 3 };
      assert.equal(insideStructureFootprint(exit, world.structures), false, `fixture gate exit overlaps a Structure at ${exit.x}, ${exit.z}`);
      mapPoints.push(projectWalkable(exit, world.map, world.structures, world.units));
    }
    for (const point of mapPoints) assert.equal(walkable(point, world.map, world.structures, world.units), true, `fixture Map point is blocked at ${point.x}, ${point.z}`);

    const structure = world.structures.find(entry => entry.team === 0 && entry.structure === 'barracks')!;
    const start = { x: structure.x, z: structure.z - 25 }, target = { x: structure.x, z: structure.z + 25 };
    assert.equal(walkable(start, world.map, world.structures, world.units), true);
    assert.equal(walkable(target, world.map, world.structures, world.units), true);
    const path = route(start, target, world.map, world.structures, world.units);
    assert.ok(path.length > 1);
    assert.ok(path.every(point => walkable(point, world.map, world.structures, world.units)));

    const traveler = { ...start };
    for (let i = 0; i < 300 && Math.hypot(traveler.x - target.x, traveler.z - target.z) > 0.5; i++) {
      moveOnMap(traveler, target, 0.25, world.map, world.structures, world.units);
      assert.equal(walkable(traveler, world.map, world.structures, world.units), true);
    }
    assert.ok(Math.hypot(traveler.x - target.x, traveler.z - target.z) < 0.5);
  } finally {
    unregister();
  }
});

test('independent Worlds produce identical routes for identical inputs', () => {
  const first = createWorld(), second = createWorld();
  const start = first.map.territories[0].troopSpawn;
  const destination = first.map.territories[2].troopSpawn;
  second.structures.reverse();
  assert.deepEqual(
    route(start, destination, first.map, first.structures, first.units),
    route(start, destination, second.map, second.structures, second.units),
  );
});

test('independent Worlds stay position-deterministic through repeated simulation steps', () => {
  const first = createWorld(), second = createWorld();
  first.aiEnabled = false; second.aiEnabled = false;
  first.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; }); second.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
  const firstUnits = first.units.filter(unit => unit.team === 0 && unit.kind === 'footman');
  const secondUnits = second.units.filter(unit => unit.team === 0 && unit.kind === 'footman');
  const goal = { x: first.map.arena.x + 20, z: first.map.arena.z - 12 };
  command(first, new Set(firstUnits.map(unit => unit.id)), 'move', goal, undefined, [], 0);
  command(second, new Set(secondUnits.map(unit => unit.id)), 'move', goal, undefined, [], 0);
  for (let tick = 0; tick < 100; tick++) {
    step(first, 0.05); step(second, 0.05);
    assert.deepEqual(first.units.map(({ id, x, z }) => [id, x, z]), second.units.map(({ id, x, z }) => [id, x, z]), `World positions diverged at tick ${tick}`);
  }
});

test('ordinary movement and combat do not rebuild the navigation grid after initialization', () => {
  const world = createWorld();
  world.aiEnabled = false;
  world.invulnerable = true;
  world.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
  const attacker = world.units.find(unit => unit.team === 0 && unit.kind === 'footman')!;
  const defender = world.units.find(unit => unit.team === 1 && unit.kind === 'footman')!;
  command(world, new Set([attacker.id]), 'attack', { x: defender.x, z: defender.z }, defender.id, [], 0);
  const initialBuilds = navigationGridBuildCountForTests(world.map);
  assert.ok(initialBuilds > 0, 'the first command initialized the live grid');
  const recruit = spawn(world, 0, 'footman', world.map.territories[0].productionSpawns[0]);
  assert.equal(walkable(recruit, world.map, world.structures, world.units), true);
  assert.equal(navigationGridBuildCountForTests(world.map), initialBuilds, 'ordinary troop spawning leaves blocked cells unchanged');
  world.units.splice(world.units.indexOf(recruit), 1);
  assert.equal(walkable(attacker, world.map, world.structures, world.units), true);
  assert.equal(navigationGridBuildCountForTests(world.map), initialBuilds, 'ordinary troop removal leaves blocked cells unchanged');

  for (let tick = 0; tick < 40; tick++) step(world, 0.05);

  assert.equal(navigationGridBuildCountForTests(world.map), initialBuilds, 'ordinary unit movement and combat preserve the occupied grid');
});

test('prediction rebases reuse geometry for cloned Maps and preserve routes under five milliseconds', t => {
  const authoritative = createWorld();
  authoritative.aiEnabled = false;
  step(authoritative, 0.05);
  const geometryBuilds = navigationGeometryBuildCountForTests();
  const prediction = structuredClone(authoritative);
  step(prediction, 0.05);
  assert.equal(navigationGeometryBuildCountForTests(), geometryBuilds, 'a cloned Map reused the existing geometry layer');

  const start = authoritative.map.territories[0].troopSpawn;
  const destination = authoritative.map.territories[2].troopSpawn;
  assert.deepEqual(
    route(start, destination, authoritative.map, authoritative.structures, authoritative.units),
    route(start, destination, prediction.map, prediction.structures, prediction.units),
  );

  const geometryKeyTimes: number[] = [];
  for (let iteration = 0; iteration < 20; iteration++) {
    const freshMap = structuredClone(authoritative.map);
    const started = performance.now();
    navigationGeometryKeyForTests(freshMap);
    geometryKeyTimes.push(performance.now() - started);
  }
  const geometryKeyMedian = [...geometryKeyTimes].sort((a, b) => a - b)[Math.floor(geometryKeyTimes.length / 2)];
  t.diagnostic(`fresh cloned-Map geometry key median: ${geometryKeyMedian.toFixed(3)} ms`);
  assert.ok(geometryKeyMedian < 1, `fresh-map geometry key took ${geometryKeyMedian.toFixed(3)} ms median (budget 1 ms)`);

  let elapsed = 0, cloneElapsed = 0, stepElapsed = 0;
  for (let iteration = 0; iteration < 20; iteration++) {
    const started = performance.now();
    const rebased = predictionCopy(authoritative);
    const cloned = performance.now();
    step(rebased, 0.05);
    const stepped = performance.now();
    cloneElapsed += cloned - started;
    stepElapsed += stepped - cloned;
    elapsed += stepped - started;
  }
  const average = elapsed / 20;
  t.diagnostic(`full-World prediction clone plus step average over 20 iterations: ${average.toFixed(2)} ms wall (clone ${(cloneElapsed / 20).toFixed(2)} ms, step ${(stepElapsed / 20).toFixed(2)} ms)`);
  assert.ok(average < 5, `prediction clone plus step averaged ${average.toFixed(2)} ms (budget 5 ms)`);
});

test('a prediction copy shares the Map and the Balance, which no step writes to, and nothing else', () => {
  const freeze = (value: unknown): void => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); } };
  for (const mode of ['classic', 'kingdom'] as const) {
    const world = createWorld({ ...defaultSettings(), ...mode === 'kingdom' && { mode } });
    freeze(world.map); freeze(world.balance);
    for (let i = 0; i < 60 * 20; i++) step(world, 0.05);
    const before = JSON.stringify(world), copy = predictionCopy(world);
    assert.equal(copy.map, world.map); assert.equal(copy.balance, world.balance);
    for (let i = 0; i < 20; i++) step(copy, 0.05);
    assert.equal(JSON.stringify(world), before, `${mode}: a step of the copy changed the original`);
  }
});

test('freshly produced troops can walk to their rally points without entering a Structure', () => {
  const world = createWorld();
  world.aiEnabled = false; world.invulnerable = true;
  world.players.forEach(player => {
    player.autoTracking = false; player.production.timer = 1000; player.production.interval = 1000;
    for (const kind of Object.keys(player.production.counts)) player.production.counts[kind] = 0;
  });
  world.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
  const points = world.map.territories.map(territory => territory.productionSpawns), batchCount = Math.max(...points.map(spawns => spawns.length));
  for (let spawnIndex = 0; spawnIndex < batchCount; spawnIndex++) {
    world.units.splice(0, world.units.length, ...world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate'));
    const recruits: ReturnType<typeof spawn>[] = [];
    for (const territory of world.map.territories) {
      const point = points[territory.site][spawnIndex];
      if (!point) continue;
      const unit = spawn(world, territory.site, 'footman', point);
      unit.maxHp = unit.hp = 1_000_000;
      assert.equal(walkable(unit, world.map, world.structures, world.units), true);
      command(world, new Set([unit.id]), 'move', territory.rally, undefined, [], territory.site);
      recruits.push(unit);
    }
    const arrived = new Set<number>();
    for (let tick = 0; tick < 300; tick++) {
      step(world, 0.05);
      for (const unit of recruits) {
        assert.equal(walkable(unit, world.map, world.structures, world.units), true, `recruit entered a Structure at ${unit.x}, ${unit.z}`);
        if (Math.hypot(unit.x - unit.goal.x, unit.z - unit.goal.z) < 1) arrived.add(unit.id);
      }
      if (arrived.size === recruits.length) break;
    }
    assert.equal(arrived.size, recruits.length, `production spawn set ${spawnIndex} reached each rally slot`);
  }
});

test('real home production and captured barracks recruits reach rally on both Maps', () => {
  const fixture = navigationFixtureMap(), unregister = registerMap('production-rally-fixture', fixture);
  try {
    for (const world of [
      createWorld(),
      createWorld({ ...defaultSettings(), map: 'production-rally-fixture' }),
    ]) {
      world.aiEnabled = false;
      world.invulnerable = true;
      world.players.forEach(entry => { entry.autoTracking = false; });
      world.units.forEach(unit => { unit.damage = 0; unit.meleeDamage = 0; });
      world.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
      for (const player of world.players) {
        for (const kind of Object.keys(player.production.counts)) player.production.counts[kind] = 0;
        player.production.timer = 1000;
      }
      const player = world.players[0];
      player.gold = player.wood = player.ore = 100_000;
      player.production.reserve = 0;
      player.production.counts.footman = 1;
      player.production.interval = 1000;
      player.production.timer = 0;
      // Keep the run focused on routing recruits: existing armies would
      // engage in background combat and obscure the production movement test.
      world.units.splice(0, world.units.length, ...world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate'));

      // Give the adjacent territory to player 0 so the normal captured-site
      // production path spawns from its Barracks Sites and barracksSpawns.
      world.territories[1].owner = 0;
      world.territories[1].kind = 'captured';
      const capturedBarracks = world.structures.find(site => site.site === 1 && site.structure === 'barracks')!;
      capturedBarracks.team = 0;
      capturedBarracks.level = 1;
      capturedBarracks.spawnTimer = 0;

      const priorIds = new Set(world.units.map(unit => unit.id));
      step(world, 0.05);
      const recruits = world.units.filter(unit => !priorIds.has(unit.id) && unit.kind === 'footman');
      assert.ok(recruits.some(unit => world.map.territories[0].productionSpawns.some(point => Math.hypot(unit.x - point.x, unit.z - point.z) < 1)), 'home production used productionSpawns');
      assert.ok(recruits.some(unit => (world.map.territories[1].structures.find(site => site.structure === 'barracks')!.barracksSpawns ?? []).some(point => Math.hypot(unit.x - point.x, unit.z - point.z) < 1)), 'captured Barracks used barracksSpawns');
      for (const unit of recruits) {
        assert.equal(walkable(unit, world.map, world.structures, world.units), true);
        command(world, new Set([unit.id]), 'move', world.map.territories[0].rally, undefined, [], 0);
      }
      const targets = new Map(recruits.map(unit => [unit.id, { ...unit.goal }]));
      const arrived = new Set<number>(), keeps = world.units.filter(candidate => candidate.kind === 'base' && candidate.hp > 0), keepFootprint = unitDefinition('base').footprint!;
      for (let tick = 0; tick < 12000; tick++) {
        step(world, 0.05);
        for (const unit of recruits) {
          assert.equal(insideStructureFootprint(unit, world.structures), false, `recruit entered a Structure at ${unit.x}, ${unit.z}`);
          for (const keep of keeps) {
            assert.ok(Math.abs(unit.x - keep.x) > keepFootprint.halfWidth || Math.abs(unit.z - keep.z) > keepFootprint.halfDepth, `recruit entered the Keep at ${unit.x}, ${unit.z}`);
          }
          const goal = targets.get(unit.id)!;
          // Both are sent to the same point: the second stands beside the first (ADR 0015).
          if (Math.hypot(unit.x - goal.x, unit.z - goal.z) < (arrived.size && !arrived.has(unit.id) ? 2 : 1)) arrived.add(unit.id);
        }
        if (arrived.size === recruits.length) break;
      }
      for (const unit of recruits) assert.ok(arrived.has(unit.id), `recruit ${unit.id} did not reach rally at ${targets.get(unit.id)!.x},${targets.get(unit.id)!.z}; ended at ${unit.x},${unit.z}`);
    }
  } finally {
    unregister();
  }
});

test('troops from every spawn point route toward Structures and Keeps without entering footprints', () => {
  const fixture = navigationFixtureMap(), unregister = registerMap('spawn-routing-fixture', fixture);
  try {
    const worlds = [
      createWorld(),
      createWorld({ ...defaultSettings(), map: 'spawn-routing-fixture' }),
    ];
    for (const world of worlds) {
      world.aiEnabled = false;
      world.invulnerable = true;
      world.players.forEach(player => {
        player.autoTracking = false; player.production.timer = 1000; player.production.interval = 1000;
        for (const kind of Object.keys(player.production.counts)) player.production.counts[kind] = 0;
      });
      world.units.forEach(unit => { unit.damage = 0; unit.meleeDamage = 0; });
      world.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
      world.units.splice(0, world.units.length, ...world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate'));
      const recruits: ReturnType<typeof spawn>[] = [];
      for (const territory of world.map.territories) {
        const points = [
          territory.troopSpawn, ...territory.startingTroops, ...territory.productionSpawns, ...territory.debugSpawns,
          ...territory.structures.flatMap(site => site.barracksSpawns ?? []),
        ];
        for (const point of points) {
          const unit = spawn(world, territory.site, 'footman', point);
          recruits.push(unit);
          assert.equal(insideAnyFootprint(unit, world), false, `spawn entered a footprint at ${unit.x}, ${unit.z}`);
          assert.equal(walkable(unit, world.map, world.structures, world.units), true, `spawn is not walkable at ${unit.x}, ${unit.z}`);
          const destinationSite = (territory.site + 2) % world.map.territories.length;
          const enemyBarracks = world.structures.find(structure => structure.site === destinationSite && structure.structure === 'barracks')!;
          const enemyQuarry = innerWorkSite(world, destinationSite);
          const base = world.map.territories[destinationSite].base;
          const keep = world.units.find(candidate => candidate.kind === 'base' && candidate.team === destinationSite)!;
          const destinationsForTeam = [
            { x: enemyBarracks.x + Math.sign(base.x - enemyBarracks.x) * 20, z: enemyBarracks.z },
            { x: keep.x + Math.sign(base.x) * 20, z: keep.z + Math.sign(base.z) * 20 },
            { x: enemyQuarry.x + Math.sign(base.x - enemyQuarry.x) * 20, z: enemyQuarry.z + Math.sign(base.z - enemyQuarry.z) * 20 },
          ];
          const destination = destinationsForTeam[recruits.length % destinationsForTeam.length];
          assert.equal(walkable(destination, world.map, world.structures, world.units), true);
          command(world, new Set([unit.id]), 'move', destination, undefined, [], territory.site);
        }
      }
      assert.ok(recruits.length > 0);
      for (let tick = 0; tick < 200; tick++) {
        step(world, 0.05);
        for (const unit of recruits) assert.equal(insideAnyFootprint(unit, world), false, `unit entered a footprint at ${unit.x}, ${unit.z}`);
      }
    }
  } finally {
    unregister();
  }
});

test('troops arrive behind Structures and the Keep at normal dt on both Maps', () => {
  const fixture = navigationFixtureMap(), unregister = registerMap('spawn-arrival-fixture', fixture);
  try {
    for (const world of [createWorld(), createWorld({ ...defaultSettings(), map: 'spawn-arrival-fixture' })]) {
      world.aiEnabled = false; world.invulnerable = true;
      world.players.forEach(player => {
        player.autoTracking = false; player.production.timer = 1000; player.production.interval = 1000;
        for (const kind of Object.keys(player.production.counts)) player.production.counts[kind] = 0;
      });
      world.gates.forEach(gate => { gate.mode = 'heldOpen'; gate.open = true; });
      world.units.splice(0, world.units.length, ...world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate'));
      const territory = world.map.territories[0], base = territory.base;
      const unit = spawn(world, 0, 'footman', territory.troopSpawn);
      unit.maxHp = unit.hp = 1_000_000;
      unit.damage = unit.meleeDamage = 0;
      const barracks = world.structures.find(site => site.site === 0 && site.structure === 'barracks')!;
      const quarry = innerWorkSite(world, 0);
      const keep = world.units.find(candidate => candidate.kind === 'base' && candidate.team === 0)!;
      const targets = [
        { x: barracks.x + Math.sign(base.x - barracks.x) * 20, z: barracks.z },
        { x: keep.x - Math.sign(territory.troopSpawn.x - keep.x) * 30, z: keep.z - Math.sign(territory.troopSpawn.z - keep.z) * 7 },
        { x: quarry.x, z: quarry.z + Math.sign(quarry.z - territory.troopSpawn.z) * 15 },
      ];
      for (const target of targets) {
        assert.equal(insideAnyFootprint(unit, world), false);
        assert.equal(walkable(target, world.map, world.structures, world.units), true, `target is blocked at ${target.x},${target.z}`);
        command(world, new Set([unit.id]), 'move', target, undefined, [], 0);
        const goal = { ...unit.goal };
        let arrived = false;
        for (let tick = 0; tick < 4000; tick++) {
          step(world, 0.05);
          assert.equal(insideAnyFootprint(unit, world), false, `unit entered a footprint at ${unit.x},${unit.z}`);
          if (Math.hypot(unit.x - goal.x, unit.z - goal.z) < 1) { arrived = true; break; }
        }
        assert.ok(arrived, `unit did not arrive at ${goal.x},${goal.z}; ended at ${unit.x},${unit.z}`);
      }
    }
  } finally {
    unregister();
  }
});

test('full four-player army routes fit within the 120 ms budget', t => {
  const world = createWorld();
  const ordered: ReturnType<typeof spawn>[] = [];
  for (let team = 0; team < 4; team++) {
    const existing = world.units.filter(unit => unit.team === team && unit.kind === 'footman');
    const positions = world.map.territories[team].productionSpawns;
    for (let index = existing.length; index < world.balance.rules.armyCap; index++) {
      existing.push(spawn(world, team, 'footman', positions[index % positions.length]));
    }
    const destinationSite = (team + 2) % 4;
    const barracks = world.structures.find(structure => structure.site === destinationSite && structure.structure === 'barracks')!;
    const base = world.map.territories[destinationSite].base;
    const destination = { x: barracks.x + Math.sign(base.x - barracks.x) * 25, z: barracks.z };
    command(world, new Set(existing.map(unit => unit.id)), 'move', destination, undefined, [], team);
    ordered.push(...existing);
  }

  const freshMap = cloneMap(world.map);
  // A match builds its walkability grid during setup; this primes only the grid, not troop paths.
  route({ x: freshMap.arena.x, z: freshMap.arena.z }, { x: freshMap.arena.x + 1, z: freshMap.arena.z }, freshMap, world.structures, world.units);
  beginNavigationTick(freshMap, world.structures, world.units);
  const started = performance.now();
  let detoured = 0;
  let elapsed: number;
  try {
    for (const unit of ordered) if (route(unit, unit.goal, freshMap, world.structures, world.units).length > 1) detoured++;
    elapsed = performance.now() - started;
  } finally { endNavigationTick(world.structures); }
  t.diagnostic(`existing full-army order routes: ${elapsed.toFixed(2)} ms; A* detours=${detoured}/${ordered.length}`);
  assert.ok(ordered.length >= world.balance.rules.armyCap * 4, 'all four armies are routed');
  // Was 40 ms (about 25 ms measured). The gate walls (MAP-GATEWALL) are solid ground, so 115 of the 160 routes (was 40) go through the opening and need an A* search: about 50-80 ms measured.
  assert.ok(elapsed < 120, `routing ${ordered.length} units took ${elapsed.toFixed(2)} ms`);
});

test('unique full-army A* routes meet the median and worst-case budgets', t => {
  const samples: number[] = [];
  for (let sample = 0; sample < 5; sample++) {
    const world = createWorld();
    world.map.obstacles = [[{ x: -1, z: -1.5 }, { x: 1, z: -1.5 }, { x: 1, z: 1.5 }, { x: -1, z: 1.5 }]];
    const army: ReturnType<typeof spawn>[] = [];
    for (let team = 0; team < 4; team++) {
      const existing = world.units.filter(unit => unit.team === team && unit.kind === 'footman');
      while (existing.length < world.balance.rules.armyCap) existing.push(spawn(world, team, 'footman', world.map.territories[team].troopSpawn));
      const matchArmy = [...existing, world.units.find(unit => unit.team === team && unit.kind === 'hero')!];
      matchArmy.forEach((unit, index) => {
        const globalIndex = team * (world.balance.rules.armyCap + 1) + index;
        const row = Math.floor(globalIndex / 16) - 5, column = globalIndex % 16;
        unit.x = -17 + column; unit.z = row;
        unit.goal = { x: 2 + column, z: row };
        army.push(unit);
        command(world, new Set([unit.id]), 'move', unit.goal, undefined, [], team);
      });
    }
    assert.equal(new Set(army.map(unit => `${Math.floor(unit.x)},${Math.floor(unit.z)}`)).size, army.length, 'each route starts in a distinct cell');
    assert.equal(new Set(army.map(unit => `${Math.floor(unit.goal.x)},${Math.floor(unit.goal.z)}`)).size, army.length, 'each route has a distinct goal cell');
    route({ x: -10, z: 0 }, { x: 10, z: 0 }, world.map, world.structures, world.units);
    for (const unit of army) route(unit, unit.goal, world.map, world.structures, world.units);
    const freshMap = cloneMap(world.map);
    route({ x: -10, z: 0 }, { x: 10, z: 0 }, freshMap, world.structures, world.units);
    beginNavigationTick(freshMap, world.structures, world.units);
    const started = performance.now();
    let detoured = 0;
    try {
      for (const unit of army) if (route(unit, unit.goal, freshMap, world.structures, world.units).length > 1) detoured++;
      samples.push(performance.now() - started);
    } finally { endNavigationTick(world.structures); }
    assert.ok(detoured > 0, 'distinct route cells include A* detours instead of only direct paths');
  }
  const ordered = [...samples].sort((a, b) => a - b), median = ordered[Math.floor(ordered.length / 2)], worst = Math.max(...samples);
  t.diagnostic(`unique full-army route timings (ms): ${samples.map(value => value.toFixed(2)).join(', ')}; median=${median.toFixed(2)}, worst=${worst.toFixed(2)}`);
  assert.ok(median <= 8, `median full-army route cost was ${median.toFixed(2)} ms (budget 8 ms)`);
  assert.ok(worst <= 16, `worst full-army route cost was ${worst.toFixed(2)} ms (budget 16 ms)`);
});

test('one simulated second of full-army attack moves with moving targets stays within budget', t => {
  const world = createWorld();
  world.aiEnabled = false; world.invulnerable = true;
  const armies: ReturnType<typeof spawn>[][] = [];
  const heroes = world.units.filter(unit => unit.kind === 'hero');
  for (let team = 0; team < 4; team++) {
    const army = world.units.filter(unit => unit.team === team && unit.kind === 'footman');
    while (army.length < world.balance.rules.armyCap) army.push(spawn(world, team, 'footman', world.map.territories[team].troopSpawn));
    army.push(heroes.find(hero => hero.team === team)!);
    armies.push(army);
    army.forEach((unit, index) => {
      const column = index % 5, row = Math.floor(index / 5);
      unit.x = (team % 2 === 0 ? -40 : 24) + column * 4;
      unit.z = (team < 2 ? -40 : 12) + row * 4;
    });
    const target = heroes[(team + 1) % heroes.length];
    target.x = -18 + team * 9; target.z = 0;
    target.maxHp = target.hp = 1_000_000;
    command(world, new Set(army.map(unit => unit.id)), 'attack', { x: target.x, z: target.z }, target.id, [], team);
  }
  const started = performance.now();
  for (let tick = 0; tick < 20; tick++) {
    for (const hero of heroes) {
      hero.x += 0.2;
      if (hero.x > 30) hero.x = -30;
    }
    step(world, 0.05);
  }
  const elapsed = performance.now() - started;
  t.diagnostic(`full-army moving-target simulation time for 20 ticks (1.0 game second): ${elapsed.toFixed(2)} ms`);
  assert.equal(armies.reduce((sum, army) => sum + army.length, 0), (world.balance.rules.armyCap + 1) * 4);
  assert.ok(elapsed <= 200, `20 full-army moving-target ticks took ${elapsed.toFixed(2)} ms (budget 200 ms)`);
});

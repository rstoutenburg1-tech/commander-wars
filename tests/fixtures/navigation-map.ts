import { cloneMap, MAPS } from '../../src/game/maps';

/** A shifted four-corner Map with a small, off-center arena and wider lanes, without Terrain. Its numbers are in metres. (75 m lanes: at 70 m two lanes meet at the arena in a sliver too thin for a 1 m cell route to follow.) */
export function navigationFixtureMap() {
  const fixture = cloneMap(MAPS.default);
  fixture.terrain = undefined;
  fixture.fortifications = undefined;
  fixture.size.half = 550;
  fixture.arena = { x: 180, z: -42.5, half: 45 };
  const shifts = new Map([[0, { x: -160, z: 160 }], [1, { x: 50, z: -40 }], [2, { x: 50, z: -40 }], [3, { x: 50, z: -40 }]]);
  for (const territory of fixture.territories) {
    const shift = shifts.get(territory.site)!;
    const sx = Math.sign(territory.base.x), sz = Math.sign(territory.base.z);
    const move = (point: { x: number; z: number }) => ({ x: point.x + shift.x, z: point.z + shift.z });
    territory.base = { ...move(territory.base), half: territory.site === 0 ? 87.5 : territory.base.half };
    territory.regimentAnchor = move(territory.regimentAnchor);
    territory.heroSpawn = move(territory.heroSpawn);
    territory.troopSpawn = move(territory.troopSpawn);
    territory.startingTroops = territory.startingTroops.map(move);
    territory.productionSpawns = territory.productionSpawns.map(move);
    territory.debugSpawns = territory.debugSpawns.map(move);
    territory.rally = move(territory.rally);
    territory.retreat = move(territory.retreat);
    territory.flagPositions = territory.flagPositions.map(move);
    const relativeOffsets = {
      barracks: { x: -sx * 27.5, z: sz * 5 }, crafting: { x: sx * 10, z: -sz * 25 },
      goldmine: { x: sx * 25, z: sz * 22.5 }, forest: { x: sx * 40, z: -sz * 12.5 }, quarry: { x: -sx * 35, z: sz * 32.5 },
    } as const;
    // The default Map's gold mine, forest and quarry stand outside the base; the fixture keeps them inside it, where they were.
    const insideBase = { goldmine: { x: sx * 272.5, z: sz * 270 }, forest: { x: sx * 275, z: sz * 207.5 }, quarry: { x: sx * 207.5, z: sz * 275 } } as Record<string, { x: number; z: number }>;
    territory.structures = territory.structures.map(site => {
      const offset = relativeOffsets[site.structure];
      const shifted = move(insideBase[site.structure] ?? site);
      const dx = offset.x, dz = offset.z;
      return { ...site, x: shifted.x + dx, z: shifted.z + dz, barracksSpawns: site.barracksSpawns?.map(point => ({ ...move(point), x: point.x + shift.x + dx, z: point.z + shift.z + dz })) };
    });
    const gate = fixture.gates.find(entry => entry.territory === territory.site)!;
    Object.assign(gate, move(gate));
  }
  fixture.lanes = fixture.territories.map(({ site, base }) => ({
    territory: site,
    from: { x: base.x, z: base.z },
    to: { x: fixture.arena.x, z: fixture.arena.z },
    width: 75,
  }));
  return fixture;
}

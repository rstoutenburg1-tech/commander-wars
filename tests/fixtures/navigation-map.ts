import { cloneMap, MAPS } from '../../src/game/maps';

/** A shifted four-corner Map with a small, off-center arena and wider lanes. */
export function navigationFixtureMap() {
  const fixture = cloneMap(MAPS.default);
  fixture.size.half = 220;
  fixture.arena = { x: 72, z: -17, half: 18 };
  const shifts = new Map([[0, { x: -64, z: 64 }], [1, { x: 20, z: -16 }], [2, { x: 20, z: -16 }], [3, { x: 20, z: -16 }]]);
  for (const territory of fixture.territories) {
    const shift = shifts.get(territory.site)!;
    const sx = Math.sign(territory.base.x), sz = Math.sign(territory.base.z);
    const move = (point: { x: number; z: number }) => ({ x: point.x + shift.x, z: point.z + shift.z });
    territory.base = { ...move(territory.base), half: territory.site === 0 ? 35 : territory.base.half };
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
      barracks: { x: -sx * 11, z: sz * 2 }, crafting: { x: sx * 4, z: -sz * 10 },
      goldmine: { x: sx * 10, z: sz * 9 }, forest: { x: sx * 16, z: -sz * 5 }, quarry: { x: -sx * 14, z: sz * 13 },
    } as const;
    territory.structures = territory.structures.map(site => {
      const offset = relativeOffsets[site.structure];
      const shifted = move(site);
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
    width: 28,
  }));
  return fixture;
}

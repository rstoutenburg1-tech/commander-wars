import { type Building } from './config';
import type { MapDefinition } from './maps';
import { mapTerritory } from './maps';
import type { Point, Structure, World } from './types';
import { buildingLevel } from './economy';
import { localPlayer } from './match';
import { hasUnitFlag } from './unit-registry';
export const buildingNames: Record<Building, string> = { base: 'Keep', barracks: 'Barracks', crafting: 'Workshop', goldmine: 'Gold Mine', forest: 'Forest', quarry: 'Quarry' };
export function buildingPosition(team: number, building: Building, map: MapDefinition): Point {
  const territory = mapTerritory(map, team);
  if (building === 'base') return { x: territory.base.x, z: territory.base.z };
  const site = territory.structures.find(structure => structure.building === building);
  if (!site) throw new Error(`Map has no ${building} structure site for territory ${team}`);
  return { x: site.x, z: site.z };
}

export function createStructures(w: World, team: number) {
  for (const building of Object.keys(buildingNames) as Building[]) {
    const id = building === 'base' ? w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'keep'))!.id : w.nextId++;
    w.structures.push({ id, team, site: team, building, ...buildingPosition(team, building, w.map) });
  }
}
export function structureLevel(w: World, s: Structure) {
  const territory = w.territories[s.site];
  return territory.captured ? s.building in territory.buildings ? territory.buildings[s.building as keyof typeof territory.buildings] : 0 : buildingLevel(w.players[s.team], s.building);
}
export function selectedStructure(w: World, ids: Set<number>): Structure | undefined {
  if (ids.size !== 1) return;
  return w.structures.find(s => ids.has(s.id) && s.team === localPlayer(w) && !w.players[localPlayer(w)].eliminated);
}

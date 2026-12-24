import { mapTerritory, type MapStructureSite } from '../maps';
import { localPlayer, type Point, type Structure, type World } from '../core';
import { barracksLevel, workshopLevel } from '../kingdom';
import { STRUCTURES, hasStructureRole, structureDefinition, type Resource, type StructureId, type StructureRole } from './structure-registry';

export const structureName = (id: StructureId) => STRUCTURES[id].name;

export function structurePosition(entry: MapStructureSite): Point { return { x: entry.x, z: entry.z }; }

export function createStructures(w: World, team: number) {
  for (const [siteIndex, site] of mapTerritory(w.map, team).structures.entries()) {
    w.structures.push({ id: w.nextId++, team, site: team, siteIndex, structure: site.structure,
      level: site.startingLevel ?? structureDefinition(site.structure).startingLevel, ...structurePosition(site),
      ...(structureDefinition(site.structure).producesTroops ? { spawnTimer: w.balance.rules.spawnInterval } : {}) });
  }
}

export function playerStructureLevel(w: World, team: number, id: StructureId) {
  return w.structures.filter(s => s.team === team && s.structure === id && w.balance.territoryRules[w.territories[s.site].kind].playerAggregates.includes('structureLevels'))
    .reduce((max, s) => Math.max(max, s.level), 0);
}
export function playerStructureRoleLevel(w: World, team: number, role: StructureRole) {
  // A Kingdom match has no Structures: its buildings answer (ADR 0016).
  if (w.kingdom) return role === 'workshop' ? workshopLevel(w, team) : barracksLevel(w, team);
  return w.structures.filter(s => s.team === team && hasStructureRole(s.structure, role) && w.balance.territoryRules[w.territories[s.site].kind].playerAggregates.includes('structureLevels'))
    .reduce((max, s) => Math.max(max, s.level), 0);
}
export function playerStructureIncomeLevel(w: World, team: number, resource: Resource) {
  return w.structures.filter(s => s.team === team && STRUCTURES[s.structure].income === resource && w.balance.territoryRules[w.territories[s.site].kind].playerAggregates.includes('structureIncome'))
    .reduce((max, s) => Math.max(max, s.level), 0);
}
export function homeStructure(w: World, team: number, id: StructureId) {
  return w.structures.find(s => s.team === team && s.site === team && s.structure === id);
}
export function homeStructureForRole(w: World, team: number, role: StructureRole) {
  return w.structures.find(s => s.team === team && s.site === team && hasStructureRole(s.structure, role));
}

export function selectedStructure(w: World, ids: Set<number>, territorySite?: number | null): Structure | undefined {
  if (territorySite !== undefined && territorySite !== null) {
    const territory = w.territories[territorySite];
    if (territory && hasTerritoryPanel(w, territorySite) && territory.owner === localPlayer(w) && !w.players[localPlayer(w)].eliminated)
      return w.structures.find(s => s.site === territorySite && s.team === territory.owner);
  }
  if (ids.size !== 1) return;
  const team = localPlayer(w);
  return w.structures.find(s => ids.has(s.id) && s.team === team && !w.players[team].eliminated);
}

export function structureById(w: World, id: number) { return w.structures.find(s => s.id === id); }
export function territoryStructures(w: World, site: number) { return w.structures.filter(s => s.site === site); }

export function hasTerritoryPanel(w: World, site: number) {
  const territory = w.territories[site];
  return !!territory && !!w.balance.territoryRules[territory.kind].territoryPanel;
}

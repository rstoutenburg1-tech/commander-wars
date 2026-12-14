import { deepFreeze } from '../core';

export type Resource = 'gold' | 'wood' | 'ore';

export interface StructureDefinition {
  id: string;
  name: string;
  startingLevel: number;
  /** Horizontal collision footprint around the rendered model, in world units. */
  footprint: { halfWidth: number; halfDepth: number };
  income?: Resource;
  producesTroops?: boolean;
  workshop?: true;
  asset: string;
  portrait: string;
  label: string;
  labelHeight: number;
  completionLabel: string;
  upgradeTip?: string;
  capturedTerritoryTip?: string;
  presentation?: { smoke?: true };
  debugTierLevel?: { tierOffset: number; max: number };
  debugLevel?: number;
  quickSelectGlyph: string;
  quickSelectTip: string;
  territoryPanelLabel?: string;
  territoryPanelDescription?: string;
  command?: {
    productionPanel?: 'production';
    workshopPanel?: 'workshop';
    supplies?: true;
    heroEquipment?: true;
  };
}

/** Structure definitions contain display labels and site capabilities as plain data. */
const structureData = {
  barracks: {
    id: 'barracks', name: 'Barracks', startingLevel: 1, footprint: { halfWidth: 9.375, halfDepth: 10 }, producesTroops: true,
    asset: 'building_barracks', portrait: '⚒', label: 'Barracks', labelHeight: 5.85, completionLabel: 'barracks',
    upgradeTip: 'Barracks {musketeerBarracksTier} unlocks archers and musketeers; Barracks {knightBarracksTier} unlocks knights.',
    debugTierLevel: { tierOffset: 1, max: 3 },
    quickSelectGlyph: '\u2691', quickSelectTip: 'Barracks (B): troop waves',
    capturedTerritoryTip: 'Raises extra paid waves here using your home barracks roster.',
    territoryPanelDescription: 'Barracks raises additional paid waves using the home barracks roster, interval, unlocks, reserve and shared {armyCap}-troop cap.',
    command: { productionPanel: 'production' },
  },
  crafting: {
    id: 'crafting', name: 'Workshop', startingLevel: 0, footprint: { halfWidth: 8.75, halfDepth: 8.75 },
    workshop: true,
    asset: 'building_blacksmith', portrait: '⚒', label: 'Workshop', labelHeight: 6.6, completionLabel: 'Workshop',
    upgradeTip: 'Higher workshop levels unlock better recipes and siege ammunition.', presentation: { smoke: true },
    debugLevel: 1,
    quickSelectGlyph: '\u2692', quickSelectTip: 'Workshop: gear and army supplies',
    command: { workshopPanel: 'workshop', supplies: true, heroEquipment: true },
  },
  goldmine: {
    id: 'goldmine', name: 'Gold Mine', startingLevel: 1, footprint: { halfWidth: 10, halfDepth: 11.875 }, income: 'gold',
    asset: 'building_mine', portrait: '◆', label: 'Gold Mine', labelHeight: 5.85, completionLabel: 'goldmine',
    upgradeTip: 'Develop the mine for more gold per second.', quickSelectGlyph: '\u25c6', quickSelectTip: 'Gold mine', territoryPanelLabel: 'Gold mine',
  },
  forest: {
    id: 'forest', name: 'Forest', startingLevel: 0, footprint: { halfWidth: 8.75, halfDepth: 8.75 }, income: 'wood',
    asset: 'building_lumbermill', portrait: '♣', label: 'Forest', labelHeight: 5.85, completionLabel: 'forest',
    upgradeTip: 'Develop the forest for more wood per second.', quickSelectGlyph: '\u2663', quickSelectTip: 'Forest', territoryPanelLabel: 'Forest',
  },
  quarry: {
    id: 'quarry', name: 'Quarry', startingLevel: 0, footprint: { halfWidth: 6.875, halfDepth: 7.75 }, income: 'ore',
    asset: 'building_tower_base', portrait: '▲', label: 'Quarry', labelHeight: 5.85, completionLabel: 'quarry',
    upgradeTip: 'Develop the quarry for more ore per second.', quickSelectGlyph: '\u25b2', quickSelectTip: 'Quarry', territoryPanelLabel: 'Quarry',
  },
} as const satisfies Record<string, StructureDefinition>;

export type StructureId = keyof typeof structureData;
export type StructureRole = 'workshop' | 'producesTroops';
export const STRUCTURES: Readonly<Record<StructureId, StructureDefinition>> = deepFreeze(structureData);

export function hasStructureRole(id: StructureId, role: StructureRole): boolean {
  return STRUCTURES[id][role] === true;
}

export function structureIdsForRole(role: StructureRole): StructureId[] {
  return (Object.keys(STRUCTURES) as StructureId[]).filter(id => hasStructureRole(id, role));
}

export function structureForIncome(resource: Resource): StructureId | undefined {
  return (Object.keys(STRUCTURES) as StructureId[]).find(id => STRUCTURES[id].income === resource);
}

export function structureDefinition(id: string): StructureDefinition {
  if (!Object.hasOwn(STRUCTURES, id)) throw new Error(`Unknown Structure: ${id}`);
  return STRUCTURES[id as StructureId];
}

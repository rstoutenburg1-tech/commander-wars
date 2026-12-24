import type { Resource, Unit } from '../core';
import type { Kind } from '../units';
import type { KingdomDeposit } from './layout';

/**
 * The buildings of Kingdom mode (ADR 0016), as plain data: the Unit kind each one is and what it needs. Cost and build work are in
 * Balance `kingdom.buildings`; health, radius and footprint are the Unit kind's. Every building but a `unique` one also needs a
 * finished Keep. A building it `needs` must be finished and standing.
 */
export interface BuildingDefinition {
  id: string;
  kind: Kind;
  /** One to a seat, standing or under construction, and free while the seat has none: the Keep. */
  unique?: true;
  needs?: string;
  tier?: number;
  /** Stands on a free Deposit of this resource. */
  deposit?: KingdomDeposit['resource'];
  /** Stands near a Woods point. */
  woods?: true;
  /** What it makes into its store once finished. */
  makes?: Resource;
  /** Each finished one raises the troop cap. */
  raisesCap?: true;
}

const data: readonly BuildingDefinition[] = [
  { id: 'keep', kind: 'base', unique: true },
  { id: 'farm', kind: 'farm', raisesCap: true },
  { id: 'lumbermill', kind: 'lumbermill', woods: true, makes: 'wood' },
  { id: 'goldmine', kind: 'goldmine', deposit: 'gold', makes: 'gold' },
  { id: 'quarry', kind: 'quarry', deposit: 'ore', makes: 'ore' },
  { id: 'barracks', kind: 'barracks' },
  { id: 'archeryrange', kind: 'archeryrange', needs: 'lumbermill' },
  { id: 'gunsmith', kind: 'gunsmith', tier: 2, needs: 'quarry' },
  { id: 'stables', kind: 'stables', tier: 2, needs: 'farm' },
  { id: 'siegeworkshop', kind: 'siegeworkshop', tier: 2 },
  // The kind is not called `workshop`: that word is a Structure role and a panel in the browser client.
  { id: 'workshop', kind: 'smithy' },
  { id: 'market', kind: 'market', tier: 2 },
];
const buildings = new Map(data.map(building => [building.id, Object.freeze(building)]));

export const kingdomBuildings = (): readonly BuildingDefinition[] => [...buildings.values()];
export const buildingDefinition = (id: unknown): BuildingDefinition | undefined => typeof id === 'string' ? buildings.get(id) : undefined;

/** False while a building is a site still being worked on. */
export const isFinished = (unit: Unit) => !unit.build;

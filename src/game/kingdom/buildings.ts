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
  /** One to a seat, which it starts with, and never built: the Keep. */
  unique?: true;
  /** The most of them a seat may have, standing or under construction. */
  limit?: number;
  /** A Market: it sends Caravans to the merchant (trade.ts). */
  trades?: true;
  needs?: string;
  tier?: number;
  /** Stands on a free Deposit of this resource. */
  deposit?: KingdomDeposit['resource'];
  /** Stands near a Woods point. */
  woods?: true;
  /** What it makes into its store once finished. */
  makes?: Resource;
  /** Builders work at it, once it is finished (workers.ts): it makes nothing without them. */
  workplace?: true;
  /** A Farm: it makes food, straight into the seat's stock (food.ts). */
  food?: true;
  /** What it trains, and the Keep Tier each kind needs (none: any). Prices and times are Balance `kingdom.training`. */
  trains?: readonly { kind: Kind; tier?: number }[];
  /**
   * It has levels (ADR 0018, levels.ts): what each level above 1 gives, as the card says it; for level 2 the card names the seat's
   * Branch instead. Prices and times are Balance `kingdom.levels`, its Branches `kingdom.branches`.
   */
  levels?: Readonly<Record<number, string>>;
  /** A troop building: the Regiment (0 based) its recruits join until the player says otherwise. */
  regiment?: number;
}

const LEVELS = Object.freeze({ 2: "the Branch's troop", 3: 'Level 3' });

const data: readonly BuildingDefinition[] = [
  { id: 'keep', kind: 'base', unique: true, trains: [{ kind: 'builder' }] },
  { id: 'farm', kind: 'farm', workplace: true, food: true },
  { id: 'lumbermill', kind: 'lumbermill', woods: true, makes: 'wood', workplace: true },
  { id: 'goldmine', kind: 'goldmine', deposit: 'gold', makes: 'gold', workplace: true },
  { id: 'quarry', kind: 'quarry', deposit: 'ore', makes: 'ore', workplace: true },
  { id: 'barracks', kind: 'barracks', trains: [{ kind: 'footman' }], levels: LEVELS, regiment: 0 },
  { id: 'archeryrange', kind: 'archeryrange', needs: 'lumbermill', trains: [{ kind: 'archer' }], levels: LEVELS, regiment: 1 },
  { id: 'gunsmith', kind: 'gunsmith', tier: 2, needs: 'quarry', trains: [{ kind: 'musketeer', tier: 2 }], levels: LEVELS, regiment: 2 },
  { id: 'stables', kind: 'stables', tier: 2, needs: 'farm', trains: [{ kind: 'knight', tier: 2 }], levels: LEVELS, regiment: 3 },
  { id: 'siegeworkshop', kind: 'siegeworkshop', tier: 2, trains: [{ kind: 'ram', tier: 2 }, { kind: 'catapult', tier: 3 }], regiment: 4 },
  // The kind is not called `workshop`: that word is a Structure role and a panel in the browser client.
  { id: 'workshop', kind: 'smithy' },
  { id: 'market', kind: 'market', tier: 2, limit: 2, trades: true },
];
const buildings = new Map(data.map(building => [building.id, Object.freeze(building)]));

export const kingdomBuildings = (): readonly BuildingDefinition[] => [...buildings.values()];
export const buildingDefinition = (id: unknown): BuildingDefinition | undefined => typeof id === 'string' ? buildings.get(id) : undefined;

/** False while a building is a site still being worked on. */
export const isFinished = (unit: Unit) => !unit.build;
